/**
 * Comanda da mesa: o papel que fica com o cliente. O QR abre a conta dele no celular e o código de barras abre a
 * conta no caixa. Os dois apontam para a CONTA, não para a mesa: o papel de ontem não abre a conta de quem sentou depois.
 */
import QRCode from 'qrcode';
import { api, type Branding } from './api';
import { barcodeSvg } from './barcode';
import { tenantPath } from './catalog-path';
import { accountCode, cleanTab, type BoardOrder } from './orders';
import { printAuto, printHtml } from './print-frame';

export interface SlipData {
  brandName: string;
  storeName: string;
  /** endereço que o cliente abre */
  url: string;
  number: number;
  tableLabel: string;
  placedAt: string;
  waiterName?: string | null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function slipHtml(d: SlipData) {
  const qr = await QRCode.toDataURL(d.url, { errorCorrectionLevel: 'M', margin: 2, width: 480 });
  const label = cleanTab(d.tableLabel);
  // o número é o que resolve quando nada lê: o maior que couber
  const size = label.length <= 3 ? 84 : label.length <= 5 ? 58 : label.length <= 9 ? 36 : 24;
  const code = accountCode(d.number);
  const at = new Date(d.placedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Mesa ${esc(label)}</title>
  <style>
    @page { size: portrait; margin: 4mm }
    body { font: 13px/1.35 Arial, Helvetica, sans-serif; width: 72mm; margin: 0 auto; color: #000; background: #fff; text-align: center }
    p { margin: 0 } .brand { font-size: 17px; font-weight: bold }
    .word { margin-top: 3mm; font-size: 15px; font-weight: bold; letter-spacing: 3px } .table { font-size: ${size}px; line-height: 1; font-weight: 900; overflow-wrap: anywhere }
    hr { border: 0; border-top: 1px dashed #000; margin: 3mm 0 }
    .qr { display: block; width: 40mm; height: 40mm; margin: 0 auto; image-rendering: pixelated } .big { font-size: 15px; font-weight: bold }
    .code { font: 15px ui-monospace, Consolas, monospace; letter-spacing: 2px; margin-top: 1mm }
  </style></head><body>
  <p class="brand">${esc(d.brandName)}</p>${d.storeName && d.storeName !== d.brandName ? `<p>${esc(d.storeName)}</p>` : ''}
  <p class="word">MESA</p><p class="table">${esc(label)}</p>
  <hr>
  <p class="big">Acompanhe sua conta</p><p>Aponte a câmera do celular</p>
  <img class="qr" src="${qr}" alt="">
  <hr>
  ${barcodeSvg(code, { widthMm: 60, heightMm: 15 })}
  <p class="code">${code}</p>
  <p>Pedido #${d.number} · ${esc(at)}${d.waiterName ? `<br>Garçom: ${esc(d.waiterName)}` : ''}</p>
  <p class="big" style="margin-top:2mm">Entregue esta comanda no caixa</p>
  </body></html>`;
}

export const slipUrl = (slug: string, orderId: string) => `${window.location.origin}${tenantPath(slug)}/pedido/${orderId}`;

let brand: Promise<Branding> | null = null;
const loadBrand = () =>
  (brand ??= api<Branding>('/branding').catch((e) => {
    brand = null;
    throw e;
  }));

export function printSlip(o: Pick<BoardOrder, 'id' | 'number' | 'tableLabel' | 'placedAt' | 'waiterName'>, storeName: string, print: (make: () => Promise<string>, title: string) => Promise<void> = printHtml) {
  return print(async () => {
    const b = await loadBrand();
    if (!b.slug) throw new Error('Loja sem endereço no site');
    return slipHtml({ brandName: b.displayName, storeName, url: slipUrl(b.slug, o.id), number: o.number, tableLabel: o.tableLabel ?? '', placedAt: o.placedAt, waiterName: o.waiterName });
  }, `Comanda da mesa ${o.tableLabel ?? ''}`);
}

// ------------------------------------------------- impressão automática, neste computador

const sinceKey = (storeId: string) => `dwl.comanda.imprimir.${storeId}`;
const doneKey = (storeId: string) => `dwl.comanda.impressas.${storeId}`;

export const autoSlipSince = (storeId: string) => (typeof window === 'undefined' ? null : localStorage.getItem(sinceKey(storeId)));

/** já escolheram não imprimir neste computador: a tela Mesas não lembra mais */
const refusedKey = (storeId: string) => `dwl.comanda.naoUsar.${storeId}`;
const CHANGED = 'dwl:comanda';

export function setAutoSlip(storeId: string, on: boolean) {
  if (on) localStorage.setItem(sinceKey(storeId), new Date().toISOString());
  else {
    localStorage.removeItem(sinceKey(storeId));
    localStorage.setItem(refusedKey(storeId), '1'); // desligou porque quis
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function dismissSlipHint(storeId: string) {
  localStorage.setItem(refusedKey(storeId), '1');
  window.dispatchEvent(new Event(CHANGED));
}

/** ninguém ligou nem dispensou a comanda automática neste computador */
export const slipUndecided = (storeId: string) => !localStorage.getItem(sinceKey(storeId)) && !localStorage.getItem(refusedKey(storeId));

export function onSlipChange(fn: () => void) {
  window.addEventListener(CHANGED, fn);
  window.addEventListener('storage', fn); // outra aba
  return () => {
    window.removeEventListener(CHANGED, fn);
    window.removeEventListener('storage', fn);
  };
}

function readDone(storeId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(doneKey(storeId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const running = new Map<string, Promise<void>>();

/** Imprime a comanda das mesas abertas desde que a opção foi ligada neste computador. */
export function printDueSlips(storeId: string, storeName: string) {
  const next = (running.get(storeId) ?? Promise.resolve()).then(async () => {
    const on = autoSlipSince(storeId);
    if (!on) return;
    let orders: BoardOrder[];
    try {
      orders = await api<BoardOrder[]>(`/stores/${storeId}/orders/board`);
    } catch {
      return; // sem conexão: tenta no próximo aviso ou na reconexão
    }
    const since = new Date(on).getTime();
    const done = readDone(storeId);
    const due = orders.filter(
      (o) =>
        o.type === 'dine_in' &&
        o.channel === 'counter' &&
        !!o.tableLabel &&
        o.status !== 'completed' &&
        o.status !== 'cancelled' &&
        new Date(o.placedAt).getTime() >= since &&
        !done.includes(o.id),
    );
    if (!due.length) return;
    // marca antes de imprimir: outra aba ou um recarregamento não imprime de novo
    localStorage.setItem(doneKey(storeId), JSON.stringify([...done, ...due.map((o) => o.id)].slice(-300)));
    due.sort((a, b) => a.number - b.number).forEach((o) => void printSlip(o, storeName, printAuto).catch(() => undefined));
  });
  running.set(storeId, next);
  return next;
}
