import { BarChart3, ImageIcon, KeyRound, LayoutDashboard, Palette, Route, ShoppingBag, Store, TicketPercent, UtensilsCrossed, type LucideIcon } from 'lucide-react';

/**
 * Conteúdo da central de ajuda do painel. Texto simples para a busca funcionar;
 * **assim** vira negrito na tela.
 */
export interface HelpTopic {
  title: string;
  /** passos numerados */
  steps?: string[];
  /** itens soltos */
  items?: string[];
  tip?: string;
}

export interface HelpSection {
  id: string;
  icon: LucideIcon;
  title: string;
  /** onde fica no painel */
  where?: string;
  href?: string;
  intro: string;
  topics: HelpTopic[];
}

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: 'primeiro-acesso',
    icon: KeyRound,
    title: 'Primeiro acesso e senha',
    intro: 'A conta é criada pela nossa equipe. Você recebe o endereço do negócio, o e-mail de acesso e uma senha de primeiro acesso.',
    topics: [
      {
        title: 'Entrar no painel',
        steps: [
          'Acesse a **Área do lojista** e informe o endereço do negócio (ex.: bella-pizza), o e-mail e a senha.',
          'No primeiro acesso, o sistema pede para você **criar uma senha só sua**. O painel libera assim que você salva.',
          'O painel abre direto em Pedidos, na sua primeira loja.',
        ],
      },
      {
        title: 'Instalar o painel como aplicativo (PC, Android e iPhone)',
        items: [
          '**PC e Android**: no menu do painel, toque em **Instalar app** e confirme. O ícone vai para a tela inicial (ou o menu Iniciar) e o painel abre em tela cheia, sem a barra do navegador.',
          '**iPhone**: abra o painel no **Safari**, toque em **Compartilhar** e depois em **Adicionar à Tela de Início**. O botão Instalar app do menu mostra esse passo a passo.',
          'Não precisa baixar nada da loja de aplicativos, e as atualizações chegam sozinhas.',
        ],
        tip: 'No aparelho do balcão, instale o app e ligue **Manter tela ligada** no quadro de pedidos.',
      },
      {
        title: 'Trocar ou recuperar a senha',
        items: [
          '**Alterar senha**, no menu do painel, troca a senha a qualquer momento (pede a senha atual).',
          'Esqueceu? Na tela de entrar, use **Esqueci minha senha**: chega um link no seu e-mail para criar uma nova.',
          'Sem acesso ao e-mail? Fale com o suporte: geramos uma senha provisória, e você troca no próximo acesso.',
        ],
      },
    ],
  },
  {
    id: 'marca',
    icon: Palette,
    title: 'Identidade visual',
    where: 'Menu → Identidade visual',
    href: '/painel/marca',
    intro: 'É a cara do seu catálogo: o cliente vê o seu nome, o seu logo e as suas cores, não as nossas.',
    topics: [
      {
        title: 'Logo, capa e cores',
        items: [
          '**Nome exibido**, **logo** e **capa** do catálogo.',
          '**Cor principal** (botões e destaques) e **cor secundária** (menu e rodapé). As artes do Divulgar usam essas cores.',
        ],
        tip: 'Use um logo quadrado e com fundo, que aparece bem em telas pequenas e nas artes.',
      },
    ],
  },
  {
    id: 'lojas',
    icon: Store,
    title: 'Lojas, horários e bairros',
    where: 'Menu → Lojas',
    href: '/painel',
    intro: 'Cada loja tem endereço, horários, bairros de entrega e regras próprias. Com uma loja só, o cliente cai direto no cardápio.',
    topics: [
      {
        title: 'Dados e endereço',
        items: [
          'Nome, identificador do link (ex.: centro), telefone/WhatsApp e endereço. O CEP preenche a rua, o bairro e a cidade.',
          '**Localização**: use **Buscar pelo endereço**, cole o link do Google Maps da loja ou toque em **Usar minha localização** estando na loja. É o ponto de partida das rotas de entrega.',
          '**Operação**: entrega, retirada e consumo no local, tempos de preparo e entrega, pedido mínimo e a regra do meio a meio (pelo sabor mais caro ou pela média).',
          '**Aparecer no marketplace**: sua loja entra na busca da cidade na página inicial da plataforma. O pedido continua no seu catálogo.',
        ],
      },
      {
        title: 'Horários de funcionamento',
        items: [
          'Pode ter mais de um horário no mesmo dia (almoço e noite).',
          'Fecha depois da meia-noite? Coloque o horário de fechar menor que o de abrir (ex.: 18:00 às 02:00).',
          'Datas especiais (feriado, folga) ficam à parte, sem mexer no horário da semana.',
        ],
      },
      {
        title: 'Bairros, taxas de entrega e pausar a loja',
        items: [
          'Cada bairro tem taxa de entrega, pedido mínimo e tempo extra próprios. O cliente só consegue pedir entrega nos bairros ativos.',
          '**Pausar pedidos** fecha a loja na hora (ex.: cozinha cheia). Toque em **Retomar pedidos** para voltar.',
        ],
      },
    ],
  },
  {
    id: 'cardapio',
    icon: UtensilsCrossed,
    title: 'Cardápio',
    where: 'Menu → Cardápio',
    href: '/painel/cardapio',
    intro: 'Categorias, produtos, complementos e, para quem vende em tamanhos, categorias com tamanhos e sabores (pizza, açaí, bebidas).',
    topics: [
      {
        title: 'Produtos e complementos',
        steps: [
          'Crie as categorias na ordem em que o cliente deve ver.',
          'Cadastre os produtos com foto, descrição, preço e, se quiser, preço promocional (menor que o normal).',
          'Crie **grupos de complementos** (ex.: Adicionais, Ponto da carne): obrigatório ou opcional, com mínimo e máximo de escolhas. O mesmo grupo pode ser usado em vários produtos.',
        ],
        items: [
          '**Marcar como esgotado** tira o produto da venda até você liberar de novo. A cozinha e o atendente também podem fazer isso.',
          '**Mover** troca o produto de categoria sem precisar apagar e cadastrar de novo.',
          'Produto escondido do catálogo continua disponível para lançar no balcão.',
        ],
      },
      {
        title: 'Tamanhos e sabores (pizza, açaí, sorvete, bebidas)',
        steps: [
          'Crie a categoria com o tipo **Com tamanhos e sabores** e escolha um modelo pronto (Pizza P/M/G, Copos 300/500/700 ml…) ou monte os seus.',
          'Em cada tamanho, diga quantos sabores o cliente pode escolher (meio a meio, três sabores…).',
          'Preencha a **tabela de sabores**: uma linha por sabor, um preço por tamanho. Dá para **colar do Excel** e usar **Reajustar %** para mudar todos os preços de uma vez.',
          'Bordas e adicionais valem para a categoria inteira, com preço por tamanho.',
        ],
      },
    ],
  },
  {
    id: 'pedidos',
    icon: LayoutDashboard,
    title: 'Pedidos',
    where: 'Menu → Pedidos',
    href: '/painel/pedidos',
    intro: 'Todos os pedidos num quadro ao vivo: catálogo, WhatsApp, telefone, balcão, mesa e os que vêm de outros apps.',
    topics: [
      {
        title: 'O quadro de pedidos',
        items: [
          'Colunas **Pedido → Fazendo → Entrega → Concluído**. Mova pelo botão do card ou arrastando. Dá para voltar uma etapa.',
          'Pedido novo toca um som e aparece um aviso em qualquer tela do painel. Se o som não tocar, toque uma vez na tela (regra do navegador).',
          '**Manter tela ligada** (no topo do quadro) impede o celular ou tablet de bloquear com o painel aberto. Com a tela bloqueada, o som de pedido novo não toca. Ideal para o aparelho do balcão, no carregador.',
          'O card fica vermelho quando passa do horário prometido ao cliente.',
          'Cancelar pede o motivo, e o cliente vê esse motivo na página de acompanhamento.',
        ],
      },
      {
        title: 'Lançar um pedido (telefone, WhatsApp, balcão, mesa, iFood…)',
        steps: [
          'Toque em **+ Novo pedido** e escolha a modalidade: Mesa, Balcão, Retirada ou Entrega.',
          'Escolha a origem. Para pedidos de outros apps (iFood, 99Food, Rappi, aiqfome), informe o código: entram como pagos.',
          'Adicione os itens. No painel dá para vender com a loja fechada, item esgotado, bairro fora da lista, mudar a taxa e dar desconto.',
        ],
      },
      {
        title: 'Imprimir a comanda',
        items: [
          'No detalhe do pedido, **Imprimir** sai no formato de impressora térmica (80 mm) ou comum.',
          'Pedido de entrega sai com um **QR para o entregador**: ele aponta a câmera e vê o endereço, a referência, o valor a cobrar e o troco, com botões para Google Maps, Waze, ligar e WhatsApp do cliente, e **Entreguei**.',
        ],
      },
    ],
  },
  {
    id: 'entregas',
    icon: Route,
    title: 'Entregas e rotas',
    where: 'Pedidos (despacho) e Menu → Entregadores',
    href: '/painel/entregadores',
    intro: 'Quem leva cada pedido, em que ordem, e quanto cada entregador tem a receber.',
    topics: [
      {
        title: 'Despachar (quem vai levar?)',
        steps: [
          'Toque em **Saiu p/ entrega** no card (ou arraste para Entrega).',
          'Escolha o entregador. O sistema mostra quem está **livre** e quem está **em rota**. Motoboy de aplicativo? Use "Sem entregador definido".',
          'Marque outros pedidos para irem **na mesma rota**. O sistema localiza os endereços e já mostra a **ordem mais curta** saindo da loja.',
          'Quer outra ordem? Use as setas. Endereço não achado no mapa vai para o fim: toque em **ajustar** e cole o link do Google Maps do cliente.',
          'Depois de despachar: **Imprimir rota** e/ou **Enviar pelo WhatsApp** para o entregador.',
        ],
      },
      {
        title: 'Organizar a rota do motoboy e imprimir',
        items: [
          'Em **Entregadores → Agora**, toque em **Organizar rota**: aparecem todas as entregas que ele ainda tem, inclusive de saídas diferentes.',
          'Defina quem recebe primeiro com **1º** e as setas, ou toque em **Ordem mais curta**. Ao salvar, tudo vira uma rota só.',
          'Mandou mais pedidos para quem já estava na rua? Essa tela abre sozinha, com as entregas antigas e as novas juntas.',
          '**Salvar e imprimir**: folha numerada com endereço, referência, telefone, valor a cobrar, troco e uma caixinha para ele marcar.',
        ],
        tip: 'A folha impressa também tem um QR: no celular, o entregador abre cada endereço no mapa e confirma as entregas.',
      },
      {
        title: 'O entregador no celular',
        items: [
          'Ao sair da loja, o entregador toca em **Iniciar rota**. Até lá, o cliente vê "pronto, aguardando o entregador". Se ele não usa o celular, toque em **Saiu** em Entregadores → Agora (ou a rota sai sozinha 10 minutos depois do despacho).',
          'Com a rota na rua, cada cliente vê quantas entregas faltam antes da dele e, quando for a vez dele, "O entregador está a caminho de você!".',
          'O link da rota (pelo WhatsApp ou pelo QR) mostra as paradas na ordem, o total a cobrar e a rota completa no Google Maps.',
          'Cada **Entreguei** conclui o pedido no seu quadro, sem você precisar mexer. O link da rota vale 24 horas e não dá acesso ao painel.',
        ],
      },
      {
        title: 'Cadastro e acerto dos entregadores',
        items: [
          'Em **Entregadores → Cadastro**: nome, celular, veículo, lojas em que trabalha e como recebe: a taxa de entrega inteira, valor fixo por entrega, parte da taxa ou diária.',
          'Em **Acerto**: escolha o período e veja o que cada um tem a receber. **Pagar** registra o pagamento (com bônus ou desconto), e as entregas não entram no próximo acerto. Dá para estornar e exportar em planilha.',
        ],
      },
    ],
  },
  {
    id: 'cupons',
    icon: TicketPercent,
    title: 'Cupons',
    where: 'Menu → Cupons',
    href: '/painel/cupons',
    intro: 'Descontos que o cliente aplica ao finalizar o pedido no seu catálogo.',
    topics: [
      {
        title: 'Criar um cupom de desconto',
        items: [
          'Tipos: **percentual** (com teto opcional), **valor fixo** ou **frete grátis**.',
          'Regras: pedido mínimo, início e fim, limite total de usos, usos por cliente (pelo telefone) e só no primeiro pedido.',
          '**Público** aparece no topo do catálogo; **privado** só funciona para quem tem o código.',
          'Cupom já usado não pode ser excluído: desative. O relatório mostra pedidos, clientes e faturamento de cada cupom.',
        ],
        tip: 'Frete grátis zera a taxa do cliente, mas o entregador continua recebendo normalmente.',
      },
    ],
  },
  {
    id: 'divulgar',
    icon: ImageIcon,
    title: 'Divulgar (artes para redes sociais)',
    where: 'Menu → Divulgar',
    href: '/painel/divulgar',
    intro: 'Artes prontas com o seu logo e as suas cores para Instagram, Facebook e Status do WhatsApp.',
    topics: [
      {
        title: 'Gerar uma arte',
        steps: [
          'Escolha o modelo: Produto em destaque, Promoção (de/por), Cupom ou Frete grátis.',
          'Escolha o produto ou o cupom: os textos vêm preenchidos, e você pode editar.',
          'Escolha Feed (quadrado) ou Stories/Status e, se quiser, o QR Code do cardápio.',
          '**Baixar imagem** ou **Compartilhar** direto do celular, com a legenda pronta e o link do catálogo.',
        ],
      },
    ],
  },
  {
    id: 'relatorios',
    icon: BarChart3,
    title: 'Relatórios',
    where: 'Menu → Relatórios',
    href: '/painel/relatorios',
    intro: 'Os números ficam aqui (o quadro de pedidos não mostra totais). Só dono e gerente veem o faturamento.',
    topics: [
      {
        title: 'Vendas, horários de pico e mais vendidos',
        items: [
          'Faturamento ou pedidos por dia (7, 30, 90 dias ou mês atual), comparando com o período anterior.',
          'Divisão por origem (catálogo, balcão, iFood…) e por tipo (entrega, retirada, no local).',
          'Horários de pico, média por dia da semana, mais vendidos e sabores mais pedidos.',
          'Se a loja fecha depois da meia-noite, o pedido da madrugada conta para a noite anterior.',
        ],
      },
    ],
  },
  {
    id: 'catalogo',
    icon: ShoppingBag,
    title: 'O catálogo do seu cliente',
    intro: 'É o seu site de pedidos, com a sua marca. Divulgue o link no Instagram, no WhatsApp e nos panfletos.',
    topics: [
      {
        title: 'Como o cliente pede',
        steps: [
          'Abre o seu link, escolhe os produtos e os complementos e vai para a sacola.',
          'Na entrega, pode tocar em **Estou no endereço de entrega**: o celular manda a localização exata, e o pedido aparece com **Localização enviada pelo cliente**. A rota e o QR do entregador vão direto ao ponto.',
          'Escolhe entrega (pelo bairro), retirada ou consumo no local, e paga com Pix, dinheiro (com troco) ou cartão na entrega.',
          'Aplica o cupom, se tiver, e acompanha o pedido numa página que atualiza sozinha.',
          'Na página do pedido, o cliente pode tocar em **Enviar no WhatsApp**: abre a conversa com a sua loja com o resumo do pedido pronto. Para isso, cadastre o telefone/WhatsApp em Lojas → Dados.',
        ],
        tip: 'Coloque o QR Code do cardápio nos pedidos que saem pelo iFood: o cliente volta pelo seu link, e você não paga comissão.',
      },
    ],
  },
];

export const HELP_FAQ: { q: string; a: string }[] = [
  {
    q: 'Posso ter atendente sem acesso ao faturamento?',
    a: 'Sim. Atendente e cozinha usam o quadro de pedidos, pausam a loja e marcam produtos esgotados, sem ver faturamento nem mudar configurações.',
  },
  {
    q: 'A equipe de vocês consegue me ajudar dentro do painel?',
    a: 'Sim. Com o seu pedido, o suporte entra no seu painel por até 2 horas para ajudar na configuração. Uma faixa amarela avisa, e cada acesso fica registrado.',
  },
  { q: 'O endereço do cliente caiu no lugar errado do mapa. E agora?', a: 'Na ordem da rota, toque em "ajustar" no pedido e cole o link do Google Maps do endereço certo. A rota é recalculada.' },
  { q: 'O motoboy marcou "Entreguei" por engano.', a: 'No quadro, volte o pedido de Concluído para Entrega. A parada volta a ficar pendente na rota.' },
  { q: 'O som de pedido novo não toca.', a: 'Os navegadores só liberam o som depois de um toque na página. Toque em qualquer lugar do painel ao abrir, e mantenha o volume ligado.' },
];
