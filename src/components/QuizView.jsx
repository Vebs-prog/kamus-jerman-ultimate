import { useEffect, useMemo, useState } from 'react';
import { filterBrowse, getDetail, lemmaKey, lex } from '../lib/lexicon.js';
import { updateUser, getUser } from '../lib/userdb.js';
import { shuffle, pick, speak } from '../lib/util.js';
import { useUserList, keyToId } from './SavedView.jsx';
import { ART } from '../lib/grammar.js';
import WordCard from './WordCard.jsx';

const TYPES = [
  ['mix', '🎲 Campuran'], ['artikel', 'Artikel Sprint (der/die/das)'], ['prep', 'Präposition & Kasus'],
  ['trans', 'Transformasi Nomen ⇄ Verb'], ['partizip', 'Partizip II & Hilfsverb'], ['arti', 'Arti (DE → ID)'],
];
const PREPS = ['auf', 'an', 'über', 'mit', 'von', 'für', 'nach', 'um', 'zu', 'aus', 'bei', 'vor', 'in', 'gegen', 'unter'];
const CASES = ['Akk', 'Dat'];

const clean = (i) => /^[A-Za-zÄÖÜäöüß]+$/.test(lex.w[i]) && lex.p[i] !== 'name' && lex.p[i] !== 'abk';
const distract = (pos, not) => {
  for (let k = 0; k < 200; k++) {
    const o = Math.floor(Math.random() * lex.count);
    if (lex.p[o] === pos && lex.z[o] >= 35 && clean(o) && lex.w[o] !== not) return o;
  }
  return null;
};

export function usePool(source, extra) {
  const users = useUserList();
  return useMemo(() => {
    if (source === 'saved') return users.filter((u) => u.saved).map((u) => keyToId(u.key)).filter((x) => typeof x === 'number');
    if (source === 'red') return users.filter((u) => u.saved && u.mastery === 1).map((u) => keyToId(u.key)).filter((x) => typeof x === 'number');
    if (source === 'top') return users.filter((u) => u.count > 0).sort((a, b) => b.count - a.count).slice(0, 20).map((u) => keyToId(u.key)).filter((x) => typeof x === 'number');
    if (source === 'level') return filterBrowse({ level: extra }, 2000).ids.filter(clean);
    if (source === 'themen') return filterBrowse({ themen: +extra }, 2000).ids.filter(clean);
    return filterBrowse({}, 3000).ids.filter(clean); // common words
  }, [source, extra, source === 'common' || source === 'level' || source === 'themen' ? 0 : users]); // eslint-disable-line react-hooks/exhaustive-deps
}

async function makeQuestion(type, pool) {
  for (let t = 0; t < 60; t++) {
    const id = pick(pool);
    const qt = type === 'mix' ? pick(['artikel', 'prep', 'trans', 'partizip', 'arti']) : type;
    const d = await getDetail(id);
    if (!d) continue;
    if (qt === 'artikel' && d.p === 'n' && d.g && d.g.length === 1) {
      const pl = d.nf && d.nf[4] ? d.nf[4].split(' / ')[0] : '';
      return { id, d, type: qt, prompt: <>Artikel untuk <b className="big">{d.w}</b>?</>, options: ['der', 'die', 'das'], answer: ART[d.g], after: pl ? `${ART[d.g]} ${d.w}, die ${pl}` : `${ART[d.g]} ${d.w}` };
    }
    if (qt === 'prep' && d.rek && d.rek.length) {
      const r = pick(d.rek.filter((x) => x.p && x.c));
      if (!r) continue;
      const ans = `${r.p} + ${r.c}`;
      const opts = new Set([ans]);
      while (opts.size < 4) opts.add(`${pick(PREPS)} + ${pick(CASES)}`);
      const gloss = (d.en || []).find((s) => (s.r || []).some((x) => x.p === r.p));
      return { id, d, type: qt, prompt: <><b className="big">{d.w} ___</b><div className="muted">{gloss ? gloss.g : (d.id || []).join(', ')}</div></>, options: shuffle([...opts]), answer: ans, after: `${d.w} ${ans}` };
    }
    if (qt === 'trans' && d.tr && ((d.p === 'v' && d.tr.n) || (d.p === 'n' && d.tr.v))) {
      const target = d.p === 'v' ? pick(d.tr.n.filter((w) => w.length < d.w.length + 6)) || d.tr.n[0] : d.tr.v[0];
      const wantPos = d.p === 'v' ? 'n' : 'v';
      const opts = new Set([target]);
      for (let k = 0; k < 10 && opts.size < 4; k++) {
        const o = distract(wantPos, target);
        if (o !== null) opts.add(lex.w[o]);
      }
      if (opts.size < 3) continue;
      return { id, d, type: qt, prompt: <>{d.p === 'v' ? 'Nominalisierung' : 'Verbalisierung'} dari <b className="big">{d.w}</b>?</>, options: shuffle([...opts]), answer: target, after: `${d.w} ⇄ ${target}${d.tr.fvg ? ' · ' + d.tr.fvg[0] : ''}` };
    }
    if (qt === 'partizip' && d.p === 'v' && d.vf && d.vf[2] && d.aux && !d.w.includes(' ')) {
      const aux = d.aux.startsWith('sein') ? 'ist' : 'hat';
      const pp = d.vf[2].split(' / ')[0];
      const stem = d.w.replace(/e?n$/, '');
      const weak = (/^(be|ge|er|ver|zer|ent|emp|miss)/.test(d.w) ? '' : 'ge') + stem + 't';
      const strong = (/^(be|ge|er|ver|zer|ent|emp|miss)/.test(d.w) ? '' : 'ge') + stem + 'en';
      const ans = `${aux} ${pp}`;
      const opts = new Set([ans, `${aux === 'ist' ? 'hat' : 'ist'} ${pp}`]);
      for (const f of [weak, strong]) if (f !== pp) { opts.add(`${aux} ${f}`); }
      if (opts.size < 3) continue;
      return { id, d, type: qt, prompt: <>Perfekt (er/sie/es) dari <b className="big">{d.w}</b>?<div className="muted">Präteritum: {d.vf[12] || d.vf[10]}</div></>, options: shuffle([...opts]).slice(0, 4), answer: ans, after: `${d.w} – ${d.vf[12] || d.vf[10]} – ${ans}` };
    }
    if (qt === 'arti' && d.id && d.id.length) {
      const ans = d.id[0];
      const opts = new Set([ans]);
      for (let k = 0; k < 60 && opts.size < 4; k++) {
        const o = distract(d.p, d.w);
        const m = o !== null && lex.id[o] ? lex.id[o].split(', ')[0] : '';
        if (m) opts.add(m);
      }
      if (opts.size < 3) continue;
      return { id, d, type: qt, prompt: <>Arti dari <b className="big">{d.p === 'n' && d.g ? ART[d.g[0]] + ' ' : ''}{d.w}</b>?</>, options: shuffle([...opts]), answer: ans, after: `${d.w} = ${d.id.join(', ')}` };
    }
  }
  return null;
}

export default function QuizView({ onOpenWord }) {
  const [type, setType] = useState('mix');
  const [source, setSource] = useState('common');
  const [extra, setExtra] = useState('A1');
  const pool = usePool(source, extra);
  const [q, setQ] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [stats, setStats] = useState({ ok: 0, n: 0 });
  const [loading, setLoading] = useState(false);

  const next = async () => {
    setChosen(null);
    if (!pool.length) { setQ(null); return; }
    setLoading(true);
    setQ(await makeQuestion(type, pool));
    setLoading(false);
  };
  useEffect(() => { next(); }, [type, source, extra, pool.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (o) => {
    if (chosen) return;
    setChosen(o);
    const ok = o === q.answer;
    setStats((s) => ({ ok: s.ok + (ok ? 1 : 0), n: s.n + 1 }));
    const key = lemmaKey(q.id);
    updateUser(key, (u) => {
      u.streak = ok ? (u.streak || 0) + 1 : 0;
      if (ok && u.streak >= 3) u.mastery = 3;
      else if (!ok && u.saved) u.mastery = 1;
      else if (ok && u.saved && u.mastery === 1) u.mastery = 2;
      return u;
    });
    if (q.type === 'artikel' || q.type === 'partizip') speak(q.after);
  };

  return (
    <div className="view quiz">
      <div className="row wrap">
        <select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="common">Kata umum (3000 teratas)</option>
          <option value="saved">★ Kata yang disimpan</option>
          <option value="red">🔴 Belum hafal</option>
          <option value="top">🔍 Top 20 paling sering kucari</option>
          <option value="level">Level CEFR…</option>
          <option value="themen">Themen…</option>
        </select>
        {source === 'level' && <select value={extra} onChange={(e) => setExtra(e.target.value)}>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l}>{l}</option>)}</select>}
        {source === 'themen' && <select value={extra} onChange={(e) => setExtra(e.target.value)}>{lex.meta.themen.map((t, i) => <option key={t} value={i}>{t}</option>)}</select>}
        <span className="score">✔ {stats.ok}/{stats.n}</span>
      </div>
      {!pool.length && <div className="empty">Sumber soal kosong. Simpan beberapa kata dulu, atau pilih sumber lain.</div>}
      {loading && <div className="muted">Menyiapkan soal…</div>}
      {!loading && pool.length > 0 && !q && <div className="empty">Tidak ada kata yang cocok untuk tipe kuis ini di sumber ini. Coba tipe lain.</div>}
      {q && !loading && (
        <div className="qcard">
          <div className="prompt">{q.prompt}</div>
          <div className="options">
            {q.options.map((o) => (
              <button key={o} className={'opt ' + (chosen ? (o === q.answer ? 'right' : o === chosen ? 'wrong' : '') : '')} onClick={() => answer(o)}>{o}</button>
            ))}
          </div>
          {chosen && (
            <div className="after">
              <div className={chosen === q.answer ? 'ok' : 'bad'}>{chosen === q.answer ? '✔ Benar!' : '✘ Salah.'} {q.after}</div>
              {getUser(lemmaKey(q.id)) && getUser(lemmaKey(q.id)).streak >= 3 && <div className="muted">🟢 3x benar berturut-turut → Mastered</div>}
              <button className="primary" onClick={next}>Soal berikutnya →</button>
              <WordCard id={q.id} onOpenWord={onOpenWord} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
