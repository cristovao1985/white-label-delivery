import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from './db/database.service';

/** GET /api/health: usado pela hospedagem/orquestrador para saber se a API e o banco respondem. */
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  async check() {
    try {
      await sql`SELECT 1`.execute(this.database.db);
      return { ok: true };
    } catch {
      throw new ServiceUnavailableException({ ok: false, database: 'indisponível' });
    }
  }
}
