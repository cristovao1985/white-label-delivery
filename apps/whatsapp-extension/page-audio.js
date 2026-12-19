// Roda dentro da página do WhatsApp Web. Quando a Oxe toca em "ouvir" numa mensagem de voz, pega o áudio que o
// próprio WhatsApp ia tocar, sem som. Fora desse momento não muda nada na página.
// O WhatsApp primeiro carrega (load) e só toca depois de saber a duração, e o mesmo tocador serve a várias mensagens:
// por isso o áudio é pego já no load, pelo src (o currentSrc ainda pode ser o da mensagem anterior).
(() => {
  const MAX = 6_000_000; // bytes
  const WANT_MS = 15_000;
  const blobs = new Map(); // endereço → áudio já baixado pelo WhatsApp
  const quiet = new Map(); // tocador → até quando o "tocar" pedido pela Oxe sai sem som
  let want = null;

  const make = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    const url = make.call(this, o);
    if (o instanceof Blob && /^(audio|application\/ogg)/i.test(o.type)) {
      blobs.set(url, o);
      if (blobs.size > 30) blobs.delete(blobs.keys().next().value);
    }
    return url;
  };

  const tell = (d) => document.dispatchEvent(new CustomEvent('oxe:audio', { detail: JSON.stringify(d) }));
  async function take(id, url) {
    try {
      const blob = blobs.get(url) ?? (await fetch(url).then((r) => r.blob()));
      if (blob.size > MAX) return tell({ id, error: 'O áudio é longo demais.' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 32_768) s += String.fromCharCode(...bytes.subarray(i, i + 32_768));
      tell({ id, type: blob.type || 'audio/ogg', data: btoa(s) });
    } catch {
      tell({ id, error: 'Não consegui ler o áudio do WhatsApp.' });
    }
  }
  /** é o áudio que a Oxe pediu? */
  function catchIt(el) {
    const url = el.src || el.currentSrc;
    if (!want || Date.now() - want.at > WANT_MS || !(el instanceof HTMLAudioElement) || !url) return false;
    const { id } = want;
    want = null;
    quiet.set(el, Date.now() + 60_000);
    void take(id, url);
    return true;
  }

  const { play, load } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.load = function (...args) {
    const caught = catchIt(this);
    load.apply(this, args);
    // com a aba escondida o navegador adia o carregamento, e o WhatsApp ficaria preso esperando a duração
    if (caught) setTimeout(() => quiet.has(this) && this.dispatchEvent(new Event('durationchange')), 300);
  };
  HTMLMediaElement.prototype.play = function (...args) {
    catchIt(this);
    const until = quiet.get(this);
    quiet.delete(this);
    if (!until || Date.now() > until) return play.apply(this, args);
    // para o WhatsApp, é como se a pessoa tivesse tocado e pausado
    setTimeout(() => this.dispatchEvent(new Event('pause')));
    return Promise.resolve();
  };
  // ---------------------------------------------------------------- documento
  // O WhatsApp salva um arquivo criando um link de download e clicando nele. Quando a Oxe pediu o arquivo, ele vem para
  // cá em vez de ir para a pasta de downloads.
  const MAX_FILE = 15_000_000; // bytes
  let wantFile = null;
  const tellFile = (d) => document.dispatchEvent(new CustomEvent('oxe:documento', { detail: JSON.stringify(d) }));
  async function takeFile(id, name, url) {
    try {
      const blob = await fetch(url).then((r) => r.blob());
      if (blob.size > MAX_FILE) return tellFile({ id, error: 'O arquivo é grande demais. Abra no WhatsApp.' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 32_768) s += String.fromCharCode(...bytes.subarray(i, i + 32_768));
      tellFile({ id, name, data: btoa(s) });
    } catch {
      tellFile({ id, error: 'Não consegui ler o arquivo do WhatsApp.' });
    }
  }
  const click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (...args) {
    if (!wantFile || Date.now() > wantFile.until || !this.download || !this.href.startsWith('blob:')) return click.apply(this, args);
    // um segundo pedido do mesmo arquivo também não vai para a pasta de downloads
    if (!wantFile.taken) void takeFile(wantFile.id, this.download, this.href);
    wantFile.taken = true;
  };
  document.addEventListener('oxe:abrir', (e) => {
    if (e.detail) wantFile = { id: String(e.detail), until: Date.now() + 40_000, taken: false };
    else if (wantFile) wantFile.until = Math.min(wantFile.until, Date.now() + 3000);
  });

  // a pessoa tocou na tela do WhatsApp: daqui em diante o som e os arquivos são dela
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isTrusted) return;
      quiet.clear();
      wantFile = null;
    },
    true,
  );

  document.addEventListener('oxe:ouvir', (e) => void (want = e.detail ? { id: String(e.detail), at: Date.now() } : null));
})();
