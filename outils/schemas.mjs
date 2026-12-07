// Schémas dessinés par les points (moteur : video-ia/test-pitch/outils/points.mjs). Pixels 1080 × 1920, dessin au-dessus des sous-titres.
// schema({ modele, texte }, onde) → { traits, noms: [[x, y, alignement ASS, texte]] }
const cercle = (x, y, r) => Array.from({ length: 73 }, (_, i) => { const t = i * Math.PI / 36; return [x + r * Math.sin(t), y - r * Math.cos(t)]; });
const arc = (x, y, rx, ry, a, z) => Array.from({ length: 25 }, (_, i) => { const t = (a + (z - a) * i / 24) * Math.PI / 180; return [x + rx * Math.sin(t), y - ry * Math.cos(t)]; });
// Caractères en traits, dans une case de 4 × 6.
const C = {
  0: [arc(2, 3, 2, 3, 0, 360)], 1: [[[.6, 1.4], [2.2, 0], [2.2, 6]]], 2: [[...arc(2, 1.8, 1.9, 1.8, -80, 120), [0, 6], [4, 6]]],
  3: [arc(1.9, 1.5, 1.7, 1.5, -70, 180), arc(1.9, 4.5, 2, 1.5, 0, 250)], 4: [[[3, 6], [3, 0], [0, 4.2], [4, 4.2]]],
  5: [[[3.7, 0], [.6, 0], [.4, 2.7], ...arc(1.9, 4.1, 2, 1.9, -35, 235)]], 6: [[[3, 0], ...arc(2, 4.1, 1.9, 1.9, -60, 300)]], 7: [[[0, 0], [4, 0], [1.4, 6]]],
  8: [arc(2, 1.5, 1.6, 1.5, 0, 360), arc(2, 4.5, 2, 1.5, 0, 360)], 9: [[...arc(2, 1.9, 1.9, 1.9, 120, 480), [1, 6]]],
  '%': [arc(.9, 1.1, .9, 1.1, 0, 360), arc(3.1, 4.9, .9, 1.1, 0, 360), [[3.6, 0], [.4, 6]]], '€': [arc(2.6, 3, 2, 3, 40, -220), [[0, 2.4], [2.8, 2.4]], [[0, 3.6], [2.8, 3.6]]],
  h: [[[.5, 0], [.5, 6]], [...arc(2, 3.6, 1.5, 1.4, -90, 90), [3.5, 6]]], k: [[[.5, 0], [.5, 6]], [[3.4, 2], [.5, 4.2]], [[1.6, 3.5], [3.6, 6]]],
  m: [[[0, 6], [0, 2.2]], [...arc(1, 3.4, 1, 1.2, -90, 90), [2, 6]], [...arc(3, 3.4, 1, 1.2, -90, 90), [4, 6]]], s: [[...arc(2, 3, 1.5, 1, 70, -180), ...arc(2, 5, 1.6, 1, 0, 250)]],
  x: [[[.4, 2], [3.6, 6]], [[3.6, 2], [.4, 6]]], '+': [[[2, 1.4], [2, 4.6]], [[.4, 3], [3.6, 3]]], '-': [[[.6, 3], [3.4, 3]]], '/': [[[3.6, 0], [.4, 6]]], ',': [[[2.2, 5.4], [1.6, 6.8]]], '.': [[[1.9, 5.8], [2.1, 6]]], ' ': [],
};
export const dessinables = (t) => [...t.toLowerCase()].filter((c) => C[c]).join('').slice(0, 6);
const ecrit = (t, cx, cy, haut) => {
  const l = [...dessinables(t).trim()], pas = (c) => c === ' ' ? 2 : ',.'.includes(c) ? 3.4 : 5.2, larg = l.reduce((n, c) => n + pas(c), 0);
  const e = Math.min(haut / 6, 800 / larg), y0 = cy - 3 * e;
  let x0 = cx - (larg - 1.2) * e / 2;
  return l.flatMap((c) => { const g = x0; x0 += pas(c) * e; return C[c].map((tr) => tr.map(([x, y]) => [g + x * e, y0 + y * e])); });
};

export function schema({ modele, texte = '' }, onde) {
  const l = texte.split('\n').map((x) => x.trim()).filter(Boolean);
  if (modele === 'onde') return { traits: onde.map((a, i) => { const x = 110 + i * 860 / (onde.length - 1), y = 20 + 300 * a; return [[x, 800 - y], [x, 800 + y]]; }), noms: [] };
  if (modele === 'chiffre') {
    if (!l[0] || !dessinables(l[0]).trim()) throw new Error('Schéma « chiffre » : il faut un nombre sur la première ligne');
    return { traits: ecrit(l[0], 540, 700, 520), noms: l[1] ? [[540, 1080, 5, l[1]]] : [] };
  }
  if (!l.length) throw new Error('Schéma : il faut au moins une ligne de texte');
  if (modele === 'etapes') {
    const n = Math.min(3, l.length), pas = 350, y0 = 780 - (n - 1) * pas / 2, traits = [], noms = [];
    l.slice(0, 3).forEach((t, i) => {
      const y = y0 + i * pas;
      traits.push(cercle(290, y, 105), ...ecrit(String(i + 1), 290, y, 110)); noms.push([440, y, 4, t]);
      if (i < n - 1) traits.push([[290, y + 120], [290, y + pas - 125]], [[265, y + pas - 152], [290, y + pas - 125], [315, y + pas - 152]]);
    });
    return { traits, noms };
  }
  if (modele === 'barres') {
    const b = l.slice(0, 4).map((t) => { const m = t.match(/(\d[\d ]*(?:[.,]\d+)?)\D*$/); return { nom: m ? t.slice(0, m.index).trim() : t, v: m ? parseFloat(m[1].replace(/ /g, '').replace(',', '.')) : 0, val: m ? t.slice(m.index).trim() : '' }; });
    const max = Math.max(...b.map((x) => x.v));
    if (!max) throw new Error('Schéma « barres » : finir chaque ligne par un nombre');
    const larg = Math.min(190, 620 / b.length), pas = 860 / b.length, traits = [[[110, 1120], [970, 1120]]], noms = [];
    b.forEach(({ nom, v, val }, i) => {
      const x = 110 + pas * (i + .5), h = Math.max(12, 700 * v / max), g = x - larg / 2, d = x + larg / 2;
      traits.push([[g, 1120], [g, 1120 - h], [d, 1120 - h], [d, 1120]]);
      for (let y = 1120 - 45; y > 1120 - h + 20; y -= 45) traits.push([[g + 14, y], [d - 14, y]]);
      noms.push([x, 1160, 8, nom], [x, 1100 - h, 2, val]);
    });
    return { traits, noms };
  }
  throw new Error('Schéma inconnu : ' + modele);
}
