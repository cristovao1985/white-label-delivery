'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { matches, platformApi, SEGMENTS, UFS } from '@/lib/platform';
import { byOpportunity, localPhone, NEEDS, opportunity, splitAddress, type Level, type LinkKind } from '@/lib/prospects';
import { NewClientModal, type ClientPrefill } from './new-client-modal';

type Status = 'new' | 'contacted' | 'interested' | 'client' | 'discarded';

interface Prospect {
  id: string;
  placeId: string | null;
  name: string;
  category: string | null;
  city: string;
  state: string;
  address: string | null;
  phone: string | null;
  /** número do WhatsApp quando o telefone é celular */
  whatsapp: string | null;
  website: string | null;
  instagram: string | null;
  rating: number | null;
  reviews: number;
  /** buscas que trouxeram a loja */
  terms: string[];
  status: Status;
  notes: string | null;
  knowsOwner: boolean;
  lastContactAt: string | null;
  latitude: number | null;
  longitude: number | null;
  /** indicações de clientes no site, e a última */
  suggestions: number;
  suggestedAt: string | null;
  kind: LinkKind;
  platform: string | null;
}
interface SearchPage {
  start: number;
  latitude: number;
  longitude: number;
}
interface SearchResult {
  found: number;
  added: number;
  otherCities: number;
  next: SearchPage | null;
  /** null = SerpApi; texto = veio do Serper, com o motivo */
  reserve?: string | null;
}

const STATUS: Record<Status, string> = { new: 'A abordar', contacted: 'Já falei', interested: 'Tem interesse', client: 'Virou cliente', discarded: 'Descartada' };
const LEVEL: Record<Level, { label: string; tone: 'emerald' | 'amber' | 'zinc' }> = {
  high: { label: 'Oportunidade alta', tone: 'emerald' },
  medium: { label: 'Oportunidade média', tone: 'amber' },
  low: { label: 'Oportunidade baixa', tone: 'zinc' },
};
const GROUPS = [
  { id: 'needs', label: 'Sem cardápio próprio', has: (p: Prospect) => NEEDS.includes(p.kind) },
  { id: 'suggested', label: 'Indicadas por clientes', has: (p: Prospect) => p.suggestions > 0 },
  { id: 'platform', label: 'Usam outro sistema', has: (p: Prospect) => p.kind === 'platform' },
  { id: 'site', label: 'Têm site', has: (p: Prospect) => p.kind === 'site' },
  { id: 'ours', label: 'Já têm loja na Oxe', has: (p: Prospect) => p.kind === 'ours' },
  { id: 'all', label: 'Todas', has: () => true },
] as const;

const mapsUrl = (p: Prospect) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.city} ${p.state}`)}${p.placeId ? `&query_place_id=${encodeURIComponent(p.placeId)}` : ''}`;
/** O que a Prospecção já sabe da loja, para o cadastro de cliente. */
function prefillOf(p: Prospect): ClientPrefill {
  const phone = localPhone(p.phone);
  return {
    // no Google há nome com complemento no fim: "Restaurante X (1º andar)"
    businessName: (p.name.replace(/\s*\([^)]*\)\s*$/, '') || p.name).slice(0, 80),
    segment: p.category?.slice(0, 60),
    phone,
    notes: p.notes ?? undefined,
    store: { phone, city: p.city, state: p.state, ...splitAddress(p.address, p.city), latitude: p.latitude ?? 0, longitude: p.longitude ?? 0 },
  };
}

const errorText = (e: unknown) => (e as Error).message;

interface SearchAccount {
  configured: boolean;
  searchesLeft: number | null;
  /** Serper: entra quando a SerpApi falha ou acaba */
  reserve?: boolean;
  reserveCredits?: number | null;
}

/** Lojas da cidade para oferecer a plataforma: busca no Google Maps e acompanhamento de quem já foi abordado. */
export function ProspectsView({ onClientCreated }: { onClientCreated: () => void }) {
  const [list, setList] = useState<Prospect[] | null>(null);
  const [account, setAccount] = useState<SearchAccount | null>(null);
  const [form, setForm] = useState({ city: 'Arcoverde', state: 'PE', category: 'Pizzaria' });
  const [result, setResult] = useState<(SearchResult & { query: typeof form }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState<Prospect | null>(null);
  const [group, setGroup] = useState<(typeof GROUPS)[number]['id']>('needs');
  const [status, setStatus] = useState<Status | ''>('new');
  const [city, setCity] = useState('');
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');

  const load = () => platformApi<Prospect[]>('/platform/prospects').then(setList);
  const loadAccount = () => platformApi<SearchAccount>('/platform/prospects/account').then(setAccount, () => undefined);
  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
    void loadAccount();
  }, []);

  async function search(query: typeof form, page?: SearchPage) {
    setBusy(true);
    setError('');
    try {
      const r = await platformApi<SearchResult>('/platform/prospects/search', { method: 'POST', json: { ...query, ...page } });
      setResult({ ...r, query });
      // mostra o que acabou de chegar
      setCity('');
      setQ('');
      setTerm(query.category.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR'));
      await load();
      void loadAccount();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const cityOf = (p: Prospect) => `${p.city}/${p.state}`;
  const cities = [...new Set((list ?? []).map(cityOf))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const terms = [...new Set((list ?? []).flatMap((p) => p.terms))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // os números de cada filtro respeitam os outros filtros escolhidos
  const base = (list ?? []).filter((p) => (!status || p.status === status) && (!city || cityOf(p) === city) && (!term || p.terms.includes(term)) && matches(q, [p.name, p.category, p.address, p.phone, p.instagram, p.notes]));
  const shown = base.filter((p) => GROUPS.find((g) => g.id === group)!.has(p)).sort(byOpportunity);

  return (
    <>
      <Card title="Buscar lojas no Google Maps">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void search(form);
          }}
          className="grid items-end gap-3 sm:grid-cols-[1fr_5.5rem_1fr_auto]"
        >
          <Field label="Cidade">
            <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required minLength={2} maxLength={80} />
          </Field>
          <Field label="UF">
            <Select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
              {UFS.map((uf) => (
                <option key={uf}>{uf}</option>
              ))}
            </Select>
          </Field>
          <Field label="Tipo de loja">
            <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} list="prospect-types" required minLength={2} maxLength={60} />
          </Field>
          <Button type="submit" disabled={busy || account?.configured === false}>
            {busy ? 'Buscando…' : 'Buscar'}
          </Button>
          <datalist id="prospect-types">
            {SEGMENTS.filter((s) => s !== 'Outro').map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </form>
        <div className="mt-3 flex flex-col gap-2 text-sm text-zinc-600">
          {account?.configured === false ? (
            <Alert kind="info">Para buscar, coloque a chave da SerpApi (SERPAPI_KEY) ou do Serper (SERPER_KEY) na API e publique de novo. Enquanto isso, dá para adicionar lojas à mão.</Alert>
          ) : (
            <p>
              Cada busca traz até 20 lojas e gasta 1 busca da SerpApi.
              {typeof account?.searchesLeft === 'number' && ` Restam ${account.searchesLeft.toLocaleString('pt-BR')}.`}
              {account?.reserve && ` Se ela falhar ou acabar, a busca passa para o Serper${typeof account.reserveCredits === 'number' ? ` (${account.reserveCredits.toLocaleString('pt-BR')} créditos, 3 por busca)` : ''}.`}
            </p>
          )}
          {result && !busy && result.reserve != null && (
            <p className="text-amber-800">Busca feita pelo Serper, a reserva.{result.reserve && ` Motivo: ${result.reserve}`}</p>
          )}
          {result && !busy && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-zinc-900" role="status">
                {result.query.category} em {result.query.city}: {result.found} {result.found === 1 ? 'loja' : 'lojas'}, {result.added} {result.added === 1 ? 'nova' : 'novas'} na lista.
                {result.otherCities > 0 && ` ${result.otherCities} de outra cidade ${result.otherCities === 1 ? 'ficou' : 'ficaram'} de fora.`}
              </p>
              {result.next && (
                <Button variant="ghost" onClick={() => void search(result.query, result.next!)}>
                  Buscar mais 20
                </Button>
              )}
            </div>
          )}
        </div>
      </Card>

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            onClick={() => setGroup(g.id)}
            aria-pressed={group === g.id}
            className={`rounded-full px-3 py-1.5 text-sm ${group === g.id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'}`}
          >
            {g.label} <span className="ml-0.5 opacity-70">{base.filter((p) => g.has(p)).length}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar na lista" aria-label="Buscar na lista" className="min-w-48 flex-1 bg-white" />
        <Select value={status} onChange={(e) => setStatus(e.target.value as Status | '')} aria-label="Situação" className="w-full bg-white sm:w-48">
          <option value="">Todas as situações</option>
          {Object.entries(STATUS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
        {terms.length > 1 && (
          <Select value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Tipo de loja" className="w-full bg-white sm:w-48">
            <option value="">Todos os tipos</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t[0].toLocaleUpperCase('pt-BR') + t.slice(1)}
              </option>
            ))}
          </Select>
        )}
        {cities.length > 1 && (
          <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Cidade" className="w-full bg-white sm:w-48">
            <option value="">Todas as cidades</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        )}
        <Button variant="ghost" onClick={() => setAdding(true)}>
          + Adicionar loja
        </Button>
      </div>

      {!list && !error && <p className="text-zinc-500">Carregando…</p>}
      {list && shown.length === 0 && (
        <p className="rounded-xl bg-white p-8 text-center text-zinc-500 ring-1 ring-zinc-200">{list.length ? 'Nenhuma loja com estes filtros.' : 'A lista está vazia. Faça uma busca ou adicione uma loja.'}</p>
      )}
      {shown.length > 0 && <p className="text-sm text-zinc-600">Primeiro quem você conhece, depois a maior oportunidade: movimento e nota no Google, o que a loja usa hoje, indicações de clientes e se tem WhatsApp.</p>}
      <div className="flex flex-col gap-3">
        {shown.map((p) => (
          <ProspectCard key={p.id} prospect={p} onCreate={() => setCreating(p)} onSaved={(change) => setList((l) => l?.map((x) => (x.id === p.id ? { ...x, ...change } : x)) ?? null)} />
        ))}
      </div>

      {creating && (
        <NewClientModal
          prefill={prefillOf(creating)}
          onCreated={() =>
            // a loja já existe: se só a situação falhar, dá para trocar no cartão
            void platformApi(`/platform/prospects/${creating.id}`, { method: 'PATCH', json: { status: 'client' } }).catch(() => undefined)
          }
          onClose={() => setCreating(null)}
          onDone={() => {
            setCreating(null);
            load().catch((e) => setError(errorText(e)));
            onClientCreated();
          }}
        />
      )}

      {adding && (
        <AddModal
          city={form.city}
          state={form.state}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            load().catch((e) => setError(errorText(e)));
          }}
        />
      )}
    </>
  );
}

function ProspectCard({ prospect: p, onCreate, onSaved }: { prospect: Prospect; onCreate: () => void; onSaved: (change: Partial<Prospect>) => void }) {
  const [notes, setNotes] = useState(p.notes ?? '');
  const [instagram, setInstagram] = useState(p.instagram ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changed = notes !== (p.notes ?? '') || instagram !== (p.instagram ?? '');

  const chance = opportunity(p);

  async function patch(body: { status?: Status; knowsOwner?: boolean; notes?: string; instagram?: string }) {
    setBusy(true);
    setError('');
    try {
      const r = await platformApi<Pick<Prospect, 'status' | 'notes' | 'instagram' | 'knowsOwner' | 'lastContactAt'>>(`/platform/prospects/${p.id}`, { method: 'PATCH', json: body });
      if (body.instagram !== undefined) setInstagram(r.instagram ?? '');
      onSaved(r);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const link = 'text-amber-700 hover:underline';
  return (
    <article className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            {p.name}
            {p.kind === 'ours' ? <Badge>Já tem loja na Oxe</Badge> : <Badge tone={LEVEL[chance.level].tone}>{LEVEL[chance.level].label}</Badge>}
          </h3>
          <p className="text-sm text-zinc-800 first-letter:uppercase">{chance.reason}</p>
          <p className="text-sm text-zinc-500">{[p.category, `${p.city}/${p.state}`].filter(Boolean).join(' · ')}</p>
          {p.address && <p className="text-sm text-zinc-500">{p.address}</p>}
        </div>
        <button
          onClick={() => void patch({ knowsOwner: !p.knowsOwner })}
          disabled={busy}
          aria-pressed={p.knowsOwner}
          className={`min-h-10 shrink-0 rounded-lg px-3 text-sm ${p.knowsOwner ? 'bg-zinc-900 font-medium text-white' : 'text-zinc-700 ring-1 ring-zinc-300 hover:bg-zinc-50'}`}
        >
          Conheço o dono
        </button>
        {p.kind !== 'ours' && (
          <Button variant="ghost" onClick={onCreate} className="min-h-10 shrink-0">
            Criar loja
          </Button>
        )}
        <Select value={p.status} disabled={busy} onChange={(e) => void patch({ status: e.target.value as Status })} aria-label={`Situação de ${p.name}`} className="min-w-0 flex-1 sm:w-44 sm:flex-none">
          {Object.entries(STATUS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {p.phone && (
          <a href={p.whatsapp ? `https://wa.me/${p.whatsapp}` : `tel:${p.phone.replace(/[^\d+]/g, '')}`} target={p.whatsapp ? '_blank' : undefined} rel="noreferrer" className={link}>
            {p.phone}
            {p.whatsapp ? ' (WhatsApp)' : ''}
          </a>
        )}
        <a href={mapsUrl(p)} target="_blank" rel="noreferrer" className={link}>
          Ver no mapa
        </a>
        {p.website && (
          <a href={p.website} target="_blank" rel="noreferrer noopener" className={`max-w-full truncate sm:max-w-72 ${link}`}>
            {p.website.replace(/^https?:\/\/(www\.)?/, '')}
          </a>
        )}
        <a href={p.instagram ? `https://www.instagram.com/${p.instagram}/` : `https://www.google.com/search?q=${encodeURIComponent(`${p.name} ${p.city} instagram`)}`} target="_blank" rel="noreferrer" className={link}>
          {p.instagram ? `@${p.instagram}` : 'Procurar o Instagram'}
        </a>
        {p.suggestedAt && <span className="text-zinc-500">Última indicação em {new Date(p.suggestedAt).toLocaleDateString('pt-BR')}</span>}
        {p.lastContactAt && <span className="text-zinc-500">Falei em {new Date(p.lastContactAt).toLocaleDateString('pt-BR')}</span>}
      </div>
      <div className="mt-3 grid items-start gap-2 sm:grid-cols-[14rem_1fr_auto]">
        <Input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@ do Instagram" aria-label={`Instagram de ${p.name}`} />
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={1} placeholder="Anotações (ex.: falei com o gerente, volta na sexta)" aria-label={`Anotações de ${p.name}`} className="min-h-10! text-sm" />
        {changed && (
          <Button variant="ghost" disabled={busy} onClick={() => void patch({ notes, instagram })}>
            Salvar
          </Button>
        )}
      </div>
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
    </article>
  );
}

function AddModal({ city, state, onClose, onDone }: { city: string; state: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', city, state, category: '', phone: '', instagram: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await platformApi('/platform/prospects', { method: 'POST', json: f });
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Adicionar loja" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-6">
        <Field label="Nome da loja" className="sm:col-span-6">
          <Input value={f.name} onChange={set('name')} required minLength={2} maxLength={200} autoFocus />
        </Field>
        <Field label="Cidade" className="sm:col-span-4">
          <Input value={f.city} onChange={set('city')} required minLength={2} maxLength={80} />
        </Field>
        <Field label="UF" className="sm:col-span-2">
          <Select value={f.state} onChange={set('state')}>
            {UFS.map((uf) => (
              <option key={uf}>{uf}</option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo de loja" className="sm:col-span-3">
          <Input value={f.category} onChange={set('category')} list="prospect-types" maxLength={60} />
        </Field>
        <Field label="Telefone com DDD" className="sm:col-span-3">
          <Input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} />
        </Field>
        <Field label="Instagram" className="sm:col-span-6">
          <Input value={f.instagram} onChange={set('instagram')} placeholder="@minhaloja" maxLength={200} />
        </Field>
        <Field label="Anotações" className="sm:col-span-6">
          <Textarea value={f.notes} onChange={set('notes')} maxLength={2000} />
        </Field>
        {error && (
          <div className="sm:col-span-6">
            <Alert>{error}</Alert>
          </div>
        )}
        <Button type="submit" disabled={busy} className="sm:col-span-6">
          {busy ? 'Salvando…' : 'Adicionar'}
        </Button>
      </form>
    </Modal>
  );
}
