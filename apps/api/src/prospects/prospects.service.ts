import { BadGatewayException, BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'kysely';
import { normalizePhone, phoneVariants } from '../common/phone';
import { DatabaseService } from '../db/database.service';
import type { CreateProspectDto, SearchProspectsDto, SuggestStoreDto, UpdateProspectDto } from './prospects.dto';
import { instagramUser, menuLink, ownedChecker, plain, type StoreContact } from './menu-link';

const PAGE = 20; // resultados por busca no Google Maps
const TIMEOUT_MS = 40_000;
const SUGGESTIONS_A_DAY = 300; // lojas indicadas por dia, somando todo mundo: segura um robô enchendo a lista

/** Um lugar no formato da SerpApi (só o que usamos). */
interface Place {
  title?: string;
  place_id?: string;
  type?: string;
  address?: string;
  phone?: string;
  website?: string;
  rating?: number;
  reviews?: number;
  gps_coordinates?: { latitude?: number; longitude?: number };
}

/** O mesmo lugar no formato do Serper, a busca reserva. */
interface SerperPlace {
  title?: string;
  placeId?: string;
  type?: string;
  category?: string;
  address?: string;
  phoneNumber?: string;
  website?: string;
  rating?: number;
  ratingCount?: number;
  latitude?: number;
  longitude?: number;
}

const fromSerper = (p: SerperPlace): Place => ({
  title: p.title,
  place_id: p.placeId,
  type: p.type ?? p.category,
  address: p.address,
  phone: p.phoneNumber,
  website: p.website,
  rating: p.rating,
  reviews: p.ratingCount,
  gps_coordinates: { latitude: p.latitude, longitude: p.longitude },
});

const cut = (s: string | undefined, max: number) => s?.trim().slice(0, max) || null;
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];

@Injectable()
export class ProspectsService {
  private readonly log = new Logger(ProspectsService.name);
  constructor(private readonly database: DatabaseService) {}

  private get key() {
    return process.env.SERPAPI_KEY?.trim() || '';
  }

  /** reserva: entra quando a SerpApi falha ou as buscas do mês acabam */
  private get serperKey() {
    return process.env.SERPER_KEY?.trim() || '';
  }

  private async serper(path: string, payload?: Record<string, unknown>, timeout = TIMEOUT_MS): Promise<{ [k: string]: unknown }> {
    const base = process.env.SERPER_URL?.trim() || 'https://google.serper.dev';
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: payload ? 'POST' : 'GET',
        headers: { 'X-API-KEY': this.serperKey, 'Content-Type': 'application/json' },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      this.log.warn(`Serper sem resposta: ${(e as Error).name}`);
      throw new BadGatewayException('O Serper não respondeu. Tente de novo em instantes.');
    }
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    if (res.ok) return body;
    const why = String(body.message ?? '').slice(0, 200);
    this.log.warn(`Serper respondeu ${res.status}: ${why}`);
    if (/credit/i.test(why)) throw new BadGatewayException('Os créditos do Serper acabaram.');
    if (res.status === 401 || res.status === 403) throw new BadGatewayException('O Serper recusou a chave. Confira SERPER_KEY na API.');
    throw new BadGatewayException('O Serper não conseguiu fazer esta busca.');
  }

  /** Uma página do Google Maps: pela SerpApi e, se ela falhar, pelo Serper. */
  private async places(q: string, start: number, ll: string | null): Promise<{ places: Place[]; reserve: string | null }> {
    let failed: string | null = null;
    if (this.key) {
      try {
        const body = await this.serp('/search.json', { engine: 'google_maps', type: 'search', q, hl: 'pt-br', gl: 'br', ...(ll ? { start: String(start), ll } : {}) });
        return { places: (body.local_results as Place[] | undefined) ?? [], reserve: null };
      } catch (e) {
        if (!this.serperKey) throw e;
        failed = (e as Error).message;
      }
    }
    try {
      const body = await this.serper('/maps', { q, hl: 'pt-br', gl: 'br', ...(ll ? { ll, page: Math.floor(start / PAGE) + 1 } : {}) });
      return { places: ((body.places as SerperPlace[] | undefined) ?? []).map(fromSerper), reserve: failed ?? '' };
    } catch (e) {
      throw failed ? new BadGatewayException(`${failed} A reserva também falhou: ${(e as Error).message}`) : e;
    }
  }

  private async serp(path: string, params: Record<string, string>, timeout = TIMEOUT_MS): Promise<{ error?: string; [k: string]: unknown }> {
    const base = process.env.SERPAPI_URL?.trim() || 'https://serpapi.com';
    let res: Response;
    try {
      res = await fetch(`${base}${path}?${new URLSearchParams({ ...params, api_key: this.key })}`, { signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      // o endereço leva a chave: registra só o motivo
      this.log.warn(`SerpApi sem resposta: ${(e as Error).name}`);
      throw new BadGatewayException('A SerpApi não respondeu. Tente de novo em instantes.');
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.status === 401) throw new BadGatewayException('A SerpApi recusou a chave. Confira SERPAPI_KEY na API.');
    if (res.status === 429) throw new BadGatewayException('As buscas da SerpApi acabaram, ou foram muitas na última hora.');
    if (!res.ok) {
      this.log.warn(`SerpApi respondeu ${res.status}: ${String(body.error ?? '').slice(0, 200)}`);
      throw new BadGatewayException('A SerpApi não conseguiu fazer esta busca.');
    }
    return body;
  }

  /** Buscas que ainda restam no plano (consultar não gasta). */
  async account() {
    const [a, b] = await Promise.all([
      this.key ? this.serp('/account.json', {}, 10_000).catch(() => null) : null,
      this.serperKey ? this.serper('/account', undefined, 10_000).catch(() => null) : null,
    ]);
    return {
      configured: !!(this.key || this.serperKey),
      searchesLeft: typeof a?.total_searches_left === 'number' ? a.total_searches_left : null,
      reserve: !!this.serperKey,
      reserveCredits: typeof b?.balance === 'number' ? b.balance : null,
    };
  }

  async list() {
    const { db } = this.database;
    const [rows, stores] = await Promise.all([
      db.selectFrom('prospects').selectAll().orderBy('reviews', 'desc').orderBy('name').limit(3000).execute(),
      sql<StoreContact>`SELECT * FROM platform_store_contacts()`.execute(db),
    ]);
    const owned = ownedChecker(stores.rows);
    return rows.map(({ phoneNorm, ...p }) => ({ ...p, ...(owned({ ...p, phoneNorm }) ? { kind: 'ours' as const, platform: null } : menuLink(p.website)), whatsapp: phoneNorm && phoneNorm.length === 13 && phoneNorm[4] === '9' ? phoneNorm : null }));
  }

  /** Uma página do Google Maps (20 lugares) = 1 busca do plano. Quem já está na lista é atualizado, sem perder situação e anotações. */
  async search(dto: SearchProspectsDto) {
    if (!this.key && !this.serperKey) throw new ServiceUnavailableException('Falta a chave da SerpApi (SERPAPI_KEY) na API.');
    const start = dto.start ?? 0;
    if (start && (dto.latitude === undefined || dto.longitude === undefined)) throw new BadRequestException('Faça a primeira busca antes de pedir mais resultados');
    const result = await this.places(`${dto.category} em ${dto.city}, ${dto.state}`, start, start ? `@${dto.latitude},${dto.longitude},13z` : null);
    const places = result.places.filter((p) => p.title && p.place_id);
    // o Google completa a lista com lugares de cidades vizinhas
    const here = places.filter((p) => !p.address || plain(p.address).includes(plain(dto.city)));

    const term = dto.category.toLocaleLowerCase('pt-BR');
    const { db } = this.database;
    let added = 0;
    for (const p of here) {
      const phoneNorm = normalizePhone(p.phone);
      const website = p.website && /^https?:\/\//i.test(p.website) ? p.website.slice(0, 1000) : null;
      const google = { name: p.title!.trim().slice(0, 200), category: cut(p.type, 100), address: cut(p.address, 300), phone: cut(p.phone, 40), phoneNorm, website, rating: p.rating ?? null, reviews: p.reviews ?? 0, latitude: p.gps_coordinates?.latitude ?? null, longitude: p.gps_coordinates?.longitude ?? null };
      const instagram = website && /instagram\.com/i.test(website) ? instagramUser(website) : null;
      const known = await db
        .selectFrom('prospects')
        .select(['id', 'instagram', 'terms'])
        .where((eb) =>
          eb.or([
            eb('placeId', '=', p.place_id!),
            // cadastrada à mão antes: junta pelo telefone
            ...(phoneNorm ? [eb.and([eb('placeId', 'is', null), eb('phoneNorm', 'in', phoneVariants(phoneNorm))])] : []),
            // indicada por cliente sem o número: junta pelo nome
            eb.and([eb('placeId', 'is', null), eb('phoneNorm', 'is', null), eb('suggestions', '>', 0), this.sameStore(p.title!, dto.city, dto.state)]),
          ]),
        )
        .orderBy('placeId')
        .executeTakeFirst();
      if (known) {
        const { phone, phoneNorm: norm55, ...rest } = google;
        await db.updateTable('prospects').set({ ...rest, ...(phone ? { phone, phoneNorm: norm55 } : {}), placeId: p.place_id!, instagram: known.instagram ?? instagram, terms: [...new Set([...known.terms, term])] }).where('id', '=', known.id).execute();
      } else {
        const r = await db
          .insertInto('prospects')
          .values({ ...google, placeId: p.place_id!, instagram, terms: [term], city: dto.city, state: dto.state })
          .onConflict((oc) => oc.column('placeId').doNothing())
          .executeTakeFirst();
        added += Number(r.numInsertedOrUpdatedRows ?? 0);
      }
    }

    const gps = (here.length ? here : places).flatMap(({ gps_coordinates: g }) => (g?.latitude !== undefined && g.longitude !== undefined ? [[g.latitude, g.longitude]] : []));
    const next =
      places.length >= PAGE && here.length > 0 && start < 100 && gps.length
        ? { start: start + PAGE, latitude: start ? dto.latitude! : middle(gps.map((g) => g[0])), longitude: start ? dto.longitude! : middle(gps.map((g) => g[1])) }
        : null;
    return { found: here.length, added, otherCities: places.length - here.length, next, reserve: result.reserve };
  }

  /** mesmo nome na mesma cidade, sem diferenciar acento e maiúscula */
  private sameStore(name: string, city: string, state: string) {
    return sql<boolean>`(search_norm(name) = search_norm(${name.trim()}) AND search_norm(city) = search_norm(${city}) AND state = ${state})`;
  }

  /** Loja indicada no site. Quem já está na lista só ganha mais uma indicação; robôs recebem "ok" e nada é gravado. */
  async suggest(dto: SuggestStoreDto) {
    if (dto.website) return { ok: true };
    const { db } = this.database;
    const today = await db.selectFrom('prospects').select((eb) => eb.fn.countAll<string>().as('n')).where('suggestedAt', '>', sql<Date>`now() - interval '1 day'`).executeTakeFirstOrThrow();
    if (Number(today.n) >= SUGGESTIONS_A_DAY) throw new HttpException('Recebemos muitas indicações hoje. Tente de novo amanhã.', HttpStatus.TOO_MANY_REQUESTS);

    const phoneNorm = normalizePhone(dto.phone);
    if (dto.phone && !phoneNorm) throw new BadRequestException('Informe o WhatsApp da loja com DDD, ou deixe em branco');
    const known = await db
      .selectFrom('prospects')
      .select(['id', 'phone'])
      .where((eb) => eb.or([...(phoneNorm ? [eb('phoneNorm', 'in', phoneVariants(phoneNorm))] : []), this.sameStore(dto.name, dto.city, dto.state)]))
      .orderBy('createdAt')
      .executeTakeFirst();
    if (known) {
      await db
        .updateTable('prospects')
        .set((eb) => ({ suggestions: eb('suggestions', '+', 1), suggestedAt: new Date(), ...(!known.phone && phoneNorm ? { phone: dto.phone!, phoneNorm } : {}) }))
        .where('id', '=', known.id)
        .execute();
    } else {
      await db.insertInto('prospects').values({ name: dto.name, city: dto.city, state: dto.state, phone: dto.phone || null, phoneNorm, suggestions: 1, suggestedAt: new Date() }).execute();
    }
    return { ok: true };
  }

  async create(dto: CreateProspectDto) {
    const phoneNorm = normalizePhone(dto.phone);
    if (phoneNorm) {
      const same = await this.database.db.selectFrom('prospects').select('name').where('phoneNorm', 'in', phoneVariants(phoneNorm)).executeTakeFirst();
      if (same) throw new BadRequestException(`Este telefone já está na lista: ${same.name}`);
    }
    return this.database.db
      .insertInto('prospects')
      .values({ name: dto.name, city: dto.city, state: dto.state, category: dto.category || null, terms: dto.category ? [dto.category.toLocaleLowerCase('pt-BR')] : [], phone: dto.phone || null, phoneNorm, instagram: instagramUser(dto.instagram), notes: dto.notes || null })
      .returning('id')
      .executeTakeFirstOrThrow();
  }

  async update(id: string, dto: UpdateProspectDto) {
    const r = await this.database.db
      .updateTable('prospects')
      .set({
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.status === 'contacted' ? { lastContactAt: new Date() } : {}),
        ...(dto.knowsOwner !== undefined ? { knowsOwner: dto.knowsOwner } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes || null } : {}),
        ...(dto.instagram !== undefined ? { instagram: instagramUser(dto.instagram) } : {}),
        updatedAt: new Date(),
      })
      .where('id', '=', id)
      .returning(['id', 'status', 'notes', 'instagram', 'knowsOwner', 'lastContactAt'])
      .executeTakeFirst();
    if (!r) throw new NotFoundException('Loja não encontrada na lista');
    return r;
  }
}
