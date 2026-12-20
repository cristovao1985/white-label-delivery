'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pairing } from '@/components/kitchen/pairing';
import { TvPlayer } from '@/components/tv/tv-player';
import { DEVICE_KEY, DeviceBlocked, DeviceUnauthorized, KIOSK_KEY, TV_KEY, type DeviceKind } from '@/lib/kitchen';
import { playOrderSound, unlockSound } from '@/lib/order-sound';
import { tvMedia, tvProgram, tvState, type ReadyOrder, type TvProgram } from '@/lib/tv';
import { useWakeLock } from '@/lib/wake-lock';

const STATE_MS = 6_000;
/** preço, produto em falta e promoção: confere de tempos em tempos (a programação muda na hora) */
const MENU_MS = 5 * 60_000;

/** Página da Oxe TV: código de conexão e, conectada, a programação em tela cheia. */
export function TvPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acesso guardado só neste aparelho
    setToken(localStorage.getItem(TV_KEY));
  }, []);
  const disconnected = useCallback(() => {
    localStorage.removeItem(TV_KEY);
    setToken(null);
  }, []);
  const approved = useCallback((t: string, kind: DeviceKind) => {
    if (kind === 'tv') {
      localStorage.setItem(TV_KEY, t);
      setToken(t);
      return;
    }
    // a loja escolheu outro tipo para esta tela
    localStorage.setItem(kind === 'totem' ? KIOSK_KEY : DEVICE_KEY, t);
    window.location.replace(kind === 'totem' ? '/totem' : '/monitor');
  }, []);
  if (token === undefined) return <div className="min-h-screen bg-zinc-950" />;
  if (token) return <TvScreen token={token} onDisconnected={disconnected} />;
  return <Pairing title="Oxe TV" onApproved={approved} installable />;
}

function TvScreen({ token, onDisconnected }: { token: string; onDisconnected: () => void }) {
  const [program, setProgram] = useState<TvProgram | null>(null);
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState<{ rotation: number; ready: ReadyOrder[] }>({ rotation: 0, ready: [] });
  const [error, setError] = useState('');
  const version = useRef<string | null>(null);
  useWakeLock();

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof DeviceUnauthorized) return onDisconnected();
      // bloqueado pela plataforma: sai do ar (volta sozinho ao liberar). Sem internet: segue passando
      if (e instanceof DeviceBlocked) setProgram(null);
      setError((e as Error).message);
    },
    [onDisconnected],
  );
  const load = useCallback(
    () =>
      tvProgram(token).then((p) => {
        setOffset(new Date(p.now).getTime() - Date.now());
        setProgram(p);
        setError('');
      }),
    [token],
  );

  const has = !!program;
  useEffect(() => {
    const t = setInterval(() => load().catch(fail), has ? MENU_MS : 10_000);
    return () => clearInterval(t);
  }, [has, load, fail]);

  useEffect(() => {
    let off = false;
    const check = async () => {
      try {
        const s = await tvState(token);
        if (off) return;
        setState((cur) => (JSON.stringify(cur) === JSON.stringify({ rotation: s.rotation, ready: s.ready }) ? cur : { rotation: s.rotation, ready: s.ready }));
        if (version.current !== s.version) {
          await load();
          version.current = s.version;
        }
      } catch (e) {
        if (!off) fail(e);
      }
    };
    check();
    const t = setInterval(check, STATE_MS);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [token, load, fail]);

  // o aplicativo já libera o som; no navegador, é preciso tocar uma vez na tela
  useEffect(() => {
    unlockSound();
    window.addEventListener('pointerdown', unlockSound);
    window.addEventListener('keydown', unlockSound);
    return () => {
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);

  const loadMedia = useCallback((id: string) => tvMedia(token, id), [token]);
  const ring = useCallback(() => playOrderSound('bell'), []);

  if (!program)
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-center text-zinc-300">
        <p className="text-xl">{error || 'Carregando a programação…'}</p>
      </main>
    );
  return (
    <div className="fixed inset-0 cursor-none select-none bg-black" onContextMenu={(e) => e.preventDefault()}>
      <TvPlayer program={program} loadMedia={loadMedia} ready={state.ready} rotation={state.rotation} offset={offset} onCall={ring} />
    </div>
  );
}
