import type { ExpressionBuilder } from 'kysely';
import type { DB } from '../db/types';

/** Domínio da plataforma (oxedelivery.com): ROOT_DOMAIN ou, sem ela, o do endereço do site. */
export function rootDomain(): string {
  const set = (process.env.ROOT_DOMAIN ?? '').trim().toLowerCase();
  if (set) return set;
  const app = (process.env.APP_URL || process.env.WEB_ORIGIN?.split(',')[0] || '').trim();
  try {
    const host = new URL(app).hostname.toLowerCase().replace(/^(www|app)\./, '');
    return /^[\d.]+$/.test(host) ? '' : host;
  } catch {
    return '';
  }
}

/**
 * Acha o cliente pela chave que vem no endereço: o slug, o domínio próprio inteiro ou o nome de um
 * subdomínio curto da plataforma (o site manda só "divinosabor" quando abrem divinosabor.oxedelivery.com).
 */
export function byTenantKey(key: string) {
  const k = key.toLowerCase();
  const root = rootDomain();
  return (eb: ExpressionBuilder<DB, 'tenants'>) =>
    eb.or([eb('slug', '=', k), eb('customDomain', '=', k), ...(root ? [eb('customDomain', '=', `${k}.${root}`)] : [])]);
}
