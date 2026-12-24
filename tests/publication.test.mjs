// Ne jamais perdre un rush si le NAS s'éteint pendant la création d'une prise (#3). NAS = dossier temporaire.
// Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copie, nettoie, publieRush, publieMontage, renvoie } from '../outils/publication.mjs';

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

test('nettoyage garde les montages terminés en attente, NAS présent ou éteint', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas');
  prise(path.join(pc, 'prise'));
  for (const n of ['prise-v2', 'prise-v3']) {
    prise(path.join(pc, n)); ecris(path.join(pc, n, 'livrable', 'video.mp4'), 'video entière');
    fs.rmSync(path.join(pc, n, 'projet', 'rush.mp4')); fs.linkSync(path.join(pc, 'prise', 'projet', 'rush.mp4'), path.join(pc, n, 'projet', 'rush.mp4')); // rush lié, comme une vraie version
  }
  nettoie(pc, nas, ''); // NAS éteint
  ecris(path.join(nas, 'prise-v3', 'config.json'), '{}');
  nettoie(pc, nas, ''); // NAS présent
  for (const n of ['prise-v2', 'prise-v3']) for (const f of ['.en-cours', 'livrable/video.mp4']) assert.ok(fs.existsSync(path.join(pc, n, f)), `${n}/${f}`);
}));

test('nettoyage efface toujours un montage interrompu avant la vidéo finale', essai((d) => {
  const pc = path.join(d, 'pc'); prise(path.join(pc, 'prise'));
  prise(path.join(pc, 'prise-v2')); fs.rmSync(path.join(pc, 'prise-v2', 'projet', 'rush.mp4'));
  fs.linkSync(path.join(pc, 'prise', 'projet', 'rush.mp4'), path.join(pc, 'prise-v2', 'projet', 'rush.mp4'));
  nettoie(pc, path.join(d, 'nas'), '');
  assert.ok(!fs.existsSync(path.join(pc, 'prise-v2')));
}));

test('renvoie publie les montages en attente, garde un échec et continue', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas'), etapes = [];
  for (const n of ['prise-v2', 'prise-v3']) { prise(path.join(pc, n)); ecris(path.join(pc, n, 'livrable', 'video.mp4'), n); ecris(path.join(pc, n, 'config.json'), '{}'); for (const f of ['transcript.json', 'segments.json', 'silences.json']) ecris(path.join(pc, n, 'projet', f), '[]'); }
  const rendus = [];
  try {
    remplace(rendus, 'copyFileSync', (vrai, s, t) => { if (path.basename(path.dirname(path.dirname(s))) === 'prise-v2') throw Object.assign(new Error('x'), { code: 'EIO' }); vrai(s, t); });
    renvoie(pc, nas, 'montages', (m) => etapes.push(m));
  } finally { rendus.forEach((f) => f()); }
  assert.ok(fs.existsSync(path.join(pc, 'prise-v2', '.en-cours')));
  assert.ok(fs.existsSync(path.join(pc, 'prise-v3', 'livrable', 'video.mp4')));
  assert.ok(!fs.existsSync(path.join(pc, 'prise-v3', '.en-cours')));
  assert.ok(fs.existsSync(path.join(nas, 'livrables', 'montages-prise-v3', 'video.mp4')));
}));

test('renvoie ne remplace pas la config d’une version venant d’un autre PC', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas'), n = 'prise-v2';
  prise(path.join(pc, n)); ecris(path.join(pc, n, 'livrable', 'video.mp4'), 'video'); ecris(path.join(pc, n, 'config.json'), '{"pc":1}');
  const distant = path.join(nas, 'projets', 'montages', n); ecris(path.join(distant, 'config.json'), '{"pc":2}');
  renvoie(pc, nas, 'montages', () => {});
  assert.equal(lis(path.join(distant, 'config.json')), '{"pc":2}');
  assert.ok(fs.existsSync(path.join(pc, n, '.en-cours')));
}));

test('renvoie laisse un nouveau rush pas encore envoyé à publieRush', essai((d) => {
  const pc = path.join(d, 'pc'), nas = path.join(d, 'nas'), dst = path.join(pc, 'prise');
  prise(dst); ecris(path.join(dst, 'livrable', 'video.mp4'), 'video'); ecris(path.join(dst, '.en-cours'), '{"titre":"Été","pret":true}');
  renvoie(pc, nas, 'montages', () => {});
  assert.ok(!fs.existsSync(nas));
  assert.ok(fs.existsSync(path.join(dst, '.en-cours')));
}));

const absent = !!spawnSync('ffmpeg', ['-version']).error;
// Faux dépôt video-ia, faux npx et vrai travail.mjs. Le NAS est un dossier de `d`.
const bac = (d) => {
  const depot = path.join(d, 'depot'), nas = path.join(d, 'nas'), bin = path.join(d, 'bin'), rush = path.join(d, 'rush.mp4'), serie = path.join(depot, 'montages');
  ecris(path.join(depot, 'test-pitch', 'grades.json'), '{}');
  ecris(path.join(depot, 'test-pitch', 'outils', 'build.mjs'), "import fs from 'node:fs'; fs.writeFileSync(process.argv[2] + '/projet/silences.json', '[]'); fs.writeFileSync(process.argv[2] + '/projet/segments.json', JSON.stringify({ total: 1, segs: [] })); fs.mkdirSync(process.argv[2] + '/livrable', { recursive: true });");
  // Faux npx : « render » rend le rush tel quel ; sinon il écrit la transcription et compte ses passages.
  ecris(path.join(bin, 'faux.mjs'), "import fs from 'node:fs'; const a = process.argv, r = a.indexOf('render'); if (r > 0) fs.copyFileSync(a[r + 1] + '/rush.mp4', a[a.indexOf('-o') + 1]); else { fs.appendFileSync(import.meta.dirname + '/passages', 'x'); fs.writeFileSync(a[a.indexOf('-d') + 1] + '/transcript.json', JSON.stringify([{ text: 'Bonjour.', start: 0, end: 0.5 }])); }");
  ecris(path.join(bin, 'npx.cmd'), '@node "%~dp0faux.mjs" %*\r\n');
  ecris(path.join(bin, 'npx'), '#!/bin/sh\nexec node "$(dirname "$0")/faux.mjs" "$@"\n'); fs.chmodSync(path.join(bin, 'npx'), 0o755);
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x240:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', rush]).status, 0);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  env.PATH = bin + path.delimiter + (process.env.PATH ?? process.env.Path);
  const lance = (plus) => spawnSync(process.execPath, [fileURLToPath(new URL('../outils/travail.mjs', import.meta.url))], { env, encoding: 'utf8', input: JSON.stringify({ quoi: 'nouveau', depot, nas, titre: 'Été à la mer', style: 'face', script: '', source: { fichier: rush }, ...plus }) });
  return { depot, nas, bin, rush, serie, lance };
};
test('de bout en bout : NAS éteint, puis rallumé, la même prise est terminée', { skip: absent && 'ffmpeg absent' }, essai((d) => {
  const { nas, bin, rush, serie, lance } = bac(d);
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

test('de bout en bout : NAS éteint à l’envoi, les montages finis sont gardés puis envoyés', { skip: absent && 'ffmpeg absent' }, essai((d) => {
  const { depot, nas, serie, lance } = bac(d), nom = 'prise-ete-a-la-mer', v2 = `${nom}-v2`;
  const video = (n) => path.join(serie, n, 'livrable', 'video.mp4'), envoyee = (n) => path.join(nas, 'livrables', `montages-${n}`, 'video.mp4');
  const monte = () => lance({ quoi: 'montage', serie: 'montages', prise: nom });
  fs.mkdirSync(nas);
  assert.match(lance().stdout, /^RESULTAT/m);

  fs.renameSync(nas, nas + '-off'); fs.writeFileSync(nas, '');
  const r1 = monte();
  assert.match(r1.stdout, /^ERREUR La copie sur le NAS a échoué.*montage est conservé/m, r1.stdout + r1.stderr);
  const premier = fs.readFileSync(video(nom));
  assert.match(monte().stdout, /^ERREUR La copie sur le NAS a échoué/m); // version 2, pas envoyée non plus
  const second = fs.readFileSync(video(v2));
  assert.match(lance({ titre: 'Autre' }).stdout, /^ERREUR/m); // un autre travail, NAS toujours éteint : rien ne part
  assert.deepEqual(fs.readFileSync(video(nom)), premier);
  assert.deepEqual(fs.readFileSync(video(v2)), second);

  fs.rmSync(nas); fs.renameSync(nas + '-off', nas);
  assert.match(lance({ titre: 'Encore' }).stdout, /^RESULTAT "montages~prise-encore"/m);
  assert.deepEqual(fs.readFileSync(envoyee(nom)), premier);
  assert.deepEqual(fs.readFileSync(envoyee(v2)), second);
  assert.ok(fs.existsSync(path.join(nas, 'projets', 'montages', v2, 'config.json')));
  for (const n of [nom, v2]) assert.ok(!fs.existsSync(path.join(serie, n, '.en-cours')), n);
  assert.ok(!fs.existsSync(path.join(serie, `${nom}-v3`)));

  // Un montage envoie aussi ce qui attend, même dans l'autre série.
  fs.renameSync(nas, nas + '-off'); fs.writeFileSync(nas, '');
  assert.match(monte().stdout, /^ERREUR/m);
  fs.renameSync(path.join(serie, `${nom}-v3`), path.join(depot, 'test-pitch', 'prise-b-v2'));
  fs.rmSync(nas); fs.renameSync(nas + '-off', nas);
  assert.match(monte().stdout, /^RESULTAT "montages~prise-ete-a-la-mer-v3"/m);
  assert.ok(fs.existsSync(path.join(nas, 'livrables', 'test-pitch-prise-b-v2', 'video.mp4')));
  assert.ok(!fs.existsSync(path.join(depot, 'test-pitch', 'prise-b-v2', '.en-cours')));
}));
