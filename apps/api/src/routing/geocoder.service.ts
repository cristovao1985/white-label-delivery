import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { haversineKm, type Point } from './route-optimizer';

export interface AddressQuery {
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string | null;
  zipCode: string | null;
}

export interface GeocodeResult extends Point {
  /** geocoded = achou o número/endereço · approximate = só a rua ou o bairro */
  source: 'geocoded' | 'approximate';
}

/** Endereço achado longe da loja é engano (rua com o mesmo nome em outra cidade). */
const MAX_KM_FROM_STORE = 60;

/**
 * Transforma o endereço do pedido em coordenadas, para ordenar a rota.
 * - Com GOOGLE_MAPS_API_KEY: Geocoding API do Google (mais preciso no Brasil, pago por uso).
 * - Sem chave: OpenStreetMap (Nominatim), gratuito, até 1 consulta por segundo.
 * GEOCODER=off desliga (a rota fica na ordem escolhida à mão).
 */
@Injectable()
export class GeocoderService {
  private readonly log = new Logger('Geocoder');
  private readonly googleKey: string | undefined;
  private readonly enabled: boolean;
  private readonly userAgent: string;
  private readonly cache = new Map<string, GeocodeResult | null>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastCall = 0;

  constructor(config: ConfigService) {
    this.googleKey = config.get<string>('GOOGLE_MAPS_API_KEY')?.trim() || undefined;
    this.enabled = config.get<string>('GEOCODER') !== 'off';
    const name = config.get<string>('PLATFORM_NAME')?.trim() || 'Oxe Delivery';
    const site = config.get<string>('APP_URL') ?? config.get<string>('WEB_ORIGIN')?.split(',')[0] ?? 'http://localhost:3000';
    // a política do Nominatim pede um User-Agent que identifique o aplicativo
    this.userAgent = `${name.replace(/[^\w .-]/g, '')}/1.0 (+${site})`;
  }

  async locate(a: AddressQuery, near: Point): Promise<GeocodeResult | null> {
    if (!this.enabled || !a.street || !a.city) return null;
    const key = [a.street, a.number, a.neighborhood, a.city, a.state, a.zipCode].join('|').toLowerCase();
    if (this.cache.has(key)) return this.cache.get(key)!;
    let result: GeocodeResult | null = null;
    // "s/n" atrapalha a busca no mapa: procura só pela rua
    if (/^s\s*\/?\s*n/i.test(a.number)) a = { ...a, number: '' };
    try {
      result = this.googleKey ? await this.google(a, near) : await this.nominatim(a, near);
    } catch (e) {
      this.log.warn(`Falha ao localizar endereço: ${(e as Error).message}`);
      return null; // não guarda: tenta de novo na próxima
    }
    if (result && haversineKm(result, near) > MAX_KM_FROM_STORE) result = null;
    if (this.cache.size > 1000) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, result);
    return result;
  }

  // --------------------------------------------------------------- Google

  private async google(a: AddressQuery, near: Point): Promise<GeocodeResult | null> {
    const address = [[a.street, a.number].filter(Boolean).join(', '), a.neighborhood, a.city, a.state, a.zipCode, 'Brasil'].filter(Boolean).join(', ');
    const bounds = `${near.lat - 0.3},${near.lng - 0.3}|${near.lat + 0.3},${near.lng + 0.3}`;
    const url = `https://maps.googleapis.com/maps/api/geocode/json?language=pt-BR&region=br&components=country:BR&bounds=${encodeURIComponent(bounds)}&address=${encodeURIComponent(address)}&key=${this.googleKey}`;
    const r = (await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json()) as {
      status: string;
      results: { geometry: { location: { lat: number; lng: number }; location_type: string } }[];
    };
    if (r.status === 'ZERO_RESULTS') return null;
    if (r.status !== 'OK') throw new Error(`Google: ${r.status}`);
    const g = r.results[0].geometry;
    const exact = g.location_type === 'ROOFTOP' || g.location_type === 'RANGE_INTERPOLATED';
    return { lat: g.location.lat, lng: g.location.lng, source: exact ? 'geocoded' : 'approximate' };
  }

  // ------------------------------------------------------- OpenStreetMap

  private async nominatim(a: AddressQuery, near: Point): Promise<GeocodeResult | null> {
    const viewbox = `${near.lng - 0.3},${near.lat + 0.3},${near.lng + 0.3},${near.lat - 0.3}`;
    const base = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=br&accept-language=pt-BR&bounded=1&viewbox=${viewbox}`;
    const tries: { params: string; exact: boolean }[] = [
      // endereço com número
      { params: `&street=${encodeURIComponent(`${a.number} ${a.street}`.trim())}&city=${encodeURIComponent(a.city)}${a.state ? `&state=${encodeURIComponent(a.state)}` : ''}`, exact: true },
      // só a rua (no bairro)
      { params: `&q=${encodeURIComponent([a.street, a.neighborhood, a.city].filter(Boolean).join(', '))}`, exact: false },
      { params: `&q=${encodeURIComponent([a.street, a.city].join(', '))}`, exact: false },
      // só o bairro
      { params: `&q=${encodeURIComponent([a.neighborhood, a.city].filter(Boolean).join(', '))}`, exact: false },
    ];
    for (const t of tries) {
      const rows = (await this.throttled(() => fetch(base + t.params, { headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(8000) }).then((r) => {
        if (!r.ok) throw new Error(`Nominatim: HTTP ${r.status}`);
        return r.json();
      }))) as { lat: string; lon: string; address?: { house_number?: string } }[];
      if (rows[0]) {
        const exact = t.exact && !!rows[0].address?.house_number;
        return { lat: Number(rows[0].lat), lng: Number(rows[0].lon), source: exact ? 'geocoded' : 'approximate' };
      }
    }
    return null;
  }

  /** Uma consulta por vez, no máximo 1 por segundo (regra do Nominatim). */
  private throttled<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastCall + 1100 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCall = Date.now();
      return fn();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
