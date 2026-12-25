import type { Metadata, Viewport } from 'next';
import { PLATFORM_LOGO_TEXT, PLATFORM_NAME } from './platform';

/** Login do painel (dentro do escopo do app do painel). */
export const LOGIN_PATH = '/painel/entrar';

/** App do painel da loja: páginas /painel (inclusive o login). */
export const appMetadata: Metadata = {
  manifest: '/painel.webmanifest',
  appleWebApp: { capable: true, title: `${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Lojista`, statusBarStyle: 'black-translucent' },
  icons: { icon: '/oxe-icon.svg', apple: '/app-icons/painel-apple-touch-icon.png' },
};

export const appViewport: Viewport = { themeColor: '#111111' };

/** App do cliente: página inicial do marketplace (só no domínio da plataforma). */
export const marketplaceAppMetadata: Metadata = {
  manifest: '/marketplace.webmanifest',
  appleWebApp: { capable: true, title: PLATFORM_NAME, statusBarStyle: 'default' },
  icons: { icon: '/oxe-icon.svg', apple: '/app-icons/apple-touch-icon.png' },
};

export const marketplaceViewport: Viewport = { themeColor: '#FFCC00' };

// ---------------------------------------------------------------- instalação

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPrompt | null = null;
/** guarda o convite que o navegador libera antes de o site terminar de carregar (ele avisa uma vez só) */
export const EARLY_INSTALL_SCRIPT = "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__installPrompt=e})";
/** instalou por este navegador: não convidar de novo quando abrir o site fora do app */
const INSTALLED_KEY = 'oxe.app.installed';
/**
 * Manifesto da página que o navegador carregou de fato. O site troca de página sem recarregar:
 * ao ir da página inicial (app do cliente) para o login (app do lojista), o navegador continua com o
 * manifesto e o convite de instalação da primeira página. Nesse caso é preciso recarregar antes de instalar.
 */
let loadedManifest: string | null = null;
const currentManifest = () => document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Registra o service worker e guarda o convite de instalação (Chrome/Edge/Android). Chame uma vez no navegador. */
export function setupPwa() {
  if (typeof window === 'undefined' || (window as Window & { __pwa?: boolean }).__pwa) return;
  (window as Window & { __pwa?: boolean }).__pwa = true;
  loadedManifest = currentManifest();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  deferred = (window as Window & { __installPrompt?: InstallPrompt }).__installPrompt ?? null;
  if (deferred) emit();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // o painel mostra o próprio botão "Instalar app"
    deferred = e as InstallPrompt;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    if (loadedManifest) localStorage.setItem(`${INSTALLED_KEY}:${loadedManifest}`, '1');
    emit();
  });
}

/** O app desta página já foi instalado por este navegador? */
export const wasInstalled = () => !!localStorage.getItem(`${INSTALLED_KEY}:${currentManifest()}`);

/**
 * Onde a pessoa acha a opção de instalar quando o navegador não libera o convite (ele demora, ou some por um tempo depois de um "não").
 * null = este navegador não instala (ex.: Firefox no computador).
 */
export function manualInstall(): 'in-app' | 'android' | 'desktop' | null {
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return /Instagram|FBAN|FBAV|; wv\)/.test(ua) ? 'in-app' : 'android';
  return /Chrome\/|Edg\//.test(ua) && !/OPR\/|Mobile/.test(ua) ? 'desktop' : null;
}

export const subscribeInstall = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Já está aberto como app instalado? */
export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** iPhone/iPad: não tem convite automático, só "Compartilhar → Adicionar à Tela de Início". */
export const isIos = () =>
  typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Como dá para instalar aqui: convite do navegador, passo a passo do iPhone, recarregar (app errado carregado) ou nada. */
export function installMode(): 'prompt' | 'ios' | 'reload' | null {
  if (isStandalone()) return null;
  // chegou aqui sem recarregar, vindo de página de outro app: instalar agora pegaria o app errado
  if (loadedManifest !== null && currentManifest() !== loadedManifest) return 'reload';
  if (deferred) return 'prompt';
  if (isIos()) return 'ios';
  return null;
}

export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  delete (window as Window & { __installPrompt?: InstallPrompt }).__installPrompt;
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null;
  emit();
  return outcome === 'accepted';
}
