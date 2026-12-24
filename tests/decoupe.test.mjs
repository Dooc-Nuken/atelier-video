// Une fin de phrase redite seule saute, la phrase entière reste. Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prises } from '../outils/decoupe.mjs';

// Mots horodatés comme transcript.json : 0,3 s par mot, 0,8 s de silence après un point.
function mots(texte) {
  let t = 0;
  return texte.split(' ').map((text) => {
    const w = { text, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) };
    t += /[.?!]$/.test(text) ? 1.1 : 0.35;
    return w;
  });
}
const coupes = (cuts) => cuts.map(([a, b, r]) => `${a}-${b} ${r}`);
const ENTIERE = 'Trente secondes de ma voix, cinq minutes de travail.', FIN = 'Cinq minutes de travail.', SUITE = 'Merci et à bientôt tout le monde.';

test('avec script : seule la fin redite est coupée', () => {
  assert.deepEqual(coupes(prises(mots(`${ENTIERE} ${FIN} ${SUITE}`), `${ENTIERE} ${SUITE}`).cuts), ['9-12 Fin redite seule']);
});
test('avec script : la phrase entière redite après la fin seule, la dernière prise reste', () => {
  const { cuts } = prises(mots(`${ENTIERE} ${FIN} ${ENTIERE} ${SUITE}`), `${ENTIERE} ${SUITE}`);
  assert.deepEqual([...new Set(cuts.map(([a, b]) => [a, b]).flat())].sort((a, b) => a - b).filter((i) => i > 12), []);
  assert.equal(cuts[0][0], 0);
  assert.equal(cuts.at(-1)[1], 12);
});
test('sans script : seule la fin redite est coupée, rien à choisir', () => {
  const r = prises(mots(`${ENTIERE} ${FIN} ${SUITE}`));
  assert.deepEqual(coupes(r.cuts), ['9-12 Fin redite seule']);
  assert.deepEqual(r.choix, []);
});
test('sans script : une fin redite loin après reste', () => {
  assert.deepEqual(prises(mots(`${ENTIERE} Le chat dort encore ici. Un autre sujet arrive maintenant. Voilà une troisième idée neuve. On passe enfin au reste. ${FIN}`)).cuts, []);
});
test('mode tournage (« coupé » dit) : seule la fin redite est coupée', () => {
  const { cuts } = prises(mots(`Un essai pour rien. Coupé. ${ENTIERE} ${FIN} ${SUITE}`));
  assert.ok(coupes(cuts).includes('14-17 Fin redite seule'), coupes(cuts).join(' ; '));
  assert.ok(!cuts.some(([a, b]) => b >= 5 && a <= 13));
});
test('la fin redite deux fois est à choisir : la prise gardée du choix n’est pas coupée', () => {
  const { cuts, choix } = prises(mots(`${ENTIERE} ${FIN} ${FIN} ${SUITE}`));
  assert.equal(choix.length, 1);
  const g = choix[0].prises[choix[0].garde];
  assert.ok(!cuts.some(([a, b]) => a <= g.b && b >= g.a), coupes(cuts).join(' ; '));
});
test('phrase entière à choisir : la fin redite après la prise gardée saute', () => {
  const { cuts, choix } = prises(mots(`${ENTIERE} ${ENTIERE} ${FIN} ${SUITE}`));
  assert.equal(choix.length, 1);
  assert.deepEqual(coupes(cuts), ['0-8 Autre prise, à choisir', '18-21 Fin redite seule']);
});
