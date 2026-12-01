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
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // o painel mostra o próprio botão "Instalar app"
    deferred = e as InstallPrompt;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
  });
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
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null;
  emit();
  return outcome === 'accepted';
}
