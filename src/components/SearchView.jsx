import { useEffect, useMemo, useState } from 'react';
import WordCard from './WordCard.jsx';
import { search, filterBrowse, POS_LABEL, TAG_LABEL, REG_LABEL, lex, norm } from '../lib/lexicon.js';

export function Filters({ f, setF, compact }) {
  const set = (k, v) => setF({ ...f, [k]: v });
  return (
    <div className={'filters ' + (compact ? 'compact' : '')}>
      <select value={f.pos || ''} onChange={(e) => set('pos', e.target.value)}>
        <option value="">Semua jenis kata</option>
        {Object.entries(POS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select value={f.level || ''} onChange={(e) => set('level', e.target.value)}>
        <option value="">Semua level</option>
        {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l} value={l}>≈{l}</option>)}
      </select>
      <select value={f.themen ?? ''} onChange={(e) => set('themen', e.target.value === '' ? '' : +e.target.value)}>
        <option value="">Semua Themen</option>
        {lex.meta.themen.map((t, i) => <option key={t} value={i}>{t}</option>)}
      </select>
      <select value={f.reg || ''} onChange={(e) => set('reg', e.target.value)}>
        <option value="">Semua register</option>
        {Object.entries(REG_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select value={f.gender || ''} onChange={(e) => set('gender', e.target.value)}>
        <option value="">der/die/das</option>
        <option value="m">der</option><option value="f">die</option><option value="n">das</option>
      </select>
      <select value={(f.tags || [])[0] || ''} onChange={(e) => set('tags', e.target.value ? [e.target.value] : [])}>
        <option value="">Grammatik-Tag</option>
        {['trennbar', 'refl', 'prep', 'stark', 'unreg', 'ndekl'].map((t) => <option key={t} value={t}>{TAG_LABEL[t]}</option>)}
      </select>
      <label className="check"><input type="checkbox" checked={!!f.onlyId} onChange={(e) => set('onlyId', e.target.checked)} /> ada arti ID</label>
    </div>
  );
}

export default function SearchView({ query, onOpenWord }) {
  const [f, setF] = useState({});
  const [limit, setLimit] = useState(40);
  useEffect(() => setLimit(40), [query, f]);

  const res = useMemo(() => {
    if (query.trim()) {
      const r = search(query, { limit: 200 });
      const filtered = r.results.filter((i) => {
        if (typeof i !== 'number') return true;
        if (f.pos && lex.p[i] !== f.pos) return false;
        if (f.level && lex.lv[i] !== f.level) return false;
        return true;
      });
      // custom words matching
      const k = norm(query);
      const custom = lex.custom.filter((c) => norm(c.w).startsWith(k)).map((c) => c.key);
      return { mode: 'search', detections: r.detections, ids: [...custom, ...filtered] };
    }
    const b = filterBrowse(f, limit);
    return { mode: 'browse', total: b.total, ids: b.ids };
  }, [query, f, limit]);

  const detById = {};
  if (res.detections) for (const d of res.detections) (detById[d.id] = detById[d.id] || []).push({ ...d, input: query.trim() });

  return (
    <div className="view">
      <Filters f={f} setF={setF} />
      {res.mode === 'browse' && <p className="muted">Menelusuri {res.total.toLocaleString('id-ID')} kata (diurutkan dari yang paling sering dipakai). Ketik di kolom pencarian, atau tekan <kbd>/</kbd>.</p>}
      {res.mode === 'search' && res.ids.length === 0 && (
        <div className="empty">
          Kata <b>{query}</b> belum ada di kamus.
          <button onClick={() => onOpenWord(null, { add: query })}>➕ Tambah ke kamus (manual / paste JSON AI)</button>
        </div>
      )}
      <div className="cards">
        {res.ids.slice(0, limit).map((id, i) => (
          <WordCard key={id} id={id} detection={detById[id]} defaultOpen={res.mode === 'search' && i === 0 && !!query.trim()} onOpenWord={onOpenWord} />
        ))}
      </div>
      {res.ids.length > limit && <button className="more" onClick={() => setLimit(limit + 40)}>Tampilkan lebih banyak</button>}
      {res.mode === 'browse' && res.ids.length >= limit && <button className="more" onClick={() => setLimit(limit + 100)}>Tampilkan lebih banyak</button>}
    </div>
  );
}
