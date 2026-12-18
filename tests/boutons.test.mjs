// Boutons : identifiants et couleurs échappés au rendu, couleurs invalides rejetées au chargement (#17).
// Lancer : node --test tests/boutons.test.mjs (aucune dépendance)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ui = new URL('../ui/', import.meta.url);
const lis = (f) => fs.readFileSync(new URL(f, ui), 'utf8');

// Faux DOM minimal : des zones qui gardent leur innerHTML, et un élément passe-partout pour le reste.
function bac(reglages) {
  const zones = ['haut', 'video', 'sous'].map((zone) => ({ dataset: { zone }, innerHTML: '' }));
  const partout = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : partout), set: () => true, apply: () => partout });
  const ctx = vm.createContext({
    structuredClone, console,
    document: { activeElement: null, querySelectorAll: (s) => (s === '[data-zone]' ? zones : []), querySelector: () => null, addEventListener() {}, body: partout },
    $: () => partout,
    esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    invoke: async (cmd) => (cmd === 'lire_boutons' ? reglages : null),
    toast() {}, clair: String, metVue() {}, vue: 'texte', init() {}, P: null,
  });
  vm.runInContext(lis('boutons.js'), ctx);
  // Les actions viennent de relecture.js : une action par bouton suffit ici.
  vm.runInContext('var ACTIONS=Object.fromEntries(ORIGINE.map(o=>[o.id,{nom:o.nom||o.id,fait(){}}]))', ctx);
  return { ctx, html: () => zones.map((z) => z.innerHTML).join('') };
}

test('un id avec des caractères HTML ne crée ni balise ni attribut', () => {
  const { ctx, html } = bac(null);
  vm.runInContext(`ACTIONS['x" onmouseover="alert(1)"><img src=x>']={nom:'Piège',fait(){}};
    B=[{...ORIGINE[0],id:'x" onmouseover="alert(1)"><img src=x>',action:'x" onmouseover="alert(1)"><img src=x>'}];rendBoutons()`, ctx);
  const h = html();
  assert.ok(!h.includes('<img'), h);
  assert.ok(!h.includes('" onmouseover'), h);
  assert.ok(h.includes('data-b="x&quot; onmouseover=&quot;alert(1)&quot;&gt;&lt;img src=x&gt;"'), h);
});

test('une couleur invalide en mémoire n’entre pas dans le style du bouton', () => {
  const { ctx, html } = bac(null);
  vm.runInContext(`B=[{...ORIGINE[0],couleur:'#fff;}</style><img src=x>'}];rendBoutons()`, ctx);
  const h = html();
  assert.ok(!h.includes('<img'), h);
  assert.ok(!h.includes('style='), h);
});

test('une couleur valide colore le bouton', () => {
  const { ctx, html } = bac(null);
  vm.runInContext(`B=[{...ORIGINE[0],couleur:'#8FB8DE'}];rendBoutons()`, ctx);
  assert.match(html(), /style="--c:#8FB8DE;--ct:#0E0F12"/);
});

test('au chargement des réglages, une couleur hors #rrggbb est rejetée', async () => {
  const mauvaises = ['red', '#fff', '#12345g', '#1234567', 'url(x)', '#8fb8de" onclick="x', ' #8fb8de'];
  const boutons = mauvaises.map((couleur, i) => ({ id: ['nouveau', 'scripts', 'banque', 'filmcraft', 'aide', 'copier', 'montage'][i], nom: '', icone: 'aucune', zone: 'haut', visible: true, action: ['nouveau', 'scripts', 'banque', 'filmcraft', 'aide', 'copier', 'montage'][i], couleur }));
  boutons.push({ id: 'rush', nom: '', icone: 'aucune', zone: 'video', visible: true, action: 'rush', couleur: '#8fb8de' });
  const { ctx } = bac({ version: 3, boutons, historique: [boutons] });
  vm.runInContext(lis('modifier.js'), ctx);
  await new Promise((r) => setImmediate(r));
  const couleurs = vm.runInContext('Object.fromEntries(B.map(x=>[x.id,x.couleur]))', ctx);
  for (const b of boutons.slice(0, -1)) assert.equal(couleurs[b.id], '', `couleur acceptée : ${JSON.stringify(b.couleur)}`);
  assert.equal(couleurs.rush, '#8fb8de');
  assert.ok(vm.runInContext('historique[0].every(x=>x.id==="rush"||x.couleur==="")', ctx));
});
