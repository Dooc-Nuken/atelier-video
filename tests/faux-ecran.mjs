// Faux écran : charge les vrais scripts de ui/ avec un DOM réduit et de faux appels à Rust, sans dépendance.
// Sert à compter les gestes du parcours « rush → vidéo exportée » (voir parcours.test.mjs).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lis = (f) => readFileSync(new URL('../ui/' + f, import.meta.url), 'utf8');
export const tour = () => new Promise((r) => setImmediate(r));

export async function ouvreAppli({ immich = [], scripts = [], stockage = {} } = {}) {
  const elements = new Map(), appels = [], ecoutes = {}, minuteurs = new Map();
  let numero = 0;
  const element = () => {
    const classes = new Set(), ev = {};
    const e = {
      value: '', textContent: '', innerHTML: '', title: '', hidden: false, disabled: false, checked: false, open: false, paused: true, currentTime: 0, dataset: {}, style: {}, ev,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, v = !classes.has(c)) => (v ? classes.add(c) : classes.delete(c), v) },
      showModal() { e.open = true; }, show() { e.open = true; }, close() { e.open = false; },
      focus() { if (!e.disabled) document.activeElement = e; }, blur() { document.activeElement = null; },
      addEventListener: (t, f) => (ev[t] ??= []).push(f),
      select() {}, add() {}, setAttribute() {}, removeAttribute() {}, load() {}, pause() {}, play: () => Promise.resolve(), scrollIntoView() {}, closest: () => null, matches: () => false, querySelector: () => element(),
    };
    e.parentNode = { querySelector: () => element() };
    return e;
  };
  const $ = (s) => elements.get(s) ?? elements.set(s, element()).get(s);
  const document = {
    activeElement: null, body: element(), hasFocus: () => true, ev: {},
    querySelector: (s) => s.startsWith('dialog[open]') ? [...elements].find(([k, e]) => e.open && k !== '#dlgReglages')?.[1] ?? null : $(s),
    querySelectorAll: () => [],
    addEventListener: (t, f) => (document.ev[t] ??= []).push(f),
  };
  const localStorage = Object.defineProperties({ ...stockage }, {
    getItem: { value(k) { return this[k] ?? null; } }, setItem: { value(k, v) { this[k] = String(v); } }, removeItem: { value(k) { delete this[k]; } },
  });
  // Réponses de Rust. Un appel peut rester sans réponse (`retenus`) pour regarder l'écran pendant l'attente.
  const prises = {}, retenus = new Set();
  const reponses = {
    liste_prises: () => Object.keys(prises).map((nom) => ({ nom, titre: prises[nom].cfg.titre, montee: prises[nom].hasRendu })),
    lire_prise: ({ nom }) => structuredClone(prises[nom]),
    videos: () => ({ montages: [], points: [], ecrans: [] }),
    immich_liste: () => immich, immich_voir: () => true, immich_envoyer: () => 'envoye', scripts: () => structuredClone(scripts),
    son_rush: () => -20, lire_boutons: () => null, lire_prereglages: () => null, banque: () => ({}),
  };
  const invoke = (cmd, args) => {
    appels.push([cmd, args]);
    return retenus.has(cmd) ? new Promise(() => {}) : Promise.resolve(reponses[cmd]?.(args));
  };
  const contexte = vm.createContext({
    document, localStorage, structuredClone, console,
    window: { __TAURI__: { core: { invoke }, event: { listen: (n, f) => { ecoutes[n] = f; } }, window: { getCurrentWindow: () => ({ onCloseRequested() {}, requestUserAttention: () => { appels.push(['attention']); return Promise.resolve(); } }) } } },
    setTimeout: (f, d) => { minuteurs.set(++numero, { f, d }); return numero; }, clearTimeout: (n) => minuteurs.delete(n),
    setInterval: (f, d) => { minuteurs.set(++numero, { f, d, repete: true }); return numero; }, clearInterval: (n) => minuteurs.delete(n),
    requestAnimationFrame: () => {}, addEventListener: () => {}, CSS: { escape: String }, navigator: { clipboard: { writeText: () => Promise.resolve() } }, getSelection: () => ({ empty() {} }),
    Option: function () {}, FormData: function () { return { get: (nom) => ['face', 'points', 'texte', 'auto'].find((v) => elements.get(`input[name=${nom}][value=${v}]`)?.checked) ?? { style: 'face', mode: 'texte' }[nom] }; },
  });
  for (const f of ['boutons.js', 'plans.js', 'prises.js', 'relecture.js', 'vignette.js', 'atelier.js', 'reglages.js', 'modifier.js']) vm.runInContext(lis(f), contexte, { filename: f });
  for (let i = 0; i < 5; i++) await tour();

  // Horloge pilotée par le test.
  vm.runInContext('{const vrai=Date.now;globalThis.avance=0;Date.now=()=>vrai()+globalThis.avance}', contexte);

  const calme = async () => { for (let i = 0; i < 5; i++) await tour(); };
  return {
    avance: (secondes) => { contexte.avance += secondes * 1000; }, document, $, appels, prises, retenus, stockage: localStorage, calme,
    js: (code) => vm.runInContext(code, contexte),
    appels_de: (cmd) => appels.filter(([c]) => c === cmd).map(([, a]) => a),
    evenement: async (nom, payload) => { ecoutes[nom]?.({ payload }); await calme(); },
    touche: async (key, plus = {}) => { for (const f of document.ev.keydown) f({ key, preventDefault() {}, ...plus }); await calme(); },
    // Fait passer le temps : les messages qui s'effacent seuls s'effacent, les compteurs avancent.
    passe: (tours = 1) => { for (let i = 0; i < tours; i++) for (const [n, m] of [...minuteurs]) { if (!m.repete) minuteurs.delete(n); m.f(); } },
  };
}

// Une prise telle que Rust la rend : trois phrases, rien de coupé.
export const prise = (nom, { montee = false, titre = 'Essai', choix } = {}) => ({
  name: nom, cfg: { titre, cuts: [], choix }, segs: [], silences: [], notes: {}, hasRendu: montee, hasRush: true,
  words: ['Bonjour.', 'Voici.', 'Merci.'].map((text, i) => ({ text, start: i * 2, end: i * 2 + .5 })),
});
