import { ForbiddenException } from '@nestjs/common';
import type { Kysely } from 'kysely';
import type { DB } from '../db/types';

/** Apps de delivery contratados à parte: o administrador da plataforma libera cada um, loja por loja. */
export type IntegrationApp = 'ifood' | 'quero' | 'ninetyNine' | 'base87';

const NAMES: Record<IntegrationApp, string> = { ifood: 'iFood', quero: 'Quero Delivery', ninetyNine: '99Food', base87: 'Base87' };

/** A loja pode usar este app? (liberação feita no painel da plataforma) */
export async function integrationEnabled(db: Kysely<DB>, storeId: string, app: IntegrationApp) {
  const row = await db.selectFrom('storeIntegrationAccess').select(app).where('storeId', '=', storeId).executeTakeFirst();
  return row?.[app] === true;
}

/** Barra a configuração e a leitura do cardápio quando a loja não tem o app liberado. */
export async function assertIntegrationEnabled(db: Kysely<DB>, storeId: string, app: IntegrationApp) {
  if (!(await integrationEnabled(db, storeId, app)))
    throw new ForbiddenException(`A integração com ${app === 'ninetyNine' || app === 'base87' ? 'a' : 'o'} ${NAMES[app]} não está liberada para esta loja. Fale com o suporte para contratar.`);
}

// ----------------------------------------------------------------- módulos

/** Recursos liberados pelo administrador da plataforma, loja por loja (na mesma tabela). */
export type StoreModule = 'kds' | 'totem' | 'paperTab' | 'tv';
export const STORE_MODULES: StoreModule[] = ['kds', 'totem', 'paperTab', 'tv'];
const MODULE_NAMES: Record<StoreModule, string> = { kds: 'O monitor da cozinha', totem: 'O totem de autoatendimento', paperTab: 'A comanda de papel', tv: 'A Oxe TV' };

export async function moduleEnabled(db: Kysely<DB>, storeId: string, mod: StoreModule) {
  const row = await db.selectFrom('storeIntegrationAccess').select(mod).where('storeId', '=', storeId).executeTakeFirst();
  return row?.[mod] === true;
}

export async function assertModuleEnabled(db: Kysely<DB>, storeId: string, mod: StoreModule) {
  if (!(await moduleEnabled(db, storeId, mod)))
    throw new ForbiddenException(`${MODULE_NAMES[mod]} não está liberad${mod === 'kds' || mod === 'totem' ? 'o' : 'a'} para esta loja. Fale com o suporte para contratar.`);
}

/** Plataformas de pedidos liberadas em cada loja, para a Oxe Loja mostrar. */
export async function storePlatforms(db: Kysely<DB>, storeIds: string[]) {
  const rows = storeIds.length ? await db.selectFrom('storeIntegrationAccess').select(['storeId', 'ifood', 'quero', 'ninetyNine']).where('storeId', 'in', storeIds).execute() : [];
  const byId = new Map(rows.map((r) => [r.storeId, r]));
  return (storeId: string) => {
    const r = byId.get(storeId);
    return { ifood: r?.ifood ?? false, quero: r?.quero ?? false, ninetyNine: r?.ninetyNine ?? false };
  };
}

/** Módulos liberados em cada loja (lojas sem linha: nada liberado). */
export async function storeModules(db: Kysely<DB>, storeIds: string[]) {
  const rows = storeIds.length ? await db.selectFrom('storeIntegrationAccess').select(['storeId', ...STORE_MODULES]).where('storeId', 'in', storeIds).execute() : [];
  const byId = new Map(rows.map((r) => [r.storeId, r]));
  return (storeId: string) => {
    const r = byId.get(storeId);
    return { kds: r?.kds ?? false, totem: r?.totem ?? false, paperTab: r?.paperTab ?? false, tv: r?.tv ?? false };
  };
}
