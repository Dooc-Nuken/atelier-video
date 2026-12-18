// Tests de immich.mjs : node --test outils/immich.test.mjs
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('la clé Immich est lue une seule fois pour plusieurs requêtes', async () => {
  const lire = fs.readFileSync, cles = [];
  const lectures = mock.method(fs, 'readFileSync', (f, ...r) => /api-key$/.test(String(f)) ? 'cle-test\n' : lire(f, ...r));
  mock.method(globalThis, 'fetch', async (_, o) => { cles.push(o.headers['x-api-key']); return new Response(JSON.stringify({ assets: { items: [] } })); });
  try {
    const immich = await import('./immich.mjs');
    for (let i = 0; i < 3; i++) assert.deepEqual(await immich.liste(), []);
    assert.deepEqual(cles, ['cle-test', 'cle-test', 'cle-test']);
    assert.equal(lectures.mock.calls.filter((c) => /api-key$/.test(String(c.arguments[0]))).length, 1);
  } finally { mock.restoreAll(); }
});
