//! Un travail long à la fois (montage, points) : lance `outils/travail.mjs`, relaie son avancement, sait l'arrêter.
use crate::{filmcraft, nas};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

const SCRIPT: &str = include_str!("../../outils/travail.mjs");
/// Numéro du processus en cours.
static EN_COURS: Mutex<Option<u32>> = Mutex::new(None);

#[tauri::command(async)]
pub fn lancer_travail(app: AppHandle, nom: String, mut travail: Value) -> Result<(), String> {
    let (serie, prise) = nas::decoupe(&nom)?;
    if !filmcraft::locale(&nom)?.join("config.json").is_file() {
        return Err(format!("{prise} n'est pas sur ce PC, seulement sur le NAS."));
    }
    nas::joignable()?;
    travail["serie"] = json!(serie);
    travail["prise"] = json!(prise);
    travail["depot"] = json!(filmcraft::depot());
    travail["nas"] = json!(nas::racine());

    let mut en_cours = EN_COURS.lock().map_err(|e| e.to_string())?;
    if en_cours.is_some() {
        return Err("Un travail est déjà en cours.".into());
    }
    let dossier = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
    let script = dossier.join("travail.mjs");
    std::fs::write(&script, SCRIPT).map_err(|e| e.to_string())?;
    let mut enfant = Command::new("node")
        .arg(&script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(filmcraft::SANS_CONSOLE)
        .spawn()
        .map_err(|e| format!("Node ne se lance pas : {e}"))?;
    *en_cours = Some(enfant.id());
    drop(en_cours);
    if let Some(mut entree) = enfant.stdin.take() {
        let _ = entree.write_all(travail.to_string().as_bytes());
    }
    let sortie = enfant.stdout.take().ok_or("Pas de sortie")?;
    std::thread::spawn(move || {
        let mut fin = json!({ "erreur": "Arrêté" });
        for ligne in BufReader::new(sortie).lines().map_while(Result::ok) {
            match ligne.split_once(' ') {
                Some(("ETAPE", t)) => drop(app.emit("travail", json!({ "etape": t }))),
                Some(("RESULTAT", t)) => fin = json!({ "resultat": t, "quoi": travail["quoi"], "nom": nom }),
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
