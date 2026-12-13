import { useEffect, useState, useRef } from 'react';
import { getDetail, summary, lemmaKey, POS_LABEL, TAG_LABEL, REG_LABEL, FLAGS, lex } from '../lib/lexicon.js';
import { conjugation, nounTable, adjTables, daWo, article, genderClass, CASE_COLOR, PERS } from '../lib/grammar.js';
import { getUser, updateUser, bumpCount, getPhoto, setPhoto, onUserChange, kvGet } from '../lib/userdb.js';
import { speak, compressImage, IDS_LABEL } from '../lib/util.js';

const MASTERY = [
  { v: 1, label: '🔴 Belum hafal' }, { v: 2, label: '🟡 Sedang dipelajari' }, { v: 3, label: '🟢 Mastered' },
];

export function useUser(key) {
  const [u, setU] = useState(() => getUser(key));
  useEffect(() => { setU(getUser(key)); return onUserChange(() => setU(getUser(key))); }, [key]);
  return u;
}

function countClass(n) { return n >= 10 ? 'cnt-hot' : n >= 4 ? 'cnt-warm' : 'cnt'; }

export function Clickable({ word, onOpenWord, className = '' }) {
  if (!word) return null;
  return <button className={'chip ' + className} onClick={(e) => { e.stopPropagation(); onOpenWord && onOpenWord(word); }}>{word}</button>;
}

function Rek({ r }) {
  if (!r) return null;
  return (
    <span className="rek">
      {r.p && <b>{r.p}</b>}{r.c && <span className={'case ' + (CASE_COLOR[r.c] || '')}> + {r.c}</span>}
    </span>
  );
}

function headline(s, d) {
  if (s.p === 'n') {
    const pl = d && d.nf && d.nf[4] ? d.nf[4].split(' / ')[0] : null;
    return pl ? `die ${pl}` : (d && (d.tags || []).includes('nopl') ? 'ohne Plural' : '');
  }
  if (s.p === 'v' && d && d.vf) {
    return [d.vf[12] || d.vf[10], (d.aux && d.aux.startsWith('sein') ? 'ist ' : 'hat ') + (d.vf[2] || '')].filter(Boolean).join(' – ');
  }
  if (s.p === 'a' && d && d.af) return d.af.filter(Boolean).join(' – ');
  return '';
}

export default function WordCard({ id, detection, defaultOpen = false, onOpenWord, compact = false }) {
  const s = summary(id);
  const key = lemmaKey(id);
  const u = useUser(key);
  const [open, setOpen] = useState(defaultOpen);
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('overview');
  const counted = useRef(false);

  useEffect(() => { let on = true; getDetail(id).then((x) => on && setD(x)); return () => { on = false; }; }, [id]);
  useEffect(() => {
    if (open && !counted.current) { counted.current = true; bumpCount(key); }
  }, [open, key]);

  if (!s) return null;
  const art = s.p === 'n' ? article(s.g) : '';
  const idMeaning = (u && u.idOverride) || (d && d.id && d.id.join(', ')) || s.idm;
  const count = (u && u.count) || 0;
  const sub = headline(s, d);
  const tags = d ? d.tags || [] : Object.keys(FLAGS).filter((t) => s.fl & FLAGS[t]);

  return (
    <article className={'card ' + (open ? 'open ' : '') + genderClass(s.g)}>
      {detection && detection.length > 0 && (
        <div className="banner">💡 Input <b>{detection[0].input}</b> terdeteksi sebagai: {detection.map((x, i) => <span key={i}>{i > 0 && ' ATAU '}<b>{x.desc}</b></span>)} dari <b>{s.w}</b></div>
      )}
      <header className="card-head" onClick={() => setOpen(!open)}>
        <div className="head-main">
          <div className="wordline">
            {art && <span className={'art ' + genderClass(s.g)}>{art}</span>}
            <span className="word">{s.w}</span>
            {sub && <span className="sub">{sub}</span>}
          </div>
          <div className="meta">
            <span className="badge pos">{POS_LABEL[s.p] || s.p}</span>
            {s.lv && <span className="badge lv" title="Perkiraan level dari frekuensi kata">≈{s.lv}</span>}
            {s.custom && <span className="badge">buatanmu</span>}
            {tags.filter((t) => TAG_LABEL[t] && t !== 'schwach').slice(0, 3).map((t) => <span key={t} className="badge tag">{TAG_LABEL[t]}</span>)}
            {(s.rg || '').split('').filter(Boolean).slice(0, 2).map((r) => <span key={r} className="badge reg">{REG_LABEL[r]}</span>)}
          </div>
          <div className="short">
            {idMeaning && <span className="m-id">🇮🇩 {idMeaning}</span>}
            {s.en && <span className="m-en">🇬🇧 {s.en}</span>}
            {!idMeaning && !s.en && d && d.de && <span className="m-en">🇩🇪 {d.de[0]}</span>}
          </div>
        </div>
        <div className="head-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon" title="Dengarkan" onClick={() => speak((art ? art + ' ' : '') + s.w)}>🔊</button>
          <button className={'icon star ' + (u && u.saved ? 'on' : '')} title="Simpan"
            onClick={() => updateUser(key, (x) => { x.saved = !x.saved; if (x.saved && !x.mastery) x.mastery = 1; x.savedAt = Date.now(); return x; })}>
            {u && u.saved ? '★' : '☆'}
          </button>
          {count > 0 && <span className={'counter ' + countClass(count)} title="Berapa kali kamu mencari kata ini">🔍 {count}x</span>}
          <button className="icon chev" onClick={() => setOpen(!open)}>{open ? '▴' : '▾'}</button>
        </div>
      </header>
      {open && (
        <div className="card-body">
          <nav className="subtabs">
            {[['overview', 'Arti & Konteks'], ['grammar', 'Tata Bahasa'], ['rel', 'Relasi & Transformasi'], ['learn', 'Belajar']].map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </nav>
          {!d ? <div className="muted">Memuat…</div> : (
            <>
              {tab === 'overview' && <Overview d={d} s={s} u={u} k={key} onOpenWord={onOpenWord} />}
              {tab === 'grammar' && <Grammar d={d} />}
              {tab === 'rel' && <Relations d={d} onOpenWord={onOpenWord} />}
              {tab === 'learn' && <Learn k={key} u={u} />}
            </>
          )}
        </div>
      )}
    </article>
  );
}

function Photo({ k, has }) {
  const [url, setUrl] = useState(null);
  const ref = useRef();
  useEffect(() => {
    let u0 = null;
    if (has) getPhoto(k).then((b) => { if (b) { u0 = URL.createObjectURL(b); setUrl(u0); } });
    else setUrl(null);
    return () => u0 && URL.revokeObjectURL(u0);
  }, [k, has]);
  const take = async (blob) => { if (blob) await setPhoto(k, await compressImage(blob)); };
  const onPaste = (e) => {
    const it = [...e.clipboardData.items].find((x) => x.type.startsWith('image/'));
    if (it) { e.preventDefault(); take(it.getAsFile()); }
  };
  return (
    <div className="photo" tabIndex={0} onPaste={onPaste}>
      {url ? (
        <>
          <img src={url} alt="foto referensi" />
          <button className="small" onClick={() => setPhoto(k, null)}>Hapus foto</button>
        </>
      ) : (
        <div className="photo-drop" onClick={() => ref.current.click()}>
          📷 Klik untuk upload, atau klik di sini lalu tekan Ctrl+V untuk paste gambar
        </div>
      )}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => take(e.target.files[0])} />
    </div>
  );
}

function hl(text, word) {
  if (!word) return text;
  const stem = word.replace(/^sich /, '').slice(0, Math.max(3, word.length - 3));
  const i = text.toLowerCase().indexOf(stem.toLowerCase());
  if (i < 0) return text;
  let j = i + stem.length;
  while (j < text.length && /[\p{L}]/u.test(text[j])) j++;
  return <>{text.slice(0, i)}<mark>{text.slice(i, j)}</mark>{text.slice(j)}</>;
}

function Overview({ d, s, u, k, onOpenWord }) {
  const [editId, setEditId] = useState(false);
  const [val, setVal] = useState('');
  return (
    <div className="pane">
      <Photo k={k} has={u && u.photo} />
      <section>
        <h4>🇮🇩 Arti Indonesia</h4>
        {editId ? (
          <div className="row">
            <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="arti dalam bahasa Indonesia" />
            <button onClick={() => { updateUser(k, (x) => { x.idOverride = val.trim(); return x; }); setEditId(false); }}>Simpan</button>
          </div>
        ) : (
          <p>
            {(u && u.idOverride) || (d.id && d.id.join(', ')) || <span className="muted">Belum ada arti Indonesia.</span>}
            {!(u && u.idOverride) && d.ids && <span className="src"> ({IDS_LABEL[d.ids]})</span>}
            <button className="link" onClick={() => { setVal((u && u.idOverride) || (d.id || []).join(', ')); setEditId(true); }}>✏️ ubah</button>
          </p>
        )}
      </section>
      {d.en && d.en.length > 0 && (
        <section>
          <h4>🇬🇧 Arti & konteks (English)</h4>
          <ol className="senses">
            {d.en.map((sn, i) => (
              <li key={i}>
                {sn.t && sn.t.map((t) => <span key={t} className="badge tag">{t}</span>)} {sn.g}
                {sn.r && sn.r.map((r, j) => <Rek key={j} r={r} />)}
                {sn.x && sn.x.map((x, j) => (
                  <div className="ex" key={j}><div className="ex-de">{hl(x[0], s.w)} <button className="icon tiny" onClick={() => speak(x[0])}>🔊</button></div>{x[1] && <div className="ex-tr">{x[1]}</div>}</div>
                ))}
              </li>
            ))}
          </ol>
        </section>
      )}
      {!d.en && d.en_tr && <section><h4>🇬🇧 English</h4><p>{d.en_tr.join(', ')}</p></section>}
      {d.de && (
        <section>
          <h4>🇩🇪 Bedeutungen (Deutsch)</h4>
          <ol className="senses">{d.de.map((g, i) => <li key={i}>{g}</li>)}</ol>
        </section>
      )}
      {d.exde && (
        <section>
          <h4>Contoh kalimat</h4>
          {d.exde.map((x, i) => <div className="ex" key={i}><div className="ex-de">{hl(x, s.w)} <button className="icon tiny" onClick={() => speak(x)}>🔊</button></div></div>)}
        </section>
      )}
      {(d.rg || d.ipa) && (
        <section className="row wrap">
          {d.ipa && <span className="ipa">{d.ipa}</span>}
          {d.au && <button className="small" onClick={() => new Audio(d.au).play().catch(() => {})}>▶ rekaman asli (online)</button>}
          {(d.rg || []).map((r) => <span key={r} className="badge reg">{REG_LABEL[r]}</span>)}
        </section>
      )}
      {u && u.note && <section><h4>📝 Catatanmu</h4><p>{u.note}</p></section>}
      <section className="links">
        <a href={`https://www.dwds.de/wb/${encodeURIComponent(s.w)}`} target="_blank" rel="noreferrer">DWDS</a>
        <a href={`https://www.duden.de/suchen/dudenonline/${encodeURIComponent(s.w)}`} target="_blank" rel="noreferrer">Duden</a>
        <a href={`https://www.verbformen.de/?w=${encodeURIComponent(s.w)}`} target="_blank" rel="noreferrer">Verbformen</a>
        <a href={`https://en.wiktionary.org/wiki/${encodeURIComponent(s.w)}#German`} target="_blank" rel="noreferrer">Wiktionary</a>
      </section>
    </div>
  );
}

function Grammar({ d }) {
  const [deg, setDeg] = useState('positiv');
  const [typ, setTyp] = useState('strong');
  if (d.p === 'v' || d.vf) {
    const c = conjugation(d);
    if (!c) return <div className="muted">Tabel konjugasi belum tersedia untuk kata ini.</div>;
    return (
      <div className="pane">
        <div className="kv">
          <div><span>Partizip I</span><b>{c.p1 || '–'}</b></div>
          <div><span>Partizip II</span><b>{c.p2 || '–'}</b></div>
          <div><span>Hilfsverb</span><b>{c.aux}</b></div>
          <div><span>zu-Infinitiv</span><b>{c.zuInf}</b></div>
        </div>
        {c.p1 && (
          <p className="hint">Partizip sebagai adjektiva: <i>der {c.p1.split(' / ')[0]}e …</i>{c.p2 && <> · <i>das {c.p2.split(' / ')[0].replace(/en$/, 'ene').replace(/t$/, 'te')} …</i></>}</p>
        )}
        <div className="conj-grid">
          {Object.entries(c.tables).map(([name, rows]) => (
            <table key={name} className="conj">
              <thead><tr><th colSpan={2}>{name}</th></tr></thead>
              <tbody>{rows.map((f, i) => <tr key={i}><td className="pers">{PERS[i]}</td><td>{f || '–'}</td></tr>)}</tbody>
            </table>
          ))}
          <table className="conj">
            <thead><tr><th>Imperativ</th></tr></thead>
            <tbody>{c.imperativ.map((f, i) => <tr key={i}><td>{f}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    );
  }
  if (d.p === 'n') {
    const t = nounTable(d);
    if (!t) return <div className="muted">Tabel deklinasi belum tersedia.</div>;
    return (
      <div className="pane">
        {(d.tags || []).includes('ndekl') && <p className="hint">⚠️ n-Deklination: akhiran -(e)n di semua kasus kecuali Nominativ Singular.</p>}
        <table className="decl">
          <thead><tr><th>Kasus</th><th>Singular</th><th>unbestimmt</th><th>Plural</th></tr></thead>
          <tbody>{t.map((r) => <tr key={r.kasus}><td className="pers">{r.kasus}</td><td>{r.sg}</td><td>{r.indef}</td><td>{r.pl || '–'}</td></tr>)}</tbody>
        </table>
      </div>
    );
  }
  if (d.p === 'a') {
    const tb = adjTables(d, deg)[typ];
    return (
      <div className="pane">
        <div className="kv">
          <div><span>Positiv</span><b>{d.w}</b></div>
          <div><span>Komparativ</span><b>{(d.af && d.af[0]) || '–'}</b></div>
          <div><span>Superlativ</span><b>{(d.af && d.af[1]) || '–'}</b></div>
        </div>
        <div className="row wrap">
          {['positiv', 'komparativ', 'superlativ'].map((x) => <button key={x} className={'small ' + (deg === x ? 'on' : '')} onClick={() => setDeg(x)}>{x}</button>)}
          <span className="sep" />
          {[['strong', 'stark (tanpa artikel)'], ['weak', 'schwach (der/die/das)'], ['mixed', 'gemischt (ein/kein)']].map(([x, l]) => <button key={x} className={'small ' + (typ === x ? 'on' : '')} onClick={() => setTyp(x)}>{l}</button>)}
        </div>
        <table className="decl">
          <thead><tr><th>Kasus</th><th className="g-m">Maskulin</th><th className="g-f">Feminin</th><th className="g-n">Neutrum</th><th className="g-pl">Plural</th></tr></thead>
          <tbody>{tb.map((r) => <tr key={r.kasus}><td className="pers">{r.kasus}</td><td>{r.m}</td><td>{r.f}</td><td>{r.n}</td><td>{r.pl}</td></tr>)}</tbody>
        </table>
        <p className="hint">Deklinasi dihitung dengan aturan reguler; cek ulang untuk adjektiva yang tidak bisa dideklinasikan (mis. <i>lila</i>, <i>prima</i>).</p>
      </div>
    );
  }
  return <div className="muted">Jenis kata ini tidak punya tabel konjugasi/deklinasi.</div>;
}

function Relations({ d, onOpenWord }) {
  const tr = d.tr || {};
  const inf = d.w.replace(/^sich /, '');
  return (
    <div className="pane">
      {d.rek && d.rek.length > 0 && (
        <section>
          <h4>Verben mit Präpositionen (Rektion)</h4>
          <ul className="rek-list">
            {d.rek.map((r, i) => {
              const dw = daWo(r.p);
              const senses = (d.en || []).filter((sn) => (sn.r || []).some((x) => x.p === r.p)).map((sn) => sn.g);
              return (
                <li key={i}>
                  <b>{d.w} {r.p}</b> <Rek r={{ p: '', c: r.c }} />
                  {senses.length > 0 && <span className="muted"> — {senses.join('; ')}</span>}
                  {dw && <div className="dawo">Benda: <i>{dw.wo[0].toUpperCase() + dw.wo.slice(1)} …?</i> → <i>… {dw.da}.</i> · Orang: <i>{r.p[0].toUpperCase() + r.p.slice(1)} {r.c === 'Dat' ? 'wem' : 'wen'} …?</i> → <i>… {r.p} {r.c === 'Dat' ? 'ihm/ihr' : 'ihn/sie'}.</i></div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section>
        <h4>Jembatan Transformasi (Verb ⇄ Nomen)</h4>
        {d.p === 'v' && <p>Substantivierung: <Clickable word={'das ' + inf[0].toUpperCase() + inf.slice(1)} onOpenWord={() => onOpenWord(inf[0].toUpperCase() + inf.slice(1))} /></p>}
        {tr.n && <p>→ Nomen: {tr.n.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</p>}
        {tr.v && <p>→ Verb: {tr.v.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</p>}
        {tr.a && <p>→ Adjektiv: {tr.a.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</p>}
        {tr.fvg && <p>Funktionsverbgefüge: {tr.fvg.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</p>}
        {!tr.n && !tr.v && !tr.a && !tr.fvg && d.p !== 'v' && <p className="muted">Belum ada data transformasi.</p>}
      </section>
      {d.sy && <section><h4>Sinonim</h4>{d.sy.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</section>}
      {d.an && <section><h4>Antonim</h4>{d.an.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} className="anto" />)}</section>}
      {d.fam && <section><h4>Wortfamilie</h4>{d.fam.map((w) => <Clickable key={w} word={w} onOpenWord={onOpenWord} />)}</section>}
    </div>
  );
}

function Learn({ k, u }) {
  const [cols, setCols] = useState([]);
  const [themen, setThemen] = useState([]);
  useEffect(() => { kvGet('collections', []).then(setCols); kvGet('customThemen', []).then(setThemen); }, []);
  const toggle = (field, v) => updateUser(k, (x) => { const a = new Set(x[field] || []); a.has(v) ? a.delete(v) : a.add(v); x[field] = [...a]; if (field === 'collections' && a.size) x.saved = true; return x; });
  const allThemen = [...lex.meta.themen, ...themen];
  return (
    <div className="pane">
      <section>
        <h4>Status penguasaan</h4>
        <div className="row wrap">
          {MASTERY.map((m) => <button key={m.v} className={'small ' + (u && u.mastery === m.v ? 'on' : '')} onClick={() => updateUser(k, (x) => { x.mastery = m.v; x.saved = true; return x; })}>{m.label}</button>)}
        </div>
        <p className="muted">Dicari {(u && u.count) || 0}x · benar berturut-turut di kuis: {(u && u.streak) || 0}</p>
      </section>
      <section>
        <h4>Koleksi</h4>
        {cols.length === 0 && <p className="muted">Buat koleksi di tab ★ Disimpan.</p>}
        {cols.map((c) => <button key={c} className={'chip ' + ((u && (u.collections || []).includes(c)) ? 'on' : '')} onClick={() => toggle('collections', c)}>{c}</button>)}
      </section>
      <section>
        <h4>Themen</h4>
        {allThemen.map((t) => <button key={t} className={'chip ' + ((u && (u.themen || []).includes(t)) ? 'on' : '')} onClick={() => toggle('themen', t)}>{t}</button>)}
      </section>
      <section>
        <h4>Catatan</h4>
        <textarea defaultValue={(u && u.note) || ''} onBlur={(e) => updateUser(k, (x) => { x.note = e.target.value; return x; })} placeholder="mnemonic, konteks, kalimat sendiri…" />
      </section>
    </div>
  );
}
