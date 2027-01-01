// Phase segmentation (P1-P8) and biomechanical metrics from 3D pose frames.
// Works with any provider that returns world landmarks in the shared skeleton format
// (see vision/provider.js). Adapts to the landmarks present: club head, hands, or
// (arms crossed) shoulder rotation only.
import { V, IN, R2D, clamp } from './math.js';

const horizAngle = (a, b) => Math.atan2(b[2] - a[2], b[0] - a[0]) * R2D; // line a->b in the ground plane
const unwrap = arr => { const out = [arr[0]]; for (let i = 1; i < arr.length; i++) { let d = arr[i] - arr[i - 1]; while (d > 180) d -= 360; while (d < -180) d += 360; out.push(out[i - 1] + d); } return out; };

export function rotationSeries(frames, a = 'rSh', b = 'lSh') { return unwrap(frames.map(f => horizAngle(f.kp[a], f.kp[b]))); }

// opts.p1 / opts.p4: address and the top of the backswing when the caller already knows them
// (real tracking finds both from hand height, which is more dependable than a camera's view of
// the turn and steadier than frame-to-frame speed).
export function detectPhases(frames, opts = {}) {
  const has = k => frames[0].kp[k] != null;
  const rot = rotationSeries(frames);
  const n = frames.length;
  const track = has('club') ? 'club' : 'hands';
  const handsMove = Math.max(...frames.map(f => f.kp.hands[1])) - Math.min(...frames.map(f => f.kp.hands[1]));
  const useRot = !has('club') && handsMove < 0.35; // arms crossed: hands ride with the chest
  const pt = i => frames[i].kp[track];
  const speed = frames.map((f, i) => i === 0 ? 0 : useRot ? Math.abs(rot[i] - rot[i - 1]) : V.dist(pt(i), pt(i - 1)));
  const maxSp = Math.max(...speed);
  // P4: peak shoulder rotation in the first 75% of the clip
  let p4 = 0; for (let i = 0; i < n * 0.75; i++) if (rot[i] > rot[p4]) p4 = i;
  if (opts.p4 != null) p4 = opts.p4;
  let p1 = Math.max(0, p4 - 3); while (p1 > 0 && speed[p1] < maxSp * 0.04) p1--;
  while (p1 > 0 && speed[p1] >= maxSp * 0.02) p1--;
  if (opts.p1 != null) p1 = opts.p1;
  const top = rot[p4] - rot[p1];
  const first = (from, to, fn) => { for (let i = from; i <= to; i++) if (fn(i)) return i; return to; };
  let p2, p3, p5, p6, p7;
  if (useRot) {
    p2 = first(p1, p4, i => rot[i] - rot[p1] >= top * 0.45);
    p3 = first(p2, p4, i => rot[i] - rot[p1] >= top * 0.78);
    p5 = first(p4, n - 1, i => rot[i] - rot[p1] <= top * 0.8);
    p6 = first(p5, n - 1, i => rot[i] - rot[p1] <= top * 0.4);
    p7 = first(p6, n - 1, i => rot[i] - rot[p1] <= -15);
  } else {
    const hy = i => frames[i].kp.hands[1], hipY = i => frames[i].kp.pelvis[1];
    p2 = first(p1, p4, i => hy(i) >= hipY(i) - 0.02);
    // P3: lead arm closest to horizontal before the top
    p3 = p2; let best = 1e9;
    for (let i = p2; i <= p4; i++) { const d = V.sub(frames[i].kp.hands, frames[i].kp.lSh); const s = Math.abs(d[1]) / V.len(d); if (s < best) { best = s; p3 = i; } }
    p5 = first(p4, n - 1, i => hy(i) <= hy(p3));
    p6 = first(p5, n - 1, i => hy(i) <= hipY(i) - 0.02);
    // P7: lowest club head (or hands) after the top
    p7 = p6; for (let i = p6; i < Math.min(n, p6 + 30); i++) if (pt(i)[1] < pt(p7)[1]) p7 = i;
  }
  let p8 = first(p7 + 5, n - 1, i => speed[i] < maxSp * 0.05);
  return { P1: p1, P2: p2, P3: p3, P4: p4, P5: p5, P6: p6, P7: p7, P8: p8, R: Math.round(p7 + (p8 - p7) * 0.18), mode: useRot ? 'rotation' : has('club') ? 'club' : 'hands' };
}

const fwdAngle = (a, b) => Math.atan2(b[2] - a[2], b[1] - a[1]) * R2D;   // lean toward ball
const sideAngle = (a, b) => Math.atan2(-(b[0] - a[0]), b[1] - a[1]) * R2D; // + = away from target
const bend = (s, e, w) => 180 - V.angle(V.sub(s, e), V.sub(w, e));
const yzAngle = v => Math.atan2(Math.abs(v[1]), Math.abs(v[2])) * R2D;

export function computeMetrics(frames, ph, ball) {
  const k = p => frames[ph[p]].kp;
  const P1 = k('P1'), P4 = k('P4'), P5 = k('P5'), P7 = k('P7'), P8 = k('P8');
  const rotSh = rotationSeries(frames), rotHip = rotationSeries(frames, 'rHip', 'lHip');
  const sh = p => rotSh[ph[p]] - rotSh[ph.P1], hip = p => rotHip[ph[p]] - rotHip[ph.P1];
  const m = {};
  const spine = kp => fwdAngle(kp.pelvis, kp.neck);
  m.spineP1 = spine(P1); m.spineP7 = spine(P7);
  m.spineLoss = Math.abs(m.spineP7 - m.spineP1);
  m.postureCurve = fwdAngle(P1.mid, P1.neck) - fwdAngle(P1.pelvis, P1.mid);
  const shMid = kp => V.lerp(kp.lSh, kp.rSh, 0.5);
  m.reach = (P1.hands[2] - shMid(P1)[2]) * IN - 1.5;
  m.sway = (P1.pelvis[0] - P4.pelvis[0]) * IN;
  m.reversePivot = sideAngle(P1.pelvis, P1.neck) - sideAngle(P4.pelvis, P4.neck) + 6;
  m.shoulderTurn = sh('P4'); m.hipTurn = hip('P4'); m.xFactor = m.shoulderTurn - m.hipTurn;
  m.transSeq = (sh('P4') - sh('P5')) - (hip('P4') - hip('P5'));
  m.earlyExt = (P7.pelvis[2] - P1.pelvis[2]) * IN;
  m.elbowGap = (V.dist(P4.lEl, P4.rEl) - V.dist(P1.lEl, P1.rEl)) * IN;
  m.leadArm = bend(P4.lSh, P4.lEl, P4.lWr);
  const w = kp => clamp((kp.pelvis[0] - kp.rAn[0]) / (kp.lAn[0] - kp.rAn[0]), 0, 1);
  m.balance = clamp(w(P8) * 100 + (P8.rAn[1] - P1.rAn[1]) * 60, 0, 100);
  m.headMove = V.dist(P1.head, P4.head) * IN;
  m.chestOpenP7 = -sh('P7'); m.hipOpenP7 = -hip('P7');
  if (P1.club) {
    const P2 = k('P2'), P3 = k('P3'), P6 = k('P6'), R = k('R');
    m.takeawayPath = (P2.hands[2] - P2.club[2]) * IN;
    const butt = V.sub(P3.hands, P3.club), toBall = V.sub(ball, P3.hands);
    m.planeP3 = Math.atan2(-toBall[1], toBall[2]) * R2D - Math.atan2(-butt[1], butt[2]) * R2D;
    const c4 = V.sub(P4.club, P4.hands);
    m.p4Dir = Math.atan2(c4[2], c4[0]) * R2D;
    m.p5Steep = yzAngle(V.sub(P5.club, P5.hands)) - yzAngle(V.sub(P1.club, P1.hands));
    m.lag = V.angle(V.sub(P6.hands, P6.lSh), V.sub(P6.club, P6.hands));
    m.lagLoss = 70 - m.lag;
    m.shaftLean = (P7.club[0] - P7.hands[0]) * IN - 5;
    m.leadElbowP8 = bend(R.lSh, R.lEl, R.lWr);
  }
  for (const key in m) m[key] = Math.round(m[key] * 10) / 10;
  return m;
}

// Labels and units for display
export const METRIC_INFO = {
  spineLoss: { name: 'Spine angle change P1→P7', unit: '°', good: 'low' },
  sway: { name: 'Hip sway at P4', unit: 'in', good: 'low' },
  xFactor: { name: 'Shoulder-to-hip separation', unit: '°', good: 'high' },
  balance: { name: 'Finish balance', unit: '%', good: 'high' },
  shoulderTurn: { name: 'Shoulder turn at P4', unit: '°', good: 'high' },
  hipTurn: { name: 'Hip turn at P4', unit: '°', good: 'mid' },
  earlyExt: { name: 'Hip depth loss at P7', unit: 'in', good: 'low' },
  headMove: { name: 'Head movement P1→P4', unit: 'in', good: 'low' },
  elbowGap: { name: 'Trail elbow separation', unit: 'in', good: 'low' },
  transSeq: { name: 'Upper-body-first index', unit: '°', good: 'low' },
};
