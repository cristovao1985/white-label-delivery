// Abre uma conversa e envia uma resposta pela própria tela do WhatsApp Web.
// Só age a pedido da janela da Oxe: clique da pessoa ou robô ligado pela loja.
globalThis.OxeChatSender = (() => {
  const reader = globalThis.OxeChatReader;
  const SEND = [
    '#main footer [data-testid="compose-btn-send"]',
    '#main footer button[aria-label="Enviar"]',
    '#main footer [aria-label="Enviar"]',
    '#main footer [data-icon="send"]',
    '#main footer [data-icon="wds-ic-send-filled"]',
  ];
  /** Confere a cada mudança da tela: com a aba escondida, os relógios dela chegam a andar de minuto em minuto. */
  function until(check, ms) {
    return new Promise((done) => {
      const finish = (v) => {
        watcher.disconnect();
        clearInterval(timer);
        done(v);
      };
      const end = Date.now() + ms;
      const look = () => {
        const v = check();
        if (v) finish(v);
        else if (Date.now() > end) finish(null);
      };
      const watcher = new MutationObserver(look);
      watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      const timer = setInterval(look, 60);
      look();
    });
  }
  const fail = (error) => ({ ok: false, error });
  /** nada saiu e nada ficou escrito: dá para tentar de novo sem risco de mandar em dobro */
  const retry = (error) => ({ ok: false, error, again: true });

  function press(el) {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, view: window, button: 0, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    for (const type of ['mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(type, at));
  }

  async function openChat(name) {
    const rows = reader.listRows(document).filter((r) => reader.rowName(r) === name);
    if (rows.length > 1) return fail('Há mais de uma conversa com este nome. Abra a certa no WhatsApp.');
    if (reader.readChat(document)?.name === name) return { ok: true };
    if (!rows.length) return fail('Esta conversa saiu da lista do WhatsApp. Abra por lá.');
    press(rows[0].querySelector('span[title]'));
    return (await until(() => reader.readChat(document)?.name === name, 4000)) ? { ok: true } : fail('O WhatsApp não abriu a conversa. Abra por lá.');
  }

  /** só letras e números: o editor troca emoji por imagem e mexe nos espaços */
  const letters = (s) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** deixa o editor terminar (não é relógio: com a aba escondida eles quase param) */
  const turn = () =>
    new Promise((done) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = done;
      port2.postMessage(0);
    });

  // O campo é um editor (Lexical) que guarda texto e seleção por conta própria. Testado nele: apagar ou quebrar linha
  // com execCommand não funciona (some texto); por evento, funciona. A seleção precisa ser avisada antes.
  async function selectAll(box) {
    box.focus();
    const range = document.createRange();
    range.selectNodeContents(box);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await turn();
  }
  const input = (box, inputType) => box.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
  function paste(box, text, html) {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    if (html) data.setData('text/html', html);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }
  async function erase(box) {
    const ways = [
      () => input(box, 'deleteContentBackward'),
      () => box.dispatchEvent(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })),
      () => document.execCommand('delete'),
    ];
    for (const way of ways) {
      await selectAll(box);
      way();
      if (await until(() => !reader.clean(box.textContent), 600)) return true;
    }
    return false;
  }

  const breaks = (s) => (s.trim().match(/\n/g) ?? []).length;
  const toHtml = (text) =>
    text
      .split('\n')
      .map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/^ +/, (s) => '&nbsp;'.repeat(s.length)))
      .join('<br>');
  /** Escreve e confere. Cada jeito só entra se o anterior não deu certo; pela metade ou em dobro não passa. */
  async function write(box, text) {
    const whole = () => {
      const now = reader.clean(box.textContent);
      // o editor pode trocar algum sinal, por isso a folga pequena
      return !!now && Math.abs(letters(now).length - letters(text).length) <= letters(text).length * 0.03;
    };
    const lines = text.split('\n');
    const typeLine = async () => {
      box.focus();
      await turn();
      document.execCommand('insertText', false, text);
    };
    const pasteHtml = async () => (await selectAll(box), paste(box, text, toHtml(text)));
    const lineByLine = async () => {
      box.focus();
      for (const [i, line] of lines.entries()) {
        await turn();
        if (i) input(box, 'insertLineBreak');
        await turn();
        if (line) paste(box, line);
      }
    };
    const pastePlain = async () => (await selectAll(box), paste(box, text));
    const ways = lines.length > 1 ? [pasteHtml, lineByLine, pastePlain] : [typeLine, pastePlain];
    for (const way of ways) {
      if (reader.clean(box.textContent) && !(await erase(box))) return false;
      await way();
      if (!(await until(whole, 1200))) continue;
      // linhas grudadas ou com vãos em dobro: tenta outro jeito; o último vale como estiver
      const n = breaks(box.innerText) / Math.max(1, breaks(text));
      if (way === pastePlain || lines.length === 1 || (n >= 0.7 && n <= 1.5)) return true;
    }
    return false;
  }

  let mine = ''; // último texto que saiu daqui: se sobrou no campo, pode apagar
  // Uma pessoa mexendo no campo agora? Só conta tecla e toque de verdade: o WhatsApp também traz rascunho antigo sozinho.
  const TYPING_MS = 60_000;
  let touchedAt = 0;
  for (const type of ['keydown', 'paste', 'pointerdown'])
    document.addEventListener(type, (e) => e.isTrusted && e.target?.closest?.('#main footer') && (touchedAt = Date.now()), true);
  /** sobra de uma mensagem nossa, mesmo de antes de recarregar a página */
  const isOurs = (left, text) => !left || letters(mine).includes(left) || letters(text).includes(left) || /(confiraseupedido|possoconfirmar$|^pedido\d+enviadoparaaloja)/.test(left);

  let sending = false;
  /** expect: conversa e última mensagem que a pessoa estava vendo. Se a tela mudou, não envia. */
  async function send(text, expect) {
    if (sending) return fail('Ainda enviando a mensagem anterior.');
    sending = true;
    let draft = '';
    try {
      const sameChat = () => {
        const c = reader.readChat(document);
        return (
          c?.name === expect.name &&
          c.phone === expect.phone &&
          (!expect.lastId || Array.from(document.querySelectorAll('#main [data-id]')).some((e) => e.getAttribute('data-id') === expect.lastId))
        );
      };
      if (!sameChat()) return fail('A conversa aberta no WhatsApp mudou. Confira e envie de novo.');
      const box = document.querySelector('#main footer [contenteditable="true"]');
      if (!box) return fail('Não achei o campo de mensagem do WhatsApp.');
      const typed = () => reader.clean(box.textContent);
      if (typed()) {
        if (Date.now() - touchedAt < TYPING_MS) return { ...fail('Há alguém escrevendo no WhatsApp. Envie ou apague lá antes.'), busy: true };
        // rascunho de uma pessoa: sai para a mensagem passar e volta depois
        if (!isOurs(letters(typed()), text)) draft = box.innerText.trim();
        if (!(await erase(box))) return fail('Há um texto começado no WhatsApp. Envie ou apague lá antes.');
      }
      mine = text;
      if (!(await write(box, text))) {
        if (!typed() || (await erase(box))) return retry('O WhatsApp não aceitou o texto. Responda por lá.');
        return fail('O texto ficou pela metade no WhatsApp, sem enviar. Apague lá e tente de novo.');
      }
      const button = await until(() => SEND.map((s) => document.querySelector(s)).find(Boolean), 1500);
      if (!button) return (await erase(box)) ? retry('Não achei o botão de enviar do WhatsApp.') : fail('O texto ficou escrito no WhatsApp, mas não achei o botão de enviar. Envie por lá.');
      if (!sameChat()) {
        await erase(box);
        return fail('A conversa mudou durante o envio. Nada foi enviado.');
      }
      press(button.closest('button') ?? button);
      return (await until(() => !typed(), 3000)) ? { ok: true } : fail('Não consegui confirmar o envio. Confira no WhatsApp antes de tentar de novo.');
    } finally {
      const box = draft && reader.readChat(document)?.name === expect.name && document.querySelector('#main footer [contenteditable="true"]');
      if (box && !reader.clean(box.textContent)) await write(box, draft).catch(() => {});
      sending = false;
    }
  }

  const messageOf = (id) => Array.from(document.querySelectorAll('#main [data-id]')).find((e) => e.getAttribute('data-id') === id);

  // ---------------------------------------------------------------- foto
  const MAX_PHOTO = 12_000_000; // bytes
  const base64 = (blob) =>
    new Promise((done, no) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.onerror = no;
      r.readAsDataURL(blob);
    });
  /** As fotos da mensagem, já baixadas pelo WhatsApp. download: pode tocar em "baixar". */
  async function readPhotos(id, download) {
    const pictures = () => Array.from(messageOf(id)?.querySelectorAll('img[src^="blob:"]') ?? []);
    if (!messageOf(id)) return fail('A conversa mudou.');
    if (!pictures().length && download) {
      const get = audioButton(messageOf(id), DOWNLOAD);
      if (get) press(get);
      await until(() => pictures().length, 10_000);
    }
    const photos = [];
    for (const url of [...new Set(pictures().map((i) => i.src))].slice(0, 6)) {
      const blob = await fetch(url).then((r) => r.blob()).catch(() => null);
      if (blob?.size && blob.size <= MAX_PHOTO) photos.push(await base64(blob));
    }
    return photos.length ? { ok: true, photos } : fail('O WhatsApp ainda não baixou esta foto.');
  }

  // ---------------------------------------------------------------- documento
  /** um áudio ou arquivo por vez: o WhatsApp só toca e só abre um */
  let turnOf = Promise.resolve();
  const DOCUMENT = '[data-testid="document-thumb"]';
  /** botões da tela, fora da conversa, com este nome (os do visualizador do WhatsApp) */
  const outside = (name) => Array.from(document.querySelectorAll('button[aria-label], [role="button"][aria-label]')).filter((b) => name.test(b.getAttribute('aria-label')) && !b.closest('#main, #side, #pane-side'));
  /** O PDF da mensagem. Conforme a conta, tocar nele baixa o arquivo ou abre o visualizador; page-audio.js pega o download. */
  const readFile = (id) => (turnOf = turnOf.then(() => readOneFile(id), () => readOneFile(id)));
  async function readOneFile(id) {
    const card = () => messageOf(id)?.querySelector(DOCUMENT);
    if (!messageOf(id)) return fail('A conversa mudou.');
    if (!card()) return fail('Não achei o arquivo nesta mensagem.');
    const before = new Set([...outside(/./)]);
    const opened = (name) => outside(name).find((b) => !before.has(b));
    let got = null;
    let saved = false;
    const onFile = (e) => {
      const d = JSON.parse(e.detail);
      if (d.id === id) got = d;
    };
    const save = () => {
      const b = !saved && opened(/^(baixar|salvar|download|save)/i);
      if (!b || b.disabled) return;
      saved = true;
      press(b);
    };
    document.addEventListener('oxe:documento', onFile);
    document.dispatchEvent(new CustomEvent('oxe:abrir', { detail: id }));
    try {
      const end = Date.now() + 25_000;
      // se ainda não estava no computador, o primeiro toque só baixa: depois é preciso tocar de novo
      while (!got && Date.now() < end && card()) {
        if (!opened(/^(fechar|close)/i)) press(card());
        await until(() => (save(), got), 3000);
      }
      if (!got) return fail('O WhatsApp não entregou o arquivo.');
      return got.error ? fail(got.error) : { ok: true, name: got.name, data: got.data };
    } finally {
      document.removeEventListener('oxe:documento', onFile);
      document.dispatchEvent(new CustomEvent('oxe:abrir', { detail: '' }));
      const close = opened(/^(fechar|close)/i);
      if (close) press(close);
    }
  }

  /** Leva a tela do WhatsApp até a mensagem e abre a foto, o vídeo ou o documento. */
  function show(id) {
    const el = messageOf(id);
    if (!el) return fail('Esta mensagem não está mais na tela do WhatsApp.');
    el.scrollIntoView({ block: 'center' });
    const media = el.querySelector('[data-testid="media-play"], [data-icon="media-play"], [data-testid="video-content"], [data-testid="image-thumb"], [aria-label="Abrir imagem"]') ?? el.querySelector(DOCUMENT);
    if (media) press(media);
    return { ok: true };
  }

  // ---------------------------------------------------------------- mensagem de voz
  const PLAY = /(^|[-_ ])(play|reproduzir|ouvir)/i;
  const DOWNLOAD = /(download|baixar)/i;
  /** botão da mensagem de voz pelo ícone ou pelo nome */
  function audioButton(el, what) {
    const hit = Array.from(el.querySelectorAll('[data-icon], button[aria-label], [role="button"][aria-label]')).find((x) => what.test(x.getAttribute('data-icon') ?? '') || what.test(x.getAttribute('aria-label') ?? ''));
    return hit?.closest('button, [role="button"]') ?? hit ?? null;
  }
  /** O áudio da mensagem, sem tocar no alto-falante (page-audio.js pega quando o WhatsApp ia tocar). */
  const readAudio = (id) => (turnOf = turnOf.then(() => readOne(id), () => readOne(id)));
  async function readOne(id) {
    const find = () => messageOf(id);
    if (!find()) return fail('A conversa mudou.');
    if (!audioButton(find(), PLAY)) {
      const get = audioButton(find(), DOWNLOAD);
      if (get) press(get);
    }
    const button = await until(() => find() && audioButton(find(), PLAY), 8000);
    if (!button) return fail('Não achei o botão de ouvir este áudio.');
    let got = null;
    const onAudio = (e) => {
      const d = JSON.parse(e.detail);
      if (d.id === id) got = d;
    };
    document.addEventListener('oxe:audio', onAudio);
    try {
      // página pesada pode perder o primeiro toque
      for (let i = 0; i < 2 && !got; i++) {
        const b = i ? find() && audioButton(find(), PLAY) : button;
        if (!b) break;
        document.dispatchEvent(new CustomEvent('oxe:ouvir', { detail: id }));
        press(b);
        await until(() => got, 6000);
      }
      if (!got) return fail('O WhatsApp não entregou o áudio.');
      return got.error ? fail(got.error) : { ok: true, type: got.type, data: got.data };
    } finally {
      document.removeEventListener('oxe:audio', onAudio);
      document.dispatchEvent(new CustomEvent('oxe:ouvir', { detail: '' }));
    }
  }

  return { openChat, send, readAudio, readPhotos, readFile, show };
})();
