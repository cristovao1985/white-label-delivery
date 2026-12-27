import { PUBLIC_API_URL } from './catalog';

/** Quem trabalha na loja ou na plataforma não é visita. */
const STAFF_KEYS = ['dwl.token', 'dwl.platform.token', 'dwl.reseller.token'];
const sending = new Set<string>();

/**
 * Conta a visita de hoje deste aparelho: uma por dia em cada página ("vitrine" ou o cardápio de uma loja).
 * O navegador guarda só a data da última contagem; nada que identifique o visitante é enviado.
 */
function send(page: string, path: string) {
  const key = `dwl.visita.${page}`;
  const d = new Date();
  const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  if (sending.has(key)) return;
  try {
    if (STAFF_KEYS.some((k) => localStorage.getItem(k)) || localStorage.getItem(key) === today) return;
  } catch {
    return; // navegador sem armazenamento: contaria de novo a cada recarga
  }
  sending.add(key);
  fetch(`${PUBLIC_API_URL}/public/${path}`, { method: 'POST', keepalive: true })
    .then((r) => {
      if (r.ok) localStorage.setItem(key, today);
    })
    .catch(() => undefined) // sem internet ou bloqueado: a visita só não é contada
    .finally(() => sending.delete(key));
}

/** Para usar num useEffect. Aba aberta em segundo plano só conta quando a pessoa olhar para ela. */
export function countVisit(page: string, path: string) {
  if (document.visibilityState === 'visible') {
    send(page, path);
    return;
  }
  const onShow = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', onShow);
    send(page, path);
  };
  document.addEventListener('visibilitychange', onShow);
  return () => document.removeEventListener('visibilitychange', onShow);
}

export const countStoreVisit = (tenantKey: string, storeSlug: string) =>
  countVisit(`${tenantKey}/${storeSlug}`, `catalog/${encodeURIComponent(tenantKey)}/stores/${encodeURIComponent(storeSlug)}/visits`);

export const countMarketplaceVisit = () => countVisit('vitrine', 'marketplace/visits');

/** "15" ou "0,4" pedidos a cada 100 visitas (null: ainda sem visitas). Abaixo de 10, com uma casa: 3 pedidos em 800 visitas não é zero. */
export function ordersPer100(orders: number, visits: number) {
  if (!visits) return null;
  const n = (orders / visits) * 100;
  return n.toLocaleString('pt-BR', { maximumFractionDigits: n < 10 ? 1 : 0 });
}
