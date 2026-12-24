# Atelier vidéo

Appli Windows (Tauri 2) pour tourner, monter par le texte et retoucher les vidéos de `video-ia`. Sans IA payante. Lancer : double-clic sur `Atelier vidéo.exe`.

- `ui/` : interface sans framework, scripts dans le même espace global (un nom déclaré deux fois bloque tout un fichier). `relecture.js` (prises, notes, vidéo), `prises.js` (prises d'une phrase redite à comparer), `plans.js` (plans de l'aperçu, même calcul que `build.mjs`), `atelier.js` (nouveau rush, scripts et tournage, points, Immich), `reglages.js` (image, son, préréglages), `boutons.js` (boutons d'origine, icônes), `modifier.js` (éditeur de boutons).
- `src-tauri/src/` : `nas.rs` (lecture du NAS, notes, scripts, vidéos par tranches), `file.rs` (lectures vidéo, 6 à la fois au plus), `filmcraft.rs`, `reglages.rs`, `travail.rs` (lance `outils/travail.mjs`).
- `outils/` (embarqué dans l'exe) : `travail.mjs` (montage, essai en points, nouveau rush), `decoupe.mjs` (premier découpage : « coupé », hésitations, redites, script ; sans script ni « coupé », une phrase redite est « à choisir », prise par défaut au meilleur `projet/scores.json` ou la dernière ; une fin de phrase redite seule saute), `schemas.mjs` (schémas en points), `immich.mjs`, `musique.mjs` (musique sous la voix : 0,35 pendant la parole, fondu de fin), `inserts.mjs` (style Points : photos et clips sous les sous-titres), `son.mjs` (volume du rush, pour prévenir s'il est trop faible), `publication.mjs` (copie sur le NAS, reprise). Tout nouveau module s'ajoute à `SCRIPTS` dans `travail.rs`. Tests : `node --test outils/*.test.mjs tests/*.test.mjs` et `cargo test`, lancés par la CI à chaque PR.
- Prise déjà montée : « Refaire le montage » crée `prise-X-v2`, `-v3`… sur le PC et le NAS, l'ancienne n'est jamais modifiée. Nouveau rush : `video-ia/montages/prise-<titre>`.
- NAS coupé pendant la création d'une prise : le rush reste dans `video-ia/montages/prise-<titre>`, avec un fichier `.en-cours`. Relancer avec le même rush et le même titre termine la prise. Une prise abandonnée s'efface à la main. NAS coupé pendant l'envoi d'un montage : le montage reste sur le PC, lui aussi avec `.en-cours`, et part tout seul au début du prochain travail.
- Immich : rien n'est envoyé sans un clic sur « Envoyer dans Immich ».
- Choix et notes : `<prise>/notes-relecture.json` sur le NAS. Clés : `<mot>` note, `c<mot>` coupée ou gardée, `r<mot>` rognage et `i<mot>` illustration en images, `s<mot>` schéma, `p<mot>` prise gardée parmi celles à choisir, `g` image et son, `m` musique de fond (`banque/musique` du NAS, vide : aucune).
- Boutons et préréglages : `%APPDATA%\fr.dooc.ateliervideo\`. Scripts : dossier `scripts` du NAS.
- Compiler : `cargo build --release` dans `src-tauri/`, puis copier `target/release/atelier-video.exe` en `Atelier vidéo.exe`. Au premier lancement d'un exe neuf, Avast l'analyse ~15 s et peut fermer puis rouvrir la fenêtre.
- Essais sans toucher aux vrais fichiers : variables `ATELIER_NAS`, `ATELIER_VIDEO_IA`, et `ATELIER_ESSAI=1` avec `WEBVIEW2_USER_DATA_FOLDER` pour ouvrir une 2e fenêtre.
- Installeur : dans Actions, ouvrir « Installeur », cliquer sur « Run workflow », puis télécharger l'artefact et lancer le `-setup.exe`. Il s'installe sans droits admin et crée des raccourcis. Il n'est pas signé : Windows SmartScreen peut prévenir. Pour le désinstaller, utiliser les Paramètres de Windows. La désinstallation laisse les prises et les notes, et garde les boutons et préréglages si la case de suppression des données n'est pas cochée. Pour le construire en local, lancer `npx --yes @tauri-apps/cli@2.13.1 build --bundles nsis --ci -- --locked` à la racine du dépôt.

## Licence

MIT, voir `LICENSE`. L'appli s'appuie sur le dépôt [video-ia](https://github.com/Dooc-Nuken/video-ia) pour le montage.
