// Travaux longs lancés par l'appli (embarqué dans l'exe, voir travail.rs). Aucune IA payante : ffmpeg, build.mjs, HyperFrames en local.
// Entrée (stdin) : { quoi: 'montage' | 'points', depot, nas, serie, prise, … }. Sortie : lignes « ETAPE texte », puis « RESULTAT nom ».
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const T = JSON.parse(fs.readFileSync(0, 'utf8'));
const etape = (t) => console.log('ETAPE ' + t);
const serie = path.join(T.depot, T.serie), src = path.join(serie, T.prise);
const outils = path.join(T.depot, 'test-pitch', 'outils');
const HF = 'hyperframes@0.10.4';
const lireJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// Lance une commande, remonte son pourcentage, garde la fin du journal pour l'erreur.
const lance = (cmd, args, titre) => new Promise((ok, ko) => {
  etape(titre);
  const npx = cmd === 'npx';
  const p = spawn(cmd, npx ? args.map((a) => `"${a}"`) : args, { shell: npx, windowsHide: true, cwd: T.depot, env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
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

async function montage() {
  // Un montage interrompu laisse « .en-cours » : on enlève ce reste.
  for (const d of fs.readdirSync(serie)) if (/^prise-.*-v\d+$/.test(d) && fs.existsSync(path.join(serie, d, '.en-cours'))) fs.rmSync(path.join(serie, d), { recursive: true, force: true });

  // Nouvelle version à côté : l'ancienne n'est jamais touchée.
  const base = T.prise.replace(/-v\d+$/, ''), projNas = path.join(T.nas, 'projets', T.serie);
  let n = 2; while (fs.existsSync(path.join(serie, `${base}-v${n}`)) || fs.existsSync(path.join(projNas, `${base}-v${n}`))) n++;
  const nom = `${base}-v${n}`, dst = path.join(serie, nom), proj = path.join(dst, 'projet');
  const cfg = lireJson(path.join(src, 'config.json'));
  if (!fs.existsSync(path.join(src, 'projet', cfg.rush))) throw new Error('Le rush n’est pas sur ce PC');
  etape(`Version ${n} : copie`);
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(dst, '.en-cours'), '');
  const saute = new Set([cfg.rush, 'renders', 'rendu.mp4', 'montage.mp4', 'habillage.mov', 'montage.fcproj', 'segments.json']);
  for (const e of fs.readdirSync(path.join(src, 'projet'))) if (!saute.has(e) && !e.startsWith('.')) fs.cpSync(path.join(src, 'projet', e), path.join(proj, e), { recursive: true });
  fs.linkSync(path.join(src, 'projet', cfg.rush), path.join(proj, cfg.rush)); // lien : le rush ne prend pas la place deux fois

  // Une illustration posée sur des mots qu'on vient de couper n'a plus de place : elle saute.
  const coupes = (l) => new Set((l || []).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
  const avant = coupes(cfg.cuts), apres = coupes(T.cuts);
  cfg.illus = (cfg.illus || []).filter((x) => { for (let i = x.from; i <= x.to; i++) if (apres.has(i) && !avant.has(i)) return false; return true; });
  cfg.cuts = T.cuts;
  cfg.titre = `${(cfg.titre || base).replace(/ \(v\d+\)$/, '')} (v${n})`;
  fs.writeFileSync(path.join(dst, 'config.json'), JSON.stringify(cfg, null, 2));

  await lance('node', [path.join(outils, 'build.mjs'), dst, '--no-filmcraft'], `Version ${n} : coupes et voix`);
  const rendu = path.join(proj, 'rendu.mp4'), video = path.join(dst, 'livrable', 'video.mp4');
  await lance('npx', ['--yes', HF, 'render', proj, '-o', rendu], `Version ${n} : rendu`);
  await lance('ffmpeg', ['-v', 'error', '-y', '-i', rendu, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', video], `Version ${n} : son`);

  etape(`Version ${n} : envoi sur le NAS`);
  const liv = path.join(T.nas, 'livrables', `${T.serie}-${nom}`), pn = path.join(projNas, nom);
  fs.mkdirSync(liv, { recursive: true }); fs.copyFileSync(video, path.join(liv, 'video.mp4'));
  fs.mkdirSync(path.join(pn, 'projet'), { recursive: true });
  for (const f of ['transcript.json', 'segments.json', 'silences.json']) fs.copyFileSync(path.join(proj, f), path.join(pn, 'projet', f));
  fs.copyFileSync(path.join(dst, 'config.json'), path.join(pn, 'config.json'));
  fs.rmSync(path.join(dst, '.en-cours'));
  return `${T.serie}~${nom}`;
}

async function points() {
  const rush = path.join(src, 'projet', lireJson(path.join(src, 'config.json')).rush);
  if (!fs.existsSync(rush)) throw new Error('Le rush n’est pas sur ce PC');
  const dossier = path.join(T.depot, 'test-pitch', 'essais', 'points'), tmp = path.join(dossier, '.travail');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const s = Math.floor(T.debut), nom = `${T.prise}-${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}.mp4`;
  const clip = path.join(tmp, 'clip.mkv'), mov = path.join(tmp, 'detoure.mov'), fini = path.join(tmp, nom);
  await lance('ffmpeg', ['-v', 'error', '-y', '-ss', String(T.debut), '-t', String(T.duree), '-i', rush, '-vf', 'scale=720:1280,fps=30', '-c:v', 'libx264', '-crf', '16', '-c:a', 'pcm_s16le', clip], 'Points : extrait');
  await lance('npx', ['--yes', HF, 'remove-background', clip, '-o', mov], 'Points : détourage');
  await lance('node', [path.join(outils, 'points.mjs'), mov, fini, '--fond', '0E0F12', '--point', 'E8EAF0', '--cadre', '0,0,720,1280', '--audio', clip], 'Points : dessin');
  fs.renameSync(fini, path.join(dossier, nom));
  fs.rmSync(tmp, { recursive: true, force: true });
  return nom;
}

try { console.log('RESULTAT ' + await ({ montage, points })[T.quoi]()); } catch (e) { console.log('ERREUR ' + e.message.replace(/\s+/g, ' ').slice(0, 400)); process.exitCode = 1; }
