// Service worker do app MD Transportes: abre rápido e funciona mesmo com internet fraca.
// Ao publicar uma nova versão do app, aumente o número da VERSAO para atualizar nos celulares.
const VERSAO = 'md-app-dev-v44';
const ARQUIVOS = [
  'app.html', 'gestao.html', 'equipe.html', 'firebase-config.js', 'analytics.js', 'atualizar.js', 'operacao.js',
  'manifest.webmanifest', 'manifest-gestao.webmanifest', 'manifest-equipe.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/logo-compass.svg',
  'icons/logo-md.png', 'icons/gestao-192.png', 'icons/gestao-apple-touch.png',
  'icons/equipe-192.png', 'icons/equipe-apple-touch.png', 'vendor/lucide-0.460.0.min.js', 'vendor/html5-qrcode-2.3.8.min.js',
  'styles/tailwind.css', 'styles/design.css', 'styles/app.css', 'styles/gestao.css', 'styles/equipe.css',
  'pages/app-redirect.js', 'pages/app.js', 'pages/gestao.js', 'pages/equipe.js',
  'components/icons.js', 'components/login.js', 'components/ordens.js', 'components/automacao.js', 'components/bloqueio.js', 'components/rolagem.js',
  'services/acompanhamento.js', 'services/ordens.js', 'services/fila-entregas.js', 'services/catalogo.js', 'services/catalogo-app.js', 'services/configuracao.js', 'services/cotacoes.js',
  'services/equipe.js', 'services/firebase.js', 'services/notificacoes.js', 'services/publico.js',
  'utils/orcamento.js', 'utils/tarifario-md.js', 'utils/papeis.js', 'utils/dom.js', 'utils/format.js', 'utils/nota.js', 'utils/storage.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('md-app-dev-') && k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/simular/')) return;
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
  let d;
  try { d = e.data?.json(); } catch { return; }
  if (typeof d?.tag !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(d.tag) ||
      typeof d.titulo !== 'string' || d.titulo.length > 64 ||
      typeof d.corpo !== 'string' || d.corpo.length > 100) return;
  // MD Equipe: tarefa nova / ordem para conferir (abre as tarefas). Demais: Gestão (abre o pedido).
  const equipe = d.app === 'equipe';
  e.waitUntil(self.registration.showNotification(d.titulo, {
    body: d.corpo, tag: (equipe ? 'equipe-' : '') + d.tag, renotify: equipe,
    icon: equipe ? 'icons/equipe-192.png' : 'icons/gestao-192.png', badge: equipe ? 'icons/equipe-192.png' : 'icons/gestao-192.png',
    vibrate: [200, 100, 200],
    data: { url: equipe ? 'equipe.html#tarefas' : `gestao.html#p-${d.tag}` }
  }).then(() => self.navigator?.setAppBadge?.().catch(() => {})));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const route = e.notification.data?.url;
  const equipe = route === 'equipe.html#tarefas';
  const dest = equipe || (typeof route === 'string' && /^gestao\.html#p-[A-Za-z0-9]{20}$/.test(route)) ? route : 'gestao.html';
  const url = new URL(dest, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
    const aberto = lista.find(c => c.url.includes(equipe ? 'equipe.html' : 'gestao.html'));
    if (aberto) { aberto.navigate(url); return aberto.focus(); }
    return self.clients.openWindow(url);
  }));
});
