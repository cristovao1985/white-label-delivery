'use client';

import { useState } from 'react';
import { fold } from '@/lib/text';

export interface FoundStreet {
  zipCode: string;
  street: string;
  neighborhood: string;
}
interface ViaCep {
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
}

/** Acha o CEP pelo nome da rua, na cidade da loja. Só o nome da rua vai para a consulta. */
export function StreetSearch({ street, city, state, onPick }: { street: string; city: string; state: string; onPick: (f: FoundStreet) => void }) {
  const [found, setFound] = useState<{ term: string; list: ViaCep[]; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // "Rua das Flores, 120": o número atrapalha a busca
  const term = street.split(',')[0].replace(/[/\\?#%]/g, ' ').trim();
  if (term.length < 3 || !city || !state) return null;

  async function search() {
    setBusy(true);
    const look = async (t: string) => {
      const r = await fetch(`https://viacep.com.br/ws/${encodeURIComponent(state)}/${encodeURIComponent(fold(city))}/${encodeURIComponent(t)}/json/`, { signal: AbortSignal.timeout(8000) });
      const list = r.ok ? await r.json() : [];
      return Array.isArray(list) ? (list as ViaCep[]) : [];
    };
    try {
      let list = await look(term);
      // "R. São José": tenta sem o tipo da rua
      const bare = term.replace(/^(rua|r|avenida|av|travessa|tv|praça|praca|pç)\.?\s+/i, '');
      if (!list.length && bare !== term && bare.length >= 3) list = await look(bare);
      setFound({ term, list });
    } catch {
      setFound({ term, list: [], error: 'Não consegui buscar agora. Você pode continuar sem o CEP.' });
    }
    setBusy(false);
  }

  const shown = found?.term === term ? found : null;
  return (
    <div className="col-span-6 -mt-1 text-sm">
      {!shown && (
        <button type="button" onClick={search} disabled={busy} className="font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-950 disabled:opacity-60">
          {busy ? 'Buscando…' : 'Buscar o CEP por esta rua'}
        </button>
      )}
      {shown && !shown.list.length && <p className="text-zinc-600">{shown.error ?? `Não achei esta rua em ${city}. Você pode continuar sem o CEP.`}</p>}
      {shown && shown.list.length > 0 && (
        <ul aria-label="Ruas encontradas" className="max-h-48 divide-y divide-zinc-100 overflow-y-auto rounded-xl bg-white ring-1 ring-zinc-200">
          {shown.list.map((s) => (
            <li key={s.cep}>
              <button
                type="button"
                onClick={() => {
                  setFound(null);
                  onPick({ zipCode: s.cep, street: s.logradouro, neighborhood: s.bairro });
                }}
                className="w-full px-3 py-2 text-left hover:bg-zinc-50"
              >
                <span className="block font-medium text-zinc-900">{s.logradouro}</span>
                <span className="block text-xs text-zinc-600">{[s.bairro, s.complemento, s.cep].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
