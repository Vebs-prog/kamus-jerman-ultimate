// TTS, image compression, misc helpers
let voicesCache = null;
function voices() {
  if (!voicesCache || !voicesCache.length) voicesCache = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  return voicesCache;
}
if (typeof window !== 'undefined' && window.speechSynthesis) {
  speechSynthesis.onvoiceschanged = () => { voicesCache = speechSynthesis.getVoices(); };
}
export function speak(text, lang = 'de-DE', rate = 1) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const v = voices().find((x) => x.lang && x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    u.onend = resolve;
    u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}
export function stopSpeak() { if (window.speechSynthesis) speechSynthesis.cancel(); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Compress any image Blob to WebP, max width 400px
export async function compressImage(blob, maxW = 400, quality = 0.75) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((r) => c.toBlob(r, 'image/webp', quality));
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
export const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const IDS_LABEL = { w: 'Wiktionary', p: 'otomatis (lewat EN)', l: 'otomatis (lewat EN)', c: 'kurasi', u: 'buatanmu' };
