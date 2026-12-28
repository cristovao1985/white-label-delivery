/**
 * Páginas para quem procura no Google por tipo de negócio ou cidade: /para-empresas/<slug>.
 * Cada uma precisa responder a algo próprio daquele negócio: página repetida com o nome trocado é punida.
 * Só o que o sistema faz de verdade. Para criar outra: um item aqui e a pasta em app/para-empresas/.
 */
export interface Landing {
  /** como aparece nos links */
  label: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  /** dia a dia daquele negócio e o que o sistema faz */
  points: { title: string; text: string }[];
  faq: { q: string; a: string }[];
  /** mostra as lojas da vitrine desta cidade */
  city?: { name: string; state: string };
}

export const LANDINGS = {
  pizzaria: {
    label: 'Pizzarias',
    title: 'Cardápio digital para pizzaria, com meia a meia e borda',
    description: 'O cliente escolhe tamanho, sabores e borda e já vê o preço certo. Pedidos do link, telefone, mesa e balcão no mesmo quadro, sem comissão.',
    h1: 'Cardápio digital para pizzaria',
    intro: 'Meia calabresa, meia frango, borda de catupiry e uma dúvida sobre o preço: na sexta à noite, isso vira fila no WhatsApp. Aqui o cliente monta a pizza sozinho e o pedido chega escrito.',
    points: [
      { title: 'Meia a meia do seu jeito', text: 'Você diz quantos sabores cabem em cada tamanho. O preço sai pelo sabor mais caro ou pela média, como a sua pizzaria já cobra.' },
      { title: 'Preço por tamanho em cada sabor', text: 'Pequena, média e grande com o valor de cada sabor. Subiu o queijo? O reajuste em porcentagem muda tudo de uma vez.' },
      { title: 'Borda e adicionais com preço por tamanho', text: 'A borda da grande pode custar mais que a da pequena, e o total já sai somado para o cliente.' },
      { title: 'Rota do motoboy', text: 'Junte os pedidos do mesmo lado da cidade. O sistema sugere a ordem de entrega e leva o valor a cobrar e o troco.' },
      { title: 'Telefone, balcão e mesa no mesmo quadro', text: 'Quem atende lança o pedido no painel, e a cozinha recebe tudo no mesmo lugar, com a observação em destaque.' },
    ],
    faq: [
      { q: 'Tenho mais de 80 sabores. Preciso digitar tudo?', a: 'Não. Dá para importar de planilha e do arquivo de outros sistemas de cardápio, com os preços por tamanho. A nossa equipe ajuda nessa parte.' },
      { q: 'Dá para esconder um sabor que acabou?', a: 'Sim. Um toque marca o sabor como esgotado, e ele deixa de ser vendido no cardápio até você ligar de novo.' },
      { q: 'O cliente precisa baixar aplicativo?', a: 'Não. Ele abre o link ou o QR Code no navegador do celular e pede com o nome e o telefone.' },
    ],
  },
  restaurante: {
    label: 'Restaurantes',
    title: 'Sistema para restaurante com mesas, garçom no celular e delivery',
    description: 'O garçom lança o pedido pelo celular, a cozinha vê na hora e o caixa sabe quem pediu a conta. Mesas, comandas, taxa de serviço e delivery no mesmo painel.',
    h1: 'Sistema para restaurante com salão e delivery',
    intro: 'Papelzinho que some, garçom indo e voltando da cozinha, cliente esperando a conta. O pedido da mesa e o do delivery passam a chegar no mesmo lugar, já com o nome de quem lançou.',
    points: [
      { title: 'Garçom lança pelo celular dele', text: 'Ele toca na mesa, escolhe os itens e envia. Dois garçons podem somar na mesma conta ao mesmo tempo, sem um apagar o do outro.' },
      { title: 'Salão inteiro em uma tela', text: 'Mesa livre, ocupada, há quanto tempo e quanto falta pagar. Quando o cliente pede a conta, o caixa recebe um aviso e a mesa muda de cor.' },
      { title: 'Cozinha e bar separados', text: 'Cada monitor mostra só o que prepara: o prato para a cozinha e o drink para o bar.' },
      { title: 'Conta dividida e taxa de serviço', text: 'Receba uma parte de cada pessoa. A taxa de serviço entra na conta e fica no nome do garçom.' },
      { title: 'Comida por quilo e comanda numerada', text: 'Lance o peso ou o valor da balança e use comandas com código de barras no lugar do número da mesa.' },
    ],
    faq: [
      { q: 'Preciso comprar aparelho para os garçons?', a: 'Não. Funciona no navegador do celular que eles já têm, com um acesso para cada pessoa.' },
      { q: 'O garçom consegue dar desconto ou receber?', a: 'Não. Na tela do garçom, ele lança itens e avisa que a mesa pediu a conta. Receber e dar desconto fica com o caixa.' },
      { q: 'Dá para usar só o salão, sem delivery?', a: 'Sim. Você liga o que usa: consumo no local, retirada, entrega ou os três.' },
    ],
  },
  hamburgueria: {
    label: 'Hamburguerias e lanchonetes',
    title: 'Cardápio digital para hamburgueria e lanchonete',
    description: 'Adicionais, ponto da carne e observações sem confusão no WhatsApp. Totem de autoatendimento, monitor da cozinha e pedidos pelo seu link, sem comissão.',
    h1: 'Cardápio digital para hamburgueria e lanchonete',
    intro: 'Sem picles, com bacon a mais e a carne ao ponto. Quando isso vem por áudio, alguém erra. No cardápio, o cliente marca cada escolha e a chapa lê igual.',
    points: [
      { title: 'Adicionais com limite e obrigatórios', text: 'Você define o que é obrigatório, como o ponto da carne, e quantos adicionais cabem. O valor soma na hora.' },
      { title: 'Bebida e batata na hora certa', text: 'Antes de fechar, o cliente vê sugestões do seu cardápio para levar junto.' },
      { title: 'Monitor no lugar da comanda', text: 'Uma TV ou tablet mostra os pedidos em preparo, o tempo de cada um e a observação em destaque.' },
      { title: 'Totem para a fila do balcão', text: 'O cliente monta o pedido em uma tela com toque, recebe a senha e paga no caixa.' },
      { title: 'Cupom para o dia fraco', text: 'Crie um desconto com validade e gere a arte para o Instagram com a foto do lanche.' },
    ],
    faq: [
      { q: 'Posso mudar o cardápio no meio da noite?', a: 'Sim. Preço, foto e item esgotado mudam na hora, pelo celular ou pelo computador.' },
      { q: 'Como sei de onde vieram os pedidos?', a: 'Cada rede tem o seu link. O relatório mostra quantos pedidos vieram do Instagram, do WhatsApp, do panfleto e dos outros.' },
      { q: 'O totem precisa ser um aparelho especial?', a: 'Um tablet Android ou uma tela com toque ligada a um computador já funciona.' },
    ],
  },
  acaiteria: {
    label: 'Açaí e sorvetes',
    title: 'Cardápio digital para açaí, com copo, acompanhamentos e peso',
    description: 'O cliente escolhe o tamanho e os acompanhamentos, com o limite que você definir. No balcão, venda por peso. Pedidos no seu link, sem comissão.',
    h1: 'Cardápio digital para açaiteria e sorveteria',
    intro: 'Copo de 500, três acompanhamentos, leite condensado à parte. Cada pedido é uma lista, e a lista precisa chegar certa para quem monta.',
    points: [
      { title: 'Acompanhamentos com limite', text: 'Diga quantos o cliente pode escolher e quanto custa cada adicional. O cardápio não deixa passar do limite.' },
      { title: 'Venda por peso', text: 'No balcão, digite as gramas ou o valor da balança, e o total sai na conta.' },
      { title: 'Pontos ou cartão de selos', text: 'Quem compra toda semana junta pontos pelo telefone e troca pelo prêmio que você escolher.' },
      { title: 'Taxa por bairro', text: 'Cadastre quanto custa entregar em cada bairro. O cliente vê o valor antes de fechar.' },
    ],
    faq: [
      { q: 'Dá para tirar do cardápio uma fruta que acabou?', a: 'Sim. Marque a opção como indisponível, e ninguém consegue escolher até você ligar de novo.' },
      { q: 'Funciona com a loja só para retirada?', a: 'Sim. Você escolhe se aceita entrega, retirada ou consumo no local.' },
      { q: 'Aceita encomenda?', a: 'Sim. Com o pedido agendado ligado, o cliente escolhe o dia e o horário, até 7 dias à frente.' },
    ],
  },
  'arcoverde-pe': {
    label: 'Arcoverde, PE',
    title: 'Cardápio digital e sistema de delivery em Arcoverde, PE',
    description: 'Cardápio online com a sua marca para restaurantes, pizzarias e lanchonetes de Arcoverde. Sem comissão nos pedidos do seu link e com ajuda para montar.',
    h1: 'Cardápio digital e delivery em Arcoverde',
    intro: 'A Oxe Delivery atende lojas de Arcoverde, no Sertão de Pernambuco. Você manda o cardápio que já tem e recebe ajuda para colocar a loja no ar.',
    points: [
      { title: 'Vitrine da cidade', text: 'Além do seu link, a loja pode aparecer na página inicial da Oxe para quem procura delivery em Arcoverde.' },
      { title: 'Bairros com a taxa certa', text: 'Cadastre o valor de entrega de cada bairro. O cliente vê a taxa antes de fechar o pedido.' },
      { title: 'Fiado sem caderno', text: 'A conta do cliente conhecido fica no sistema, com limite, e o pagamento entra no caixa do dia.' },
      { title: 'WhatsApp continua sendo seu', text: 'O cliente conversa no número da loja. O link entra para o pedido chegar completo, com endereço e forma de pagamento.' },
    ],
    faq: [
      { q: 'Vocês cobram comissão por pedido?', a: 'Não nos pedidos do seu link. Os pedidos que vêm de outros aplicativos seguem a cobrança de cada um.' },
      { q: 'Já uso outro aplicativo. Preciso sair dele?', a: 'Não. Você pode manter os dois e levar para o seu link os clientes que já conhecem a loja.' },
      { q: 'Quem monta o cardápio?', a: 'Você manda o que tem: arquivo, foto ou link. A nossa equipe ajuda a cadastrar e a revisar.' },
    ],
    city: { name: 'Arcoverde', state: 'PE' },
  },
} satisfies Record<string, Landing>;

export type LandingSlug = keyof typeof LANDINGS;
