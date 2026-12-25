// Mots parasites français (#23) : coupés seulement quand ils sont isolés. Lancer : node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prises } from '../outils/decoupe.mjs';

// Mots horodatés : 0,3 s par mot, collés ; « / » après un mot = 0,3 s de pause.
function mots(texte) {
  let t = 0;
  return texte.split(' ').reduce((l, text) => {
    if (text === '/') t += 0.3; else { l.push({ text, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) }); t += 0.3; }
    return l;
  }, []);
}
const coupes = (texte) => {
  const w = mots(texte);
  return prises(w).cuts.filter(([, , r]) => r === 'Mot parasite').flatMap(([a, b]) => w.slice(a, b + 1).map((x) => x.text));
};

test('en début de phrase, suivis d’une pause : coupés', () => {
  assert.deepEqual(coupes('bah du coup / on commence'), ['bah', 'du', 'coup']);
});
test('en fin de phrase après une virgule ou une pause : coupés', () => {
  assert.deepEqual(coupes('on a fini, voilà.'), ['voilà.']);
  assert.deepEqual(coupes('on a fini / quoi.'), ['quoi.']);
});
test('entre deux pauses : coupé', () => {
  assert.deepEqual(coupes('on va / en fait / commencer'), ['en', 'fait']);
});
test('avec leur sens normal : gardés', () => {
  for (const phrase of ['le prix du coup de fil', 'et voilà le résultat', 'on va en fait commencer', 'voilà le résultat', 'c’est très bon.', 'tu fais quoi.', 'ce n’est pas mon genre.', 'quoi / de neuf', 'un ben / jamin']) {
    assert.deepEqual(coupes(phrase), [], phrase);
  }
});
test('un mot parasite coupé ne casse pas la phrase', () => {
  // La phrase redite en entier saute d'un bloc : le mot parasite au milieu ne l'a pas coupée en deux.
  const w = mots('je vais vous / en fait / montrer ça. je vais vous montrer ça.');
  const { choix } = prises(w);
  assert.deepEqual(choix[0].prises.map((p) => [p.a, p.b]), [[0, 6], [7, 11]]);
});
