// Style Points : photos et clips d'illustration, plein écran avec un fondu, posés sous les sous-titres.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// Fichiers possibles d'une illustration dans projet/. build.mjs nomme le proxy d'un clip « a.mov.mp4 », ou « a.mp4 » avant décembre 2026.
export const sources = (x) => x.kind === 'clip' ? [`assets/clips/${x.clip.replace(/[\\/]/g, '__')}.mp4`, `assets/clips/${path.parse(x.clip).name}.mp4`] : [x.src];

// Un mot long s'arrête au début du silence qu'il contient, comme dans build.mjs. Change `mots` et le rend.
export function recale(mots, silences) {
  for (const w of mots) if (w.end - w.start >= .6) { const s = silences.find(([a]) => a > w.start + .15 && a < w.end); if (s) w.end = s[0]; }
  return mots;
}

// Mêmes instants que build.mjs. Un schéma au même moment passe devant : l'illustration saute.
// out : temps du rush → temps du montage. trouve : illustration → son fichier, ou undefined s'il manque.
export function plansIllus({ illus, mots, out, total, schemas, trouve }) {
  const plans = illus.filter((x) => x.kind === 'photo' || x.kind === 'clip').map((x) => {
    const debut = Math.max(0, out(mots[x.from].start) - .1 - (x.debut || 0));
    return { ...x, src: trouve(x), debut, fin: Math.min(total, Math.max(debut + .4, out(mots[x.to].end) + .15 + (x.fin || 0))) };
  }).filter((x) => x.src && x.fin - x.debut >= .4 && !schemas.some((s) => s.debut < x.fin && x.debut < s.fin)).sort((a, b) => a.debut - b.debut);
  // Moins de 0,5 s entre deux : la première dure jusqu'au fondu de la suivante, le visage ne clignote pas.
  plans.forEach((x, k) => { const n = plans[k + 1]; if (n && n.debut - x.fin < .5) x.fin = Math.min(total, n.debut + .3); });
  return plans;
}

// Entrées ffmpeg à partir de la n° 2, et filtre de [0:v] à [v], sous-titres compris.
export function inserts(plans) {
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
