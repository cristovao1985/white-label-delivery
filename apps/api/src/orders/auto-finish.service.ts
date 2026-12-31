import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../db/database.service';
import { syncDeliveryOnStatus } from '../deliveries/delivery-sync';
import { hasItems, NO_ITEMS_REASON } from './open-table';

const EVERY_MS = 10 * 60_000;
const FIRST_MS = 20_000;
const BATCH = 200;

/**
 * Finaliza o pedido esquecido em aberto há mais de 24 horas, nas lojas que ligaram a opção.
 * Não inventa pagamento: o que não foi recebido é concluído "a receber" e continua assim no caixa e no histórico.
 */
@Injectable()
export class AutoFinishService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('FinalizarPedidos');
  private timers: NodeJS.Timeout[] = [];
  private busy = false;

  constructor(private readonly database: DatabaseService) {}

  onModuleInit() {
    this.timers.push(setTimeout(() => void this.run(), FIRST_MS), setInterval(() => void this.run(), EVERY_MS));
  }

  onModuleDestroy() {
    this.timers.forEach(clearTimeout);
  }

  async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      const { rows } = await sql<{ tenantId: string; orderId: string }>`SELECT tenant_id, order_id FROM orders_to_auto_finish(${BATCH})`.execute(this.database.db);
      let done = 0;
      for (const r of rows) {
        // um pedido com problema não segura os outros
        try {
          if (await this.finish(r.tenantId, r.orderId)) done++;
        } catch (e) {
          this.logger.warn(`pedido ${r.orderId} não finalizado: ${(e as Error).message}`);
        }
      }
      if (done) this.logger.log(`${done} pedido(s) em aberto há mais de 24h finalizado(s)`);
    } catch (e) {
      this.logger.warn((e as Error).message);
    } finally {
      this.busy = false;
    }
  }

  private finish(tenantId: string, orderId: string) {
    return this.database.withTenant({ tenantId }, async (trx) => {
      // alguém mexendo agora (ou outro servidor): fica para a próxima rodada
      const o = await trx
        .selectFrom('orders')
        .select(['status'])
        .where('id', '=', orderId)
        .where('status', 'in', ['placed', 'preparing', 'dispatch'])
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      if (!o) return false;
      // mesa aberta e esquecida sem nenhum item: não vira venda de R$ 0,00
      if (!(await hasItems(trx, orderId))) {
        await trx.updateTable('orders').set({ status: 'cancelled', cancelReason: NO_ITEMS_REASON }).where('id', '=', orderId).execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, 'cancelled');
        return true;
      }
      await sql`SELECT set_config('app.finish_reason', 'Finalizado automaticamente após 24 horas', true)`.execute(trx);
      await trx.updateTable('orders').set({ status: 'completed' }).where('id', '=', orderId).execute();
      await syncDeliveryOnStatus(trx, orderId, o.status, 'completed');
      return true;
    });
  }
}
