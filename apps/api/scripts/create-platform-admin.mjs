// Cria (ou reativa e troca a senha de) um administrador da plataforma.
// Uso: pnpm --filter api platform:admin -- --email voce@empresa.com --name "Seu Nome"
// Perdeu o celular do autenticador e os códigos de recuperação? Acrescente --reset-2fa: o login volta a pedir só a senha.
// A senha vem de PLATFORM_ADMIN_PASSWORD; sem ela, uma senha forte é gerada e mostrada uma única vez.
// .env é só para desenvolvimento; no container as variáveis vêm do ambiente
try {
  await import('dotenv/config');
} catch {
  /* dotenv não instalado (imagem de produção) */
}
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/\s*--/)
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.split(' ');
      return [k, v.join(' ').replace(/^"|"$/g, '')];
    }),
);
const email = args.email?.trim().toLowerCase();
const name = args.name?.trim() || 'Administrador';
if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
  console.error('Informe --email voce@empresa.com (e opcionalmente --name "Seu Nome")');
  process.exit(1);
}

const generated = !process.env.PLATFORM_ADMIN_PASSWORD;
const password = process.env.PLATFORM_ADMIN_PASSWORD || randomBytes(12).toString('base64url');
if (password.length < 10) {
  console.error('A senha precisa ter pelo menos 10 caracteres');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.MIGRATIONS_DATABASE_URL ?? process.env.DATABASE_URL });
await client.connect();
try {
  const hash = await bcrypt.hash(password, 10);
  await client.query(
    `INSERT INTO platform_admins (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, is_active = true`,
    [email, name, hash],
  );
  if ('reset-2fa' in args) {
    await client.query('DELETE FROM platform_admin_otp WHERE admin_id = (SELECT id FROM platform_admins WHERE email = $1)', [email]);
    console.log('Aplicativo autenticador desvinculado.');
  }
  console.log(`Administrador pronto: ${email}`);
  if (generated) console.log(`Senha gerada (guarde agora, ela não será mostrada de novo): ${password}`);
} finally {
  await client.end();
}
