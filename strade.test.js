import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { apri, scrivi, tempi } from './strade.js';
import { prepara } from './strumenti/strade.mjs';
import { ordina, ordinaPaesi, inserisci, lunghezza, metri } from './logica.js';

// Piazza quadrata 1-2-3-4, lato circa 1,1 km. Il lato 1-2 è a senso unico; 5-6 è un pezzo isolato.
const P = { 1: [40, 15], 2: [40, 15.013], 3: [40.01, 15.013], 4: [40.01, 15], 5: [40.03, 15], 6: [40.03, 15.01], 7: [40.005, 15.02] };
const via = (id, nodes, tags) => ({ type: 'way', id, nodes, tags: { highway: 'residential', ...tags } });
const mappa = (vie) => [...vie, ...Object.entries(P).map(([id, [lat, lon]]) => ({ type: 'node', id: +id, lat, lon }))];
const rete = (vie) => apri(zlib.gzipSync(scrivi(prepara(mappa(vie)))));
const p = (lat, lon, id) => ({ lat, lon, id });
const quadrato = [via(1, [1, 2], { oneway: 'yes' }), via(2, [2, 3]), via(6, [3, 4, 1]), via(3, [5, 6])];

test('senso unico: al ritorno si fa il giro largo', async () => {
  const r = await rete(quadrato), a = p(40, 15.002), b = p(40, 15.011), t = tempi(r, [a, b]);
  assert.ok(Math.abs(t.metri(a, b) - metri(a, b)) < 20);
  assert.ok(t.metri(b, a) > 3000);
  assert.ok(t.secondi(b, a) > t.secondi(a, b) * 3);
  assert.equal(t.metri(a, a), 0);
  const s = await rete([via(1, [2, 1], { oneway: '-1' }), quadrato[1], quadrato[2]]), u = tempi(s, [a, b]);
  assert.ok(u.metri(b, a) > 3000 && u.metri(a, b) < 1000, 'oneway=-1 va al contrario');
});
test('strada che manca: pezzo isolato, strada privata e tappa lontana vanno in linea d\'aria', async () => {
  const r = await rete([...quadrato, via(4, [2, 7], { access: 'private' })]);
  assert.equal(r.N, 3, 'restano solo gli incroci della piazza');
  const a = p(40, 15.002), lontana = p(40.03, 15.005), t = tempi(r, [a, lontana, null]);
  assert.equal(t.lontane, 1);
  assert.equal(t.metri(a, lontana), metri(a, lontana));
  assert.ok(Number.isFinite(t.secondi(lontana, a)));
});
test('un file rovinato si rifiuta', async () => {
  const buono = scrivi(prepara(mappa(quadrato)));
  await assert.rejects(apri(zlib.gzipSync(buono.slice(0, -3))));
  await assert.rejects(apri(Buffer.from('<html>non trovato</html>')));
});
test('ordine e inserimento seguono il costo, anche diverso tra andata e ritorno', () => {
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let volta = 0; volta < 30; volta++) {
    const l = Array.from({ length: 7 }, (_, id) => ({ id, lat: 40, lon: 15 })), via0 = { id: 7, lat: 40, lon: 15 }, C = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => 1 + r() * 9)), costo = (a, b) => C[a.id][b.id];
    const g = ordina(l, via0, costo);
    assert.equal(new Set(g).size, 7);
    const tutti = (x) => (x.length ? x.flatMap((t) => tutti(x.filter((y) => y !== t)).map((q) => [t, ...q])) : [[]]);
    const meglio = Math.min(...tutti(l).map((x) => lunghezza(x, via0, costo)));
    assert.ok(lunghezza(g, via0, costo) <= meglio * 1.6);
    const x = inserisci(g.filter((t) => t.id), l[0], via0, costo), senza = g.filter((t) => t.id);
    for (let i = 0; i <= 6; i++) assert.ok(lunghezza(x, via0, costo) <= lunghezza([...senza.slice(0, i), l[0], ...senza.slice(i)], via0, costo) + 1e-9);
  }
});
test('provincia vera: 100 tappe in pochi secondi, meno minuti della linea d\'aria', async () => {
  const r = await apri(fs.readFileSync(new URL('./dati/strade-salerno.bin', import.meta.url)));
  let s = 7; const ca = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const l = Array.from({ length: 100 }, (_, id) => p(40.34 + ca() / 40, 14.985 + ca() / 40, id)), via0 = p(40.347, 14.992), inizio = Date.now();
  const t = tempi(r, [...l, via0]), g = ordinaPaesi(l, via0, () => 'Agropoli', t.secondi);
  assert.ok(Date.now() - inizio < 3000);
  assert.equal(new Set(g).size, 100);
  assert.ok(lunghezza(g, via0, t.secondi) < lunghezza(ordinaPaesi(l, via0, () => 'Agropoli'), via0, t.secondi));
  const salerno = p(40.6795, 14.7655), d = tempi(r, [salerno, via0]); // 57,6 km anche per OSRM
  assert.ok(Math.abs(d.metri(salerno, via0) / 1000 - 57.6) < 2);
});
