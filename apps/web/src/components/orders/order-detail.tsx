'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { ICON, OrderTypeIcon, StickyNote } from '@/components/icons';
import { Alert, Button, Modal, SidePanel } from '@/components/ui';
import { api, formatBRL, optionLabel } from '@/lib/api';
import { qtyLabel } from '@/lib/weight';
import {
  ALLOWED,
  NEXT,
  partsText,
  paymentName,
  STATUS_LABEL,
  billAsked,
  stageLabel,
  TYPE_LABEL,
  channelLabel,
  clock,
  discountLabel,
  formatPhone,
  isEmptyTable,
  mayAddItems,
  needsPayment,
  scheduleLabel,
  type BoardOrder,
  type OrderDetail as Detail,
  type OrderStatus,
} from '@/lib/orders';
import { getDeliveryLink } from '@/lib/routes';
import { notify } from '@/lib/notify';
import { printAuto, printClick } from '@/lib/print-frame';
import { hasStations } from '@/lib/printers';
import { reprintStations } from '@/lib/station-tickets';
import { printSlip } from '@/lib/table-slip';
import { useCan, useMayMove } from '@/lib/permissions';
import { ChannelIcon } from './channel-icon';
import { ChangeText, CorrectOrderModal, ReopenOrderModal } from './correct-order';
import { KitchenCheckModal, leavesKitchen } from './kitchen-check';
import { ChangeTableModal } from './change-table';
import { PaymentParts } from './payment-parts';
import { OrderPeople } from './people-field';
import { fromTables } from '@/lib/whats-embed';
import { ReceivePaymentModal } from './receive-payment';
import { whatsappLink } from '@/lib/whatsapp';
import { useBrand } from '@/lib/brand';
import { ASKS_ELSEWHERE, reviewInvite } from '@/lib/review-link';
import { ArrowLeftRight, CalendarClock, QrCode, UtensilsCrossed } from 'lucide-react';

const CANCEL_REASONS = ['Cliente desistiu', 'Produto em falta', 'Endereço fora da área de entrega', 'Loja sem condições de atender', 'Pedido duplicado'];

/** Fiado: quanto já foi pago; receber e estornar é na conta da pessoa. */
function TabStatus({ order }: { order: Detail }) {
  const manager = useCan()('customers');
  if (order.status === 'cancelled') return null;
  if (order.isPaid) return <span className="text-xs font-medium text-emerald-700">Pago</span>;
  const paid = order.tabPaidCents ?? 0;
  return (
    <span className="text-right text-xs text-amber-800">
      {paid ? `Falta ${formatBRL(order.totalCents - paid)}` : 'A receber'}
      {manager && (
        <Link href={`/painel/clientes?aba=fiado&loja=${order.storeId}`} className="ml-2 font-medium text-zinc-900 underline">
          Receber
        </Link>
      )}
    </span>
  );
}

export function OrderDetailModal({
  orderId,
  storeName,
  onClose,
  onChanged,
  startWithCancel,
  onDispatch,
  readOnly = false,
  fromHistory = false,
  dock = false,
  version,
}: {
  orderId: string;
  storeName: string;
  onClose: () => void;
  onChanged: (o: BoardOrder) => void;
  startWithCancel?: boolean;
  /** tela de histórico: voltar um concluído pede motivo */
  fromHistory?: boolean;
  /** quadro em tela larga: abre ao lado, sem cobrir os pedidos */
  dock?: boolean;
  /** muda quando o pedido muda no quadro (o painel fica aberto enquanto a equipe trabalha): busca de novo */
  version?: string;
  /** cozinha: só vê e imprime */
  readOnly?: boolean;
  /** abrir "Quem vai levar?" para este pedido */
  /** escolher o entregador: despachar, informar quem entregou ou corrigir */
  onDispatch?: (o: BoardOrder, mode?: 'dispatch' | 'complete' | 'assign') => void;
}) {
  const router = useRouter();
  const can = useCan();
  const manager = can('cash.manage') && !readOnly;
  /** recebe, despacha e cancela; o balcão só lança e soma itens */
  const cashier = can('orders.manage') && !readOnly;
  const mayMove = useMayMove();
  const [fixing, setFixing] = useState<'correct' | 'reopen' | null>(null);
  const [order, setOrder] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(!!startWithCancel && cashier);
  const [reason, setReason] = useState('');
  const [changingTable, setChangingTable] = useState(false);
  /** janela "Receber pagamento"; then = o que fazer depois (concluir) */
  const [receiving, setReceiving] = useState<{ then: (() => void) | null; split?: boolean } | null>(null);

  const { branding } = useBrand();
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    api<Detail>(`/orders/${orderId}`)
      .then(setOrder)
      .catch((e) => setError(e.message));
  }, [orderId, version]);

  async function move(status: OrderStatus, cancelReason?: string) {
    setBusy(true);
    setError('');
    try {
      const o = await api<Detail>(`/orders/${orderId}/status`, {
        method: 'PUT',
        json: { status, reason: cancelReason },
        notify: status === 'cancelled' ? 'Pedido cancelado' : `Pedido movido para ${order ? stageLabel({ status, type: order.type, tableLabel: order.tableLabel }) : STATUS_LABEL[status]}`,
      });
      setOrder(o);
      onChanged(o);
      setCancelling(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function togglePaid() {
    if (!order) return;
    // sem forma definida: escolhe como o cliente pagou
    if (!order.isPaid && (!order.paymentMethod || order.paymentParts?.length)) return setReceiving({ then: null });
    setError('');
    try {
      const o = await api<Detail>(`/orders/${orderId}/paid`, { method: 'PUT', json: { isPaid: !order.isPaid }, notify: order.isPaid ? 'Pedido marcado como não pago' : 'Pedido marcado como pago' });
      setOrder(o);
      onChanged(o);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function freeTable() {
    setBusy(true);
    setError('');
    try {
      onChanged(await api<Detail>(`/orders/${orderId}/free-table`, { method: 'POST', notify: 'Mesa liberada' }));
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function fixed(o: Detail) {
    setOrder(o);
    onChanged(o);
    setFixing(null);
  }

  /** a cozinha ainda não marcou pronto no monitor: confirma antes */
  const [kitchenCheck, setKitchenCheck] = useState<{ to: OrderStatus; go: () => void } | null>(null);
  const afterKitchen = (to: OrderStatus, go: () => void) => (order && leavesKitchen(order, to) ? setKitchenCheck({ to, go }) : go());

  /** concluir: se ainda falta receber, pede o pagamento antes */
  function complete(go: () => void) {
    if (order && needsPayment(order)) return setReceiving({ then: go });
    go();
  }

  const Frame = dock ? SidePanel : Modal;
  if (!order) {
    return (
      <Frame title="Pedido" onClose={onClose}>
        {error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>}
      </Frame>
    );
  }

  /** mesa aberta sem itens: só lançar o primeiro pedido ou liberar a mesa */
  const empty = isEmptyTable(order);
  const step = readOnly || empty ? undefined : NEXT[order.status];
  const next = step && mayMove(order, step.to) ? step : undefined;
  // etapa anterior (para corrigir clique errado)
  const PREV: Partial<Record<OrderStatus, OrderStatus>> = { preparing: 'placed', dispatch: 'preparing', completed: 'dispatch' };
  const prev = readOnly || empty || (fromHistory && order.status === 'completed') ? undefined : PREV[order.status];
  const back = prev && mayMove(order, prev) ? prev : undefined;
  // balcão: só soma itens em conta aberta da loja (entrega, pedido pago e fiado são do caixa)
  function openEdit(adding: boolean) {
    const query = [adding && 'produtos=1', fromTables() && 'volta=mesas'].filter(Boolean).join('&');
    // a tela de trás fica guardada: sem fechar, o detalhe reaparece ao voltar da edição
    onClose();
    router.push(`/painel/pedidos/${orderId}/editar${query ? `?${query}` : ''}`);
  }
  const canEdit = cashier || (!readOnly && order.type !== 'delivery' && !order.isPaid && order.paymentMethod !== 'tab' && !order.fromPlatform);
  const canReopen = manager && (order.status === 'cancelled' ? !order.fromPlatform : order.status === 'completed' && fromHistory);
  const canCancel = cashier && !empty && ALLOWED[order.status].includes('cancelled');
  const phone = order.customerPhone?.replace(/\D/g, '');
  // avaliação vale por 7 dias depois de concluído
  const askReview =
    order.status === 'completed' && !!order.completedAt && openedAt - new Date(order.completedAt).getTime() < 7 * 86_400_000 && !ASKS_ELSEWHERE.has(order.channel) && branding?.slug
      ? whatsappLink(phone, `Olá, ${order.customerName.split(' ')[0]}! Obrigado pelo pedido #${order.number}.\n\n${reviewInvite(branding, order.id)}`)
      : null;

  return (
    <>
    <Frame
      title={`Pedido #${order.number}`}
      onClose={onClose}
      footer={
        cancelling ? undefined : (
          <>
            {canCancel && (
              <Button variant="danger" className="mr-auto" onClick={() => setCancelling(true)}>
                Cancelar pedido
              </Button>
            )}
            {empty && !readOnly && (
              <Button variant="danger" className="mr-auto" disabled={busy} onClick={freeTable}>
                Liberar mesa
              </Button>
            )}
            {!empty && (
              <Button variant={readOnly ? 'primary' : 'ghost'} onClick={() => printOrder(order, storeName, { courierQr: cashier })}>
                Imprimir
              </Button>
            )}
            {!empty && !readOnly && (order.status === 'preparing' || order.status === 'dispatch') && hasStations() && (
              <Button
                variant="ghost"
                title="Sai de novo na impressora de cada setor"
                onClick={() => {
                  reprintStations(order);
                  notify.success('Segunda via enviada aos setores');
                }}
              >
                2ª via nos setores
              </Button>
            )}
            {empty && canEdit && <Button onClick={() => openEdit(true)}>Lançar itens</Button>}
            {canEdit && !empty && order.status !== 'completed' && order.status !== 'cancelled' && (
              <Button variant="ghost" onClick={() => openEdit(false)}>
                {cashier ? 'Editar' : 'Somar itens'}
              </Button>
            )}
            {manager && order.status === 'completed' && (
              <Button variant="ghost" onClick={() => setFixing('correct')}>
                Corrigir dados
              </Button>
            )}
            {canReopen && (
              <Button variant="ghost" onClick={() => setFixing('reopen')}>
                Reabrir
              </Button>
            )}
            {back && (
              <Button variant="ghost" disabled={busy} onClick={() => move(back)}>
                ← Voltar para {stageLabel({ status: back, type: order.type, tableLabel: order.tableLabel })}
              </Button>
            )}
            {/* mesa/comanda: o caixa recebe e encerra direto, mesmo com a cozinha ainda em "Fazendo" */}
            {cashier && next && order.type === 'dine_in' && next.to !== 'completed' && (
              <Button disabled={busy} onClick={() => afterKitchen('completed', () => complete(() => move('completed')))}>
                Fechar conta
              </Button>
            )}
            {next && (
              <Button
                variant={cashier && order.type === 'dine_in' && next.to !== 'completed' ? 'ghost' : 'primary'}
                disabled={busy}
                onClick={() => {
                  // entrega: mesma regra do quadro, sempre pergunta o entregador
                  if (onDispatch && order.type === 'delivery' && next.to === 'dispatch') return onDispatch(order, 'dispatch');
                  if (next.to === 'completed') {
                    if (onDispatch && order.type === 'delivery' && !order.courierName) return complete(() => onDispatch(order, 'complete'));
                    return complete(() => move('completed'));
                  }
                  afterKitchen(next.to, () => move(next.to));
                }}
              >
                {next.label(order)} →
              </Button>
            )}
          </>
        )
      }
    >
      <div className={`flex flex-col text-sm ${dock ? 'gap-3' : 'gap-4'}`}>
        <div className="flex items-center gap-3">
          <ChannelIcon channel={order.channel} source={order.source} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="font-semibold">{channelLabel(order)}</span>
              <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs font-medium">{stageLabel(order)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-zinc-600">
              <span className="flex items-center gap-1">
                <OrderTypeIcon type={order.type} />
                {TYPE_LABEL[order.type]}
              </span>
              <span>· Feito {fromHistory ? `em ${new Date(order.placedAt).toLocaleDateString('pt-BR')} ` : ''}às {clock(order.placedAt)}</span>
            </div>
          </div>
        </div>

        {cancelling && (
          <section className="rounded-xl border border-red-200 bg-red-50 p-4">
            <h3 className="mb-2 font-medium text-red-800">Por que cancelar?</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {CANCEL_REASONS.map((r) => (
                <button
                  key={r}
                  onClick={() => setReason(r)}
                  className={`rounded-full px-3 py-1 text-xs ${reason === r ? 'bg-red-600 text-white' : 'bg-white text-red-800 ring-1 ring-red-200'}`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ou escreva o motivo"
              className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 outline-none"
            />
            <p className="mt-2 text-xs text-red-700">O cliente vê este motivo na página de acompanhamento.</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCancelling(false)}>
                Voltar
              </Button>
              <Button className="bg-red-600! text-white!" disabled={busy || !reason.trim()} onClick={() => move('cancelled', reason)}>
                Confirmar cancelamento
              </Button>
            </div>
          </section>
        )}

        <section className={`grid gap-4 ${dock ? '' : 'sm:grid-cols-2'}`}>
          <div>
            <h3 className="mb-1 font-medium">Cliente</h3>
            <p>{order.customerName}</p>
            {phone && !readOnly && (
              <p className="flex flex-wrap gap-x-3">
                <a href={`tel:${phone}`} className="text-zinc-600 hover:underline">
                  {formatPhone(order.customerPhone)}
                </a>
                <a href={whatsappLink(phone) ?? undefined} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline">
                  WhatsApp
                </a>
                {askReview && (
                  <a href={askReview} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline">
                    Pedir avaliação
                  </a>
                )}
              </p>
            )}
          </div>
          <div>
            <h3 className="mb-1 font-medium">{order.type === 'delivery' ? 'Entrega' : order.type === 'dine_in' ? 'Mesa' : 'Retirada'}</h3>
            {order.deliveryAddress ? (
              <p className="text-zinc-700">
                {order.deliveryAddress.street}, {order.deliveryAddress.number}
                {order.deliveryAddress.complement && ` – ${order.deliveryAddress.complement}`}
                <br />
                {order.deliveryAddress.neighborhood}, {order.deliveryAddress.city}
                {order.deliveryAddress.reference && (
                  <>
                    <br />
                    <span className="text-zinc-500">Ref.: {order.deliveryAddress.reference}</span>
                  </>
                )}
                <br />
                {order.locationSource === 'gps' && (
                  <span className="mb-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                    📍 Localização enviada pelo cliente
                  </span>
                )}
                {order.locationSource === 'gps' && <br />}
                <a
                  className="text-xs text-brand hover:underline"
                  target="_blank"
                  rel="noreferrer"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    // ponto exato quando há (GPS do cliente ou ajustado pela loja); senão, pelo texto do endereço
                    order.deliveryLat != null && order.deliveryLng != null && (order.locationSource === 'gps' || order.locationSource === 'manual')
                      ? `${order.deliveryLat},${order.deliveryLng}`
                      : `${order.deliveryAddress.street}, ${order.deliveryAddress.number}, ${order.deliveryAddress.neighborhood}, ${order.deliveryAddress.city}`,
                  )}`}
                >
                  Abrir no mapa
                </a>
              </p>
            ) : order.tableLabel ? (
              <p>
                Mesa/comanda {order.tableLabel}
                {order.waiterName && <span className="text-zinc-600"> · Garçom: {order.waiterName}</span>}
                {order.paperTabPhoto && (
                  <>
                    {' · '}
                    <a href={order.paperTabPhoto} target="_blank" rel="noreferrer" download={`comanda-${order.paperTabNumber ?? ''}.jpg`} className="text-brand underline">
                      ver foto da comanda
                    </a>
                  </>
                )}
              </p>
            ) : order.type === 'dine_in' ? (
              <p className="text-zinc-600">
                Consumo no local
                {order.waiterName && <span> · Garçom: {order.waiterName}</span>}
              </p>
            ) : (
              <p className="text-zinc-600">Cliente retira no balcão</p>
            )}
            {billAsked(order) && (
              <p className="mt-2 w-fit rounded-md bg-red-700 px-2 py-1 text-sm font-semibold text-white">Pediu a conta às {clock(order.billRequestedAt!)}</p>
            )}
            {order.type === 'dine_in' && !readOnly && order.status !== 'completed' && order.status !== 'cancelled' && (
              <Button variant="ghost" className="mt-2 px-3 py-1.5 text-sm" onClick={() => setChangingTable(true)}>
                <ArrowLeftRight aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                {order.tableLabel ? 'Trocar mesa ou comanda' : 'Informar mesa ou comanda'}
              </Button>
            )}
            {order.type === 'dine_in' && order.tableLabel && order.channel === 'counter' && !readOnly && order.status !== 'completed' && order.status !== 'cancelled' && (
              <Button variant="ghost" className="mt-2 px-3 py-1.5 text-sm" onClick={() => void printSlip(order, storeName)}>
                <QrCode aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                Imprimir comanda do cliente
              </Button>
            )}
            {order.type === 'dine_in' && !readOnly && order.status !== 'completed' && order.status !== 'cancelled' && (
              <OrderPeople
                order={order}
                onSaved={(o) => {
                  setOrder(o);
                  onChanged(o);
                }}
              />
            )}
            {order.scheduledFor ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1 text-sm font-semibold text-sky-900 ring-1 ring-sky-200">
                <CalendarClock aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                Agendado para {scheduleLabel(order.scheduledFor)}
              </p>
            ) : (
              order.estimatedDeliveryAt && <p className="mt-1 text-xs text-zinc-500">Prometido até {clock(order.estimatedDeliveryAt)}</p>
            )}
            {order.type === 'delivery' && (
              <p className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-zinc-500">{order.status === 'completed' ? 'Entregue por:' : 'Entregador:'}</span>
                <span className="font-medium">{order.courierName ?? (order.status === 'completed' ? 'não informado' : 'ainda não saiu')}</span>
                {onDispatch && cashier && order.status !== 'placed' && order.status !== 'cancelled' && (
                  <button onClick={() => onDispatch(order)} className="text-xs font-medium text-brand hover:underline">
                    {order.status === 'completed' ? (order.courierName ? 'Corrigir' : 'Informar') : order.courierName ? 'Trocar' : 'Definir'}
                  </button>
                )}
              </p>
            )}
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="font-medium">Itens</h3>
            {canEdit && mayAddItems(order, cashier) && (
              <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => openEdit(true)}>
                <UtensilsCrossed aria-hidden strokeWidth={1.75} className="h-4 w-4" />
                Adicionar produtos
              </Button>
            )}
          </div>
          {!order.items.length && <p className="rounded-xl px-3 py-2 text-zinc-600 ring-1 ring-zinc-200">{empty ? 'Mesa aberta. O cliente ainda não pediu.' : 'Nenhum item.'}</p>}
          <ul className={`divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-200 ${order.items.length ? '' : 'hidden'}`}>
            {order.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
                <div>
                  <div className="font-medium">
                    {qtyLabel(i.quantity, i.soldByWeight)} {i.name}
                  </div>
                  {i.options.map((o, k) => (
                    <div key={k} className="text-zinc-600">
                      <span className="text-zinc-400">{o.groupName}:</span> {o.quantity > 1 && `${o.quantity}x `}
                      {o.name}
                    </div>
                  ))}
                  {i.notes && (
                    <div className="mt-1 flex items-start gap-1.5 rounded bg-zinc-100 px-2 py-1 text-zinc-800">
                      <StickyNote aria-hidden strokeWidth={1.75} className={ICON + ' mt-0.5'} />
                      {i.notes}
                    </div>
                  )}
                  {!!i.launchedBy?.length && (
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {i.launchedBy.map((l) => `${i.launchedBy!.length > 1 ? `${qtyLabel(l.quantity, i.soldByWeight)} ` : ''}${l.name}, ${clock(l.at)}`).join(' · ')}
                    </div>
                  )}
                </div>
                <span className="shrink-0">{formatBRL(i.totalCents)}</span>
              </li>
            ))}
          </ul>
          {order.notes && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-zinc-100 px-3 py-2 text-zinc-800">
              <StickyNote aria-hidden strokeWidth={1.75} className={ICON + ' mt-0.5'} />
              <span>Observação do pedido: {order.notes}</span>
            </p>
          )}
        </section>

        {!empty && <section className="flex flex-col gap-1 rounded-xl bg-zinc-50 p-3">
          <Line label="Subtotal" value={formatBRL(order.subtotalCents)} />
          {order.deliveryFeeCents > 0 && <Line label="Taxa de entrega" value={formatBRL(order.deliveryFeeCents)} />}
          {order.discountCents > 0 && <Line label={discountLabel(order)} value={`− ${formatBRL(order.discountCents)}`} />}
          {(order.serviceFeeCents ?? 0) > 0 && <Line label="Taxa de serviço" value={formatBRL(order.serviceFeeCents ?? 0)} />}
          {(order.extraFeeCents ?? 0) > 0 && <Line label="Taxa extra" value={formatBRL(order.extraFeeCents ?? 0)} />}
          <Line label={<strong>Total</strong>} value={<strong>{formatBRL(order.totalCents)}</strong>} />
          <div className="mt-1 flex items-center justify-between border-t border-zinc-200 pt-2">
            <span>
              {paymentName(order) || 'Pagamento não informado'}
              {order.changeForCents ? (
                <span className="text-zinc-600">
                  {' '}
                  · troco para {formatBRL(order.changeForCents)} (levar {formatBRL(order.changeForCents - order.totalCents)})
                </span>
              ) : null}
            </span>
            {order.paymentMethod === 'tab' ? (
              <TabStatus order={order} />
            ) : !cashier ? (
              order.isPaid && <span className="text-xs font-medium text-emerald-700">Pago</span>
            ) : (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={order.isPaid} onChange={togglePaid} className="h-4 w-4 accent-[var(--brand-primary)]" />
                Pago
              </label>
            )}
          </div>
          <PaymentParts
            order={order}
            editable={cashier && !readOnly}
            onReceiveSplit={() => setReceiving({ then: null, split: true })}
            onChanged={(o) => {
              setOrder(o);
              onChanged(o);
            }}
          />
        </section>}

        {order.cancelReason && <Alert>Cancelado: {order.cancelReason}</Alert>}
        {order.cancelRequest && (
          <CancelRequestLine
            orderId={order.id}
            request={order.cancelRequest}
            open={order.status !== 'cancelled' && order.status !== 'completed'}
            readOnly={!cashier}
            onAnswered={(o) => {
              setOrder(o);
              onChanged(o);
            }}
          />
        )}
        {order.quero && <QueroSyncLine orderId={order.id} sync={order.quero} />}
        {order.ifood && <IfoodSyncLine orderId={order.id} sync={order.ifood} cancelled={order.status === 'cancelled'} />}
        {order.ninetyNine && <NinetyNineSyncLine orderId={order.id} sync={order.ninetyNine} cancelled={order.status === 'cancelled'} />}
        <Alert>{error}</Alert>

        <details className="text-xs text-zinc-500">
          <summary className="cursor-pointer">Histórico</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {order.history.map((h, i) => (
              <li key={i}>
                {clock(h.createdAt)} · {h.fromStatus ? `${stageLabel({ status: h.fromStatus, type: order.type, tableLabel: order.tableLabel })} → ` : ''}
                {stageLabel({ status: h.toStatus, type: order.type, tableLabel: order.tableLabel })}
                {h.changedByName ? ` · ${h.changedByName}` : h.fromStatus ? '' : ' · cliente'}
                {h.reason ? ` · ${h.reason}` : ''}
              </li>
            ))}
          </ul>
        </details>
        {!!order.changes?.length && !readOnly && (
          <section className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <h3 className="font-semibold">Alterações depois de encerrado</h3>
            <ul className="mt-1 flex flex-col gap-1.5">
              {order.changes.map((c, i) => (
                <li key={i}>
                  <ChangeText change={c} />
                  <span className="block text-amber-900">
                    {new Date(c.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    {` · ${c.changedByName ?? 'sistema'}`}
                    {c.reason && ` · ${c.reason}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Frame>
    {/* depois do detalhe: abrem por cima dele */}
    {fixing === 'correct' && <CorrectOrderModal order={order} onClose={() => setFixing(null)} onSaved={fixed} />}
    {fixing === 'reopen' && <ReopenOrderModal order={order} onClose={() => setFixing(null)} onSaved={fixed} />}
    {changingTable && (
      <ChangeTableModal
        order={order}
        onClose={() => setChangingTable(false)}
        onSaved={(o) => {
          setOrder(o);
          onChanged(o);
          setChangingTable(false);
        }}
      />
    )}
    {kitchenCheck && (
      <KitchenCheckModal
        order={order}
        to={kitchenCheck.to}
        onClose={() => setKitchenCheck(null)}
        onConfirm={() => {
          setKitchenCheck(null);
          kitchenCheck.go();
        }}
      />
    )}
    {receiving && (
      <ReceivePaymentModal
        order={order}
        startSplit={receiving.split}
        completes={!!receiving.then}
        storeId={order.storeId ?? ''}
        onClose={() => setReceiving(null)}
        onPaid={(o) => {
          setOrder(o);
          onChanged(o);
          const then = receiving.then;
          setReceiving(null);
          then?.();
        }}
      />
    )}
    </>
  );
}

function Line({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex justify-between">
      <span className="text-zinc-600">{label}</span>
      <span>{value}</span>
    </div>
  );
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Comanda para impressora térmica (80 mm) ou comum.
 * Entrega: QR que abre a página da entrega (dados do cliente, cobrança e rota no Google Maps/Waze).
 */
export async function printOrder(o: BoardOrder, storeName: string, { courierQr = true }: { courierQr?: boolean } = {}) {
  await printClick(`Pedido #${o.number}`, () => ticketHtml(o, storeName, courierQr), 'width=360,height=720');
}

/** Impressão sem clique (quadro com "Imprimir automaticamente"). */
export const printOrderAuto = (o: BoardOrder, storeName: string) => printAuto(() => ticketHtml(o, storeName, true), `Pedido #${o.number}`);

async function ticketHtml(o: BoardOrder, storeName: string, courierQr: boolean) {
  let qr = '';
  // a comanda da cozinha (preparo) sai sem o QR da entrega
  if (o.type === 'delivery' && courierQr) {
    try {
      const url = await getDeliveryLink(o.id);
      qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'L', margin: 1, width: 320 });
    } catch {
      qr = ''; // sem QR (ex.: sem conexão): imprime a comanda mesmo assim
    }
  }
  const money = (c: number) => esc(formatBRL(c));
  const items = o.items
    .map(
      (i) => `<div class="row"><b>${qtyLabel(i.quantity, i.soldByWeight)} ${esc(i.name)}</b><span>${money(i.totalCents)}</span></div>
        ${i.options.map((op) => `<div class="opt">- ${op.quantity > 1 ? `${op.quantity}x ` : ''}${esc(optionLabel(op))}</div>`).join('')}
        ${i.notes ? `<div class="note">OBS: ${esc(i.notes)}</div>` : ''}`,
    )
    .join('');
  const addr = o.deliveryAddress
    ? `${esc(o.deliveryAddress.street)}, ${esc(o.deliveryAddress.number)}${o.deliveryAddress.complement ? ` - ${esc(o.deliveryAddress.complement)}` : ''}<br>${esc(o.deliveryAddress.neighborhood)}${o.deliveryAddress.reference ? `<br>Ref: ${esc(o.deliveryAddress.reference)}` : ''}`
    : o.tableLabel
      ? `Mesa/comanda ${esc(o.tableLabel)}${o.waiterName ? `<br>Garçom: ${esc(o.waiterName)}` : ''}`
      : o.type === 'dine_in'
        ? `CONSUMO NO LOCAL${o.waiterName ? `<br>Garçom: ${esc(o.waiterName)}` : ''}`
        : 'RETIRADA NO BALCÃO';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Pedido #${o.number}</title>
  <style>
    /* retrato sempre; a largura do papel vem da impressora (térmica 80 mm ou A4) */
    @page { size: portrait; margin: 4mm }
    body { font: 13px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 72mm; margin: 0 auto; color: #000 }
    h1 { font-size: 22px; margin: 0; text-align: center } h2 { font-size: 13px; margin: 0 0 6px; text-align: center; font-weight: normal }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0 }
    .row { display: flex; justify-content: space-between; gap: 8px } .opt { padding-left: 10px } .note { padding-left: 10px; font-weight: bold }
    .big { font-size: 15px; font-weight: bold }
    /* produtos maiores: é o que a cozinha lê de longe */
    .items { font-size: 16px; line-height: 1.3 } .items .row + .row, .items .opt + .row, .items .note + .row { margin-top: 4px }
    /* 30 mm: menor, ainda lido pela câmera do celular */
    .qr { text-align: center; font-size: 11px } .qr img { display: block; width: 30mm; height: 30mm; margin: 0 auto 4px; image-rendering: pixelated }
  </style></head><body>
  <h1>#${o.number}</h1><h2>${esc(storeName)} · ${esc(channelLabel(o))}<br>${new Date(o.placedAt).toLocaleString('pt-BR')}</h2>
  <hr><div class="big">${esc(TYPE_LABEL[o.type])}</div>
  ${o.scheduledFor ? `<div class="big">AGENDADO: ${esc(scheduleLabel(o.scheduledFor))}</div>` : ''}
  <div>${esc(o.customerName)}${o.customerPhone ? ` · ${esc(formatPhone(o.customerPhone))}` : ''}</div><div>${addr}</div>
  <hr><div class="items">${items}</div><hr>
  <div class="row"><span>Subtotal</span><span>${money(o.subtotalCents)}</span></div>
  ${o.deliveryFeeCents ? `<div class="row"><span>Entrega</span><span>${money(o.deliveryFeeCents)}</span></div>` : ''}
  ${o.discountCents ? `<div class="row"><span>${esc(discountLabel(o))}</span><span>- ${money(o.discountCents)}</span></div>` : ''}
  ${o.serviceFeeCents ? `<div class="row"><span>Taxa de serviço</span><span>${money(o.serviceFeeCents)}</span></div>` : ''}
  ${o.extraFeeCents ? `<div class="row"><span>Taxa extra</span><span>${money(o.extraFeeCents)}</span></div>` : ''}
  <div class="row big"><span>TOTAL</span><span>${money(o.totalCents)}</span></div>
  ${o.people && o.people > 1 && !o.isPaid ? `<div class="row"><span>${o.people} pessoas</span><span>${money(Math.ceil(o.totalCents / o.people))} cada</span></div>` : ''}
  <div>${esc(paymentName(o))}${o.isPaid ? ' (PAGO)' : ''}${o.changeForCents ? ` · troco p/ ${money(o.changeForCents)}` : ''}</div>
  ${!o.isPaid && o.paymentParts?.length ? `<div>${o.paymentParts.map((p) => `Pago: ${esc(partsText([p]))}`).join('<br>')}</div>` : ''}
  ${o.notes ? `<hr><div class="note">OBS: ${esc(o.notes)}</div>` : ''}
  ${qr ? `<hr><div class="qr"><img src="${qr}" alt=""><b>ENTREGADOR</b>: aponte a câmera<br>endereço, cobrança e rota no mapa</div>` : ''}
  </body></html>`;
}

/** Pedido do Quero Delivery: se a Quero já sabe da etapa atual (e "Tentar de novo" quando falhou). */
function QueroSyncLine({ orderId, sync }: { orderId: string; sync: NonNullable<Detail['quero']> }) {
  const [retrying, setRetrying] = useState(false);
  const [sent, setSent] = useState(false);
  const steps = [
    sync.confirmedAt && 'aceito',
    sync.dispatchedAt && 'saiu/pronto',
    sync.completedAt && 'concluído',
    sync.cancelledAt && 'cancelado',
  ].filter(Boolean);
  const failed = !!sync.lastError && !sent;
  return (
    <div className={`rounded-xl px-3 py-2 text-xs ${failed ? 'bg-amber-50 text-amber-900' : 'bg-zinc-50 text-zinc-600'}`}>
      <p>
        <strong>Quero Delivery</strong>
        {sync.deliveredBy === 'MARKETPLACE' ? ' · entrega feita pela Quero' : ''}
        {' · '}
        {failed
          ? `não conseguimos avisar a Quero: ${sync.lastError}`
          : sync.syncPending || sent
            ? 'avisando a Quero…'
            : steps.length
              ? `na Quero: ${steps.join(', ')}`
              : 'aguardando aceite'}
      </p>
      {failed && (
        <button
          className="mt-1 font-medium underline"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await api(`/orders/${orderId}/quero-sync`, { method: 'POST', notify: 'Vamos avisar a Quero de novo' }).then(
              () => setSent(true),
              () => undefined,
            );
            setRetrying(false);
          }}
        >
          Tentar de novo
        </button>
      )}
    </div>
  );
}

/** O cliente pediu para cancelar pelo WhatsApp: a loja decide. */
function CancelRequestLine({
  orderId,
  request,
  open,
  readOnly,
  onAnswered,
}: {
  orderId: string;
  request: NonNullable<Detail['cancelRequest']>;
  open: boolean;
  readOnly?: boolean;
  onAnswered: (o: Detail) => void;
}) {
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState('');
  if (request.cancelAnswer === 'refused') return <p className="rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600">O cliente pediu para cancelar e a loja recusou.</p>;
  if (request.cancelAnswer || !open) return null;

  async function reply(accept: boolean) {
    setAnswering(true);
    setError('');
    try {
      onAnswered(
        await api<Detail>(`/orders/${orderId}/base87-cancel`, { method: 'POST', json: { accept }, notify: accept ? 'Pedido cancelado' : 'Cancelamento recusado' }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAnswering(false);
    }
  }

  return (
    <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
      <p>
        <strong>O cliente pediu para cancelar pelo WhatsApp.</strong>
        {request.cancelReason && <> Motivo: {request.cancelReason}</>}
      </p>
      {!readOnly && (
        <div className="mt-2 flex gap-2">
          <Button variant="danger" disabled={answering} onClick={() => reply(true)}>
            Aceitar e cancelar
          </Button>
          <Button variant="ghost" disabled={answering} onClick={() => reply(false)}>
            Recusar
          </Button>
        </div>
      )}
      {error && <p className="mt-1 text-xs">{error}</p>}
    </div>
  );
}

/** Pedido da 99Food: número e ID de lá, códigos, o que já foi avisado e o pedido de cancelamento do cliente. */
function NinetyNineSyncLine({ orderId, sync, cancelled }: { orderId: string; sync: NonNullable<Detail['ninetyNine']>; cancelled: boolean }) {
  const [retrying, setRetrying] = useState(false);
  const [sent, setSent] = useState(false);
  const [answer, setAnswer] = useState<string | null>(sync.cancelApplyAnswered);
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState('');
  const steps = [sync.confirmedAt && 'aceito', sync.readyAt && 'pronto', sync.dispatchedAt && 'saiu para entrega', sync.deliveredAt && 'entregue', sync.cancelledAt && 'cancelado'].filter(Boolean);
  const failed = !!sync.lastError && !sent;
  const applyOpen = !!sync.cancelApplyId && !answer && !cancelled && (!sync.cancelApplyUntil || new Date(sync.cancelApplyUntil).getTime() > Date.now());
  const byApp = sync.deliveryType === 1 && sync.fulfillmentMode !== 1;

  async function reply(accept: boolean) {
    setAnswering(true);
    setError('');
    try {
      await api(`/orders/${orderId}/99food-cancel-apply`, {
        method: 'POST',
        json: { accept },
        notify: accept ? 'Cancelamento aceito. A 99 vai cancelar o pedido.' : 'Cancelamento recusado',
      });
      setAnswer(accept ? 'accepted' : 'rejected');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAnswering(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {applyOpen && (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
          <p>
            <strong>O cliente pediu para cancelar.</strong> {sync.cancelApplyReason}
            {sync.cancelApplyUntil && (
              <> Responda até {new Date(sync.cancelApplyUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}; sem resposta, a 99 recusa o cancelamento.</>
            )}
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" disabled={answering} onClick={() => reply(true)}>
              Aceitar e cancelar
            </Button>
            <Button variant="ghost" disabled={answering} onClick={() => reply(false)}>
              Recusar
            </Button>
          </div>
          {error && <p className="mt-1 text-xs">{error}</p>}
        </div>
      )}
      <div className={`rounded-xl px-3 py-2 text-xs ${failed ? 'bg-amber-50 text-amber-900' : 'bg-zinc-50 text-zinc-600'}`}>
        <p>
          <strong>99Food{sync.orderIndex != null ? ` nº ${sync.orderIndex}` : ''}</strong>
          {byApp ? ' · entrega feita pela 99' : ''}
          {' · '}
          {failed
            ? `não conseguimos avisar a 99: ${sync.lastError}`
            : sync.syncPending || sent
              ? 'avisando a 99…'
              : steps.length
                ? `99 avisada: ${steps.join(', ')}`
                : 'aguardando aceite'}
        </p>
        <p className="mt-1">
          ID na 99: <span className="font-mono">{sync.nnOrderId}</span>
          {byApp && sync.handoverCode && (
            <>
              {' · '}Código para o entregador: <strong className="font-mono">{sync.handoverCode}</strong>
            </>
          )}
          {sync.takeawayCode && sync.fulfillmentMode === 1 && (
            <>
              {' · '}Código de retirada: <strong className="font-mono">{sync.takeawayCode}</strong>
            </>
          )}
        </p>
        {sync.virtualPhone && (
          <p className="mt-1">
            Telefone do cliente pela 99: {sync.virtualPhone}
            {sync.phoneLocator && (
              <>
                , ramal <strong className="font-mono">{sync.phoneLocator}</strong>
              </>
            )}
          </p>
        )}
        {answer === 'rejected' && <p className="mt-1">Pedido de cancelamento do cliente recusado.</p>}
        {failed && (
          <button
            className="mt-1 font-medium underline"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              await api(`/orders/${orderId}/99food-sync`, { method: 'POST', notify: 'Vamos avisar a 99 de novo' }).then(
                () => setSent(true),
                () => undefined,
              );
              setRetrying(false);
            }}
          >
            Tentar de novo
          </button>
        )}
      </div>
    </div>
  );
}

/** Pedido do iFood: código de retirada, telefone pelo iFood, o que já foi avisado e o pedido de cancelamento do cliente. */
function IfoodSyncLine({ orderId, sync, cancelled }: { orderId: string; sync: NonNullable<Detail['ifood']>; cancelled: boolean }) {
  const [retrying, setRetrying] = useState(false);
  const [sent, setSent] = useState(false);
  const [answer, setAnswer] = useState<string | null>(sync.disputeAnswered);
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState('');
  const steps = [
    sync.confirmedAt && 'aceito',
    sync.preparationStartedAt && 'em preparo',
    sync.dispatchedAt && 'saiu/pronto',
    sync.cancelledAt && 'cancelado',
  ].filter(Boolean);
  const failed = !!sync.lastError && !sent;
  const disputeOpen = !!sync.disputeId && !answer && !cancelled && (!sync.disputeExpiresAt || new Date(sync.disputeExpiresAt).getTime() > Date.now());
  const localizerValid = sync.phoneLocalizer && (!sync.phoneLocalizerUntil || new Date(sync.phoneLocalizerUntil).getTime() > Date.now());

  async function reply(accept: boolean) {
    setAnswering(true);
    setError('');
    try {
      await api(`/orders/${orderId}/ifood-dispute`, {
        method: 'POST',
        json: { accept },
        notify: accept ? 'Cancelamento aceito. O iFood vai cancelar o pedido.' : 'Cancelamento recusado',
      });
      setAnswer(accept ? 'accepted' : 'rejected');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAnswering(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {disputeOpen && (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
          <p>
            <strong>O cliente pediu para cancelar.</strong> {sync.disputeMessage}
            {sync.disputeExpiresAt && (
              <> Responda até {new Date(sync.disputeExpiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}; sem resposta, o iFood decide.</>
            )}
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" disabled={answering} onClick={() => reply(true)}>
              Aceitar e cancelar
            </Button>
            <Button variant="ghost" disabled={answering} onClick={() => reply(false)}>
              Recusar
            </Button>
          </div>
          {error && <p className="mt-1 text-xs">{error}</p>}
        </div>
      )}
      <div className={`rounded-xl px-3 py-2 text-xs ${failed ? 'bg-amber-50 text-amber-900' : 'bg-zinc-50 text-zinc-600'}`}>
        <p>
          <strong>iFood</strong>
          {sync.deliveredBy === 'IFOOD' ? ' · entrega feita pelo iFood' : ''}
          {' · '}
          {failed
            ? `não conseguimos avisar o iFood: ${sync.lastError}`
            : sync.syncPending || sent
              ? 'avisando o iFood…'
              : steps.length
                ? `iFood avisado: ${steps.join(', ')}`
                : 'aguardando aceite'}
        </p>
        {(sync.pickupCode || localizerValid) && (
          <p className="mt-1">
            {sync.pickupCode && (
              <>
                Código de retirada: <strong className="font-mono">{sync.pickupCode}</strong>
              </>
            )}
            {sync.pickupCode && localizerValid && ' · '}
            {localizerValid && (
              <>
                Telefone do cliente: {sync.phoneNumber ?? '0800 do iFood'}, código <strong className="font-mono">{sync.phoneLocalizer}</strong>
              </>
            )}
          </p>
        )}
        {answer === 'rejected' && <p className="mt-1">Pedido de cancelamento do cliente recusado.</p>}
        {failed && (
          <button
            className="mt-1 font-medium underline"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              await api(`/orders/${orderId}/ifood-sync`, { method: 'POST', notify: 'Vamos avisar o iFood de novo' }).then(
                () => setSent(true),
                () => undefined,
              );
              setRetrying(false);
            }}
          >
            Tentar de novo
          </button>
        )}
      </div>
    </div>
  );
}
