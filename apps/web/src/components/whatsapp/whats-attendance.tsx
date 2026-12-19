'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api, ApiError } from '@/lib/api';
import type { OrderDetail } from '@/lib/orders';
import { useCan } from '@/lib/permissions';
import {
  listenWhatsAsks,
  listenWhatsAudio,
  listenWhatsClock,
  listenWhatsCommands,
  sendWhatsAttendance,
  sendWhatsFail,
  sendWhatsSuggestion,
  sendWhatsTranscript,
  useWhatsStore,
  type WhatsAttendanceState,
  type WhatsSuggestion,
} from '@/lib/whats-embed';
import { followWhatsOrder } from '@/lib/whats-follow';

const POLL_MS = 5000;
type Saved = Omit<WhatsAttendanceState, 'canSwitch'>;

// a chave do robô fica na coluna de pedidos (WhatsPanel), que lê a mesma situação enviada à extensão
let current: WhatsAttendanceState | null = null;
type RobotChange = { enabled?: boolean; audience?: 'test' | 'all' };
let save: ((change: RobotChange) => void) | null = null;
const listeners = new Set<() => void>();
function publish(next: WhatsAttendanceState | null) {
  current = next;
  listeners.forEach((l) => l());
  sendWhatsAttendance(next);
}
export const useAttendance = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
export const switchRobot = (change: RobotChange) => save?.(change);

/**
 * Ponte do atendimento: a extensão não tem login, então é esta página que lê e grava na Oxe
 * quem está com o robô e quem está com a equipe. Sem tela; fica ligada em todas as páginas do plugin.
 */
export function WhatsAttendance() {
  const storeId = useWhatsStore();
  const can = useCan();
  const allowed = can('orders.manage');
  const canSwitch = can('stores');

  useEffect(() => {
    if (!storeId || !allowed) return publish(null);
    const base = `/stores/${storeId}/whatsapp`;
    let alive = true;
    let fails = 0;
    let turn = 0; // resposta antiga não passa por cima da mais nova
    const run = async (call: Promise<Saved>, button: boolean) => {
      const mine = ++turn;
      try {
        const s = await call;
        fails = 0;
        if (alive && mine === turn) publish({ ...s, canSwitch });
      } catch (e) {
        if (!alive) return;
        if (button) sendWhatsFail(e instanceof Error ? e.message : 'Não consegui salvar na Oxe.');
        // uma falha de rede passa; seguidas, a janela esconde os controles em vez de mostrar dado velho
        else if (++fails >= 3) publish(null);
      }
    };
    const load = () => void run(api(base), false);
    load();
    let last = Date.now();
    const tick = () => {
      if (Date.now() - last < POLL_MS - 500) return;
      last = Date.now();
      load();
    };
    const timer = setInterval(tick, POLL_MS);
    const stopClock = listenWhatsClock(tick);
    const write = (call: Promise<Saved>) => void run(call, true).then(() => alive && load());
    save = (json) => write(api<Saved>(`${base}/robot`, { method: 'PUT', json, notify: false }));
    const stop = listenWhatsCommands((json) => write(api<Saved>(`${base}/chats`, { method: 'POST', json, notify: false, ownError: true })));
    const stopAsks = listenWhatsAsks(({ id, ...json }) =>
      void api<Omit<WhatsSuggestion, 'id'>>(`${base}/suggest`, { method: 'POST', json, notify: false, ownError: true }).then(
        (r) => {
          sendWhatsSuggestion({ ...r, id });
          // pedido do robô: o cliente recebe as próximas etapas nesta conversa
          if (r.order && json.name)
            api<OrderDetail>(`/orders/${r.order.id}`, { notify: false }).then(
              (o) => followWhatsOrder(o, storeId, json.name!),
              () => followWhatsOrder({ id: r.order!.id, status: 'placed' }, storeId, json.name!),
            );
        },
        (e) => sendWhatsSuggestion({ id, error: e instanceof Error ? e.message : 'Não consegui falar com a I.A.', taken: e instanceof ApiError && e.status === 409 }),
      ),
    );
    const stopAudio = listenWhatsAudio(({ id, ...json }) =>
      void api<{ text: string }>(`${base}/audio`, { method: 'POST', json, notify: false, ownError: true }).then(
        ({ text }) => sendWhatsTranscript({ id, text }),
        (e) => sendWhatsTranscript({ id, error: e instanceof Error ? e.message : 'Não consegui transcrever o áudio.' }),
      ),
    );
    return () => {
      alive = false;
      clearInterval(timer);
      stop();
      stopAsks();
      stopAudio();
      stopClock();
      save = null;
      publish(null);
    };
  }, [storeId, allowed, canSwitch]);

  return null;
}
