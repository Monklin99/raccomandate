// Riduce le strade di OpenStreetMap a incroci e tratti, in dati/<nome>.bin per strade.js.
// Uso: node strumenti/strade.mjs <osm.json da Overpass> <uscita.bin>
import fs from 'node:fs';
import zlib from 'node:zlib';
import { metri } from '../logica.js';
import { scrivi } from '../strade.js';

// Velocità medie in km/h, soste e curve comprese: stime, da correggere dopo i giri veri.
const KMH = {
  motorway: 110, trunk: 80, primary: 55, secondary: 50, tertiary: 42, unclassified: 32, residential: 22, living_street: 12, service: 12, track: 8, road: 20,
  motorway_link: 45, trunk_link: 45, primary_link: 35, secondary_link: 35, tertiary_link: 30,
};
const chiusa = (t) => /^(no|private)$/.test(t.motorcar || t.motor_vehicle || t.vehicle || t.access || '');
// Toglie i punti che spostano la linea meno di 4 metri (Douglas-Peucker).
function semplifica(l) {
  if (l.length < 3) return l;
  const [a, z] = [l[0], l.at(-1)], kx = Math.cos(a.lat * Math.PI / 180) * 111195, ky = 111195;
  const zx = (z.lon - a.lon) * kx, zy = (z.lat - a.lat) * ky, q = zx * zx + zy * zy;
  let max = 0, m = 0;
  for (let i = 1; i < l.length - 1; i++) {
    const x = (l[i].lon - a.lon) * kx, y = (l[i].lat - a.lat) * ky, f = q ? Math.max(0, Math.min(1, (x * zx + y * zy) / q)) : 0, d = Math.hypot(x - f * zx, y - f * zy);
    if (d > max) { max = d; m = i; }
  }
  return max < 4 ? [a, z] : [...semplifica(l.slice(0, m + 1)).slice(0, -1), ...semplifica(l.slice(m))];
}

export function prepara(elementi) {
  const punti = new Map(), vie = [], usi = new Map();
  for (const e of elementi) {
    if (e.type === 'node') punti.set(e.id, { lat: e.lat, lon: e.lon });
    else if (e.type === 'way' && KMH[e.tags?.highway] && !chiusa(e.tags)) vie.push(e);
  }
  for (const v of vie) v.nodes.forEach((n, i) => usi.set(n, (usi.get(n) || 0) + (i === 0 || i === v.nodes.length - 1 ? 2 : 1)));
  let tratti = [];
  for (const { nodes, tags: t } of vie) {
    const verso = /^(-1|reverse)$/.test(t.oneway) ? -1 : /^(yes|true|1)$/.test(t.oneway) || (t.oneway !== 'no' && (/^(roundabout|circular)$/.test(t.junction) || t.highway === 'motorway')) ? 1 : 0;
    const limite = parseInt(t.maxspeed, 10), kmh = Math.max(5, Math.round(Math.min(KMH[t.highway], limite > 0 ? limite * 0.9 : Infinity)));
    for (let da = 0, i = 1; i < nodes.length; i++) {
      if (usi.get(nodes[i]) < 2) continue;
      const ids = nodes.slice(da, i + 1); da = i;
      if (verso < 0) ids.reverse();
      const l = ids.map((n) => punti.get(n));
      if (l.some((p) => !p)) continue;
      tratti.push({ a: ids[0], b: ids.at(-1), unico: verso !== 0, kmh, m: l.reduce((s, p, k) => s + (k ? metri(l[k - 1], p) : 0), 0), forma: semplifica(l).slice(1, -1) });
    }
  }
  // Resta solo la rete più grande in cui da ogni punto si arriva a ogni altro: un pezzo isolato darebbe tappe irraggiungibili.
  const avanti = new Map(), indietro = new Map(), metti = (m, x, y) => { if (m.has(x)) m.get(x).push(y); else m.set(x, [y]); };
  for (const { a, b, unico } of tratti) { metti(avanti, a, b); metti(indietro, b, a); if (!unico) { metti(avanti, b, a); metti(indietro, a, b); } }
  const visita = (m, da, libero, fine) => { // in profondità, senza ricorsione
    const pila = [[da, 0]]; libero(da);
    while (pila.length) {
      const q = pila.at(-1), n = m.get(q[0])?.[q[1]++];
      if (n === undefined) fine(pila.pop()[0]); else if (libero(n)) pila.push([n, 0]);
    }
  };
  const visti = new Set(), ordine = [], presi = new Set(), nuovo = (s) => (n) => !s.has(n) && !!s.add(n);
  const nodi = new Set(tratti.flatMap((t) => [t.a, t.b]));
  for (const n of nodi) if (!visti.has(n)) visita(avanti, n, nuovo(visti), (x) => ordine.push(x));
  let rete = new Set();
  for (const n of ordine.reverse()) if (!presi.has(n)) { const g = new Set(); visita(indietro, n, nuovo(presi), (x) => g.add(x)); if (g.size > rete.size) rete = g; }
  const tutti = tratti.length;
  tratti = tratti.filter((t) => rete.has(t.a) && rete.has(t.b));
  // Vicini sulla mappa = vicini nel file: le differenze restano piccole e si comprimono bene.
  const casella = (p) => Math.floor(p.lat * 100) * 1e5 + Math.floor(p.lon * 100);
  const ids = [...rete].sort((x, y) => { const p = punti.get(x), q = punti.get(y); return casella(p) - casella(q) || p.lon - q.lon; }), posto = new Map(ids.map((n, i) => [n, i]));
  tratti = tratti.map((t) => ({ ...t, a: posto.get(t.a), b: posto.get(t.b) })).sort((x, y) => x.a - y.a || x.b - y.b);
  return { nodi: ids.map((n) => punti.get(n)), tratti, scartati: tutti - tratti.length };
}

if (process.argv[1] === import.meta.filename) {
  const [osm, uscita] = process.argv.slice(2), r = prepara(JSON.parse(fs.readFileSync(osm, 'utf8')).elements);
  fs.writeFileSync(uscita, zlib.gzipSync(scrivi(r), { level: 9 }));
  console.log({ incroci: r.nodi.length, tratti: r.tratti.length, sensiUnici: r.tratti.filter((t) => t.unico).length, scartati: r.scartati, km: Math.round(r.tratti.reduce((s, t) => s + t.m, 0) / 1000), MB: +(fs.statSync(uscita).size / 1e6).toFixed(2) });
}
