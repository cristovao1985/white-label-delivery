/*
 * Service worker do app do painel.
 * Não guarda pedidos nem dados em cache (o painel precisa estar sempre atualizado):
 * só mostra uma página amigável quando a internet cai, em vez da tela de erro do navegador.
 */
const OFFLINE = '/offline.html';
const CACHE = 'painel-offline-v1';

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

self.addEventListener('fetch', (event) => {
  // só navegação de página; API, imagens e scripts vão direto para a rede
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
