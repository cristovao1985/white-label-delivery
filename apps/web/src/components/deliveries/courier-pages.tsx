'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, MapPin, MessageCircle, Navigation, Phone, Route as RouteIcon, StickyNote } from '@/components/icons';
import { formatBRL, optionLabel } from '@/lib/api';
import { qtyLabel } from '@/lib/weight';
import { contrastColor } from '@/lib/brand';
import { PAYMENT_LABEL, RECEIVE_METHODS, formatPhone, type ReceiveMethod } from '@/lib/orders';
import { addressLine, googleMapsUrl, googleRouteUrl, stopPoint, wazeUrl, type PublicStop, type PublicStore } from '@/lib/routes';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/** Chamadas das páginas do entregador: sem login (o link assinado é a autorização). */
export async function courierApi<T>(path: string, method: 'GET' | 'POST' = 'GET', payload?: unknown): Promise<T> {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    ...(payload !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.message ?? 'Não foi possível carregar');
  return body as T;
}

const digits = (s: string) => s.replace(/\D/g, '');
const waLink = (phone: string) => `https://wa.me/${digits(phone).length <= 11 ? `55${digits(phone)}` : digits(phone)}`;

/** Moldura com a marca da loja. */
export function CourierFrame({ store, title, children }: { store: PublicStore | null; title: string; children: ReactNode }) {
  const color = store?.primaryColor || '#18181b';
  const style = { '--brand-primary': color, '--brand-contrast': contrastColor(color) } as CSSProperties;
  return (
    <div className="min-h-dvh bg-zinc-100" style={style}>
      <header className="bg-brand px-4 py-3 text-brand-contrast">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo da loja, URL externa qualquer */}
          {store?.logoUrl && <img src={store.logoUrl} alt="" className="h-9 w-9 rounded-lg bg-white object-cover" />}
          <div className="min-w-0">
            <div className="truncate font-semibold">{store?.displayName || store?.name || ''}</div>
            <div className="text-xs opacity-80">{title}</div>
          </div>
        </div>
      </header>
      <main className="mx-auto flex max-w-xl flex-col gap-3 p-3 pb-10">{children}</main>
    </div>
  );
}

export function CourierError({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-100 p-6">
      <div className="max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm">
        <p className="font-semibold">Não deu para abrir</p>
        <p className="mt-1 text-sm text-zinc-600">{message}</p>
      </div>
    </div>
  );
}

/** Rota inteira (loja → paradas na ordem) no Google Maps. */
export function FullRouteButton({ store, stops }: { store: PublicStore; stops: PublicStop[] }) {
  const pending = stops.filter((s) => !s.deliveredAt && s.status !== 'cancelled' && s.deliveryAddress);
  const url = googleRouteUrl(
    store,
    pending.map((s) => ({ point: stopPoint(s), address: addressLine(s.deliveryAddress!, store.state) })),
  );
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 font-semibold text-brand-contrast shadow-sm">
      <RouteIcon aria-hidden className="h-5 w-5" />
      Abrir rota completa no Google Maps ({pending.length} {pending.length === 1 ? 'parada' : 'paradas'})
    </a>
  );
}

/** Uma parada: cliente, endereço, cobrança, navegação e "Entreguei". */
export function StopCard({
  stop: s,
  store,
  index,
  token,
  onDelivered,
}: {
  stop: PublicStop;
  store: PublicStore;
  index?: number;
  token: string;
  onDelivered: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // loja não definiu a forma: o entregador informa como o cliente pagou
  const askMethod = !s.isPaid && !s.paymentMethod;
  const [method, setMethod] = useState<ReceiveMethod | ''>('');
  const a = s.deliveryAddress;
  const dest = { point: stopPoint(s), address: a ? addressLine(a, store.state) : '' };
  const delivered = !!s.deliveredAt || s.status === 'completed';
  const toCollect = !s.isPaid ? s.totalCents : 0;
  const change = !s.isPaid && s.changeForCents && s.changeForCents > s.totalCents ? s.changeForCents - s.totalCents : 0;

  async function markDelivered() {
    if (askMethod && !method) return setError('Escolha como o cliente pagou');
    if (!confirm(`Confirmar a entrega do pedido #${s.number} para ${s.customerName}?`)) return;
    setBusy(true);
    setError('');
    try {
      await courierApi(`/public/link/${encodeURIComponent(token)}/orders/${s.orderId}/delivered`, 'POST', method ? { paymentMethod: method } : undefined);
      onDelivered();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`rounded-2xl bg-white p-4 shadow-sm ${delivered ? 'opacity-60' : ''}`}>
      <header className="flex items-center gap-3">
        {index != null && (
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${delivered ? 'bg-emerald-600 text-white' : 'bg-zinc-900 text-white'}`}>
            {delivered ? <Check aria-hidden className="h-4 w-4" /> : index}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-semibold">{s.customerName}</div>
          <div className="text-xs text-zinc-500">Pedido #{s.number}</div>
        </div>
        {delivered && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Entregue</span>}
        {s.status === 'cancelled' && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Cancelado</span>}
      </header>

      {a && (
        <div className="mt-3 flex gap-2 text-[15px]">
          <MapPin aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-zinc-500" />
          <div>
            <div className="font-medium">
              {a.street}, {a.number}
              {a.complement ? ` - ${a.complement}` : ''}
            </div>
            <div className="text-zinc-600">
              {a.neighborhood} · {a.city}
            </div>
            {a.reference && <div className="mt-1 text-sm text-zinc-700">Ref.: {a.reference}</div>}
            {s.locationSource === 'approximate' && <div className="mt-1 text-xs text-amber-700">Ponto no mapa aproximado: confira o número.</div>}
          </div>
        </div>
      )}

      <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${toCollect ? 'bg-amber-50 text-amber-950' : 'bg-emerald-50 text-emerald-900'}`}>
        {toCollect ? (
          <>
            <div className="font-semibold">
              Cobrar {formatBRL(toCollect)}
              {s.paymentMethod ? ` no ${(PAYMENT_LABEL[s.paymentMethod as keyof typeof PAYMENT_LABEL] ?? s.paymentMethod).toLowerCase()}` : ''}
            </div>
            {change > 0 && <div>Levar troco de {formatBRL(change)} (cliente paga com {formatBRL(s.changeForCents!)})</div>}
          </>
        ) : (
          <div className="font-semibold">Já pago: não cobrar</div>
        )}
      </div>

      {!!s.items?.length && (
        <details open={!delivered} className="mt-3 rounded-xl border border-zinc-200 px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold">
            Itens do pedido ({s.items.reduce((n, i) => n + (i.soldByWeight ? 1 : i.quantity), 0)})
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5 text-[15px]">
            {s.items.map((i, k) => (
              <li key={k}>
                <span className="font-medium">
                  {qtyLabel(i.quantity, i.soldByWeight)} {i.name}
                </span>
                {i.options.map((op, j) => (
                  <div key={j} className="pl-4 text-sm text-zinc-600">
                    - {op.quantity > 1 ? `${op.quantity}x ` : ''}
                    {optionLabel(op)}
                  </div>
                ))}
                {i.notes && <div className="pl-4 text-sm font-medium text-amber-800">Obs.: {i.notes}</div>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {s.notes && (
        <p className="mt-2 flex gap-2 text-sm text-zinc-700">
          <StickyNote aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          {s.notes}
        </p>
      )}

      {!delivered && s.status !== 'cancelled' && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm font-medium">
          <a href={googleMapsUrl(dest)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2.5 text-white">
            <Navigation aria-hidden className="h-4 w-4" />
            Google Maps
          </a>
          <a href={wazeUrl(dest)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2.5 text-white">
            <Navigation aria-hidden className="h-4 w-4" />
            Waze
          </a>
          {s.customerPhone && (
            <>
              <a href={`tel:${digits(s.customerPhone)}`} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-2.5">
                <Phone aria-hidden className="h-4 w-4" />
                Ligar
              </a>
              <a href={waLink(s.customerPhone)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-2.5">
                <MessageCircle aria-hidden className="h-4 w-4" />
                {formatPhone(s.customerPhone)}
              </a>
            </>
          )}
          {s.status === 'dispatch' && askMethod && (
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as ReceiveMethod)}
              className="col-span-2 rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-base"
              aria-label="Como o cliente pagou?"
            >
              <option value="">Como o cliente pagou?</option>
              {RECEIVE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_LABEL[m]}
                </option>
              ))}
            </select>
          )}
          {s.status === 'dispatch' && (
            <button onClick={markDelivered} disabled={busy} className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-3 text-base font-semibold text-white disabled:opacity-60">
              <Check aria-hidden className="h-5 w-5" />
              {busy ? 'Salvando…' : 'Entreguei'}
            </button>
          )}
        </div>
      )}
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}

/** Rodapé com o contato da loja (dúvida na entrega). */
export function StoreContact({ store }: { store: PublicStore }) {
  return (
    <p className="mt-2 text-center text-xs text-zinc-500">
      {store.name} · {store.street}, {store.number} - {store.neighborhood}
      {store.phone && (
        <>
          {' · '}
          <a href={`tel:${digits(store.phone)}`} className="underline">
            {formatPhone(store.phone)}
          </a>
        </>
      )}
    </p>
  );
}

/**
 * "Iniciar rota": o entregador saiu da loja. Os clientes passam a ver "Saiu para entrega"
 * (e o primeiro, "a caminho de você"). Sem marcar, a rota sai sozinha alguns minutos depois do despacho.
 */
export function StartRouteButton({ token, onStarted, label = 'Iniciar rota' }: { token: string; onStarted: () => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true);
    setError('');
    // já pede a localização no toque (o navegador só pergunta a partir de um gesto); a página passa a enviar a cada 2 min
    navigator.geolocation?.getCurrentPosition(
      () => undefined,
      () => undefined,
      { enableHighAccuracy: true, timeout: 20000 },
    );
    try {
      await courierApi(`/public/link/${encodeURIComponent(token)}/start`, 'POST');
      onStarted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <p className="text-sm text-zinc-600">Saindo da loja? Toque para avisar os clientes que o pedido saiu para entrega.</p>
      <button onClick={start} disabled={busy} className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3.5 text-base font-semibold text-white disabled:opacity-60">
        <RouteIcon aria-hidden className="h-5 w-5" />
        {busy ? 'Avisando…' : label}
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

const SEND_EVERY = 2 * 60 * 1000;

/**
 * Localização para a loja: enquanto a rota está em andamento e esta página está aberta, manda a posição
 * a cada 2 minutos (e logo que volta para a tela). Mantém a tela ligada, porque com ela bloqueada o
 * celular para de enviar. A rota acabou? O servidor responde active: false e o envio para.
 */
export function LocationSharer({ token }: { token: string }) {
  type State = 'off' | 'asking' | 'on' | 'denied' | 'unsupported' | 'ended';
  const [state, setState] = useState<State>('off');
  const [enabled, setEnabled] = useState(false);
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const last = useRef<GeolocationPosition | null>(null);

  // localização já liberada antes (ex.: tocou em Iniciar rota): começa sozinho
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    navigator.permissions
      ?.query({ name: 'geolocation' as PermissionName })
      .then((p) => {
        if (p.state === 'granted') setEnabled(true);
        if (p.state === 'denied') setState('denied');
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!enabled || !('geolocation' in navigator)) return;
    let stopped = false;
    let lastSend = 0;
    let lock: { release: () => Promise<void> } | null = null;

    async function send(force = false) {
      const pos = last.current;
      if (!pos || stopped || (!force && Date.now() - lastSend < SEND_EVERY - 5000)) return;
      lastSend = Date.now();
      try {
        const r = await courierApi<{ active: boolean }>(`/public/link/${encodeURIComponent(token)}/position`, 'POST', {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
        if (stopped) return;
        if (!r.active) {
          setState('ended');
          setEnabled(false);
          return;
        }
        setSentAt(new Date());
      } catch {
        lastSend = 0; // sem internet: tenta de novo na próxima posição
      }
    }

    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        const first = !last.current;
        last.current = pos;
        setState('on');
        if (first) void send(true);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setState('denied');
          setEnabled(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 60_000 },
    );
    const timer = setInterval(() => void send(true), SEND_EVERY);

    // tela ligada enquanto compartilha (o navegador solta ao trocar de app; pede de novo ao voltar)
    const keepAwake = () => {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wl?.request('screen').then((l) => (lock = l), () => undefined);
    };
    keepAwake();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      keepAwake();
      void send(); // voltou para a página: manda logo, se já passou o tempo
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [enabled, token]);

  if (state === 'ended' || state === 'unsupported') return null;
  // ligado e ainda sem a primeira posição do GPS
  const shown: State = enabled && state === 'off' ? 'asking' : state;
  if (state === 'denied') {
    return (
      <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
        A localização está bloqueada neste navegador. Para a loja acompanhar a entrega no mapa, libere a localização nas configurações do site e recarregue a
        página.
      </p>
    );
  }
  if (shown === 'on' || shown === 'asking') {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <span className="relative mt-1 flex h-2.5 w-2.5 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
        <span className="flex-1">
          <strong className="block">{shown === 'asking' ? 'Ligando a localização…' : 'Localização ativa para a loja'}</strong>
          {sentAt ? `Enviada às ${sentAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. ` : ''}
          Deixe esta página aberta durante a rota.
        </span>
        <button type="button" onClick={() => { setEnabled(false); setState('off'); }} className="shrink-0 text-xs font-medium underline">
          Parar
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
      <p className="text-sm text-zinc-600">A loja acompanha a entrega no mapa, só durante esta rota. Deixe esta página aberta.</p>
      <button
        type="button"
        onClick={() => ('geolocation' in navigator ? setEnabled(true) : setState('unsupported'))}
        className="flex items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-3 text-base font-semibold text-white"
      >
        <MapPin aria-hidden className="h-5 w-5" />
        Compartilhar minha localização
      </button>
    </div>
  );
}
