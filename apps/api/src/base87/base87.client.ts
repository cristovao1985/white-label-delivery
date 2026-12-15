/** Chamadas da Oxe para a Base87. Saem sempre do servidor; o token nunca vai para o navegador nem para o log. */

const BASE = (process.env.BASE87_URL ?? 'https://base87.com.br').replace(/\/$/, '');
/** Identifica a Oxe na Base87: não mudar (a reconexão compara este texto). */
const SYSTEM = 'Oxe! Delivery';
const TIMEOUT_MS = 15_000;

export class Base87Error extends Error {
  constructor(
    message: string,
    /** 0 = não deu para falar com a Base87 */
    public status: number,
  ) {
    super(message);
  }
}

const FALLBACK: Record<number, string> = {
  401: 'Token errado ou removido. Gere um token novo na Base87 e cole aqui.',
  403: 'Esta loja não está liberada na Base87.',
  409: 'Este token já é de outra loja. Gere na Base87 um token próprio para esta loja.',
  424: 'Falta uma configuração na Base87. Fale com o suporte da Base87.',
};

async function call<T>(method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/externo${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Base87Error('Não conseguimos falar com a Base87 agora. Tente de novo em alguns minutos.', 0);
  }
  const json = (await res.json().catch(() => null)) as (T & { ok?: unknown; message?: unknown }) | null;
  if (res.ok && json?.ok === true) return json;
  const said = typeof json?.message === 'string' ? json.message.slice(0, 300) : '';
  throw new Base87Error((!res.ok && said) || FALLBACK[res.status] || 'A Base87 está com problema agora. Tente de novo mais tarde.', res.status);
}

export const connect = (token: string, store: { id: string; name: string }, api: { url: string; key: string }) =>
  call<{ conexaoId?: string; empresa?: string }>('POST', '/conectar', token, {
    sistema: SYSTEM,
    loja: { id: store.id, nome: store.name.slice(0, 120) },
    api: { url: api.url, chave: api.key },
  });

export const status = (token: string) =>
  call<{ conexaoId?: string; empresa?: string; conectada: boolean; loja: { id: string; nome: string } | null }>('GET', '/conexao', token);
