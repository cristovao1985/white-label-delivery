// Janela da Oxe: conversas e mensagens lidas da aba do WhatsApp Web. Nada é gravado: fechou a janela, some.
const $ = (id) => document.getElementById(id);
const WA = 'https://web.whatsapp.com/';
const known = new Map(); // conversas já vistas nesta janela (a lista do WhatsApp só mostra as de cima)
const drafts = new Map(); // resposta começada, por conversa
let tabId = null;
let open = null; // conversa aberta, com as mensagens
let opening = null; // conversa clicada, esperando o WhatsApp abrir
let queued = null; // clicada enquanto outra abria: vale a última
let previous = ''; // leitura anterior da conversa aberta
let halfSince = 0; // desde quando o nome novo está com as mensagens da conversa anterior
let drawnList = '';
let drawnTalk = '';
const phones = new Map(); // número de quem está salvo com nome, visto ao abrir a conversa
const groups = new Set(); // grupos já abertos: a lista do WhatsApp não diz quem é grupo
let care = null; // robô e equipe, vindo da Oxe; null = sem conexão com ela
const asked = new Set(); // pedidos de atendente já avisados, para não repetir

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const avatar = (name, photo) => {
  const a = el('span', { className: 'avatar', ariaHidden: 'true' });
  const letter = (name.match(/\p{L}/u)?.[0] ?? '#').toUpperCase();
  if (!photo) a.textContent = letter;
  else a.append(el('img', { src: photo, alt: '', referrerPolicy: 'no-referrer', onerror: () => a.replaceChildren(letter) }));
  return a;
};
const phoneText = (p) => {
  if (!p) return 'Número não mostrado pelo WhatsApp';
  let d = p.length > 11 && p.startsWith('55') ? p.slice(2) : p;
  if (d.length === 10 && /[6-9]/.test(d[2])) d = `${d.slice(0, 2)}9${d.slice(2)}`; // conta antiga, sem o 9
  return d.length === 11 || d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : `+${p}`;
};

// relógio à parte: o navegador quase para os da janela quando ela fica atrás de outra
const clock = new Worker('clock.js');
const sleepers = new Map();
let naps = 0;
clock.onmessage = ({ data }) => (data === 'tick' ? onTick() : (sleepers.get(data)?.(), sleepers.delete(data)));
const sleep = (ms) => new Promise((done) => (sleepers.set(++naps, done), clock.postMessage({ id: naps, ms })));

// ---------------------------------------------------------------- desenho

function drawList() {
  const term = $('search').value.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  const all = [...known.values()];
  const state = new Map(all.map((c) => [c.name, careOf({ name: c.name, phone: OxeAttendance.numberIn(c.name), group: c.group || groups.has(c.name) })]));
  const waiting = (c) => (state.get(c.name)?.state === 'waiting' ? 0 : 1);
  const chats = all.sort((a, b) => waiting(a) - waiting(b)).filter((c) => !term || c.name.toLowerCase().includes(term) || (digits && c.name.replace(/\D/g, '').includes(digits)));
  const current = opening ?? open?.name;
  const key = JSON.stringify([chats, chats.map((c) => [lookOf(c.name, state.get(c.name))?.text, waitedMin(state.get(c.name)), missed.get(c.name)]), current, term]);
  if (key === drawnList) return;
  drawnList = key;
  $('chats').replaceChildren(
    ...(chats.length
      ? chats.map((c) => {
          const side = el('span', { className: 'side' }, c.time);
          const unread = c.unread || missed.get(c.name);
          if (unread) side.append(el('span', { className: 'badge', ariaLabel: `${unread} não lidas` }, String(unread)));
          const mid = el('span', { className: 'mid' }, el('strong', {}, c.name), el('small', {}, c.preview));
          const look = lookOf(c.name, state.get(c.name));
          const mins = waitedMin(state.get(c.name));
          if (look?.short) mid.append(el('span', { className: `tag ${look.color}` }, look.short + (mins ? ` há ${mins} min` : '')));
          const pic = avatar(c.name, c.photo);
          const b = el('button', { type: 'button', onclick: () => (OxeRobot.touch(), missed.delete(c.name), pick(c.name)) }, el('span', { className: `ring ${look?.color ?? ''}`, title: look?.text ?? '' }, pic), mid, side);
          b.setAttribute('aria-current', String(c.name === current));
          return el('li', {}, b);
        })
      : [el('li', { className: 'empty' }, term ? 'Nenhuma conversa encontrada.' : 'As conversas aparecem aqui.')]),
  );
}

// ---------------------------------------------------------------- robô e equipe

const DOUBT = { color: 'orange', text: 'Dúvida para a equipe', short: 'Dúvida para a equipe' };
/** o robô só precisa de uma informação e continua atendendo */
const lookOf = (name, c) => (c?.state === 'waiting' && globalThis.OxeRobot?.isSoft(name) ? DOUBT : LOOK[c?.state]);
const LOOK = {
  auto: { color: 'green', text: 'Com o robô' },
  waiting: { color: 'orange', text: 'Pediu atendente', short: 'Pediu atendente' },
  paused: { color: 'blue', text: 'Com a equipe', short: 'Com a equipe' },
  off: { color: 'blue', text: 'Sem robô neste número', short: 'Sem robô' },
};
/** situação da conversa; null = robô desligado na loja, sem conexão com a Oxe, grupo ou fora do teste */
const careOf = (chat) => {
  if (!care?.robotEnabled || !chat || chat.group) return null;
  const mine = OxeAttendance.find(care.chats, chat);
  return mine.state !== 'auto' || OxeAttendance.served(care, chat) ? mine : null;
};
const act = (action, chat) => OxeOrders.command({ type: 'oxe:atender', action, name: chat.name, phone: chat.phone ?? OxeAttendance.numberIn(chat.name) });

function drawCare() {
  const testing = care?.robotEnabled && care.audience !== 'all' && open && !open.group;
  const mine = careOf(open);
  $('care').hidden = !mine && !testing;
  const tested = testing && OxeAttendance.served(care, open);
  $('test').hidden = !testing || tested;
  $('untest').hidden = !tested;
  if (!mine) {
    $('careState').className = 'tag gray';
    $('careState').textContent = 'Fora do teste do robô';
    for (const id of ['assume', 'release', 'off']) $(id).hidden = true;
    return;
  }
  const look = lookOf(open.name, mine);
  $('careState').className = `tag ${look.color}`;
  $('careState').textContent = look.text + (mine.state === 'paused' && mine.until ? ` até ${new Date(mine.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '');
  $('assume').hidden = !['auto', 'waiting'].includes(mine.state);
  $('release').hidden = !['paused', 'off'].includes(mine.state);
  $('off').hidden = mine.state === 'off';
}

/** Cliente escreveu "quero falar com um atendente": avisa a equipe, uma vez por mensagem. */
function watchAsks() {
  if (!care?.robotEnabled) return;
  const last = open?.messages.at(-1);
  const found = [...known.values()].filter((c) => c.unread && !c.group && !groups.has(c.name)).map((c) => [`${c.name}|${c.time}|${c.preview}`, c.preview, { name: c.name, phone: null }]);
  if (last && !last.own && !open.group) found.push([last.id, last.text, open]);
  for (const [key, text, chat] of found) {
    if (asked.has(key) || !OxeAttendance.asksHuman(text)) continue;
    asked.add(key);
    if (careOf(chat)?.state === 'auto') OxeRobot.callTeam(chat);
  }
}

let audio = null;
function beep() {
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
  [0, 0.25, 0.5].forEach((t, i) => {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = i % 2 ? 660 : 880;
    g.gain.setValueAtTime(0.25, audio.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.22);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + t);
    o.stop(audio.currentTime + t + 0.23);
  });
}

/** há quantos minutos o cliente espera a equipe */
const waitedMin = (c) => (c?.state === 'waiting' && c.since ? Math.floor((Date.now() - new Date(c.since)) / 60_000) : 0);

const REMIND_MS = 60_000;
let lastBeep = 0;
const waitingIds = () => (care?.robotEnabled ? care.chats.filter((c) => c.state === 'waiting').map((c) => c.phone ?? c.name) : []);
OxeOrders.on('oxe:atendimento', ({ state }) => {
  const before = waitingIds();
  care = state ?? null;
  const now = waitingIds();
  // toca quando alguém começa a esperar e de novo a cada minuto, até a equipe assumir
  if (now.some((id) => !before.includes(id)) || (now.length && Date.now() - lastBeep >= REMIND_MS)) {
    lastBeep = Date.now();
    beep();
  }
  drawSuggest();
  document.title = `${now.length ? `(${now.length}) ` : ''}Oxe Delivery para WhatsApp ${chrome.runtime.getManifest().version}`;
  drawCare();
  drawList();
});
OxeOrders.on('oxe:falha', ({ error }) => showFail(String(error)));
for (const action of ['assume', 'release', 'off', 'test', 'untest'])
  $(action).addEventListener('click', () => {
    if (!open) return;
    const last = open.messages.at(-1);
    if (last) asked.add(last.id); // devolvida ao robô, a mesma mensagem não chama de novo
    if (action === 'release' || action === 'test') OxeRobot.handBack(open);
    OxeRobot.hold(open.name, action === 'assume' || action === 'off');
    act(action, open);
  });

const KIND = { audio: 'Áudio', video: 'Vídeo', image: 'Imagem', document: 'Documento' };

function drawTalk() {
  const key = JSON.stringify([open, care?.audioReady, [...hearing], mediaVersion]);
  if (key === drawnTalk) return;
  const changed = !drawnTalk || JSON.parse(drawnTalk)[0]?.name !== open?.name;
  drawnTalk = key;
  $('who').hidden = $('compose').hidden = !open;
  const box = $('messages');
  const atEnd = changed || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  if (!open) return box.replaceChildren();
  $('avatar').replaceChildren(avatar(open.name, known.get(open.name)?.photo));
  $('name').textContent = open.name;
  $('phone').textContent = open.group ? 'Grupo' : phoneText(open.phone);
  let day = '';
  const nodes = [];
  for (const m of open.messages) {
    const at = m.at ? new Date(m.at) : null;
    const d = at?.toLocaleDateString('pt-BR') ?? day;
    if (d !== day) nodes.push(el('span', { className: 'day' }, (day = d)));
    const n = el('div', { className: m.own ? 'msg own' : 'msg' });
    if (open.group && m.sender) n.append(el('small', { className: 'from' }, m.sender));
    const heard = m.kind === 'audio' && transcripts.has(m.id) && m.text;
    if (m.kind) n.append(el('em', {}, heard ? 'Áudio transcrito' : KIND[m.kind]), ...(m.file ? [el('div', { className: 'file' }, m.file)] : []), mediaOf(m));
    n.append(m.text);
    if (at) n.append(el('small', {}, at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })));
    nodes.push(n);
  }
  // redesenhar tira o tocador da tela por um instante: o que estava tocando continua
  const playing = [...box.querySelectorAll('audio')].filter((a) => !a.paused);
  box.replaceChildren(...nodes);
  for (const a of playing) if (a.isConnected) a.play().catch(() => {});
  if (atEnd) box.scrollTop = box.scrollHeight;
}

function notice(text, label, action) {
  $('notice').hidden = !text;
  $('messages').hidden = !!text;
  if (!text) return;
  $('notice').firstElementChild.textContent = text;
  const b = $('notice').lastElementChild;
  b.hidden = !label;
  b.textContent = label ?? '';
  b.onclick = action ?? null;
}

function showFail(text) {
  $('fail').hidden = !text;
  $('fail').textContent = text ?? '';
}

function showHint(text, warn) {
  $('hint').hidden = !text;
  $('hint').className = warn ? 'warn' : '';
  $('hint').textContent = text ?? '';
}

// ---------------------------------------------------------------- foto, vídeo e tocador de áudio (só na memória da janela)

const media = new Map(); // mensagem → { node, data, type } ou { error }
const fetching = new Set();
let mediaVersion = 0;
function keep(id, value) {
  media.delete(id);
  media.set(id, value);
  if (media.size > 80) media.delete(media.keys().next().value);
  mediaVersion++;
  drawTalk();
}
const small = (text, onclick, disabled = false) => el('button', { type: 'button', className: 'hear', disabled, onclick }, text);
const seeThere = (id) =>
  small('Abrir no WhatsApp', async () => {
    const r = await ask({ type: 'SHOW', id }).catch(() => null);
    if (!r?.ok) return showFail(r?.error ?? 'Sem conexão com o WhatsApp Web.');
    focusTab();
  });

function mediaOf(m) {
  const got = media.get(m.id);
  const busy = fetching.has(m.id) || hearing.has(m.id);
  const row = el('span', { className: 'row' });
  if (got?.node) row.append(got.node);
  if (m.kind === 'image') {
    if (!got) loadPhotos(m.id, false);
    if (!got?.node) row.append(small(busy ? 'Abrindo…' : 'Ver foto', () => loadPhotos(m.id, true), busy));
    if (got?.error) row.append(seeThere(m.id));
  } else if (m.kind === 'audio') {
    if (!got?.node) row.append(small(busy ? 'Ouvindo…' : 'Ouvir', () => listen(m.id), busy));
    if (!m.own && !m.text && care?.audioReady) row.append(small('Transcrever', () => (transcripts.delete(m.id), hear(m.id, true)), busy));
    if (got?.error) row.append(seeThere(m.id));
  } else if (m.kind === 'document') {
    if (got?.node) return row;
    const type = /\.(pdf|jpe?g|png|webp)$/i.exec(m.file ?? '')?.[1].toLowerCase();
    if (type) row.append(small(busy ? 'Abrindo…' : type === 'pdf' ? 'Ver PDF' : 'Ver foto', () => openFile(m.id), busy));
    if (!type || got?.error) row.append(seeThere(m.id));
  } else row.append(seeThere(m.id));
  return row;
}

function zoom(src) {
  $('zoom').querySelector('img').src = src;
  $('zoom').showModal();
}
$('zoom').addEventListener('click', () => $('zoom').close());

async function loadPhotos(id, byHand) {
  if (fetching.has(id)) return;
  fetching.add(id);
  if (byHand) keep(id, {});
  const r = await Promise.race([ask({ type: 'PHOTOS', id, download: byHand }).catch(() => null), sleep(20_000)]);
  fetching.delete(id);
  if (!r?.ok) {
    if (byHand) showFail(r?.error ?? 'Sem conexão com o WhatsApp Web.');
    return keep(id, { error: true });
  }
  const pics = r.photos.filter((p) => /^data:image\//.test(p)).map((src) => el('button', { type: 'button', title: 'Ampliar', onclick: () => zoom(src) }, el('img', { src, alt: 'Foto da conversa' })));
  keep(id, pics.length ? { node: el('span', { className: 'photos' }, ...pics) } : { error: true });
}

/** PDF do cliente em um leitor do próprio navegador. O endereço vale só enquanto está aberto. */
let pdfUrl = null;
function closePdf() {
  $('pdf').close();
  $('pdf').querySelector('iframe')?.remove();
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = null;
}
function showPdf(name, bytes) {
  if ($('pdf').open) return; // fica guardado: abre no próximo toque
  closePdf();
  pdfUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  $('pdf').querySelector('strong').textContent = name;
  $('pdf').append(el('iframe', { src: `${pdfUrl}#navpanes=0`, title: name }));
  $('pdf').showModal();
}
$('pdf').querySelector('button').addEventListener('click', closePdf);
$('pdf').addEventListener('cancel', closePdf); // tecla Esc

async function openFile(id) {
  if (fetching.has(id) || $('pdf').open) return;
  const had = media.get(id);
  if (had?.bytes) return showPdf(had.name, had.bytes);
  fetching.add(id);
  keep(id, {});
  const r = await Promise.race([ask({ type: 'FILE', id }).catch(() => null), sleep(40_000)]);
  fetching.delete(id);
  if (!r?.ok) {
    showFail(r?.error ?? 'Sem conexão com o WhatsApp Web.');
    return keep(id, { error: true });
  }
  const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
  // o conteúdo é que diz o tipo, não o nome
  const starts = (...b) => b.every((x, i) => bytes[i] === x);
  if (starts(0x25, 0x50, 0x44, 0x46)) {
    keep(id, { bytes, name: r.name });
    return showPdf(r.name, bytes);
  }
  const type = starts(0xff, 0xd8) ? 'jpeg' : starts(0x89, 0x50, 0x4e, 0x47) ? 'png' : starts(0x52, 0x49, 0x46, 0x46) ? 'webp' : null;
  if (!type) {
    showFail('Este arquivo não abre aqui. Abra no WhatsApp.');
    return keep(id, { error: true });
  }
  const src = `data:image/${type};base64,${r.data}`;
  keep(id, { node: el('span', { className: 'photos' }, el('button', { type: 'button', title: 'Ampliar', onclick: () => zoom(src) }, el('img', { src, alt: 'Foto da conversa' }))) });
}

/** O áudio da mensagem, pedido ao WhatsApp uma vez só. */
async function audioOf(id) {
  const had = media.get(id);
  if (had?.data) return { ok: true, ...had };
  const r = await Promise.race([ask({ type: 'AUDIO', id }).catch(() => null), sleep(25_000)]);
  if (!r?.ok) {
    keep(id, { error: true });
    return { ok: false, error: r?.error ?? 'O WhatsApp não entregou o áudio.' };
  }
  const node = el('audio', { controls: true, src: `data:${r.type.replace(/\s/g, '')};base64,${r.data}` });
  keep(id, { node, data: r.data, type: r.type });
  return r;
}
async function listen(id) {
  if (fetching.has(id) || hearing.has(id)) return;
  fetching.add(id);
  mediaVersion++;
  drawTalk();
  const r = await audioOf(id);
  fetching.delete(id);
  mediaVersion++;
  drawTalk();
  if (!r.ok) return showFail(`Áudio: ${r.error}`);
  media.get(id)?.node.play().catch(() => {});
}

// ---------------------------------------------------------------- mensagens de voz

const transcripts = new Map(); // mensagem → o que o cliente falou ('' = não deu)
const hearing = new Set();
const texts = new Map(); // áudios esperando a página da Oxe
OxeOrders.on('oxe:texto', (r) => texts.get(r.id)?.(r));

/** Transcreve um áudio da conversa aberta. O áudio não fica guardado. */
async function hear(messageId, button) {
  if (hearing.has(messageId)) return;
  hearing.add(messageId);
  drawTalk();
  let error = '';
  try {
    const r = await audioOf(messageId);
    if (!r.ok) error = r.error;
    else {
      const id = ++wishes;
      const wait = new Promise((done) => (texts.set(id, done), sleep(40_000).then(() => done({ error: 'A transcrição demorou demais.' }))));
      OxeOrders.command({ type: 'oxe:audio', id, data: r.data, mime: r.type });
      const t = await wait;
      texts.delete(id);
      error = t.error ?? '';
      transcripts.set(messageId, error ? '' : String(t.text ?? ''));
    }
  } finally {
    hearing.delete(messageId);
  }
  // falhou: não insiste sozinho; a pessoa ainda pode tocar em Transcrever
  if (!transcripts.has(messageId)) transcripts.set(messageId, '');
  if (button && error) showFail(`Áudio: ${error}`);
  else if (button && !transcripts.get(messageId)) showFail('Não entendi o que foi dito no áudio.');
  if (transcripts.size > 500) transcripts.delete(transcripts.keys().next().value);
  withTranscripts(open);
  drawTalk();
}
/** põe no texto da mensagem o que já foi transcrito */
function withTranscripts(chat) {
  for (const m of chat?.messages ?? []) if (m.kind === 'audio' && !m.text) m.text = transcripts.get(m.id) ?? '';
}
/** Transcreve os últimos áudios do cliente que faltam. true = havia algum. */
async function hearNew(chat, max) {
  if (!care?.audioReady || !chat || chat.group) return false;
  const list = chat.messages.slice(-30).filter((m) => m.kind === 'audio' && !m.own && !m.text && !transcripts.has(m.id)).slice(-max);
  for (const m of list) if (open?.name === chat.name) await hear(m.id);
  return list.length > 0;
}

// pedido novo: a página da Oxe pede a conversa aberta para preencher itens, endereço e pagamento
const RECENT_MS = 12 * 3_600_000;
OxeOrders.on('oxe:ler', async ({ id, name }) => {
  const reply = (messages) => OxeOrders.command({ type: 'oxe:lida', id, messages });
  if (!open || open.group || open.name !== name) return reply([]);
  await hearNew(open, 5);
  if (open?.name !== name) return reply([]);
  // foto e áudio não mostram a hora: valem a partir da primeira mensagem recente
  const first = open.messages.findIndex((m) => m.at && Date.now() - new Date(m.at) < RECENT_MS);
  reply(first < 0 ? [] : open.messages.slice(first).slice(-60).map(forAi));
});
const forAi = ({ own, text, kind, at }) => ({ own, text, kind: kind ?? null, at: at ?? null });

// ---------------------------------------------------------------- sugestão da I.A. (nunca envia: só preenche a caixa)

let wish = null; // sugestão pedida e ainda sem resposta
let wishes = 0;
let offered = null; // sugestão que está na caixa: { name, text, team }
const replies = new Map(); // pedidos à I.A. esperando a página da Oxe

/** Pede a próxima resposta da conversa. Sempre devolve algo: { reply, needsPerson, costUsd } ou { error, taken }. */
function askReply(chat, extra) {
  const id = ++wishes;
  const messages = chat.messages.slice(-40).map(forAi);
  OxeOrders.command({ type: 'oxe:sugerir', id, phone: chat.phone, name: chat.name, messages, ...extra });
  return new Promise((done) => {
    replies.set(id, done);
    sleep(75_000).then(() => done({ error: 'A I.A. demorou demais. Tente de novo.' }));
  }).finally(() => replies.delete(id));
}
OxeOrders.on('oxe:sugestao', (r) => replies.get(r.id)?.(r));

function drawSuggest() {
  $('suggest').hidden = !care?.aiReady || !open || open.group;
  $('suggest').disabled = !!wish;
  $('suggest').textContent = wish ? 'Pensando…' : 'Sugerir resposta';
}

$('suggest').addEventListener('click', async () => {
  if (!open || wish) return;
  if ($('text').value.trim()) return showHint('Apague o texto da caixa para receber uma sugestão.', true);
  const name = open.name;
  const lastId = open.messages.at(-1)?.id;
  wish = name;
  showHint('');
  drawSuggest();
  await hearNew(open, 3);
  const { reply, needsPerson, keepGoing, confirmed, costUsd, error } = open?.name === name ? await askReply(open, { mode: 'suggest' }) : { error: 'Você trocou de conversa. Peça de novo.' };
  wish = null;
  drawSuggest();
  const here = open?.name === name;
  if (confirmed) return void (here && showHint('O cliente já confirmou o pedido. Toque em + Novo pedido: ele vem preenchido com a conversa.'));
  if (error || !reply) return void (here && showHint(String(error ?? 'A I.A. não respondeu.'), true));
  // trocou de conversa no meio: a sugestão espera como rascunho da conversa certa
  if (!here) return void (drafts.get(name)?.trim() || drafts.set(name, String(reply)));
  if ($('text').value.trim()) return showHint('Você começou a escrever, então a sugestão não entrou.', true);
  $('text').value = String(reply);
  offered = { name, text: String(reply).trim(), team: needsPerson === true && keepGoing !== true };
  $('text').focus();
  const fresh = open.messages.at(-1)?.id === lastId;
  const cost = typeof costUsd === 'number' ? ` Custo: US$ ${costUsd.toFixed(5).replace('.', ',')}.` : '';
  showHint(`${!fresh ? 'Chegou mensagem depois desta sugestão.' : needsPerson && !keepGoing ? 'A I.A. recomenda que uma pessoa cuide desta conversa.' : 'Sugestão da I.A.'} Confira antes de enviar.${cost}`, !fresh || (needsPerson === true && !keepGoing));
});

// ---------------------------------------------------------------- leitura da aba do WhatsApp

const ask = (msg) => chrome.tabs.sendMessage(tabId, msg);

async function readTab() {
  const tabs = await chrome.tabs.query({ url: `${WA}*` });
  if (!tabs.some((t) => t.id === tabId)) {
    tabId = tabs[0]?.id ?? null;
    // o navegador não pode "adormecer" a aba: o WhatsApp precisa ficar ligado
    if (tabId !== null) chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  }
  if (tabId === null) return { state: 'closed' };
  return (await ask({ type: 'SNAPSHOT' }).catch(() => null)) ?? { state: 'reload' };
}

const focusTab = async () => {
  const t = await chrome.tabs.update(tabId, { active: true });
  chrome.windows.update(t.windowId, { focused: true });
};
/** [situação, explicação, botão, ação] */
const STATES = {
  closed: ['WhatsApp fechado', 'Abra o WhatsApp Web e deixe a página aberta em outra janela.', 'Abrir o WhatsApp Web', () => chrome.windows.create({ url: WA, focused: true })],
  reload: ['Sem conexão', 'Recarregue a página do WhatsApp Web para conectar.', 'Recarregar o WhatsApp Web', () => chrome.tabs.reload(tabId)],
  qr: ['Desconectado', 'O WhatsApp Web pede o QR code. Conecte o celular da loja.', 'Ir para o WhatsApp Web', focusTab],
  loading: ['Abrindo…', 'O WhatsApp Web está carregando.'],
};

const missed = new Map(); // conversa → não lidas que um aviso automático abriu antes de a pessoa ver
let visiting = false; // o robô passou por outra conversa: a coluna de pedidos continua na da pessoa
function setOpen(next) {
  if (next?.name !== open?.name) {
    if (open) drafts.set(open.name, $('text').value);
    $('text').value = (next && drafts.get(next.name)) ?? '';
    showFail('');
    showHint('');
  }
  open = next;
  withTranscripts(open);
  if (open?.group) groups.add(open.name);
  else if (open?.phone) phones.set(open.name, open.phone);
  if (!visiting) OxeOrders.setChat(open);
}

let reading = null;
/** uma leitura por vez: quem chega no meio espera a que está em andamento */
const refresh = () => (reading ??= readOnce().finally(() => (reading = null)));

async function readOnce() {
  const s = await readTab();
  const bad = STATES[s.state];
  $('status').className = bad ? '' : 'on';
  $('status').textContent = bad ? bad[0] : 'Conectado';
  if (bad) {
    previous = '';
    setOpen(null);
    notice(...bad.slice(1));
  } else {
    // as de agora primeiro; as que saíram da parte visível continuam embaixo
    const old = [...known.values()].filter((c) => !s.chats.some((x) => x.name === c.name));
    known.clear();
    for (const c of [...s.chats, ...old]) known.set(c.name, c);
    // conversa só vale com duas leituras iguais de nome e número: na troca, o WhatsApp muda um antes do outro
    const id = JSON.stringify(s.open && [s.open.name, s.open.phone]);
    const half = OxeAttendance.halfSwitched(open, s.open);
    halfSince = half ? halfSince || Date.now() : 0;
    // mais de 5 s assim não é troca: o contato mudou de nome
    if (id === previous && (!half || Date.now() - halfSince > 5000)) setOpen(s.open);
    previous = id;
    notice(open ? '' : 'Escolha uma conversa.');
  }
  watchAsks();
  drawList();
  drawTalk();
  drawCare();
  drawSuggest();
}

// ---------------------------------------------------------------- ações da pessoa

async function pick(name) {
  if (opening) return void (queued = name);
  queued = null;
  opening = name;
  showFail('');
  drawList();
  const r = await ask({ type: 'OPEN_CHAT', name }).catch(() => null);
  const end = Date.now() + 6000;
  do {
    await refresh();
    await sleep(150);
  } while (r?.ok && open?.name !== name && !queued && Date.now() < end);
  opening = null;
  if (queued && queued !== name) return pick(queued);
  queued = null;
  drawList();
  if (!r?.ok) showFail(r?.error ?? 'Sem conexão com o WhatsApp Web.');
  else $('text').focus();
}

$('compose').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('text').value.trim();
  const button = $('send');
  if (!text || !open || button.disabled) return;
  const to = open;
  OxeRobot.touch();
  button.disabled = true;
  showFail('');
  const r = await ask({ type: 'SEND', text, expect: { name: to.name, phone: to.phone, lastId: to.messages.at(-1)?.id ?? null } }).catch(() => null);
  button.disabled = false;
  if (r?.ok) {
    if (open?.name === to.name) showHint('');
    drafts.delete(to.name);
    // mandou a sugestão sem mexer, ou tirou a dúvida do robô: ele continua. Escreveu outra coisa: fica com a equipe por um tempo
    const state = careOf(to)?.state;
    const soft = state === 'waiting' && OxeRobot.isSoft(to.name);
    const asOffered = offered?.name === to.name && offered.text === text && !offered.team;
    if (soft || (state === 'auto' && asOffered)) {
      OxeRobot.handBack(to);
      if (soft) act('release', to);
    } else if (['auto', 'waiting', 'paused'].includes(state)) act('assume', to);
    offered = null;
    if (open?.name === to.name && $('text').value.trim() === text) $('text').value = '';
  } else showFail(r?.error ?? 'Perdi a conexão com o WhatsApp Web. Confira por lá se a mensagem foi.');
  refresh();
});
$('text').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  $('compose').requestSubmit();
});
$('text').addEventListener('input', () => showFail(''));
$('search').addEventListener('input', drawList);

// robot.js é carregado depois: o primeiro toque do relógio já encontra o robô pronto
let ticks = 0;
async function onTick() {
  if (++ticks % 5 === 0) OxeOrders.command({ type: 'oxe:relogio' });
  await refresh();
  OxeRobot.step();
}
refresh();
