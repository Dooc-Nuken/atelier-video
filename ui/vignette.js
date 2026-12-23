// Vignette d'une vidéo Immich (outils/immich.mjs l'envoie en data:<type>;base64,…).
// Rend la source d'<img> seulement pour une image en base64 ; sinon '' (pas d'image).
// Le base64 n'a ni guillemet ni chevron : la valeur ne peut pas sortir de l'attribut src.
const srcVignette=s=>typeof s==='string'&&/^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]*={0,2}$/.test(s)?s:'';
