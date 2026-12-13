import { useEffect, useRef, useState } from 'react';
import { loadLexicon, lex } from './lib/lexicon.js';
import { loadUser, isMemoryOnly } from './lib/userdb.js';
import SearchView from './components/SearchView.jsx';
import SavedView from './components/SavedView.jsx';
import QuizView from './components/QuizView.jsx';
import CommuterView from './components/CommuterView.jsx';
import ReaderView from './components/ReaderView.jsx';
import AddView from './components/AddView.jsx';
import SettingsView from './components/SettingsView.jsx';
import './App.css';

const TABS = [
  ['search', '🔎', 'Cari'], ['saved', '★', 'Disimpan'], ['reader', '📄', 'Baca Teks'], ['quiz', '🧠', 'Quiz'],
  ['commuter', '🚆', 'Commuter'], ['add', '➕', 'Tambah'], ['settings', '⚙️', 'Pengaturan'],
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState('Memulai…');
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('search');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [addWord, setAddWord] = useState('');
  const [theme, setThemeState] = useState(localStorage.getItem('theme') || 'auto');
  const inputRef = useRef();
  const [memOnly, setMemOnly] = useState(false);
  useEffect(() => { isMemoryOnly().then(setMemOnly); }, []);

  useEffect(() => {
    Promise.all([loadLexicon(setProgress), loadUser()]).then(() => setReady(true)).catch((e) => setErr(String(e.message || e)));
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 180);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [theme]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        e.preventDefault(); setTab('search'); inputRef.current && inputRef.current.focus();
      }
      if (e.key === 'Escape' && document.activeElement === inputRef.current) setQuery('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const setTheme = (t) => { localStorage.setItem('theme', t); setThemeState(t); };

  const openWord = (w, opts) => {
    if (opts && opts.add) { setAddWord(opts.add); setTab('add'); return; }
    if (!w) return;
    setQuery(w.replace(/^(der|die|das) /, ''));
    setDebounced(w.replace(/^(der|die|das) /, ''));
    setTab('search');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (err) return <div className="splash"><h1>Kamus Jerman</h1><p className="bad">Gagal memuat data: {err}</p><p>Pastikan aplikasi dibuka lewat server (bukan file://).</p></div>;
  if (!ready) return <div className="splash"><h1>Kamus Jerman</h1><div className="spinner" /><p>{progress}</p><p className="muted">Pertama kali butuh ±10 MB. Setelah itu jalan offline.</p></div>;

  return (
    <div className="app">
      <header className="top">
        <div className="brand" onClick={() => { setTab('search'); setQuery(''); }}>🇩🇪 Kamus<span>Ultimate</span></div>
        <div className="searchbox">
          <input ref={inputRef} value={query} onChange={(e) => { setQuery(e.target.value); if (tab !== 'search') setTab('search'); }}
            placeholder={`Cari ${lex.count.toLocaleString('id-ID')} kata… (ging, Häusern, rumah, ae=ä)`} autoFocus />
          {query && <button className="clear" onClick={() => setQuery('')}>✕</button>}
        </div>
        <button className="icon theme" title="Ganti tema" onClick={() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}>🌓</button>
      </header>
      <nav className="tabs">
        {TABS.map(([k, ic, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span>{ic}</span><small>{l}</small></button>)}
      </nav>
      <main>
        {tab === 'search' && <SearchView query={debounced} onOpenWord={openWord} />}
        {tab === 'saved' && <SavedView onOpenWord={openWord} />}
        {tab === 'reader' && <ReaderView onOpenWord={openWord} />}
        {tab === 'quiz' && <QuizView onOpenWord={openWord} />}
        {tab === 'commuter' && <CommuterView />}
        {tab === 'add' && <AddView initial={addWord} onOpenWord={openWord} />}
        {tab === 'settings' && <SettingsView theme={theme} setTheme={setTheme} />}
      </main>
      {memOnly && <div className="warnbar">⚠️ Penyimpanan browser tidak tersedia di sini: bookmark, foto & progres hanya bertahan sampai halaman ditutup.</div>}
      <footer className="foot">Data: Wiktionary via Kaikki.org (CC BY-SA 4.0) · offline-first</footer>
    </div>
  );
}
