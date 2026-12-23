// Boutons de l'appli : icônes, réglages d'origine, affichage. Les actions sont dans relecture.js.
// Icônes en points, grille 7 × 7.
const ICONES={
  aucune:'',
  lecture:'1....../111..../11111../1111111/11111../111..../1......',
  copier:'11111../1...1../1.11111/1.1...1/111...1/..1...1/..11111',
  film:'1111111/1.1.1.1/1111111/1.....1/1111111/1.1.1.1/1111111',
  grille:'11.1.11/11.1.11/......./11.1.11/......./11.1.11/11.1.11',
  crayon:'.....11/....111/...111./..111../.111.../111..../1......',
  dossier:'111..../1111111/1.....1/1.....1/1.....1/1.....1/1111111',
  question:'.11111./11...11/.....11/...111./...1.../......./...1...',
  haut:'...1.../..111../.11111./11.1.11/...1.../...1.../...1...',
  bas:'...1.../...1.../...1.../11.1.11/.11111./..111../...1...',
  ciseaux:'11...11/11...11/..1.1../...1.../..1.1../.1...1./1.....1',
  silhouette:'..111../..111../..111../......./.11111./1111111/1111111',
  étoile:'...1.../...1.../1111111/.11111./..111../.11.11./1.....1',
  coeur:'.11.11./1111111/1111111/1111111/.11111./..111../...1...',
  éclair:'....11./...11../..11.../.11111./...11../..11.../.11....',
  oeil:'......./.11111./1..1..1/1.111.1/1..1..1/.11111./.......',
};
const icone=n=>ICONES[n]?`<svg class="ic" viewBox="0 0 7 7" aria-hidden="true">${ICONES[n].split('/').map((l,y)=>[...l].map((c,x)=>c==='1'?`<circle cx="${x+.5}" cy="${y+.5}" r=".43"/>`:'').join('')).join('')}</svg>`:'';

const ZONES={haut:'En haut de la fenêtre',video:'Au-dessus de la vidéo',sous:'Sous la vidéo'};
const bouton=(id,nom,icone,zone,visible=true)=>({id,nom,icone,zone,visible,action:id,couleur:''});
const ORIGINE=[
  bouton('nouveau','Nouveau montage','étoile','haut'),
  bouton('scripts','Scripts','crayon','haut'),
  bouton('banque','Banque','grille','haut'),
  bouton('filmcraft','Ouvrir dans FilmCraft','film','haut'),
  bouton('aide','','question','haut'),
  bouton('copier','Copier les consignes','copier','haut'),
  bouton('montage','Montage','aucune','video'),
  bouton('apercu','Aperçu','aucune','video'),
  bouton('rush','Rush','aucune','video'),
  bouton('deux','Les deux','aucune','video'),
  bouton('precedente','','haut','sous'),
  bouton('lecture','','lecture','sous'),
  bouton('suivante','','bas','sous'),
  bouton('couper','Couper','ciseaux','sous'),
  bouton('note','Note','aucune','sous'),
  bouton('points','Points et schémas','silhouette','sous'),
  bouton('reglages','Image et son','oeil','sous'),
  bouton('dossier','Explorateur','dossier','sous',false),
];
let B=structuredClone(ORIGINE), modif=false;

// Seule couleur admise : #rrggbb. Le reste ne doit jamais entrer dans le HTML.
const COULEUR=/^#[0-9a-f]{6}$/i;
// Texte sombre ou clair selon la couleur du bouton.
const contraste=c=>{const [r,g,v]=[1,3,5].map(i=>(parseInt(c.slice(i,i+2),16)/255)**2.2);return .2126*r+.7152*g+.0722*v>.18?'#0E0F12':'#FFFFFF'};
function rendBoutons(){
  const focus=document.activeElement?.dataset?.b;
  for(const z of document.querySelectorAll('[data-zone]'))z.innerHTML=B.filter(x=>x.zone===z.dataset.zone&&(x.visible||modif)).map(x=>{
    const a=ACTIONS[x.action],nom=x.nom||(ICONES[x.icone]?'':a.nom),presse=a.presse?.(),c=COULEUR.test(x.couleur)?x.couleur:'';
    return `<button class="btn${x.visible?'':' cache'}" data-b="${esc(x.id)}" title="${esc(a.nom)}${a.touche?` (${a.touche})`:''}" aria-label="${esc(x.nom||a.nom)}"${presse===undefined?'':` aria-pressed="${presse}"`}${c?` data-couleur style="--c:${esc(c)};--ct:${contraste(c)}"`:''}>${icone(x.icone)}${esc(nom)}</button>`}).join('');
  if(focus)document.querySelector(`[data-b="${CSS.escape(focus)}"]`)?.focus();
}
// Clic simple : l'action part tout de suite. Le 2e clic d'un double-clic ne relance pas une action unique.
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-b]');if(!el||modif)return;
  const a=ACTIONS[B.find(x=>x.id===el.dataset.b).action];
  if(e.detail>1&&!a.repete)return;
  if(a.sansPrise||P)a.fait();
});
