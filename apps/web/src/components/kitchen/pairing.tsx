'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { installMode, promptInstall, setupPwa, subscribeInstall } from '@/lib/pwa';
import { pairingStatus, startPairing, type DeviceKind } from '@/lib/kitchen';

/**
 * Tela do código: a TV ou o totem pede um código e espera a loja aprovar em Painel → Telas.
 * Aprovado, entrega o acesso e o tipo escolhido pela loja (monitor da cozinha ou totem).
 */
export function Pairing({ title, onApproved, installable }: { title: string; onApproved: (token: string, kind: DeviceKind) => void; installable?: boolean }) {
  // totem: oferece instalar como aplicativo (tela cheia, sem barra de endereço)
  useEffect(() => {
    if (installable) setupPwa();
  }, [installable]);
  const install = useSyncExternalStore(subscribeInstall, installMode, () => null);
  const [pairing, setPairing] = useState<{ id: string; code: string; pollToken: string; expiresAt: string } | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  // pede um código (e outro quando vencer)
  useEffect(() => {
    let off = false;
    startPairing()
      .then((p) => {
        if (off) return;
        setPairing(p);
        setError('');
      })
      .catch((e) => {
        if (off) return;
        setError((e as Error).message);
        setTimeout(() => setRound((r) => r + 1), 10_000);
      });
    return () => {
      off = true;
    };
  }, [round]);

  // espera a loja aprovar
  useEffect(() => {
    if (!pairing) return;
    const t = setInterval(async () => {
      try {
        const r = await pairingStatus(pairing.id, pairing.pollToken);
        if (r.status === 'approved' && r.token) onApproved(r.token, r.kind ?? 'kitchen');
        else if (r.status !== 'pending') {
          setPairing(null);
          setRound((x) => x + 1);
        }
        setError('');
      } catch {
        setError('Sem conexão com a internet. Tentando de novo…');
      }
    }, 3000);
    return () => clearInterval(t);
  }, [pairing, onApproved]);

  const code = pairing ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}` : '··· ···';
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-zinc-950 p-6 text-center text-zinc-100">
      <div>
        <p className="text-lg text-zinc-400">{title}</p>
        <h1 className="mt-1 text-4xl font-bold">Conectar esta tela</h1>
      </div>
      <p className="rounded-3xl bg-white px-10 py-6 font-mono text-7xl font-black tracking-widest text-zinc-900 tabular-nums sm:text-8xl">{code}</p>
      <ol className="max-w-xl space-y-2 text-left text-lg text-zinc-300">
        <li>
          1. No painel da loja, abra <strong className="text-white">Telas</strong>.
        </li>
        <li>2. Digite este código, dê um nome e escolha o tipo (Cozinha, Totem, Oxe TV…).</li>
        <li>3. Pronto: esta tela atualiza sozinha.</li>
      </ol>
      <p className="text-sm text-zinc-500">{error || 'O código vale 10 minutos. Depois aparece outro.'}</p>
      {installable && install === 'prompt' && (
        <button
          type="button"
          onClick={() => promptInstall()}
          className="rounded-2xl bg-white/10 px-6 py-3 text-lg font-semibold text-white ring-1 ring-white/20 hover:bg-white/15"
        >
          Instalar como aplicativo (tela cheia)
        </button>
      )}
      {installable && install === 'reload' && (
        <button type="button" onClick={() => window.location.reload()} className="rounded-2xl bg-white/10 px-6 py-3 text-lg font-semibold text-white ring-1 ring-white/20">
          Recarregar para instalar como aplicativo
        </button>
      )}
      {installable && install === 'ios' && (
        <p className="max-w-md text-sm text-zinc-400">Para abrir em tela cheia no iPad: toque em Compartilhar e depois em Adicionar à Tela de Início.</p>
      )}
    </main>
  );
}
