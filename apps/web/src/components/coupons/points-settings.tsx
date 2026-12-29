'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Star } from 'lucide-react';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, Select, Switch } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type Menu, type StoreSummary } from '@/lib/api';
import { formatPhone } from '@/lib/orders';
import { useStoreScope } from '@/lib/permissions';
import { pts, type PanelReward, type PointsData, type PointsOverview, type PointsProgram, type RewardKind } from '@/lib/points';

const KIND: Record<RewardKind, string> = { discount: 'Desconto em R$', product: 'Produto grátis', free_delivery: 'Entrega grátis' };
const PERIODS = [
  ['7', '7 dias'],
  ['30', '30 dias'],
  ['90', '90 dias'],
  ['all', 'Tudo'],
] as const;

/** Programa de pontos da marca: regras, prêmios e resultados (vale em todas as lojas). */
export function PointsSettings({ stores }: { stores: StoreSummary[] }) {
  const [data, setData] = useState<PointsData | null>(null);
  const [editing, setEditing] = useState(false);
  const [reward, setReward] = useState<PanelReward | 'new' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // vale para todas as lojas: quem cuida só de algumas só vê
  const readOnly = !!useStoreScope();

  useEffect(() => {
    let alive = true;
    api<PointsData>('/points')
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  async function send(path: string, method: string, json?: unknown, notify?: string) {
    setError('');
    setBusy(true);
    try {
      setData(await api<PointsData>(path, { method, ...(json ? { json } : {}), ...(notify ? { notify } : {}) }));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>;
  const p = data.program;
  const rate = p?.pointsPerReal ?? 1;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-start gap-3">
            <Star aria-hidden strokeWidth={1.75} className="mt-0.5 h-5 w-5 shrink-0 text-zinc-700" />
            <div className="min-w-0 flex-1 basis-60">
              <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-zinc-900">
                Programa de pontos
                {p && <Badge tone={p.isActive ? 'emerald' : 'zinc'}>{p.isActive ? 'Ligado' : 'Desligado'}</Badge>}
              </h2>
              {p?.isActive ? (
                <p className="text-zinc-600">
                  A cada <strong>R$ 1</strong> em produtos, o cliente ganha <strong>{pts(rate)}</strong>.
                  {p.welcomePoints > 0 && ` Mais ${pts(p.welcomePoints)} no primeiro pedido.`}
                  {p.validDays ? ` Vencem depois de ${p.validDays} dias sem juntar.` : ' Os pontos não vencem.'}
                  {!p.countStoreOrders && ' Só contam os pedidos do cardápio online e do totem.'}
                </p>
              ) : (
                <p className="text-zinc-600">
                  O cliente junta pontos pelo telefone a cada compra e troca por desconto, produto ou entrega grátis. Vale em todas as lojas.
                </p>
              )}
            </div>
            {!editing && !readOnly && (
              <span className="flex gap-2">
                {p?.isActive && (
                  <Button variant="ghost" disabled={busy} onClick={() => confirm('Desligar os pontos? O saldo dos clientes fica guardado, mas ninguém junta nem troca enquanto estiver desligado.') && send('/points', 'PUT', body(p, false), 'Pontos desligados')}>
                    Desligar
                  </Button>
                )}
                <Button variant={p?.isActive ? 'ghost' : undefined} onClick={() => setEditing(true)}>
                  {p?.isActive ? 'Alterar regras' : 'Ligar os pontos'}
                </Button>
              </span>
            )}
            {readOnly && <span className="text-xs text-zinc-500">Só quem acessa todas as lojas altera</span>}
          </div>
          {editing && (
            <ProgramForm
              program={p}
              saving={busy}
              onCancel={() => setEditing(false)}
              onSave={async (json) => {
                if (await send('/points', 'PUT', json, p?.isActive ? 'Regras salvas' : 'Pontos ligados')) setEditing(false);
              }}
            />
          )}
          <Alert>{error}</Alert>
        </div>
      </Card>

      {p && (
        <Card
          title="Prêmios"
          actions={
            !readOnly && (
              <Button className="py-1.5" onClick={() => setReward('new')}>
                + Novo prêmio
              </Button>
            )
          }
        >
          {data.rewards.length === 0 ? (
            <div className="flex flex-col items-start gap-2 text-sm text-zinc-600">
              <p>
                <strong className="text-zinc-900">Sem prêmio, o cliente junta pontos e não tem como trocar.</strong> Comece por um desconto: {formatBRL(1000)} por {pts(100 * rate)}, ou
                seja, quem gasta {formatBRL(10000)} ganha {formatBRL(1000)} (10%).
              </p>
              {!readOnly && (
                <Button variant="ghost" disabled={busy} onClick={() => send('/points/rewards', 'POST', { kind: 'discount', points: 100 * rate, discountCents: 1000 }, 'Prêmio criado')}>
                  Criar este prêmio
                </Button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {data.rewards.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block font-medium text-zinc-900">{r.label}</span>
                    <span className="block text-xs text-zinc-500">
                      {pts(r.points)} · quem gasta {formatBRL(Math.ceil((r.points * 100) / rate))}
                      {stores.length > 1 && r.storeName ? ` · só na loja ${r.storeName}` : ''}
                    </span>
                    {r.hidden && <span className="block text-xs text-amber-700">O produto está em falta ou fora do cardápio: o cliente não vê este prêmio.</span>}
                  </span>
                  {!readOnly && (
                    <span className="flex items-center gap-2">
                      <Switch
                        label={r.isActive ? `Desativar ${r.label}` : `Ativar ${r.label}`}
                        checked={r.isActive}
                        onChange={(v) => send(`/points/rewards/${r.id}`, 'PATCH', { ...rewardBody(r), isActive: v })}
                      />
                      <Button variant="ghost" className="py-1 text-xs" onClick={() => setReward(r)}>
                        Editar
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {p && <Overview />}

      {reward && (
        <RewardModal
          reward={reward === 'new' ? null : reward}
          rate={rate}
          stores={stores}
          onClose={() => setReward(null)}
          onSaved={(d) => {
            setData(d);
            setReward(null);
          }}
        />
      )}
    </div>
  );
}

const body = (p: PointsProgram, isActive: boolean) => ({
  isActive,
  pointsPerReal: p.pointsPerReal,
  welcomePoints: p.welcomePoints,
  validDays: p.validDays,
  countStoreOrders: p.countStoreOrders,
});
const rewardBody = (r: PanelReward) => ({ kind: r.kind, points: r.points, discountCents: r.discountCents, productId: r.productId });

function ProgramForm({ program, saving, onSave, onCancel }: { program: PointsProgram | null; saving: boolean; onSave: (json: ReturnType<typeof body>) => void; onCancel: () => void }) {
  const [f, setF] = useState({
    pointsPerReal: String(program?.pointsPerReal ?? 1),
    welcome: program?.welcomePoints ? String(program.welcomePoints) : '',
    validDays: program?.validDays ? String(program.validDays) : '',
    countStoreOrders: program?.countStoreOrders ?? true,
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    onSave({ isActive: true, pointsPerReal: Number(f.pointsPerReal), welcomePoints: Number(f.welcome) || 0, validDays: Number(f.validDays) || null, countStoreOrders: f.countStoreOrders });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t border-zinc-100 pt-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Pontos a cada R$ 1" hint="Sobre os produtos, já com desconto. A entrega não conta.">
          <Input type="number" min={1} max={100} required value={f.pointsPerReal} onChange={(e) => setF((x) => ({ ...x, pointsPerReal: e.target.value }))} />
        </Field>
        <Field label="Bônus no primeiro pedido" hint="Opcional: pontos de boas-vindas.">
          <Input type="number" min={0} max={100000} placeholder="0" value={f.welcome} onChange={(e) => setF((x) => ({ ...x, welcome: e.target.value }))} />
        </Field>
        <Field label="Validade (dias)" hint="Opcional: vencem se o cliente ficar este tempo sem juntar.">
          <Input type="number" min={7} max={1095} placeholder="não vencem" value={f.validDays} onChange={(e) => setF((x) => ({ ...x, validDays: e.target.value }))} />
        </Field>
      </div>
      <Checkbox
        label="Contar também os pedidos lançados pela loja (balcão, mesa, telefone e WhatsApp)"
        checked={f.countStoreOrders}
        onChange={(e) => setF((x) => ({ ...x, countStoreOrders: e.target.checked }))}
      />
      <p className="text-xs text-zinc-500">
        Os pontos entram quando o pedido é concluído e pago (o fiado, quando o cliente paga). Pedidos do iFood, da 99Food e da Quero não contam.
        {!program?.isActive && ' Contam os pedidos feitos a partir de agora. Se o cartão de selos estiver ligado, ele é desligado.'}
      </p>
      <div className="flex gap-2">
        <Button disabled={saving}>{saving ? 'Salvando…' : program?.isActive ? 'Salvar' : 'Ligar os pontos'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function RewardModal({ reward, rate, stores, onClose, onSaved }: { reward: PanelReward | null; rate: number; stores: StoreSummary[]; onClose: () => void; onSaved: (d: PointsData) => void }) {
  const [kind, setKind] = useState<RewardKind>(reward?.kind ?? 'discount');
  const [value, setValue] = useState(reward?.discountCents ? centsToInput(reward.discountCents) : '');
  const [points, setPoints] = useState(reward ? String(reward.points) : '');
  const [storeId, setStoreId] = useState(stores[0]?.id ?? '');
  const [menu, setMenu] = useState<{ storeId: string; menu: Menu } | null>(null);
  const [productId, setProductId] = useState(reward?.productId ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (kind !== 'product' || !storeId) return;
    let alive = true;
    api<Menu>(`/stores/${storeId}/menu`)
      .then((m) => alive && setMenu({ storeId, menu: m }))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [kind, storeId]);

  // pizza, produto por peso e valor na hora não têm preço único
  const categories = (menu?.storeId === storeId ? menu.menu.categories : [])
    .filter((c) => c.kind !== 'pizza')
    .map((c) => ({ ...c, products: c.products.filter((x) => !x.soldByWeight && !x.openPrice && (x.promoPriceCents ?? x.priceCents) > 0) }))
    .filter((c) => c.products.length);
  const product = categories.flatMap((c) => c.products).find((x) => x.id === productId);
  const worth = kind === 'product' ? (product ? (product.promoPriceCents ?? product.priceCents) : 0) : parseBRL(value) || 0;
  const n = Number(points) || 0;
  const spend = Math.ceil((n * 100) / rate);

  async function save() {
    setError('');
    if (kind === 'discount' && worth < 100) return setError('Informe o valor do desconto (a partir de R$ 1,00)');
    if (kind === 'product' && !productId) return setError('Escolha o produto');
    if (n < 1) return setError('Informe quantos pontos custa');
    setSaving(true);
    try {
      onSaved(
        await api<PointsData>(reward ? `/points/rewards/${reward.id}` : '/points/rewards', {
          method: reward ? 'PATCH' : 'POST',
          json: { kind, points: n, discountCents: kind === 'product' ? null : worth || null, productId: kind === 'product' ? productId : null },
          notify: 'Prêmio salvo',
        }),
      );
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!reward || !confirm(`Excluir o prêmio ${reward.label}?`)) return;
    try {
      onSaved(await api<PointsData>(`/points/rewards/${reward.id}`, { method: 'DELETE', notify: 'Prêmio excluído' }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal
      title={reward ? 'Editar prêmio' : 'Novo prêmio'}
      onClose={onClose}
      footer={
        <>
          {reward && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              Excluir
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="O cliente ganha">
          <Select value={kind} onChange={(e) => setKind(e.target.value as RewardKind)}>
            {(Object.keys(KIND) as RewardKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND[k]}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'discount' && (
          <Field label="Valor do desconto (R$)">
            <Input inputMode="decimal" placeholder="10,00" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        {kind === 'free_delivery' && (
          <Field label="Até quanto a loja cobre (R$)" hint="Opcional. Vazio: cobre a taxa inteira, de qualquer bairro.">
            <Input inputMode="decimal" placeholder="sem limite" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        {kind === 'product' && (
          <>
            {stores.length > 1 && (
              <Field label="Loja" hint="O produto é do cardápio de uma loja: o prêmio vale só nela.">
                <Select
                  value={storeId}
                  onChange={(e) => {
                    setStoreId(e.target.value);
                    setProductId('');
                  }}
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Produto" hint="Sai uma unidade grátis; os adicionais são cobrados. Para pizza, use desconto em R$.">
              <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">{menu?.storeId === storeId ? 'Escolha…' : 'Carregando…'}</option>
                {/* produto de outra loja ou fora do cardápio: continua o que está salvo */}
                {reward?.productId && productId === reward.productId && !product && <option value={reward.productId}>{reward.productName}</option>}
                {categories.map((c) => (
                  <optgroup key={c.id} label={c.name}>
                    {c.products.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name} – {formatBRL(x.promoPriceCents ?? x.priceCents)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
          </>
        )}
        <Field label="Custa quantos pontos">
          <Input type="number" min={1} inputMode="numeric" placeholder={worth ? String(Math.ceil((worth * 10 * rate) / 100)) : '100'} value={points} onChange={(e) => setPoints(e.target.value)} />
        </Field>
        {worth > 0 && !n && (
          <button type="button" className="-mt-2 w-fit text-sm font-medium text-zinc-900 underline" onClick={() => setPoints(String(Math.ceil((worth * 10 * rate) / 100)))}>
            Usar {pts(Math.ceil((worth * 10 * rate) / 100))} (devolve 10%)
          </button>
        )}
        {n > 0 && (
          <p className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
            O cliente precisa gastar <strong>{formatBRL(spend)}</strong> para trocar.
            {worth > 0 && kind !== 'free_delivery' && (
              <>
                {' '}
                A loja devolve <strong>{((worth / spend) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</strong> do que ele comprou.
              </>
            )}
            {worth / spend > 0.2 && kind !== 'free_delivery' && <span className="block text-amber-800">É um prêmio alto: o comum é devolver de 5% a 10%.</span>}
          </p>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

function Overview() {
  const [days, setDays] = useState<(typeof PERIODS)[number][0]>('30');
  const [o, setO] = useState<PointsOverview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api<PointsOverview>(`/points/overview?days=${days}`)
      .then((d) => alive && setO(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [days]);

  return (
    <Card title="Resultado">
      <div className="flex flex-col gap-4 text-sm">
        <div className="flex w-fit flex-wrap gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {PERIODS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={days === id}
              onClick={() => setDays(id)}
              className={`rounded-full px-3 py-1 text-sm ${days === id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Alert>{error}</Alert>
        {o && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['Pontos dados', o.given.toLocaleString('pt-BR')],
                  ['Pontos trocados', o.redeemed.toLocaleString('pt-BR')],
                  ['Trocas', String(o.redemptions)],
                  ['Desconto dado', formatBRL(o.discountCents)],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl p-3 ring-1 ring-zinc-200">
                  <dt className="text-xs text-zinc-600">{label}</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-4 sm:grid-cols-2">
              <section>
                <h3 className="mb-1 font-semibold">Prêmios mais trocados</h3>
                {o.top.length === 0 ? (
                  <p className="text-zinc-500">Nenhuma troca no período.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100">
                    {o.top.map((r) => (
                      <li key={r.label} className="flex justify-between gap-3 py-1.5">
                        <span className="min-w-0 break-words">{r.label}</span>
                        <span className="shrink-0 text-zinc-600">
                          {r.count}× · {formatBRL(r.discountCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <h3 className="mb-1 font-semibold">Quem tem mais pontos hoje</h3>
                {o.customers.length === 0 ? (
                  <p className="text-zinc-500">Ninguém juntou pontos ainda.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100">
                    {o.customers.map((c) => (
                      <li key={c.id} className="flex justify-between gap-3 py-1.5">
                        <span className="min-w-0 break-words">
                          {c.name} {c.phone && <span className="text-zinc-500">{formatPhone(c.phone)}</span>}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">{pts(c.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
