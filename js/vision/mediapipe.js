// Real pose tracking with MediaPipe Pose Landmarker (Google, Apache-2.0), run entirely in the
// browser: the video never leaves the device. The engine and model ship with the app in
// vendor/mediapipe/ (the Claude viewer only lets a page load its own files), and load the
// first time a clip is analyzed (about 25 MB, then cached by the browser).
import { convertTrack, encodeTrack, findSwings, TrackError } from './track.js';
import { grabFrame } from './frames.js';

const BASE = new URL('../../vendor/mediapipe/', import.meta.url).href;
let landmarker = null;

export async function loadTracker(onStatus = () => { }) {
  if (landmarker) return landmarker;
  landmarker = (async () => {
    onStatus('Loading the pose tracker (first time only, about 25 MB)…', 0);
    let mod;
    try { mod = await import(BASE + 'vision_bundle.js'); }
    catch { throw new TrackError("The pose tracker couldn't load in this view.", 'load'); }
    // fetch the model ourselves so the wait shows real progress
    let model;
    try {
      const res = await fetch(BASE + 'pose_landmarker_full.task');
      if (!res.ok) throw new Error(res.status);
      const total = +res.headers.get('content-length') || 9.4e6, reader = res.body.getReader(), parts = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onStatus(`Loading the pose tracker… ${Math.round(got / 1e6)} of ${Math.round(total / 1e6)} MB`, got / total * 0.9); }
      model = new Uint8Array(got); let o = 0; for (const p of parts) { model.set(p, o); o += p.length; }
    } catch { throw new TrackError("The pose tracker's model couldn't be downloaded. Check your connection and try again.", 'load'); }
    onStatus('Starting the pose tracker…', 0.95);
    const fileset = { wasmLoaderPath: BASE + 'vision_wasm_internal.js', wasmBinaryPath: BASE + 'vision_wasm_internal.wasm' };
    const opts = delegate => ({ baseOptions: { modelAssetBuffer: model, delegate }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { return await mod.PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch {
      try { return await mod.PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
      catch { throw new TrackError("The pose tracker couldn't start in this browser.", 'load'); }
    }
  })();
  try { return landmarker = await landmarker; } catch (e) { landmarker = null; throw e; }
}

const once = (el, ev, ms = 4000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });

async function openVideo(blob) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(blob);
  try { await once(v, 'loadeddata', 15000); } catch { throw new TrackError("This video couldn't be opened. Try an MP4 or MOV clip.", 'video'); }
  try { await v.play(); v.pause(); } catch { /* some browsers need this to decode frames; fine if refused */ }
  let dur = v.duration;
  if (!Number.isFinite(dur)) { // recordings from MediaRecorder report Infinity until the end is reached
    v.currentTime = 1e7; try { await once(v, 'seeked', 5000); } catch { } dur = v.duration;
    if (!Number.isFinite(dur)) dur = v.currentTime;
  }
  if (!dur || dur < 0.5) throw new TrackError('This clip is too short. Record from a couple of seconds before your swing to your finish.', 'video');
  return { v, dur };
}

let clock = 0; // MediaPipe's VIDEO mode rejects a timestamp that is not later than the last one it saw, across clips too

function sampler(lm, v, onProgress) {
  let ts = clock + 1000;
  return async (from, to, step, p0, p1, out) => {
    out.base = ts + 1000; // the tracker needs ever-increasing timestamps
    for (let t = from; t < to - 1e-3; t += step) {
      v.currentTime = t;
      try { await once(v, 'seeked', 3000); } catch { continue; }
      ts = Math.max(ts + 1, Math.round(t * 1000) + out.base); clock = ts;
      const r = lm.detectForVideo(v, ts);
      const w = r.worldLandmarks?.[0], n = r.landmarks?.[0];
      const img = out.grab ? await grabFrame(v).catch(() => null) : null;
      out.push(w && n ? { t, img, w: w.map(p => [p.x, p.y, p.z]), n: n.map(p => [p.x, p.y, p.visibility ?? 1]) } : { t, img, miss: true });
      onProgress(p0 + (p1 - p0) * (t - from) / Math.max(1e-3, to - from));
      if (out.length % 10 === 0) await new Promise(r => setTimeout(r)); // keep the page responsive
    }
    return out;
  };
}

// Pass 1: a quick look through the whole clip (about 8 frames a second) for every swing in it.
// Returns { dur, swings: [{ t0, t1, tTop, thumb }] } with a picture of each swing's top.
export async function scanVideo(blob, { onProgress = () => { }, onStatus = () => { } } = {}) {
  const lm = await loadTracker((msg, p) => { onStatus(msg); onProgress(p * 0.3); });
  const { v, dur } = await openVideo(blob);
  try {
    onStatus('Looking for swings in your clip…');
    const aspect = v.videoWidth / v.videoHeight || 9 / 16;
    const quick = await sampler(lm, v, onProgress)(0, dur, Math.max(1 / 8, dur / 400), 0.3, 0.95, []);
    const swings = dur > 3 ? findSwings(quick, aspect) : [];
    for (const s of swings) { v.currentTime = s.tTop; try { await once(v, 'seeked', 3000); s.thumb = await grabFrame(v); } catch { s.thumb = null; } }
    onProgress(1);
    return { dur, swings };
  } finally { URL.revokeObjectURL(v.src); }
}

// Pass 2: about 30 frames a second over one swing (win = { t0, t1 }, or null for the whole clip).
export async function trackWindow(blob, win, { onProgress = () => { }, onStatus = () => { } } = {}) {
  const lm = await loadTracker((msg, p) => { onStatus(msg); onProgress(p * 0.1); });
  const { v, dur } = await openVideo(blob);
  let raw;
  const aspect = v.videoWidth / v.videoHeight || 9 / 16;
  try {
    const from = win ? Math.max(0, win.t0 - 0.5) : 0, to = win ? Math.min(dur, win.t1 + 0.5) : dur;
    onStatus('Tracking your body frame by frame…');
    const fine = []; fine.grab = true;
    raw = await sampler(lm, v, onProgress)(from, to, Math.max(1 / 30, (to - from) / 180), 0.1, 0.95, fine);
  } finally { URL.revokeObjectURL(v.src); }
  onStatus('Measuring your swing…');
  const res = convertTrack(raw, { aspect });
  onProgress(1);
  // the exact pictures the skeleton was measured on, one per analyzed frame
  const byT = new Map(raw.map(e => [e.t, e.img]));
  const blobs = res.times.map(t => byT.get(t));
  const images = blobs.every(Boolean) ? { w: v.videoWidth, h: v.videoHeight, blobs } : null;
  return { ...res, aspect, images };
}

// Whole job in one go: find the swings, track the strongest (kept for callers that don't pick).
export async function trackVideo(blob, { onProgress = () => { }, onStatus = () => { } } = {}) {
  const { swings } = await scanVideo(blob, { onStatus, onProgress: p => onProgress(p * 0.4) });
  return trackWindow(blob, swings[0] || null, { onStatus, onProgress: p => onProgress(0.4 + p * 0.6) });
}

export const MediaPipeProvider = {
  id: 'mediapipe', name: 'Real pose tracking (MediaPipe)',
  isAvailable: () => typeof WebAssembly === 'object',
  scan: ({ blob, onProgress, onStatus }) => scanVideo(blob, { onProgress, onStatus }),
  // win: one swing from scan(); undefined = find and track the swing in one go
  async analyze({ blob, win, onProgress, onStatus }) {
    const res = win === undefined ? await trackVideo(blob, { onProgress, onStatus }) : await trackWindow(blob, win, { onProgress, onStatus });
    const fps = res.frames.length > 1 ? (res.frames.length - 1) / (res.times.at(-1) - res.times[0]) : 30;
    return { frames: res.frames, times: res.times, fps, duration: res.times.at(-1) - res.times[0], ball: res.ball, hasClub: false, tracked: true, synthetic: false,
      view: res.view, mirrored: res.mirrored, turns: res.turns, top: res.top, addr: res.addr, quality: res.quality, track: encodeTrack(res), images: res.images };
  },
};
