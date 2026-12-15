// Guarda o app inteiro no celular: abre sem internet e sem depender de servidor ligado.
// Mudou qualquer arquivo? Trocar a VERSAO; o celular pega a nova e usa na próxima vez que abrir.
const VERSAO = 'demo-1', ARQUIVOS = ['./', 'alianca.css', 'manifest.webmanifest', 'icones/icone-192.png', 'icones/icone-512.png', 'fontes/ibm-plex-mono-400.woff2', 'fontes/ibm-plex-sans-400.woff2', 'fontes/ibm-plex-sans-600.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(x => x.startsWith('demo-') && x !== VERSAO).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSAO).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
