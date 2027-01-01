import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function telefono() {
  const copia = new Map(), ascolta = {}, s = { rete: 'si', versione: 1 };
  const url = (q) => new URL(q.url ?? q, 'http://a/').href;
  class Request { constructor(u) { this.url = url(u); } }
  const cache = { put: async (q, r) => { copia.set(url(q), r); } };
  const caches = { open: async () => cache, match: async (q) => copia.get(url(q)), keys: async () => [] };
  const fetch = async (q) => {
    if (s.rete === 'no' || (s.rete === 'a metà' && url(q).includes('logica.js'))) throw new Error('senza rete');
    if (s.rete === 'ferma') return new Promise(() => {}); // poco campo: non risponde e non fallisce
    return { ok: true, testo: `v${s.github && !/[?]v=/.test(url(q)) && !url(q).endsWith('app.js') ? 1 : s.versione}`, clone() { return this; } };
  };
  vm.runInNewContext(fs.readFileSync(new URL('./sw.js', import.meta.url), 'utf8'),
    { self: { addEventListener: (n, f) => { ascolta[n] = f; }, skipWaiting() {} }, caches, fetch, URL, Request, setTimeout: (f) => f(), location: { origin: 'http://a' } });
  s.installa = async () => { let p; ascolta.install({ waitUntil: (x) => { p = x; } }); await p; };
  s.chiedi = async (u, mode) => { let r, dopo; ascolta.fetch({ request: { url: url(u), method: 'GET', mode }, respondWith: (p) => { r = p; }, waitUntil: (p) => { dopo = p; } }); const x = (await r)?.testo; if (s.rete !== 'ferma') await dopo; return x; };
  return s;
}
const FILE = ['./', 'app.js', 'logica.js'];
const versioni = async (t) => Promise.all(FILE.map((f) => t.chiedi(f)));

test('senza rete o con poco campo l\'app si apre dalla copia', async () => {
  const t = telefono(); await t.installa();
  for (t.rete of ['no', 'ferma']) { assert.equal(await t.chiedi('./', 'navigate'), 'v1'); assert.deepEqual(await versioni(t), ['v1', 'v1', 'v1']); }
});
test('una versione nuova arriva alla seconda apertura, tutta insieme', async () => {
  const t = telefono(); await t.installa(); t.versione = 2;
  t.rete = 'a metà'; await t.chiedi('./', 'navigate');
  assert.deepEqual(await versioni(t), ['v1', 'v1', 'v1'], 'aggiornamento a metà: resta la vecchia');
  t.rete = 'si'; assert.equal(await t.chiedi('./', 'navigate'), 'v1');
  assert.deepEqual(await versioni(t), ['v2', 'v2', 'v2']);
});
test('subito dopo una pubblicazione GitHub dà ancora qualche file vecchio: le versioni non si mescolano', async () => {
  const t = telefono(); await t.installa(); t.versione = 2; t.github = true;
  await t.chiedi('./', 'navigate');
  assert.deepEqual(await versioni(t), ['v2', 'v2', 'v2']);
});
test('un indirizzo di prova con "?" non sporca la copia', async () => {
  const t = telefono(); await t.installa();
  await t.chiedi('logica.js?v=1'); t.rete = 'no';
  assert.equal(await t.chiedi('logica.js?p=2'), 'v1');
});
