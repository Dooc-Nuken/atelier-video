// Musique de fond sous la voix : elle baisse quand on parle, remonte dans les pauses, finit en fondu.
// Rendu par ffmpeg, voir travail.mjs. Tests : musique.test.mjs.
import { spawnSync } from 'node:child_process';

export const BAS = 0.35; // niveau de la musique pendant la parole, par rapport aux pauses (build.mjs : 0,3 à 0,4)
export const CIBLE = -14; // LUFS de la musique hors parole, comme la voix après loudnorm

// Intervalles de parole [début, fin] → passages où la musique reste basse. Moins de `ecart` s entre deux mots : même passage.
export function passages(l, ecart = 0.8) {
  const out = [];
  for (const [a, b] of [...l].sort((x, y) => x[0] - y[0])) {
    const d = out.at(-1);
    if (d && a - d[1] < ecart) d[1] = Math.max(d[1], b); else out.push([a, b]);
  }
  return out;
}

// Mots gardés du rush (transcript.json) → secondes du montage, avec les segments de build.mjs (segments.json).
export function paroles(mots, coupes, segs, total) {
  const out = (t) => { const s = segs.find((x) => t <= x.srcEnd); return s ? s.outStart + Math.max(0, t - s.srcStart) : total; };
  return mots.flatMap((w, i) => coupes.has(i) ? [] : [[out(w.start), Math.min(total, out(w.end))]]).filter(([a, b]) => b > a);
}

// Graphe ffmpeg : `voix` et `musique` (entrée bouclée avec -stream_loop -1) → mélange stéréo 48 kHz, sans étiquette de sortie.
// La musique descend en `attaque` s avant chaque passage et remonte en `relache` s après. Deux passages ne se touchent jamais.
export function sousLaVoix({ voix, musique, paroles: l, total, gainDb = 0, bas = BAS, attaque = 0.2, relache = 0.4, fondu = 2 }) {
  const f = (v) => v.toFixed(3);
  const creux = passages(l, Math.max(0.8, attaque + relache)).map(([a, b]) => `clip((t-${f(a - attaque)})/${attaque},0,1)*clip((${f(b + relache)}-t)/${relache},0,1)`);
  const gain = `(1-${1 - bas}*(${creux.join('+') || 0}))*clip((${f(total)}-t)/${fondu},0,1)`;
  const stereo = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  return `[${musique}]${stereo},atrim=end=${f(total)},volume=${gainDb.toFixed(2)}dB,volume='${gain}':eval=frame[fond];[${voix}]${stereo}[voix];[voix][fond]amix=inputs=2:duration=first:normalize=0`;
}

// Sonie intégrée d'un fichier, en LUFS.
export function niveau(fichier) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', fichier, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
  const i = parseFloat(r.stderr?.match(/"input_i"\s*:\s*"([-\d.]+)"/)?.[1]);
  if (!Number.isFinite(i)) throw new Error('Musique illisible : ' + fichier);
  return i;
}
