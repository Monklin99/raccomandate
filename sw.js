// Fa funzionare l'app senza rete: file dell'app dalla rete se c'è, altrimenti dalla copia; libreria di lettura sempre dalla copia.
const COPIA = 'raccomandate-1';
const FILE = ['./', 'index.html', 'app.js', 'logica.js', 'immagine.js', 'lettura.js', 'mappa.js', 'manifest.webmanifest', 'icona.svg', 'icona-192.png', 'icona-512.png', 'icona-piena-512.png'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(COPIA).then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((k) => Promise.all(k.filter((x) => x.startsWith('raccomandate-') && x !== COPIA).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
const scarica = async (req) => {
  const r = await fetch(req);
  // Un indirizzo con "?..." è una prova: salvarlo farebbe rispondere una versione vecchia quando manca la rete.
  if ((r.ok || r.type === 'opaque') && !new URL(req.url).search) (await caches.open(COPIA)).put(req, r.clone());
  return r;
};
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'cdn.jsdelivr.net') e.respondWith(caches.match(e.request).then((r) => r || scarica(e.request)));
  else if (u.origin === location.origin && !u.pathname.includes('/dati/')) e.respondWith(scarica(e.request).catch(() => caches.match(u.origin + u.pathname)));
});
