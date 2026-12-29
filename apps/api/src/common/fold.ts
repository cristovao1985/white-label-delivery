/** minúsculas, sem acento e sem espaço sobrando: "São  José" e "sao jose" batem */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
