/** Ordem alfabética em português: acento e maiúscula não mudam o lugar, e "Coca 2 L" vem antes de "Coca 10 L". */
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
export const byName = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);
