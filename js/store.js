// App state + persistence.
//
// Source of truth is the viewer's private storage in the artifact database:
//   data/users/<id>/swinglab            settings, misses, plan progress, deletion list
//   data/users/<id>/swinglab/swings/<swingId>   one document per analyzed swing
// Each swing is written the moment it is analyzed (with a retry), so one swing can never
// overwrite another and there is no size ceiling on the vault. On this device, settings are
// cached in localStorage and swing records in IndexedDB (localStorage holds only about 5 MB,
// which filled up after roughly 100 tracked swings). Outside Claude (the public website) that
// device copy is the only copy. The Claude viewer may not keep either between visits. Account data is MERGED
// with the local cache, never blindly replaced. Sample swings stay local and are never
// uploaded. Videos stay on this device (IndexedDB) because they are large.
const KEY = 'swinglab.v2', OLD_KEY = 'swinglab.v1';
const listeners = new Set();

export const state = {
  swings: [], misses: [], planDone: {}, planEnv: 'all', planFault: null, deleted: [],
  settings: { theme: null, mode: 'indoor-free', club: 'iron7', angle: 'dtl', freeStyle: 'clasp', provider: 'mock' },
  sampleCleared: false, updatedAt: 0,
};

const real = s => !s.sample;
let legacySwings = null; // swings from the old all-in-localStorage cache, moved to IndexedDB on load
function loadLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const o = JSON.parse(raw); if (o.swings?.length) legacySwings = o.swings; Object.assign(state, { ...o, swings: [] }); return; }
    const old = localStorage.getItem(OLD_KEY); // v1 cache: keep the real swings and settings
    if (old) { const o = JSON.parse(old); Object.assign(state, { ...o, swings: (o.swings || []).filter(real), updatedAt: 0 }); }
  } catch { /* storage unavailable */ }
}
loadLocal();

let mode = 'connecting'; // connecting | cloud | local
let resolveReady; export const ready = new Promise(r => { resolveReady = r; });
let labRef = null, swCol = null, metaTimer = null;
const queues = new Map(), inflight = new Set(), failed = new Set(), touchTimers = new Map();

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }
function persistLocal() {
  try { const { swings, ...rest } = state; localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* blocked */ }
  clearTimeout(flushTimer); flushTimer = setTimeout(flushSwings, 250);
}

// ---- swing records on this device (IndexedDB) ----
let flushTimer = null, swLoaded = false, localFull = false;
const written = new Map(); // id -> version last written
const stamp = r => String(r.updatedAt || r.date || 0);
export const storageFull = () => localFull;
async function flushSwings() {
  clearTimeout(flushTimer);
  if (!swLoaded) return true; // never write over swings that haven't been read yet
  const now = new Map(state.swings.map(r => [r.id, r]));
  const puts = [...now.values()].filter(r => written.get(r.id) !== stamp(r));
  const dels = [...written.keys()].filter(id => !now.has(id));
  if (!puts.length && !dels.length) return !localFull;
  try {
    const db = await openIdb();
    await new Promise((res, rej) => {
      const tx = db.transaction('swings', 'readwrite'), st = tx.objectStore('swings');
      puts.forEach(r => st.put(JSON.parse(JSON.stringify(r)), r.id)); dels.forEach(id => st.delete(id));
      tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    });
    puts.forEach(r => written.set(r.id, stamp(r))); dels.forEach(id => written.delete(id));
    if (localFull) { localFull = false; emit(); }
    return true;
  } catch (e) {
    console.warn('saving swings on this device', e);
    if (!localFull) { localFull = true; emit(); }
    return false;
  }
}
async function loadLocalSwings() {
  let stored = [];
  try {
    const db = await openIdb();
    stored = await new Promise((res, rej) => { const r = db.transaction('swings').objectStore('swings').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });
  } catch (e) { console.warn('reading swings on this device', e); }
  stored.forEach(r => written.set(r.id, stamp(r)));
  const byId = new Map(stored.map(r => [r.id, r]));
  (legacySwings || []).forEach(r => { if (r?.id && !byId.has(r.id)) byId.set(r.id, r); });
  state.swings.forEach(r => byId.set(r.id, r)); // analyzed while loading
  state.swings = [...byId.values()].sort((a, b) => b.date - a.date);
  swLoaded = true;
  if (await flushSwings() && legacySwings) { legacySwings = null; persistLocal(); } // old cache moved: drop it from localStorage
}

export const syncState = () => ({ mode, saving: inflight.size, failed: failed.size, total: state.swings.filter(real).length });
export const isUnsynced = id => failed.has(id);
export function syncStatus() {
  if (mode === 'connecting') return 'Loading your swings…';
  if (localFull) return 'This device is out of space: new swings are not being saved';
  if (mode === 'local') return 'Saved on this device only';
  if (failed.size) return `${failed.size} swing${failed.size > 1 ? 's' : ''} not saved yet`;
  if (inflight.size) return 'Saving…';
  return 'All swings saved to your account';
}

// one write at a time per document, with a single randomized retry on transient errors
function enqueue(key, fn) { const p = (queues.get(key) || Promise.resolve()).then(fn); queues.set(key, p.catch(() => { })); return p; }
async function withRetry(fn) {
  try { return await fn(); }
  catch (e) {
    if (['invalid_argument', 'quota_exceeded', 'revoked', 'not_granted'].includes(e?.code)) throw e;
    await new Promise(r => setTimeout(r, 600 + Math.random() * 900));
    return fn();
  }
}

const metaBody = () => ({
  v: 2, updatedAt: state.updatedAt, settings: state.settings, planDone: state.planDone, planEnv: state.planEnv, planFault: state.planFault,
  sampleCleared: !!state.sampleCleared, deleted: state.deleted.slice(-500), misses: state.misses.filter(real),
});
function writeMeta() { if (mode !== 'cloud') return; enqueue('meta', () => withRetry(() => labRef.set(metaBody()))).catch(() => { }); }

// Settings, misses, plan progress
export function save() {
  state.updatedAt = Date.now(); persistLocal(); emit();
  if (mode === 'cloud') { clearTimeout(metaTimer); metaTimer = setTimeout(writeMeta, 800); }
}

async function writeSwing(rec) {
  if (rec.demo) return 'demo';
  if (mode !== 'cloud' || rec.sample) {
    const ok = await flushSwings();
    return mode === 'cloud' ? 'cloud' : ok ? 'local' : 'full';
  }
  inflight.add(rec.id); emit();
  try {
    await enqueue('sw:' + rec.id, () => withRetry(() => swCol.doc(rec.id).set({ json: JSON.stringify(rec), date: rec.date, updatedAt: rec.updatedAt || rec.date })));
    failed.delete(rec.id); return 'cloud';
  } catch { failed.add(rec.id); return 'failed'; }
  finally { inflight.delete(rec.id); emit(); }
}

// A new analysis: stored locally at once, then written to the account. Resolves to
// 'cloud' (saved to the account), 'local' (no account storage in this view: saved on this
// device), 'full' (no account storage and this device is out of space) or 'failed'.
export async function saveSwing(rec) {
  rec.updatedAt = Date.now();
  if (mode === 'connecting') { if (!state.swings.some(s => s.id === rec.id)) state.swings.unshift(rec); persistLocal(); await ready; }
  if (!state.swings.some(s => s.id === rec.id)) state.swings.unshift(rec);
  state.swings.sort((a, b) => b.date - a.date);
  persistLocal(); emit();
  return writeSwing(rec);
}
// Notes, drawings, drill ticks: coalesced per swing
export function touchSwing(rec, now = false) {
  rec.updatedAt = Date.now(); persistLocal();
  clearTimeout(touchTimers.get(rec.id));
  if (now) return writeSwing(rec);
  touchTimers.set(rec.id, setTimeout(() => writeSwing(rec), 700));
}
export function deleteSwing(id) {
  const rec = state.swings.find(s => s.id === id);
  state.swings = state.swings.filter(s => s.id !== id); failed.delete(id);
  if (rec && real(rec)) { state.deleted.push(id); if (mode === 'cloud') enqueue('sw:' + id, () => withRetry(() => swCol.doc(id).delete())).catch(() => { }); }
  save();
}
export async function retryUnsynced() { const ids = [...failed]; for (const id of ids) { const r = state.swings.find(s => s.id === id); if (r) await writeSwing(r); } return failed.size; }

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export async function connectCloud() {
  await loadLocalSwings();
  try {
    if (!window.claude?.use) throw new Error('no runtime');
    const [db, user] = await timeout(Promise.all([window.claude.use('db'), window.claude.use('user')]), 12000);
    const id = db && user ? await user.id() : null;
    if (!id) throw new Error('no account storage');
    labRef = db.doc('data/users/' + id + '/swinglab');
    swCol = labRef.collection('swings');
    const [labSnap, swSnap] = await timeout(Promise.all([labRef.get(), swCol.limit(1000).get()]), 15000);
    let cloudMeta = labSnap.exists ? labSnap.data() : null;
    const cloudSwings = swSnap.docs.map(d => { try { return JSON.parse(d.data().json); } catch { return null; } }).filter(Boolean);
    const legacy = [];
    if (cloudMeta?.json) { // v1 single-document format: keep its real swings, then convert
      try { const o = JSON.parse(cloudMeta.json); legacy.push(...(o.swings || []).filter(real).filter(s => !cloudSwings.some(c => c.id === s.id))); cloudSwings.push(...legacy); cloudMeta = { ...o, misses: (o.misses || []).filter(real), updatedAt: 0 }; } catch { cloudMeta = null; }
    }
    // merge settings / plan / misses: newer wins, deletions and misses are unioned
    if (cloudMeta) {
      const deleted = [...new Set([...(cloudMeta.deleted || []), ...state.deleted])];
      const misses = [...state.misses]; (cloudMeta.misses || []).forEach(m => { if (!misses.some(x => x.id === m.id)) misses.push(m); });
      if ((cloudMeta.updatedAt || 0) > (state.updatedAt || 0)) {
        ['settings', 'planDone', 'planEnv', 'planFault', 'sampleCleared'].forEach(k => { if (cloudMeta[k] !== undefined) state[k] = cloudMeta[k]; });
        state.updatedAt = cloudMeta.updatedAt;
      }
      state.deleted = deleted; state.misses = misses;
    }
    // merge swings by id: newer copy wins; local swings missing from the account get uploaded
    const del = new Set(state.deleted), byId = new Map();
    cloudSwings.forEach(s => { if (!del.has(s.id)) byId.set(s.id, s); });
    const toUpload = [];
    state.swings.filter(real).forEach(s => {
      if (del.has(s.id)) return;
      const c = byId.get(s.id);
      if (!c || (s.updatedAt || s.date) > (c.updatedAt || c.date)) { byId.set(s.id, s); toUpload.push(s); }
    });
    legacy.forEach(s => { if (byId.get(s.id) === s && !toUpload.includes(s)) toUpload.push(s); });
    const samples = state.swings.filter(s => s.sample);
    state.swings = [...byId.values(), ...samples].sort((a, b) => b.date - a.date);
    mode = 'cloud';
    persistLocal(); emit();
    writeMeta();
    for (const s of toUpload) await writeSwing(s);
  } catch {
    mode = 'local'; emit();
    // this device holds the only copy: ask the browser not to clear it when space runs low
    try { await navigator.storage?.persist?.(); } catch { }
  } finally { resolveReady(); }
}

// Backup / restore (works even where account storage is unavailable)
export function backupJSON() {
  return JSON.stringify({ app: 'swinglab', v: 2, exported: new Date().toISOString(), swings: state.swings.filter(real), misses: state.misses.filter(real), planDone: state.planDone });
}
export async function restoreJSON(text) {
  const o = JSON.parse(text);
  if (!o || !Array.isArray(o.swings)) throw new Error('Not a Rescue My Swing backup');
  let added = 0;
  for (const s of o.swings) {
    if (!s?.id || !s.diag || state.swings.some(x => x.id === s.id)) continue;
    state.deleted = state.deleted.filter(d => d !== s.id);
    await saveSwing(s); added++;
  }
  (o.misses || []).forEach(m => { if (m?.id && !state.misses.some(x => x.id === m.id)) state.misses.push(m); });
  Object.assign(state.planDone, o.planDone || {});
  save();
  return added;
}

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

// ---- video blobs in IndexedDB ----
let idb = null;
function openIdb() {
  if (idb) return idb;
  idb = new Promise((res, rej) => {
    try { const r = indexedDB.open('swinglab-media', 3); r.onupgradeneeded = () => { ['videos', 'frames', 'swings'].forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }
    catch (e) { rej(e); }
  });
  return idb;
}
export async function putVideo(id, blob) { try { const db = await openIdb(); await new Promise((res, rej) => { const tx = db.transaction('videos', 'readwrite'); tx.objectStore('videos').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); return true; } catch { return false; } }
export async function getVideo(id) { try { const db = await openIdb(); return await new Promise(res => { const r = db.transaction('videos').objectStore('videos').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; } }
// delete a swing's media: its frame pictures, and its video unless another swing from the same clip uses it
export async function delMedia(rec) {
  const key = rec.videoId || rec.id;
  try { const db = await openIdb(); db.transaction('frames', 'readwrite').objectStore('frames').delete(rec.id); } catch { }
  if (!state.swings.some(s => s.id !== rec.id && (s.videoId || s.id) === key)) delVideo(key);
}
export async function clearMedia() { try { const db = await openIdb(); const tx = db.transaction(['videos', 'frames'], 'readwrite'); tx.objectStore('videos').clear(); tx.objectStore('frames').clear(); } catch { } }
export async function delVideo(id) { try { const db = await openIdb(); const tx = db.transaction(['videos', 'frames'], 'readwrite'); tx.objectStore('videos').delete(id); tx.objectStore('frames').delete(id); } catch { } }
// frame pictures of a tracked swing: { w, h, blobs: [jpeg, ...] }, one per analyzed frame
export async function putFrames(id, fr) { try { const db = await openIdb(); await new Promise((res, rej) => { const tx = db.transaction('frames', 'readwrite'); tx.objectStore('frames').put(fr, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); return true; } catch { return false; } }
export async function getFrames(id) { try { const db = await openIdb(); return await new Promise(res => { const r = db.transaction('frames').objectStore('frames').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; } }
