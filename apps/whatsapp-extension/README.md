# Oxe Delivery para WhatsApp (extensão)

Janela própria com três partes: conversas do WhatsApp Web, mensagens com resposta, e os pedidos da loja na Oxe
(a página `/painel/whatsapp` do site). O WhatsApp Web fica aberto em outra janela ou aba, conectado.

- `chat-reader.js` lê da tela do WhatsApp a lista de conversas e as mensagens da conversa aberta.
- `chat-sender.js` abre a conversa clicada e envia a resposta que a pessoa escreveu. Se a conversa mudou, não envia.
- `window.*` é a janela; `orders.js` é a coluna dos pedidos.
- `page-audio.js` roda na página do WhatsApp e entrega o áudio da mensagem de voz, sem som, quando a Oxe pede para ouvir ou transcrever. Pega no `load()`: com a aba escondida o navegador não carrega a mídia e o `play()` nunca chega.
- `robot.js` é o robô: escolhe a conversa, pede a resposta à Oxe e envia. `clock.js` mantém o ritmo com a janela escondida.
- `attendance.js` diz quem está com o robô ou com a equipe e reconhece "quero falar com um atendente".

As mensagens, fotos e áudios ficam só na memória da janela. O PDF abre na janela: `page-audio.js` pega o arquivo do link de download que o WhatsApp cria, sem salvar no computador. Vídeo e outros documentos abrem no WhatsApp. Para a Oxe vão o nome e o número da conversa aberta
e das conversas em que o cliente pediu atendente.
**Sugerir resposta** manda as últimas 20 mensagens da conversa aberta à Oxe, que pergunta à I.A. (OpenAI ou Claude) sem o nome
e sem o número do cliente e não grava a conversa. A sugestão só preenche a caixa: quem envia é a pessoa. Ela não lança pedido.
**Novo pedido** manda as mensagens recentes da conversa do mesmo jeito e preenche itens, endereço e pagamento para a pessoa conferir.
O áudio do cliente vira texto pela OpenAI (não funciona só com a chave da Anthropic) e não é gravado.
Precisa de `OPENAI_API_KEY` (ou `ANTHROPIC_API_KEY`) no servidor da API; sem ela o botão não aparece.
Só a lista mostra as outras conversas (última mensagem e não lidas); o conteúdo aparece ao abrir.
Abrir uma conversa pela janela também a abre no WhatsApp Web e marca como lida.

## Robô

Com o robô ligado, ele responde sozinho às mensagens novas (últimos 30 minutos), só nas conversas marcadas com
**Testar robô aqui** ou, se a loja escolher, a todos os clientes. Grupos nunca. O computador, o WhatsApp Web e a
janela da Oxe precisam ficar abertos; com eles em dois computadores, só um responde.

- Pessoa mexendo na janela: ele espera 15 segundos parados antes de abrir outra conversa, e depois volta para a dela.
- Pessoa respondeu (aqui, no WhatsApp Web ou no celular): a conversa fica com a equipe por 2 horas, menos quando só tirou a dúvida do robô ou enviou a sugestão sem mudar.
- Pedido completo: ele manda o resumo com os valores da Oxe e, com o "sim" do cliente, lança o pedido, que espera o aceite da loja.
- Dúvida que ele não sabe (ex.: do que é feito um prato): avisa a equipe e continua atendendo. A resposta da equipe encerra a dúvida.
- Reclamação, pagamento em Pix, cliente pedindo atendente, erro repetido ou 10 respostas em 10 minutos: chama a equipe. A janela toca a cada minuto até alguém assumir. Se ninguém assumir em 5 minutos, o robô avisa o cliente e volta a ajudar no que souber; a conversa continua esperando a equipe e o aviso continua tocando.
- Pedido lançado na janela, pela equipe ou pelo robô: o cliente recebe o resumo e cada etapa (em preparo, pronto, saiu para entrega, entregue, cancelado) na conversa dele. Avisa o computador que lançou (chave "Avisar o cliente do pedido").

O que ele sabe além do cardápio se escreve em **Configurar**, na coluna de pedidos.

## Instalar para testar

1. Chrome ou Edge → `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem compactação** → esta pasta.
2. Abra (ou recarregue) o WhatsApp Web e toque no botão **Oxe** na borda direita, ou no ícone da extensão.
3. Na primeira vez, informe o endereço do painel e entre com o login da loja.

## Download pelo painel (Oxe Loja)

`empacotar.cjs` também copia o .zip para `apps/web/public/plugin` e grava a versão em `apps/web/src/lib/whats-plugin.ts`. Mudou a extensão: suba a `version`, rode o script e faça commit dos dois. Toda loja baixa em **Menu → Oxe Loja → Plugin do WhatsApp**. Com `NEXT_PUBLIC_WHATSAPP_PLUGIN_URL`, o botão passa a abrir a Chrome Web Store.

## Publicar na Chrome Web Store

1. Suba a `version` do `manifest.json` (a loja recusa número repetido).
2. `node apps/whatsapp-extension/empacotar.cjs` monta `dist/oxe-whatsapp-<versão>.zip` com o endereço de produção.
3. Envie o .zip. Textos, respostas do formulário e imagens estão em `loja/`.
4. Publicado, ponha o link em `NEXT_PUBLIC_WHATSAPP_PLUGIN_URL` (site) e faça novo deploy: o botão da **Oxe Loja** passa de **Baixar** para **Instalar**.

## Testes

`node --test apps/whatsapp-extension/*.test.cjs`

Se o WhatsApp mudar a tela, os seletores ficam em `chat-reader.js` e em `chat-sender.js` (o botão de ouvir áudio também).
