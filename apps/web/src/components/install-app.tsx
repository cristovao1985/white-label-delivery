'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { installMode, isStandalone, manualInstall, promptInstall, setupPwa, subscribeInstall, wasInstalled } from '@/lib/pwa';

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
const INVITE_KEY = 'oxe.installInvite.closed';
/** reabre o convite logo depois de recarregar (quando estava carregado o app errado) */
const INVITE_NOW = 'oxe.installInvite.now';
const DISMISS_MS = 30 * 24 * 3600 * 1000;
const dismissedRecently = (key: string) => Number(localStorage.getItem(key) ?? 0) > Date.now() - DISMISS_MS;

/**
 * Convite discreto para instalar o app do marketplace (cliente).
 * Some ao instalar, ao fechar (fica 30 dias sem aparecer) ou quando o navegador não permite instalar.
 */
export function InstallBanner({ appName, text }: { appName: string; text: string }) {
  const mode = useInstallMode();
  const dismissed = useSyncExternalStore(
    noop,
    () => dismissedRecently(DISMISS_KEY),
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

/** segundos com a página à vista (continua contando se a pessoa abriu uma loja e voltou) */
let seenSeconds = 0;
/** última vez digitando ou com outra janela aberta (ex.: escolha da cidade): o convite espera 5 s depois disso */
let busyAt = 0;

/**
 * Mensagem que abre depois de um tempo na vitrine, pedindo para instalar o app.
 * Conta desde que a página abriu (só o tempo à vista), sem esperar o navegador liberar a instalação: se ele não liberar, ensina o caminho.
 * Não interrompe quem está digitando ou com outra janela aberta. Fechou: 30 dias sem aparecer. Quem já instalou não vê.
 */
export function InstallInvite({ appName, afterSeconds }: { appName: string; afterSeconds: number }) {
  const mode = useInstallMode();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (isStandalone() || wasInstalled() || (!mode && !manualInstall()) || dismissedRecently(INVITE_KEY)) return;
    if (mode !== 'reload' && sessionStorage.getItem(INVITE_NOW)) {
      sessionStorage.removeItem(INVITE_NOW);
      seenSeconds = afterSeconds;
    }
    const typed = () => (busyAt = Date.now());
    window.addEventListener('input', typed);
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      seenSeconds += 1;
      if (document.querySelector('[role="dialog"]')) busyAt = Date.now();
      if (seenSeconds < afterSeconds || Date.now() - busyAt < 5000) return;
      clearInterval(t);
      setOpen(true);
    }, 1000);
    return () => {
      clearInterval(t);
      window.removeEventListener('input', typed);
    };
  }, [mode, afterSeconds]);

  const close = () => {
    localStorage.setItem(INVITE_KEY, String(Date.now()));
    setOpen(false);
    setHelp(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      localStorage.setItem(INVITE_KEY, String(Date.now()));
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (help) return mode === 'ios' ? <IosInstallHelp appName={appName} onClose={close} /> : <ManualInstallHelp appName={appName} onClose={close} />;
  if (!open) return null;
  return (
    // celular: cartão que sobe de baixo; computador: centralizado
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Instale o app ${appName}`}
        className="flex w-full flex-col items-center gap-4 rounded-t-2xl bg-white px-6 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] text-center shadow-xl sm:max-w-sm sm:rounded-2xl"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/app-icons/icon-192.png" alt="" className="size-20 rounded-2xl" />
        <div>
          <p className="text-lg font-semibold">Instale o app {appName}</p>
          <p className="mt-1 text-sm text-pretty text-zinc-600">Peça mais rápido na próxima vez: o ícone fica na sua tela inicial. É grátis e quase não ocupa espaço.</p>
        </div>
        <Button
          autoFocus
          className="min-h-12 w-full"
          onClick={async () => {
            if (!mode || mode === 'ios') return setHelp(true);
            if (mode === 'reload') {
              sessionStorage.setItem(INVITE_NOW, '1');
              return window.location.reload();
            }
            await promptInstall().catch(() => false);
            close();
          }}
        >
          {!mode || mode === 'ios' ? 'Ver como instalar' : 'Instalar o app'}
        </Button>
        <button type="button" className="min-h-11 px-4 text-sm text-zinc-600 hover:underline" onClick={close}>
          Agora não
        </button>
      </div>
    </div>
  );
}

/** Android e computador sem o convite automático: onde fica a opção no navegador. */
function ManualInstallHelp({ appName, onClose }: { appName: string; onClose: () => void }) {
  const where = manualInstall();
  const menu = <EllipsisVertical aria-label="três pontos" className="inline h-4 w-4 align-text-bottom" />;
  const steps =
    where === 'in-app'
      ? [
          <>Toque no menu {menu} no alto da tela e em <strong>Abrir no navegador</strong> ou <strong>Abrir no Chrome</strong>.</>,
          <>No Chrome, toque de novo no menu {menu}.</>,
          <>Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</>,
        ]
      : where === 'desktop'
        ? [
            <>Procure o ícone de instalar no fim da <strong>barra de endereço</strong> e clique nele.</>,
            <>Não achou? Abra o menu do navegador {menu}, no alto à direita, e procure <strong>Instalar {appName}</strong> (no Chrome, fica em <strong>Transmitir, salvar e compartilhar</strong>; no Edge, em <strong>Aplicativos</strong>).</>,
          ]
        : [
            <>Toque no menu do navegador {menu}.</>,
            <>Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</>,
            <>Confirme em <strong>Instalar</strong>.</>,
          ];
  return (
    <Modal title={`Instalar o ${appName}`} onClose={onClose} footer={<Button onClick={onClose}>Entendi</Button>}>
      <ol className="flex flex-col gap-4 text-sm text-zinc-700">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <Step n={i + 1} />
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm text-zinc-500">Se aparecer <strong>Abrir no app</strong>, ele já está instalado neste aparelho.</p>
    </Modal>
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
