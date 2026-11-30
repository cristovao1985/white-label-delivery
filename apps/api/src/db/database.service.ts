import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CamelCasePlugin, Kysely, PostgresDialect, Transaction, sql } from 'kysely';
import { Pool } from 'pg';
import type { DB } from './types';

export type Trx = Transaction<DB>;

export interface TenantContext {
  tenantId: string;
  userId?: string;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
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
                       set_config('app.user_id', ${ctx.userId ?? ''}, true)`.execute(trx);
      return fn(trx);
    });
  }

  async onModuleDestroy() {
    await this.db.destroy();
  }
}
