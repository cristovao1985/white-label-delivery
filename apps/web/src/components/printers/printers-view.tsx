'use client';

import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { SwitchRow } from '@/components/orders/order-list';
import { Alert, Button, Card, Select } from '@/components/ui';
import { api, type Category, type StoreSummary } from '@/lib/api';
import { autoPrintSince, setAutoPrint } from '@/lib/auto-print';
import { STATIONS, STATION_LABEL, type CategoryStation, type KitchenStation } from '@/lib/kitchen';
import { useCan } from '@/lib/permissions';
import { NoProgram, PROGRAM_URL, PROGRAM_VERSION, ROLES, ROLE_LABEL, programState, readSetup, saveSetup, sendTo, stationRole, type PrinterRole, type PrinterSetup, type ProgramState } from '@/lib/printers';

const EMPTY: PrinterSetup = { printers: {}, paper: {}, fullCopy: true };
/** não são impressoras de papel */
const VIRTUAL = /pdf|xps|fax|onenote|anydesk|teamviewer/i;

const testHtml = (role: PrinterRole, printer: string) => {
  const box = document.createElement('p');
  box.textContent = printer;
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.35 Arial,Helvetica,sans-serif;color:#000;background:#fff;text-align:center}p{margin:0}.big{font-size:30px;font-weight:900}hr{border:0;border-top:2px dashed #000;margin:3mm 0}.row{display:flex;justify-content:space-between}</style></head><body>
  <p>Impressão de teste</p><p class="big">${ROLE_LABEL[role]}</p><hr>${box.outerHTML}<p class="row"><span>Esquerda</span><span>Direita</span></p><p>Açaí, pão, maçã e coração</p><hr></body></html>`;
};

/** Como é o aviso do Windows e onde clicar: sem ver antes, muita gente desiste aqui. */
function WindowsWarning() {
  const mark = 'rounded bg-white px-1.5 py-0.5 font-semibold text-[#0b4a8f] ring-2 ring-amber-300';
  return (
    <figure className="mt-2 grid gap-2 sm:grid-cols-2">
      {[
        { n: 1, body: <span className={mark}>Mais informações</span>, note: 'Clique em Mais informações' },
        { n: 2, body: <span className={mark}>Executar assim mesmo</span>, note: 'Depois, em Executar assim mesmo' },
      ].map((s) => (
        <div key={s.n}>
          <div aria-hidden className="flex h-24 flex-col justify-between rounded-lg bg-[#0b4a8f] p-3 text-xs text-white">
            <span className="text-sm">O Windows protegeu o computador</span>
            <span className={s.n === 2 ? 'text-right' : ''}>{s.body}</span>
          </div>
          <p className="mt-1 text-sm text-zinc-700">
            {s.n}. {s.note}
          </p>
        </div>
      ))}
    </figure>
  );
}

/** Impressoras deste computador: a do caixa e a de cada setor, o que vai para onde e a impressão dos pedidos. */
export function PrintersView() {
  const editsMenu = useCan()('menu');
  const [setup, setSetup] = useState<PrinterSetup | null>(null);
  const [state, setState] = useState<ProgramState | null>(null);
  const [windows, setWindows] = useState(true);
  const [searching, setSearching] = useState(false);
  const [missing, setMissing] = useState(false);
  const [tests, setTests] = useState<Partial<Record<PrinterRole, { busy?: boolean; ok?: boolean; text?: string }>>>({});
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [auto, setAuto] = useState(false);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState('');

  async function connect() {
    setSearching(true);
    setMissing(false);
    try {
      setState(await programState());
      const cur = readSetup() ?? EMPTY;
      saveSetup(cur);
      setSetup(cur);
    } catch (e) {
      setState(null);
      if (e instanceof NoProgram) setMissing(true);
      else setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    const saved = readSetup();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- só existe no navegador
    setSetup(saved);
    setWindows(/Windows/.test(navigator.userAgent));
    if (saved) void connect();
    api<StoreSummary[]>('/stores')
      .then((l) => {
        const active = l.filter((s) => s.isActive);
        setStores(active);
        setStoreId(active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- escolha guardada neste computador
    setAuto(!!autoPrintSince(storeId));
    if (!editsMenu) return;
    api<{ categories: Category[] }>(`/stores/${storeId}/menu`)
      .then((m) => alive && setCategories(m.categories))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [storeId, editsMenu]);

  function save(next: PrinterSetup) {
    const had = STATIONS.some((s) => setup?.printers[s]);
    const has = STATIONS.some((s) => next.printers[s]);
    saveSetup(next);
    setSetup(next);
    // passou a dividir por setor: começa do próximo pedido, sem repetir o que já saiu inteiro
    if (!had && has) for (const s of stores ?? []) if (autoPrintSince(s.id)) setAutoPrint(s.id, true);
  }
  const choose = (role: PrinterRole, name: string) => {
    if (!setup) return;
    const paper = { ...setup.paper };
    if (name && !paper[name]) paper[name] = /58/.test(name) ? 58 : 80;
    save({ ...setup, paper, printers: { ...setup.printers, [role]: name || undefined } });
    setTests((t) => ({ ...t, [role]: undefined }));
  };
  async function test(role: PrinterRole) {
    setTests((t) => ({ ...t, [role]: { busy: true } }));
    try {
      await sendTo(role, 'Teste', testHtml(role, setup?.printers[role] ?? ''));
      setTests((t) => ({ ...t, [role]: { ok: true, text: 'Enviado. Confira o papel.' } }));
    } catch (e) {
      setTests((t) => ({ ...t, [role]: { ok: false, text: (e as Error).message } }));
      if (e instanceof NoProgram) {
        setState(null);
        setMissing(true);
      }
    }
  }
  async function moveCategory(c: Category, station: CategoryStation) {
    setCategories((l) => l?.map((x) => (x.id === c.id ? { ...x, kitchenStation: station } : x)) ?? null);
    try {
      await api(`/categories/${c.id}`, { method: 'PATCH', json: { kitchenStation: station } });
    } catch (e) {
      setCategories((l) => l?.map((x) => (x.id === c.id ? c : x)) ?? null);
      setError((e as Error).message);
    }
  }

  const real = state?.impressoras.filter((i) => !VIRTUAL.test(i.nome)) ?? [];
  const anyStation = STATIONS.some((s) => setup?.printers[s]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <header>
        <h1 className="text-xl font-semibold md:text-2xl">Impressoras</h1>
        <p className="mt-1 text-zinc-700">Cada pedido sai na impressora certa, sem abrir janela. Configure no computador que tem as impressoras.</p>
      </header>
      {error && <Alert>{error}</Alert>}

      {!windows ? (
        <Card>
          <p className="text-zinc-800">Abra esta página no computador com Windows que tem as impressoras. Os pedidos lançados neste aparelho saem lá.</p>
        </Card>
      ) : !state ? (
        <Card title="Conectar este computador">
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-zinc-800">
            <li>
              Baixe o programa <strong>Oxe Impressão</strong>. Se o navegador disser que o arquivo não é comum, escolha <strong>Manter</strong>.
            </li>
            <li>
              Abra o arquivo baixado. O Windows pode mostrar um aviso azul, porque o programa é novo:
              <WindowsWarning />
            </li>
            <li>
              Responda <strong>Sim</strong> para abrir junto com o Windows. O programa fica perto do relógio. Não apague o arquivo baixado.
            </li>
            <li>
              Volte aqui e clique em <strong>Conectar</strong>. Se o navegador pedir acesso, clique em <strong>Permitir</strong>.
            </li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={PROGRAM_URL} download className="rounded-lg px-4 py-2 text-sm font-medium ring-1 ring-zinc-300 hover:bg-zinc-50">
              Baixar o programa
            </a>
            <Button disabled={searching} onClick={() => void connect()}>
              {searching ? 'Procurando…' : 'Conectar'}
            </Button>
          </div>
          {missing && (
            <div className="mt-4">
              <Alert>
                {'Não encontramos o programa. Veja se o ícone dele está perto do relógio.\nSe o antivírus bloqueou, libere o Oxe-Impressao nele ou fale com a Oxe.\nSe você bloqueou o acesso, clique no ícone ao lado do endereço do site, libere e tente de novo.'}
              </Alert>
            </div>
          )}
        </Card>
      ) : (
        <>
          {state.versao !== PROGRAM_VERSION && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <span>Há uma versão nova do Oxe Impressão. Feche a atual, perto do relógio, e abra a nova.</span>
              <a href={PROGRAM_URL} download className="font-medium underline">
                Baixar
              </a>
            </div>
          )}
          <Card title="Qual impressora fica em cada lugar">
            {!real.length && <Alert kind="info">Nenhuma impressora instalada neste Windows. Instale a impressora e clique em Procurar de novo.</Alert>}
            <ul className="flex flex-col divide-y divide-zinc-200">
              {ROLES.map((role) => {
                const cur = setup?.printers[role] ?? '';
                const gone = !!cur && !state.impressoras.some((i) => i.nome === cur);
                const t = tests[role];
                return (
                  <li key={role} className="grid gap-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[10rem_minmax(0,1fr)_auto_auto] md:items-center">
                    <label htmlFor={`imp-${role}`} className="font-medium">
                      {ROLE_LABEL[role]}
                    </label>
                    <Select id={`imp-${role}`} value={cur} onChange={(e) => choose(role, e.target.value)} className="w-full">
                      <option value="">{role === 'cashier' ? 'Pela janela do navegador' : 'Sem impressora'}</option>
                      {gone && <option value={cur}>{cur} (não encontrada)</option>}
                      {real.map((i) => (
                        <option key={i.nome} value={i.nome}>
                          {i.nome}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label={`Largura do papel: ${ROLE_LABEL[role]}`}
                      value={(cur && setup?.paper[cur]) || 80}
                      disabled={!cur}
                      onChange={(e) => setup && save({ ...setup, paper: { ...setup.paper, [cur]: e.target.value === '58' ? 58 : 80 } })}
                    >
                      <option value={80}>80 mm</option>
                      <option value={58}>58 mm</option>
                    </Select>
                    <Button variant="ghost" disabled={!cur || gone || t?.busy} onClick={() => void test(role)}>
                      {t?.busy ? 'Enviando…' : 'Testar'}
                    </Button>
                    {(gone || t?.text) && (
                      <p role="status" className={`text-sm md:col-span-3 md:col-start-2 ${gone || !t?.ok ? 'text-red-700' : 'text-emerald-800'}`}>
                        {gone ? 'Esta impressora não está mais instalada. Escolha outra.' : t?.text}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-sm text-zinc-700">Só impressora térmica de cupom. No caixa saem a conta, a comanda da mesa, a rota de entrega e o fechamento.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="ghost" disabled={searching} onClick={() => void connect()}>
                {searching ? 'Procurando…' : 'Procurar de novo'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  if (!confirm('Parar de usar as impressoras deste computador? A impressão volta para a janela do navegador.')) return;
                  saveSetup(null);
                  setSetup(null);
                  setState(null);
                }}
              >
                Parar de usar aqui
              </Button>
            </div>
          </Card>

          {stores && stores.length > 1 && (
            <Select value={storeId} aria-label="Loja" onChange={(e) => setStoreId(e.target.value)}>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}

          <Card title="Impressão dos pedidos">
            <div className="-mx-3">
              <SwitchRow
                icon={<Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                label="Imprimir sozinho neste computador"
                note={
                  anyStation
                    ? 'Quando o pedido entra em preparo, cada setor recebe a sua parte. Deixe o painel aberto. Ligue em um computador só.'
                    : 'Sem impressora nos setores, o pedido sai inteiro no caixa.'
                }
                checked={auto}
                disabled={!storeId}
                onChange={() => setAuto(!!setAutoPrint(storeId, !auto))}
              />
              {anyStation && (
                <SwitchRow
                  icon={<Printer aria-hidden strokeWidth={1.75} className="h-4 w-4" />}
                  label="Entrega e retirada também saem inteiras no caixa"
                  note={setup?.printers.cashier ? 'Com o endereço, o valor e o QR Code do entregador.' : 'Escolha antes a impressora do caixa.'}
                  checked={!!setup?.fullCopy && !!setup?.printers.cashier}
                  disabled={!setup?.printers.cashier}
                  onChange={() => setup && save({ ...setup, fullCopy: !setup.fullCopy })}
                />
              )}
            </div>
          </Card>

          {categories && categories.length > 0 && (
            <Card title="O que sai em cada setor">
              <p className="-mt-2 mb-3 text-sm text-zinc-700">Vale para a loja toda, e também para o monitor da cozinha.</p>
              <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
                {categories.map((c) => {
                  const st = c.kitchenStation ?? 'kitchen';
                  const goes = st !== 'none' && anyStation ? stationRole(st as KitchenStation, setup) : null;
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-3">
                      <label htmlFor={`cat-${c.id}`} className="min-w-0 flex-1 truncate">
                        {c.name}
                      </label>
                      <Select id={`cat-${c.id}`} value={st} onChange={(e) => void moveCategory(c, e.target.value as CategoryStation)} className="w-44">
                        {[...STATIONS, 'none' as const].map((s) => (
                          <option key={s} value={s}>
                            {s === 'none' ? 'Não imprime' : STATION_LABEL[s]}
                          </option>
                        ))}
                      </Select>
                      {goes && goes !== st && <p className="w-full text-right text-xs text-amber-800">Sem impressora em {STATION_LABEL[st]}: sai em {STATION_LABEL[goes]}</p>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
