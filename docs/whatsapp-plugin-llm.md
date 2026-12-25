# Ponte com o WhatsApp Web por extensão do Chrome: guia para recriar em outro projeto

> Documento de contexto para uma I.A. (estilo `llms.txt`). Descreve a tecnologia do plugin "Oxe Delivery para
> WhatsApp" (`apps/whatsapp-extension` deste repositório) de forma genérica, para ser recriada em outro sistema que
> precise **captar as mensagens** dos clientes e **responder com dados do sistema**: produtos, vendas, ordens de serviço.
> Entregue este arquivo inteiro à I.A. do outro projeto e peça para ela seguir a arquitetura e as regras daqui.

## 1. A ideia em uma frase

Uma extensão do Chrome (Manifest V3) **lê a tela do WhatsApp Web** que a pessoa já usa (conectado pelo QR code, no
celular da empresa) e **escreve e envia pela própria tela**, como se fosse a pessoa. Não usa API oficial, não usa
biblioteca que acessa o protocolo do WhatsApp, não lê cookies nem banco interno. Uma janela própria da extensão mostra
as conversas ao lado de uma página do sistema (o "painel"), embutida em `iframe`, que tem o login e fala com a API.

```
┌──────────────── Aba do WhatsApp Web (web.whatsapp.com) ────────────────┐
│ content scripts: chat-reader.js (lê), chat-sender.js (abre/envia/mídia), │
│ content.js (recebe ordens), page-audio.js (mundo MAIN: pega áudio e PDF) │
└──────────────▲───────────────────────────────────────────────────────────┘
               │ chrome.tabs.sendMessage  (SNAPSHOT, OPEN_CHAT, SEND, AUDIO, PHOTOS, FILE, SHOW)
┌──────────────┴──────────── Janela da extensão (window.html) ─────────────┐
│ coluna 1: lista de conversas │ coluna 2: mensagens + caixa │ coluna 3:   │
│ window.js, robot.js (robô), attendance.js (regras), clock.js (relógio)   │
│                                              iframe do painel do sistema │
└──────────────────────────────────────────────────────▲───────────────────┘
                                                       │ window.postMessage (protocolo "oxe:*")
                                    ┌──────────────────┴──────────────────┐
                                    │ Página /painel/whatsapp do sistema  │
                                    │ (login, loja, cadastros) → API REST │
                                    └─────────────────────────────────────┘
```

Por que três camadas:
- O content script é o único que enxerga o DOM do WhatsApp, mas a aba fica escondida e os relógios dela quase param.
  Por isso **quem manda é a janela da extensão**; o content script só responde a pedidos.
- A janela da extensão não tem o login do sistema. Ela embute a página do painel em `iframe`; **quem fala com a API é a
  página**, com o token dela. A extensão nunca guarda token nem chave.
- As mensagens do cliente ficam **só na memória da janela**. Para a API vai só o necessário (nome/número da conversa
  aberta; trechos recentes quando a pessoa pede sugestão à I.A. ou quando o robô responde).

## 2. Arquivos e papéis

| Arquivo | Onde roda | O que faz |
|---|---|---|
| `manifest.json` | — | MV3. `permissions: ["storage", "power"]`, `host_permissions: ["https://web.whatsapp.com/*"]`, `background.service_worker`, `action` (clique abre a janela), `content_scripts` (abaixo). |
| `background.js` | service worker | Abre a janela (`chrome.windows.create({ url: window.html, type: 'popup', state: 'maximized' })`) ou foca a que já existe (`chrome.runtime.getContexts`). |
| `page-audio.js` | aba do WhatsApp, `world: "MAIN"`, `run_at: document_start` | Intercepta `URL.createObjectURL`, `HTMLMediaElement.load/play` e `HTMLAnchorElement.click` para entregar o áudio e o PDF que o próprio WhatsApp baixou, sem tocar som e sem salvar arquivo. |
| `chat-reader.js` | aba, `document_idle` | Funções puras de leitura do DOM: estado (QR/conectado), lista de conversas, conversa aberta, mensagens. Exporta também para testes em Node. |
| `chat-sender.js` | aba | Abre conversa pelo nome, escreve no editor e clica em enviar, com conferências. Lê foto, áudio e documento de uma mensagem. |
| `content.js` | aba | Recebe ordens da janela por `chrome.runtime.onMessage` e chama reader/sender. Põe um botão fixo na borda da tela para abrir a janela. |
| `window.html/js/css` | janela da extensão | Interface de 3 colunas. Lê a aba a cada 1 s (`SNAPSHOT`), desenha, envia, pede mídia, conversa com o `iframe`. |
| `orders.js` | janela | Cria o `iframe` do painel e faz a ponte `postMessage` com ele (valida `e.source` e `e.origin`). |
| `robot.js` | janela | Robô: escolhe a conversa que espera resposta, pede o texto à API (via `iframe`), envia, chama a equipe quando deve. |
| `attendance.js` | janela (e Node nos testes) | Regras puras: chave do telefone, situação da conversa (robô/equipe), "quero falar com um atendente", troca de conversa pela metade. |
| `clock.js` | Web Worker | `setInterval` de 1 s e `setTimeout` que não são atrasados quando a janela fica escondida. |
| `config.js` | janela | `globalThis.OXE_PANEL_URL`: vazio no desenvolvimento (pergunta o endereço), preenchido pelo empacotador na versão publicada. |
| `empacotar.cjs` | Node | Copia só os arquivos usados, grava `config.js` com o endereço de produção, confere que tudo que o manifest e o HTML citam existe e gera o `.zip`. |
| `*.test.cjs` | Node (`node --test`) | Testes das funções puras com DOM falso. |

Trecho do manifest:

```json
{
  "manifest_version": 3,
  "minimum_chrome_version": "116",
  "permissions": ["storage", "power"],
  "host_permissions": ["https://web.whatsapp.com/*"],
  "background": { "service_worker": "background.js" },
  "action": { "default_title": "Abrir" },
  "content_scripts": [
    { "matches": ["https://web.whatsapp.com/*"], "js": ["page-audio.js"], "world": "MAIN", "run_at": "document_start" },
    { "matches": ["https://web.whatsapp.com/*"], "js": ["chat-reader.js", "chat-sender.js", "content.js"], "run_at": "document_idle" }
  ]
}
```

## 3. Captar as mensagens (chat-reader.js)

Uma única função, `snapshot(document)`, devolve tudo o que a janela precisa:

```js
{
  state: 'qr' | 'on' | 'loading',
  chats: [{ name, preview, time, unread, photo, group }],      // linhas visíveis da lista (a do topo é a mais recente)
  open: { name, phone, group, messages: [{ id, own, text, kind, file, at, sender }] } | null
}
```

Seletores (o WhatsApp muda a tela de tempos em tempos; por isso há listas de alternativas, testadas em ordem):

```js
const HEADERS = ['#main header', '[data-testid="conversation-panel-wrapper"] header', '[data-testid="conversation-header"]'];
const NAMES   = ['[data-testid="conversation-info-header-chat-title"]', '[data-testid="business-top-card-name-title"]', 'span[title][dir="auto"]', 'span[dir="auto"]'];
const ROWS    = ['[data-testid="cell-frame-container"]', '[role="listitem"]', '[role="row"]'];   // dentro de #pane-side
const LOGGED  = 'button[aria-label="Conversas"], #pane-side';
const QR      = 'canvas[aria-label="Escaneie o QR code para conectar um dispositivo"]';
const TEXT    = '[data-testid="selectable-text"]';
const MESSAGE = '#main [data-testid^="conv-msg-"][data-id]';
```

Regras que fazem a leitura confiável:
- **Id da mensagem** é o atributo `data-id`, ex.: `false_5587999990000@c.us_3EB0…`. Começa com `true_` quando é
  mensagem enviada pela empresa. Contém `@g.us` quando é grupo. O número do cliente sai daí quando o contato está salvo
  com nome (`/(?:^|_)(\d{10,15})@(?:c\.us|s\.whatsapp\.net)/`).
- **Hora e autor** vêm do atributo `data-pre-plain-text` de `.copyable-text`: `"[14:05, 16/12/2026] Maria: "`.
  Áudio e foto não têm esse atributo: use a hora da linha da lista.
- **Texto**: junte os `[data-testid="selectable-text"]` da mensagem, **só os de fora** (telefone e link viram um
  trecho dentro do outro e sairiam em dobro). Limpe marcas invisíveis de direção (`U+200E`, `U+200F`, `U+202A–U+202E`,
  `U+2066–U+2069`).
- **Tipo** (`kind`): `audio`, `video`, `document`, `image` ou `null`, por ícones/atributos (`data-icon^="audio"`,
  `data-testid="ptt-status"`, `img[src^="blob:"]`, `data-testid^="document-"`…). Guarde os dois lugares do nome do
  ícone (`data-icon` e `data-testid`): o WhatsApp alterna.
- **Número da conversa**: se o nome do cabeçalho é um telefone, ele vale; senão, o número dos `data-id` (só se todas as
  mensagens apontam para o mesmo). Grupo nunca tem número.
- **Troca pela metade**: ao trocar de conversa o WhatsApp mostra o nome novo com as mensagens antigas por um instante.
  Só aceite a leitura quando duas leituras seguidas concordam (ver `halfSwitched` em attendance.js).
- Limite de 80 mensagens mais recentes por leitura. A lista só mostra as conversas visíveis; a janela guarda as já
  vistas num `Map`.

## 4. Enviar (chat-sender.js)

O campo de mensagem é um editor Lexical (`#main footer [contenteditable="true"]`) que guarda texto e seleção por conta
própria. `element.textContent = ...` **não funciona**. O que funciona, testado:

1. **Abrir a conversa**: achar a linha da lista pelo `span[title]` igual ao nome e disparar `mousedown`, `mouseup`,
   `click` com coordenadas no centro. Nome repetido em duas linhas: recusar (não arriscar a conversa errada).
2. **Conferir antes de escrever** (`expect`): a conversa aberta tem o mesmo nome, o mesmo número e ainda contém a última
   mensagem que a pessoa estava vendo (`lastId`). Se mudou, **não envia**.
3. **Rascunho**: se o campo tem texto e houve tecla/toque real (`e.isTrusted`) no rodapé no último minuto, alguém está
   escrevendo: devolve `{ busy: true }` e o robô espera. Rascunho antigo de uma pessoa é guardado, apagado e reposto
   depois do envio.
4. **Escrever**, um jeito por vez, conferindo o resultado depois de cada um:
   - uma linha: `box.focus()` + `document.execCommand('insertText', false, texto)`; depois colar texto puro;
   - várias linhas: colar com `text/html` (`<br>` entre as linhas) → linha a linha (`beforeinput` com
     `inputType: 'insertLineBreak'` + colar) → colar texto puro.
   - Colar = `box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dataTransfer, bubbles: true, cancelable: true }))`.
   - Antes de colar, selecionar tudo (`Range` + `selection.addRange` + `document.dispatchEvent(new Event('selectionchange'))`).
   - Apagar: `beforeinput` com `deleteContentBackward` → evento `cut` → `execCommand('delete')`.
   - Conferência: compare só letras e números (o editor troca emoji por imagem e mexe em espaços), com folga de 3%.
     Linhas grudadas ou em dobro: tenta o próximo jeito.
   - Espera entre passos com `MessageChannel` (não `setTimeout`, que para com a aba escondida) e `MutationObserver`.
5. **Enviar**: procurar o botão (`#main footer [data-testid="compose-btn-send"]`, `button[aria-label="Enviar"]`,
   `[data-icon="send"]`, `[data-icon="wds-ic-send-filled"]`), conferir de novo a conversa e clicar. Sucesso = o campo
   ficou vazio em até 3 s.
6. **Respostas**: `{ ok: true }`, `{ ok: false, error }`, `{ ok: false, error, again: true }` (nada saiu, pode repetir)
   ou `{ ok: false, error, busy: true }` (alguém digitando). **Nunca repita um envio sem certeza de que não saiu**: é
   melhor a equipe conferir do que o cliente receber em dobro.
7. Um envio por vez (trava `sending`).

## 5. Mídia: foto, áudio, PDF

- **Foto**: as imagens já baixadas são `img[src^="blob:"]` dentro da mensagem. `fetch(blobUrl)` → `FileReader` →
  data URL. Até 6 por mensagem, 12 MB cada. Se ainda não baixou, tocar no botão de baixar e esperar.
- **Áudio (mensagem de voz)**: o content script não consegue ler o `blob:` do tocador. `page-audio.js` roda no mundo da
  página (`world: "MAIN"`) e:
  - guarda os `Blob` de áudio criados por `URL.createObjectURL`;
  - quando a extensão avisa `document.dispatchEvent(new CustomEvent('oxe:ouvir', { detail: id }))` e clica em "play",
    pega o áudio no `load()` (com a aba escondida o navegador adia a mídia e o `play()` nunca chega), devolve em base64
    por `CustomEvent('oxe:audio')` e faz o `play()` daquele tocador sair **sem som** (dispara `pause` para o WhatsApp
    achar que tocou e parou);
  - um toque real da pessoa (`pointerdown` com `isTrusted`) cancela tudo: o som volta a ser dela.
  - Transcrição: o áudio (OGG/Opus) vai para a API, que usa um modelo de fala para texto; o texto entra no lugar da
    mensagem para o robô. Nada é gravado.
- **PDF/documento**: o WhatsApp salva arquivo criando um `<a download href="blob:…">` e clicando nele.
  `page-audio.js` troca `HTMLAnchorElement.prototype.click`: quando a extensão pediu (`oxe:abrir`), o arquivo vem em
  base64 por `oxe:documento` em vez de ir para a pasta de downloads. O tipo é decidido pelos primeiros bytes
  (`%PDF`, JPEG `FF D8`, PNG `89 50 4E 47`, WEBP `RIFF`), não pelo nome. A janela mostra em `<iframe>` com `blob:`.
- Vídeo e outros arquivos: botão "Abrir no WhatsApp", que rola até a mensagem e clica nela.
- Um áudio ou arquivo por vez (fila de promessas `turnOf`).

## 6. Protocolo entre as partes

### Janela ↔ aba do WhatsApp (`chrome.tabs.sendMessage(tabId, msg)`)

| `type` | Campos | Resposta |
|---|---|---|
| `SNAPSHOT` | — | o objeto da seção 3 |
| `OPEN_CHAT` | `name` | `{ ok }` / `{ ok:false, error }` |
| `SEND` | `text`, `expect: { name, phone, lastId }` | seção 4, item 6 |
| `AUDIO` | `id` (data-id) | `{ ok, type, data(base64) }` |
| `PHOTOS` | `id`, `download` | `{ ok, photos: [dataUrl] }` |
| `FILE` | `id` | `{ ok, name, data(base64) }` |
| `SHOW` | `id` | `{ ok }` |

`content.js` só aceita mensagens da própria extensão (`sender.id === chrome.runtime.id`) e responde de forma
assíncrona (`return true`). A janela acha a aba com `chrome.tabs.query({ url: 'https://web.whatsapp.com/*' })` e marca
`autoDiscardable: false` para o Chrome não descarregá-la.

### Janela ↔ página do sistema no iframe (`window.postMessage`)

O `iframe` recebe `name = 'oxe-whatsapp'`: a página sabe por esse nome que está dentro do plugin (e continua sabendo
depois de login e trocas de tela). A janela só aceita mensagens com `e.source === iframe.contentWindow` e
`e.origin === origem do painel`; a página só aceita de `e.source === window.parent` com origem `chrome-extension://`
e só envia dados de clientes para `location.ancestorOrigins` que começa com `chrome-extension://`.

| Direção | `type` | Para quê |
|---|---|---|
| página → janela | `oxe:vivo` | o endereço está certo (vale até na tela de login) |
| página → janela | `oxe:pronto` | a página está ouvindo; a janela manda a conversa aberta |
| janela → página | `oxe:conversa` `{ chat: { name, phone, group } }` | qual conversa está aberta (a página mostra o cliente, os pedidos/ordens dele) |
| janela → página | `oxe:sugerir` `{ id, mode: 'suggest'|'auto', client, phone, name, waited, messages[≤40] }` | pedir a próxima resposta à I.A. |
| página → janela | `oxe:sugestao` `{ id, reply, needsPerson, keepGoing, confirmed, order, taken, blocked, error, costUsd }` | resposta da I.A. |
| janela → página | `oxe:audio` `{ id, data, mime }` / página → janela `oxe:texto` `{ id, text, error }` | transcrição |
| página → janela | `oxe:ler` `{ id, name }` / janela → página `oxe:lida` `{ id, messages[≤60] }` | a página pede as mensagens recentes para preencher um cadastro (ex.: pedido novo) |
| janela → página | `oxe:atender` `{ action: ask|assume|off|release|test|untest, name, phone }` | botões do atendimento; quem grava é a página |
| página → janela | `oxe:atendimento` `{ state }` | situação do robô e das conversas (seção 7) |
| página → janela | `oxe:avisar` `{ name, phone, number, text, created }` | mandar ao cliente o resumo ou a etapa nova do pedido/ordem |
| página → janela | `oxe:falha` `{ error }` | um botão não foi salvo |
| janela → página | `oxe:relogio` | a cada 5 s, porque os relógios da página escondida quase param |

Mensagens enviadas à I.A. têm só `{ own, text, kind, at }`: **sem nome e sem número do cliente**.

## 7. Atendimento: robô e equipe (attendance.js + robot.js)

Situação de cada conversa (gravada no servidor, por telefone ou nome):
- `auto` — com o robô (padrão);
- `waiting` — chamou a equipe (pediu atendente, reclamação, Pix, erro repetido…); a janela toca um aviso a cada minuto;
- `paused` — uma pessoa assumiu (2 horas, ou até devolver);
- `off` — "nunca usar robô" neste número.

Regras do robô que valem para qualquer negócio:
- Só responde mensagens dos **últimos 30 minutos**; nunca em grupos.
- Modo **teste**: só nas conversas marcadas "Testar robô aqui"; depois a empresa libera para todos.
- Espera o cliente **parar de escrever 5 s** antes de responder (cliente manda várias seguidas).
- Se a pessoa está mexendo na janela, espera **15 s** parada (2 min se há texto na caixa) antes de abrir outra conversa,
  e depois **volta para a conversa que ela estava vendo**.
- Resposta enviada por uma pessoa (pela janela, pelo WhatsApp Web ou pelo celular) **tira o robô** daquela conversa.
  O robô reconhece as próprias mensagens guardando os `data-id` que enviou (e, sem id, conversa + minuto).
- Excesso (30 respostas em 10 min, sinal de outro robô do outro lado) ou 3 erros seguidos da I.A.: para e chama a equipe.
- Equipe chamada e ninguém assumiu em 5 min: avisa o cliente uma vez e volta a ajudar no que souber.
- "Quero falar com um atendente" é reconhecido por expressões regulares sem acento (`asksHuman`), antes de gastar I.A.
- **Um computador por vez**: o servidor guarda `robotClient` (um UUID por janela, em `localStorage`) e `robotSeenAt`;
  outro computador só assume depois de 2 min sem sinal. A resposta `taken` faz a janela descansar 1 min.
- Mantém o computador acordado com `chrome.power.requestKeepAwake('system')` enquanto o robô está ligado.
- Telefone: compare sempre pela mesma chave (`phoneKey`: sem 55, sem o 9 extra do celular brasileiro), na extensão e na API.

## 8. A I.A. no servidor (nunca na extensão)

A chave fica no servidor. A página do painel chama a API (`POST /stores/:storeId/whatsapp/suggest`, `/draft`, `/audio`,
`/chats`, `PUT /robot`, `PUT /teaching`), e a API chama o provedor.

- Prompt em duas partes: **fixa** (regras + catálogo da empresa em texto curto; muda pouco e aproveita cache do
  provedor) e **variável** (as mensagens, hora atual, pedidos recentes do cliente, minutos de espera).
- Saída em **JSON com schema estrito** (structured output), decidindo os campos de controle **antes** do texto:

```json
{
  "falta": ["o que ainda falta para fechar"],
  "etapa": "conversa | resumo | confirmado",
  "pedido": { "...itens com códigos do catálogo..." },
  "resposta": "mensagem pronta para o cliente",
  "equipe": "nao | duvida | assumir"
}
```

- **A I.A. nunca escreve valores nem diz "lançado"**. Em `resumo`, ela só devolve os itens com os **códigos** do
  catálogo; o **sistema** confere, calcula e escreve o resumo ("Confira seu pedido…"). Em `confirmado` (o cliente disse
  "sim" ao último resumo), o sistema grava e responde "Pedido #N enviado para a loja". Se a API reiniciar no meio, o
  sistema remonta o pedido da conversa e só aceita se der o mesmo resumo que o cliente leu; e não grava duas vezes o
  mesmo resumo.
- `equipe: "duvida"` = chama alguém mas o robô continua; `"assumir"` = passa a conversa para a equipe.
- Limite de gasto por empresa e registro do custo de cada resposta (`costUsd`, mostrado na janela).
- Áudio: fala para texto no servidor; não guarda o áudio.
- Não grava a conversa no banco nem na conta do provedor (ex.: `store: false`).

## 9. Adaptar para outro sistema: produtos, vendas, ordens de serviço

Troque só a ponta do "negócio"; a ponte com o WhatsApp (seções 3 a 6) e as regras de atendimento (seção 7) ficam iguais.

1. **Painel embutido**: crie no seu sistema uma página (ex.: `/painel/whatsapp`) que:
   - responde `oxe:vivo`/`oxe:pronto` (renomeie o prefixo, ex.: `meuapp:`, nos dois lados);
   - ao receber a conversa aberta, busca o cliente pelo telefone e mostra o que importa: catálogo de **produtos**,
     **vendas** dele, **ordens de serviço** abertas (status, previsão, valor);
   - tem botões que montam a mensagem e a mandam ao cliente por `avisar` (ex.: "Enviar orçamento", "Enviar status da
     OS", "Enviar link de pagamento", "Enviar catálogo da categoria X").
2. **Avisos automáticos**: quando o status mudar no sistema (venda faturada, OS "em análise" → "pronta para retirada"),
   a página embutida manda `avisar { phone, number, text }`. A janela acha a conversa pelo número (`nameOf`) e envia
   quando a pessoa não está mexendo. Se não achar conversa, avisa na tela; não inicia conversa nova.
3. **Captar dados da conversa**: use `ler` → `lida` para pegar as mensagens recentes e mandar à API, que extrai em JSON
   (cliente, itens, equipamento, defeito relatado, endereço, forma de pagamento) e **preenche o formulário para a pessoa
   conferir**. Troque o schema da seção 8, por exemplo para OS:

```json
{
  "falta": ["modelo do aparelho"],
  "etapa": "conversa | resumo | confirmado",
  "ordem": { "cliente": "…", "equipamento": "…", "defeito": "…", "servicos": [{ "codigo": "s12", "obs": "…" }] },
  "resposta": "…",
  "equipe": "nao | duvida | assumir"
}
```

4. **O sistema é a fonte da verdade**: preço, estoque, prazo e número da venda/OS saem do banco, nunca do texto da I.A.
   A I.A. escolhe códigos que existem no catálogo; o servidor recusa código inexistente.
5. **Confirmação explícita** antes de gravar venda/OS: resumo do sistema → "sim" do cliente → grava → manda o número.
6. Comece com o robô em **modo sugestão** (a I.A. preenche a caixa e a pessoa envia) e só depois o modo automático em
   conversas de teste.

## 10. Regras de segurança e privacidade

- A extensão não lê cookies, IndexedDB, nem o protocolo do WhatsApp; só o DOM visível e os blobs que o próprio WhatsApp
  criou. Só age por clique da pessoa ou com o robô ligado pela empresa.
- Nenhuma chave na extensão. O painel usa o login normal do sistema; a API fala com a I.A.
- `postMessage` sempre com origem conferida nos dois lados; nunca `'*'` para dados de cliente.
- Endereço do painel só `https:` (ou `http://localhost` para testes). Na versão publicada, fixo no `config.js`.
- Mensagens, fotos e áudios só na memória da janela; fechou, sumiu.
- Para a I.A. vão só as últimas mensagens, sem nome e sem número.
- Atenção: automatizar o WhatsApp Web não é um uso previsto pelos termos do WhatsApp e pode levar a bloqueio do número.
  Mantenha ritmo humano (as esperas acima), responda só quem escreveu, nunca dispare mensagens em massa e nunca inicie
  conversa com quem não falou com a empresa.

## 11. Armadilhas que já custaram caro

- **Relógios param** em aba/janela escondida: use Web Worker (`clock.js`), `MessageChannel` e `MutationObserver`.
- **O WhatsApp muda a tela**: mantenha seletores em listas e em um só lugar (reader/sender); escreva testes com DOM falso.
- **Conversa trocando** mostra nome novo com mensagens antigas: confira duas leituras e o `lastId` antes de enviar.
- **Mensagem em dobro**: só repita envio com `again: true` (nada saiu). Na dúvida, chame a equipe.
- **Editor Lexical**: não use `textContent`/`innerHTML`; use os eventos da seção 4 e confira depois de cada tentativa.
- **Áudio com aba escondida**: pegue no `load()`, não no `play()`, e dispare `durationchange` para o WhatsApp não travar.
- **Download indesejado**: intercepte só quando a extensão pediu e por tempo curto; toque real da pessoa cancela.
- **Dois computadores** com a janela aberta: só um responde (seção 7).
- **Telefone brasileiro** com e sem 55 e com e sem o 9: compare pela chave normalizada.
- Depois de mudar a extensão: suba a `version` do manifest, rode o empacotador e os testes.

## 12. Ordem sugerida para construir no outro projeto

1. Extensão mínima: manifest + `chat-reader.js` + `content.js` + janela que mostra a lista e as mensagens (só leitura).
2. Envio com conferência (`chat-sender.js`, seção 4) a partir da caixa da janela.
3. `iframe` do painel com o protocolo da seção 6 e a conversa aberta mostrando o cliente do sistema.
4. Botões que mandam produtos, vendas e status de OS (`avisar`).
5. Sugestão de resposta pela I.A. com schema (modo sugestão).
6. Mídia (foto, PDF, áudio + transcrição).
7. Robô automático com as regras da seção 7, primeiro só em conversas de teste.
8. Empacotador e publicação na Chrome Web Store.
