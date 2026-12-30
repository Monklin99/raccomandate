import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('senza rete risponde il file attuale, non una copia di prova più vecchia', async () => {
  const copia = new Map(), ascolta = {};
  let rete = true;
  const cache = { put: async (q, r) => copia.set(q.url, r), addAll: async () => {} };
  const url = (q) => q.url ?? q;
  const caches = {
    open: async () => cache,
    match: async (q, o) => o?.ignoreSearch
      ? [...copia].find(([k]) => k.split('?')[0] === url(q).split('?')[0])?.[1] : copia.get(url(q)),
  };
  const fetch = async (q) => { if (!rete) throw new Error('senza rete'); return { ok: true, testo: q.testo, clone() { return this; } }; };
  vm.runInNewContext(fs.readFileSync(new URL('./sw.js', import.meta.url), 'utf8'),
    { self: { addEventListener: (n, f) => { ascolta[n] = f; } }, caches, fetch, URL, Request, location: { origin: 'http://a' } });
  const chiedi = async (u, testo) => { let r; ascolta.fetch({ request: { url: u, method: 'GET', testo }, respondWith: (p) => { r = p; } }); return (await r)?.testo; };
  await chiedi('http://a/logica.js?v=1', 'vecchia');
  await chiedi('http://a/logica.js', 'nuova');
  rete = false;
  assert.equal(await chiedi('http://a/logica.js'), 'nuova');
  assert.equal(await chiedi('http://a/logica.js?p=2'), 'nuova');
});
