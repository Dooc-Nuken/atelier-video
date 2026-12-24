#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod filmcraft;
mod file;
mod nas;
mod reglages;
mod travail;

use tauri::Manager;

fn main() {
    // Lecture des vidéos : 6 à la fois au plus, les autres attendent leur tour.
    let lectures = file::File::new(6);
    let mut appli = tauri::Builder::default();
    // Un 2e double-clic sur l'exe ramène la fenêtre déjà ouverte (sauf pour un essai à côté).
    if std::env::var_os("ATELIER_ESSAI").is_none() {
        appli = appli.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(f) = app.get_webview_window("main") {
                let _ = f.unminimize();
                let _ = f.set_focus();
            }
        }));
    }
    appli
        .register_asynchronous_uri_scheme_protocol("media", move |_, req, rep| {
            lectures.lance(move || rep.respond(nas::media(&req)));
        })
        .invoke_handler(tauri::generate_handler![
            nas::liste_prises,
            nas::lire_prise,
            nas::ecrire_notes,
            nas::corriger_mot,
            nas::banque,
            nas::videos,
            travail::lancer_travail,
            travail::arreter_travail,
            nas::montrer,
            nas::scripts,
            nas::ecrire_script,
            travail::immich_liste,
            travail::immich_voir,
            travail::immich_envoyer,
            travail::choisir_rush,
            travail::son_rush,
            filmcraft::ouvrir_filmcraft,
            filmcraft::creer_filmcraft,
            reglages::lire_boutons,
            reglages::ecrire_boutons,
            reglages::lire_prereglages,
            reglages::ecrire_prereglages
        ])
        .build(tauri::generate_context!())
        .expect("Atelier vidéo n'a pas pu démarrer")
        .run(|_, e| {
            if let tauri::RunEvent::Exit = e {
                travail::arreter_travail();
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn csp_ferme_base_formulaires_et_objets() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().unwrap();
        let directives: Vec<&str> = csp.split(';').map(str::trim).collect();
        for d in ["base-uri 'none'", "form-action 'none'", "object-src 'none'"] {
            assert!(directives.contains(&d), "CSP sans « {d} » : {csp}");
        }
    }
}
