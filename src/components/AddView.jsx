import { useEffect, useState } from 'react';
import { putCustomWord, deleteCustomWord } from '../lib/userdb.js';
import { refreshCustom, lex, POS_LABEL } from '../lib/lexicon.js';
import WordCard from './WordCard.jsx';

const AI_PROMPT = (w) => `Buat entri kamus untuk kata Jerman "${w || '<KATA>'}" dalam format JSON PERSIS seperti ini (tanpa teks lain):
{
  "w": "kata dasar (Infinitiv / Nominativ Singular)",
  "p": "n | v | a | adv | prep | konj | phr | part",
  "g": "m | f | n | pl  (hanya untuk Nomen)",
  "lv": "A1..C2",
  "id": ["arti Indonesia 1", "arti 2"],
  "en": [{"g": "English meaning + konteks", "x": [["Contoh kalimat Jerman.", "English translation."]], "r": [{"p": "auf", "c": "Akk"}]}],
  "idctx": "konteks pemakaian dalam bahasa Indonesia",
  "nf": ["Nom Sg","Gen Sg","Dat Sg","Akk Sg","Nom Pl","Gen Pl","Dat Pl","Akk Pl"],
  "vf": ["Infinitiv","Partizip I","Partizip II","","ich Präs","du","er","wir","ihr","sie", "ich Prät","du","er","wir","ihr","sie", "ich Konj I","du","er","wir","ihr","sie", "ich Konj II","du","er","wir","ihr","sie", "Imperativ du","Imperativ ihr","zu-Infinitiv"],
  "aux": "haben | sein",
  "af": ["Komparativ", "am Superlativ"],
  "rek": [{"p": "auf", "c": "Akk"}],
  "sy": ["Synonym"], "an": ["Antonym"], "fam": ["Wortfamilie"],
  "tr": {"n": ["Nomen-Form"], "v": ["Verb-Form"], "fvg": ["Funktionsverbgefüge"]},
  "tags": ["trennbar","refl","stark","ndekl"],
  "rg": ["U | G | F"]
}
Isi "nf" hanya untuk Nomen, "vf"+"aux" hanya untuk Verb, "af" hanya untuk Adjektiv.`;

export default function AddView({ initial, onOpenWord }) {
  const [mode, setMode] = useState('manual');
  const [f, setF] = useState({ w: initial || '', p: 'n', g: 'm', pl: '', id: '', en: '', ex: '', exen: '', lv: '', p2: '', praet: '', aux: 'haben', rek: '' });
  const [json, setJson] = useState('');
  const [msg, setMsg] = useState('');
  const [saved, setSaved] = useState(null);
  const [list, setList] = useState(lex.custom);
  useEffect(() => { if (initial) setF((x) => ({ ...x, w: initial })); }, [initial]);

  const save = async (obj) => {
    if (!obj.w || !obj.p) { setMsg('Kata dan jenis kata wajib diisi.'); return; }
    obj.key = 'c:' + obj.w + '|' + obj.p;
    obj.ids = 'u';
    obj.custom = true;
    await putCustomWord(obj);
    await refreshCustom();
    setList([...lex.custom]);
    setSaved(obj.key);
    setMsg('✔ Tersimpan: ' + obj.w);
  };

  const saveManual = () => {
    const o = { w: f.w.trim(), p: f.p, lv: f.lv };
    if (f.p === 'n') { o.g = f.g; o.nf = [o.w, '', '', '', f.pl, '', '', '']; }
    if (f.id) o.id = f.id.split(',').map((s) => s.trim()).filter(Boolean);
    if (f.en || f.ex) o.en = [{ g: f.en, ...(f.ex ? { x: [[f.ex, f.exen]] } : {}) }];
    if (f.p === 'v' && (f.p2 || f.praet)) { o.vf = Array(31).fill(''); o.vf[0] = o.w; o.vf[2] = f.p2; o.vf[10] = o.vf[12] = f.praet; o.aux = f.aux; }
    if (f.rek) { const [p, c] = f.rek.split('+').map((s) => s.trim()); o.rek = [{ p, c }]; }
    save(o);
  };
  const saveJson = () => {
    try {
      const txt = json.slice(json.indexOf('{'), json.lastIndexOf('}') + 1);
      const o = JSON.parse(txt);
      if (o.idctx) o.de = [o.idctx];
      save(o);
    } catch (e) { setMsg('JSON tidak valid: ' + e.message); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="view add">
      <div className="row">
        <button className={'small ' + (mode === 'manual' ? 'on' : '')} onClick={() => setMode('manual')}>Manual</button>
        <button className={'small ' + (mode === 'json' ? 'on' : '')} onClick={() => setMode('json')}>Paste JSON dari AI</button>
        <button className={'small ' + (mode === 'list' ? 'on' : '')} onClick={() => setMode('list')}>Kata buatanku ({list.length})</button>
      </div>
      {mode === 'manual' && (
        <div className="form">
          <label>Kata<input value={f.w} onChange={set('w')} placeholder="mis. die Nachhaltigkeit → Nachhaltigkeit" /></label>
          <label>Jenis kata<select value={f.p} onChange={set('p')}>{Object.entries(POS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.p === 'n' && <>
            <label>Artikel<select value={f.g} onChange={set('g')}><option value="m">der</option><option value="f">die</option><option value="n">das</option><option value="pl">nur Plural</option></select></label>
            <label>Plural<input value={f.pl} onChange={set('pl')} /></label>
          </>}
          {f.p === 'v' && <>
            <label>Präteritum (er)<input value={f.praet} onChange={set('praet')} /></label>
            <label>Partizip II<input value={f.p2} onChange={set('p2')} /></label>
            <label>Hilfsverb<select value={f.aux} onChange={set('aux')}><option>haben</option><option>sein</option></select></label>
            <label>Präposition + Kasus<input value={f.rek} onChange={set('rek')} placeholder="auf + Akk" /></label>
          </>}
          <label>Arti Indonesia (pisah koma)<input value={f.id} onChange={set('id')} /></label>
          <label>Arti / konteks English<input value={f.en} onChange={set('en')} /></label>
          <label>Contoh kalimat (DE)<input value={f.ex} onChange={set('ex')} /></label>
          <label>Terjemahan contoh<input value={f.exen} onChange={set('exen')} /></label>
          <label>Level<select value={f.lv} onChange={set('lv')}><option value="">–</option>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l}>{l}</option>)}</select></label>
          <button className="primary" onClick={saveManual}>Simpan kata</button>
        </div>
      )}
      {mode === 'json' && (
        <div className="form">
          <p>1) Salin prompt ini ke ChatGPT/Gemini/Claude, 2) tempel JSON hasilnya di bawah.</p>
          <pre className="prompt-box">{AI_PROMPT(f.w)}</pre>
          <button className="small" onClick={() => navigator.clipboard.writeText(AI_PROMPT(f.w))}>📋 Salin prompt</button>
          <textarea rows={12} value={json} onChange={(e) => setJson(e.target.value)} placeholder='{"w": "...", ...}' />
          <button className="primary" onClick={saveJson}>Simpan dari JSON</button>
        </div>
      )}
      {mode === 'list' && (
        <div className="cards">
          {list.length === 0 && <div className="empty">Belum ada kata buatanmu.</div>}
          {list.map((c) => (
            <div key={c.key}>
              <WordCard id={c.key} onOpenWord={onOpenWord} />
              <button className="small" onClick={async () => { await deleteCustomWord(c.key); await refreshCustom(); setList([...lex.custom]); }}>Hapus</button>
            </div>
          ))}
        </div>
      )}
      {msg && <p className="msg">{msg}</p>}
      {saved && mode !== 'list' && <WordCard id={saved} defaultOpen onOpenWord={onOpenWord} />}
    </div>
  );
}
