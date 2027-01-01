// Real pose tracking with MediaPipe Pose Landmarker (Google, Apache-2.0), run entirely in the
// browser: the video never leaves the device. The engine and model ship with the app in
// vendor/mediapipe/ (the Claude viewer only lets a page load its own files), and load the
// first time a clip is analyzed (about 25 MB, then cached by the browser).
import { convertTrack, encodeTrack, locateSwing, TrackError } from './track.js';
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

export async function trackVideo(blob, { onProgress = () => { }, onStatus = () => { } } = {}) {
  const lm = await loadTracker((msg, p) => { onStatus(msg); onProgress(p * 0.25); });
  const { v, dur } = await openVideo(blob);
  // pass 1: a quick look (8 a second) to find the swing; pass 2: about 30 a second around it
  let ts = clock + 1000;
  const sample = async (from, to, step, p0, p1, out) => {
    for (let t = from; t < to - 1e-3; t += step) {
      v.currentTime = t;
      try { await once(v, 'seeked', 3000); } catch { continue; }
      ts = Math.max(ts + 1, Math.round(t * 1000) + (out.base || 0)); clock = ts;
      const r = lm.detectForVideo(v, ts);
      const w = r.worldLandmarks?.[0], n = r.landmarks?.[0];
      const img = out.grab ? await grabFrame(v).catch(() => null) : null;
      out.push(w && n ? { t, img, w: w.map(p => [p.x, p.y, p.z]), n: n.map(p => [p.x, p.y, p.visibility ?? 1]) } : { t, img, miss: true });
      onProgress(p0 + (p1 - p0) * (t - from) / (to - from));
      if (out.length % 10 === 0) await new Promise(r => setTimeout(r)); // keep the page responsive
    }
    return out;
  };
  const aspect = v.videoWidth / v.videoHeight || 9 / 16;
  let raw;
  try {
    onStatus('Finding your swing in the clip…');
    const quick = []; quick.base = ts; await sample(0, dur, Math.max(1 / 8, dur / 80), 0.25, 0.4, quick);
    const win = dur > 3 ? locateSwing(quick, aspect) : null;
    const from = win ? Math.max(0, win.t0 - 0.5) : 0, to = win ? Math.min(dur, win.t1 + 0.5) : dur;
    onStatus('Tracking your body frame by frame…');
    const fine = []; fine.base = ts + 1000; fine.grab = true; // the tracker needs ever-increasing timestamps
    raw = await sample(from, to, Math.max(1 / 30, (to - from) / 180), 0.4, 0.95, fine);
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

export const MediaPipeProvider = {
  id: 'mediapipe', name: 'Real pose tracking (MediaPipe)',
  isAvailable: () => typeof WebAssembly === 'object',
  async analyze({ blob, onProgress, onStatus }) {
    const res = await trackVideo(blob, { onProgress, onStatus });
    const fps = res.frames.length > 1 ? (res.frames.length - 1) / (res.times.at(-1) - res.times[0]) : 30;
    return { frames: res.frames, times: res.times, fps, duration: res.times.at(-1) - res.times[0], ball: res.ball, hasClub: false, tracked: true, synthetic: false,
      view: res.view, mirrored: res.mirrored, turns: res.turns, top: res.top, addr: res.addr, quality: res.quality, track: encodeTrack(res), images: res.images };
  },
};
