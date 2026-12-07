# Atelier vidéo

Appli Windows (Tauri 2) pour monter par le texte les prises de `video-ia` : couper ou remettre une phrase, écouter l'aperçu, refaire le montage. Sans IA payante. Lancer : double-clic sur `Atelier vidéo.exe`.

- `ui/` : interface sans framework. `relecture.js` (prises, notes, vidéo), `boutons.js` (boutons d'origine, icônes), `modifier.js` (éditeur de boutons).
- `src-tauri/src/` : `nas.rs` (lecture du NAS, notes, vidéos par tranches), `filmcraft.rs`, `reglages.rs`, `travail.rs` (lance `outils/travail.mjs`, embarqué dans l'exe : montage et silhouette en points).
- « Refaire le montage » crée `prise-X-v2`, `-v3`… sur le PC et le NAS ; la prise d'origine n'est jamais modifiée. Rien n'est envoyé dans Immich.
- Notes : `<prise>/notes-relecture.json` sur le NAS. Boutons : `%APPDATA%\fr.dooc.ateliervideo\boutons.json`.
- Compiler : `cargo build --release` dans `src-tauri/`, puis copier `target/release/atelier-video.exe` en `Atelier vidéo.exe`. Au premier lancement d'un exe neuf, Avast l'analyse ~15 s et peut fermer puis rouvrir la fenêtre.
- Essais sans toucher aux vrais fichiers : variables `ATELIER_NAS`, `ATELIER_VIDEO_IA`, et `ATELIER_ESSAI=1` avec `WEBVIEW2_USER_DATA_FOLDER` pour ouvrir une 2e fenêtre.
