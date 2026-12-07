// Relecture d'un montage. Repris de video-ia/test-pitch/outils/page (index.html et analyse() de serveur.mjs).
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const invoke=window.__TAURI__.core.invoke, MEDIA='http://media.localhost';
const fmt=t=>{const m=Math.floor(t/60);return m+':'+(t-m*60).toFixed(1).padStart(4,'0')};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pluriel=(n,m)=>`${n} ${m}${n>1?'s':''}`;
const vr=$('#vr'), vb=$('#vb');
let P=null, actif=-1, joue=-1, filtre='toutes', vue=localStorage.getItem('vue')||'montage', banque=null, res='clips';
const toast=t=>{const e=$('#toast');e.textContent=t;e.classList.add('vu');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('vu'),2600)};

const ACTIONS={
  copier:{nom:'Copier les consignes',touche:'C',fait:()=>copier()},
  filmcraft:{nom:'Ouvrir dans FilmCraft',touche:'F',fait:()=>filmcraft()},
  banque:{nom:'Ouvrir la banque de clips',touche:'B',sansPrise:true,presse:()=>$('#tiroir').classList.contains('ouvert'),fait:()=>tiroir()},
  montage:{nom:'Voir le montage',touche:'1',sansPrise:true,presse:()=>vue==='montage',fait:()=>metVue('montage')},
  rush:{nom:'Voir le rush',touche:'2',sansPrise:true,presse:()=>vue==='rush',fait:()=>metVue('rush')},
  deux:{nom:'Voir les deux',touche:'3',sansPrise:true,presse:()=>vue==='deux',fait:()=>metVue('deux')},
  lecture:{nom:'Lecture / pause',touche:'Espace',repete:true,fait:()=>{const v=principal();v.paused?v.play().catch(()=>{}):v.pause()}},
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
function metNote(p,v){
  const ch={};
  for(const i of Object.keys(P.notes))if(+i>=p.a&&+i<=p.b)ch[i]=null;
  ch[p.a]=v||null;
  applique(P.notes,ch);
  localStorage.setItem('attente:'+P.name,JSON.stringify({...lit('attente:'+P.name),...ch}));
  clearTimeout(minuteur);minuteur=setTimeout(envoie,300);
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
window.__TAURI__.window.getCurrentWindow().onCloseRequested(async()=>{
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
  try{
    const l=await invoke('liste_prises');
    if(!l.length)throw 'Aucune prise dans video-ia/projets.';
    $('#sel').innerHTML=l.map(n=>`<option value="${n}">${esc(n.replace('~',' / '))}</option>`).join('');
    const dernier=localStorage.getItem('prise');
    $('#sel').value=l.includes(dernier)?dernier:l[0];
    await charge($('#sel').value);
    if(enAttente().length)envoie();
  }catch(e){panne(e,init)}
}
$('#sel').onchange=()=>{$('#sel').blur();charge($('#sel').value)};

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
    p.etat=n===0?'gardée':n===p.words.length?'coupée':'partielle';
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
  const moi=++demande;
  let d;
  try{d=await invoke('lire_prise',{nom:n})}
  catch(e){
    if(moi!==demande)return;
    P=null;for(const v of [vr,vb]){v.removeAttribute('src');v.load()}
    rendBande();return panne(e,()=>charge(n));
  }
  if(moi!==demande)return;
  P={...d,phrases:analyse(d),notes:applique(d.notes,lit('attente:'+n))};
  P.dureeMontee=d.segs.length?d.segs.at(-1).outStart+d.segs.at(-1).dur:null;
  localStorage.setItem('prise',n);actif=-1;joue=-1;
  $('#titre').textContent=d.cfg.titre||'';
  for(const [v,ok,q] of [[vr,P.hasRendu,'rendu'],[vb,P.hasRush,'rush']]){
    if(ok)v.src=`${MEDIA}/prise/${encodeURIComponent(n)}/${q}`;else{v.removeAttribute('src');v.load()}
    v.parentNode.querySelector('.vide').hidden=ok;
  }
  $('#courante').innerHTML='<div class="tc">Cliquer une phrase, ou utiliser ↑ ↓.</div>';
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
  $('#stats').textContent=`${pluriel(c.toutes,'phrase')}, ${P.dureeMontee!=null?fmt(P.dureeMontee)+' de montage':'pas de montage'}, ${pluriel(c.notées,'note')}`;
  $('#filtres').innerHTML=[['toutes','Toutes'],['gardée','Gardées'],['partielle','Partielles'],['coupée','Coupées'],['notées','Notées']].map(([k,l])=>`<button class="filtre" data-f="${k}" aria-pressed="${filtre===k}">${l} ${c[k]}</button>`).join('');
}
// Bande : 4 points = gardée, 2 = partielle, 1 point éteint = coupée. Le point du haut = une note.
const bornes=()=>[P.phrases[0]?.rush||0,P.phrases.at(-1)?.fin||1];
function rendBande(){
  const c=$('#bande canvas'),W=c.clientWidth,H=c.clientHeight,d=devicePixelRatio,g=c.getContext('2d');
  c.width=W*d;c.height=H*d;g.scale(d,d);if(!P)return;
  const n=Math.floor(W/7),[t0,t1]=bornes(),pt=(x,r)=>{g.beginPath();g.arc(x,H-4-r*8,2.3,0,7);g.fill()};
  g.fillStyle='#E8EAF0';
  for(let i=0;i<n;i++){
    const t=t0+(i+.5)/n*(t1-t0),k=P.phrases.findIndex(p=>t<p.fin),p=P.phrases[k];if(!p)continue;
    g.globalAlpha=k===actif?1:p.etat==='coupée'?.25:actif<0?.8:.5;
    for(let r=0;r<({gardée:4,partielle:2,coupée:1})[p.etat];r++)pt((i+.5)*W/n,r);
  }
  g.globalAlpha=1;
  for(const p of P.phrases)if(noteDe(p,P.notes))pt(Math.max(3,(p.rush-t0)/(t1-t0)*W),4.5);
  bougeTete();
}
const phraseBande=e=>{const r=$('#bande').getBoundingClientRect(),[t0,t1]=bornes(),t=t0+(e.clientX-r.left)/r.width*(t1-t0);return P.phrases.findIndex(p=>t<p.fin)};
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
    return `<div class="ph${k===actif?' actif':''}" data-k="${k}" id="ph${k}">
      <div class="tc"><b title="Dans le montage">${p.out==null?'—':fmt(p.out)}</b><small>rush ${fmt(p.rush)}</small></div>
      <div><div class="txt">${p.words.map(w=>`<span class="w${w.cut?' cut':''}">${esc(w.t)}</span>`).join(' ')}</div>
        ${meta?`<div class="meta">${esc(meta)}</div>`:''}${raison?`<div class="raison">Raison : ${esc(raison)}</div>`:''}</div>
      <div class="note">${note||k===actif?`<textarea placeholder="Note pour cette phrase" data-k="${k}" rows="${Math.min(4,1+(note.match(/\n/g)||[]).length)}">${esc(note)}</textarea>`:`<button class="ajout" data-k="${k}" tabindex="-1">+ Note</button>`}</div>
    </div>`}).join('');
  $('#liste').innerHTML=html||`<div class="rien">${filtre==='notées'?'Aucune note. Choisir une phrase puis appuyer sur N.':'Aucune phrase ne correspond.'}</div>`;
}

// Choisir une phrase : surligne, saute dans les deux vidéos.
const principal=()=>vue==='rush'?vb:vr;
function choisit(k,{saut=true,defile=true}={}){
  const p=P.phrases[k];if(!p)return;
  actif=k;
  if(saut){
    vb.currentTime=Math.max(0,p.rush-.2);
    if(p.out!=null)vr.currentTime=Math.max(0,p.out-.1);
    const v=principal();
    if(v===vr&&p.out==null){vr.pause();toast('Phrase coupée : visible seulement dans le rush')}
    else{v.play().catch(()=>{});if(vue==='deux')vb.pause()}
  }
  $('#courante').innerHTML=`<div class="tc"><span>Montage ${p.out==null?'— (coupée)':fmt(p.out)}</span><span>Rush ${fmt(p.rush)}</span><span>Mots ${p.a} à ${p.b}</span></div><p>${esc(p.texte)}</p>`;
  rendListe();rendBande();
  if(defile)$('#ph'+k)?.scrollIntoView({block:'nearest'});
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
  const v=principal(),k=phraseA(v.currentTime,v),p=P.phrases[k],[t0,t1]=bornes();
  const t=!p?t0:v===vr?Math.min(p.fin,p.rush+(v.currentTime-p.out)):v.currentTime;
  $('#tete').style.left=Math.max(0,Math.min(1,(t-t0)/(t1-t0)))*100+'%';
  if(k===joue)return;
  $$('.ph.joue').forEach(e=>e.classList.remove('joue'));joue=k;
  const el=$('#ph'+k);if(!el)return;
  el.classList.add('joue');
  if($('#suivre').checked&&!v.paused&&!$('#liste').matches(':hover')&&document.activeElement?.tagName!=='TEXTAREA')el.scrollIntoView({block:'center',behavior:'smooth'});
}
vr.addEventListener('timeupdate',()=>vue!=='rush'&&bougeTete());
vb.addEventListener('timeupdate',()=>vue==='rush'&&bougeTete());
for(const v of [vr,vb])v.addEventListener('error',()=>v.getAttribute('src')&&toast('Vidéo illisible. Le NAS est-il allumé ?'));

function metVue(v){
  vue=v;localStorage.setItem('vue',v);
  $('#eMontage').hidden=v==='rush';$('#eRush').hidden=v==='montage';
  $('#ecrans').classList.toggle('deux',v==='deux');
  if(v==='montage')vb.pause();if(v==='rush')vr.pause();
  rendBoutons();bougeTete();
}

// Liste : clic, ajout de note, saisie.
$('#liste').addEventListener('click',e=>{
  if(!P||e.target.tagName==='TEXTAREA')return;
  const a=e.target.closest('.ajout');if(a){focusNote(+a.dataset.k);return}
  const d=e.target.closest('.ph');if(d)choisit(+d.dataset.k,{defile:false});
});
$('#liste').addEventListener('input',e=>{
  if(e.target.tagName!=='TEXTAREA')return;
  metNote(P.phrases[e.target.dataset.k],e.target.value.trim());
  rendFiltres();rendBande();
});
$('#filtres').addEventListener('click',e=>{const f=e.target.closest('.filtre');if(P&&f){filtre=f.dataset.f;rendFiltres();rendListe()}});
$('#cherche').addEventListener('input',()=>P&&rendListe());
$('#bande').addEventListener('click',e=>P&&choisit(phraseBande(e)));
$('#bande').addEventListener('mousemove',e=>{const p=P?.phrases[phraseBande(e)];$('#bande').title=p?`${fmt(p.rush)} ${p.texte.slice(0,60)}`:''});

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
  const r={ArrowLeft:saute(-2),ArrowRight:saute(2),'/':()=>$('#cherche').focus(),ArrowDown:'suivante',ArrowUp:'precedente',' ':'lecture',n:'note',c:'copier',b:'banque',f:'filmcraft','?':'aide',1:'montage',2:'rush',3:'deux'}[e.key.length===1?e.key.toLowerCase():e.key];
  const a=ACTIONS[r];
  if(!r||!P&&!a?.sansPrise)return;
  e.preventDefault();if(el?.tagName==='VIDEO')el.blur();
  a?a.fait():r();
});
addEventListener('resize',rendBande);
addEventListener('contextmenu',e=>{if(!e.target.closest('textarea,input'))e.preventDefault()});
addEventListener('unhandledrejection',e=>toast(clair(e.reason)));
metVue(vue);
init();
