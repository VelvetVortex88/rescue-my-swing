// Capture / Analyze view: session setup, record or upload, analyzer stage, diagnostic report.
import { $, $$, esc, toast, openModal, closeModal, ring, sevColor, icon, fmtDate, fmtTime, toLocalInput } from './dom.js';
import { readCaptureDate } from '../vision/meta.js';
import { walkthrough } from '../engine/walkthrough.js';
import { state, save, putVideo, getVideo, putFrames, getFrames, saveSwing, touchSwing, syncState } from '../store.js';
import { extractFrames, frameImages } from '../vision/frames.js';
import { MODES, CLUBS, ANGLES, P_POSITIONS, modeById, clubById, angleById } from '../data/clubs.js';
import { faultById } from '../data/faults.js';
import { drillById } from '../data/drills.js';
import { listProviders, setProvider } from '../vision/provider.js';
import { analyze, scanClip, rebuild, reanalyze } from '../engine/pipeline.js';
import { V, IN } from '../engine/math.js';
import { Stage, LAYERS } from './stage.js';
import { envPill } from './drillui.js';
import { renderCompare } from './compare.js';

const root = () => $('#view-analyze');
let stage = null, current = null; // { record, swing, url }

const MODE_ICON = {
  outdoor: '<svg viewBox="0 0 48 48"><circle cx="38" cy="10" r="5" fill="var(--amber)"/><path d="M4 40h40" stroke="var(--green)" stroke-width="3"/><circle cx="20" cy="12" r="4" fill="currentColor"/><path d="M20 16v12l-5 11M20 28l5 11M20 19l9 9 6 9" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="36" cy="38" r="2" fill="currentColor"/></svg>',
  'indoor-club': '<svg viewBox="0 0 48 48"><path d="M4 8h40M4 40h40" stroke="var(--mute)" stroke-width="3"/><circle cx="20" cy="15" r="4" fill="currentColor"/><path d="M20 19v10l-5 10M20 29l5 10M20 22l7 6 4 4" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M8 25h26" stroke="var(--amber)" stroke-width="3" stroke-linecap="round"/></svg>',
  'indoor-free': '<svg viewBox="0 0 48 48"><path d="M4 8h40M4 40h40" stroke="var(--mute)" stroke-width="3"/><circle cx="24" cy="14" r="4" fill="currentColor"/><path d="M24 18v11l-5 10M24 29l5 10" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M17 20l14 6M31 20l-14 6" stroke="var(--cyan)" stroke-width="3" stroke-linecap="round"/></svg>',
};

export function renderAnalyze() {
  const s = state.settings, M = modeById(s.mode);
  if (s.trackV !== 1) { s.provider = 'mediapipe'; s.autoAngle = true; s.trackV = 1; save(); } // real tracking is the new default
  s.provider = setProvider(s.provider);
  const provs = listProviders(), tracking = s.provider !== 'mock';
  root().innerHTML = `
  <div class="head"><div><h1>Capture and analyze</h1><p class="mute">Pick where you are swinging, then record, upload or run a simulated swing.</p></div>
    <button class="btn" type="button" id="toCompare">${icon.cmp}Sync comparison</button></div>
  <div class="setup">
    <div class="card"><h2>Session mode</h2>
      <div class="modes" role="group" aria-label="Session mode">${MODES.map(m => `<button type="button" class="mode" data-mode="${m.id}" aria-pressed="${m.id === s.mode}">${MODE_ICON[m.id]}<b>${esc(m.name)}</b><span>${esc(m.blurb)}</span></button>`).join('')}</div>
    </div>
    <div class="card opts">
      ${!M.hasClub ? `<div class="optrow"><span>Hands</span><div class="seg" role="group" aria-label="Club-free style"><button type="button" data-free="clasp" aria-pressed="${s.freeStyle === 'clasp'}">Clasped</button><button type="button" data-free="cross" aria-pressed="${s.freeStyle === 'cross'}">Arms crossed</button></div></div>` : ''}
      <div class="optrow"><span>${M.hasClub ? 'Club' : 'Club intent'}</span><select id="clubSel" aria-label="Club">${CLUBS.map(c => `<option value="${c.id}" ${c.id === s.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="optrow"><span>Camera angle</span><div class="seg" role="group" aria-label="Camera angle">${ANGLES.map(a => `<button type="button" data-angle="${a.id}" aria-pressed="${a.id === s.angle}">${esc(a.short)}</button>`).join('')}</div></div>
      <p class="small mute" style="margin:0">${esc(angleById(s.angle).name)} checks: ${esc(angleById(s.angle).checks)}.</p>
      <div class="optrow"><span>Video analysis</span><select id="provSel" aria-label="Video analysis">${provs.filter(p => p.available).map(p => `<option value="${p.id}" ${p.id === s.provider ? 'selected' : ''}>${p.id === 'mock' ? 'Simulated (practice engine)' : esc(p.name)}</option>`).join('')}</select></div>
      <p class="small mute" style="margin:0">${tracking ? 'Clips are measured from your body in the video, on this device. The club itself is not tracked yet, so checks are body-only.' : 'Clips are not measured: the figure and results come from the practice engine.'}</p>
      <p class="small" style="margin:0">Your next swing will be saved as <b>${esc(M.name)} · ${esc(clubById(s.club).name)}${M.hasClub ? '' : ' intent'} · ${tracking && s.autoAngle ? 'camera view detected from the video' : esc(angleById(s.angle).name)}</b>.</p>
      <div class="inputs">
        <button class="btn primary" type="button" id="recBtn">${icon.rec}Record swing</button>
        <label class="btn" for="upload">${icon.up}Upload MP4 / MOV</label><input id="upload" type="file" accept="video/mp4,video/quicktime,video/*" hidden>
        <button class="btn" type="button" id="demoBtn">${icon.demo}Simulated swing</button>
      </div>
      ${tracking ? '<p class="small mute" style="margin:0">Best results: one swing per clip. Filmed several? You can pick one or analyze them all.</p>' : ''}
      ${window.claude?.use ? '' : `<p class="note small" style="margin:0"><b>Your swings stay on this phone</b>, in this browser: nothing is uploaded. To keep them safe, add this page to your Home Screen (in Safari: Share, then Add to Home Screen) and use <b>Back up</b> in the Swing Vault now and then. Backups hold your results, not the videos. Clearing your browser data or private browsing removes them.</p>`}
    </div>
  </div>
  <div id="lab"></div>`;
  bindSetup();
  if (current) mountLab();
  else { const last = state.swings[0]; if (last) openRecord(last, true); else $('#lab').innerHTML = `<div class="empty">${syncState().mode === 'connecting' ? 'Loading your Swing Vault…' : 'No swings yet. Record, upload or run a simulated swing above.'}</div>`; }
}

function bindSetup() {
  const r = root(), s = state.settings;
  r.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { s.mode = b.dataset.mode; save(); keepLab(renderAnalyze); });
  r.querySelectorAll('[data-free]').forEach(b => b.onclick = () => { s.freeStyle = b.dataset.free; save(); keepLab(renderAnalyze); });
  r.querySelectorAll('[data-angle]').forEach(b => b.onclick = () => { s.angle = b.dataset.angle; save(); keepLab(renderAnalyze); });
  $('#clubSel').onchange = e => { s.club = e.target.value; save(); };
  $('#provSel').onchange = e => { s.provider = setProvider(e.target.value); save(); keepLab(renderAnalyze); };
  $('#demoBtn').onclick = () => runDemo();
  $('#upload').onchange = e => { const f = e.target.files[0]; if (f) handleFile(f); e.target.value = ''; };
  $('#recBtn').onclick = () => openRecorder();
  $('#toCompare').onclick = () => { location.hash = '#compare'; };
}
const keepLab = fn => { fn(); };

// ---------- analysis entry points ----------
// ---- progress card shared by every step
function progressCard(title, msg) {
  $('#lab').innerHTML = `<div class="card"><h2>${esc(title)}</h2><p class="mute" id="progMsg">${esc(msg)}</p><div class="progress"><i id="prog"></i></div></div>`;
  return {
    onProgress: p => { const el = $('#prog'); if (el) el.style.width = (Math.min(1, p) * 100) + '%'; },
    onStatus: m => { const el = $('#progMsg'); if (el) el.textContent = m; },
  };
}
function errorCard(e, args) {
  console.error(e);
  $('#lab').innerHTML = `<div class="card"><h2>Couldn't measure this clip</h2><p>${esc(e.code ? e.message : 'Something went wrong while tracking this clip.')}</p>
    <p class="small mute">Tips: whole body in frame with space above your head, camera steady at hand height, good light, and start recording a couple of seconds before you swing.</p>
    <div class="row" style="margin-top:12px"><label class="btn primary" for="upload3">${icon.up}Try another clip</label><input id="upload3" type="file" accept="video/mp4,video/quicktime,video/*" hidden>${args.blob ? '<button class="btn" type="button" id="simInstead">Use the practice engine instead</button>' : ''}</div></div>`;
  $('#upload3').onchange = ev => { const f = ev.target.files[0]; if (f) handleFile(f); };
  const si = $('#simInstead'); if (si) si.onclick = () => runAnalysis({ ...args, simulate: true });
}
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function dropSamples() {
  const had = state.swings.some(x => x.sample);
  if (had) { state.swings = state.swings.filter(x => !x.sample); state.misses = state.misses.filter(m => !m.sample); state.sampleCleared = true; save(); }
  return had;
}
const analyzeOpts = (args, prog) => {
  const s = state.settings, track = !!args.blob && !args.simulate && s.provider !== 'mock';
  return { blob: args.blob, win: args.win, mode: s.mode, club: s.club, angle: track && s.autoAngle ? 'auto' : s.angle, freeStyle: s.freeStyle, seed: args.seed, ...prog };
};

async function runAnalysis(args) {
  const { blob = null, simulate = false, label = '', shotAt = null, shotSrc = null } = args;
  const s = state.settings;
  const lab = $('#lab');
  const track = !!blob && !simulate && s.provider !== 'mock';
  stage?.stop();
  lab.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // a clip may hold several swings: find them first, and let the golfer choose when there are more than one
  if (track && args.win === undefined) {
    const prog = progressCard('Analyzing swing', 'Getting ready to track your body…');
    let scan;
    try { scan = await scanClip({ blob, ...prog }); } catch (e) { return errorCard(e, args); }
    const sw = scan?.swings || [];
    if (sw.length > 1) return showPicker(args, sw);
    args = { ...args, win: sw[0] || null };
  }
  const prog = progressCard('Analyzing swing', track ? 'Tracking your body frame by frame…' : 'Segmenting P1–P8, measuring and tracing root causes…');
  if (simulate) setProvider('mock');
  let out;
  try { out = await analyze(analyzeOpts(args, prog)); }
  catch (e) { return errorCard(e, args); }
  finally { if (simulate) setProvider(s.provider); }
  const { record, swing } = out;
  if (label) record.label = label;
  if (shotAt) { record.shotAt = shotAt + (args.win ? Math.round(args.win.t0 * 1000) : 0); record.shotSrc = shotSrc; }
  if (args.videoId) { record.videoId = args.videoId; record.hasVideo = true; }
  else if (blob) record.hasVideo = await putVideo(record.id, blob);
  if (swing.images) await putFrames(record.id, swing.images);
  current = { record, swing, url: blob ? URL.createObjectURL(blob) : null, frames: swing.images || null };
  mountLab();
  showStage();
  const hadSamples = dropSamples();
  const where = await saveSwing(record);
  const seen = record.trackInfo?.autoAngle ? ` · ${angleById(record.angle).name} view detected` : '';
  toast(where === 'cloud' ? `Saved to your account${hadSamples ? ' (sample swings removed)' : ''} · score ${record.diag.score}${seen}` : where === 'local' ? `Saved on this device · score ${record.diag.score}${seen}` : where === 'full' ? "Not saved: this device is out of space. Delete old swings in the Swing Vault or free up space on your phone." : 'Not saved to your account yet: open Swing Vault to retry');
}

// Several swings in one clip: a picture of each at the top of the backswing, pick one or take them all.
function showPicker(args, swings) {
  const urls = swings.map(w => w.thumb ? URL.createObjectURL(w.thumb) : '');
  $('#lab').innerHTML = `<div class="card"><h2>We found ${swings.length} swings in this clip</h2>
    <p class="mute" style="margin-top:0">Tap one to analyze it, or analyze them all. Each is saved as its own swing. Practice swings count too, so skip any you don't want.</p>
    <div class="picks">${swings.map((w, i) => `<button type="button" class="pick" data-pick="${i}">${urls[i] ? `<img src="${urls[i]}" alt="">` : '<span class="noimg"></span>'}<b>Swing ${i + 1}</b><span class="small mute">at ${clock(w.t0)}</span></button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn primary" type="button" id="pickAll">Analyze all ${swings.length}</button><span class="small mute">Each swing takes about as long as a single-swing clip.</span></div></div>`;
  const free = () => urls.forEach(u => u && URL.revokeObjectURL(u));
  $('#lab .card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $$('[data-pick]').forEach(b => b.onclick = () => { free(); const i = +b.dataset.pick; runAnalysis({ ...args, win: swings[i], label: `${args.label ? args.label + ' · ' : ''}Swing ${i + 1} of ${swings.length}` }); });
  $('#pickAll').onclick = () => { free(); runAll(args, swings); };
}

async function runAll(args, swings) {
  const n = swings.length, done = [], failed = [];
  let videoId = null;
  for (let i = 0; i < n; i++) {
    const prog = progressCard(`Analyzing swing ${i + 1} of ${n}`, 'Tracking your body frame by frame…');
    const base = prog.onProgress; prog.onProgress = p => base((i + p) / n);
    let out;
    try { out = await analyze(analyzeOpts({ ...args, win: swings[i] }, prog)); }
    catch (e) { console.warn('swing', i + 1, e); failed.push(i + 1); continue; }
    const { record, swing } = out;
    record.label = `${args.label ? args.label + ' · ' : ''}Swing ${i + 1} of ${n}`;
    record.date += i; // keeps them in clip order in the Vault
    if (args.shotAt) { record.shotAt = args.shotAt + Math.round(swings[i].t0 * 1000); record.shotSrc = args.shotSrc; }
    // the clip is stored once and shared by its swings
    if (!videoId) { record.hasVideo = await putVideo(record.id, args.blob); if (record.hasVideo) videoId = record.id; }
    else { record.videoId = videoId; record.hasVideo = true; }
    if (swing.images) await putFrames(record.id, swing.images);
    done.push({ record, swing });
  }
  if (!done.length) return errorCard(Object.assign(new Error(`None of the ${n} swings could be measured. Try a clip with your whole body in frame.`), { code: 'none' }), args);
  const hadSamples = dropSamples();
  const where = [];
  for (const d of done) where.push(await saveSwing(d.record));
  const first = done[0];
  current = { record: first.record, swing: first.swing, url: URL.createObjectURL(args.blob), frames: first.swing.images || null };
  mountLab();
  showStage();
  const saved = where.includes('full') ? 'Not all saved: this device is out of space' : where.includes('failed') ? 'Not all saved to your account yet: open Swing Vault to retry' : where.every(w => w === 'cloud') ? `Saved to your account${hadSamples ? ' (sample swings removed)' : ''}` : 'Saved on this device';
  toast(`${done.length} swing${done.length > 1 ? 's' : ''} analyzed · ${saved}${failed.length ? ` · swing ${failed.join(', ')} couldn't be measured` : ''}. Showing swing 1: the rest are in the Swing Vault.`);
}
export function runDemo() { runAnalysis({ seed: undefined }); }
async function handleFile(file) {
  if (!/video|quicktime/.test(file.type) && !/\.(mp4|mov|m4v|webm)$/i.test(file.name)) { toast('Choose an MP4 or MOV video'); return; }
  const shot = await readCaptureDate(file);
  confirmClip(o => runAnalysis({ blob: file, seed: file.name + file.size, ...o }), { shotAt: shot?.at, src: shot?.source, name: file.name });
}

// After every recording or upload: confirm the camera view and session type before analysis,
// because the built-in engine cannot tell them from the video by itself.
const SHOT_SRC = { video: 'Read from the video file.', file: "From the file's date (the video didn't record one): check it.", recorded: 'Recorded just now.' };
function confirmClip(go, info = {}) {
  const s = state.settings, tracking = s.provider !== 'mock';
  const seg = (key, items, cur) => `<div class="seg" role="group">${items.map(i => `<button type="button" data-c${key}="${i.id}" aria-pressed="${i.id === cur}">${esc(i.name)}</button>`).join('')}</div>`;
  const views = tracking ? [{ id: 'auto', name: 'Detect it for me' }, ...ANGLES] : ANGLES;
  const body = openModal(`<h2 id="modalTitle">About this clip</h2>
    <label class="field">Label<input id="cLabel" maxlength="80" autofocus placeholder="e.g. Range, 7-iron, working on takeaway"></label>
    <label class="field" style="margin-top:10px">Filmed<input id="cShot" type="datetime-local" value="${info.shotAt ? toLocalInput(info.shotAt) : ''}"></label>
    <p class="small mute" style="margin:4px 0 0">${info.shotAt ? SHOT_SRC[info.src] || '' : "The video doesn't say when it was filmed. Set it if you know, or leave it blank."}</p>
    <h3 style="margin-top:16px">Which view did you film?</h3>
    <p class="small mute">Face-on: camera in front of you, facing your chest. Down-the-line: camera behind you, looking toward the target.${tracking ? ' The tracker can tell these apart from your body in the video.' : ''}</p>
    ${seg('a', views, tracking && s.autoAngle ? 'auto' : s.angle)}
    <h3 style="margin-top:16px">What kind of swing?</h3>
    ${seg('m', MODES, s.mode)}
    <div class="row" style="margin-top:16px"><button class="btn primary" type="button" id="cGo">Analyze swing</button></div>`, () => { if (!done) { done = true; go({ shotAt: info.shotAt || null, shotSrc: info.src || null }); } });
  let done = false;
  ['a', 'm'].forEach(k => $$(`[data-c${k}]`, body).forEach(b => b.onclick = () => { $$(`[data-c${k}]`, body).forEach(x => x.setAttribute('aria-pressed', x === b)); }));
  $('#cGo', body).onclick = () => {
    const a = $('[data-ca][aria-pressed=true]', body).dataset.ca;
    s.autoAngle = a === 'auto'; if (a !== 'auto') s.angle = a;
    s.mode = $('[data-cm][aria-pressed=true]', body).dataset.cm;
    const v = $('#cShot', body).value, same = info.shotAt && v === toLocalInput(info.shotAt);
    const shot = same ? info.shotAt : v ? new Date(v).getTime() : null;
    const o = { label: $('#cLabel', body).value.trim(), shotAt: shot, shotSrc: shot ? (same ? info.src : 'manual') : null };
    save(); done = true; closeModal(); renderAnalyze(); go(o);
  };
}

export async function openRecord(record, quiet) {
  const swing = rebuild(record);
  let url = null;
  let blob = null, frames = null;
  if (record.hasVideo) { blob = await getVideo(record.videoId || record.id); if (blob) url = URL.createObjectURL(blob); }
  if (record.track && blob) frames = await getFrames(record.id);
  current = { record, swing, url, frames };
  if (root().querySelector('#lab')) mountLab();
  // tracked before frame pictures were kept: make them now, then swap them in
  if (record.track && blob && !frames) lineUpFrames(record, swing, blob);
}
const lining = new Set();
async function lineUpFrames(record, swing, blob) {
  if (lining.has(record.id)) return; lining.add(record.id);
  const pill = () => $('#syncPill');
  try {
    $('#stagebox .hud')?.insertAdjacentHTML('beforeend', '<span class="pill a" id="syncPill">Lining up video and skeleton…</span>');
    const fr = await extractFrames(blob, swing.times, p => { const el = pill(); if (el) el.textContent = `Lining up video and skeleton… ${Math.round(p * 100)}%`; });
    await putFrames(record.id, fr);
    if (current?.record === record) { current.frames = fr; stage?.setPics(frameImages(fr)); }
  } catch (e) { console.warn('frame pictures', e); }
  finally { pill()?.remove(); lining.delete(record.id); }
}
export const getCurrent = () => current;

// ---------- recorder ----------
function openRecorder() {
  const s = state.settings, M = modeById(s.mode), indoor = M.env === 'indoor';
  const body = openModal(`<h2 id="modalTitle">Record a swing</h2>
    <p class="small mute">${indoor ? 'Indoor setup: camera about 8 ft (2.5 m) away, lens at hand height, whole body inside the silhouette with room above your head.' : 'Range setup: camera 12–14 ft (4 m) away at hand height. Down-the-line: on your hand line, pointing parallel to the target line.'}</p>
    <div class="cam" id="camBox"><video id="camVid" playsinline muted autoplay></video>${alignSVG(indoor, s.angle)}</div>
    <div class="row" style="margin-top:12px"><label class="chk"><input type="checkbox" id="cdOn" checked> 3-second countdown</label><label class="chk"><input type="checkbox" id="autoOn"> Auto swing detection</label></div>
    <div class="row"><button class="btn primary" type="button" id="goRec" disabled>${icon.rec}Start</button><button class="btn" type="button" id="stopRec" disabled>Stop</button><span class="small mute" id="recMsg">Starting camera…</span></div>`, () => stopCam());
  let stream = null, recorder = null, chunks = [], motionRaf = 0, recStart = Date.now();
  const msg = t => { const m = $('#recMsg', body); if (m) m.textContent = t; };
  function stopCam() { cancelAnimationFrame(motionRaf); try { recorder?.state === 'recording' && recorder.stop(); } catch { } stream?.getTracks().forEach(t => t.stop()); }
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', frameRate: { ideal: 120 } }, audio: false });
      $('#camVid', body).srcObject = stream; $('#goRec', body).disabled = false; msg('Line yourself up with the silhouette.');
    } catch {
      $('#camBox', body).outerHTML = `<div class="note">The camera isn't available here: this viewer blocks it, or permission was denied. Record with your phone's camera app (slow-motion works well) and upload the clip, or open this app in its own browser tab.</div><label class="btn" for="upload2" style="margin-top:10px">${icon.up}Upload a clip instead</label><input id="upload2" type="file" accept="video/mp4,video/quicktime,video/*" hidden>`;
      $('#upload2', body).onchange = e => { const f = e.target.files[0]; if (f) { closeModal(); handleFile(f); } };
      msg('');
    }
  })();
  const startRecording = () => {
    chunks = [];
    try { recorder = new MediaRecorder(stream); } catch { msg('Recording is not supported in this browser.'); return; }
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    recorder.onstop = () => { const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' }); stopCam(); closeModal(); const seed = 'rec' + Date.now(); confirmClip(o => runAnalysis({ blob, seed, ...o }), { shotAt: recStart, src: 'recorded' }); };
    recorder.start(); recStart = Date.now(); $('#stopRec', body).disabled = false;
    $('#camBox', body).insertAdjacentHTML('beforeend', '<span class="rec" id="recDot">● REC</span>');
    msg('Recording… swing when ready.');
    setTimeout(() => recorder?.state === 'recording' && recorder.stop(), 8000);
  };
  const autoDetect = () => {
    // frame differencing on a tiny canvas: start on a motion spike, stop after 1.2 s of quiet
    const v = $('#camVid', body), c = document.createElement('canvas'); c.width = 48; c.height = 64; const x = c.getContext('2d', { willReadFrequently: true });
    let prev = null, started = false, quietSince = 0;
    msg('Waiting for your swing… hold still at address.');
    const tick = now => {
      x.drawImage(v, 0, 0, 48, 64); const d = x.getImageData(0, 0, 48, 64).data; let diff = 0;
      if (prev) for (let i = 0; i < d.length; i += 16) diff += Math.abs(d[i] - prev[i]);
      prev = d.slice(); const m = diff / (d.length / 16);
      if (!started && m > 14) { started = true; startRecording(); }
      if (started) { if (m < 4) { quietSince ||= now; if (now - quietSince > 1200) { recorder?.state === 'recording' && recorder.stop(); return; } } else quietSince = 0; }
      motionRaf = requestAnimationFrame(tick);
    };
    motionRaf = requestAnimationFrame(tick);
  };
  $('#goRec', body).onclick = () => {
    $('#goRec', body).disabled = true;
    const go = () => $('#autoOn', body).checked ? autoDetect() : startRecording();
    if (!$('#cdOn', body).checked) return go();
    let n = 3; const box = $('#camBox', body); box.insertAdjacentHTML('beforeend', '<div class="count" id="cd">3</div>');
    const iv = setInterval(() => { n--; if (n === 0) { clearInterval(iv); $('#cd', body)?.remove(); go(); } else $('#cd', body).textContent = n; }, 1000);
  };
  $('#stopRec', body).onclick = () => recorder?.state === 'recording' && recorder.stop();
}

function alignSVG(indoor, angle) {
  // silhouette + thirds grid + hand-height line; indoor framing is tighter (shorter focal distance)
  const top = indoor ? 12 : 20, h = indoor ? 80 : 64, cx = angle === 'dtl' ? 42 : 50;
  return `<svg viewBox="0 0 100 133" preserveAspectRatio="none" aria-hidden="true"><g stroke="#fff6" stroke-width=".3"><path d="M33.3 0v133M66.6 0v133M0 44.3h100M0 88.6h100"/></g>
  <path d="M0 ${top + h * 0.55}h100" stroke="#ffb21e" stroke-width=".5" stroke-dasharray="2 2"/><text x="2" y="${top + h * 0.55 - 1.5}" fill="#ffb21e" font-size="3.4" font-family="Barlow">lens at hand height</text>
  <g fill="none" stroke="#2ef28a" stroke-width=".7" opacity=".9"><circle cx="${cx}" cy="${top + h * 0.07}" r="${h * 0.06}"/><path d="M${cx} ${top + h * 0.14}l${angle === 'dtl' ? 6 : 0} ${h * 0.3}l-6 ${h * 0.53}M${cx + (angle === 'dtl' ? 6 : 0)} ${top + h * 0.44}l${angle === 'dtl' ? 2 : 8} ${h * 0.53}M${cx} ${top + h * 0.18}l${angle === 'dtl' ? 12 : -4} ${h * 0.28}M${cx} ${top + h * 0.18}l${angle === 'dtl' ? 10 : 4} ${h * 0.28}"/></g>
  <path d="M0 ${top + h + 1}h100" stroke="#fff8" stroke-width=".4"/><text x="98" y="${top + h + 5}" fill="#fff" font-size="3.4" text-anchor="end" font-family="Barlow">feet on this line · ${indoor ? '≈ 2.5 m away' : '≈ 4 m away'}</text></svg>`;
}

// ---------- lab: stage + controls + report ----------
function mountLab() {
  const lab = $('#lab'); if (!lab || !current) return;
  stage?.destroy();
  const { record: r, swing } = current, M = modeById(r.mode), P = r.phases;
  lab.innerHTML = `<div class="lab">
   <div>
    <div class="card" style="padding:12px">
      <div class="stagebox" id="stagebox"><div class="hud"><span class="pill">${esc(M.short)}</span><span class="pill">${esc(clubById(r.club).name)}${M.hasClub ? '' : ' intent'}</span><span class="pill">${esc(angleById(r.angle).short)}</span>${r.sample ? '<span class="pill r">Sample swing</span>' : r.track ? '<span class="pill g">Tracked from video</span>' : r.synthetic ? '<span class="pill a">Simulated pose</span>' : ''}</div></div>
      <div class="playbar">
        <button class="btn sm" type="button" id="fPrev" aria-label="Previous frame">${icon.prev}</button>
        <button class="btn sm primary" type="button" id="playBtn" aria-label="Play">${icon.play}</button>
        <button class="btn sm" type="button" id="fNext" aria-label="Next frame">${icon.next}</button>
        <div class="scrubwrap"><input type="range" id="scrub" min="0" max="${swing.frames.length - 1}" value="${P.P1}" aria-label="Frame scrubber">
          <div class="ticks" aria-hidden="true">${P_POSITIONS.map(p => `<i style="left:${(P[p.id] / (swing.frames.length - 1) * 100).toFixed(2)}%"></i>`).join('')}</div></div>
      </div>
      <div class="pstrip" id="pmarks" role="group" aria-label="Swing positions">${P_POSITIONS.map(p => `<button type="button" class="pmark" data-p="${p.id}" title="${esc(p.name)}"><b>${p.id}</b><span>${esc(p.name.replace('Mid-backswing', 'Mid-back'))}</span></button>`).join('')}</div>
      <div class="transport">
        <div class="seg" role="group" aria-label="Playback speed">${[0.25, 0.5, 1].map(v => `<button type="button" data-rate="${v}" aria-pressed="${v === 0.5}">${v}x</button>`).join('')}</div>
        ${current.url ? `<div class="seg" role="group" aria-label="Show"><button type="button" data-vid="1" aria-pressed="${state.settings.showVideo !== false}">Video<span class="wide"> + skeleton</span></button><button type="button" data-vid="0" aria-pressed="${state.settings.showVideo === false}">Skeleton<span class="wide"> only</span></button></div>` : ''}
        <span class="num small mute" id="fInfo"></span>
      </div>
      <details class="labtools" id="labtools"><summary>Overlays and drawing tools</summary>
      <div class="toolbar" role="toolbar" aria-label="Overlay layers">${LAYERS.filter(l => l.id !== 'plane' || swing.hasClub).map(l => `<button type="button" class="tool" data-layer="${l.id}" aria-pressed="false">${esc(l.name)}</button>`).join('')}</div>
      <div class="toolbar" role="toolbar" aria-label="Telestrator">
        ${current.url && !r.track ? '<button type="button" class="tool" data-tool="align" aria-pressed="false" title="Drag the overlay onto your body">Align</button>' : ''}
        <button type="button" class="tool" data-tool="line" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M4 20L20 4"/></svg>Line</button>
        <button type="button" class="tool" data-tool="angle" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M20 20H4L16 6"/></svg>Angle</button>
        <button type="button" class="tool" data-tool="circle" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>Circle</button>
        <button type="button" class="tool" data-tool="cone" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M4 20L20 6M4 20l16-4"/></svg>Plane cone</button>
        <span class="sep"></span>
        ${['#ffb21e', '#2ef28a', '#ff3d5e', '#3cc9ff', '#ffffff'].map((c, i) => `<button type="button" class="tool sw" data-color="${c}" aria-label="Colour ${i + 1}" aria-pressed="${i === 0}" style="background:${c}"></button>`).join('')}
        <span class="sep"></span>
        <button type="button" class="tool" id="undo">Undo</button><button type="button" class="tool" id="clr">Clear</button>
      </div>
      ${current.url && !r.track ? `<label class="field" style="margin-bottom:6px">Overlay size<input type="range" id="ovScale" min="0.5" max="1.8" step="0.01" value="${r.overlay?.s || 1}"></label>` : ''}
      <div class="jog" id="jog" aria-label="Jog wheel: drag left or right">◀ drag to jog frame by frame ▶</div>
      </details>
    </div>
    <div class="card ckpt" id="ckpt"></div>
   </div>
   <div id="report"></div>
  </div>`;
  stage = new Stage($('#stagebox'), { showVideo: state.settings.showVideo !== false });
  if (matchMedia('(min-width: 901px)').matches) $('#labtools').open = true;
  stage.setSwing(swing, r, current.url, frameImages(current.frames));
  stage.setRate(0.5);
  const layersPressed = () => $$('[data-layer]', lab).forEach(b => b.setAttribute('aria-pressed', stage.layers.has(b.dataset.layer)));
  layersPressed();
  $$('[data-layer]', lab).forEach(b => b.onclick = () => { const id = b.dataset.layer; stage.layers.has(id) ? stage.layers.delete(id) : stage.layers.add(id); layersPressed(); stage.draw(); });
  $$('[data-tool]', lab).forEach(b => b.onclick = () => { const t = stage.tool === b.dataset.tool ? null : b.dataset.tool; stage.setTool(t); $$('[data-tool]', lab).forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === t)); });
  $$('[data-color]', lab).forEach(b => b.onclick = () => { stage.color = b.dataset.color; $$('[data-color]', lab).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#undo').onclick = () => stage.undo(); $('#clr').onclick = () => stage.clearShapes();
  stage.on('draw', shapes => { r.drawings = shapes.map(s => ({ ...s, pts: s.pts.map(p => p.map(v => +v.toFixed(4))) })); touchSwing(r); });
  stage.on('align', o => { r.overlay = { ...o }; touchSwing(r); });
  const sc = $('#ovScale'); if (sc) sc.oninput = () => { stage.overlay.s = +sc.value; r.overlay = { ...stage.overlay }; stage.draw(); touchSwing(r); };
  const scrub = $('#scrub');
  scrub.oninput = () => { stage.stop(); stage.setFrame(+scrub.value); };
  $$('[data-p]', lab).forEach(b => b.onclick = () => { stage.stop(); stage.setFrame(P[b.dataset.p]); });
  $('#fPrev').onclick = () => { stage.stop(); stage.setFrame(stage.frame - 1); };
  $('#fNext').onclick = () => { stage.stop(); stage.setFrame(stage.frame + 1); };
  $('#playBtn').onclick = () => stage.toggle();
  $$('[data-vid]', lab).forEach(b => b.onclick = () => { const on = b.dataset.vid === '1'; state.settings.showVideo = on; save(); stage.setShowVideo(on); $$('[data-vid]', lab).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  // tap the picture to play or pause (unless a drawing tool is in use)
  $('#stagebox').addEventListener('click', () => { if (!stage.tool) stage.toggle(); });
  $$('[data-rate]', lab).forEach(b => b.onclick = () => { stage.setRate(+b.dataset.rate); $$('[data-rate]', lab).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  // jog wheel: 1 frame per 8 px of drag
  const jog = $('#jog'); let jx = null, jf = 0;
  jog.onpointerdown = e => { jog.setPointerCapture(e.pointerId); jx = e.clientX; jf = stage.frame; stage.stop(); };
  jog.onpointermove = e => { if (jx == null) return; stage.setFrame(jf + Math.round((e.clientX - jx) / 8)); };
  jog.onpointerup = () => { jx = null; };
  lab.querySelector('.stagebox').tabIndex = 0;
  lab.querySelector('.stagebox').onkeydown = e => { if (e.key === 'ArrowLeft') { stage.setFrame(stage.frame - 1); e.preventDefault(); } if (e.key === 'ArrowRight') { stage.setFrame(stage.frame + 1); e.preventDefault(); } if (e.key === ' ') { stage.toggle(); e.preventDefault(); } };
  stage.on('play', on => { const b = $('#playBtn'); if (b) { b.innerHTML = on ? icon.pause : icon.play; b.setAttribute('aria-label', on ? 'Pause' : 'Play'); } });
  stage.on('frame', f => { scrub.value = f; frameInfo(f); });
  frameInfo(stage.frame);
  renderReport();
}

// bring the video and its controls into view together
function showStage() { const c = $('#stagebox')?.closest('.card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

function currentP(f) { const P = current.record.phases; let best = 'P1'; for (const p of P_POSITIONS) if (P[p.id] <= f) best = p.id; return best; }

function frameInfo(f) {
  const { record: r, swing } = current; const n = swing.frames.length;
  $('#fInfo').textContent = `Frame ${f + 1}/${n} · ${(swing.frames[f].t).toFixed(2)} s`;
  const pid = currentP(f);
  $$('#pmarks .pmark').forEach(b => b.setAttribute('aria-current', b.dataset.p === pid && Math.abs(r.phases[pid] - f) < 3));
  const pp = P_POSITIONS.find(p => p.id === pid);
  const k = swing.frames[f].kp, k1 = swing.frames[r.phases.P1].kp;
  const rot = (a, b) => Math.atan2(b[2] - a[2], b[0] - a[0]) * 180 / Math.PI;
  const sh = rot(k.rSh, k.lSh) - rot(k1.rSh, k1.lSh), hp = rot(k.rHip, k.lHip) - rot(k1.rHip, k1.lHip);
  const spine = Math.atan2(k.neck[2] - k.pelvis[2], k.neck[1] - k.pelvis[1]) * 180 / Math.PI;
  const wt = Math.max(0, Math.min(100, (k.pelvis[0] - k.rAn[0]) / (k.lAn[0] - k.rAn[0]) * 100));
  const atP = r.diag.faults.filter(x => faultById(x.id).pos === pid);
  const noTurn = !!r.track && r.angle !== 'fo';
  $('#ckpt').innerHTML = `<h3><span>${pid}</span> ${esc(pp.name)} <span class="mute small" style="color:var(--mute)">· look for ${esc(pp.look.toLowerCase())}</span></h3>
   <p class="small mute" style="margin:0">${r.track ? 'Positions found from your hands and body in the video.' : current.record.phases.mode === 'club' ? 'Positions found from the club head and hands.' : current.record.phases.mode === 'hands' ? 'No shaft in frame: positions found from hand and arm landmarks.' : 'Arms crossed: positions found from shoulder rotation.'}</p>
   <div class="readout">
    ${r.track && r.angle === 'fo' ? '<div><b>–</b><span>Spine tilt: film down-the-line</span></div>' : `<div><b>${spine.toFixed(0)}°</b><span>Spine tilt</span></div>`}
    ${noTurn ? '<div><b>–</b><span>Turn: film face-on</span></div>' : `<div><b>${sh.toFixed(0)}°</b><span>Shoulder turn</span></div>
    <div><b>${hp.toFixed(0)}°</b><span>Hip turn</span></div>
    <div><b>${(sh - hp).toFixed(0)}°</b><span>X-Factor</span></div>`}
    <div><b>${(V.dist(k.head, k1.head) * IN).toFixed(1)}″</b><span>Head moved</span></div>
    <div><b>${wt.toFixed(0)}%</b><span>Weight on lead</span></div>
   </div>
   ${atP.length ? `<p class="small" style="margin:10px 0 0">At ${pid}: ${atP.map(x => `<b style="color:${sevColor(x.sev)}">${esc(faultById(x.id).name)}</b>`).join(', ')}</p>` : ''}`;
}

function renderReport() {
  const r = current.record, d = r.diag, M = modeById(r.mode);
  const root = d.root ? faultById(d.root) : null;
  const fmtVal = (f, v) => `${v}${/Turn|turn|Seq|Dir|Steep|plane|lag|Elbow|leadArm|Pivot|posture/i.test(f.metric) ? '°' : f.metric === 'balance' ? '%' : ' in'}`;
  $('#report').innerHTML = `<div class="card">
    <div class="score">${ring(d.score)}<div><h2 style="margin:0">${r.label ? esc(r.label) : 'Swing efficiency'}</h2><p class="small mute" style="margin:2px 0 0">${esc(M.name)} · ${esc(angleById(r.angle).name)}</p>
      <p class="small mute" style="margin:2px 0 0">${r.shotAt ? `Filmed ${fmtDate(r.shotAt)}, ${fmtTime(r.shotAt)} · ` : ''}${r.sample ? 'Sample' : 'Uploaded'} ${fmtDate(r.date)}, ${fmtTime(r.date)}</p></div></div>
    ${r.sample ? '<p class="note" style="margin-top:12px"><b>This is a sample swing</b>, included so you can explore the app. It is not one you recorded. Sample swings disappear as soon as you save your first own swing.</p>' : ''}
    <p style="margin-top:12px">${esc(d.summary)}</p>
    ${d.chain.length > 1 ? `<div class="chain" aria-label="Cause and effect chain">${d.chain.map(id => `<span class="pill">${esc(faultById(id).name)} · ${faultById(id).pos}</span>`).join('<i>→</i>')}</div>` : ''}
    ${r.track ? trackNote(r) : ''}
    ${r.synthetic && !r.sample ? `<p class="note"><b>Simulated analysis.</b> This version does not yet read your body positions from the video: the figure, score and faults come from the built-in practice engine${r.hasVideo ? ', and your clip plays behind it for reference. Use Align to lay the figure over your body when drawing lines' : ''}. Measured results need a pose-tracking provider.</p>` : ''}
    ${!d.faults.length ? '<div class="empty">No faults over threshold. Try another camera angle to check the rest of the swing.</div>' : ''}
    ${d.faults.map(x => { const f = faultById(x.id); return `<details class="fault ${x.role === 'root' ? 'root' : ''}" ${x.role === 'root' ? 'open' : ''}>
      <summary><div><b>${esc(f.name)}</b> <span class="pill ${x.role === 'root' ? 'r' : x.role === 'secondary' ? 'a' : ''}">${x.role === 'root' ? 'Root cause' : x.role === 'secondary' ? 'Secondary' : 'Compensation'}</span><div class="sev"><i style="width:${x.sev * 10}%;background:${sevColor(x.sev)}"></i></div></div>
      <div style="text-align:right"><span class="num" style="font:700 24px 'Barlow Condensed'">${x.sev}</span><span class="mute small">/10</span><br><button class="btn sm" type="button" data-jump="${f.pos}">${f.pos}</button></div></summary>
      <p class="small mute" style="margin:8px 0 4px">${esc(f.cat)} · measured ${esc(fmtVal(f, x.value))}</p>
      <p><b>Cause and effect.</b> ${esc(f.chain)}</p><p><b>Ball flight.</b> ${esc(f.flight)}</p>
      <div class="cue"><b>Feel cue for your next rep:</b> ${esc(f.cue)}</div>
    </details>`; }).join('')}
  </div>
  ${walkCard(r)}
  <div class="card" style="margin-top:16px"><h2>Assigned drills</h2>
    ${r.drills.length ? r.drills.map(id => { const dr = drillById(id); return `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><div><b>${esc(dr.name)}</b><br><span class="small mute">${esc(dr.reps)}</span></div><div class="row">${envPill(dr.env)}<label class="chk"><input type="checkbox" data-done="${id}" ${(r.drillsDone || []).includes(id) ? 'checked' : ''}> Done</label><button class="btn sm" type="button" data-open-drill="${id}">Open</button></div></div>`; }).join('') : '<p class="mute">Nothing assigned: keep it up.</p>'}
    <label class="field" style="margin-top:12px">Notes<textarea id="notes" placeholder="How did it feel? Ball flight, room, anything to remember.">${esc(r.notes)}</textarea></label>
    ${r.sample ? '' : `<details style="margin-top:12px"><summary class="btn sm">Edit label, filmed date, mode, club or angle</summary>
      <div class="grid" style="gap:10px;margin-top:10px">
        <label class="field">Label<input id="edLabel" maxlength="80" value="${esc(r.label || '')}" placeholder="e.g. Range, 7-iron, working on takeaway"></label>
        <label class="field">Filmed<input id="edShot" type="datetime-local" value="${r.shotAt ? toLocalInput(r.shotAt) : ''}"></label>
        <label class="field">Session mode<select id="edMode">${MODES.map(m => `<option value="${m.id}" ${m.id === r.mode ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <label class="field">Hands (club-free)<select id="edFree"><option value="clasp" ${r.freeStyle !== 'cross' ? 'selected' : ''}>Clasped</option><option value="cross" ${r.freeStyle === 'cross' ? 'selected' : ''}>Arms crossed</option></select></label>
        <label class="field">Club or club intent<select id="edClub">${CLUBS.map(c => `<option value="${c.id}" ${c.id === r.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field">Camera angle<select id="edAngle">${ANGLES.map(a => `<option value="${a.id}" ${a.id === r.angle ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <button class="btn" type="button" id="edGo">Save changes</button>
      </div></details>`}
    <div class="row" style="margin-top:12px">${root ? `<button class="btn primary" type="button" id="mkPlan">Build plan for ${esc(root.name.toLowerCase())}</button>` : ''}<button class="btn" type="button" id="cmpThis">${icon.cmp}Compare</button><label class="btn" for="upload">${icon.up}Upload another clip</label></div>
  </div>`;
  $$('[data-walk]').forEach(b => b.onclick = e => { e.preventDefault(); stage.stop(); stage.setFrame(+b.dataset.walk); showStage(); });
  $$('[data-jump]').forEach(b => b.onclick = e => { e.preventDefault(); stage.stop(); stage.setFrame(r.phases[b.dataset.jump]); showStage(); });
  $$('[data-done]').forEach(c => c.onchange = () => { r.drillsDone = r.drillsDone || []; const id = c.dataset.done; if (c.checked) r.drillsDone.push(id); else r.drillsDone = r.drillsDone.filter(x => x !== id); touchSwing(r); });
  let nt; $('#notes').oninput = e => { clearTimeout(nt); nt = setTimeout(() => { r.notes = e.target.value; touchSwing(r); }, 500); };
  const mk = $('#mkPlan'); if (mk) mk.onclick = () => { state.planFault = d.root; state.planEnv = M.env === 'indoor' ? 'indoor' : 'all'; save(); location.hash = '#plan'; };
  $('#cmpThis').onclick = () => { location.hash = '#compare'; };
  const ed = $('#edGo'); if (ed) ed.onclick = async () => {
    r.label = $('#edLabel').value.trim();
    const sv = $('#edShot').value;
    if (sv !== (r.shotAt ? toLocalInput(r.shotAt) : '')) { r.shotAt = sv ? new Date(sv).getTime() : null; r.shotSrc = sv ? 'manual' : null; }
    const next = { mode: $('#edMode').value, club: $('#edClub').value, angle: $('#edAngle').value, freeStyle: $('#edFree').value };
    const changed = next.mode !== r.mode || next.club !== r.club || next.angle !== r.angle || next.freeStyle !== (r.freeStyle || 'clasp');
    if (changed) {
      if (r.trackInfo && next.angle !== r.angle) r.trackInfo.autoAngle = false; // the golfer set it
      reanalyze(r, next);
    }
    touchSwing(r, true); await openRecord(r); toast(changed ? 'Details updated and swing re-analyzed' : 'Details saved');
  };
}

const WALK = { good: ['g', 'Good'], watch: ['a', 'Watch'], work: ['r', 'Work on it'], info: ['', 'Not measured'] };
function walkCard(r) {
  let steps;
  try { steps = walkthrough(r, current.swing); } catch (e) { console.error(e); return ''; }
  if (!steps.length) return '';
  const name = id => P_POSITIONS.find(p => p.id === id).name;
  return `<div class="card walk" style="margin-top:16px"><h2>Swing walkthrough</h2>
    <p class="small mute" style="margin-top:0">Every position from address to finish: what should happen, what we measured, and how it compares.${r.synthetic ? ' Simulated swing: these come from the practice engine.' : ''}</p>
    ${steps.map(st => `<details class="wstep" ${st.status === 'work' ? 'open' : ''}>
      <summary><span class="wp">${st.id}</span><span class="wn"><b>${esc(name(st.id))}</b><span class="small mute">${esc(st.summary)}</span></span><span class="pill ${WALK[st.status][0]}">${WALK[st.status][1]}</span></summary>
      <p class="small" style="margin:8px 0">${esc(st.does)}</p>
      ${st.items.length ? `<table class="wt"><thead><tr><th>Check</th><th>Yours</th><th>Aim for</th><th></th></tr></thead><tbody>${st.items.map(i => `<tr><td>${esc(i.label)}</td><td class="n">${esc(i.value)}</td><td class="mute">${esc(i.good)}</td><td>${i.status === 'info' ? '' : `<span class="dot ${WALK[i.status][0]}" title="${WALK[i.status][1]}" aria-label="${WALK[i.status][1]}"></span>`}</td></tr>`).join('')}</tbody></table>` : ''}
      ${st.faults.length ? `<p class="small" style="margin:8px 0 0">Fault found here: ${st.faults.map(x => `<b style="color:${sevColor(x.sev)}">${esc(faultById(x.id).name)} ${x.sev}/10</b>`).join(', ')}. See its card above for the cause, ball flight and feel cue.</p>` : ''}
      ${st.hidden ? `<p class="small mute" style="margin:8px 0 0">Not visible from this camera view: ${esc(st.hidden.what.join(', '))}${st.hidden.film ? ` (film ${esc(st.hidden.film)} to check)` : ''}.</p>` : ''}
      <button class="btn sm" type="button" data-walk="${st.frame}" style="margin-top:8px">Show ${st.id} on the video</button>
    </details>`).join('')}</div>`;
}

function trackNote(r) {
  const ti = r.trackInfo || {}, v = ti.view, M = modeById(r.mode), sk = r.diag.skipped || [];
  const view = sk.filter(x => x.why === 'view'), film = view[0]?.film;
  const viewLine = ti.autoAngle && v ? `Camera view detected: <b>${esc(angleById(r.angle).name)}</b>${v.confidence < 0.5 ? ' (not certain: correct it below if it is wrong)' : ''}.`
    : v && v.angle !== r.angle && v.confidence >= 0.5 ? `You tagged this ${esc(angleById(r.angle).name)}, but it looks like <b>${esc(angleById(v.angle).name)}</b>. Correct it below if so.` : '';
  return `<p class="note" style="border-color:var(--green)"><b>Measured from your video.</b> The skeleton follows your body frame by frame. ${viewLine}
    ${view.length ? `<br>Not judged from this angle: ${view.map(x => esc(faultById(x.id).name.toLowerCase())).join(', ')}${film ? ` (film ${esc(angleById(film).name.toLowerCase())} to check)` : ''}.` : ''}
    ${M.hasClub ? '<br>The club is not tracked yet, so club checks (plane, lag, shaft lean) are skipped.' : ''}
    ${ti.quality != null && ti.quality < 0.6 ? '<br><b>Tracking was patchy</b> (body partly hidden or blurred): treat these numbers as rough.' : ''}</p>`;
}

export function showCompare() {
  stage?.stop();
  renderCompare(root(), current?.record);
}
export function leaveAnalyze() { stage?.stop(); }
