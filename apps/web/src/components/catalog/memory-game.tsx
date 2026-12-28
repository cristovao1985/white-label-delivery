'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Beef,
  CakeSlice,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Drumstick,
  Fish,
  Gamepad2,
  IceCreamCone,
  Pizza,
  RotateCcw,
  Salad,
  Sandwich,
  type LucideIcon,
} from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { PUBLIC_API_URL, type PublicBranding, type PublicMenu } from '@/lib/catalog';
import { Sheet } from './sheet';
import { sellsNow } from '@/lib/sale-days';

/**
 * Jogo da memória com o cardápio da própria loja, para passar o tempo enquanto o pedido fica pronto.
 * Sem prêmio: é só diversão (e o cliente vê os produtos). Fecha a qualquer momento.
 */

const PAIRS = 6;
const BEST_KEY = 'dwl.memory.best';
const ICONS: LucideIcon[] = [Pizza, Sandwich, CupSoda, IceCreamCone, Coffee, Salad, Beef, Fish, Cookie, Croissant, Drumstick, CakeSlice];

interface Face {
  key: string;
  name: string | null;
  imageUrl: string | null;
  price: string | null;
  icon: LucideIcon;
}
interface Card {
  id: number;
  face: Face;
}

function shuffle<T>(list: T[]) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Produto sem foto: um desenho que combine com o nome (sabor de pizza é pizza). */
const ICON_WORDS: [RegExp, LucideIcon][] = [
  [/refri|coca|guaran|suco|soda|água|agua|cerveja|bebida|lata|litro/i, CupSoda],
  [/burg|lanche|sanduíche|sanduiche|hot ?dog|misto|x-/i, Sandwich],
  [/sorvete|açaí|acai|picolé|milk ?shake/i, IceCreamCone],
  [/café|cafe|cappuccino|expresso/i, Coffee],
  [/salada/i, Salad],
  [/peixe|tilápia|tilapia|salmão|camarão/i, Fish],
  [/frango|asa|coxa|galinha/i, Drumstick],
  [/carne|picanha|costela|bife|churrasco/i, Beef],
  [/bolo|torta|doce|brownie|pudim/i, CakeSlice],
  [/cookie|biscoito/i, Cookie],
  [/croissant|pão|pao|salgado/i, Croissant],
  [/pizza/i, Pizza],
];
const iconFor = (name: string, pizza: boolean) => (pizza ? Pizza : (ICON_WORDS.find(([re]) => re.test(name))?.[1] ?? null));

/** Produtos do cardápio (com foto primeiro); faltando, completa com desenhos de comida. */
function facesFrom(menu: PublicMenu | null): Face[] {
  const products = (menu?.categories ?? []).flatMap((c) =>
    c.products
      .filter(sellsNow)
      .map((p) => {
        const sizes = Object.values(p.sizePrices ?? {});
        const price = c.kind === 'pizza' ? (sizes.length ? `a partir de ${formatBRL(Math.min(...sizes))}` : null) : p.fromCents !== undefined ? (p.fromCents ? `a partir de ${formatBRL(p.fromCents)}` : null) : formatBRL(p.promoPriceCents ?? p.priceCents);
        return { key: p.id, name: p.name, imageUrl: p.imageUrl, price, pizza: c.kind === 'pizza' };
      }),
  );
  const withPhoto = shuffle(products.filter((p) => p.imageUrl));
  const without = shuffle(products.filter((p) => !p.imageUrl));
  const icons = shuffle(ICONS);
  const picked: Face[] = [...withPhoto, ...without].slice(0, PAIRS).map((p, i) => ({ ...p, icon: iconFor(p.name, p.pizza) ?? icons[i % icons.length] }));
  for (let i = picked.length; i < PAIRS; i++) picked.push({ key: `icon-${i}`, name: null, imageUrl: null, price: null, icon: icons[i % icons.length] });
  return picked;
}

const deal = (faces: Face[]): Card[] => shuffle(faces.flatMap((face) => [face, face])).map((face, id) => ({ id, face }));

export function MemoryGame({
  tenantKey,
  storeSlug,
  branding,
  orderNumber,
  statusText,
  onClose,
}: {
  tenantKey: string;
  storeSlug: string;
  branding: PublicBranding;
  orderNumber: number;
  /** etapa atual do pedido (muda enquanto o cliente joga) */
  statusText: string;
  onClose: () => void;
}) {
  const [faces, setFaces] = useState<Face[] | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [moves, setMoves] = useState(0);
  const [last, setLast] = useState<Face | null>(null);
  const [best, setBest] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const v = Number(localStorage.getItem(BEST_KEY));
    return v > 0 ? v : null;
  });
  const lock = useRef(false);

  // o pedido mudou enquanto joga: mostra por cima
  const [startStatus] = useState(statusText);
  const changed = statusText !== startStatus;

  useEffect(() => {
    let alive = true;
    fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/stores/${storeSlug}`)
      .then((r) => (r.ok ? (r.json() as Promise<PublicMenu>) : null))
      .catch(() => null)
      .then((menu) => {
        if (!alive) return;
        const f = facesFrom(menu);
        setFaces(f);
        setCards(deal(f));
      });
    return () => {
      alive = false;
    };
  }, [tenantKey, storeSlug]);

  const done = faces !== null && matched.size === PAIRS;

  function restart() {
    if (!faces) return;
    setCards(deal(faces));
    setOpen([]);
    setMatched(new Set());
    setMoves(0);
    setLast(null);
    lock.current = false;
  }

  function flip(card: Card) {
    if (lock.current || open.includes(card.id) || matched.has(card.face.key)) return;
    const next = [...open, card.id];
    setOpen(next);
    if (next.length < 2) return;
    const total = moves + 1;
    setMoves(total);
    const [a, b] = next.map((id) => cards.find((c) => c.id === id)!);
    if (a.face.key === b.face.key) {
      const m = new Set(matched).add(a.face.key);
      setMatched(m);
      setOpen([]);
      setLast(a.face);
      if (m.size === PAIRS && (best === null || total < best)) {
        setBest(total);
        localStorage.setItem(BEST_KEY, String(total));
      }
    } else {
      lock.current = true;
      setTimeout(() => {
        setOpen([]);
        lock.current = false;
      }, 800);
    }
  }

  return (
    <Sheet onClose={onClose} label="Jogo da memória">
      <header className="flex items-center gap-2 border-b border-zinc-100 px-4 py-3 pr-14">
        <Gamepad2 aria-hidden strokeWidth={1.75} className="h-5 w-5 shrink-0 text-zinc-700" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Jogo da memória</p>
          <p className="truncate text-xs text-zinc-500">
            Pedido #{orderNumber} · {statusText}
          </p>
        </div>
      </header>

      {changed && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <span className="min-w-0 flex-1 font-medium">Atualização: {statusText}</span>
          <button onClick={onClose} className="shrink-0 text-xs font-medium underline">
            Ver pedido
          </button>
        </div>
      )}

      <div className="flex items-center justify-between px-4 pt-3 text-xs text-zinc-500">
        <span>
          {matched.size}/{PAIRS} pares · {moves} jogada{moves === 1 ? '' : 's'}
        </span>
        <span>{best ? `Seu recorde: ${best} jogadas` : 'Ache os pares'}</span>
      </div>

      {!faces ? (
        <p className="px-4 py-16 text-center text-sm text-zinc-400">Embaralhando as cartas…</p>
      ) : (
        <div className="grid grid-cols-3 gap-2 p-4 sm:grid-cols-4">
          {cards.map((card) => {
            const up = open.includes(card.id) || matched.has(card.face.key);
            const isMatched = matched.has(card.face.key);
            const Icon = card.face.icon;
            return (
              <button
                key={card.id}
                onClick={() => flip(card)}
                aria-label={up ? (card.face.name ?? 'Carta virada') : 'Carta escondida'}
                className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-xl transition duration-200 ${
                  up ? `bg-white ring-1 ${isMatched ? 'ring-2 ring-brand' : 'ring-zinc-200'}` : 'bg-brand active:scale-95'
                }`}
              >
                {up ? (
                  card.face.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={card.face.imageUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-zinc-700">
                      <Icon aria-hidden strokeWidth={1.5} className="h-8 w-8" />
                      {card.face.name && <span className="line-clamp-2 text-center text-[11px] leading-tight">{card.face.name}</span>}
                    </span>
                  )
                ) : branding.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={branding.logoUrl} alt="" className="h-1/2 w-1/2 rounded-lg bg-white/90 object-contain p-1" />
                ) : (
                  <span className="text-2xl font-bold text-brand-contrast">{branding.displayName[0]}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* par encontrado: mostra o produto (sem prêmio, só para dar água na boca) */}
      <div className="min-h-12 px-4 pb-2">
        {done ? (
          <div className="flex items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <strong>Mandou bem!</strong> {moves} jogadas{best === moves ? ' · novo recorde' : ''}.
            </span>
            <button onClick={restart} className="flex shrink-0 items-center gap-1 text-sm font-medium text-zinc-800">
              <RotateCcw aria-hidden className="h-4 w-4" />
              Jogar de novo
            </button>
          </div>
        ) : last?.name ? (
          <p className="truncate rounded-xl bg-zinc-50 px-3 py-2 text-sm">
            Par! <strong>{last.name}</strong>
            {last.price ? <span className="text-zinc-500"> · {last.price}</span> : null}
          </p>
        ) : null}
      </div>

      <div className="flex gap-2 border-t border-zinc-100 p-4">
        <button onClick={restart} className="flex-1 rounded-xl border border-zinc-300 py-2.5 text-sm font-medium">
          Embaralhar
        </button>
        <button onClick={onClose} className="flex-1 rounded-xl bg-brand py-2.5 text-sm font-medium text-brand-contrast">
          Fechar e ver o pedido
        </button>
      </div>
    </Sheet>
  );
}
