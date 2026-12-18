// Ticket 11 : comparer deux prises d'une même phrase. Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { prises, decoupe } from '../outils/decoupe.mjs';

// Mots horodatés comme transcript.json : 0,3 s par mot, 0,8 s de silence après un point.
function mots(texte) {
  let t = 0;
  return texte.split(' ').map((text) => {
    const w = { text, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) };
    t += /[.?!]$/.test(text) ? 1.1 : 0.35;
    return w;
  });
}
const PHRASE = "Aujourd'hui je vous montre comment monter une vidéo.";
// Mots 0-2 : bonjour ; 3-10 : première prise ; 11-18 : seconde prise ; 19-22 : fin.
const RUSH = `Bonjour à tous. ${PHRASE} ${PHRASE} Merci et à bientôt.`;
const coupe = (cuts, i) => cuts.find(([a, b]) => i >= a && i <= b);
const garde = (cuts, a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k).every((i) => !coupe(cuts, i));
const coupee = (cuts, a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k).every((i) => coupe(cuts, i));

// La relecture : scripts classiques de l'interface, chargés comme dans index.html.
const ui = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../ui/prises.js', import.meta.url), 'utf8'), ui);
const U = (expr) => vm.runInContext(expr, ui);

test('avec script, une phrase dite deux fois : une seule prise gardée, rien à choisir', () => {
  const r = prises(mots(RUSH), `${PHRASE}\n\nMerci et à bientôt.`);
  assert.deepEqual(r.choix, []);
  assert.ok(coupee(r.cuts, 3, 10));
  assert.ok(garde(r.cuts, 11, 18));
});

test('mode tournage (« coupé » dit dans le rush) : la dernière prise, rien à choisir', () => {
  const r = prises(mots(`${PHRASE} ${PHRASE} Coupé.`));
  assert.deepEqual(r.choix, []);
  assert.ok(coupee(r.cuts, 0, 7));
  assert.ok(garde(r.cuts, 8, 15));
});

test('sans script ni « coupé » : deux prises candidates, à choisir, la dernière gardée par défaut', () => {
  const r = prises(mots(RUSH));
  assert.equal(r.choix.length, 1);
  assert.deepEqual(r.choix[0].prises.map(({ a, b }) => [a, b]), [[3, 10], [11, 18]]);
  assert.equal(r.choix[0].garde, 1);
  assert.ok(coupee(r.cuts, 3, 10));
  assert.equal(coupe(r.cuts, 3)[2], U('RAISON_PRISE'));
  assert.ok(garde(r.cuts, 11, 18));
  assert.deepEqual(decoupe(mots(RUSH)), r.cuts);
});

test('scores.json donne le meilleur score à la première : elle est gardée par défaut', () => {
  const scores = [{ from: 3, to: 10, score: 82 }, { from: 11, to: 18, score: 61 }];
  const r = prises(mots(RUSH), '', scores);
  assert.equal(r.choix[0].garde, 0);
  assert.deepEqual(r.choix[0].prises.map((p) => p.score), [82, 61]);
  assert.ok(garde(r.cuts, 3, 10));
  assert.ok(coupee(r.cuts, 11, 18));
});

test('score sur une seule prise : on ne compare pas, la dernière reste', () => {
  const r = prises(mots(RUSH), '', [{ from: 3, to: 10, score: 82 }]);
  assert.equal(r.choix[0].garde, 1);
});

test('la relecture montre, pour chaque prise, texte, durée, score et une commande de lecture', () => {
  const words = mots(RUSH), scores = [{ from: 3, to: 10, score: 82 }, { from: 11, to: 18, score: 61 }];
  const g = prises(words, '', scores).choix[0];
  const l = U('lignesPrises')(g, words, {});
  assert.equal(l.length, 2);
  assert.equal(l[0].texte, PHRASE);
  assert.equal(l[0].duree, +(words[10].end - words[3].start).toFixed(1));
  assert.deepEqual([l[0].score, l[1].score], [82, 61]);
  assert.deepEqual([l[1].debut, l[1].fin], [words[11].start, words[18].end]);
  const html = U('htmlPrises')(g, words, {});
  assert.match(html, /montre comment monter/);
  assert.ok(html.includes(`${String(l[0].duree).replace('.', ',')} s`));
  assert.match(html, /82/);
  assert.equal((html.match(/data-lire="/g) || []).length, 2);
  assert.ok(html.includes(`data-lire="${words[3].start},${words[10].end}"`));
  // Sans score, rien n'est inventé.
  assert.doesNotMatch(U('htmlPrises')(prises(words).choix[0], words, {}), /score/i);
});

test('choisir la première : gardé dans les notes, puis le montage refait garde la première et coupe l’autre', () => {
  const words = mots(RUSH), { cuts, choix } = prises(words);
  const notes = {};
  const ch = U('choisitPrise')(choix[0], 0);
  Object.assign(notes, ch);
  const relu = JSON.parse(JSON.stringify(notes)); // notes-relecture.json, relu au prochain chargement
  assert.equal(U('priseChoisie')(choix[0], relu), 0);

  const gardes = new Set(words.map((_, i) => i).filter((i) => !U('motCoupe')(i, cuts, choix, relu)));
  const montage = U('cutsMontage')(words, gardes, cuts, choix, relu);
  assert.ok(garde(montage, 3, 10));
  assert.ok(coupee(montage, 11, 18));
  assert.ok(garde(montage, 0, 2) && garde(montage, 19, 22));
  // La nouvelle version se souvient du choix fait.
  assert.equal(U('choixMontage')(choix, relu)[0].garde, 0);
});

test('trois prises de la même phrase : un seul choix à trois prises, la dernière gardée', () => {
  const r = prises(mots(`${PHRASE} ${PHRASE} ${PHRASE} Merci et à bientôt.`));
  assert.equal(r.choix.length, 1);
  assert.deepEqual(r.choix[0].prises.map(({ a, b }) => [a, b]), [[0, 7], [8, 15], [16, 23]]);
  assert.equal(r.choix[0].garde, 2);
  assert.ok(coupee(r.cuts, 0, 15) && garde(r.cuts, 16, 27));
});
