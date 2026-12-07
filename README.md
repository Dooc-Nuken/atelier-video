# Atelier vidéo

Appli Windows (Tauri 2) pour relire les montages de `video-ia`. Lancer : double-clic sur `Atelier vidéo.exe`.

- `ui/` : interface sans framework. `relecture.js` (prises, notes, vidéo), `boutons.js` (boutons d'origine, icônes), `modifier.js` (éditeur de boutons).
- `src-tauri/src/` : `nas.rs` (lecture du NAS, notes, vidéos par tranches), `filmcraft.rs`, `reglages.rs`.
- Notes : `<prise>/notes-relecture.json` sur le NAS. Boutons : `%APPDATA%\fr.dooc.ateliervideo\boutons.json`.
- Compiler : `cargo build --release` dans `src-tauri/`, puis copier `target/release/atelier-video.exe` en `Atelier vidéo.exe`. Au premier lancement d'un exe neuf, Avast l'analyse ~15 s et peut fermer puis rouvrir la fenêtre.
- Essais sans toucher aux vrais fichiers : variables `ATELIER_NAS` et `ATELIER_VIDEO_IA`.
