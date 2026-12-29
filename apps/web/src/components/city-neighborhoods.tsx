'use client';

import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import { byName, fold, hasWords } from '@/lib/text';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/**
 * Bairros da cidade para marcar: base de CEPs + os que outras lojas já atendem (só os nomes).
 * Nenhuma fonte tem todos, por isso dá para escrever o que faltar.
 */
export function CityNeighborhoods({
  city,
  state,
  value,
  onChange,
  exclude = [],
}: {
  city: string;
  state: string;
  value: string[];
  onChange: (names: string[]) => void;
  /** os que a loja já tem não aparecem */
  exclude?: string[];
}) {
  const [found, setFound] = useState<{ key: string; names: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [other, setOther] = useState('');
  const [filter, setFilter] = useState('');

  const key = `${city.trim()}/${state}`;
  const ready = city.trim().length >= 2 && state.length === 2;
  const skip = new Set(exclude.map(fold));
  const current = found?.key === key ? found : null;
  // o que foi escrito à mão também entra na lista
  const names = [...(current?.names ?? []), ...value.filter((v) => !current?.names.some((n) => fold(n) === fold(v)))]
    .filter((n) => !skip.has(fold(n)))
    .map((name) => ({ name }))
    .sort(byName)
    .map((n) => n.name);
  const marked = new Set(value.map(fold));
  const shown = names.filter((n) => hasWords(n, filter));
  const all = names.length > 0 && names.every((n) => marked.has(fold(n)));

  async function search() {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`${API_URL}/public/city-neighborhoods?${new URLSearchParams({ city: city.trim(), state })}`, { signal: AbortSignal.timeout(40_000) });
      if (!r.ok) throw new Error();
      setFound({ key, names: ((await r.json()) as { names: string[] }).names });
    } catch {
      setError('Não consegui buscar agora. Tente de novo ou escreva os bairros abaixo.');
    }
    setBusy(false);
  }

  function addOther() {
    // aceita vários de uma vez, separados por vírgula
    const seen = new Set([...marked, ...skip]);
    const fresh = other
      .split(/[,;\n]/)
      .map((n) => n.trim().replace(/\s+/g, ' ').slice(0, 80))
      .filter((n) => n.length >= 2 && !seen.has(fold(n)) && seen.add(fold(n)));
    if (fresh.length) onChange([...value, ...fresh.map((n) => names.find((x) => fold(x) === fold(n)) ?? n)]);
    setOther('');
  }

  const toggle = (n: string) => onChange(marked.has(fold(n)) ? value.filter((v) => fold(v) !== fold(n)) : [...value, n]);

  return (
    <div className="flex flex-col gap-3 text-sm">
      {!current && (
        <div>
          <Button type="button" variant="ghost" onClick={search} disabled={!ready || busy}>
            {busy ? 'Buscando…' : ready ? `Buscar bairros de ${city.trim()}` : 'Buscar bairros da cidade'}
          </Button>
          {!ready && <p className="mt-1 text-xs text-zinc-500">Preencha a cidade e a UF primeiro.</p>}
        </div>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {current && !names.length && (
        <p role="status" className="text-zinc-600">
          {current.names.length ? 'Todos os bairros que encontramos já estão na sua lista.' : `Não encontramos os bairros de ${city.trim()}.`} Escreva abaixo os que faltarem.
        </p>
      )}
      {names.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-600">{value.length === 1 ? '1 marcado' : `${value.length} marcados`}</span>
            <button type="button" className="font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-950" onClick={() => onChange(all ? [] : names)}>
              {all ? 'Desmarcar todos' : 'Marcar todos'}
            </button>
          </div>
          {names.length > 20 && <Input aria-label="Procurar na lista" placeholder="Procurar na lista…" value={filter} onChange={(e) => setFilter(e.target.value)} />}
          <ul aria-label="Bairros" className="grid max-h-64 grid-cols-1 gap-x-4 overflow-y-auto rounded-xl p-2 ring-1 ring-zinc-200 sm:grid-cols-2">
            {shown.map((n) => (
              <li key={fold(n)}>
                <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-zinc-50">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-zinc-900" checked={marked.has(fold(n))} onChange={() => toggle(n)} />
                  <span className="min-w-0 break-words">{n}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex gap-2">
        <Input
          aria-label="Escrever outro bairro"
          placeholder="Outro bairro, condomínio ou loteamento"
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            addOther();
          }}
          className="min-w-0 flex-1"
        />
        <Button type="button" variant="ghost" onClick={addOther} disabled={other.trim().length < 2}>
          Incluir
        </Button>
      </div>
    </div>
  );
}
