'use client';

import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { SwitchRow } from '@/components/orders/order-list';
import { Alert, Button, Card, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import { useBrand } from '@/lib/brand';
import { printHtml } from '@/lib/print-frame';
import { autoSlipSince, setAutoSlip, slipHtml } from '@/lib/table-slip';

/** Comanda da mesa: como o papel sai, impressão de teste e impressão automática neste computador. */
export function TableSlipSetup() {
  const { branding } = useBrand();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [auto, setAuto] = useState(false);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((l) => {
        const active = l.filter((s) => s.isActive);
        const id = active[0]?.id ?? '';
        setStores(active);
        setStoreId(id);
        setAuto(!!autoSlipSince(id));
      })
      .catch((e) => setError(e.message));
  }, []);

  const store = stores?.find((s) => s.id === storeId);
  const storeName = store?.name ?? '';
  useEffect(() => {
    if (!branding || !storeName) return;
    let alive = true;
    // o exemplo abre o site, e não uma conta: ninguém confunde o papel de teste com o de um cliente
    slipHtml({ brandName: branding.displayName, storeName, url: window.location.origin, number: 0, tableLabel: '12', placedAt: new Date().toISOString() })
      .then((h) => alive && setHtml(h))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [branding, storeName]);

  if (!stores) return error ? <Alert>{error}</Alert> : <p className="text-zinc-600">Carregando…</p>;
  if (!store) return <p className="text-zinc-600">Cadastre uma loja para usar a comanda da mesa.</p>;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex flex-col gap-4">
        {error && <Alert>{error}</Alert>}
        <Card title="Impressão">
          <div className="flex flex-col gap-4">
            {stores.length > 1 && (
              <Select
                value={storeId}
                aria-label="Loja"
                onChange={(e) => {
                  setStoreId(e.target.value);
                  setAuto(!!autoSlipSince(e.target.value));
                }}
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            <SwitchRow
              icon={<Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
              label="Imprimir ao abrir a mesa"
              note="Vale para este computador, com o painel aberto. Ligue só no que tem a impressora, também para as mesas abertas pelo celular do garçom."
              checked={auto}
              onChange={() => {
                setAutoSlip(storeId, !auto);
                setAuto(!auto);
              }}
            />
            <div>
              <Button variant="ghost" disabled={!html} onClick={() => void printHtml(async () => html)}>
                <Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                Imprimir um teste
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Como usar">
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-zinc-800">
            <li>
              O cliente senta: toque na mesa livre, em <strong>Mesas</strong> ou no celular do garçom, e em <strong>Abrir mesa sem itens</strong>.
            </li>
            <li>Entregue a comanda. Pelo QR Code, o cliente vê os itens e o total no celular dele.</li>
            <li>A cada pedido, o garçom lê o QR Code ou toca na mesa, e lança os itens.</li>
            <li>No caixa, leia o código de barras em <strong>Pedidos</strong> ou <strong>Mesas</strong>. Sem leitor, procure pelo número da mesa.</li>
          </ol>
        </Card>
      </div>
      <figure className="mx-auto flex flex-col gap-2">
        <iframe title="Exemplo da comanda da mesa" srcDoc={html} className="pointer-events-none h-[34rem] w-[19rem] rounded-xl bg-white shadow-sm ring-1 ring-zinc-200" />
        <figcaption className="text-center text-sm text-zinc-600">Exemplo em papel de 80 mm</figcaption>
      </figure>
    </div>
  );
}
