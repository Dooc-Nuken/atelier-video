//! Ouvre une prise dans FilmCraft, ou fabrique son `montage.fcproj` avec `build.mjs` (dépôt video-ia).
use crate::nas;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;

pub const SANS_CONSOLE: u32 = 0x0800_0000;

pub fn depot() -> PathBuf {
    std::env::var_os("ATELIER_VIDEO_IA").map_or_else(
        || PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default()).join("git").join("video-ia"),
        PathBuf::from,
    )
}

/// Copie de travail de la prise sur ce PC.
pub fn locale(nom: &str) -> Result<PathBuf, String> {
    let (serie, prise) = nas::decoupe(nom)?;
    Ok(depot().join(serie).join(prise))
}

/// Vrai si FilmCraft s'ouvre, faux si la prise n'a pas encore de projet. Le PC passe avant le NAS.
#[tauri::command(async)]
pub fn ouvrir_filmcraft(nom: String) -> Result<bool, String> {
    let mut projet = locale(&nom)?.join("projet").join("montage.fcproj");
    if !projet.is_file() {
        nas::joignable()?;
        projet = nas::dossier(&nom)?.join("projet").join("montage.fcproj");
        if !projet.is_file() {
            return Ok(false);
        }
    }
    let exe = r"C:\Program Files\ArtCraft\FilmCraft\filmcraft.exe";
    Command::new(exe).arg(&projet).spawn().map(|_| true).map_err(|e| format!("FilmCraft ne se lance pas ({exe}) : {e}"))
}

/// Refuse si le projet existe : il peut contenir des retouches faites à la main.
#[tauri::command(async)]
pub fn creer_filmcraft(nom: String) -> Result<(), String> {
    let prise = locale(&nom)?;
    let projet = prise.join("projet").join("montage.fcproj");
    if projet.exists() {
        return Err("Le projet FilmCraft existe déjà.".into());
    }
    if !prise.join("config.json").is_file() {
        return Err(format!("La prise n'est pas sur ce PC ({}).", prise.display()));
    }
    let sortie = Command::new("node")
        .arg(depot().join("test-pitch").join("outils").join("build.mjs"))
        .arg(&prise)
        .current_dir(depot())
        .creation_flags(SANS_CONSOLE)
        .output()
        .map_err(|e| format!("Node ne se lance pas : {e}"))?;
    if sortie.status.success() && projet.is_file() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&sortie.stderr);
    let ligne = err.lines().find(|l| l.contains("Error")).or(err.lines().last()).unwrap_or("sans message");
    Err(format!("build.mjs a échoué : {ligne}"))
}
