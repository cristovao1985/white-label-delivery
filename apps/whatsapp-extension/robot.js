// O robô: escolhe a conversa que espera resposta, pede o texto à Oxe e envia. Usa as funções de window.js.
// Na dúvida ele não envia: chama a equipe.
globalThis.OxeRobot = (() => {
  const FRESH_MIN = 30; // mensagem mais velha que isto fica para a equipe
  const QUIET_MS = 5000; // cliente costuma mandar várias seguidas: espera ele parar
  const IDLE_MS = 15_000; // sem a pessoa mexer na janela, pode abrir outra conversa
  const IDLE_TYPING_MS = 120_000; // havia texto na caixa: espera mais (ele volta como rascunho)
  const MAX_REPLIES = 30; // respostas em 10 minutos: só outro robô do outro lado escreve tanto
  const LOOP_MS = 30 * 60_000; // depois disso ele tenta de novo
  const CALLED = 'Certo! Já chamei alguém da equipe, que vai continuar o atendimento por aqui.';

  const BACK_MIN = 5; // a equipe foi chamada e ninguém assumiu: o robô volta a ajudar (o aviso continua tocando)
  const BACK = 'A equipe já foi avisada e continuo chamando por aqui. Enquanto isso, posso ajudar em mais alguma coisa?';

  const client = (localStorage.oxeRobot ??= crypto.randomUUID());
  const seen = new Map(); // conversa → última mensagem vista e desde quando
  const done = new Map(); // conversa → mensagem que o robô já resolveu (ou desistiu)
  const owed = new Set(); // conversas já abertas (o WhatsApp tirou o "não lida") que ainda esperam resposta
  const tries = new Map(); // mensagem → falhas da I.A.
  let mine = { ids: [], at: [] }; // o que o robô enviou: [id] e [conversa, minuto, sem id]. Sai quando o navegador fecha.
  let since = {}; // conversa → a partir de quando uma resposta de pessoa tira o robô
  let nudged = {}; // conversa → chamado da equipe em que o robô já voltou
  let soft = {}; // conversa → a equipe só precisa tirar uma dúvida: o robô continua atendendo
  const called = new Map(); // conversa → quando a equipe foi chamada para assumir
  const settledWait = new Map(); // conversa → chamado que uma resposta da equipe já encerrou
  const loadedAt = Date.now();
  const looping = new Map(); // conversa → quando parou por excesso de respostas
  const notices = []; // pedido lançado pela equipe ou etapa nova que o cliente ainda não sabe
  const held = new Map(); // a pessoa assumiu ou bloqueou agora: vale antes mesmo de a Oxe confirmar
  const HOLD_MS = 20_000;
  let started = Date.now();
  let touched = 0;
  let working = false;
  let restUntil = 0;
  let awake = false;

  const loaded = chrome.storage.session.get('robot').then((s) => {
    if (s.robot) ({ mine, since, nudged = {}, soft = {} } = s.robot);
  });
  const save = () => chrome.storage.session.set({ robot: { mine: { ids: mine.ids.slice(-500), at: mine.at.slice(-500) }, since, nudged, soft } });
  const minute = (t) => Math.floor(new Date(t).getTime() / 60_000);
  const recentRow = (c) => (OxeAttendance.minutesAgo(c?.time) ?? Infinity) <= FRESH_MIN;
  /** áudio e foto não mostram a hora na tela: vale a da lista */
  const fresh = (m, name) => (m.at ? Date.now() - new Date(m.at).getTime() < FRESH_MIN * 60_000 : recentRow(known.get(name)));

  for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, (e) => e.isTrusted && touch(), { capture: true, passive: true });
  const touch = () => void (touched = Date.now());
  const idle = () => Date.now() - touched > ($('text').value.trim() ? IDLE_TYPING_MS : IDLE_MS);

  /** Devolvida ao robô: o que a equipe já escreveu não o tira de novo. */
  function handBack(chat) {
    mine.ids.push(...chat.messages.filter((m) => m.own).map((m) => m.id));
    since[chat.name] = Date.now();
    done.delete(chat.name);
    looping.delete(chat.name);
    delete soft[chat.name];
    const last = chat.messages.at(-1);
    if (last && OxeAttendance.asksHuman(last.text)) close(chat.name, last.id); // este pedido a equipe já viu
    save();
  }

  function close(name, id) {
    done.set(name, id);
    owed.delete(name);
  }

  const isSoft = (name) => !!soft[name];
  /** Chama a equipe. only a dúvida: o robô continua na conversa enquanto ela não responde. */
  function callTeam(chat, doubt = false) {
    if (!doubt) {
      // já esperava para assumir: o prazo não recomeça
      if (isSoft(chat.name) || careOf(chat)?.state !== 'waiting') called.set(chat.name, Date.now());
      delete soft[chat.name];
    } else if (careOf(chat)?.state === 'auto') soft[chat.name] = true;
    save();
    act('ask', chat);
  }

  const isHeld = (name) => Date.now() - (held.get(name) ?? 0) < HOLD_MS;
  const isLooping = (name) => Date.now() - (looping.get(name) ?? 0) < LOOP_MS;
  /** A equipe foi chamada há minutos e ninguém assumiu. */
  const back = (chat) => !isHeld(chat.name) && waitedMin(careOf(chat)) >= BACK_MIN && Date.now() - (called.get(chat.name) ?? 0) >= BACK_MIN * 60_000 && !isLooping(chat.name);
  /** …e o cliente ainda não teve notícia depois disso (uma vez por chamado). */
  const owesNews = (chat) => !chat.group && back(chat) && waitedMin(careOf(chat)) < FRESH_MIN && nudged[chat.name] !== careOf(chat).since;
  function newsGiven(chat) {
    if (back(chat) || (isSoft(chat.name) && careOf(chat)?.state === 'waiting')) nudged[chat.name] = careOf(chat).since;
    save();
  }

  /** O robô fala nesta conversa? Quem acabou de pedir atendente ainda recebe o aviso de que a equipe vem. */
  function mayTalk(chat, text) {
    if (isHeld(chat.name)) return false;
    const state = careOf(chat)?.state;
    return state === 'auto' || (state === 'waiting' && (isSoft(chat.name) || OxeAttendance.asksHuman(text) || back(chat)));
  }

  function settled(name, key) {
    if (done.get(name) === key) return false;
    const s = seen.get(name);
    if (s?.key !== key) return void seen.set(name, { key, at: Date.now() });
    return Date.now() - s.at >= QUIET_MS;
  }

  /** Alguém da equipe respondeu há pouco, por aqui ou pelo celular. */
  const byPerson = (chat) =>
    chat.messages.some(
      (m) =>
        m.own &&
        m.at &&
        fresh(m) &&
        minute(m.at) > minute(since[chat.name] ?? started) &&
        !mine.ids.includes(m.id) &&
        !mine.at.some(([name, at, noId]) => noId && name === chat.name && at === minute(m.at)),
    );

  /**
   * A equipe respondeu pelo celular ou pelo WhatsApp Web, sem tocar em Assumir: a espera acabou.
   * Era só uma dúvida do robô: ele segue. Era para assumir: a conversa fica com a equipe.
   */
  function endWait(chat) {
    const c = careOf(chat);
    if (!chat || chat.group || c?.state !== 'waiting' || settledWait.get(chat.name) === c.since) return;
    const from = minute(c.since);
    const answered = chat.messages.some(
      (m) =>
        m.own && m.at && minute(m.at) >= from && minute(m.at) > minute(loadedAt) && minute(m.at) >= minute(since[chat.name] ?? 0) && !mine.ids.includes(m.id) &&
        !mine.at.some(([name, at, noId]) => noId && name === chat.name && Math.abs(at - minute(m.at)) <= 1),
    );
    if (!answered) return;
    settledWait.set(chat.name, c.since);
    if (isSoft(chat.name)) {
      handBack(chat);
      act('release', chat);
      showHint('A equipe respondeu, então o robô continua o atendimento.');
    } else act('assume', chat);
  }

  async function send(chat, text) {
    const before = new Set(chat.messages.map((m) => m.id));
    const at = [chat.name, minute(Date.now()), true];
    mine.at.push(at);
    await save();
    const message = { type: 'SEND', text, expect: { name: chat.name, phone: chat.phone, lastId: chat.messages.at(-1)?.id ?? null } };
    let r = await ask(message).catch(() => null);
    // alguém digitando no WhatsApp: espera terminar (até uns 3 min) em vez de desistir do cliente
    for (let n = 0, waits = 0; (r?.again && n < 2) || (r?.busy && waits < 36); ) {
      if (r.busy) waits++;
      else n++;
      if (r.busy) showHint('Tem alguém escrevendo no WhatsApp, o robô está esperando.');
      await sleep(r.busy ? 5000 : 1500);
      r = await ask(message).catch(() => null);
    }
    if (!r?.ok) return r?.error ?? 'Perdi a conexão com o WhatsApp Web. Confira por lá se a mensagem do robô foi.';
    for (let i = 0; i < 12; i++) {
      await refresh();
      if (open?.name !== chat.name) break;
      const sent = open.messages.filter((m) => m.own && !before.has(m.id));
      if (sent.length) {
        mine.ids.push(...sent.map((m) => m.id));
        at[2] = false;
        break;
      }
      await sleep(400);
    }
    save();
    return null;
  }

  function giveUp(chat, why) {
    close(chat.name, chat.messages.at(-1).id);
    callTeam(chat);
    showHint('');
    if (why) showFail(`O robô parou nesta conversa: ${why}`);
  }

  /** Ninguém da equipe veio e o cliente não escreveu mais: dá notícia, uma vez. */
  async function giveNews(chat) {
    if (byPerson(chat)) return act('assume', chat);
    newsGiven(chat);
    const failed = await send(chat, BACK);
    if (failed) showFail(`O robô não conseguiu avisar ${chat.name}: ${failed}`);
    else if (open?.name === chat.name) showHint('Ninguém assumiu em 5 minutos: o robô avisou o cliente e voltou a ajudar.', true);
  }

  /** Responde a conversa aberta. true = nada mais a fazer nela; false = tentar de novo daqui a pouco. */
  async function answer() {
    const chat = open;
    const last = chat?.messages.at(-1);
    if (last && (last.own || done.get(chat.name) === last.id) && owesNews(chat)) return await giveNews(chat), true;
    if (!last || last.own || chat.group || done.get(chat.name) === last.id || !mayTalk(chat, last.text)) return true;
    if (!fresh(last, chat.name)) return close(chat.name, last.id), true;
    if (isSoft(chat.name)) endWait(chat); // tiraram a dúvida pelo celular: ele segue
    if (byPerson(chat)) return close(chat.name, last.id), act('assume', chat), true;
    const recent = mine.at.filter(([name, at]) => name === chat.name && minute(Date.now()) - at < 10 && at >= minute(since[chat.name] ?? 0)).length;
    if (recent >= MAX_REPLIES) return looping.set(chat.name, Date.now()), giveUp(chat, 'foram muitas respostas em pouco tempo.'), true;

    // mensagem de voz: transcreve e recomeça com o texto
    if (chat.messages.slice(-12).some((m) => m.kind === 'audio' && !m.own && !m.text)) {
      showHint('Robô ouvindo o áudio…');
      if (await hearNew(chat, 3)) return await refresh(), false;
    }
    showHint('Robô escrevendo…');
    const wantsPerson = OxeAttendance.asksHuman(last.text);
    const r = wantsPerson ? { reply: CALLED, needsPerson: true } : await askReply(chat, { mode: 'auto', client, waited: careOf(chat)?.state === 'waiting' ? Math.max(1, waitedMin(careOf(chat))) : 0 });
    await refresh();
    // enquanto pensava: trocaram de conversa, chegou mensagem ou a equipe assumiu. Começa de novo, se for o caso
    if (r.order && open?.name !== chat.name) return callTeam(chat), showFail(`Pedido #${r.order.number} de ${chat.name} foi lançado, mas o cliente não foi avisado.`), true;
    // pedido já lançado: avisa o cliente mesmo que ele tenha escrito mais alguma coisa
    const same = r.order || (open?.name === chat.name && open.messages.at(-1)?.id === last.id && care?.robotEnabled && mayTalk(open, last.text));
    if (!same) {
      if (open?.name === chat.name) showHint('');
      return false;
    }
    if (r.taken) {
      restUntil = Date.now() + 60_000;
      showHint('O robô está respondendo em outro computador.');
      return true;
    }
    if (r.blocked) return close(chat.name, last.id), showHint(''), true;
    if (r.error) {
      const n = (tries.get(last.id) ?? 0) + 1;
      tries.set(last.id, n);
      restUntil = Date.now() + 5000;
      showHint(`Robô: ${r.error}`, true);
      if (n >= 3) giveUp(chat, r.error);
      return n >= 3;
    }
    // a pessoa começou a escrever: a vez é dela
    if (!r.order && $('text').value.trim() && !idle()) return showHint('Você está escrevendo, então o robô esperou.'), false;
    if (r.reply) {
      const failed = await send(open, r.reply);
      // sem certeza do envio, não tenta de novo: melhor a equipe conferir do que mandar em dobro
      if (failed) return giveUp(chat, failed), true;
    }
    close(chat.name, last.id);
    newsGiven(chat);
    if (r.needsPerson) callTeam(chat, r.keepGoing === true);
    const cost = typeof r.costUsd === 'number' ? ` Custo: US$ ${r.costUsd.toFixed(5).replace('.', ',')}.` : '';
    if (open?.name === chat.name) showHint(`${!r.reply ? 'O robô não viu o que responder.' : r.order ? `O robô lançou o pedido #${r.order.number}${r.needsPerson ? ' e chamou a equipe' : ''}.` : r.keepGoing ? 'O robô avisou a equipe de uma dúvida e continua atendendo.' : r.needsPerson ? 'O robô respondeu e chamou a equipe.' : 'O robô respondeu.'}${cost}`, !!r.needsPerson);
    return true;
  }

  /** Volta para a conversa que a pessoa via. O WhatsApp às vezes demora a trocar: insiste, a não ser que a pessoa mexa. */
  async function goBack(home, from, at) {
    for (let i = 0; i < 3 && home && home !== from && touched === at && open?.name === from; i++) await pick(home);
  }

  /** Abre a conversa que espera resposta, atende e volta para a que a pessoa estava vendo. */
  async function visit(row) {
    const home = open?.name;
    const from = touched;
    visiting = true;
    owed.add(row.name);
    try {
      await pick(row.name);
      // não abriu (nome repetido, saiu da lista): fica para a equipe ver na lista
      if (open?.name !== row.name) return void (touched === from && (close(row.name, row.key), newsGiven(row)));
      while (open?.name === row.name && touched === from) {
        if (await answer()) {
          owed.delete(row.name);
          break;
        }
        await sleep(QUIET_MS);
        await refresh();
      }
      await goBack(home, row.name, from);
    } finally {
      visiting = false;
      OxeOrders.setChat(open);
    }
  }

  /** Conta ao cliente o pedido que a equipe lançou ou a etapa nova, na conversa dele, e volta para a que a pessoa estava vendo. */
  async function deliver(n) {
    const home = open?.name;
    const from = touched;
    const unread = known.get(n.name)?.unread;
    visiting = true;
    let failed;
    try {
      if (open?.name !== n.name) await pick(n.name);
      // pergunta do cliente ainda sem resposta: o robô responde antes; sem robô, continua marcada como não lida
      const last = open?.name === n.name && !n.created ? open.messages.at(-1) : null;
      if (last && !last.own && !open.group && done.get(n.name) !== last.id) {
        if (awake && Date.now() >= restUntil && mayTalk(open, last.text)) {
          if (!(await answer()) && (n.waits = (n.waits ?? 0) + 1) < 5) return void (owed.add(n.name), notices.unshift(n));
        } else if (unread && home !== n.name) missed.set(n.name, unread);
      }
      const chat = open;
      if (chat?.name !== n.name || chat.group) failed = 'não consegui abrir a conversa.';
      else if (n.phone && chat.phone && OxeAttendance.phoneKey(chat.phone) !== OxeAttendance.phoneKey(n.phone)) failed = 'a conversa é de outro número.';
      else {
        failed = await send(chat, n.text);
        // a tela mudou antes de escrever: nada foi enviado, dá para repetir
        if (failed?.startsWith('A conversa aberta no WhatsApp mudou') && (n.tries = (n.tries ?? 0) + 1) < 3) return void notices.unshift(n);
        // quem esperava a equipe foi atendido
        if (!failed && n.created && careOf(chat)?.state === 'waiting') {
          handBack(open?.name === n.name ? open : chat);
          act('release', chat);
        }
      }
      await goBack(home, n.name, from);
    } finally {
      visiting = false;
      OxeOrders.setChat(open);
    }
    if (failed) showFail(`${n.name} não recebeu o aviso do pedido #${n.number}: ${failed}`);
    else showHint(`${n.name} foi avisado do pedido #${n.number}.`);
  }
  /** O que a equipe acabou de lançar vai na hora; etapa de outra conversa espera a pessoa parar de mexer. */
  function nextNotice() {
    if ($('status').className !== 'on') return null; // WhatsApp fora do ar: fica guardado
    const i = notices.findIndex((n) => n.created || n.name === open?.name || idle());
    return i < 0 ? null : notices.splice(i, 1)[0];
  }
  /** Conversas que sabemos de quem são: as da lista que aparecem pelo número, as já abertas nesta janela e as do atendimento. */
  const contacts = () => [...[...known.values()].filter((c) => !c.group && !groups.has(c.name)).map((c) => ({ name: c.name, phone: phones.get(c.name) })), ...(care?.chats ?? []).filter((c) => known.has(c.name))];
  OxeOrders.on('oxe:avisar', ({ name, number, text, created, phone }) => {
    if (typeof name !== 'string' || typeof text !== 'string') return;
    // pedido feito fora do WhatsApp: só avisa quem já tem conversa com a loja
    if (!name && typeof phone === 'string') name = OxeAttendance.nameOf(phone, contacts()) ?? '';
    if (!name) return void (typeof phone === 'string' && showHint(`Pedido #${number}: não achei a conversa do cliente para pedir a avaliação. No pedido, toque em “Pedir avaliação”.`));
    // etapa antiga que ainda não saiu perde a vez para a nova
    const old = notices.findIndex((n) => !n.created && n.name === name && n.number === number);
    if (old >= 0) notices.splice(old, 1);
    notices.push({ name, number, text: text.slice(0, 3000), created: created === true, phone: typeof phone === 'string' ? phone : null });
  });

  const waitingRow = () =>
    [...known.values()]
      .map((c) => ({ ...c, key: `${c.time}|${c.preview}|${c.unread}` }))
      .filter((c) => {
        const chat = { name: c.name, phone: OxeAttendance.numberIn(c.name), group: c.group || groups.has(c.name) };
        return (c.unread || owed.has(c.name)) && c.name !== open?.name && recentRow(c) && mayTalk(chat, c.preview);
      })
      .filter((c) => settled(`lista:${c.name}`, c.key) && done.get(c.name) !== c.key)
      .at(-1); // quem espera há mais tempo primeiro

  /** Conversas que chamaram a equipe, ninguém assumiu e o cliente está sem notícia. */
  const forgottenRow = () =>
    [...known.values()]
      .map((c) => ({ ...c, phone: OxeAttendance.numberIn(c.name), group: c.group || groups.has(c.name), key: `${c.time}|${c.preview}|${c.unread}` }))
      .filter((c) => c.name !== open?.name && recentRow(c) && owesNews(c))
      .at(-1);

  async function step() {
    const on = !!(care?.robotEnabled && care.aiReady && (!care.robotClient || care.robotClient === client));
    if (on !== awake) {
      awake = on;
      if (on) started = Date.now();
      // computador que dorme não atende; a tela pode apagar
      if (on) chrome.power.requestKeepAwake('system');
      else chrome.power.releaseKeepAwake();
    }
    if (working || opening || $('send').disabled) return;
    if (on || (care?.robotEnabled && !care.aiReady)) endWait(open);
    if (!notices.length && (!on || Date.now() < restUntil)) return;
    working = true;
    try {
      await loaded;
      const notice = nextNotice();
      if (notice) return void (await deliver(notice));
      if (!on || Date.now() < restUntil) return;
      const last = open?.messages.at(-1);
      const typing = $('text').value.trim() && !idle();
      const waits = last && !last.own && !open.group && done.get(open.name) !== last.id && mayTalk(open, last.text);
      // se a pessoa sair desta conversa antes da resposta, o robô volta nela depois
      if (waits) owed.add(open.name);
      else if (open) owed.delete(open.name);
      if (waits && !typing && settled(open.name, last.id)) await answer();
      else if (last && !waits && idle() && owesNews(open)) await answer();
      else if (idle()) {
        const row = waitingRow() ?? forgottenRow();
        if (row) await visit(row);
      }
    } finally {
      working = false;
    }
  }

  /** Clique da pessoa: o robô sai (ou volta) na hora. */
  const hold = (name, on) => void (on ? held.set(name, Date.now()) : held.delete(name));

  return { step, touch, handBack, hold, isSoft, callTeam };
})();
