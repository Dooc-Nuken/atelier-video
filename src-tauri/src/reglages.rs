//! Réglages des boutons : %APPDATA%\fr.dooc.ateliervideo\boutons.json
use crate::nas::ecrire_json;
use serde_json::Value;
use std::fs;
use tauri::{AppHandle, Manager};

fn fichier(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let d = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join("boutons.json"))
}

#[tauri::command(async)]
pub fn lire_boutons(app: AppHandle) -> Result<Option<Value>, String> {
    let f = fichier(&app)?;
    if !f.is_file() {
        return Ok(None);
    }
    let texte = fs::read_to_string(&f).map_err(|e| e.to_string())?;
    serde_json::from_str(&texte).map(Some).map_err(|e| {
        // Fichier abîmé : on le garde de côté au lieu de l'écraser.
        let _ = fs::rename(&f, f.with_extension("json.abime"));
        e.to_string()
    })
}

// Pas « async » : les écritures se suivent dans l'ordre des clics.
#[tauri::command]
pub fn ecrire_boutons(app: AppHandle, reglages: Value) -> Result<(), String> {
    ecrire_json(&fichier(&app)?, &reglages)
}
