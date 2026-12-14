'use client';

import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Alert, Button, Modal } from '@/components/ui';
import { copyExternalPhotos, type CopyProgress } from '@/components/menu/copy-photos';
import { api, type Menu } from '@/lib/api';
import { fromIfoodCatalog, fromNinetyNineMenu, fromQueroCatalog, readPlatformJson, type PlatformImport } from '@/lib/menu-platforms';
import { downloadCsv, menuToSheet, readSheet, SHEET_TEMPLATE, type ParsedSheet } from '@/lib/menu-sheet';

interface Summary {
  applied: boolean;
  categoriesCreated: string[];
  productsCreated: number;
  productsUpdated: number;
  sizesCreated: number;
  groupsCreated: string[];
  optionsSaved: number;
  neighborhoodsCreated: number;
  neighborhoodsUpdated: number;
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}

/** Planilhas do Excel em português costumam vir em ANSI (Windows-1252), não UTF-8. */
async function readText(file: File) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Exportar e importar o cardápio por planilha (CSV).
 * Importar: lê a planilha, confere na API (sem gravar), mostra o resumo e só grava depois do "Importar".
 */
export function MenuSheetModal({ storeId, storeName, onClose, onImported }: { storeId: string; storeName: string; onClose: () => void; onImported: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  /** arquivo de outra plataforma (Sisfood, Anota AI) já convertido */
  const [platform, setPlatform] = useState<PlatformImport | null>(null);
  const [check, setCheck] = useState<Summary | null>(null);
  const [done, setDone] = useState<Summary | null>(null);
  const [photos, setPhotos] = useState<CopyProgress | null>(null);
  /** apps ligados à loja (Lojas > Integrações): dá para trazer o cardápio de lá */
  const [linked, setLinked] = useState<{ ifood: boolean; quero: boolean; ninetyNine: boolean }>({ ifood: false, quero: false, ninetyNine: false });

  useEffect(() => {
    const on = (path: string) => api<{ enabled: boolean; configured: boolean }>(`/stores/${storeId}/integrations/${path}`).then((c) => c.enabled && c.configured, () => false);
    Promise.all([on('ifood'), on('quero'), on('99food')]).then(([ifood, quero, ninetyNine]) => setLinked({ ifood, quero, ninetyNine }));
  }, [storeId]);

  async function fromApp(app: 'ifood' | 'quero' | '99food') {
    setError('');
    setCheck(null);
    setDone(null);
    setFileName('');
    setPlatform(null);
    setSheet(null);
    setBusy(true);
    try {
      const data = await api<{ categories: unknown[]; products?: unknown[]; items?: unknown[]; modifier_groups?: unknown[] }>(`/stores/${storeId}/integrations/${app}/menu`);
      const p =
        app === 'ifood'
          ? fromIfoodCatalog(data.categories)
          : app === '99food'
            ? fromNinetyNineMenu(data)
            : fromQueroCatalog({ categories: data.categories, products: data.products ?? [] });
      if (!p.rows.length) throw new Error(`O cardápio desta loja ${app === 'ifood' ? 'no iFood' : app === '99food' ? 'na 99Food' : 'na Quero'} está vazio.`);
      const parsed: ParsedSheet = { rows: p.rows, problems: [], ignored: [] };
      setPlatform(p);
      setSheet(parsed);
      await send(parsed, true, p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function exportMenu() {
    setError('');
    setBusy(true);
    try {
      const menu = await api<Menu>(`/stores/${storeId}/menu`);
      downloadCsv(`cardapio-${slug(storeName) || 'loja'}.csv`, menuToSheet(menu));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setError('');
    setCheck(null);
    setDone(null);
    setFileName(file.name);
    setPlatform(null);
    if (/\.json$/i.test(file.name)) {
      setSheet(null);
      try {
        const p = readPlatformJson(await readText(file));
        if (!p.rows.length) throw new Error('Não encontramos produtos neste arquivo.');
        const parsed: ParsedSheet = { rows: p.rows, problems: [], ignored: [] };
        setPlatform(p);
        setSheet(parsed);
        await send(parsed, true, p);
      } catch (e) {
        setError((e as Error).message);
      }
      return;
    }
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) {
      setSheet(null);
      setError('Envie a planilha em CSV. No Excel: Arquivo > Salvar como > "CSV (separado por vírgulas ou ponto e vírgula)". No Google Planilhas: Arquivo > Fazer download > CSV.');
      return;
    }
    const parsed = readSheet(await readText(file));
    setSheet(parsed);
    if (parsed.problems.length || !parsed.rows.length) return;
    await send(parsed, true);
  }

  async function send(parsed: ParsedSheet, dryRun: boolean, extra: PlatformImport | null = platform) {
    setBusy(true);
    setError('');
    try {
      const json = { rows: parsed.rows, dryRun, ...(extra ? { groups: extra.groups, categoryGroups: extra.categoryGroups, neighborhoods: extra.neighborhoods } : {}) };
      const r = await api<Summary>(`/stores/${storeId}/menu/import`, { method: 'POST', json, ...(dryRun ? { notify: false as const } : {}) });
      if (dryRun) setCheck(r);
      else {
        setDone(r);
        if (r.applied) {
          onImported();
          // fotos que vieram como link de outro site: copia para dentro do sistema (em segundo plano)
          if (parsed.rows.some((row) => row.imageUrl && /^https?:\/\//i.test(row.imageUrl))) {
            copyExternalPhotos(storeId, setPhotos)
              .then((p) => p.total - p.failed > 0 && onImported())
              .catch(() => undefined);
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canImport = !!sheet && !sheet.problems.length && !!check && !check.errors.length && !done;

  return (
    <Modal
      title="Planilha do cardápio"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {done?.applied ? 'Fechar' : 'Cancelar'}
          </Button>
          {canImport && (
            <Button disabled={busy} onClick={() => send(sheet!, false)}>
              {busy ? 'Importando…' : `Importar ${sheet!.rows.length} ${sheet!.rows.length === 1 ? 'item' : 'itens'}`}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5 text-sm">
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Exportar</h3>
          <p className="text-zinc-600">Baixa todos os produtos de {storeName} numa planilha. Serve para conferir preços, editar no Excel ou copiar o cardápio para outra loja.</p>
          <div>
            <Button variant="ghost" disabled={busy} onClick={exportMenu}>
              <Download className="mr-1.5 inline h-4 w-4" /> Baixar cardápio (CSV)
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2 border-t border-zinc-100 pt-4">
          <h3 className="font-semibold">Importar</h3>
          <p className="text-zinc-600">
            Vindo de outra plataforma? Monte a planilha no modelo (uma linha por produto) e envie aqui. A importação adiciona e atualiza produtos, mas não apaga nada. O produto é
            atualizado quando tem o mesmo código ou o mesmo nome na mesma categoria.
          </p>
          <ul className="list-disc pl-5 text-xs text-zinc-500">
            <li>Preço: 22,90 ou R$ 22,90. Pizza e açaí: deixe o preço vazio e preencha &ldquo;precos_por_tamanho&rdquo;, ex.: Média=39,90 | Grande=49,90.</li>
            <li>Complementos: nomes dos grupos que já existem em Complementos, separados por |.</li>
            <li>Foto: link que comece com https:// (opcional). Depois de importar, as fotos são copiadas para o sistema e não dependem mais do outro site.</li>
            <li>Vindo do Cardápio Web, do Anota AI, do Sisfood ou de outro cardápio digital? Envie o arquivo .json do cardápio: importamos produtos, pizzas com preço por tamanho, complementos e bairros com a taxa (o que o arquivo tiver).</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => downloadCsv('modelo-cardapio.csv', SHEET_TEMPLATE)}>
              <FileSpreadsheet className="mr-1.5 inline h-4 w-4" /> Baixar modelo
            </Button>
            <label className="inline-flex cursor-pointer items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
              <Upload className="mr-1.5 h-4 w-4" /> Escolher planilha
              <input
                type="file"
                accept=".csv,.txt,.tsv,.json,text/csv,application/json"
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {fileName && <span className="self-center text-xs text-zinc-500">{fileName}</span>}
          </div>
        </section>

        {(linked.ifood || linked.quero || linked.ninetyNine) && (
          <section className="flex flex-col gap-2 border-t border-zinc-100 pt-4">
            <h3 className="font-semibold">Trazer de um app de delivery</h3>
            <p className="text-zinc-600">
              Esta loja está ligada{' '}
              {[linked.ifood && 'ao iFood', linked.ninetyNine && 'à 99Food', linked.quero && 'à Quero']
                .filter(Boolean)
                .join(', ')
                .replace(/, ([^,]*)$/, ' e $1')}
              . Traga categorias, produtos, preços, promoções,
              complementos e fotos de lá. Você confere tudo antes de gravar, e nada é apagado.
            </p>
            <div className="flex flex-wrap gap-2">
              {linked.ifood && (
                <Button variant="ghost" disabled={busy} onClick={() => fromApp('ifood')}>
                  <Download className="mr-1.5 inline h-4 w-4" /> Trazer cardápio do iFood
                </Button>
              )}
              {linked.ninetyNine && (
                <Button variant="ghost" disabled={busy} onClick={() => fromApp('99food')}>
                  <Download className="mr-1.5 inline h-4 w-4" /> Trazer cardápio da 99Food
                </Button>
              )}
              {linked.quero && (
                <Button variant="ghost" disabled={busy} onClick={() => fromApp('quero')}>
                  <Download className="mr-1.5 inline h-4 w-4" /> Trazer cardápio da Quero
                </Button>
              )}
            </div>
          </section>
        )}

        <Alert>{error}</Alert>

        {sheet && sheet.problems.length > 0 && (
          <Problems title="Corrija a planilha e envie de novo" kind="error" items={sheet.problems} />
        )}
        {sheet && !sheet.problems.length && !sheet.rows.length && <Alert>A planilha não tem produtos.</Alert>}
        {platform && (
          <p className="text-xs text-zinc-600">
            {platform.platform === 'iFood' ? 'Cardápio do' : platform.platform === 'Quero Delivery' || platform.platform === '99Food' ? 'Cardápio da' : 'Arquivo do'} <b>{platform.platform}</b>: {platform.rows.length} produtos, {platform.groups.length} grupos de complementos e {platform.neighborhoods.length} bairros.
          </p>
        )}
        {platform?.notes.map((n) => (
          <p key={n} className="text-xs text-amber-800">
            {n}
          </p>
        ))}
        {sheet && sheet.ignored.length > 0 && <p className="text-xs text-zinc-500">Colunas ignoradas: {sheet.ignored.join(', ')}</p>}
        {busy && !check && !done && <p className="text-zinc-500">Conferindo a planilha…</p>}

        {check && !done && <Result s={check} preview />}
        {done && <Result s={done} />}
        {photos && photos.total > 0 && (
          <p className={`rounded-lg px-3 py-2 text-xs ${photos.done < photos.total ? 'bg-zinc-50 text-zinc-600' : photos.failed ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
            {photos.done < photos.total
              ? `Copiando as fotos para o sistema: ${photos.done} de ${photos.total}… (pode fechar; o que já foi copiado fica salvo)`
              : photos.failed
                ? `${photos.total - photos.failed} fotos copiadas. ${photos.failed} não puderam ser copiadas e continuam pelo link do outro site.`
                : `${photos.total} ${photos.total === 1 ? 'foto copiada' : 'fotos copiadas'} para o sistema: continuam aparecendo mesmo se o outro site sair do ar.`}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Result({ s, preview = false }: { s: Summary; preview?: boolean }) {
  if (s.errors.length) return <Problems title={`Nada foi importado. Corrija ${s.errors.length === 1 ? 'esta linha' : 'estas linhas'} e envie de novo`} kind="error" items={s.errors} />;
  const parts = [
    s.productsCreated && `${s.productsCreated} ${s.productsCreated === 1 ? 'produto novo' : 'produtos novos'}`,
    s.productsUpdated && `${s.productsUpdated} ${s.productsUpdated === 1 ? 'atualizado' : 'atualizados'}`,
    s.categoriesCreated.length && `${s.categoriesCreated.length} ${s.categoriesCreated.length === 1 ? 'categoria nova' : 'categorias novas'} (${s.categoriesCreated.join(', ')})`,
    s.sizesCreated && `${s.sizesCreated} ${s.sizesCreated === 1 ? 'tamanho novo' : 'tamanhos novos'}`,
    s.groupsCreated?.length && `${s.groupsCreated.length} ${s.groupsCreated.length === 1 ? 'grupo de complementos novo' : 'grupos de complementos novos'}`,
    s.neighborhoodsCreated && `${s.neighborhoodsCreated} ${s.neighborhoodsCreated === 1 ? 'bairro novo' : 'bairros novos'}`,
    s.neighborhoodsUpdated && `taxa de ${s.neighborhoodsUpdated} ${s.neighborhoodsUpdated === 1 ? 'bairro atualizada' : 'bairros atualizada'}`,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <Alert kind={preview ? 'info' : 'success'}>
        {preview ? 'Tudo certo. Ao importar: ' : 'Importado: '}
        {parts.join(', ') || 'nenhuma mudança'}.
      </Alert>
      {s.warnings.length > 0 && <Problems title="Avisos (não impedem a importação)" kind="warning" items={s.warnings} />}
    </div>
  );
}

function Problems({ title, kind, items }: { title: string; kind: 'error' | 'warning'; items: { line: number; message: string }[] }) {
  return (
    <div className={`rounded-lg p-3 ring-1 ${kind === 'error' ? 'bg-red-50 ring-red-200' : 'bg-amber-50 ring-amber-200'}`}>
      <p className={`mb-1 font-medium ${kind === 'error' ? 'text-red-800' : 'text-amber-800'}`}>{title}</p>
      <ul className="max-h-56 overflow-auto text-xs">
        {items.slice(0, 200).map((p, i) => (
          <li key={i}>
            {p.line > 0 && <b>Linha {p.line}: </b>}
            {p.message}
          </li>
        ))}
        {items.length > 200 && <li>…e mais {items.length - 200}</li>}
      </ul>
    </div>
  );
}
