# Oxe Delivery

Plataforma de delivery white label: cada cliente (tenant) tem sua marca, várias lojas, cardápio e pedidos.
Visão geral e decisões de arquitetura em [ARQUITETURA.md](ARQUITETURA.md).

```
apps/api   NestJS + Kysely (porta 3001, prefixo /api)
apps/web   Next.js: painel do lojista (porta 3000)
db/        migrations SQL (fonte da verdade do banco) e script de criação do role da aplicação
```

## Pré-requisitos

- Node.js 22+ e pnpm
- Docker Desktop (para o Postgres com PostGIS)

## Rodando localmente

```bash
pnpm install
pnpm db:up                     # sobe o Postgres 16 + PostGIS na porta 5433
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate                # aplica db/migrations/*.sql
pnpm dev:api                   # http://localhost:3001/api
pnpm dev:web                   # http://localhost:3000
```

Não há autocadastro: as contas de clientes são criadas pela equipe da plataforma. Para começar em desenvolvimento:

```bash
# cria (ou troca a senha de) um administrador da plataforma; sem PLATFORM_ADMIN_PASSWORD, gera e mostra uma senha
pnpm platform:admin --email voce@empresa.com --name "Seu Nome"   # rode na pasta do projeto
```

Depois: http://localhost:3000/para-empresas → envie o formulário → http://localhost:3000/plataforma → **Criar conta**.

**Produção**: um `Dockerfile` na raiz para a API e o site (variável `APP`), `docker-compose.prod.yml` e o passo a passo em [DEPLOY.md](DEPLOY.md).

## Banco de dados

- Toda mudança de banco é um novo arquivo em `db/migrations/` (`0003_...sql`). Nunca edite uma migration já aplicada.
- Depois de migrar, regenere os tipos do Kysely: `pnpm db:types`.
- **Isolamento entre clientes**: todas as tabelas têm `tenant_id` com Row Level Security.
  A API conecta como `app_user` (sem privilégio para ignorar RLS) e toda query de dados de cliente
  passa por `DatabaseService.withTenant()`, que define `app.tenant_id` na transação.
  Mesmo que um `WHERE tenant_id` seja esquecido, o Postgres não devolve dados de outro cliente.
- O superusuário `postgres` é usado só pelas migrations.

## API (até agora)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/login` | Login com e-mail ou WhatsApp e senha → JWT (ou `choose`, se valer em mais de um negócio) |
| GET | `/api/auth/me` | Usuário logado |
| GET/PUT | `/api/branding` | Nome, logo, capa e cores da marca. Logo e capa aceitam link https:// ou a imagem enviada pelo painel (base64, até ~1 MB): logo reduzido a 512 px em PNG (mantém transparência), capa a 1600 px em JPEG |
| GET | `/api/public/tenants/:slugOuDominio/branding` | Marca pública (catálogo, tela de login) |
| GET/POST | `/api/stores` | Listar / criar lojas |
| GET/PATCH | `/api/stores/:id` | Detalhe (inclui `isOpenNow`, horários) / editar |
| PUT | `/api/stores/:id/paused` | Pausar ou retomar pedidos |
| PUT | `/api/stores/:id/opening-hours` | Substitui os turnos semanais |
| PUT / DELETE | `/api/stores/:id/special-hours[/:data]` | Feriados e horários especiais |
| GET/POST/PATCH/DELETE | `/api/stores/:id/neighborhoods[/:nid]` | Bairros atendidos e taxa de entrega |
| GET | `/api/stores/:id/menu` | Cardápio completo: categorias > produtos + grupos de complementos |
| POST | `/api/stores/:id/categories` | Nova categoria |
| PUT | `/api/stores/:id/categories/order` | Reordenar categorias (`{ ids }`) |
| PATCH / DELETE | `/api/categories/:id` | Editar / excluir (só se vazia) |
| PUT | `/api/categories/:id/products/order` | Reordenar produtos da categoria |
| POST | `/api/stores/:id/products` | Novo produto (com `optionGroupIds` na ordem de exibição) |
| PATCH / DELETE | `/api/products/:id` | Editar / excluir produto |
| PUT | `/api/products/:id/available` | Esgotado / disponível (qualquer papel) |
| POST | `/api/stores/:id/option-groups` | Novo grupo de complementos com as opções |
| PUT / DELETE | `/api/option-groups/:id` | Salvar grupo (opções com `id` são atualizadas, sem `id` criadas, ausentes removidas) / excluir |

Papéis: `owner` e `manager` editam configurações; `attendant` e `kitchen` só consultam (e podem pausar a loja e marcar produtos esgotados).

### Categoria com tamanhos e sabores (pizza, açaí, sorvete, bebidas, porções…)

Para quem vende o mesmo item em vários tamanhos: em vez de um produto por sabor e por tamanho, crie a categoria com o tipo
**Com tamanhos e sabores**. Internamente o tipo continua `pizza` (`categories.kind`).

- **Nome do item** (`item_label`): "Pizza", "Açaí", "Refrigerante"… O pedido grava "Açaí 500 ml" e o cliente vê "Monte seu açaí".
  Vazio = "Pizza" se a categoria tiver "pizza" no nome, senão o nome da categoria.
- **Como chamar as escolhas** (`choice_label`): Sabor, Produto ou Opção ("Sabores e preços", "Buscar produto"…).
- Quando nenhum tamanho aceita mais de uma escolha, os textos de meio a meio somem do catálogo.

1. **Tamanhos** definidos uma vez na categoria: nome, fatias (opcional) e quantas escolhas aceita (1 a 4). Modelos prontos:
   Pizza P/M/G, Copos 300/500/700 ml, Bolas de sorvete 1/2/3, Bebidas Lata/600 ml/2 L, Porção Meia/Inteira
   (numa categoria vazia o modelo também preenche o nome do item e das escolhas).
2. **Tabela de sabores**: cada linha é um sabor, cada coluna o preço em um tamanho (vazio = não vende nesse tamanho).
   **Colar do Excel**: cole as linhas da planilha (nome, [ingredientes], preço de cada tamanho) e todos entram de uma vez;
   sabor com o mesmo nome tem o preço atualizado. **Reajustar %** muda todos os preços de uma vez.
3. **Bordas e adicionais** valem para a categoria inteira, com preço por tamanho (vazio = preço padrão da opção).
4. **Meio a meio**: o cliente escolhe o tamanho e até N sabores. A loja escolhe a regra em Lojas → Dados → Operação:
   **pelo sabor mais caro** (padrão) ou **pela média dos sabores**. O cálculo é sempre feito na API.
5. Na cozinha e na comanda o item aparece como "Pizza Grande · ½ Calabresa · ½ Camarão · Catupiry".

Rotas: `PUT /api/categories/:id/sizes`, `PUT /api/categories/:id/flavors`, `PUT /api/categories/:id/option-groups`,
`PUT /api/categories/:id/option-prices`. No carrinho, um item de pizza vai como `{ pizza: { categoryId, sizeId, flavorIds }, options }`.

### Mover produto de categoria

Botão **Mover** em cada produto e em cada sabor (ou o campo Categoria em Editar). Pedidos antigos não mudam.
- comum → comum: só troca a categoria;
- comum → com tamanhos: vira sabor com o preço atual (promoção, se houver) em todos os tamanhos; os complementos
  do produto saem, porque valem os da categoria;
- com tamanhos → com tamanhos: os preços passam pelo nome do tamanho ("Grande" → "Grande"); sem nenhum igual,
  o menor preço vale para todos;
- com tamanhos → comum: fica o menor preço e os preços por tamanho são apagados.

### Regras do cardápio

- Grupo de complementos: `minSelect = 0` é opcional; `minSelect ≥ 1` é obrigatório. `maxSelect` limita o total de escolhas.
  Cada opção pode ser escolhida até `maxQuantity` vezes (ex.: 2x bacon).
- Um grupo pode ser usado em vários produtos; editar o grupo afeta todos.
- Preço promocional precisa ser menor que o preço normal.
- `showInCatalog = false` esconde o produto do catálogo online (útil para itens só de balcão ou só de marketplaces).

## Catálogo online

Endereços do catálogo de um cliente (o `proxy.ts` do Next reescreve para `/c/{cliente}/...`):

| Endereço | Quando usar |
|---|---|
| `https://oxedelivery.com/pizzaria-teste` | Link curto no site da plataforma: o que não é página do site (`APP_ROUTES` em `lib/catalog-path.ts`) é cliente |
| `https://oxedelivery.com/c/pizzaria-teste/centro` | Link antigo: continua abrindo |
| `http://pizzaria-teste.localhost:3000` | Desenvolvimento, simulando subdomínio (funciona no Chrome/Edge) |
| `https://pizzaria-teste.suaplataforma.com.br` | Produção: subdomínio (configure `ROOT_DOMAIN`) |
| `https://pedidos.pizzariax.com.br` | Produção: domínio próprio cadastrado em `tenants.custom_domain` |

Com uma loja só, o cardápio abre nesse endereço, sem o nome da unidade; com várias, o cliente escolhe a unidade (`/pizzaria-teste/centro`).
Página nova no site: ponha o nome em `APP_ROUTES` e em `reserved-slugs.ts` da API, para nenhum cliente ficar com ele.

Fotos: o banco guarda em base64 (ou link https), e o cardápio público leva só o endereço `/fotos/{tipo}/{id}/{versão}.webp`. O site busca na API (`/public/photos`),
reduz com o sharp e manda o navegador guardar; trocar a foto muda a versão. O painel continua recebendo a imagem inteira.

Fluxo: cardápio → produto (complementos obrigatórios/opcionais) → sacola → checkout
(entrega por bairro, retirada ou consumo no local; Pix, dinheiro com troco ou cartão na entrega) →
página de acompanhamento, que atualiza sozinha a cada 15 s.

**Acompanhe pelo WhatsApp**: na página de acompanhamento (em destaque logo após finalizar, `?novo=1`), o cliente vê a
prévia de uma mensagem com o pedido (itens, total, pagamento, endereço e link de acompanhamento) e **Enviar no WhatsApp**
abre a conversa com o telefone da loja já com o texto; ele só toca em enviar. Sem custo e sem integração
(`apps/web/src/components/catalog/whatsapp-order.tsx`). Aparece só se a loja tiver telefone cadastrado.

**O preço é sempre calculado na API** (`apps/api/src/catalog/pricing.ts`): o navegador manda só ids e quantidades.
A API também confere loja aberta, modalidade aceita, bairro atendido, pedido mínimo, produto esgotado e regras de complementos.
Se o total que o cliente viu for diferente do calculado, o pedido é recusado (409) para ele revisar.

Rotas públicas (sem login; CORS liberado para qualquer origem, já que cada cliente tem seu domínio):

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/public/catalog/:cliente` | Marca e lojas (com `isOpenNow`) |
| GET | `/api/public/catalog/:cliente/stores/:loja` | Cardápio, complementos e bairros atendidos |
| POST | `/api/public/catalog/:cliente/stores/:loja/orders` | Criar pedido |
| GET | `/api/public/catalog/:cliente/orders/:id` | Acompanhar pedido |

`:cliente` é o slug ou o domínio próprio. Evite criar loja com o identificador `pedido` (o caminho é usado pela página de acompanhamento).

## Kanban de pedidos

Painel → **Pedidos**. Colunas: Pedido → Fazendo → Entrega → Concluído | Cancelado (as duas últimas mostram as últimas 12 h).

- **Tempo real**: um trigger do Postgres (`db/migrations/0003_order_events.sql`) faz `pg_notify('order_events')` a cada pedido
  criado/alterado; a API escuta (`LISTEN`) e repassa por Server-Sent Events para os quadros abertos daquela loja.
  Funciona com várias instâncias da API, e o painel reconecta sozinho se a conexão cair.
- **Movimentos**: arrastar e soltar ou botão do card ("Aceitar", "Saiu p/ entrega"/"Pronto", "Entregue"/"Finalizar").
  Não dá para pular etapas; dá para voltar uma etapa. Cancelar pede o motivo, que o cliente vê na página de acompanhamento.
  A cozinha (`kitchen`) não cancela.
- **Avisos**: som de pedido novo (precisa clicar em "Ativar som" a cada vez que abre o painel; regra dos navegadores),
  aviso na tela, card piscando e contador no título da aba. Card fica vermelho quando passa do horário prometido.
- **Detalhe**: itens com complementos e observações, endereço com link para o mapa, WhatsApp do cliente,
  troco a levar, marcar como pago, histórico de quem mudou cada etapa e impressão de comanda (80 mm).
- **Outras plataformas**: o card já mostra o canal (Catálogo, iFood, 99Food, Rappi, aiqfome, Balcão). Pedidos de
  marketplaces entram na mesma tabela `orders`, então aparecem no mesmo quadro quando as integrações forem feitas.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/stores/:id/orders/board` | Pedidos em andamento + finalizados recentes, com itens |
| GET | `/api/stores/:id/orders/stream` | Tempo real (SSE; mandar `Authorization: Bearer`) |
| GET | `/api/orders/:id` | Detalhe com histórico |
| PUT | `/api/orders/:id/status` | `{ status, reason? }` (motivo obrigatório para cancelar) |
| PUT | `/api/orders/:id/paid` | `{ isPaid }` |
| POST | `/api/stores/:id/orders` | Gestor lança pedido (mesa, balcão, retirada, entrega; balcão/telefone/WhatsApp/iFood/99Food/Rappi/aiqfome) |
| PUT | `/api/orders/:id` | Gestor altera itens, entrega, pagamento e origem (pedido em andamento) |

### Pedido lançado pelo gestor

Painel → Pedidos → **+ Novo pedido** (ou **Editar** no detalhe de um pedido em andamento).

- Modalidades: **Mesa** (com número da mesa/comanda), **Balcão** (consumo na loja), **Retirada** e **Entrega**.
- **Origem**: Balcão, Telefone, WhatsApp ou outra plataforma (iFood, 99Food, Rappi, aiqfome, Outro) com o código do pedido na plataforma.
  Pedidos de plataforma já sugerem "Pago no app" e entram como pagos.
- O gestor pode: lançar com a loja fechada, vender item esgotado ou fora do catálogo, usar bairro fora da lista,
  mudar a taxa de entrega e dar desconto. Os preços continuam vindo do cardápio e os complementos obrigatórios continuam valendo.
- Por padrão o pedido já entra em **Fazendo** (dá para desmarcar e deixar em **Pedido**). O pedido guarda quem o lançou (`created_by`).
- Pedido do catálogo editado no painel continua com origem "Catálogo".

### Comportamento do quadro

- Ao entrar no sistema, abre direto em **Pedidos**, sempre na primeira loja (ordem alfabética).
- O som de pedido novo vem **ligado**. Se o navegador bloquear o áudio (regra de todos os navegadores até a primeira interação),
  o botão mostra "Toque na tela para liberar o som" e o som é liberado no primeiro toque ou clique em qualquer lugar.
- No celular, o quadro mostra uma coluna por vez (abas no topo) e o detalhe do pedido abre em tela cheia.

### Apps instaláveis (PWA)

Dois apps no domínio da plataforma, instaláveis no PC, Android e iPhone, sem loja de aplicativos:

| App | Manifesto | Escopo | Abre em | Ícone |
|---|---|---|---|---|
| **Oxe Lojista** (painel da loja) | `/painel.webmanifest` | `/painel/` | `/painel/pedidos` | escuro (`app-icons/painel-*`) |
| **Oxe Delivery** (cliente: marketplace) | `/marketplace.webmanifest` | `/` | `/` (cidade salva) | amarelo (`app-icons/icon-*`) |

- O login fica em `/painel/entrar` (dentro do app do painel); `/entrar` redireciona para lá no `proxy.ts` (308, mantendo os parâmetros).
- Só a página inicial do marketplace aponta para o app do cliente; o link próprio de cada loja (subdomínio ou domínio)
  e os cardápios não oferecem instalar. Lojas abertas pelo marketplace usam `/loja` (ou `/loja/unidade`) e ficam dentro do app;
  no app (tela cheia, sem "voltar" do navegador) o catálogo e o acompanhamento mostram **← Lojas**.
- Convite **Instale o app** no marketplace: some ao instalar ou ao fechar (30 dias, `oxe.installBanner.dismissed`);
  no iPhone mostra o passo a passo (Safari → Compartilhar → Adicionar à Tela de Início).
- `public/sw.js`: service worker mínimo, sem cache de dados; só mostra `public/offline.html` quando a internet cai.

### Manter tela ligada

No quadro de pedidos, **Manter tela ligada** usa o Wake Lock do navegador para o celular/tablet não bloquear enquanto o
painel está aberto (com a tela bloqueada o navegador congela a página e o som de pedido novo não toca). A escolha fica
salva no aparelho (`dwl.keepScreenOn`) e é retomada ao voltar para a aba; se o navegador pedir um toque antes (iPhone),
o botão mostra "Toque na tela para manter ligada". Navegador sem suporte: o botão não aparece.

### Aviso de pedido novo em todo o painel

Em qualquer tela do painel (cardápio, relatórios, lojas…), pedido novo de qualquer loja toca o som, mostra um aviso com
**Ver pedido** (abre o quadro na loja certa), marca o título da aba e, com a aba em segundo plano, envia notificação do
navegador (se o lojista permitir). No quadro de pedidos, a loja aberta é avisada pelo próprio quadro, sem repetir.

## Cupons

Painel → **Cupons**: código, tipo (**percentual** com teto opcional, **valor fixo** ou **frete grátis**), pedido mínimo,
início e fim, limite total de usos, **usos por cliente** (contados pelo telefone do pedido), **só no primeiro pedido**,
lojas onde vale, **público** (aparece no topo do catálogo e na finalização) ou privado (só quem tem o código).

- O cliente aplica o cupom na finalização do pedido; o desconto é recalculado na tela quando muda bairro ou modalidade.
- **A API confere tudo de novo ao gravar o pedido**, com o cupom travado (dois pedidos ao mesmo tempo não passam do limite).
- Pedido cancelado não conta como uso. Cupom já usado não pode ser excluído: desative.
- Frete grátis zera a taxa do cliente; o que o entregador recebe não muda.
- Relatório por cupom: pedidos, clientes, desconto dado e faturamento. Quadro, comanda e acompanhamento mostram o desconto.
- Tentativas de código no catálogo limitadas a 30 a cada 10 minutos por IP.

## Divulgar (artes para redes sociais)

Painel → **Divulgar**: artes com a marca da loja (logo e cores) para Instagram, Facebook e WhatsApp.

- Modelos: **Produto em destaque**, **Promoção** (de/por, com o percentual), **Cupom** e **Frete grátis**.
- Tamanhos: **Feed** 1080×1080 e **Stories/Status** 1080×1920.
- Escolhe o produto ou o cupom e os textos vêm preenchidos (editáveis); prévia ao vivo; **Baixar imagem**,
  **Compartilhar** (celular) e **legenda pronta** com o link do catálogo; QR Code do cardápio opcional.
- Gerado no servidor (`POST /api/arte` do site, com `next/og`), só para lojista logado. Fontes Inter (OFL) em `apps/web/public/fonts`.

## Entregadores e entregas

Painel → **Entregadores** (abas Agora, Acerto e Cadastro).

- **Cadastro**: nome, celular, veículo, placa, lojas em que trabalha (vazio = todas) e forma de pagamento:
  **fica com a taxa de entrega** (100%, padrão para novos entregadores), valor fixo por entrega, parte da taxa (%) ou diária.
- **Despacho pelo kanban**: ao mandar um pedido de entrega para a coluna **Entrega** (botão ou arrastar), abre
  "Quem vai levar?": escolhe o entregador (mostra quem está livre ou em rota) e marca outros pedidos para ir na mesma rota.
  Também dá para despachar sem entregador definido (motoboy de aplicativo). O card mostra o entregador; no detalhe dá para trocar.
- **Quem entregou?**: todo pedido de entrega concluído fica vinculado a um entregador. Se o pedido for concluído sem ter
  passado pelo despacho (botão "Entregue" ou arrastando para Concluído), o sistema pergunta quem entregou. No detalhe do pedido
  concluído dá para **corrigir** o entregador (enquanto a entrega não tiver sido paga).
- **Rota acompanha o kanban**: pedido marcado como entregue fecha a parada (e a rota, quando todas forem entregues);
  voltar para Fazendo ou cancelar tira o pedido da rota, sem pagar o entregador.
- **Agora**: entregadores livres e em rota, paradas com valor a cobrar e troco a levar, entregas do dia. Atualiza em tempo real.
- **Acerto e pagamento**: atalhos Hoje, Ontem, Últimos 7 dias, Este mês e Mês passado. Para cada entregador mostra o que está
  **pendente** e o que já foi **pago**. O botão **Pagar** registra o pagamento do período (com bônus ou desconto e observação):
  as entregas ficam marcadas como pagas e não entram no próximo acerto; diária já paga não é cobrada de novo no mesmo dia.
  Pagamentos podem ser **estornados** (as entregas voltam a pendentes). Entrega paga não pode ser reaberta nem trocar de entregador
  sem estornar antes. Exporta CSV com a situação de cada entrega.
  O valor de cada entrega fica em `delivery_orders.courier_fee_cents`. Enquanto a entrega **não foi paga**, ele acompanha a regra atual
  do entregador e a taxa atual do pedido (mudou a regra ou editou a taxa, recalcula). Depois de **paga**, o valor fica congelado.

| Método | Rota | Descrição |
|---|---|---|
| GET / POST / PATCH | `/api/couriers[/:id]` | Entregadores |
| GET | `/api/stores/:id/couriers/now` | Situação atual dos entregadores da loja |
| POST | `/api/stores/:id/deliveries` | `{ courierId | null, orderIds, complete? }` cria a rota e move os pedidos para Entrega (ou Concluído) |
| DELETE | `/api/orders/:id/delivery` | Tira o pedido da rota |
| PUT | `/api/orders/:id/courier` | Define/troca o entregador (em pedido concluído, corrige quem entregou) |
| GET | `/api/couriers/report?from=&to=&storeId=` | Acerto do período: pendente, pago e pagamentos |
| POST | `/api/couriers/:id/payments` | `{ from, to, storeId?, adjustmentCents?, notes? }` registra o pagamento |
| DELETE | `/api/courier-payments/:id` | Estorna o pagamento |
| POST | `/api/stores/:id/route-plan` | `{ orderIds }` localiza os endereços e devolve a ordem mais curta das paradas |
| PUT | `/api/orders/:id/location` | `{ latitude, longitude }` corrige o ponto do endereço no mapa |
| GET | `/api/orders/:id/delivery-link` · `/api/deliveries/:id/link` | Token do QR da comanda (3 dias) e da página da rota (24 h) |
| GET | `/api/public/delivery/:token` · `/api/public/route/:token` | Páginas do entregador (sem login) |
| POST | `/api/public/link/:token/orders/:orderId/delivered` | "Entreguei" pelo link (só pedidos daquele link, em Entrega) |

### Rota e QR da comanda

- **QR na comanda**: pedido de entrega impresso sai com um QR que abre `/entrega`: cliente, endereço e referência, valor a
  cobrar e troco, botões **Google Maps**, **Waze**, **Ligar**, **WhatsApp** e **Entreguei**. Link assinado, vale 3 dias e não dá acesso ao painel.
- **Rota mais curta**: no "Quem vai levar?", ao juntar pedidos, o painel localiza os endereços e ordena as paradas pelo
  caminho mais curto saindo da loja (vizinho mais próximo + 2-opt; com o mesmo tamanho de volta, entrega antes quem está perto da loja).
  Mostra os km estimados (linha reta × 1,3) e quanto economizou; dá para subir/descer paradas à mão. Endereço não achado vai
  para o fim; **ajustar** aceita um link do Google Maps colado. A rota é gravada nessa ordem.
- **Rota do entregador**: depois de despachar, **Enviar rota pelo WhatsApp** manda o link `/rota` (24 h) com as paradas na
  ordem, total a cobrar, **Abrir rota completa no Google Maps** (até 10 paradas) e **Entreguei** em cada uma (conclui o pedido
  como no kanban). Também em Entregadores → Agora (**Enviar rota** / **Ver rota do entregador**).
- **Organizar rota** (Entregadores → Agora): todas as entregas pendentes do entregador numa lista, com setas, **1º**
  (entregar primeiro) e **Ordem mais curta**. Ao salvar, as saídas abertas dele viram **uma rota só** nessa ordem
  (`PUT /api/deliveries/:id/stops`); as já entregues ficam como estão. Se o motoboy já está na rua e você despacha mais
  pedidos para ele, essa tela abre sozinha com tudo junto. **Salvar e imprimir** sai com a folha na ordem.
- **Imprimir rota**: depois de despachar (com ou sem entregador) e em Entregadores → Agora. Folha de 80 mm com as paradas na
  ordem (endereço, referência, telefone, valor a cobrar e troco, caixa para marcar), total a cobrar e o QR da rota no celular.
- **Saída da rota**: ao despachar, a rota nasce **aguardando saída** (`deliveries.status = 'assigned'`). Ela sai quando o
  entregador toca em **Iniciar rota** (link/QR, `POST /api/public/link/:token/start`), a loja toca em **Saiu** em
  Entregadores → Agora (`POST /api/deliveries/:id/start`), alguma parada é entregue ou passam 10 minutos do despacho
  (calculado na leitura, `apps/api/src/deliveries/route-state.ts`). O cliente vê "Pronto! Aguardando o entregador sair",
  depois "Saiu para entrega · N entregas antes da sua" e, quando é a próxima parada, "<entregador> está a caminho de você!"
  (o celular vibra se a página estiver aberta). O card do quadro mostra "aguardando saída"/"em rota".
- **Localização do cliente (GPS)**: no catálogo, na entrega, o cliente pode tocar em **Estou no endereço de entrega**:
  o celular manda o ponto (com a precisão) e o endereço é sugerido pelo OpenStreetMap (rua, número, CEP e bairro, se a loja
  entrega nele). A API grava o ponto como `delivery_location_source = 'gps'` se a precisão for até 500 m e o ponto estiver
  a até 60 km da loja; senão ignora e vale o endereço digitado. Rota, QR e link do entregador usam esse ponto sem geocodificar;
  o detalhe do pedido mostra "Localização enviada pelo cliente" e o mapa abre no ponto exato.
- **Localização dos endereços**: sem configuração usa o OpenStreetMap (gratuito, 1 consulta por segundo, pode cair só na rua
  ou no bairro: aparece "local aproximado"). Com `GOOGLE_MAPS_API_KEY` (Geocoding API) na API, usa o Google, mais preciso.
  `GEOCODER=off` desliga. O ponto fica salvo no pedido (`orders.delivery_location` e `delivery_location_source`).

## Relatórios de vendas

- O quadro de Pedidos não mostra totalizadores; os números ficam em **Relatórios**.
- **Painel → Relatórios**: gráfico de faturamento ou pedidos por dia (7, 30, 90 dias ou mês atual), comparação com o período
  anterior e divisão por origem (catálogo, balcão, iFood…) e por tipo (entrega, retirada, no local).
- **Dia de operação**: no fuso da loja; se a loja fecha depois da meia-noite (ex.: 18:00–02:00), o dia só vira no último
  fechamento (no máximo 06:00). Um pedido às 00:30 conta para a noite anterior.
- **Horários de pico** (pedidos por hora, destacando as 2 horas mais fortes), **média por dia da semana**,
  **mais vendidos** (pelo nome gravado no pedido) e **sabores mais pedidos** (meio a meio conta para os dois sabores).
- Faturamento = pedidos em andamento + concluídos (com taxa de entrega). Cancelados aparecem à parte.
- Só dono e gerente veem faturamento; para atendente a faixa não aparece.

Rotas: `GET /api/stores/:id/reports/today` e `GET /api/stores/:id/reports/sales?from=AAAA-MM-DD&to=AAAA-MM-DD` (até 1 ano).

## Ajuda (painel)

Painel → **Ajuda** (`/painel/ajuda`, só para quem está logado): guia de cada tela (primeiro acesso, marca, lojas, cardápio,
pedidos, entregas e rotas, cupons, Divulgar, relatórios, catálogo) e dúvidas comuns, com **pesquisa** sem acento que filtra
e destaca os trechos. O conteúdo fica em `apps/web/src/components/help/help-content.ts` (`**texto**` vira negrito).

## Revenda

- **/plataforma → Revendas**: mensalidade dos clientes diretos, mínimo da revenda e comissão (valores padrão, com exceção por
  revendedor). Cria o acesso do revendedor (senha provisória) e mostra quanto fica para cada lado.
- **/revenda**: o revendedor cadastra e cuida só dos clientes dele. Não libera recursos nem muda domínio.
- **Conta** (`billing()` em `apps/api/src/platform/resellers.service.ts`): por loja ativa; a plataforma fica com o mínimo mais a
  comissão sobre o que passar dele. Ainda **não gera cobrança**: só registra.

## Senhas

- **Esqueci minha senha** (`/esqueci-senha`, link no login): só o e-mail. Envia um link de redefinição
  que vale **1 hora** e serve **uma vez** (só o hash fica no banco, em `password_reset_tokens`). A resposta é sempre a mesma,
  exista ou não a conta, e há limite por IP e por e-mail. Ao salvar a nova senha, a pessoa já entra no painel.
- **E-mail por SMTP** (qualquer provedor): `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`
  e `APP_URL` (endereço do painel usado no link). **Sem SMTP_HOST, o link aparece no log da API** (desenvolvimento).
  O `.env` só é lido quando a API sobe: **depois de mudar o SMTP, reinicie a API**. No início, o log mostra
  `SMTP pronto` ou o motivo da falha de conexão.
- **E-mail de boas-vindas**: ao **Criar conta** na plataforma, o dono recebe um e-mail com o link do painel,
  o e-mail de acesso e o botão **Criar minha senha** (link de 3 dias). A senha provisória continua valendo até ele trocar.
- **Modelo de e-mail** (`apps/api/src/mail/templates.ts`): cabeçalho na cor da marca (cliente na redefinição, plataforma
  nas boas-vindas), quadro de dados, botão compatível com Gmail/Outlook e versão em texto. Nome e cor da plataforma:
  `PLATFORM_NAME` e `PLATFORM_COLOR` (API).
- **Campos de senha** com o olho para mostrar/esconder (`PasswordInput`).
- **Alterar senha** no menu do painel (pede a senha atual). Bloqueado no modo suporte.
- **Redefinir senha** na plataforma (aba Clientes): senha provisória nova para o dono, para quem perdeu o acesso ao e-mail.
  Fica no histórico de acessos.
- **Senha de primeiro acesso**: toda senha definida pela plataforma (Novo cliente, Criar conta, Redefinir senha) liga
  `users.must_change_password`. O login devolve um token com `pwc` e a API recusa tudo com 403 `PASSWORD_CHANGE_REQUIRED`,
  menos `/auth/me`, `/auth/change-password` e `GET /branding` (`@AllowPendingPassword()`). O painel mostra só a tela
  **Crie sua senha**; ao trocar, a API devolve um token novo e o painel libera. O link de redefinição também desliga a trava.
- Login com limite de 20 tentativas a cada 15 minutos por IP.

## Site público, marketplace e plataforma

| Endereço | O que é |
|---|---|
| `/` | **Marketplace**: o cliente escolhe a cidade e busca loja ou produto (sem acento e sem diferenciar maiúscula). Abre o catálogo da loja, com a marca dela. |
| `/para-empresas` | **Landing page** com os módulos, como começar, perguntas frequentes e o formulário **Solicitar acesso**. |
| `/plataforma` | **Área da plataforma** (login em `/plataforma/entrar`): solicitações (novas, em contato, recusadas), anotações, **Criar conta**, **Novo cliente** e lista de clientes com ativar/desativar. |

- **Sem autocadastro**: `/cadastro` leva ao formulário. A conta nasce em **Criar conta**: cliente, marca e usuário dono com
  senha provisória, mostrada uma única vez numa mensagem pronta para copiar ou abrir no WhatsApp.
- **Novo cliente** (aba Clientes): cadastro completo sem solicitação: negócio (nome, endereço, segmento, WhatsApp),
  dono com a **senha de primeiro acesso** escolhida pela equipe (ou "Gerar senha"), a primeira loja (CEP pelo ViaCEP,
  localização por **Buscar pelo endereço** (OpenStreetMap), link colado do Google Maps ou "Usar minha localização"),
  operação e horários. Tudo numa transação (`POST /platform/tenants`), registrado como solicitação aprovada.
  Bairros de entrega, cardápio e logo: termine em **Acessar painel**.
- **Formulário**: limite de 5 envios por hora por IP, campo escondido contra robôs e reenvio do mesmo e-mail atualiza a solicitação aberta.
- **Marketplace**: só lojas com **Aparecer no marketplace** ligado (Lojas → Dados → Operação), de clientes ativos.
  A leitura entre clientes acontece só nas funções `marketplace_cities()` e `marketplace_stores()` do banco
  (SECURITY DEFINER), que devolvem dados públicos; a API continua sem acesso direto a dados de outro cliente.
- **Acessar painel** (aba Clientes): o administrador entra no painel do cliente para ajudar na configuração, como o dono,
  numa sessão de 2 horas com a faixa amarela **Modo suporte**. Cada acesso fica em `platform_access_log`
  (admin, cliente, motivo opcional, horário). A sessão de suporte não abre a área da plataforma.
- **Administradores** ficam em `platform_admins` e entram com token próprio (escopo `platform`), que não vale no painel do lojista, e vice-versa.
- Nome e cor da plataforma: `NEXT_PUBLIC_PLATFORM_NAME` e `NEXT_PUBLIC_PLATFORM_COLOR` (web).

Rotas: `POST /api/public/signup-requests`, `GET /api/public/marketplace/cities`,
`GET /api/public/marketplace/stores?city=&state=&q=`, `POST /api/platform/auth/login`, `GET/PATCH /api/platform/signup-requests`,
`POST /api/platform/signup-requests/:id/approve`, `GET /api/platform/tenants`, `PATCH /api/platform/tenants/:id`.

## Kit de vendas (super admin)

Plataforma → **Kit de vendas** (`/plataforma/vendas`, só com o token da plataforma). Os dados ficam salvos no navegador
(`oxe.sales.config`), nada vai para o banco.

- **Formulário**: empresa e contato da proposta, mensalidade, implantação, teste grátis, validade, o que está incluído,
  conta de economia (pedidos/mês, ticket, comissão do app e % que passa para o canal próprio) e o contato do vendedor.
- **Apresentação em PDF** (`components/sales/sales-deck.tsx`): 10 páginas A4 — capa personalizada, o desafio (comissão),
  a solução, módulos, operação, entregas, marketing, a conta (quanto sobra), investimento e próximo passo com QR do WhatsApp.
  **Baixar PDF** imprime só as páginas (Salvar como PDF, com gráficos de plano de fundo).
- **Imagens para redes** (`POST /api/vendas/imagem`, confere o token da plataforma): Módulos, Sem comissão, Sua marca,
  Rotas de entrega e Convite, em feed 1080×1350 ou stories 1080×1920, com o contato e QR do vendedor.
- **Mensagem de abordagem** pronta para copiar ou abrir no WhatsApp do contato.
- Módulos, passos e ilustrações vêm de `components/site/business.tsx`, o mesmo conteúdo da landing.

## Loja de demonstração (vídeos e apresentações)

`pnpm demo:store` (`apps/api/scripts/demo-store.mjs`) cria pela API a **Forno & Brasa Pizzaria** (fictícia, Arcoverde/PE):
logo e capa, 6 bairros com taxa, pizzas em 3 tamanhos com 10 sabores (fotos do Unsplash, licença livre) e bordas por
tamanho, bebidas e sobremesas, 2 entregadores, cupons `PRIMEIRA10` e `FRETEGRATIS` e 8 pedidos em todas as etapas do
quadro (inclusive uma rota em andamento). Aberta todos os dias das 9h à 1h. O dono troca a senha de primeiro acesso no
próprio script, que mostra o acesso no fim.

- Variáveis: `API_URL` (padrão local), `PLATFORM_EMAIL`/`PLATFORM_PASSWORD` (ou `PLATFORM_TOKEN`), `DEMO_SLUG`
  (padrão `forno-e-brasa`), `DEMO_EMAIL`, `DEMO_PASSWORD`, `DEMO_PHONE`, `DEMO_MARKETPLACE=1` (aparecer no marketplace;
  padrão não), `DEMO_ORDERS=0` (sem pedidos).
- Para tirar do ar: plataforma → Clientes → desativar o cliente.

## Próximos módulos

1. Gestão de usuários da equipe (atendente, cozinha, gerente)
2. Upload de imagens (logo, capa, fotos de produtos)
3. Proteções do catálogo público: limite de pedidos por IP/telefone, captcha opcional
4. Integração iFood no kanban
5. Preparar para produção (deploy com Docker/HTTPS, cookie seguro, backups) e notificações
