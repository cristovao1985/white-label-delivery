'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input } from '@/components/ui';
import { centsToInput, parseBRL, type Store } from '@/lib/api';
import { DEFAULT_PAYMENTS, PAYMENT_LABELS, STORE_PAYMENTS, VOUCHER_BRANDS } from '@/lib/payments';
import { ALERT_SOUNDS, playOrderSound, unlockSound, type AlertSound } from '@/lib/order-sound';

export type StorePayload = Omit<Store, 'id' | 'isOpenNow' | 'openingHours' | 'specialHours' | 'isPaused' | 'isActive'>;

/**
 * Coordenadas de um link do Google Maps colado:
 * ".../@-8.41,-37.05,17z", "?q=-8.41,-37.05", "!3d-8.41!4d-37.05" ou só "-8.41, -37.05".
 */
export function parseMapsLink(text: string): { latitude: number; longitude: number } | null {
  const t = decodeURIComponent(text.trim());
  const patterns = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
    /[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
    /^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (!m) continue;
    const latitude = Number(m[1]);
    const longitude = Number(m[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { latitude, longitude };
  }
  return null;
}

/** Coordenadas aproximadas pelo endereço (OpenStreetMap). Confira no mapa: pode cair no meio da rua ou no bairro. */
async function geocode(f: Pick<StorePayload, 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'zipCode'>) {
  const tries = [
    `${f.street}, ${f.number}, ${f.neighborhood}, ${f.city}, ${f.state}, Brasil`,
    `${f.street}, ${f.city}, ${f.state}, Brasil`,
    `${f.zipCode}, ${f.city}, ${f.state}, Brasil`,
  ];
  for (const q of tries) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { 'Accept-Language': 'pt-BR' } }).then((r) => r.json()).catch(() => null);
    if (Array.isArray(r) && r[0]) return { latitude: Number(Number(r[0].lat).toFixed(6)), longitude: Number(Number(r[0].lon).toFixed(6)) };
  }
  return null;
}

const EMPTY: StorePayload = {
  name: '',
  slug: '',
  phone: '',
  zipCode: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  latitude: 0,
  longitude: 0,
  timezone: 'America/Sao_Paulo',
  acceptsDelivery: true,
  acceptsPickup: true,
  acceptsDineIn: false,
  deliveryTimeMin: 30,
  deliveryTimeMax: 60,
  pickupTimeMin: 15,
  pickupTimeMax: 30,
  minOrderCents: 0,
  pizzaPricing: 'highest',
  showInMarketplace: false,
  acceptsScheduled: false,
  dailyOrderNumbers: false,
  autoPrepareCatalog: false,
  autoPrepareManual: true,
  useWaiters: false,
  acceptsTab: false,
  paymentMethods: DEFAULT_PAYMENTS,
  voucherBrands: [],
  autoFinishOrders: false,
  askReview: true,
  alertSound: 'chime',
  alertRepeat: false,
  serviceFeePercent: null,
  waiterPayMode: 'service_fee',
  staffCommissionPercent: null,
};

export function StoreForm({
  initial,
  submitLabel,
  onSubmit,
  before,
  after,
}: {
  initial?: Partial<StorePayload>;
  submitLabel: string;
  onSubmit: (data: StorePayload) => Promise<void>;
  /** blocos extras antes/depois dos dados da loja (ex.: cadastro de cliente pela plataforma) */
  before?: ReactNode;
  after?: ReactNode | ((store: StorePayload) => ReactNode);
}) {
  // só os campos que a API aceita (o GET da loja traz campos extras como id e horários)
  const [form, setForm] = useState<StorePayload>(() => {
    const base = { ...EMPTY };
    for (const k of Object.keys(EMPTY) as (keyof StorePayload)[]) {
      if (initial?.[k] !== undefined && initial[k] !== null) (base as Record<string, unknown>)[k] = initial[k];
    }
    return base;
  });
  const [minOrder, setMinOrder] = useState(centsToInput(initial?.minOrderCents ?? 0));
  const [feeOn, setFeeOn] = useState(initial?.serviceFeePercent != null);
  const [feePct, setFeePct] = useState(String(initial?.serviceFeePercent ?? 10).replace('.', ','));
  const [staffOn, setStaffOn] = useState(initial?.staffCommissionPercent != null);
  const [staffPct, setStaffPct] = useState(String(initial?.staffCommissionPercent ?? 5).replace('.', ','));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locInfo, setLocInfo] = useState('');
  const [mapsLink, setMapsLink] = useState('');

  const set = <K extends keyof StorePayload>(k: K, v: StorePayload[K]) => setForm((f) => ({ ...f, [k]: v }));
  const text = (k: keyof StorePayload) => ({
    value: String(form[k] ?? ''),
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as never),
  });
  const num = (k: keyof StorePayload) => ({
    type: 'number',
    value: String(form[k] ?? ''),
    onChange: (e: { target: { value: string } }) => set(k, Number(e.target.value) as never),
  });

  async function lookupCep() {
    const cep = form.zipCode.replace(/\D/g, '');
    if (cep.length !== 8) return;
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`).then((r) => r.json()).catch(() => null);
    if (!r || r.erro) return;
    setForm((f) => ({
      ...f,
      street: r.logradouro || f.street,
      neighborhood: r.bairro || f.neighborhood,
      city: r.localidade || f.city,
      state: r.uf || f.state,
    }));
  }

  async function fillFromAddress() {
    setError('');
    setLocInfo('');
    if (!form.street || !form.city || !form.state) return setError('Preencha rua, cidade e UF para buscar a localização');
    setLocating(true);
    const pos = await geocode(form);
    setLocating(false);
    if (!pos) return setError('Não achei esse endereço no mapa. Cole um link do Google Maps ou informe a latitude e a longitude.');
    setForm((f) => ({ ...f, ...pos }));
    setLocInfo('Localização aproximada encontrada. Confira no mapa se o ponto está na loja.');
  }

  function fillFromLink(value: string) {
    setMapsLink(value);
    if (!value.trim()) return;
    const pos = parseMapsLink(value);
    if (pos) {
      setForm((f) => ({ ...f, ...pos }));
      setLocInfo('Localização copiada do link.');
      setError('');
    } else if (/goo\.gl|maps\.app/.test(value)) {
      setError('Link curto do Google Maps: abra o link no navegador e copie o endereço completo da barra (ele tem as coordenadas).');
    }
  }

  function fillMyLocation() {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setForm((f) => ({ ...f, latitude: pos.coords.latitude, longitude: pos.coords.longitude })),
      () => setError('Não foi possível obter sua localização'),
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaved('');
    if (!form.latitude && !form.longitude) {
      setError('Informe a localização da loja (latitude e longitude)');
      return;
    }
    const fee = Number(feePct.replace(',', '.'));
    if (feeOn && !(fee >= 0.5 && fee <= 30)) {
      setError('Taxa de serviço: informe um percentual entre 0,5 e 30');
      return;
    }
    const commission = Number(staffPct.replace(',', '.'));
    if (staffOn && !(commission >= 0.1 && commission <= 50)) {
      setError('Comissão da equipe: informe um percentual entre 0,1 e 50');
      return;
    }
    if (!form.paymentMethods?.length) {
      setError('Formas de pagamento: marque pelo menos uma');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        serviceFeePercent: feeOn ? Math.round(fee * 100) / 100 : null,
        staffCommissionPercent: staffOn ? Math.round(commission * 100) / 100 : null,
        phone: form.phone || undefined,
        complement: form.complement || undefined,
        minOrderCents: parseBRL(minOrder),
      } as StorePayload;
      await onSubmit(payload);
      setSaved('Salvo!');
      // o menu Garçons aparece/some conforme as lojas
      window.dispatchEvent(new Event('dwl:stores-changed'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {before}
      <Card title="Dados da loja">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nome" className="sm:col-span-2">
            <Input required {...text('name')} />
          </Field>
          <Field label="Identificador (URL)" hint="ex.: centro">
            <Input required pattern="[a-z0-9\-]+" {...text('slug')} />
          </Field>
          <Field label="Telefone / WhatsApp">
            <Input {...text('phone')} />
          </Field>
        </div>
      </Card>

      <Card title="Endereço">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="CEP" className="sm:col-span-2">
            <Input required {...text('zipCode')} onBlur={lookupCep} placeholder="00000-000" />
          </Field>
          <Field label="Rua" className="sm:col-span-4">
            <Input required {...text('street')} />
          </Field>
          <Field label="Número" className="sm:col-span-1">
            <Input required {...text('number')} />
          </Field>
          <Field label="Complemento" className="sm:col-span-2">
            <Input {...text('complement')} />
          </Field>
          <Field label="Bairro" className="sm:col-span-3">
            <Input required {...text('neighborhood')} />
          </Field>
          <Field label="Cidade" className="sm:col-span-4">
            <Input required {...text('city')} />
          </Field>
          <Field label="UF" className="sm:col-span-2">
            <Input required maxLength={2} {...text('state')} onChange={(e) => set('state', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Latitude" className="sm:col-span-2">
            <Input required step="any" {...num('latitude')} />
          </Field>
          <Field label="Longitude" className="sm:col-span-2">
            <Input required step="any" {...num('longitude')} />
          </Field>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={fillFromAddress} disabled={locating}>
              {locating ? 'Buscando…' : 'Buscar pelo endereço'}
            </Button>
            <Button type="button" variant="ghost" onClick={fillMyLocation}>
              Usar minha localização
            </Button>
          </div>
          <Field label="Ou cole um link do Google Maps" className="sm:col-span-6" hint="No Google Maps, procure a loja, toque em Compartilhar e cole aqui o link completo (ou as coordenadas).">
            <Input value={mapsLink} onChange={(e) => fillFromLink(e.target.value)} placeholder="https://www.google.com/maps/place/..." />
          </Field>
          {locInfo && <p className="text-sm text-emerald-700 sm:col-span-6">{locInfo}</p>}
          {!!(form.latitude || form.longitude) && (
            <a
              className="text-sm text-brand underline sm:col-span-6"
              target="_blank"
              rel="noreferrer"
              href={`https://www.google.com/maps?q=${form.latitude},${form.longitude}`}
            >
              Conferir no mapa
            </a>
          )}
        </div>
      </Card>

      <Card title="Operação">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-6">
            <Checkbox label="Entrega" checked={form.acceptsDelivery} onChange={(e) => set('acceptsDelivery', e.target.checked)} />
            <Checkbox label="Retirada no balcão" checked={form.acceptsPickup} onChange={(e) => set('acceptsPickup', e.target.checked)} />
            <Checkbox label="Consumo no local" checked={form.acceptsDineIn} onChange={(e) => set('acceptsDineIn', e.target.checked)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-5">
            <Field label="Entrega: mín. (min)">
              <Input min={0} {...num('deliveryTimeMin')} />
            </Field>
            <Field label="Entrega: máx. (min)">
              <Input min={0} {...num('deliveryTimeMax')} />
            </Field>
            <Field label="Retirada: mín. (min)">
              <Input min={0} {...num('pickupTimeMin')} />
            </Field>
            <Field label="Retirada: máx. (min)">
              <Input min={0} {...num('pickupTimeMax')} />
            </Field>
            <Field label="Pedido mínimo (R$)">
              <Input inputMode="decimal" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="0,00" />
            </Field>
            <Field label="Item com mais de um sabor (meio a meio)" className="sm:col-span-5" hint="Vale para as categorias com tamanhos e sabores: pizza, sorvete…">
              <select
                value={form.pizzaPricing ?? 'highest'}
                onChange={(e) => set('pizzaPricing', e.target.value as 'highest' | 'average')}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="highest">Cobrar pelo sabor mais caro</option>
                <option value="average">Cobrar pela média dos sabores</option>
              </select>
            </Field>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox
                label="Aceitar pedidos agendados"
                checked={form.acceptsScheduled ?? false}
                onChange={(e) => set('acceptsScheduled', e.target.checked)}
              />
              <span className="pl-6 text-xs text-zinc-500">
                O cliente escolhe o dia e o horário (até 7 dias, dentro do funcionamento), inclusive com a loja fechada. O pedido chega na hora com o horário marcado.
              </span>
            </div>
            <div className="flex flex-col gap-2 rounded-xl bg-zinc-50 p-3 sm:col-span-5">
              <span className="text-sm font-medium text-zinc-800">Ao receber o pedido</span>
              <div className="flex flex-col gap-1">
                <Checkbox
                  label="Pedido do cardápio (app) vai direto para preparo"
                  checked={form.autoPrepareCatalog ?? false}
                  onChange={(e) => set('autoPrepareCatalog', e.target.checked)}
                />
                <span className="pl-6 text-xs text-zinc-500">
                  Sem esperar o atendente aceitar: o pedido entra em Em preparo e a cozinha já pode imprimir. Desmarcado, ele fica em Novos até alguém
                  aceitar. Pedido agendado sempre espera o aceite.
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <Checkbox
                  label="Pedido lançado pelo atendente vai direto para preparo"
                  checked={form.autoPrepareManual ?? true}
                  onChange={(e) => set('autoPrepareManual', e.target.checked)}
                />
                <span className="pl-6 text-xs text-zinc-500">
                  É o padrão do Novo pedido (balcão, mesa, telefone, WhatsApp, iFood…). O atendente ainda pode mudar em cada pedido.
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Som de pedido novo">
                  <select
                    value={form.alertSound ?? 'chime'}
                    onChange={(e) => set('alertSound', e.target.value as AlertSound)}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    {ALERT_SOUNDS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button type="button" variant="ghost" onClick={() => unlockSound().then((ok) => ok && playOrderSound(form.alertSound ?? 'chime'))}>
                  Ouvir
                </Button>
              </div>
              <div className="flex flex-col gap-1">
                <Checkbox
                  label="Repetir o som até o pedido ser aceito"
                  checked={form.alertRepeat ?? false}
                  onChange={(e) => set('alertRepeat', e.target.checked)}
                />
                <span className="pl-6 text-xs text-zinc-500">
                  O som toca de novo a cada 6 segundos enquanto houver pedido em Novos, até alguém aceitar (ir para preparo). Vale para o painel aberto em
                  qualquer tela; cada aparelho ainda pode desligar o som no quadro de pedidos.
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-2 rounded-xl bg-zinc-50 p-3 sm:col-span-5">
              <span className="text-sm font-medium text-zinc-800">Garçons e taxa de serviço</span>
              <div className="flex flex-col gap-1">
                <Checkbox label="Usar garçons" checked={form.useWaiters ?? false} onChange={(e) => set('useWaiters', e.target.checked)} />
                <span className="pl-6 text-xs text-zinc-500">
                  Nos pedidos de Mesa/comanda aparece o campo Garçom, e o menu Garçons (cadastro e acerto) fica disponível. Desmarcado, nada muda.
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Checkbox label="Cobrar taxa de serviço nos pedidos de mesa" checked={feeOn} onChange={(e) => setFeeOn(e.target.checked)} />
                  {feeOn && (
                    <span className="flex items-center gap-1 text-sm">
                      <Input inputMode="decimal" value={feePct} onChange={(e) => setFeePct(e.target.value)} className="w-20" aria-label="Percentual da taxa" />%
                    </span>
                  )}
                </div>
                <span className="pl-6 text-xs text-zinc-500">
                  Calculada sobre os itens (com desconto), só em Mesa/comanda lançada no painel. O atendente pode tirar em cada pedido, se o cliente não quiser pagar.
                </span>
              </div>
              {form.useWaiters && (
                <Field label="Como o garçom recebe" hint={form.waiterPayMode === 'commission' ? 'Cada garçom tem o seu percentual no cadastro (padrão 10%), sobre as vendas dele.' : 'O garçom recebe o valor da taxa de serviço cobrada nos pedidos dele.'}>
                  <select
                    value={form.waiterPayMode ?? 'service_fee'}
                    onChange={(e) => set('waiterPayMode', e.target.value as 'service_fee' | 'commission')}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="service_fee">A taxa de serviço dos pedidos dele</option>
                    <option value="commission">Comissão sobre as vendas dele</option>
                  </select>
                </Field>
              )}
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox label="Pagar comissão para quem lança os pedidos" checked={staffOn} onChange={(e) => setStaffOn(e.target.checked)} />
                {staffOn && (
                  <span className="flex items-center gap-1 text-sm">
                    <Input inputMode="decimal" value={staffPct} onChange={(e) => setStaffPct(e.target.value)} className="w-20" aria-label="Percentual da comissão da equipe" />%
                  </span>
                )}
              </div>
              <span className="pl-6 text-xs text-zinc-500">
                Para atendente de balcão e caixa: cada pessoa ganha sobre os itens que ela mesma lançou com o próprio login. O valor aparece em Relatórios. Desmarcado, o relatório mostra só as vendas.
              </span>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox label="Vender fiado (pagar depois)" checked={form.acceptsTab ?? false} onChange={(e) => set('acceptsTab', e.target.checked)} />
              <span className="pl-6 text-xs text-zinc-500">
                Aparece a forma de pagamento Fiado no Novo pedido (ex.: funcionário que desconta no salário). O que ficou em aberto e a baixa ficam em Clientes e fiado.
              </span>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox label="Finalizar pedidos automaticamente após 24 horas" checked={form.autoFinishOrders ?? false} onChange={(e) => set('autoFinishOrders', e.target.checked)} />
              <span className="pl-6 text-xs text-zinc-500">
                Pedido em aberto há mais de 24 horas é concluído sozinho e sai da tela. Nada é apagado: ele fica no Histórico. Se não foi pago, continua como “a receber”.
              </span>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox label="Pedir avaliação pelo WhatsApp quando o pedido for concluído" checked={form.askReview ?? true} onChange={(e) => set('askReview', e.target.checked)} />
              <span className="pl-6 text-xs text-zinc-500">
                O plugin do WhatsApp manda o link da avaliação na conversa do cliente. A janela da Oxe precisa estar aberta. Pedidos do iFood, da 99Food e da Quero ficam de fora.
              </span>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox
                label="Número do pedido recomeça todo dia"
                checked={form.dailyOrderNumbers ?? false}
                onChange={(e) => set('dailyOrderNumbers', e.target.checked)}
              />
              <span className="pl-6 text-xs text-zinc-500">
                O primeiro pedido do dia é o #1, depois #2, #3… O dia vira às 5h da manhã: pedido de madrugada ainda conta no dia anterior. Desmarcado, a numeração segue sem parar.
              </span>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-5">
              <Checkbox
                label="Aparecer no marketplace"
                checked={form.showInMarketplace ?? false}
                onChange={(e) => set('showInMarketplace', e.target.checked)}
              />
              <span className="pl-6 text-xs text-zinc-500">
                A loja aparece na busca da cidade na página inicial da plataforma. O pedido continua no seu catálogo, com a sua marca.
              </span>
            </div>
          </div>
        </div>
      </Card>

      <Card title="Formas de pagamento">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-sm text-zinc-600">O que a loja aceita. O cliente vê no cardápio antes de montar o pedido e, ao finalizar, só aparecem as marcadas. O robô do WhatsApp responde por aqui também.</span>
            <Chips
              options={STORE_PAYMENTS.map((p) => [p, PAYMENT_LABELS[p]] as const)}
              value={form.paymentMethods ?? []}
              onChange={(v) => set('paymentMethods', v)}
            />
          </div>
          {form.paymentMethods?.includes('voucher') && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-zinc-800">Quais vales a sua maquininha aceita?</span>
              <Chips options={VOUCHER_BRANDS.map((b) => [b, b] as const)} value={form.voucherBrands ?? []} onChange={(v) => set('voucherBrands', v)} />
              <span className="text-xs text-zinc-500">
                O cliente escolhe uma delas no pedido, e o entregador já sabe qual maquininha levar. Sem nenhuma marcada, ele só escolhe Vale-refeição.
              </span>
            </div>
          )}
        </div>
      </Card>

      {typeof after === 'function' ? after(form) : after}
      <Alert>{error}</Alert>
      <Alert kind="success">{saved}</Alert>
      <div>
        <Button disabled={saving}>{saving ? 'Salvando…' : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Botões de marcar: pode escolher vários. */
function Chips<T extends string>({ options, value, onChange }: { options: (readonly [T, string])[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([id, label]) => {
        const on = value.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== id) : [...value, id])}
            className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'border-selected bg-selected text-selected-contrast' : 'border-zinc-300 text-zinc-600 hover:bg-zinc-100'}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
