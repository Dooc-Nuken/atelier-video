// Immich, par son API locale. Clé : ~/.config/immich/api-key (la même que video-ia/test-pitch/outils/publier.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const URL_ = process.env.IMMICH_URL || 'http://192.168.1.111:2283', ALBUM = 'Montages finis';
// Lue à la première requête seulement (travail.mjs importe ce module même sans Immich), puis gardée.
let cle_;
const cle = () => cle_ ??= fs.readFileSync(path.join(os.homedir(), '.config/immich/api-key'), 'utf8').trim();
// De quoi lire la vidéo à distance avec ffmpeg, sans la copier (version légère d'Immich si elle existe).
export const flux = (id) => ['-headers', `x-api-key: ${cle()}\r\n`, '-i', `${URL_}/api/assets/${id}/video/playback`];
const brut = async (p, { json, ...o } = {}) => {
  const r = await fetch(`${URL_}/api${p}`, { ...o, headers: { 'x-api-key': cle(), ...(json && { 'content-type': 'application/json' }) }, body: json ? JSON.stringify(json) : o.body }).catch(() => { throw new Error('Immich ne répond pas.'); });
  if (!r.ok) throw new Error(`Immich refuse (${r.status}) : ${(await r.text()).slice(0, 200)}`);
  return r;
};
const api = async (p, o) => { const r = await brut(p, o); return r.status === 204 ? null : r.json(); };

// La même vidéo, reconnue par son contenu (pas par son nom).
async function cherche(fichier) {
  const h = crypto.createHash('sha1');
  for await (const b of fs.createReadStream(fichier)) h.update(b);
  const { results: [r] } = await api('/assets/bulk-upload-check', { method: 'POST', json: { assets: [{ id: 'x', checksum: h.digest('base64') }] } });
  return r.assetId && !r.isTrashed ? r.assetId : null;
}
export const voir = async ({ fichier }) => { const id = await cherche(fichier); return id && `${URL_}/photos/${id}`; };

export async function envoyer({ fichier, nom }) {
  const st = fs.statSync(fichier), ext = path.extname(fichier), fd = new FormData();
  fd.append('deviceAssetId', `video-ia-${nom}-${st.size}`);
  fd.append('deviceId', 'video-ia');
  fd.append('fileCreatedAt', st.mtime.toISOString());
  fd.append('fileModifiedAt', st.mtime.toISOString());
  fd.append('assetData', await fs.openAsBlob(fichier), nom + ext);
  const up = await api('/assets', { method: 'POST', body: fd });
  const album = (await api('/albums')).find((a) => a.albumName === ALBUM) ?? await api('/albums', { method: 'POST', json: { albumName: ALBUM } });
  await api(`/albums/${album.id}/assets`, { method: 'PUT', json: { ids: [up.id] } });
  return up.status === 'duplicate' ? 'deja' : 'envoye';
}

// Dernières vidéos filmées, avec vignette.
export async function liste() {
  const { assets } = await api('/search/metadata', { method: 'POST', json: { type: 'VIDEO', size: 60, order: 'desc' } });
  const l = assets.items.filter((a) => !/(^|-)prise-|^essai-/.test(a.originalFileName)).slice(0, 18);
  return Promise.all(l.map(async (a) => ({
    id: a.id, nom: a.originalFileName, date: a.localDateTime, duree: a.duration,
    vignette: await brut(`/assets/${a.id}/thumbnail?size=thumbnail`).then(async (r) => `data:${r.headers.get('content-type')};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`).catch(() => ''),
  })));
}

export async function telecharge(id, vers, avance) {
  const { originalFileName } = await api(`/assets/${id}`), r = await brut(`/assets/${id}/original`);
  const total = +r.headers.get('content-length');
  let lu = 0, vu = -1;
  // pipeline remonte toute erreur : disque plein, fichier verrouillé, téléchargement coupé.
  const suivi = new Transform({ transform(b, _, suite) { lu += b.length; const pc = total ? Math.floor(lu / total * 100) : 0; if (pc !== vu) avance(vu = pc); suite(null, b); } });
  await pipeline(Readable.fromWeb(r.body), suivi, fs.createWriteStream(vers));
  return originalFileName;
}
