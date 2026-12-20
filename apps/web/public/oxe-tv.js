/*
 * Oxe TV: código de conexão e programação da TV do salão.
 * Escrito em JavaScript antigo (ES5) de propósito, sem biblioteca: precisa abrir no navegador que
 * vem na TV (LG webOS, Samsung Tizen) e em TV box. Não usar const/let, =>, fetch, Promise etc.
 * A prévia do painel é esta mesma página dentro de um quadro (/tv?previa=1).
 * As regras de preço, etiquetas, horário e escolha dos produtos são as de lib/tv.ts,
 * menu-highlights.tsx e welcome-slides.tsx.
 */
(function () {
  'use strict';
  var API = window.OXE_API;
  var KEYS = { tv: 'dwl.tv.device', totem: 'dwl.totem.device', kitchen: 'dwl.kds.device' };
  var STATE_MS = 6000;
  var MENU_MS = 5 * 60000;
  var CALL_MS = 9000;
  var MAX_AUTO = 15;
  var PREVIEW = /[?&]previa=1/.test(location.search) && window.parent !== window;

  var root = document.getElementById('tv');
  var program = null;
  var offset = 0;
  var rotation = 0;
  var tall = false;
  var media = {};
  var asking = {};
  var ready = [];

  // ------------------------------------------------------------------ ajuda
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.appendChild(document.createTextNode(text));
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function img(src, cls) {
    var e = el('img', cls);
    e.alt = '';
    e.src = src;
    return e;
  }
  function clear(e) {
    while (e.firstChild) e.removeChild(e.firstChild);
  }
  function drop(e) {
    if (e && e.parentNode) e.parentNode.removeChild(e);
  }
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) {}
    return null;
  }
  function call(method, path, headers, done) {
    var x = new XMLHttpRequest();
    x.open(method, API + path, true);
    x.timeout = 20000;
    for (var h in headers) x.setRequestHeader(h, headers[h]);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var body = null;
      try {
        body = JSON.parse(x.responseText);
      } catch (e) {}
      done(x.status, body);
    };
    x.send();
  }
  function brl(cents) {
    var s = (cents / 100).toFixed(2).split('.');
    return 'R$ ' + s[0].replace(/\B(?=(\d{3})+$)/g, '.') + ',' + s[1];
  }

  // ------------------------------------------------------------------ cores
  function rgb(hex) {
    var n = /^#[0-9a-f]{6}$/i.test(hex || '') ? parseInt(hex.slice(1), 16) : 0xe53935;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function brandColor() {
    return 'rgb(' + rgb(program.menu.branding.primaryColor).join(',') + ')';
  }
  function textColor() {
    var c = rgb(program.menu.branding.primaryColor);
    return (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 > 150 ? '#111111' : '#ffffff';
  }
  /** QR direto sobre a cor da marca: preto sempre que der contraste (todo celular lê); em marca escura, branco. */
  function qrColor() {
    var c = rgb(program.menu.branding.primaryColor);
    for (var i = 0; i < 3; i++) {
      var v = c[i] / 255;
      c[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05) / 0.05 >= 4.5 ? '000000' : 'ffffff';
  }

  // ------------------------------------------------------------------ tamanho e posição
  /** Tudo é medido em "em" a partir do menor lado: serve para qualquer TV, deitada, em pé ou girada. */
  function layout() {
    var W = window.innerWidth;
    var H = window.innerHeight;
    var turned = rotation === 90 || rotation === 270;
    var w = turned ? H : W;
    var h = turned ? W : H;
    tall = h > w;
    var s = root.style;
    s.width = w + 'px';
    s.height = h + 'px';
    s.marginLeft = -w / 2 + 'px';
    s.marginTop = -h / 2 + 'px';
    s.fontSize = Math.min(w, h) / 36 + 'px';
    s.webkitTransform = s.transform = turned ? 'rotate(' + rotation + 'deg)' : 'none';
    classes();
  }
  function classes() {
    root.className = (tall ? 'pe' : 'deitada') + (program ? ' ativa' : '') + (program && ready.length ? ' com-prontos' : '');
  }
  function centered() {
    return el('div', 'meio');
  }

  // ------------------------------------------------------------------ o que passa agora
  var WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function two(n) {
    return (n < 10 ? '0' : '') + n;
  }
  /** dia e hora no relógio da loja (o da TV pode estar em outro fuso) */
  function clock() {
    var at = new Date(new Date().getTime() + offset);
    try {
      var t = at.toLocaleString('en-US', { timeZone: program.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
      var m = /(\d{1,2}):(\d{2})/.exec(t);
      var d = WEEK.indexOf(t.replace(/[^A-Za-z]/g, '').slice(0, 3));
      if (m && d >= 0) return { day: d, time: two(Number(m[1]) % 24) + ':' + m[2] };
    } catch (e) {}
    return { day: at.getDay(), time: two(at.getHours()) + ':' + two(at.getMinutes()) };
  }
  /** Faixa que cruza a meia-noite vale pelo dia em que começou. */
  function onAir(s, now) {
    function on(day) {
      return s.days.indexOf(day) >= 0;
    }
    if (!s.isActive) return false;
    if (!s.fromTime || !s.toTime) return on(now.day);
    if (s.fromTime < s.toTime) return on(now.day) && now.time >= s.fromTime && now.time < s.toTime;
    return now.time >= s.fromTime ? on(now.day) : now.time < s.toTime && on((now.day + 6) % 7);
  }
  function priceOf(i) {
    var p = i.p;
    if (i.c.kind === 'pizza') {
      var now = Infinity;
      var before = Infinity;
      var sizes = 0;
      for (var s in p.sizePrices || {}) {
        now = Math.min(now, p.sizePrices[s]);
        sizes++;
      }
      for (var r in p.sizeRegularPrices || {}) before = Math.min(before, p.sizeRegularPrices[r]);
      return { now: now, before: before < Infinity && before > now ? before : null, from: sizes > 1 };
    }
    var promo = p.promoPriceCents != null;
    var base = promo ? p.promoPriceCents : p.priceCents;
    // preço só na escolha (tamanho...): o menor valor; sem como saber, não mostra preço
    if (p.fromCents !== undefined) return { now: p.fromCents || Infinity, before: null, from: true };
    return { now: base, before: promo ? p.priceCents : null, from: !promo && p.optionGroupIds.length > 0 };
  }
  /** automático: promoções, mais pedidos e depois os demais; só com foto, preço e em estoque */
  function autoItems() {
    var menu = program.menu;
    var out = [];
    var seen = {};
    var all = [];
    var byId = {};
    menu.categories.forEach(function (c) {
      c.products.forEach(function (p) {
        var i = { p: p, c: c };
        all.push(i);
        if (c.kind !== 'pizza') byId[p.id] = i;
      });
    });
    function push(i) {
      if (!i || out.length >= MAX_AUTO || seen[i.p.id] || !i.p.isAvailable || !i.p.imageUrl || !isFinite(priceOf(i).now)) return;
      seen[i.p.id] = true;
      out.push(i);
    }
    if (menu.branding.showPromos !== false)
      all.forEach(function (i) {
        if (i.c.kind === 'pizza' ? Object.keys(i.p.sizeRegularPrices || {}).length : i.p.promoPriceCents != null || /promo/i.test(i.p.badge || '')) push(i);
      });
    if (menu.branding.showPopular !== false)
      (menu.popular || []).forEach(function (id) {
        push(byId[id]);
      });
    all.forEach(push);
    return out;
  }
  function playlist() {
    var set = program.settings;
    var now = clock();
    var live = program.slides.filter(function (s) {
      return onAir(s, now) && !(s.video && broken[s.video] > new Date().getTime());
    });
    function art(s) {
      return { key: s.id, seconds: s.seconds || set.seconds, media: s.video ? '' : s.id, video: s.video };
    }
    if (set.products === 'chosen') {
      var byId = {};
      program.menu.categories.forEach(function (c) {
        c.products.forEach(function (p) {
          byId[p.id] = { p: p, c: c };
        });
      });
      var list = [];
      live.forEach(function (s) {
        if (!s.productId) return list.push(art(s));
        var i = byId[s.productId];
        // em falta ou fora do cardápio: pula, e volta sozinho quando a loja repuser
        if (i && i.p.isAvailable) list.push({ key: s.id, seconds: s.seconds || set.seconds, product: i });
      });
      return list;
    }
    var arts = live
      .filter(function (s) {
        return !s.productId;
      })
      .map(art);
    if (set.products === 'off') return arts;
    // automático: uma arte a cada dois produtos, sem deixar nenhuma de fora
    var out = [];
    var a = 0;
    autoItems().forEach(function (i, n) {
      out.push({ key: i.p.id, seconds: set.seconds, product: i });
      if (n % 2 && arts.length) {
        var x = arts[a++ % arts.length];
        out.push({ key: x.key + ':' + n, seconds: x.seconds, media: x.media, video: x.video });
      }
    });
    return out.concat(arts.slice(a));
  }

  // ------------------------------------------------------------------ desenho
  function qrBlock() {
    if (!program.settings.showQr) return null;
    var i = img('/tv/qr?t=' + encodeURIComponent(program.tenant) + '&s=' + encodeURIComponent(program.store) + '&c=' + qrColor());
    i.alt = 'QR Code do cardápio';
    var t = add(el('span', '', 'Aponte a câmera'), el('br'), document.createTextNode('e veja o cardápio'));
    return add(el('div', 'qr'), i, t);
  }
  function brandSlide(withQr) {
    var b = program.menu.branding;
    var d = el('div', 'marca');
    d.style.backgroundColor = brandColor();
    d.style.color = textColor();
    return add(d, add(centered(), b.logoUrl ? img(b.logoUrl, 'logo') : null, el('p', 'titulo', b.displayName), withQr ? qrBlock() : null));
  }
  function photo(p) {
    var box = el('div', 'foto');
    if (!p.imageUrl) return add(box, el('span', 'letra', p.name.charAt(0)));
    var main = el('img');
    main.alt = '';
    main.onload = function () {
      var r = main.naturalWidth / main.naturalHeight / (box.clientWidth / box.clientHeight);
      // cortaria um pedaço que faz falta (arte com texto, por exemplo): mostra a foto inteira
      if (Math.min(r, 1 / r) < 0.9) {
        main.className = 'inteira';
        box.insertBefore(img(p.imageUrl, 'fundo'), main);
      }
    };
    main.src = p.imageUrl;
    return add(box, main);
  }
  function tagsOf(i, price) {
    var out = [];
    var off = price.before ? Math.round(((price.before - price.now) / price.before) * 100) : 0;
    var top = (program.menu.popular || []).slice(0, 3).indexOf(i.p.id) >= 0;
    var badge = (i.p.badge || '').replace(/^\s+|\s+$/g, '');
    if (off >= 1) out.push(['-' + off + '%', '#047857', '#fff']);
    if (top) out.push(['Mais pedido', '#fbbf24', '#18181b']);
    if (badge && !(off >= 1 && /promo/i.test(badge)) && !(top && /mais (vendido|pedido)/i.test(badge))) out.push([badge, '#fff', '#18181b']);
    return out.slice(0, 2);
  }
  function productSlide(i) {
    var b = program.menu.branding;
    var price = priceOf(i);
    var box = el('div', 'texto');
    box.style.backgroundColor = brandColor();
    box.style.color = textColor();
    var m = centered();
    var tags = el('div');
    tagsOf(i, price).forEach(function (t) {
      var e = el('span', 'tag', t[0]);
      e.style.backgroundColor = t[1];
      e.style.color = t[2];
      tags.appendChild(e);
    });
    add(m, add(el('div', 'loja'), b.logoUrl ? img(b.logoUrl) : null, el('span', '', b.displayName)), tags, el('p', 'nome', i.p.name));
    if (program.settings.showPrice && isFinite(price.now)) {
      var pr = add(el('p', 'preco'), price.from ? el('span', 'pre', 'a partir de') : null, el('b', '', brl(price.now)));
      if (i.p.soldByWeight) add(pr, el('span', 'peso', '/ 100 g'));
      if (price.before) add(pr, document.createTextNode(' '), el('s', '', brl(price.before)));
      m.appendChild(pr);
    }
    add(m, qrBlock());
    return add(el('div'), photo(i.p), add(box, m));
  }
  /** Diminui a letra até tudo caber: nome comprido não corta nem empurra o preço para fora. */
  function fit(slide) {
    var box = slide.querySelector('.texto');
    if (!box) return;
    var m = box.querySelector('.meio');
    var name = box.querySelector('.nome');
    var room = box.clientHeight * 0.93;
    function lines() {
      return name.offsetHeight / (parseFloat(getComputedStyle(name).fontSize) * 1.15);
    }
    for (var size = 3.3; size > 1.8 && (m.offsetHeight > room || lines() > 3.2 || name.scrollWidth > name.clientWidth); ) {
      size -= 0.15;
      name.style.fontSize = size + 'em';
    }
    for (var all = 1; all > 0.5 && m.offsetHeight > room; ) {
      all -= 0.05;
      m.style.fontSize = all + 'em';
    }
  }

  var stage = null;
  var current = null;
  var slideTimer = null;
  var slideEl = null;

  function askMedia(id) {
    if (media[id] || asking[id] || PREVIEW) return;
    asking[id] = true;
    device('/kds/tv/media/' + id, function (status, body) {
      asking[id] = false;
      if (status === 200 && body) media[id] = body.image;
    });
  }
  // ------------------------------------------------------------------ vídeo
  // um aparelho de vídeo só, reaproveitado a cada volta: o que já baixou não baixa de novo
  var player = null;
  var playerUrl = '';
  var broken = {};
  var lastTime = -1;
  var still = 0;
  function playVideo(url) {
    if (playerUrl !== url) {
      if (player) {
        player.removeAttribute('src');
        player.load();
      }
      playerUrl = url;
      player = el('video', 'arte');
      player.setAttribute('playsinline', '');
      player.setAttribute('preload', 'auto');
      player.addEventListener('ended', function () {
        if (current && current.video === url) show(true);
      });
      player.addEventListener('error', function () {
        if (playerUrl === url && current && current.video === url) giveUp(url);
      });
      player.src = url;
    }
    return player;
  }
  function rewind() {
    lastTime = -1;
    still = 0;
    try {
      if (player.currentTime > 0) player.currentTime = 0;
    } catch (e) {}
    play();
  }
  // o navegador não deixou tocar com som antes do primeiro toque na tela
  var silenced = false;
  function wantSound() {
    return !PREVIEW && !silenced && program.settings.videoSound !== false;
  }
  function play() {
    var v = player;
    v.muted = !wantSound();
    function quiet() {
      if (v.muted) return;
      silenced = true;
      hint();
      if (v === player && current && current.video) play();
    }
    try {
      var p = v.play();
      if (p && p['catch'])
        p['catch'](function (e) {
          if (e && e.name === 'NotAllowedError') quiet();
        });
      else
        setTimeout(function () {
          if (v.paused && !v.ended && !v.error && current && current.video) quiet();
        }, 1500);
    } catch (e) {}
  }
  /** Não toca ou travou: segue com o resto e tenta o vídeo de novo em 2 minutos. */
  function giveUp(url) {
    broken[url] = new Date().getTime() + 120000;
    playerUrl = '';
    player = null;
    show(true);
  }
  function watchVideo() {
    if (!player || !current || !current.video) return;
    still = player.currentTime === lastTime ? still + 1 : 0;
    lastTime = player.currentTime;
    if (still >= 4) return giveUp(current.video);
    slideTimer = setTimeout(watchVideo, 5000);
  }

  function draw(item) {
    var s = el('div', 'slide');
    s.setAttribute('data-slide', item ? (item.product ? 'produto' : item.video ? 'video' : 'arte') : 'marca');
    if (item && item.product) add(s, productSlide(item.product));
    else if (item && item.video) add(s, playVideo(item.video));
    else if (item && media[item.media]) add(s, img(media[item.media], 'arte'));
    else add(s, brandSlide(!item));
    var old = slideEl;
    slideEl = s;
    stage.appendChild(s);
    fit(s);
    s.offsetWidth; // aplica o estado inicial antes da transição
    s.className = 'slide on';
    if (item && item.video) rewind();
    else if (player) player.pause();
    if (old)
      setTimeout(function () {
        drop(old);
      }, 800);
  }
  /** Mostra o item atual (ou o próximo) com a programação mais nova; só redesenha se algo mudou. */
  function show(next) {
    clearTimeout(slideTimer);
    if (!program) return;
    var list = playlist();
    var at = -1;
    list.forEach(function (i, n) {
      if (i.media) askMedia(i.media);
      if (current && i.key === current.key) at = n;
    });
    var pos = next ? (at + 1) % (list.length || 1) : Math.max(at, 0);
    // a arte ainda está baixando: passa para o próximo e volta nela depois
    for (var k = 0; next && k < list.length && list[pos].media && !media[list[pos].media]; k++) pos = (pos + 1) % list.length;
    var item = list[pos];
    var sign = (item ? item.key + JSON.stringify(item.product ? [item.product.p, program.settings, program.menu.branding] : item.video || !!media[item.media]) : '');
    // o vídeo se ajusta sozinho ao tamanho: não recomeça por causa da faixa de prontos
    if (!item || !item.video) sign += '|' + root.style.width + root.style.height + !!ready.length;
    // um item só fica parado, sem piscar
    var changed = !slideEl || !current || current.sign !== sign;
    current = { key: item ? item.key : '', sign: sign, video: item ? item.video : null };
    if (changed) draw(item);
    if (item && item.video) {
      // vai até o fim; sozinho na programação, repete sem piscar
      player.loop = list.length === 1;
      if (!changed && player.ended) rewind();
      else if (!changed && player.muted === wantSound()) play();
      slideTimer = setTimeout(watchVideo, 5000);
      return;
    }
    slideTimer = setTimeout(
      function () {
        show(true);
      },
      (item ? item.seconds : 10) * 1000
    );
  }

  // ------------------------------------------------------------------ pedidos prontos
  var known = null;
  var bar = null;
  var callEl = null;
  var callTimer = null;
  var calling = [];
  /** Os que já estavam prontos ao abrir a tela entram na faixa, sem chamar de novo. */
  function setReady(list) {
    if (known && JSON.stringify(list) === JSON.stringify(ready)) return;
    var fresh = list.filter(function (o) {
      return known && !known[o.id];
    });
    known = {};
    list.forEach(function (o) {
      known[o.id] = true;
    });
    var had = ready.length > 0;
    ready = list;
    drawBar();
    if (had !== ready.length > 0) show(false);
    if (fresh.length) announce(fresh);
  }
  function drawBar() {
    drop(bar);
    bar = null;
    classes();
    if (!stage || !ready.length) return;
    bar = el('div', 'prontos');
    bar.setAttribute('data-ready', '');
    var list = el('div', 'lista');
    ready.forEach(function (o) {
      list.appendChild(add(el('span', 'um'), el('b', '', '#' + o.number), el('span', '', o.name)));
    });
    add(bar, add(el('div', 'rotulo'), el('span', '', 'Prontos para retirar')), list);
    root.insertBefore(bar, callEl);
  }
  function announce(fresh) {
    calling = fresh.concat(calling).slice(0, 4);
    drop(callEl);
    var one = calling.length === 1;
    callEl = el('div', 'chamada' + (one ? ' so-um' : ''));
    callEl.setAttribute('data-call', '');
    var m = add(centered(), el('h1', '', one ? 'Pedido pronto!' : 'Pedidos prontos!'));
    calling.forEach(function (o) {
      m.appendChild(add(el('div', 'cartao'), el('b', '', '#' + o.number), el('span', '', o.name)));
    });
    add(callEl, add(m, el('p', '', 'Retire no balcão')));
    root.appendChild(callEl);
    ring();
    clearTimeout(callTimer);
    callTimer = setTimeout(function () {
      drop(callEl);
      callEl = null;
      calling = [];
    }, CALL_MS);
  }

  // ------------------------------------------------------------------ som e tela cheia
  var Sound = window.AudioContext || window.webkitAudioContext;
  var sound = null;
  function unlock() {
    try {
      if (!sound && Sound) sound = new Sound();
      if (sound && sound.state === 'suspended' && sound.resume) sound.resume();
    } catch (e) {}
  }
  function ring() {
    unlock();
    if (!sound) return;
    // o vídeo abaixa para o aviso ser ouvido
    if (player) {
      var v = player;
      v.volume = 0.15;
      setTimeout(function () {
        v.volume = 1;
      }, 4000);
    }
    try {
      [880, 1175, 1568].forEach(function (hz, i) {
        var t = sound.currentTime + i * 0.35;
        var o = sound.createOscillator();
        var g = sound.createGain();
        o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(g);
        g.connect(sound.destination);
        o.start(t);
        o.stop(t + 1);
      });
    } catch (e) {}
  }
  var page = document.documentElement;
  var goFull = page.requestFullscreen || page.webkitRequestFullscreen || page.webkitRequestFullScreen;
  var tip = null;
  function isFull() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen);
  }
  /** OK no controle, toque ou tecla: o navegador só libera som e tela cheia depois disso. */
  function gesture() {
    unlock();
    silenced = false;
    closeTip();
    if (player && current && current.video && player.muted === wantSound()) play();
    if (!goFull || isFull()) return;
    try {
      var r = goFull.call(page);
      if (r && r['catch']) r['catch'](function () {});
    } catch (e) {}
  }
  function hint() {
    // aplicativo instalado já abre em tela cheia
    var small = goFull && !isFull() && Math.abs(window.innerHeight - window.screen.height) >= 4;
    if (PREVIEW || tip || !stage || (!small && !silenced)) return;
    tip = el('div', 'dica', 'Clique na tela ou aperte OK no controle para ' + (small ? 'tela cheia e som' : 'ligar o som'));
    root.appendChild(tip);
    tipTimer = setTimeout(closeTip, 30000);
  }
  var tipTimer = null;
  function closeTip() {
    clearTimeout(tipTimer);
    drop(tip);
    tip = null;
  }
  function awake() {
    try {
      if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen')['catch'](function () {});
    } catch (e) {}
  }

  // ------------------------------------------------------------------ conexão
  var token = null;
  var version = null;
  var loadedAt = 0;
  function device(path, done) {
    call('GET', path, { Authorization: 'Device ' + token }, done);
  }
  function message(text) {
    clear(root);
    stage = bar = callEl = slideEl = current = null;
    root.appendChild(el('p', 'aviso', text));
  }
  function setProgram(p) {
    program = p;
    offset = new Date(p.now).getTime() - new Date().getTime();
    if (!stage) {
      clear(root);
      stage = el('div', 'palco');
      root.appendChild(stage);
      drawBar();
      if (!PREVIEW) hint();
    }
    classes();
    show(false);
  }
  function offAir(text) {
    program = null;
    version = null;
    clearTimeout(slideTimer);
    message(text);
    classes();
  }
  /** Deu erro? Desconectada volta ao código; bloqueada sai do ar; sem internet segue passando. */
  function failed(status, body) {
    if (status === 200 && body) return false;
    if (status === 401) {
      store(KEYS.tv, null);
      token = null;
      offAir('Tela desconectada.');
      pair();
    } else if (status === 403) offAir((body && body.message) || 'Recurso não liberado para esta loja');
    else if (!program) message('Sem conexão com a internet. Tentando de novo...');
    return true;
  }
  function poll() {
    if (!token) return;
    device('/kds/tv/state', function (status, s) {
      if (!token) return;
      setTimeout(poll, STATE_MS);
      if (failed(status, s)) return;
      if (s.rotation !== rotation) {
        rotation = s.rotation;
        layout();
        show(false);
      }
      if (program) setReady(s.ready);
      if (version === s.version && new Date().getTime() - loadedAt < MENU_MS) return;
      device('/kds/tv', function (st, p) {
        if (!token || failed(st, p)) return;
        version = s.version;
        loadedAt = new Date().getTime();
        setProgram(p);
        setReady(s.ready);
      });
    });
  }
  function connect(t) {
    token = t;
    known = null;
    ready = [];
    message('Carregando a programação...');
    poll();
  }

  /** Mostra um código e espera a loja aprovar em Painel > Telas. */
  function pair() {
    call('POST', '/kds/pair', {}, function (status, p) {
      if (status !== 201 || !p) {
        message('Sem conexão com a internet. Tentando de novo...');
        setTimeout(pair, 10000);
        return;
      }
      clear(root);
      var code = el('p', 'codigo', p.code.slice(0, 3) + ' ' + p.code.slice(3));
      code.setAttribute('data-code', p.code);
      var m = add(centered(), el('p', 'sub', 'Oxe TV'), el('h1', '', 'Conectar esta tela'), code);
      add(m, el('p', 'passo', '1. No painel da loja, abra Telas.'), el('p', 'passo', '2. Digite este código, dê um nome e escolha Oxe TV (salão).'), el('p', 'passo', '3. Pronto: esta tela atualiza sozinha.'));
      add(m, el('p', 'nota', 'O código vale 10 minutos. Depois aparece outro.'));
      root.appendChild(add(el('div', 'parear'), m));
      (function wait() {
        setTimeout(function () {
          call('GET', '/kds/pair/' + p.id, { 'X-Poll-Token': p.pollToken }, function (st, r) {
            if (st === 200 && r && r.status === 'approved' && r.token) return approved(r.token, r.kind);
            if (st === 404 || (st === 200 && r && r.status !== 'pending')) return pair();
            wait();
          });
        }, 3000);
      })();
    });
  }
  function approved(t, kind) {
    if (kind === 'tv') {
      store(KEYS.tv, t);
      return connect(t);
    }
    // a loja escolheu outro tipo para esta tela
    store(KEYS[kind === 'totem' ? 'totem' : 'kitchen'], t);
    location.replace(kind === 'totem' ? '/totem' : '/monitor');
  }

  // ------------------------------------------------------------------ começo
  layout();
  window.addEventListener('resize', function () {
    layout();
    show(false);
  });
  if (PREVIEW) {
    window.addEventListener('message', function (e) {
      if (e.origin !== location.origin || !e.data || !e.data.oxeTv) return;
      media = e.data.images || {};
      setProgram(e.data.oxeTv);
    });
    window.parent.postMessage('oxe-tv-pronta', location.origin);
    return;
  }
  document.addEventListener('click', gesture);
  document.addEventListener('keydown', function (e) {
    // Esc sai da tela cheia; F11 já é a tela cheia do navegador
    if (e.keyCode !== 27 && e.keyCode !== 122) gesture();
  });
  // mexeu o mouse: lembra como abrir em tela cheia
  document.addEventListener('mousemove', hint);
  document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
  });
  document.addEventListener('visibilitychange', awake);
  awake();
  var saved = store(KEYS.tv);
  if (saved) connect(saved);
  else pair();
})();
