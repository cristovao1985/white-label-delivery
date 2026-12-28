/**
 * Apresentações para mostrar a uma loja, em /apresentacao/<slug>: o cardápio que ela usa hoje de um lado,
 * a loja já montada na plataforma do outro. A página não é listada nem indexada.
 * Em "today" entra só o que se vê no cardápio atual: a loja vai conferir na hora.
 */
export interface Presentation {
  /** nome curto, vai bem grande na capa */
  name: string;
  city: string;
  logo: string;
  /** cor da marca da loja (o texto por cima é branco) */
  color: string;
  colorDark: string;
  /** loja montada aqui: /c/<tenant>/<store> */
  demo: { tenant: string; store: string };
  today: { label: string; image: string; alt: string; facts: string[] }[];
  ours: string[];
  /** taxa que o cliente paga hoje a mais em cada item (tira o slide quando não houver) */
  fee?: { image: string; alt: string; item: string; priceCents: number; feeCents: number; feeName: string; unit: string };
  ready: { value: string; label: string }[];
  next: string[];
}

export const PRESENTATIONS: Record<string, Presentation> = {
  tarantella: {
    name: 'Tarantella',
    city: 'Arcoverde, PE',
    logo: '/apresentacao/tarantella/logo.jpg',
    color: '#D90B1C',
    colorDark: '#8E0410',
    demo: { tenant: 'pizzaria-tarantella', store: 'centro' },
    today: [
      {
        label: 'Tela inicial',
        image: '/apresentacao/tarantella/hoje-inicio.jpg',
        alt: 'Tela inicial do cardápio atual da Tarantella',
        facts: ['Azul e cinza, sem o vermelho da pizzaria', 'Desenho no lugar da foto da pizza', 'Nenhum sabor aparece antes de escolher o tamanho'],
      },
      {
        label: 'Escolher sabor',
        image: '/apresentacao/tarantella/hoje-sabores.jpg',
        alt: 'Escolha de sabores no cardápio atual da Tarantella',
        facts: ['O desenho ocupa quase metade da tela', 'O total já começa em R$ 2,00, sem nada escolhido', 'Para comparar tamanhos, o cliente volta e abre outro'],
      },
    ],
    ours: ['O vermelho e o logo da Tarantella', 'Categorias com foto, para achar rápido', 'Tamanho, sabores e borda no mesmo lugar'],
    fee: {
      image: '/apresentacao/tarantella/hoje-taxa.jpg',
      alt: 'Taxa de serviço de R$ 2,00 marcada no pedido da pizza grande',
      item: 'Pizza grande de calabresa',
      priceCents: 5000,
      feeCents: 200,
      feeName: 'Taxa de serviço',
      unit: 'pizzas',
    },
    ready: [
      { value: '88', label: 'sabores com preço por tamanho' },
      { value: '4', label: 'bordas recheadas' },
      { value: '14', label: 'bebidas' },
      { value: '29', label: 'bairros com a taxa de entrega' },
    ],
    next: ['Vocês conferem preços e horários', 'Trocamos as fotos pelas pizzas de vocês', 'O link novo vai para o Instagram e o WhatsApp'],
  },
};
