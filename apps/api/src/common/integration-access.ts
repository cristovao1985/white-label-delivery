import { ForbiddenException } from '@nestjs/common';
import type { Kysely } from 'kysely';
import type { DB } from '../db/types';

/** Apps de delivery contratados à parte: o administrador da plataforma libera cada um, loja por loja. */
export type IntegrationApp = 'ifood' | 'quero' | 'ninetyNine';

const NAMES: Record<IntegrationApp, string> = { ifood: 'iFood', quero: 'Quero Delivery', ninetyNine: '99Food' };

/** A loja pode usar este app? (liberação feita no painel da plataforma) */
export async function integrationEnabled(db: Kysely<DB>, storeId: string, app: IntegrationApp) {
  const row = await db.selectFrom('storeIntegrationAccess').select(app).where('storeId', '=', storeId).executeTakeFirst();
  return row?.[app] === true;
}

/** Barra a configuração e a leitura do cardápio quando a loja não tem o app liberado. */
export async function assertIntegrationEnabled(db: Kysely<DB>, storeId: string, app: IntegrationApp) {
  if (!(await integrationEnabled(db, storeId, app)))
    throw new ForbiddenException(`A integração com ${app === 'ninetyNine' ? 'a' : 'o'} ${NAMES[app]} não está liberada para esta loja. Fale com o suporte para contratar.`);
}
