/**
 * Avisos no canto superior direito do painel: sucesso, erro, atenção e informação.
 * Quem mostra é o <Notifications /> (montado no painel); fora dele os avisos são ignorados.
 */
export type NotifyKind = 'success' | 'error' | 'warning' | 'info';
export type Notice = { id: number; kind: NotifyKind; title: string; message?: string };

const EVENT = 'dwl:notify';
let seq = 0;

export function notify(kind: NotifyKind, title: string, message?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<Notice>(EVENT, { detail: { id: ++seq, kind, title, message } }));
}
notify.success = (title: string, message?: string) => notify('success', title, message);
notify.error = (title: string, message?: string) => notify('error', title, message);
notify.warning = (title: string, message?: string) => notify('warning', title, message);
notify.info = (title: string, message?: string) => notify('info', title, message);

export function onNotify(fn: (n: Notice) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Notice>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
