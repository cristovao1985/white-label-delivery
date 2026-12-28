import { API_URL } from './api';
import { readPlatformJson, type PlatformImport } from './menu-platforms';
import { readSheet } from './menu-sheet';

/** Planilhas do Excel em português costumam vir em ANSI (Windows-1252), não UTF-8. */
export async function readText(file: File) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export type MenuFile = Pick<PlatformImport, 'rows' | 'groups' | 'categoryGroups' | 'neighborhoods' | 'notes'>;

/** Lê o arquivo do cardápio (.json de outra plataforma ou planilha CSV) e recusa o que tem erro. */
export async function readMenuFile(file: File): Promise<MenuFile> {
  if (/\.json$/i.test(file.name)) {
    const p = readPlatformJson(await readText(file));
    if (!p.rows.length) throw new Error('Não encontramos produtos neste arquivo.');
    return p;
  }
  if (!/\.(csv|txt|tsv)$/i.test(file.name)) throw new Error('Envie o cardápio em .json ou a planilha em CSV.');
  const s = readSheet(await readText(file));
  if (s.problems.length) throw new Error(`Corrija a planilha: linha ${s.problems[0].line}, ${s.problems[0].message}${s.problems.length > 1 ? ` (e mais ${s.problems.length - 1})` : ''}`);
  if (!s.rows.length) throw new Error('A planilha não tem produtos.');
  return { rows: s.rows, groups: [], categoryGroups: [], neighborhoods: [], notes: [] };
}

/** Grava o cardápio na loja recém-criada, com a sessão de suporte (o painel do lojista não está aberto aqui). */
export async function importMenuAs(token: string, storeId: string, menu: MenuFile) {
  const { rows, groups, categoryGroups, neighborhoods } = menu;
  const res = await fetch(`${API_URL}/stores/${storeId}/menu/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ rows, groups, categoryGroups, neighborhoods }),
  });
  const r = await res.json().catch(() => null);
  if (!res.ok) throw new Error([r?.message ?? 'O servidor não conseguiu importar o cardápio.'].flat().join('\n'));
  const errors = (r.errors ?? []) as { line: number; message: string }[];
  if (!r.applied) throw new Error(errors.slice(0, 5).map((e) => (e.line > 0 ? `Linha ${e.line}: ${e.message}` : e.message)).join('\n') || 'O cardápio não foi gravado.');
  return r as { productsCreated: number; neighborhoodsCreated: number };
}
