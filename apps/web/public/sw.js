/*
 * Service worker do site (painel e cardápio).
 * Não guarda pedidos nem dados em cache (o painel precisa estar sempre atualizado):
 * só mostra uma página amigável quando a internet cai, em vez da tela de erro do navegador,
 * e recebe os avisos no celular (cliente, entregador e equipe da loja).
 */
const OFFLINE = '/offline.html';
const CACHE = 'painel-offline-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, '/app-icons/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Aviso do pedido no celular do cliente ("Seu pedido saiu para entrega")
// chamada da loja no app do entregador (call: fica na tela até tocar, vibra)
// e pedido novo para a equipe (order: vibra; sem som se o painel está à vista, que já toca o dele)
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const show = (silent) =>
    self.registration.showNotification(data.title || 'Seu pedido', {
      body: data.body || '',
      icon: data.icon || undefined,
      tag: data.tag || undefined,
      renotify: !!data.tag,
      requireInteraction: !!data.call,
      vibrate: (data.call || data.order) && !silent ? [400, 200, 400, 200, 400] : undefined,
      silent: silent || undefined,
      data: { url: data.url || '/' },
    });
  event.waitUntil(
    data.order
      ? self.clients
          .matchAll({ type: 'window', includeUncontrolled: true })
          .then((list) => show(list.some((c) => c.visibilityState === 'visible' && new URL(c.url).pathname.startsWith('/painel'))))
      : show(false),
  );
});

// Tocou no aviso: abre (ou traz para frente) o acompanhamento do pedido
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.split('?')[0] === url.split('?')[0]);
      if (open) return open.focus();
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener('fetch', (event) => {
  // só navegação de página; API, imagens e scripts vão direto para a rede
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
