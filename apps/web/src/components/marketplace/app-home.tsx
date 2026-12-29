'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { tenantPath } from '@/lib/catalog-path';
import { opensText, storeHref, type MarketplaceStore } from '@/lib/marketplace';
import { isActive, REORDER_PARAM, statusText, useAllOrders, type TenantOrder } from '@/lib/my-orders';
import { useRefreshOrders } from './all-orders';

/** Peças da tela inicial do app do cliente. No navegador, a vitrine continua com as dela. */

function Logo({ url, name, color, className = 'h-12 w-12' }: { url?: string | null; name: string; color?: string; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white text-lg font-bold text-zinc-600 ring-1 ring-zinc-200 ${className}`} style={{ color }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        name.charAt(0)
      )}
    </span>
  );
}

/** Topo amarelo: cidade e busca. */
export function AppTop({ city, onCity, children }: { city: string | null; onCity: () => void; children: ReactNode }) {
  return (
    <div className="hidden app:block">
      <div className="bg-[#FFCC00] pb-9 pt-2 text-zinc-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4">
          <button onClick={onCity} className="flex min-h-12 min-w-0 items-center gap-2 text-left">
            <MapPin aria-hidden className="h-5 w-5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-xs">{city ? 'Lojas em' : 'Onde você está?'}</span>
              <span className="flex items-center gap-1 font-bold">
                <span className="truncate">{city ?? 'Escolha sua cidade'}</span>
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0" />
              </span>
            </span>
          </button>
          <span aria-hidden className="text-2xl font-black italic tracking-tight">
            Oxe!
          </span>
        </div>
      </div>
      <div className="mx-auto -mt-7 max-w-6xl px-4">{children}</div>
    </div>
  );
}

const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Pedido em andamento, de qualquer loja. */
export function LiveOrder() {
  const orders = useAllOrders();
  useRefreshOrders(orders);
  const live = orders.filter(isActive);
  if (!live.length) return null;
  const o = live[0];
  const due = o.dueAt && new Date(o.dueAt).getTime() > new Date(o.placedAt).getTime() ? ` · previsão até ${hm(o.dueAt)}` : '';
  return (
    <div className="flex flex-col gap-2">
      <Link href={`${tenantPath(o.tenant)}/pedido/${o.id}`} className="flex items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{o.brandName ?? o.storeName}</span>
          <span className="block text-sm text-zinc-700">
            {statusText(o)}
            {due}
          </span>
        </span>
        <span className="flex shrink-0 items-center text-sm font-semibold">
          Acompanhar
          <ChevronRight aria-hidden className="h-4 w-4" />
        </span>
      </Link>
      {live.length > 1 && (
        <Link href="/pedidos" className="flex min-h-11 items-center px-1 text-sm font-medium text-zinc-700">
          e mais {live.length - 1} em andamento
        </Link>
      )}
    </div>
  );
}

const MAX_AGAIN = 6;

/** Um cartão por pedido diferente (loja + itens), dos mais novos para os mais antigos. */
function repeatable(orders: TenantOrder[]) {
  const seen = new Set<string>();
  return orders
    .filter((o) => {
      const key = `${o.tenant}/${o.storeSlug}/${o.summary}`;
      if (!o.lines?.length || isActive(o) || o.status === 'cancelled' || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_AGAIN);
}

/** Pedidos já feitos neste aparelho: o toque abre a loja com os itens na sacola. */
export function OrderAgain({ stores }: { stores: MarketplaceStore[] }) {
  const list = repeatable(useAllOrders());
  if (!list.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">Peça de novo</h2>
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
        {list.map((o) => {
          const s = stores.find((x) => x.tenantSlug === o.tenant && x.storeSlug === o.storeSlug);
          const name = o.brandName ?? s?.brandName ?? o.storeName;
          return (
            <li key={`${o.tenant}/${o.id}`} className="w-64 shrink-0 snap-start scroll-ml-4">
              <Link
                href={`${tenantPath(o.tenant)}/${o.storeSlug}?${REORDER_PARAM}=${o.id}`}
                className="flex h-full items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-zinc-200 active:bg-zinc-50"
              >
                <Logo url={s?.logoUrl} name={name} color={s?.primaryColor} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="block truncate text-sm text-zinc-600">{o.summary}</span>
                  <span className="block text-sm font-semibold">
                    {s && !s.isOpenNow ? <span className="font-medium text-zinc-600">{opensText(s)}</span> : formatBRL(o.totalCents)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const unit = (s: MarketplaceStore) => (s.storeName !== s.brandName && !s.onlyStore ? `${s.storeName} · ` : '');

function OpenCard({ s }: { s: MarketplaceStore }) {
  const facts = s.acceptsDelivery
    ? [`${s.deliveryTimeMin}–${s.deliveryTimeMax} min`, s.minFeeCents === null ? '' : s.minFeeCents === 0 ? 'entrega grátis' : `entrega desde ${formatBRL(s.minFeeCents)}`]
    : [s.acceptsPickup ? 'Só retirada' : ''];
  if (s.minOrderCents > 0) facts.push(`mínimo ${formatBRL(s.minOrderCents)}`);
  return (
    <Link href={storeHref(s)} className="flex h-full flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-200 active:bg-zinc-50">
      <span className="block h-24 w-full" style={{ backgroundColor: s.primaryColor }}>
        {s.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
      </span>
      <span className="flex items-center gap-3 p-3">
        <Logo url={s.logoUrl} name={s.brandName} color={s.primaryColor} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{s.brandName}</span>
          <span className="block truncate text-sm text-zinc-600">
            {unit(s)}
            {s.neighborhood}
          </span>
          <span className="block text-sm text-zinc-600">{facts.filter(Boolean).join(' · ')}</span>
        </span>
      </span>
    </Link>
  );
}

const opensIn = (s: MarketplaceStore) => {
  if (!s.nextOpen) return Infinity;
  const [h, m] = s.nextOpen.time.split(':').map(Number);
  return s.nextOpen.inDays * 1440 + h * 60 + m;
};

/** Lojas do app: abertas em cartão; fechadas em linha, com a hora em que abrem. */
export function AppStores({ stores }: { stores: MarketplaceStore[] }) {
  const open = stores.filter((s) => s.isOpenNow);
  // Infinity - Infinity é NaN: loja sem horário fica no fim, na ordem que veio
  const closed = stores.filter((s) => !s.isOpenNow).sort((a, b) => (opensIn(a) === opensIn(b) ? 0 : opensIn(a) - opensIn(b)));
  return (
    <>
      {open.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Abertas agora</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((s) => (
              <li key={s.storeId}>
                <OpenCard s={s} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {closed.length > 0 && (
        <section>
          <h2 className="mb-1 text-lg font-semibold">{closed.every((s) => s.nextOpen) ? 'Abrem mais tarde' : 'Fechadas agora'}</h2>
          <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            {closed.map((s) => (
              <li key={s.storeId} className="border-b border-zinc-100">
                <Link href={storeHref(s)} className="flex min-h-16 items-center gap-3 py-2.5 active:bg-zinc-50">
                  <Logo url={s.logoUrl} name={s.brandName} color={s.primaryColor} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{s.brandName}</span>
                    <span className="block truncate text-sm text-zinc-600">
                      {unit(s)}
                      {s.neighborhood}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-zinc-100 px-3 py-1 text-sm font-medium text-zinc-800">{opensText(s)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
