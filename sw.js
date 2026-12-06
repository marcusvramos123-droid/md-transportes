// Service worker do app MD Transportes: abre rápido e funciona mesmo com internet fraca.
// Ao publicar uma nova versão do app, aumente o número da VERSAO para atualizar nos celulares.
const VERSAO = 'md-app-v21';
const ARQUIVOS = ['app.html', 'firebase-config.js', 'analytics.js', 'atualizar.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/logo-compass.svg', 'icons/logo-md.png',
  'gestao.html', 'equipe.html', 'manifest-gestao.webmanifest', 'icons/gestao-192.png', 'icons/gestao-apple-touch.png', 'manifest-equipe.webmanifest', 'icons/equipe-192.png', 'icons/equipe-apple-touch.png', 'vendor/tailwind-3.4.17.js', 'vendor/lucide-0.460.0.min.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Banco de dados e login: sempre online (o próprio Firebase cuida disso)
  if (url.pathname.endsWith('versao.json') || url.pathname.startsWith('/api/')) return;
  if (/firestore\.googleapis\.com|googleapis\.com\/(identitytoolkit|securetoken)|googletagmanager|google-analytics/.test(url.href)) return;

  // Páginas: tenta a versão mais nova; sem internet, usa a guardada
  if (req.mode === 'navigate' || url.pathname.endsWith('firebase-config.js')) {
    e.respondWith(fetch(req).then(r => { if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then(c => c.put(req, copia)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' && /app\.html|\/$/.test(url.pathname) ? caches.match('app.html') : r))));
    return;
  }
  // Demais arquivos (estilos, ícones, fontes, bibliotecas): usa o guardado e atualiza em segundo plano
  e.respondWith(caches.match(req).then(guardado => {
    const rede = fetch(req).then(r => {
      if (r && r.ok) { const copia = r.clone(); caches.open(VERSAO).then(c => c.put(req, copia)); }
      return r;
    }).catch(() => guardado);
    return guardado || rede;
  }));
});

// Toque na notificação de "novo pedido" (app MD Gestão): abre o pedido
// Alerta de novo pedido que chega com o app fechado (Web Push enviado pela Netlify)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'Novo pedido na MD', {
    body: d.corpo || 'Toque para abrir o MD Gestão', tag: d.tag || 'md-pedido', renotify: true,
    icon: 'icons/gestao-192.png', badge: 'icons/gestao-192.png', vibrate: [200, 100, 200], data: { url: d.url || 'gestao.html#pedidos' }
  }).then(() => self.navigator?.setAppBadge?.().catch(() => {})));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || 'gestao.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
    const aberto = lista.find(c => c.url.includes('gestao.html'));
    if (aberto) { aberto.navigate(url); return aberto.focus(); }
    return self.clients.openWindow(url);
  }));
});
