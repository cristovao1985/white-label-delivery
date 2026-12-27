import { formatPhone } from './orders';

/**
 * Número digitado pela loja para um contato que o WhatsApp não mostra. Fica só neste computador.
 * Vai pelo nome do contato: nomes iguais no WhatsApp podem se confundir, por isso a tela pede para conferir.
 */
const KEY = 'dwl.whats.numeros';
const MAX = 500;
type Book = [chat: string, phone: string][];

function read(storeId: string): Book {
  try {
    const v = JSON.parse(localStorage.getItem(`${KEY}.${storeId}`) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export const rememberedPhone = (storeId: string, chat: string) => {
  const p = read(storeId).find(([c]) => c === chat)?.[1];
  return p ? formatPhone(p) : '';
};
export function rememberPhone(storeId: string, chat: string, phone: string) {
  const list: Book = [[chat, phone], ...read(storeId).filter(([c]) => c !== chat)];
  localStorage.setItem(`${KEY}.${storeId}`, JSON.stringify(list.slice(0, MAX)));
}
