// Roda dentro da página do WhatsApp Web. Quando a Oxe toca em "ouvir" numa mensagem de voz, pega o áudio que o
// próprio WhatsApp ia tocar, sem som. Fora desse momento não muda nada na página.
(() => {
  const MAX = 6_000_000; // bytes
  const WANT_MS = 15_000;
  const blobs = new Map(); // endereço → áudio já baixado pelo WhatsApp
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

  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    const url = this.currentSrc || this.src;
    if (!want || Date.now() - want.at > WANT_MS || !(this instanceof HTMLAudioElement) || !url) return play.apply(this, args);
    const { id } = want;
    want = null;
    void take(id, url);
    // para o WhatsApp, é como se a pessoa tivesse tocado e pausado
    setTimeout(() => this.dispatchEvent(new Event('pause')));
    return Promise.resolve();
  };

  document.addEventListener('oxe:ouvir', (e) => void (want = e.detail ? { id: String(e.detail), at: Date.now() } : null));
})();
