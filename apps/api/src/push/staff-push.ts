import { BadRequestException, Body, Controller, Delete, ForbiddenException, HttpCode, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { sql } from 'kysely';
import type { Subscription } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import { OrderEventsService } from '../orders/order-events.service';
import { OrdersModule } from '../orders/orders.module';
import { allowedEndpoint, PushKeysDto, PushModule, PushService, UnsubscribePushDto } from './push.module';

/** Aviso de pedido novo no celular da equipe, mesmo com a tela bloqueada. Escolha por loja e por aparelho. */

export class StaffPushDto {
  @IsString() @MaxLength(1000) @Matches(/^https:\/\//) endpoint: string;
  @IsObject() @ValidateNested() @Type(() => PushKeysDto) keys: PushKeysDto;
  /** acabou de ligar: manda um aviso de exemplo para a pessoa ver que chegou */
  @IsOptional() @IsBoolean() test?: boolean;
}

const MAX_PER_STORE = 20;
const FROM: Record<string, string> = { ifood: 'iFood', ninety_nine_food: '99Food', quero: 'Quero', rappi: 'Rappi', totem: 'Totem', whatsapp: 'WhatsApp' };
const TYPE: Record<string, string> = { delivery: 'Entrega', pickup: 'Retirada', dine_in: 'Mesa' };
const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

interface NewOrder {
  number: number;
  type: string;
  channel: string;
  totalCents: number;
  tableLabel: string | null;
  scheduledFor: Date | null;
  timezone: string;
}

/** Sem nome, telefone nem endereço: aparece na tela bloqueada, à vista de qualquer um. */
export function orderText(o: NewOrder) {
  const when = o.scheduledFor?.toLocaleString('pt-BR', { timeZone: o.timezone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return [o.type === 'dine_in' && o.tableLabel ? `Mesa ${o.tableLabel}` : TYPE[o.type], brl(o.totalCents), FROM[o.channel], when && `agendado para ${when}`].filter(Boolean).join(' · ');
}

@Injectable()
export class StaffPushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StaffPushService.name);
  private sub?: Subscription;

  constructor(
    private readonly database: DatabaseService,
    private readonly events: OrderEventsService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    this.sub = this.events.all().subscribe((e) => {
      if (e.op !== 'INSERT') return;
      this.onNewOrder(e.tenantId, e.orderId).catch((err) => this.logger.warn(`Aviso à equipe, pedido ${e.orderId}: ${(err as Error).message}`));
    });
  }

  onModuleDestroy() {
    this.sub?.unsubscribe();
  }

  async subscribe(user: AuthUser, storeId: string, dto: StaffPushDto) {
    // o suporte entra como o dono: o aparelho da plataforma ficaria recebendo os pedidos do cliente
    if (user.supportAdminId) throw new ForbiddenException('No modo suporte, este aparelho não recebe os avisos da loja');
    if (!allowedEndpoint(dto.endpoint)) throw new BadRequestException('Serviço de aviso não suportado neste navegador');
    const store = await this.database.withTenant(user, async (trx) => {
      const s = await trx.selectFrom('stores').select(['id', 'name']).where('id', '=', storeId).executeTakeFirst();
      if (!s) throw new NotFoundException('Loja não encontrada');
      await sql`SELECT release_staff_push(${dto.endpoint}, ${user.userId}::uuid)`.execute(trx);
      const others = await trx.selectFrom('staffPushSubscriptions').select(sql<number>`count(*)::int`.as('n')).where('storeId', '=', storeId).where('endpoint', '<>', dto.endpoint).executeTakeFirstOrThrow();
      if (others.n >= MAX_PER_STORE) throw new BadRequestException(`Esta loja já avisa ${MAX_PER_STORE} aparelhos. Desligue o aviso em algum deles.`);
      const keys = { p256dh: dto.keys.p256dh, auth: dto.keys.auth };
      await trx
        .insertInto('staffPushSubscriptions')
        .values({ tenantId: user.tenantId, storeId, userId: user.userId, endpoint: dto.endpoint, ...keys })
        .onConflict((oc) => oc.columns(['storeId', 'endpoint']).doUpdateSet({ userId: user.userId, ...keys }))
        .execute();
      return s;
    });
    if (dto.test) {
      await this.push.send([{ id: '', endpoint: dto.endpoint, ...dto.keys }], {
        title: 'Avisos ligados',
        body: `É assim que um pedido novo de ${store.name} vai aparecer.`,
        tag: `loja-${storeId}`,
        url: `/painel/pedidos?loja=${storeId}`,
        order: true,
      });
    }
  }

  /** Desliga neste aparelho: só nesta loja ou, ao sair da conta, em todas. */
  async unsubscribe(user: AuthUser, endpoint: string, storeId?: string) {
    await this.database.withTenant({ tenantId: user.tenantId }, (trx) =>
      trx
        .deleteFrom('staffPushSubscriptions')
        .where('userId', '=', user.userId)
        .where('endpoint', '=', endpoint)
        .$if(!!storeId, (q) => q.where('storeId', '=', storeId!))
        .execute(),
    );
  }

  /** Pedido que chegou de fora (cardápio, totem, robô, iFood...). O que a própria equipe lançou não avisa. */
  async onNewOrder(tenantId: string, orderId: string) {
    const job = await this.database.withTenant({ tenantId }, async (trx) => {
      const o = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['o.storeId', 'o.number', 'o.type', 'o.channel', 'o.totalCents', 'o.tableLabel', 'o.scheduledFor', 's.name as storeName', 's.timezone'])
        .where('o.id', '=', orderId)
        .where('o.status', 'in', ['placed', 'preparing'])
        .where((eb) => eb.or([eb('o.createdBy', 'is', null), eb('o.source', '=', 'robo')]))
        // pedido antigo trazido de outra plataforma não é novidade
        .where(sql<boolean>`o.created_at > now() - interval '1 hour' AND o.placed_at > now() - interval '1 hour'`)
        .executeTakeFirst();
      if (!o) return null;
      // só quem continua na equipe e com acesso à loja
      const subs = await trx
        .selectFrom('staffPushSubscriptions as p')
        .innerJoin('users as u', 'u.id', 'p.userId')
        .select(['p.id', 'p.endpoint', 'p.p256dh', 'p.auth'])
        .where('p.storeId', '=', o.storeId)
        .where('u.isActive', '=', true)
        .where('u.role', '<>', 'kitchen')
        .where(sql<boolean>`(u.role = 'owner' OR u.all_stores OR EXISTS (SELECT 1 FROM user_stores x WHERE x.user_id = u.id AND x.store_id = p.store_id))`)
        .execute();
      if (!subs.length) return null;
      const first = await trx.insertInto('staffPushSent').values({ orderId, tenantId, storeId: o.storeId }).onConflict((oc) => oc.doNothing()).returning('orderId').executeTakeFirst();
      if (!first) return null;
      const many = await trx.selectFrom('stores').select(sql<number>`count(*)::int`.as('n')).where('isActive', '=', true).executeTakeFirstOrThrow();
      return { o, subs, title: `Pedido novo #${o.number}${many.n > 1 ? ` · ${o.storeName}` : ''}` };
    });
    if (!job) return 0;
    const { sent, gone } = await this.push.send(job.subs, { title: job.title, body: orderText(job.o), tag: `novo-${orderId}`, url: `/painel/pedidos?loja=${job.o.storeId}`, order: true }, 30 * 60);
    if (gone.length) await this.database.withTenant({ tenantId }, (trx) => trx.deleteFrom('staffPushSubscriptions').where('id', 'in', gone).execute());
    return sent;
  }
}

const Uuid = new ParseUUIDPipe();

@Controller()
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager', 'attendant', 'counter')
export class StaffPushController {
  constructor(private readonly staff: StaffPushService) {}

  @Post('stores/:storeId/push')
  @HttpCode(204)
  async subscribe(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: StaffPushDto) {
    await this.staff.subscribe(user, storeId, dto);
  }

  @Delete('stores/:storeId/push')
  @HttpCode(204)
  async unsubscribe(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: UnsubscribePushDto) {
    await this.staff.unsubscribe(user, dto.endpoint, storeId);
  }

  /** Saiu da conta: este aparelho para de receber de todas as lojas. */
  @Delete('push')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Body() dto: UnsubscribePushDto) {
    await this.staff.unsubscribe(user, dto.endpoint);
  }
}

@Module({ imports: [PushModule, OrdersModule], controllers: [StaffPushController], providers: [StaffPushService] })
export class StaffPushModule {}
