'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { IntegrationLocked } from './integration-locked';

interface Base87Config {
  enabled: boolean;
  hasToken: boolean;
  connected: boolean;
  company: string | null;
  connectedAt: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
}

const when = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Lojas → Integrações: liga a loja ao atendente de IA da Base87, que monta pedidos pelo WhatsApp. */
export function Base87Integration({ storeId }: { storeId: string }) {
  const [cfg, setCfg] = useState<Base87Config | null>(null);
  const [token, setToken] = useState('');
  /** conectada: o campo do token só aparece para trocar */
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `/stores/${storeId}/integrations/base87`;

  const load = useCallback(() => api<Base87Config>(path).then(setCfg, (e) => setError(e.message)), [path]);
  useEffect(() => {
    load();
  }, [load]);

  async function run(sub: string, options: Parameters<typeof api>[1]) {
    setBusy(true);
    setError('');
    try {
      setCfg(await api<Base87Config>(path + sub, options));
      setToken('');
      setChanging(false);
    } catch (e) {
      setError((e as Error).message);
      // "não liberada" guarda o token: atualiza a situação
      if (options?.method === 'POST') await load();
    } finally {
      setBusy(false);
    }
  }

  const connect = () => run('', { method: 'POST', json: token.trim() ? { token: token.trim() } : {}, notify: 'Loja conectada à Base87' });

  if (!cfg) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;
  if (!cfg.enabled)
    return <IntegrationLocked title="Base87" description="Atendente de IA no WhatsApp: mostra o cardápio, monta o pedido com o cliente e lança direto no quadro de pedidos." />;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
      <div>
        <h2 className="text-lg font-semibold">Base87 · atendente de IA no WhatsApp</h2>
        <p className="mt-1 text-sm text-zinc-600">
          O atendente consulta o cardápio, os preços e os bairros desta loja, monta o pedido com o cliente e lança no quadro de pedidos como WhatsApp · Base87. Cancelamento pedido pelo cliente
          aparece no pedido, e quem decide é a loja.
        </p>
      </div>

      {cfg.hasToken && (
        <div className={`rounded-xl p-3 text-sm ${cfg.lastError || !cfg.connected ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
          <p>
            <strong>{cfg.connected ? 'Conectada' : 'Ainda não conectada'}</strong>
            {cfg.company && <> à empresa {cfg.company}</>}
            {cfg.connected && cfg.connectedAt && <> desde {when(cfg.connectedAt)}</>}.
          </p>
          {cfg.lastError ? (
            <p className="mt-1">{cfg.lastError}</p>
          ) : (
            cfg.connected && <p className="mt-1">{cfg.lastUsedAt ? `Último acesso da Base87: ${when(cfg.lastUsedAt)}.` : 'A Base87 ainda não acessou a loja.'}</p>
          )}
        </div>
      )}

      {(!cfg.connected || changing) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            connect();
          }}
          className="flex flex-col gap-4"
        >
          <Field
            label="Token da Base87"
            hint={
              cfg.hasToken && !changing
                ? 'O token já está guardado. Deixe em branco para tentar de novo com ele.'
                : 'Gerado na Base87, em Clientes, no ícone de tomada. Cada loja usa um token próprio.'
            }
          >
            <Input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="font-mono"
              type="password"
              autoComplete="off"
              placeholder={cfg.hasToken && !changing ? '••••••••' : 'b87c_…'}
              required={!cfg.hasToken || changing}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? 'Falando com a Base87…' : 'Conectar'}
            </Button>
            {changing && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setChanging(false)}>
                Voltar
              </Button>
            )}
          </div>
        </form>
      )}

      <Alert>{error}</Alert>

      {cfg.hasToken && !changing && (
        <div className="flex flex-wrap gap-2">
          {cfg.connected && (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => run('/check', { method: 'POST' })}>
                Conferir conexão
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setChanging(true)}>
                Trocar token
              </Button>
            </>
          )}
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (confirm('Desconectar a Base87 desta loja? O atendente de IA para de lançar pedidos na hora. Para cancelar o token, remova também a conexão no painel da Base87.'))
                run('', { method: 'DELETE', notify: 'Loja desconectada da Base87' });
            }}
          >
            Desconectar
          </Button>
        </div>
      )}
    </section>
  );
}
