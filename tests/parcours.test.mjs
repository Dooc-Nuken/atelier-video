// Gestes entre « j'ai un rush » et « la vidéo est exportée » (dans Immich), comptés sur les vrais scripts de ui/.
// Parcours courant : un rush filmé aujourd'hui, arrivé dans Immich, style et étapes habituels.
//
// | Étape                      | Avant : clics, saisie | Après : clics, saisie |
// |----------------------------|-----------------------|-----------------------|
// | Ouvrir « Nouveau montage » | 1                     | 1 (ou Ctrl+N)         |
// | Choisir le rush            | 1                     | 0 (déjà choisi)       |
// | Donner un titre            | 1 + taper             | 0 (déjà rempli)       |
// | Commencer                  | 1                     | 1 (ou Entrée)         |
// | Monter                     | 1                     | 1 (ou Ctrl+Entrée)    |
// | Fin : voir le résultat     | 1                     | 0                     |
// | Envoyer dans Immich        | 1                     | 1                     |
// | Total                      | 7 + 1 saisie          | 4, aucune saisie      |
//
// Choix offerts dans « Nouveau montage » : 9 contrôles à décider avant (rush, fichier, script, titre, 4 boutons radio,
// Commencer), 5 après (les radios sont repliés et gardent le dernier choix).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ouvreAppli, prise } from './faux-ecran.mjs';

const recent = { id: 'r1', nom: 'PXL_1.mp4', date: new Date().toISOString(), duree: 90000, vignette: '' };
const vieux = { id: 'r0', nom: 'PXL_0.mp4', date: '2020-01-01T10:00:00.000Z', duree: 90000, vignette: '' };
const envoi = (a) => a.$('#formNouveau').onsubmit({ preventDefault() {}, target: {} });

async function ouvre(a) { a.js('ACTIONS.nouveau.fait()'); await a.calme(); }

test('rush du jour → Immich : 4 clics, aucune saisie', async () => {
  const a = await ouvreAppli({ immich: [recent, vieux] });
  let clics = 0, saisies = 0;

  await ouvre(a); clics++;
  assert.equal(a.js('document.activeElement===$("#nvLancer")'), true, 'Entrée doit lancer');
  if (a.$('#nvLancer').disabled) { a.$('#nvListe').onclick({ target: { closest: () => ({ dataset: { id: 'r1', nom: recent.nom } }) } }); clics++; }
  if (!a.$('#nvTitre').value.trim()) { a.$('#nvTitre').value = 'Essai'; clics++; saisies++; }
  envoi(a); clics++; await a.calme();
  const [{ travail }] = a.appels_de('lancer_travail');
  assert.equal(travail.source.immich, 'r1');
  assert.deepEqual(Object.keys(travail.source), ['immich'], 'Rust refuse une source à plus d’une clé');

  const nom = 'montages~prise-essai';
  a.prises[nom] = prise(nom);
  await a.evenement('travail', { quoi: 'nouveau', resultat: nom, nom: '' });
  a.$('#refaire').onclick(); clics++; await a.calme();
  a.prises[nom] = prise(nom, { montee: true });
  await a.evenement('travail', { quoi: 'montage', resultat: nom, nom });
  assert.ok(a.$('#dlgFini').open);

  if (a.$('#finiEnvoyer').onclick && !a.$('#finiEnvoyer').hidden) { a.$('#finiEnvoyer').onclick(); clics++; }
  else { a.$('#finiVoir').onclick(); a.js('geste("envoyer")'); clics += 2; }
  await a.calme();
  assert.deepEqual(a.appels_de('immich_envoyer').map((x) => x.id), [nom]);
  assert.ok(!a.$('#dlgFini').open);
  assert.deepEqual({ clics, saisies }, { clics: 4, saisies: 0 });
});

test('rien n’est envoyé dans Immich sans clic, et un essai en points ne propose pas l’envoi', async () => {
  const a = await ouvreAppli();
  a.prises['montages~p'] = prise('montages~p', { montee: true });
  await a.evenement('travail', { quoi: 'montage', resultat: 'montages~p', nom: 'montages~p' });
  assert.equal(a.$('#finiEnvoyer').hidden, false);
  assert.equal(a.appels_de('immich_envoyer').length, 0);
  await a.evenement('travail', { quoi: 'points', resultat: 'points/x.mp4', nom: 'montages~p' });
  assert.equal(a.$('#finiEnvoyer').hidden, true);
});

test('un rush ancien ou déjà lancé n’est pas choisi d’office', async () => {
  const a = await ouvreAppli({ immich: [vieux] });
  await ouvre(a);
  assert.equal(a.$('#nvLancer').disabled, true);
  const b = await ouvreAppli({ immich: [recent], stockage: { lances: '["r1"]' } });
  await ouvre(b);
  assert.equal(b.$('#nvLancer').disabled, true);
});

test('script tourné il y a peu : choisi d’office, et il donne le titre', async () => {
  const scripts = [{ nom: 'Pitch', texte: 'Bonjour à tous.' }];
  const a = await ouvreAppli({ immich: [recent], scripts, stockage: { tourne: JSON.stringify({ nom: 'Pitch', quand: Date.now() }) } });
  await ouvre(a);
  assert.equal(a.$('#nvScript').value, 'Pitch');
  assert.equal(a.$('#nvTitre').value, 'Pitch');
  envoi(a); await a.calme();
  assert.equal(a.appels_de('lancer_travail')[0].travail.script, 'Bonjour à tous.');
});

test('un titre tapé à la main n’est pas remplacé', async () => {
  const a = await ouvreAppli({ immich: [recent] });
  await ouvre(a);
  a.$('#nvTitre').value = 'Mon titre';
  a.$('#nvListe').onclick({ target: { closest: () => ({ dataset: { id: 'r1' } }) } });
  assert.equal(a.$('#nvTitre').value, 'Mon titre');
});

test('glisser une vidéo sur la fenêtre la choisit, sans dialogue de fichier', async () => {
  const a = await ouvreAppli();
  await a.evenement('tauri://drag-drop', { paths: ['C:\\Videos\\presentation.mov'] });
  assert.ok(a.$('#dlgNouveau').open);
  assert.equal(a.$('#nvLancer').disabled, false);
  assert.equal(a.$('#nvTitre').value, 'presentation');
  envoi(a); await a.calme();
  assert.deepEqual({ ...a.appels_de('lancer_travail')[0].travail.source }, { fichier: 'C:\\Videos\\presentation.mov' });
  assert.equal(a.appels_de('choisir_rush').length, 0);
});

test('le dernier style et les dernières étapes sont repris', async () => {
  const a = await ouvreAppli({ immich: [recent], stockage: { style: 'points', mode: 'auto' } });
  await ouvre(a);
  envoi(a); await a.calme();
  const [{ travail }] = a.appels_de('lancer_travail');
  assert.equal(travail.style, 'points');
  assert.equal(travail.auto, true);
  assert.match(a.$('#nvResume').textContent, /Points.*automatique/);
});

test('Ctrl+N ouvre « Nouveau montage », Ctrl+Entrée monte', async () => {
  const a = await ouvreAppli();
  await a.touche('n', { ctrlKey: true });
  assert.ok(a.$('#dlgNouveau').open);
  a.$('#dlgNouveau').close();
  const nom = 'montages~p';
  a.prises[nom] = prise(nom);
  await a.js(`charge("${nom}")`); await a.calme();
  await a.touche('Enter', { ctrlKey: true });
  assert.equal(a.appels_de('lancer_travail')[0].travail.quoi, 'montage');
});

test('phrases à choisir : la première est sélectionnée et la barre le dit', async () => {
  const a = await ouvreAppli();
  const nom = 'montages~p';
  a.prises[nom] = prise(nom, { choix: [{ prises: [{ a: 1, b: 1 }, { a: 2, b: 2 }], garde: 1 }] });
  await a.evenement('travail', { quoi: 'nouveau', resultat: nom, nom: '' });
  assert.equal(a.js('actif'), 1);
  assert.match(a.$('#changesTexte').textContent, /1 phrase à choisir.*Monter/);
});

test('les boutons radio sont repliés dans « Nouveau montage »', () => {
  const html = readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  const dlg = html.slice(html.indexOf('id="dlgNouveau"'), html.indexOf('id="dlgScripts"'));
  assert.doesNotMatch(dlg.replace(/<details[\s\S]*<\/details>/, ''), /type="radio"/);
});

test('Ctrl+Entrée pendant la saisie d’une note ne lance pas le montage', async () => {
  const a = await ouvreAppli();
  a.prises['montages~p'] = prise('montages~p');
  await a.js('charge("montages~p")'); await a.calme();
  a.document.activeElement = { tagName: 'TEXTAREA', blur() {} };
  await a.touche('Enter', { ctrlKey: true });
  assert.equal(a.appels_de('lancer_travail').length, 0);
});

test('avant la liste des scripts, Entrée ne lance pas un montage sans script', async () => {
  const scripts = [{ nom: 'Pitch', texte: 'Bonjour à tous.' }];
  const a = await ouvreAppli({ immich: [recent], scripts, stockage: { tourne: JSON.stringify({ nom: 'Pitch', quand: Date.now() }) } });
  a.retenus.add('scripts');
  await ouvre(a);
  assert.equal(a.$('#nvLancer').disabled, true);
  envoi(a); await a.calme();
  assert.equal(a.appels_de('lancer_travail').length, 0);
});

test('l’heure d’un rush Immich est celle de la prise de vue, pas décalée par le fuseau', async () => {
  const avant = process.env.TZ;
  process.env.TZ = 'Europe/Paris';
  try {
    const a = await ouvreAppli({ immich: [{ ...vieux, date: '2026-07-14T15:30:00.000Z' }] });
    await ouvre(a);
    assert.match(a.$('#nvListe').innerHTML, /15:30/);
  } finally { if (avant === undefined) delete process.env.TZ; else process.env.TZ = avant; }
});
