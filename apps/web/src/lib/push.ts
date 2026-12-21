'use client';

import { PUBLIC_API_URL } from './catalog';
import { isIos, isStandalone } from './pwa';

/**
 * Aviso no celular quando o pedido muda (Web Push).
 * Android/computador: funciona direto no navegador. iPhone: só no app adicionado à Tela de Início (iOS 16.4+).
 */
export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const flagKey = (orderId: string) => `dwl.push.${orderId}`;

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

/**
 * "Registration failed - push service error": o navegador não conseguiu falar com o serviço de avisos
 * (inscrição antiga presa, Brave sem os serviços do Google, aparelho sem Google Play...).
 * Limpa a inscrição antiga e tenta mais uma vez antes de desistir.
 */
async function subscribeWithRetry(reg: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>) {
  const opts = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await reg.pushManager.subscribe(opts);
  } catch {
    await (await reg.pushManager.getSubscription())?.unsubscribe().catch(() => false);
    await new Promise((r) => setTimeout(r, 1000));
    try {
      return await reg.pushManager.subscribe(opts);
    } catch (e) {
      throw new Error(friendlyError(e));
    }
  }
}

function friendlyError(e: unknown) {
  const brave = !!(navigator as Navigator & { brave?: unknown }).brave;
  if (brave) return 'No Brave, ative os serviços do Google para mensagens push e tente de novo.';
  const msg = e instanceof Error ? e.message : '';
  if (/push service|registration/i.test(msg)) return 'Seu celular não permitiu os avisos.';
  return 'Não foi possível ligar os avisos agora.';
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

/** Para de avisar sobre este pedido (o aparelho continua inscrito para os outros). */
export async function disablePush(tenantKey: string, orderId: string): Promise<PushState> {
  localStorage.removeItem(flagKey(orderId));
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
