// Volume d'un rush avant son montage, mesuré par ffmpeg. entree : arguments d'entrée ffmpeg (['-i', fichier] ou immich.flux(id)).
import { spawnSync } from 'node:child_process';

// En LUFS : le plus fort de deux extraits de 15 s (le rush entier s'il est court). null si rien de mesurable.
export function volume(entree) {
  const duree = +spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', ...entree], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).stdout || 0;
  if (!duree) return null;
  const mesures = (duree > 40 ? [0.2, 0.6] : [0]).map((p) => {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(duree * p), '-t', duree > 40 ? '15' : '40', ...entree, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1 << 26 });
    return r.status === 0 ? +r.stderr.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)?.[1] : NaN;
  }).filter((x) => !Number.isNaN(x));
  return mesures.length ? Math.max(...mesures) : null;
}
