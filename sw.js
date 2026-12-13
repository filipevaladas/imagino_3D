// Service worker: guarda a app em cache para abrir rápido e funcionar sem rede.
// Os dados não passam por aqui: vivem no Supabase, com cópia local no dispositivo.
const VERSAO = 'gestor-v2';
const BASE = ['./', './index.html', './manifest.webmanifest', './vendor/supabase.js', './app/sb.js', './app/extra.js',
  './img/logo-palavra.png', './img/logo-emblema.png', './img/logo-linha.png', './icons/icon-192.png', './icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO && k !== VERSAO + '-media').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET') return;
  const proprio = u.origin === location.origin;
  const fontes = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  const imagem = /\/storage\/v1\/object\/public\//.test(u.pathname);
  if (!proprio && !fontes && !imagem) return;           // pedidos à base de dados vão sempre à rede
  if (proprio) {
    // rede primeiro (recebes sempre a versão mais recente), cache quando estás sem rede
    e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSAO).then(x => x.put(req, c)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
  } else {
    // fontes e imagens dos produtos: cache primeiro
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(VERSAO + '-media').then(x => x.put(req, c)); } return r; })));
  }
});
