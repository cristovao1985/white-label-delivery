import { useSyncExternalStore } from 'react';
import { api, auth } from './api';

/**
 * O que cada perfil faz no painel. A API confere as mesmas regras (o painel só esconde o que não pode).
 *   Dono: tudo · Gerente: tudo das lojas dele, menos a equipe
 *   Atendente: pedidos e entregas · Balcão: lança pedidos e soma itens, sem receber nem cancelar · Cozinha: vê os pedidos e imprime
 */
export type Role = 'owner' | 'manager' | 'attendant' | 'counter' | 'kitchen';
export type Permission =
  | 'orders.view'
  | 'orders.create'
  | 'orders.manage'
  | 'deliveries'
  | 'couriers.manage'
  | 'menu'
  | 'coupons'
  | 'marketing'
  | 'reports'
  | 'cash'
  | 'cash.manage'
  | 'waiters'
  | 'customers'
  | 'stores'
  | 'branding'
  | 'team'
  | 'billing';

const ALL: Role[] = ['owner', 'manager', 'attendant', 'counter', 'kitchen'];
const STAFF: Role[] = ['owner', 'manager', 'attendant'];
const MANAGERS: Role[] = ['owner', 'manager'];

const RULES: Record<Permission, Role[]> = {
  'orders.view': ALL,
  // lançar e somar itens; receber, dar desconto, despachar e cancelar é orders.manage
  'orders.create': [...STAFF, 'counter'],
  'orders.manage': STAFF,
  deliveries: STAFF,
  'couriers.manage': MANAGERS,
  menu: MANAGERS,
  coupons: MANAGERS,
  marketing: MANAGERS,
  reports: MANAGERS,
  // caixa: atendente abre e lança sangria/reforço; totais, fechamento e consulta com o gerente
  cash: STAFF,
  'cash.manage': MANAGERS,
  waiters: MANAGERS,
  customers: MANAGERS,
  stores: MANAGERS,
  branding: MANAGERS,
  team: ['owner'],
  // mensalidade da plataforma
  billing: ['owner'],
};

/** O que vale para a marca inteira: só quem acessa todas as lojas mexe. */
const WHOLE_BRAND: Permission[] = ['branding'];

/** Sem perfil conhecido (token antigo): trata como dono e deixa a API decidir. */
export const can = (role: string | null, p: Permission, restricted = false) =>
  (!role || RULES[p].includes(role as Role)) && !(restricted && WHOLE_BRAND.includes(p));

// ---- lojas de quem está no painel (Maria cuida só da loja 1)
// null = acessa todas · lista = só essas · undefined = ainda carregando
type Scope = { token: string | null; storeIds: string[] | null | undefined };
let scope: Scope = { token: null, storeIds: undefined };
const scopeListeners = new Set<() => void>();

function loadScope() {
  const token = auth.token;
  if (scope.token === token) return;
  scope = { token, storeIds: token ? undefined : null };
  if (!token) return;
  api<{ storeIds?: string[] }>('/auth/me')
    .then((me) => me.storeIds ?? null)
    .catch(() => null) // na dúvida, deixa a API decidir
    .then((storeIds) => {
      if (scope.token !== token) return;
      scope = { token, storeIds };
      scopeListeners.forEach((l) => l());
    });
}

function subscribeScope(cb: () => void) {
  scopeListeners.add(cb);
  const off = auth.subscribe(() => {
    loadScope();
    cb();
  });
  loadScope();
  return () => {
    scopeListeners.delete(cb);
    off();
  };
}

/** Lojas que o usuário acessa (null = todas; undefined = carregando). */
export function useStoreScope() {
  return useSyncExternalStore(subscribeScope, () => scope.storeIds, () => undefined);
}

/** Telas do painel e a permissão de cada uma (a mais específica primeiro). */
export const PAGE_PERMISSION: [prefix: string, p: Permission][] = [
  ['/painel/pedidos/novo', 'orders.create'],
  ['/painel/pedidos/', 'orders.create'], // editar
  ['/painel/pedidos', 'orders.view'],
  ['/painel/mesas', 'orders.create'],
  ['/painel/historico', 'orders.manage'],
  ['/painel/cozinha', 'orders.view'],
  ['/painel/whatsapp', 'orders.view'],
  ['/painel/oxe-loja', 'orders.view'],
  ['/painel/telas', 'menu'],
  ['/painel/tv', 'menu'],
  ['/painel/comanda-papel', 'orders.manage'],
  ['/painel/cardapio', 'menu'],
  ['/painel/cupons', 'coupons'],
  ['/painel/divulgar', 'marketing'],
  ['/painel/entregadores', 'deliveries'],
  ['/painel/relatorios', 'reports'],
  ['/painel/caixa', 'cash'],
  ['/painel/garcons', 'waiters'],
  ['/painel/clientes', 'customers'],
  ['/painel/lojas', 'stores'],
  ['/painel/marca', 'branding'],
  ['/painel/equipe', 'team'],
  ['/painel/mensalidade', 'billing'],
];

export function pagePermission(pathname: string): Permission | null {
  if (pathname === '/painel') return 'stores';
  return PAGE_PERMISSION.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? null;
}

/** Perfil de quem está no painel (atualiza se trocar de conta em outra aba). */
export function useRole() {
  return useSyncExternalStore(auth.subscribe, () => auth.role, () => null);
}

export function useCan() {
  const role = useRole();
  const restricted = !!useStoreScope();
  return (p: Permission) => can(role, p, restricted);
}

/** Etapas que o perfil move: o balcão só entre Pedido, Fazendo e Pronto, e não despacha entrega (a API confere igual). */
export function useMayMove() {
  const can = useCan();
  const all = can('orders.manage');
  const some = can('orders.create');
  return (o: { status: string; type: string }, to: string) => {
    if (all || !some) return all;
    const open = ['placed', 'preparing', 'dispatch'];
    return open.includes(o.status) && open.includes(to) && !(o.type === 'delivery' && (to === 'dispatch' || o.status === 'dispatch'));
  };
}

export const ROLE_LABEL: Record<Role, string> = { owner: 'Dono', manager: 'Gerente', attendant: 'Atendente', counter: 'Garçom / Balcão', kitchen: 'Cozinha' };
