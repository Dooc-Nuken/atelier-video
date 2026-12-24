// Ne jamais perdre un rush si le NAS s'éteint pendant la création d'une prise (#3). NAS = dossier temporaire.
// Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copie, nettoie, publieRush } from '../outils/publication.mjs';

const essai = (f) => () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-publication-')); try { f(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } };
const ecris = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const lis = (f) => fs.readFileSync(f, 'utf8');
const remplace = (t, nom, f) => { const vrai = fs[nom]; fs[nom] = (...a) => f(vrai, ...a); t.push(() => { fs[nom] = vrai; }); };
function prise(d, rush = 'le rush') {
  for (const f of ['transcript.json', 'segments.json', 'silences.json']) ecris(path.join(d, 'projet', f), f);
  ecris(path.join(d, 'config.json'), '{}');
  ecris(path.join(d, 'projet', 'rush.mp4'), rush);
  ecris(path.join(d, '.en-cours'), '');
}

test('copie : rien n’apparaît si elle échoue ou s’arrête avant la fin', essai((d) => {
  const de = path.join(d, 'a'), vers = path.join(d, 'b'), rends = [];
  ecris(de, 'entier');
  try {
    remplace(rends, 'copyFileSync', (_, s, t) => fs.writeFileSync(t, 'ent'));
    assert.throws(() => copie(de, vers), /incomplète/);
  } finally { rends.forEach((f) => f()); }
  assert.deepEqual(fs.readdirSync(d), ['a']);
  copie(de, vers);
  assert.equal(lis(vers), 'entier');
}));

test('publication : le rush d’abord, config.json en dernier', essai((d) => {
  const ordre = [], rends = [];
  prise(path.join(d, 'pc'));
  try {
    remplace(rends, 'renameSync', (vrai, a, b) => { ordre.push(path.basename(b)); vrai(a, b); });
    publieRush(path.join(d, 'pc'), path.join(d, 'nas'));
  } finally { rends.forEach((f) => f()); }
  assert.deepEqual(ordre, ['rush.mp4', 'transcript.json', 'segments.json', 'silences.json', 'config.json']);
  assert.equal(lis(path.join(d, 'nas', 'projet', 'rush.mp4')), 'le rush');
}));

test('NAS coupé après le rush : pas de config.json, message clair, la relance ne recopie pas le rush', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas'), copies = [], rends = [];
  prise(pc);
  try {
    remplace(rends, 'copyFileSync', (vrai, s, t) => { if (/transcript/.test(s)) throw Object.assign(new Error('x'), { code: 'EIO' }); vrai(s, t); });
    assert.throws(() => publieRush(pc, nas), /copie sur le NAS a échoué \(EIO\).*rush est conservé sur ce PC/);
  } finally { rends.splice(0).forEach((f) => f()); }
  assert.ok(!fs.existsSync(path.join(nas, 'config.json')));
  try {
    remplace(rends, 'copyFileSync', (vrai, s, t) => { copies.push(path.basename(s)); vrai(s, t); });
    publieRush(pc, nas);
  } finally { rends.forEach((f) => f()); }
  assert.ok(!copies.includes('rush.mp4') && fs.existsSync(path.join(nas, 'config.json')));
}));

test('une autre prise du même nom sur le NAS n’est jamais écrasée', essai((d) => {
  prise(path.join(d, 'pc')); prise(path.join(d, 'nas'), 'un autre rush');
  assert.throws(() => publieRush(path.join(d, 'pc'), path.join(d, 'nas')), /autre prise porte déjà ce nom/);
  assert.equal(lis(path.join(d, 'nas', 'projet', 'rush.mp4')), 'un autre rush');
}));

test('rush absent du PC : rien n’est publié', essai((d) => {
  prise(path.join(d, 'pc')); fs.rmSync(path.join(d, 'pc', 'projet', 'rush.mp4'));
  assert.throws(() => publieRush(path.join(d, 'pc'), path.join(d, 'nas')), /pas sur ce PC/);
  assert.ok(!fs.existsSync(path.join(d, 'nas')));
}));

test('nettoyage : un rush absent du NAS, ou d’une autre taille, n’est pas supprimé', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas');
  for (const n of ['prise-absente', 'prise-tronquee', 'prise-sans-config', 'prise-entiere', 'prise-origine']) prise(path.join(pc, n));
  prise(path.join(nas, 'prise-tronquee'), 'le r');
  prise(path.join(nas, 'prise-sans-config')); fs.rmSync(path.join(nas, 'prise-sans-config', 'config.json'));
  prise(path.join(nas, 'prise-entiere'));
  // Restes sans danger : rien de téléchargé en entier, et une version dont le rush est un lien.
  ecris(path.join(pc, 'prise-vide', 'source'), 'moitié'); ecris(path.join(pc, 'prise-vide', '.en-cours'), '');
  prise(path.join(pc, 'prise-origine-v2')); fs.rmSync(path.join(pc, 'prise-origine-v2', 'projet', 'rush.mp4'));
  fs.linkSync(path.join(pc, 'prise-origine', 'projet', 'rush.mp4'), path.join(pc, 'prise-origine-v2', 'projet', 'rush.mp4'));
  ecris(path.join(pc, 'prise-origine-v2', 'projet', 'rendu.mp4'), 'rendu');
  prise(path.join(pc, 'prise-seule-v2')); // une « v2 » au rush sans autre exemplaire
  ecris(path.join(pc, 'prise-finie', 'projet', 'rush.mp4'), 'sans marque');

  nettoie(pc, nas, 'prise-sauf');
  assert.deepEqual(fs.readdirSync(pc).sort(), ['prise-absente', 'prise-entiere', 'prise-finie', 'prise-origine', 'prise-sans-config', 'prise-seule-v2', 'prise-tronquee']);
  assert.deepEqual(fs.readdirSync(pc).filter((n) => fs.existsSync(path.join(pc, n, '.en-cours'))).sort(), ['prise-absente', 'prise-origine', 'prise-sans-config', 'prise-seule-v2', 'prise-tronquee']);
}));

const absent = !!spawnSync('ffmpeg', ['-version']).error;
test('de bout en bout : NAS éteint, puis rallumé, la même prise est terminée', { skip: absent && 'ffmpeg absent' }, essai((d) => {
  const depot = path.join(d, 'depot'), nas = path.join(d, 'nas'), bin = path.join(d, 'bin'), rush = path.join(d, 'rush.mp4'), serie = path.join(depot, 'montages');
  ecris(path.join(depot, 'test-pitch', 'grades.json'), '{}');
  ecris(path.join(depot, 'test-pitch', 'outils', 'build.mjs'), "import fs from 'node:fs'; for (const f of ['silences', 'segments']) fs.writeFileSync(process.argv[2] + `/projet/${f}.json`, '[]');");
  // Faux npx : écrit la transcription et compte ses passages.
  ecris(path.join(bin, 'faux.mjs'), "import fs from 'node:fs'; const a = process.argv; fs.appendFileSync(import.meta.dirname + '/passages', 'x'); fs.writeFileSync(a[a.indexOf('-d') + 1] + '/transcript.json', JSON.stringify([{ text: 'Bonjour.', start: 0, end: 0.5 }]));");
  ecris(path.join(bin, 'npx.cmd'), '@node "%~dp0faux.mjs" %*\r\n');
  ecris(path.join(bin, 'npx'), '#!/bin/sh\nexec node "$(dirname "$0")/faux.mjs" "$@"\n'); fs.chmodSync(path.join(bin, 'npx'), 0o755);
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x240:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', rush]).status, 0);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  env.PATH = bin + path.delimiter + (process.env.PATH ?? process.env.Path);
  const lance = (plus) => spawnSync(process.execPath, [fileURLToPath(new URL('../outils/travail.mjs', import.meta.url))], { env, encoding: 'utf8', input: JSON.stringify({ quoi: 'nouveau', depot, nas, titre: 'Été à la mer', style: 'face', script: '', source: { fichier: rush }, ...plus }) });
  const passages = () => lis(path.join(bin, 'passages')).length, local = path.join(serie, 'prise-ete-a-la-mer', 'projet', 'rush.mp4');

  fs.writeFileSync(nas, ''); // un fichier à la place du dossier : toute copie échoue
  const r1 = lance();
  assert.match(r1.stdout, /^ERREUR La copie sur le NAS a échoué.*rush est conservé/m);
  assert.equal(r1.status, 1);
  assert.deepEqual(fs.readFileSync(local), fs.readFileSync(rush));

  assert.match(lance({ titre: 'Autre' }).stdout, /^ERREUR/m); // un autre essai ne l'efface pas
  assert.deepEqual(fs.readdirSync(serie).sort(), ['prise-autre', 'prise-ete-a-la-mer']);
  assert.deepEqual(fs.readFileSync(local), fs.readFileSync(rush));

  fs.rmSync(nas); fs.mkdirSync(nas);
  const avant = passages(), r2 = lance({ titre: ' été à la mer' });
  assert.match(r2.stdout, /^RESULTAT "montages~prise-ete-a-la-mer"/m, r2.stdout + r2.stderr);
  assert.equal(passages(), avant, 'transcription refaite pour rien');
  const surNas = path.join(nas, 'projets', 'montages', 'prise-ete-a-la-mer');
  assert.deepEqual(fs.readFileSync(path.join(surNas, 'projet', 'rush.mp4')), fs.readFileSync(rush));
  assert.ok(fs.existsSync(path.join(surNas, 'config.json')));
  assert.ok(!fs.existsSync(path.join(serie, 'prise-ete-a-la-mer', '.en-cours')));

  // Même rush, même titre, autre style : la prise gardée « autre » est refaite sous le même nom.
  assert.match(lance({ titre: 'Autre', style: 'points' }).stdout, /^RESULTAT "montages~prise-autre"/m);
  assert.equal(JSON.parse(lis(path.join(serie, 'prise-autre', 'config.json'))).style, 'points');
  // Tout est fini : le même titre crée maintenant une nouvelle prise.
  assert.match(lance().stdout, /^RESULTAT "montages~prise-ete-a-la-mer-2"/m);

  // Rush refilmé sous le même nom de fichier entre l'échec et la relance : nouvelle prise, l'ancien rush reste sur le PC.
  fs.renameSync(nas, nas + '-off'); fs.writeFileSync(nas, '');
  assert.match(lance({ titre: 'Refait' }).stdout, /^ERREUR/m);
  const ancien = fs.readFileSync(rush);
  fs.rmSync(nas); fs.renameSync(nas + '-off', nas);
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', rush]).status, 0);
  assert.match(lance({ titre: 'Refait' }).stdout, /^RESULTAT "montages~prise-refait-2"/m);
  assert.deepEqual(fs.readFileSync(path.join(nas, 'projets', 'montages', 'prise-refait-2', 'projet', 'rush.mp4')), fs.readFileSync(rush));
  assert.deepEqual(fs.readFileSync(path.join(serie, 'prise-refait', 'projet', 'rush.mp4')), ancien);
}));
