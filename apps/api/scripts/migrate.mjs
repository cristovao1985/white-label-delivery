// Executa os arquivos .sql de /db/migrations em ordem, uma única vez cada.
// .env é só para desenvolvimento; no container as variáveis vêm do ambiente
try {
  await import('dotenv/config');
} catch {
  /* dotenv não instalado (imagem de produção) */
}
import { readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import pg from 'pg';
const { Client } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const url = process.env.MIGRATIONS_DATABASE_URL;
  if (!url) throw new Error('MIGRATIONS_DATABASE_URL não definida');
  const dir = join(__dirname, '../../../db/migrations');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name));
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      process.stdout.write(`-> ${file} ... `);
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join(dir, file), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log('ok');
      } catch (err) {
        await client.query('ROLLBACK');
        console.log('ERRO');
        throw err;
      }
    }
    console.log('Migrations em dia.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
