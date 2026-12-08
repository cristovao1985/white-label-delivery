'use client';

import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Modal, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import { courierJoinUrl, vehicleText, type CourierVehicle } from '@/lib/courier-app';
import type { Courier } from '@/lib/deliveries';
import { formatPhone } from '@/lib/orders';
import { CourierModal } from './courier-modal';

interface Overview {
  code: string;
  requests: { id: string; name: string; phone: string; createdAt: string; suggestedCourierId: string | null; vehicle: CourierVehicle | null }[];
  access: { linkId: string; courierId: string | null; status: 'active' | 'revoked'; accountName: string; vehicle: CourierVehicle | null }[];
}

const shortDate = (d: string) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** "5587999990000" -> "(87) 99999-0000" */
const phoneBR = (p: string) => formatPhone(p.replace(/^55(?=\d{10,11}$)/, ''));

/**
 * App do entregador, lado da loja: código fixo (QR) para o motoboy entrar, pedidos de acesso
 * para aprovar e quem já usa o app (encerrar acesso e trocar PIN).
 */
export function CourierAppView({ stores }: { stores: StoreSummary[] }) {
  const [data, setData] = useState<Overview | null>(null);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState<{ name: string; phone: string; vehicle?: CourierVehicle['type']; vehiclePlate?: string | null } | null>(null);
  const [pinCode, setPinCode] = useState<{ name: string; code: string; minutes: number } | null>(null);

  const load = useCallback(() => {
    Promise.all([api<Overview>('/couriers/app'), api<Courier[]>('/couriers')])
      .then(([o, c]) => {
        setData(o);
        setCouriers(c);
        // sugestão pelo WhatsApp já vem escolhida
        setChosen((cur) => ({ ...Object.fromEntries(o.requests.map((r) => [r.id, r.suggestedCourierId ?? ''])), ...cur }));
        QRCode.toDataURL(courierJoinUrl(o.code), { errorCorrectionLevel: 'M', margin: 1, width: 360 }).then(setQr);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;

  const linked = new Set(data.access.map((a) => a.courierId));
  const free = couriers.filter((c) => !linked.has(c.id));
  const courierName = (id: string | null) => couriers.find((c) => c.id === id)?.name ?? 'Cadastro removido';

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function printQr() {
    const w = window.open('', '_blank', 'width=420,height=640');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>App do entregador</title>
      <style>@page{size:portrait;margin:12mm}body{font:16px system-ui,sans-serif;text-align:center;padding:24px}img{width:70mm;height:70mm;image-rendering:pixelated}
      .code{font:700 34px ui-monospace,Consolas,monospace;letter-spacing:.3em;margin:8px 0}</style></head><body>
      <h2>Entregador: acompanhe suas entregas</h2><img src="${qr}" alt=""><div class="code">${data!.code}</div>
      <p>Aponte a câmera do celular para o QR<br>ou digite o código no app do entregador.</p>
      <script>window.onload=()=>{window.print();setTimeout(()=>window.close(),300)}</script></body></html>`);
    w.document.close();
  }

  return (
    <div className="flex flex-col gap-5">
      <Alert>{error}</Alert>

      <section className="flex flex-col gap-4 rounded-2xl bg-white p-4 ring-1 ring-zinc-200 sm:flex-row sm:items-center">
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="QR do app do entregador" className="mx-auto h-40 w-40 shrink-0 sm:mx-0" style={{ imageRendering: 'pixelated' }} />
        )}
        <div className="flex flex-1 flex-col gap-2">
          <h2 className="font-semibold">Código da loja no app do entregador</h2>
          <p className="font-mono text-3xl font-bold tracking-[0.3em]">{data.code}</p>
          <p className="text-sm text-zinc-600">
            O entregador aponta a câmera para o QR (ou digita o código) e pede acesso. Você aprova aqui e ele passa a ver as entregas e quanto tem a receber,
            pela mesma conta do Acerto. O código não vence.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={printQr}>
              Imprimir QR
            </Button>
            <Button variant="ghost" onClick={() => navigator.clipboard?.writeText(courierJoinUrl(data.code)).catch(() => undefined)}>
              Copiar link
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                confirm('Gerar um código novo? O código atual deixa de servir para novos pedidos de acesso. Quem já entrou continua normalmente.') &&
                act(() => api('/couriers/app/code', { method: 'POST', notify: 'Código novo gerado' }))
              }
            >
              Gerar novo código
            </Button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Pedidos de acesso {data.requests.length > 0 && <span className="text-zinc-500">({data.requests.length})</span>}</h2>
        {!data.requests.length && <p className="text-sm text-zinc-500">Nenhum pedido aguardando.</p>}
        {data.requests.map((r) => (
          <div key={r.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
            <div>
              <p className="font-semibold">{r.name}</p>
              <p className="text-sm text-zinc-600">
                WhatsApp {phoneBR(r.phone)} · pediu em {new Date(r.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </p>
              <p className="text-sm font-medium text-zinc-800">{vehicleText(r.vehicle)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={chosen[r.id] ?? ''} onChange={(e) => setChosen((c) => ({ ...c, [r.id]: e.target.value }))} className="w-full sm:w-64" aria-label="Cadastro do entregador">
                <option value="">Ligar a qual cadastro?</option>
                {free.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {phoneBR(c.phone)}
                    {c.id === r.suggestedCourierId ? ' (mesmo WhatsApp)' : ''}
                  </option>
                ))}
              </Select>
              <Button
                disabled={!chosen[r.id]}
                onClick={() => act(() => api(`/couriers/app/links/${r.id}/approve`, { method: 'POST', json: { courierId: chosen[r.id] }, notify: `Acesso liberado para ${r.name}` }))}
              >
                Aprovar
              </Button>
              <Button variant="ghost" onClick={() =>
                  setCreating({
                    name: r.name,
                    phone: r.phone.replace(/^55(?=\d{10,11}$)/, ''),
                    ...(r.vehicle ? { vehicle: r.vehicle.type, vehiclePlate: r.vehicle.plate } : {}),
                  })
                }>
                Cadastrar novo
              </Button>
              <Button
                variant="danger"
                onClick={() => confirm(`Recusar o acesso de ${r.name}?`) && act(() => api(`/couriers/app/links/${r.id}/reject`, { method: 'POST', notify: 'Pedido recusado' }))}
              >
                Recusar
              </Button>
            </div>
            {!r.suggestedCourierId && (
              <p className="text-xs text-amber-800">Nenhum cadastro com este WhatsApp. Confira se é mesmo o seu entregador antes de aprovar.</p>
            )}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Usando o app</h2>
        {!data.access.length && <p className="text-sm text-zinc-500">Nenhum entregador no app ainda.</p>}
        {data.access.map((a) => (
          <div key={a.linkId} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-zinc-200">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{courierName(a.courierId)}</p>
              <p className={`text-sm ${a.status === 'active' ? 'text-emerald-700' : 'text-zinc-500'}`}>
                {a.status === 'active' ? 'Acesso liberado' : 'Acesso encerrado: ainda vê o histórico e o saldo a receber'}
              </p>
              <p className="text-sm text-zinc-700">
                {vehicleText(a.vehicle)}
                {a.vehicle?.updatedAt && <span className="text-xs text-zinc-500"> · atualizado pelo entregador em {shortDate(a.vehicle.updatedAt)}</span>}
              </p>
            </div>
            {a.status === 'active' && (
              <Button
                variant="ghost"
                onClick={() =>
                  act(async () => {
                    const r = await api<{ code: string; minutes: number }>(`/couriers/app/links/${a.linkId}/pin-reset`, { method: 'POST', notify: false });
                    setPinCode({ name: courierName(a.courierId), ...r });
                  })
                }
              >
                Trocar PIN
              </Button>
            )}
            <Button
              variant={a.status === 'active' ? 'danger' : 'ghost'}
              onClick={() =>
                a.status === 'active'
                  ? confirm(
                      `Encerrar o acesso de ${courierName(a.courierId)} ao app? Ele deixa de receber novas informações da loja, mas continua vendo o histórico e o que tem a receber até você pagar.`,
                    ) && act(() => api(`/couriers/app/links/${a.linkId}/access`, { method: 'PUT', json: { active: false }, notify: 'Acesso encerrado' }))
                  : act(() => api(`/couriers/app/links/${a.linkId}/access`, { method: 'PUT', json: { active: true }, notify: 'Acesso liberado de novo' }))
              }
            >
              {a.status === 'active' ? 'Encerrar acesso' : 'Liberar de novo'}
            </Button>
          </div>
        ))}
      </section>

      {creating && (
        <CourierModal
          prefill={creating}
          stores={stores}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            load();
          }}
        />
      )}

      {pinCode && (
        <Modal title="Código para trocar o PIN" onClose={() => setPinCode(null)}>
          <div className="flex flex-col gap-3 text-sm">
            <p>
              Passe este código para <strong>{pinCode.name}</strong>. No app, ele toca em <strong>Esqueci meu PIN</strong>, digita o WhatsApp, o código e cria um PIN
              novo.
            </p>
            <p className="text-center font-mono text-3xl font-bold tracking-[0.3em]">{pinCode.code}</p>
            <p className="text-zinc-500">Vale por {pinCode.minutes} minutos e uma vez só.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
