'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { playOrderSound, unlockSound } from '@/lib/order-sound';
import { kioskReady, type ReadyOrder } from '@/lib/tv';

/**
 * Pedidos prontos na tela inicial do totem. Só existe enquanto ninguém está usando: ao tocar para
 * pedir, some (e não apita no meio do pedido de outra pessoa). Não atrapalha o toque.
 */
export function KioskReady({ token }: { token: string }) {
  const [ready, setReady] = useState<ReadyOrder[] | null>(null);
  useEffect(() => {
    let off = false;
    const check = () =>
      kioskReady(token)
        .then((r) => !off && setReady((c) => (JSON.stringify(c) === JSON.stringify(r) ? c : r)))
        .catch(() => {}); // sem internet ou desconectado: o totem já trata ao carregar o cardápio
    check();
    unlockSound();
    const t = setInterval(check, 8_000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [token]);
  return ready && <List ready={ready} />;
}

function List({ ready }: { ready: ReadyOrder[] }) {
  const calls = useReadyCalls(
    ready,
    useCallback(() => playOrderSound('bell'), []),
  );
  if (!ready.length) return null;
  const fresh = new Set(calls.map((o) => o.id));
  return (
    <div data-ready className="pointer-events-none fixed right-4 top-24 z-10 w-56 overflow-hidden rounded-3xl bg-white text-zinc-900 shadow-2xl sm:right-6 sm:w-72 landscape:top-6 short:top-3! short:w-44!">
      <p className="bg-emerald-700 px-4 py-2 text-center text-lg font-bold text-white sm:text-xl short:py-1! short:text-sm!">Prontos para retirar</p>
      <ul className="p-2 short:p-1!">
        {ready.slice(0, 4).map((o) => (
          <li key={o.id} className={`flex items-baseline gap-3 rounded-2xl px-3 py-1.5 short:py-0.5! ${fresh.has(o.id) ? 'animate-pulse bg-emerald-100' : ''}`}>
            <strong className="text-3xl font-black text-emerald-800 sm:text-4xl short:text-xl!">#{o.number}</strong>
            <span className="min-w-0 truncate text-lg font-medium sm:text-xl short:text-sm!">{o.name}</span>
          </li>
        ))}
      </ul>
      {ready.length > 4 && <p className="pb-2 text-center text-sm text-zinc-500">e mais {ready.length - 4}</p>}
    </div>
  );
}

/** quanto tempo o aviso de pedido pronto fica em destaque */
const CALL_MS = 9_000;

/** Pedidos que acabaram de ficar prontos (os que já estavam prontos ao abrir a tela não chamam de novo). */
function useReadyCalls(ready: ReadyOrder[], onCall?: () => void) {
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
