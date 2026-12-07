//! Prises, notes et vidéos rangées sur le NAS. Même rangement que `serveur.mjs` (dépôt video-ia) :
//! projets/<série>/prise-X/{config.json,projet/}, livrables/<série>-prise-X/video.mp4.
//! L'identifiant d'une prise est « série~prise-X ».
use serde_json::{json, Map, Value};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::http::{Request, Response, StatusCode};

type Res<T> = Result<T, String>;
const NOTES: &str = "notes-relecture.json";
const TRANCHE: u64 = 4 << 20;

pub fn racine() -> PathBuf {
    std::env::var_os("ATELIER_NAS").map_or_else(|| r"\\192.168.1.252\video-ia".into(), PathBuf::from)
}

/// Windows attend longtemps un partage éteint : on teste d'abord le port SMB.
pub fn joignable() -> Res<()> {
    let r = racine().to_string_lossy().into_owned();
    if let Some(hote) = r.strip_prefix(r"\\").and_then(|s| s.split('\\').next()) {
        let ok = (hote, 445)
            .to_socket_addrs()
            .ok()
            .and_then(|mut a| a.next())
            .is_some_and(|a| TcpStream::connect_timeout(&a, Duration::from_millis(1500)).is_ok());
        if !ok {
            return Err("NAS_ETEINT".into());
        }
    }
    Ok(())
}

/// Valide l'identifiant (pas de chemin libre) et le découpe en (série, prise).
pub fn decoupe(nom: &str) -> Res<(&str, &str)> {
    let simple = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_');
    match nom.split_once('~') {
        Some((s, p)) if simple(s) && simple(p) && p.starts_with("prise-") => Ok((s, p)),
        _ => Err(format!("Prise inconnue : {nom}")),
    }
}

pub fn dossier(nom: &str) -> Res<PathBuf> {
    let (s, p) = decoupe(nom)?;
    Ok(racine().join("projets").join(s).join(p))
}

fn lire_json(p: &Path) -> Res<Value> {
    let t = fs::read_to_string(p).map_err(|e| format!("{} : {e}", p.display()))?;
    serde_json::from_str(t.trim_start_matches('\u{feff}')).map_err(|e| format!("{} illisible : {e}", p.display()))
}

/// Écrit à côté puis remplace : une coupure ne laisse jamais un fichier à moitié écrit.
pub fn ecrire_json(p: &Path, v: &Value) -> Res<()> {
    let tmp = p.with_extension("json.tmp");
    let txt = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    fs::write(&tmp, txt)
        .and_then(|_| fs::rename(&tmp, p))
        .map_err(|e| format!("{} : {e}", p.display()))
}

fn video(nom: &str, quoi: &str) -> Res<PathBuf> {
    let (s, p) = decoupe(nom)?;
    let d = dossier(nom)?;
    if quoi == "rendu" {
        let local = d.join("livrable").join("video.mp4");
        return Ok(if local.is_file() { local } else { racine().join("livrables").join(format!("{s}-{p}")).join("video.mp4") });
    }
    let cfg = lire_json(&d.join("config.json"))?;
    let rush = cfg["rush"].as_str().and_then(|r| Path::new(r).file_name()).ok_or("Rush absent de config.json")?;
    Ok(d.join("projet").join(rush))
}

fn lire_notes(nom: &str) -> Res<Map<String, Value>> {
    let f = dossier(nom)?.join(NOTES);
    if !f.try_exists().map_err(|e| e.to_string())? {
        return Ok(Map::new());
    }
    lire_json(&f)?["notes"].as_object().cloned().ok_or_else(|| format!("{} illisible", f.display()))
}

#[tauri::command(async)]
pub fn liste_prises() -> Res<Vec<String>> {
    joignable()?;
    let mut out = vec![];
    let projets = racine().join("projets");
    for serie in fs::read_dir(&projets).map_err(|e| format!("{} : {e}", projets.display()))?.flatten() {
        for prise in fs::read_dir(serie.path()).into_iter().flatten().flatten() {
            let nom = format!("{}~{}", serie.file_name().to_string_lossy(), prise.file_name().to_string_lossy());
            if decoupe(&nom).is_ok() && prise.path().join("config.json").is_file() {
                out.push(nom);
            }
        }
    }
    out.sort();
    Ok(out)
}

#[tauri::command(async)]
pub fn lire_prise(nom: String) -> Res<Value> {
    joignable()?;
    let d = dossier(&nom)?;
    let segs = d.join("projet").join("segments.json");
    Ok(json!({
        "name": nom,
        "cfg": lire_json(&d.join("config.json"))?,
        "words": lire_json(&d.join("projet").join("transcript.json"))?,
        "segs": if segs.is_file() { lire_json(&segs)?["segs"].take() } else { json!([]) },
        "notes": lire_notes(&nom)?,
        "hasRendu": video(&nom, "rendu").is_ok_and(|f| f.is_file()),
        "hasRush": video(&nom, "rush").is_ok_and(|f| f.is_file()),
    }))
}

/// `changements` : index du premier mot de la phrase → texte, ou null pour effacer.
#[tauri::command(async)]
pub fn ecrire_notes(nom: String, changements: Map<String, Value>) -> Res<()> {
    static VERROU: Mutex<()> = Mutex::new(());
    let _v = VERROU.lock().map_err(|e| e.to_string())?;
    joignable()?;
    let mut notes = lire_notes(&nom)?;
    for (k, v) in changements {
        if v.is_null() {
            notes.remove(&k);
        } else {
            notes.insert(k, v);
        }
    }
    ecrire_json(&dossier(&nom)?.join(NOTES), &json!({ "prise": nom, "cle": "index du premier mot de la phrase", "notes": notes }))
}

#[tauri::command(async)]
pub fn banque() -> Res<Value> {
    joignable()?;
    let liste = |d: PathBuf| {
        let mut l: Vec<String> = fs::read_dir(d).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| mime(f).is_some()).collect();
        l.sort();
        Some(l)
    };
    Ok(json!({ "clips": liste(racine().join("banque").join("clips")), "ecrans": liste(racine().join("ecrans")) }))
}

#[tauri::command(async)]
pub fn ouvrir_dossier(nom: String) -> Res<()> {
    joignable()?;
    std::process::Command::new("explorer.exe").arg(dossier(&nom)?).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn mime(f: &str) -> Option<&'static str> {
    Some(match f.rsplit_once('.')?.1.to_lowercase().as_str() {
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "webm" => "video/webm",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        _ => return None,
    })
}

/// http://media.localhost/prise/<nom>/(rush|rendu), /clips/<fichier>, /ecrans/<fichier>
fn chemin_media(url: &str) -> Res<PathBuf> {
    let p = percent_encoding::percent_decode_str(url).decode_utf8().map_err(|e| e.to_string())?;
    let parts: Vec<&str> = p.trim_matches('/').split('/').collect();
    let sur = |f: &str| !f.contains(['\\', ':']) && f != ".." && mime(f).is_some();
    match parts[..] {
        ["prise", nom, quoi @ ("rush" | "rendu")] => video(nom, quoi),
        ["clips", f] if sur(f) => Ok(racine().join("banque").join("clips").join(f)),
        ["ecrans", f] if sur(f) => Ok(racine().join("ecrans").join(f)),
        _ => Err("introuvable".into()),
    }
}

/// « bytes=a-b », « bytes=a- » ou « bytes=-n » → (début, fin incluse), limité à une tranche.
fn plage(h: &str, taille: u64) -> Option<(u64, u64)> {
    let (a, b) = h.strip_prefix("bytes=")?.split_once('-')?;
    let debut = if a.is_empty() { taille.saturating_sub(b.parse().ok()?) } else { a.parse().ok()? };
    let fin = if a.is_empty() || b.is_empty() { taille.checked_sub(1)? } else { b.parse::<u64>().ok()?.min(taille.checked_sub(1)?) };
    (debut <= fin).then(|| (debut, fin.min(debut + TRANCHE - 1)))
}

pub fn media(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let vide = |s: StatusCode| Response::builder().status(s).body(vec![]).unwrap();
    let Ok(chemin) = chemin_media(req.uri().path()) else { return vide(StatusCode::NOT_FOUND) };
    let lire = || -> std::io::Result<Response<Vec<u8>>> {
        let mut f = fs::File::open(&chemin)?;
        let taille = f.metadata()?.len();
        let type_ = mime(&chemin.to_string_lossy()).unwrap_or("application/octet-stream");
        let demande = req.headers().get("range").and_then(|h| h.to_str().ok());
        // Une vidéo n'est jamais envoyée d'un bloc (rush de 2 Go) : sans plage demandée, on envoie la première tranche.
        let demande = demande.or(type_.starts_with("video").then_some("bytes=0-"));
        let r = Response::builder().header("Content-Type", type_).header("Accept-Ranges", "bytes");
        let Some(h) = demande else {
            let mut b = vec![];
            f.read_to_end(&mut b)?;
            return Ok(r.body(b).unwrap());
        };
        let Some((a, b)) = plage(h, taille) else { return Ok(vide(StatusCode::RANGE_NOT_SATISFIABLE)) };
        let mut buf = vec![0; (b - a + 1) as usize];
        f.seek(SeekFrom::Start(a))?;
        f.read_exact(&mut buf)?;
        Ok(r.status(206).header("Content-Range", format!("bytes {a}-{b}/{taille}")).header("Content-Length", buf.len()).body(buf).unwrap())
    };
    lire().unwrap_or_else(|_| vide(StatusCode::NOT_FOUND))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plages() {
        assert_eq!(plage("bytes=0-", 100), Some((0, 99)));
        assert_eq!(plage("bytes=10-19", 100), Some((10, 19)));
        assert_eq!(plage("bytes=-5", 100), Some((95, 99)));
        assert_eq!(plage("bytes=100-", 100), None);
        assert_eq!(plage("bytes=0-", TRANCHE * 3), Some((0, TRANCHE - 1)));
    }

    #[test]
    fn noms_surs() {
        assert!(decoupe("test-pitch~prise-173349").is_ok());
        for n in ["prise-1", "..~prise-1", "a~prise-..", "a~b", r"a\b~prise-1"] {
            assert!(decoupe(n).is_err(), "{n}");
        }
        assert!(chemin_media("/clips/..%5Csecret.png").is_err());
    }
}
