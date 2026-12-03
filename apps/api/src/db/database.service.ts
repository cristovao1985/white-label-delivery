import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CamelCasePlugin, Kysely, PostgresDialect, Transaction, sql } from 'kysely';
import { Pool } from 'pg';
import type { DB } from './types';

export type Trx = Transaction<DB>;

export interface TenantContext {
  tenantId: string;
  userId?: string;
  /** lojas que a sessão pode ver (undefined = todas); aplicado pelo banco (política store_scope) */
  storeIds?: string[];
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  readonly db: Kysely<DB>;

  constructor(config: ConfigService) {
    this.db = new Kysely<DB>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: config.getOrThrow<string>('DATABASE_URL') }),
      }),
      plugins: [new CamelCasePlugin()],
    });
  }

  /**
   * Abre uma transação com o tenant definido para o Row Level Security.
   * Toda query em dados de tenant deve passar por aqui.
   */
  withTenant<T>(ctx: TenantContext, fn: (trx: Trx) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(async (trx) => {
      await sql`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true),
                       set_config('app.user_id', ${ctx.userId ?? ''}, true),
                       set_config('app.store_ids', ${ctx.storeIds ? ctx.storeIds.join(',') || '00000000-0000-0000-0000-000000000000' : ''}, true)`.execute(trx);
      return fn(trx);
    });
  }

  /**
   * Proteção: superusuário (ou role com BYPASSRLS) ignora o Row Level Security e um cliente veria dados de outro.
   * A API se recusa a subir assim, a menos que ALLOW_UNSAFE_DB_ROLE=true (só para diagnóstico).
   */
  async onModuleInit() {
    const { rows } = await sql<{ user: string; super: boolean; bypass: boolean }>`
      SELECT current_user AS "user", rolsuper AS "super", rolbypassrls AS "bypass" FROM pg_roles WHERE rolname = current_user`.execute(this.db);
    const r = rows[0];
    if (r && (r.super || r.bypass) && process.env.ALLOW_UNSAFE_DB_ROLE !== 'true') {
      throw new Error(
        `DATABASE_URL usa o usuário "${r.user}", que ignora o isolamento entre clientes (superusuário/BYPASSRLS). ` +
          'Use o usuário app_user (crie com APP_DB_PASSWORD nas migrations) e deixe o postgres só em MIGRATIONS_DATABASE_URL.',
      );
    }
  }

  async onModuleDestroy() {
    await this.db.destroy();
  }
}
