import { useSyncExternalStore } from 'react';
import { auth } from './api';

/**
 * O que cada perfil faz no painel. A API confere as mesmas regras (o painel só esconde o que não pode).
 *   Dono: tudo · Gerente: tudo das lojas dele, menos a equipe
 *   Atendente: pedidos e entregas · Cozinha: vê os pedidos e imprime
 */
export type Role = 'owner' | 'manager' | 'attendant' | 'kitchen';
export type Permission =
  | 'orders.view'
  | 'orders.manage'
  | 'deliveries'
  | 'couriers.manage'
  | 'menu'
  | 'coupons'
  | 'marketing'
  | 'reports'
  | 'stores'
  | 'branding'
  | 'team';

const ALL: Role[] = ['owner', 'manager', 'attendant', 'kitchen'];
const STAFF: Role[] = ['owner', 'manager', 'attendant'];
const MANAGERS: Role[] = ['owner', 'manager'];

const RULES: Record<Permission, Role[]> = {
  'orders.view': ALL,
  'orders.manage': STAFF,
  deliveries: STAFF,
  'couriers.manage': MANAGERS,
  menu: MANAGERS,
  coupons: MANAGERS,
  marketing: MANAGERS,
  reports: MANAGERS,
  stores: MANAGERS,
  branding: MANAGERS,
  team: ['owner'],
};

/** Sem perfil conhecido (token antigo): trata como dono e deixa a API decidir. */
export const can = (role: string | null, p: Permission) => !role || RULES[p].includes(role as Role);

/** Telas do painel e a permissão de cada uma (a mais específica primeiro). */
export const PAGE_PERMISSION: [prefix: string, p: Permission][] = [
  ['/painel/pedidos/novo', 'orders.manage'],
  ['/painel/pedidos/', 'orders.manage'], // editar
  ['/painel/pedidos', 'orders.view'],
  ['/painel/cardapio', 'menu'],
  ['/painel/cupons', 'coupons'],
  ['/painel/divulgar', 'marketing'],
  ['/painel/entregadores', 'deliveries'],
  ['/painel/relatorios', 'reports'],
  ['/painel/lojas', 'stores'],
  ['/painel/marca', 'branding'],
  ['/painel/equipe', 'team'],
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
  return (p: Permission) => can(role, p);
}

export const ROLE_LABEL: Record<Role, string> = { owner: 'Dono', manager: 'Gerente', attendant: 'Atendente', kitchen: 'Cozinha' };
