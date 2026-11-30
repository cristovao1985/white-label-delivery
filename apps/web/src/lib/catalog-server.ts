import 'server-only';
import { headers } from 'next/headers';

/**
 * Caminho base dos links do catálogo.
 * - Acesso por subdomínio/domínio próprio (o proxy reescreve a URL): ""
 * - Acesso direto em /c/{tenant} (desenvolvimento, painel): "/c/{tenant}"
 */
export async function catalogBase(tenant: string) {
  const h = await headers();
  return h.get('x-catalog-base') ?? `/c/${tenant}`;
}
