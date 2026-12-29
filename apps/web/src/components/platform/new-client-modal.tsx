'use client';

import { useState } from 'react';
import { CityNeighborhoods } from '@/components/city-neighborhoods';
import { StoreForm, type StorePayload } from '@/components/store-form';
import { Alert, Button, Card, Checkbox, Field, Input, Modal, PasswordInput, Textarea } from '@/components/ui';
import { importMenuAs, readMenuFile, type MenuFile } from '@/lib/menu-file';
import { parseMoney } from '@/lib/menu-sheet';
import { SEGMENTS, slugify } from '@/lib/platform';
import { useClients } from '@/lib/reseller';
import { loginLines } from '@/lib/whatsapp';
import { BillingFields } from './billing-modal';

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

interface DayHours {
  open: boolean;
  opensAt: string;
  closesAt: string;
}

/** Dados que já vêm preenchidos (ex.: da Prospecção). */
export interface ClientPrefill {
  businessName: string;
  segment?: string;
  phone?: string;
  notes?: string;
  store?: Partial<StorePayload>;
}

interface Result {
  tenantId: string;
  slug: string;
  ownerEmail: string | null;
  ownerPhone: string | null;
  store: { id: string; name: string };
  emailSent: boolean;
}

/** Senha legível para ditar: sem 0/O/1/l. */
function readablePassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => chars[b % chars.length]).join('');
}

/** cidade e UF da loja, para saber de onde são os bairros marcados */
const place = (s: Pick<StorePayload, 'city' | 'state'>) => `${s.city.trim()}/${s.state}`;

const whatsapp = (phone: string, text: string) => {
  const d = phone.replace(/\D/g, '');
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(text)}`;
};

/**
 * Cadastro completo de um cliente pela plataforma: negócio, dono (com a senha de primeiro acesso
 * que a equipe define) e a primeira loja com endereço, localização, operação e horários.
 */
export function NewClientModal({ prefill, onCreated, onClose, onDone }: { prefill?: ClientPrefill; onCreated?: () => void; onClose: () => void; onDone: () => void }) {
  const { api, base, kind } = useClients();
  const [client, setClient] = useState({
    price: '',
    resellerId: '',
    businessName: prefill?.businessName ?? '',
    slug: slugify(prefill?.businessName ?? ''),
    segment: prefill ? (prefill.segment ?? '') : 'Pizzaria',
    phone: prefill?.phone ?? '',
    ownerName: '',
    ownerEmail: '',
    password: '',
    sendWelcomeEmail: true,
    notes: prefill?.notes ?? '',
  });
  const [slugTouched, setSlugTouched] = useState(false);
  const [hours, setHours] = useState<DayHours[]>(() => WEEKDAYS.map(() => ({ open: false, opensAt: '18:00', closesAt: '23:00' })));
  const [result, setResult] = useState<(Result & { password: string; businessName: string; ownerName: string; phone: string }) | null>(null);
  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState<{ fileName: string; data: MenuFile } | null>(null);
  const [menuError, setMenuError] = useState('');
  const [neighborhoods, setNeighborhoods] = useState<{ place: string; names: string[] }>({ place: '', names: [] });
  const [fee, setFee] = useState('');
  /** o cadastro já valeu; o cardápio entra em seguida e pode falhar sem desfazer o cliente */
  const [imported, setImported] = useState<{ state: 'busy' } | { state: 'done'; products: number; neighborhoods: number } | { state: 'error'; message: string } | null>(null);

  const set = (k: keyof typeof client) => (e: { target: { value: string } }) => setClient((c) => ({ ...c, [k]: e.target.value }));
  const setDay = (i: number, patch: Partial<DayHours>) => setHours((h) => h.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  async function pickMenu(file: File | undefined) {
    if (!file) return;
    setMenu(null);
    setMenuError('');
    try {
      setMenu({ fileName: file.name, data: await readMenuFile(file) });
    } catch (e) {
      setMenuError((e as Error).message);
    }
  }

  async function sendMenu(r: Pick<Result, 'tenantId' | 'store'>, data: MenuFile) {
    setImported({ state: 'busy' });
    try {
      const { accessToken } = await api<{ accessToken: string }>(`${base}/tenants/${r.tenantId}/support-access`, { method: 'POST', json: { reason: 'Importar o cardápio no cadastro' } });
      const s = await importMenuAs(accessToken, r.store.id, data);
      setImported({ state: 'done', products: s.productsCreated, neighborhoods: s.neighborhoodsCreated });
    } catch (e) {
      setImported({ state: 'error', message: (e as Error).message });
    }
  }

  async function submit(store: StorePayload) {
    // validações que o navegador não faz sozinho (os campos ficam fora do <form> da loja só visualmente)
    if (client.businessName.trim().length < 2) throw new Error('Informe o nome do negócio');
    if (!client.slug) throw new Error('Informe o endereço do cardápio');
    if (client.ownerName.trim().length < 2) throw new Error('Informe o nome do dono');
    if (client.phone.replace(/\D/g, '').length < 10) throw new Error('Informe o WhatsApp do responsável com DDD (é o login do dono)');
    if (client.ownerEmail && !client.ownerEmail.includes('@')) throw new Error('O e-mail do dono parece incompleto');
    if (client.password.length < 8) throw new Error('A senha de primeiro acesso precisa de pelo menos 8 caracteres');
    const price = parseMoney(client.price);
    if (price === null) throw new Error('Mensalidade inválida. Exemplo: 149,90');
    const feeCents = parseMoney(fee);
    if (feeCents === null) throw new Error('Taxa de entrega inválida. Exemplo: 5,00');
    // trocou a cidade depois de marcar: os bairros da outra não valem
    const names = neighborhoods.place === place(store) ? neighborhoods.names : [];
    const { pizzaPricing, showInMarketplace, ...rest } = store;
    const r = await api<Result>(`${base}/tenants`, {
      method: 'POST',
      json: {
        businessName: client.businessName,
        slug: client.slug,
        segment: client.segment,
        phone: client.phone,
        ownerName: client.ownerName,
        ownerEmail: client.ownerEmail.trim() || undefined,
        password: client.password,
        sendWelcomeEmail: client.sendWelcomeEmail && !!client.ownerEmail.trim(),
        notes: client.notes || undefined,
        monthlyPriceCents: price,
        resellerId: client.resellerId || undefined,
        store: { ...rest, pizzaPricing, showInMarketplace, phone: store.phone || client.phone || undefined },
        hours: hours.flatMap((d, weekday) => (d.open ? [{ weekday, opensAt: d.opensAt, closesAt: d.closesAt }] : [])),
        neighborhoods: names.length ? { names, feeCents: feeCents ?? null } : undefined,
      },
    });
    setResult({ ...r, password: client.password, businessName: client.businessName, ownerName: client.ownerName, phone: client.phone || store.phone || '' });
    onCreated?.();
    if (menu) void sendMenu(r, menu.data);
  }

  if (result) {
    const loginUrl = `${window.location.origin}/painel/entrar`;
    const message = `Olá, ${result.ownerName.split(' ')[0]}! O painel de ${result.businessName} está pronto.

Acesse: ${loginUrl}
${loginLines(result.ownerEmail, result.ownerPhone)}
Senha de primeiro acesso: ${result.password}

No primeiro acesso, o sistema pede para você criar uma senha só sua. ${imported?.state === 'done' ? 'O cardápio já está cadastrado: confira os itens e os preços.' : 'Depois é só montar o cardápio.'}`;
    return (
      <Modal title="Cliente cadastrado" onClose={onDone} footer={<Button disabled={imported?.state === 'busy'} onClick={onDone}>Concluir</Button>}>
        <div className="flex flex-col gap-3 text-sm">
          <Alert kind="success">
            {result.businessName} foi cadastrado, com a loja &ldquo;{result.store.name}&rdquo;. Envie o acesso ao cliente: no primeiro login, o sistema pede para ele trocar a senha.
          </Alert>
          {imported?.state === 'busy' && <p role="status" className="text-zinc-600">Importando o cardápio…</p>}
          {imported?.state === 'done' && (
            <Alert kind="success">
              Cardápio importado: {imported.products} {imported.products === 1 ? 'produto' : 'produtos'}
              {imported.neighborhoods > 0 && ` e ${imported.neighborhoods} ${imported.neighborhoods === 1 ? 'bairro' : 'bairros'} de entrega`}.
            </Alert>
          )}
          {imported?.state === 'error' && menu && (
            <div className="flex flex-col items-start gap-2">
              <Alert>O cliente foi cadastrado, mas o cardápio não entrou. {imported.message}</Alert>
              <Button variant="ghost" onClick={() => void sendMenu(result, menu.data)}>
                Tentar de novo
              </Button>
            </div>
          )}
          {client.sendWelcomeEmail && result.ownerEmail && (
            <p className={result.emailSent ? 'text-emerald-700' : 'text-amber-700'}>
              {result.emailSent ? `E-mail de boas-vindas enviado para ${result.ownerEmail}.` : 'O e-mail de boas-vindas não foi enviado (SMTP não configurado ou falhou).'}
            </p>
          )}
          <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 font-mono text-xs ring-1 ring-zinc-200">{message}</pre>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}>
              {copied ? 'Copiado!' : 'Copiar mensagem'}
            </Button>
            {result.phone && (
              <a href={whatsapp(result.phone, message)} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
                Abrir no WhatsApp
              </a>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            Faltando algo (bairros de entrega, {imported?.state === 'done' ? 'fotos' : 'cardápio'}, logo)? Use &quot;Acessar painel&quot; na lista de clientes para terminar a configuração junto com ele.
          </p>
        </div>
      </Modal>
    );
  }

  const before = (
    <>
      <Card title="Negócio">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="Nome do negócio" className="sm:col-span-3">
            <Input
              value={client.businessName}
              onChange={(e) => {
                const businessName = e.target.value;
                setClient((c) => ({ ...c, businessName, slug: slugTouched ? c.slug : slugify(businessName) }));
              }}
              placeholder="Pizzaria do Zé"
            />
          </Field>
          <Field label="Endereço do cardápio" className="sm:col-span-3" hint="Só para o link do cardápio online; não é usado no login">
            <Input
              value={client.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setClient((c) => ({ ...c, slug: slugify(e.target.value) }));
              }}
              autoCapitalize="none"
            />
          </Field>
          <Field label="Segmento" className="sm:col-span-3">
            <Input value={client.segment} onChange={set('segment')} list="segmentos" placeholder="Escolha ou digite, ex.: Pizzaria" />
            <datalist id="segmentos">
              {SEGMENTS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="WhatsApp do responsável" className="sm:col-span-3" hint="Também é o login do dono no painel">
            <Input value={client.phone} onChange={set('phone')} inputMode="tel" placeholder="(87) 99999-0000" />
          </Field>
        </div>
      </Card>

      <Card title="Acesso do dono">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome do dono">
            <Input value={client.ownerName} onChange={set('ownerName')} />
          </Field>
          <Field label="E-mail (opcional)" hint="Sem e-mail, o dono entra com o WhatsApp do responsável">
            <Input type="email" value={client.ownerEmail} onChange={set('ownerEmail')} autoCapitalize="none" />
          </Field>
          <Field label="Senha de primeiro acesso" hint="Pelo menos 8 caracteres. No primeiro login, o dono é obrigado a trocar.">
            <PasswordInput value={client.password} onChange={set('password')} autoComplete="new-password" minLength={8} />
          </Field>
          <div className="flex items-start pt-6">
            <Button type="button" variant="ghost" onClick={() => setClient((c) => ({ ...c, password: readablePassword() }))}>
              Gerar senha
            </Button>
          </div>
          <div className="sm:col-span-2">
            <Checkbox
              label="Enviar e-mail de boas-vindas (com link para o dono criar a própria senha)"
              checked={client.sendWelcomeEmail && !!client.ownerEmail.trim()}
              disabled={!client.ownerEmail.trim()}
              onChange={(e) => setClient((c) => ({ ...c, sendWelcomeEmail: e.target.checked }))}
            />
          </div>
        </div>
      </Card>
    </>
  );

  const after = (store: StorePayload) => (
    <>
      <Card title="Bairros de entrega (opcional)">
        <div className="flex flex-col gap-4">
          <CityNeighborhoods
            city={store.city}
            state={store.state}
            value={neighborhoods.place === place(store) ? neighborhoods.names : []}
            onChange={(names) => setNeighborhoods({ place: place(store), names })}
          />
          <Field label="Taxa para os marcados (R$)" hint="Sem taxa, os bairros entram desativados até a loja definir o valor." className="sm:max-w-sm">
            <Input inputMode="decimal" placeholder="ex.: 5,00" value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
        </div>
      </Card>
      <Card title="Horário de funcionamento">
        <div className="flex flex-col gap-2">
          {hours.map((d, i) => (
            <div key={i} className="flex flex-wrap items-center gap-3">
              <div className="w-28">
                <Checkbox label={WEEKDAYS[i]} checked={d.open} onChange={(e) => setDay(i, { open: e.target.checked })} />
              </div>
              <Input type="time" value={d.opensAt} disabled={!d.open} onChange={(e) => setDay(i, { opensAt: e.target.value })} className="w-32" aria-label={`${WEEKDAYS[i]}: abre`} />
              <span className="text-sm text-zinc-500">às</span>
              <Input type="time" value={d.closesAt} disabled={!d.open} onChange={(e) => setDay(i, { closesAt: e.target.value })} className="w-32" aria-label={`${WEEKDAYS[i]}: fecha`} />
              {i === hours.findIndex((h) => h.open) && (
                <button type="button" className="text-xs text-zinc-600 underline" onClick={() => setHours((h) => h.map((x) => (x.open ? { ...x, opensAt: d.opensAt, closesAt: d.closesAt } : x)))}>
                  usar em todos os dias marcados
                </button>
              )}
            </div>
          ))}
          <p className="text-xs text-zinc-500">Fechar depois da meia-noite: coloque o horário menor (ex.: 18:00 às 02:00). Dá para ajustar depois no painel.</p>
        </div>
      </Card>
      <Card title="Cardápio (opcional)">
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="text-zinc-600">Envie o arquivo .json do cardápio ou a planilha CSV no nosso modelo. Os produtos entram junto com o cadastro.</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center rounded-lg px-4 py-2 font-medium text-zinc-700 ring-1 ring-zinc-300 focus-within:ring-2 focus-within:ring-zinc-900 hover:bg-zinc-50">
              {menu ? 'Trocar arquivo' : 'Escolher arquivo'}
              <input
                type="file"
                accept=".json,.csv,.txt,.tsv,application/json,text/csv"
                className="sr-only"
                onChange={(e) => {
                  void pickMenu(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {menu && (
              <button type="button" className="text-zinc-600 underline" onClick={() => setMenu(null)}>
                Tirar
              </button>
            )}
          </div>
          {menuError && <Alert>{menuError}</Alert>}
          {menu && (
            <p role="status" className="text-zinc-900">
              {menu.fileName}: {menu.data.rows.length} {menu.data.rows.length === 1 ? 'item' : 'itens'} em {new Set(menu.data.rows.map((r) => r.category)).size} categorias
              {menu.data.neighborhoods.length > 0 && ` e ${menu.data.neighborhoods.length} bairros`}.
            </p>
          )}
          {menu?.data.notes.map((n) => (
            <p key={n} className="text-xs text-amber-800">
              {n}
            </p>
          ))}
        </div>
      </Card>
      <Card title="Mensalidade">
        <BillingFields price={client.price} resellerId={client.resellerId} onPrice={(price) => setClient((c) => ({ ...c, price }))} onReseller={(resellerId) => setClient((c) => ({ ...c, resellerId }))} />
      </Card>
      <Card title="Observações internas">
        <Textarea className="w-full" value={client.notes} onChange={set('notes')} rows={2} placeholder={kind === 'platform' ? 'Só a equipe da plataforma vê (ex.: plano combinado, quem indicou)' : 'O cliente não vê. A equipe da plataforma pode ver.'} />
      </Card>
    </>
  );

  return (
    <Modal title="Novo cliente" onClose={onClose} wide>
      <StoreForm initial={{ name: 'Loja principal', slug: 'principal', ...prefill?.store }} submitLabel="Cadastrar cliente" onSubmit={submit} before={before} after={after} />
    </Modal>
  );
}
