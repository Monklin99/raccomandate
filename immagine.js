// Prepara la foto di una busta per la lettura: toglie ombre e riflessi, raddrizza, porta il testo alla misura giusta.
const tela = (l, a) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(l)), height: Math.max(1, Math.round(a)) });

function grigi(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, g = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2];
  return g;
}
// Somme cumulate: la media di un quadrato qualsiasi costa quattro letture.
function medie(g, l, a, r) {
  const s = new Float64Array((l + 1) * (a + 1)), m = new Float32Array(l * a);
  for (let y = 0; y < a; y++) for (let x = 0, riga = 0; x < l; x++) { riga += g[y * l + x]; s[(y + 1) * (l + 1) + x + 1] = s[y * (l + 1) + x + 1] + riga; }
  for (let y = 0; y < a; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(a, y + r + 1);
    for (let x = 0; x < l; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(l, x + r + 1);
      m[y * l + x] = (s[y1 * (l + 1) + x1] - s[y0 * (l + 1) + x1] - s[y1 * (l + 1) + x0] + s[y0 * (l + 1) + x0]) / ((y1 - y0) * (x1 - x0));
    }
  }
  return m;
}
// L'angolo giusto è quello in cui le righe di testo si separano meglio.
export function inclinazione(c) { // gradi
  const k = Math.min(1, 700 / c.width), p = tela(c.width * k, c.height * k);
  p.getContext('2d').drawImage(c, 0, 0, p.width, p.height);
  const l = p.width, a = p.height, g = grigi(p), m = medie(g, l, a, 12), punti = [];
  for (let y = 0; y < a; y++) for (let x = 0; x < l; x++) if (g[y * l + x] < m[y * l + x] - 14) punti.push(x, y);
  if (punti.length < 400) return 0;
  const voto = (gradi) => {
    const t = Math.tan(gradi * Math.PI / 180), h = new Float64Array(a + l), base = l / 2;
    for (let i = 0; i < punti.length; i += 2) { const r = Math.round(punti[i + 1] - punti[i] * t + base); if (r >= 0 && r < h.length) h[r]++; }
    let v = 0; for (let i = 1; i < h.length; i++) v += (h[i] - h[i - 1]) ** 2;
    return v;
  };
  let meglio = 0, massimo = voto(0) * 1.02;
  for (let d = -24; d <= 24; d++) { const v = voto(d); if (v > massimo) { massimo = v; meglio = d; } }
  for (let d = meglio - 0.75; d < meglio + 1; d += 0.25) { const v = voto(d); if (v > massimo) { massimo = v; meglio = d; } }
  return meglio;
}
// Nelle foto in verticale l'indirizzo sta verso il centro: logo e sfondo falserebbero l'angolo.
function centro(s) {
  if (s.height < s.width) return s;
  const c = tela(s.width, s.height * 0.4); c.getContext('2d').drawImage(s, 0, -s.height * 0.38); return c;
}
// Codici a barre, cornici e firme fanno perdere il filo alla lettura: via le macchie molto più alte del testo e le righe lunghe.
function togliBarre(x, l, a) {
  const visto = new Uint8Array(l * a), pila = new Int32Array(l * a), macchie = [];
  for (let s = 0; s < x.length; s++) {
    if (visto[s] || x[s] > 120) continue;
    let n = 1, i = 0, x0 = l, x1 = 0, y0 = a, y1 = 0; pila[0] = s; visto[s] = 1;
    const inizio = [];
    while (i < n) {
      const p = pila[i++], px = p % l, py = (p - px) / l;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); inizio.push(p);
      for (const [q, ok] of [[p - 1, px > 0], [p + 1, px < l - 1], [p - l, py > 0], [p + l, py < a - 1]]) if (ok && !visto[q] && x[q] <= 120) { visto[q] = 1; pila[n++] = q; }
    }
    if (n > 12) macchie.push({ alta: y1 - y0 + 1, larga: x1 - x0 + 1, punti: inizio });
  }
  const alte = macchie.map((m) => m.alta).filter((h) => h > 9).sort((p, q) => p - q);
  const limite = Math.max(l / 34, 2.4 * (alte[alte.length >> 1] || 0)); // se la foto è molto da vicino il testo è grande: non toglierlo
  for (const m of macchie) if (m.alta > limite || m.larga > l / 5) for (const p of m.punti) for (const q of [p, p - 1, p + 1, p - 2, p + 2, p - l, p + l]) if (q >= 0 && q < x.length) x[q] = 255;
}
// modo "grigio": conserva le sfumature. modo "netto": bianco e nero, aiuta con stampa sbiadita e fondi colorati.
// riquadro [x, y, larghezza, altezza], in frazioni della foto già raddrizzata: legge solo quella parte, ingrandita.
export function prepara(sorgente, { modo = 'grigio', larghezza = 1900, bianco = 0.87, gradi = inclinazione(centro(sorgente)), riquadro = [0, 0, 1, 1] } = {}) {
  const [rx, ry, rl, ra] = riquadro, k = Math.min(1.6, larghezza / (sorgente.width * rl)), L = sorgente.width * k, A = sorgente.height * k;
  const c = tela(L * rl, A * ra), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#bbb'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.translate(L / 2 - L * rx, A / 2 - A * ry); g.rotate(-gradi * Math.PI / 180); g.drawImage(sorgente, -L / 2, -A / 2, L, A); g.resetTransform();
  c.gradi = gradi;
  const l = c.width, a = c.height, v = grigi(c), fondo = medie(v, l, a, Math.round(l / 45)), im = g.createImageData(l, a), x = new Uint8ClampedArray(v.length);
  for (let i = 0; i < v.length; i++) {
    const r = v[i] / Math.max(20, fondo[i]);
    x[i] = modo === 'netto' ? (r < 0.86 ? 0 : 255) : (r - 0.4) * 255 / (bianco - 0.4);
  }
  togliBarre(x, l, a);
  for (let i = 0; i < x.length; i++) {
    im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = x[i]; im.data[4 * i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}
