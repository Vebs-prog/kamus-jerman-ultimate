import { useState } from 'react';
import { lex, prefetchAll } from '../lib/lexicon.js';
import { exportAll, importAll } from '../lib/userdb.js';
import { download } from '../lib/util.js';

export default function SettingsView({ theme, setTheme }) {
  const [prog, setProg] = useState(null);
  const [msg, setMsg] = useState('');
  const m = lex.meta;
  return (
    <div className="view settings">
      <section>
        <h3>Tampilan</h3>
        <div className="row">
          {[['auto', 'Ikuti sistem'], ['light', '☀️ Terang'], ['dark', '🌙 Gelap']].map(([k, l]) => <button key={k} className={'small ' + (theme === k ? 'on' : '')} onClick={() => setTheme(k)}>{l}</button>)}
        </div>
      </section>
      <section>
        <h3>Offline penuh</h3>
        <p>Indeks pencarian ({m.count.toLocaleString('id-ID')} lema, {m.forms.toLocaleString('id-ID')} bentuk kata) sudah tersimpan offline. Detail kata diunduh saat dibuka. Tekan tombol ini sekali (pakai Wi-Fi, ±30 MB) agar semua detail juga bisa dibuka tanpa internet.</p>
        <button className="primary" disabled={!!prog && prog[0] < prog[1]} onClick={() => prefetchAll((a, b) => setProg([a, b]))}>⬇ Unduh semua detail kata</button>
        {prog && <p className="muted">{prog[0]} / {prog[1]} paket {prog[0] === prog[1] && '✔ selesai'}</p>}
      </section>
      <section>
        <h3>Backup data pribadi</h3>
        <p>Bookmark, status hafalan, counter, koleksi, catatan, foto, dan kata buatanmu.</p>
        <div className="row">
          <button onClick={async () => download('kamus-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(await exportAll()))}>Export JSON</button>
          <label className="file-btn">Import JSON<input type="file" accept=".json" hidden onChange={async (e) => {
            try { await importAll(JSON.parse(await e.target.files[0].text())); setMsg('✔ Import selesai. Muat ulang halaman untuk melihat semua perubahan.'); } catch (err) { setMsg('Gagal: ' + err.message); }
          }} /></label>
        </div>
        {msg && <p className="msg">{msg}</p>}
      </section>
      <section>
        <h3>Tentang data</h3>
        <ul className="small">
          <li>Kosakata, arti Inggris, konjugasi, deklinasi, sinonim/antonim, contoh kalimat: <a href="https://www.wiktionary.org/" target="_blank" rel="noreferrer">Wiktionary</a> (bahasa Inggris & Jerman), diekstrak oleh <a href="https://kaikki.org/" target="_blank" rel="noreferrer">Kaikki.org / wiktextract</a>. Lisensi CC BY-SA 4.0 & GFDL.</li>
          <li>Arti Indonesia: tabel terjemahan Wiktionary ({(m.idStats.w || 0).toLocaleString('id-ID')} langsung, {((m.idStats.p || 0) + (m.idStats.l || 0)).toLocaleString('id-ID')} otomatis lewat bahasa Inggris{m.idStats.c ? `, ${m.idStats.c.toLocaleString('id-ID')} kurasi` : ''}). Arti otomatis bisa kurang tepat; ubah dengan ✏️ di kartu.</li>
          <li>Level CEFR adalah perkiraan dari frekuensi kata (<a href="https://github.com/rspeer/wordfreq" target="_blank" rel="noreferrer">wordfreq</a>), bukan daftar resmi Goethe.</li>
          <li>Dibangun: {m.built}.</li>
        </ul>
      </section>
    </div>
  );
}
