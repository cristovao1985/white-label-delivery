// Coluna da direita: a tela /painel/whatsapp da Oxe, avisada de qual conversa está aberta.
globalThis.OxeOrders = (() => {
  const form = document.getElementById('setup');
  const wrong = document.getElementById('wrong');
  let frame = null;
  let origin = '';
  let waiting = 0;
  let chat = null;
  let ready = false;
  /** versão publicada: o endereço já vem pronto e não dá para trocar */
  const fixed = panelOrigin(globalThis.OXE_PANEL_URL ?? '');
  const listeners = {}; // oxe:atendimento e oxe:falha, para a janela

  /** Só https (ou localhost, para testes). Devolve a origem ou null. */
  function panelOrigin(text) {
    try {
      const u = new URL(text.trim());
      return u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost') ? u.origin : null;
    } catch {
      return null;
    }
  }

  // só nome e número vão para a Oxe; as mensagens ficam nesta janela
  const post = () => ready && frame?.contentWindow?.postMessage({ type: 'oxe:conversa', chat }, origin);

  /** Botão do atendimento: quem grava é a página da Oxe, que tem o login. */
  const command = (msg) => frame?.contentWindow?.postMessage(msg, origin);

  function setChat(c) {
    const next = c && { name: c.name, phone: c.phone, group: c.group };
    if (JSON.stringify(next) === JSON.stringify(chat)) return;
    chat = next;
    post();
  }

  function open(url) {
    origin = url;
    ready = false;
    listeners['oxe:atendimento']?.({ state: null });
    form.hidden = true;
    frame = document.createElement('iframe');
    frame.name = 'oxe-whatsapp'; // a Oxe reconhece por este nome que está dentro do plugin
    frame.title = 'Pedidos da Oxe';
    frame.allow = 'autoplay; clipboard-write';
    frame.src = `${origin}/painel/whatsapp`;
    document.getElementById('orders').append(frame);
    // a página da Oxe avisa que abriu; sem aviso, o endereço está errado ou fora do ar
    document.getElementById('where').textContent = origin;
    clearTimeout(waiting);
    waiting = setTimeout(() => (wrong.hidden = false), 8000);
  }

  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== origin) return;
    if (Object.hasOwn(listeners, e.data?.type)) return void listeners[e.data.type](e.data);
    if (!['oxe:vivo', 'oxe:pronto'].includes(e.data?.type)) return;
    clearTimeout(waiting);
    wrong.hidden = true;
    if (e.data.type !== 'oxe:pronto') return;
    ready = true;
    post();
  });

  document.getElementById('change').addEventListener('click', () => {
    frame?.remove();
    frame = null;
    listeners['oxe:atendimento']?.({ state: null });
    wrong.hidden = true;
    if (fixed) return open(fixed);
    document.getElementById('url').value = origin;
    form.hidden = false;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = panelOrigin(document.getElementById('url').value);
    document.getElementById('error').textContent = url ? '' : 'Use o endereço completo, começando com https://';
    if (!url) return;
    await chrome.storage.local.set({ panelUrl: url });
    open(url);
  });

  (async () => {
    const url = fixed ?? (await chrome.storage.local.get('panelUrl')).panelUrl;
    if (fixed) document.getElementById('change').textContent = 'Tentar de novo';
    if (url) open(url);
    else form.hidden = false;
  })();

  return { setChat, command, on: (type, cb) => (listeners[type] = cb) };
})();
