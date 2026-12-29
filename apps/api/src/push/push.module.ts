import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Ip,
  Logger,
  Module,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Type } from 'class-transformer';
import { IsObject, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { sql } from 'kysely';
import type { Subscription } from 'rxjs';
import * as webpush from 'web-push';
import { limiter } from '../common/rate-limit';
import { byTenantKey } from '../common/tenant-key';
import { DatabaseService, Trx } from '../db/database.service';
import { routeStarted } from '../deliveries/route-state';
import { OrderEventsService } from '../orders/order-events.service';
import { OrdersModule } from '../orders/orders.module';

/**
 * Aviso no celular do cliente (Web Push) quando o pedido muda de etapa.
 * Sem custo de envio: usa o serviço de push do próprio navegador (Google, Apple, Mozilla, Microsoft).
 */

export class PushKeysDto {
  @IsString() @MaxLength(200) p256dh: string;
  @IsString() @MaxLength(100) auth: string;
}

export class SubscribePushDto {
  @IsString() @MaxLength(1000) @Matches(/^https:\/\//) endpoint: string;
  @IsObject() @ValidateNested() @Type(() => PushKeysDto) keys: PushKeysDto;
  /** página do acompanhamento (abre ao tocar no aviso) */
  @IsString() @MaxLength(300) @Matches(/^\/[^/\\]/) url: string;
}

/** O que o service worker (sw.js) entende. */
export interface PushMessage {
  title: string;
  body: string;
  tag: string;
  url: string;
  /** chamada do entregador: fica na tela até tocar e vibra */
  call?: boolean;
  /** pedido novo para a equipe: vibra (sem som se o painel já está à vista, que toca o dele) */
  order?: boolean;
}

export class UnsubscribePushDto {
  @IsString() @MaxLength(1000) endpoint: string;
}

/** Só os serviços de push dos navegadores (a API não faz requisição para endereço qualquer). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export const allowedEndpoint = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
};

const MAX_PER_ORDER = 5;
const subscribeLimit = limiter(30, 10 * 60 * 1000);

type Stage = 'placed' | 'preparing' | 'ready' | 'ready_delivery' | 'on_the_way' | 'next' | 'completed' | 'cancelled';

interface OrderSnapshot {
  id: string;
  number: number;
  status: string;
  type: string;
  cancelReason: string | null;
  routeStarted: boolean | null;
  stopsBefore: number | null;
  courierName: string | null;
  /** pedido de mais de um dia: "entregue, bom apetite" agora só confunde */
  old: boolean;
}

function stageOf(o: OrderSnapshot): Stage {
  switch (o.status) {
    case 'preparing':
      return 'preparing';
    case 'dispatch':
      if (o.type !== 'delivery') return 'ready';
      if (!o.routeStarted) return 'ready_delivery';
      return o.stopsBefore === 0 ? 'next' : 'on_the_way';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'placed';
  }
}

function message(o: OrderSnapshot, stage: Stage): string | null {
  const n = `#${o.number}`;
  const courier = o.courierName?.split(' ')[0];
  switch (stage) {
    case 'preparing':
      return `Seu pedido ${n} está sendo preparado.`;
    case 'ready':
      return o.type === 'pickup' ? `Seu pedido ${n} está pronto para retirar!` : `Seu pedido ${n} está pronto!`;
    case 'ready_delivery':
      return `Seu pedido ${n} está pronto e sai para entrega em instantes.`;
    case 'on_the_way':
      return `Seu pedido ${n} saiu para entrega${o.stopsBefore ? ` (${o.stopsBefore} ${o.stopsBefore === 1 ? 'entrega antes da sua' : 'entregas antes da sua'})` : ''}.`;
    case 'next':
      return `${courier ?? 'O entregador'} está a caminho de você! Seu pedido ${n} é a próxima entrega.`;
    case 'completed':
      return o.type === 'delivery' ? `Pedido ${n} entregue. Bom apetite! Toque para contar como foi.` : `Pedido ${n} finalizado. Obrigado! Toque para contar como foi.`;
    case 'cancelled':
      return `Seu pedido ${n} foi cancelado.${o.cancelReason ? ` Motivo: ${o.cancelReason}` : ''}`;
    default:
      return null;
  }
}

@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushService.name);
  private keys: Promise<{ publicKey: string; privateKey: string }> | null = null;
  private sub?: Subscription;

  constructor(
    private readonly database: DatabaseService,
    private readonly events: OrderEventsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // pedidos do catálogo (os do balcão/iFood não têm acompanhamento do cliente)
    this.sub = this.events.all().subscribe((e) => {
      if (e.channel !== 'catalog' && e.channel !== 'totem') return;
      this.onOrderChanged(e.tenantId, e.orderId).catch((err) => this.logger.warn(`Aviso do pedido ${e.orderId}: ${(err as Error).message}`));
    });
  }

  onModuleDestroy() {
    this.sub?.unsubscribe();
  }

  /** Chaves VAPID da plataforma: geradas e guardadas no primeiro uso (nada para configurar). */
  private vapid() {
    this.keys ??= (async () => {
      const db = this.database.db;
      const found = await db.selectFrom('pushConfig').select(['publicKey', 'privateKey']).where('id', '=', 1).executeTakeFirst();
      if (found) return found;
      const k = webpush.generateVAPIDKeys();
      await db.insertInto('pushConfig').values({ id: 1, publicKey: k.publicKey, privateKey: k.privateKey }).onConflict((oc) => oc.doNothing()).execute();
      return db.selectFrom('pushConfig').select(['publicKey', 'privateKey']).where('id', '=', 1).executeTakeFirstOrThrow();
    })().catch((e) => {
      this.keys = null;
      throw e;
    });
    return this.keys;
  }

  async publicKey() {
    return { publicKey: (await this.vapid()).publicKey };
  }

  private async tenantId(key: string) {
    const t = await this.database.db
      .selectFrom('tenants')
      .select('id')
      .where(byTenantKey(key))
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!t) throw new NotFoundException('Loja não encontrada');
    return t.id;
  }

  async subscribe(key: string, orderId: string, dto: SubscribePushDto, ip: string) {
    subscribeLimit(ip);
    if (!allowedEndpoint(dto.endpoint)) throw new BadRequestException('Serviço de aviso não reconhecido');
    if (!dto.url.includes(orderId)) throw new BadRequestException('Página de acompanhamento inválida');
    const tenantId = await this.tenantId(key);
    await this.database.withTenant({ tenantId }, async (trx) => {
      const order = await trx.selectFrom('orders').select(['status']).where('id', '=', orderId).where('channel', 'in', ['catalog', 'totem']).executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (order.status === 'completed' || order.status === 'cancelled') throw new BadRequestException('Este pedido já foi finalizado');
      const count = await trx.selectFrom('pushSubscriptions').select(sql<number>`count(*)::int`.as('n')).where('orderId', '=', orderId).executeTakeFirstOrThrow();
      const snap = (await this.snapshots(trx, [orderId]))[0];
      const values = { tenantId, orderId, endpoint: dto.endpoint, p256dh: dto.keys.p256dh, auth: dto.keys.auth, url: dto.url, lastStage: snap ? stageOf(snap) : null };
      const exists = await trx.selectFrom('pushSubscriptions').select('id').where('orderId', '=', orderId).where('endpoint', '=', dto.endpoint).executeTakeFirst();
      if (!exists && count.n >= MAX_PER_ORDER) throw new BadRequestException('Limite de aparelhos para este pedido');
      await trx
        .insertInto('pushSubscriptions')
        .values(values)
        .onConflict((oc) => oc.columns(['orderId', 'endpoint']).doUpdateSet({ p256dh: values.p256dh, auth: values.auth, url: values.url }))
        .execute();
    });
    return { ok: true };
  }

  async unsubscribe(key: string, orderId: string, endpoint: string) {
    const tenantId = await this.tenantId(key);
    await this.database.withTenant({ tenantId }, (trx) => trx.deleteFrom('pushSubscriptions').where('orderId', '=', orderId).where('endpoint', '=', endpoint).execute());
  }

  /** Situação dos pedidos (com a rota do entregador, quando houver). */
  private snapshots(trx: Trx, orderIds: string[]): Promise<OrderSnapshot[]> {
    return trx
      .selectFrom('orders as o')
      .leftJoin('deliveryOrders as mine', 'mine.orderId', 'o.id')
      .leftJoin('deliveries as d', (j) => j.onRef('d.id', '=', 'mine.deliveryId').on('d.status', 'in', ['assigned', 'on_route']))
      .leftJoin('couriers as c', 'c.id', 'd.courierId')
      .select([
        'o.id',
        'o.number',
        'o.status',
        'o.type',
        'o.cancelReason',
        sql<boolean | null>`CASE WHEN d.id IS NULL THEN NULL ELSE ${routeStarted('d')} END`.as('routeStarted'),
        sql<number | null>`CASE WHEN d.id IS NULL THEN NULL ELSE (SELECT count(*)::int FROM delivery_orders x
                 WHERE x.delivery_id = d.id AND x.delivered_at IS NULL AND x.stop_sequence < mine.stop_sequence) END`.as('stopsBefore'),
        'c.name as courierName',
        sql<boolean>`greatest(o.placed_at, o.scheduled_for) < now() - interval '24 hours'`.as('old'),
      ])
      .where('o.id', 'in', orderIds)
      .execute();
  }

  /**
   * Um pedido mudou: avisa quem pediu aviso. Na mesma rota, os outros pedidos também podem ter mudado
   * ("você é a próxima entrega" quando o anterior é entregue).
   */
  async onOrderChanged(tenantId: string, orderId: string) {
    const sends = await this.database.withTenant({ tenantId }, async (trx) => {
      const watched = await trx.selectFrom('pushSubscriptions').select('orderId').distinct().execute();
      if (!watched.length) return [];
      const route = await trx
        .selectFrom('deliveryOrders as mine')
        .innerJoin('deliveryOrders as other', 'other.deliveryId', 'mine.deliveryId')
        .select('other.orderId')
        .where('mine.orderId', '=', orderId)
        .execute();
      const watchedIds = new Set(watched.map((w) => w.orderId));
      const ids = [...new Set([orderId, ...route.map((r) => r.orderId)])].filter((id) => watchedIds.has(id));
      if (!ids.length) return [];

      const branding = await trx.selectFrom('tenantBranding').select(['displayName', 'logoUrl']).where('tenantId', '=', tenantId).executeTakeFirst();
      const out: { sub: { id: string; endpoint: string; p256dh: string; auth: string; url: string }; payload: string; final: boolean; orderId: string }[] = [];
      for (const o of await this.snapshots(trx, ids)) {
        const stage = stageOf(o);
        const body = stage === 'completed' && o.old ? null : message(o, stage);
        // só quem ainda não recebeu esta etapa (e só uma instância da API pega cada aviso)
        const subs = await trx
          .updateTable('pushSubscriptions')
          .set({ lastStage: stage })
          .where('orderId', '=', o.id)
          .where(sql<boolean>`last_stage IS DISTINCT FROM ${stage}`)
          .returning(['id', 'endpoint', 'p256dh', 'auth', 'url'])
          .execute();
        if (!body) continue;
        const payload = JSON.stringify({
          title: branding?.displayName ?? 'Seu pedido',
          body,
          icon: branding?.logoUrl && /^https?:\/\//.test(branding.logoUrl) ? branding.logoUrl : undefined,
          tag: `pedido-${o.id}`,
        });
        for (const sub of subs) out.push({ sub, payload, final: stage === 'completed' || stage === 'cancelled', orderId: o.id });
      }
      return out;
    });
    if (!sends.length) return;

    const { publicKey, privateKey } = await this.vapid();
    const vapidDetails = { subject: this.subject(), publicKey, privateKey };
    const gone: string[] = [];
    await Promise.all(
      sends.map(async ({ sub, payload }) => {
        try {
          const data = JSON.stringify({ ...JSON.parse(payload), url: sub.url });
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, data, { vapidDetails, TTL: 60 * 60, urgency: 'high' });
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // aparelho desinstalou ou revogou a permissão: a inscrição não vale mais
          if (status === 404 || status === 410) gone.push(sub.id);
          else this.logger.warn(`Falha ao enviar aviso (${status ?? 'sem resposta'}): ${(e as Error).message}`);
        }
      }),
    );
    // pedido encerrado: guarda a inscrição por 2 dias (a loja pode reabrir) e limpa as antigas
    const finished = sends.some((s) => s.final);
    if (gone.length || finished) {
      await this.database.withTenant({ tenantId }, async (trx) => {
        if (gone.length) await trx.deleteFrom('pushSubscriptions').where('id', 'in', gone).execute();
        if (finished) {
          await trx
            .deleteFrom('pushSubscriptions as p')
            .where('p.createdAt', '<', sql<Date>`now() - interval '2 days'`)
            .where((eb) => eb.exists(eb.selectFrom('orders as o').select('o.id').whereRef('o.id', '=', 'p.orderId').where('o.status', 'in', ['completed', 'cancelled'])))
            .execute();
        }
      });
    }
  }

  // ---------------------------------------------------------- app do entregador

  /** Celular do entregador passa a receber as chamadas das lojas (vale para todas as lojas da conta). */
  async subscribeCourier(accountId: string, dto: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    if (!allowedEndpoint(dto.endpoint)) throw new BadRequestException('Serviço de aviso não suportado neste navegador');
    const db = this.database.db;
    const count = await db.selectFrom('courierPushSubscriptions').select(sql<number>`count(*)::int`.as('n')).where('accountId', '=', accountId).executeTakeFirstOrThrow();
    if (count.n >= MAX_PER_ORDER) {
      // aparelho novo: o mais antigo sai
      const old = await db.selectFrom('courierPushSubscriptions').select('id').where('accountId', '=', accountId).orderBy('createdAt').executeTakeFirst();
      if (old) await db.deleteFrom('courierPushSubscriptions').where('id', '=', old.id).execute();
    }
    await db
      .insertInto('courierPushSubscriptions')
      .values({ accountId, endpoint: dto.endpoint, p256dh: dto.keys.p256dh, auth: dto.keys.auth })
      .onConflict((oc) => oc.column('endpoint').doUpdateSet({ accountId, p256dh: dto.keys.p256dh, auth: dto.keys.auth }))
      .execute();
  }

  async unsubscribeCourier(accountId: string, endpoint: string) {
    await this.database.db.deleteFrom('courierPushSubscriptions').where('accountId', '=', accountId).where('endpoint', '=', endpoint).execute();
  }

  /** Manda um aviso para os celulares do entregador. Devolve em quantos aparelhos foi entregue ao serviço de push. */
  async sendToCourier(accountId: string, data: PushMessage) {
    const db = this.database.db;
    const subs = await db.selectFrom('courierPushSubscriptions').select(['id', 'endpoint', 'p256dh', 'auth']).where('accountId', '=', accountId).execute();
    if (!subs.length) return 0;
    // chamada vale por 1 minuto: aviso atrasado não serve
    const { sent, gone } = await this.send(subs, data, 90);
    if (gone.length) await db.deleteFrom('courierPushSubscriptions').where('id', 'in', gone).execute();
    return sent;
  }

  /** Manda o mesmo aviso para vários aparelhos. `gone`: inscrições que não valem mais (quem chamou apaga). */
  async send(subs: { id: string; endpoint: string; p256dh: string; auth: string }[], data: PushMessage, ttlSeconds = 90) {
    const { publicKey, privateKey } = await this.vapid();
    const vapidDetails = { subject: this.subject(), publicKey, privateKey };
    const gone: string[] = [];
    let sent = 0;
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(data), { vapidDetails, TTL: ttlSeconds, urgency: 'high' });
          sent++;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.push(s.id);
          else this.logger.warn(`Falha ao enviar aviso (${status ?? 'sem resposta'}): ${(e as Error).message}`);
        }
      }),
    );
    return { sent, gone };
  }

  /** Contato exigido pelos serviços de push (site https ou e-mail). */
  private subject() {
    const app = this.config.get<string>('APP_URL') ?? '';
    if (app.startsWith('https://')) return app;
    const mail = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(this.config.get<string>('MAIL_FROM') ?? '')?.[0];
    return `mailto:${mail ?? 'suporte@localhost.test'}`;
  }
}

const Uuid = new ParseUUIDPipe();

@Controller('public')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('push/key')
  key() {
    return this.push.publicKey();
  }

  @Post('catalog/:tenant/orders/:id/push')
  @HttpCode(204)
  async subscribe(@Param('tenant') tenant: string, @Param('id', Uuid) id: string, @Body() dto: SubscribePushDto, @Ip() ip: string) {
    await this.push.subscribe(tenant, id, dto, ip);
  }

  @Delete('catalog/:tenant/orders/:id/push')
  @HttpCode(204)
  unsubscribe(@Param('tenant') tenant: string, @Param('id', Uuid) id: string, @Body() dto: UnsubscribePushDto) {
    return this.push.unsubscribe(tenant, id, dto.endpoint);
  }
}

@Module({ imports: [OrdersModule], controllers: [PushController], providers: [PushService], exports: [PushService] })
export class PushModule {}
