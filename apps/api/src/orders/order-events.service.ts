import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { filter, Observable, Subject } from 'rxjs';

export interface OrderEvent {
  op: 'INSERT' | 'UPDATE';
  tenantId: string;
  storeId: string;
  orderId: string;
  number: number;
  status: string;
  channel: string;
  /** a conta desta mesa acabou de ser pedida */
  bill?: true;
  tableLabel?: string | null;
}

/**
 * Escuta o canal `order_events` do Postgres (LISTEN/NOTIFY, ver migration 0003)
 * e distribui os avisos para quem estiver inscrito (os quadros kanban abertos).
 */
@Injectable()
export class OrderEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderEventsService.name);
  private readonly events = new Subject<OrderEvent>();
  private client: Client | null = null;
  private stopped = false;
  private retryMs = 1000;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    await this.connect();
  }

  async onModuleDestroy() {
    this.stopped = true;
    await this.client?.end().catch(() => {});
  }

  /** Todos os eventos (ex.: aviso no celular do cliente). */
  all(): Observable<OrderEvent> {
    return this.events.asObservable();
  }

  /** Eventos de uma loja de um tenant. */
  forStore(tenantId: string, storeId: string): Observable<OrderEvent> {
    return this.events.pipe(filter((e) => e.tenantId === tenantId && e.storeId === storeId));
  }

  private async connect() {
    if (this.stopped) return;
    const client = new Client({ connectionString: this.config.getOrThrow<string>('DATABASE_URL') });
    client.on('notification', (msg) => {
      try {
        this.events.next(JSON.parse(msg.payload ?? '{}'));
      } catch (e) {
        this.logger.warn(`Aviso inválido: ${msg.payload} (${e})`);
      }
    });
    client.on('error', (err) => {
      this.logger.error(`Conexão LISTEN caiu: ${err.message}`);
      this.reconnect();
    });
    client.on('end', () => this.reconnect());

    try {
      await client.connect();
      await client.query('LISTEN order_events');
      this.client = client;
      this.retryMs = 1000;
      this.logger.log('Escutando order_events');
    } catch (err) {
      this.logger.error(`Não foi possível escutar order_events: ${(err as Error).message}`);
      this.reconnect();
    }
  }

  private reconnect() {
    if (this.stopped) return;
    const old = this.client;
    this.client = null;
    old?.removeAllListeners();
    old?.end().catch(() => {});
    setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 30_000);
  }
}
