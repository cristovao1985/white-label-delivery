/**
 * Chamada à I.A.: OpenAI (ChatGPT) ou Claude, conforme a chave que estiver no servidor (com as duas, OpenAI).
 * Sai sempre daqui; a chave nunca vai para o navegador nem para o log.
 */

const TIMEOUT_MS = 30_000;
/** inclui o raciocínio do modelo */
const MAX_TOKENS = 4000;
/** US$ por milhão de tokens: entrada, gravar no cache, ler do cache, saída (preços oficiais em 16/12/2026) */
const PRICES: Record<string, [number, number, number, number]> = {
  'gpt-6-luna': [0.1, 0.125, 0.01, 0.5],
  'claude-haiku-5-5': [0.1, 0.125, 0.01, 0.5],
  'claude-sonnet-5-5': [2, 2.5, 0.1, 10],
};

export class AiError extends Error {}

interface Question {
  /** regras e cardápio: quase não muda e fica no cache da I.A., que custa bem menos */
  fixed: string;
  ask: string;
  schema: object;
}
/** texto da resposta (null = recusou ou cortou) e tokens: entrada, gravados no cache, lidos do cache, saída */
interface Answer {
  text: string | null;
  tokens: [number, number, number, number];
}
interface Provider {
  key: string;
  model: string;
  url: string;
  headers: (key: string) => Record<string, string>;
  body: (model: string, q: Question) => object;
  read: (json: any) => Answer;
}

const PROVIDERS: Provider[] = [
  {
    key: 'OPENAI_API_KEY',
    model: 'gpt-6-luna',
    url: 'https://api.openai.com/v1/responses',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (model, q) => ({
      model,
      store: false, // a conversa do cliente não fica guardada na conta da OpenAI
      max_output_tokens: MAX_TOKENS,
      reasoning: { effort: 'low' },
      text: { format: { type: 'json_schema', name: 'sugestao', strict: true, schema: q.schema } },
      input: [
        { role: 'developer', content: q.fixed },
        { role: 'user', content: q.ask },
      ],
    }),
    read: (j) => {
      const parts = (j?.output ?? []).filter((o: any) => o.type === 'message').flatMap((o: any) => o.content ?? []);
      const ok = j?.status === 'completed' && !parts.some((p: any) => p.type === 'refusal');
      const u = j?.usage;
      const read = u?.input_tokens_details?.cached_tokens ?? 0;
      const write = u?.input_tokens_details?.cache_write_tokens ?? 0;
      return {
        text: ok ? parts.filter((p: any) => p.type === 'output_text').map((p: any) => p.text).join('') : null,
        tokens: [(u?.input_tokens ?? 0) - read - write, write, read, u?.output_tokens ?? 0],
      };
    },
  },
  {
    key: 'ANTHROPIC_API_KEY',
    model: 'claude-haiku-5-5',
    url: 'https://api.anthropic.com/v1/messages',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2026-10-21' }),
    body: (model, q) => ({
      model,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: q.schema } },
      system: [{ type: 'text', text: q.fixed, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: q.ask }],
    }),
    read: (j) => ({
      text: j?.stop_reason === 'end_turn' ? (j.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') : null,
      tokens: [j?.usage?.input_tokens ?? 0, j?.usage?.cache_creation_input_tokens ?? 0, j?.usage?.cache_read_input_tokens ?? 0, j?.usage?.output_tokens ?? 0],
    }),
  },
];

const provider = () => PROVIDERS.find((p) => process.env[p.key]?.trim());
export const aiReady = () => !!provider();

function failure(status: number, error: { code?: string; type?: string; message?: string } | undefined) {
  if (/credit|quota|spend_limit|usage_limit/i.test(`${error?.code} ${error?.type} ${error?.message}`)) return 'A conta da I.A. está sem créditos ou chegou ao limite de gasto.';
  if (status === 401) return 'A chave da I.A. está errada ou foi apagada.';
  if (status === 403) return 'A chave da I.A. não tem permissão.';
  if (status === 429) return 'A I.A. está com muitos pedidos agora. Tente de novo em instantes.';
  return 'A I.A. está com problema agora. Tente de novo mais tarde.';
}

/** Áudio do cliente vira texto só com a chave da OpenAI (a Anthropic não transcreve). US$ por minuto: preço oficial em 19/12/2026. */
const TRANSCRIBE_MODEL = 'gpt-transcribe';
const audioKey = () => process.env.OPENAI_API_KEY?.trim();
export const audioReady = () => !!audioKey();

/** O que o cliente falou. words: nomes do cardápio, para a I.A. acertar a escrita. O áudio não é guardado aqui. */
export async function transcribe(audio: Buffer, ext: string, mime: string, words: string[]): Promise<string> {
  const key = audioKey();
  if (!key) throw new AiError('Para entender áudio, falta a chave da OpenAI no servidor.');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `audio.${ext}`);
  form.append('model', process.env.WHATSAPP_AUDIO_MODEL || TRANSCRIBE_MODEL);
  form.append('languages[]', 'pt');
  for (const w of words) form.append('keywords[]', w);
  let res: Response;
  try {
    res = await fetch(process.env.WHATSAPP_AUDIO_URL || 'https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AiError('Não consegui transcrever o áudio agora.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new AiError(res.status === 400 ? 'A I.A. não conseguiu ler este áudio.' : failure(res.status, json?.error));
  return String(json?.text ?? '').trim();
}

/** Uma pergunta, uma resposta no formato pedido (JSON Schema). */
export async function askAi<T>(q: Question): Promise<{ data: T; costUsd: number | null }> {
  const p = provider();
  if (!p) throw new AiError('A I.A. ainda não foi configurada.');
  const model = process.env.WHATSAPP_AI_MODEL || p.model;
  let res: Response;
  try {
    res = await fetch(process.env.WHATSAPP_AI_URL || p.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...p.headers(process.env[p.key]!.trim()) },
      body: JSON.stringify(p.body(model, q)),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AiError('Não consegui falar com a I.A. agora. Tente de novo.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new AiError(failure(res.status, json?.error));
  // recusa ou resposta cortada também voltam com status 200
  const { text, tokens } = p.read(json);
  if (text === null) throw new AiError('A I.A. não conseguiu responder esta conversa. Responda você.');
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new AiError('A I.A. respondeu fora do formato. Tente de novo.');
  }
  const price = PRICES[model];
  return { data, costUsd: price ? tokens.reduce((sum, n, i) => sum + n * price[i], 0) / 1e6 : null };
}
