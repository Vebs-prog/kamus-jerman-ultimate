import { useEffect, useMemo, useState } from 'react';
import WordCard from './WordCard.jsx';
import { allUser, onUserChange, kvGet, kvSet } from '../lib/userdb.js';
import { findId } from '../lib/lexicon.js';

export function keyToId(key) {
  if (key.startsWith('c:')) return key;
  const i = key.lastIndexOf('|');
  const id = findId(key.slice(0, i), key.slice(i + 1));
  return id >= 0 ? id : null;
}

export function useUserList() {
  const [v, setV] = useState(0);
  useEffect(() => onUserChange(() => setV((x) => x + 1)), []);
  return useMemo(() => allUser(), [v]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function SavedView({ onOpenWord }) {
  const users = useUserList();
  const [mode, setMode] = useState('saved');
  const [mastery, setMastery] = useState(0);
  const [col, setCol] = useState('');
  const [cols, setCols] = useState([]);
  const [newCol, setNewCol] = useState('');
  useEffect(() => { kvGet('collections', []).then(setCols); }, []);

  let list = users;
  if (mode === 'saved') list = list.filter((u) => u.saved);
  if (mode === 'top') list = list.filter((u) => u.count > 0).sort((a, b) => b.count - a.count).slice(0, 100);
  if (mode === 'saved') list = list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  if (mastery) list = list.filter((u) => u.mastery === mastery);
  if (col) list = list.filter((u) => (u.collections || []).includes(col));
  const ids = list.map((u) => keyToId(u.key)).filter((x) => x !== null);

  const addCol = async () => {
    const c = newCol.trim();
    if (!c || cols.includes(c)) return;
    const next = [...cols, c];
    setCols(next); setNewCol('');
    await kvSet('collections', next);
  };

  return (
    <div className="view">
      <div className="row wrap">
        <button className={'small ' + (mode === 'saved' ? 'on' : '')} onClick={() => setMode('saved')}>★ Disimpan ({users.filter((u) => u.saved).length})</button>
        <button className={'small ' + (mode === 'top' ? 'on' : '')} onClick={() => setMode('top')}>🔍 Paling sering kucari</button>
        <span className="sep" />
        {[0, 1, 2, 3].map((m) => (
          <button key={m} className={'small ' + (mastery === m ? 'on' : '')} onClick={() => setMastery(m)}>{['Semua', '🔴 Belum hafal', '🟡 Dipelajari', '🟢 Mastered'][m]}</button>
        ))}
      </div>
      <div className="row wrap">
        <span className="muted">Koleksi:</span>
        <button className={'chip ' + (col === '' ? 'on' : '')} onClick={() => setCol('')}>Semua</button>
        {cols.map((c) => <button key={c} className={'chip ' + (col === c ? 'on' : '')} onClick={() => setCol(c)}>{c}</button>)}
        <input className="inline" value={newCol} onChange={(e) => setNewCol(e.target.value)} placeholder="koleksi baru, mis. Kosakata Ujian" onKeyDown={(e) => e.key === 'Enter' && addCol()} />
        <button className="small" onClick={addCol}>+ Buat</button>
      </div>
      {ids.length === 0 && <div className="empty">Belum ada kata di sini. Tekan ☆ di kartu kata untuk menyimpan.</div>}
      <div className="cards">{ids.map((id) => <WordCard key={id} id={id} onOpenWord={onOpenWord} />)}</div>
    </div>
  );
}
