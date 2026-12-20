'use client';

import { ArrowDown, ArrowUp, Film, ImagePlus, Pencil, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { priceLabel, priceOf } from '@/components/catalog/menu-highlights';
import { fileToDataUrl } from '@/components/menu/image-field';
import { TvPreview } from '@/components/tv/tv-preview';
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Switch } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { addTvSlides, loadTv, MAX_VIDEO_MB, megabytes, onAir, orderTvSlides, removeTvSlide, saveTvSettings, sendTvVideo, tvImage, updateTvSlide, type TvProgram, type TvSettings, type TvSlide } from '@/lib/tv';

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MODES: { id: TvSettings['products']; title: string; text: string }[] = [
  { id: 'auto', title: 'Produtos automáticos', text: 'O sistema passa promoções, mais pedidos e os demais com foto, junto com as suas artes.' },
  { id: 'chosen', title: 'Eu escolho os produtos', text: 'Só passam os produtos e as artes da lista, na ordem que você definir.' },
  { id: 'off', title: 'Só as minhas artes', text: 'Nenhum produto do cardápio aparece.' },
];

function when(s: TvSlide) {
  const days = s.days.length === 7 ? 'Todos os dias' : [...s.days].sort().map((d) => DAYS[d]).join(', ');
  return `${days}${s.fromTime ? `, das ${s.fromTime} às ${s.toTime}` : ''}`;
}

/** Oxe TV: o que passa na TV do salão (produtos do cardápio e artes da loja), com prévia ao vivo. */
export default function TvPanelPage() {
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [program, setProgram] = useState<TvProgram | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<TvSlide | null>(null);
  const [picking, setPicking] = useState(false);
  const [tall, setTall] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const videoFile = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  // fechar a página no meio interrompe o envio
  useEffect(() => {
    if (progress === null) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((l) => {
        const ok = l.filter((s) => s.isActive && s.modules?.tv);
        setStores(ok);
        setStoreId(ok[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const load = useCallback(() => {
    if (!storeId) return Promise.resolve();
    return loadTv(storeId)
      .then(setProgram)
      .catch((e) => setError(e.message));
  }, [storeId]);
  useEffect(() => {
    load();
  }, [load]);

  // cada arte é buscada uma vez; a lista e a prévia usam a mesma
  const pending = useRef(new Map<string, Promise<string>>());
  const loadMedia = useCallback(
    (id: string) => {
      let p = pending.current.get(id);
      if (!p) {
        p = tvImage(storeId, id);
        pending.current.set(id, p);
        p.then((src) => setImages((m) => ({ ...m, [id]: src }))).catch(() => pending.current.delete(id));
      }
      return p;
    },
    [storeId],
  );
  useEffect(() => {
    program?.slides.filter((s) => !s.productId && !s.video).forEach((s) => loadMedia(s.id).catch(() => {}));
  }, [program, loadMedia]);

  const products = useMemo(() => new Map((program?.menu.categories ?? []).flatMap((c) => c.products.map((p) => [p.id, { p, c }] as const))), [program]);

  async function run(label: string, job: () => Promise<unknown>) {
    setBusy(label);
    setError('');
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await load();
      setBusy('');
    }
  }

  if (stores && !stores.length)
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        <h1 className="text-xl font-semibold md:text-2xl">Oxe TV</h1>
        <Alert>{error}</Alert>
        <Alert kind="info">A Oxe TV não está liberada para a sua loja. Fale com o suporte para contratar.</Alert>
      </div>
    );
  if (!program)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold md:text-2xl">Oxe TV</h1>
        {error ? <Alert>{error}</Alert> : <p className="text-sm text-zinc-500">Carregando…</p>}
      </div>
    );

  const { settings, slides } = program;
  const list = settings.products === 'chosen' ? slides : slides.filter((s) => !s.productId);
  const hidden = slides.length - list.length;

  const save = (patch: Partial<TvSettings>) => {
    const next = { ...settings, ...patch };
    setProgram({ ...program, settings: next });
    run('settings', () => saveTvSettings(storeId, next));
  };

  function move(s: TvSlide, dir: -1 | 1) {
    const other = list[list.indexOf(s) + dir];
    if (!other) return;
    const next = [...slides];
    const [a, b] = [next.indexOf(s), next.indexOf(other)];
    [next[a], next[b]] = [next[b], next[a]];
    setProgram({ ...program!, slides: next });
    run('order', () => orderTvSlides(storeId, next.map((x) => x.id)));
  }

  function upload(chosen: FileList | null) {
    const all = [...(chosen ?? [])];
    if (!all.length) return;
    run('upload', async () => {
      const failed: string[] = [];
      for (const f of all) {
        try {
          await addTvSlides(storeId, { image: await fileToDataUrl(f, 'tv'), title: f.name.replace(/\.[^.]+$/, '').slice(0, 80) });
        } catch (e) {
          failed.push(`${f.name}: ${f.type.startsWith('video/') ? 'use o botão Enviar vídeo' : (e as Error).message}`);
        }
      }
      if (failed.length) throw new Error(failed.join(' · '));
    });
  }

  const video = slides.find((s) => s.video);
  function uploadVideo(file: File | undefined) {
    if (!file) return;
    if (video && !confirm(`Cada loja tem um vídeo. "${nameOf(video)}" será apagado quando o novo terminar de subir. Continuar?`)) return;
    run('video', async () => {
      setProgress(0);
      try {
        await sendTvVideo(storeId, file, setProgress);
      } finally {
        setProgress(null);
      }
    });
  }

  const nameOf = (s: TvSlide) => (s.productId ? (products.get(s.productId)?.p.name ?? 'Produto fora do cardápio') : s.title || (s.video ? 'Vídeo sem nome' : 'Arte sem nome'));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-60 flex-1">
          <h1 className="text-xl font-semibold md:text-2xl">Oxe TV</h1>
          <p className="text-sm text-zinc-500">
            O que passa na TV do salão. Para ligar uma TV, use{' '}
            <Link href="/painel/telas" className="font-medium text-brand underline">
              Telas
            </Link>
            .
          </p>
        </div>
        {(stores?.length ?? 0) > 1 && (
          <Select
            value={storeId}
            onChange={(e) => {
              pending.current.clear();
              setProgram(null);
              setStoreId(e.target.value);
            }}
            className="w-auto"
            aria-label="Loja"
          >
            {stores!.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </header>
      <Alert>{error}</Alert>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="O que passa">
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="O que passa na TV">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.products === m.id}
                  onClick={() => settings.products !== m.id && save({ products: m.id })}
                  className={`flex flex-col gap-1 rounded-xl p-3 text-left ring-1 ${settings.products === m.id ? 'bg-brand/5 ring-2 ring-brand' : 'ring-zinc-200 hover:ring-zinc-300'}`}
                >
                  <span className="text-sm font-semibold">{m.title}</span>
                  <span className="text-xs text-zinc-600">{m.text}</span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
              <label className="flex items-center gap-2">
                Cada tela fica
                <Select value={settings.seconds} onChange={(e) => save({ seconds: Number(e.target.value) })} className="w-auto" aria-label="Segundos de cada tela">
                  {[...new Set([6, 8, 10, 15, 20, 30, settings.seconds])].sort((a, b) => a - b).map((n) => (
                    <option key={n} value={n}>
                      {n} segundos
                    </option>
                  ))}
                </Select>
              </label>
              {settings.products !== 'off' && (
                <>
                  <span className="flex items-center gap-2">
                    <Switch label="Mostrar preço" checked={settings.showPrice} onChange={(v) => save({ showPrice: v })} /> Mostrar preço
                  </span>
                  <span className="flex items-center gap-2">
                    <Switch label="Mostrar QR Code do cardápio" checked={settings.showQr} onChange={(v) => save({ showQr: v })} /> QR Code do cardápio
                  </span>
                </>
              )}
              {video && (
                <span className="flex items-center gap-2">
                  <Switch label="Som do vídeo" checked={settings.videoSound} onChange={(v) => save({ videoSound: v })} /> Som do vídeo
                </span>
              )}
            </div>
          </Card>

          <Card
            title={settings.products === 'chosen' ? 'Produtos e artes' : 'Minhas artes'}
            actions={
              <div className="flex flex-wrap gap-2">
                {settings.products === 'chosen' && (
                  <Button type="button" variant="ghost" onClick={() => setPicking(true)} disabled={!!busy}>
                    Escolher produtos
                  </Button>
                )}
                <Button type="button" onClick={() => files.current?.click()} disabled={!!busy}>
                  <ImagePlus aria-hidden className="h-4 w-4" /> {busy === 'upload' ? 'Enviando…' : 'Enviar artes'}
                </Button>
                {program.videoEnabled && (
                  <Button type="button" variant="ghost" onClick={() => videoFile.current?.click()} disabled={!!busy}>
                    <Film aria-hidden className="h-4 w-4" /> {video ? 'Trocar vídeo' : 'Enviar vídeo'}
                  </Button>
                )}
                <input
                  ref={videoFile}
                  type="file"
                  accept="video/mp4,.mp4"
                  aria-label="Arquivo do vídeo"
                  className="hidden"
                  onChange={(e) => {
                    uploadVideo(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={files}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    upload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            }
          >
            <p className="mb-3 text-sm text-zinc-600">
              Arte para TV deitada: <strong>1920 x 1080</strong>. Em pé: <strong>1080 x 1920</strong>. Ela aparece inteira, sem cortar.
              {program.videoEnabled && (
                <>
                  {' '}
                  Vídeo: <strong>um por loja</strong>, em MP4, até {MAX_VIDEO_MB} MB. Vai até o fim, e a prévia fica sem som.
                </>
              )}
            </p>
            {progress !== null && (
              <div className="mb-3 rounded-xl bg-zinc-50 p-3 text-sm" role="status">
                <p className="mb-2 text-zinc-700">{progress < 100 ? `Enviando o vídeo: ${progress}%. Não feche esta página.` : 'Guardando o vídeo no servidor…'}</p>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
                  <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}
            {!list.length ? (
              <p className="rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600">
                {settings.products === 'auto'
                  ? 'Nenhuma arte ainda: a TV passa só os produtos do cardápio que têm foto.'
                  : settings.products === 'chosen'
                    ? 'Nada na lista ainda. Escolha produtos ou envie artes; até lá a TV mostra só a marca da loja.'
                    : 'Nenhuma arte ainda. Até enviar a primeira, a TV mostra só a marca da loja.'}
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {list.map((s, n) => {
                  const item = s.productId ? products.get(s.productId) : undefined;
                  const src = s.productId ? item?.p.imageUrl : images[s.id];
                  const out = s.productId && !item?.p.isAvailable;
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="flex shrink-0 flex-col">
                        <button type="button" aria-label={`Subir ${nameOf(s)}`} disabled={!n || !!busy} onClick={() => move(s, -1)} className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30">
                          <ArrowUp aria-hidden className="h-4 w-4" />
                        </button>
                        <button type="button" aria-label={`Descer ${nameOf(s)}`} disabled={n === list.length - 1 || !!busy} onClick={() => move(s, 1)} className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30">
                          <ArrowDown aria-hidden className="h-4 w-4" />
                        </button>
                      </div>
                      <span className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
                        {s.video && <Film aria-hidden className="h-6 w-6 text-white/80" />}
                        {src && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={src} alt="" className={`h-full w-full ${s.productId ? 'object-cover' : 'object-contain'}`} />
                        )}
                      </span>
                      <div className="min-w-40 flex-1">
                        <p className="truncate text-sm font-medium">{nameOf(s)}</p>
                        <p className="text-xs text-zinc-500">
                          {s.video ? `Vídeo · ${megabytes(s.videoBytes ?? 0)}` : `${s.seconds ?? settings.seconds} s`} · {when(s)}
                        </p>
                      </div>
                      {out ? <Badge tone="amber">Em falta: não passa</Badge> : onAir(s, new Date(program.now).getTime(), program.timezone) ? <Badge tone="emerald">No ar</Badge> : <Badge>{s.isActive ? 'Fora do horário' : 'Desligada'}</Badge>}
                      <Switch label={`Passar ${nameOf(s)}`} checked={s.isActive} onChange={(v) => run('slide', () => updateTvSlide(storeId, s.id, { isActive: v }))} />
                      <span className="flex">
                        <button type="button" aria-label={`Editar ${nameOf(s)}`} title="Tempo, dias e horário" onClick={() => setEditing(s)} className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100">
                          <Pencil aria-hidden className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Tirar ${nameOf(s)}`}
                          title="Tirar da TV"
                          onClick={() => confirm(s.productId ? `Tirar "${nameOf(s)}" da TV? O produto continua no cardápio.` : `Apagar ${s.video ? 'o vídeo' : 'a arte'} "${nameOf(s)}"?`) && run('slide', () => removeTvSlide(storeId, s.id))}
                          className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 aria-hidden className="h-4 w-4" />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {hidden > 0 && (
              <p className="mt-3 text-xs text-zinc-500">
                {hidden === 1 ? '1 produto escolhido está guardado' : `${hidden} produtos escolhidos estão guardados`} e {hidden === 1 ? 'volta' : 'voltam'} ao usar &quot;Eu escolho os produtos&quot;.
              </p>
            )}
          </Card>
        </div>

        <div className="lg:sticky lg:top-4">
          <Card
            title="Prévia"
            actions={
              <div className="flex rounded-lg bg-zinc-100 p-0.5 text-xs font-medium">
                {[false, true].map((v) => (
                  <button key={String(v)} type="button" aria-pressed={tall === v} onClick={() => setTall(v)} className={`rounded-md px-3 py-1.5 ${tall === v ? 'bg-white shadow-sm' : 'text-zinc-600'}`}>
                    {v ? 'Em pé' : 'Deitada'}
                  </button>
                ))}
              </div>
            }
          >
            <div data-previa className={`mx-auto overflow-hidden rounded-xl ring-1 ring-zinc-300 ${tall ? 'w-52' : 'w-full'}`} style={{ aspectRatio: tall ? '9 / 16' : '16 / 9' }}>
              <TvPreview key={storeId} program={program} images={images} />
            </div>
            <p className="mt-3 text-xs text-zinc-500">As TVs ligadas mudam sozinhas em poucos segundos.</p>
          </Card>
        </div>
      </div>

      {editing && (
        <EditSlide
          slide={editing}
          name={nameOf(editing)}
          standard={settings.seconds}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            await updateTvSlide(storeId, editing.id, patch);
            setEditing(null);
            load();
          }}
        />
      )}
      {picking && (
        <PickProducts
          program={program}
          onClose={() => setPicking(false)}
          onAdd={async (ids) => {
            await addTvSlides(storeId, { productIds: ids });
            setPicking(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function EditSlide({ slide, name, standard, onClose, onSave }: { slide: TvSlide; name: string; standard: number; onClose: () => void; onSave: (p: Partial<Omit<TvSlide, 'id' | 'productId' | 'video' | 'videoBytes'>>) => Promise<void> }) {
  const [title, setTitle] = useState(slide.title);
  const [seconds, setSeconds] = useState(slide.seconds ? String(slide.seconds) : '');
  const [days, setDays] = useState(slide.days);
  const [timed, setTimed] = useState(!!slide.fromTime);
  const [from, setFrom] = useState(slide.fromTime ?? '11:00');
  const [to, setTo] = useState(slide.toTime ?? '15:00');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!days.length) return setError('Escolha pelo menos um dia');
    const n = seconds ? Number(seconds) : null;
    if (n !== null && (!Number.isInteger(n) || n < 4 || n > 120)) return setError('O tempo vai de 4 a 120 segundos');
    setSaving(true);
    setError('');
    try {
      await onSave({ ...(slide.productId ? {} : { title }), seconds: n, days, fromTime: timed ? from : null, toTime: timed ? to : null });
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return (
    <Modal
      title={name}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!slide.productId && (
          <Field label="Nome" hint="Só para você achar na lista. Não aparece na TV.">
            <Input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} />
          </Field>
        )}
        {!slide.video && (
          <Field label="Segundos na tela" hint={`Vazio usa o tempo padrão (${standard} segundos).`}>
            <Input value={seconds} onChange={(e) => setSeconds(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder={String(standard)} className="w-28" />
          </Field>
        )}
        <div className="text-sm">
          <p className="mb-1 font-medium text-zinc-700">Dias</p>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => {
              const on = days.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== i) : [...days, i])} className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${on ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white text-zinc-600 ring-zinc-300'}`}>
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-col gap-3 text-sm">
          <span className="flex items-center gap-2">
            <Switch label="Só em um horário" checked={timed} onChange={setTimed} /> Só em um horário
          </span>
          {timed && (
            <div className="flex items-end gap-3">
              <Field label="Das">
                <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="Às">
                <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
          )}
          {timed && from > to && <p className="text-xs text-zinc-500">Passa da meia-noite: começa no dia marcado e termina no dia seguinte.</p>}
        </div>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function PickProducts({ program, onClose, onAdd }: { program: TvProgram; onClose: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const [q, setQ] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const had = useMemo(() => new Set(program.slides.map((s) => s.productId)), [program]);
  const groups = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return program.menu.categories
      .map((c) => ({ c, products: c.products.filter((p) => words.every((w) => plain(`${p.name} ${c.name}`).includes(w))) }))
      .filter((g) => g.products.length);
  }, [program, q]);
  return (
    <Modal
      title="Escolher produtos"
      onClose={onClose}
      wide
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!ids.length || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onAdd(ids);
              } catch (e) {
                setError((e as Error).message);
                setSaving(false);
              }
            }}
          >
            {saving ? 'Adicionando…' : ids.length ? `Adicionar ${ids.length}` : 'Adicionar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <Search aria-hidden className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto ou categoria" className="w-full pl-9" />
        </label>
        <Alert>{error}</Alert>
        <div className="flex max-h-[50vh] flex-col gap-4 overflow-y-auto pr-1">
          {!groups.length && <p className="text-sm text-zinc-500">Nenhum produto encontrado.</p>}
          {groups.map(({ c, products }) => (
            <section key={c.id}>
              <h3 className="mb-1 text-xs font-semibold text-zinc-500">{c.name}</h3>
              <ul className="grid gap-1 sm:grid-cols-2">
                {products.map((p) => {
                  const already = had.has(p.id);
                  const now = priceOf({ p, c }).now;
                  return (
                    <li key={p.id}>
                      <label className={`flex items-center gap-3 rounded-lg p-2 text-sm ${already ? 'opacity-50' : 'cursor-pointer hover:bg-zinc-50'}`}>
                        <input type="checkbox" disabled={already} checked={already || ids.includes(p.id)} onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((x) => x !== p.id))} className="h-4 w-4 accent-[var(--brand-primary)]" />
                        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-100">
                          {p.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{p.name}</span>
                          <span className="text-xs text-zinc-500">
                            {already ? 'Já está na lista' : `${Number.isFinite(now) ? priceLabel(p, now) : ''}${p.imageUrl ? '' : ' · sem foto'}${p.isAvailable ? '' : ' · em falta'}`}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
