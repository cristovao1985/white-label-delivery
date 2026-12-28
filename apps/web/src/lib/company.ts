/**
 * Dados da empresa mostrados no site público. Preencha só com informação verdadeira:
 * o que ficar vazio não aparece em lugar nenhum da página.
 */
export interface ClientCase {
  /** nome da loja, com autorização do dono */
  store: string;
  city: string;
  /** frase do dono, como ele disse */
  quote: string;
  /** quem disse (ex.: "Maria, dona") */
  person: string;
  /** resultado real e conferido (ex.: "120 pedidos por mês pelo próprio link") */
  result?: string;
  /** foto da loja em /public ou https:// */
  photo?: string;
  /** link do cardápio publicado */
  menuUrl?: string;
}

export const COMPANY: {
  whatsapp: string;
  email: string;
  legalName: string;
  cnpj: string;
  city: string;
  supportHours: string;
  setupTime: string;
  clients: ClientCase[];
} = {
  /** WhatsApp comercial com DDD, só números */
  whatsapp: '8731900087',
  email: '',
  legalName: '',
  cnpj: '',
  /** ex.: Arcoverde, PE */
  city: '',
  /** só o que dá para cumprir (ex.: "Todos os dias, das 9h às 22h") */
  supportHours: '',
  /** ex.: "2 dias úteis" */
  setupTime: '',
  clients: [],
};
