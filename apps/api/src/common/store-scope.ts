import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from './auth-user';

/**
 * Usuário da equipe que só cuida de algumas lojas (Maria cuida da loja 1).
 * O que é da marca inteira (identidade visual, cupom que vale em todas as lojas,
 * entregador que atende outras lojas) fica só com quem acessa todas.
 */
export const isStoreRestricted = (user: AuthUser) => !!user.storeIds;

const WORDS = {
  cupom: { name: 'cupom', verb: 'vale em' },
  entregador: { name: 'entregador', verb: 'atende' },
} as const;

/** Lista de lojas vazia/nula = "todas as lojas". */
export function assertOwnStores(user: AuthUser, storeIds: string[] | null | undefined, what: keyof typeof WORDS) {
  if (!user.storeIds) return;
  const w = WORDS[what];
  if (!storeIds?.length) throw new ForbiddenException(`Este ${w.name} ${w.verb} todas as lojas: só quem acessa todas pode alterar`);
  const mine = new Set(user.storeIds);
  if (storeIds.some((id) => !mine.has(id))) throw new ForbiddenException(`Este ${w.name} também ${w.verb} lojas que você não acessa`);
}

/** Na criação, "todas as lojas" de quem é restrito vira "as lojas dele". */
export function defaultOwnStores(user: AuthUser, storeIds: string[] | null | undefined) {
  if (!user.storeIds) return storeIds;
  return storeIds?.length ? storeIds : user.storeIds;
}
