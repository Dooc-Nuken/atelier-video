// Travaux lancés par l'appli (embarqués dans l'exe, voir travail.rs). Aucune IA payante : ffmpeg, Parakeet, build.mjs, HyperFrames en local.
// Entrée (stdin) : { quoi, depot, nas, serie, prise, … }. Sortie : lignes « ETAPE texte », puis « RESULTAT json » ou « ERREUR texte ».
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { decoupe } from './decoupe.mjs';
import { dessinables, schema } from './schemas.mjs';
import * as immich from './immich.mjs';

const T = JSON.parse(fs.readFileSync(0, 'utf8'));
const etape = (t) => console.log('ETAPE ' + t);
const outils = path.join(T.depot, 'test-pitch', 'outils');
const HF = 'hyperframes@0.10.4';
const lireJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const ecrireJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
const vide = (d) => fs.rmSync(d, { recursive: true, force: true });

// Lance une commande, remonte son pourcentage, garde la fin du journal pour l'erreur.
const lance = (cmd, args, titre, cwd = T.depot) => new Promise((ok, ko) => {
  etape(titre);
  const npx = cmd === 'npx';
  const p = spawn(cmd, npx ? args.map((a) => `"${a}"`) : args, { shell: npx, windowsHide: true, cwd, env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let journal = '', vu = '';
  const lit = (d) => {
    const t = d.toString().replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
    journal = (journal + t).slice(-3000);
    const pc = [...t.matchAll(/(\d{1,3})(?:\.\d+)?\s?%/g)].at(-1)?.[1];
    if (pc && pc !== vu && +pc <= 100) { vu = pc; etape(`${titre} ${pc} %`); }
  };
  p.stdout.on('data', lit); p.stderr.on('data', lit);
  p.on('error', ko);
  p.on('close', (c) => c ? ko(new Error(`${titre} : ${journal.split('\n').find((l) => /error/i.test(l))?.trim() || journal.trim().split('\n').at(-1) || 'code ' + c}`)) : ok());
});

// ---------- Points ----------
const tAss = (t) => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const propre = (t) => t.replace(/[{}\\\n]/g, ' ').trim();
// Sous-titres et noms des schémas, style de video-ia/charte.md.
const ass = (titres, noms) => `[Script Info]
PlayResX: 1080
PlayResY: 1920
[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,OutlineColour,Bold,Spacing,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV
Style: S,Segoe UI,84,&H00F0EAE8,&H00120F0E,0,-2,1,5,0,2,60,60,430
Style: L,Segoe UI,58,&H00F0EAE8,&H00120F0E,0,-1,1,4,0,4,0,0,0
[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${titres.map((x) => `Dialogue: 0,${tAss(x.start)},${tAss(x.end)},S,,0,0,0,,${propre(x.text)}`).join('\n')}
${noms.map((x) => `Dialogue: 0,${tAss(x.start)},${tAss(x.end)},L,,0,0,0,,{\\an${x.an}\\pos(${x.x.toFixed(0)},${x.y.toFixed(0)})\\fad(200,150)}${propre(x.text)}`).join('\n')}
`;
// Volume de la voix en 54 barres, de 0 à 1.
function onde(video, debut, duree) {
  const b = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(debut), '-t', String(duree), '-i', video, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { windowsHide: true, maxBuffer: 1 << 28 }).stdout;
  const n = 54, pas = Math.max(1, Math.floor(b.length / 2 / n)), l = Array.from({ length: n }, (_, i) => { let m = 0; for (let j = 0; j < pas && (i * pas + j) * 2 + 1 < b.length; j++) m = Math.max(m, Math.abs(b.readInt16LE((i * pas + j) * 2))); return m; });
  return l.map((x) => x / (Math.max(...l) || 1));
}
// Photos et clips d'illustration, plein écran avec un fondu, posés sous les sous-titres. Entrées ffmpeg à partir de la n° 2.
function inserts(plans) {
  const entrees = [], filtres = [];
  let fond = '0:v';
  plans.forEach((p, k) => {
    const d = p.fin - p.debut, [px, py] = (p.pos || '50% 50%').split(' ').map((v) => Number.isNaN(parseFloat(v)) ? .5 : parseFloat(v) / 100);
    let vitesse = 1;
    if (p.kind === 'clip') {
      // Clip trop court pour le passage : ralenti, deux fois au plus (même règle que illus.mjs).
      const depart = p.start ?? 0, reste = +spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p.src], { encoding: 'utf8', windowsHide: true }).stdout - depart;
      vitesse = Math.max(.5, Math.min(1, reste / d));
      entrees.push('-ss', String(depart), '-t', (d * vitesse).toFixed(3), '-i', p.src);
    } else entrees.push('-loop', '1', '-framerate', '30', '-t', d.toFixed(3), '-i', p.src);
    filtres.push(`[${k + 2}:v]setpts=(PTS-STARTPTS)/${vitesse.toFixed(4)},fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:(iw-1080)*${px}:(ih-1920)*${py ?? .5},setsar=1,format=yuva420p,fade=in:d=0.2:alpha=1,fade=out:st=${Math.max(0, d - .2).toFixed(3)}:d=0.2:alpha=1,setpts=PTS+${p.debut.toFixed(3)}/TB[i${k}]`, `[${fond}][i${k}]overlay=eof_action=pass[f${k}]`);
    fond = `f${k}`;
  });
  return { entrees, filtre: [...filtres, `[${fond}]ass=titres.ass[v]`].join(';') };
}
// video : 30 i/s. bords : images où l'on peut changer de morceau. schemas : [{ debut, fin, modele, texte }] en secondes. visage : son centre, 0 à 1.
async function enPoints({ video, images, bords, schemas, plans = [], titres, visage: [vx, vy], tmp, sortie, titre }) {
  vide(tmp); fs.mkdirSync(tmp, { recursive: true });
  // Morceaux de 8 à 20 s (points.mjs garde tout en mémoire), jamais coupés au milieu d'un schéma sauf plan très long.
  const lim = [0], noms = [];
  for (const b of bords) if (b - lim.at(-1) >= 240 && images - b >= 60 && !schemas.some((s) => b > s.debut * 30 && b < s.fin * 30)) lim.push(b);
  for (let k = lim.length; k--;) { const a = lim[k], z = lim[k + 1] ?? images, parts = Math.ceil((z - a) / 600); for (let m = parts; --m > 0;) lim.splice(k + 1, 0, Math.round(a + (z - a) * m / parts)); }
  const borne = (v, max) => Math.round(Math.max(0, Math.min(max, v)));
  const cadre = `${borne(vx * 720 - 304, 112)},${borne(vy * 1280 - 440, 200)},608,1080`;
  for (const [k, a] of lim.entries()) {
    const n = (lim[k + 1] ?? images) - a, t = lim.length > 1 ? `${titre}, morceau ${k + 1} sur ${lim.length}` : titre, d0 = a / 30;
    const clip = path.join(tmp, 'clip.mkv'), mov = path.join(tmp, 'detoure.mov'), sc = path.join(tmp, `scenes${k}.mjs`), etats = [];
    for (const s of schemas.filter((s) => s.debut >= d0 - .01 && s.debut < d0 + n / 30)) {
      const bout = s.fin > images / 30 - 1, fin = bout ? images / 30 : Math.min(s.fin, d0 + n / 30), debut = Math.min(s.debut + .25, Math.max(s.debut, fin - 1.8));
      const dessin = schema(s, s.modele === 'onde' ? onde(video, s.debut, s.fin - s.debut) : null);
      etats.push({ t: debut - d0, origine: [540, 760], traits: dessin.traits }, ...(bout ? [] : [{ t: fin - d0 }])); // en fin de vidéo, le schéma reste
      for (const [x, y, an, text] of dessin.noms) if (text) noms.push({ start: Math.min(debut + .7, fin - .4), end: fin, x, y, an, text });
    }
    fs.writeFileSync(sc, `export default ${JSON.stringify({ etats })};`);
    await lance('ffmpeg', ['-v', 'error', '-y', '-ss', d0.toFixed(4), '-i', video, '-frames:v', String(n), '-an', '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280', '-c:v', 'libx264', '-crf', '16', clip], `${t} : extrait`);
    await lance('npx', ['--yes', HF, 'remove-background', clip, '-o', mov], `${t} : détourage`);
    await lance('node', [path.join(outils, 'points.mjs'), mov, path.join(tmp, `m${k}.mp4`), '--fond', '0E0F12', '--point', 'E8EAF0', '--cadre', cadre, '--scenes', sc], `${t} : dessin`);
  }
  fs.writeFileSync(path.join(tmp, 'liste.txt'), lim.map((_, k) => `file 'm${k}.mp4'`).join('\n'));
  fs.writeFileSync(path.join(tmp, 'titres.ass'), ass(titres, noms));
  const { entrees, filtre } = inserts(plans);
  await lance('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'liste.txt', '-i', video, ...entrees, '-filter_complex', filtre, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '192k', '-t', (images / 30).toFixed(3), '-movflags', '+faststart', 'fini.mp4'], `${titre} : sous-titres et son`, tmp);
  fs.renameSync(path.join(tmp, 'fini.mp4'), sortie);
  vide(tmp);
}
const visage = (cfg) => { const [x, y] = (cfg.origin || '50% 44%').split(' ').map((v) => parseFloat(v) / 100); return [cfg.recentre ? cfg.recentre / 100 : x, y]; };

// Essai sur une phrase : rien ne change dans la prise.
async function points() {
  const src = path.join(T.depot, T.serie, T.prise), cfg = lireJson(path.join(src, 'config.json')), rush = path.join(src, 'projet', cfg.rush);
  if (!fs.existsSync(rush)) throw new Error('Le rush n’est pas sur ce PC');
  const dossier = path.join(T.depot, 'test-pitch', 'essais', 'points'), tmp = path.join(dossier, '.travail'), s = Math.floor(T.debut);
  fs.mkdirSync(dossier, { recursive: true });
  const base = `${T.prise}-${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}${T.schema ? '-' + T.schema.modele : ''}`;
  let nom = base + '.mp4'; for (let n = 2; fs.existsSync(path.join(dossier, nom)); n++) nom = `${base}-${n}.mp4`;
  const ext = path.join(dossier, '.extrait.mkv'), images = Math.round(T.duree * 30);
  await lance('ffmpeg', ['-v', 'error', '-y', '-ss', String(T.debut), '-i', rush, '-t', String(T.duree + .2), '-vf', 'fps=30', '-c:v', 'libx264', '-crf', '14', '-c:a', 'pcm_s16le', ext], 'Points : extrait');
  await enPoints({ video: ext, images, bords: [], titres: T.titres, schemas: T.schema ? [{ ...T.schema, debut: 0, fin: Math.max(1, T.duree - .5) }] : [], visage: visage(cfg), tmp, sortie: path.join(dossier, nom), titre: 'Points' });
  fs.rmSync(ext, { force: true });
  return `points/${nom}`;
}

// ---------- Montage ----------
const publie = (dst, nom) => {
  const proj = path.join(dst, 'projet'), pn = path.join(T.nas, 'projets', T.serie, nom), video = path.join(dst, 'livrable', 'video.mp4');
  if (fs.existsSync(video)) { const liv = path.join(T.nas, 'livrables', `${T.serie}-${nom}`); fs.mkdirSync(liv, { recursive: true }); fs.copyFileSync(video, path.join(liv, 'video.mp4')); }
  fs.mkdirSync(path.join(pn, 'projet'), { recursive: true });
  for (const f of ['transcript.json', 'segments.json', 'silences.json']) fs.copyFileSync(path.join(proj, f), path.join(pn, 'projet', f));
  fs.copyFileSync(path.join(dst, 'config.json'), path.join(pn, 'config.json'));
};

// T.cuts, T.rognes, T.illus ({ premier mot: [debut, fin] }), T.schemas, T.style, T.image, T.son : choix faits dans l'appli.
async function montage() {
  const serie = path.join(T.depot, T.serie), src = path.join(serie, T.prise);
  // Un montage interrompu laisse « .en-cours » : on enlève ce reste.
  for (const d of fs.readdirSync(serie)) if (/^prise-.*-v\d+$/.test(d) && fs.existsSync(path.join(serie, d, '.en-cours'))) vide(path.join(serie, d));

  const cfg = lireJson(path.join(src, 'config.json'));
  if (!fs.existsSync(path.join(src, 'projet', cfg.rush))) throw new Error('Le rush n’est pas sur ce PC');
  const base = T.prise.replace(/-v\d+$/, ''), neuve = !fs.existsSync(path.join(src, 'livrable', 'video.mp4'));
  let nom = T.prise, dst = src, tete = 'Montage';
  if (!neuve) {
    // Déjà montée : nouvelle version à côté, l'ancienne n'est jamais touchée.
    let n = 2; while (fs.existsSync(path.join(serie, `${base}-v${n}`)) || fs.existsSync(path.join(T.nas, 'projets', T.serie, `${base}-v${n}`))) n++;
    nom = `${base}-v${n}`; dst = path.join(serie, nom); tete = `Version ${n}`;
    etape(`${tete} : copie`);
    fs.mkdirSync(path.join(dst, 'projet'), { recursive: true });
    fs.writeFileSync(path.join(dst, '.en-cours'), '');
    const saute = new Set([cfg.rush, 'renders', 'rendu.mp4', 'montage.mp4', 'habillage.mov', 'montage.fcproj', 'segments.json']);
    for (const e of fs.readdirSync(path.join(src, 'projet'))) if (!saute.has(e) && !e.startsWith('.')) fs.cpSync(path.join(src, 'projet', e), path.join(dst, 'projet', e), { recursive: true });
    fs.linkSync(path.join(src, 'projet', cfg.rush), path.join(dst, 'projet', cfg.rush)); // lien : le rush ne prend pas la place deux fois
    cfg.titre = `${(cfg.titre || base).replace(/ \(v\d+\)$/, '')} (v${n})`;
  }
  const proj = path.join(dst, 'projet');

  // Une illustration posée sur des mots qu'on vient de couper n'a plus de place : elle saute.
  const coupes = (l) => new Set((l || []).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
  const avant = coupes(cfg.cuts), apres = coupes(T.cuts ?? cfg.cuts);
  cfg.illus = (cfg.illus || []).filter((x) => { for (let i = x.from; i <= x.to; i++) if (apres.has(i) && !avant.has(i)) return false; return true; });
  for (const x of cfg.illus) if (T.illus?.[x.from]) [x.debut, x.fin] = T.illus[x.from];
  for (const k of ['cuts', 'rognes', 'schemas', 'style', 'image', 'son']) if (T[k]) cfg[k] = T[k];
  ecrireJson(path.join(dst, 'config.json'), cfg);

  await lance('node', [path.join(outils, 'build.mjs'), dst, '--no-filmcraft'], `${tete} : coupes et voix`);
  const video = path.join(dst, 'livrable', 'video.mp4');
  if (cfg.style === 'points') {
    const { total, segs } = lireJson(path.join(proj, 'segments.json')), mots = lireJson(path.join(proj, 'transcript.json'));
    const out = (t) => { const s = segs.find((x) => t <= x.srcEnd); return s ? s.outStart + Math.max(0, t - s.srcStart) : total; };
    const schemas = (cfg.schemas || []).filter((s) => !apres.has(s.from) && !apres.has(s.to)).map((s) => ({ ...s, debut: out(mots[s.from].start), fin: Math.min(total - .4, out(mots[s.to].start) + .5) })).filter((s) => s.fin - s.debut > .8);
    // Photos et clips : mêmes instants que build.mjs. Un schéma au même moment passe devant : l'illustration saute.
    const plans = cfg.illus.filter((x) => x.kind === 'photo' || x.kind === 'clip').map((x) => {
      const debut = Math.max(0, out(mots[x.from].start) - .1 - (x.debut || 0));
      return { ...x, src: path.join(proj, x.kind === 'clip' ? `assets/clips/${path.parse(x.clip).name}.mp4` : x.src), debut, fin: Math.min(total, Math.max(debut + .4, out(mots[x.to].end) + .15 + (x.fin || 0))) };
    }).filter((x) => x.fin - x.debut >= .4 && fs.existsSync(x.src) && !schemas.some((s) => s.debut < x.fin && x.debut < s.fin));
    plans.forEach((x, k) => { const n = plans[k + 1]; if (n && n.debut - x.fin < .5) x.fin = Math.min(total, n.debut + .3); });
    await enPoints({ plans, video: path.join(proj, 'montage.mp4'), images: Math.round(total * 30), bords: segs.slice(1).map((s) => Math.round(s.outStart * 30)), schemas, titres: lireJson(path.join(proj, 'captions.json')), visage: visage(cfg), tmp: path.join(proj, '.points'), sortie: video, titre: tete });
  } else {
    const rendu = path.join(proj, 'rendu.mp4'), fini = path.join(proj, '.video.mp4');
    await lance('npx', ['--yes', HF, 'render', proj, '-o', rendu], `${tete} : rendu`);
    await lance('ffmpeg', ['-v', 'error', '-y', '-i', rendu, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', fini], `${tete} : son`);
    fs.renameSync(fini, video);
  }
  etape(`${tete} : envoi sur le NAS`);
  publie(dst, nom);
  fs.rmSync(path.join(dst, '.en-cours'), { force: true });
  return `${T.serie}~${nom}`;
}

// ---------- Nouveau rush ----------
// T.source : { immich: id } ou { fichier: chemin }. T.titre, T.style, T.script, T.auto.
async function nouveau() {
  T.serie = 'montages';
  const serie = path.join(T.depot, T.serie), projNas = path.join(T.nas, 'projets', T.serie);
  fs.mkdirSync(serie, { recursive: true });
  for (const d of fs.readdirSync(serie)) if (fs.existsSync(path.join(serie, d, '.en-cours'))) vide(path.join(serie, d));
  const base = 'prise-' + (T.titre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-|-$/g, '').replace(/-v\d+$/, '') || 'sans-titre');
  let nom = base; for (let n = 2; fs.existsSync(path.join(serie, nom)) || fs.existsSync(path.join(projNas, nom)); n++) nom = `${base}-${n}`;
  const dst = path.join(serie, nom), proj = path.join(dst, 'projet');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(dst, '.en-cours'), '');

  let source = T.source.fichier;
  if (T.source.immich) { source = path.join(dst, 'source'); await immich.telecharge(T.source.immich, source, (pc) => etape(`Rush : copie depuis Immich ${pc} %`)); }
  const sonde = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', source], { encoding: 'utf8', windowsHide: true }).stdout || '{}');
  const v = sonde.streams?.find((s) => s.codec_type === 'video');
  if (!v || !sonde.streams.some((s) => s.codec_type === 'audio')) throw new Error('Cette vidéo n’a pas d’image ou pas de son');
  const rush = path.join(proj, 'rush.mp4');
  // L'appli lit le rush directement : H.264, 1920 px au plus. Sinon on le convertit.
  if (v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && Math.max(v.width, v.height) <= 1920 && /mp4/.test(sonde.format.format_name)) {
    if (T.source.immich) fs.renameSync(source, rush); else { etape('Rush : copie'); fs.copyFileSync(source, rush); }
  } else {
    await lance('ffmpeg', ['-v', 'error', '-y', '-i', source, '-map', '0:v:0', '-map', '0:a:0', '-vf', "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))',fps=30,format=yuv420p", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '30', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', rush], 'Rush : conversion');
    if (T.source.immich) fs.rmSync(source);
  }

  await lance('npx', ['--yes', HF, 'transcribe', rush, '-d', proj, '--engine', 'parakeet', '--language', 'fr', '--json'], 'Texte : écoute du rush');
  const mots = fs.existsSync(path.join(proj, 'transcript.json')) ? lireJson(path.join(proj, 'transcript.json')) : [];
  if (!mots.length) throw new Error('Aucune parole trouvée dans ce rush');
  fs.copyFileSync(path.join(T.depot, 'test-pitch', 'grades.json'), path.join(proj, 'grades.json'));
  ecrireJson(path.join(proj, 'hyperframes.json'), { paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } });
  ecrireJson(path.join(proj, 'meta.json'), { id: 'projet', name: 'projet' });
  const cfg = { rush: 'rush.mp4', titre: T.titre, style: T.style, script: T.script || '', cuts: [], fixes: {}, uncertain: [], keywords: [], origin: '50% 44%', lead: 0.15, tail: 0.08, illus: [] };
  const plans = () => { ecrireJson(path.join(dst, 'config.json'), cfg); return lance('node', [path.join(outils, 'build.mjs'), dst, '--no-ffmpeg', '--no-filmcraft'], 'Texte : découpage'); };
  await plans(); // écrit silences.json
  const sil = lireJson(path.join(proj, 'silences.json'));
  for (const w of mots) if (w.end - w.start >= .6) { const s = sil.find(([a]) => a > w.start + .15 && a < w.end); if (s) w.end = s[0]; }
  cfg.cuts = decoupe(mots, T.script);
  if (T.style === 'points') cfg.schemas = chiffres(mots, cfg.cuts);
  await plans();

  etape('Rush : envoi sur le NAS');
  publie(dst, nom);
  fs.copyFileSync(rush, path.join(projNas, nom, 'projet', 'rush.mp4'));
  fs.rmSync(path.join(dst, '.en-cours'));
  if (!T.auto) return `${T.serie}~${nom}`;
  T.prise = nom;
  return montage();
}
// Volume du rush en LUFS : le plus fort de deux extraits de 15 s. null si rien de mesurable.
function son() {
  const entree = T.source.immich ? immich.flux(T.source.immich) : ['-i', T.source.fichier];
  const duree = +spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', ...entree], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).stdout || 0;
  if (!duree) return null;
  const mesures = (duree > 40 ? [0.2, 0.6] : [0]).map((p) => {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(duree * p), '-t', duree > 40 ? '15' : '40', ...entree, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1 << 26 });
    return r.status ? NaN : +r.stderr.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)?.[1];
  }).filter((x) => !Number.isNaN(x));
  return mesures.length ? Math.max(...mesures) : null;
}
// Style points : un nombre dit à voix haute devient un grand chiffre en points (rien d'inventé, 6 s entre deux).
function chiffres(mots, cuts) {
  const coupe = (i) => cuts.some(([a, b]) => i >= a && i <= b), l = [];
  let libre = 2;
  mots.forEach((w, i) => {
    const t = w.text.replace(/[.,!?;:]+$/, ''), n = mots[i + 1];
    if (!/^\d/.test(t) || dessinables(t).length !== t.length || !n || coupe(i) || coupe(i + 1) || w.start < libre) return;
    let to = i + 1; while (to < mots.length - 1 && mots[to].start - w.start < 1.6 && !coupe(to + 1) && mots[to + 1].start - mots[to].end < .5) to++;
    l.push({ from: i, to, modele: 'chiffre', texte: `${t}\n${/[.!?,]$/.test(w.text) ? '' : n.text.replace(/[.,!?;:]+$/, '')}` }); libre = w.start + 6;
  });
  return l;
}

const QUOI = { montage, points, nouveau, son, 'immich-liste': immich.liste, 'immich-voir': () => immich.voir(T), 'immich-envoyer': () => immich.envoyer(T) };
try { console.log('RESULTAT ' + JSON.stringify(await QUOI[T.quoi]())); } catch (e) { console.log('ERREUR ' + e.message.replace(/\s+/g, ' ').slice(0, 400)); process.exitCode = 1; }
