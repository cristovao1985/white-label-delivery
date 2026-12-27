'use client';

import { Bot, ClipboardList, MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { OrderBoard } from '@/components/orders/order-board';
import { OrderForm, type OrderFill } from '@/components/orders/order-form';
import { SwitchRow } from '@/components/orders/order-list';
import { Alert, Button, Select } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';
import { orderNotice } from '@/lib/order-notice';
import { formatPhone } from '@/lib/orders';
import { useCan } from '@/lib/permissions';
import { WHATS_SHOW_STORE, chooseWhatsStore, listenWhatsChat, localPhone, readWhatsChat, sendWhatsNotice, setWhatsNotice, useWhatsEmbed, whatsNoticeOn, whatsStore, type WhatsChat } from '@/lib/whats-embed';
import { followWhatsOrder } from '@/lib/whats-follow';
import { rememberedPhone, rememberPhone } from '@/lib/whats-phones';
import { RobotTeach } from './robot-teach';
import { switchRobot, useAttendance } from './whats-attendance';

/** mostrar os pedidos do dia nesta coluna; vale neste computador */
const LIST_KEY = 'dwl.whats.pedidos';

/** Coluna da Oxe na janela do WhatsApp: ajustes, pedidos da loja e o pedido novo com o cliente da conversa. */
export function WhatsPanel() {
  const can = useCan();
  const canManage = can('orders.manage');
  const embedded = useWhatsEmbed();
  const robot = useAttendance();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [chat, setChat] = useState<WhatsChat | null>(null);
  /** pedido sendo lançado: fica com o cliente de quando foi aberto, mesmo trocando de conversa */
  const [draft, setDraft] = useState<{ name: string; phone: string; chat: string | null; /** o WhatsApp mostrou o número */ known: boolean } | null>(null);
  /** pedido lido da conversa: lendo, o que achou ou por que não deu */
  const [read, setRead] = useState<{ state: 'reading' | 'done' | 'empty' | 'failed'; fill?: OrderFill; text?: string } | null>(null);
  const readTurn = useRef(0);
  const [notice, setNotice] = useState(false);
  const [showOrders, setShowOrders] = useState(true);
  const [teaching, setTeaching] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => listenWhatsChat(setChat), []);
  useEffect(() => queueMicrotask(() => (setNotice(whatsNoticeOn()), setShowOrders(localStorage.getItem(LIST_KEY) !== '0'))), []);
  const drafting = !!draft || teaching;
  useEffect(() => {
    // com pedido sendo lançado, a loja não muda embaixo dele
    const show = (e: Event) => !drafting && setStoreId((e as CustomEvent<string>).detail);
    window.addEventListener(WHATS_SHOW_STORE, show);
    return () => window.removeEventListener(WHATS_SHOW_STORE, show);
  }, [drafting]);
  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        const active = list.filter((s) => s.isActive);
        setStores(active);
        const saved = whatsStore();
        const id = active.find((s) => s.id === saved)?.id ?? active[0]?.id ?? '';
        setStoreId(id);
        if (id) chooseWhatsStore(id);
      })
      .catch((e) => setError(e.message));
  }, []);

  /** A conversa vira rascunho do pedido. Quem confere e lança é a pessoa. */
  async function fillFrom(chatName: string, phone: string) {
    const mine = ++readTurn.current;
    const set = (r: typeof read) => mine === readTurn.current && setRead(r);
    set({ state: 'reading' });
    try {
      const messages = await readWhatsChat(chatName);
      if (!messages.some((m) => !m.own)) return set({ state: 'empty', text: 'Não achei mensagens recentes do cliente nesta conversa.' });
      const fill = await api<OrderFill>(`/stores/${storeId}/whatsapp/draft`, { method: 'POST', json: { messages, phone: phone || null }, notify: false, ownError: true });
      set(fill.items.length || fill.warnings.length ? { state: 'done', fill } : { state: 'empty', fill, text: 'Não achei itens do cardápio nesta conversa. Escolha os produtos abaixo.' });
    } catch (e) {
      set({ state: 'failed', text: `Não consegui ler a conversa: ${e instanceof Error ? e.message : 'tente de novo.'}` });
    }
  }
  function startOrder(d: NonNullable<typeof draft>) {
    // o WhatsApp já não mostra o número de todos: usa o que a loja digitou da outra vez
    if (!d.phone && d.chat) d = { ...d, phone: rememberedPhone(storeId, d.chat) };
    setDraft(d);
    if (robot?.aiReady && d.chat) void fillFrom(d.chat, d.phone);
  }
  function endOrder() {
    readTurn.current++;
    setRead(null);
    setDraft(null);
  }

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  const store = stores.find((s) => s.id === storeId);
  if (!store) return <p className="text-zinc-600">Nenhuma loja ativa para este acesso.</p>;

  if (teaching) return <RobotTeach key={store.id} storeId={store.id} onClose={() => setTeaching(false)} />;

  if (draft) {
    const other = chat?.name && chat.name !== draft.chat ? chat.name : null;
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Novo pedido{draft.name && ` · ${draft.name}`}</h1>
        {other && draft.chat && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Você abriu a conversa de {other}, mas este pedido continua sendo de {draft.chat}.
          </p>
        )}
        {read && (
          <div role="status" className={`rounded-lg px-3 py-2 text-sm ${read.state === 'done' && !read.fill?.warnings.length ? 'bg-emerald-50 text-emerald-900' : read.state === 'reading' ? 'bg-zinc-100 text-zinc-700' : 'bg-amber-50 text-amber-900'}`}>
            {read.state === 'reading' && 'Lendo o pedido na conversa…'}
            {read.state === 'done' && 'Preenchido com a conversa. Confira antes de lançar.'}
            {read.text}
            {!!read.fill?.warnings.length && (
              <ul className="mt-1 list-disc pl-5">
                {read.fill.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {read.state === 'failed' && draft.chat && (
              <button type="button" className="ml-2 font-medium underline" onClick={() => void fillFrom(draft.chat!, draft.phone)}>
                Tentar de novo
              </button>
            )}
          </div>
        )}
        {draft.chat && !draft.known && (
          <p className="rounded-lg bg-zinc-100 px-3 py-2 text-xs text-zinc-700">
            {draft.phone
              ? 'O WhatsApp não mostra o número deste contato. Usamos o que foi digitado no último pedido dele: confira.'
              : 'O WhatsApp não mostra o número deste contato. Peça ao cliente e digite uma vez: nos próximos pedidos ele já vem preenchido.'}
          </p>
        )}
        <OrderForm
          fill={read?.fill}
          storeId={store.id}
          initial={{ channel: 'whatsapp', mode: 'delivery', name: draft.name, phone: draft.phone }}
          onClose={endOrder}
          onCreated={(o) => {
            if (draft.chat && !draft.known && o.customerPhone) rememberPhone(store.id, draft.chat, o.customerPhone);
            if (!draft.chat || o.channel !== 'whatsapp') return;
            followWhatsOrder(o, store.id, draft.chat);
            if (whatsNoticeOn()) sendWhatsNotice({ name: draft.chat, number: o.number, text: orderNotice(o), created: true });
          }}
        />
      </div>
    );
  }

  const client = chat && !chat.group ? chat : null;
  const phone = client?.phone ? localPhone(client.phone) : '';
  // contato que o WhatsApp mostra só pelo número: o nome fica para a loja preencher
  const name = client?.name && /[a-zà-ú]/i.test(client.name) ? client.name : '';

  return (
    <div className="flex flex-col gap-3">
      {stores.length > 1 && (
        <Select
          aria-label="Loja"
          value={storeId}
          onChange={(e) => {
            setStoreId(e.target.value);
            chooseWhatsStore(e.target.value);
          }}
        >
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      <OrderBoard
        key={store.id}
        storeId={store.id}
        storeName={store.name}
        asList
        hideOrders={!showOrders}
        action={
          canManage && (
            <Button className="w-full truncate" onClick={() => startOrder({ name, phone, chat: client?.name ?? null, known: !!phone })}>
              + Novo pedido{client && ` para ${name || formatPhone(phone)}`}
            </Button>
          )
        }
        options={
          <>
            {!embedded && can('stores') && (
              <div className="px-3 py-2">
                <Button variant="ghost" className="w-full" onClick={() => setTeaching(true)}>
                  <Bot aria-hidden strokeWidth={1.75} className="h-4 w-4" /> Configurar e testar o robô
                </Button>
              </div>
            )}
            {robot && (
              <>
                <SwitchRow
                  icon={<Bot aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                  label={`Robô ${robot.robotEnabled ? 'ligado' : 'desligado'}`}
                  note={
                    !robot.robotEnabled
                      ? robot.canSwitch
                        ? undefined
                        : 'Só o gerente liga.'
                      : !robot.aiReady
                        ? 'Não responde: falta a chave da I.A. no servidor.'
                        : robot.audience === 'all'
                          ? 'Responde sozinho a todos os clientes.'
                          : `Responde sozinho só nas conversas de teste (${robot.testChats.length}).`
                  }
                  checked={robot.robotEnabled}
                  disabled={!robot.canSwitch}
                  onChange={() => {
                    switchRobot({ enabled: !robot.robotEnabled });
                    // primeira vez: mostra o atendente já montado para conferir
                    if (!robot.robotEnabled && !robot.taught) setTeaching(true);
                  }}
                />
                {robot.canSwitch && (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <Select
                      aria-label="Quem o robô atende"
                      className="min-w-0 flex-1"
                      value={robot.audience}
                      onChange={(e) => switchRobot({ audience: e.target.value as 'test' | 'all' })}
                    >
                      <option value="test">Só conversas de teste</option>
                      <option value="all">Todos os clientes</option>
                    </Select>
                    <Button variant="ghost" onClick={() => setTeaching(true)}>
                      Configurar
                    </Button>
                  </div>
                )}
              </>
            )}
            {canManage && (
              <SwitchRow
                icon={<MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                label="Avisar o cliente do pedido"
                note="Manda o resumo e cada etapa na conversa."
                checked={notice}
                onChange={() => {
                  setWhatsNotice(!notice);
                  setNotice(!notice);
                }}
              />
            )}
            <SwitchRow
              icon={<ClipboardList aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
              label="Mostrar os pedidos do dia"
              checked={showOrders}
              onChange={() => {
                localStorage.setItem(LIST_KEY, showOrders ? '0' : '1');
                setShowOrders(!showOrders);
              }}
            />
          </>
        }
      />
    </div>
  );
}
