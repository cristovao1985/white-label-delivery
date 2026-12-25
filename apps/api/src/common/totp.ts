import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Código de 6 dígitos do Google Authenticator e parecidos (RFC 6238: SHA-1, 30 s) e códigos de recuperação. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD = 30;

export function base32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

export const newSecret = () => randomBytes(20);
export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / PERIOD);

export function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(counter).digest();
  return String((h.readUInt32BE(h[h.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Passo em que o código vale (aceita 30 s de diferença no relógio), ou null. Código já usado não vale de novo. */
export function matchCode(secret: Buffer, code: string, lastStep: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const at = currentStep(now);
  return [at - 1, at, at + 1].filter((s) => s > lastStep && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))).pop() ?? null;
}

/** Endereço que vira o QR code lido pelo aplicativo. */
export const otpUrl = (secret: Buffer, issuer: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${PERIOD}`;

/** 8 códigos de uso único, para quem está sem o celular. No banco fica só o resumo. */
export const newRecoveryCodes = () =>
  Array.from({ length: 8 }, () => {
    const c = base32(randomBytes(7)).slice(0, 10);
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
export const recoveryHash = (code: string) =>
  createHash('sha256')
    .update(code.toUpperCase().replace(/[^A-Z2-7]/g, ''))
    .digest('hex');
