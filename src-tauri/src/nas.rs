//! Prises, notes et vidéos rangées sur le NAS. Même rangement que `serveur.mjs` (dépôt video-ia) :
//! projets/<série>/prise-X/{config.json,projet/}, livrables/<série>-prise-X/video.mp4.
//! L'identifiant d'une prise est « série~prise-X ».
use crate::filmcraft;
use serde_json::{json, Map, Value};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::net::{TcpStream, ToSocketAddrs};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::http::{Request, Response, StatusCode};

type Res<T> = Result<T, String>;
const NOTES: &str = "notes-relecture.json";
const TRANCHE: u64 = 4 << 20;

type Cache = Mutex<Option<(Instant, bool)>>;

/// Dernier résultat de `teste` s'il a moins de `duree`. Le verrou est tenu pendant le test : une rafale n'en fait qu'un.
fn recent(cache: &Cache, duree: Duration, teste: impl FnOnce() -> bool) -> bool {
    let Ok(mut cache) = cache.lock() else { return teste() };
    if let Some((_, resultat)) = cache.filter(|(quand, _)| quand.elapsed() < duree) {
        return resultat;
    }
    let resultat = teste();
    *cache = Some((Instant::now(), resultat));
    resultat
}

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
    let f = d.join("projet").join(rush);
    // Une version « -v2 » faite par l'appli partage le rush de la prise d'origine.
    if let Some((base, n)) = nom.rsplit_once("-v") {
        if !f.is_file() && n.parse::<u32>().is_ok() {
            return Ok(dossier(base)?.join("projet").join(rush));
        }
    }
    Ok(f)
}

/// Tout le contenu du fichier de notes, `notes` toujours présent. Fichier absent ou vide, clé absente : pas de notes.
/// Un contenu qu'on ne comprend pas reste une erreur : on ne l'écrase jamais.
fn lire_racine_notes(f: &Path) -> Res<Map<String, Value>> {
    let illisible = || format!("{} illisible", f.display());
    let t = if f.try_exists().map_err(|e| e.to_string())? { fs::read_to_string(f).map_err(|e| format!("{} : {e}", f.display()))? } else { String::new() };
    let t = t.trim_start_matches('\u{feff}').trim();
    let v = if t.is_empty() { json!({}) } else { serde_json::from_str(t).map_err(|e| format!("{} : {e}", illisible()))? };
    let Value::Object(mut racine) = v else { return Err(illisible()) };
    if racine.get("notes").is_none_or(Value::is_null) {
        racine.insert("notes".into(), json!({}));
    }
    if racine["notes"].is_object() { Ok(racine) } else { Err(illisible()) }
}

fn lire_notes(f: &Path) -> Res<Value> {
    Ok(lire_racine_notes(f)?["notes"].take())
}

/// Garde les clés posées par un autre outil. `null` efface une note.
fn changer_notes(f: &Path, nom: &str, changements: Map<String, Value>) -> Res<()> {
    let mut racine = lire_racine_notes(f)?;
    if let Some(notes) = racine["notes"].as_object_mut() {
        for (k, v) in changements {
            if v.is_null() {
                notes.remove(&k);
            } else {
                notes.insert(k, v);
            }
        }
    }
    racine.insert("prise".into(), json!(nom));
    racine.insert("cle".into(), json!("index du premier mot de la phrase"));
    ecrire_json(f, &Value::Object(racine))
}

#[tauri::command(async)]
pub fn liste_prises() -> Res<Vec<Value>> {
    joignable()?;
    let mut out = vec![];
    let projets = racine().join("projets");
    for serie in fs::read_dir(&projets).map_err(|e| format!("{} : {e}", projets.display()))?.flatten() {
        for prise in fs::read_dir(serie.path()).into_iter().flatten().flatten() {
            let nom = format!("{}~{}", serie.file_name().to_string_lossy(), prise.file_name().to_string_lossy());
            if decoupe(&nom).is_ok() && prise.path().join("config.json").is_file() {
                let cfg = lire_json(&prise.path().join("config.json")).unwrap_or_default();
                let montee = video(&nom, "rendu").is_ok_and(|f| f.is_file());
                out.push(json!({ "nom": nom, "titre": cfg["titre"], "style": cfg["style"], "montee": montee }));
            }
        }
    }
    out.sort_by_key(|p| p["nom"].to_string());
    Ok(out)
}

#[tauri::command(async)]
pub fn lire_prise(nom: String) -> Res<Value> {
    joignable()?;
    let d = dossier(&nom)?;
    let segs = d.join("projet").join("segments.json");
    let silences = lire_json(&d.join("projet").join("silences.json")).unwrap_or(json!([]));
    Ok(json!({
        "name": nom,
        "cfg": lire_json(&d.join("config.json"))?,
        "words": lire_json(&d.join("projet").join("transcript.json"))?,
        "segs": if segs.is_file() { lire_json(&segs)?["segs"].take() } else { json!([]) },
        "silences": silences,
        "notes": lire_notes(&d.join(NOTES))?,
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
    changer_notes(&dossier(&nom)?.join(NOTES), &nom, changements)
}

/// Pose `fixes[index]` dans chaque config.json et rend les corrections du premier. `None` : retour au mot entendu.
fn corrige(fichiers: &[PathBuf], index: usize, texte: Option<&str>) -> Res<Value> {
    let mut fixes = Value::Null;
    for f in fichiers {
        let mut cfg = lire_json(f)?;
        let obj = cfg.as_object_mut().ok_or_else(|| format!("{} illisible", f.display()))?;
        let liste = obj.entry("fixes").or_insert_with(|| json!({}));
        if !liste.is_object() {
            *liste = json!({});
        }
        let liste = liste.as_object_mut().unwrap();
        match texte {
            Some(t) => liste.insert(index.to_string(), json!(t)),
            None => liste.remove(&index.to_string()),
        };
        if fixes.is_null() {
            fixes = Value::Object(liste.clone());
        }
        ecrire_json(f, &cfg)?;
    }
    Ok(fixes)
}

/// Correction d'un mot des sous-titres : config.json du NAS, et la copie de ce PC (celle que lit le montage) si elle existe.
#[tauri::command(async)]
pub fn corriger_mot(nom: String, index: usize, texte: Option<String>) -> Res<Value> {
    joignable()?;
    let mut fichiers = vec![dossier(&nom)?.join("config.json")];
    let local = filmcraft::locale(&nom)?.join("config.json");
    if local.is_file() {
        fichiers.push(local);
    }
    corrige(&fichiers, index, texte.as_deref())
}

fn liste(d: PathBuf) -> Option<Vec<String>> {
    let mut l: Vec<String> = fs::read_dir(d).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| mime(f).is_some()).collect();
    l.sort();
    Some(l)
}

/// Musiques de fond : banque/musique, fichiers son seulement.
fn musiques(d: PathBuf) -> Option<Vec<String>> {
    let son = |f: &str| !f.starts_with('.') && f.rsplit_once('.').is_some_and(|(_, e)| ["mp3", "wav", "m4a", "aac", "flac", "ogg", "opus"].contains(&e.to_lowercase().as_str()));
    let mut l: Vec<String> = fs::read_dir(d).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| son(f)).collect();
    l.sort();
    Some(l)
}

fn dossier_points() -> PathBuf {
    filmcraft::depot().join("test-pitch").join("essais").join("points")
}

/// Vidéos sans texte à relire : essais en points (sur ce PC), écrans OBS, montages finis qui ne viennent pas d'une prise.
#[tauri::command(async)]
pub fn videos() -> Value {
    let film = |l: Option<Vec<String>>| -> Vec<String> {
        l.unwrap_or_default().into_iter().filter(|f| !f.starts_with("source.") && !f.starts_with('.') && mime(f).is_some_and(|m| m.starts_with("video"))).collect()
    };
    let points = film(liste(dossier_points()));
    if joignable().is_err() {
        return json!({ "points": points, "ecrans": [], "montages": [] });
    }
    let mut montages: Vec<String> = fs::read_dir(racine().join("livrables")).into_iter().flatten().flatten()
        .filter(|e| e.path().join("video.mp4").is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| !n.contains("-prise-"))
        .collect();
    montages.sort();
    json!({ "points": points, "ecrans": film(liste(racine().join("ecrans"))), "montages": montages })
}

#[tauri::command(async)]
pub fn banque() -> Res<Value> {
    joignable()?;
    Ok(json!({ "clips": liste(racine().join("banque").join("clips")), "ecrans": liste(racine().join("ecrans")), "musique": musiques(racine().join("banque").join("musique")) }))
}

/// Fichier d'une vidéo de la colonne de gauche : « série~prise » (montage, sinon rush) ou « dossier/fichier ».
pub fn fichier(id: &str) -> Res<PathBuf> {
    let f = if id.contains('~') { video(id, "rendu").ok().filter(|f| f.is_file()).map_or_else(|| video(id, "rush"), Ok)? } else { chemin(id)? };
    if f.is_file() {
        return Ok(f);
    }
    joignable()?;
    Err(format!("Fichier introuvable : {}", f.display()))
}

/// Ouvre l'explorateur avec la vidéo sélectionnée.
#[tauri::command(async)]
pub fn montrer(id: String) -> Res<()> {
    let f = fichier(&id)?.to_string_lossy().replace('/', "\\");
    std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{f}\"")).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Scripts écrits avant de tourner : scripts/<nom>.txt sur le NAS.
#[tauri::command(async)]
pub fn scripts() -> Res<Vec<Value>> {
    joignable()?;
    let mut l: Vec<(String, String)> = fs::read_dir(racine().join("scripts")).into_iter().flatten().flatten()
        .filter_map(|e| Some((e.file_name().to_string_lossy().strip_suffix(".txt")?.to_string(), fs::read_to_string(e.path()).ok()?)))
        .collect();
    l.sort();
    Ok(l.into_iter().map(|(nom, texte)| json!({ "nom": nom, "texte": texte })).collect())
}

static VERROU_SCRIPTS: Mutex<()> = Mutex::new(());

/// Windows réserve ces noms de périphériques, quelle que soit la casse ou l'extension (« nul.txt » = NUL).
fn reserve_windows(nom: &str) -> bool {
    let base = nom.split('.').next().unwrap_or(nom).trim_end().to_uppercase();
    match base.as_str() {
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" => true,
        b => b.strip_prefix("COM").or_else(|| b.strip_prefix("LPT")).is_some_and(|n| {
            let mut c = n.chars();
            matches!((c.next(), c.next()), (Some('0'..='9' | '¹' | '²' | '³'), None))
        }),
    }
}

fn verifier_nom_script(nom: &str) -> Res<()> {
    let interdit = |c: char| c.is_control() || r#"\/:*?"<>|"#.contains(c);
    if nom.trim() != nom || nom.is_empty() || nom.chars().count() > 80 || nom.starts_with('.') || nom.ends_with('.') || nom.contains(interdit) {
        return Err(r#"Nom de script refusé. Éviter \ / : * ? " < > | et le point au début ou à la fin."#.into());
    }
    if reserve_windows(nom) {
        return Err(format!("Nom de script refusé : « {nom} » est réservé par Windows (CON, PRN, AUX, NUL, COM1, LPT1…)."));
    }
    Ok(())
}

/// Sous verrou : deux écritures du même script se marcheraient dessus sur le fichier .tmp.
fn ecrire_script_dans(d: &Path, nom: &str, texte: &str) -> Res<()> {
    verifier_nom_script(nom)?;
    let _v = VERROU_SCRIPTS.lock().map_err(|e| e.to_string())?;
    let tmp = d.join(format!("{nom}.tmp"));
    fs::create_dir_all(d).and_then(|_| fs::write(&tmp, texte)).and_then(|_| fs::rename(&tmp, d.join(format!("{nom}.txt")))).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn ecrire_script(nom: String, texte: String) -> Res<()> {
    verifier_nom_script(&nom)?;
    joignable()?;
    ecrire_script_dans(&racine().join("scripts"), &nom, &texte)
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
    chemin(&percent_encoding::percent_decode_str(url).decode_utf8().map_err(|e| e.to_string())?)
}

fn chemin(p: &str) -> Res<PathBuf> {
    let parts: Vec<&str> = p.trim_matches('/').split('/').collect();
    let simple = |f: &str| !f.contains(['\\', ':']) && f != "..";
    let sur = |f: &str| simple(f) && mime(f).is_some();
    match parts[..] {
        ["prise", nom, quoi @ ("rush" | "rendu")] => video(nom, quoi),
        ["clips", f] if sur(f) => Ok(racine().join("banque").join("clips").join(f)),
        ["points", f] if sur(f) => Ok(dossier_points().join(f)),
        ["montages", d] if simple(d) => Ok(racine().join("livrables").join(d).join("video.mp4")),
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
    static CACHE: Cache = Mutex::new(None);
    media_avec(req, &CACHE, || joignable().is_ok())
}

fn media_avec(req: &Request<Vec<u8>>, cache: &Cache, teste: impl FnOnce() -> bool) -> Response<Vec<u8>> {
    let vide = |s: StatusCode| Response::builder().status(s).body(vec![]).unwrap();
    // Avant tout accès : un NAS éteint bloque ~20 s, même pour lire config.json. Seuls les essais en points sont sur ce PC.
    if !req.uri().path().starts_with("/points/") && !recent(cache, Duration::from_secs(5), teste) {
        return vide(StatusCode::SERVICE_UNAVAILABLE);
    }
    let Ok(chemin) = chemin_media(req.uri().path()) else { return vide(StatusCode::NOT_FOUND) };
    let lire = || -> std::io::Result<Response<Vec<u8>>> {
        let mut f = fs::File::open(&chemin)?;
        let taille = f.metadata()?.len();
        let type_ = mime(&chemin.to_string_lossy()).unwrap_or("application/octet-stream");
        let demande = req.headers().get("range").and_then(|h| h.to_str().ok());
        // Une vidéo n'est jamais envoyée d'un bloc (rush de 2 Go) : sans plage demandée, on envoie la première tranche.
        let demande = demande.or(type_.starts_with("video").then_some("bytes=0-"));
        let r = Response::builder().header("Content-Type", type_).header("Accept-Ranges", "bytes").header("Access-Control-Allow-Origin", "http://tauri.localhost");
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
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn dossier_notes() -> PathBuf {
        let d = std::env::temp_dir().join(format!("atelier-notes-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn requete(url: &str) -> Request<Vec<u8>> {
        Request::builder().uri(url).body(vec![]).unwrap()
    }

    #[test]
    fn media_refuse_le_nas_avant_de_resoudre_la_prise() {
        let cache = Mutex::new(None);
        let appels = AtomicUsize::new(0);
        let rep = media_avec(&requete("/prise/inconnue~prise-1/rush"), &cache, || {
            appels.fetch_add(1, Ordering::SeqCst);
            false
        });
        assert_eq!(rep.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert!(rep.body().is_empty());
        assert_eq!(appels.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn points_ne_controle_pas_le_nas() {
        let cache = Mutex::new(None);
        let rep = media_avec(&requete("/points/inexistant.mp4"), &cache, || panic!("contrôle inattendu"));
        assert_eq!(rep.status(), StatusCode::NOT_FOUND);
        assert!(cache.lock().unwrap().is_none());
    }

    #[test]
    fn joignabilite_est_gardee_jusqua_expiration() {
        let cache = Mutex::new(None);
        let appels = AtomicUsize::new(0);
        let teste = || { appels.fetch_add(1, Ordering::SeqCst); true };
        assert!(recent(&cache, Duration::from_millis(30), teste));
        assert!(recent(&cache, Duration::from_millis(30), || panic!("cache expiré trop tôt")));
        *cache.lock().unwrap() = Some((Instant::now() - Duration::from_millis(31), true));
        assert!(recent(&cache, Duration::from_millis(30), || { appels.fetch_add(1, Ordering::SeqCst); true }));
        assert_eq!(appels.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn echec_de_joignabilite_est_aussi_garde() {
        let cache = Mutex::new(None);
        let appels = AtomicUsize::new(0);
        assert!(!recent(&cache, Duration::from_secs(5), || { appels.fetch_add(1, Ordering::SeqCst); false }));
        assert!(!recent(&cache, Duration::from_secs(5), || panic!("échec non gardé")));
        assert_eq!(appels.load(Ordering::SeqCst), 1);
    }

    fn changements(paires: &[(&str, Value)]) -> Map<String, Value> {
        paires.iter().map(|(k, v)| ((*k).to_string(), v.clone())).collect()
    }

    #[test]
    fn notes_absentes_nulles_ou_vides_sont_vides() {
        let d = dossier_notes();
        let f = d.join(NOTES);
        assert_eq!(lire_notes(&f).unwrap(), json!({}));
        for contenu in [r#"{}"#, r#"{"notes":null}"#, "", "   \n\t"] {
            fs::write(&f, contenu).unwrap();
            assert_eq!(lire_notes(&f).unwrap(), json!({}), "{contenu:?}");
        }
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn notes_incomprehensibles_sont_refusees() {
        let d = dossier_notes();
        let f = d.join(NOTES);
        for contenu in ["{", "[]", r#"{"notes":[]}"#, r#"{"notes":"texte"}"#] {
            fs::write(&f, contenu).unwrap();
            let erreur = lire_notes(&f).unwrap_err();
            assert!(erreur.contains(&format!("{} illisible", f.display())), "{erreur}");
            assert!(changer_notes(&f, "serie~prise-1", changements(&[("1", json!("x"))])).is_err());
            assert_eq!(fs::read_to_string(&f).unwrap(), contenu, "fichier écrasé");
        }
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn ecriture_relecture_effacement_et_autres_cles() {
        let d = dossier_notes();
        let f = d.join(NOTES);
        fs::write(&f, r#"{"outil":"conservé","autre":{"x":1},"notes":{"2":"ancien"}}"#).unwrap();
        changer_notes(&f, "serie~prise-1", changements(&[("3", json!("nouveau"))])).unwrap();
        assert_eq!(lire_notes(&f).unwrap(), json!({ "2": "ancien", "3": "nouveau" }));
        let contenu = lire_json(&f).unwrap();
        assert_eq!(contenu["prise"], "serie~prise-1");
        assert_eq!(contenu["cle"], "index du premier mot de la phrase");
        assert_eq!(contenu["outil"], "conservé");
        assert_eq!(contenu["autre"], json!({"x": 1}));
        changer_notes(&f, "serie~prise-1", changements(&[("2", Value::Null)])).unwrap();
        assert_eq!(lire_notes(&f).unwrap(), json!({ "3": "nouveau" }));
        let _ = fs::remove_dir_all(d);
    }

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

    #[test]
    fn noms_de_script_reserves() {
        for n in ["CON", "con", "Prn", "AUX", "NUL", "COM1", "com9", "LPT1", "COM0", "LPT¹", "CONIN$", "CONOUT$", "NUL.brouillon", "con .txt"] {
            assert!(verifier_nom_script(n).is_err(), "{n}");
        }
        for n in ["Console", "NULLE", "COM10", "Mon script", "lpt", "aux champs"] {
            assert!(verifier_nom_script(n).is_ok(), "{n}");
        }
    }

    #[test]
    fn ecriture_de_script_sous_verrou() {
        let d = std::env::temp_dir().join(format!("atelier-scripts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let garde = VERROU_SCRIPTS.lock().unwrap();
        let fil = {
            let d = d.clone();
            std::thread::spawn(move || ecrire_script_dans(&d, "essai", "texte"))
        };
        std::thread::sleep(Duration::from_millis(200));
        assert!(!d.join("essai.txt").exists(), "écriture faite sans attendre le verrou");
        drop(garde);
        fil.join().unwrap().unwrap();
        assert_eq!(fs::read_to_string(d.join("essai.txt")).unwrap(), "texte");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn musiques_de_la_banque() {
        let d = std::env::temp_dir().join(format!("atelier-musique-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        for f in ["calme.mp3", "Vif.WAV", "clip.mp4", ".cache.mp3", "notes.txt", "piano.m4a"] {
            fs::write(d.join(f), "").unwrap();
        }
        assert_eq!(musiques(d.clone()), Some(vec!["Vif.WAV".to_string(), "calme.mp3".into(), "piano.m4a".into()]));
        fs::remove_dir_all(&d).unwrap();
        assert_eq!(musiques(d), None);
    }

    fn essai(nom: &str, cfg: &Value) -> PathBuf {
        let d = std::env::temp_dir().join(format!("atelier-essai-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        ecrire_json(&d.join("config.json"), cfg).unwrap();
        d
    }

    #[test]
    fn correction_dans_config() {
        let nas = essai("nas", &json!({ "rush": "rush.mp4", "fixes": { "2": "Dooc" } }));
        let pc = essai("pc", &json!({ "rush": "rush.mp4", "fixes": {}, "cuts": [[0, 1, "raté"]] }));
        let fichiers = [nas.join("config.json"), pc.join("config.json")];

        let fixes = corrige(&fichiers, 7, Some("Tauri")).unwrap();
        assert_eq!(fixes, json!({ "2": "Dooc", "7": "Tauri" }));
        assert_eq!(lire_json(&fichiers[0]).unwrap()["fixes"]["7"], "Tauri");
        // La copie du PC, celle que lit le montage, reçoit la même correction sans rien perdre d'autre.
        let local = lire_json(&fichiers[1]).unwrap();
        assert_eq!(local["fixes"]["7"], "Tauri");
        assert_eq!(local["cuts"], json!([[0, 1, "raté"]]));

        // Texte vide : build.mjs retire le mot des sous-titres. Rien : retour au mot entendu.
        corrige(&fichiers, 7, Some("")).unwrap();
        assert_eq!(lire_json(&fichiers[1]).unwrap()["fixes"]["7"], "");
        assert_eq!(corrige(&fichiers, 7, None).unwrap(), json!({ "2": "Dooc" }));
        let _ = (fs::remove_dir_all(nas), fs::remove_dir_all(pc));
    }

    #[test]
    fn correction_sans_fixes() {
        let d = essai("sans", &json!({ "rush": "rush.mp4" }));
        assert_eq!(corrige(&[d.join("config.json")], 0, Some("Salut")).unwrap(), json!({ "0": "Salut" }));
        let _ = fs::remove_dir_all(d);
    }
}
