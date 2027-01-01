// Swing Vault: chronological swing log with filters, plus advice & drill history.
import { $, $$, esc, fmtDate, fmtTime, dayKey, shotDate, scoreColor, toast, openModal, closeModal } from './dom.js';
import { state, save, delMedia, clearMedia, deleteSwing, storageFull, syncState, syncStatus, isUnsynced, retryUnsynced, backupJSON, restoreJSON } from '../store.js';
import { MODES, CLUBS, ANGLES, modeById, clubById, angleById } from '../data/clubs.js';
import { FAULTS, faultById } from '../data/faults.js';
import { drillById } from '../data/drills.js';
import { rebuild } from '../engine/pipeline.js';
import { thumb } from './stage.js';
import { openRecord } from './analyze.js';

const f = { mode: '', club: '', angle: '', fault: '', q: '', tab: 'swings' };

export function renderVault() {
  const el = $('#view-vault');
  const sample = state.swings.some(s => s.sample);
  el.innerHTML = `<div class="head"><div><h1>Swing Vault</h1><p class="mute">${state.swings.length} analyzed swing${state.swings.length === 1 ? '' : 's'}.</p></div>
    <div class="seg" role="group" aria-label="Vault section"><button type="button" data-tab="swings" aria-pressed="${f.tab === 'swings'}">Swings</button><button type="button" data-tab="advice" aria-pressed="${f.tab === 'advice'}">Coaching history</button></div></div>
    ${syncBanner()}
    ${sample ? `<p class="note row between">Includes sample history so the charts have something to show. <button class="btn sm" type="button" id="clearSample">Remove sample data</button></p>` : ''}
    <div id="vaultBody"></div>`;
  $$('[data-tab]', el).forEach(b => b.onclick = () => { f.tab = b.dataset.tab; renderVault(); });
  const cs = $('#clearSample'); if (cs) cs.onclick = () => { state.swings = state.swings.filter(s => !s.sample); state.misses = state.misses.filter(m => !m.sample); state.sampleCleared = true; save(); renderVault(); toast('Sample data removed'); };
  const rt = $('#retrySync'); if (rt) rt.onclick = async () => { rt.disabled = true; const left = await retryUnsynced(); toast(left ? `${left} still not saved: check your connection` : 'All swings saved to your account'); renderVault(); };
  $('#backupBtn').onclick = backup; $('#restoreBtn').onclick = restore;
  const da = $('#delAll'); if (da) da.onclick = deleteAll;
  f.tab === 'swings' ? swings() : advice();
}

function syncBanner() {
  const st = syncState();
  const tools = `<span class="row"><button class="btn sm" type="button" id="backupBtn">Back up</button><button class="btn sm" type="button" id="restoreBtn">Restore</button>${state.swings.length ? '<button class="btn sm ghost danger" type="button" id="delAll">Delete all</button>' : ''}</span>`;
  if (st.mode === 'cloud' && !st.failed) return `<p class="row between small" style="margin:0 0 12px"><span class="pill g">✓ ${esc(syncStatus())}</span>${tools}</p>`;
  if (st.mode === 'cloud') return `<p class="note row between">${esc(syncStatus())}. They are kept on this device until saved. <span class="row"><button class="btn sm primary" type="button" id="retrySync">Retry now</button>${tools}</span></p>`;
  if (st.mode === 'connecting') return `<p class="row between small" style="margin:0 0 12px"><span class="pill">${esc(syncStatus())}</span>${tools}</p>`;
  if (storageFull()) return `<p class="note row between" style="border-color:var(--red)"><span><b>This device is out of space</b>, so new swings are not being saved. Delete old swings here or free up space on your phone, then try again.</span> ${tools}</p>`;
  return `<p class="note row between">Swings are saved on this device, in this browser, and nowhere else. Add this page to your Home Screen so the browser keeps them, and use Back up now and then to keep a copy of your results (videos aren't included). ${tools}</p>`;
}

function deleteAll() {
  const n = state.swings.length, cloud = syncState().mode === 'cloud';
  const b = openModal(`<h2 id="modalTitle">Delete all ${n} swing${n === 1 ? '' : 's'}?</h2>
    <p>This removes every swing and its video${cloud ? ' from your account and this device' : ' from this device'}. It can't be undone.</p>
    <p class="small mute">Want to keep your results? Use Back up first (videos aren't included).</p>
    <div class="row" style="margin-top:12px"><button class="btn danger" type="button" id="daGo">Delete all</button><button class="btn" type="button" data-close>Cancel</button></div>`);
  $('#daGo', b).onclick = async () => {
    [...state.swings].forEach(s => deleteSwing(s.id));
    state.misses = state.misses.filter(m => !m.sample); state.sampleCleared = true; save();
    await clearMedia();
    closeModal(); renderVault(); toast('All swings deleted');
  };
}

async function backup() {
  const text = backupJSON(), n = state.swings.filter(s => !s.sample).length;
  try { await navigator.clipboard.writeText(text); toast(`Backup of ${n} swing${n === 1 ? '' : 's'} copied: paste it into a note or email to yourself`); }
  catch {
    const b = openModal(`<h2 id="modalTitle">Back up your swings</h2><p class="small mute">Copy all of this text and keep it somewhere safe (a note or an email to yourself). ${n} swing${n === 1 ? '' : 's'}.</p><textarea id="bk" readonly style="min-height:220px;font:13px monospace"></textarea>`);
    const t = $('#bk', b); t.value = text; t.focus(); t.select();
  }
}
function restore() {
  const b = openModal(`<h2 id="modalTitle">Restore from a backup</h2><p class="small mute">Paste a backup made with Back up. Swings you already have are skipped; the rest are added and saved to your account.</p><textarea id="rs" autofocus style="min-height:200px;font:13px monospace" placeholder="Paste backup text here"></textarea><div class="row" style="margin-top:12px"><button class="btn primary" type="button" id="rsGo">Restore</button><span class="small" id="rsMsg"></span></div>`);
  $('#rsGo', b).onclick = async () => {
    try { const n = await restoreJSON($('#rs', b).value.trim()); closeModal(); toast(`Restored ${n} swing${n === 1 ? '' : 's'}`); renderVault(); }
    catch { $('#rsMsg', b).textContent = 'That text is not a Rescue My Swing backup.'; $('#rsMsg', b).style.color = 'var(--red)'; }
  };
}

function filtered() {
  const q = f.q.trim().toLowerCase();
  const [key, dir] = sortBy().split('-'), when = key === 'shot' ? shotDate : s => s.date;
  return state.swings.filter(s => (!f.mode || s.mode === f.mode) && (!f.club || s.club === f.club) && (!f.angle || s.angle === f.angle)
    && (!f.fault || s.diag.faults.some(x => x.id === f.fault)) && (!q || [s.label, s.notes, faultById(s.diag.root)?.name].some(t => (t || '').toLowerCase().includes(q))))
    .sort((a, b) => dir === 'new' ? when(b) - when(a) : when(a) - when(b));
}

const SORTS = [['up-new', 'Newest uploaded'], ['up-old', 'Oldest uploaded'], ['shot-new', 'Newest filmed'], ['shot-old', 'Oldest filmed']];
const sortBy = () => SORTS.some(x => x[0] === state.settings.vaultSort) ? state.settings.vaultSort : 'up-new';

function swings() {
  const body = $('#vaultBody');
  const sel = (id, label, list, val) => `<label class="field">${label}<select id="${id}"><option value="">All</option>${list.map(o => `<option value="${o.id}" ${o.id === val ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>`;
  body.innerHTML = `<div class="filters">
    ${sel('fMode', 'Mode', MODES, f.mode)}${sel('fClub', 'Club', CLUBS, f.club)}${sel('fAngle', 'Camera angle', ANGLES, f.angle)}${sel('fFault', 'Detected fault', FAULTS, f.fault)}
    <label class="field">Sort by<select id="fSort">${SORTS.map(([id, n]) => `<option value="${id}" ${id === sortBy() ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="field">Search<input type="search" id="fQ" placeholder="Labels and notes" value="${esc(f.q)}"></label></div><div class="feed" id="feed"></div>`;
  [['fMode', 'mode'], ['fClub', 'club'], ['fAngle', 'angle'], ['fFault', 'fault']].forEach(([id, k]) => $('#' + id).onchange = e => { f[k] = e.target.value; feed(); });
  $('#fQ').oninput = e => { f.q = e.target.value; feed(); };
  $('#fSort').onchange = e => { state.settings.vaultSort = e.target.value; save(); feed(); };
  feed();
}

function feed() {
  const list = filtered(), el = $('#feed');
  if (!list.length) { el.innerHTML = `<div class="empty">${state.swings.length ? 'No swings match these filters.' : 'No swings yet. Record or upload one on the Capture tab.'}</div>`; return; }
  let lastDay = '';
  const byShot = sortBy().startsWith('shot');
  el.innerHTML = list.map(s => {
    const t = byShot ? shotDate(s) : s.date, d = dayKey(t);
    const head = d !== lastDay ? `<div class="day">${byShot ? 'Filmed' : 'Uploaded'} ${fmtDate(t)}</div>` : ''; lastDay = d;
    const root = s.diag.root ? faultById(s.diag.root) : null;
    const rootTxt = root ? `${esc(root.name)} <span class="mute small">root cause · ${root.pos}</span>` : 'Clean swing';
    return `${head}<article class="item"><canvas data-thumb="${s.id}" aria-hidden="true"></canvas>
      <div>${s.label ? `<b>${esc(s.label)}</b><div class="small">${rootTxt}</div>` : `<b>${rootTxt}</b>`}
        <div class="small mute">${s.shotAt ? `Filmed ${fmtDate(s.shotAt)}, ${fmtTime(s.shotAt)}` : 'Filmed date unknown'} · ${s.sample ? 'Sample' : 'Uploaded'} ${fmtDate(s.date)}, ${fmtTime(s.date)}</div>
        <div class="meta"><span class="pill ${s.mode === 'indoor-free' ? 'c' : s.mode === 'outdoor' ? 'g' : 'a'}">${esc(modeById(s.mode).short)}</span><span class="pill">${esc(clubById(s.club).name)}</span><span class="pill">${esc(angleById(s.angle).short)}</span>${s.hasVideo ? '<span class="pill">Video</span>' : ''}${s.sample ? '<span class="pill">Sample</span>' : ''}${isUnsynced(s.id) ? '<span class="pill r">Not saved yet</span>' : ''}${s.synthetic && !s.sample && !s.hasVideo ? '<span class="pill">Simulated</span>' : ''}</div>
        ${s.notes ? `<p class="small mute" style="margin:0">${esc(s.notes)}</p>` : ''}</div>
      <div class="sc"><span style="color:${scoreColor(s.diag.score)}">${s.diag.score}</span><div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn sm" type="button" data-open="${s.id}">Open</button><button class="btn sm ghost danger" type="button" data-del="${s.id}" aria-label="Delete swing">Delete</button></div></div></article>`;
  }).join('');
  // thumbnails at the top of the backswing
  requestAnimationFrame(() => $$('canvas[data-thumb]', el).forEach(c => { const s = state.swings.find(x => x.id === c.dataset.thumb); try { thumb(c, rebuild(s), s, s.phases.P4); } catch { } }));
  $$('[data-open]', el).forEach(b => b.onclick = async () => { const s = state.swings.find(x => x.id === b.dataset.open); await openRecord(s); location.hash = '#analyze'; });
  $$('[data-del]', el).forEach(b => b.onclick = () => {
    const id = b.dataset.del, rec = state.swings.find(x => x.id === id); if (!rec) return;
    const name = rec.label || faultById(rec.diag.root)?.name || 'this swing';
    const m = openModal(`<h2 id="modalTitle">Delete this swing?</h2>
      <p><b>${esc(name)}</b>, ${rec.shotAt ? 'filmed ' + fmtDate(rec.shotAt) : 'uploaded ' + fmtDate(rec.date)}.</p>
      <p>This removes the swing${rec.hasVideo ? ' and its video' : ''}${syncState().mode === 'cloud' ? ' from your account and this device' : ' from this device'}. It can't be undone.</p>
      <div class="row" style="margin-top:12px"><button class="btn danger" type="button" id="d1Go">Delete swing</button><button class="btn" type="button" data-close>Cancel</button></div>`);
    $('#d1Go', m).onclick = () => { deleteSwing(id); delMedia(rec); closeModal(); renderVault(); toast('Swing deleted'); };
  });
}

function advice() {
  const body = $('#vaultBody');
  if (!state.swings.length) { body.innerHTML = '<div class="empty">Coaching feedback appears here after your first analysis.</div>'; return; }
  body.innerHTML = `<div class="feed">${state.swings.map(s => {
    const root = s.diag.root ? faultById(s.diag.root) : null;
    return `<article class="card"><div class="row between"><b>${s.label ? esc(s.label) + ' · ' : ''}${fmtDate(shotDate(s))}, ${fmtTime(shotDate(s))}</b><div class="row"><span class="pill">${esc(modeById(s.mode).short)}</span><span class="pill">${esc(angleById(s.angle).short)}</span><span class="pill" style="color:${scoreColor(s.diag.score)}">${s.diag.score}</span></div></div>
      <p style="margin:8px 0">${esc(s.diag.summary)}</p>
      ${root ? `<div class="cue"><b>Cue given:</b> ${esc(root.cue)}</div>` : ''}
      ${s.drills.length ? `<p class="small" style="margin:10px 0 0">Drills assigned: ${s.drills.map(id => `<button class="btn sm ghost" type="button" data-open-drill="${id}">${(s.drillsDone || []).includes(id) ? '✓ ' : ''}${esc(drillById(id).name)}</button>`).join(' ')}</p>` : ''}
    </article>`; }).join('')}</div>`;
}
