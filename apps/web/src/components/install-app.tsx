'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, SquarePlus } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { installMode, promptInstall, setupPwa, subscribeInstall } from '@/lib/pwa';
import { PLATFORM_NAME } from '@/lib/platform';

/** Registra o service worker e escuta o convite de instalação (uma vez por página). */
export function PwaSetup() {
  useEffect(() => setupPwa(), []);
  return null;
}

/**
 * "Instalar app" no menu do painel.
 * PC e Android: abre o convite do navegador. iPhone: mostra o passo a passo (o Safari não tem botão de instalar).
 * Some quando já está instalado ou quando o navegador não permite instalar.
 */
export function InstallAppButton({ className, onDone }: { className?: string; onDone?: () => void }) {
  useEffect(() => setupPwa(), []);
  const mode = useSyncExternalStore(subscribeInstall, installMode, () => null);
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode) return null;

  return (
    <>
      <button
        onClick={async () => {
          if (mode === 'ios') setIosHelp(true);
          else {
            await promptInstall();
            onDone?.();
          }
        }}
        className={className}
      >
        <Download aria-hidden className="h-4 w-4" />
        Instalar app
      </button>
      {iosHelp && (
        <Modal title="Instalar no iPhone" onClose={() => setIosHelp(false)} footer={<Button onClick={() => setIosHelp(false)}>Entendi</Button>}>
          <ol className="flex flex-col gap-4 text-sm text-zinc-700">
            <li className="flex gap-3">
              <Step n={1} />
              <span>
                Abra o painel no <strong>Safari</strong> (no Chrome do iPhone não aparece a opção).
              </span>
            </li>
            <li className="flex gap-3">
              <Step n={2} />
              <span className="flex flex-wrap items-center gap-1">
                Toque em <strong>Compartilhar</strong>
                <Share aria-hidden className="h-4 w-4 text-sky-600" /> na barra de baixo.
              </span>
            </li>
            <li className="flex gap-3">
              <Step n={3} />
              <span className="flex flex-wrap items-center gap-1">
                Role e toque em <strong>Adicionar à Tela de Início</strong>
                <SquarePlus aria-hidden className="h-4 w-4" />, depois em <strong>Adicionar</strong>.
              </span>
            </li>
            <li className="flex gap-3">
              <Step n={4} />
              <span>
                Pronto: o ícone <strong>{PLATFORM_NAME}</strong> fica na tela inicial e abre o painel em tela cheia, como um aplicativo.
              </span>
            </li>
          </ol>
        </Modal>
      )}
    </>
  );
}

function Step({ n }: { n: number }) {
  return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">{n}</span>;
}
