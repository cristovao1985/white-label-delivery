'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Alert, Button, Checkbox } from '@/components/ui';
import { api } from '@/lib/api';
import { IntegrationLocked } from './integration-locked';

type NinetyNineConfig = { enabled: boolean; available: boolean; appShopId: string } & (
  | { configured: false }
  | {
      configured: true;
      shopName: string | null;
      isActive: boolean;
      autoAccept: boolean;
      lastEventAt: string | null;
      lastOkAt: string | null;
      lastError: string | null;
      lastErrorAt: string | null;
      ordersWithError: number;
    }
);

const when = (d: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/**
 * Lojas → Integrações: liga a loja à 99Food. Os pedidos de lá chegam sozinhos (a 99 avisa a nossa
 * plataforma) e cada etapa daqui é avisada à 99 (aceito, pronto, entregue ou retirado, cancelado).
 */
export function NinetyNineIntegration({ storeId }: { storeId: string }) {
  const [cfg, setCfg] = useState<NinetyNineConfig | null>(null);
  const [form, setForm] = useState({ isActive: true, autoAccept: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const apply = useCallback((c: NinetyNineConfig) => {
    setCfg(c);
    if (c.configured) setForm({ isActive: c.isActive, autoAccept: c.autoAccept });
  }, []);

  const load = useCallback(() => api<NinetyNineConfig>(`/stores/${storeId}/integrations/99food`).then(apply, (e) => setError(e.message)), [storeId, apply]);
  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      apply(
        await api<NinetyNineConfig>(`/stores/${storeId}/integrations/99food`, {
          method: 'PUT',
          json: form,
          notify: form.isActive ? 'Integração com a 99Food ligada' : 'Integração com a 99Food desligada',
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!cfg) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  if (!cfg.enabled)
    return <IntegrationLocked title="99Food" description="Receba os pedidos da 99Food direto no quadro de pedidos e avise cada etapa à 99, sem digitar nada duas vezes." />;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
      <div>
        <h2 className="text-lg font-semibold">99Food</h2>
        <p className="mt-1 text-sm text-zinc-600">
          Os pedidos da 99Food entram sozinhos no quadro de pedidos. Cada etapa que você avança aqui é avisada à 99: aceito, pronto, entregue (ou retirado) e
          cancelado. A 99 cancela sozinha o pedido que não é aceito em 5 minutos.
        </p>
      </div>

      {!cfg.available ? (
        <p className="rounded-xl bg-zinc-100 p-3 text-sm text-zinc-600">A integração com a 99Food ainda não está disponível nesta plataforma.</p>
      ) : (
        <>
          {cfg.configured && (
            <div className={`rounded-xl p-3 text-sm ${!cfg.isActive ? 'bg-zinc-100 text-zinc-600' : cfg.lastError ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
              {!cfg.isActive ? (
                'Integração desligada: nenhum pedido da 99Food está entrando.'
              ) : cfg.lastError ? (
                <>
                  <strong>Problema no último aviso da 99</strong> ({when(cfg.lastErrorAt)}): {cfg.lastError}
                </>
              ) : (
                <>
                  Funcionando{cfg.shopName ? ` com a loja “${cfg.shopName}”` : ''}. Último aviso da 99: {when(cfg.lastEventAt)}.
                </>
              )}
              {cfg.ordersWithError > 0 && <p className="mt-1">{cfg.ordersWithError} pedido(s) com falha ao avisar a 99. Abra o pedido para ver e tentar de novo.</p>}
            </div>
          )}

          <div className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-700">
            <p>
              <strong>Código da loja para a 99Food.</strong> A 99 liga a sua loja de lá ao nosso aplicativo com este código. Passe para o seu contato na 99 (ou
              use o link de autorização que o nosso suporte enviar) e depois toque em Salvar.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-white px-2 py-1.5 font-mono text-xs ring-1 ring-zinc-200">{cfg.appShopId}</code>
              <Button
                type="button"
                variant="ghost"
                className="py-1 text-xs"
                onClick={() =>
                  navigator.clipboard.writeText(cfg.appShopId).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  })
                }
              >
                {copied ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
                {copied ? 'Copiado!' : 'Copiar'}
              </Button>
            </div>
          </div>

          <form onSubmit={save} className="flex flex-col gap-4">
            <Checkbox
              label="Aceitar automaticamente (o pedido já entra em Fazendo e é aceito na 99)"
              checked={form.autoAccept}
              onChange={(e) => set('autoAccept', e.target.checked)}
            />
            <Checkbox label="Integração ligada" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
            <Alert>{error}</Alert>
            <div>
              <Button type="submit" disabled={busy}>
                {busy ? 'Conferindo com a 99Food…' : 'Salvar'}
              </Button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
