// Mode « Modifier » : double-clic sur un bouton → nom, icône, couleur, place, visibilité, action.
// Réglages dans %APPDATA%\fr.dooc.ateliervideo\boutons.json, avec les 30 versions d'avant.
const COULEURS=['','#E8EAF0','#8FB8DE','#8CC7A1','#E5C07B','#E39A7B','#D98C9F','#B3A1E0','#4A505C'];
let historique=[], avant=null, ouvert=null;

// Garde ce qui est valide, et ajoute les boutons apparus dans une version plus récente de l'appli.
function nettoie(l){
  const ok=(Array.isArray(l)?l:[]).filter(x=>ORIGINE.some(o=>o.id===x?.id)&&ACTIONS[x.action]&&ZONES[x.zone]).map(x=>({
    id:x.id,nom:String(x.nom??'').slice(0,40),icone:x.icone in ICONES?x.icone:'aucune',zone:x.zone,visible:x.visible!==false,action:x.action,couleur:/^#[0-9a-f]{6}$/i.test(x.couleur)?x.couleur:''}));
  ORIGINE.forEach((o,i)=>{if(!ok.some(x=>x.id===o.id))ok.splice(i,0,{...o})});
  return ok;
}
async function lisReglages(){
  try{
    const r=await invoke('lire_boutons');
    if(r){
      B=nettoie(r.boutons);
      // 0.3 : ces boutons, cachés au départ, deviennent visibles une fois.
      if(!(r.version>=3))B=B.map(x=>!x.visible&&['precedente','lecture','suivante','note'].includes(x.id)?{...ORIGINE.find(o=>o.id===x.id)}:x);
      historique=(r.historique||[]).map(nettoie)}
  }catch(e){toast('Réglages des boutons illisibles, boutons d’origine remis.')}
  rendMode();
}
async function change(nouveaux,hist){
  const ancien=[B,historique];
  B=nouveaux;historique=hist;rendMode();
  try{await invoke('ecrire_boutons',{reglages:{version:3,boutons:B,historique}})}
  catch(e){[B,historique]=ancien;rendMode();toast('Réglage pas enregistré. '+clair(e))}
}
function rendMode(){
  document.body.classList.toggle('modif',modif);
  $('#bandeModif').hidden=!modif;$('#modifier').hidden=modif;
  $('#retour').disabled=!historique.length;
  $('#origine').disabled=JSON.stringify(B)===JSON.stringify(ORIGINE);
  rendBoutons();
}
const metMode=m=>{modif=m;rendMode()};
$('#modifier').onclick=()=>metMode(true);
$('#termine').onclick=()=>metMode(false);
$('#retour').onclick=()=>{change(historique.at(-1),historique.slice(0,-1));toast('Boutons remis comme avant')};
$('#origine').onclick=()=>change(structuredClone(ORIGINE),[...historique,B].slice(-30));

document.addEventListener('dblclick',e=>{
  const el=e.target.closest('[data-b]');if(!el)return;
  if(modif)ouvre(el.dataset.b);
  else if(!ACTIONS[B.find(x=>x.id===el.dataset.b).action].repete&&!$('dialog[open]'))toast('Pour changer ce bouton : « Modifier », puis double-clic');
});
document.addEventListener('keydown',e=>{
  if(!modif||$('dialog[open]'))return;
  if(e.key==='Escape')metMode(false);
  const el=document.activeElement?.closest('[data-b]');
  if(e.key==='Enter'&&el){e.preventDefault();ouvre(el.dataset.b)}
});

// ---------- Panneau ----------
// Chaque changement se voit tout de suite sur le vrai bouton ; « Annuler » remet l'état d'ouverture.
function ouvre(id){
  avant=structuredClone(B);ouvert=id;
  const x=B.find(x=>x.id===id),f=$('#formBouton');
  f.nom.value=x.nom;f.visible.checked=x.visible;f.libre.value=x.couleur||'#8fb8de';
  f.action.innerHTML=Object.entries(ACTIONS).map(([k,a])=>`<option value="${k}">${esc(a.nom)}</option>`).join('');f.action.value=x.action;
  f.zone.innerHTML=Object.entries(ZONES).map(([k,n])=>`<option value="${k}">${n}</option>`).join('');f.zone.value=x.zone;
  rendChoix();$('#dlgBouton').showModal();f.nom.select();
}
function rendChoix(){
  const x=B.find(x=>x.id===ouvert),libre=x.couleur&&!COULEURS.includes(x.couleur);
  $('#icones').innerHTML=Object.keys(ICONES).map(n=>`<button type="button" class="choix" data-icone="${n}" aria-pressed="${x.icone===n}" aria-label="Icône ${n}" title="${n}">${icone(n)||'—'}</button>`).join('');
  $('#couleurs').innerHTML=COULEURS.map((c,i)=>`<button type="button" class="choix" data-teinte="${c}" aria-pressed="${x.couleur===c}" aria-label="${c?'Couleur '+i:'Sans couleur'}" style="background:${c||'transparent'}">${c?'':'—'}</button>`).join('');
  $('#formBouton').libre.classList.toggle('pris',!!libre);
  const voisins=B.filter(y=>y.zone===x.zone),i=voisins.indexOf(x);
  $('#gauche').disabled=i===0;$('#droite').disabled=i===voisins.length-1;
}
function touche(ch){
  const f=document.activeElement,cle=f?.dataset?.icone!==undefined?`[data-icone="${f.dataset.icone}"]`:f?.dataset?.teinte!==undefined?`[data-teinte="${f.dataset.teinte}"]`:'';
  Object.assign(B.find(x=>x.id===ouvert),ch);rendBoutons();rendChoix();
  if(cle)$('#dlgBouton '+cle)?.focus();
}
function decale(d){
  const x=B.find(x=>x.id===ouvert),voisins=B.filter(y=>y.zone===x.zone),autre=voisins[voisins.indexOf(x)+d];if(!autre)return;
  const i=B.indexOf(x),j=B.indexOf(autre);[B[i],B[j]]=[B[j],B[i]];touche({});
}
$('#formBouton').addEventListener('input',e=>{
  const t=e.target;
  if(t.name==='libre')touche({couleur:t.value.toUpperCase()});
  else touche({[t.name]:t.type==='checkbox'?t.checked:t.value});
});
$('#icones').onclick=e=>{const c=e.target.closest('.choix');if(c)touche({icone:c.dataset.icone})};
$('#couleurs').onclick=e=>{const c=e.target.closest('.choix');if(c)touche({couleur:c.dataset.teinte})};
$('#gauche').onclick=()=>decale(-1);
$('#droite').onclick=()=>decale(1);
$('#formBouton').onsubmit=e=>{
  e.preventDefault();
  const neuf=B,vieux=avant;avant=null;$('#dlgBouton').close();
  if(JSON.stringify(neuf)===JSON.stringify(vieux))return;
  B=vieux;change(neuf,[...historique,vieux].slice(-30));
};
$('#dlgBouton').addEventListener('close',()=>{if(avant){B=avant;avant=null}ouvert=null;rendMode()});
lisReglages();
metVue(vue);
init();
