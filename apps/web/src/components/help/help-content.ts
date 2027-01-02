import { BarChart3, ConciergeBell, Wallet, ImageIcon, KeyRound, LayoutDashboard, MessageCircle, Palette, Plug, Route, ShoppingBag, Store, TicketPercent, Tv, Users, UtensilsCrossed, type LucideIcon } from 'lucide-react';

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
    intro: 'A conta é criada pela nossa equipe. Você recebe o link do painel, o e-mail ou WhatsApp de acesso e uma senha de primeiro acesso.',
    topics: [
      {
        title: 'Entrar no painel',
        steps: [
          'Acesse a **Área do lojista** e informe o seu e-mail ou WhatsApp e a senha. Se você tem acesso a mais de um negócio com a mesma senha, o sistema pergunta em qual quer entrar.',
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
        tip: 'No aparelho do balcão, instale o app e ligue **Manter tela ligada** em **Pedidos → Ajustes**. No seu celular, ligue **Avisar com a tela bloqueada**, no mesmo lugar.',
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
        title: 'Logo, capa, frase e cores',
        items: [
          '**Nome exibido**, **logo** e **capa** do catálogo. A capa aparece larga no topo, com a logo e o nome numa etiqueta no canto.',
          'Sem foto de capa? Toque em **Criar capa**: escolha o modelo (fotos do cardápio, cor da marca ou foto em destaque), escreva o texto, escolha as fotos dos produtos e veja como fica no celular e no computador. Depois toque em **Usar como capa** e em **Salvar**. Dá para refazer quando quiser.',
          '**Frase da loja** (opcional, até 80 letras): aparece abaixo do nome no catálogo. Ex.: "Feito com carinho, para adoçar seus dias."',
          '**Cor principal**: botões, links e chaves ligadas, no cardápio e no painel. **Cor secundária**: topo do cardápio sem capa, categoria sem foto e aba selecionada no painel. As artes do Divulgar usam as duas. O menu do painel fica sempre escuro, e cor clara demais é ajustada sozinha nos links e nas letras.',
        ],
        tip: 'Use um logo quadrado e com fundo, que aparece bem em telas pequenas e nas artes. Na capa, deixe o canto de baixo à esquerda livre: é onde fica a etiqueta com a logo.',
      },
      {
        title: 'Aparência do cardápio: lista ou categorias em grade',
        items: [
          'Em **Identidade visual → Aparência do cardápio**, escolha o formato: **Lista** (categorias e produtos numa página só, com botões para pular) ou **Categorias em grade** (cartões grandes com foto; tocar abre só os produtos daquela categoria). Loja nova já começa na grade. Com uma categoria só, o cardápio aparece em lista.',
          'Na grade, cada categoria usa a foto escolhida em **Cardápio → ⋯ da categoria → Foto da categoria**. Sem foto, usa a do primeiro produto da categoria.',
          '**Destaques no topo**: ligue **Promoções** (produtos com preço promocional ou selo Promoção, com o desconto em %, e o botão Ver todas) e **Mais pedidos** (os mais vendidos da loja nos últimos 60 dias; na pizza, conta cada sabor). Aparecem nos dois formatos.',
          '**Sabores de pizza**: cada sabor aparece com foto, ingredientes e o menor preço (**a partir de**). Os preços de cada tamanho aparecem quando o cliente toca para montar. Foto boa ajuda muito aqui: use uma imagem de pelo menos 600 × 600.',
          'O botão voltar do celular volta da categoria (ou das promoções) para o início do cardápio, sem sair dele. A busca procura em todas as categorias.',
          'Vale para todas as lojas da marca. A tela Cardápio mostra o formato atual, com um atalho para trocar.',
        ],
        tip: 'Cardápio grande e com boas fotos: a grade fica mais bonita e fácil de navegar. Cardápio pequeno: a lista mostra tudo de uma vez.',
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
          'Nome, identificador do link (ex.: centro), telefone/WhatsApp e endereço. Com uma loja só, o link do cardápio é curto, só com o nome do negócio; o identificador aparece quando há mais de uma loja. Os links e QR Codes antigos continuam abrindo. O CEP preenche a rua, o bairro e a cidade.',
          '**Localização**: use **Buscar pelo endereço**, cole o link do Google Maps da loja ou toque em **Usar minha localização** estando na loja. É o ponto de partida das rotas de entrega.',
          '**Operação**: entrega, retirada e consumo no local, tempos de preparo e entrega, pedido mínimo e a regra do meio a meio (pelo sabor mais caro ou pela média).',
          '**Formas de pagamento**: marque o que a loja aceita (Pix, dinheiro, crédito, débito, vale-refeição). O cliente vê no topo do cardápio e, ao finalizar, só aparecem as marcadas. No **vale-refeição**, marque as bandeiras da sua maquininha (Alelo, Pluxee, Ticket, VR…): o cliente escolhe a dele, e ela sai no pedido, na comanda e na tela do entregador. No pedido que você lança no painel, todas as formas continuam disponíveis.',
          '**Aparecer no marketplace**: sua loja entra na busca da cidade na página inicial da plataforma. O pedido continua no seu catálogo. No app do cliente, a loja fechada mostra a hora em que abre: mantenha os **horários de funcionamento** e os dias especiais em dia.',
          '**Ao receber o pedido**: marque **Pedido do cardápio (app) vai direto para preparo** para o pedido entrar em Em preparo sem o atendente aceitar (o agendado sempre espera). Para o que o atendente lança no painel, **Pedido lançado pelo atendente vai direto para preparo** define o padrão do Novo pedido.',
          '**Som de pedido novo**: escolha o som que toca nesta loja (do suave Plim-plim à Campainha de hotel, ao Alarme e à Buzina, mais fortes) e toque em **Ouvir** para testar. Marque **Repetir o som até o pedido ser aceito** para o som tocar de novo a cada poucos segundos enquanto houver pedido em Novos.',
          '**Finalizar pedidos automaticamente após 24 horas** (em **Lojas → Dados**): o pedido esquecido em aberto é concluído sozinho. Nada é apagado. O que não foi pago continua **a receber**: abra o pedido no **Histórico** para marcar como pago ou colocar no fiado. Agendado conta a partir da data marcada; pedido reaberto ganha mais 24 horas.',
          '**Número do pedido recomeça todo dia**: o primeiro pedido do dia é o #1, depois #2, #3… O dia vira às 5h da manhã, então o pedido de madrugada ainda conta no dia anterior. Desmarcado, a numeração segue sem parar.',
          '**Garçons e taxa de serviço**: para quem atende mesa com garçom. Veja a seção Garçons. Desmarcado, nada muda.',
        ],
      },
      {
        title: 'Pedido agendado',
        items: [
          'Em **Lojas → Dados → Operação**, marque **Aceitar pedidos agendados** (vale só para essa loja).',
          'Na finalização, o cliente escolhe **O quanto antes** ou um dia e horário: até 7 dias, de 30 em 30 minutos, dentro do horário de funcionamento. Dá para agendar mesmo com a loja fechada.',
          'O pedido entra no quadro na hora, com o **horário marcado** em destaque no card, na comanda e no acompanhamento do cliente.',
        ],
        tip: 'Bom para encomendas (bolo, salgados para festa) e para quem quer garantir o almoço do dia seguinte.',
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
          'Para cadastrar vários, toque em **Buscar bairros da cidade**, marque onde você entrega e ponha uma taxa para todos. A lista não tem todos: condomínios e loteamentos você escreve no campo **Outro bairro**.',
          'Parou de entregar em um bairro? Desligue a chave **Ativo**. Ele sai da lista do cliente e a taxa fica guardada para quando você ligar de novo.',
          'Para mudar a taxa de vários, marque os bairros na lista, escreva o valor e toque em **Aplicar e ativar**. Bairro **sem taxa** fica desativado até você definir o valor.',
          'Cozinha cheia? Na tela de **Pedidos**, toque em **Pausar** e escolha 15 minutos, 30 minutos, 1 hora ou até você retomar. Com tempo marcado, a loja volta sozinha; para voltar antes, toque em **Retomar**.',
          'A pausa vale para o cardápio online e o totem. No iFood, na 99Food e na Quero, pause no aplicativo deles.',
        ],
      },
    ],
  },
  {
    id: 'integracoes',
    icon: Plug,
    title: 'Integrações (iFood, 99Food e Quero Delivery)',
    where: 'Menu → Lojas → (sua loja) → Integrações',
    href: '/painel',
    intro: 'Receba os pedidos do iFood, da 99Food e da Quero Delivery direto no quadro e avise cada etapa para a plataforma, sem digitar nada duas vezes. As integrações são contratadas à parte, loja por loja; depois de liberadas, só o dono e o gerente mexem nelas.',
    topics: [
      {
        title: 'Antes de começar: pedir o acesso a cada plataforma',
        steps: [
          '**Contrate com o nosso suporte**: cada integração (iFood, 99Food, Quero) é liberada à parte, em cada loja. Em **Menu → Oxe Loja** você vê o que já está liberado. Enquanto não estiver liberada, o quadro dela em **Integrações** mostra um cadeado.',
          '**Quero Delivery**: fale com o seu contato na Quero (gerente da conta ou suporte) e peça a **integração com o seu sistema de pedidos**. A equipe de integração da Quero envia o **placeId** e o **token** da sua loja. Peça os dados de **produção**: os de teste (homologação) não recebem pedidos de verdade.',
          '**iFood**: não é preciso pedir senha nem chave. Entre no **Portal do Parceiro do iFood** com a conta da loja, **autorize o nosso aplicativo** e copie o **ID da loja** (o código longo, com traços, do perfil da loja).',
          '**99Food**: em **Integrações**, copie o **código da loja para a 99Food** e passe para o seu contato na 99 (ou use o link de autorização que o nosso suporte enviar). A 99 liga a sua loja de lá ao nosso aplicativo com esse código.',
          'Com os dados em mãos, vá em **Lojas → (sua loja) → Integrações**, preencha o quadro da plataforma e toque em **Salvar**. O sistema confere com a plataforma antes de ligar e avisa se algo estiver errado.',
        ],
        tip: 'Tem mais de uma loja? Cada uma é liberada à parte e tem o seu placeId e token na Quero e o seu ID no iFood: repita o passo a passo em cada loja. Se o nosso aplicativo não aparecer no Portal do Parceiro do iFood, fale com o nosso suporte.',
      },
      {
        title: 'Integração com o iFood',
        items: [
          'No **Portal do Parceiro do iFood**, autorize o nosso aplicativo para a sua loja e copie o **ID da loja** (o código longo, com traços).',
          'Em **Lojas → (sua loja) → Integrações**, cole o ID no quadro do iFood e toque em **Salvar**. O sistema confere com o iFood antes de ligar e mostra o nome da loja de lá.',
          'Os pedidos do iFood entram sozinhos no quadro, com o ícone do iFood e o número do pedido de lá, com todos os complementos. Pago no app entra como pago; quando há valor a cobrar na entrega, ele aparece na observação.',
          'Cada etapa que você avança é avisada ao iFood: **Fazendo** = aceito e em preparo, **Entrega** = saiu para entrega (ou pronto para retirada) e **Cancelado** = cancelamento com o motivo. O iFood conclui o pedido sozinho depois da entrega.',
          '**Aceite rápido**: o iFood cancela o pedido que não é aceito em poucos minutos. Para não perder pedido, ligue **Aceitar automaticamente**: ele já entra em Fazendo. O pedido agendado entra como novo, na hora marcada, e só é confirmado no iFood.',
          '**Trazer o cardápio do iFood**: com a integração ligada, em **Cardápio → Importar / exportar planilha**, toque em **Trazer cardápio do iFood**. Vêm categorias, produtos, preços, promoções, complementos e fotos; você confere antes de gravar e nada é apagado. Pizzas (tamanhos e sabores) são cadastradas à mão.',
          'O iFood não mostra o telefone do cliente: no detalhe do pedido aparecem o **0800 do iFood com o código** para ligar e o **código de retirada**.',
          'Se o cliente pedir para cancelar, o pedido mostra o aviso com **Aceitar e cancelar** ou **Recusar**. Sem resposta no prazo, o iFood decide.',
          'Se o iFood estiver fora do ar, o aviso é reenviado sozinho. Se falhar, o detalhe do pedido mostra o motivo e o botão **Tentar de novo**.',
        ],
      },
      {
        title: 'Integração com a 99Food',
        items: [
          'Depois que a 99 ligar a sua loja ao nosso aplicativo, toque em **Salvar** no quadro da 99Food. O sistema confere com a 99 e mostra o nome da loja de lá.',
          'Os pedidos da 99 entram sozinhos no quadro, com o ícone da 99, o **número do pedido de lá** e o **ID da 99** (o número longo), também na comanda. Pago no app entra como pago; o que falta cobrar na entrega aparece na observação.',
          'Cada etapa que você avança é avisada à 99: **Fazendo** = aceito, **Entrega** = pronto (e, na entrega da loja, saiu para entrega), **Concluído** = entregue (entrega da loja) ou retirado, e **Cancelado** = cancelamento com o motivo. Na entrega feita pela 99, ela mesma conclui o pedido.',
          '**Entrega da loja**: quando o pedido sai, a 99 recebe o nome, o telefone e o veículo do entregador da rota, e o cliente acompanha no app da 99. Sem entregador escolhido, vão o nome e o telefone da loja.',
          '**Trazer o cardápio da 99**: com a integração ligada, em **Cardápio → Importar / exportar planilha**, toque em **Trazer cardápio da 99Food**. Vêm categorias, produtos, preços, promoções, complementos e fotos; você confere antes de gravar e nada é apagado.',
          '**Aceite em 5 minutos**: a 99 cancela o pedido que não é aceito nesse prazo. Ligue **Aceitar automaticamente** para ele já entrar em Fazendo.',
          'Entrega da 99: o detalhe do pedido mostra o **código para o entregador**. Retirada: o **código que o cliente mostra**. O telefone do cliente vem como número da 99 com ramal.',
          'Se o cliente pedir para cancelar, o pedido mostra **Aceitar e cancelar** ou **Recusar**. Sem resposta em 5 minutos, a 99 recusa o cancelamento.',
          'Se a 99 estiver fora do ar, o aviso é reenviado sozinho. Se falhar, o detalhe do pedido mostra o motivo e o botão **Tentar de novo**.',
        ],
      },
      {
        title: 'Integração com o Quero Delivery',
        items: [
          'Em **Lojas → (sua loja) → Integrações**, informe o **placeId** e o **token** que a equipe da Quero passou e toque em **Salvar**. O sistema confere os dados com a Quero antes de ligar.',
          'Os pedidos feitos na Quero entram sozinhos no quadro, com o ícone da Quero e o código do pedido de lá, tocando o som e saindo na impressão automática (se ligada). Pago no app da Quero entra como pago; dinheiro, cartão ou Pix na entrega entram a receber, com o troco.',
          'Cada etapa que você avança é avisada para a Quero: **Fazendo** = aceito, **Entrega** = saiu para entrega (ou pronto para retirada), **Concluído** = concluído e **Cancelado** = cancelamento com o motivo. Se a Quero cancelar, o pedido é cancelado aqui também.',
          '**Mexeu no painel da Quero?** O pedido acompanha aqui: aceito lá vai para **Fazendo**, saiu para entrega vai para **Entrega** e concluído vai para **Concluído**. Pode levar alguns minutos. Se ele ainda está **a receber**, para em Entrega: confira o pagamento e conclua aqui.',
          '**Aceitar automaticamente**: o pedido da Quero já entra em Fazendo e é aceito na hora.',
          '**Trazer o cardápio da Quero**: com a integração ligada, em **Cardápio → Importar / exportar planilha**, toque em **Trazer cardápio da Quero**. Vêm categorias, produtos, preços, promoções, complementos e fotos; você confere antes de gravar e nada é apagado.',
          'Se a Quero estiver fora do ar, o aviso é reenviado sozinho. No detalhe do pedido aparece se a Quero já foi avisada e, se falhar, o botão **Tentar de novo**.',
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
        title: 'Produtos, complementos e selos',
        steps: [
          'Crie as categorias na ordem em que o cliente deve ver. Os produtos de cada categoria aparecem sempre em **ordem alfabética**, em todas as telas.',
          'Cadastre os produtos com foto, descrição, preço e, se quiser, preço promocional (menor que o normal).',
          'O preço só existe no tamanho? Deixe o produto com preço zero e crie um grupo **obrigatório** com os tamanhos e os valores. O cliente vê **a partir de** com o menor valor, nunca R$ 0,00.',
          'Crie **grupos de complementos** (ex.: Adicionais, Ponto da carne): obrigatório ou opcional, com mínimo e máximo de escolhas. O mesmo grupo pode ser usado em vários produtos. O **a partir de** só aparece no preço quando alguma opção é paga; se todas são de graça (escolher a carne, por exemplo), o cliente vê o preço fixo.',
        ],
        tip: 'Quer obrigar uma escolha (massa fina, média ou grossa; ponto da carne)? Crie o grupo com a regra **Obrigatório: escolher exatamente 1**. No catálogo ele aparece como OBRIGATÓRIO, e o botão do produto leva o cliente até a escolha que falta.',
        items: [
          '**Complementos em todos os produtos da categoria**: no menu **⋯** da categoria, toque em **Complementos de todos** e depois em **Ligar em todos** no grupo desejado. Vale para os produtos que já estão na categoria; um produto novo precisa ser ligado depois. **Tirar** desfaz. Em categoria com tamanhos, use a seção **Complementos da categoria**.',
          '**Incluídos e extras pagos** (ex.: 3 acompanhamentos no prato e o 4º cobrado): crie dois grupos. O primeiro com as opções a preço zero e **máximo 3**; o segundo, opcional, com as mesmas opções e o preço de cada uma.',
          '**Buscar**: no alto da lista de produtos, digite parte do nome do produto, do sabor ou da categoria. Não precisa de acento. Esc limpa.',
          '**Selo no cardápio**: Promoção, Mais vendido, Novo, Especial da casa ou um texto seu (até 20 letras). Aparece em destaque no card do produto.',
          '**Marcar como esgotado** tira o produto da venda até você liberar de novo. A cozinha e o atendente também podem fazer isso.',
          '**Dias de venda**: o prato só sai em alguns dias (ex.: feijoada na quinta, sexta e sábado)? Abra o produto e marque os dias. Nos outros, o cardápio mostra **Só qui, sex e sáb** no lugar do preço e não deixa pedir, o totem esconde o item e o robô não oferece. Se a loja aceita **pedido agendado**, o cliente pode pedir antes e marcar para um dos dias de venda. Em **Novo pedido**, a loja continua podendo lançar. Quem fecha depois da meia-noite não precisa se preocupar: a madrugada conta como o dia em que o turno começou.',
          '**Mover** troca o produto de categoria sem precisar apagar e cadastrar de novo.',
          'Produto escondido do catálogo continua disponível para lançar no balcão.',
          '**Vendido a cada 100 g (fracionado)**: para frios, carnes, doces e outros produtos por peso. O preço informado é o de **100 g** e o cliente escolhe de 100 em 100 g (100 g, 200 g… 1 kg), pagando o preço de 100 g vezes a quantidade. Em **Novo pedido**, a loja digita as **gramas exatas** (ex.: 347); no aplicativo, no totem e no robô continua de 100 em 100 g. O catálogo mostra também o preço do quilo. Complementos (ex.: fatiado ou em peça) são cobrados uma vez por item.',
        ],
      },
      {
        title: 'Tamanhos e sabores (pizza, açaí, sorvete, bebidas)',
        steps: [
          'Crie a categoria com o tipo **Com tamanhos e sabores** e escolha um modelo pronto (Pizza P/M/G, Copos 300/500/700 ml…) ou monte os seus.',
          'Em cada tamanho, diga quantos sabores o cliente pode escolher (meio a meio, três sabores…).',
          'Preencha a **tabela de sabores**: uma linha por sabor, um preço por tamanho. Dá para **colar do Excel** e usar **Reajustar %** para mudar todos os preços de uma vez.',
          'O item **só tem tamanho** (ex.: batata frita P, M e G)? Depois de salvar os tamanhos, toque em **Só o tamanho** e preencha o preço de cada um. Não precisa repetir o nome nem criar sabor.',
          'No pedido sai o nome da categoria com o tamanho (ex.: **Batata Frita Grande**). Quer outro nome, ou trocar a palavra **Sabor** por **Produto** ou **Opção**? Toque em **Mudar nomes**.',
          'Um sabor ou prato só sai em alguns dias da semana? Na linha dele, toque em **Dias** (no celular, nos três pontos, **Dias de venda**), marque os dias e clique em **Salvar tabela**.',
          'Bordas e adicionais valem para a categoria inteira, com preço por tamanho. A seção **Complementos da categoria** aparece depois que os tamanhos estão cadastrados.',
          '**Preço promocional por tamanho**: toque em **Promoção** na linha do sabor, informe o preço promocional dos tamanhos em promoção e clique em **Salvar tabela**. No catálogo o preço normal aparece riscado e o cliente paga o promocional.',
        ],
      },
      {
        title: 'Importar o cardápio (planilha, Cardápio Web, Anota AI, Sisfood e outros)',
        steps: [
          'Em Cardápio, toque em **Importar / exportar planilha**.',
          'Envie a planilha no nosso modelo (CSV do Excel) ou o arquivo .json do cardápio de outra plataforma: Cardápio Web, Anota AI, Sisfood ou outro cardápio digital com nome e preço dos produtos.',
          'Do **Anota AI**, envie o arquivo do jeito que ele veio, sem editar. Depois confira os bairros em Lojas: algumas lojas usam só números (zonas 1, 2, 3), e aí é preciso trocar pelo nome do bairro.',
          'Confira o resumo: quantos produtos, categorias e complementos entram, e os avisos (ex.: produto repetido no arquivo).',
          'Toque em **Importar**. Produto com o mesmo nome na mesma categoria é atualizado. Nada é apagado.',
          'As fotos que vieram como link de outro site são copiadas para o sistema logo depois (aparece o andamento). Assim continuam no cardápio mesmo se o outro site sair do ar.',
        ],
        tip: '**Baixar cardápio (CSV)** gera a planilha com tudo o que está cadastrado: serve para conferir preços no Excel ou copiar o cardápio para outra loja.',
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
          'O pedido anda por **Pedido → Fazendo → Entrega → Concluído**. Com **mesa ou comanda**, no lugar de Entrega vem **Consumindo**. Retirada e balcão sem mesa vão para **Entrega** quando ficam prontos. O quadro mostra **Pedido** e **Fazendo**, e também **Consumindo** em loja que atende mesas; as outras etapas ficam acima, com o total: toque para ver a lista. Mova pelo botão do card ou arrastando. Dá para voltar uma etapa.',
          '**Consumindo**: toque em **Servido** quando a comida chegar à mesa. O pedido sai de Fazendo e a conta continua aberta até o cliente pagar (**Fechar conta**). Se ele pedir mais alguma coisa que precise de preparo, o pedido volta sozinho para Fazendo; item sem preparo (ex.: refrigerante) não muda a coluna.',
          '**Mesa que já está servida**: se tudo o que foi lançado é de categoria **Não vai para a cozinha** (ex.: almoço do self-service, refrigerante), a mesa entra direto em **Consumindo**, sem precisar tocar em Servido. Vale no painel e no celular do garçom. Marque isso no seletor **Preparo**, em Cardápio.',
          'Coluna vazia vira uma faixa fina, e **Concluído** e **Cancelado** começam recolhidos: sobra espaço para os pedidos em andamento. Toque na faixa para abrir. Dá para soltar um card em cima dela.',
          'Toque em um pedido para abrir. No computador com tela larga ele abre **ao lado do quadro**, e você continua avançando os outros. Esc ou × fecha.',
          'O **ícone colorido** de cada card mostra de onde veio o pedido: catálogo, WhatsApp, telefone, balcão, totem, iFood, 99Food, Quero e outros. Um selo pequeno no canto mostra o link de origem (ex.: Instagram) ou que foi o robô que atendeu.',
          'Em **Ajustes** ficam o som, a tela ligada, a impressão automática e as colunas. Valem só para aquele aparelho.',
          'Quer ver mais colunas, como **Entrega**? Em **Ajustes → Colunas do quadro**, escolha quais aparecem. As outras ficam acima do quadro com o total: toque para ver a lista, ou solte um card em cima para mover. A escolha vale para o aparelho.',
          'Cada card mostra o ícone de onde veio o pedido: catálogo, balcão, WhatsApp, Instagram, iFood, 99Food, Quero Delivery…',
          '**Buscar** (acima do quadro): digite o nome do cliente, a rua ou o bairro, o telefone, a plataforma (iFood, WhatsApp), a forma de pagamento (Pix, dinheiro), "comanda 12" ou o número do pedido (#123). Dá para juntar palavras, ex.: "flores pix". Esc limpa a busca.',
          'Pedido novo toca um som e aparece um aviso em qualquer tela do painel. Se o som não tocar, toque uma vez na tela (regra do navegador).',
          'O som de cada loja é escolhido em **Lojas → Dados**. Com **Repetir o som** ligado, ele continua tocando enquanto houver pedido em Novos (inclusive agendado) e para quando todos forem aceitos. A chave de som em **Ajustes** desliga o som só naquele aparelho.',
          '**Avisar com a tela bloqueada** (em **Ajustes**): pedido novo chega como notificação no celular, mesmo com o painel fechado. Toque na chave, permita as notificações e veja o aviso de exemplo chegar. Vale para aquela loja e aquele aparelho: com mais de uma loja, ligue em cada uma. Avisa o que chega do cardápio, do totem, do robô e das plataformas ligadas à loja; o que a equipe lança não avisa. O aviso mostra só o número, o tipo e o valor, sem os dados do cliente, e chega **uma vez** por pedido, com o toque de notificação do celular. Ao sair da conta, o aparelho para de receber.',
          '**O aviso não chegou?** No **iPhone**, instale o painel antes (Safari → Compartilhar → Adicionar à Tela de Início) e ligue por lá. No **Android**, confira se as notificações do app estão liberadas e tire o app da economia de bateria (comum em Xiaomi, Samsung e Motorola). O celular precisa de internet.',
          '**Manter tela ligada** (em **Ajustes**) impede o celular ou tablet de bloquear com o painel aberto. Com a tela bloqueada, o som do painel não toca. Ideal para o aparelho do balcão, no carregador.',
          '**Atalhos no card** (no quadro e na lista do plugin do WhatsApp): os **talheres cruzados** adicionam produtos ao pedido, o **cifrão** recebe e finaliza (vira um **visto** quando já está pago), e o botão com nome leva para a próxima etapa (aceitar, despachar com o **capacete**, pronto). Não precisa abrir o pedido. O de adicionar não aparece em pedido já pago nem nos que vêm do iFood, 99Food e Quero.',
          'O card fica vermelho quando passa do horário prometido ao cliente.',
          'Cancelar pede o motivo, e o cliente vê esse motivo na página de acompanhamento.',
        ],
      },
      {
        title: 'Lançar um pedido (telefone, WhatsApp, balcão, mesa, iFood…)',
        steps: [
          'Toque em **+ Novo pedido**. O pedido tem três etapas: **Produtos**, **Atendimento** (modalidade, WhatsApp, endereço) e **Pagamento** (origem, forma, desconto e observações). Toque em **Continuar** para avançar, ou no nome de uma etapa para ir direto a ela. Pedido de mesa já pode ser lançado na segunda etapa. No computador, o cardápio fica na própria tela, com o cursor na busca e os itens do pedido ao lado. No celular, ele abre em uma janela.',
          '**Endereço do último pedido**: ao digitar o WhatsApp, o painel preenche o endereço anterior e mostra um aviso amarelo. Pergunte ao cliente se hoje é para entregar ali e toque em **Confirmado**, ou troque o endereço. O aviso é um lembrete e não impede de lançar.',
          '**CEP pela rua**: digite a rua e toque em **Buscar o CEP por esta rua**. Escolha na lista e o painel preenche o CEP e o bairro (se a loja entrega nele). O cliente tem o mesmo botão no cardápio.',
          '**Casa sem número**: deixe o campo em branco. O pedido sai com **s/n**; escreva um ponto de referência para o entregador.',
          '**Forma de pagamento**: se o cliente ainda não decidiu, deixe em **Na hora de pagar**. A forma é escolhida quando ele pagar.',
          '**Para concluir**, o pedido precisa ter a forma de pagamento e estar **pago**. Ao concluir um pedido ainda a receber, abre a janela **Receber pagamento**: escolha como o cliente pagou e o pedido é concluído. Em **dinheiro**, digite quanto o cliente entregou e a tela mostra o **troco**. Pagou parte no Pix e parte em dinheiro? Toque em **Dividir em mais de uma forma** e informe o valor de cada uma. **Alguém da mesa vai embora antes?** Abra o pedido e toque em **Receber só uma parte**: informe o valor (ou por quantas pessoas dividir), a forma e, se quiser, o nome. A conta continua aberta, mostra quem já pagou e quanto falta; lançou errado, toque no X. No caixa, cada parte entra na sua forma. Pedido no **fiado** conclui direto e fica a receber em **Clientes e fiado**.',
          '**Taxa extra (R$)**: opcional. O valor informado soma no total do pedido, por exemplo para cobrir a taxa de outra plataforma. Aparece no pedido, na comanda e no caixa (em Taxas extras).',
          'Para escolher mais, volte em **Produtos** ou toque em **+ Adicionar produtos** em Itens. As categorias ficam em ordem alfabética. A busca procura em todo o cardápio e não precisa de acento ("pao" acha "Pão"). Se faltar alguma informação ao lançar, o painel abre a etapa certa e avisa o que falta.',
          'Em Atendimento, escolha a modalidade: Mesa, Balcão, Retirada ou Entrega.',
          'Digite o **WhatsApp do cliente**: se ele já pediu, aparecem o nome, quantos pedidos fez, quanto gastou e os endereços usados (toque para usar). Vale para pedidos do painel, do catálogo e dos apps.',
          'Não sabe o número? Digite parte do **nome do cliente**: aparecem quem já pediu na loja com esse nome, com o WhatsApp e quantos pedidos fez. Toque no cliente certo e o painel preenche o resto.',
          'Em **Mesa**, o número da mesa ou comanda é opcional: a loja que não usa mesa numerada atende só pelo nome do cliente.',
          'Na loja que usa garçons, o pedido de **Mesa** tem o campo **Garçom** e, se a loja cobra, a opção **Cobrar taxa de serviço** (vem marcada; desmarque se o cliente não quiser pagar).',
          'Escolha a origem (balcão, telefone, WhatsApp, Instagram, Facebook…). Para pedidos de outros apps (iFood, 99Food, Quero Delivery, Rappi, aiqfome), informe o código: entram como pagos.',
          'Adicione os itens. No painel dá para vender com a loja fechada, item esgotado, bairro fora da lista, mudar a taxa e dar desconto.',
        ],
      },
      {
        title: 'Mesas: ver o salão inteiro',
        steps: [
          'Abra **Atendimento → Mesas**. Na primeira vez, o dono ou gerente toca em **Informar as mesas** e digita quantas a loja tem.',
          'Toque numa mesa **livre** para abrir um pedido já com o número dela.',
          'Toque numa mesa **ocupada** para ver a conta, somar itens, receber ou trocar de mesa.',
          'Informe as **pessoas na mesa** com − e +, no pedido novo ou na conta aberta. O painel mostra quanto dá para cada uma.',
          'Alguém vai embora antes? Na conta, toque em **Receber só uma parte**: o valor já vem dividido entre quem ainda não pagou, e dá para mudar. A mesa passa a mostrar só o que falta.',
        ],
        items: [
          'Cada mesa mostra há quanto tempo está aberta, quantas pessoas, o garçom e quanto falta pagar. A tela se atualiza sozinha.',
          'Mesa **vermelha** pediu a conta: abra, confira e receba.',
          'Mesa **verde** já está paga: abra e conclua o pedido para ela voltar a ficar livre.',
          '**Buscar**: digite o número da mesa, o cliente, o garçom ou um item, e só aparecem as mesas que combinam. Com o número, **Enter** abre a conta; se a mesa estiver livre, abre o pedido novo. Esc limpa a busca.',
          'Comanda com número acima da última mesa aparece em **Comandas e outras mesas**. Consumo no local sem número aparece em **Sem número de mesa**.',
          'Para mudar a quantidade, use **Quantas mesas**. Zero esconde as mesas e mostra só o que está aberto.',
          'O perfil Garçom / Balcão abre pedidos e soma itens por aqui; receber é com o caixa.',
        ],
      },
      {
        title: 'Comanda da mesa com QR Code',
        steps: [
          'No computador que tem a impressora, abra **Comandas**, fique em **Comanda da mesa** e ligue **Imprimir ao abrir a mesa**. Faça um teste em **Imprimir um teste**.',
          'A escolha vale **só para aquele computador e navegador**. Enquanto ninguém decidir, a tela **Mesas** mostra um lembrete: toque em **Ligar** onde fica a impressora, ou em **Não usar aqui** nos outros. Para mudar depois, volte em **Comandas**.',
          'O cliente sentou? Em **Mesas** ou no celular do garçom, toque na mesa livre e em **Abrir mesa sem itens** (no celular, **Só abrir a mesa, sem itens**). A comanda sai na impressora.',
          'Entregue a comanda ao cliente. Pelo **QR Code**, ele vê no celular dele os itens lançados e o total, sempre atualizados.',
          'A cada pedido, o garçom toca na mesa ou em **Ler** e aponta para o QR Code. Os itens vão para a cozinha como sempre.',
          'No caixa, deixe **Pedidos** ou **Mesas** aberta e leia o **código de barras** com o leitor USB. A conta abre sozinha: toque em **Fechar conta**.',
        ],
        items: [
          'No computador, o cursor volta sozinho para a **busca de Pedidos** (ou de **Mesas**) ao entrar na tela e depois de cada ação: é só ler ou digitar a próxima comanda.',
          'O código de barras também funciona no **Caixa** e nas outras telas do painel: a conta abre em Mesas. Ele não precisa que o leitor mande Enter no fim.',
          'Não leu? O número da mesa sai bem grande no papel: toque na mesa ou digite o número.',
          'O código é daquela conta, e não da mesa. Uma comanda antiga não abre a conta de quem sentou depois.',
          'O cliente trocou de mesa? A comanda continua valendo, só o número impresso fica antigo. Se quiser, imprima outra.',
          'Perdeu ou molhou? Abra a conta no computador e toque em **Imprimir comanda do cliente**.',
          'Se já lançar os itens ao abrir a mesa, a comanda também sai.',
          'Abriu por engano ou o cliente foi embora sem pedir? Abra a mesa e toque em **Liberar mesa**.',
          'O botão **Ler** aparece no celular Android com Chrome. No iPhone, aponte a câmera do aparelho para o QR Code e, na página da conta, toque em **Sou da equipe**. Se a página não mostrar essa opção, use o número da mesa.',
          'A impressão é automática com o painel aberto nesse computador. Se o Chrome mostrar a janela de impressão a cada comanda, confirme nela.',
        ],
      },
      {
        title: 'Comanda com código de barras',
        steps: [
          'Serve a comanda que a loja já usa, com o número em código de barras. Ligue um leitor USB no computador do caixa (ele funciona como um teclado e precisa terminar a leitura com Enter, que é o padrão).',
          'No primeiro pedido, toque em **+ Novo pedido**, escolha **Mesa** e leia a comanda ou digite o número em **Mesa ou comanda**. Adicione os itens, por unidade ou por peso.',
          'O cliente quer mais? Em **+ Novo pedido**, informe o mesmo número. O painel avisa que a comanda já está aberta: toque em **Adicionar nesta comanda**, escolha os itens e salve.',
          'No caixa, deixe a tela de **Pedidos** ou **Mesas** aberta e leia a comanda. A conta abre sozinha, sem precisar clicar na busca. Toque em **Fechar conta**, escolha como o cliente pagou e conclua.',
        ],
        items: [
          'Sem leitor, digite o número na busca e aperte **Enter**.',
          'Zeros à esquerda não fazem diferença: o código 000012 é a comanda 12.',
          '**O cliente mudou de lugar?** Abra o pedido, toque em **Trocar mesa ou comanda** e digite (ou leia) o número novo. A conta inteira vai junto. Se o número já estiver em uso, o painel avisa e não troca.',
          'Depois de paga, a comanda fica livre para o próximo cliente.',
          'Se aparecer que a comanda está **sem conta aberta**, confira o número: ela pode já ter sido paga ou nada foi lançado nela.',
          'O pedido lançado no painel entra direto em **Fazendo**, sem passar por **Pedido** (Lojas → Dados → Operação). O caixa pode fechar a conta de lá mesmo, sem tocar em Pronto.',
          'Com o **Monitor da cozinha**, os itens somados aparecem sozinhos na cozinha ou no balcão. Na **impressão automática**, eles não saem de novo: imprima o pedido outra vez.',
          'Produto por peso (queijo, salame): no balcão, digite as **gramas exatas** da balança (ex.: 347) e o painel calcula o valor.',
        ],
        tip: 'Antes de usar, leia uma comanda e confira se o número que aparece é o mesmo impresso nela.',
      },
      {
        title: 'Histórico de pedidos',
        items: [
          'Em **Histórico de pedidos**, escolha Hoje, Ontem, 7 dias, 30 dias, Este mês ou **Período**. Dá para buscar por número, cliente ou telefone e filtrar por status, canal, tipo e pagamento.',
          '**Exportar planilha** (gerente e dono) baixa os pedidos do filtro, com itens, taxas e descontos, para abrir no Excel.',
          '**Corrigir dados**: no pedido concluído, muda cliente, forma de pagamento, taxas, desconto e observação. Ele continua concluído e o cliente não é avisado.',
          '**Reabrir**: o pedido concluído ou cancelado volta para o quadro. Use para trocar itens; os itens novos usam os preços de hoje. Depois, conclua de novo.',
          'Os dois pedem um motivo, que fica registrado com o nome de quem mudou. Os relatórios acompanham e, se o caixa do pedido já fechou, ele é recalculado.',
        ],
      },
      {
        title: 'Uma impressora em cada setor',
        steps: [
          'Instale no Windows as impressoras do caixa, da cozinha, do bar e da churrasqueira, todas no computador do caixa (por cabo ou pela rede).',
          'Nesse computador, abra **Impressoras** e clique em **Baixar o programa**. Se o navegador avisar que o arquivo não é comum, escolha **Manter**.',
          'Abra o arquivo **Oxe-Impressao**. Se aparecer **O Windows protegeu o computador**, clique em **Mais informações** e em **Executar assim mesmo**. O aviso aparece porque o programa é novo.',
          'Responda **Sim** para ele abrir junto com o Windows. Ele fica perto do relógio. Não apague o arquivo baixado.',
          'Volte ao painel e clique em **Conectar**. Se o navegador pedir acesso, clique em **Permitir**.',
          'Escolha a impressora de cada setor e clique em **Testar**. Papel de 58 ou 80 mm.',
          'Em **O que sai em cada setor**, diga onde cada categoria é preparada. Exemplo: Carnes na Churrasqueira, Bebidas no Bar.',
          'Ligue **Imprimir sozinho neste computador** e deixe o painel aberto. Ligue em um computador só, para não sair em dobro.',
        ],
        items: [
          'O pedido que entra em preparo sai dividido: cada setor recebe só os itens dele, com mesa, garçom e observações. Vale também para o que o garçom lança no celular.',
          'A mesa pediu mais? Sai só o que é novo. Item tirado sai com **NÃO FAZER**, e pedido cancelado sai com **PEDIDO CANCELADO**.',
          'Entrega e retirada podem sair também inteiras no caixa, com o QR Code do entregador.',
          'Faltou papel ou a impressora desligou? Um aviso vermelho fica no painel, com **Imprimir de novo**.',
          'O setor perdeu o papel? Abra o pedido e use **2ª via nos setores**.',
          'O antivírus bloqueou? Libere o **Oxe-Impressao** nele ou fale com a Oxe. Não desligue o antivírus.',
          'O programa funciona no Windows 10 e 11. No Mac e no Linux, a impressão continua pela janela do navegador.',
          'Setor sem impressora escolhida: os itens dele saem na Cozinha.',
        ],
      },
      {
        title: 'Imprimir a comanda',
        items: [
          'No detalhe do pedido, **Imprimir** sai no formato de impressora térmica (80 mm) ou comum.',
          'Pedido de entrega sai com um **QR para o entregador**: ele aponta a câmera e vê o endereço, a referência, o valor a cobrar, o troco e os **itens do pedido** (para conferir mesmo se a comanda não sair impressa), com botões para Google Maps, Waze, ligar e WhatsApp do cliente, e **Entreguei**.',
          '**Impressão automática**: no computador da cozinha, abra **Pedidos → Ajustes** e ligue **Impressão automática**. Cada pedido que entrar em **Em preparo** sai na impressora sozinho, sem ninguém clicar. Vale só para aquele aparelho e não repete o que já saiu. Depois de ligada, continua imprimindo em qualquer tela do painel e com a janela minimizada (só precisa do painel aberto).',
          'Para sair direto, sem a janela de confirmação: abra o Chrome desse computador com a opção **--kiosk-printing** (no atalho do Chrome, em Propriedades → Destino, coloque --kiosk-printing no final) e deixe a impressora da cozinha como padrão.',
        ],
        tip: 'Junto com "Pedido do cardápio vai direto para preparo" (Lojas → Dados → Operação), o pedido do app já sai impresso na cozinha assim que o cliente finaliza.',
      },
    ],
  },
  {
    id: 'whatsapp',
    icon: MessageCircle,
    title: 'WhatsApp e robô de atendimento',
    where: 'Janela da Oxe, ao lado do WhatsApp Web',
    intro: 'Uma janela com as conversas do WhatsApp Web e os pedidos da loja. O robô pode responder e montar o pedido sozinho.',
    topics: [
      {
        title: 'Instalar no computador',
        steps: [
          'Precisa de um computador com **Chrome** ou **Edge**. No celular não funciona.',
          'Abra **Menu → Oxe Loja → Plugin do WhatsApp** e toque em **Baixar o plugin**. Extraia o arquivo e guarde a pasta: o plugin funciona a partir dela. Se o botão for **Instalar no navegador**, toque nele e pule o próximo passo.',
          'Digite **chrome://extensions** na barra de endereço, ligue o **Modo do desenvolvedor**, toque em **Carregar sem compactação** e escolha a pasta extraída.',
          'Abra o WhatsApp Web e conecte o celular da loja pelo QR Code. Se ele já estava aberto, recarregue a página.',
          'Toque no botão **Oxe**, na borda direita, e entre com o login da loja.',
        ],
        tip: 'O plugin baixado não se atualiza sozinho: em **Menu → Oxe Loja → Plugin do WhatsApp** está a versão atual e como atualizar. Use o número da loja, não o seu pessoal. O plugin não é oficial do WhatsApp, e responder clientes de forma automática pode levar ao bloqueio do número: comece com **Só conversas de teste**.',
      },
      {
        title: 'Usar a janela',
        steps: [
          'Abra o WhatsApp Web e toque no botão **Oxe**, na borda direita.',
          'O WhatsApp Web precisa ficar aberto e conectado, em outra janela ou aba.',
          'Escolha a conversa, responda e lance o pedido em **+ Novo pedido**. Os itens, o endereço e o pagamento já vêm preenchidos com o que o cliente escreveu: confira antes de lançar. Com **Avisar o cliente do pedido** ligado, ele recebe o resumo e cada etapa na conversa.',
          '**Número do cliente**: o WhatsApp não mostra mais o número de todos os contatos. Quando faltar, digite uma vez no **Novo pedido**: no próximo pedido desse contato, neste computador, ele já vem preenchido. Confira, porque contatos com nome igual podem se confundir.',
          'Quer a coluna mais limpa? Desligue **Mostrar os pedidos do dia**. A coluna continua avisando quando houver pedido novo esperando o aceite.',
          '**Monitor pequeno**: em tela baixa o **Novo pedido** fica mais compacto. Passe de um campo a outro com a tecla **Tab**: a tela acompanha. Para caber ainda mais, diminua o zoom com **Ctrl** e **-**.',
          '**Fotos** aparecem na conversa; toque para ampliar. Se o WhatsApp ainda não baixou, toque em **Ver foto**. **Vídeos e outros documentos** têm o botão **Abrir no WhatsApp**, que leva até a mensagem.',
          'Comprovante em PDF: toque em **Ver PDF** e ele abre na janela da Oxe. Comprovante não garante o pagamento: confira se o Pix caiu na conta antes de aceitar o pedido.',
          '**Atualizar o plugin**: baixe de novo em **Oxe Loja**, troque a pasta antiga pela nova, toque em recarregar no cartão do plugin, em **chrome://extensions**, e recarregue o WhatsApp Web.',
        ],
      },
      {
        title: 'O robô',
        items: [
          'Ligue e desligue na chave **Robô**, na coluna dos pedidos. Comece em **Só conversas de teste**; só depois passe para todos os clientes.',
          'Em **Configurar**, ele já vem montado com os dados da loja (cardápio, horários, bairros, taxas e formas de pagamento, que você marca em **Lojas**). Responda o que falta e teste em **Experimentar**: nada vai para o WhatsApp. Também dá para abrir pelo painel, sem o plugin, no endereço **/painel/whatsapp**, em **Configurar e testar o robô**.',
          'Ele mostra o resumo com o total e só lança o pedido depois do "sim" do cliente. O pedido espera o aceite da loja. Na entrega, ele também pergunta se o endereço está certo.',
          '**Sugerir resposta** só escreve a mensagem para você enviar. Quem lança o pedido sozinho é o robô ligado.',
          'Se falta só uma informação, a conversa mostra **Dúvida para a equipe** e o robô continua atendendo. Responda ao cliente e ele segue sozinho.',
          'Áudio do cliente vira texto: o robô faz sozinho e, com ele desligado, toque em **Transcrever**. Para escutar sem sair da janela, toque em **Ouvir**. O WhatsApp pode marcar o áudio como ouvido.',
          'Reclamação, chave Pix ou cliente que pede uma pessoa: ele chama a equipe e a janela toca até alguém assumir. Se ninguém assumir em 5 minutos, ele avisa o cliente e ajuda no que souber.',
          'Alguém da equipe respondeu por conta própria? A conversa fica com a equipe por 2 horas. Enviar a sugestão sem mudar nada, ou só tirar a dúvida dele, não tira o robô.',
          'O computador, o WhatsApp Web e a janela da Oxe precisam ficar abertos para o robô funcionar.',
        ],
      },
    ],
  },
  {
    id: 'cozinha',
    icon: Tv,
    title: 'Telas: monitor da cozinha, totem e Oxe TV',
    where: 'Menu → Monitor da cozinha, Menu → Telas e Menu → Oxe TV',
    href: '/painel/telas',
    intro: 'Os pedidos em preparo aparecem numa tela na cozinha e no bar, com o tempo de cada um. Substitui a comanda de papel: o cozinheiro vê o que fazer e toca em Pronto.',
    topics: [
      {
        title: 'Conectar a TV ou o tablet (sem login)',
        steps: [
          'Na TV, TV box ou tablet, abra o navegador e entre no endereço do painel seguido de **/monitor**. O endereço completo aparece na tela **Telas**. A TV mostra um **código de 6 números**.',
          'No painel, abra **Telas**, digite o código, dê um **nome** (ex.: TV da cozinha), escolha o tipo **Monitor da cozinha** e o **local**: Cozinha, Cozinha 2, Churrasqueira, Bar ou Tudo.',
          'Toque em **Conectar**. Em poucos segundos a TV sai da tela do código e abre os pedidos sozinha.',
          'Na TV, toque uma vez na tela para **ativar o som** (regra do navegador) e use o botão ⛶ para tela cheia.',
        ],
        items: [
          'A TV não precisa de login nem senha, e só mostra o monitor daquela loja. Quem tiver o link em casa vê apenas a tela do código.',
          'Em **Telas** você vê se cada TV está ligada, muda o nome ou o local (a TV troca sozinha) e **desconecta** (a TV volta para a tela do código na hora).',
          'O código vale 10 minutos e só pode ser usado uma vez. Depois a TV mostra outro.',
        ],
        tip: 'Só o dono e o gerente veem o menu Telas.',
      },
      {
        title: 'Oxe TV: a TV do salão',
        steps: [
          'No navegador da própria TV (LG, Samsung e outras), abra o endereço do painel seguido de **/tv** (aparece em **Telas**). Em TV box Android, instale o mesmo aplicativo do totem (**/totem.apk**). Aparece um código.',
          'Em **Telas**, digite o código, escolha o tipo **Oxe TV (salão)** e a **posição da TV**. Se a TV está pendurada em pé e a imagem saiu deitada, escolha **Em pé, gira à direita** ou **gira à esquerda**. Se a imagem já sai certa, deixe **Deitada**.',
          'No menu **Oxe TV**, escolha o que passa: **Produtos automáticos**, **Eu escolho os produtos** ou **Só as minhas artes**.',
          'Toque em **Enviar artes** para subir as suas imagens. Use **1920 x 1080** para a TV deitada e **1080 x 1920** para a TV em pé. A arte aparece inteira, sem cortar.',
        ],
        items: [
          'A **Prévia** mostra o que está passando, deitada ou em pé. As TVs ligadas mudam sozinhas em poucos segundos.',
          'No **lápis** de cada item você define os segundos na tela, os **dias** e o **horário** (ex.: prato do dia das 11:00 às 15:00). Vale o relógio da loja.',
          'Preço, promoção e produto em falta seguem o **Cardápio**: mudou lá, a TV acompanha em até 5 minutos. Produto em falta não passa.',
          'No automático passam só os produtos **com foto**, e uma arte entra a cada dois produtos.',
          '**Pedidos prontos**: quando um pedido de retirada ou do totem fica pronto, a TV avisa com som e o número grande, e ele continua numa faixa embaixo até ser concluído (no máximo 30 minutos). Entrega, mesa e comanda não aparecem. Só sai o primeiro nome do cliente.',
          'No **totem**, os pedidos prontos aparecem só na tela inicial. Quando alguém começa a pedir, eles somem e o aviso não toca.',
          'Para não mostrar os prontos, desligue **Pedidos prontos** na tela, em **Telas**.',
          'Se a internet cair, a TV continua passando o que já carregou, enquanto não for desligada.',
          'No navegador, aperte **OK** no controle da TV, clique na tela ou aperte qualquer tecla **uma vez**: abre em tela cheia e libera o som. É regra do navegador, nenhum site abre em tela cheia sozinho. No aplicativo (Android e TV box) já abre em tela cheia e com som.',
          'Cada produto passa com foto, nome e preço, sem a descrição. Nome comprido diminui para caber, e a foto larga ou alta demais aparece inteira.',
          '**Vídeo**: toque em **Enviar vídeo** e escolha um arquivo **MP4** de até **200 MB**. Cada loja tem **um vídeo**: ao enviar outro, o antigo é apagado quando o novo termina de subir. Ele passa inteiro e vai até o fim antes do próximo item.',
          '**Som do vídeo**: ligue ou desligue na tela **Oxe TV**. Se o vídeo estiver mudo na TV, toque na tela ou aperte **OK** uma vez. A prévia do painel é sempre sem som. Quando um pedido fica pronto, o som do vídeo abaixa para o aviso ser ouvido.',
          'Vídeo de celular pode vir num formato que a TV não toca (HEVC). O sistema avisa: exporte de novo em **MP4 com H.264**, de preferência em 1920 x 1080. Quanto menor o arquivo, mais leve para a TV e para a internet da loja.',
        ],
        tip: 'A Oxe TV é liberada pelo nosso suporte, loja por loja. Veja em **Oxe Loja**.',
      },
      {
        title: 'Totem de autoatendimento',
        steps: [
          'No tablet ou na tela do totem, abra o endereço do painel seguido de **/totem** (aparece em **Telas**). A tela mostra um código.',
          'Em **Telas**, digite o código, dê um nome (ex.: Totem da entrada) e escolha o tipo **Totem de autoatendimento**. O totem abre sozinho com a marca da loja.',
          'O cliente toca na tela, escolhe **Comer aqui** ou **Para levar** (só aparece o que a loja aceita), monta o pedido no cardápio e informa o nome. O WhatsApp é opcional, para juntar pontos ou selos.',
          'Para escrever o nome, o WhatsApp ou uma observação, abre o **teclado do próprio totem**, com o texto grande em cima. O teclado do Android não aparece.',
          'No fim aparece a **senha** (o número do pedido), o valor a pagar no caixa e um **QR Code** para acompanhar no celular.',
        ],
        items: [
          'Enquanto ninguém está pedindo, a tela inicial passa os **produtos com foto** (promoções e mais pedidos primeiro, até 15, 6 segundos cada), com nome e preço (e a descrição, nas telas altas). O botão **Toque para fazer seu pedido** e o aviso **Pagamento no caixa** ficam no rodapé, sem cobrir a foto, e um toque em qualquer lugar começa o pedido. Produto sem foto ou em falta não entra. Sem nenhum produto com foto, aparece a tela inicial de antes, com a capa da loja.',
          'O pedido entra no quadro com a origem **Totem**, a receber, pelo mesmo fluxo do cardápio online (aceite, monitor da cozinha, impressão). Ao receber, use **Receber pagamento**.',
          'As categorias aparecem com **Promoções** e **Mais pedidos** primeiro e as demais em **ordem alfabética**. Se não couberem na tela, aparece **Ver mais** no fim da lista. Para mostrar ou esconder as duas primeiras, use **Identidade visual**.',
          'A coluna de categorias se ajusta ao **tamanho dos nomes**. Nomes muito longos continuam na linha de baixo.',
          'Ao tocar num produto, a **foto fica parada** (ao lado, com a tela deitada; em cima, com a tela em pé) e os **complementos** aparecem logo na abertura, em quadros grandes. Se houver mais, aparece **Ver mais opções**. O cliente toca em qualquer parte do quadro para marcar.',
          'Com o **programa de pontos** ligado, o totem mostra os prêmios, quantos pontos custa cada produto e quanto o pedido rende. O saldo não aparece, porque a tela é pública. A troca é no caixa, com o atendente, ou no cardápio online.',
          'Se a página recarregar no meio do pedido, ele continua de onde parou (até 1 minuto sem toque).',
          'Depois da senha, ou se o cliente deixar a tela parada por 1 minuto ("Ainda está aí?"), tudo é apagado e o totem volta para o início. Nada fica guardado no aparelho.',
          'Com a loja fechada ou pausada, o totem mostra "Estamos fechados no momento".',
          '**Instale como aplicativo**: na tela do código, toque em **Instalar como aplicativo (tela cheia)** (Chrome no Android). O totem ganha um ícone **Totem** na tela inicial e abre sempre em tela cheia, sem a barra de endereço. No iPad: Compartilhar → Adicionar à Tela de Início.',
          '**Aplicativo para tablet e TV box Android**: no aparelho, abra o endereço do painel seguido de **/totem.apk** (no navegador ou no aplicativo **Downloader**), permita instalar e abra o **Oxe Totem**. Ele mantém a tela acesa, fica em tela cheia e volta sozinho quando a internet cai. Novidades do totem chegam sem reinstalar.',
          'Para o Oxe Totem **abrir sozinho ao ligar** o aparelho, toque em **Permitir** na primeira vez e libere **Aparecer sobre outros apps**. Alguns TV box também pedem para liberar a inicialização automática nas configurações deles.',
          '**Apareceram pontinhos no lugar do código?** O aparelho está sem internet ou com o navegador antigo. O totem precisa da **versão 99 ou mais nova**: atualize o **Chrome** e o **Android System WebView** na Play Store.',
          'O TV box precisa estar ligado a uma **tela de toque**: numa TV comum o cliente não consegue tocar para pedir.',
          'Para o cliente não sair do aplicativo pelos botões do tablet, fixe a tela (Android: Configurações → Segurança → Fixar app).',
        ],
      },
      {
        title: 'Comanda para marcar à mão, lida pela câmera',
        steps: [
          'Para o self-service por valor, cadastre um produto (ex.: **Self-service**) e marque **Valor na hora** no **Cardápio**. Ele não aparece no cardápio online nem no totem: o valor é informado ao lançar.',
          'Em **Comandas → Para marcar à mão**, escolha a **linha do valor** (o produto Self-service) e os **itens com quantidade** (bebidas, sobremesas, prato feito…), até 14. Salve o modelo.',
          'Em **Onde imprimir**, escolha **Folha A4** (papel comum, 4 ou 2 comandas por folha; corte na linha pontilhada) ou **Impressora térmica 80 mm** (a mesma dos pedidos, uma comanda por corte). Em **Imprimir**, escolha os números (ex.: 1 a 40). Na térmica, use margens “Nenhuma” e escala 100%.',
          'No salão, o atendente **pinta as bolinhas**: o valor da balança, um número por linha (R$ 32,50 = Centena 0, Dezena 3, Unidade 2, Centavo ×10 5, Centavo 0), e a quantidade de cada item. Pode somar: pintar 2 e 3 dá 5.',
          'No caixa, abra **Ler comanda com a câmera** no celular, fotografe a comanda inteira (os 4 quadrados pretos precisam aparecer), confira, escolha a forma de pagamento e toque em **Receber e lançar**.',
        ],
        items: [
          'O pedido entra como **Balcão**, já recebido e concluído, com o nome "Comanda 012", e vai para o caixa e os relatórios. A foto da comanda fica guardada no pedido (**ver foto da comanda**).',
          'Se a mesma comanda já foi lançada no dia, a tela avisa antes de lançar de novo.',
          'A foto pode ser tirada de lado ou torta: o leitor endireita sozinho. Evite sombra forte sobre a comanda.',
          'Ao mudar o modelo, as comandas impressas antes deixam de ser lidas: imprima de novo.',
          'O produto **Valor na hora** também pode ser lançado à mão em **Novo pedido**: ao escolher o produto, o painel pede o valor.',
        ],
        tip: 'Use caneta escura e pinte a bolinha inteira. Um X fraco pode não ser lido; nesse caso corrija na tela de conferência.',
      },
      {
        title: 'Separar cozinha e balcão (ou bar)',
        items: [
          'Em **Cardápio**, cada categoria tem o seletor **Preparo**: Cozinha, Cozinha 2, Churrasqueira, **Bar / Balcão** ou **Não vai para a cozinha** (ex.: produtos prontos de geladeira). Exemplo: sanduíche na Cozinha; café com leite e fatia de torta no Bar / Balcão.',
          'Cliente da comanda pediu mais? Só os itens novos voltam para a tela do local certo, com o selo **Itens somados**, e o relógio começa de novo. O que já foi feito não aparece outra vez.',
          'Um pedido com frango e refrigerante aparece na TV da Cozinha só com o frango e na do Bar só com o refrigerante. Cada um marca a sua parte.',
          'O pedido só fica pronto quando todos os locais terminam. Na tela **Tudo** aparece o que falta (ex.: "Cozinha … · Bar ✓").',
        ],
      },
      {
        title: 'Usar o monitor no dia a dia',
        items: [
          'Aparecem os pedidos em **Fazendo**. Pedido novo toca o som da loja. No monitor o som fica **sempre ligado**: se o navegador bloquear, a tela pede um toque para ativar.',
          'Cada card mostra o número, o tipo (Entrega, Retirada, Mesa), a origem, o tempo de preparo e as observações de cada item em destaque.',
          'O card fica **amarelo** e depois **vermelho** conforme o tempo (padrão 10 e 20 minutos; mude na engrenagem ⚙).',
          'Toque num item para riscar enquanto prepara. Toque em **Pronto ✓** quando terminar. Errou? Use **Desfazer** ou toque no número na barra **Prontos** embaixo.',
          'Se alguém tocar em **Servido**, **Pronto** ou finalizar antes de a cozinha marcar, o painel pergunta se ela já terminou, porque o pedido sai da tela da cozinha. A pergunta só aparece em loja que marca os pedidos no monitor.',
          'Pedido pronto muda de coluna sozinho no quadro: **retirada** vai para Entrega e **mesa ou comanda** vai para Consumindo. Balcão sem mesa vai para Entrega. Pedido de **entrega** fica em Fazendo com a etiqueta **Pronto na cozinha**, e o atendente despacha como sempre.',
          'Também dá para abrir o monitor no computador do balcão, com o seu login: menu **Monitor da cozinha**.',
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
          'Toque em **Despachar** no card (ou arraste para Entrega).',
          'Escolha o entregador. O sistema já sugere quem **aceitou a chamada** ou o **1º da fila**, e mostra quem está na loja, voltando ou **em rota**. Motoboy de aplicativo? Use "Sem entregador definido".',
          'Marque outros pedidos para irem **na mesma rota**. O sistema localiza os endereços e já mostra a **ordem mais curta** saindo da loja.',
          'Quer outra ordem? Use as setas. Endereço não achado no mapa vai para o fim: toque em **ajustar** e cole o link do Google Maps do cliente.',
          'Depois de despachar: **Imprimir rota** e/ou **Enviar pelo WhatsApp** para o entregador.',
        ],
      },
      {
        title: 'Fila na loja e chamar o entregador',
        items: [
          'Em **Entregadores → Agora** (ou no botão Entregadores da tela de Pedidos), a **Fila na loja** mostra quem está esperando, pela **ordem de chegada**.',
          'O entregador entra na fila tocando em **Cheguei na loja** no app. O celular confere a localização: só vale perto da loja (uns 150 metros). Sem app ou sem GPS? Toque em **Marcar chegada** ao lado do nome.',
          'Quem terminou as entregas mas ainda não chegou aparece em **Voltando**: não entra na fila até chegar.',
          '**Chamar o próximo**: escolha os pedidos que ele vai levar (opcional) e chame. O primeiro da fila recebe o aviso no celular com a quantidade de pedidos, os bairros e quanto vai ganhar, e tem **1 minuto** para **Aceitar** ou **Recusar**.',
          'Recusou: ele mantém o lugar na fila e a chamada passa para o próximo. Não respondeu em 1 minuto: vai para o fim da fila e a chamada passa para o próximo. Ninguém aceitou: aparece um aviso para chamar quem está voltando ou pelo WhatsApp.',
          'Também dá para tocar em **Chamar** ao lado de um entregador específico (inclusive quem está voltando). Nesse caso, se ele recusar, a chamada não passa para outro.',
          'Aceitou: aparece **Aceitou: vindo buscar**, e ao despachar ele já vem escolhido. Ao receber a rota, ele sai da fila sozinho; quando voltar, toca em Cheguei de novo e entra no fim.',
        ],
        tip: 'Para receber as chamadas com o app fechado, o entregador toca em **Ligar** em "Trabalho agora" no app e permite os avisos. No iPhone, só com o app na Tela de Início. Com o app aberto, a chamada aparece na tela com som.',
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
          '**Localização no mapa**: depois de iniciar a rota, a página pede a localização e passa a enviar a posição a cada 2 minutos. Em **Entregadores → Agora**, o mapa mostra a loja, cada entregador e as paradas que faltam.',
          'A posição só chega com a **página da rota aberta e a tela ligada** (a página mantém a tela acesa). Se o entregador bloquear o celular ou trocar de app, o mapa mostra **sem sinal há X min**.',
          'A localização é usada só durante a rota: quando a rota termina, o envio para e a posição é apagada.',
        ],
      },
      {
        title: 'Cadastro e acerto dos entregadores',
        items: [
          'Em **Entregadores → Cadastro**: nome, celular, veículo, lojas em que trabalha e como recebe: a taxa de entrega inteira, valor fixo por entrega, parte da taxa ou diária.',
          'Em **Acerto**: escolha o período e veja o que cada um tem a receber. **Pagar** registra o pagamento (com bônus ou desconto), e as entregas não entram no próximo acerto. Dá para estornar e exportar em planilha.',
          '**App do entregador** (aba **App**): o entregador instala o app pelo endereço /entregador, entra com o WhatsApp e um PIN, informa o **veículo** (tipo e placa vão para o cadastro dele aqui, e se ele trocar no app, atualiza sozinho) e vê, de todas as lojas para quem entrega, as entregas e quanto tem a receber, pela mesma conta do Acerto. Para entrar na sua loja ele lê o **QR** ou digita o **código** (6 letras, não vence) e você **aprova**, ligando ao cadastro dele. Dá para gerar um código novo, **encerrar o acesso** (ele continua vendo o histórico e o saldo até você pagar; **desativar** o entregador já encerra o acesso) e gerar um código para ele **trocar o PIN**.',
        ],
      },
    ],
  },
  {
    id: 'equipe',
    icon: Users,
    title: 'Equipe e permissões',
    where: 'Menu → Equipe',
    href: '/painel/equipe',
    intro: 'Cada pessoa entra com o próprio login e vê só o que a função permite, nas lojas em que trabalha.',
    topics: [
      {
        title: 'Cadastrar alguém da equipe',
        steps: [
          'Toque em **+ Adicionar pessoa** e informe nome, WhatsApp (serve de login) e, se quiser, e-mail.',
          'Escolha a função: **Gerente**, **Atendente**, **Garçom / Balcão** ou **Cozinha**.',
          'Marque **Todas as lojas** ou só as lojas em que a pessoa trabalha.',
          'Passe a **senha de primeiro acesso**: no primeiro login, a pessoa cria a própria senha.',
        ],
        items: [
          '**Gerente**: faz tudo nas lojas dele (cardápio, cupons, entregadores, garçons, relatórios, fechamento e consulta do caixa), menos cadastrar a equipe, que é só do dono.',
          '**Atendente**: lança e movimenta pedidos, despacha as entregas, abre o caixa e lança sangrias e reforços, sem ver faturamento, fechar o caixa nem mudar configurações.',
          '**Garçom / Balcão**: para quem atende e não mexe com dinheiro. É também o acesso do **site do garçom**, no celular. Lança pedidos, soma itens na comanda, imprime e move entre Pedido, Fazendo e Pronto/Servido. **Não** recebe, não fecha conta, não dá desconto, não despacha entrega, não cancela e não tira nem diminui item já lançado (isso é com o caixa).',
          'Exemplo de padaria: quem serve entra como **Garçom / Balcão**; quem fica no caixa, como **Atendente** (ou **Gerente**, se for fechar o caixa no fim do dia).',
          '**Cozinha**: vê os pedidos e imprime a comanda.',
          'Quem acessa só algumas lojas não altera o que vale para a marca inteira (identidade visual e cartão fidelidade).',
          'Saiu da empresa? **Desative** o acesso: o histórico de pedidos continua.',
        ],
      },
    ],
  },
  {
    id: 'cupons',
    icon: TicketPercent,
    title: 'Cupons e fidelidade',
    where: 'Menu → Cupons e fidelidade',
    href: '/painel/cupons',
    intro: 'Descontos que o cliente aplica ao finalizar o pedido e os pontos ou selos, que fazem o cliente voltar a pedir pelo seu link.',
    topics: [
      {
        title: 'Programa de pontos',
        steps: [
          'Abra **Pontos** e toque em **Ligar os pontos**. Escolha quantos pontos o cliente ganha a cada R$ 1 e, se quiser, um bônus no primeiro pedido e uma validade.',
          'Toque em **+ Novo prêmio** e escolha: **desconto em R$**, **produto grátis** ou **entrega grátis**, e quantos pontos custa. A tela mostra quanto o cliente precisa gastar e quanto a loja devolve.',
          'Pronto: no cardápio aparece a faixa **Junte pontos** com a lista de prêmios. O produto que é prêmio mostra quantos pontos custa.',
          'O cliente digita o celular ao finalizar, vê o saldo e, no pagamento, marca o prêmio. O desconto entra na hora; se for um produto, ele vai para a sacola sozinho.',
        ],
        items: [
          'Os pontos são do **telefone** do cliente e valem em todas as lojas da marca. Contam só os produtos, já com desconto; a entrega não conta.',
          'Eles entram quando o pedido é **concluído e pago**. No fiado, quando o cliente paga. Pedidos do iFood, da 99Food e da Quero não contam.',
          'Pedido cancelado ou reaberto: os pontos ganhos saem e os usados voltam.',
          'Em **Novo pedido**, digite o WhatsApp do cliente: aparecem os pontos dele e os prêmios que já pode trocar.',
          'Em **Clientes e fiado**, a ficha mostra o saldo, o extrato e os botões para dar ou tirar pontos, sempre com o motivo.',
          'Os pontos não se somam a cupom. Pontos e cartão de selos não funcionam juntos: ligar um desliga o outro.',
        ],
        tip: 'O comum é devolver de 5% a 10%. Com 1 ponto por R$ 1, R$ 10 de desconto por 100 pontos devolve 10%.',
      },
      {
        title: 'Cartão de selos',
        steps: [
          'Abra **Selos** e toque em **Ligar**.',
          'Defina quantos **pedidos para ganhar** (de 2 a 50), o **prêmio** em R$ de desconto e, se quiser, um **pedido mínimo** para o pedido contar.',
          'Pronto: vale para todas as lojas da marca, contando a partir do dia em que foi ligado.',
        ],
        items: [
          'Os pedidos são contados pelo **telefone** do cliente, e só contam os concluídos.',
          'Na finalização, ao digitar o telefone, o cliente vê quantos selos já tem. Com o prêmio disponível, ele escolhe usar ali mesmo.',
          'O prêmio não se soma a cupom. Pedido cancelado devolve o prêmio.',
          'Só quem acessa todas as lojas pode ligar ou alterar o cartão.',
        ],
      },
      {
        title: 'Criar um cupom de desconto',
        items: [
          'Tipos: **percentual** (com teto opcional), **valor fixo** ou **frete grátis**.',
          'Regras: pedido mínimo, início e fim, limite total de usos, usos por cliente (pelo telefone) e só no primeiro pedido.',
          '**Público** aparece no topo do catálogo; **privado** só funciona para quem tem o código.',
          '**Frete grátis acima de um valor** (ex.: R$ 60): crie um cupom **frete grátis**, com pedido mínimo de R$ 60, **sem limite por cliente** (deixe vazio) e marque **Mostrar no catálogo**. O cliente toca no cupom ao finalizar.',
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
      {
        title: 'Imprimir o QR Code do cardápio (placa ou cupom de 80 mm)',
        steps: [
          'Em **Divulgar → QR Code para imprimir**, toque em **Criar placa**. Ela já vem com o seu logo, as suas cores e o QR Code do cardápio.',
          'Mude a chamada e o fundo se quiser (o **branco** gasta menos tinta). Com mais de uma loja, escolha a loja.',
          '**Imprimir 3 em A4** para a impressora comum (é só recortar), **Imprimir 1** para papel 10 × 15 ou **Baixar imagem** para mandar à gráfica.',
          'Só tem impressora de cupom? Use **Imprimir em 80 mm (cupom)**: sai em preto e branco, com o passo a passo, o endereço para digitar e o WhatsApp da loja. O papel de cupom apaga com o tempo: troque quando clarear.',
          'Na janela de impressão, use **escala 100%**, e teste o QR Code com o celular antes de imprimir várias.',
        ],
        tip: 'Celular antigo pode não ler QR Code pela câmera: por isso a placa também traz o endereço para digitar. O pedido feito pela placa chega como **Catálogo · Panfleto / QR**: dá para ver em Relatórios quanto ela vende.',
      },
      {
        title: 'Imprimir etiquetas de mesa com número e QR Code',
        steps: [
          'Em **Divulgar → Etiquetas de mesa**, toque em **Criar etiquetas** e escolha o modelo: Clássico, Noite, Editorial ou Cantina.',
          'Confira o nome e diga de qual a qual mesa. Para repor uma só, repita o número nos dois campos (exemplo: da 7 até a 7).',
          'Escolha o papel: **Etiqueta 10 × 15 cm** ou **Impressora de cupom (80 mm)**, e toque em **Imprimir**.',
          'Na janela de impressão, use orientação **Retrato**, escala **100%** e sem margens.',
          'Imprima uma primeiro e leia o QR Code com o celular. Se deu certo, faça as outras.',
        ],
        items: [
          'Em 80 mm, com a impressora do caixa escolhida em **Impressoras**, as etiquetas saem direto, uma por vez.',
          'O QR Code abre o cardápio da loja. O número da mesa é para o cliente e o garçom: o pedido feito pelo celular **não** chega com a mesa marcada.',
          'A etiqueta térmica escurece com calor e risca. Cole em uma plaquinha e evite panela quente e álcool.',
        ],
      },
      {
        title: 'Saber de qual rede vêm os pedidos',
        items: [
          'Em **Divulgar → Links do cardápio por rede**, copie o link de cada lugar: Instagram (bio, posts e Stories), Facebook, WhatsApp, Google, TikTok e panfleto/QR.',
          'Na arte, escolha **Onde vai postar**: o link da legenda e o QR já saem marcados com a rede.',
          'O pedido feito por esse link chega como **Catálogo · Instagram** (ou a rede do link). Vale por 24 horas depois que o cliente abre o link.',
          'Pedido que chegou no Direct do Instagram ou no Messenger e foi lançado no painel: escolha a origem **Instagram** ou **Facebook** em + Novo pedido.',
          'Em **Relatórios → Por origem** aparece quanto cada rede vendeu.',
        ],
        tip: 'Troque o link da bio do Instagram pelo link marcado: em poucos dias você sabe quantos pedidos o Instagram traz.',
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
          'Faturamento ou pedidos por dia (7, 30, 90 dias, mês atual ou **Período**, com as datas De e Até que você escolher, até 1 ano), comparando com o período anterior de mesmo tamanho.',
          'Divisão por origem (catálogo, balcão, iFood, Instagram…) e por tipo (entrega, retirada, no local). Pedido do catálogo feito por link marcado aparece separado, ex.: Catálogo · Instagram.',
          'Horários de pico, média por dia da semana, mais vendidos e sabores mais pedidos.',
          'Se a loja fecha depois da meia-noite, o pedido da madrugada conta para a noite anterior.',
        ],
      },
      {
        title: 'Visitas ao cardápio',
        items: [
          'Em **Relatórios → Visitas ao cardápio**: quantas pessoas abriram o cardápio em cada dia do período escolhido, numa linha. Passe o mouse ou toque no gráfico para ver um dia.',
          'Cada aparelho conta **uma vez por dia**: recarregar a página não aumenta o número. A mesma pessoa no celular e no computador conta duas vezes.',
          '**Horários em que abrem o cardápio**: as visitas de cada hora do dia e, embaixo, os pedidos da mesma hora. Vale a hora da **primeira** visita do dia de cada aparelho. Muita visita e nenhum pedido antes de abrir? Pense em abrir mais cedo ou aceitar pedido agendado.',
          '**A cada 100 visitas** mostra quantos pedidos vieram do cardápio. Muita visita e pouco pedido? Confira preços, fotos, taxa de entrega e horário de funcionamento.',
          'Totem, pedidos do robô do WhatsApp e quem está com o painel aberto no mesmo navegador não entram na conta. Para testar, abra o cardápio em uma **janela anônima**.',
          'A contagem começa na primeira visita depois desta novidade; dias anteriores aparecem como **sem contagem**. Nenhum dado do visitante é guardado.',
        ],
      },
      {
        title: 'Vendas por atendente e comissão',
        items: [
          'Cada item lançado no painel guarda **quem lançou e a que horas**. Aparece no detalhe do pedido, embaixo do item. Se duas pessoas somarem o mesmo produto, sai separado (ex.: 1x Maria, 14:02 · 2x José, 14:30).',
          'Em **Relatórios → Vendas por atendente**: quanto cada pessoa vendeu no período, só dos itens que ela lançou. Conta pedido **concluído**, já com o desconto dividido entre os itens e sem taxas.',
          'A loja paga comissão? Em **Lojas → Dados**, marque **Pagar comissão para quem lança os pedidos** e informe o percentual (um só para todos). O relatório passa a mostrar o valor de cada um. Mudar o percentual muda também o cálculo dos períodos passados.',
          'O relatório só calcula: o pagamento é feito por fora (se sair da gaveta, lance uma **sangria** no Caixa).',
          'Pedido com **garçom** escolhido não gera comissão aqui, para não pagar duas vezes: a dele fica em **Garçons → Acerto**.',
          'Pedidos feitos pelo cliente (app, totem) e os lançados antes desta novidade não têm nome.',
        ],
        tip: 'Cada pessoa precisa entrar com o **próprio login** (Equipe). Se todos usarem o mesmo, tudo sai em um nome só.',
      },
      {
        title: 'Avaliações dos clientes',
        items: [
          'Depois que o pedido é concluído, o cliente pode dar de 1 a 5 estrelas e deixar um comentário (até 7 dias depois).',
          '**Pedido automático no WhatsApp**: com o plugin aberto e **Avisar o cliente do pedido** ligado, ao concluir o pedido o cliente recebe o link da avaliação na conversa dele, uma vez por pedido. Desligue em **Lojas → Dados → Pedir avaliação pelo WhatsApp**.',
          'Vale também para pedido do cardápio, do telefone e do balcão, se o número do cliente já tiver conversa com a loja no WhatsApp (plugin 1.4.0 ou mais novo). Quem nunca conversou com a loja não recebe sozinho: abra o pedido concluído e toque em **Pedir avaliação**, ao lado do telefone.',
          'Pedidos do iFood, da 99Food e da Quero ficam de fora: o cliente avalia no aplicativo deles.',
          'Em **Relatórios → Avaliações dos clientes**: a nota média, quantas avaliações de cada nota e os comentários mais recentes.',
          'As avaliações são **anônimas**: aparecem sem nome, número do pedido e horário, só com o dia. Não existe página pública de avaliações, só a loja vê.',
        ],
      },
    ],
  },
  {
    id: 'caixa',
    icon: Wallet,
    title: 'Caixa',
    where: 'Menu → Caixa',
    href: '/painel/caixa',
    intro: 'Abertura com o fundo de troco, sangrias e reforços durante o expediente e fechamento com a conferência do dinheiro. Entram no caixa os pedidos feitos com ele aberto e também os de hoje que chegaram antes da abertura (ex.: pedido do app antes de abrir), para nenhum ficar de fora.',
    topics: [
      {
        title: 'Abrir o caixa',
        steps: [
          'Em **Caixa**, digite o **fundo de troco** (o dinheiro que já está na gaveta) e toque em **Abrir caixa**.',
          'Cada loja tem o seu caixa, e só um fica aberto por vez. Atendente, gerente e dono podem abrir.',
        ],
      },
      {
        title: 'Sangria e reforço',
        items: [
          '**Sangria**: dinheiro que saiu da gaveta. Escolha para quê: entregador (dá para escolher qual), garçom (na loja com garçons), fornecedor, despesa da loja, retirada do dono ou outro, e descreva se quiser (ex.: gás, verduras).',
          '**Reforço**: dinheiro que entrou na gaveta, como troco trazido do banco.',
          'Lançou errado? O gerente apaga o lançamento enquanto o caixa está aberto.',
        ],
      },
      {
        title: 'Totais e fechamento (gerente e dono)',
        items: [
          '**Total do caixa** = fundo de troco + faturamento + reforços − sangrias. A venda no **fiado** fica fora do total e entra no caixa do dia em que a pessoa paga. O quadro **Onde está o dinheiro** mostra cada parte: na gaveta (dinheiro), Pix, cartões (maquininha), pago no app (a plataforma repassa depois) e o fiado recebido.',
          'O resumo separa duas contas. **Faturamento**: tudo o que a loja vendeu (produtos + taxas de entrega + taxa de serviço − descontos), sem os cancelados, com quanto já foi recebido e quanto falta receber. **Dinheiro na gaveta**: só o dinheiro físico (fundo de troco + vendas em dinheiro + reforços − sangrias, com as sangrias por tipo). Pix, cartão e apps não passam pela gaveta.',
          'O resumo mostra o faturamento **por forma de pagamento** (dinheiro, Pix, crédito, débito, vale, pago no app) e **por plataforma** (balcão, catálogo, WhatsApp, iFood, 99Food, Quero…), além do que está a receber, cancelados e em andamento.',
          '**Dinheiro esperado na gaveta** = fundo de troco + vendas em dinheiro + reforços − sangrias.',
          'Para fechar: toque em **Fechar caixa**, conte o dinheiro da gaveta e digite o total. O painel mostra na hora se bateu, sobrou ou faltou, e guarda tudo no histórico.',
          'O atendente abre o caixa e lança sangrias e reforços, mas não vê os totais nem fecha.',
          '**Imprimir**: no resumo do caixa aberto (parcial) ou no detalhe de um caixa fechado (fechamento), sai uma folha para impressora térmica ou comum, com espaço para assinatura.',
        ],
      },
      {
        title: 'Clientes',
        items: [
          'O cliente do pedido lançado no painel entra no cadastro **mesmo sem telefone**, só com o nome. O mesmo nome sem telefone é tratado como a mesma pessoa: para separar dois clientes, use o nome completo ou informe o telefone.',
          'Em **Clientes e fiado**, busque por nome ou telefone e ordene por pedido mais recente, quem mais compra ou maior fiado.',
          'A ficha mostra os pedidos, o total comprado, os endereços usados, os pontos e o fiado em aberto.',
          'Quem pede pelo cardápio ou informa o WhatsApp entra sozinho. Para funcionário, entregador ou cliente de caderno, use **Novo cadastro**.',
        ],
      },
      {
        title: 'Fiado (vender para pagar depois)',
        steps: [
          'Em **Lojas → Dados**, marque **Vender fiado (pagar depois)**.',
          'Funcionário ou entregador? Cadastre em **Clientes e fiado → Novo cadastro** (o WhatsApp é opcional). Dá para pôr um **limite de fiado**: vazio é sem limite, zero não vende fiado para a pessoa.',
          'O cliente só avisou na hora de pagar? Ao concluir o pedido, em **Receber pagamento**, escolha **Fiado (paga depois)** e a pessoa.',
          'No **Novo pedido**, digite o nome e escolha a pessoa na lista. Em pagamento, escolha **Fiado**. O pedido entra na conta dela.',
          'Para receber (gerente e dono), abra **Clientes e fiado → Fiado** e toque em **Receber**. Escolha como pagou: dinheiro, Pix, cartão, **desconto no salário** ou outro. Pagou só uma parte? Mude o valor: os pedidos mais antigos são quitados primeiro.',
          'O valor entra no **caixa aberto no dia do pagamento**. O faturamento não muda: a venda já contou no dia em que foi feita. Desconto no salário quita a conta sem entrar dinheiro.',
          '**Lançar na conta**, sem pedido: em **Clientes e fiado → Fiado** ou na ficha da pessoa. **Dívida ou cobrança** (caderno antigo, uniforme) só soma na conta. **Vale** em dinheiro sai da gaveta como sangria do caixa aberto; por Pix, não mexe no caixa.',
          '**Entregador**: em **Entregadores → Acerto**, ao tocar em **Pagar**, o fiado dele aparece para descontar do valor das entregas.',
          'Lançou errado? Em **Recebidos**, toque em **Estornar** enquanto o caixa daquele dia estiver aberto.',
        ],
      },
      {
        title: 'Consultar caixas por período',
        items: [
          'Em **Caixa → Consultar caixas**, escolha Hoje, 7 dias, 30 dias, Este mês ou **Período** (datas De e Até).',
          'Aparecem os caixas do período, com quem abriu e fechou, vendas, sangrias e a diferença na gaveta, e o **total do período** por forma de pagamento e por plataforma. Toque em um caixa para ver o detalhe.',
        ],
      },
    ],
  },
  {
    id: 'garcons',
    icon: ConciergeBell,
    title: 'Garçons e taxa de serviço',
    where: 'Menu → Garçons',
    href: '/painel/garcons',
    intro: 'Para quem atende mesa com garçom: a taxa de serviço entra na conta da mesa e o painel calcula quanto cada garçom tem a receber. A loja que não usa garçom não vê nada disso.',
    topics: [
      {
        title: 'Ligar na loja',
        steps: [
          'Em **Lojas**, abra a loja e, em **Dados**, procure o quadro **Garçons e taxa de serviço**.',
          'Marque **Usar garçons**. O menu **Garçons** aparece.',
          'Se a loja cobra, marque **Cobrar taxa de serviço nos pedidos de mesa** e informe o percentual (ex.: 10%). A taxa é calculada sobre os itens, já com o desconto.',
          'Em **Como o garçom recebe**, escolha: **a taxa de serviço dos pedidos dele** ou **comissão sobre as vendas dele** (cada garçom com o seu percentual).',
          'Em **Garçons → Cadastro**, toque em **Novo garçom** e informe o nome (WhatsApp e comissão são opcionais).',
        ],
      },
      {
        title: 'Garçom lançando pelo celular',
        steps: [
          'Em **Equipe**, o dono cadastra a pessoa com a função **Garçom / Balcão**. O WhatsApp serve de login.',
          'Se a loja usa garçons, em **Garçons → Cadastro** ponha o **mesmo WhatsApp**: as mesas e a taxa de serviço ficam no nome dele. Sem isso, o site pergunta quem está atendendo na primeira vez.',
          'Em **Mesas**, toque em **Garçom no celular**: o garçom aponta a câmera para o QR (ou digita o endereço, que termina em **/garcom**) e entra.',
          'Ele toca na mesa, escolhe os itens, confere e toca em **Enviar pedido**. O pedido cai no quadro e na cozinha na hora.',
        ],
        items: [
          'Mesa ocupada: **Adicionar itens** soma na mesma conta. Dois garçons podem lançar na mesma mesa ao mesmo tempo.',
          'Comanda ou mesa fora da lista: digite o número em **Nº da mesa ou comanda**.',
          'Itens escolhidos e não enviados ficam guardados naquele celular por 3 horas.',
          '**Pedir a conta**: o cliente quer pagar? O garçom abre a mesa e toca no botão. O caixa ouve um som, vê o aviso em qualquer tela do painel e a mesa fica **vermelha** em **Mesas**. Se o cliente pedir mais alguma coisa, o aviso sai e é só pedir a conta de novo.',
          'O garçom vê a conta e troca o cliente de mesa. Receber, tirar item, dar desconto e cancelar continuam com o caixa.',
          'No menu do site, **Instalar app** deixa o ícone na tela do celular. Precisa de internet para enviar.',
        ],
      },
      {
        title: 'No pedido de mesa',
        items: [
          'No **Novo pedido**, com a modalidade **Mesa**, escolha o **Garçom** que atendeu.',
          'A **taxa de serviço** aparece no total, no pedido e na comanda impressa. O cliente não quis pagar? Desmarque **Cobrar taxa de serviço** no pedido.',
          'A taxa vale só para Mesa/comanda lançada no painel. Entrega, retirada e pedidos do cardápio online não têm taxa de serviço.',
          'No caixa e nos relatórios a taxa entra nas vendas, e o caixa mostra quanto dela foi cobrado.',
        ],
      },
      {
        title: 'Acerto e pagamento (gerente e dono)',
        steps: [
          'Em **Garçons → Acerto**, escolha o período: Hoje, Ontem, 7 dias, Este mês ou **Período**.',
          'Cada garçom aparece com os pedidos, as vendas, a taxa de serviço e o valor **A pagar**. Conta o pedido concluído, pelo dia em que foi feito; cancelado não entra.',
          'Toque em **Pagar**: dá para somar um **bônus** ou descontar um **vale**, e escrever uma observação.',
          'Pagou com o dinheiro da gaveta? Deixe marcado **Pago com dinheiro do caixa**: a sangria entra sozinha no caixa aberto. Pagou por Pix? Desmarque.',
          'Os pedidos pagos ficam marcados: não entram de novo no próximo acerto. Os pagamentos do período aparecem logo abaixo.',
        ],
        items: [
          'Garçom saiu? Em Cadastro, toque em **Desativar**: ele some do Novo pedido, mas continua no acerto do que já atendeu.',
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
          'Abre o seu link. No topo vê a capa, se a loja está aberta, o tempo de entrega, o horário de hoje e as formas de pagamento aceitas (as bandeiras de vale ficam em **Informações**). Busca o produto ou toca na categoria.',
          'Quem nunca pediu por aquele celular vê a faixa **Como fazer seu pedido**, com 3 passos e o WhatsApp da loja. Ela some depois do primeiro pedido, ou no ×.',
          'Escolhe os produtos e os complementos (o botão **Continuar** leva até a escolha obrigatória que falta) e vai para a sacola. Lá aparecem o **Peça também**, com os mais vendidos da loja, e o cupom.',
          'Na pizza, tocar em um sabor abre a tela daquele sabor: o cliente escolhe o **tamanho**, já com o preço de cada um. Os outros sabores aparecem logo abaixo dos tamanhos: para dividir, é só marcar mais um. **Ver mais** abre a lista inteira.',
          'Na **busca**, quem tem a palavra no nome aparece antes de quem só tem nos ingredientes. Não precisa de acento.',
          'Finaliza em **3 passos**: **Seus dados** (o telefone vem primeiro e já puxa o nome e o último bairro de quem já pediu; sem o DDD, o cardápio completa com o da loja), **Entrega** e **Pagamento**. O endereço do último pedido feito naquele aparelho já vem preenchido, com o bairro, mesmo que o pedido tenha sido em outra loja da mesma cidade (a taxa é sempre a da sua loja). Se a loja não entrega no bairro ou usa outro nome, o cliente escolhe na lista.',
          'Se o endereço veio do último pedido, o cardápio pergunta **É para entregar neste endereço?** antes do pagamento, porque muita gente pede fora de casa e esquece de trocar. Quem já liberou a localização e está longe vê também a distância aproximada.',
          'Na entrega, pode tocar em **Estou no endereço de entrega**: o celular manda a localização exata, e o pedido aparece com **Localização enviada pelo cliente**. A rota e o QR do entregador vão direto ao ponto.',
          'Escolhe entrega (pelo bairro), retirada ou consumo no local, e paga na entrega com uma das formas que a loja aceita: Pix, dinheiro (com troco), cartão ou vale-refeição, dizendo a bandeira.',
          'Se a loja aceita, escolhe **O quanto antes** ou agenda um dia e horário.',
          'Acompanha o pedido numa página que atualiza sozinha. Recebe também um **aviso no celular a cada etapa**: no primeiro pedido o celular pergunta se pode avisar, e nos próximos já vem ligado. Para parar, é só tocar em **Desligar** no acompanhamento. Enquanto espera, tem um jogo da memória com o seu cardápio.',
          'Com o pedido concluído, a mesma página pede a **avaliação** (estrelas e comentário).',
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
  {
    q: 'O cliente não recebe o aviso no celular.',
    a: 'Os avisos já vêm ligados, mas o celular exige que o cliente toque em "Permitir" uma vez: a pergunta aparece ao abrir o app Oxe Delivery ou ao enviar o pedido. Depois disso, todo pedido avisa sozinho. Quem fechou a pergunta é perguntado de novo no pedido seguinte; quem tocou em "Não permitir" precisa liberar nas configurações do celular. No iPhone, só funciona com o cardápio adicionado à Tela de Início. Se aparecer um código na mensagem: A1, as notificações estão desligadas nas configurações do celular; A2, o serviço de avisos do Google não respondeu (peça para reiniciar o celular e desligar a economia de bateria e de dados); A3, outro erro: mande o print para o suporte. Enquanto isso, a página do pedido continua atualizando sozinha.',
  },
  {
    q: 'O entregador aparece como "sem sinal" no mapa.',
    a: 'A posição só chega com a página da rota aberta e a tela ligada. Peça para ele deixar a rota aberta (a página mantém a tela acesa) e liberar a localização para o site do navegador. Se ele não usa a página da rota, o mapa mostra só as paradas.',
  },
  {
    q: 'O entregador não recebe a chamada.',
    a: 'Ele precisa usar o app do entregador (/entregador) com o acesso liberado e tocar em "Ligar" em Trabalho agora, permitindo os avisos. No iPhone, só com o app na Tela de Início. Celular no silencioso ou economia de bateria pode atrasar o aviso; com o app aberto a chamada aparece na hora. Sem o app, chame pelo WhatsApp ao lado do nome.',
  },
  {
    q: 'O "Cheguei na loja" diz que o entregador está longe.',
    a: 'O app confere a localização do celular com o endereço da loja no mapa (Lojas → Dados). Se ele está na loja, o GPS pode estar impreciso dentro do prédio: peça para tentar perto da porta, ou toque em Marcar chegada na Fila na loja.',
  },
  {
    q: 'O pedido chegou só como "Catálogo", sem a rede.',
    a: 'O cliente abriu o link sem marcação (ex.: o link antigo da bio). Troque os links em cada rede pelos de Divulgar → Links do cardápio por rede. A marcação vale por 24 horas no celular do cliente.',
  },
  { q: 'Posso ver quem deu nota baixa?', a: 'Não. As avaliações são anônimas para o cliente se sentir à vontade: a loja vê a nota, o comentário e o dia, sem nome nem número do pedido.' },
  { q: 'O som de pedido novo não toca.', a: 'Os navegadores só liberam o som depois de um toque na página. Toque em qualquer lugar do painel ao abrir, e mantenha o volume ligado.' },
];
