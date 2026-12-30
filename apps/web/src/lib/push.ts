'use client';

import { api, auth } from './api';
import { PUBLIC_API_URL } from './catalog';
import { isIos, isStandalone } from './pwa';

/**
 * Aviso no celular quando o pedido muda (Web Push).
 * Android/computador: funciona direto no navegador. iPhone: só no app adicionado à Tela de Início (iOS 16.4+).
 */
export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const flagKey = (orderId: string) => `dwl.push.${orderId}`;
/** O cliente desligou os avisos neste aparelho: vale para os próximos pedidos, até ligar de novo. */
const OPT_OUT = 'dwl.pushOff';
/** Onde já perguntamos (ao abrir o app, ou em cada pedido), para não repetir a pergunta no mesmo lugar. */
const askedKey = (where: string) => `dwl.pushAsked.${where}`;
/** pergunta feita desde que a página abriu */
let asking: Promise<unknown> | null = null;

const canAsk = () => pushSupported() && Notification.permission === 'default' && !localStorage.getItem(OPT_OUT);
const ask = () => (asking = Notification.requestPermission().catch(() => null));

/**
 * Avisos ligados por padrão: ao tocar em enviar o pedido, pede a permissão do celular.
 * Quem fechou a pergunta sem responder é perguntado de novo no próximo pedido; quem negou, não.
 * Não espera a resposta: o pedido segue normalmente.
 */
export function askPushOnOrder() {
  try {
    if (canAsk()) ask();
  } catch {
    // navegador antigo ou sem armazenamento: fica o botão no acompanhamento
  }
}

/** App instalado: pergunta na primeira abertura, como os outros apps. Permitiu, todo pedido já nasce com aviso. */
export function askPushInApp() {
  try {
    if (!canAsk() || asking || localStorage.getItem(askedKey('app'))) return;
    localStorage.setItem(askedKey('app'), '1');
    ask();
  } catch {
    // iPhone só aceita a pergunta depois de um toque: fica para o envio do pedido
  }
}

/** Ao abrir o pedido: liga sozinho se o celular já permite e o cliente não desligou. null = nada a fazer. */
export async function autoPush(tenantKey: string, orderId: string): Promise<PushState | null> {
  if (!pushSupported()) return null;
  // a pergunta passou sem resposta: ao voltar ao pedido, pergunta mais uma vez
  if (canAsk() && !asking && !localStorage.getItem(askedKey(orderId))) {
    localStorage.setItem(askedKey(orderId), '1');
    ask();
  }
  await asking;
  if (Notification.permission !== 'granted') return pushState(orderId);
  if (localStorage.getItem(OPT_OUT)) return null;
  return enablePush(tenantKey, orderId);
}

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Situação atual para este pedido (sem perguntar nada ao cliente). */
export function pushState(orderId: string): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem(flagKey(orderId)) ? 'on' : 'off';
}

function keyBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  return reg;
}

/** esperas entre as tentativas: a falha do serviço de avisos costuma ser passageira */
const RETRY_MS = [1000, 3000];
/** inscrição em andamento: a automática e o toque no botão usam a mesma, para uma não desfazer a outra */
let subscribing: Promise<PushSubscription> | null = null;

/**
 * "Registration failed - push service error": o navegador não conseguiu falar com o serviço de avisos
 * (inscrição antiga presa, Brave sem os serviços do Google, aparelho sem Google Play...).
 * Limpa a inscrição antiga e tenta de novo antes de desistir.
 */
function subscribeWithRetry(reg: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>) {
  subscribing ??= trySubscribe(reg, key).finally(() => (subscribing = null));
  return subscribing;
}

async function trySubscribe(reg: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (e) {
      // sem permissão, insistir não adianta
      if (attempt >= RETRY_MS.length || isNotAllowed(e)) throw new Error(friendlyError(e));
      await (await reg.pushManager.getSubscription())?.unsubscribe().catch(() => false);
      await new Promise((r) => setTimeout(r, RETRY_MS[attempt]));
    }
  }
}

const isNotAllowed = (e: unknown) => e instanceof Error && (e.name === 'NotAllowedError' || /permission/i.test(e.message));

/** O código no fim da frase diz a causa quando o cliente manda um print (não dá para ler o erro do celular dele). */
function friendlyError(e: unknown) {
  const brave = !!(navigator as Navigator & { brave?: unknown }).brave;
  if (brave) return 'No Brave, ative os serviços do Google para mensagens push e tente de novo.';
  if (isNotAllowed(e)) return 'As notificações estão desligadas nas configurações do celular. (código A1)';
  const msg = e instanceof Error ? e.message : '';
  if (/push service|registration/i.test(msg)) return 'O serviço de avisos do Google não respondeu neste celular. (código A2)';
  return `Não foi possível ligar os avisos agora. (código A3${e instanceof Error ? ` ${e.name}` : ''})`;
}

/** Pede a permissão (precisa vir de um toque) e devolve a inscrição deste aparelho (null = não permitiu). */
async function deviceSubscription(): Promise<{ state: 'denied' | 'off' } | { endpoint: string; keys: { p256dh: string; auth: string } }> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { state: permission === 'denied' ? 'denied' : 'off' };
  const reg = await registration();
  const { publicKey } = await fetch(`${PUBLIC_API_URL}/public/push/key`).then((r) => {
    if (!r.ok) throw new Error('Não foi possível ligar os avisos agora');
    return r.json();
  });
  let sub = await reg.pushManager.getSubscription();
  // chave do servidor mudou (ou inscrição antiga de outro site): refaz
  const current = sub?.options.applicationServerKey;
  if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await subscribeWithRetry(reg, keyBytes(publicKey));
  return sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
}

/** Pede a permissão (precisa vir de um toque) e inscreve o aparelho no pedido. */
export async function enablePush(tenantKey: string, orderId: string): Promise<PushState> {
  if (!pushSupported()) return pushState(orderId);
  const json = await deviceSubscription();
  if ('state' in json) return json.state;

  const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/orders/${orderId}/push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, url: window.location.pathname }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message ?? 'Não foi possível ligar os avisos agora');
  }
  localStorage.setItem(flagKey(orderId), '1');
  localStorage.removeItem(OPT_OUT);
  return 'on';
}

// ---------------------------------------------------------------- app do entregador

const COURIER_FLAG = 'dwl.push.entregador';

/** Chamadas das lojas neste celular: ligadas? */
export function courierPushState(): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem(COURIER_FLAG) ? 'on' : 'off';
}

/** Liga as chamadas neste celular: `save` manda a inscrição para a conta do entregador. */
export async function enableCourierPush(save: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) => Promise<unknown>): Promise<PushState> {
  if (!pushSupported()) return courierPushState();
  const json = await deviceSubscription();
  if ('state' in json) return json.state;
  await save(json);
  localStorage.setItem(COURIER_FLAG, '1');
  return 'on';
}

// ---------------------------------------------------------------- equipe da loja

const STAFF_FLAG = 'dwl.push.loja.';
type DeviceSub = { endpoint: string; keys: { p256dh: string; auth: string } };

const currentSub = async () => (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();

/** Pedido novo desta loja avisa neste aparelho, mesmo com a tela bloqueada? */
export function staffPushState(storeId: string): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem(STAFF_FLAG + storeId) ? 'on' : 'off';
}

/** Liga (precisa vir de um toque) e manda um aviso de exemplo. */
export async function enableStaffPush(storeId: string): Promise<PushState> {
  if (!pushSupported()) return staffPushState(storeId);
  const json = await deviceSubscription();
  if ('state' in json) return json.state;
  await api(`/stores/${storeId}/push`, { method: 'POST', json: { endpoint: json.endpoint, keys: json.keys, test: true }, notify: false, ownError: true });
  localStorage.setItem(STAFF_FLAG + storeId, '1');
  return 'on';
}

/** Ao abrir o painel: confirma a inscrição (o navegador às vezes troca o endereço do aparelho). */
export async function refreshStaffPush(storeId: string) {
  if (staffPushState(storeId) !== 'on') return;
  try {
    const json = (await deviceSubscription()) as DeviceSub;
    if (json.endpoint) await api(`/stores/${storeId}/push`, { method: 'POST', json: { endpoint: json.endpoint, keys: json.keys }, notify: false, ownError: true });
  } catch {
    // sem internet: tenta na próxima vez que abrir
  }
}

export async function disableStaffPush(storeId: string): Promise<PushState> {
  const sub = await currentSub();
  if (sub) await api(`/stores/${storeId}/push`, { method: 'DELETE', json: { endpoint: sub.endpoint }, notify: false, ownError: true });
  localStorage.removeItem(STAFF_FLAG + storeId);
  return 'off';
}

/** Vai sair da conta: o aparelho para de receber os pedidos. Chame antes de limpar a sessão. */
export async function leaveStaffPush() {
  const token = auth.token;
  const flags = Object.keys(localStorage).filter((k) => k.startsWith(STAFF_FLAG));
  if (!token || !flags.length) return;
  flags.forEach((k) => localStorage.removeItem(k));
  try {
    const sub = await currentSub();
    if (!sub) return;
    await fetch(`${PUBLIC_API_URL}/push`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ endpoint: sub.endpoint }),
      keepalive: true,
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // sem internet: sem o servidor, cancela a inscrição do próprio navegador
    await (await currentSub())?.unsubscribe().catch(() => false);
  }
}

/** Para de avisar sobre este pedido e não liga sozinho nos próximos. */
export async function disablePush(tenantKey: string, orderId: string): Promise<PushState> {
  localStorage.removeItem(flagKey(orderId));
  localStorage.setItem(OPT_OUT, '1');
  try {
    const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
    if (sub) {
      await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/orders/${orderId}/push`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
    }
  } catch {
    // sem internet: o aviso some sozinho quando o pedido terminar
  }
  return 'off';
}
