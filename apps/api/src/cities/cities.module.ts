import { Controller, Get, Injectable, Ip, Logger, Module, Query } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Length, Matches } from 'class-validator';
import { sql } from 'kysely';
import { byName } from '../common/by-name';
import { fold } from '../common/fold';
import { limiter } from '../common/rate-limit';
import { DatabaseService } from '../db/database.service';

/** O ViaCEP só procura por nome de rua (até 50 por busca): palavras comuns em ruas cobrem a cidade. */
const STREET_WORDS = ['Rua', 'Avenida', 'São', 'Santa', 'José', 'Maria', 'João', 'Antônio', 'Travessa', 'Francisco', 'Manoel', 'Pedro', 'Santo', 'Praça', 'Coronel', 'Doutor', 'Professor', 'Dom', 'Projetada', 'Loteamento'];
const AT_ONCE = 5;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

const lookupLimit = limiter(60, 60 * 60 * 1000); // só conta cidade que ainda não está guardada

export class CityQueryDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @Length(2, 80, { message: 'Informe a cidade' })
  @Matches(/^[\p{L}][\p{L} .'’-]*$/u, { message: 'Cidade inválida' })
  city: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{2}$/, { message: 'UF inválida' })
  state: string;
}

const SMALL = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
/** "BOA VISTA" ou "boa vista" -> "Boa Vista"; o que já mistura maiúscula e minúscula fica como está */
function tidy(name: string) {
  // "Cohab Ii" -> "Cohab II"
  if (name !== name.toUpperCase() && name !== name.toLowerCase()) return name.replace(/(?<= )(ii|iii|iv)$/i, (n) => n.toUpperCase());
  return name
    .toLowerCase()
    .split(' ')
    .map((w, i) => (/^(i{1,3}|iv|vi{0,3}|ix|x)$/.test(w) ? w.toUpperCase() : i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

const NUMERALS: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', cond: 'condominio', lot: 'loteamento', res: 'residencial' };
/** "Cohab II" = "Cohab 2", "Cond. Eldorado" = "Condomínio Eldorado", "Olho D´água" = "Olho d'Água" */
const sameAs = (name: string) =>
  fold(name)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => NUMERALS[w] ?? w)
    .join(' ');

@Injectable()
export class CitiesService {
  private readonly logger = new Logger('Cities');
  private readonly found = new Map<string, { until: number; names: string[] }>();

  constructor(private readonly database: DatabaseService) {}

  /** Nomes de bairros da cidade: base de CEPs + os que as lojas daqui já atendem. Nem toda cidade tem todos. */
  async neighborhoods({ city, state }: CityQueryDto, ip: string) {
    const [zip, ours] = await Promise.all([this.fromZipCodes(city, state, ip), this.fromStores(city, state)]);
    // a grafia da base de CEPs vale mais (tem os acentos)
    // nome por extenso antes do abreviado ("Cond.")
    ours.sort((a, b) => b.length - a.length);
    const names = new Map<string, string>();
    for (const n of [...zip, ...ours]) if (!names.has(sameAs(n))) names.set(sameAs(n), tidy(n));
    return { names: [...names.values()].map((name) => ({ name })).sort(byName).map((n) => n.name) };
  }

  private async fromStores(city: string, state: string) {
    const { rows } = await sql<{ name: string }>`SELECT name FROM city_neighborhoods(${city}, ${state})`.execute(this.database.db);
    return rows.map((r) => r.name).filter((n) => n.length >= 2 && n.length <= 80);
  }

  private async fromZipCodes(city: string, state: string, ip: string): Promise<string[]> {
    const key = `${state}/${fold(city)}`;
    const kept = this.found.get(key);
    if (kept && kept.until > Date.now()) return kept.names;
    if (city.length < 3) return [];
    try {
      lookupLimit(ip);
    } catch {
      return []; // passou do limite: ainda valem os bairros das lojas
    }

    const names = new Set<string>();
    let failed = 0;
    for (let i = 0; i < STREET_WORDS.length; i += AT_ONCE) {
      const lists = await Promise.all(STREET_WORDS.slice(i, i + AT_ONCE).map((w) => this.streets(state, city, w)));
      for (const list of lists) {
        if (!list) failed++;
        else for (const s of list) if (s.bairro?.trim()) names.add(s.bairro.trim());
      }
      if (i === 0 && !names.size) break; // cidade de CEP único, nome errado ou serviço fora do ar
    }
    const list = [...names];
    if (!failed) {
      if (this.found.size > 2000) this.found.clear();
      this.found.set(key, { until: Date.now() + KEEP_MS, names: list });
    } else this.logger.warn(`ViaCEP: ${failed} buscas sem resposta em ${key}`);
    return list;
  }

  /** null = sem resposta */
  private async streets(state: string, city: string, word: string): Promise<{ bairro?: string }[] | null> {
    try {
      const path = [state, fold(city), word].map(encodeURIComponent).join('/');
      const r = await fetch(`https://viacep.com.br/ws/${path}/json/`, { signal: AbortSignal.timeout(6000) });
      if (r.status === 400) return []; // cidade que ele não conhece
      if (!r.ok) return null;
      const list: unknown = await r.json();
      return Array.isArray(list) ? list : [];
    } catch {
      return null;
    }
  }
}

@Controller('public/city-neighborhoods')
export class CitiesController {
  constructor(private readonly cities: CitiesService) {}

  @Get()
  list(@Query() q: CityQueryDto, @Ip() ip: string) {
    return this.cities.neighborhoods(q, ip);
  }
}

@Module({ controllers: [CitiesController], providers: [CitiesService] })
export class CitiesModule {}
