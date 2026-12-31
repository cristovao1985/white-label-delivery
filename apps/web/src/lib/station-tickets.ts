/**
 * Pedido dividido por setor: cada impressora recebe só o que ela prepara. Somaram itens, sai só o que é novo;
 * tiraram ou cancelaram, sai o aviso para não fazer.
 *
 * Este computador guarda o que já mandou de cada pedido. A comparação é pelo conteúdo do item (nome, opções e
 * observação), porque editar um pedido recria os itens com outros códigos.
 */
import { STATIONS, STATION_LABEL, type KitchenStation } from './kitchen';
import { channelLabel, scheduleLabel, TYPE_LABEL, type BoardOrder } from './orders';
import { optionLabel } from './api';
import { printJob, readSetup, stationRole } from './printers';
import { qtyLabel } from './weight';

type Item = BoardOrder['items'][number];
interface Line {
  station: KitchenStation;
  name: string;
  weight: boolean;
  options: string[];
  notes: string;
  quantity: number;
}
type Sent = Record<string, { at: number; lines: Record<string, Line> }>;

const sentKey = (storeId: string) => `dwl.impressoras.itens.${storeId}`;
const KEEP_MS = 3 * 86_400_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const round = (n: number) => Math.round(n * 1000) / 1000;

function linesOf(items: Item[]) {
  const all: Record<string, Line> = {};
  for (const i of items) {
    const station = i.station ?? 'kitchen';
    if (station === 'none') continue;
    const options = i.options.map((o) => `${o.quantity > 1 ? `${o.quantity}x ` : ''}${optionLabel(o)}`).sort();
    const notes = i.notes?.trim() ?? '';
    // sem o setor na chave: trocar a categoria de lugar no meio do pedido não faz sair de novo
    const key = JSON.stringify([i.name, !!i.soldByWeight, options, notes]);
    all[key] = { station, name: i.name, weight: !!i.soldByWeight, options, notes, quantity: round((all[key]?.quantity ?? 0) + i.quantity) };
  }
  return all;
}

/** O que falta sair e o que deixou de valer, em relação ao que este computador já imprimiu. */
export function diffLines(before: Record<string, Line>, now: Record<string, Line>) {
  const added: Line[] = [];
  const removed: Line[] = [];
  for (const [k, l] of Object.entries(now)) {
    const n = round(l.quantity - (before[k]?.quantity ?? 0));
    if (n > 0) added.push({ ...l, quantity: n });
  }
  for (const [k, l] of Object.entries(before)) {
    const n = round(l.quantity - (now[k]?.quantity ?? 0));
    if (n > 0) removed.push({ ...l, quantity: n });
  }
  return { added, removed };
}

const titleOf = (o: BoardOrder) => (o.tableLabel ? `Mesa ${o.tableLabel}` : `Pedido #${o.number}`);

export function stationHtml(o: BoardOrder, station: string, { added, removed }: { added: Line[]; removed: Line[] }, more: boolean) {
  const line = (l: Line) => `<div class="item"><b>${esc(qtyLabel(l.quantity, l.weight))} ${esc(l.name)}</b>
    ${l.options.map((x) => `<div class="opt">- ${esc(x)}</div>`).join('')}${l.notes ? `<div class="obs">OBS: ${esc(l.notes)}</div>` : ''}</div>`;
  const label = o.tableLabel ?? '';
  const size = label.length <= 4 ? 52 : label.length <= 9 ? 34 : 22;
  const time = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titleOf(o))}</title><style>
    @page { size: portrait; margin: 4mm }
    body { font: 14px/1.3 Arial, Helvetica, sans-serif; width: 72mm; margin: 0 auto; color: #000; background: #fff }
    p { margin: 0 } hr { border: 0; border-top: 2px dashed #000; margin: 2mm 0 }
    .sector { text-align: center; font-size: 17px; font-weight: bold; letter-spacing: 1px; border: 2px solid #000; padding: 1mm }
    .where { text-align: center; font-weight: 900; line-height: 1.05; margin-top: 2mm; overflow-wrap: anywhere }
    .center { text-align: center } .more { text-align: center; font-size: 17px; font-weight: bold; margin-top: 1mm }
    .item { font-size: 21px; line-height: 1.2; margin: 1.5mm 0; overflow-wrap: anywhere } .opt { font-size: 17px; padding-left: 4mm } .obs { font-size: 18px; font-weight: bold; padding-left: 4mm }
    .stop { border: 3px solid #000; padding: 1.5mm; margin: 2mm 0 } .stop > p { text-align: center; font-size: 20px; font-weight: 900 } .stop .item b { text-decoration: line-through }
  </style></head><body>
  <p class="sector">${esc(station.toUpperCase())}</p>
  ${label ? `<p class="where"><span style="font-size:20px">MESA</span> <span style="font-size:${size}px">${esc(label)}</span></p>` : `<p class="where" style="font-size:30px">#${o.number}</p><p class="more">${esc(TYPE_LABEL[o.type].toUpperCase())}</p>`}
  ${more && added.length ? '<p class="more">+ ITENS NOVOS</p>' : ''}
  ${o.scheduledFor ? `<p class="more">AGENDADO: ${esc(scheduleLabel(o.scheduledFor))}</p>` : ''}
  <p class="center">${label ? `Pedido #${o.number} · ` : ''}${esc(time)}${o.waiterName ? `<br>Garçom: ${esc(o.waiterName)}` : ''}</p>
  ${label ? '' : `<p class="center">${esc(o.customerName)} · ${esc(channelLabel(o))}</p>`}
  <hr>
  ${added.map(line).join('')}
  ${removed.length ? `<div class="stop"><p>${o.status === 'cancelled' ? 'PEDIDO CANCELADO' : 'NÃO FAZER'}</p>${removed.map(line).join('')}</div>` : ''}
  ${o.notes && added.length ? `<hr><div class="obs">OBS DO PEDIDO: ${esc(o.notes)}</div>` : ''}
  </body></html>`;
}

/** Imprime nos setores o que mudou desde a última vez. `full`: a via inteira, no caixa, de cada pedido que entra. */
export async function printStations(storeId: string, orders: BoardOrder[], since: number, full: (o: BoardOrder) => void) {
  const jobs = await navigator.locks.request(sentKey(storeId), async () => {
    const setup = readSetup();
    if (!setup) return [];
    let sent: Sent = {};
    try {
      sent = JSON.parse(localStorage.getItem(sentKey(storeId)) ?? '{}');
    } catch {
      /* começa de novo */
    }
    const out: (() => void)[] = [];
    const now = Date.now();
    for (const o of [...orders].sort((a, b) => a.number - b.number)) {
      const before = sent[o.id];
      const fresh = !before;
      if (fresh && o.status !== 'preparing' && !(o.status === 'dispatch' && o.type === 'dine_in')) continue;
      if (o.status === 'placed' || o.status === 'completed') continue;
      const lines = o.status === 'cancelled' ? {} : linesOf(o.items);
      sent[o.id] = { at: now, lines };
      // já estava em andamento quando a impressão foi ligada aqui: só anota
      if (fresh && (o.status === 'dispatch' || new Date(o.preparingAt ?? o.placedAt).getTime() < since)) continue;
      const { added, removed } = diffLines(before?.lines ?? {}, lines);
      const more = !!before && Object.keys(before.lines).length > 0;
      for (const s of STATIONS) {
        const part = { added: added.filter((l) => l.station === s), removed: removed.filter((l) => l.station === s) };
        const role = stationRole(s, setup);
        if (role && (part.added.length || part.removed.length)) out.push(() => void printJob(role, `${titleOf(o)} · ${STATION_LABEL[s]}`, stationHtml(o, STATION_LABEL[s], part, more)));
      }
      if (fresh && o.type !== 'dine_in' && setup.fullCopy && setup.printers.cashier) out.push(() => full(o));
    }
    for (const id of Object.keys(sent)) if (now - sent[id].at > KEEP_MS) delete sent[id];
    // anota antes de imprimir: outra aba não repete, e o que falhar fica guardado para imprimir de novo
    localStorage.setItem(sentKey(storeId), JSON.stringify(sent));
    return out;
  });
  jobs.forEach((go) => go());
}

/** O setor perdeu o papel: manda de novo o pedido inteiro, sem mexer no que já está anotado. */
export function reprintStations(o: BoardOrder) {
  const lines = Object.values(linesOf(o.items));
  for (const s of STATIONS) {
    const added = lines.filter((l) => l.station === s);
    const role = stationRole(s);
    if (role && added.length) void printJob(role, `${titleOf(o)} · ${STATION_LABEL[s]}`, stationHtml(o, `${STATION_LABEL[s]} · 2ª via`, { added, removed: [] }, false));
  }
}
