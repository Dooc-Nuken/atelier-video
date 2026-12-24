// Style Points : photos et clips sous les sous-titres. Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plansIllus, inserts, recale, sources } from '../outils/inserts.mjs';

const mots = Array.from({ length: 20 }, (_, i) => ({ start: i, end: i + 0.5 }));
const plans = (illus, plus = {}) => plansIllus({ illus, mots, out: (t) => t, total: 20, schemas: [], trouve: (x) => x.src, ...plus });
const photo = (from, to, plus) => ({ kind: 'photo', src: 'a.jpg', from, to, ...plus });
const arrondi = (l) => l.map((x) => [+x.debut.toFixed(2), +x.fin.toFixed(2)]);

test('instants : comme build.mjs, décalages compris', () => {
  assert.deepEqual(arrondi(plans([photo(3, 5), photo(10, 12, { debut: 1, fin: -0.5 })])), [[2.9, 5.65], [8.9, 12.15]]);
  assert.deepEqual(arrondi(plans([photo(0, 19)])), [[0, 19.65]]);
});
test('un mot long s’arrête au silence qu’il contient : l’illustration finit avec lui', () => {
  const longs = recale([{ start: 0, end: 0.5 }, { start: 1, end: 5 }, { start: 6, end: 6.5 }], [[1.05, 1.1], [2, 5], [6.2, 6.4]]);
  assert.deepEqual(longs.map((w) => w.end), [0.5, 2, 6.5]);
  assert.deepEqual(arrondi(plans([photo(0, 1)], { mots: longs })), [[0, 2.15]]);
});
test('schéma au même moment, fichier absent ou autre genre : l’illustration saute', () => {
  assert.deepEqual(plans([photo(3, 5)], { schemas: [{ debut: 5, fin: 7 }] }), []);
  assert.equal(plans([photo(3, 5)], { schemas: [{ debut: 6, fin: 7 }] }).length, 1);
  assert.deepEqual(plans([photo(3, 5)], { trouve: () => undefined }), []);
  assert.deepEqual(plans([{ kind: 'etapes', from: 3, to: 5 }]), []);
});
test('deux illustrations proches : la première dure jusqu’au fondu de la suivante, même données dans le désordre', () => {
  assert.deepEqual(arrondi(plans([photo(6, 8), photo(3, 5)])), [[2.9, 6.2], [5.9, 8.65]]);
});
test('proxy d’un clip : nom complet, puis ancien nom', () => {
  assert.deepEqual(sources({ kind: 'clip', clip: 'mer/a.mov' }), ['assets/clips/mer__a.mov.mp4', 'assets/clips/a.mp4']);
  assert.deepEqual(sources(photo(0, 1)), ['a.jpg']);
});
test('sans illustration : seulement les sous-titres', () => {
  assert.deepEqual(inserts([]), { entrees: [], filtre: '[0:v]ass=titres.ass[v]' });
});

const ffmpeg = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true, maxBuffer: 1 << 26 }); assert.equal(r.status, 0, String(r.stderr)); return r.stdout; };
const absent = !!spawnSync('ffmpeg', ['-version']).error;
test('vraie vidéo : photo puis clip visibles au bon moment, musique sur l’entrée d’après', { skip: absent && 'ffmpeg absent' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-inserts-')), f = (n) => path.join(d, n);
  try {
    ffmpeg('-f', 'lavfi', '-i', 'color=red:s=320x200', '-frames:v', '1', f('rouge.png'));
    ffmpeg('-f', 'lavfi', '-i', 'color=blue:s=108x192:r=30:d=0.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f('bleu.mp4'));
    ffmpeg('-f', 'lavfi', '-i', 'color=black:s=1080x1920:r=30:d=4', '-f', 'lavfi', '-i', 'sine=d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', f('fond.mp4'));
    const { entrees, filtre } = inserts([{ kind: 'photo', src: f('rouge.png'), debut: 1, fin: 2 }, { kind: 'clip', src: f('bleu.mp4'), debut: 2.5, fin: 3.5 }]);
    // Même ligne que travail.mjs : deux filtres, la musique après les illustrations. Sous-titres remplacés par « null » (pas de police en CI).
    ffmpeg('-i', f('fond.mp4'), '-i', f('fond.mp4'), ...entrees, '-f', 'lavfi', '-i', 'sine=f=880:d=4', '-filter_complex', filtre.replace('ass=titres.ass', 'null'), '-map', '[v]',
      '-filter_complex', '[1:a][4:a]amix=2[son]', '-map', '[son]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-t', '4', f('fini.mp4'));
    const couleur = (t) => { const [r, , b] = ffmpeg('-ss', String(t), '-i', f('fini.mp4'), '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'); return r > 150 && b < 80 ? 'rouge' : b > 150 && r < 80 ? 'bleu' : r < 40 && b < 40 ? 'noir' : `${r},${b}`; };
    assert.deepEqual([0.5, 1.5, 2.25, 3, 3.8].map(couleur), ['noir', 'rouge', 'noir', 'bleu', 'noir']);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
