// Loads the prebuilt Wiktionary-based lexicon (index, forms, detail shards) and provides lookup.
import { getCustomWords } from './userdb.js';

const BASE = import.meta.env.BASE_URL + 'data/';

export const POS_LABEL = {
  n: 'Nomen', v: 'Verb', a: 'Adjektiv', adv: 'Adverb', prep: 'Präposition', konj: 'Konnektor', pron: 'Pronomen',
  art: 'Artikel', num: 'Numerale', intj: 'Interjektion', part: 'Partikel', phr: 'Redewendung', name: 'Eigenname',
  abk: 'Abkürzung', affix: 'Affix',
};
export const FLAGS = { refl: 1, trennbar: 2, prep: 4, stark: 8, unreg: 16, ndekl: 32, id: 64, nopl: 128 };
export const TAG_LABEL = {
  refl: 'reflexiv', trennbar: 'trennbar', prep: 'mit Präposition', stark: 'stark', unreg: 'unregelmäßig',
  ndekl: 'n-Deklination', nopl: 'ohne Plural', schwach: 'schwach',
};
export const REG_LABEL = { U: 'Umgangssprache', G: 'Gehoben', F: 'Fachsprache', A: 'Veraltet', R: 'Regional' };

export function norm(s) {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').trim();
}
// "fold" also strips umlauts entirely so "Hauser" can still find "Häuser"
export function fold(s) {
  return norm(s).replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
}

// data files carry the data version, so an updated dictionary replaces the cached copy
const ver = () => (L.meta && L.meta.v ? '?v=' + L.meta.v : '');
async function fetchGz(path) {
  const res = await fetch(BASE + path + ver());
  if (!res.ok) throw new Error('Gagal memuat ' + path);
  const buf = await res.arrayBuffer();
  const b = new Uint8Array(buf, 0, 2);
  // some servers already decode .gz (Content-Encoding: gzip); only decompress real gzip bytes
  if (b[0] !== 0x1f || b[1] !== 0x8b) return new TextDecoder().decode(buf);
  const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(ds).text();
}

const L = {
  ready: false, meta: null, count: 0,
  w: [], p: [], g: [], en: [], id: [], z: null, fl: null, th: null, rg: [], lv: [], keys: [],
  formsText: '', formsOff: null, formsN: 0,
  shards: new Map(), custom: [],
};
export const lex = L;

export async function loadLexicon(onProgress = () => {}) {
  if (L.ready) return L;
  onProgress('Memuat metadata…');
  L.meta = await (await fetch(BASE + 'meta.json')).json();
  onProgress('Memuat indeks kata (' + L.meta.count.toLocaleString('id-ID') + ' lema)…');
  const [idxText, formsText] = await Promise.all([fetchGz('index.tsv.gz'), fetchGz('forms.tsv.gz')]);
  onProgress('Menyusun indeks…');
  const lines = idxText.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const n = lines.length;
  L.count = n;
  L.z = new Uint8Array(n); L.fl = new Uint16Array(n); L.th = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const c = lines[i].split('\t');
    L.w.push(c[0]); L.p.push(c[1]); L.g.push(c[2]); L.en.push(c[3]); L.id.push(c[4]);
    L.z[i] = Math.max(0, Math.min(255, +c[5])); L.fl[i] = +c[6]; L.th[i] = +c[7]; L.rg.push(c[8]); L.lv.push(c[9]);
    L.keys.push(norm(c[0]));
  }
  // forms: keep raw text, build offsets of line starts
  L.formsText = formsText;
  const offs = [];
  offs.push(0);
  for (let i = formsText.indexOf('\n'); i !== -1 && i < formsText.length - 1; i = formsText.indexOf('\n', i + 1)) offs.push(i + 1);
  L.formsOff = Uint32Array.from(offs);
  L.formsN = offs.length;
  L.custom = await getCustomWords();
  L.ready = true;
  onProgress('Siap');
  return L;
}

export function refreshCustom() {
  return getCustomWords().then((c) => { L.custom = c; });
}

function formLine(i) {
  const s = L.formsOff[i];
  const e = i + 1 < L.formsN ? L.formsOff[i + 1] - 1 : L.formsText.length;
  return L.formsText.slice(s, e);
}
function lookupForm(key) {
  let lo = 0, hi = L.formsN - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const line = formLine(mid);
    const k = line.slice(0, line.indexOf('\t'));
    if (k === key) {
      return line.slice(line.indexOf('\t') + 1).split(',').map((x) => {
        const [id, slot] = x.split(':');
        return { id: +id, slot: +slot };
      });
    }
    if (k < key) lo = mid + 1; else hi = mid - 1;
  }
  return [];
}

// Slot descriptions (Indonesian banner)
const PERS = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie'];
const CASE = ['Nominativ', 'Genitiv', 'Dativ', 'Akkusativ'];
export function slotDesc(slot, pos) {
  if (slot === 0) return pos === 'v' ? 'Infinitiv (bentuk dasar)' : 'bentuk dasar';
  if (slot === 1) return 'Partizip I';
  if (slot === 2) return 'Partizip II';
  if (slot === 30) return 'Infinitiv mit zu';
  if (slot >= 4 && slot < 10) return `Präsens (${PERS[slot - 4]})`;
  if (slot >= 10 && slot < 16) return `Präteritum (${PERS[slot - 10]})`;
  if (slot >= 16 && slot < 22) return `Konjunktiv I (${PERS[slot - 16]})`;
  if (slot >= 22 && slot < 28) return `Konjunktiv II (${PERS[slot - 22]})`;
  if (slot === 28) return 'Imperativ (du)';
  if (slot === 29) return 'Imperativ (ihr)';
  if (slot >= 50 && slot < 100) return slotDesc(slot - 50, pos) + ' – bentuk Nebensatz (prefiks menempel)';
  if (slot >= 300 && slot < 400) return slotDesc(slot - 300, pos) + ' – verba trennbar (prefiks di akhir kalimat)';
  if (slot === 100) return 'Nominativ Singular (bentuk dasar)';
  if (slot > 100 && slot < 108) { const s = slot - 100; return `${CASE[s % 4]} ${s < 4 ? 'Singular' : 'Plural'}`; }
  if (slot === 201) return 'Komparativ';
  if (slot === 202) return 'Superlativ';
  if (slot === 210) return 'bentuk deklinasi adjektiva';
  if (slot === 211) return 'Komparativ (terdeklinasi)';
  if (slot === 212) return 'Superlativ (terdeklinasi)';
  if (slot === 255) return 'bentuk turunan (Wiktionary)';
  return 'bentuk lain';
}

function prefixRange(key) {
  // keys sorted ascending
  let lo = 0, hi = L.count;
  while (lo < hi) { const m = (lo + hi) >> 1; if (L.keys[m] < key) lo = m + 1; else hi = m; }
  const start = lo;
  const end = key + '￿';
  lo = start; hi = L.count;
  while (lo < hi) { const m = (lo + hi) >> 1; if (L.keys[m] < end) lo = m + 1; else hi = m; }
  return [start, lo];
}

const ADJ_END = ['sten', 'ster', 'stes', 'stem', 'ste', 'eren', 'erer', 'eres', 'erem', 'ere', 'en', 'er', 'es', 'em', 'e'];
// Returns detected (lemma id + desc) for a single token (exact inflected form)
export function analyze(token) {
  const key = norm(token);
  if (!key) return [];
  const out = [];
  const seen = new Set();
  for (const { id, slot } of lookupForm(key)) {
    const k = id + ':' + slot;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id, slot, desc: slotDesc(slot, L.p[id]) });
  }
  // adjective endings
  if (!out.some((o) => ['a', 'pron', 'art'].includes(L.p[o.id]))) {
    for (const end of ADJ_END) {
      if (key.length - end.length < 3 || !key.endsWith(end)) continue;
      const stem = key.slice(0, -end.length);
      for (const { id, slot } of lookupForm(stem)) {
        if (!['a', 'pron', 'art', 'num'].includes(L.p[id]) && !(L.p[id] === 'v' && slot === 1) && !(L.p[id] === 'v' && slot === 2)) continue;
        if (seen.has(id + ':a')) continue;
        seen.add(id + ':a');
        let desc = slot === 201 ? slotDesc(211) : slot === 202 ? slotDesc(212) : L.p[id] === 'a' ? slotDesc(210) : 'bentuk terdeklinasi';
        if (L.p[id] === 'v') desc = (slot === 1 ? 'Partizip I' : 'Partizip II') + ' dipakai sebagai adjektiva (terdeklinasi)';
        out.push({ id, slot: 210, desc });
      }
      if (out.length) break;
    }
  }
  return out;
}

export function score(i) { return L.z[i]; }

// Main search: returns { detections: [...], results: [ids] }
export function search(q, { limit = 60 } = {}) {
  const query = q.trim();
  if (!query) return { detections: [], results: [] };
  const key = norm(query);
  const all = analyze(query);
  const qUpper = query[0] !== query[0].toLowerCase();
  const rank = (i) => L.z[i] - (L.p[i] === 'name' ? 25 : 0) + ((L.w[i][0] !== L.w[i][0].toLowerCase()) === qUpper ? 15 : 0);
  // detections: inflected-form hits (not the lemma itself); separated-verb hits only after plain ones
  let detections = all.filter((d) => !((d.slot === 0 || d.slot === 100) && norm(L.w[d.id]) === key));
  const plain = detections.filter((d) => d.slot < 300);
  if (plain.length) detections = [...plain.sort((a, b) => rank(b.id) - rank(a.id)), ...detections.filter((d) => d.slot >= 300).sort((a, b) => rank(b.id) - rank(a.id)).slice(0, 8)];
  const exactLemma = [];
  const [s, e] = prefixRange(key);
  for (let i = s; i < e && L.keys[i] === key; i++) exactLemma.push(i);
  // the query is itself a lemma: only mention other plain readings, never separable-verb fragments
  if (exactLemma.length) {
    const best = Math.max(...exactLemma.map(rank));
    detections = detections.filter((d) => d.slot < 300 && !exactLemma.includes(d.id) && rank(d.id) >= best - 12);
  }
  const top = [...new Set([...exactLemma, ...detections.map((d) => d.id)])];
  const plainIds = new Set([...exactLemma, ...plain.map((d) => d.id)]);
  top.sort((a, b) => (plainIds.has(b) - plainIds.has(a)) || rank(b) - rank(a));
  const pref = [];
  for (let i = s; i < e && pref.length < 3000; i++) pref.push(i);
  pref.sort((a, b) => rank(b) - rank(a) || L.keys[a].length - L.keys[b].length);
  let res = [...new Set([...top, ...pref])];
  // umlaut-less fallback
  if (res.length < 5 && key.length >= 3) {
    const f = fold(query);
    for (let i = 0; i < L.count && res.length < 40; i++) {
      if (L.keys[i].length === f.length || L.keys[i].length === f.length + 1 || L.keys[i].length === f.length + 2) {
        if (fold(L.w[i]) === f) res.push(i);
      }
    }
  }
  // reverse search in meanings (Indonesian / English) when the query looks like a non-German word or few hits
  if (res.length < 15 && key.length >= 3) {
    const rx = new RegExp('(^|[ ,;(])' + query.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[ ,;)])');
    const hits = [];
    for (let i = 0; i < L.count; i++) {
      if (L.z[i] < 20) continue;
      if (rx.test(L.id[i].toLowerCase()) || rx.test(L.en[i].toLowerCase())) hits.push(i);
    }
    hits.sort((a, b) => L.z[b] - L.z[a]);
    res = [...new Set([...res, ...hits.slice(0, 40)])];
  }
  return { detections, results: res.slice(0, limit) };
}

export function lemmaKey(id) {
  if (typeof id === 'string') return id; // custom
  return L.w[id] + '|' + L.p[id];
}

export function findId(word, pos) {
  const key = norm(word);
  const [s, e] = prefixRange(key);
  let best = -1;
  for (let i = s; i < e; i++) {
    if (L.keys[i] !== key) break;
    if (L.w[i] === word && (!pos || L.p[i] === pos)) return i;
    if (best < 0 && (!pos || L.p[i] === pos)) best = i;
  }
  if (best >= 0) return best;
  // maybe an inflected form
  const a = analyze(word);
  return a.length ? a[0].id : -1;
}

export async function getDetail(id) {
  if (typeof id === 'string') {
    return L.custom.find((c) => c.key === id) || null;
  }
  const sh = Math.floor(id / L.meta.shard);
  let arr = L.shards.get(sh);
  if (!arr) {
    const txt = await fetchGz(`d/${sh}.json.gz`);
    arr = JSON.parse(txt);
    L.shards.set(sh, arr);
    if (L.shards.size > 60) L.shards.delete(L.shards.keys().next().value);
  }
  return arr[id % L.meta.shard];
}

export function summary(id) {
  if (typeof id === 'string') {
    const c = L.custom.find((x) => x.key === id);
    if (!c) return null;
    return { id, w: c.w, p: c.p, g: c.g || '', en: (c.en && c.en[0] && c.en[0].g) || '', idm: (c.id || []).join(', '), z: 0, lv: c.lv || '', fl: 0, th: 0, rg: '', custom: true };
  }
  return { id, w: L.w[id], p: L.p[id], g: L.g[id], en: L.en[id], idm: L.id[id], z: L.z[id], lv: L.lv[id], fl: L.fl[id], th: L.th[id], rg: L.rg[id] };
}

// Prefetch all detail shards into the HTTP/SW cache for full offline use
export async function prefetchAll(onProgress) {
  const n = L.meta.nshard;
  let done = 0;
  const queue = [...Array(n).keys()];
  async function worker() {
    while (queue.length) {
      const s = queue.shift();
      try { await fetch(BASE + `d/${s}.json.gz` + ver()); } catch { /* ignore */ }
      done++;
      onProgress(done, n);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
}

// Compound splitting: find longest known noun suffix
export function splitCompound(token) {
  const key = norm(token);
  if (key.length < 8) return null;
  for (let i = 3; i <= key.length - 4; i++) {
    const tail = key.slice(i);
    const hits = lookupForm(tail).filter((h) => L.p[h.id] === 'n');
    if (hits.length) {
      let head = key.slice(0, i);
      const headHits = lookupForm(head).length ? head : head.endsWith('s') && lookupForm(head.slice(0, -1)).length ? head.slice(0, -1) : null;
      return { tail: hits[0].id, head: headHits ? lookupForm(headHits)[0].id : null };
    }
  }
  return null;
}

export function filterBrowse({ pos, level, themen, tags, reg, gender, onlyId, sort = 'freq' }, limit = 100, offset = 0) {
  const out = [];
  const tagMask = (tags || []).reduce((m, t) => m | (FLAGS[t] || 0), 0);
  for (let i = 0; i < L.count; i++) {
    if (pos && L.p[i] !== pos) continue;
    if (!pos && (L.p[i] === 'abk' || L.p[i] === 'name' || /[.*]/.test(L.w[i]))) continue;
    if (level && L.lv[i] !== level) continue;
    if (themen != null && themen !== '' && !(L.th[i] & (1 << themen))) continue;
    if (tagMask && (L.fl[i] & tagMask) !== tagMask) continue;
    if (reg && !L.rg[i].includes(reg)) continue;
    if (gender && !L.g[i].includes(gender)) continue;
    if (onlyId && !(L.fl[i] & 64)) continue;
    out.push(i);
  }
  if (sort === 'freq') out.sort((a, b) => L.z[b] - L.z[a]);
  return { total: out.length, ids: out.slice(offset, offset + limit) };
}
