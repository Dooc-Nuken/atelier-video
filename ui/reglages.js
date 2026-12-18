// Image et son d'une prise, avec préréglages. Aperçu en direct sur le rush ; build.mjs (video-ia) applique les mêmes valeurs au montage.
// Choix rangé avec les notes, clé « g » ; préréglages dans %APPDATA%\fr.dooc.ateliervideo\prereglages.json.
const CURSEURS={
  image:{exposure:['Lumière',-.6,.8,.01,.05],contrast:['Contraste',-.3,.6,.01,.16],temperature:['Chaleur',-1,1,.02,.08],vibrance:['Couleurs',-1,1,.02,.2]},
  son:{graves:['Enlever les graves',40,200,5,120],piece:['Enlever l’effet pièce',0,10,.5,2.5],clarte:['Voix claire',-3,9,.5,4],siffle:['Adoucir les « s »',0,1,.05,.4],souffle:['Enlever le souffle',0,30,1,0]},
};
const defaut=q=>Object.fromEntries(Object.entries(CURSEURS[q]).map(([k,c])=>[k,c[4]]));
const FOURNIS={
  image:{Normal:{},Doux:{exposure:.03,contrast:.08,temperature:.04,vibrance:.1},Fort:{exposure:.06,contrast:.26,temperature:.12,vibrance:.3},'Pièce sombre':{exposure:.4,contrast:.1}},
  son:{Normal:{},'Pièce qui résonne':{graves:140,piece:6,clarte:5},'Micro loin, souffle':{graves:140,piece:4,clarte:5,souffle:14}},
};
let miens={image:{},son:{}};
invoke('lire_prereglages').then(r=>{if(r)miens={image:r.image||{},son:r.son||{}}}).catch(()=>toast('Préréglages illisibles'));
const reglageDe=()=>{const g=P.notes.g?JSON.parse(P.notes.g):{};return{image:{...defaut('image'),...P.cfg.image,...g.image},son:{...defaut('son'),...P.cfg.son,...g.son}}};

function rendReglages(){
  const r=reglageDe();
  for(const q of ['image','son']){
    const nom=Object.entries({...FOURNIS[q],...miens[q]}).find(([,v])=>Object.entries({...defaut(q),...v}).every(([k,x])=>r[q][k]===x))?.[0];
    $(`#pre-${q}`).innerHTML=`<option value="">${nom?'Choisir…':'Réglage à la main'}</option>`+[['Fournis',FOURNIS[q]],['Les miens',miens[q]]].map(([t,l])=>Object.keys(l).length?`<optgroup label="${t}">${Object.keys(l).map(n=>`<option${n===nom?' selected':''}>${esc(n)}</option>`).join('')}</optgroup>`:'').join('');
    $(`#oublier-${q}`).hidden=!(nom in miens[q]);
    for(const k in CURSEURS[q]){const i=$(`#cur-${k}`);i.value=r[q][k];i.nextElementSibling.textContent=CURSEURS[q][k][4]===r[q][k]?'normal':(+r[q][k]).toLocaleString('fr-FR')}
  }
  rendMusique();appliqueReglages();
}
// Musique de fond : banque/musique du NAS, clé « m » ('' : aucune). Elle baisse sous la voix au montage (outils/musique.mjs).
let musiques=null;
const musiqueDe=()=>'m' in P.notes?P.notes.m:P.cfg.musique||'';
function rendMusique(){
  const m=musiqueDe();
  $('#musique').innerHTML=`<option value="">${musiques?'Aucune':'Chargement…'}</option>`+[...new Set([...musiques||[],...m?[m]:[]])].map(f=>`<option${f===m?' selected':''}>${esc(f)}</option>`).join('');
}
$('#musique').onchange=e=>{if(P){metChoix([['m',e.target.value===(P.cfg.musique||'')?null:e.target.value]]);rendMusique()}};
for(const q of ['image','son'])$(`#curseurs-${q}`).innerHTML=Object.entries(CURSEURS[q]).map(([k,[n,a,b,pas]])=>`<label for="cur-${k}">${n}</label><input type="range" id="cur-${k}" data-q="${q}" data-k="${k}" min="${a}" max="${b}" step="${pas}"><output></output>`).join('');
function metReglage(q,v){
  const g=P.notes.g?JSON.parse(P.notes.g):{};
  g[q]=v;
  const base={image:{...defaut('image'),...P.cfg.image},son:{...defaut('son'),...P.cfg.son}};
  for(const x in g)if(Object.entries(g[x]).every(([k,y])=>y===base[x][k]))delete g[x];
  metChoix([['g',Object.keys(g).length?JSON.stringify(g):null]]);rendReglages();
}
$('#dlgReglages').addEventListener('input',e=>{const {q,k}=e.target.dataset;if(k&&P)metReglage(q,{...reglageDe()[q],[k]:+e.target.value})});
for(const q of ['image','son']){
  $(`#pre-${q}`).onchange=e=>{const v={...FOURNIS[q],...miens[q]}[e.target.value];if(v&&P)metReglage(q,{...defaut(q),...v})};
  const sauve=async()=>{try{await invoke('ecrire_prereglages',{reglages:miens});rendReglages()}catch(e){toast('Préréglage pas enregistré. '+clair(e))}};
  $(`#garder-${q}`).onclick=()=>{
    const i=$(`#nom-${q}`),n=i.value.trim();
    if(!n||n in FOURNIS[q]){toast(n?'Ce nom est déjà pris':'Donner un nom au préréglage');i.focus();return}
    miens[q][n]=reglageDe()[q];i.value='';sauve();toast(`Préréglage « ${n} » enregistré`);
  };
  $(`#oublier-${q}`).onclick=()=>{delete miens[q][$(`#pre-${q}`).value];sauve()};
}
function ouvreReglages(){
  if($('#dlgReglages').open){$('#dlgReglages').close();return}
  metVue('apercu');branche();$('#dlgReglages').show();rendReglages();
  if(!musiques)invoke('banque').then(b=>{musiques=b.musique||[];if(P)rendMusique()}).catch(()=>toast('Musiques inaccessibles. Le NAS est-il allumé ?'));
}
$('#dlgReglages').addEventListener('close',()=>rendBoutons());

// ---------- Aperçu ----------
// Image : mêmes opérations que l'étalonnage de HyperFrames, dans un filtre SVG. Son : filtres du navigateur, volume remonté tout seul.
let A=null;
function branche(){
  if(A)return;
  const x=new AudioContext(),n=(type,frequency,Q=1)=>Object.assign(x.createBiquadFilter(),{type}),f={graves:n('highpass'),piece:n('peaking'),clarte:n('peaking')};
  f.piece.frequency.value=320;f.clarte.frequency.value=3000;
  const gain=x.createGain(),mesure=x.createAnalyser(),limite=x.createDynamicsCompressor(),t=new Float32Array(mesure.fftSize);
  limite.threshold.value=-6;limite.ratio.value=20;
  [x.createMediaElementSource(vb),f.graves,f.piece,f.clarte,mesure,gain,limite,x.destination].reduce((a,b)=>(a.connect(b),b));
  setInterval(()=>{
    if(vb.paused)return;
    mesure.getFloatTimeDomainData(t);const r=Math.sqrt(t.reduce((s,v)=>s+v*v,0)/t.length);
    if(r>.002)gain.gain.setTargetAtTime(Math.max(1,Math.min(30,.13/r)),x.currentTime,.6);
  },80);
  vb.addEventListener('play',()=>x.resume());x.resume();
  A={x,f};
}
function appliqueReglages(){
  if(!P)return;
  const {image:i,son:s}=reglageDe(),e=2**i.exposure,c=1+i.contrast,o=.5-.5*c,w=i.temperature*.08*c;
  $('#fLumiere').setAttribute('values',`${e*c} 0 0 0 ${o+w} 0 ${e*c} 0 0 ${o} 0 0 ${e*c} 0 ${o-w} 0 0 0 1 0`);
  $('#fCouleur').setAttribute('values',Math.max(0,1+i.vibrance*.5));
  vb.classList.toggle('etalonne',vue==='apercu');
  if(A){A.f.graves.frequency.value=vue==='apercu'?s.graves:10;A.f.piece.gain.value=vue==='apercu'?-s.piece:0;A.f.clarte.gain.value=vue==='apercu'?s.clarte:0}
}
