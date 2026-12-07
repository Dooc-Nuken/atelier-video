#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod filmcraft;
mod nas;
mod reglages;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        // Un 2e double-clic sur l'exe ramène la fenêtre déjà ouverte.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(f) = app.get_webview_window("main") {
                let _ = f.unminimize();
                let _ = f.set_focus();
            }
        }))
        .register_asynchronous_uri_scheme_protocol("media", |_, req, rep| {
            std::thread::spawn(move || rep.respond(nas::media(&req)));
        })
        .invoke_handler(tauri::generate_handler![
            nas::liste_prises,
            nas::lire_prise,
            nas::ecrire_notes,
            nas::banque,
            nas::ouvrir_dossier,
            filmcraft::ouvrir_filmcraft,
            filmcraft::creer_filmcraft,
            reglages::lire_boutons,
            reglages::ecrire_boutons
        ])
        .run(tauri::generate_context!())
        .expect("Atelier vidéo n'a pas pu démarrer");
}
