'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { IntegrationLocked } from './integration-locked';

type IfoodConfig = { enabled: boolean } & (
  | { available: boolean; configured: false }
  | {
      available: boolean;
      configured: true;
      merchantId: string;
      merchantName: string | null;
      isActive: boolean;
      autoAccept: boolean;
      lastPollAt: string | null;
      lastOkAt: string | null;
      lastError: string | null;
      lastErrorAt: string | null;
      ordersWithError: number;
    }
);

const when = (d: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/**
 * Lojas → Integrações: liga a loja ao iFood. Os pedidos de lá entram no quadro sozinhos e cada
 * etapa daqui é avisada ao iFood (aceito e em preparo, saiu ou pronto, cancelado).
 */
export function IfoodIntegration({ storeId }: { storeId: string }) {
  const [cfg, setCfg] = useState<IfoodConfig | null>(null);
  const [form, setForm] = useState({ merchantId: '', isActive: true, autoAccept: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback((c: IfoodConfig) => {
    setCfg(c);
    if (c.configured) setForm({ merchantId: c.merchantId, isActive: c.isActive, autoAccept: c.autoAccept });
  }, []);

  const load = useCallback(() => api<IfoodConfig>(`/stores/${storeId}/integrations/ifood`).then(apply, (e) => setError(e.message)), [storeId, apply]);
  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      apply(
        await api<IfoodConfig>(`/stores/${storeId}/integrations/ifood`, {
          method: 'PUT',
          json: form,
          notify: form.isActive ? 'Integração com o iFood ligada' : 'Integração com o iFood desligada',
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
    return <IntegrationLocked title="iFood" description="Receba os pedidos do iFood direto no quadro de pedidos e avise cada etapa ao iFood, sem digitar nada duas vezes." />;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
      <div>
        <h2 className="text-lg font-semibold">iFood</h2>
        <p className="mt-1 text-sm text-zinc-600">
          Os pedidos do iFood entram sozinhos no quadro de pedidos. Cada etapa que você avança aqui é avisada ao iFood: aceito e em preparo, saiu para
          entrega (ou pronto para retirada) e cancelado. O iFood cancela sozinho o pedido que não é aceito em poucos minutos.
        </p>
      </div>

      {!cfg.available ? (
        <p className="rounded-xl bg-zinc-100 p-3 text-sm text-zinc-600">A integração com o iFood ainda não está disponível nesta plataforma.</p>
      ) : (
        <>
          {cfg.configured && (
            <div className={`rounded-xl p-3 text-sm ${!cfg.isActive ? 'bg-zinc-100 text-zinc-600' : cfg.lastError ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
              {!cfg.isActive ? (
                'Integração desligada: nenhum pedido do iFood está entrando.'
              ) : cfg.lastError ? (
                <>
                  <strong>Problema na última consulta</strong> ({when(cfg.lastErrorAt)}): {cfg.lastError}
                </>
              ) : (
                <>
                  Funcionando{cfg.merchantName ? ` com a loja “${cfg.merchantName}”` : ''}. Última consulta ao iFood: {when(cfg.lastOkAt ?? cfg.lastPollAt)}.
                </>
              )}
              {cfg.ordersWithError > 0 && <p className="mt-1">{cfg.ordersWithError} pedido(s) com falha ao avisar o iFood. Abra o pedido para ver e tentar de novo.</p>}
            </div>
          )}

          <form onSubmit={save} className="flex flex-col gap-4">
            <Field
              label="ID da loja no iFood"
              hint="No Portal do Parceiro do iFood, em Perfil da loja (o código longo, com traços). A loja precisa ter autorizado o nosso aplicativo."
            >
              <Input
                value={form.merchantId}
                onChange={(e) => set('merchantId', e.target.value.trim())}
                className="font-mono sm:w-[26rem]"
                autoComplete="off"
                required
                maxLength={36}
                placeholder="00000000-0000-0000-0000-000000000000"
              />
            </Field>
            <Checkbox
              label="Aceitar automaticamente (o pedido já entra em Fazendo e é aceito no iFood)"
              checked={form.autoAccept}
              onChange={(e) => set('autoAccept', e.target.checked)}
            />
            <Checkbox label="Integração ligada" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
            <Alert>{error}</Alert>
            <div>
              <Button type="submit" disabled={busy}>
                {busy ? 'Conferindo com o iFood…' : 'Salvar'}
              </Button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
