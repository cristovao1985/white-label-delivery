import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { AccountEmailsService } from '../auth/account-emails.service';
import { DatabaseService } from '../db/database.service';
import { sql } from 'kysely';
import { insertNeighborhoods } from '../stores/neighborhoods';
import { normalizePhone } from '../common/phone';
import { RESERVED_SLUGS } from '../common/reserved-slugs';
import { byTenantKey, rootDomain } from '../common/tenant-key';
import { ApproveRequestDto, CreateClientDto, LoginCodeDto, OwnerLoginDto, PlatformLoginDto, SignupRequestDto, UpdateRequestDto } from './platform.dto';
import { Actor, billing, ResellersService, temporaryPassword } from './resellers.service';
import { TwoFactorService } from './two-factor.service';

/** Colunas de quem agiu no histórico de acessos: administrador ou revendedor. */
const who = (actor: Actor) => ('adminId' in actor ? { adminId: actor.adminId } : { resellerId: actor.resellerId });
const via = (actor: Actor) => ('adminId' in actor ? 'pela plataforma' : 'pela revenda');

/** Duração da sessão de suporte no painel do cliente. */
const SUPPORT_HOURS = 2;

const REQUEST_COLUMNS = [
  'id',
  'businessName',
  'contactName',
  'email',
  'phone',
  'city',
  'state',
  'segment',
  'storesCount',
  'message',
  'status',
  'notes',
  'tenantId',
  'createdAt',
  'updatedAt',
  'menuUrl',
  'menuPlatform',
  'neighborhoods',
] as const;

@Injectable()
export class PlatformService {
  private readonly logger = new Logger('Platform');

  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
    private readonly twoFactor: TwoFactorService,
    private readonly emails: AccountEmailsService,
    private readonly resellers: ResellersService,
  ) {}

  // ------------------------------------------------------- formulário público

  /** Guarda a solicitação. Robôs (campo escondido preenchido) recebem "ok" e nada é gravado. */
  async createRequest(dto: SignupRequestDto) {
    if (dto.website) return { ok: true };
    const { website: _w, ...data } = dto;
    // a mesma pessoa reenviando: atualiza a solicitação aberta em vez de duplicar
    const open = await this.database.db
      .selectFrom('signupRequests')
      .select('id')
      .where('email', '=', data.email.toLowerCase())
      .where('status', 'in', ['new', 'contacted'])
      .executeTakeFirst();
    const values = {
      ...data,
      email: data.email.toLowerCase(),
      message: data.message || null,
      logoUrl: data.logoUrl || null,
      menuUrl: data.menuUrl || null,
      menuPlatform: data.menuPlatform || null,
      neighborhoods: data.neighborhoods ?? null,
    };
    if (open) await this.database.db.updateTable('signupRequests').set(values).where('id', '=', open.id).execute();
    else {
      await this.database.db.insertInto('signupRequests').values(values).execute();
      // sem esperar: o formulário não depende do servidor de e-mail
      this.emails.sendSignupNotice(values).catch((e: Error) => this.logger.error(`Aviso de nova solicitação falhou: ${e.message}`));
      this.emails.sendSignupReceived(values).catch((e: Error) => this.logger.error(`Confirmação da solicitação falhou: ${e.message}`));
    }
    return { ok: true };
  }

  // --------------------------------------------------------------- login

  async login(dto: PlatformLoginDto) {
    const admin = await this.database.db
      .selectFrom('platformAdmins')
      .select(['id', 'passwordHash'])
      .where('email', '=', dto.email.toLowerCase())
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!admin || !(await bcrypt.compare(dto.password, admin.passwordHash))) throw new UnauthorizedException('Credenciais inválidas');
    if ((await this.twoFactor.state(admin.id)).enabled) return { challenge: await this.twoFactor.challenge(admin.id) };
    return this.enter(admin.id);
  }

  /** 2ª etapa: o código do aplicativo autenticador. */
  async loginCode(dto: LoginCodeDto) {
    return this.enter(await this.twoFactor.passChallenge(dto.challenge, dto.code));
  }

  private async enter(adminId: string) {
    const { name } = await this.database.db.updateTable('platformAdmins').set({ lastLoginAt: new Date() }).where('id', '=', adminId).returning('name').executeTakeFirstOrThrow();
    return { accessToken: await this.twoFactor.session(adminId), name };
  }

  me(adminId: string) {
    return this.database.db.selectFrom('platformAdmins').select(['id', 'name', 'email']).where('id', '=', adminId).executeTakeFirstOrThrow();
  }

  // ---------------------------------------------------------- solicitações

  listRequests(status?: string) {
    // a logo (pode ser grande) vem à parte, em requestLogo; a lista só diz se tem
    let q = this.database.db
      .selectFrom('signupRequests')
      .select(REQUEST_COLUMNS)
      .select(sql<boolean>`logo_url is not null`.as('hasLogo'))
      .orderBy('createdAt', 'desc')
      .limit(500);
    if (status) q = q.where('status', '=', status as never);
    return q.execute();
  }

  /** Logo enviada no formulário (imagem ou link). */
  async requestLogo(id: string) {
    const r = await this.database.db.selectFrom('signupRequests').select('logoUrl').where('id', '=', id).executeTakeFirst();
    if (!r) throw new NotFoundException('Solicitação não encontrada');
    return { logoUrl: r.logoUrl };
  }

  async counts() {
    const rows = await this.database.db
      .selectFrom('signupRequests')
      .select(['status', (eb) => eb.fn.countAll<string>().as('n')])
      .groupBy('status')
      .execute();
    return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  }

  async updateRequest(adminId: string, id: string, dto: UpdateRequestDto) {
    if (dto.status === 'approved') throw new BadRequestException('Para aprovar, use "Criar conta"');
    const row = await this.database.db
      .updateTable('signupRequests')
      .set({ ...dto, handledBy: adminId })
      .where('id', '=', id)
      .returning(REQUEST_COLUMNS)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Solicitação não encontrada');
    return row;
  }

  /**
   * Cria o cliente a partir da solicitação: tenant, identidade visual e usuário dono com senha provisória.
   * A senha só é devolvida aqui, uma vez, para a plataforma repassar ao cliente (ele troca depois).
   */
  /** Cadastro completo pela plataforma: cliente, identidade, dono (troca a senha no 1º acesso) e a primeira loja. */
  async createClient(actor: Actor, dto: CreateClientDto) {
    // o revendedor só cria cliente para ele mesmo
    const resellerId = 'resellerId' in actor ? actor.resellerId : (dto.resellerId ?? null);
    const monthlyPriceCents = resellerId ? await this.resellers.checkedPrice(resellerId, dto.monthlyPriceCents) : (dto.monthlyPriceCents ?? null);
    if (RESERVED_SLUGS.has(dto.slug)) throw new BadRequestException('Este endereço é reservado da plataforma');
    const taken = await this.database.db.selectFrom('tenants').select('id').where(byTenantKey(dto.slug)).executeTakeFirst();
    if (taken) throw new ConflictException('Este endereço já está em uso');

    const ownerPhone = normalizePhone(dto.phone);
    if (!ownerPhone) throw new BadRequestException('Informe o WhatsApp do responsável com DDD');
    const ownerEmail = dto.ownerEmail?.toLowerCase() ?? null;

    const { latitude, longitude, ...store } = dto.store;
    const tenantId = randomUUID();
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const result = await this.database.withTenant({ tenantId }, async (trx) => {
      await trx.insertInto('tenants').values({ id: tenantId, name: dto.businessName, slug: dto.slug, resellerId, monthlyPriceCents }).execute();
      await trx.insertInto('tenantBranding').values({ tenantId, displayName: dto.businessName }).execute();
      const owner = await trx
        .insertInto('users')
        .values({ tenantId, name: dto.ownerName, email: ownerEmail, phone: ownerPhone, passwordHash, role: 'owner', mustChangePassword: true })
        .returning(['id', 'name', 'email', 'phone'])
        .executeTakeFirstOrThrow();
      const created = await trx
        .insertInto('stores')
        .values({ ...store, state: store.state.toUpperCase(), tenantId, location: sql`ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography` })
        .returning(['id', 'name', 'slug'])
        .executeTakeFirstOrThrow();
      if (dto.hours?.length) {
        await trx
          .insertInto('storeOpeningHours')
          .values(dto.hours.map((h) => ({ tenantId, storeId: created.id, weekday: h.weekday, opensAt: h.opensAt, closesAt: h.closesAt })))
          .execute();
      }
      if (dto.neighborhoods) await insertNeighborhoods(trx, { tenantId, storeId: created.id, city: store.city, ...dto.neighborhoods });
      // fica registrado junto das solicitações (contato, cidade, segmento) como já aprovado
      await trx
        .insertInto('signupRequests')
        .values({
          businessName: dto.businessName,
          contactName: dto.ownerName,
          email: ownerEmail,
          phone: dto.phone,
          city: store.city,
          state: store.state.toUpperCase(),
          segment: dto.segment,
          message: `Cadastrado ${via(actor)}`,
          notes: dto.notes ?? null,
          status: 'approved',
          tenantId,
          handledBy: 'adminId' in actor ? actor.adminId : null,
        })
        .execute();
      return { owner, store: created };
    });
    const { owner } = result;
    const emailSent =
      dto.sendWelcomeEmail === false || !owner.email ? false : await this.emails.sendWelcome({ id: tenantId, slug: dto.slug, name: dto.businessName }, { ...owner, email: owner.email });
    return { tenantId, slug: dto.slug, ownerEmail: owner.email, ownerPhone: owner.phone, store: result.store, emailSent };
  }

  async approve(adminId: string, id: string, dto: ApproveRequestDto) {
    const request = await this.database.db.selectFrom('signupRequests').select(['id', 'status', 'phone', 'logoUrl']).where('id', '=', id).executeTakeFirst();
    if (!request) throw new NotFoundException('Solicitação não encontrada');
    if (request.status === 'approved') throw new ConflictException('Esta solicitação já virou cliente');
    if (RESERVED_SLUGS.has(dto.slug)) throw new BadRequestException('Este endereço é reservado da plataforma');
    const taken = await this.database.db.selectFrom('tenants').select('id').where(byTenantKey(dto.slug)).executeTakeFirst();
    if (taken) throw new ConflictException('Este endereço já está em uso');

    const tenantId = randomUUID();
    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const owner = await this.database.withTenant({ tenantId }, async (trx) => {
      await trx.insertInto('tenants').values({ id: tenantId, name: dto.businessName, slug: dto.slug }).execute();
      // a logo do formulário já vai para a identidade visual
      await trx.insertInto('tenantBranding').values({ tenantId, displayName: dto.businessName, logoUrl: request.logoUrl ?? null }).execute();
      const u = await trx
        .insertInto('users')
        .values({ tenantId, name: dto.ownerName, email: dto.ownerEmail.toLowerCase(), phone: normalizePhone(request.phone), passwordHash, role: 'owner', mustChangePassword: true })
        .returning(['id', 'name', 'email'])
        .executeTakeFirstOrThrow();
      await trx.updateTable('signupRequests').set({ status: 'approved', tenantId, handledBy: adminId }).where('id', '=', id).execute();
      return u;
    });
    // boas-vindas com link para o dono criar a própria senha (a provisória continua valendo até ele trocar)
    const emailSent = await this.emails.sendWelcome({ id: tenantId, slug: dto.slug, name: dto.businessName }, { ...owner, email: owner.email ?? dto.ownerEmail });
    return { tenantId, slug: dto.slug, ownerEmail: owner.email, temporaryPassword: password, emailSent };
  }

  // -------------------------------------------------------------- clientes

  /** Clientes com o movimento e a mensalidade. Com revendedor, só os dele. */
  async listTenants(resellerId?: string) {
    const stats = sql<{ tenantId: string; stores: number; orders30d: number; lastOrderAt: Date | null; modules: string[]; city: string | null; state: string | null }>`
      SELECT tenant_id, stores, orders_30d AS "orders30d", last_order_at, modules, city, state FROM platform_tenant_stats()`.execute(this.database.db);
    const list = await this.database.db
      .selectFrom('tenants as t')
      .leftJoin('signupRequests as r', 'r.tenantId', 't.id')
      .select(['t.id', 't.name', 't.slug', 't.customDomain', 't.isActive', 't.platformBlocked', 't.resellerId', 't.monthlyPriceCents', 't.createdAt', 'r.contactName', 'r.phone', 'r.city', 'r.state', 'r.segment'])
      .$if(!!resellerId, (q) => q.where('t.resellerId', '=', resellerId!))
      .orderBy('t.createdAt', 'desc')
      .execute();
    const { settings, terms } = await this.resellers.termsById();
    const byId = new Map((await stats).rows.map((s) => [s.tenantId, s]));
    return list.map((t) => {
      const s = byId.get(t.id);
      // sem formulário de cadastro, vale a cidade da loja
      const place = t.city ? { city: t.city, state: t.state } : { city: s?.city ?? null, state: s?.state ?? null };
      const term = t.resellerId ? (terms.get(t.resellerId) ?? null) : null;
      const price = t.monthlyPriceCents ?? (term ? term.minPriceCents : settings.directPriceCents);
      return { ...t, ...place, billing: billing(price, s?.stores ?? 0, term), stores: s?.stores ?? 0, orders30d: s?.orders30d ?? 0, lastOrderAt: s?.lastOrderAt ?? null, modules: s?.modules ?? [] };
    });
  }

  /**
   * Acesso de suporte: sessão de 2 horas no painel do cliente, como o dono, marcada com o administrador (imp).
   * Fica registrada em platform_access_log. O painel mostra o aviso de "modo suporte".
   */
  async supportAccess(actor: Actor, tenantId: string, reason?: string) {
    const tenant = await this.database.db.selectFrom('tenants').select(['id', 'name', 'slug']).where('id', '=', tenantId).executeTakeFirst();
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    // usa o usuário dono para que o que for feito (ex.: pedido lançado) aponte para um usuário do cliente
    const owner = await this.database.withTenant({ tenantId }, (trx) =>
      trx.selectFrom('users').select('id').where('role', '=', 'owner').where('isActive', '=', true).orderBy('createdAt').executeTakeFirst(),
    );
    if (!owner) throw new ConflictException('Este cliente não tem um usuário dono ativo');
    const expiresAt = new Date(Date.now() + SUPPORT_HOURS * 3600_000);
    await this.database.db.insertInto('platformAccessLog').values({ ...who(actor), tenantId, reason: reason || null, expiresAt }).execute();
    const accessToken = await this.jwt.signAsync({ sub: owner.id, tid: tenantId, role: 'owner', ...('adminId' in actor ? { imp: actor.adminId } : { imp: actor.resellerId, rsl: actor.resellerId }) }, { expiresIn: `${SUPPORT_HOURS}h` });
    return { accessToken, tenantName: tenant.name, slug: tenant.slug, expiresAt };
  }

  /**
   * Senha nova para o dono do cliente (quem perdeu o acesso ao e-mail). Mostrada uma única vez.
   * Fica registrada no histórico de acessos da plataforma.
   */
  async resetOwnerPassword(actor: Actor, tenantId: string) {
    const tenant = await this.database.db.selectFrom('tenants').select(['id', 'name', 'slug']).where('id', '=', tenantId).executeTakeFirst();
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const owner = await this.database.withTenant({ tenantId }, (trx) =>
      trx
        .updateTable('users')
        .set({ passwordHash, mustChangePassword: true })
        .where('id', '=', (eb) =>
          eb.selectFrom('users').select('id').where('role', '=', 'owner').where('isActive', '=', true).orderBy('createdAt').limit(1),
        )
        .returning(['name', 'email', 'phone'])
        .executeTakeFirst(),
    );
    if (!owner) throw new ConflictException('Este cliente não tem um usuário dono ativo');
    await this.database.db
      .insertInto('platformAccessLog')
      .values({ ...who(actor), tenantId, reason: `Senha do dono redefinida ${via(actor)}`, expiresAt: new Date() })
      .execute();
    return { tenantName: tenant.name, slug: tenant.slug, ownerName: owner.name, ownerEmail: owner.email, ownerPhone: owner.phone, temporaryPassword: password };
  }

  /** Dono atual do cliente (para a tela "Alterar login"). */
  private owner(tenantId: string) {
    return this.database.withTenant({ tenantId }, (trx) =>
      trx.selectFrom('users').select(['id', 'name', 'email', 'phone']).where('role', '=', 'owner').where('isActive', '=', true).orderBy('createdAt').executeTakeFirst(),
    );
  }

  async getOwnerLogin(tenantId: string) {
    const owner = await this.owner(tenantId);
    if (!owner) throw new ConflictException('Este cliente não tem um usuário dono ativo');
    return { name: owner.name, email: owner.email, phone: owner.phone };
  }

  /**
   * Troca o e-mail e/ou o WhatsApp com que o dono entra no painel (pedido do cliente ao suporte).
   * A senha continua a mesma. Fica registrado no histórico de acessos da plataforma.
   */
  async setOwnerLogin(actor: Actor, tenantId: string, dto: OwnerLoginDto) {
    const tenant = await this.database.db.selectFrom('tenants').select('id').where('id', '=', tenantId).executeTakeFirst();
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    const email = dto.email?.toLowerCase() ?? null;
    const phone = dto.phone ? normalizePhone(dto.phone) : null;
    if (dto.phone && !phone) throw new BadRequestException('Informe o WhatsApp com DDD');
    if (!email && !phone) throw new BadRequestException('Informe o e-mail ou o WhatsApp: é o login do dono');

    const owner = await this.owner(tenantId);
    if (!owner) throw new ConflictException('Este cliente não tem um usuário dono ativo');
    if (email === owner.email && phone === owner.phone) return this.getOwnerLogin(tenantId);

    await this.database.withTenant({ tenantId }, async (trx) => {
      // e-mail e WhatsApp são o login: não podem ser de outra pessoa da mesma marca
      const taken = await trx
        .selectFrom('users')
        .select(['email', 'phone'])
        .where('id', '!=', owner.id)
        .where((eb) => eb.or([...(email ? [eb('email', '=', email)] : []), ...(phone ? [eb('phone', '=', phone)] : [])]))
        .executeTakeFirst();
      if (taken) {
        throw new ConflictException(
          email && taken.email === email ? 'Este e-mail já é o login de outra pessoa da equipe deste cliente' : 'Este WhatsApp já é o login de outra pessoa da equipe deste cliente',
        );
      }
      await trx.updateTable('users').set({ email, phone }).where('id', '=', owner.id).execute();
    });
    const changed = [email !== owner.email && 'e-mail', phone !== owner.phone && 'WhatsApp'].filter(Boolean).join(' e ');
    await this.database.db
      .insertInto('platformAccessLog')
      .values({ ...who(actor), tenantId, reason: `Login do dono alterado ${via(actor)} (${changed})`, expiresAt: new Date() })
      .execute();
    return this.getOwnerLogin(tenantId);
  }

  /** Últimos acessos de suporte ao cliente. */
  accessLog(tenantId: string) {
    return this.database.db
      .selectFrom('platformAccessLog as l')
      .leftJoin('platformAdmins as a', 'a.id', 'l.adminId')
      .leftJoin('resellers as v', 'v.id', 'l.resellerId')
      .select(['l.id', 'l.reason', 'l.createdAt', 'l.expiresAt', 'a.name as adminName', 'v.name as resellerName'])
      .where('l.tenantId', '=', tenantId)
      .orderBy('l.createdAt', 'desc')
      .limit(20)
      .execute();
  }

  async setTenantDomain(id: string, domain: string | null) {
    if (domain) {
      const root = rootDomain();
      if (root && domain === root) throw new BadRequestException('Este é o endereço da própria plataforma');
      // subdomínio da plataforma: pode ser mais curto que o endereço da loja, mas não uma página nossa nem o nome de outra loja
      if (root && domain.endsWith(`.${root}`)) {
        const name = domain.slice(0, -root.length - 1);
        if (RESERVED_SLUGS.has(name)) throw new BadRequestException('Este endereço é reservado da plataforma');
        const other = await this.database.db.selectFrom('tenants').select('id').where('slug', '=', name).where('id', '<>', id).executeTakeFirst();
        if (other) throw new ConflictException('Este endereço já é de outro cliente');
      }
      const taken = await this.database.db.selectFrom('tenants').select('id').where('customDomain', '=', domain).where('id', '<>', id).executeTakeFirst();
      if (taken) throw new ConflictException('Este endereço já é de outro cliente');
    }
    const row = await this.database.db.updateTable('tenants').set({ customDomain: domain }).where('id', '=', id).returning(['id', 'customDomain']).executeTakeFirst();
    if (!row) throw new NotFoundException('Cliente não encontrado');
    return row;
  }

  /** Desativado pela plataforma, só a plataforma reativa (o revendedor não passa por cima). */
  async setTenantActive(actor: Actor, id: string, isActive: boolean) {
    const admin = 'adminId' in actor;
    if (!admin && isActive) {
      const t = await this.database.db.selectFrom('tenants').select('platformBlocked').where('id', '=', id).executeTakeFirst();
      if (t?.platformBlocked) throw new ForbiddenException('Este cliente foi desativado pela plataforma. Fale com a nossa equipe para reativar.');
    }
    const row = await this.database.db
      .updateTable('tenants')
      .set({ isActive, ...(admin ? { platformBlocked: !isActive } : {}) }).where('id', '=', id).returning(['id', 'isActive']).executeTakeFirst();
    if (!row) throw new NotFoundException('Cliente não encontrado');
    return row;
  }

  /** Lojas do cliente com os apps de delivery liberados em cada uma (contratados à parte). */
  async tenantStores(tenantId: string) {
    const tenant = await this.database.db.selectFrom('tenants').select('id').where('id', '=', tenantId).executeTakeFirst();
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    const stores = await this.database.withTenant({ tenantId }, (trx) =>
      trx.selectFrom('stores').select(['id', 'name', 'slug', 'isActive']).orderBy('createdAt').execute(),
    );
    if (!stores.length) return [];
    const access = await this.database.db
      .selectFrom('storeIntegrationAccess')
      .select(['storeId', 'ifood', 'quero', 'ninetyNine', 'base87', 'kds', 'totem', 'paperTab', 'tv'])
      .where('tenantId', '=', tenantId)
      .execute();
    const byStore = new Map(access.map((a) => [a.storeId, a]));
    return stores.map((s) => {
      const a = byStore.get(s.id);
      return { ...s, ifood: a?.ifood ?? false, quero: a?.quero ?? false, ninetyNine: a?.ninetyNine ?? false, base87: a?.base87 ?? false, kds: a?.kds ?? false, totem: a?.totem ?? false, paperTab: a?.paperTab ?? false, tv: a?.tv ?? false };
    });
  }

  /** Libera ou bloqueia o iFood, a Quero e a 99Food numa loja. Bloqueado, os pedidos novos daquele app deixam de entrar. */
  async setStoreIntegrations(tenantId: string, storeId: string, dto: { ifood: boolean; quero: boolean; ninetyNine?: boolean; base87?: boolean; kds?: boolean; totem?: boolean; paperTab?: boolean; tv?: boolean }) {
    const store = await this.database.withTenant({ tenantId }, (trx) => trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst());
    if (!store) throw new NotFoundException('Loja não encontrada');
    await this.database.db
      .insertInto('storeIntegrationAccess')
      .values({ storeId, tenantId, ifood: dto.ifood, quero: dto.quero, ninetyNine: dto.ninetyNine ?? false, base87: dto.base87 ?? false, kds: dto.kds ?? false, totem: dto.totem ?? false, paperTab: dto.paperTab ?? false, tv: dto.tv ?? false })
      .onConflict((oc) =>
        oc.column('storeId').doUpdateSet({
          ifood: dto.ifood,
          quero: dto.quero,
          ...(dto.ninetyNine !== undefined ? { ninetyNine: dto.ninetyNine } : {}),
          ...(dto.base87 !== undefined ? { base87: dto.base87 } : {}),
          ...(dto.kds !== undefined ? { kds: dto.kds } : {}),
          ...(dto.totem !== undefined ? { totem: dto.totem } : {}),
          ...(dto.paperTab !== undefined ? { paperTab: dto.paperTab } : {}),
          ...(dto.tv !== undefined ? { tv: dto.tv } : {}),
          updatedAt: new Date(),
        }),
      )
      .execute();
    const row = await this.database.db
      .selectFrom('storeIntegrationAccess')
      .select(['ifood', 'quero', 'ninetyNine', 'base87', 'kds', 'totem', 'paperTab', 'tv'])
      .where('storeId', '=', storeId)
      .executeTakeFirstOrThrow();
    return { storeId, ...row };
  }
}
