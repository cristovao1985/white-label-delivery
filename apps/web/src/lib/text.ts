/** minúsculas e sem acento: "Pão" e "pao" batem */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Todas as palavras digitadas aparecem no texto, em qualquer ordem. Busca vazia bate com tudo. */
export const hasWords = (text: string, query: string) => {
  const t = fold(text);
  return fold(query).split(/\s+/).every((w) => t.includes(w));
};

/** Ordem alfabética em português (acento não muda o lugar). */
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base', numeric: true });
