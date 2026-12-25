// Mots parasites français (#23) : couper un vrai mot est plus grave que laisser un parasite (mode automatique sans relecture).
// Lancer : node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prises } from '../outils/decoupe.mjs';

// Mots horodatés : 0,3 s par mot, collés ; « / » = 0,3 s de pause. La ponctuation reste collée à son mot.
function mots(texte) {
  let t = 0;
  return texte.replace(/ ([?!])/g, '$1').split(' ').reduce((l, text) => {
    if (text === '/') t += 0.3; else { l.push({ text, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) }); t += 0.3; }
    return l;
  }, []);
}
const coupes = (texte) => {
  const w = mots(texte);
  return prises(w).cuts.filter(([, , r]) => r === 'Mot parasite').flatMap(([a, b]) => w.slice(a, b + 1).map((x) => x.text));
};

// 40 phrases où le mot a son sens : rien ne doit sauter.
const PIEGES = [
  'Bon / appétit à tous.', 'Voilà / comment on fait.', 'Tu vois / la tour là-bas ?', 'Je ne sais pas / quoi.', 'Je te présente mon frère, Ben.',
  'Tu as le ticket ? Bon.', 'le prix du coup de fil', 'et voilà le résultat', 'Voilà comment faire.', 'c’est très bon.',
  'tu fais quoi.', 'ce n’est pas mon genre.', 'Quoi / de neuf ?', 'Ben, / viens ici.', 'Ben / est arrivé.',
  'Il en fait / trop.', 'Il / en fait / trop.', 'Le prix / du coup / de fil.', 'Du coup / de pied, il marque.', 'En fait / de sport, je marche.',
  'Tu te souviens / du coup ?', 'Voilà / mon frère.', 'Et le / voilà.', 'La clé ? Voilà.', 'C’est un / bon / restaurant.',
  'Bon / courage.', 'Bon, / mauvais, peu importe.', 'Il est / bon.', 'De là-haut, tu vois.', 'Si tu montes, / tu vois / la mer.',
  'Tu vois, / la porte est ouverte.', 'Le / genre / humain.', 'Genre / musical préféré : le jazz.', 'Devine / quoi.', 'À quoi / bon ?',
  'Tu fais, / quoi ?', 'J’ai appelé mon ami, Ben, hier.', 'Un jour, / bon / pour tous.', 'Qu’est-ce qu’il / en fait ?', 'un ben / jamin',
];
// 20 parasites isolés tels qu'on les dit : [phrase, mots attendus].
const PARASITES = [
  ['bah du coup / on commence', 'bah du coup'], ['Bah, / je sais pas.', 'Bah,'], ['Du coup, / on passe à la suite.', 'Du coup,'], ['En fait / c’est simple.', 'En fait'],
  ['Bon, / on commence.', 'Bon,'], ['Bon ben / à demain.', 'Bon ben'], ['Bon, du coup, / je lance.', 'Bon, du coup,'], ['on a fini, voilà.', 'voilà.'],
  ['c’est fou, quoi.', 'quoi.'], ['on y va, du coup.', 'du coup.'], ['c’est simple, en fait.', 'en fait.'], ['on va, en fait, commencer.', 'en fait,'],
  ['il faut, du coup, attendre.', 'du coup,'], ['un truc, genre, énorme.', 'genre,'], ['c’est, ben, compliqué.', 'ben,'], ['on va / bah / attendre.', 'bah'],
  ['Voilà.', ''], ['c’est lourd, tu vois.', ''], ['Ben / on verra.', ''], ['on va / en fait / commencer.', ''],
];

test('40 phrases pièges : aucun vrai mot coupé', () => {
  assert.equal(PIEGES.length, 40);
  assert.deepEqual(PIEGES.map((p) => [p, coupes(p)]).filter(([, c]) => c.length), []);
});
test('parasites isolés : 16 sur 20 trouvés, les 4 ambigus restent', () => {
  for (const [phrase, attendu] of PARASITES) assert.equal(coupes(phrase).join(' '), attendu, phrase);
  assert.equal(PARASITES.filter(([, a]) => a).length, 16);
});
test('un mot parasite coupé ne casse pas la phrase', () => {
  // La phrase redite en entier saute d'un bloc : le mot parasite au milieu ne l'a pas coupée en deux.
  const w = mots('je vais vous, en fait, montrer ça. je vais vous montrer ça.');
  const { choix } = prises(w);
  assert.deepEqual(choix[0].prises.map((p) => [p.a, p.b]), [[0, 6], [7, 11]]);
});

// La relecture, avec les vrais scripts de ui/.
import fs from 'node:fs';
import vm from 'node:vm';

test('un mot parasite coupé se remet seul, sans couper la phrase', () => {
  const w = mots('Bah, / je vais vous montrer.'), elements = {};
  const el = (s) => (elements[s] ??= { value: '', innerHTML: '', textContent: '', classList: { add() {}, contains: () => false }, addEventListener(t, f) { this[t] = f; }, matches: () => false });
  const ui = vm.createContext({
    document: { querySelector: el, querySelectorAll: () => [], addEventListener() {} }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    window: { __TAURI__: { core: { invoke: async () => {} }, event: { listen() {} }, window: { getCurrentWindow: () => ({ onCloseRequested() {} }) } } },
    setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {},
  });
  for (const f of ['plans.js', 'prises.js', 'relecture.js']) vm.runInContext(fs.readFileSync(new URL('../ui/' + f, import.meta.url), 'utf8'), ui, { filename: f });
  ui.prise = { name: 'p', cfg: { cuts: prises(w).cuts }, words: w, segs: [], silences: [], notes: {} };
  vm.runInContext('const COUT=0;rendBande=()=>{};schemaDe=()=>null;MODELES={};P={...prise,style:"face",phrases:analyse(prise)};recalcule();rendListe()', ui);
  const liste = () => el('#liste').innerHTML, coupes = () => vm.runInContext('cutsMontage(P.words,P.garde,P.cfg.cuts,P.cfg.choix,P.notes)', ui).length;
  const clic = () => el('#liste').click({ target: { tagName: 'BUTTON', matches: () => false, closest: (s) => (s === '[data-mot]' ? { dataset: { mot: '0' } } : null) } });
  assert.match(liste(), /data-mot="0"[^>]*>Remettre « Bah »/);
  assert.equal(coupes(), 1);
  clic();
  assert.equal(coupes(), 0);
  assert.match(liste(), /Recouper « Bah »/);
  assert.doesNotMatch(liste(), /class="w cut"|Raison : Mot parasite/);
  clic();
  assert.equal(coupes(), 1);
});
