// Lê da tela do WhatsApp Web a lista de conversas e as mensagens da conversa aberta.
// Os seletores das mensagens e do cabeçalho foram validados no projeto oxe-link.
// Não acessa cookies, senhas nem dados internos do WhatsApp.
(function attach(root, api) {
  root.OxeChatReader = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis, (() => {
  const HEADERS = ['#main header', '[data-testid="conversation-panel-wrapper"] header', '[data-testid="conversation-header"]'];
  const NAMES = ['[data-testid="conversation-info-header-chat-title"]', '[data-testid="business-top-card-name-title"]', 'span[title][dir="auto"]', 'span[dir="auto"]'];
  const ROWS = ['[data-testid="cell-frame-container"]', '[role="listitem"]', '[role="row"]'];
  const LOGGED = 'button[aria-label="Conversas"], #pane-side';
  const QR = 'canvas[aria-label="Escaneie o QR code para conectar um dispositivo"]';
  const TEXT = '[data-testid="selectable-text"]';
  /** mensagem citada dentro de outra: é de outra pessoa e já apareceu antes */
  const QUOTE = '[data-testid="quoted-message"], [aria-label="Mensagem citada"], .quoted-mention';
  /** risquinhos de enviada, entregue e lida: só existem nas nossas mensagens */
  const TICKS = '[data-icon="msg-time"], [data-icon="msg-check"], [data-icon="msg-dblcheck"], [data-icon="msg-dblcheck-ack"], [data-testid="msg-time"], [data-testid="msg-check"], [data-testid="msg-dblcheck"]';
  // o WhatsApp troca de tempos em tempos onde põe o nome do ícone: valem os dois lugares
  const AUDIO = 'audio, [data-icon^="audio"], [data-icon="ptt-status"], [data-testid="ptt-status"], [data-testid="audio-status"], [aria-label*="mensagem de voz"], [aria-label$="uzir áudio"]';
  const VIDEO = 'video, [data-icon^="video"], [data-icon="media-play"], [data-testid="media-play"], [data-testid="video-content"], [aria-label="Reproduzir GIF"]';
  const MAX_MESSAGES = 80;

  /** tira marcas invisíveis de direção de texto que o WhatsApp põe em nomes e números */
  const clean = (v) => String(v ?? '').replace(/[‎‏‪-‮⁦-⁩]/g, '').trim();

  /** "+55 87 99999-0000" → "5587999990000"; texto que não é telefone → null */
  function phoneOf(text) {
    const t = clean(text);
    if (!t || !/^\+?[\d\s().\- ‑]+$/.test(t)) return null;
    const d = t.replace(/\D/g, '');
    return d.length >= 10 && d.length <= 15 ? d : null;
  }

  /** Identificador da mensagem, ex.: "false_5587999990000@c.us_3EB0…" (número) ou "…@g.us…" (grupo) */
  function fromMessageId(id) {
    const s = String(id ?? '');
    if (/@g\.us/.test(s)) return { group: true, phone: null };
    const m = s.match(/(?:^|_)(\d{10,15})@(?:c\.us|s\.whatsapp\.net)/);
    return { group: false, phone: m ? m[1] : null };
  }

  /** "[14:05, 16/12/2026] Maria: " → { at, sender } */
  function parseMeta(value) {
    const m = clean(value).match(/^\[(\d{1,2}):(\d{2}), (\d{1,2})\/(\d{1,2})\/(\d{4})\] (.*?):?$/);
    if (!m) return null;
    const at = new Date(+m[5], m[4] - 1, +m[3], +m[1], +m[2]);
    return Number.isNaN(at.getTime()) ? null : { at: at.toISOString(), sender: m[6].trim() };
  }

  function photoOf(el) {
    const src = el?.querySelector('img')?.src ?? '';
    return /^https:\/\/[\w.-]+\.whatsapp\.net\//.test(src) && !src.startsWith('https://static.') ? src : null;
  }

  function readChat(document) {
    const header = HEADERS.map((s) => document.querySelector(s)).find(Boolean);
    if (!header) return null;
    let name = null;
    for (const s of NAMES) {
      const el = header.querySelector(s);
      const v = clean(el?.getAttribute('title') || el?.textContent);
      if (v && !/^(wds-ic-|ic-)/i.test(v)) {
        name = v.slice(0, 80);
        break;
      }
    }
    if (!name) return null;
    const ids = Array.from(document.querySelectorAll('#main [data-id]'), (el) => fromMessageId(el.getAttribute('data-id')));
    const group = ids.some((i) => i.group);
    // o número do cabeçalho vale mais; conversa trocando pode ter mensagens da anterior
    const phones = new Set(ids.map((i) => i.phone).filter(Boolean));
    const phone = phoneOf(name) ?? (phones.size === 1 ? [...phones][0] : null);
    return { name, phone: group ? null : phone, group };
  }

  /** nome do arquivo: está no título do cartão ("Baixar "x.pdf"") ou escrito nele */
  function fileName(el) {
    const card = el.querySelector('[data-testid="document-thumb"]') ?? el;
    const titles = [card, ...card.querySelectorAll('[title], [aria-label]')].flatMap((x) => [x.getAttribute('title'), x.getAttribute('aria-label')]);
    const quoted = titles.map((t) => /["“](.+\.\w{2,5})["”]/.exec(t ?? '')?.[1]).find(Boolean);
    return (quoted ?? /[^\n•]+\.(pdf|jpe?g|png|webp|docx?|xlsx?|txt|zip)\b/i.exec(card.innerText ?? card.textContent)?.[0] ?? '').trim().slice(0, 200) || null;
  }

  function readMessage(el) {
    const id = el.getAttribute('data-id');
    if (!id) return null;
    const meta = parseMeta(el.querySelector('.copyable-text[data-pre-plain-text]')?.getAttribute('data-pre-plain-text'));
    const own = ownOf(el, id, meta);
    // telefone e link viram outro trecho dentro do texto: só o de fora conta, senão saem em dobro
    const text = Array.from(el.querySelectorAll(TEXT))
      .filter((x) => !x.parentElement?.closest(TEXT) && !x.closest(QUOTE))
      .map((x) => clean(x.innerText ?? x.textContent))
      .filter(Boolean)
      .join('\n')
      .slice(0, 5000);
    const has = (s) => !!el.querySelector(s);
    const kind = has(AUDIO)
      ? 'audio'
      : has(VIDEO)
        ? 'video'
        : has('[data-testid^="document-"], [data-icon^="document"]')
          ? 'document'
          : has('img[src^="blob:"], [data-testid="image-thumb"], [aria-label="Abrir imagem"]')
            ? 'image'
            : null;
    if (!text && !kind) return null;
    return { id, own, text, kind, file: kind === 'document' ? fileName(el) : null, at: meta?.at ?? null, sender: meta?.sender ?? null };
  }

  /** De quem é, pelo que está na própria mensagem: true = nossa, false = do contato, null = a tela não diz. */
  function ownOf(el, id, meta) {
    if (/^true_/.test(id)) return true;
    if (/^false_/.test(id)) return false;
    const has = (s) => el.matches(s) || Array.from(el.querySelectorAll(s)).some((x) => !x.closest(QUOTE));
    if (has('[data-testid="tail-out"], .message-out, [aria-label="Você:"]') || has(TICKS) || meta?.sender === '~') return true;
    if (has('[data-testid="tail-in"], .message-in')) return false;
    return null;
  }

  /**
   * O WhatsApp só marca "Você" na primeira mensagem de uma sequência. As seguintes são de quem tem o mesmo nome
   * no cabeçalho escondido da mensagem ou, sem ele, de quem mandou a anterior.
   */
  function settleOwn(list) {
    const ours = new Set(list.filter((m) => m.own === true && m.sender).map((m) => m.sender));
    const theirs = new Set(list.filter((m) => m.own === false && m.sender).map((m) => m.sender));
    let before = false;
    for (const m of list) {
      if (m.own === null) {
        const mine = ours.has(m.sender);
        const other = theirs.has(m.sender);
        m.own = mine !== other ? mine : m.sender && !mine && ours.size ? false : before;
      }
      before = m.own;
      if (m.own) m.sender = null;
    }
    return list;
  }

  const readMessages = (document) =>
    settleOwn(
      Array.from(document.querySelectorAll('#main [data-testid^="conv-msg-"][data-id]'))
        .slice(-MAX_MESSAGES)
        .map(readMessage)
        .filter(Boolean),
    );

  /** Linhas visíveis da lista de conversas (a do topo é sempre a mais recente). */
  function listRows(document) {
    const pane = document.querySelector('#pane-side');
    if (!pane) return [];
    for (const s of ROWS) {
      const rows = Array.from(pane.querySelectorAll(s)).filter((r) => r.querySelector('span[title]'));
      if (rows.length) return rows;
    }
    return [];
  }

  const rowName = (row) => clean(row.querySelector('span[title]').getAttribute('title')).slice(0, 80);

  function readRow(row) {
    const titles = Array.from(row.querySelectorAll('span[title]'));
    const unread = row.querySelector('[aria-label*="não lida"], [aria-label*="unread"]');
    const time = Array.from(row.querySelectorAll('span, div'))
      .filter((e) => !e.children.length)
      .map((e) => clean(e.textContent))
      .find((t) => /^(\d{1,2}:\d{2}|ontem|hoje|(segunda|terça|quarta|quinta|sexta)-feira|sábado|domingo|\d{1,2}\/\d{1,2}\/\d{2,4})$/i.test(t));
    return {
      name: rowName(row),
      preview: clean(titles[1]?.getAttribute('title') || titles[1]?.textContent).slice(0, 120),
      time: time ?? '',
      unread: unread ? Number(clean(unread.textContent).replace(/\D/g, '')) || 1 : 0,
      photo: photoOf(row),
      group: !!row.querySelector('[data-icon*="default-group"], [data-testid*="default-group"]'),
    };
  }

  function snapshot(document) {
    const state = document.querySelector(QR) ? 'qr' : document.querySelector(LOGGED) ? 'on' : 'loading';
    const open = state === 'on' ? readChat(document) : null;
    return { state, chats: state === 'on' ? listRows(document).map(readRow) : [], open: open && { ...open, messages: readMessages(document) } };
  }

  return { clean, phoneOf, fromMessageId, parseMeta, readChat, listRows, rowName, settleOwn, snapshot };
})());
