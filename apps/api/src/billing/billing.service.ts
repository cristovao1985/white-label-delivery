import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'kysely';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { addDays, monthLabel, nextMonth, todayBr } from './billing-dates';
import type { BillingAccountDto, CreateInvoiceDto, MarkPaidDto, PayerDto } from './billing.dto';
import { CalebePayClient, type CalebeTransaction } from './calebepay.client';

/** a fatura aparece para o lojista estes dias antes de vencer */
const ISSUE_DAYS_BEFORE = 5;
/** o boleto ainda pode ser pago por estes dias depois de vencer; depois sai um link novo */
const BOLETO_DAYS_AFTER = 5;
const EVERY_MS = 10 * 60_000;
/** a tela pode atualizar à vontade: só consulta o Calebe Pay de novo depois disto */
const SYNC_EVERY_MS = 10_000;

/** cobrança que ainda pode ser paga (ou cujo resultado não se sabe): nunca criar outra por cima */
const LIVE = ['pending', 'processing', 'unknown', 'authorized'];

const PAYER_FIELDS = ['legalName', 'document', 'email', 'phone', 'zipCode', 'street', 'number', 'complement', 'district', 'city', 'state'] as const;
type Payer = { [K in (typeof PAYER_FIELDS)[number]]: string | null };
const isComplete = (p: Payer | undefined | null) => !!p && PAYER_FIELDS.every((f) => f === 'complement' || !!p[f]);

const dueText = sql<string>`to_char(due_date, 'YYYY-MM-DD')`;

@Injectable()
export class BillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Mensalidades');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly calebe: CalebePayClient,
  ) {}

  onModuleInit() {
    if (process.env.BILLING_WORKER === 'off') return;
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    void this.run();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private get db() {
    return this.database.db;
  }

  // ------------------------------------------------------------- rotina

  /** Gera as faturas que estão para vencer e confere as que têm cobrança aberta (caso um aviso se perca). */
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      await this.issueDue();
      if (this.calebe.configured) {
        const open = await this.db.selectFrom('billingInvoices').select('id').where('status', '=', 'open').where('checkoutId', 'is not', null).where('livemode', '=', this.calebe.livemode).orderBy('syncedAt').limit(100).execute();
        for (const i of open) await this.sync(i.id).catch((e) => this.logger.warn(`fatura ${i.id}: ${(e as Error).message}`));
      }
    } catch (e) {
      this.logger.warn((e as Error).message);
    } finally {
      this.running = false;
    }
  }

  private async issueDue() {
    const limit = addDays(todayBr(), ISSUE_DAYS_BEFORE);
    const accounts = await this.db.selectFrom('billingAccounts').select('tenantId').where('enabled', '=', true).where('nextDueDate', '<=', sql<Date>`${limit}::date`).execute();
    for (const a of accounts) await this.issueFor(a.tenantId, limit).catch((e) => this.logger.warn(`cliente ${a.tenantId}: ${(e as Error).message}`));
  }

  /** O vencimento só anda junto com a fatura, na mesma transação: não repete nem pula mês. */
  private async issueFor(tenantId: string, limit: string) {
    const price = await this.priceOf(tenantId);
    await this.db.transaction().execute(async (trx) => {
      const a = await trx
        .selectFrom('billingAccounts')
        .select(['dueDay', 'enabled', sql<string | null>`to_char(next_due_date, 'YYYY-MM-DD')`.as('next')])
        .where('tenantId', '=', tenantId)
        .forUpdate()
        .executeTakeFirst();
      if (!a?.enabled || !a.next) return;
      let next = a.next;
      while (next <= limit) {
        // sem valor, desativado ou de revenda: o mês passa sem fatura
        if (price.billable)
          await trx
            .insertInto('billingInvoices')
            .values({ tenantId, kind: 'monthly', description: `Mensalidade de ${monthLabel(next)}`, dueDate: next, amountCents: price.totalCents })
            .onConflict((oc) => oc.columns(['tenantId', 'dueDate']).where('kind', '=', 'monthly').where('status', '<>', 'cancelled').doNothing())
            .execute();
        next = nextMonth(next, a.dueDay);
      }
      await trx.updateTable('billingAccounts').set({ nextDueDate: next }).where('tenantId', '=', tenantId).execute();
    });
  }

  private async priceOf(tenantId: string) {
    const [t, settings, stores] = await Promise.all([
      this.db.selectFrom('tenants').select(['isActive', 'resellerId', 'monthlyPriceCents']).where('id', '=', tenantId).executeTakeFirst(),
      this.db.selectFrom('platformSettings').select('directPriceCents').executeTakeFirstOrThrow(),
      this.database.withTenant({ tenantId }, (trx) => trx.selectFrom('stores').select((eb) => eb.fn.countAll<string>().as('n')).where('isActive', '=', true).executeTakeFirstOrThrow()),
    ]);
    if (!t) throw new NotFoundException('Cliente não encontrado');
    const priceCents = t.monthlyPriceCents ?? settings.directPriceCents;
    const totalCents = priceCents * Math.max(1, Number(stores.n));
    return { totalCents, resellerId: t.resellerId, billable: t.isActive && !t.resellerId && totalCents > 0 };
  }

  // -------------------------------------------------------------- pagador

  private payerRow(tenantId: string) {
    return this.db.selectFrom('billingAccounts').select(PAYER_FIELDS).where('tenantId', '=', tenantId).executeTakeFirst();
  }

  /** Dados salvos ou, no que falta, uma sugestão do cadastro (dono e primeira loja). */
  async payer(tenantId: string) {
    const [saved, tenant, base] = await Promise.all([
      this.payerRow(tenantId),
      this.db.selectFrom('tenants').select('document').where('id', '=', tenantId).executeTakeFirst(),
      this.database.withTenant({ tenantId }, async (trx) => ({
        owner: await trx.selectFrom('users').select(['name', 'email', 'phone']).where('role', '=', 'owner').where('isActive', '=', true).orderBy('createdAt').executeTakeFirst(),
        store: await trx.selectFrom('stores').select(['zipCode', 'street', 'number', 'complement', 'neighborhood', 'city', 'state']).where('isActive', '=', true).orderBy('createdAt').executeTakeFirst(),
      })),
    ]);
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    const ready = isComplete(saved);
    if (ready) return { ready, payer: saved! };
    const { owner, store } = base;
    const guess: Payer = {
      legalName: owner?.name ?? null,
      document: tenant.document,
      email: owner?.email ?? null,
      phone: owner?.phone?.replace(/^55(?=\d{10,11}$)/, '') ?? null,
      zipCode: store?.zipCode ?? null,
      street: store?.street ?? null,
      number: store?.number ?? null,
      complement: store?.complement ?? null,
      district: store?.neighborhood ?? null,
      city: store?.city ?? null,
      state: store?.state ?? null,
    };
    return { ready, payer: Object.fromEntries(PAYER_FIELDS.map((f) => [f, saved?.[f] ?? guess[f]])) as Payer };
  }

  async setPayer(tenantId: string, dto: PayerDto) {
    const values = { ...dto, complement: dto.complement ?? null };
    await this.db
      .insertInto('billingAccounts')
      .values({ tenantId, ...values })
      .onConflict((oc) => oc.column('tenantId').doUpdateSet(values))
      .execute();
    return this.payer(tenantId);
  }

  // ------------------------------------------------------------- faturas

  private invoices() {
    return this.db
      .selectFrom('billingInvoices')
      .select(['id', 'number', 'tenantId', 'kind', 'description', dueText.as('dueDate'), 'amountCents', 'status', 'paidAt', 'paidWith', 'note', 'livemode', 'chargeMethod', 'chargeStatus', 'createdAt']);
  }

  private async invoice(id: string, tenantId?: string) {
    const row = await this.db
      .selectFrom('billingInvoices')
      .selectAll()
      .select([dueText.as('due'), sql<string | null>`to_char(checkout_until, 'YYYY-MM-DD')`.as('until')])
      .where('id', '=', id)
      .$if(!!tenantId, (q) => q.where('tenantId', '=', tenantId!))
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Fatura não encontrada');
    return row;
  }

  private reference = (i: { id: string; number: number }) => `OXE-${i.number}-${i.id.slice(0, 8)}`;

  /** Traz do Calebe Pay a situação da fatura. É sempre a consulta que dá baixa, nunca o conteúdo do aviso. */
  async sync(id: string) {
    const i = await this.invoice(id);
    if (!i.checkoutId) return;
    const all = (await this.calebe.transactions(this.reference(i))).filter((t) => t.livemode === this.calebe.livemode);
    const latest = [...all].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const paid = latest.filter((t) => t.status === 'paid' && t.amount >= i.amountCents);
    const pick: CalebeTransaction | undefined = paid[0] ?? latest.find((t) => LIVE.includes(t.status)) ?? latest[0];
    const charge = {
      syncedAt: new Date(),
      ...(pick ? { transactionId: pick.id, chargeMethod: pick.method, chargeStatus: pick.status, documentUrl: pick.document_url ?? null } : {}),
    };
    const warn = (text: string) => (i.note?.includes(text) ? i.note : [i.note, text].filter(Boolean).join(' · ').slice(0, 500));
    if (paid.length && i.status !== 'paid') {
      const method = pick!.paid_with ?? pick!.method;
      await this.db
        .updateTable('billingInvoices')
        .set({
          ...charge,
          status: 'paid',
          livemode: pick!.livemode,
          paidWith: method === 'boleto' || method === 'credit_card' ? method : 'pix',
          paidAt: pick!.paid_on ? new Date(`${pick!.paid_on}T12:00:00-03:00`) : new Date(pick!.updated_at),
          ...(i.status === 'cancelled' ? { note: warn('Paga depois de cancelada') } : {}),
        })
        .where('id', '=', id)
        .where('status', '<>', 'paid')
        .execute();
      return;
    }
    const twice = paid.length > 1 || (paid.length > 0 && i.paidWith === 'manual');
    await this.db
      .updateTable('billingInvoices')
      .set({ ...charge, ...(twice ? { note: warn('Paga duas vezes: confira no Calebe Pay') } : {}) })
      .where('id', '=', id)
      .execute();
  }

  /**
   * Link para pagar. Reaproveita o que já existe e só cria outro quando o anterior não pode mais ser pago:
   * o Calebe Pay não deixa cancelar pela API, e dois links abertos seriam dois pagamentos possíveis.
   */
  async paymentLink(id: string, tenantId?: string): Promise<{ url: string } | { paid: true }> {
    let i = await this.invoice(id, tenantId);
    if (i.status === 'open' && i.checkoutId && i.livemode === this.calebe.livemode) {
      await this.sync(id);
      i = await this.invoice(id, tenantId);
    }
    if (i.status === 'paid') return { paid: true };
    if (i.status === 'cancelled') throw new ConflictException('Esta fatura foi cancelada');
    if (!this.calebe.configured) throw new ServiceUnavailableException('O pagamento online ainda não está ligado. Fale com a nossa equipe.');

    const today = todayBr();
    if (i.checkoutId && i.checkoutUrl && i.livemode === this.calebe.livemode) {
      const live = LIVE.includes(i.chargeStatus ?? '');
      if (live && i.chargeMethod === 'boleto' && i.documentUrl) return { url: i.documentUrl };
      if (i.until! >= today) {
        const checkout = await this.calebe.checkout(i.checkoutId);
        if (checkout.status !== 'failed' && checkout.status !== 'expired') return { url: i.checkoutUrl };
      }
      if (live) throw new ConflictException('Há um pagamento desta fatura em confirmação. Espere alguns minutos e tente de novo.');
    }

    const saved = await this.payerRow(i.tenantId);
    if (!saved || !isComplete(saved)) throw new BadRequestException('Faltam os dados de cobrança: nome, CPF ou CNPJ, e-mail, telefone e endereço.');
    const until = i.due > today ? i.due : today;
    const attempt = i.attempt + 1;
    const hook = this.publicUrl(process.env.PUBLIC_API_URL);
    const app = this.publicUrl(process.env.APP_URL);
    const body = {
      amount: i.amountCents,
      reference: this.reference(i),
      description: `${i.description} - Oxe Delivery`,
      methods: ['pix', 'boleto'],
      due_date: until,
      customer: {
        name: saved.legalName,
        document: saved.document,
        email: saved.email,
        phone: saved.phone,
        address: { zip_code: saved.zipCode, street: saved.street, number: saved.number, ...(saved.complement ? { complement: saved.complement } : {}), district: saved.district, city: saved.city, state: saved.state },
      },
      boleto: { cancel_after_due: true, days_before_cancel: BOLETO_DAYS_AFTER },
      ...(hook ? { callback_url: `${hook}/public/billing/calebepay` } : {}),
      ...(app ? { return_url: `${app}/painel/mensalidade` } : {}),
    };
    // dois toques no botão mandam a mesma chave: o Calebe Pay devolve o mesmo link
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
    const checkout = await this.calebe.createCheckout(body, `${i.id}-${attempt}-${hash}`);
    await this.db
      .updateTable('billingInvoices')
      .set({ attempt, checkoutId: checkout.id, checkoutUrl: checkout.checkout_url, checkoutUntil: until, livemode: checkout.livemode, transactionId: null, chargeMethod: null, chargeStatus: null, documentUrl: null })
      .where('id', '=', id)
      .execute();
    return { url: checkout.checkout_url };
  }

  /** O Calebe Pay só aceita endereço público com https (no computador de desenvolvimento, vai sem). */
  private publicUrl(v: string | undefined) {
    const url = v?.trim().replace(/\/$/, '') ?? '';
    return /^https:\/\/(?!localhost|127\.)/.test(url) ? url : null;
  }

  /** Aviso do Calebe Pay: só diz qual fatura conferir. */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    if (!this.calebe.webhookReady) throw new ServiceUnavailableException();
    if (!this.calebe.validSignature(raw, signature)) throw new BadRequestException('Assinatura inválida');
    const event = JSON.parse(raw!.toString('utf8')) as { data?: { reference?: unknown } };
    const m = /^OXE-(\d{1,9})-([0-9a-f]{8})$/.exec(String(event.data?.reference ?? ''));
    if (!m) return;
    const row = await this.db.selectFrom('billingInvoices').select('id').where('number', '=', Number(m[1])).executeTakeFirst();
    // erro aqui vira resposta de falha, e o Calebe Pay tenta de novo
    if (row?.id.startsWith(m[2])) await this.sync(row.id);
  }

  // ------------------------------------------------------------- lojista

  /** Para o menu e o aviso do painel: leve, sem consultar o Calebe Pay. */
  async tenantStatus(tenantId: string) {
    const [account, list] = await Promise.all([
      this.db.selectFrom('billingAccounts').select('enabled').where('tenantId', '=', tenantId).executeTakeFirst(),
      this.db.selectFrom('billingInvoices').select(['status', dueText.as('dueDate'), 'amountCents', 'description']).where('tenantId', '=', tenantId).where('status', '<>', 'cancelled').orderBy('dueDate').execute(),
    ]);
    const today = todayBr();
    const open = list.filter((i) => i.status === 'open');
    return { visible: !!account?.enabled || list.length > 0, next: open[0] ?? null, overdue: open.filter((i) => i.dueDate < today).length, today };
  }

  async tenantView(tenantId: string) {
    if (this.calebe.configured) {
      const stale = await this.db
        .selectFrom('billingInvoices')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('status', '=', 'open')
        .where('checkoutId', 'is not', null)
        .where('livemode', '=', this.calebe.livemode)
        .where((eb) => eb.or([eb('syncedAt', 'is', null), eb('syncedAt', '<', new Date(Date.now() - SYNC_EVERY_MS))]))
        .limit(5)
        .execute();
      await Promise.all(stale.map((i) => this.sync(i.id).catch((e) => this.logger.warn((e as Error).message))));
    }
    const [invoices, payer, account] = await Promise.all([
      this.invoices().where('tenantId', '=', tenantId).where('status', '<>', 'cancelled').orderBy('dueDate', 'desc').limit(60).execute(),
      this.payer(tenantId),
      this.db.selectFrom('billingAccounts').select(['enabled', 'dueDay', sql<string | null>`to_char(next_due_date, 'YYYY-MM-DD')`.as('nextDueDate')]).where('tenantId', '=', tenantId).executeTakeFirst(),
    ]);
    // a anotação é interna da plataforma
    return { today: todayBr(), canPay: this.calebe.configured, invoices: invoices.map(({ note: _, ...i }) => i), account: account ?? null, ...payer };
  }

  // --------------------------------------------------------- super admin

  async overview() {
    const today = todayBr();
    const [invoices, tenants, accounts, settings, stats] = await Promise.all([
      this.db
        .selectFrom('billingInvoices as i')
        .innerJoin('tenants as t', 't.id', 'i.tenantId')
        .select(['i.id', 'i.number', 'i.tenantId', 't.name as tenantName', 'i.kind', 'i.description', sql<string>`to_char(i.due_date, 'YYYY-MM-DD')`.as('dueDate'), 'i.amountCents', 'i.status', 'i.paidAt', 'i.paidWith', 'i.note', 'i.livemode', 'i.chargeMethod', 'i.chargeStatus', 'i.createdAt'])
        .where((eb) => eb.or([eb('i.status', '=', 'open'), eb('i.dueDate', '>=', sql<Date>`${addDays(today, -365)}::date`)]))
        .orderBy('i.dueDate', 'desc')
        .orderBy('i.number', 'desc')
        .limit(2000)
        .execute(),
      this.db.selectFrom('tenants').select(['id', 'name', 'isActive', 'monthlyPriceCents']).where('resellerId', 'is', null).orderBy('name').execute(),
      this.db.selectFrom('billingAccounts').select([...PAYER_FIELDS, 'tenantId', 'enabled', 'dueDay', sql<string | null>`to_char(next_due_date, 'YYYY-MM-DD')`.as('nextDueDate')]).execute(),
      this.db.selectFrom('platformSettings').select('directPriceCents').executeTakeFirstOrThrow(),
      sql<{ tenantId: string; stores: number }>`SELECT tenant_id, stores FROM platform_tenant_stats()`.execute(this.db),
    ]);
    const byTenant = new Map(accounts.map((a) => [a.tenantId, a]));
    const stores = new Map(stats.rows.map((s) => [s.tenantId, s.stores]));
    return {
      today,
      gateway: { configured: this.calebe.configured, livemode: this.calebe.livemode, webhook: this.calebe.webhookReady },
      invoices,
      clients: tenants.map((t) => {
        const a = byTenant.get(t.id);
        return {
          id: t.id,
          name: t.name,
          isActive: t.isActive,
          totalCents: (t.monthlyPriceCents ?? settings.directPriceCents) * Math.max(1, stores.get(t.id) ?? 0),
          enabled: !!a?.enabled,
          nextDueDate: a?.enabled ? a.nextDueDate : null,
          payerReady: isComplete(a),
        };
      }),
    };
  }

  async setAccount(tenantId: string, dto: BillingAccountDto) {
    if (dto.enabled) {
      const price = await this.priceOf(tenantId);
      if (price.resellerId) throw new BadRequestException('Cliente de revenda ainda não é cobrado por aqui');
      if (!price.totalCents) throw new BadRequestException('Defina o valor da mensalidade deste cliente antes de ligar a cobrança');
      if (!dto.nextDueDate) throw new BadRequestException('Informe o vencimento da próxima fatura');
      if (dto.nextDueDate < todayBr()) throw new BadRequestException('O vencimento não pode ser no passado');
    }
    const values = dto.enabled ? { enabled: true, nextDueDate: dto.nextDueDate!, dueDay: Number(dto.nextDueDate!.slice(8)) } : { enabled: false };
    await this.db
      .insertInto('billingAccounts')
      .values({ tenantId, ...values })
      .onConflict((oc) => oc.column('tenantId').doUpdateSet(values))
      .execute();
    // vencimento dentro de 5 dias: a fatura já aparece
    if (dto.enabled) await this.issueFor(tenantId, addDays(todayBr(), ISSUE_DAYS_BEFORE));
    return { ok: true };
  }

  async createInvoice(tenantId: string, dto: CreateInvoiceDto) {
    const t = await this.db.selectFrom('tenants').select('resellerId').where('id', '=', tenantId).executeTakeFirst();
    if (!t) throw new NotFoundException('Cliente não encontrado');
    if (t.resellerId) throw new BadRequestException('Cliente de revenda ainda não é cobrado por aqui');
    if (dto.dueDate < todayBr()) throw new BadRequestException('O vencimento não pode ser no passado');
    return this.db.insertInto('billingInvoices').values({ tenantId, kind: 'single', ...dto }).returning('id').executeTakeFirstOrThrow();
  }

  /** Antes de cancelar ou marcar como paga: se o cliente já pagou, a baixa vale mais. */
  private async openOne(id: string) {
    let i = await this.invoice(id);
    if (i.status === 'open' && i.checkoutId && this.calebe.configured && i.livemode === this.calebe.livemode) {
      await this.sync(id);
      i = await this.invoice(id);
    }
    if (i.status === 'paid') throw new ConflictException('Esta fatura já está paga');
    if (i.status === 'cancelled') throw new ConflictException('Esta fatura foi cancelada');
    return i;
  }

  async cancel(id: string) {
    await this.openOne(id);
    await this.db.updateTable('billingInvoices').set({ status: 'cancelled' }).where('id', '=', id).where('status', '=', 'open').execute();
    return { ok: true };
  }

  async markPaid(id: string, dto: MarkPaidDto) {
    if (dto.paidOn > todayBr()) throw new BadRequestException('A data do pagamento não pode ser no futuro');
    await this.openOne(id);
    await this.db
      .updateTable('billingInvoices')
      .set({ status: 'paid', paidWith: 'manual', paidAt: new Date(`${dto.paidOn}T12:00:00-03:00`), note: dto.note ?? null })
      .where('id', '=', id)
      .where('status', '=', 'open')
      .execute();
    return { ok: true };
  }

  /** Desfaz só a baixa feita à mão. */
  async reopen(id: string) {
    const r = await this.db.updateTable('billingInvoices').set({ status: 'open', paidWith: null, paidAt: null }).where('id', '=', id).where('status', '=', 'paid').where('paidWith', '=', 'manual').executeTakeFirst();
    if (!r.numUpdatedRows) throw new ConflictException('Só dá para desfazer o pagamento marcado à mão');
    return { ok: true };
  }
}
