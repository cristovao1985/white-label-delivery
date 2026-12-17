'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';
import { SwitchRow } from './order-list';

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
export function KeepScreenOnRow() {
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
    <SwitchRow
      icon={<Smartphone aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
      label="Manter tela ligada"
      note={!wanted ? 'Com a tela bloqueada, o som de pedido novo não toca.' : on ? undefined : 'Toque na tela para ativar.'}
      checked={wanted}
      onChange={toggle}
    />
  );
}
