'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { installMode, isStandalone, promptInstall, setupPwa, subscribeInstall } from '@/lib/pwa';

/** Registra o service worker e escuta o convite de instalação (uma vez por página). */
export function PwaSetup() {
  useEffect(() => setupPwa(), []);
  return null;
}

const noop = () => () => {};

/** Como instalar aqui ('prompt' | 'ios' | null), atualizado quando o navegador libera o convite. */
function useInstallMode() {
  useEffect(() => setupPwa(), []);
  return useSyncExternalStore(subscribeInstall, installMode, () => null);
}

/** Está aberto como app instalado? (no app não há botão "voltar" do navegador) */
export function useStandalone() {
  return useSyncExternalStore(noop, isStandalone, () => false);
}

/**
 * "Instalar app" no menu do painel.
 * PC e Android: abre o convite do navegador. iPhone: mostra o passo a passo (o Safari não tem botão de instalar).
 * Some quando já está instalado ou quando o navegador não permite instalar.
 */
export function InstallAppButton({ className, onDone, appName }: { className?: string; onDone?: () => void; appName: string }) {
  const mode = useInstallMode();
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode) return null;

  return (
    <>
      <button
        onClick={async () => {
          if (mode === 'reload') window.location.reload(); // carrega o manifesto deste app; aí o botão instala o app certo
          else if (mode === 'ios') setIosHelp(true);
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
      {iosHelp && <IosInstallHelp appName={appName} onClose={() => setIosHelp(false)} />}
    </>
  );
}

const DISMISS_KEY = 'oxe.installBanner.dismissed';

/**
 * Convite discreto para instalar o app do marketplace (cliente).
 * Some ao instalar, ao fechar (fica 30 dias sem aparecer) ou quando o navegador não permite instalar.
 */
export function InstallBanner({ appName, text }: { appName: string; text: string }) {
  const mode = useInstallMode();
  const dismissed = useSyncExternalStore(
    noop,
    () => Number(localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now() - 30 * 24 * 3600 * 1000,
    () => true,
  );
  const [closed, setClosed] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode || dismissed || closed) return null;

  const close = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setClosed(true);
  };

  return (
    <>
      <div className="flex items-center gap-3 rounded-2xl bg-zinc-900 p-3 pr-2 text-white shadow-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/app-icons/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Instale o app {appName}</p>
          <p className="text-xs text-white/70">{text}</p>
        </div>
        <button
          onClick={async () => {
            if (mode === 'reload') window.location.reload();
            else if (mode === 'ios') setIosHelp(true);
            else if (await promptInstall()) setClosed(true);
          }}
          className="shrink-0 rounded-xl bg-[#FFCC00] px-3 py-2 text-sm font-semibold text-zinc-900"
        >
          Instalar
        </button>
        <button onClick={close} aria-label="Agora não" className="shrink-0 rounded-lg p-1.5 text-white/60 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      {iosHelp && <IosInstallHelp appName={appName} onClose={() => setIosHelp(false)} />}
    </>
  );
}

/** iPhone/iPad: o Safari não tem botão de instalar; é pelo menu Compartilhar. */
function IosInstallHelp({ appName, onClose }: { appName: string; onClose: () => void }) {
  return (
    <Modal title="Instalar no iPhone" onClose={onClose} footer={<Button onClick={onClose}>Entendi</Button>}>
      <ol className="flex flex-col gap-4 text-sm text-zinc-700">
        <li className="flex gap-3">
          <Step n={1} />
          <span>
            Abra esta página no <strong>Safari</strong> (no Chrome do iPhone a opção não aparece).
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
            Pronto: o ícone <strong>{appName}</strong> fica na tela inicial e abre em tela cheia, como um aplicativo.
          </span>
        </li>
      </ol>
    </Modal>
  );
}

function Step({ n }: { n: number }) {
  return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">{n}</span>;
}
