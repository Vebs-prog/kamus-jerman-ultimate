// German grammar helpers: conjugation tables, declension tables, da-/wo- forms.
export const PERS = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie'];
const REFL_AKK = ['mich', 'dich', 'sich', 'uns', 'euch', 'sich'];
const HABEN = { praes: ['habe', 'hast', 'hat', 'haben', 'habt', 'haben'], praet: ['hatte', 'hattest', 'hatte', 'hatten', 'hattet', 'hatten'], k1: ['habe', 'habest', 'habe', 'haben', 'habet', 'haben'], k2: ['hätte', 'hättest', 'hätte', 'hätten', 'hättet', 'hätten'] };
const SEIN = { praes: ['bin', 'bist', 'ist', 'sind', 'seid', 'sind'], praet: ['war', 'warst', 'war', 'waren', 'wart', 'waren'], k1: ['sei', 'seiest', 'sei', 'seien', 'seiet', 'seien'], k2: ['wäre', 'wärest', 'wäre', 'wären', 'wäret', 'wären'] };
const WERDEN = { praes: ['werde', 'wirst', 'wird', 'werden', 'werdet', 'werden'], k2: ['würde', 'würdest', 'würde', 'würden', 'würdet', 'würden'] };

export function conjugation(d) {
  const vf = d.vf;
  if (!vf) return null;
  const refl = (d.tags || []).includes('refl') || d.w.startsWith('sich ');
  const auxName = (d.aux || 'haben').split('/')[0].trim().startsWith('sein') ? 'sein' : 'haben';
  const AUX = auxName === 'sein' ? SEIN : HABEN;
  const pp = (vf[2] || '').split(' / ')[0];
  const inf = (vf[0] || d.w).replace(/^sich /, '');
  const r = (i) => (refl ? ' ' + REFL_AKK[i] : '');
  const simple = (base) => PERS.map((p, i) => {
    const f = vf[base + i] || '';
    if (!f) return '';
    if (refl) {
      const parts = f.split(' ');
      if (parts.length === 2) return `${parts[0]}${r(i)} ${parts[1]}`; // fange mich an
      return f + r(i);
    }
    return f;
  });
  const comp = (auxArr, tail) => PERS.map((p, i) => `${auxArr[i]}${r(i)} ${tail}`);
  const t = {
    'Präsens': simple(4),
    'Präteritum': simple(10),
    'Perfekt': pp ? comp(AUX.praes, pp) : null,
    'Plusquamperfekt': pp ? comp(AUX.praet, pp) : null,
    'Futur I': comp(WERDEN.praes, inf),
    'Futur II': pp ? comp(WERDEN.praes, `${pp} ${auxName}`) : null,
    'Konjunktiv I': simple(16),
    'Konjunktiv II': simple(22),
    'Konjunktiv II (würde)': comp(WERDEN.k2, inf),
    'Konjunktiv II Perfekt': pp ? comp(AUX.k2, pp) : null,
  };
  for (const k of Object.keys(t)) if (!t[k] || t[k].every((x) => !x)) delete t[k];
  const imp = [vf[28] && `${vf[28]}${refl ? ' dich' : ''}!`, vf[29] && `${vf[29]}${refl ? ' euch' : ''}!`, `${inf.includes(' ') ? inf : inf} Sie${refl ? ' sich' : ''}!`];
  return { tables: t, imperativ: imp.filter(Boolean), p1: vf[1], p2: vf[2], aux: d.aux || auxName, zuInf: vf[30] || (inf ? 'zu ' + inf : '') };
}

const DEF = { m: ['der', 'des', 'dem', 'den'], f: ['die', 'der', 'der', 'die'], n: ['das', 'des', 'dem', 'das'], pl: ['die', 'der', 'den', 'die'] };
const INDEF = { m: ['ein', 'eines', 'einem', 'einen'], f: ['eine', 'einer', 'einer', 'eine'], n: ['ein', 'eines', 'einem', 'ein'] };
export const CASES = ['Nominativ', 'Genitiv', 'Dativ', 'Akkusativ'];

export function nounTable(d) {
  const nf = d.nf;
  if (!nf) return null;
  const g = (d.g || '').replace('pl', '')[0] || 'n';
  return CASES.map((c, i) => ({
    kasus: c,
    sg: nf[i] ? `${DEF[g][i]} ${nf[i]}` : '',
    indef: nf[i] && INDEF[g] ? `${INDEF[g][i]} ${nf[i]}` : '',
    pl: nf[4 + i] ? `${DEF.pl[i]} ${nf[4 + i]}` : '',
  }));
}

// Adjective declension (regular endings)
const END = {
  strong: { m: ['er', 'en', 'em', 'en'], f: ['e', 'er', 'er', 'e'], n: ['es', 'en', 'em', 'es'], pl: ['e', 'er', 'en', 'e'] },
  weak: { m: ['e', 'en', 'en', 'en'], f: ['e', 'en', 'en', 'e'], n: ['e', 'en', 'en', 'e'], pl: ['en', 'en', 'en', 'en'] },
  mixed: { m: ['er', 'en', 'en', 'en'], f: ['e', 'en', 'en', 'e'], n: ['es', 'en', 'en', 'es'], pl: ['en', 'en', 'en', 'en'] },
};
const MIXED_ART = { m: ['ein', 'eines', 'einem', 'einen'], f: ['eine', 'einer', 'einer', 'eine'], n: ['ein', 'eines', 'einem', 'ein'], pl: ['keine', 'keiner', 'keinen', 'keine'] };
function adjStem(w) {
  if (w === 'hoch') return 'hoh';
  if (/[^e]el$/.test(w) || /el$/.test(w)) return w.slice(0, -2) + 'l';
  if (/euer$|auer$/.test(w)) return w.slice(0, -2) + 'r';
  return w;
}
export function adjTables(d, which = 'positiv') {
  let base = d.w;
  if (which === 'komparativ' && d.af && d.af[0]) base = d.af[0];
  if (which === 'superlativ' && d.af && d.af[1]) base = d.af[1].replace(/^am /, '').replace(/en$/, '');
  const stem = which === 'positiv' ? adjStem(base) : base;
  const out = {};
  for (const type of ['strong', 'weak', 'mixed']) {
    out[type] = CASES.map((c, i) => ({
      kasus: c,
      ...Object.fromEntries(['m', 'f', 'n', 'pl'].map((g) => {
        const art = type === 'weak' ? DEF[g][i] + ' ' : type === 'mixed' ? MIXED_ART[g][i] + ' ' : '';
        return [g, art + stem + END[type][g][i]];
      })),
    }));
  }
  return out;
}

const NO_DA = new Set(['ohne', 'seit', 'außer', 'wegen', 'gegenüber', 'statt', 'anstatt', 'trotz', 'während', 'als', 'wie', 'ob', 'zu']);
export function daWo(prep) {
  if (!prep || NO_DA.has(prep)) return null;
  const v = /^[aeiouäöü]/.test(prep);
  return { da: (v ? 'dar' : 'da') + prep, wo: (v ? 'wor' : 'wo') + prep };
}

export const CASE_COLOR = { Akk: 'case-akk', Dat: 'case-dat', Gen: 'case-gen', Inf: 'case-inf' };
export const ART = { m: 'der', f: 'die', n: 'das', pl: 'die' };
export function article(g) {
  if (!g) return '';
  return g.split('').filter((x) => x !== 'p' && x !== 'l').map((x) => ART[x]).join('/') || (g.includes('pl') ? 'die (Pl.)' : '');
}
export function genderClass(g) {
  if (!g) return '';
  if (g === 'pl') return 'g-pl';
  return 'g-' + g[0];
}
