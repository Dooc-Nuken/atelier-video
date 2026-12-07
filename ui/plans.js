// Plans du montage : même calcul que video-ia/test-pitch/outils/build.mjs (sections 2), pour que l'aperçu tombe à l'image près.
// W : mots ; G : index gardés, dans l'ordre ; rognes : [{ from, to, debut, fin }] en secondes. Rend [{ first, last, s, e }] en temps du rush.
function calcPlans(W,G,cfg,rognes){
  const D=new Map(),F=new Map(),avance=cfg.lead??.2,suite=cfg.tail??.2,marge=.1,S=[];
  for(const r of rognes){if(r.debut)D.set(r.from,r.debut);if(r.fin)F.set(r.to,r.fin)}
  let c=null;
  G.forEach((i,k)=>{
    const av=G[k-1],saut=k>0&&av!==i-1,trou=k>0&&W[i].start-W[av].end>.5,colle=k>0&&!saut&&!trou&&(D.has(i)||F.has(av));
    if(!c||saut||trou||colle){
      const g=i?Math.max(0,W[i].start-W[i-1].end):0;
      S.push(c={first:i,last:i,saut,colle,s:W[i].start-(i?colle?g/2:Math.min(saut?marge:avance,g/2):Math.min(.15,W[i].start))});
    }
    c.last=i;
  });
  S.forEach((p,n)=>{
    const a=W[p.last],b=W[p.last+1],q=S[n+1],g=b?Math.max(0,b.start-a.end):0;
    p.e=a.end+(!b?.6:q?.colle?g/2:Math.min(q?.saut?marge:suite,g/2));
  });
  S.forEach((p,n)=>{
    const d=D.get(p.first)||0,f=F.get(p.last)||0;
    if(d)p.s=Math.max(0,d>0&&n?Math.min(p.s,Math.max(p.s-d,S[n-1].e)):p.s-d);
    if(f)p.e=f>0&&S[n+1]?Math.max(p.e,Math.min(p.e+f,S[n+1].s)):p.e+f;
    if(d||f)p.e=Math.max(p.e,p.s+2/30);
    p.e=p.s+Math.round((p.e-p.s)*30)/30;
  });
  return S;
}
