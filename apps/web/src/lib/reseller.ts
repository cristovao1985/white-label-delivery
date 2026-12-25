'use client';

import { createContext, useContext } from 'react';
import { createPlatformApi, platformApi } from './platform';

/** Sessão e chamadas do painel do revendedor (separadas da plataforma e do lojista). */
export const { api: resellerApi, session: resellerAuth } = createPlatformApi('dwl.reseller.token', '/revenda/entrar', '/reseller/auth/login');

export interface Reseller {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  document: string | null;
  notes: string | null;
  /** null: vale o padrão */
  minPriceCents: number | null;
  commissionBps: number | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PlatformSettings {
  directPriceCents: number;
  resellerMinPriceCents: number;
  resellerCommissionBps: number;
}

export interface Terms {
  minPriceCents: number;
  commissionBps: number;
}

/** Valores combinados com o revendedor (os dele ou os padrões). */
export const termsOf = (r: Reseller, s: PlatformSettings): Terms => ({ minPriceCents: r.minPriceCents ?? s.resellerMinPriceCents, commissionBps: r.commissionBps ?? s.resellerCommissionBps });

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const percent = (bps: number) => `${(bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
export const toInput = (n: number | null | undefined) => (n == null ? '' : (n / 100).toLocaleString('pt-BR', { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: false }));

/** Parte da plataforma por loja: o mínimo mais a comissão sobre o que passar dele (mesma conta da API: resellers.service.ts). */
export const platformPart = (price: number, t: Terms) => Math.min(price, t.minPriceCents + Math.round((Math.max(0, price - t.minPriceCents) * t.commissionBps) / 10_000));

/** Quem está vendo a lista de clientes: a plataforma (todos) ou um revendedor (só os dele). */
export type ClientsScope =
  | { kind: 'platform'; api: typeof platformApi; base: '/platform'; resellers: Reseller[]; settings: PlatformSettings | null }
  | { kind: 'reseller'; api: typeof platformApi; base: '/reseller'; terms: Terms };

const Clients = createContext<ClientsScope>({ kind: 'platform', api: platformApi, base: '/platform', resellers: [], settings: null });
export const ClientsProvider = Clients.Provider;
export const useClients = () => useContext(Clients);
