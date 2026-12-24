// Volume d'un rush avant le montage, et scripts embarqués dans l'exe. Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outils = fileURLToPath(new URL('../outils/', import.meta.url)), lis = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const absent = !!spawnSync('ffmpeg', ['-version']).error;

test('travail « son » : un rush fort passe, un rush faible est sous le seuil, un faux fichier rend null', { skip: absent && 'ffmpeg absent' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-son-'));
  const seuil = +lis('../ui/atelier.js').match(/SON_FAIBLE=(-\d+)/)[1];
  const mesure = (nom) => {
    const r = spawnSync(process.execPath, [path.join(outils, 'travail.mjs')], { input: JSON.stringify({ quoi: 'son', depot: d, source: { fichier: path.join(d, nom) } }), encoding: 'utf8' });
    return JSON.parse(r.stdout.trim().split('\n').at(-1).replace(/^RESULTAT /, ''));
  };
  try {
    // 45 s : deux extraits sont mesurés, seul le second a du son dans « tard ».
    for (const [nom, filtre] of [['fort.wav', 'volume=1'], ['faible.wav', 'volume=0.01'], ['tard.wav', "volume='gt(t,25)':eval=frame"]])
      assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=45', '-af', filtre, path.join(d, nom)]).status, 0);
    fs.writeFileSync(path.join(d, 'faux.mp4'), 'pas une vidéo');
    assert.ok(mesure('fort.wav') > seuil);
    assert.ok(mesure('faible.wav') < seuil);
    assert.ok(mesure('tard.wav') > seuil);
    assert.equal(mesure('faux.mp4'), null);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('chaque module importé par un script embarqué est embarqué aussi (SCRIPTS de travail.rs)', () => {
  const embarques = [...lis('../src-tauri/src/travail.rs').matchAll(/include_str!\("\.\.\/\.\.\/outils\/([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(embarques.includes('travail.mjs'));
  for (const f of embarques) for (const [, m] of lis('../outils/' + f).matchAll(/from '\.\/([^']+)'/g)) assert.ok(embarques.includes(m), `${f} importe ${m}, absent de SCRIPTS`);
});
