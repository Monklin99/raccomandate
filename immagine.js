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
// Il più chiaro (o il più scuro) in un quadrato, prima per righe e poi per colonne.
function estremo(g, l, a, r, chiaro) {
  const passa = (da, n, m, pn, pm) => {
    const o = new Float32Array(da.length), q = new Int32Array(n);
    for (let j = 0; j < m; j++) {
      let h = 0, c = 0; const b = j * pm;
      for (let i = 0; i < n + r; i++) {
        if (i < n) { const v = da[b + i * pn]; while (c > h && (chiaro ? da[b + q[c - 1] * pn] <= v : da[b + q[c - 1] * pn] >= v)) c--; q[c++] = i; }
        const k = i - r; if (k >= 0) { while (q[h] < k - r) h++; o[b + k * pn] = da[b + q[h] * pn]; }
      }
    }
    return o;
  };
  return passa(passa(g, l, a, 1, l), a, l, l, 1);
}
// Contrasto su misura per ogni foto: il bianco è la carta, il nero è l'inchiostro più scuro, anche se è grigio chiaro.
// Dà quanto è chiaro ogni punto (1 = carta) e i suoi limiti di nero e bianco. La grana si misura zona per zona: al buio la carta non deve diventare puntini.
// Luce e grana cambiano piano: si calcolano su una copia tre volte più piccola, o sul telefono ci vuole troppo.
function contrasto(v, l, a) {
  const L = Math.ceil(l / 3), A = Math.ceil(a / 3), z = Math.round(L / 20), r = Math.max(1, Math.round(L / 70)), qui = (x, y) => (y / 3 | 0) * L + (x / 3 | 0);
  const zone = () => new Float32Array(L * A), R = new Float32Array(v.length), piccola = zone(), quanti = zone();
  for (let y = 0, i = 0; y < a; y++) for (let x = 0; x < l; x++, i++) { const q = qui(x, y); piccola[q] += v[i]; quanti[q]++; }
  for (let q = 0; q < piccola.length; q++) piccola[q] /= quanti[q];
  // Cancella le lettere e tiene i bordi delle ombre: resta solo la luce che c'è sulla carta.
  const luce = medie(estremo(estremo(piccola, L, A, r, true), L, A, r, false), L, A, 1);
  const scala = new Uint32Array(512), conta = (parte) => { let n = 0, k = 0; while (k < 511 && (n += scala[k]) < R.length * parte) k++; return (k + 0.5) / 256; };
  for (let y = 0, i = 0; y < a; y++) for (let x = 0; x < l; x++, i++) { R[i] = v[i] / Math.max(8, luce[qui(x, y)]); scala[Math.min(511, R[i] * 256 | 0)]++; }
  const meta = conta(0.5), chiari = zone(), somma = zone(), sopra = zone(); scala.fill(0); // metà dei punti sta sotto questo valore: è la carta
  for (let y = 0, i = 0; y < a; y++) for (let x = 0; x < l; x++, i++) if ((R[i] /= meta) > 0.8) { const q = qui(x, y); chiari[q]++; somma[q] += R[i]; }
  const quanta = medie(chiari, L, A, z), carta = medie(somma, L, A, z);
  for (let q = 0; q < carta.length; q++) carta[q] = quanta[q] > 0.45 ? carta[q] / quanta[q] : 1;
  for (let y = 0, i = 0; y < a; y++) for (let x = 0; x < l; x++, i++) { const q = qui(x, y); R[i] /= carta[q]; if (R[i] > 1) sopra[q] += 2 * (R[i] - 1) ** 2 / quanti[q]; } // sopra il bianco c'è solo grana, mai inchiostro
  const grana = medie(sopra, L, A, z).map(Math.sqrt), sporca = grana.some((g) => g > 0.02), uno = sporca && medie(R, l, a, 1), due = sporca && medie(uno, l, a, 1);
  for (let y = 0, i = 0; y < a; y++) for (let x = 0; x < l; x++, i++) {
    if (sporca) { const g = grana[qui(x, y)]; if (g > 0.04) R[i] = due[i]; else if (g > 0.02) R[i] = uno[i]; }
    scala[Math.min(511, R[i] * 256 | 0)]++;
  }
  const nero = Math.min(0.85, Math.max(0.3, conta(0.01))); // l'1% più scuro è inchiostro
  // Il bianco sta sempre un po' sotto la carta, di più dove resta grana dopo averla levigata.
  const bianco = grana.map((g) => Math.max(nero + 0.05, 1 - Math.max((1 - nero) / 4, 2 * g * (g > 0.04 ? 0.35 : g > 0.02 ? 0.5 : 1))));
  return { R, nero, bianco: (i) => bianco[qui(i % l, i / l)] };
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
// Quanto sono netti i bordi al centro della foto: una foto mossa ne ha pochi.
export function nitidezza(img) {
  const l = Math.min(900, img.width), a = Math.min(500, img.height), c = tela(l, a);
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, (l - img.width) / 2, (a - img.height) / 2);
  const g = grigi(c); let n = 0;
  for (let i = l; i < g.length; i++) n += (g[i] - g[i - 1]) ** 2 + (g[i] - g[i - l]) ** 2;
  return n;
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
export function prepara(sorgente, { modo = 'grigio', larghezza = 1900, gradi = inclinazione(centro(sorgente)), riquadro = [0, 0, 1, 1] } = {}) {
  const [rx, ry, rl, ra] = riquadro, k = Math.min(1.6, larghezza / (sorgente.width * rl)), L = sorgente.width * k, A = sorgente.height * k;
  const c = tela(L * rl, A * ra), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#bbb'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.translate(L / 2 - L * rx, A / 2 - A * ry); g.rotate(-gradi * Math.PI / 180); g.drawImage(sorgente, -L / 2, -A / 2, L, A); g.resetTransform();
  c.gradi = gradi;
  const l = c.width, a = c.height, v = grigi(c), { R, nero, bianco } = contrasto(v, l, a), im = g.createImageData(l, a), x = new Uint8ClampedArray(v.length);
  for (let i = 0; i < v.length; i++) {
    const q = (R[i] - nero) / (bianco(i) - nero);
    x[i] = modo === 'netto' ? (q < 0.6 ? 0 : 255) : Math.max(0, q) ** 2.2 * 255; // mezzi toni verso il nero: tratti sottili più pieni
  }
  togliBarre(x, l, a);
  for (let i = 0; i < x.length; i++) {
    im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = x[i]; im.data[4 * i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}
