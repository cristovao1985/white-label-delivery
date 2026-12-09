'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Field, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { IntegrationLocked } from './integration-locked';

type QueroConfig = { enabled: boolean } & (
  | { configured: false }
  | {
      configured: true;
      environment: 'stage' | 'production';
      placeId: string;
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
 * Lojas → Integrações: liga a loja ao Quero Delivery. Os pedidos de lá entram no quadro sozinhos
 * e cada mudança de etapa daqui é avisada para a Quero.
 */
export function QueroIntegration({ storeId }: { storeId: string }) {
  const [cfg, setCfg] = useState<QueroConfig | null>(null);
  const [form, setForm] = useState({ environment: 'production' as 'stage' | 'production', placeId: '', token: '', isActive: true, autoAccept: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback((c: QueroConfig) => {
    setCfg(c);
    if (c.configured) setForm({ environment: c.environment, placeId: c.placeId, token: '', isActive: c.isActive, autoAccept: c.autoAccept });
  }, []);

  const load = useCallback(() => api<QueroConfig>(`/stores/${storeId}/integrations/quero`).then(apply, (e) => setError(e.message)), [storeId, apply]);
  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      apply(
        await api<QueroConfig>(`/stores/${storeId}/integrations/quero`, {
          method: 'PUT',
          json: { ...form, token: form.token.trim() || undefined },
          notify: form.isActive ? 'Integração com a Quero ligada' : 'Integração com a Quero desligada',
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
    return <IntegrationLocked title="Quero Delivery" description="Receba os pedidos da Quero direto no quadro de pedidos e avise cada etapa para a Quero, sem digitar nada duas vezes." />;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
      <div>
        <h2 className="text-lg font-semibold">Quero Delivery</h2>
        <p className="mt-1 text-sm text-zinc-600">
          Os pedidos feitos na Quero entram sozinhos no quadro de pedidos (com som e impressão automática, se ligada). Cada etapa que você avança aqui é
          avisada para a Quero: aceito, saiu para entrega (ou pronto para retirada), concluído e cancelado.
        </p>
      </div>

      {cfg.configured && (
        <div className={`rounded-xl p-3 text-sm ${!cfg.isActive ? 'bg-zinc-100 text-zinc-600' : cfg.lastError ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
          {!cfg.isActive ? (
            'Integração desligada: nenhum pedido da Quero está entrando.'
          ) : cfg.lastError ? (
            <>
              <strong>Problema na última consulta</strong> ({when(cfg.lastErrorAt)}): {cfg.lastError}
            </>
          ) : (
            <>Funcionando. Última consulta à Quero: {when(cfg.lastOkAt ?? cfg.lastPollAt)}.</>
          )}
          {cfg.ordersWithError > 0 && (
            <p className="mt-1">
              {cfg.ordersWithError} pedido(s) com falha ao avisar a Quero. Abra o pedido para ver e tentar de novo.
            </p>
          )}
        </div>
      )}

      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="placeId" hint="Identificador da loja na Quero (24 letras e números).">
            <Input value={form.placeId} onChange={(e) => set('placeId', e.target.value.trim())} className="font-mono" autoComplete="off" required maxLength={24} />
          </Field>
          <Field label="Token" hint={cfg.configured ? 'Guardado. Deixe em branco para manter o atual.' : 'Fornecido pela equipe de integração da Quero.'}>
            <Input
              value={form.token}
              onChange={(e) => set('token', e.target.value)}
              className="font-mono"
              type="password"
              autoComplete="off"
              placeholder={cfg.configured ? '••••••••' : ''}
              required={!cfg.configured}
            />
          </Field>
        </div>
        <Field label="Ambiente" hint="Use Homologação só para testes com a equipe da Quero.">
          <Select value={form.environment} onChange={(e) => set('environment', e.target.value as 'stage' | 'production')} className="sm:w-64">
            <option value="production">Produção (pedidos reais)</option>
            <option value="stage">Homologação (testes)</option>
          </Select>
        </Field>
        <Checkbox
          label="Aceitar automaticamente (o pedido já entra em Fazendo e é aceito na Quero)"
          checked={form.autoAccept}
          onChange={(e) => set('autoAccept', e.target.checked)}
        />
        <Checkbox label="Integração ligada" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
        <Alert>{error}</Alert>
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Conferindo com a Quero…' : 'Salvar'}
          </Button>
        </div>
      </form>
    </section>
  );
}
