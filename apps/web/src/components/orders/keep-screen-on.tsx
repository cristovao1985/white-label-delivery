'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';

const KEY = 'dwl.keepScreenOn';

type Sentinel = { released: boolean; release: () => Promise<void>; addEventListener: (t: 'release', cb: () => void) => void };
type WakeLockApi = { request: (type: 'screen') => Promise<Sentinel> };

const wakeLock = () => (typeof navigator !== 'undefined' ? (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock : undefined);
const noop = () => () => {};

/**
 * "Manter tela ligada": impede o celular/tablet de bloquear enquanto o quadro de pedidos está aberto,
 * para o som de pedido novo tocar (com a tela bloqueada, o navegador congela a página).
 * A escolha fica salva neste aparelho e é retomada ao voltar para a aba.
 */
export function KeepScreenOnButton() {
  // só no navegador (o servidor não sabe se o aparelho suporta)
  const supported = useSyncExternalStore(noop, () => !!wakeLock(), () => false);
  const [wanted, setWanted] = useState(() => typeof window !== 'undefined' && localStorage.getItem(KEY) === '1');
  /** on: tela travada ligada · waiting: escolhida, mas o navegador pediu um toque antes */
  const [state, setState] = useState<'off' | 'on' | 'waiting'>('off');
  const sentinel = useRef<Sentinel | null>(null);

  useEffect(() => {
    if (!wanted || !supported) return;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel.current && !sentinel.current.released)) return;
      try {
        const s = await wakeLock()!.request('screen');
        if (cancelled) {
          s.release();
          return;
        }
        sentinel.current = s;
        setState('on');
        // o sistema solta o bloqueio ao trocar de aba/app ou com bateria fraca
        s.addEventListener('release', () => !cancelled && setState('waiting'));
      } catch {
        // alguns navegadores (iPhone) só liberam depois de um toque na página
        setState('waiting');
      }
    };

    acquire();
    const onVisible = () => acquire();
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('pointerdown', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerdown', onVisible);
      sentinel.current?.release().catch(() => undefined);
      sentinel.current = null;
    };
  }, [wanted, supported]);

  if (!supported) return null;

  function toggle() {
    const next = !wanted;
    localStorage.setItem(KEY, next ? '1' : '0');
    setWanted(next);
    if (!next) setState('off');
  }

  const on = wanted && state === 'on';
  return (
    <button
      onClick={toggle}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${
        !wanted ? 'bg-zinc-100 text-zinc-500' : on ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'
      }`}
      title={
        wanted
          ? 'O celular não bloqueia enquanto o painel estiver aberto. Clique para desligar.'
          : 'Impede o celular de bloquear a tela enquanto o painel estiver aberto (o som de pedido novo só toca com a tela ligada)'
      }
      aria-pressed={wanted}
    >
      <Smartphone aria-hidden strokeWidth={1.75} className="h-4 w-4" />
      {!wanted ? 'Manter tela ligada' : on ? 'Tela sempre ligada' : 'Toque na tela para manter ligada'}
    </button>
  );
}
