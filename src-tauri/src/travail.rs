//! Un travail long à la fois (montage, points, nouveau rush) : lance `outils/travail.mjs`, relaie son avancement, sait l'arrêter.
//! Les demandes courtes à Immich passent par le même script, sans attendre.
use crate::{filmcraft, nas};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

const SCRIPTS: [(&str, &str); 8] = [
    ("travail.mjs", include_str!("../../outils/travail.mjs")),
    ("decoupe.mjs", include_str!("../../outils/decoupe.mjs")),
    ("schemas.mjs", include_str!("../../outils/schemas.mjs")),
    ("immich.mjs", include_str!("../../outils/immich.mjs")),
    ("musique.mjs", include_str!("../../outils/musique.mjs")),
    ("inserts.mjs", include_str!("../../outils/inserts.mjs")),
    ("son.mjs", include_str!("../../outils/son.mjs")),
    ("publication.mjs", include_str!("../../outils/publication.mjs")),
];
/// Numéro du processus en cours.
static EN_COURS: Mutex<Option<u32>> = Mutex::new(None);

/// Pose les scripts à côté des données de l'appli (une fois par lancement) et démarre Node avec la demande.
fn demarre(app: &AppHandle, demande: &Value) -> Result<Child, String> {
    static POSE: Mutex<bool> = Mutex::new(false);
    let dossier = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("outils");
    let mut pose = POSE.lock().map_err(|e| e.to_string())?;
    if !*pose {
        std::fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
        for (nom, texte) in SCRIPTS {
            std::fs::write(dossier.join(nom), texte).map_err(|e| e.to_string())?;
        }
        *pose = true;
    }
    drop(pose);
    let mut enfant = Command::new("node")
        .arg(dossier.join("travail.mjs"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(filmcraft::SANS_CONSOLE)
        .spawn()
        .map_err(|e| format!("Node ne se lance pas : {e}"))?;
    if let Some(mut entree) = enfant.stdin.take() {
        let _ = entree.write_all(demande.to_string().as_bytes());
    }
    Ok(enfant)
}

fn immich(app: &AppHandle, mut demande: Value) -> Result<Value, String> {
    demande["depot"] = json!(filmcraft::depot());
    let sortie = demarre(app, &demande)?.wait_with_output().map_err(|e| e.to_string())?;
    let texte = String::from_utf8_lossy(&sortie.stdout);
    match texte.lines().last().and_then(|l| l.split_once(' ')) {
        Some(("RESULTAT", t)) => serde_json::from_str(t).map_err(|e| e.to_string()),
        Some(("ERREUR", t)) => Err(t.into()),
        _ => Err("Immich : pas de réponse.".into()),
    }
}

#[tauri::command(async)]
pub fn immich_liste(app: AppHandle) -> Result<Value, String> {
    immich(&app, json!({ "quoi": "immich-liste" }))
}

/// Ouvre la vidéo dans Immich. Faux si elle n'y est pas.
#[tauri::command(async)]
pub fn immich_voir(app: AppHandle, id: String) -> Result<bool, String> {
    let r = immich(&app, json!({ "quoi": "immich-voir", "fichier": nas::fichier(&id)? }))?;
    let Some(url) = r.as_str() else { return Ok(false) };
    Command::new("explorer.exe").arg(url).spawn().map(|_| true).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn immich_envoyer(app: AppHandle, id: String) -> Result<Value, String> {
    let nom = id.replace('~', "-");
    let nom = nom.rsplit('/').next().unwrap_or(&nom);
    let nom = nom.rsplit_once('.').map_or(nom, |(n, _)| n);
    immich(&app, json!({ "quoi": "immich-envoyer", "fichier": nas::fichier(&id)?, "nom": nom }))
}

#[tauri::command(async)]
pub fn choisir_rush() -> Option<String> {
    rfd::FileDialog::new().set_title("Choisir un rush").add_filter("Vidéos", &["mp4", "mov", "mkv", "webm"]).pick_file().map(|f| f.to_string_lossy().into_owned())
}

/// Volume d'un rush pas encore copié, en LUFS.
#[tauri::command(async)]
pub fn son_rush(app: AppHandle, source: Value) -> Result<Value, String> {
    self::source(&source)?;
    immich(&app, json!({ "quoi": "son", "source": source }))
}

/// Lignes de la sortie de Node. Une ligne qui n'est pas en UTF-8 est convertie au mieux au lieu d'arrêter la lecture,
/// sinon Node finirait bloqué sur un tuyau plein.
fn lignes(mut sortie: impl BufRead) -> impl Iterator<Item = String> {
    let mut octets = Vec::new();
    std::iter::from_fn(move || {
        octets.clear();
        match sortie.read_until(b'\n', &mut octets) {
            Ok(0) | Err(_) => None,
            Ok(_) => Some(String::from_utf8_lossy(&octets).trim_end_matches(['\r', '\n']).to_owned()),
        }
    })
}

/// Ne laisse passer que les travaux connus. La prise vient de `nom`, jamais de l'interface.
fn valide(nom: &str, travail: &mut Value) -> Result<(), String> {
    match travail["quoi"].as_str() {
        Some("montage" | "points") => {
            let (serie, prise) = nas::decoupe(nom)?;
            travail["serie"] = json!(serie);
            travail["prise"] = json!(prise);
        }
        Some("nouveau") if nom.is_empty() => {
            source(&travail["source"])?;
            if let Some(t) = travail.as_object_mut() {
                t.remove("serie");
                t.remove("prise");
            }
        }
        _ => return Err(format!("Travail inconnu : {}", travail["quoi"])),
    }
    Ok(())
}

/// Un rush d'Immich (identifiant simple) ou une vidéo de ce PC (chemin complet, sans `..`).
fn source(source: &Value) -> Result<(), String> {
    let refus = || Err(format!("Rush refusé : {source}"));
    let Some(s) = source.as_object().filter(|s| s.len() == 1) else { return refus() };
    if let Some(id) = s.get("immich") {
        let bon = id.as_str().is_some_and(|i| !i.is_empty() && i.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        return if bon { Ok(()) } else { refus() };
    }
    let Some(f) = s.get("fichier").and_then(Value::as_str).map(std::path::Path::new) else { return refus() };
    let video = f.extension().and_then(|e| e.to_str()).is_some_and(|e| ["mp4", "mov", "mkv", "webm"].contains(&e.to_ascii_lowercase().as_str()));
    let sans_detour = f.components().all(|c| !matches!(c, std::path::Component::ParentDir));
    if f.is_absolute() && sans_detour && video && f.is_file() { Ok(()) } else { refus() }
}

/// `nom` : la prise, ou vide pour un nouveau rush.
#[tauri::command(async)]
pub fn lancer_travail(app: AppHandle, nom: String, mut travail: Value) -> Result<(), String> {
    valide(&nom, &mut travail)?;
    if !nom.is_empty() {
        let (_, prise) = nas::decoupe(&nom)?;
        if !filmcraft::locale(&nom)?.join("config.json").is_file() {
            return Err(format!("{prise} n'est pas sur ce PC, seulement sur le NAS."));
        }
    }
    nas::joignable()?;
    travail["depot"] = json!(filmcraft::depot());
    travail["nas"] = json!(nas::racine());

    let mut en_cours = EN_COURS.lock().map_err(|e| e.to_string())?;
    if en_cours.is_some() {
        return Err("Un travail est déjà en cours.".into());
    }
    let mut enfant = demarre(&app, &travail)?;
    *en_cours = Some(enfant.id());
    drop(en_cours);
    let sortie = enfant.stdout.take().ok_or("Pas de sortie")?;
    std::thread::spawn(move || {
        let mut fin = json!({ "erreur": "Arrêté" });
        for ligne in lignes(BufReader::new(sortie)) {
            match ligne.split_once(' ') {
                Some(("ETAPE", t)) => drop(app.emit("travail", json!({ "etape": t }))),
                Some(("RESULTAT", t)) => fin = json!({ "resultat": serde_json::from_str::<Value>(t).unwrap_or_default(), "quoi": travail["quoi"], "nom": nom }),
                Some(("ERREUR", t)) => fin = json!({ "erreur": t }),
                _ => {}
            }
        }
        let _ = enfant.wait();
        if let Ok(mut e) = EN_COURS.lock() {
            *e = None;
        }
        let _ = app.emit("travail", fin);
    });
    Ok(())
}

/// Arrête le travail et tout ce qu'il a lancé (ffmpeg, HyperFrames).
#[tauri::command(async)]
pub fn arreter_travail() {
    let pid = EN_COURS.lock().ok().and_then(|e| *e);
    if let Some(pid) = pid {
        let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &pid.to_string()]).creation_flags(filmcraft::SANS_CONSOLE).output();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn ligne_non_utf8_ne_bloque_pas() {
        let sortie = b"ETAPE coupe\n\xff\xfe invalide\r\nRESULTAT {\"ok\":1}\n".to_vec();
        let lues: Vec<String> = lignes(Cursor::new(sortie)).collect();
        assert_eq!(lues.len(), 3);
        assert_eq!(lues[0], "ETAPE coupe");
        assert_eq!(lues[2], "RESULTAT {\"ok\":1}");
    }

    #[test]
    fn quoi_inconnu_refuse() {
        for quoi in [json!("immich-envoyer"), json!("rm"), json!(""), json!(null), json!(3)] {
            let mut t = json!({ "quoi": quoi });
            assert!(valide("test-pitch~prise-1", &mut t).is_err(), "{quoi}");
            let mut t = json!({ "quoi": quoi, "source": { "immich": "abc" } });
            assert!(valide("", &mut t).is_err(), "{quoi}");
        }
    }

    #[test]
    fn serie_et_prise_viennent_de_decoupe() {
        for quoi in ["montage", "points"] {
            let mut t = json!({ "quoi": quoi, "serie": "..", "prise": "../../autre" });
            valide("test-pitch~prise-173349", &mut t).unwrap();
            assert_eq!(t["serie"], "test-pitch");
            assert_eq!(t["prise"], "prise-173349");
            let mut t = json!({ "quoi": quoi, "serie": "test-pitch", "prise": "prise-1" });
            assert!(valide("", &mut t).is_err(), "{quoi} sans prise");
            assert!(valide("..~prise-1", &mut t).is_err(), "{quoi} prise invalide");
        }
        let mut t = json!({ "quoi": "nouveau", "source": { "immich": "abc" }, "serie": "..", "prise": ".." });
        valide("", &mut t).unwrap();
        assert!(t.get("serie").is_none() && t.get("prise").is_none());
        assert!(valide("test-pitch~prise-1", &mut t).is_err(), "nouveau sur une prise");
    }

    #[test]
    fn source_fichier_controlee() {
        let dossier = std::env::temp_dir().join(format!("atelier-video-test-{}", std::process::id()));
        std::fs::create_dir_all(&dossier).unwrap();
        let video = dossier.join("rush.MP4");
        let texte = dossier.join("rush.txt");
        std::fs::write(&video, b"").unwrap();
        std::fs::write(&texte, b"").unwrap();
        let nouveau = |source: Value| valide("", &mut json!({ "quoi": "nouveau", "source": source }));

        assert!(nouveau(json!({ "fichier": video })).is_ok());
        assert!(nouveau(json!({ "immich": "0f8c2a1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b" })).is_ok());
        for source in [
            json!({ "fichier": texte }),
            json!({ "fichier": dossier }),
            json!({ "fichier": dossier.join("absent.mp4") }),
            json!({ "fichier": "rush.mp4" }),
            json!({ "fichier": dossier.join("..").join(dossier.file_name().unwrap()).join("rush.MP4") }),
            json!({ "fichier": 3 }),
            json!({ "fichier": video, "immich": "abc" }),
            json!({ "immich": "../../api/users" }),
            json!({ "immich": "" }),
            json!({}),
            json!("C:/rush.mp4"),
            json!(null),
        ] {
            assert!(nouveau(source.clone()).is_err(), "{source}");
        }
        std::fs::remove_dir_all(&dossier).unwrap();
    }
}
