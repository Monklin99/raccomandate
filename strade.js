// Tempi e distanze sulle strade vere, calcolati sul telefono. Le strade arrivano da strumenti/strade.mjs.
import { metri } from './logica.js';

const U = 1e5; // un'unità = circa un metro
const LONTANA = 500; // metri: oltre, la tappa non si aggancia a nessuna strada
const KMH_ARIA = 25; // senza strada: linea d'aria a questa velocità

// Formato: numeri interi a lunghezza variabile, coordinate come differenza dal punto prima. Il file è poi compresso con gzip.
export function scrivi({ nodi, tratti }) {
  const o = [], n = (x) => { while (x > 127) { o.push((x % 128) | 128); x = Math.floor(x / 128); } o.push(x); }, z = (x) => n(x < 0 ? -2 * x - 1 : 2 * x);
  const q = (p) => [Math.round(p.lat * U), Math.round(p.lon * U)];
  n(1); n(nodi.length); n(tratti.length); n(tratti.reduce((s, t) => s + t.forma.length, 0));
  let y = 0, x = 0, da = 0;
  const punto = (p) => { const [a, b] = q(p); z(a - y); z(b - x); y = a; x = b; };
  nodi.forEach(punto);
  for (const t of tratti) {
    n(t.a - da); da = t.a; z(t.b - t.a); n(t.kmh * 2 + (t.unico ? 1 : 0)); n(Math.max(1, Math.round(t.m))); n(t.forma.length);
    [y, x] = q(nodi[t.a]); t.forma.forEach(punto);
  }
  return Uint8Array.from(o);
}

export async function apri(file) { // file: il contenuto di dati/strade-*.bin
  const b = new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  let i = 0;
  const n = () => { let x = 0, k = 1, c; do { c = b[i++]; x += (c & 127) * k; k *= 128; } while (c > 127); return x; }, z = () => { const x = n(); return x % 2 ? -(x + 1) / 2 : x / 2; };
  if (n() !== 1) throw new Error('strade: formato sconosciuto');
  const N = n(), T = n(), F = n();
  const r = { N, T, lat: new Int32Array(N), lon: new Int32Array(N), a: new Int32Array(T), b: new Int32Array(T), unico: new Uint8Array(T), sec: new Float32Array(T), m: new Float32Array(T), inizio: new Int32Array(T + 1), fy: new Int32Array(F + 2 * T), fx: new Int32Array(F + 2 * T) };
  let y = 0, x = 0, da = 0, f = 0;
  for (let k = 0; k < N; k++) { r.lat[k] = y += z(); r.lon[k] = x += z(); }
  const grado = new Int32Array(N + 1);
  for (let k = 0; k < T; k++) {
    r.a[k] = da += n(); r.b[k] = da + z();
    const v = n(); r.unico[k] = v % 2; r.m[k] = n(); r.sec[k] = r.m[k] / ((v >> 1) / 3.6);
    grado[r.a[k]]++; if (!r.unico[k]) grado[r.b[k]]++;
    r.inizio[k] = f; r.fy[f] = y = r.lat[da]; r.fx[f++] = x = r.lon[da];
    for (let c = n(); c > 0; c--) { r.fy[f] = y += z(); r.fx[f++] = x += z(); }
    r.fy[f] = r.lat[r.b[k]]; r.fx[f++] = r.lon[r.b[k]];
  }
  r.inizio[T] = f;
  if (i !== b.length || !(f === F + 2 * T)) throw new Error('strade: file rovinato');
  // archi in uscita da ogni incrocio: da[k]..da[k+1]
  r.da = new Int32Array(N + 1);
  for (let k = 0; k < N; k++) r.da[k + 1] = r.da[k] + grado[k];
  const dove = r.da.slice(); r.verso = new Int32Array(r.da[N]); r.arco = new Int32Array(r.da[N]);
  for (let k = 0; k < T; k++) {
    r.verso[dove[r.a[k]]] = r.b[k]; r.arco[dove[r.a[k]]++] = k;
    if (!r.unico[k]) { r.verso[dove[r.b[k]]] = r.a[k]; r.arco[dove[r.b[k]]++] = k; }
  }
  return r;
}

// Il tratto di strada più vicino e a che punto del tratto si cade (f: 0 = inizio, 1 = fine).
function aggancia(r, p) {
  const y = p.lat * U, x = p.lon * U, ky = 111195 / U, kx = ky * Math.cos(p.lat * Math.PI / 180), ry = LONTANA / ky, rx = LONTANA / kx;
  let meglio = LONTANA * LONTANA, t = -1, s = 0, g = 0;
  for (let k = 0; k < r.T; k++) {
    for (let i = r.inizio[k]; i < r.inizio[k + 1] - 1; i++) {
      const ay = r.fy[i] - y, by = r.fy[i + 1] - y, ax = r.fx[i] - x, bx = r.fx[i + 1] - x;
      if ((ay > ry && by > ry) || (ay < -ry && by < -ry) || (ax > rx && bx > rx) || (ax < -rx && bx < -rx)) continue;
      const dx = (bx - ax) * kx, dy = (by - ay) * ky, q = dx * dx + dy * dy, h = q ? Math.max(0, Math.min(1, -(ax * kx * dx + ay * ky * dy) / q)) : 0;
      const d = (ax * kx + h * dx) ** 2 + (ay * ky + h * dy) ** 2;
      if (d < meglio) { meglio = d; t = k; s = i; g = h; }
    }
  }
  if (t < 0) return null;
  let prima = 0, tot = 0;
  for (let i = r.inizio[t]; i < r.inizio[t + 1] - 1; i++) {
    const l = Math.hypot((r.fx[i + 1] - r.fx[i]) * kx, (r.fy[i + 1] - r.fy[i]) * ky);
    if (i < s) prima += l; else if (i === s) prima += l * g;
    tot += l;
  }
  return { t, f: tot ? prima / tot : 0 };
}

// Tutti i tempi tra i punti dati: Dijkstra da ognuno, fermo appena ha raggiunto gli altri.
// Restituisce secondi(a, b) e km(a, b): a e b devono essere gli stessi oggetti passati qui.
export function tempi(r, punti) {
  const P = punti.filter((p) => p?.lat != null), n = P.length, indice = new Map(P.map((p, i) => [p, i])), su = P.map((p) => aggancia(r, p));
  const S = new Float64Array(n * n).fill(-1), M = new Float64Array(n * n);
  const sec = new Float64Array(r.N), met = new Float64Array(r.N), chiuso = new Uint8Array(r.N), arrivi = new Uint8Array(r.N);
  let attesi = 0;
  for (const s of su) if (s) for (const v of [r.a[s.t], r.b[s.t]]) if (!arrivi[v]) { arrivi[v] = 1; attesi++; }
  let coda = [], peso = []; // mucchio binario
  const metti = (v, w) => {
    let i = coda.length; coda.push(v); peso.push(w);
    while (i) { const g = (i - 1) >> 1; if (peso[g] <= w) break; coda[i] = coda[g]; peso[i] = peso[g]; i = g; }
    coda[i] = v; peso[i] = w;
  };
  const togli = () => {
    const v = coda[0], u = coda.pop(), w = peso.pop(), l = coda.length;
    if (l) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= l) break; if (c + 1 < l && peso[c + 1] < peso[c]) c++; if (peso[c] >= w) break; coda[i] = coda[c]; peso[i] = peso[c]; i = c; }
      coda[i] = u; peso[i] = w;
    }
    return v;
  };
  for (let i = 0; i < n; i++) {
    const o = su[i];
    if (!o) continue;
    sec.fill(Infinity); chiuso.fill(0); coda = []; peso = [];
    const prova = (v, s, m) => { if (s < sec[v]) { sec[v] = s; met[v] = m; metti(v, s); } };
    prova(r.b[o.t], (1 - o.f) * r.sec[o.t], (1 - o.f) * r.m[o.t]);
    if (!r.unico[o.t]) prova(r.a[o.t], o.f * r.sec[o.t], o.f * r.m[o.t]);
    for (let mancano = attesi; coda.length && mancano;) {
      const v = togli();
      if (chiuso[v]) continue;
      chiuso[v] = 1; mancano -= arrivi[v];
      for (let k = r.da[v]; k < r.da[v + 1]; k++) prova(r.verso[k], sec[v] + r.sec[r.arco[k]], met[v] + r.m[r.arco[k]]);
    }
    for (let j = 0; j < n; j++) {
      const q = su[j];
      if (!q) continue;
      const { t, f } = q;
      let s = sec[r.a[t]] + f * r.sec[t], m = met[r.a[t]] + f * r.m[t];
      if (!r.unico[t] && sec[r.b[t]] + (1 - f) * r.sec[t] < s) { s = sec[r.b[t]] + (1 - f) * r.sec[t]; m = met[r.b[t]] + (1 - f) * r.m[t]; }
      if (t === o.t && (f >= o.f || !r.unico[t]) && Math.abs(f - o.f) * r.sec[t] <= s) { s = Math.abs(f - o.f) * r.sec[t]; m = Math.abs(f - o.f) * r.m[t]; }
      if (s < Infinity) { S[i * n + j] = s; M[i * n + j] = m; }
    }
  }
  const leggi = (tab, aria) => (a, b) => { const k = indice.get(a) * n + indice.get(b); return S[k] >= 0 ? tab[k] : aria(a, b); };
  return { secondi: leggi(S, (a, b) => metri(a, b) / (KMH_ARIA / 3.6)), metri: leggi(M, metri), lontane: su.filter((s) => !s).length };
}
