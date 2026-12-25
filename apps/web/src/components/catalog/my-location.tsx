'use client';

import { useState } from 'react';
import { Check, LocateFixed, X } from 'lucide-react';

export interface CustomerLocation {
  latitude: number;
  longitude: number;
  accuracyM: number;
}

export interface FoundAddress {
  street?: string;
  number?: string;
  neighborhood?: string;
  zipCode?: string;
}

/** Acima disso o ponto não ajuda o entregador (GPS sem sinal bom, só pela rede). */
export const MAX_ACCURACY_M = 500;

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
}

/** Rua, número, bairro e CEP do ponto (OpenStreetMap), só para sugerir o endereço. */
async function reverseGeocode(lat: number, lng: number): Promise<FoundAddress> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=pt-BR&lat=${lat}&lon=${lng}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return {};
    const a = ((await r.json()) as { address?: Record<string, string> }).address ?? {};
    return {
      street: a.road ?? a.pedestrian ?? a.residential,
      number: a.house_number,
      neighborhood: a.suburb ?? a.neighbourhood ?? a.quarter ?? a.city_district,
      zipCode: a.postcode,
    };
  } catch {
    return {};
  }
}

/**
 * A que distância (em metros) o cliente está do endereço digitado. Só olha se ele já liberou a localização
 * neste site: nunca abre o pedido de permissão. null = não dá para saber (sem permissão, GPS ruim, rua fora do mapa).
 */
export async function metersFromAddress(a: { street: string; number: string; city: string; state: string }): Promise<number | null> {
  try {
    if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return null;
    const q = new URLSearchParams({ format: 'jsonv2', limit: '5', countrycodes: 'br', street: `${a.number} ${a.street}`, city: a.city, state: a.state });
    const [pos, r] = await Promise.all([currentPosition(), fetch(`https://nominatim.openstreetmap.org/search?${q}`, { signal: AbortSignal.timeout(8000) })]);
    if (pos.coords.accuracy > MAX_ACCURACY_M || !r.ok) return null;
    // só rua ou casa: achar apenas a cidade daria uma distância errada. Rua repetida em bairros diferentes: vale a mais perto
    const places = ((await r.json()) as { lat: string; lon: string; place_rank: number }[]).filter((p) => p.place_rank >= 26);
    if (!places.length) return null;
    return Math.min(...places.map((p) => meters(pos.coords.latitude, pos.coords.longitude, Number(p.lat), Number(p.lon))));
  } catch {
    return null;
  }
}

function meters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

/**
 * "Estou no endereço de entrega": pega a localização do celular para o entregador chegar direto na porta.
 * Também sugere rua, número e bairro (o cliente confere). A localização vai só neste pedido.
 */
export function MyLocationButton({
  value,
  onChange,
  onAddress,
}: {
  value: CustomerLocation | null;
  onChange: (loc: CustomerLocation | null) => void;
  onAddress: (a: FoundAddress) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function locate() {
    setBusy(true);
    setProblem('');
    try {
      const pos = await currentPosition();
      const loc = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracyM: Math.round(pos.coords.accuracy) };
      if (loc.accuracyM > MAX_ACCURACY_M) {
        onChange(null);
        setProblem(`A localização veio imprecisa (cerca de ${loc.accuracyM} m). Ligue o GPS e tente de novo, ou só preencha o endereço.`);
        return;
      }
      onChange(loc);
      onAddress(await reverseGeocode(loc.latitude, loc.longitude));
    } catch (e) {
      const code = (e as GeolocationPositionError).code;
      setProblem(
        code === 1
          ? 'Você não permitiu a localização. Tudo bem: é só preencher o endereço abaixo.'
          : 'Não conseguimos pegar sua localização agora. Preencha o endereço abaixo.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (value) {
    return (
      <div className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 ring-1 ring-emerald-200">
        <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="flex-1">
          <strong>Localização marcada</strong> (precisão de {value.accuracyM} m). O entregador vai direto ao ponto. Confira o endereço abaixo.
        </div>
        <button type="button" onClick={() => onChange(null)} aria-label="Remover localização" className="rounded p-0.5 text-emerald-700 hover:text-emerald-900">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={locate}
        disabled={busy}
        className="flex items-center justify-center gap-2 rounded-xl border border-brand bg-white px-3 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-60"
      >
        <LocateFixed aria-hidden className="h-4 w-4 text-brand" />
        {busy ? 'Pegando sua localização…' : 'Estou no endereço de entrega: usar minha localização'}
      </button>
      <p className="text-xs text-zinc-500">Opcional. Ajuda o entregador a achar você mais rápido.</p>
      {problem && <p className="text-xs text-amber-700">{problem}</p>}
    </div>
  );
}
