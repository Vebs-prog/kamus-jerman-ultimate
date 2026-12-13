import { useEffect, useMemo, useState } from 'react';
import { analyze, lex, lemmaKey, splitCompound, POS_LABEL } from '../lib/lexicon.js';
import { getUser, updateUser, kvGet, kvSet, bumpMany } from '../lib/userdb.js';
import { useUserList } from './SavedView.jsx';
import WordCard from './WordCard.jsx';

const NO_COUNT = ['art', 'pron', 'konj', 'prep', 'name'];
// Each distinct word in a newly loaded text counts as 1 search (articles, pronouns, conjunctions, prepositions, names skipped)
async function countText(text) {
  const { vocab } = analyzeText(text);
  return bumpMany(vocab.filter((v) => !NO_COUNT.includes(lex.p[v.id])).map((v) => lemmaKey(v.id)));
}

const LV = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const TOKEN = /([\p{L}][\p{L}\-’']*[\p{L}]|[\p{L}])/gu;

async function pdfToText(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); // legacy build: works on older phones/browsers too
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    for (const it of tc.items) { out += it.str; out += it.hasEOL ? '\n' : (it.str.endsWith(' ') ? '' : ' '); }
    out += '\n\n';
  }
  // fix hyphenation at line ends: "Nach-\nhaltigkeit"
  return out.replace(/(\p{Ll})-\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/[ \t]+\n/g, '\n');
}

function chooseLemma(cands, token, sentenceStart, laterTokens) {
  if (!cands.length) return null;
  const cap = token[0] === token[0].toUpperCase() && token[0] !== token[0].toLowerCase();
  let best = null, bestScore = -1e9;
  for (const c of cands) {
    const p = lex.p[c.id];
    let s = lex.z[c.id];
    if (cap && !sentenceStart) s += p === 'n' || p === 'name' ? 40 : -40;
    if (!cap) s += p === 'n' ? -40 : 0;
    if (p === 'name') s -= 15;
    // "hat … beschlossen": prefer the verb over a rare participle-adjective entry, but keep common adjectives ("erneut")
    if (p === 'v' && c.slot === 2 && !cands.some((o) => lex.p[o.id] === 'a' && lex.w[o.id].toLowerCase() === token.toLowerCase() && lex.z[o.id] >= 40)) s += 30;
    // separable verbs ("fängt ... an"): only when the particle appears later in the sentence
    if (p === 'v' && c.slot >= 300) {
      const w = lex.w[c.id];
      const part = laterTokens.find((t) => t.length >= 2 && t.length < w.length && w.startsWith(t));
      s += part ? 120 : -200;
    }
    if (s > bestScore) { bestScore = s; best = c; }
  }
  return best;
}

export function analyzeText(text) {
  const paras = text.split(/\n{2,}/);
  const out = [];
  const vocab = new Map();
  let unknown = 0, total = 0;
  for (const para of paras) {
    const parts = [];
    const sentences = para.split(/(?<=[.!?…:;])\s+/);
    for (let si = 0; si < sentences.length; si++) {
      const sen = sentences[si];
      const toks = [...sen.matchAll(TOKEN)];
      const lower = toks.map((m) => m[0].toLowerCase());
      let last = 0;
      toks.forEach((m, ti) => {
        if (m.index > last) parts.push({ t: sen.slice(last, m.index) });
        const tok = m[0];
        total++;
        const cands = analyze(tok);
        const c = chooseLemma(cands, tok, ti === 0, lower.slice(ti + 1));
        if (c) {
          parts.push({ t: tok, id: c.id, desc: c.desc });
          const v = vocab.get(c.id) || { id: c.id, n: 0, forms: new Set() };
          v.n++; v.forms.add(tok); vocab.set(c.id, v);
        } else {
          const comp = /^\p{Lu}/u.test(tok) ? splitCompound(tok) : null;
          if (comp) {
            parts.push({ t: tok, id: comp.tail, comp });
            const v = vocab.get(comp.tail) || { id: comp.tail, n: 0, forms: new Set() };
            v.n++; v.forms.add(tok); vocab.set(comp.tail, v);
          } else { parts.push({ t: tok, unknown: true }); unknown++; }
        }
        last = m.index + tok.length;
      });
      if (last < sen.length) parts.push({ t: sen.slice(last) });
      if (si < sentences.length - 1) parts.push({ t: ' ' });
    }
    out.push(parts);
  }
  return { paras: out, vocab: [...vocab.values()], unknown, total };
}

export default function ReaderView({ onOpenWord }) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const [title, setTitle] = useState('');
  const [minLv, setMinLv] = useState('B1');
  const [showUnknown, setShowUnknown] = useState(true);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState('');
  const [sort, setSort] = useState('level');
  const [counted, setCounted] = useState(null);
  useUserList(); // re-render on bookmark changes

  useEffect(() => { kvGet('readerDoc', null).then((d) => { if (d) { setText(d.text); setTitle(d.title || ''); } }); }, []);
  const res = useMemo(() => (text ? analyzeText(text) : null), [text]);

  const load = async (file) => {
    if (!file) return;
    setBusy('Membaca ' + file.name + '…');
    try {
      const t = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? await pdfToText(file) : await file.text();
      setText(t); setTitle(file.name);
      await kvSet('readerDoc', { text: t, title: file.name, counted: true });
      setCounted(await countText(t));
    } catch (e) { alert('Gagal membaca file: ' + e.message); }
    setBusy('');
  };
  const useDraft = async () => {
    setText(draft); setTitle('Teks tempel');
    await kvSet('readerDoc', { text: draft, title: 'Teks tempel', counted: true });
    setCounted(await countText(draft));
  };

  const minIdx = LV.indexOf(minLv);
  const cls = (p) => {
    if (p.unknown) return showUnknown ? 'tok unk' : '';
    if (p.id === undefined) return '';
    const u = getUser(lemmaKey(p.id));
    if (u && u.saved) return 'tok saved m' + (u.mastery || 0);
    if (u && u.count > 0) return 'tok searched';
    const lv = lex.lv[p.id];
    const li = lv ? LV.indexOf(lv) : 5;
    if (li >= minIdx) return 'tok lv-' + (lv || 'C2') + (p.comp ? ' comp' : '');
    return 'tok known';
  };

  const vocab = res ? res.vocab.filter((v) => { const li = lex.lv[v.id] ? LV.indexOf(lex.lv[v.id]) : 5; return li >= minIdx && !['art', 'pron', 'konj', 'prep', 'name'].includes(lex.p[v.id]); }) : [];
  if (sort === 'level') vocab.sort((a, b) => lex.z[a.id] - lex.z[b.id]);
  else if (sort === 'count') vocab.sort((a, b) => b.n - a.n);
  else vocab.sort((a, b) => lex.w[a.id].localeCompare(lex.w[b.id], 'de'));

  const saveAll = async () => {
    const colName = 'Teks: ' + (title || 'dokumen').slice(0, 40);
    const cols = await kvGet('collections', []);
    if (!cols.includes(colName)) await kvSet('collections', [...cols, colName]);
    for (const v of vocab) {
      await updateUser(lemmaKey(v.id), (u) => { u.saved = true; u.mastery = u.mastery || 1; u.savedAt = Date.now(); u.collections = [...new Set([...(u.collections || []), colName])]; return u; });
    }
    alert(`${vocab.length} kata disimpan ke koleksi "${colName}".`);
  };

  return (
    <div className="view reader">
      {!res && (
        <div className="reader-input">
          <p>Upload PDF / TXT berita (Nachrichten, artikel, materi kuliah) atau tempel teks. Semua kata akan dianalisis ke bentuk dasarnya dan kosakatanya ditandai.</p>
          <label className="file-btn">📄 Pilih PDF / TXT<input type="file" accept=".pdf,.txt,.md,text/plain,application/pdf" hidden onChange={(e) => load(e.target.files[0])} /></label>
          <textarea rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="…atau tempel teks Jerman di sini" />
          <button className="primary" disabled={!draft.trim()} onClick={useDraft}>Analisis teks</button>
          {busy && <p className="muted">{busy}</p>}
        </div>
      )}
      {res && (
        <>
          <div className="row wrap reader-bar">
            <b>{title}</b>
            <span className="muted">{res.total.toLocaleString('id-ID')} kata · {res.vocab.length} lema · {res.unknown} tidak dikenal</span>
            <span className="sep" />
            <label>Tandai level ≥ <select value={minLv} onChange={(e) => setMinLv(e.target.value)}>{LV.map((l) => <option key={l}>{l}</option>)}</select></label>
            <label className="check"><input type="checkbox" checked={showUnknown} onChange={(e) => setShowUnknown(e.target.checked)} /> tandai kata tak dikenal</label>
            <button className="small" onClick={() => { setText(''); setDraft(''); setCounted(null); kvSet('readerDoc', null); }}>Dokumen baru</button>
          </div>
          {counted != null && <p className="hint">🔍 {counted.toLocaleString('id-ID')} kata dari teks ini ditambahkan +1 ke counter pencarian (artikel, pronomen, konjungsi, preposisi, dan nama tidak dihitung).</p>}
          <div className="legend">
            <span className="tok saved m3">disimpan</span> <span className="tok searched">pernah dicari</span>
            {LV.slice(minIdx).map((l) => <span key={l} className={'tok lv-' + l}>{l}</span>)}
            <span className="tok comp lv-B2">kompositum</span> <span className="tok unk">tak dikenal</span>
          </div>
          <div className="reader-grid">
            <div className="doc">
              {res.paras.map((parts, i) => (
                <p key={i}>{parts.map((p, j) => (p.id !== undefined || p.unknown
                  ? <span key={j} className={cls(p)} title={p.id !== undefined ? `${lex.w[p.id]} · ${p.comp ? 'kompositum' : p.desc}` : 'tidak ditemukan'} onClick={() => setSel(p)}>{p.t}</span>
                  : <span key={j}>{p.t}</span>))}</p>
              ))}
            </div>
            <aside className="vocab">
              <div className="row wrap">
                <b>Kosakata ({vocab.length})</b>
                <select value={sort} onChange={(e) => setSort(e.target.value)}><option value="level">tersulit dulu</option><option value="count">paling sering di teks</option><option value="abc">A–Z</option></select>
                <button className="small" onClick={saveAll}>★ Simpan semua</button>
              </div>
              <ul>
                {vocab.slice(0, 400).map((v) => (
                  <li key={v.id} onClick={() => setSel({ t: [...v.forms][0], id: v.id })}>
                    <span className={'lvdot lv-' + (lex.lv[v.id] || 'C2')}>{lex.lv[v.id] || '—'}</span>
                    <b>{lex.w[v.id]}</b> <span className="muted">{POS_LABEL[lex.p[v.id]]} · {v.n}x</span>
                    <div className="muted small">{lex.id[v.id] || lex.en[v.id]}</div>
                  </li>
                ))}
              </ul>
            </aside>
          </div>
        </>
      )}
      {sel && (
        <div className="modal" onClick={() => setSel(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <button className="close" onClick={() => setSel(null)}>✕</button>
            {sel.unknown ? (
              <div className="empty">"{sel.t}" belum ada di kamus.<button onClick={() => { setSel(null); onOpenWord(null, { add: sel.t }); }}>➕ Tambah kata</button></div>
            ) : (
              <>
                {sel.comp && <p className="hint">Kompositum: {sel.comp.head != null ? <b>{lex.w[sel.comp.head]}</b> : '…'} + <b>{lex.w[sel.comp.tail]}</b></p>}
                <WordCard id={sel.id} defaultOpen detection={sel.desc ? [{ input: sel.t, desc: sel.desc }] : null} onOpenWord={(w) => { setSel(null); onOpenWord(w); }} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
