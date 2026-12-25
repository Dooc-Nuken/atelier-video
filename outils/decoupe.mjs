// Premier découpage d'un rush, sans IA : à partir des mots horodatés (fins déjà recalées sur les silences) et du script s'il existe.
// decoupe(words, script) → [[premier mot, dernier mot, raison], …]. dooc garde la main : chaque coupe se remet d'un clic.
// prises(words, script, scores) → { cuts, choix } : choix = phrases redites où rien ne décide, [{ prises: [{ a, b, score? }], garde }].
const nu = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’]/g, "'").replace(/[^a-z0-9' ]/g, '').trim();
const CLAP = /^(coupe|coupes|coupee|coupez|couper)$/, ANNONCE = /^(passage|prise|plan|scene)$/, RATE = /^(rate|ratee|rates|mauvaise|poubelle)$/;
const HESITE = /^(euh+|heu+|hum+|hmm+|mmh*)$/;
const DOUBLE = new Set("je tu il elle on le la les un une des de du et que qui mais pour dans ca c'est j'ai".split(' '));
export const RAISON_PRISE = 'Autre prise, à choisir'; // même texte que ui/prises.js

// Score d'une prise dans projet/scores.json (video-ia#32) : moyenne des phrases qui commencent dedans, ou null.
function scoreDe(scores, a, b) {
  const l = (Array.isArray(scores) ? scores : scores?.phrases || []).filter((s) => { const i = s.from ?? s.premier; return i >= a && i <= b && typeof s.score === 'number'; });
  return l.length ? +(l.reduce((t, s) => t + s.score, 0) / l.length).toFixed(1) : null;
}

// Meilleur alignement local des mots `a` dans `b` : positions de `b` retrouvées.
function retrouve(a, b) {
  const L = a.length, C = b.length, s = Array.from({ length: L + 1 }, () => new Int16Array(C + 1));
  let top = 0, ti = 0, tj = 0;
  for (let i = 1; i <= L; i++) for (let j = 1; j <= C; j++) {
    s[i][j] = Math.max(0, s[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1), s[i - 1][j] - 1, s[i][j - 1] - 1);
    if (s[i][j] > top) { top = s[i][j]; ti = i; tj = j; }
  }
  const pos = [];
  for (let i = ti, j = tj; i && j && s[i][j];) {
    if (s[i][j] === s[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1)) { if (a[i - 1] === b[j - 1]) pos.push(j - 1); i--; j--; }
    else if (s[i][j] === s[i - 1][j] - 1) i--; else j--;
  }
  return pos;
}

// `y` ne fait que redire la fin de `x` (« 30 secondes de ma voix, 5 minutes de travail. … 5 minutes de travail. »).
const finSeule = (x, y) => y.m.length >= 3 && y.m.length < x.m.length && y.m.every((m, i) => m === x.m[x.m.length - y.m.length + i]);

// Mots parasites (#23). Ils ont aussi un sens normal, et couper un vrai mot est plus grave que laisser un parasite :
// une pause ne suffit pas, il faut aussi la place dans la phrase et souvent la virgule de la transcription.
// Jamais seuls : « voilà », « quoi », « tu vois » en début de phrase, « bon » en fin, un prénom « Ben ».
const SURS = ['bah', 'du coup', 'en fait', 'bon ben'].map((e) => e.split(' ')); // en début de phrase
const ENTRE_VIRGULES = new Set(['bah', 'ben', 'du coup', 'en fait', 'genre']);
const EN_FIN = new Set(['bah', 'du coup', 'en fait', 'voila', 'quoi']); // après une virgule, avant un point
const APRES_BON = new Set("alors donc on je j'ai nous maintenant aujourd'hui".split(' '));
function motsParasites(words, W, pause) {
  const txt = (i) => words[i]?.text ?? '', virgule = (i) => /,$/.test(txt(i)), debut = (i) => i === 0 || /[.?!…]$/.test(txt(i - 1));
  const suit = (z) => virgule(z - 1) || pause(z) >= 0.2 && !/[?!]$/.test(txt(z - 1));
  const dit = (i, e) => e.every((m, k) => W[i + k] === m && (!k || pause(i + k) < 0.2 && !/[.?!…,]$/.test(txt(i + k - 1))));
  // Fin d'une suite de parasites sûrs collés ou séparés par une virgule (« bah du coup »), ou i.
  const surs = (i) => {
    let z = i;
    for (let e; (e = SURS.find((x) => dit(z, x))) && (z === i || pause(z) < 0.2 || virgule(z - 1)) && (z === i || !debut(z));) z += e.length;
    return z;
  };
  const l = [];
  for (let a = 0; a < words.length; a++) {
    if (debut(a)) {
      // « Bon, du coup, » : « bon » ou « ben » devant un parasite sûr part avec lui.
      const d = (W[a] === 'bon' || W[a] === 'ben') && (virgule(a) || pause(a + 1) < 0.2) && surs(a + 1) > a + 1 ? a + 1 : a;
      const z = surs(d);
      // « du coup de fil », « en fait de sport » : de vrais mots.
      if (z > d && suit(z) && !/^(de$|d')/.test(W[z] ?? '')) { l.push([a, z - 1]); a = z - 1; continue; }
      if (W[a] === 'bon' && virgule(a) && pause(a + 1) >= 0.2 && APRES_BON.has(W[a + 1])) { l.push([a, a]); continue; }
    }
    const e = [...ENTRE_VIRGULES, ...EN_FIN].map((x) => x.split(' ')).find((x) => dit(a, x));
    if (!e) { if (W[a] === 'bah' && pause(a) >= 0.2 && pause(a + 1) >= 0.2) l.push([a, a]); continue; }
    const z = a + e.length, nom = e.join(' '), apresVirgule = !debut(a) && virgule(a - 1);
    const entre = apresVirgule && virgule(z - 1) && ENTRE_VIRGULES.has(nom) && !/^[A-Z]/.test(txt(a));
    const fin = apresVirgule && EN_FIN.has(nom) && (/[.…]$/.test(txt(z - 1)) || z === words.length && !/[?!]$/.test(txt(z - 1)));
    if (entre || fin || nom === 'bah' && pause(a) >= 0.2 && pause(z) >= 0.2) { l.push([a, z - 1]); a = z - 1; }
  }
  return l;
}

export const decoupe = (words, script = '') => prises(words, script).cuts;

export function prises(words, script = '', scores = null) {
  const W = words.map((w) => nu(w.text)), raison = new Array(words.length).fill('');
  const coupe = (a, b, r) => { for (let i = a; i <= b; i++) raison[i] ||= r; };
  const pause = (i) => i <= 0 || i >= words.length ? 9 : words[i].start - words[i - 1].end;

  // 1. « coupé » dit seul, ou après « passage 3 » : le montage s'arrête juste avant. « Raté, coupé » enlève toute la prise.
  let debut = 0;
  W.forEach((m, i) => {
    if (!CLAP.test(m) || pause(i + 1) < 0.35 && !/[.!?]$/.test(words[i].text)) return;
    let a = i, rate = false;
    for (let k = i - 1; k >= Math.max(debut, i - 5); k--) if (ANNONCE.test(W[k]) && pause(k) >= 0.15 || RATE.test(W[k])) { a = k; rate ||= RATE.test(W[k]); }
    if (a === i && pause(i) < 0.2) return; // « le texte que j'ai coupé » : une vraie phrase
    coupe(a, i, '« Coupé » dit à la fin');
    if (rate) coupe(debut, a, 'Prise annoncée ratée');
    debut = i + 1;
  });
  const tournage = debut > 0, choix = [];

  // 2. Hésitations et petits mots dits deux fois
  W.forEach((m, i) => {
    if (HESITE.test(m)) coupe(i, i, 'Hésitation');
    else if (DOUBLE.has(m) && W[i + 1] === m) coupe(i, i, 'Mot dit deux fois');
  });

  motsParasites(words, W, pause).forEach(([a, b]) => coupe(a, b, 'Mot parasite'));

  // 3. Phrases restantes
  const phrases = [];
  let p = null;
  words.forEach((w, i) => {
    if (raison[i] && !/Hésitation|deux fois|parasite/.test(raison[i])) { p = null; return; }
    if (!p || pause(i) > 0.6 || /[.?!…]$/.test(words[i - 1].text)) phrases.push(p = { a: i, b: i });
    p.b = i;
  });
  for (const x of phrases) x.m = Array.from({ length: x.b - x.a + 1 }, (_, k) => x.a + k).filter((i) => !raison[i] && W[i]).map((i) => W[i]);

  const texte = nu(script.replace(/\s+/g, ' ')).split(' ').filter(Boolean);
  if (texte.length >= 5) {
    // Avec le script : on garde, pour chaque endroit du texte, la dernière prise complète.
    for (const x of phrases) { x.pos = retrouve(x.m, texte); x.hors = x.pos.length < Math.max(1, x.m.length * 0.45); }
    const vus = [];
    for (const x of phrases.toReversed()) {
      if (x.hors) { coupe(x.a, x.b, 'Pas dans le script'); continue; }
      const commun = (y) => x.pos.filter((q) => y.pos.includes(q)).length;
      // La fin redite seule ne remplace pas la phrase entière, sauf si le reste est redit aussi.
      const seules = vus.filter((y) => !y.out && finSeule(x, y));
      if (x.pos.filter((q) => vus.some((y) => !y.out && !seules.includes(y) && y.pos.includes(q))).length < x.pos.length * 0.3) for (const y of seules) { y.out = true; coupe(y.a, y.b, 'Fin redite seule'); }
      const deja = x.pos.filter((q) => vus.some((y) => !y.out && y.pos.includes(q))).length;
      if (deja >= x.pos.length * 0.6) { coupe(x.a, x.b, 'Redite plus loin'); continue; }
      // Une reprise abandonnée en route ne remplace pas la prise complète d'avant.
      for (const y of vus) if (!y.out && y.pos.length < x.pos.length * 0.7 && commun(y) >= y.pos.length * 0.9) { y.out = true; coupe(y.a, y.b, 'Reprise abandonnée'); }
      vus.push(x);
    }
  } else {
    // Sans script : une phrase redite dans les 6 suivantes saute, la dernière prise reste.
    const reprise = new Map(); // phrase → [première, dernière phrase de sa reprise]
    phrases.forEach((x, k) => {
      if (x.m.length < 3) return;
      const redit = (y) => {
        let tete = 0; while (tete < x.m.length && x.m[tete] === y[tete]) tete++;
        return tete >= Math.max(3, x.m.length * 0.6) || retrouve(x.m, y).length >= Math.max(3, x.m.length * 0.75);
      };
      // La reprise peut être dite en plusieurs phrases : on compare à ce qui suit, sur une fois et demie la longueur.
      for (let j = k + 1; j < Math.min(phrases.length, k + 7); j++) {
        const suite = phrases.slice(j, j + 5).flatMap((y) => y.m).slice(0, Math.ceil(x.m.length * 1.5));
        if (!redit(phrases[j].m) && !redit(suite)) continue;
        let z = j; while (z < Math.min(phrases.length, j + 5) - 1 && !redit(phrases.slice(j, z + 1).flatMap((y) => y.m))) z++;
        reprise.set(k, [j, z]);
        return;
      }
    });
    // En mode tournage, dooc a déjà dit ce qui est raté : la dernière prise suffit.
    if (tournage) for (const k of reprise.keys()) coupe(phrases[k].a, phrases[k].b, 'Redite plus loin');
    else {
      // Sinon il reste un doute : la phrase est « à choisir ». Par défaut le meilleur score s'il y en a un pour chaque prise, ou la dernière.
      const suivies = new Set([...reprise.values()].map(([j]) => j));
      for (const k of reprise.keys()) {
        if (suivies.has(k)) continue;
        const l = [[phrases[k].a, phrases[k].b]];
        // Une reprise elle-même redite plus loin ne compte que pour sa première phrase, comme sans choix.
        for (let c = k; reprise.has(c);) { const [j, z] = reprise.get(c); l.push([phrases[j].a, phrases[reprise.has(j) ? j : z].b]); c = j; }
        const g = { prises: l.map(([a, b]) => { const sc = scoreDe(scores, a, b); return sc == null ? { a, b } : { a, b, score: sc }; }), garde: l.length - 1 };
        if (g.prises.every((p) => p.score != null)) g.garde = g.prises.reduce((m, p, i) => p.score > g.prises[m].score ? i : m, g.garde);
        g.prises.forEach((p, i) => { if (i !== g.garde) coupe(p.a, p.b, RAISON_PRISE); });
        choix.push(g);
      }
    }
    // Une fin de phrase redite seule, dans les 3 phrases gardées qui suivent, saute : la phrase entière reste.
    // Jamais dans une prise à choisir : l'interface la montre comme gardée.
    const ecartee = (x) => raison.slice(x.a, x.b + 1).some((r) => r === 'Redite plus loin' || r === RAISON_PRISE);
    const aChoisir = (x) => choix.some((g) => g.prises.some((p) => x.a >= p.a && x.b <= p.b));
    const gardees = phrases.filter((x) => x.m.length && !ecartee(x));
    gardees.forEach((y, k) => { if (!aChoisir(y) && gardees.slice(Math.max(0, k - 3), k).some((x) => finSeule(x, y))) coupe(y.a, y.b, 'Fin redite seule'); });
  }

  if (raison.every(Boolean)) return { cuts: [], choix: [] }; // tout couper n'aide personne
  const cuts = [];
  raison.forEach((r, i) => { if (!r) return; const d = cuts.at(-1); if (d && d[1] === i - 1 && d[2] === r) d[1] = i; else cuts.push([i, i, r]); });
  return { cuts, choix };
}
