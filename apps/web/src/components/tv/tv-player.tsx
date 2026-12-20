'use client';

import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { itemTags, priceOf, topSellers, type MenuItem } from '@/components/catalog/menu-highlights';
import { formatBRL } from '@/lib/api';
import { brandStyle } from '@/lib/catalog';
import { playlist, type ReadyOrder, type TvItem, type TvProgram } from '@/lib/tv';

/** quanto tempo o aviso de pedido pronto ocupa a tela */
const CALL_MS = 9_000;

/**
 * Cor do QR Code, que fica direto sobre a cor da marca (sem fundo branco): preto sempre que der
 * contraste, porque é o que todo celular lê; em marca escura, branco.
 */
function qrColor(brand: string) {
  const n = parseInt(brand.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) / 0.05 >= 4.5 ? '#000000' : '#ffffff';
}

/**
 * O que passa na TV. Ocupa o espaço que receber (tela cheia na TV, quadro pequeno na prévia do
 * painel), deitado ou em pé. Tudo é medido em "em" a partir do menor lado, sem depender do
 * tamanho da janela: assim funciona também com a imagem girada.
 */
export function TvPlayer({
  program,
  loadMedia,
  ready = [],
  rotation = 0,
  offset = 0,
  onCall,
}: {
  program: TvProgram;
  loadMedia: (id: string) => Promise<string>;
  ready?: ReadyOrder[];
  rotation?: number;
  /** diferença entre o relógio do servidor e o do aparelho (TV box costuma estar com a hora errada) */
  offset?: number;
  onCall?: () => void;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const turned = rotation === 90 || rotation === 270;
  const w = turned ? box.h : box.w;
  const h = turned ? box.w : box.h;
  const tall = h > w;

  // ------------------------------------------------------------ programação
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  const items = useMemo(() => playlist(program, tick + offset), [program, tick, offset]);
  const [cur, setCur] = useState<{ item: TvItem; n: number } | null>(null);
  const list = useRef(items);
  useEffect(() => {
    list.current = items;
  }, [items]);
  // o item na tela sempre vem da programação atual (preço novo aparece sem esperar a volta)
  const shown = cur && (items.find((i) => i.key === cur.item.key) ?? null);
  const showing = shown ? cur : items[0] ? { item: items[0], n: -1 } : null;
  const item = shown ?? showing?.item;
  const key = item?.key;
  const seconds = item?.seconds ?? 10;
  const round = showing?.n ?? -1;
  const many = items.length > 1; // um item só fica parado, sem piscar
  useEffect(() => {
    if (!key || !many) return;
    const t = setTimeout(() => {
      const l = list.current;
      if (!l.length) return setCur(null);
      const at = l.findIndex((i) => i.key === key);
      setCur({ item: l[(at + 1) % l.length], n: round + 1 });
    }, seconds * 1000);
    return () => clearTimeout(t);
  }, [key, seconds, round, many]);

  // artes: baixa uma vez e guarda enquanto a tela estiver aberta (continua passando sem internet)
  const [media, setMedia] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const i of items) {
      const id = i.media;
      if (!id || asked.current.has(id)) continue;
      asked.current.add(id);
      loadMedia(id)
        .then((src) => setMedia((m) => ({ ...m, [id]: src })))
        .catch(() => asked.current.delete(id)); // tenta de novo na próxima volta
    }
  }, [items, loadMedia]);

  const [qr, setQr] = useState('');
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/c/${program.tenant}/${program.store}`;
  const dark = qrColor(program.menu.branding.primaryColor);
  useEffect(() => {
    QRCode.toDataURL(link, { margin: 0, width: 480, color: { dark, light: '#00000000' } }).then(setQr).catch(() => {});
  }, [link, dark]);

  // ------------------------------------------------------------ pedidos prontos
  const calls = useReadyCalls(ready, onCall);

  const top = useMemo(() => topSellers(program.menu.popular), [program.menu.popular]);
  const { branding } = program.menu;
  const showQr = program.settings.showQr && !!qr;

  return (
    <div ref={measure} style={brandStyle(branding)} className="relative h-full w-full overflow-hidden bg-black">
      {w > 0 && (
        <div
          data-tv={tall ? 'pe' : 'deitada'}
          className="absolute left-1/2 top-1/2 flex flex-col overflow-hidden bg-zinc-950 text-white"
          style={{ width: w, height: h, marginLeft: -w / 2, marginTop: -h / 2, fontSize: Math.min(w, h) / 36, transform: turned ? `rotate(${rotation}deg)` : undefined }}
        >
          <div className="relative min-h-0 flex-1">
            {!item ? (
              <Empty program={program} qr={showQr ? qr : ''} />
            ) : (
              <div key={`${item.key}:${round}`} className="absolute inset-0 animate-[tv-fade_700ms_ease-out_both]">
                {item.product ? (
                  <ProductSlide item={item.product} tall={tall} top={top} price={program.settings.showPrice} qr={showQr ? qr : ''} logo={branding.logoUrl} name={branding.displayName} seconds={seconds} />
                ) : media[item.media] ? (
                  // a arte aparece inteira, sem cortar nem esticar
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={media[item.media]} alt="" className="h-full w-full object-contain" />
                ) : (
                  <Empty program={program} qr="" />
                )}
              </div>
            )}
          </div>
          {ready.length > 0 && <ReadyBar ready={ready} />}
          {calls.length > 0 && <ReadyCall orders={calls} />}
        </div>
      )}
    </div>
  );
}

/** Pedidos que acabaram de ficar prontos (os que já estavam prontos ao abrir a tela não chamam de novo). */
export function useReadyCalls(ready: ReadyOrder[], onCall?: () => void) {
  const known = useRef<Set<string> | null>(null);
  const [calls, setCalls] = useState<ReadyOrder[]>([]);
  const ring = useRef(onCall);
  useEffect(() => {
    ring.current = onCall;
  }, [onCall]);
  useEffect(() => {
    const first = !known.current;
    const fresh = ready.filter((o) => !known.current?.has(o.id));
    known.current = new Set(ready.map((o) => o.id));
    if (first || !fresh.length) return;
    setCalls((c) => [...fresh, ...c].slice(0, 4));
    ring.current?.();
  }, [ready]);
  useEffect(() => {
    if (!calls.length) return;
    const t = setTimeout(() => setCalls([]), CALL_MS);
    return () => clearTimeout(t);
  }, [calls]);
  return calls;
}

function ReadyBar({ ready }: { ready: ReadyOrder[] }) {
  return (
    <div data-ready className="relative flex shrink-0 items-center overflow-hidden bg-emerald-700" style={{ height: '3.6em' }}>
      <span className="flex h-full shrink-0 items-center bg-emerald-900 font-bold" style={{ padding: '0 1em' }}>
        <span style={{ fontSize: '1.15em' }}>Prontos para retirar</span>
      </span>
      {/* o que não couber vai para a linha de baixo, escondida: nenhum número aparece cortado */}
      <span className="flex h-full min-w-0 flex-1 flex-wrap overflow-hidden whitespace-nowrap">
        {ready.map((o) => (
          <span key={o.id} className="shrink-0" style={{ paddingLeft: '1.4em', height: '3.6em', lineHeight: '3.6em' }}>
            <strong className="font-black" style={{ fontSize: '1.7em', lineHeight: 1 }}>
              #{o.number}
            </strong>
            <span style={{ fontSize: '1.15em', lineHeight: 1, marginLeft: '0.4em' }}>{o.name}</span>
          </span>
        ))}
      </span>
    </div>
  );
}

function ReadyCall({ orders }: { orders: ReadyOrder[] }) {
  const one = orders.length === 1;
  return (
    <div data-call className="absolute inset-0 flex flex-col items-center justify-center bg-emerald-700 text-center animate-[tv-fade_400ms_ease-out_both]">
      <p className="font-bold" style={{ fontSize: '2.6em' }}>
        {one ? 'Pedido pronto!' : 'Pedidos prontos!'}
      </p>
      <div className="flex flex-wrap items-center justify-center" style={{ margin: '1em 0' }}>
        {orders.map((o) => (
          <div key={o.id} className="rounded-3xl bg-white text-emerald-800" style={{ margin: '0.6em', padding: '0.6em 1.6em' }}>
            <p className="font-black leading-none" style={{ fontSize: one ? '9em' : '5em' }}>
              #{o.number}
            </p>
            <p className="font-bold" style={{ fontSize: one ? '2.6em' : '1.7em', marginTop: '0.2em' }}>
              {o.name}
            </p>
          </div>
        ))}
      </div>
      <p className="font-semibold" style={{ fontSize: '1.9em' }}>
        Retire no balcão
      </p>
    </div>
  );
}

/** Sem nada para passar agora: a marca da loja. */
function Empty({ program, qr }: { program: TvProgram; qr: string }) {
  const { branding } = program.menu;
  return (
    <div className="flex h-full flex-col items-center justify-center bg-brand text-center text-brand-contrast">
      {branding.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={branding.logoUrl} alt="" className="rounded-3xl bg-white object-contain" style={{ width: '10em', height: '10em', padding: '0.6em', marginBottom: '1em' }} />
      )}
      <p className="font-black" style={{ fontSize: '3.4em', padding: '0 0.5em' }}>
        {branding.displayName}
      </p>
      {qr && <Qr src={qr} />}
    </div>
  );
}

function Qr({ src }: { src: string }) {
  return (
    <div className="flex items-center text-left" style={{ marginTop: '1.6em' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="QR Code do cardápio" className="shrink-0" style={{ width: '7.5em', height: '7.5em' }} />
      <span className="font-semibold leading-tight" style={{ fontSize: '1.25em', marginLeft: '0.8em' }}>
        Aponte a câmera
        <br />e veja o cardápio
      </span>
    </div>
  );
}

const clamp = (lines: number) => ({ display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, WebkitLineClamp: lines, overflow: 'hidden' });

/** Produto: a foto de um lado (ou em cima, com a TV em pé) e nome, preço e QR no outro. */
function ProductSlide({ item, tall, top, price, qr, logo, name, seconds }: { item: MenuItem; tall: boolean; top: Set<string>; price: boolean; qr: string; logo: string | null; name: string; seconds: number }) {
  const { now, before, from } = priceOf(item);
  const off = before ? Math.round(((before - now) / before) * 100) : 0;
  // o painel já tem a cor da marca: a etiqueta da loja vai em branco para aparecer
  const tags = itemTags(item, top.has(item.p.id), off).map((t) => (t.className.includes('bg-brand') ? { ...t, className: 'bg-white text-zinc-900' } : t));
  const long = item.p.name.length > 26;
  return (
    <div className={`flex h-full ${tall ? 'flex-col' : 'flex-row'}`}>
      <div className="relative shrink-0 overflow-hidden bg-zinc-900" style={tall ? { height: '56%' } : { width: '56%' }}>
        {item.p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.p.imageUrl} alt="" className="h-full w-full object-cover" style={{ animation: `kiosk-zoom ${seconds * 1000 + 1500}ms linear both` }} />
        ) : (
          <span className="flex h-full w-full items-center justify-center font-black text-white/20" style={{ fontSize: '14em' }}>
            {item.p.name[0]}
          </span>
        )}
      </div>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col justify-center bg-brand text-brand-contrast" style={{ padding: tall ? '1.5em 2em' : '2em 2.4em' }}>
        <div className="flex items-center" style={{ marginBottom: '1.2em' }}>
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="shrink-0 rounded-xl bg-white object-contain" style={{ width: '3.4em', height: '3.4em', padding: '0.2em', marginRight: '0.8em' }} />
          )}
          <span className="font-bold opacity-90" style={{ fontSize: '1.4em', ...clamp(1) }}>
            {name}
          </span>
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap" style={{ marginBottom: '0.6em' }}>
            {tags.map((t) => (
              <span key={t.label} className={`rounded-full font-bold ${t.className}`} style={{ padding: '0.25em 0.9em', margin: '0 0.5em 0.4em 0', fontSize: '1.2em' }}>
                {t.label}
              </span>
            ))}
          </div>
        )}
        <p className="font-black leading-tight" style={{ fontSize: long ? '2.5em' : '3.3em', ...clamp(3) }}>
          {item.p.name}
        </p>
        {item.p.description && (
          <p className="leading-snug opacity-85" style={{ fontSize: '1.35em', marginTop: '0.6em', ...clamp(tall ? 2 : 3) }}>
            {item.p.description}
          </p>
        )}
        {price && Number.isFinite(now) && (
          <p className="flex flex-wrap items-baseline" style={{ marginTop: '0.8em' }}>
            {from && <span className="opacity-85" style={{ fontSize: '1.3em', marginRight: '0.5em' }}>a partir de</span>}
            <span className="font-black leading-none" style={{ fontSize: '4em' }}>
              {formatBRL(now)}
            </span>
            {before && (
              <span className="line-through opacity-70" style={{ fontSize: '1.7em', marginLeft: '0.6em' }}>
                {formatBRL(before)}
              </span>
            )}
            {item.p.soldByWeight && <span className="opacity-85" style={{ fontSize: '1.4em', marginLeft: '0.4em' }}>o kg</span>}
          </p>
        )}
        {qr && <Qr src={qr} />}
      </div>
    </div>
  );
}
