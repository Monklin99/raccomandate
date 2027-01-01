// Fa funzionare l'app senza rete e con poco campo: i file dell'app rispondono sempre dalla copia, che si aggiorna dopo ogni apertura.
// Una versione nuova si vede quindi alla seconda apertura.
const COPIA = 'raccomandate-1';
const FILE = ['./', 'index.html', 'app.js', 'logica.js', 'immagine.js', 'lettura.js', 'mappa.js', 'strade.js', 'manifest.webmanifest', 'icona.svg', 'icona-192.png', 'icona-512.png', 'icona-piena-512.png'];
// Tutti i file o nessuno: con la rete che va e viene non si mescolano due versioni.
const aggiorna = async () => {
  // GitHub tiene le copie per 10 minuti e ogni file scade per conto suo: "?v=" le salta, o arriverebbero file nuovi e vecchi insieme.
  const v = Date.now(), r = await Promise.all(FILE.map((f) => fetch(new Request(`${f}?v=${v}`, { cache: 'no-cache' }))));
  if (!r.every((x) => x.ok)) throw new Error('aggiornamento incompleto');
  const c = await caches.open(COPIA);
  await Promise.all(r.map((x, i) => c.put(FILE[i], x)));
};
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(aggiorna()); });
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
  else if (u.origin === location.origin && !u.pathname.includes('/dati/')) {
    e.respondWith(caches.match(u.origin + u.pathname).then((r) => r || scarica(e.request)));
    // Dopo 3 secondi: la pagina ha già preso tutti i suoi file dalla copia.
    if (e.request.mode === 'navigate') e.waitUntil(new Promise((ok) => setTimeout(ok, 3000)).then(aggiorna).catch(() => {}));
  }
});
