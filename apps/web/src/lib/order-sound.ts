/**
 * Sons de pedido novo (gerados no navegador, sem arquivo) e o alarme que repete
 * enquanto a loja tiver pedido esperando aceite (coluna Novos).
 */
import { soundEnabled } from './orders';

export type AlertSound = 'chime' | 'bell' | 'phone' | 'alarm' | 'horn' | 'hotel';

export const ALERT_SOUNDS: { id: AlertSound; label: string }[] = [
  { id: 'chime', label: 'Plim-plim (suave)' },
  { id: 'bell', label: 'Campainha' },
  { id: 'hotel', label: 'Campainha de hotel (balcão)' },
  { id: 'phone', label: 'Telefone tocando' },
  { id: 'alarm', label: 'Alarme (forte)' },
  { id: 'horn', label: 'Buzina (forte)' },
];

/** a cada quantos segundos o som repete enquanto houver pedido em Novos */
export const REPEAT_EVERY_MS = 6000;

let ctx: AudioContext | null = null;

/** Libera o áudio (os navegadores só tocam depois de um clique, toque ou tecla). */
export async function unlockSound() {
  ctx ??= new AudioContext();
  try {
    await ctx.resume();
  } catch {
    // sem interação ainda: continua suspenso
  }
  return ctx.state === 'running';
}

export const isSoundReady = () => ctx?.state === 'running';

/** Um bipe: forma de onda, frequência, início, duração e volume. */
function tone(type: OscillatorType, freq: number | [number, number], at: number, dur: number, vol: number) {
  const c = ctx!;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  if (Array.isArray(freq)) {
    osc.frequency.setValueAtTime(freq[0], t0);
    osc.frequency.linearRampToValueAtTime(freq[1], t0 + dur);
  } else osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  gain.gain.setValueAtTime(vol, t0 + Math.max(0.02, dur - 0.05));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Batida de sino de metal: ataque seco e som que vai sumindo (parciais fora da série harmônica). */
function ding(at: number, vol: number) {
  const c = ctx!;
  const t0 = c.currentTime + at;
  [
    [1, 1, 1.6],
    [2.76, 0.45, 0.9],
    [5.4, 0.25, 0.5],
    [8.93, 0.12, 0.3],
  ].forEach(([ratio, amp, dur]) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1950 * ratio;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol * amp, t0 + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  });
}

/** Toca o som escolhido (dura até ~2,5 s). */
export function playOrderSound(sound: AlertSound = 'chime') {
  if (!ctx || ctx.state !== 'running') return;
  switch (sound) {
    case 'bell': // ding-dong, duas vezes
      [0, 1.1].forEach((s) => {
        tone('triangle', 1046, s, 0.5, 0.7);
        tone('sine', 2093, s, 0.35, 0.25);
        tone('triangle', 784, s + 0.45, 0.6, 0.7);
        tone('sine', 1568, s + 0.45, 0.4, 0.25);
      });
      break;
    case 'phone': // trim-trim de telefone (440 + 480 Hz em pulsos rápidos)
      [0, 1.2].forEach((s) => {
        for (let i = 0; i < 16; i++) {
          tone('sine', 440, s + i * 0.05, 0.04, 0.35);
          tone('sine', 480, s + i * 0.05, 0.04, 0.35);
        }
      });
      break;
    case 'hotel': // "ding! ding!" da campainha de balcão de hotel
      ding(0, 0.6);
      ding(0.35, 0.6);
      break;
    case 'alarm': // sirene alternando agudo e grave
      for (let i = 0; i < 8; i++) tone('square', i % 2 ? 660 : 990, i * 0.25, 0.22, 0.22);
      break;
    case 'horn': // três buzinadas
      [0, 0.55, 1.1].forEach((s) => {
        tone('sawtooth', 311, s, 0.4, 0.3);
        tone('sawtooth', 370, s, 0.4, 0.25);
      });
      break;
    default: // plim-plim (o som de antes)
      [0, 0.18, 0.5, 0.68].forEach((s, i) => tone('sine', i % 2 ? 1320 : 880, s, 0.16, 0.35));
  }
}

// ------------------------------------------------------------- configuração das lojas

type StoreSound = { sound: AlertSound; repeat: boolean };
const config = new Map<string, StoreSound>();

/** Guarda o som de cada loja (carregado com a lista de lojas do painel). */
export function setStoreSounds(list: { id: string; alertSound?: string; alertRepeat?: boolean }[]) {
  for (const s of list) config.set(s.id, { sound: (s.alertSound as AlertSound) ?? 'chime', repeat: !!s.alertRepeat });
}
export const storeSound = (storeId: string): StoreSound => config.get(storeId) ?? { sound: 'chime', repeat: false };

/** Som de pedido novo da loja (respeita o "som desligado" do aparelho). */
export function playStoreSound(storeId: string) {
  if (soundEnabled()) playOrderSound(storeSound(storeId).sound);
}

// ------------------------------------------------------------- alarme repetido

/** pedidos em Novos por loja; quem informa: o quadro aberto e os avisos globais */
const waiting = new Map<string, Set<string>>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  if (!soundEnabled()) return;
  for (const [storeId, ids] of waiting) {
    if (ids.size && storeSound(storeId).repeat) {
      playOrderSound(storeSound(storeId).sound);
      return; // um som por vez, mesmo com várias lojas
    }
  }
}

function ensureTimer() {
  const any = [...waiting].some(([id, s]) => s.size && storeSound(id).repeat);
  if (any && !timer) timer = setInterval(tick, REPEAT_EVERY_MS);
  if (!any && timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** Lista completa dos pedidos em Novos da loja (o quadro manda a cada atualização). */
export function setWaitingOrders(storeId: string, ids: string[]) {
  waiting.set(storeId, new Set(ids));
  ensureTimer();
}
/** Pedido entrou ou saiu de Novos (eventos em tempo real). */
export function markWaiting(storeId: string, orderId: string, isWaiting: boolean) {
  const s = waiting.get(storeId) ?? new Set<string>();
  if (isWaiting) s.add(orderId);
  else s.delete(orderId);
  waiting.set(storeId, s);
  ensureTimer();
}
