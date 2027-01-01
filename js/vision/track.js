// Real pose tracking: turns raw BlazePose landmarks (one entry per sampled video frame) into
// the app's skeleton format, and packs/unpacks it for storage. Pure functions, no DOM.
//
// Raw input per sample: { t: seconds, w: 33 x [x,y,z] world metres (camera-aligned: x right,
// y down), n: 33 x [u,v,vis] normalised image coordinates } or { t, miss: true }.
//
// The golfer's own frame is found from the body itself, so it works whatever the camera
// angle: x = toward the target (from the trail hip/shoulder to the lead one at address),
// y = up, z = toward the ball (the side the hands and head hang over at address). A left-
// handed golfer is mirrored into the right-handed frame the rest of the app expects.

const BP = { head: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lToe: 31, rToe: 32 };
export const TRACK_KEYS = Object.keys(BP);
const SWAP = { lSh: 'rSh', rSh: 'lSh', lEl: 'rEl', rEl: 'lEl', lWr: 'rWr', rWr: 'lWr', lHip: 'rHip', rHip: 'lHip', lKn: 'rKn', rKn: 'lKn', lAn: 'rAn', rAn: 'lAn', lToe: 'rToe', rToe: 'lToe' };
const MAX_FRAMES = 150;

export class TrackError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- 1. pick named points, fill short gaps, light smoothing ----
function pick(raw) {
  return raw.map(s => s.miss ? null : {
    t: s.t,
    w: Object.fromEntries(TRACK_KEYS.map(k => [k, s.w[BP[k]].slice(0, 3)])),
    n: Object.fromEntries(TRACK_KEYS.map(k => [k, s.n[BP[k]].slice(0, 2)])),
    vis: (s.n[11][2] + s.n[12][2] + s.n[23][2] + s.n[24][2] + s.n[15][2] + s.n[16][2]) / 6,
  });
}
function fillGaps(fr, raw, maxGap = 6) {
  for (let i = 0; i < fr.length; i++) {
    if (fr[i]) continue;
    let j = i; while (j < fr.length && !fr[j]) j++;
    const a = fr[i - 1], b = fr[j];
    if (a && b && j - i <= maxGap) {
      for (let k = i; k < j; k++) {
        const u = (k - i + 1) / (j - i + 1), lerp = (p, q) => p.map((v, d) => v + (q[d] - v) * u);
        fr[k] = { t: raw[k].t, vis: Math.min(a.vis, b.vis), filled: true,
          w: Object.fromEntries(TRACK_KEYS.map(key => [key, lerp(a.w[key], b.w[key])])),
          n: Object.fromEntries(TRACK_KEYS.map(key => [key, lerp(a.n[key], b.n[key])])) };
      }
    }
    i = j;
  }
  return fr;
}
function smooth(fr) { // [1,2,1]/4: removes jitter without blurring the fast downswing much
  return fr.map((f, i) => {
    const a = fr[i - 1] || f, b = fr[i + 1] || f;
    const sm = (key, part) => f[part][key].map((v, d) => (a[part][key][d] + 2 * v + b[part][key][d]) / 4);
    return { ...f, w: Object.fromEntries(TRACK_KEYS.map(k => [k, sm(k, 'w')])), n: Object.fromEntries(TRACK_KEYS.map(k => [k, sm(k, 'n')])) };
  });
}

// ---- 2. find the swing inside the clip (address -> finish) ----
// Works on hand height in the picture, so it doesn't depend on playback speed (slow motion
// stretches the pauses): hands low and quiet at address, highest at the top, fastest through
// impact, high and quiet again at the finish.
export function swingWindow(fr, aspect) {
  const n = fr.length;
  const img = (f, k) => [f.n[k][0] * aspect, f.n[k][1]];
  const leg = f => { const h = mid(img(f, 'lHip'), img(f, 'rHip')), a = mid(img(f, 'lAn'), img(f, 'rAn')); return Math.hypot(a[0] - h[0], a[1] - h[1]) || 1; };
  const hands = f => mid(img(f, 'lWr'), img(f, 'rWr'));
  const L = fr.map(leg).sort((a, b) => a - b)[n >> 1];
  const hh = fr.map(f => (mid(img(f, 'lHip'), img(f, 'rHip'))[1] - hands(f)[1]) / L); // + = hands above the hips
  const sp = fr.map((f, i) => { if (!i) return 0; const a = hands(fr[i - 1]), b = hands(f); return Math.hypot(b[0] - a[0], b[1] - a[1]) / L / Math.max(1e-3, f.t - fr[i - 1].t); });
  const spS = sp.map((_, i) => (sp[Math.max(0, i - 1)] + sp[i] + sp[Math.min(n - 1, i + 1)]) / 3);
  // downswing: the hands' fastest drop (only the downswing moves them down quickly; a one-frame
  // tracking glitch doesn't last the three frames averaged here)
  const drop = fr.map((f, i) => i ? (hh[i - 1] - hh[i]) / Math.max(1e-3, f.t - fr[i - 1].t) : 0);
  const dropS = drop.map((_, i) => (drop[Math.max(0, i - 1)] + drop[i] + drop[Math.min(n - 1, i + 1)]) / 3);
  // A downswing is followed by the hands rising again to the finish within a couple of seconds;
  // lowering the club after the finish (or a cut in the video) is not. Take the fastest drop
  // that rises again, or the fastest drop of all if none does.
  const order = [...dropS.keys()].filter(i => i > 0).sort((x, y) => dropS[y] - dropS[x]);
  const rises = i => {
    let before = -Infinity, after = -Infinity;
    for (let j = i; j >= 0 && fr[i].t - fr[j].t <= 3; j--) before = Math.max(before, hh[j]);
    for (let j = i + 1; j < n && fr[j].t - fr[i].t <= 2; j++) after = Math.max(after, hh[j]);
    const low = Math.min(...hh.slice(i, Math.min(n, i + 6)));
    return after - low >= 0.5 * (before - low) && before - low > 0.3;
  };
  let peak = order.slice(0, 40).find(i => dropS[i] > 0 && rises(i)) ?? order[0] ?? 0;
  // the top: highest hands in the few seconds before the downswing (not an earlier swing's finish)
  let top = peak; for (let i = peak; i >= 0 && fr[peak].t - fr[i].t <= 3; i--) if (hh[i] > hh[top]) top = i;
  const lo = Math.min(...hh.slice(0, top + 1)), low = lo + 0.25 * (hh[top] - lo), still = spS[peak] * 0.12;
  let addr = 0; for (let i = top; i >= 0; i--) if (hh[i] <= low) { addr = i; break; }
  while (addr > 0 && spS[addr] >= still * 0.5) addr--; // back through the slow takeaway to stillness
  const start = Math.max(0, addr - Math.max(3, Math.round((top - addr) * 0.35)));
  let fin = n - 1, run = 0;
  for (let i = peak + 1; i < n; i++) { if (hh[i] > hh[top] * 0.5 && spS[i] < still) { if (++run >= 3) { fin = i - 2; break; } } else run = 0; }
  const end = Math.min(n - 1, fin + Math.max(3, Math.round((fin - peak) * 0.3)));
  return { start, end, addr: addr - start, top: top - start, peak, peakSpeed: spS[peak], rise: hh[top] - lo };
}

// ---- 3. whole-body travel ----
// World landmarks are centred on the hips in every frame, so on their own they cannot show the
// hips moving (sway, early extension). Put that travel back from the hip centre's path in the
// picture, scaled to metres by the legs (hip -> ankle, close to upright at address). Movement
// straight toward or away from the lens can't be seen this way; the diagnostics skip those
// checks for that camera view.
function addHipTravel(fr, aspect) {
  const img = (f, k) => [f.n[k][0] * aspect, f.n[k][1]];
  const hip = f => mid(img(f, 'lHip'), img(f, 'rHip')), ank = f => mid(img(f, 'lAn'), img(f, 'rAn'));
  const A = fr.slice(0, Math.min(8, fr.length));
  const ks = A.map(f => { const wl = len(sub(mid(f.w.lAn, f.w.rAn), mid(f.w.lHip, f.w.rHip))); const h = hip(f), a = ank(f); return wl / (Math.hypot(a[0] - h[0], a[1] - h[1]) || 1); }).sort((x, y) => x - y);
  const k = ks[ks.length >> 1], h0 = hip(fr[0]);
  for (const f of fr) {
    const h = hip(f), off = [(h[0] - h0[0]) * k, (h[1] - h0[1]) * k, 0];
    f.w = Object.fromEntries(TRACK_KEYS.map(key => [key, add(f.w[key], off)]));
  }
  return k;
}


// ---- left/right label flips ----
// The tracker sometimes swaps a person's left and right for a frame (more often from behind).
// Undo a swap when the swapped labels continue the previous frame much better.
const PAIRS = [['lSh', 'rSh'], ['lEl', 'rEl'], ['lWr', 'rWr'], ['lHip', 'rHip'], ['lKn', 'rKn'], ['lAn', 'rAn'], ['lToe', 'rToe']];
function fixFlips(fr) {
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  for (let i = 1; i < fr.length; i++) {
    const a = fr[i - 1], b = fr[i];
    for (const grp of [[0, 1], [3, 4, 5, 6]]) { // shoulders+elbows, hips+legs (wrists sit together anyway)
      let keep = 0, swap = 0;
      for (const gi of grp) { const [l, r] = PAIRS[gi]; keep += d2(a.n[l], b.n[l]) + d2(a.n[r], b.n[r]); swap += d2(a.n[l], b.n[r]) + d2(a.n[r], b.n[l]); }
      if (swap < keep * 0.4) for (const gi of grp) { const [l, r] = PAIRS[gi]; [b.n[l], b.n[r]] = [b.n[r], b.n[l]]; [b.w[l], b.w[r]] = [b.w[r], b.w[l]]; }
    }
  }
}

// ---- turn of the shoulders and hips (face-on clips) ----
// One camera can't see depth, and the tracker's depth guess can miss a turn entirely. Face-on,
// the picture shows it directly: a line square to the lens at address looks shorter as it turns,
// width = width at address x cos(turn), and its sign flips past 90°. The swing gives the
// direction: turning away until the top, then back through square and open into the finish.
// The 3D points are rotated to match. (Down-the-line and 45° clips don't get this; the
// diagnostics leave turn checks out for those views.)
function faceOnTurns(frames, addr, top) {
  const n = frames.length, D = Math.PI / 180;
  let low = top; for (let i = top; i < n; i++) if (frames[i].kp.lWr[1] + frames[i].kp.rWr[1] < frames[low].kp.lWr[1] + frames[low].kp.rWr[1]) low = i; // hands lowest: impact
  const out = {};
  for (const [a, b] of [['rSh', 'lSh'], ['rHip', 'lHip']]) {
    const w = frames.map(f => f.kp[b].img[0] - f.kp[a].img[0]);
    const A = w.slice(addr, addr + 8), w0 = A.reduce((s, v) => s + v, 0) / A.length;
    if (Math.abs(w0) < 1e-3) return null;
    const mag = w.map(v => Math.acos(clamp(v / w0, -1, 1)) / D);
    let sq = top; for (let i = top; i <= Math.min(n - 1, low + 3); i++) if (mag[i] < mag[sq]) sq = i; // back to square
    const ang = mag.map((m, i) => i <= sq && i >= addr ? m : i > sq ? -m : m * (i < addr ? 1 : 1));
    frames.forEach((f, i) => {
      const P = f.kp[a], Q = f.kp[b], m = [(P[0] + Q[0]) / 2, (P[2] + Q[2]) / 2], h = Math.hypot(Q[0] - P[0], Q[2] - P[2]) / 2, t = ang[i] * D;
      P[0] = m[0] - h * Math.cos(t); P[2] = m[1] - h * Math.sin(t); Q[0] = m[0] + h * Math.cos(t); Q[2] = m[1] + h * Math.sin(t);
    });
    out[a === 'rSh' ? 'shTop' : 'hipTop'] = Math.round(ang[top]);
  }
  return out;
}

// ---- 4. golfer frame, handedness, camera view ----
function frameFromAddress(fr, i0, labels) {
  const L = labels;
  const A = fr.slice(i0, i0 + Math.max(1, Math.min(8, fr.length - i0)));
  const avg = fn => mul(A.reduce((s, f) => add(s, fn(f)), [0, 0, 0]), 1 / A.length);
  // up: the camera's "up" corrected for pitch (phone tilted up or down), taken from the legs at
  // address, which stand close to vertical (hips over the ankles) whichever way the camera faces
  const legs = avg(f => sub(mid(f.w[L.lHip], f.w[L.rHip]), mid(f.w[L.lAn], f.w[L.rAn])));
  let up = [0, legs[1], legs[2]]; up = mul(up, 1 / (len(up) || 1));
  if (up[1] > -0.8) up = [0, -1, 0]; // implausible (over ~37°): trust the camera instead
  const tRaw = avg(f => add(sub(f.w[L.lHip], f.w[L.rHip]), sub(f.w[L.lSh], f.w[L.rSh])));
  let T = sub(tRaw, mul(up, dot(tRaw, up))); T = mul(T, 1 / (len(T) || 1));
  let F = [up[1] * T[2] - up[2] * T[1], up[2] * T[0] - up[0] * T[2], up[0] * T[1] - up[1] * T[0]];
  const pelvis = avg(f => mid(f.w.lHip, f.w.rHip));
  const front = avg(f => mul(add(add(f.w.lWr, f.w.rWr), mul(f.w.head, 2)), 0.25));
  if (dot(sub(front, pelvis), F) < 0) F = mul(F, -1);
  return { T, U: up, F, origin: pelvis };
}
const toApp = (p, B) => { const d = sub(p, B.origin); return [dot(d, B.T), dot(d, B.U), dot(d, B.F)]; };
const horizAngle = (a, b) => Math.atan2(b[2] - a[2], b[0] - a[0]) * 180 / Math.PI;

function buildFrames(fr, labels, B) {
  const L = labels;
  return fr.map(f => {
    const kp = {};
    for (const k of TRACK_KEYS) { const src = L[k]; const p = toApp(f.w[src], B); p.img = f.n[src].slice(); kp[k] = p; }
    return { t: f.t, kp };
  });
}
export function detectView(fr, i0, aspect, B) {
  // image: shoulder width vs torso height (wide = face-on, overlapped = down-the-line)
  const A = fr.slice(i0, i0 + 8), img = (f, k) => [f.n[k][0] * aspect, f.n[k][1]];
  const ratio = A.reduce((s, f) => { const w = Math.abs(img(f, 'lSh')[0] - img(f, 'rSh')[0]) + Math.abs(img(f, 'lHip')[0] - img(f, 'rHip')[0]); const sh = mid(img(f, 'lSh'), img(f, 'rSh')), hp = mid(img(f, 'lHip'), img(f, 'rHip')); return s + w / 2 / (Math.hypot(sh[0] - hp[0], sh[1] - hp[1]) || 1); }, 0) / A.length;
  // world: angle of the target line to the camera's sideways axis (0 = face-on, 90 = down-the-line)
  const yaw = Math.atan2(Math.abs(B.T[2]), Math.abs(B.T[0])) * 180 / Math.PI;
  const s = 0.6 * clamp((0.75 - ratio) / 0.6, 0, 1) + 0.4 * clamp(yaw / 90, 0, 1);
  const angle = s < 0.33 ? 'fo' : s > 0.67 ? 'dtl' : 'ob';
  const confidence = Math.round(100 * (angle === 'ob' ? 1 - Math.abs(s - 0.5) * 3 : angle === 'fo' ? 1 - s / 0.33 * 0.5 : 0.5 + (s - 0.67) / 0.33 * 0.5)) / 100;
  return { angle, ratio: Math.round(ratio * 100) / 100, yaw: Math.round(yaw), score: Math.round(s * 100) / 100, confidence };
}

// Quick first pass: where in a longer clip is the swing? (seconds, or null if unclear)
export function locateSwing(raw, aspect) {
  try {
    let fr = fillGaps(pick(raw), raw).filter(Boolean);
    if (fr.length < 8) return null;
    fr = smooth(fr);
    const w = swingWindow(fr, aspect);
    return w.rise < 0.6 ? null : { t0: fr[w.start].t, t1: fr[w.end].t };
  } catch { return null; }
}

// Every swing in a clip, in time order: [{ t0, t1, tTop }]. The strongest swing is found first
// (swingWindow), then the stretches before and after it are searched again, so a range clip
// with several swings yields each one. A stretch only counts if the hands rose well above the
// hips (a full swing, not a waggle) and came down at a real swing's speed.
export function findSwings(raw, aspect) {
  let fr;
  try { fr = fillGaps(pick(raw), raw).filter(Boolean); } catch { return []; }
  // split where the golfer was out of sight for a while
  const runs = []; let cur = [];
  fr.forEach((f, i) => { if (i && f.t - fr[i - 1].t > 1) { runs.push(cur); cur = []; } cur.push(f); });
  runs.push(cur);
  const found = [];
  const look = (seg, depth) => {
    if (seg.length < 8 || depth > 12) return;
    let w; try { w = swingWindow(seg, aspect); } catch { return; }
    if (w.rise < 0.6 || w.top <= 0) return;
    found.push({ t0: seg[w.start].t, t1: seg[w.end].t, tTop: seg[w.start + w.top].t, speed: w.peakSpeed });
    look(seg.slice(0, w.start), depth + 1);
    look(seg.slice(w.end + 1), depth + 1);
  };
  runs.forEach(r => { if (r.length >= 8) look(smooth(r), 0); });
  const best = Math.max(0, ...found.map(s => s.speed));
  return found.filter(s => s.speed >= best * 0.3).sort((a, b) => a.t0 - b.t0)
    .filter((s, i, a) => !i || s.t0 >= a[i - 1].t1 - 0.2) // never the same swing twice
    .map(({ t0, t1, tTop }) => ({ t0, t1, tTop }));
}

// ---- main entry ----
export function convertTrack(raw, { aspect = 9 / 16 } = {}) {
  const found = raw.filter(s => !s.miss).length;
  if (found < 12) throw new TrackError('No golfer was found in this clip. Make sure your whole body is in frame and well lit.', 'no_person');
  let fr = fillGaps(pick(raw), raw);
  // keep the longest run of detected frames
  let best = [0, -1], s0 = null;
  fr.forEach((f, i) => { if (f && s0 == null) s0 = i; if ((!f || i === fr.length - 1) && s0 != null) { const e = f ? i : i - 1; if (e - s0 > best[1] - best[0]) best = [s0, e]; s0 = null; } });
  fr = fr.slice(best[0], best[1] + 1);
  if (fr.length < 12) throw new TrackError('The golfer was only visible for a moment. Keep your whole body in frame from address to finish.', 'short');
  fr = smooth(fr);
  const win = swingWindow(fr, aspect);
  if (win.rise < 0.6) throw new TrackError('No swing was found: the hands never rose above the shoulders. Film the full swing from address to finish.', 'no_swing');
  fr = fr.slice(win.start, win.end + 1);
  let { addr, top } = win;
  if (fr.length > MAX_FRAMES) { const step = (fr.length - 1) / (MAX_FRAMES - 1); fr = Array.from({ length: MAX_FRAMES }, (_, i) => fr[Math.round(i * step)]); addr = Math.round(addr / step); top = Math.round(top / step); }
  if (fr.length < 15) throw new TrackError('The swing was too short to measure. Start recording a couple of seconds before you swing.', 'short');

  fixFlips(fr);
  const k = addHipTravel(fr, aspect);
  let labels = Object.fromEntries(TRACK_KEYS.map(key => [key, key]));
  let B = frameFromAddress(fr, addr, labels);
  // right-handed frame: at the top of the backswing the hands are on the trail side. If they
  // are on the side the labels call 'lead', the labels are swapped (a left-handed golfer, or
  // the tracker mixing up left and right): mirror into the right-handed frame.
  const handsTop = mid(fr[top].w.lWr, fr[top].w.rWr), pelTop = mid(fr[top].w.lHip, fr[top].w.rHip);
  const mirrored = dot(sub(handsTop, pelTop), B.T) > 0;
  if (mirrored) { labels = Object.fromEntries(TRACK_KEYS.map(key => [key, SWAP[key] || key])); B = frameFromAddress(fr, addr, labels); }
  const frames = buildFrames(fr, labels, B);
  const view = detectView(fr, addr, aspect, B);
  const turns = view.angle === 'fo' ? faceOnTurns(frames, addr, top) : null;
  // ground at the lowest foot point at address
  const A = frames.slice(addr, addr + 8);
  const ground = Math.min(...A.flatMap(f => [f.kp.lToe[1], f.kp.rToe[1], f.kp.lAn[1] - 0.06, f.kp.rAn[1] - 0.06]));
  for (const f of frames) for (const k of TRACK_KEYS) f.kp[k][1] -= ground;
  frames.forEach(f => derive(f.kp));
  const handsZ = A.reduce((s, f) => s + f.kp.hands[2], 0) / A.length;
  const ball = [0, 0.02, Math.max(0.55, handsZ + 0.4)];
  const quality = Math.round(fr.reduce((s, f) => s + (f.filled ? 0 : f.vis), 0) / fr.length * 100) / 100;
  return { frames, ball, view, mirrored, turns, top, addr, quality, times: frames.map(f => f.t) };
}

// derived joints (also carry an image position for drawing on the video)
export function derive(kp) {
  const m = (a, b) => { const p = mid(a, b); if (a.img && b.img) p.img = [(a.img[0] + b.img[0]) / 2, (a.img[1] + b.img[1]) / 2]; return p; };
  kp.pelvis = m(kp.lHip, kp.rHip); kp.neck = m(kp.lSh, kp.rSh); kp.mid = m(kp.pelvis, kp.neck); kp.hands = m(kp.lWr, kp.rWr);
  return kp;
}

// ---- storage: compact integer arrays (mm and 1/10000 of the frame) ----
export function encodeTrack(res) {
  const w = [], i = [];
  for (const f of res.frames) for (const k of TRACK_KEYS) { const p = f.kp[k]; w.push(Math.round(p[0] * 1000), Math.round(p[1] * 1000), Math.round(p[2] * 1000)); i.push(Math.round(p.img[0] * 1e4), Math.round(p.img[1] * 1e4)); }
  return { v: 1, keys: TRACK_KEYS, t: res.frames.map(f => Math.round(f.t * 1000)), w, i, ball: res.ball.map(v => Math.round(v * 1000) / 1000), top: res.top, addr: res.addr };
}
export function decodeTrack(tr) {
  const K = tr.keys, nk = K.length;
  const frames = tr.t.map((ms, fi) => {
    const kp = {};
    K.forEach((k, j) => { const a = (fi * nk + j) * 3, b = (fi * nk + j) * 2; const p = [tr.w[a] / 1000, tr.w[a + 1] / 1000, tr.w[a + 2] / 1000]; p.img = [tr.i[b] / 1e4, tr.i[b + 1] / 1e4]; kp[k] = p; });
    return { t: ms / 1000, kp: derive(kp) };
  });
  const times = frames.map(f => f.t);
  const fps = frames.length > 1 ? (frames.length - 1) / (times[times.length - 1] - times[0] || 1) : 30;
  return { frames, times, fps, duration: times[times.length - 1] - times[0], ball: tr.ball, hasClub: false, tracked: true, synthetic: false, top: tr.top, addr: tr.addr };
}
