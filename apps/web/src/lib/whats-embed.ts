import { useSyncExternalStore } from 'react';

/**
 * Painel aberto dentro da janela da extensão "Oxe Delivery para WhatsApp" (apps/whatsapp-extension).
 * A extensão dá este nome à janela embutida, e o nome continua valendo entre as telas (login, editar…).
 */
const EMBED_NAME = 'oxe-whatsapp';
/** Página do plugin na Chrome Web Store (NEXT_PUBLIC_WHATSAPP_PLUGIN_URL). Vazio: ainda não publicado. */
const pluginUrl = process.env.NEXT_PUBLIC_WHATSAPP_PLUGIN_URL?.trim() ?? '';
export const PLUGIN_URL = /^https:\/\/(chromewebstore|chrome)\.google\.com\//.test(pluginUrl) ? pluginUrl : '';
export const WHATS_PATH = '/painel/whatsapp';
/** aviso de pedido novo tocado: mostra o quadro daquela loja na coluna de pedidos */
export const WHATS_SHOW_STORE = 'dwl:whats-loja';

export const isWhatsEmbed = () => typeof window !== 'undefined' && window.name === EMBED_NAME;
export const useWhatsEmbed = () => useSyncExternalStore(() => () => {}, isWhatsEmbed, () => false);

/** Para onde voltar depois de entrar, lançar ou editar: na extensão, a tela do WhatsApp. */
export const ordersHome = () => (isWhatsEmbed() ? WHATS_PATH : fromTables() ? '/painel/mesas' : '/painel/pedidos');
/** lançar ou editar aberto pela tela de mesas (?volta=mesas) */
export const fromTables = () => typeof window !== 'undefined' && (window.location.pathname === '/painel/mesas' || new URLSearchParams(window.location.search).get('volta') === 'mesas');

// loja escolhida na coluna de pedidos; o robô do WhatsApp vale para ela
const STORE_KEY = 'dwl.whats.loja';
const STORE_CHANGED = 'dwl:whats-loja-escolhida';
export const whatsStore = () => localStorage.getItem(STORE_KEY);
export function chooseWhatsStore(id: string) {
  localStorage.setItem(STORE_KEY, id);
  window.dispatchEvent(new Event(STORE_CHANGED));
}
export const useWhatsStore = () =>
  useSyncExternalStore(
    (cb) => {
      window.addEventListener(STORE_CHANGED, cb);
      return () => window.removeEventListener(STORE_CHANGED, cb);
    },
    whatsStore,
    () => null,
  );

/** Diz à extensão que o endereço está certo (em qualquer tela, inclusive no login). */
export const tellWhatsAlive = () => {
  if (isWhatsEmbed() && window.parent !== window) window.parent.postMessage({ type: 'oxe:vivo' }, '*');
};

/** Endereço da extensão que embutiu esta página: nomes de clientes só vão para ela. */
const extensionOrigin = () => Array.from(window.location.ancestorOrigins ?? []).find((o) => o.startsWith('chrome-extension://')) ?? null;

export interface WhatsAttendanceState {
  robotEnabled: boolean;
  canSwitch: boolean;
  /** a loja já conferiu a tela do atendente */
  taught: boolean;
  /** a I.A. está configurada no servidor */
  aiReady: boolean;
  /** dá para transcrever mensagem de voz */
  audioReady?: boolean;
  /** test: o robô só atende as conversas marcadas */
  audience: 'test' | 'all';
  /** computador que está respondendo agora */
  robotClient: string | null;
  testChats: { phone: string | null; name: string | null }[];
  chats: { phone: string | null; name: string | null; state: 'waiting' | 'paused' | 'off'; until: string | null; since: string }[];
}
/** null = sem loja, sem login ou sem conexão: a extensão esconde os controles */
export function sendWhatsAttendance(state: WhatsAttendanceState | null) {
  const to = extensionOrigin();
  if (to) window.parent.postMessage({ type: 'oxe:atendimento', state }, to);
}
/** o botão tocado na extensão não foi salvo */
export function sendWhatsFail(error: string) {
  const to = extensionOrigin();
  if (to) window.parent.postMessage({ type: 'oxe:falha', error }, to);
}

/**
 * Avisa o cliente do pedido na conversa em que ele foi feito. created: a equipe acabou de lançar.
 * phone, com name vazio: pedido feito fora do WhatsApp; a extensão procura a conversa pelo número (versão 1.4.0 ou mais nova).
 */
export function sendWhatsNotice(notice: { name: string; number: number; text: string; created?: boolean; phone?: string }) {
  const to = extensionOrigin();
  if (to) window.parent.postMessage({ type: 'oxe:avisar', ...notice }, to);
}
// ligado até a loja desligar; vale neste computador, como o som e a impressão
const NOTICE_KEY = 'dwl.whats.avisar';
export const whatsNoticeOn = () => localStorage.getItem(NOTICE_KEY) !== '0';
export const setWhatsNotice = (on: boolean) => localStorage.setItem(NOTICE_KEY, on ? '1' : '0');

export interface WhatsSuggestion {
  id: number;
  reply?: string;
  needsPerson?: boolean;
  /** a equipe só tira uma dúvida; o robô continua */
  keepGoing?: boolean;
  /** sugestão: o cliente já confirmou o resumo, falta lançar */
  confirmed?: boolean;
  costUsd?: number | null;
  error?: string;
  /** pedido que o robô acabou de lançar */
  order?: { id: string; number: number };
  /** outro computador está respondendo */
  taken?: boolean;
  /** a equipe assumiu ou bloqueou a conversa */
  blocked?: boolean;
}
export function sendWhatsSuggestion(s: WhatsSuggestion) {
  const to = extensionOrigin();
  if (to) window.parent.postMessage({ type: 'oxe:sugestao', ...s }, to);
}

const fromExtension = (e: MessageEvent) => e.source === window.parent && e.origin.startsWith('chrome-extension://');
type WhatsLine = WhatsAsk['messages'][number];
const cleanLines = (list: unknown, max: number): WhatsLine[] =>
  (Array.isArray(list) ? (list as Record<string, unknown>[]) : [])
    .slice(-max)
    .map((m) => ({ own: m.own === true, text: String(m.text ?? '').slice(0, 1500), kind: typeof m.kind === 'string' ? m.kind : null, at: typeof m.at === 'string' ? m.at : null }));

let reads = 0;
/** Mensagens recentes da conversa aberta, para preencher o pedido novo. Vazio se não deu para ler. */
export function readWhatsChat(name: string): Promise<WhatsLine[]> {
  const to = extensionOrigin();
  if (!to) return Promise.resolve([]);
  const id = ++reads;
  return new Promise((done) => {
    const end = (list: WhatsLine[]) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      done(list);
    };
    const onMessage = (e: MessageEvent) => {
      if (fromExtension(e) && e.data?.type === 'oxe:lida' && e.data.id === id) end(cleanLines(e.data.messages, 60));
    };
    // com áudio para transcrever demora mais
    const timer = setTimeout(() => end([]), 60_000);
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: 'oxe:ler', id, name }, to);
  });
}

/** Mensagem de voz que a extensão quer em texto. */
export function listenWhatsAudio(cb: (a: { id: number; data: string; type: string }) => void) {
  const onMessage = (e: MessageEvent) => {
    const d = e.data;
    if (!fromExtension(e) || d?.type !== 'oxe:audio' || typeof d.id !== 'number' || typeof d.data !== 'string') return;
    cb({ id: d.id, data: d.data, type: String(d.mime ?? 'audio/ogg').slice(0, 80) });
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
export function sendWhatsTranscript(t: { id: number; text?: string; error?: string }) {
  const to = extensionOrigin();
  if (to) window.parent.postMessage({ type: 'oxe:texto', ...t }, to);
}

export interface WhatsAsk {
  id: number;
  phone: string | null;
  name: string | null;
  /** minutos desde que a equipe foi chamada, se ninguém assumiu */
  waited?: number;
  mode: 'suggest' | 'auto';
  client?: string;
  messages: { own: boolean; text: string; kind: string | null; at: string | null }[];
}
/** Pedido de sugestão da I.A. para a conversa aberta na extensão. */
export function listenWhatsAsks(cb: (a: WhatsAsk) => void) {
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || !e.origin.startsWith('chrome-extension://')) return;
    const d = e.data;
    if (d?.type !== 'oxe:sugerir' || typeof d.id !== 'number' || !Array.isArray(d.messages)) return;
    cb({
      id: d.id,
      phone: typeof d.phone === 'string' ? d.phone.slice(0, 30) : null,
      name: typeof d.name === 'string' ? d.name.slice(0, 80) : null,
      waited: typeof d.waited === 'number' ? Math.min(600, Math.max(0, Math.floor(d.waited))) : undefined,
      mode: d.mode === 'auto' ? 'auto' : 'suggest',
      ...(typeof d.client === 'string' ? { client: d.client.slice(0, 60) } : {}),
      messages: cleanLines(d.messages, 40),
    });
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

export interface WhatsCommand {
  action: 'ask' | 'assume' | 'off' | 'release' | 'test' | 'untest';
  name: string | null;
  phone: string | null;
}
const ACTIONS = ['ask', 'assume', 'off', 'release', 'test', 'untest'];

/** Relógio da extensão: os desta página quase param quando a janela fica escondida. */
export function listenWhatsClock(cb: () => void) {
  const onMessage = (e: MessageEvent) => {
    if (e.source === window.parent && e.origin.startsWith('chrome-extension://') && e.data?.type === 'oxe:relogio') cb();
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** Botões do atendimento tocados na janela da extensão. */
export function listenWhatsCommands(cb: (c: WhatsCommand) => void) {
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || !e.origin.startsWith('chrome-extension://')) return;
    const d = e.data;
    if (d?.type === 'oxe:atender' && ACTIONS.includes(d.action))
      cb({ action: d.action, name: typeof d.name === 'string' ? d.name.slice(0, 80) : null, phone: typeof d.phone === 'string' ? d.phone.slice(0, 30) : null });
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** Conversa aberta no WhatsApp Web, avisada pela extensão. */
export interface WhatsChat {
  name: string | null;
  /** só números; null quando o contato está salvo e o WhatsApp não mostra o número */
  phone: string | null;
  group: boolean;
}

/** Recebe a conversa aberta (só da extensão que embutiu esta página). */
export function listenWhatsChat(cb: (c: WhatsChat | null) => void) {
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || !e.origin.startsWith('chrome-extension://') || e.data?.type !== 'oxe:conversa') return;
    const c = e.data.chat;
    cb(
      c && typeof c === 'object'
        ? { name: typeof c.name === 'string' ? c.name.slice(0, 80) : null, phone: typeof c.phone === 'string' ? c.phone.replace(/\D/g, '').slice(0, 15) || null : null, group: c.group === true }
        : null,
    );
  };
  window.addEventListener('message', onMessage);
  if (window.parent !== window) window.parent.postMessage({ type: 'oxe:pronto' }, '*');
  return () => window.removeEventListener('message', onMessage);
}

/** (87) 9999-0000 de conta antiga do WhatsApp vira (87) 99999-0000: número brasileiro sem o 55 e com o 9. */
export function localPhone(digits: string) {
  const d = digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
  return d.length === 10 && /[6-9]/.test(d[2]) ? `${d.slice(0, 2)}9${d.slice(2)}` : d;
}
