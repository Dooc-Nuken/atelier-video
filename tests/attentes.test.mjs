// Attentes du parcours « rush → vidéo exportée » sans message à l'écran, ou avec un message figé.
// Un appel à Rust est retenu, le temps passe (les messages fugaces s'effacent), on regarde ce qui reste affiché.
//
// | Attente                                  | Avant  | Après                      |
// |------------------------------------------|--------|----------------------------|
// | Liste des vidéos d'Immich                | dite   | dite                       |
// | Ouvrir une prise (NAS)                   | muette | dite, temps écoulé         |
// | Étape de travail sans pourcentage        | figée  | temps écoulé qui avance    |
// | Fin de travail, avant « Montage prêt »   | muette | dite, temps écoulé         |
// | Envoi dans Immich                        | muette | dite, temps écoulé         |
// | Recherche dans Immich                    | muette | dite, temps écoulé         |
// | Total muettes ou figées                  | 5      | 0                          |
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ouvreAppli, prise } from './faux-ecran.mjs';

const NOM = 'montages~p';
// Ce que dooc voit : bandeaux ouverts, message en bas, chargement dans une liste.
const ecran = (a) => [
  ...['travail', 'attente'].filter((i) => !a.$('#' + i).hidden).map((i) => a.$(`#${i}Texte`).textContent),
  a.$('#toast').classList.contains('vu') ? a.$('#toast').textContent : '',
  ...['#liste', '#nvListe'].map((s) => /Chargement/.test(a.$(s).innerHTML) ? a.$(s).innerHTML : ''),
].filter(Boolean).join(' | ');

// Attend 1 min 05 et vérifie qu'un message reste, qui montre que le temps avance.
function parle(a, attendu) {
  a.passe(); a.avance(65); a.passe();
  assert.match(ecran(a), attendu);
}

async function appli() {
  const a = await ouvreAppli();
  a.prises[NOM] = prise(NOM, { montee: true });
  // index.html cache les bandeaux au départ.
  for (const i of ['travail', 'attente']) a.$('#' + i).hidden = true;
  return a;
}

test('ouvrir une prise : message tant que le NAS ne répond pas', async () => {
  const a = await appli();
  a.retenus.add('lire_prise');
  a.js(`charge("${NOM}")`); await a.calme();
  parle(a, /Ouverture de la prise… · 1 min 05/);
});

test('une étape sans pourcentage avance quand même à l’écran', async () => {
  const a = await appli();
  await a.js(`lance({quoi:'montage'},"${NOM}")`);
  await a.evenement('travail', { etape: 'Version 2 : coupes et voix' });
  parle(a, /Version 2 : coupes et voix · 1 min 05/);
});

for (const [titre, cmd, geste, attendu] of [
  ['envoi dans Immich', 'immich_envoyer', 'envoyer', /Envoi dans Immich… · 1 min 05/],
  ['recherche dans Immich', 'immich_voir', 'voir', /Recherche dans Immich… · 1 min 05/],
]) test(`${titre} : le message reste jusqu’à la réponse`, async () => {
  const a = await appli();
  a.retenus.add(cmd);
  a.js(`geste("${geste}","${NOM}")`); await a.calme();
  parle(a, attendu);
});

test('fin de travail : la relecture du NAS est dite', async () => {
  const a = await appli();
  await a.js(`lance({quoi:'montage'},"${NOM}")`);
  a.retenus.add('liste_prises');
  await a.evenement('travail', { quoi: 'montage', resultat: NOM, nom: NOM });
  parle(a, /Travail fini, relecture du NAS… · 1 min 05/);
});

test('un second clic n’envoie pas deux fois dans Immich', async () => {
  const a = await appli();
  a.retenus.add('immich_envoyer');
  a.js(`geste("envoyer","${NOM}");geste("envoyer","${NOM}")`); await a.calme();
  assert.equal(a.appels_de('immich_envoyer').length, 1);
});

test('fenêtre en arrière-plan : la barre des tâches clignote à la fin, pas après « Arrêter »', async () => {
  const a = await appli();
  a.document.hasFocus = () => false;
  await a.evenement('travail', { erreur: 'Arrêté' });
  assert.equal(a.appels_de('attention').length, 0);
  await a.evenement('travail', { quoi: 'montage', resultat: NOM, nom: NOM });
  assert.equal(a.appels_de('attention').length, 1);
});
