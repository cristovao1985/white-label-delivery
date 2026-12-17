import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../db/database.service';

const EVERY_MS = 15_000;

/** Reabre sozinha a loja que pausou os pedidos por um tempo. */
@Injectable()
export class ResumeStoresService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('RetomarPedidos');
  private timer?: NodeJS.Timeout;

  constructor(private readonly database: DatabaseService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    void this.run();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async run() {
    try {
      await sql`SELECT resume_paused_stores()`.execute(this.database.db);
    } catch (e) {
      this.logger.warn((e as Error).message);
    }
  }
}
