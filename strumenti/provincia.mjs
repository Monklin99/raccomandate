// Unisce l'archivio ufficiale ANNCSU (csv della regione) e OpenStreetMap in dati/<nome>.json per l'app.
// Uso: node strumenti/provincia.mjs <INDIR.csv> <osm.json> <codice ISTAT provincia, es. 065> <uscita.json>
import fs from 'node:fs';
import readline from 'node:readline';
import { parole, chiave, costruisciZona, frazioniDa, compatta, metri, quanti } from '../logica.js';
const [csv, osm, prov, uscita] = process.argv.slice(2);
const titolo = (s) => s.toLowerCase().replace(/(^|[\s'’.(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
  .replace(/\s(Di|Del|Della|Dei|Degli|Delle|Dello|De|Da|E|Al|Alla)(?=\s)/g, (x) => x.toLowerCase()).replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xx|Xxiv|Xxv)\b/g, (x) => x.toUpperCase());
const zone = {}, istat = {};
let gruppo;
for (const e of JSON.parse(fs.readFileSync(osm, 'utf8')).elements) {
  if (e.type === 'relation' && e.tags?.admin_level === '8' && e.tags['ref:ISTAT']) { gruppo = istat[e.tags['ref:ISTAT']] = { comune: e.tags.name, osm: [], uff: {}, loc: new Set() }; } else gruppo.osm.push(e);
}
let righe = 0, scartate = 0;
for await (const r of readline.createInterface({ input: fs.createReadStream(csv, 'utf8') })) {
  const c = r.split(';'), g = c[1]?.startsWith(prov) && istat[c[1]];
  if (!g) continue;
  righe++;
  const v = (g.uff[c[4].trim()] ??= {});
  if (c[5].trim()) g.loc.add(titolo(c[5].trim()));
  const lon = parseFloat(c[15].replace(',', '.')), lat = parseFloat(c[16].replace(',', '.')), n = parole(c[10] + c[11]).join('');
  if (!/^\d/.test(n) || !(lat > 35 && lat < 48 && lon > 6 && lon < 19)) continue;
  v[n] = [lat, lon];
}
const mediana = (l) => l.sort((a, b) => a - b)[l.length >> 1];
for (const g of Object.values(istat)) {
  const o = costruisciZona(g.osm), vie = {}, perChiave = new Map();
  const tutti = [...Object.values(g.uff).flatMap((n) => Object.values(n)), ...Object.values(o).map((v) => v.c)];
  const centro = { lat: mediana(tutti.map((p) => p[0])), lon: mediana(tutti.map((p) => p[1])) };
  for (const [od, n] of Object.entries(g.uff)) {
    for (const k in n) if (metri(centro, { lat: n[k][0], lon: n[k][1] }) > 20000) { delete n[k]; scartate++; } // coordinate palesemente sbagliate
    const p = Object.values(n), nome = titolo(od);
    vie[nome] = { c: p.length ? [mediana(p.map((x) => x[0])), mediana(p.map((x) => x[1]))] : null, n };
    perChiave.set(chiave(nome), nome);
  }
  // Una via OSM che è chiaramente la stessa ("Via Mazzini" = "Via Giuseppe Mazzini") completa quella ufficiale.
  const uff = Object.keys(vie).map((v) => [v, parole(v)]);
  const verso = {};
  for (const [nome, v] of Object.entries(o)) {
    const p = parole(nome);
    let u = perChiave.get(chiave(nome));
    if (!u) {
      const simili = uff.filter(([, q]) => q[0] === p[0] && q.at(-1) === p.at(-1) && p.length > 1 && (p.every((x) => q.includes(x)) || q.every((x) => p.includes(x))));
      if (simili.length === 1) u = simili[0][0];
    }
    if (u) { vie[u].c ??= v.c; vie[u].n = { ...v.n, ...vie[u].n }; verso[nome] = u; } else { vie[nome] = v; verso[nome] = nome; }
  }
  for (const [n, v] of Object.entries(vie)) vie[n] = v.c ? compatta(v) : { c: null, n: '' };
  // Nomi vecchi o alternativi segnati in OpenStreetMap.
  for (const e of g.osm) {
    if (!e.tags?.highway || !e.tags.name) continue;
    for (const x of `${e.tags.old_name || ''};${e.tags.alt_name || ''}`.split(';').map((s) => s.trim())) {
      if (x && /\p{L}{3}/u.test(x) && parole(x).length > 1 && !vie[x] && !Object.keys(vie).some((v) => chiave(v) === chiave(x))) vie[x] = { ora: verso[e.tags.name] };
    }
  }
  zone[g.comune] = { vie, frazioni: [...new Set([...frazioniDa(g.osm), ...g.loc])].filter((f) => f !== g.comune && parole(f).join('').length > 3) };
}
// Nomi scritti sulle buste e confermati sul posto.
Object.assign(zone.Agropoli?.vie ?? {}, { 'Via Armando Diaz': { ora: 'Corso Armando Diaz' } });
fs.writeFileSync(uscita, JSON.stringify({ nome: 'Provincia di Salerno', data: new Date().toISOString().slice(0, 10), zone }));
const v = Object.values(zone).flatMap((z) => Object.values(z.vie));
console.log({ comuni: Object.keys(zone).length, righe, vie: v.filter((x) => !x.ora).length, nomiVecchi: v.filter((x) => x.ora).length, senzaPosizione: v.filter((x) => !x.ora && !x.c).length, civici: v.filter((x) => !x.ora).reduce((n, x) => n + quanti(x), 0), scartate, MB: +(fs.statSync(uscita).size / 1e6).toFixed(1) });
