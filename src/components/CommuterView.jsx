import { useEffect, useRef, useState } from 'react';
import { getDetail, lemmaKey, lex } from '../lib/lexicon.js';
import { updateUser } from '../lib/userdb.js';
import { speak, stopSpeak, sleep, shuffle } from '../lib/util.js';
import { usePool } from './QuizView.jsx';
import { article } from '../lib/grammar.js';

export default function CommuterView() {
  const [source, setSource] = useState('saved');
  const [extra, setExtra] = useState('A1');
  const pool = usePool(source, extra);
  const [order, setOrder] = useState([]);
  const [pos, setPos] = useState(0);
  const [d, setD] = useState(null);
  const [reveal, setReveal] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [pause, setPause] = useState(3);
  const [lang, setLang] = useState('id');
  const playRef = useRef(false);
  const wake = useRef(null);
  const touch = useRef(null);

  useEffect(() => { setOrder(shuffle(pool)); setPos(0); }, [pool.length, source, extra]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = order[pos];
  useEffect(() => { setReveal(false); if (id !== undefined) getDetail(id).then(setD); }, [id]);

  const say = (d) => (d.p === 'n' && d.g ? article(d.g).split('/')[0] + ' ' : '') + d.w;
  const meaning = (d) => (lang === 'id' && d.id ? d.id.slice(0, 2).join(', ') : d.en ? d.en[0].g : (d.id || []).join(', '));
  const example = (d) => (d.en && d.en.find((s) => s.x) ? d.en.find((s) => s.x).x[0][0] : d.exde ? d.exde[0] : '');

  const loop = async () => {
    let i = pos;
    while (playRef.current && order.length) {
      const dd = await getDetail(order[i]);
      setPos(i); setD(dd); setReveal(false);
      await speak(say(dd), 'de-DE', rate);
      if (!playRef.current) break;
      await sleep(pause * 1000);
      if (!playRef.current) break;
      setReveal(true);
      const m = meaning(dd);
      if (m) await speak(m, lang === 'id' ? 'id-ID' : 'en-US', rate);
      const ex = example(dd);
      if (ex && playRef.current) { await sleep(600); await speak(ex, 'de-DE', rate); }
      await sleep(1200);
      i = (i + 1) % order.length;
    }
  };
  const toggle = async () => {
    if (playing) {
      playRef.current = false; setPlaying(false); stopSpeak();
      if (wake.current) { wake.current.release().catch(() => {}); wake.current = null; }
    } else {
      playRef.current = true; setPlaying(true);
      try { if ('wakeLock' in navigator) wake.current = await navigator.wakeLock.request('screen'); } catch { /* ignore */ }
      loop();
    }
  };
  useEffect(() => () => { playRef.current = false; stopSpeak(); }, []);

  const mark = (known) => {
    if (id === undefined) return;
    updateUser(lemmaKey(id), (u) => { u.saved = true; u.mastery = known ? 3 : 1; return u; });
    setPos((p) => (p + 1) % Math.max(1, order.length));
  };
  const onTouchStart = (e) => { touch.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    if (touch.current == null) return;
    const dx = e.changedTouches[0].clientX - touch.current;
    if (Math.abs(dx) > 60) mark(dx > 0);
    touch.current = null;
  };

  return (
    <div className="view commuter">
      <div className="row wrap">
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="saved">★ Kata yang disimpan</option>
          <option value="red">🔴 Belum hafal</option>
          <option value="top">🔍 Top 20 paling sering kucari</option>
          <option value="common">Kata umum</option>
          <option value="level">Level CEFR…</option>
          <option value="themen">Themen…</option>
        </select>
        {source === 'level' && <select value={extra} onChange={(e) => setExtra(e.target.value)}>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l}>{l}</option>)}</select>}
        {source === 'themen' && <select value={extra} onChange={(e) => setExtra(e.target.value)}>{lex.meta.themen.map((t, i) => <option key={t} value={i}>{t}</option>)}</select>}
        <select value={rate} onChange={(e) => setRate(+e.target.value)}>{[0.75, 1, 1.25].map((r) => <option key={r} value={r}>{r}x</option>)}</select>
        <select value={pause} onChange={(e) => setPause(+e.target.value)}>{[2, 3, 5, 8].map((r) => <option key={r} value={r}>jeda {r} dtk</option>)}</select>
        <select value={lang} onChange={(e) => setLang(e.target.value)}><option value="id">arti ID</option><option value="en">arti EN</option></select>
      </div>
      {!order.length && <div className="empty">Belum ada kata di sumber ini. Simpan kata dulu atau pilih "Kata umum".</div>}
      {d && order.length > 0 && (
        <div className="flash" onClick={() => setReveal(true)} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <div className="flash-count">{pos + 1} / {order.length}</div>
          <div className="flash-word">{say(d)}</div>
          {d.p === 'n' && d.nf && d.nf[4] && <div className="flash-sub">die {d.nf[4].split(' / ')[0]}</div>}
          {d.p === 'v' && d.vf && <div className="flash-sub">{d.vf[12] || d.vf[10]} – {d.vf[2]}</div>}
          {reveal ? (
            <>
              <div className="flash-mean">{meaning(d)}</div>
              {example(d) && <div className="flash-ex">{example(d)}</div>}
            </>
          ) : <div className="flash-hint">ketuk untuk melihat arti</div>}
        </div>
      )}
      <div className="thumb-bar">
        <button className="big-btn bad" onClick={() => mark(false)}>← Ulangi</button>
        <button className="big-btn play" onClick={toggle}>{playing ? '⏸' : '▶'}</button>
        <button className="big-btn ok" onClick={() => mark(true)}>Hafal →</button>
      </div>
      <p className="muted center">Swipe kanan = hafal, kiri = ulangi. Mode audio memakai suara bawaan perangkat (offline) dan menjaga layar tetap menyala.</p>
    </div>
  );
}
