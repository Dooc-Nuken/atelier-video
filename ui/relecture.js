// Relecture d'un montage. Repris de video-ia/test-pitch/outils/page (index.html et analyse() de serveur.mjs).
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const invoke=window.__TAURI__.core.invoke, MEDIA='http://media.localhost';
const fmt=t=>{const m=Math.floor(t/60);return m+':'+(t-m*60).toFixed(1).padStart(4,'0')};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pluriel=(n,m)=>`${n} ${m}${n>1?'s':''}`;
const vr=$('#vr'), vb=$('#vb');
let P=null, actif=-1, joue=-1, filtre='toutes', vue=localStorage.getItem('vue')||'montage', banque=null, res='clips', biblio=[], courant='', enTravail=false;
const toast=t=>{const e=$('#toast');e.textContent=t;e.classList.add('vu');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('vu'),2600)};

const ACTIONS={
  copier:{nom:'Copier les consignes',touche:'C',fait:()=>copier()},
  filmcraft:{nom:'Ouvrir dans FilmCraft',touche:'F',fait:()=>filmcraft()},
  banque:{nom:'Ouvrir la banque de clips',touche:'B',sansPrise:true,presse:()=>$('#tiroir').classList.contains('ouvert'),fait:()=>tiroir()},
  montage:{nom:'Voir le montage',touche:'1',presse:()=>vue==='montage',fait:()=>metVue('montage')},
  rush:{nom:'Voir le rush',touche:'2',presse:()=>vue==='rush',fait:()=>metVue('rush')},
  deux:{nom:'Voir les deux',touche:'3',presse:()=>vue==='deux',fait:()=>metVue('deux')},
  apercu:{nom:'Aperçu : le rush sans les phrases coupées',touche:'4',presse:()=>vue==='apercu',fait:()=>metVue('apercu')},
  couper:{nom:'Couper ou remettre la phrase',touche:'X',repete:true,fait:()=>actif<0?toast('Choisir une phrase d’abord'):bascule(actif)},
  points:{nom:'Silhouette en points de la phrase choisie',fait:()=>points()},
  lecture:{nom:'Lecture / pause',touche:'Espace',repete:true,sansPrise:true,fait:()=>{const v=principal();v.paused?v.play().catch(()=>{}):v.pause()}},
  precedente:{nom:'Phrase d’avant',touche:'↑',repete:true,fait:()=>voisine(-1)},
  suivante:{nom:'Phrase d’après',touche:'↓',repete:true,fait:()=>voisine(1)},
  note:{nom:'Écrire une note',touche:'N',fait:()=>focusNote(actif<0?+($('.ph')?.dataset.k??-1):actif)},
  dossier:{nom:'Ouvrir le dossier de la prise',fait:()=>invoke('ouvrir_dossier',{nom:P.name}).catch(e=>toast(clair(e)))},
  reprendre:{nom:'Reprendre d’anciennes notes',fait:()=>{$('#dlgAide').close();$('#anciennes').value='';$('#dlgReprendre').showModal()}},
  aide:{nom:'Aide et raccourcis',touche:'?',sansPrise:true,fait:()=>$('#dlgAide').showModal()},
};

// ---------- Notes ----------
// Rangées par index du premier mot de la phrase, dans <prise>/notes-relecture.json sur le NAS.
// Chaque frappe passe d'abord par « attente:<prise> » sur ce PC : rien ne se perd si le NAS s'éteint.
const lit=k=>JSON.parse(localStorage.getItem(k)||'{}');
const enAttente=()=>Object.keys(localStorage).filter(k=>k.startsWith('attente:'));
const noteDe=(p,N)=>Object.keys(N).filter(i=>+i>=p.a&&+i<=p.b).sort((x,y)=>x-y).map(i=>N[i]).join(' / ');
const applique=(N,ch)=>{for(const [i,v] of Object.entries(ch))if(v===null)delete N[i];else N[i]=v;return N};
let envoi=null, minuteur=0;
function garde(ch,nom=P.name){
  localStorage.setItem('attente:'+nom,JSON.stringify({...lit('attente:'+nom),...ch}));
  clearTimeout(minuteur);minuteur=setTimeout(envoie,300);
}
function metNote(p,v){
  const ch={};
  for(const i of Object.keys(P.notes))if(+i>=p.a&&+i<=p.b)ch[i]=null;
  ch[p.a]=v||null;
  applique(P.notes,ch);garde(ch);
}
function envoie(){
  clearTimeout(minuteur);
  return envoi??=(async()=>{
    try{
      for(let l;(l=enAttente()).length;){
        const k=l[0],ch=lit(k);
        await invoke('ecrire_notes',{nom:k.slice(8),changements:ch});
        const reste=lit(k);for(const i in ch)if(reste[i]===ch[i])delete reste[i];
        Object.keys(reste).length?localStorage.setItem(k,JSON.stringify(reste)):localStorage.removeItem(k);
      }
      $('#alerte').hidden=true;
    }catch(e){
      $('#alerteTexte').textContent=`Notes gardées sur ce PC, pas encore sur le NAS. ${clair(e)} Nouvel essai toutes les 10 s.`;
      $('#alerte').hidden=false;minuteur=setTimeout(envoie,10000);
    }finally{envoi=null}
  })();
}
// À la fermeture, on finit d'écrire (3 s au plus).
let insiste=0;
window.__TAURI__.window.getCurrentWindow().onCloseRequested(async e=>{
  if(enTravail&&Date.now()-insiste>6000){insiste=Date.now();e.preventDefault();toast('Un travail est en cours. Fermer encore une fois pour l’arrêter et quitter.');return}
  if(enAttente().length)await Promise.race([envoie(),new Promise(r=>setTimeout(r,3000))]);
});

// ---------- Chargement ----------
const clair=e=>String(e?.message||e)==='NAS_ETEINT'?'Le NAS ne répond pas.':String(e?.message||e);
function panne(e,encore){
  const nas=String(e?.message||e)==='NAS_ETEINT';
  $('#liste').innerHTML=`<div class="rien"><p>${nas?'Le NAS ne répond pas. Il est éteint, ou ce PC n’est pas sur le réseau de la maison.':'Chargement impossible. '+esc(clair(e))}</p><button class="btn">Réessayer</button></div>`;
  $('#liste .btn').onclick=encore;
}
async function init(){
  $('#liste').innerHTML='<div class="rien">Chargement…</div>';
  rendBiblio();
  try{
    const l=await invoke('liste_prises');
    if(!l.length)throw 'Aucune prise dans video-ia/projets.';
    const dernier=localStorage.getItem('prise');
    await charge(l.some(p=>p.nom===dernier)?dernier:l[0].nom);
    if(enAttente().length)envoie();
  }catch(e){panne(e,init)}
}
// Colonne de gauche : les prises (avec leur texte), puis les vidéos à regarder seulement.
async function rendBiblio(){
  const [prises,v]=await Promise.all([invoke('liste_prises').catch(()=>[]),invoke('videos')]);
  const sans=f=>f.replace(/\.[^.]+$/,'');
  biblio=[
    ['Prises à monter',prises.map(p=>({id:p.nom,nom:p.titre||p.nom,detail:p.nom.split('~').pop()}))],
    ['Vidéos en points',v.points.map(f=>({id:'points/'+f,nom:sans(f)}))],
    ['Écrans OBS',v.ecrans.map(f=>({id:'ecrans/'+f,nom:sans(f)}))],
    ['Autres montages',v.montages.map(f=>({id:'montages/'+f,nom:f}))]];
  $('#biblio').innerHTML=biblio.filter(g=>g[1].length).map(([t,l])=>`<h2>${t}</h2>`+l.map(x=>`<button data-v="${esc(x.id)}" aria-current="${x.id===courant}">${esc(x.nom)}${x.detail?`<small>${esc(x.detail)}</small>`:''}</button>`).join('')).join('');
}
function marque(id){courant=id;$$('[data-v]').forEach(b=>b.setAttribute('aria-current',b.dataset.v===id))}
$('#biblio').onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;b.blur();b.dataset.v.includes('/')?regarde(b.dataset.v):charge(b.dataset.v)};
function regarde(id){
  demande++;P=null;actif=-1;marque(id);document.body.classList.add('simple');$('#changes').hidden=true;
  vb.pause();vb.removeAttribute('src');vb.load();
  $('#eMontage').hidden=false;$('#eRush').hidden=true;$('#ecrans').classList.remove('deux');$('#eMontage .vide').hidden=true;
  const [d,n]=id.split('/');vr.src=`${MEDIA}/${d}/${encodeURIComponent(n)}`;
  $('#titre').textContent=n.replace(/\.[^.]+$/,'');$('#stats').textContent='Vidéo à regarder, sans texte à monter';
}

// Regroupe les mots en phrases (pause > 0,6 s ou ponctuation) et croise avec les coupes et les segments.
function analyse({cfg,words,segs}){
  const cuts=cfg.cuts||[],fixes=cfg.fixes||{},removed=new Set(),phrases=[];
  for(const [a,b] of cuts)for(let i=a;i<=b;i++)removed.add(i);
  const toOut=i=>{const s=segs.find(x=>i>=x.first&&i<=x.last);return s?+(s.outStart+Math.max(0,words[i].start-s.srcStart)).toFixed(2):null};
  let cur=null;
  words.forEach((w,i)=>{
    if(!cur||w.start-words[i-1].end>.6||/[.?!…]$/.test(fixes[i-1]??words[i-1].text)){cur={a:i,b:i,rush:+w.start.toFixed(2),words:[]};phrases.push(cur)}
    cur.b=i;cur.words.push({i,t:fixes[i]??w.text,cut:removed.has(i)});
  });
  phrases.forEach((p,k)=>{
    const n=p.words.filter(w=>w.cut).length,garde=p.words.find(w=>!w.cut),coupe=p.words.find(w=>w.cut);
    p.base=n===0?'gardée':n===p.words.length?'coupée':'partielle';
    p.out=garde?toOut(garde.i):null;
    p.raison=coupe?cuts.find(([a,b])=>coupe.i>=a&&coupe.i<=b)?.[2]||'':'';
    p.illus=(cfg.illus||[]).filter(x=>x.from<=p.b&&x.to>=p.a).map(x=>x.kind+(x.src?' '+x.src.split(/[\\/]/).pop():''));
    p.texte=p.words.map(w=>w.t).join(' ');
    p.fin=phrases[k+1]?phrases[k+1].rush:p.rush+2; // fin = début de la suivante
  });
  return phrases;
}
let demande=0;
async function charge(n){
  const moi=++demande;marque(n);
  let d;
  try{d=await invoke('lire_prise',{nom:n})}
  catch(e){
    if(moi!==demande)return;
    P=null;for(const v of [vr,vb]){v.removeAttribute('src');v.load()}
    document.body.classList.remove('simple');return panne(e,()=>charge(n));
  }
  if(moi!==demande)return;
  P={...d,phrases:analyse(d),notes:applique(d.notes,lit('attente:'+n))};
  document.body.classList.remove('simple');
  // Comme build.mjs : un mot trop long s'arrête au silence qu'il contient.
  for(const w of P.words)if(w.end-w.start>=.6){const s=P.silences.find(([a])=>a>w.start+.15&&a<w.end);if(s)w.end=s[0]}
  recalcule();metVue(vue);
  localStorage.setItem('prise',n);actif=-1;joue=-1;
  $('#titre').textContent=d.cfg.titre||n;
  for(const [v,ok,q] of [[vr,P.hasRendu,'rendu'],[vb,P.hasRush,'rush']]){
    if(ok)v.src=`${MEDIA}/prise/${encodeURIComponent(n)}/${q}`;else{v.removeAttribute('src');v.load()}
    v.parentNode.querySelector('.vide').hidden=ok;
  }
  $('#liste').scrollTop=0;
  rendTout();
}

// ---------- Affichage ----------
function compte(){
  const c={toutes:P.phrases.length,gardée:0,partielle:0,coupée:0,notées:0};
  for(const p of P.phrases){c[p.etat]++;if(noteDe(p,P.notes))c.notées++}
  return c;
}
function rendTout(){rendFiltres();rendBande();rendListe()}
function rendFiltres(){
  const c=compte();
  $('#stats').textContent=`${pluriel(c.toutes,'phrase')}, ${fmt(P.total)+' de montage'}, ${pluriel(c.notées,'note')}`;
  $('#filtres').innerHTML=[['toutes','Toutes'],['gardée','Gardées'],['partielle','Partielles'],['coupée','Coupées'],['notées','Notées']].map(([k,l])=>`<button class="filtre" data-f="${k}" aria-pressed="${filtre===k}">${l} ${c[k]}</button>`).join('');
}
// ---------- Couper par le texte ----------
// Choix rangé avec les notes, clé « c<premier mot> » : 'coupée' ou 'gardée'. Rien ne change dans la prise avant « Refaire le montage ».
const choix=p=>P.notes['c'+p.a];
function recalcule(){
  const W=P.words;P.garde=new Set();P.plans=[];P.total=0;
  for(const p of P.phrases){
    const c=choix(p);p.etat=c||p.base;p.dur=0;
    for(const w of p.words){if(c)w.cut=c==='coupée';else w.cut=!!(P.cfg.cuts||[]).some(([a,b])=>w.i>=a&&w.i<=b);if(!w.cut)P.garde.add(w.i)}
  }
  // Plans joués : mots gardés qui se suivent, coupés au-delà de 0,5 s de silence.
  let pl=null;
  for(const i of P.garde){
    if(pl&&pl.last===i-1&&W[i].start-W[i-1].end<=.5){pl.last=i;pl.e=W[i].end+.1}
    else{if(pl)pl.e=Math.min(pl.e,W[i].start);pl={first:i,last:i,s:Math.max(0,W[i].start-.1,W[i-1]?Math.min(W[i-1].end,W[i].start):0),e:W[i].end+.1};P.plans.push(pl)}
  }
  let k=0;
  for(const {first,last,s,e} of P.plans)for(let i=first;i<=last;i++){
    while(P.phrases[k].b<i)k++;
    P.phrases[k].dur+=(i===last?e:W[i+1].start)-(i===first?s:W[i].start);
  }
  for(const p of P.phrases){p.pos=P.total;P.total+=p.dur}
  const n=P.phrases.filter(choix).length;
  $('#changes').hidden=!n;
  $('#changesTexte').textContent=`${pluriel(n,'phrase')} changée${n>1?'s':''}. Le montage fera ${fmt(P.total)}, environ ${Math.ceil(P.total*9.5/60)} min de calcul.`;
}
function metChoix(l){
  const ch={};for(const [p,v] of l)ch['c'+p.a]=v;
  applique(P.notes,ch);garde(ch);recalcule();rendTout();
}
function bascule(k){
  const p=P.phrases[k];
  if(p.etat!=='coupée'&&!choix(p)&&P.phrases.filter(x=>x.etat!=='coupée').length<2){toast('Il faut garder au moins une phrase');return}
  metChoix([[p,choix(p)?null:p.base==='coupée'?'gardée':'coupée']]);
}
$('#toutAnnuler').onclick=()=>metChoix(P.phrases.filter(choix).map(p=>[p,null]));
$('#ecouter').onclick=()=>{
  metVue('apercu');
  const i=P.phrases.findIndex(choix),de=P.phrases[Math.max(0,i-1)],pl=P.plans.find(x=>x.e>de.rush);
  if(pl){vb.currentTime=Math.max(pl.s,de.rush-.1);vb.play().catch(()=>{})}
};
// Aperçu : on lit le rush en sautant ce qui est coupé.
(function saute(){
  requestAnimationFrame(saute);
  if(!P||vue!=='apercu'||vb.paused||vb.seeking)return;
  const t=vb.currentTime,pl=P.plans.find(x=>t<x.e-.02);
  if(!pl)vb.pause();else if(t<pl.s-.06)vb.currentTime=pl.s;
})();

// ---------- Travaux longs ----------
async function lance(travail){
  if(enTravail){toast('Un travail est déjà en cours');return}
  enTravail=true;$('#travailTexte').textContent='Démarrage…';$('#travail').hidden=false;$('#refaire').disabled=true;
  try{await invoke('lancer_travail',{nom:P.name,travail})}catch(e){finTravail({erreur:clair(e)})}
}
async function finTravail(d){
  enTravail=false;$('#travail').hidden=true;$('#refaire').disabled=false;
  if(d.erreur){$('#etatTravail').textContent=d.erreur;if(d.erreur==='Arrêté')toast('Travail arrêté');else $('#dlgTravail').showModal();return}
  await rendBiblio();
  if(d.quoi==='points'){toast('Vidéo en points prête, dans la colonne de gauche');return}
  // Les choix sont maintenant dans la nouvelle version : la prise d'origine les oublie.
  for(const [c,v] of Object.entries(choixEnvoyes))garde({[c]:null},d.nom);
  if(P?.name===d.nom)await charge(d.resultat);
  toast('Nouveau montage prêt, dans la colonne de gauche');
}
window.__TAURI__.event.listen('travail',({payload:d})=>d.etape?$('#travailTexte').textContent=d.etape:finTravail(d));
$('#arreter').onclick=()=>invoke('arreter_travail');
let choixEnvoyes={};
$('#refaire').onclick=()=>{
  const cuts=[];
  P.words.forEach((w,i)=>{
    if(P.garde.has(i))return;
    const r=(P.cfg.cuts||[]).find(([a,b])=>i>=a&&i<=b)?.[2]??'Coupé par dooc dans Atelier vidéo',d=cuts.at(-1);
    if(d&&d[1]===i-1&&d[2]===r)d[1]=i;else cuts.push([i,i,r]);
  });
  choixEnvoyes=Object.fromEntries(P.phrases.filter(choix).map(p=>['c'+p.a,choix(p)]));
  vr.pause();vb.pause();lance({quoi:'montage',cuts});
};
function points(){
  const p=P.phrases[actif];if(!p){toast('Choisir une phrase d’abord');return}
  const debut=Math.max(0,p.rush-.1),duree=Math.min(20,P.words[p.b].end+.2-debut);
  toast(`Environ ${Math.max(1,Math.round(duree*15/60))} min de calcul`);
  lance({quoi:'points',debut,duree});
}

// Bande : le montage dans l'ordre, un bloc par phrase gardée.
function rendBande(){
  $('#blocs').innerHTML=P.phrases.map((p,k)=>p.dur?`<div class="bloc${k===actif?' actif':''}${noteDe(p,P.notes)?' note':''}" data-k="${k}" style="flex-grow:${p.dur.toFixed(2)}"></div>`:'').join('');
  $('#bandeDuree').textContent=fmt(P.total);legende();bougeTete();
}
const legende=(p=P?.phrases[actif])=>$('#bandeTexte').textContent=p?`${p.dur?fmt(p.pos):'Coupée'}  ${p.texte}`:'Le montage dans l’ordre : un bloc = une phrase gardée';
const visible=(p,N,q)=>{
  if(filtre==='notées'?!noteDe(p,N):filtre!=='toutes'&&p.etat!==filtre)return false;
  return !q||p.texte.toLowerCase().includes(q)||noteDe(p,N).toLowerCase().includes(q);
};
function rendListe(){
  const N=P.notes,q=$('#cherche').value.trim().toLowerCase();
  let raisonPrec='';
  const html=P.phrases.map((p,k)=>{
    if(!visible(p,N,q))return'';
    const raison=p.raison&&p.raison!==raisonPrec?p.raison:'';raisonPrec=p.raison;
    const note=noteDe(p,N),meta=[{coupée:'Coupée',partielle:'En partie coupée'}[p.etat],...p.illus.map(x=>'Illustration : '+x)].filter(Boolean).join(', ');
    return `<div class="ph${k===actif?' actif':''}${choix(p)?' change':''}" data-k="${k}" id="ph${k}">
      <div class="tc"><b title="Dans le montage">${p.dur?fmt(p.pos):'—'}</b><small>rush ${fmt(p.rush)}</small></div>
      <button class="coupe" data-k="${k}" tabindex="-1">${choix(p)?'Annuler':p.base==='coupée'?'Remettre':'Couper'}</button>
      <div><div class="txt">${p.words.map(w=>`<span class="w${w.cut?' cut':''}">${esc(w.t)}</span>`).join(' ')}</div>
        ${meta?`<div class="meta">${esc(meta)}</div>`:''}${raison?`<div class="raison">Raison : ${esc(raison)}</div>`:''}</div>
      <div class="note">${note||k===actif?`<textarea placeholder="Note pour cette phrase" data-k="${k}" rows="${Math.min(4,1+(note.match(/\n/g)||[]).length)}">${esc(note)}</textarea>`:`<button class="ajout" data-k="${k}" tabindex="-1">+ Note</button>`}</div>
    </div>`}).join('');
  $('#liste').innerHTML=html||`<div class="rien">${filtre==='notées'?'Aucune note. Choisir une phrase puis appuyer sur N.':'Aucune phrase ne correspond.'}</div>`;
}

// Choisir une phrase : place les vidéos dessus. La lecture ne démarre jamais toute seule ; double-clic = lire.
const principal=()=>P&&(vue==='rush'||vue==='apercu')?vb:vr;
function choisit(k,{saut=true,defile=true}={}){
  const p=P.phrases[k];if(!p)return;
  actif=k;
  if(saut){
    vb.currentTime=Math.max(0,p.rush-.1);
    if(p.out!=null)vr.currentTime=Math.max(0,p.out-.1);
  }
  rendListe();rendBande();
  if(defile)$('#ph'+k)?.scrollIntoView({block:'nearest'});
}
function lit1(k){
  const p=P.phrases[k];if(!p)return;
  if(vue==='apercu'&&!p.dur||principal()===vr&&p.out==null){toast('Phrase coupée : visible seulement dans le rush');return}
  principal().play().catch(()=>{});
}
function voisine(d){
  const vis=$$('.ph').map(e=>+e.dataset.k),i=vis.indexOf(actif);
  choisit(vis[i<0?0:Math.max(0,Math.min(vis.length-1,i+d))]);
}
function focusNote(k){
  if(k<0)return;if(actif!==k)choisit(k,{saut:false});
  const t=$(`#ph${k} textarea`);if(t){t.focus();t.setSelectionRange(t.value.length,t.value.length)}
}

// Tête de lecture et phrase en cours, à partir de la vidéo affichée.
function phraseA(t,v){
  let best=-1;
  P.phrases.forEach((p,k)=>{const d=v===vr?p.out:p.rush;if(d!=null&&d<=t+.05)best=k});
  return best;
}
function bougeTete(){
  if(!P)return;
  const v=principal(),k=phraseA(v.currentTime,v),p=P.phrases[k];
  let part=0;
  if(p){
    const suite=v===vr?P.phrases.slice(k+1).find(x=>x.out!=null)?.out??vr.duration:p.fin,debut=v===vr?p.out:p.rush;
    part=Math.max(0,Math.min(1,(v.currentTime-debut)/(suite-debut)||0));
  }
  $('#tete').style.left=(p?(p.pos+part*p.dur)/P.total*100:0)+'%';
  if(k===joue)return;
  $$('.ph.joue').forEach(e=>e.classList.remove('joue'));joue=k;
  const el=$('#ph'+k);if(!el)return;
  el.classList.add('joue');
  if($('#suivre').checked&&!v.paused&&!$('#liste').matches(':hover')&&document.activeElement?.tagName!=='TEXTAREA')el.scrollIntoView({block:'center',behavior:'smooth'});
}
for(const v of [vr,vb])v.addEventListener('timeupdate',()=>v===principal()&&bougeTete());
for(const v of [vr,vb])v.addEventListener('error',()=>v.getAttribute('src')&&toast('Vidéo illisible. Le NAS est-il allumé ?'));

function metVue(v){
  vue=v;localStorage.setItem('vue',v);
  const r=v==='rush'||v==='apercu';
  $('#eMontage').hidden=r;$('#eRush').hidden=v==='montage';
  $('#ecrans').classList.toggle('deux',v==='deux');
  (r?vr:vb).pause();
  rendBoutons();bougeTete();
}

// Liste : clic, ajout de note, saisie.
$('#liste').addEventListener('click',e=>{
  if(!P||e.target.tagName==='TEXTAREA')return;
  const c=e.target.closest('.coupe');if(c){bascule(+c.dataset.k);return}
  const a=e.target.closest('.ajout');if(a){focusNote(+a.dataset.k);return}
  const d=e.target.closest('.ph');if(d&&e.detail<2)choisit(+d.dataset.k,{defile:false});
});
$('#liste').addEventListener('dblclick',e=>{const d=e.target.closest('.ph');if(P&&d&&!e.target.closest('button,textarea')){getSelection().empty();lit1(+d.dataset.k)}});
$('#liste').addEventListener('input',e=>{
  if(e.target.tagName!=='TEXTAREA')return;
  metNote(P.phrases[e.target.dataset.k],e.target.value.trim());
  rendFiltres();rendBande();
});
$('#filtres').addEventListener('click',e=>{const f=e.target.closest('.filtre');if(P&&f){filtre=f.dataset.f;rendFiltres();rendListe()}});
$('#cherche').addEventListener('input',()=>P&&rendListe());
const blocDe=e=>e.target.closest('.bloc')?.dataset.k;
$('#blocs').addEventListener('click',e=>{const k=blocDe(e);if(k&&e.detail<2)choisit(+k)});
$('#blocs').addEventListener('dblclick',e=>{const k=blocDe(e);if(k)lit1(+k)});
$('#blocs').addEventListener('mouseover',e=>{const k=blocDe(e);if(k)legende(P.phrases[k])});
$('#blocs').addEventListener('mouseleave',()=>legende());

// ---------- Consignes ----------
async function copier(){
  const N=P.notes;
  const lignes=P.phrases.filter(p=>noteDe(p,N)).map(p=>{
    const t=p.out!=null?`${fmt(p.out)} (montée)`:`${fmt(p.rush)} (rush, coupée)`;
    const ex=p.texte.length>40?p.texte.slice(0,40)+'…':p.texte;
    return `${t} « ${ex} » mots ${p.a}-${p.b} : ${noteDe(p,N).replace(/\s*\n\s*/g,' ')}`});
  if(!lignes.length){toast('Aucune note à copier');return}
  const txt=`${P.name} :\n`+lignes.join('\n');
  $('#sortie').value=txt;
  const ok=await navigator.clipboard.writeText(txt).then(()=>true,()=>false);
  $('#etatCopie').textContent=ok?`${pluriel(lignes.length,'note')} dans le presse-papiers. À coller dans Claude.`:'Copie bloquée : sélectionner le texte puis Ctrl+C.';
  $('#dlgConsignes').showModal();if(!ok)$('#sortie').select();
}
// Reprise des notes de l'ancienne page : on recolle le texte de son bouton « Copier les consignes ».
$('#reprendre').onclick=()=>P&&ACTIONS.reprendre.fait();
$('#valideReprise').onclick=()=>{
  const txt=$('#anciennes').value,court=n=>n.split('~').pop(),prise=txt.match(/^\s*(\S*prise-[\w-]+) :/)?.[1];
  if(prise&&court(prise)!==court(P.name)){$('#dlgReprendre').close();toast(`Ces notes sont pour ${court(prise)}. Choisir cette prise d’abord.`);return}
  let n=0;
  for(const m of txt.matchAll(/ mots (\d+)-\d+ : (.+)/g)){
    const p=P.phrases.find(p=>+m[1]>=p.a&&+m[1]<=p.b),v=m[2].trim();if(!p)continue;
    const deja=noteDe(p,P.notes);if(!deja.includes(v))metNote(p,deja?`${deja} / ${v}`:v);
    n++;
  }
  $('#dlgReprendre').close();rendTout();
  toast(n?`${pluriel(n,'note')} reprise${n>1?'s':''}`:'Aucune note trouvée dans ce texte');
};
$$('[data-ferme]').forEach(x=>x.onclick=()=>x.closest('dialog').close());

// ---------- FilmCraft ----------
let creation=false;
async function filmcraft(){
  if(creation){$('#dlgFilmcraft').showModal();return}
  const nom=P.name;
  try{
    if(await invoke('ouvrir_filmcraft',{nom})){vr.pause();vb.pause();toast('FilmCraft s’ouvre…');return}
    $('#fcTexte').textContent=`${nom.split('~').pop()} n’a pas encore de projet FilmCraft. Le créer relance le montage sur ce PC : coupes, sous-titres et habillage sont recalculés. Compter plusieurs minutes.`;
    $('#fcCreer').hidden=false;$('#fcCreer').onclick=()=>cree(nom);
    $('#dlgFilmcraft').showModal();
  }catch(e){toast(clair(e))}
}
async function cree(nom){
  creation=true;$('#fcCreer').hidden=true;
  $('#fcTexte').textContent='Création du projet en cours. Cette fenêtre peut se fermer, l’appli doit rester ouverte.';
  try{await invoke('creer_filmcraft',{nom});$('#dlgFilmcraft').close();toast('Projet créé, FilmCraft s’ouvre…');await invoke('ouvrir_filmcraft',{nom})}
  catch(e){$('#fcTexte').textContent=clair(e);if(!$('#dlgFilmcraft').open)$('#dlgFilmcraft').showModal()}
  finally{creation=false}
}

// ---------- Tiroir banque / écrans ----------
function rendGrille(){
  const l=banque?.[res];
  $('#grille').innerHTML=!banque?'<div class="rien">Chargement…</div>':!l?'<div class="rien">Dossier inaccessible. Le NAS est-il allumé ?</div>':
    l.map(f=>{const u=`${MEDIA}/${res}/${encodeURIComponent(f)}`,img=/\.(jpe?g|png|gif)$/i.test(f);
      return `<figure>${img?`<img loading="lazy" src="${u}" alt="">`:`<video controls preload="metadata" src="${u}#t=0.5"></video>`}${esc(f.replace(/\.[^.]+$/,''))}</figure>`}).join('')||'<div class="rien">Dossier vide.</div>';
}
async function tiroir(ouvre=!$('#tiroir').classList.contains('ouvert')){
  $('#tiroir').classList.toggle('ouvert',ouvre);rendBoutons();
  if(!ouvre){$('#grille').innerHTML='';return}
  banque=null;rendGrille();
  banque=await invoke('banque').catch(()=>({}));
  $('#nc').textContent=banque.clips?.length??'';$('#ne').textContent=banque.ecrans?.length??'';
  if($('#tiroir').classList.contains('ouvert'))rendGrille();
}
$('#fermeTiroir').onclick=()=>tiroir(false);
$$('[data-res]').forEach(x=>x.onclick=()=>{res=x.dataset.res;$$('[data-res]').forEach(y=>y.setAttribute('aria-pressed',x===y));rendGrille()});

// ---------- Clavier ----------
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||modif||$('dialog[open]'))return;
  const el=document.activeElement,saisie=el?.tagName==='TEXTAREA'||el?.tagName==='INPUT'&&el.type!=='checkbox'||el?.tagName==='SELECT';
  if(e.key==='Escape'){if(saisie)el.blur();else if($('#tiroir').classList.contains('ouvert'))tiroir(false);return}
  if(saisie)return;
  const saute=d=>()=>{const v=principal();v.currentTime=Math.max(0,v.currentTime+d)};
  const r={ArrowLeft:saute(-2),ArrowRight:saute(2),'/':()=>$('#cherche').focus(),ArrowDown:'suivante',ArrowUp:'precedente',' ':'lecture',n:'note',x:'couper',c:'copier',b:'banque',f:'filmcraft','?':'aide',1:'montage',2:'rush',3:'deux',4:'apercu'}[e.key.length===1?e.key.toLowerCase():e.key];
  const a=ACTIONS[r];
  if(!r||!P&&a&&!a.sansPrise)return;
  e.preventDefault();if(el?.tagName==='VIDEO')el.blur();
  a?a.fait():r();
});
addEventListener('contextmenu',e=>{if(!e.target.closest('textarea,input'))e.preventDefault()});
addEventListener('unhandledrejection',e=>toast(clair(e.reason)));
metVue(vue);
init();
