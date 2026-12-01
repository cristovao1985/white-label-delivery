import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  BarChart3,
  Bike,
  ImageIcon,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Palette,
  Route,
  ShoppingBag,
  Store,
  TicketPercent,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { SiteShell } from '@/components/site/site-shell';
import { PLATFORM_NAME } from '@/lib/platform';

export const metadata: Metadata = {
  title: `Ajuda · ${PLATFORM_NAME}`,
  description: `Como usar o ${PLATFORM_NAME}: lojas, cardápio, pedidos, entregas e rotas, cupons, artes e relatórios.`,
  icons: { icon: '/oxe-icon.svg' },
};

interface Topic {
  title: string;
  /** passos numerados ou itens soltos */
  steps?: ReactNode[];
  items?: ReactNode[];
  tip?: ReactNode;
}

interface Section {
  id: string;
  icon: LucideIcon;
  title: string;
  where?: string;
  intro: ReactNode;
  topics: Topic[];
}

const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-zinc-900">{children}</strong>;

const SECTIONS: Section[] = [
  {
    id: 'primeiro-acesso',
    icon: KeyRound,
    title: 'Primeiro acesso e senha',
    intro: 'A conta é criada pela nossa equipe. Você recebe o endereço do negócio, o e-mail de acesso e uma senha de primeiro acesso.',
    topics: [
      {
        title: 'Entrar no painel',
        steps: [
          <>
            Acesse a <B>Área do lojista</B> e informe o endereço do negócio (ex.: <em>bella-pizza</em>), o e-mail e a senha.
          </>,
          <>
            No primeiro acesso, o sistema pede para você <B>criar uma senha só sua</B>. O painel libera assim que você salva.
          </>,
          <>O painel abre direto em Pedidos, na sua primeira loja.</>,
        ],
      },
      {
        title: 'Trocar ou recuperar a senha',
        items: [
          <>
            <B>Alterar senha</B>, no menu do painel, troca a senha a qualquer momento (pede a senha atual).
          </>,
          <>
            Esqueceu? Na tela de entrar, use <B>Esqueci minha senha</B>: chega um link no seu e-mail para criar uma nova.
          </>,
          <>Sem acesso ao e-mail? Fale com o suporte: geramos uma senha provisória, e você troca no próximo acesso.</>,
        ],
      },
    ],
  },
  {
    id: 'marca',
    icon: Palette,
    title: 'Identidade visual',
    where: 'Painel → Identidade visual',
    intro: 'É a cara do seu catálogo: o cliente vê o seu nome, o seu logo e as suas cores, não as nossas.',
    topics: [
      {
        title: 'O que configurar',
        items: [
          <>
            <B>Nome exibido</B>, <B>logo</B> e <B>capa</B> do catálogo.
          </>,
          <>
            <B>Cores</B> principal e secundária: botões, destaques e as artes do Divulgar usam essas cores.
          </>,
        ],
        tip: 'Use um logo quadrado e com fundo, que aparece bem em telas pequenas e nas artes.',
      },
    ],
  },
  {
    id: 'lojas',
    icon: Store,
    title: 'Lojas, horários e bairros',
    where: 'Painel → Lojas',
    intro: 'Cada loja tem endereço, horários, bairros de entrega e regras próprias. Com uma loja só, o cliente cai direto no cardápio.',
    topics: [
      {
        title: 'Dados e endereço',
        items: [
          <>Nome, identificador do link (ex.: centro), telefone/WhatsApp e endereço. O CEP preenche a rua, o bairro e a cidade.</>,
          <>
            <B>Localização</B>: use <B>Buscar pelo endereço</B>, cole o link do Google Maps da loja ou toque em <B>Usar minha localização</B> estando na loja.
            A localização é o ponto de partida das rotas de entrega.
          </>,
          <>
            <B>Operação</B>: entrega, retirada e consumo no local, tempos de preparo e entrega, pedido mínimo e a regra do meio a meio (pelo sabor mais caro ou
            pela média).
          </>,
          <>
            <B>Aparecer no marketplace</B>: sua loja entra na busca da cidade na página inicial da plataforma. O pedido continua no seu catálogo.
          </>,
        ],
      },
      {
        title: 'Horários',
        items: [
          <>Pode ter mais de um horário no mesmo dia (almoço e noite).</>,
          <>Fecha depois da meia-noite? Coloque o horário de fechar menor que o de abrir (ex.: 18:00 às 02:00).</>,
          <>Datas especiais (feriado, folga) ficam à parte, sem mexer no horário da semana.</>,
        ],
      },
      {
        title: 'Bairros e taxas',
        items: [
          <>Cada bairro tem taxa de entrega, pedido mínimo e tempo extra próprios. O cliente só consegue pedir entrega nos bairros ativos.</>,
          <>
            <B>Pausar pedidos</B> fecha a loja na hora (ex.: cozinha cheia). Toque em <B>Retomar pedidos</B> para voltar.
          </>,
        ],
      },
    ],
  },
  {
    id: 'cardapio',
    icon: UtensilsCrossed,
    title: 'Cardápio',
    where: 'Painel → Cardápio',
    intro: 'Categorias, produtos, complementos e, para quem vende em tamanhos, categorias com tamanhos e sabores (pizza, açaí, bebidas).',
    topics: [
      {
        title: 'Produtos e complementos',
        steps: [
          <>Crie as categorias na ordem em que o cliente deve ver.</>,
          <>Cadastre os produtos com foto, descrição, preço e, se quiser, preço promocional (menor que o normal).</>,
          <>
            Crie <B>grupos de complementos</B> (ex.: Adicionais, Ponto da carne). Obrigatório ou opcional, com mínimo e máximo de escolhas, e use o mesmo
            grupo em vários produtos.
          </>,
        ],
        items: [
          <>
            <B>Marcar como esgotado</B> tira o produto da venda até você liberar de novo. A cozinha e o atendente também podem fazer isso.
          </>,
          <>
            <B>Mover</B> troca o produto de categoria sem precisar apagar e cadastrar de novo.
          </>,
          <>Produto escondido do catálogo continua disponível para lançar no balcão.</>,
        ],
      },
      {
        title: 'Tamanhos e sabores (pizza, açaí, sorvete, bebidas)',
        steps: [
          <>
            Crie a categoria com o tipo <B>Com tamanhos e sabores</B> e escolha um modelo pronto (Pizza P/M/G, Copos 300/500/700 ml…) ou monte os seus.
          </>,
          <>Em cada tamanho, diga quantos sabores o cliente pode escolher (meio a meio, três sabores…).</>,
          <>
            Preencha a <B>tabela de sabores</B>: uma linha por sabor, um preço por tamanho. Dá para <B>colar do Excel</B> e usar <B>Reajustar %</B> para mudar
            todos os preços de uma vez.
          </>,
          <>Bordas e adicionais valem para a categoria inteira, com preço por tamanho.</>,
        ],
      },
    ],
  },
  {
    id: 'pedidos',
    icon: LayoutDashboard,
    title: 'Pedidos',
    where: 'Painel → Pedidos',
    intro: 'Todos os pedidos num quadro ao vivo: catálogo, WhatsApp, telefone, balcão, mesa e os que vêm de outros apps.',
    topics: [
      {
        title: 'O quadro',
        items: [
          <>
            Colunas <B>Pedido → Fazendo → Entrega → Concluído</B>. Mova pelo botão do card ou arrastando. Dá para voltar uma etapa.
          </>,
          <>Pedido novo toca um som e aparece um aviso em qualquer tela do painel. Se o som não tocar, toque uma vez na tela (regra do navegador).</>,
          <>O card fica vermelho quando passa do horário prometido ao cliente.</>,
          <>Cancelar pede o motivo, e o cliente vê esse motivo na página de acompanhamento.</>,
        ],
      },
      {
        title: 'Lançar um pedido (telefone, WhatsApp, balcão, mesa, iFood…)',
        steps: [
          <>
            Toque em <B>+ Novo pedido</B> e escolha a modalidade: Mesa, Balcão, Retirada ou Entrega.
          </>,
          <>Escolha a origem. Para pedidos de outros apps (iFood, 99Food, Rappi, aiqfome), informe o código: entram como pagos.</>,
          <>Adicione os itens. No painel dá para vender com a loja fechada, item esgotado, bairro fora da lista, mudar a taxa e dar desconto.</>,
        ],
      },
      {
        title: 'Comanda impressa',
        items: [
          <>
            No detalhe do pedido, <B>Imprimir</B> sai no formato de impressora térmica (80 mm) ou comum.
          </>,
          <>
            Pedido de entrega sai com um <B>QR para o entregador</B>: ele aponta a câmera e vê o endereço, a referência, o valor a cobrar e o troco, com botões
            para Google Maps, Waze, ligar e WhatsApp do cliente, e <B>Entreguei</B>.
          </>,
        ],
      },
    ],
  },
  {
    id: 'entregas',
    icon: Route,
    title: 'Entregas e rotas',
    where: 'Pedidos (despacho) e Painel → Entregadores',
    intro: 'Quem leva cada pedido, em que ordem, e quanto cada entregador tem a receber.',
    topics: [
      {
        title: 'Despachar (quem vai levar?)',
        steps: [
          <>
            Toque em <B>Saiu p/ entrega</B> no card (ou arraste para Entrega).
          </>,
          <>
            Escolha o entregador. O sistema mostra quem está <B>livre</B> e quem está <B>em rota</B>. Motoboy de aplicativo? Use &quot;Sem entregador
            definido&quot;.
          </>,
          <>
            Marque outros pedidos para irem <B>na mesma rota</B>. O sistema localiza os endereços e já mostra a <B>ordem mais curta</B> saindo da loja.
          </>,
          <>
            Quer outra ordem? Use as setas. Endereço não achado no mapa vai para o fim: toque em <B>ajustar</B> e cole o link do Google Maps do cliente.
          </>,
          <>
            Depois de despachar: <B>Imprimir rota</B> e/ou <B>Enviar pelo WhatsApp</B> para o entregador.
          </>,
        ],
      },
      {
        title: 'Organizar a rota do motoboy',
        items: [
          <>
            Em <B>Entregadores → Agora</B>, toque em <B>Organizar rota</B>: aparecem todas as entregas que ele ainda tem, inclusive de saídas diferentes.
          </>,
          <>
            Defina quem recebe primeiro com <B>1º</B> e as setas, ou toque em <B>Ordem mais curta</B>. Ao salvar, tudo vira uma rota só.
          </>,
          <>Mandou mais pedidos para quem já estava na rua? Essa tela abre sozinha, com as entregas antigas e as novas juntas.</>,
          <>
            <B>Salvar e imprimir</B>: folha numerada com endereço, referência, telefone, valor a cobrar, troco e uma caixinha para ele marcar.
          </>,
        ],
        tip: 'A folha impressa também tem um QR: no celular, o entregador abre cada endereço no mapa e confirma as entregas.',
      },
      {
        title: 'O entregador no celular',
        items: [
          <>O link da rota (pelo WhatsApp ou pelo QR) mostra as paradas na ordem, o total a cobrar e a rota completa no Google Maps.</>,
          <>
            Cada <B>Entreguei</B> conclui o pedido no seu quadro, sem você precisar mexer. O link da rota vale 24 horas e não dá acesso ao painel.
          </>,
        ],
      },
      {
        title: 'Cadastro e acerto dos entregadores',
        items: [
          <>
            Em <B>Entregadores → Cadastro</B>: nome, celular, veículo, lojas em que trabalha e como recebe: a taxa de entrega inteira, valor fixo por
            entrega, parte da taxa ou diária.
          </>,
          <>
            Em <B>Acerto</B>: escolha o período e veja o que cada um tem a receber. <B>Pagar</B> registra o pagamento (com bônus ou desconto), e as entregas não
            entram no próximo acerto. Dá para estornar e exportar em planilha.
          </>,
        ],
      },
    ],
  },
  {
    id: 'cupons',
    icon: TicketPercent,
    title: 'Cupons',
    where: 'Painel → Cupons',
    intro: 'Descontos que o cliente aplica ao finalizar o pedido no seu catálogo.',
    topics: [
      {
        title: 'Criar um cupom',
        items: [
          <>
            Tipos: <B>percentual</B> (com teto opcional), <B>valor fixo</B> ou <B>frete grátis</B>.
          </>,
          <>Regras: pedido mínimo, início e fim, limite total de usos, usos por cliente (pelo telefone) e só no primeiro pedido.</>,
          <>
            <B>Público</B> aparece no topo do catálogo; <B>privado</B> só funciona para quem tem o código.
          </>,
          <>Cupom já usado não pode ser excluído: desative. O relatório mostra pedidos, clientes e faturamento de cada cupom.</>,
        ],
        tip: 'Frete grátis zera a taxa do cliente, mas o entregador continua recebendo normalmente.',
      },
    ],
  },
  {
    id: 'divulgar',
    icon: ImageIcon,
    title: 'Divulgar (artes para redes sociais)',
    where: 'Painel → Divulgar',
    intro: 'Artes prontas com o seu logo e as suas cores para Instagram, Facebook e Status do WhatsApp.',
    topics: [
      {
        title: 'Gerar uma arte',
        steps: [
          <>Escolha o modelo: Produto em destaque, Promoção (de/por), Cupom ou Frete grátis.</>,
          <>Escolha o produto ou o cupom: os textos vêm preenchidos, e você pode editar.</>,
          <>Escolha Feed (quadrado) ou Stories/Status e, se quiser, o QR Code do cardápio.</>,
          <>
            <B>Baixar imagem</B> ou <B>Compartilhar</B> direto do celular, com a legenda pronta e o link do catálogo.
          </>,
        ],
      },
    ],
  },
  {
    id: 'relatorios',
    icon: BarChart3,
    title: 'Relatórios',
    where: 'Painel → Relatórios',
    intro: 'Os números ficam aqui (o quadro de pedidos não mostra totais). Só dono e gerente veem o faturamento.',
    topics: [
      {
        title: 'O que tem',
        items: [
          <>Faturamento ou pedidos por dia (7, 30, 90 dias ou mês atual), comparando com o período anterior.</>,
          <>Divisão por origem (catálogo, balcão, iFood…) e por tipo (entrega, retirada, no local).</>,
          <>Horários de pico, média por dia da semana, mais vendidos e sabores mais pedidos.</>,
          <>Se a loja fecha depois da meia-noite, o pedido da madrugada conta para a noite anterior.</>,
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
          <>Abre o seu link, escolhe os produtos e os complementos e vai para a sacola.</>,
          <>Escolhe entrega (pelo bairro), retirada ou consumo no local, e paga com Pix, dinheiro (com troco) ou cartão na entrega.</>,
          <>Aplica o cupom, se tiver, e acompanha o pedido numa página que atualiza sozinha.</>,
        ],
        tip: 'Coloque o QR Code do cardápio nos pedidos que saem pelo iFood: o cliente volta pelo seu link, e você não paga comissão.',
      },
    ],
  },
];

const FAQ: { q: string; a: ReactNode }[] = [
  { q: 'Posso ter atendente sem acesso ao faturamento?', a: 'Sim. Atendente e cozinha usam o quadro de pedidos, pausam a loja e marcam produtos esgotados, sem ver faturamento nem mudar configurações.' },
  {
    q: 'A equipe de vocês consegue me ajudar dentro do painel?',
    a: 'Sim. Com o seu pedido, o suporte entra no seu painel por até 2 horas para ajudar na configuração. Uma faixa amarela avisa, e cada acesso fica registrado.',
  },
  { q: 'O endereço do cliente caiu no lugar errado do mapa. E agora?', a: 'Na ordem da rota, toque em "ajustar" no pedido e cole o link do Google Maps do endereço certo. A rota é recalculada.' },
  { q: 'O motoboy marcou "Entreguei" por engano.', a: 'No quadro, arraste o pedido de volta para Entrega. A parada volta a ficar pendente na rota.' },
  { q: 'O som de pedido novo não toca.', a: 'Os navegadores só liberam o som depois de um toque na página. Toque em qualquer lugar do painel ao abrir, e mantenha o volume ligado.' },
];

export default function HelpPage() {
  return (
    <SiteShell>
      <section className="bg-gradient-to-b from-yellow-50 to-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Central de ajuda</p>
          <h1 className="mt-2 text-4xl font-bold tracking-tight">Como usar o {PLATFORM_NAME}</h1>
          <p className="mt-3 max-w-2xl text-lg text-zinc-600">
            Do primeiro acesso à rota do motoboy: um guia rápido de cada tela do painel, na ordem em que você vai precisar.
          </p>
          <nav aria-label="Assuntos" className="mt-8 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-medium text-zinc-800 ring-1 ring-zinc-200 hover:ring-zinc-400">
                <s.icon aria-hidden className="h-4 w-4 shrink-0 text-zinc-600" strokeWidth={1.75} />
                {s.title}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <div className="mx-auto flex max-w-3xl flex-col gap-14 px-4 py-12">
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-20">
            <header className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
                <s.icon aria-hidden className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div>
                <h2 className="text-2xl font-bold tracking-tight">{s.title}</h2>
                {s.where && <p className="text-sm text-zinc-500">{s.where}</p>}
              </div>
            </header>
            <p className="mt-3 text-zinc-700">{s.intro}</p>
            <div className="mt-5 flex flex-col gap-6">
              {s.topics.map((t) => (
                <div key={t.title}>
                  <h3 className="font-semibold text-zinc-900">{t.title}</h3>
                  {t.steps && (
                    <ol className="mt-2 flex flex-col gap-2">
                      {t.steps.map((step, i) => (
                        <li key={i} className="flex gap-3 text-zinc-700">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">{i + 1}</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  {t.items && (
                    <ul className="mt-2 flex flex-col gap-2">
                      {t.items.map((item, i) => (
                        <li key={i} className="flex gap-3 text-zinc-700">
                          <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.tip && <p className="mt-3 rounded-xl bg-yellow-50 px-4 py-3 text-sm text-zinc-800 ring-1 ring-yellow-200">💡 {t.tip}</p>}
                </div>
              ))}
            </div>
          </section>
        ))}

        <section id="duvidas" className="scroll-mt-20">
          <header className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
              <LifeBuoy aria-hidden className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <h2 className="text-2xl font-bold tracking-tight">Dúvidas comuns</h2>
          </header>
          <div className="mt-5 divide-y divide-zinc-200 rounded-2xl bg-white ring-1 ring-zinc-200">
            {FAQ.map((f) => (
              <details key={f.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span className="text-xl text-zinc-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-zinc-600">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-zinc-900 p-6 text-white sm:p-8">
          <div className="flex items-start gap-3">
            <Bike aria-hidden className="mt-1 h-6 w-6 shrink-0 text-brand" strokeWidth={1.75} />
            <div>
              <h2 className="text-xl font-bold">Ainda não usa o {PLATFORM_NAME}?</h2>
              <p className="mt-1 text-white/75">Montamos o seu delivery com você: marca, lojas e cardápio.</p>
              <Link href="/para-empresas#solicitar" className="mt-4 inline-block rounded-xl bg-brand px-5 py-2.5 font-semibold text-brand-contrast hover:brightness-95">
                Solicitar acesso
              </Link>
            </div>
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
