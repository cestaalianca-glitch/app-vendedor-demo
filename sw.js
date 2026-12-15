// Guarda o app no celular. Os arquivos saem do celular na hora (nada espera a rede); a versão nova é baixada por trás, inteira ou nada, e só vale
// na próxima abertura: uma versão nunca mistura arquivo novo com arquivo velho. O servidor troca 24b2b2b7 por um carimbo dos arquivos, então
// qualquer mudança no app vira versão nova sozinha. As chamadas /api e a tela do escritório nunca ficam guardadas.
const NOME = 'demo-24b2b2b7';
const ARQUIVOS = ['./', 'index.html', 'demo.js', 'v4.js', 'v4.css', 'parcelas.js', 'fila.js', 'alianca.css', 'icones/icone-192.png', 'icones/icone-512.png', 'fontes/ibm-plex-sans-400.woff2', 'fontes/ibm-plex-sans-600.woff2', 'fontes/ibm-plex-mono-400.woff2', 'manifest.webmanifest'];
// Tudo ou nada: addAll não guarda nada se um arquivo falhar. Sem skipWaiting: a versão nova espera o app fechar e entra na abertura seguinte.
self.addEventListener('install', (e) => { e.waitUntil(caches.open(NOME).then((c) => c.addAll(ARQUIVOS.map((a) => new Request(a, { cache: 'reload' }))))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== NOME && k.startsWith('demo-')).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/') || u.pathname.startsWith('/escritorio') || u.pathname === '/sw.js') return;
  e.respondWith(caches.open(NOME).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request).catch(() => caches.open(NOME).then((c) => c.match('index.html')))));
});
