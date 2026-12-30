'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { countMarketplaceVisit } from '@/lib/visits';
import {
  Motorbike,
  Clock,
  CookingPot,
  CupSoda,
  Fish,
  Hamburger,
  IceCreamBowl,
  MapPin,
  Pizza,
  Sandwich,
  Search,
  ShoppingBag,
  Store,
  X,
  type LucideIcon,
} from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { InstallBanner, InstallInvite, useStandalone } from '@/components/install-app';
import { AppStores, AppTop, LiveOrder, OrderAgain } from './app-home';
import { SEARCH_INPUT_ID } from './app-tabs';
import { fetchCities, fetchStores, opensText, savedCity, storeHref, type MarketplaceCity, type MarketplaceStore } from '@/lib/marketplace';
import { PLATFORM_NAME } from '@/lib/platform';
import { askPushInApp } from '@/lib/push';

/** atalhos da busca: o texto vai para a busca; o ícone ajuda a achar sem ler */
const SUGGESTIONS: { label: string; icon: LucideIcon }[] = [
  { label: 'Pizza', icon: Pizza },
  { label: 'Hambúrguer', icon: Hamburger },
  { label: 'Açaí', icon: IceCreamBowl },
  { label: 'Lanche', icon: Sandwich },
  { label: 'Japonês', icon: Fish },
  { label: 'Marmita', icon: CookingPot },
  { label: 'Bebidas', icon: CupSoda },
];

/** a pessoa tocou no campo de busca do Início: a tela Buscar abre com o teclado (pela aba, não: ele cobriria o menu) */
let openKeyboard = false;

type City = { city: string; state: string };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
const sameCity = (a: City, b: City) => norm(a.city) === norm(b.city) && a.state === b.state;

/** Todas as cidades do Brasil (IBGE), carregadas só quando o cliente abre o seletor. */
let allCities: Promise<City[]> | null = null;
const loadAllCities = () =>
  (allCities ??= fetch('/cidades-br.json')
    .then((r) => r.json() as Promise<[string, string][]>)
    .then((list) => list.map(([city, state]) => ({ city, state })))
    .catch(() => {
      allCities = null;
      return [];
    }));

/**
 * Escolha da cidade: primeiro as cidades com loja no marketplace; ao digitar, busca entre todas as
 * cidades do Brasil (o cliente pode escolher a dele mesmo que ainda não tenha loja).
 */
function CityPicker({ cities, current, onPick, onClose }: { cities: MarketplaceCity[]; current: City | null; onPick: (c: City) => void; onClose?: () => void }) {
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState<City[] | null>(null);
  useEffect(() => {
    let alive = true;
    loadAllCities().then((l) => alive && setAll(l));
    return () => {
      alive = false;
    };
  }, []);
  // Esc fecha (no computador)
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = norm(filter);
  const storesIn = (c: City) => cities.find((x) => sameCity(x, c))?.stores ?? 0;
  const withStores = cities.filter((c) => !q || norm(`${c.city} ${c.state}`).includes(q));
  // demais cidades do Brasil: primeiro as que começam com o nome digitado, depois as que contêm
  const others =
    q.length >= 2 && all
      ? [...all.filter((c) => norm(c.city).startsWith(q)), ...all.filter((c) => !norm(c.city).startsWith(q) && norm(`${c.city} ${c.state}`).includes(q))]
          .filter((c) => !storesIn(c))
          .slice(0, 40)
      : [];

  const row = (c: City, stores: number) => (
    <li key={`${c.city}-${c.state}`}>
      <button
        onClick={() => onPick(stores ? (cities.find((x) => sameCity(x, c)) ?? c) : c)}
        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-zinc-50 ${current && sameCity(current, c) ? 'bg-yellow-50 font-medium' : ''}`}
      >
        <MapPin aria-hidden className="h-4 w-4 text-zinc-400" />
        <span className="flex-1">
          {c.city} <span className="text-zinc-500">/ {c.state}</span>
        </span>
        {stores > 0 && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
            {stores} {stores === 1 ? 'loja' : 'lojas'}
          </span>
        )}
      </button>
    </li>
  );

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Onde você está?" className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-2xl bg-white sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-2 border-b border-zinc-100 p-4">
          <h2 className="font-semibold">Onde você está?</h2>
          {onClose && (
            <button onClick={onClose} aria-label="Fechar" className="ml-auto rounded-lg p-1 text-zinc-500 hover:bg-zinc-100">
              <X className="h-5 w-5" />
            </button>
          )}
        </header>
        <div className="p-4 pb-2">
          <input
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Digite o nome da sua cidade"
            aria-label="Buscar cidade"
            className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand"
          />
        </div>
        <div className="overflow-y-auto p-2">
          {withStores.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Cidades com lojas</p>
              <ul>{withStores.map((c) => row(c, c.stores))}</ul>
            </>
          )}
          {others.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-zinc-400">Outras cidades</p>
              <ul>{others.map((c) => row(c, 0))}</ul>
            </>
          )}
          {q.length < 2 && withStores.length === 0 && <p className="p-4 text-center text-sm text-zinc-500">Digite o nome da sua cidade para procurar.</p>}
          {q.length >= 2 && all && !withStores.length && !others.length && <p className="p-4 text-center text-sm text-zinc-500">Nenhuma cidade encontrada com esse nome.</p>}
          {q.length >= 2 && !all && <p className="p-4 text-center text-sm text-zinc-500">Carregando cidades…</p>}
        </div>
      </div>
    </div>
  );
}

function StoreCard({ s }: { s: MarketplaceStore }) {
  const closed = !s.isOpenNow;
  return (
    <Link
      href={storeHref(s)}
      className={`group flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-200 transition hover:shadow-md hover:ring-zinc-300 ${closed ? 'opacity-70' : ''}`}
    >
      <div className="relative h-24 w-full" style={{ backgroundColor: s.primaryColor }}>
        {s.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
        {closed && <span className="absolute right-2 top-2 rounded-full bg-zinc-900/80 px-2 py-0.5 text-xs font-medium text-white">{s.isPaused ? 'Pausada' : 'Fechada'}</span>}
      </div>
      <div className="flex gap-3 p-4 pt-0">
        <span className="relative z-10 -mt-7 flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white text-lg font-bold shadow ring-1 ring-zinc-200" style={{ color: s.primaryColor }}>
          {s.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            s.brandName.charAt(0)
          )}
        </span>
        <div className="min-w-0 flex-1 pt-2">
          <h3 className="truncate font-semibold group-hover:underline">{s.brandName}</h3>
          <p className="truncate text-xs text-zinc-500">
            {s.storeName !== s.brandName ? `${s.storeName} · ` : ''}
            {s.neighborhood}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-4 text-xs text-zinc-600">
        {s.acceptsDelivery && (
          <span className="flex items-center gap-1">
            <Clock aria-hidden className="h-3.5 w-3.5" />
            {s.deliveryTimeMin}–{s.deliveryTimeMax} min
          </span>
        )}
        {s.acceptsDelivery && s.minFeeCents !== null && (
          <span className="flex items-center gap-1">
            <Motorbike aria-hidden className="h-3.5 w-3.5" />
            {s.minFeeCents === 0 ? 'Entrega grátis' : `a partir de ${formatBRL(s.minFeeCents)}`}
          </span>
        )}
        {!s.acceptsDelivery && s.acceptsPickup && (
          <span className="flex items-center gap-1">
            <ShoppingBag aria-hidden className="h-3.5 w-3.5" />
            Só retirada
          </span>
        )}
        {s.minOrderCents > 0 && <span>Mínimo {formatBRL(s.minOrderCents)}</span>}
      </div>
    </Link>
  );
}

/** Resultado de busca: a loja e os produtos que bateram com o termo. */
function SearchResult({ s }: { s: MarketplaceStore }) {
  return (
    <article className={`overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-200 ${s.isOpenNow ? '' : 'opacity-70'}`}>
      <Link href={storeHref(s)} className="flex items-center gap-3 p-4 hover:bg-zinc-50">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white font-bold ring-1 ring-zinc-200" style={{ color: s.primaryColor }}>
          {s.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            s.brandName.charAt(0)
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{s.brandName}</span>
          <span className="block truncate text-xs text-zinc-500">
            {s.neighborhood} · {s.isOpenNow ? `${s.deliveryTimeMin}–${s.deliveryTimeMax} min` : s.isPaused ? 'Pausada agora' : s.nextOpen ? opensText(s) : 'Fechada agora'}
          </span>
        </span>
        <span className="text-sm font-medium text-amber-700">Ver loja →</span>
      </Link>
      {s.products.length > 0 && (
        <ul className="grid grid-cols-1 gap-px border-t border-zinc-100 bg-zinc-100 sm:grid-cols-2">
          {s.products.map((p) => (
            <li key={p.id} className="bg-white">
              <Link href={storeHref(s)} className="flex items-center gap-3 p-3 hover:bg-zinc-50">
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imageUrl} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-400">
                    <Store aria-hidden className="h-5 w-5" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  {p.description && <span className="block truncate text-xs text-zinc-500">{p.description}</span>}
                  <span className="text-sm">
                    {p.fromPrice && <span className="text-xs text-zinc-500">a partir de </span>}
                    {formatBRL(p.priceCents)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** Última vitrine vista: ao trocar de aba no app, a tela volta na hora e atualiza em seguida. */
const memory: { cities: MarketplaceCity[] | null; city: City | null; stores: MarketplaceStore[] | null } = { cities: null, city: null, stores: null };
const remember = (part: Partial<typeof memory>) => void Object.assign(memory, part);

const settled = (q: string) => (q.trim().length >= 2 ? q.trim() : '');

/** view "search": a aba Buscar do app (no navegador, a mesma vitrine de sempre). */
export function Marketplace({ view = 'home', initialQuery = '' }: { view?: 'home' | 'search'; initialQuery?: string }) {
  const app = useStandalone();
  const [cities, setCities] = useState<MarketplaceCity[] | null>(memory.cities);
  const [city, setCity] = useState<City | null>(memory.city);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [term, setTerm] = useState(settled(initialQuery)); // termo já "assentado" (debounce)
  // o Next guarda a tela ao trocar de aba: se ela volta com outra busca no endereço, vale a do endereço
  const [urlQuery, setUrlQuery] = useState(initialQuery);
  if (urlQuery !== initialQuery) {
    setUrlQuery(initialQuery);
    if (settled(initialQuery) !== term) {
      setQuery(initialQuery);
      setTerm(settled(initialQuery));
    }
  }
  const [stores, setStores] = useState<MarketplaceStore[] | null>(settled(initialQuery) ? null : memory.stores);
  const [loadedTerm, setLoadedTerm] = useState(''); // termo a que a lista de lojas responde
  const [error, setError] = useState('');

  useEffect(() => countMarketplaceVisit(), []);

  // cidades + cidade salva; com uma cidade só, já entra nela
  useEffect(() => {
    fetchCities()
      .then((list) => {
        setCities(list);
        remember({ cities: list });
        const saved = savedCity.get();
        // cidade salva vale mesmo sem loja (o cliente escolheu a dele); com loja, usa a grafia do cadastro
        if (saved) setCity(list.find((c) => sameCity(c, saved)) ?? saved);
        else if (list.length === 1) setCity(list[0]);
        else if (list.length > 1) setPicking(true);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = settled(query);
      setTerm(next);
      // o endereço guarda a busca: ao voltar da loja, os resultados continuam lá
      if (view === 'search' && next !== settled(initialQuery)) window.history.replaceState(null, '', next ? `/buscar?q=${encodeURIComponent(next)}` : '/buscar');
    }, 300);
    return () => clearTimeout(t);
  }, [query, view, initialQuery]);

  // avisos do pedido ligados por padrão: o app pede a permissão assim que a pessoa escolhe a cidade
  useEffect(() => {
    if (app && city) askPushInApp();
  }, [app, city]);

  // veio do campo de busca do Início: já abre pronta para escrever
  useEffect(() => {
    if (!app || view !== 'search' || !openKeyboard) return;
    openKeyboard = false;
    document.getElementById(SEARCH_INPUT_ID)?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!city) return;
    let alive = true;
    fetchStores(city, term)
      .then((list) => {
        if (!alive) return;
        setStores(list);
        setLoadedTerm(term);
        if (!term) remember({ city, stores: list });
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [city, term]);

  function pick(c: City) {
    setPicking(false);
    // a mesma cidade de novo: a lista já está na tela (apagar deixaria “Carregando” para sempre)
    if (city && sameCity(c, city)) return;
    savedCity.set(c);
    setCity(c);
    setStores(null);
  }

  // no app, a lista antiga não aparece como se fosse o resultado da busca nova
  const searching = app && !!city && !!term && loadedTerm !== term;
  const cityName = city ? `${city.city} / ${city.state}` : null;
  const open = stores?.filter((s) => s.isOpenNow) ?? [];
  const closed = stores?.filter((s) => !s.isOpenNow) ?? [];

  return (
    <>
      <AppTop city={cityName} onCity={() => setPicking(true)}>
        {view === 'home' ? (
          <Link href="/buscar" onClick={() => (openKeyboard = true)} className="flex h-13 items-center gap-3 rounded-2xl bg-white px-4 text-zinc-600 shadow-md ring-1 ring-zinc-200">
            <Search aria-hidden className="h-5 w-5 shrink-0" />
            Buscar loja ou produto
          </Link>
        ) : (
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
            <input
              id={SEARCH_INPUT_ID}
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              maxLength={60}
              placeholder="Buscar loja ou produto"
              aria-label="Buscar loja ou produto"
              className="h-13 w-full rounded-2xl bg-white pl-12 pr-14 text-base shadow-md outline-none ring-1 ring-zinc-200 placeholder:text-zinc-600 focus:ring-2 focus:ring-zinc-900 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar a busca"
                onClick={() => {
                  setQuery('');
                  document.getElementById(SEARCH_INPUT_ID)?.focus();
                }}
                className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-zinc-600"
              >
                <X aria-hidden className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        {view === 'home' && (
          <nav aria-label="Categorias" className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
            {SUGGESTIONS.map(({ label, icon: Icon }) => (
              <Link
                key={label}
                href={`/buscar?q=${encodeURIComponent(label)}`}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-white pl-3 pr-4 text-sm ring-1 ring-zinc-200 active:bg-zinc-50"
              >
                <Icon aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-600" />
                {label}
              </Link>
            ))}
          </nav>
        )}
      </AppTop>

      <section className="bg-gradient-to-b from-yellow-50 to-white app:hidden">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pb-8 pt-10 sm:pt-14">
          <button onClick={() => setPicking(true)} className="flex w-fit items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-zinc-200 hover:bg-zinc-50">
            <MapPin aria-hidden className="h-4 w-4 text-amber-600" />
            {city ? (
              <>
                {city.city} / {city.state}
                <span className="text-amber-700">· trocar</span>
              </>
            ) : (
              'Escolha sua cidade'
            )}
          </button>
          <InstallInvite appName={PLATFORM_NAME} afterSeconds={30} />
          <InstallBanner appName={PLATFORM_NAME} text={city ? `As lojas de ${city.city} a um toque, direto da tela inicial.` : 'As lojas da sua cidade a um toque, direto da tela inicial.'} />
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">O que você quer pedir hoje?</h1>
          <div className="relative max-w-2xl">
            <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar loja ou produto: pizza, açaí, X-burger…"
              aria-label="Buscar loja ou produto"
              disabled={!city}
              className="w-full rounded-2xl border border-zinc-200 bg-white py-4 pl-12 pr-28 text-base shadow-sm outline-none focus:border-brand focus:ring-4 focus:ring-yellow-200 disabled:bg-zinc-50 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.parentElement?.querySelector('input')?.focus();
                  setQuery('');
                }}
                className="absolute right-2 top-1/2 flex min-h-11 -translate-y-1/2 items-center gap-1 rounded-xl px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100"
              >
                <X aria-hidden className="h-4 w-4" />
                Limpar
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map(({ label, icon: Icon }) => (
              <button
                key={label}
                onClick={() => setQuery(label)}
                disabled={!city}
                className={`group flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3 text-sm ring-1 transition ${
                  query === label ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white text-zinc-700 ring-zinc-200 hover:bg-zinc-50 hover:ring-zinc-300'
                }`}
              >
                <Icon
                  aria-hidden
                  strokeWidth={1.75}
                  className={`h-4 w-4 shrink-0 ${query === label ? '' : 'text-zinc-500 group-hover:text-brand group-disabled:group-hover:text-zinc-500'}`}
                />
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <main className="mx-auto flex max-w-6xl flex-col gap-8 px-4 pb-16 pt-4 app:gap-6 app:pb-6">
        {app && view === 'home' && <LiveOrder />}
        {error && <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}

        {cities && cities.length === 0 && !city && (
          <div className="rounded-2xl bg-zinc-50 p-10 text-center">
            <h2 className="text-xl font-semibold">Estamos chegando!</h2>
            <p className="mt-2 text-zinc-600">Escolha a sua cidade para ver as lojas que já vendem pelo {PLATFORM_NAME}.</p>
            <button onClick={() => setPicking(true)} className="mt-4 inline-block rounded-xl bg-brand px-5 py-2.5 font-medium text-brand-contrast">
              Escolher minha cidade
            </button>
          </div>
        )}

        {app && view === 'search' && !term && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">O que você quer pedir?</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {SUGGESTIONS.map(({ label, icon: Icon }) => (
                <li key={label}>
                  <button onClick={() => setQuery(label)} disabled={!city} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-zinc-50 px-4 text-left font-medium ring-1 ring-zinc-200 active:bg-zinc-100">
                    <Icon aria-hidden strokeWidth={1.75} className="h-5 w-5 shrink-0 text-zinc-600" />
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {searching && !error && <p className="text-zinc-600">Buscando…</p>}
        {city && !stores && !error && !(app && view === 'search') && <p className="text-zinc-500">Carregando lojas…</p>}

        {stores && term && !searching && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">
              {stores.length ? `Resultados para “${term}”` : `Nada encontrado para “${term}” em ${city?.city}`}
            </h2>
            {stores.map((s) => (
              <SearchResult key={s.storeId} s={s} />
            ))}
            {stores.length === 0 && (
              <p className="text-zinc-600">
                Procurava uma loja que não está aqui?{' '}
                <Link href="/indicar" className="inline-block py-2 font-medium text-zinc-900 underline">
                  Indique para a gente
                </Link>
              </p>
            )}
          </section>
        )}

        {stores && !term && app && view === 'home' && (
          <>
            {stores.length > 0 && !open.length && (
              <div className="rounded-2xl bg-yellow-50 px-4 py-3 ring-1 ring-yellow-200">
                <h2 className="font-semibold">Nenhuma loja aberta agora</h2>
                <p className="text-sm text-zinc-700">Você já pode ver os cardápios.</p>
              </div>
            )}
            <OrderAgain stores={stores} />
            <AppStores stores={stores} />
          </>
        )}

        {stores && !term && !(app && view === 'search') && (
          <>
            {!app && open.length > 0 && (
              <section>
                <h2 className="mb-3 text-lg font-semibold">Abertas agora</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {open.map((s) => (
                    <StoreCard key={s.storeId} s={s} />
                  ))}
                </div>
              </section>
            )}
            {!app && closed.length > 0 && (
              <section>
                <h2 className="mb-3 text-lg font-semibold text-zinc-600">Fechadas no momento</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {closed.map((s) => (
                    <StoreCard key={s.storeId} s={s} />
                  ))}
                </div>
              </section>
            )}
            {stores.length === 0 && city && (
              <div className="rounded-2xl bg-zinc-50 p-8 text-center sm:p-10">
                <Store aria-hidden className="mx-auto h-10 w-10 text-zinc-400" strokeWidth={1.5} />
                <h2 className="mt-3 text-xl font-semibold">Ainda não temos lojas em {city.city}</h2>
                <p className="mx-auto mt-2 max-w-md text-zinc-600">
                  Estamos chegando! Conhece uma loja boa por aí? Indique para a gente, e vamos tentar trazer.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button onClick={() => setPicking(true)} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
                    Trocar cidade
                  </button>
                  <Link href="/indicar" className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brand-contrast hover:brightness-95">
                    Indicar uma loja
                  </Link>
                </div>
              </div>
            )}
          </>
        )}

        <section className="app:hidden flex flex-col items-start gap-3 rounded-2xl bg-zinc-900 p-6 text-white sm:flex-row sm:items-center sm:p-8">
          <div className="flex-1">
            <h2 className="text-xl font-semibold">Tem um restaurante, pizzaria ou mercado?</h2>
            <p className="mt-1 text-white/70">Tenha seu delivery com a sua marca e apareça aqui para os clientes da sua cidade.</p>
          </div>
          <Link href="/para-empresas" className="rounded-xl bg-brand px-5 py-3 font-semibold text-brand-contrast hover:brightness-95">
            Seja parceiro
          </Link>
        </section>
      </main>

      {picking && cities && <CityPicker cities={cities} current={city} onPick={pick} onClose={() => setPicking(false)} />}
    </>
  );
}
