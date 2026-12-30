import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface CalebeTransaction {
  id: string;
  reference: string;
  amount: number;
  method: string;
  status: string;
  livemode: boolean;
  paid_with?: string | null;
  paid_on?: string | null;
  document_url?: string | null;
  created_at: string;
  updated_at: string;
}
export interface CalebeCheckout {
  id: string;
  status: 'open' | 'processing' | 'completed' | 'failed' | 'expired';
  checkout_url: string;
  livemode: boolean;
  due_date: string;
}

/** Tolerância do horário da assinatura do aviso, para um aviso capturado não ser reenviado depois. */
const SIGNATURE_TOLERANCE_S = 300;

/**
 * API do Calebe Pay (Pix, boleto). A chave decide o modo: cp_test_ não movimenta dinheiro.
 * Documentação: https://api.calebepay.com.br/docs/
 */
@Injectable()
export class CalebePayClient {
  private readonly logger = new Logger('CalebePay');
  private readonly key: string;
  private readonly secret: string;
  private readonly base: string;

  constructor(config: ConfigService) {
    this.key = config.get<string>('CALEBEPAY_API_KEY')?.trim() ?? '';
    this.secret = config.get<string>('CALEBEPAY_WEBHOOK_SECRET')?.trim() ?? '';
    this.base = (config.get<string>('CALEBEPAY_API_URL')?.trim() || 'https://api.calebepay.com.br').replace(/\/$/, '');
  }

  get configured() {
    return !!this.key;
  }
  get livemode() {
    return this.configured && !this.key.startsWith('cp_test_');
  }
  get webhookReady() {
    return !!this.secret;
  }

  createCheckout(body: Record<string, unknown>, idempotencyKey: string) {
    return this.request<CalebeCheckout>('POST', '/v1/checkouts', body, idempotencyKey);
  }

  checkout(id: string) {
    return this.request<CalebeCheckout>('GET', `/v1/checkouts/${encodeURIComponent(id)}`);
  }

  /** Todas as cobranças de uma fatura: um link pode gerar mais de uma (o Pix venceu e a pessoa escolheu de novo). */
  async transactions(reference: string) {
    const list = await this.request<CalebeTransaction[]>('GET', `/v1/transactions?limit=100&reference=${encodeURIComponent(reference)}`);
    return list.filter((t) => t.reference === reference);
  }

  /** Confere a assinatura do aviso sobre o corpo cru: "Calebe-Signature: t=...,v1=...". */
  validSignature(raw: Buffer | undefined, header: string | undefined) {
    if (!this.secret || !raw || !header) return false;
    const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=', 2) as [string, string]));
    const t = Number(parts.t);
    if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > SIGNATURE_TOLERANCE_S) return false;
    const expected = createHmac('sha256', this.secret).update(`${parts.t}.`).update(raw).digest();
    const got = Buffer.from(parts.v1 ?? '', 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  private async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    if (!this.configured) throw new ServiceUnavailableException('O pagamento online ainda não está ligado. Fale com a nossa equipe.');
    let res: Response;
    let json: { data?: T; error?: { code?: string; message?: string; request_id?: string } } | null;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers: { 'X-API-Key': this.key, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      json = await res.json().catch(() => null);
    } catch (e) {
      this.logger.warn(`${method} ${path.split('?')[0]}: ${(e as Error).message}`);
      throw new BadGatewayException('O serviço de pagamento não respondeu. Tente de novo em instantes.');
    }
    if (!res.ok || json?.data === undefined) {
      const err = json?.error;
      // sem o corpo enviado: tem dados do pagador
      this.logger.warn(`${method} ${path.split('?')[0]}: ${res.status} ${err?.code ?? ''} ${err?.message ?? ''} (${err?.request_id ?? 'sem id'})`);
      throw new BadGatewayException(res.status === 422 && err?.message ? `O serviço de pagamento recusou: ${err.message}` : 'O serviço de pagamento recusou a cobrança. Fale com a nossa equipe.');
    }
    return json.data;
  }
}
