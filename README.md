# Kamus Jerman Ultimate

Kamus Jerman–Indonesia–Inggris offline (PWA): 218 ribu lema, 813 ribu bentuk kata, konjugasi & deklinasi, Rektion, transformasi Nomen⇄Verb, kuis, mode commuter, dan pembaca teks/PDF yang menandai kosakata.

- Jalankan lokal: `npm install && npm run dev`
- Data dibangun ulang dengan `pipeline/01_pivot.py` lalu `pipeline/build.py` (lihat docstring), hasilnya ke `public/data/`.
- Deploy otomatis ke GitHub Pages lewat `.github/workflows/pages.yml` setiap push ke `main`.

## Lisensi data
Kosakata, arti Inggris, tabel infleksi, sinonim/antonim: Wiktionary via [Kaikki.org](https://kaikki.org/) (CC BY-SA 4.0 / GFDL). Frekuensi: [wordfreq](https://github.com/rspeer/wordfreq) (Apache-2.0). File di `public/data/` mengikuti CC BY-SA 4.0.
