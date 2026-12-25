// Tests de immich.mjs : node --test outils/immich.test.mjs
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

test('telecharge rejette les erreurs d’écriture au premier morceau et au milieu', async () => {
  const immich = await import('./immich.mjs'), erreur = Object.assign(new Error('disque plein'), { code: 'ENOSPC' });
  for (const apres of [0, 1]) {
    let morceaux = 0;
    mock.method(fs, 'createWriteStream', () => {
      return new Writable({ write(_b, _e, cb) { morceaux++; cb(morceaux > apres ? erreur : null); } });
    });
    mock.method(globalThis, 'fetch', async (url) => String(url).endsWith('/original') ? new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); c.enqueue(new Uint8Array([2])); c.close(); } }), { headers: { 'content-length': '2' } }) : new Response(JSON.stringify({ originalFileName: 'rush.mp4' })));
    try { await assert.rejects(immich.telecharge('x', 'faux', () => {}), (e) => e === erreur); }
    finally { mock.restoreAll(); }
  }
});

test('telecharge rejette ENOENT si le dossier de destination manque', async () => {
  const immich = await import('./immich.mjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'immich-'));
  mock.method(globalThis, 'fetch', async (url) => String(url).endsWith('/original') ? new Response(new Uint8Array([1])) : new Response(JSON.stringify({ originalFileName: 'x.mp4' })));
  try { await assert.rejects(immich.telecharge('x', path.join(dir, 'absent', 'x.mp4'), () => {}), { code: 'ENOENT' }); }
  finally { mock.restoreAll(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('telecharge écrit le fichier, avance par pourcentage et renvoie le nom d’origine', async () => {
  const immich = await import('./immich.mjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'immich-')), pc = [], donnees = Buffer.from('abcdefghij');
  mock.method(globalThis, 'fetch', async (url) => String(url).endsWith('/original') ? new Response(new ReadableStream({ start(c) { c.enqueue(donnees.subarray(0, 4)); c.enqueue(donnees.subarray(4)); c.close(); } }), { headers: { 'content-length': '10' } }) : new Response(JSON.stringify({ originalFileName: 'nom-source.mp4' })));
  try {
    assert.equal(await immich.telecharge('x', path.join(dir, 'x.mp4'), (n) => pc.push(n)), 'nom-source.mp4');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'x.mp4')), donnees);
    assert.equal(pc.at(-1), 100); assert.ok(pc.every((n, i) => !i || n > pc[i - 1]));
  } finally { mock.restoreAll(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('travail affiche ERREUR si Immich échoue à écrire', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'travail-')), depot = path.join(dir, 'depot'), home = path.join(dir, 'home');
  const serveur = createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(req.url.endsWith('/original') ? 'video' : JSON.stringify({ originalFileName: 'rush.mp4' })); });
  serveur.listen(0, '127.0.0.1'); await once(serveur, 'listening'); const port = serveur.address().port;
  fs.mkdirSync(path.join(home, '.config', 'immich'), { recursive: true }); fs.writeFileSync(path.join(home, '.config', 'immich', 'api-key'), 'cle');
  fs.mkdirSync(path.join(depot, 'test-pitch', 'outils'), { recursive: true });
  const pre = path.join(dir, 'echec.mjs'); fs.writeFileSync(pre, "import fs from 'node:fs'; import { Writable } from 'node:stream'; fs.createWriteStream = () => new Writable({ write(_b, _e, cb) { cb(Object.assign(new Error('ENOSPC simulé'), { code: 'ENOSPC' })); } });\n");
  const p = spawn(process.execPath, ['--import', pathToFileURL(pre).href, fileURLToPath(new URL('./travail.mjs', import.meta.url))], { cwd: dir, env: { ...process.env, IMMICH_URL: `http://127.0.0.1:${port}`, HOME: home, USERPROFILE: home }, stdio: ['pipe', 'pipe', 'pipe'] });
  let sortie = ''; p.stdout.on('data', (b) => sortie += b); p.stderr.on('data', (b) => sortie += b);
  p.stdin.end(JSON.stringify({ quoi: 'nouveau', depot, nas: path.join(dir, 'nas'), titre: 'Test', style: 'face', source: { immich: 'abc' } }));
  try {
    const [code] = await Promise.race([once(p, 'close'), once(p, 'error').then(([e]) => { throw e; })]);
    assert.notEqual(code, 0); assert.match(sortie, /ERREUR .*ENOSPC simulé/);
  } finally { serveur.closeAllConnections(); serveur.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('les vidéos envoyées par l’appli (montages et essais en points) ne sont pas proposées comme rushes', async () => {
  const lire = fs.readFileSync;
  mock.method(fs, 'readFileSync', (f, ...r) => /api-key$/.test(String(f)) ? 'cle-test\n' : lire(f, ...r));
  const noms = ['PXL_1.mp4', 'prise-x-0m05.mp4', 'prise-x-1m20-onde-2.mp4', 'montages-prise-x.mp4', 'essai-1.mp4', 'entreprise-a.mp4'];
  mock.method(globalThis, 'fetch', async (url) => new Response(String(url).includes('/search/') ? JSON.stringify({ assets: { items: noms.map((n) => ({ id: n, originalFileName: n })) } }) : ''));
  try {
    const immich = await import('./immich.mjs');
    assert.deepEqual((await immich.liste()).map((v) => v.nom), ['PXL_1.mp4', 'entreprise-a.mp4']);
  } finally { mock.restoreAll(); }
});
