/**
 * Impressoras deste computador: cada setor e o caixa na sua, sem a janela do navegador. Quem entrega o papel é o
 * programa Oxe Impressão (pasta impressao-windows). A escolha é do computador, não da loja.
 *
 * O papel dos setores fica guardado até a impressora confirmar: se faltar papel ou o programa estiver fechado, o
 * painel avisa e deixa imprimir de novo. Pedido que some no caminho da cozinha é o pior erro possível.
 */
import { htmlToEscPos, type PaperMm } from './escpos';
import { STATIONS, STATION_LABEL, type KitchenStation } from './kitchen';

const PROGRAM = 'http://127.0.0.1:47812';
export const PROGRAM_VERSION = '1.0.0';
/** Montado por impressao-windows/montar.mjs. Sem assinatura da Microsoft: a tela explica o aviso do Windows */
export const PROGRAM_URL = '/baixar/Oxe-Impressao.exe';

export type PrinterRole = 'cashier' | KitchenStation;
export const ROLES: PrinterRole[] = ['cashier', ...STATIONS];
export const ROLE_LABEL: Record<PrinterRole, string> = { ...STATION_LABEL, cashier: 'Caixa' };

export interface PrinterSetup {
  printers: Partial<Record<PrinterRole, string>>;
  paper: Record<string, PaperMm>;
  /** entrega e retirada também saem inteiras no caixa, com o QR do entregador */
  fullCopy: boolean;
}
export interface ProgramState {
  versao: string;
  impressoras: { nome: string; padrao: boolean }[];
}

const SETUP = 'dwl.impressoras';
const OUTBOX = 'dwl.impressoras.saida';
const CHANGED = 'dwl:printers-changed';

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

/** null: este computador nunca foi conectado ao programa */
export const readSetup = (): PrinterSetup | null => (typeof window === 'undefined' ? null : read<PrinterSetup>(SETUP));
export function saveSetup(s: PrinterSetup | null) {
  if (s) localStorage.setItem(SETUP, JSON.stringify(s));
  else localStorage.removeItem(SETUP);
  window.dispatchEvent(new Event(CHANGED));
}
export function onPrintersChange(fn: () => void) {
  const storage = (e: StorageEvent) => (e.key === SETUP || e.key === OUTBOX) && fn();
  window.addEventListener(CHANGED, fn);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(CHANGED, fn);
    window.removeEventListener('storage', storage);
  };
}

export const hasStations = () => {
  const p = readSetup()?.printers;
  return !!p && STATIONS.some((s) => p[s]);
};
/** Setor sem impressora não perde o pedido: sai na Cozinha ou na primeira que houver. */
export function stationRole(station: KitchenStation, setup = readSetup()): KitchenStation | null {
  const p = setup?.printers ?? {};
  return p[station] ? station : p.kitchen ? 'kitchen' : (STATIONS.find((s) => p[s]) ?? null);
}

/** O programa está fechado ou o navegador não deixou falar com ele: nada foi impresso */
export class NoProgram extends Error {
  constructor() {
    super('O Oxe Impressão está fechado neste computador.');
  }
}
/** Sem resposta depois de enviado: pode ter saído */
export class Unsure extends Error {}

export async function programState(): Promise<ProgramState> {
  // prazo longo: na primeira vez o navegador pergunta, e a pessoa precisa responder
  const r = await fetch(`${PROGRAM}/estado`, { signal: AbortSignal.timeout(60_000) }).catch(() => {
    throw new NoProgram();
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || d?.programa !== 'oxe-impressao') throw new NoProgram();
  return d;
}

const queues = new Map<string, Promise<unknown>>();

/** Entrega à impressora do setor ou do caixa e espera a confirmação. Um papel por vez em cada impressora, na ordem. */
export function sendTo(role: PrinterRole, title: string, html: string): Promise<void> {
  const setup = readSetup();
  const printer = setup?.printers[role];
  if (!printer) return Promise.reject(new Error(`Escolha a impressora de ${ROLE_LABEL[role]} em Impressoras.`));
  const job = (queues.get(printer) ?? Promise.resolve()).catch(() => undefined).then(() => deliver(printer, setup.paper[printer] ?? 80, title, html));
  queues.set(printer, job);
  return job;
}

async function deliver(printer: string, paper: PaperMm, title: string, html: string) {
  const bytes = await htmlToEscPos(html, paper);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  let r: Response;
  try {
    r = await fetch(`${PROGRAM}/imprimir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ impressora: printer, titulo: title, dados: btoa(text) }),
    });
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') throw new Unsure('A impressora não respondeu.');
    // caiu no meio ou nem abriu: só dá para ter certeza se o programa continua fechado
    await programState().catch(() => {
      throw new NoProgram();
    });
    throw new Unsure('A conexão com o programa caiu.');
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.ok) throw new Error(d?.erro || 'O programa de impressão recusou.');
}

// ---------------------------------------------------------------- papéis automáticos, guardados até sair

export interface Job {
  id: string;
  role: PrinterRole;
  /** "Mesa 15", "Pedido #32" */
  title: string;
  html: string;
  at: string;
  /** vazio: ainda tentando */
  error?: string;
}

const readJobs = () => read<Job[]>(OUTBOX) ?? [];
function writeJobs(change: (l: Job[]) => Job[]) {
  localStorage.setItem(OUTBOX, JSON.stringify(change(readJobs()).slice(-60)));
  window.dispatchEvent(new Event(CHANGED));
}
let shown: { raw: string | null; list: Job[] } = { raw: null, list: [] };
/** Papéis que não saíram (mesma referência enquanto nada muda). */
export function failedJobs(): Job[] {
  const raw = localStorage.getItem(OUTBOX);
  if (raw !== shown.raw) shown = { raw, list: readJobs().filter((j) => j.error) };
  return shown.list;
}
export const dismissJob = (id: string) => writeJobs((l) => l.filter((j) => j.id !== id));

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const lockOf = (id: string) => `dwl.impressao.${id}`;

export function printJob(role: PrinterRole, title: string, html: string) {
  const job: Job = { id: crypto.randomUUID(), role, title, html, at: new Date().toISOString() };
  writeJobs((l) => [...l, job]);
  return run(job);
}
export function retryJob(id: string) {
  const job = readJobs().find((j) => j.id === id);
  if (!job) return Promise.resolve();
  writeJobs((l) => l.map((j) => (j.id === id ? { ...j, error: undefined } : j)));
  return run(job, 1);
}

/** O computador pode ter ligado agora, e o programa ainda está abrindo: insiste antes de avisar. */
function run(job: Job, tries = 6) {
  return navigator.locks.request(lockOf(job.id), async () => {
    for (let i = 1; ; i++) {
      try {
        await sendTo(job.role, job.title, job.html);
        return dismissJob(job.id);
      } catch (e) {
        if (e instanceof NoProgram && i < tries) {
          await wait(5000);
          continue;
        }
        const error = e instanceof Unsure ? `${e.message} Confira se o papel saiu.` : (e as Error).message;
        return writeJobs((l) => l.map((j) => (j.id === job.id ? { ...j, error } : j)));
      }
    }
  });
}

/** O painel fechou ou recarregou no meio de uma impressão: não dá para saber se saiu, então avisa. */
export async function recoverJobs() {
  for (const j of readJobs().filter((x) => !x.error)) {
    await navigator.locks.request(lockOf(j.id), { ifAvailable: true }, async (lock) => {
      if (!lock) return; // outra aba está cuidando dele
      writeJobs((l) => l.map((x) => (x.id === j.id && !x.error ? { ...x, error: 'O painel foi fechado durante a impressão. Confira se o papel saiu.' } : x)));
    });
  }
}
