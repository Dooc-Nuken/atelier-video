// Musique de fond sous la voix (issue #13). Lancer : node --test outils/
// Rendu réel par ffmpeg : voix = 1000 Hz, musique = 200 Hz, on mesure le 200 Hz seul dans le mélange.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { passages, paroles, sousLaVoix, niveau } from './musique.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'musique-'));
const ff = (args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout; };
const R = 8000;
// Amplitude d'une fréquence entre deux instants (Goertzel).
const amplitude = (pcm, f, de, a) => {
  const i0 = Math.round(de * R), n = Math.round((a - de) * R), w = 2 * Math.PI * f / R, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const s = pcm.readFloatLE((i0 + i) * 4) + c * s1 - s2; s2 = s1; s1 = s; }
  return 2 * Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / n;
};

// Sinus lavfi : amplitude 0,125. Voix de 1 à 3 s et de 5 à 7 s, montage de 10 s, musique de 3 s (doit boucler).
const voix = path.join(tmp, 'voix.wav'), musique = path.join(tmp, 'musique.wav');
ff(['-f', 'lavfi', '-i', "sine=f=1000:d=10,volume='between(t,1,3)+between(t,5,7)':eval=frame", '-ar', '48000', voix]);
ff(['-f', 'lavfi', '-i', 'sine=f=200:d=3', '-ar', '48000', musique]);
const rendu = (opts) => ff(['-i', voix, '-stream_loop', '-1', '-i', musique, '-filter_complex', `${sousLaVoix({ voix: '0:a', musique: '1:a', ...opts })},aformat=channel_layouts=mono,aresample=${R}[son]`, '-map', '[son]', '-f', 'f32le', '-']);
const pcm = rendu({ paroles: [[1, 3], [5, 7]], total: 10, gainDb: 0 });
const m = (de, a) => amplitude(pcm, 200, de, a);

test('la musique choisie est présente sous la voix, en boucle', () => {
  assert.equal(pcm.length, 10 * R * 4, 'le son dure le montage');
  assert.ok(m(0.2, 0.8) > 0.1, `musique au début : ${m(0.2, 0.8)}`);
  assert.ok(m(3.6, 4.4) > 0.1, `musique après la fin du fichier (boucle) : ${m(3.6, 4.4)}`);
  assert.ok(amplitude(pcm, 1000, 1.5, 2.5) > 0.1, 'la voix reste là');
});

test('pendant la parole, la musique descend à 0,35 fois son niveau hors parole', () => {
  const r = m(1.5, 2.5) / m(3.6, 4.4);
  assert.ok(Math.abs(r - 0.35) < 0.02, `rapport parole / pause : ${r.toFixed(3)}`);
  assert.ok(Math.abs(m(5.5, 6.5) / m(3.6, 4.4) - 0.35) < 0.02);
});

test('dans une pause, la musique remonte', () => {
  assert.ok(Math.abs(m(3.6, 4.4) / m(0.2, 0.8) - 1) < 0.02, 'pause au niveau du début');
  assert.ok(m(3.6, 4.4) > 2.5 * m(1.5, 2.5));
});

test('en fin de montage, la musique baisse jusqu’au silence', () => {
  const avant = m(7.6, 8), milieu = m(8.8, 9.2), bout = m(9.95, 10);
  assert.ok(milieu < 0.65 * avant && milieu > 0.35 * avant, `fondu : ${avant} puis ${milieu}`);
  assert.ok(bout < 0.05 * avant, `fin : ${bout}`);
});

test('gainDb règle le niveau de la musique', () => {
  const p = rendu({ paroles: [], total: 10, gainDb: -6 });
  assert.ok(Math.abs(amplitude(p, 200, 3.6, 4.4) / m(3.6, 4.4) - 0.5) < 0.02);
});

test('deux mots proches forment un seul passage, une vraie pause sépare', () => {
  assert.deepEqual(passages([[1, 1.4], [1.6, 2], [3.5, 4], [0.2, 0.5]]), [[0.2, 2], [3.5, 4]]);
  assert.deepEqual(passages([]), []);
});

test('les mots gardés sont placés dans le temps du montage', () => {
  // Rush : mots à 0–1, 2–3 (coupé), 4–5. Montage : 0–1.2 puis 4–5 du rush à partir de 1.2.
  const mots = [{ start: 0, end: 1 }, { start: 2, end: 3 }, { start: 4, end: 5 }];
  const segs = [{ srcStart: 0, srcEnd: 1.2, outStart: 0 }, { srcStart: 3.9, srcEnd: 5.1, outStart: 1.2 }];
  const l = paroles(mots, new Set([1]), segs, 2.4);
  assert.deepEqual(l.map((x) => x.map((v) => +v.toFixed(3))), [[0, 1], [1.3, 2.3]]);
});

test('niveau mesure la sonie d’un fichier en LUFS', () => {
  const fort = path.join(tmp, 'fort.wav'), faible = path.join(tmp, 'faible.wav');
  ff(['-f', 'lavfi', '-i', 'sine=f=440:d=4', fort]);
  ff(['-f', 'lavfi', '-i', 'sine=f=440:d=4,volume=-10dB', faible]);
  assert.ok(Math.abs(niveau(fort) - niveau(faible) - 10) < 0.5);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
