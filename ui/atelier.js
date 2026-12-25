// Nouveau montage, scripts et tournage, schémas en points, gestes sur une vidéo (explorateur, Immich).
const STYLES={face:'Face caméra',points:'Points'};

// ---------- Explorateur et Immich ----------
const envois=new Set();
const GESTES={
  montrer:id=>invoke('montrer',{id}),
  voir:async id=>{if(!await attends('Recherche dans Immich…',invoke('immich_voir',{id})))toast('Pas dans Immich. Cliquer « Envoyer dans Immich ».')},
  envoyer:async id=>{
    if(envois.has(id)){toast('Envoi déjà en cours');return}
    envois.add(id);
    try{toast(await attends('Envoi dans Immich…',invoke('immich_envoyer',{id}))==='deja'?'Déjà dans Immich, album « Montages finis »':'Envoyée dans Immich, album « Montages finis »')}
    finally{envois.delete(id)}
  },
};
async function geste(g,id=courant){
  if(!id){toast('Choisir une vidéo d’abord');return}
  try{await GESTES[g](id)}catch(e){toast(clair(e))}
}

// ---------- Fin d'un travail ----------
function fini(titre,texte,id,aEnvoyer=true){
  $('#finiTitre').textContent=titre;$('#finiTexte').textContent=texte;
  // Dernière étape du parcours : un clic montre la vidéo et l'envoie. Rien ne part sans ce clic.
  $('#finiEnvoyer').hidden=!aEnvoyer;
  $('#finiEnvoyer').onclick=()=>{$('#dlgFini').close();affiche(id);geste('envoyer',id)};
  $('#finiMontrer').onclick=()=>geste('montrer',id);
  $('#finiVoir').onclick=()=>{$('#dlgFini').close();affiche(id)};
  if(!$('#dlgFini').open)$('#dlgFini').showModal();
}

// ---------- Scripts ----------
let scripts=[], scriptNom='', minuteurScript=0;
const passages=t=>t.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
async function ouvreScripts(){
  try{scripts=await invoke('scripts')}catch(e){toast(clair(e));return}
  metScript(scripts.find(s=>s.nom===localStorage.getItem('script'))||scripts[0]||{nom:'',texte:''});
  $('#dlgScripts').showModal();
}
function metScript(s){
  scriptNom=s.nom;localStorage.setItem('script',s.nom);
  $('#choixScript').innerHTML='<option value="">Nouveau script</option>'+scripts.map(x=>`<option${x.nom===s.nom?' selected':''}>${esc(x.nom)}</option>`).join('');
  $('#scriptNom').value=s.nom;$('#scriptNom').readOnly=!!s.nom;$('#scriptTexte').value=s.texte;etatScript('');
}
const etatScript=t=>$('#scriptEtat').textContent=t||`${pluriel(passages($('#scriptTexte').value).length,'passage')}, environ ${Math.round($('#scriptTexte').value.split(/\s+/).filter(Boolean).length/2.6)} s à l’oral`;
async function sauveScript(){
  clearTimeout(minuteurScript);
  const nom=$('#scriptNom').value.trim(),texte=$('#scriptTexte').value;
  if(!nom){if(texte.trim())etatScript('Pas enregistré : donner un nom au script');return !texte.trim()}
  if(!scriptNom&&scripts.some(s=>s.nom.toLowerCase()===nom.toLowerCase())){etatScript('Pas enregistré : ce nom existe déjà');return false}
  const deja=scripts.find(s=>s.nom===nom);if(deja?.texte===texte)return true;
  try{await invoke('ecrire_script',{nom,texte})}catch(e){etatScript('Pas enregistré. '+clair(e));return false}
  if(deja)deja.texte=texte;else{scripts.push({nom,texte});$('#choixScript').add(new Option(nom,nom,true,true));$('#scriptNom').readOnly=true}
  scriptNom=nom;localStorage.setItem('script',nom);etatScript('');return true;
}
$('#scriptTexte').oninput=()=>{etatScript('');clearTimeout(minuteurScript);minuteurScript=setTimeout(sauveScript,800)};
$('#scriptNom').onchange=sauveScript;
$('#choixScript').onchange=async e=>{const v=e.target.value;if(await sauveScript())metScript(scripts.find(s=>s.nom===v)||{nom:'',texte:''});else e.target.value=scriptNom};
$('#fermeScripts').onclick=async()=>{if(await sauveScript())$('#dlgScripts').close()};
$('#dlgScripts').oncancel=e=>{e.preventDefault();$('#fermeScripts').click()};

// Tournage : un passage à la fois, en grand.
let tourne=[], rang=0;
function rendTournage(){
  $('#tourneRang').textContent=`Passage ${rang+1} sur ${tourne.length}`;$('#tourneTexte').textContent=tourne[rang];$('#tourneTexte').scrollTop=0;
  $('#tourneDire').textContent=`À la fin, attendre une seconde puis dire : « passage ${rang+1}, coupé ». Prise ratée : « raté, coupé », et recommencer.`;
  $('#tourneAvant').disabled=!rang;$('#tourneApres').disabled=rang===tourne.length-1;
}
const avance=d=>{rang=Math.max(0,Math.min(tourne.length-1,rang+d));rendTournage()};
$('#tourner').onclick=async()=>{
  tourne=passages($('#scriptTexte').value);if(!tourne.length){etatScript('Écrire le script d’abord');return}
  await sauveScript();rang=0;localStorage.setItem('tourne',JSON.stringify({nom:$('#scriptNom').value.trim(),quand:Date.now()}));rendTournage();$('#dlgTournage').showModal();
};
$('#tourneAvant').onclick=()=>avance(-1);$('#tourneApres').onclick=()=>avance(1);
$('#dlgTournage').onkeydown=e=>{const d={ArrowRight:1,ArrowLeft:-1,PageDown:1,PageUp:-1}[e.key];if(d){e.preventDefault();avance(d)}};

// ---------- Nouveau montage ----------
let source=null, sourceTitre='', titrePropose='', rushs=[], scriptsPrets=false, ouverture=0;
const SON_FAIBLE=-34, RECENT=864e5, TOURNE_RECENT=2*864e5;
// Immich donne l'heure locale de la prise de vue écrite comme de l'UTC (localDateTime) : la lire telle quelle.
const dateRush=d=>new Date(d).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
const ageRush=d=>{const x=new Date(d);return Date.now()-x.getTime()-x.getTimezoneOffset()*60000};
// « Commencer » attend le rush et la liste des scripts : sinon Entrée lancerait sans le script tourné.
const pretALancer=()=>{
  $('#nvLancer').disabled=!source||!scriptsPrets||enTravail;
  if(source&&!/^(INPUT|SELECT)$/.test(document.activeElement?.tagName))$('#nvLancer').focus(); // Entrée lance
};
// Le titre n'a pas à être tapé : nom du script, sinon nom du fichier ou date du rush. Un titre tapé reste.
function proposeTitre(){
  const t=$('#nvTitre');if(t.value.trim()&&t.value!==titrePropose)return;
  t.value=titrePropose=($('#nvScript').value||sourceTitre).slice(0,80);
}
const metSource=(s,nom,titre=nom)=>{
  source=s;sourceTitre=s?titre||'':'';if(s)proposeTitre();$('#nvSource').textContent=nom?'Choisi : '+nom:'Aucun rush choisi';pretALancer();
  $$('#nvListe button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===s?.immich));
  // Un rush enregistré trop bas se refait mieux qu'il ne se rattrape : le dire avant de lancer le montage.
  const p=$('#nvSon');p.hidden=!s;p.textContent='Écoute du son…';
  if(s)invoke('son_rush',{source:s}).catch(()=>null).then(v=>{
    if(source!==s)return;
    p.hidden=v!==null&&v>=SON_FAIBLE;
    p.textContent=v===null?'Son pas vérifié.':`Son trop faible (${Math.round(v)} LUFS, il en faut au moins ${SON_FAIBLE}) : souffle probable après le montage. Refilmer plus près du micro si possible.`;
  });
};
async function ouvreNouveau(){
  if(enTravail){toast('Un travail est en cours. Attendre sa fin.');return}
  metSource(null);$('#nvTitre').value=titrePropose='';
  for(const [nom,defaut] of [['style','face'],['mode','texte']])$(`input[name=${nom}][value=${localStorage.getItem(nom)||defaut}]`).checked=true;
  resumeOptions(localStorage.getItem('style'),localStorage.getItem('mode'));$('#nvListe').innerHTML='<div class="rien">Chargement des vidéos d’Immich…</div>';$('#dlgNouveau').showModal();
  scriptsPrets=false;const moi=++ouverture;$('#nvScript').innerHTML='<option value="">Chargement des scripts…</option>';$('#nvScript').value='';
  invoke('scripts').catch(()=>[]).then(l=>{
    if(moi!==ouverture)return;
    scripts=l;$('#nvScript').innerHTML='<option value="">Sans script</option>'+l.map(s=>`<option>${esc(s.nom)}</option>`).join('');
    // Le script qu'on vient de tourner est choisi d'office.
    const t=lit('tourne');$('#nvScript').value=Date.now()-t.quand<TOURNE_RECENT&&l.some(s=>s.nom===t.nom)?t.nom:'';proposeTitre();
    scriptsPrets=true;pretALancer();
  });
  try{
    const l=rushs=await invoke('immich_liste');
    $('#nvListe').innerHTML=l.map(v=>`<button type="button" data-id="${esc(v.id)}" data-nom="${esc(v.nom)}" aria-pressed="false"><img src="${esc(srcVignette(v.vignette))}" alt="">${esc(dateRush(v.date))}<small>${fmt((v.duree||0)/1000)}</small></button>`).join('')||'<div class="rien">Aucune vidéo dans Immich.</div>';
    // Le rush du jour est déjà choisi, sauf s'il a déjà servi : Entrée suffit.
    const v=l[0];
    if(v&&!source&&ageRush(v.date)<RECENT&&!lances().includes(v.id))metSource({immich:v.id},v.nom,'Rush du '+dateRush(v.date));
  }catch(e){$('#nvListe').innerHTML=`<div class="rien">${esc(clair(e))} Choisir un fichier à la place.</div>`}
}
const lances=()=>JSON.parse(localStorage.getItem('lances')||'[]');
const sansExtension=f=>f.replace(/\.[^.]+$/,'');
const metFichier=f=>{const nom=f.split('\\').pop();metSource({fichier:f},nom,sansExtension(nom))};
function resumeOptions(style,mode){$('#nvResume').textContent=`Style ${STYLES[style]||STYLES.face}, ${mode==='auto'?'tout automatique':'texte d’abord'}. Changer…`}
$('#formNouveau').onchange=()=>{const f=new FormData($('#formNouveau'));resumeOptions(f.get('style'),f.get('mode'))};
// Glisser une vidéo sur la fenêtre : « Nouveau montage » s'ouvre avec elle.
window.__TAURI__.event.listen('tauri://drag-drop',({payload})=>{
  const f=payload.paths?.find(f=>/\.(mp4|mov|mkv|webm)$/i.test(f));
  if(!f){toast('Glisser une vidéo : mp4, mov, mkv ou webm');return}
  if(!$('#dlgNouveau').open){
    if($('dialog[open]:not(#dlgReglages)')){toast('Fermer la fenêtre ouverte, puis glisser la vidéo');return}
    ouvreNouveau();
  }
  if($('#dlgNouveau').open)metFichier(f);
});
$('#nvListe').onclick=e=>{const b=e.target.closest('[data-id]');if(!b)return;const v=rushs.find(v=>v.id===b.dataset.id);metSource({immich:b.dataset.id},b.dataset.nom,v&&'Rush du '+dateRush(v.date))};
$('#nvFichier').onclick=async()=>{const f=await invoke('choisir_rush');if(f)metFichier(f)};
$('#nvScript').onchange=proposeTitre;
$('#formNouveau').onsubmit=e=>{
  e.preventDefault();const f=new FormData(e.target),titre=$('#nvTitre').value.trim();
  if(!scriptsPrets){toast('Chargement des scripts…');return}
  if(!source||!titre){toast(source?'Donner un titre':'Choisir un rush');return}
  $('#dlgNouveau').close();
  localStorage.setItem('style',f.get('style'));localStorage.setItem('mode',f.get('mode'));rushLance=source.immich||'';
  lance({quoi:'nouveau',source,titre,style:f.get('style'),auto:f.get('mode')==='auto',script:scripts.find(s=>s.nom===$('#nvScript').value)?.texte||''},'');
};

// ---------- Points et schémas ----------
const MODELES={
  aucun:['Silhouette seule',''],
  onde:['Onde de ta voix',''],
  chiffre:['Grand chiffre','Ligne 1 : le nombre (30, 45 %, 1200 €). Ligne 2 : son nom.'],
  etapes:['Étapes','Une étape par ligne, 3 au plus.'],
  barres:['Barres','Une barre par ligne, 4 au plus, avec un nombre à la fin : Avant 20'],
};
const schemaDe=p=>{const n=P.notes['s'+p.a];return n==='non'?null:n?JSON.parse(n):(P.cfg.schemas||[]).find(s=>s.from>=p.a&&s.from<=p.b)||null};
function ouvrePoints(){
  const p=P.phrases[actif];if(!p){toast('Choisir une phrase d’abord');return}
  const s=schemaDe(p);
  $('#ptPhrase').textContent='« '+p.texte+' »';
  $('#ptModele').innerHTML=Object.entries(MODELES).map(([k,[n]])=>`<option value="${k}"${k===(s?.modele||'aucun')?' selected':''}>${n}</option>`).join('');
  $('#ptTexte').value=s?.texte||'';aidePoints();$('#dlgPoints').showModal();
}
function aidePoints(){const a=MODELES[$('#ptModele').value][1];$('#ptTexte').hidden=$('#ptAide').hidden=!a;$('#ptAide').textContent=a}
$('#ptModele').onchange=aidePoints;
function luPoints(){
  const modele=$('#ptModele').value,texte=$('#ptTexte').value.trim();
  if(modele==='aucun')return null;
  if(MODELES[modele][1]&&!texte||modele==='chiffre'&&!/^.*\d/.test(texte)||modele==='barres'&&!texte.split('\n').every(l=>/[1-9]\d*\D*$/.test(l))){toast('Texte à compléter : '+MODELES[modele][1]);return}
  return{modele,texte:MODELES[modele][1]?texte:''};
}
$('#ptGarder').onclick=()=>{
  const s=luPoints();if(s===undefined)return;
  const p=P.phrases[actif],base=(P.cfg.schemas||[]).some(x=>x.from>=p.a&&x.from<=p.b);
  metChoix([['s'+p.a,s?JSON.stringify(s):base?'non':null]]);$('#dlgPoints').close();
  toast(s?'Schéma gardé. Il apparaît dans un montage de style Points.':'Pas de schéma sur cette phrase');
};
$('#ptEssayer').onclick=()=>{
  const schema=luPoints();if(schema===undefined)return;
  const p=P.phrases[actif],debut=Math.max(0,p.rush-.1),duree=Math.max(schema?2.6:1,Math.min(20,P.words[p.b].end+(schema?.8:.3)-debut)),titres=[];
  for(const w of p.words){
    if(!w.t)continue;
    const s=P.words[w.i].start-debut,d=titres.at(-1);
    if(d&&d.n<3&&(d.text+w.t).length<20&&!/[.,!?]$/.test(d.text)){d.text+=' '+w.t;d.n++;d.end=P.words[w.i].end-debut+.2}
    else{if(d)d.end=Math.min(d.end,s);titres.push({text:w.t,n:1,start:s,end:P.words[w.i].end-debut+.2})}
  }
  $('#dlgPoints').close();lance({quoi:'points',debut,duree,schema,titres});
};
