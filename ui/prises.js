// Prises d'une même phrase. cfg.choix, écrit par outils/decoupe.mjs : [{ prises: [{ a, b, score? }], garde }], seulement là où ni le script ni « raté, coupé » ne décident.
// Le choix de dooc est rangé avec les notes : clé p<premier mot de la première prise>, valeur = numéro de la prise gardée. Testé par tests/prises.test.mjs.
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const RAISON_PRISE='Autre prise, à choisir'; // même texte que outils/decoupe.mjs
const cleChoix=g=>'p'+g.prises[0].a;
const priseChoisie=(g,N)=>N[cleChoix(g)]!=null?+N[cleChoix(g)]:g.garde;
const choisitPrise=(g,k)=>({[cleChoix(g)]:k===g.garde?null:String(k)});
const groupeDe=(choix,i)=>(choix||[]).find(g=>g.prises.some(p=>i>=p.a&&i<=p.b));
const autrePrise=(g,i,N)=>g.prises.findIndex(p=>i>=p.a&&i<=p.b)!==priseChoisie(g,N);
// Un mot d'une prise à choisir : coupé s'il est dans une autre prise que la choisie, ou coupé pour une autre raison (hésitation…).
function motCoupe(i,cuts,choix,N){
  const r=cuts.find(([a,b])=>i>=a&&i<=b)?.[2],g=groupeDe(choix,i);
  return g?autrePrise(g,i,N)||!!r&&r!==RAISON_PRISE:!!r;
}
const lignesPrises=(g,W,N)=>g.prises.map((p,k)=>({a:p.a,b:p.b,texte:W.slice(p.a,p.b+1).map(w=>w.text).join(' '),duree:+(W[p.b].end-W[p.a].start).toFixed(1),score:p.score??null,debut:W[p.a].start,fin:W[p.b].end,choisie:k===priseChoisie(g,N)}));
const htmlPrises=(g,W,N)=>`<div class="prises"><span>Prises à comparer</span>${lignesPrises(g,W,N).map((l,k)=>`<div class="prise${l.choisie?' choisie':''}"><button data-lire="${l.debut},${l.fin}" title="Lire cette prise dans le rush" tabindex="-1">Lire</button><button data-prise="${k}" aria-pressed="${l.choisie}" tabindex="-1">${l.choisie?'Gardée':'Garder'}</button><span>${esc(l.texte)}</span><small>${String(l.duree).replace('.',',')} s${l.score==null?'':`, score ${l.score}`}</small></div>`).join('')}</div>`;
// Coupes envoyées à « Refaire le montage » : les prises non choisies gardent leur raison, pour que la nouvelle version les reconnaisse.
function cutsMontage(W,garde,cuts,choix,N){
  const l=[];
  W.forEach((w,i)=>{
    if(garde.has(i))return;
    const c=cuts.find(([a,b])=>i>=a&&i<=b)?.[2],g=groupeDe(choix,i);
    const r=g&&autrePrise(g,i,N)?RAISON_PRISE:c&&c!==RAISON_PRISE?c:'Coupé par dooc dans Atelier vidéo',d=l.at(-1);
    if(d&&d[1]===i-1&&d[2]===r)d[1]=i;else l.push([i,i,r]);
  });
  return l;
}
const choixMontage=(choix,N)=>(choix||[]).map(g=>({...g,garde:priseChoisie(g,N)}));
