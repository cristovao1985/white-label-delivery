'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing } from 'lucide-react';
import { autoPush, disablePush, enablePush, pushState, type PushState } from '@/lib/push';

const noop = () => () => {};

/** "Avisar no celular": o cliente recebe cada etapa do pedido mesmo com a página fechada. */
export function PushCard({ tenantKey, orderId, highlight }: { tenantKey: string; orderId: string; highlight?: boolean }) {
  // o estado real só existe no navegador (no servidor fica escondido); depois de um toque, vale o resultado dele
  const initial = useSyncExternalStore(noop, () => pushState(orderId), () => null);
  const [changed, setState] = useState<PushState | null>(null);
  const state = changed ?? initial;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // ligado por padrão: com a permissão do celular, este pedido já avisa sem o cliente tocar em nada.
  // Refaz a inscrição a cada abertura (o pedido pode ter sido finalizado e reaberto pela loja)
  useEffect(() => {
    let alive = true;
    autoPush(tenantKey, orderId)
      .then((s) => alive && s && setState(s))
      .catch(() => {}); // sem internet ou celular que bloqueia: fica o botão
    return () => {
      alive = false;
    };
  }, [tenantKey, orderId]);

  if (!state || state === 'unsupported') return null;

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      setState(state === 'on' ? await disablePush(tenantKey, orderId) : await enablePush(tenantKey, orderId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === 'on') {
    return (
      <section className="flex items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
        <BellRing aria-hidden strokeWidth={1.75} className="h-5 w-5 shrink-0" />
        <span className="min-w-0 flex-1">Avisos ligados: você recebe cada etapa do pedido no celular.</span>
        <button onClick={toggle} disabled={busy} className="shrink-0 text-xs font-medium underline disabled:opacity-50">
          Desligar
        </button>
      </section>
    );
  }

  // não deu (celular bloqueia, ex.: Xiaomi economizando bateria): aviso curto, sem insistir
  if (error && state === 'off') {
    return (
      <section className="flex items-start gap-3 rounded-2xl bg-zinc-100 px-4 py-3 text-sm text-zinc-700">
        <BellRing aria-hidden strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1">
          {error} Sem problema: esta página atualiza sozinha a cada etapa.{' '}
          <button onClick={toggle} disabled={busy} className="font-medium underline disabled:opacity-50">
            {busy ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </span>
      </section>
    );
  }

  return (
    <section className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ${highlight ? 'ring-2 ring-brand' : 'ring-zinc-200'}`}>
      <div className="flex items-start gap-3">
        <BellRing aria-hidden strokeWidth={1.75} className="mt-0.5 h-5 w-5 shrink-0 text-zinc-700" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">Avisar no celular</p>
          {state === 'ios-install' ? (
            <p className="mt-0.5 text-zinc-600">
              No iPhone, os avisos funcionam com o cardápio na Tela de Início: toque em <strong>Compartilhar</strong> e depois em{' '}
              <strong>Adicionar à Tela de Início</strong>. Abra o pedido por lá e ligue os avisos.
            </p>
          ) : state === 'denied' ? (
            <p className="mt-0.5 text-zinc-600">Os avisos estão bloqueados neste navegador. Esta página atualiza sozinha a cada etapa.</p>
          ) : (
            <p className="mt-0.5 text-zinc-600">Saiba quando o pedido entrar em preparo e sair para entrega, mesmo com esta página fechada.</p>
          )}
          {error && <p className="mt-1 text-red-600">{error}</p>}
        </div>
      </div>
      {state === 'off' && (
        <button
          onClick={toggle}
          disabled={busy}
          className="mt-3 w-full rounded-xl bg-brand py-2.5 text-sm font-medium text-brand-contrast disabled:opacity-50"
        >
          {busy ? 'Ligando…' : 'Ligar avisos'}
        </button>
      )}
    </section>
  );
}
