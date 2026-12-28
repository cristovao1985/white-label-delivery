import 'server-only';
import { headers } from 'next/headers';
import { tenantPath } from './catalog-path';

/**
 * Caminho base dos links do catálogo.
 * - Acesso por subdomínio/domínio próprio (o proxy reescreve a URL): ""
 * - No site da plataforma: "/{tenant}" (quem entra pelo link antigo, /c/{tenant}, segue no curto)
 */
export async function catalogBase(tenant: string) {
  const h = await headers();
  return h.get('x-catalog-base') ?? tenantPath(tenant);
}
