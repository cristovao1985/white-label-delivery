import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Guarda no banco um segredo que precisamos ler de volta (token de outro sistema): AES-256-GCM.
 * A chave sai de SECRETS_KEY ou, sem ela, do JWT_SECRET (derivada, nunca a mesma que assina os logins).
 * Trocar essa variável torna ilegível o que já foi guardado: é só colar o token de novo.
 */
function key() {
  const secret = process.env.SECRETS_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('Defina SECRETS_KEY ou JWT_SECRET');
  return Buffer.from(hkdfSync('sha256', secret, '', 'oxe:secret-box:v1', 32));
}

/** `context` amarra o segredo ao dono dele (ex.: a loja): copiado para outra linha, não abre. */
export function seal(text: string, context: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}

/** Devolve null se não der para abrir (chave trocada ou valor alterado). */
export function unseal(sealed: string, context: string): string | null {
  const [v, iv, tag, data] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'), { authTagLength: 16 })
      .setAAD(Buffer.from(context))
      .setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
