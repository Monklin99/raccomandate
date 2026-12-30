// Mappa del percorso: Leaflet, con il disegno di OpenStreetMap. Riceve solo punti e numeri, mai nomi o codici.
const BASE = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.';
const carica = (tag, dati) => new Promise((ok, no) => {
  const e = Object.assign(document.createElement(tag), { crossOrigin: 'anonymous', onload: ok, ...dati });
  e.onerror = () => { e.remove(); no(new Error('rete')); };
  document.head.append(e);
});
let pronta, mappa, strato, inquadrato = '';
const casella = Object.assign(document.createElement('div'), { className: 'mappa' });
casella.setAttribute('role', 'region'); casella.setAttribute('aria-label', 'Mappa del percorso');

// dove: elemento che la ospita. punti: [{ n, lat, lon, id, descrizione }]. partenza: { lat, lon } o null.
export async function disegna(dove, punti, partenza, { linea, apri, tocca }) {
  pronta ??= Promise.all([
    carica('link', { rel: 'stylesheet', href: BASE + 'css', integrity: 'sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H' }),
    carica('script', { src: BASE + 'js', integrity: 'sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH' }),
  ]).catch((e) => { pronta = null; throw e; });
  await pronta;
  if (!dove.isConnected) return; // intanto è cambiata schermata
  if (casella.parentElement !== dove) dove.replaceChildren(casella);
  const L = window.L;
  if (!mappa) {
    mappa = L.map(casella, { zoomSnap: 0.5 });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mappa);
    strato = L.layerGroup().addTo(mappa);
  }
  mappa.off('click').on('click', (e) => tocca({ lat: e.latlng.lat, lon: e.latlng.lng }));
  strato.clearLayers();
  const xy = (p) => [p.lat, p.lon], tutti = [...(partenza ? [partenza] : []), ...punti];
  if (linea) L.polyline(tutti.map(xy), { color: '#2563eb', weight: 4, opacity: 0.75 }).addTo(strato);
  if (partenza) L.marker(xy(partenza), { icon: L.divIcon({ className: 'punta via', html: 'P', iconSize: [30, 30] }), title: 'Partenza', alt: 'Partenza', zIndexOffset: 1000 }).addTo(strato);
  const vicini = new Map(); // più buste allo stesso indirizzo: un segno solo
  for (const p of punti) { const k = xy(p).join(); if (vicini.has(k)) vicini.get(k).push(p); else vicini.set(k, [p]); }
  for (const l of vicini.values()) {
    const segno = l[0].n ? l[0].n + (l.length > 1 ? '+' : '') : '•', testo = l.map((p) => `${p.n ? `Tappa ${p.n}: ` : ''}${p.descrizione}`).join('\n');
    L.marker(xy(l[0]), { icon: L.divIcon({ className: 'punta', html: segno, iconSize: [30, 30] }), title: testo, alt: testo }).on('click', () => apri(l[0].id)).addTo(strato);
  }
  mappa.invalidateSize();
  // Sposta l'inquadratura solo se cambiano i punti, non a ogni ritorno sulla schermata.
  const ora = tutti.map(xy).map(String).sort().join(';');
  if (ora !== inquadrato && tutti.length) { mappa.fitBounds(tutti.map(xy), { padding: [28, 28], maxZoom: 16 }); inquadrato = ora; }
}
