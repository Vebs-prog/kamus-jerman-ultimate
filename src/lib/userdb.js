// Personal data in IndexedDB: bookmarks, mastery, search counters, collections, photos, custom words, settings.
import { openDB } from 'idb';

// In-memory fallback when IndexedDB is unavailable (e.g. sandboxed preview)
function memoryDB() {
  const st = { user: new Map(), photos: new Map(), custom: new Map(), kv: new Map() };
  const kp = { user: 'key', custom: 'key' };
  return {
    memory: true,
    async getAll(s) { return [...st[s].values()]; },
    async getAllKeys(s) { return [...st[s].keys()]; },
    async get(s, k) { return st[s].get(k); },
    async put(s, v, k) { st[s].set(kp[s] ? v[kp[s]] : k, v); },
    async delete(s, k) { st[s].delete(k); },
  };
}
const dbp = (async () => {
  try {
    return await openDB('kamus-jerman', 1, {
      upgrade(db) {
        db.createObjectStore('user', { keyPath: 'key' });      // per lemma key "word|pos"
        db.createObjectStore('photos');                         // key -> Blob (webp)
        db.createObjectStore('custom', { keyPath: 'key' });    // custom words (full detail object)
        db.createObjectStore('kv');                             // settings, collections
      },
    });
  } catch {
    return memoryDB();
  }
})();
export async function isMemoryOnly() { return !!(await dbp).memory; }

const cache = new Map();
let loaded = false;
const listeners = new Set();
export function onUserChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach((f) => f()); }

export async function loadUser() {
  if (loaded) return cache;
  const db = await dbp;
  for (const r of await db.getAll('user')) cache.set(r.key, r);
  loaded = true;
  return cache;
}
export function getUser(key) { return cache.get(key) || null; }
export function allUser() { return [...cache.values()]; }

export async function updateUser(key, fn) {
  const cur = cache.get(key) || { key, saved: false, mastery: 0, count: 0, lastCount: 0, collections: [], themen: [], note: '', streak: 0 };
  const next = fn({ ...cur }) || cur;
  cache.set(key, next);
  emit();
  const db = await dbp;
  await db.put('user', next);
  return next;
}

// Search counter with 60s cooldown
export function bumpCount(key) {
  const cur = cache.get(key);
  const now = Date.now();
  if (cur && now - (cur.lastCount || 0) < 60_000) return Promise.resolve(cur);
  return updateUser(key, (u) => { u.count = (u.count || 0) + 1; u.lastCount = now; return u; });
}

// +1 to the search counter of many words at once (e.g. every word of an uploaded text), one write each, one UI refresh
export async function bumpMany(keys) {
  const now = Date.now();
  const rows = [];
  for (const key of new Set(keys)) {
    const cur = cache.get(key) || { key, saved: false, mastery: 0, count: 0, lastCount: 0, collections: [], themen: [], note: '', streak: 0 };
    const next = { ...cur, count: (cur.count || 0) + 1, lastCount: now };
    cache.set(key, next); rows.push(next);
  }
  emit();
  const db = await dbp;
  if (db.memory) { for (const r of rows) await db.put('user', r); return rows.length; }
  const tx = db.transaction('user', 'readwrite');
  for (const r of rows) tx.store.put(r);
  await tx.done;
  return rows.length;
}

export async function getPhoto(key) { return (await dbp).get('photos', key); }
export async function setPhoto(key, blob) {
  const db = await dbp;
  if (blob) await db.put('photos', blob, key); else await db.delete('photos', key);
  await updateUser(key, (u) => { u.photo = !!blob; return u; });
}

export async function getCustomWords() { return (await dbp).getAll('custom'); }
export async function putCustomWord(obj) { const db = await dbp; await db.put('custom', obj); emit(); }
export async function deleteCustomWord(key) { const db = await dbp; await db.delete('custom', key); emit(); }

export async function kvGet(k, def) { const v = await (await dbp).get('kv', k); return v === undefined ? def : v; }
export async function kvSet(k, v) { await (await dbp).put('kv', v, k); emit(); }

export async function exportAll() {
  const db = await dbp;
  const photos = {};
  const keys = await db.getAllKeys('photos');
  for (const k of keys) {
    const b = await db.get('photos', k);
    photos[k] = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
  }
  return {
    app: 'kamus-jerman', version: 1, exported: new Date().toISOString(),
    user: await db.getAll('user'), custom: await db.getAll('custom'),
    collections: await kvGet('collections', []), customThemen: await kvGet('customThemen', []), photos,
  };
}

export async function importAll(data) {
  const db = await dbp;
  for (const u of data.user || []) { await db.put('user', u); cache.set(u.key, u); }
  for (const c of data.custom || []) await db.put('custom', c);
  if (data.collections) await kvSet('collections', [...new Set([...(await kvGet('collections', [])), ...data.collections])]);
  if (data.customThemen) await kvSet('customThemen', [...new Set([...(await kvGet('customThemen', [])), ...data.customThemen])]);
  for (const [k, url] of Object.entries(data.photos || {})) {
    const blob = await (await fetch(url)).blob();
    await db.put('photos', blob, k);
  }
  emit();
}
