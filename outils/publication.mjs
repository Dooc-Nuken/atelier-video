// Copie d'une prise sur le NAS, sans jamais perdre le rush si le NAS s'éteint en route.
// « .en-cours », dans le dossier local, marque un travail pas fini. Pour un nouveau rush il contient { source, empreinte, titre, style, script, pret }.
import fs from 'node:fs';
import path from 'node:path';

const taille = (f) => fs.statSync(f, { throwIfNoEntry: false })?.size;

// Copie sous un nom provisoire, vérifie la taille, puis renomme : `vers` est entier ou n'existe pas.
export function copie(de, vers) {
  const tmp = path.join(path.dirname(vers), `.${path.basename(vers)}.partiel`);
  try {
    fs.copyFileSync(de, tmp);
    if (taille(tmp) !== taille(de)) throw new Error('copie incomplète');
    fs.renameSync(tmp, vers);
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* NAS éteint : remplacé à la prochaine copie */ } throw e; }
}

// config.json en dernier : c'est lui qui fait apparaître la prise dans l'appli.
export function publieTexte(dst, prise) {
  fs.mkdirSync(path.join(prise, 'projet'), { recursive: true });
  for (const f of ['transcript.json', 'segments.json', 'silences.json']) copie(path.join(dst, 'projet', f), path.join(prise, 'projet', f));
  copie(path.join(dst, 'config.json'), path.join(prise, 'config.json'));
}

// Nouveau rush : le rush d'abord, le texte ensuite.
export function publieRush(dst, prise) {
  const de = path.join(dst, 'projet', 'rush.mp4'), vers = path.join(prise, 'projet', 'rush.mp4');
  if (!taille(de)) throw new Error('Le rush n’est pas sur ce PC');
  if (fs.existsSync(path.join(prise, 'config.json')) && taille(vers) !== taille(de)) throw new Error('Une autre prise porte déjà ce nom sur le NAS. Le rush est conservé sur ce PC. Relancer un nouveau montage avec un autre titre.');
  try {
    if (taille(vers) !== taille(de)) {
      fs.mkdirSync(path.join(prise, 'projet'), { recursive: true });
      copie(de, vers);
    }
    publieTexte(dst, prise);
  } catch (e) { throw new Error(`La copie sur le NAS a échoué (${e.code ?? e.message}). Le rush est conservé sur ce PC. Pour finir, relancer un nouveau montage avec le même rush et le même titre.`); }
}

// Vidéo d'abord, puis les fichiers qui rendent le montage visible.
export function publieMontage(dst, nas, serie, nom) {
  const video = path.join(dst, 'livrable', 'video.mp4'), liv = path.join(nas, 'livrables', `${serie}-${nom}`);
  const prise = path.join(nas, 'projets', serie, nom);
  try {
    if (fs.existsSync(video)) { fs.mkdirSync(liv, { recursive: true }); copie(video, path.join(liv, 'video.mp4')); }
    publieTexte(dst, prise);
  } catch (e) { throw new Error(`La copie sur le NAS a échoué (${e.code ?? e.message}). Le montage est conservé sur ce PC. Il sera envoyé au début du prochain montage ou nouveau rush.`); }
}

const marque = (dst) => path.join(dst, '.en-cours');
export const lisMarque = (dst) => { try { return JSON.parse(fs.readFileSync(marque(dst), 'utf8')) || {}; } catch { return {}; } };
export const ecrisMarque = (dst, v) => fs.writeFileSync(marque(dst), JSON.stringify(v));

// Taille et date du fichier d'origine : un rush refilmé sous le même nom n'est pas le même rush. Rien pour Immich (l'identifiant suffit).
export const empreinte = (source) => { const s = source.fichier && fs.statSync(source.fichier, { throwIfNoEntry: false }); return s ? `${s.size}-${s.mtimeMs}` : ''; };
const memeSource = (m, source) => !!m.source && m.source.immich === source.immich && m.source.fichier === source.fichier && m.empreinte === empreinte(source);
// Prise pas finie faite avec le même rush et le même titre : on la termine au lieu d'en créer une autre.
export const aReprendre = (serie, source, base, baseDe) => fs.readdirSync(serie).find((d) => { const m = lisMarque(path.join(serie, d)); return m.titre && baseDe(m.titre) === base && memeSource(m, source); });

const RENDUS = new Set(['rendu.mp4', 'montage.mp4', 'habillage.mov']);
// Rushs entiers posés dans projet/ (les copies en cours ont un nom en « . »).
const rushs = (projet) => fs.existsSync(projet) ? fs.readdirSync(projet).filter((f) => /^[^.].*\.(mp4|mov|mkv|webm)$/i.test(f) && !RENDUS.has(f)) : [];

// Restes d'un travail interrompu. Un dossier ne part que s'il ne contient aucun rush, ou si c'est une version « -v2 » (son rush est
// un lien vers celui de la prise d'origine). Prise entière sur le NAS : seule la marque part. Dans le doute, NAS éteint compris, on garde.
export function nettoie(serie, nasSerie, sauf) {
  for (const d of fs.readdirSync(serie)) {
    const dst = path.join(serie, d), projet = path.join(dst, 'projet');
    if (d === sauf || !fs.existsSync(marque(dst))) continue;
    if (fs.existsSync(path.join(dst, 'livrable', 'video.mp4'))) continue;
    const lie = (f) => fs.statSync(path.join(projet, f)).nlink > 1, l = rushs(projet);
    const surNas = (f) => taille(path.join(nasSerie, d, 'projet', f)) === taille(path.join(projet, f));
    if (l.length && fs.existsSync(path.join(nasSerie, d, 'config.json')) && l.every((f) => lie(f) || surNas(f))) fs.rmSync(marque(dst), { force: true });
    else if (/-v\d+$/.test(d) ? l.every(lie) : !l.length) fs.rmSync(dst, { recursive: true, force: true });
  }
}

// Montages terminés dont l'envoi a manqué : renvoyés. Un échec garde tout et n'arrête pas le travail demandé.
// Marque avec un titre : nouveau rush pas encore sur le NAS, c'est publieRush qui le finit.
// Une version « -vN » déjà sur le NAS avec un autre config.json vient d'un autre PC : on n'écrase rien.
export function renvoie(serieLocale, nas, serie, etape) {
  for (const d of fs.readdirSync(serieLocale)) {
    const dst = path.join(serieLocale, d);
    if (!fs.existsSync(marque(dst)) || !fs.existsSync(path.join(dst, 'livrable', 'video.mp4')) || lisMarque(dst).titre) continue;
    const distant = path.join(nas, 'projets', serie, d);
    if (/-v\d+$/.test(d)) {
      try {
        if (fs.existsSync(path.join(distant, 'config.json')) &&
            fs.readFileSync(path.join(distant, 'config.json'), 'utf8') !== fs.readFileSync(path.join(dst, 'config.json'), 'utf8')) { etape(`${d} : pas envoyé, le NAS a déjà une autre version de ce nom. Le montage reste sur ce PC.`); continue; }
      } catch { continue; }
    }
    etape(`Envoi en attente : ${d}`);
    try { publieMontage(dst, nas, serie, d); fs.rmSync(marque(dst), { force: true }); } catch { etape(`${d} : envoi raté, le montage reste sur ce PC`); }
  }
}
