// Simulated vision provider. Generates a biomechanically plausible 3D swing for a
// right-handed golfer from a "swing profile" (fault severities 0..1), so the whole
// pipeline (phase detection, metrics, diagnostics, overlays) runs without a model.
// World frame: x = toward target, y = up, z = toward the ball line. Metres.
import { V, rng, spline, ik, clamp } from '../engine/math.js';
import { FAULTS } from '../data/faults.js';
import { clubById } from '../data/clubs.js';

const KEYS = ['P1a', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'R', 'P8', 'END'];
const TIMES = [0, 0.3, 0.6, 0.85, 1.1, 1.25, 1.33, 1.39, 1.46, 1.9, 2.2];

// Ideal 7-iron keyframes. h = hands, c = club head offset direction from hands.
const BASE = {
  P1: { px: 0, py: 0.92, pz: 0, hip: 0, sh: 0, fwd: 38, side: 5, curve: 4, h: [0.04, 0.8, 0.40], c: null, lp: 0, tp: 0, trailHeel: 0 },
  P2: { px: -0.015, py: 0.92, pz: 0, hip: 14, sh: 42, fwd: 37, side: 6, curve: 4, h: [-0.40, 0.9, 0.36], c: [-0.97, 0.12, 0.02] },
  P3: { px: -0.025, py: 0.92, pz: -0.01, hip: 30, sh: 72, fwd: 36, side: 8, curve: 4, h: [-0.52, 1.25, 0.18], c: [-0.33, 0.8, -0.45] },
  P4: { px: -0.03, py: 0.93, pz: -0.01, hip: 44, sh: 102, fwd: 36, side: 10, curve: 4, h: [-0.32, 1.58, 0.02], c: [0.97, -0.18, 0] },
  P5: { px: 0.03, py: 0.9, pz: -0.01, hip: 28, sh: 86, fwd: 36, side: 11, curve: 4, h: [-0.46, 1.22, 0.14], c: [-0.2, 0.55, -0.32] },
  P6: { px: 0.08, py: 0.89, pz: 0, hip: 2, sh: 42, fwd: 37, side: 12, curve: 4, h: [-0.27, 0.92, 0.34], c: [-0.88, 0.42, -0.05] },
  P7: { px: 0.11, py: 0.9, pz: 0, hip: -38, sh: -18, fwd: 36, side: 13, curve: 4, h: [0.13, 0.79, 0.40], c: 'ball' },
  R:  { px: 0.14, py: 0.92, pz: 0, hip: -55, sh: -48, fwd: 33, side: 13, curve: 4, h: [0.5, 0.85, 0.28], c: [0.85, 0.25, 0.2] },
  P8: { px: 0.17, py: 0.98, pz: -0.02, hip: -88, sh: -112, fwd: 8, side: 16, curve: 2, h: [0.2, 1.5, -0.15], c: [-0.55, 0.15, -0.6], trailHeel: 0.09 },
};
BASE.P1a = { ...BASE.P1 }; BASE.END = { ...BASE.P8 };

const clone = k => JSON.parse(JSON.stringify(k));

// Apply fault severities to the keyframes. Each tweak mirrors how the fault shows up on video.
function applyFaults(K, f, hasClub) {
  const s = id => f[id] || 0;
  for (const k of KEYS) { K[k].curve += -24 * s('sPosture') + 22 * s('cPosture'); if (s('sPosture')) K[k].py += 0.02 * s('sPosture'); }
  for (const k of ['P1a', 'P1']) { K[k].h[2] += 0.17 * s('reach'); K[k].h[1] += 0.05 * s('reach'); K[k].fwd += 4 * s('reach'); }
  K.P2.h[2] += 0.1 * s('reach');
  // sway
  [['P2', 0.03], ['P3', 0.07], ['P4', 0.13], ['P5', 0.07]].forEach(([k, m]) => { K[k].px -= m * s('sway'); });
  // reverse pivot: spine leans toward target at top, weight hangs back at finish
  K.P3.side -= 9 * s('reversePivot'); K.P4.side -= 20 * s('reversePivot'); K.P4.px += 0.03 * s('reversePivot');
  K.P5.side -= 8 * s('reversePivot');
  ['P7', 'R', 'P8', 'END'].forEach(k => { K[k].px -= 0.09 * s('reversePivot'); K[k].side += 8 * s('reversePivot'); });
  // restricted shoulder turn / hip turn
  K.P3.sh -= 25 * s('restrictedTurn'); K.P4.sh -= 42 * s('restrictedTurn'); K.P4.h[1] += 0.1 * s('restrictedTurn'); K.P4.h[0] += 0.12 * s('restrictedTurn');
  K.P3.hip -= 14 * s('hipTurnLow'); K.P4.hip -= 34 * s('hipTurnLow'); K.P4.sh -= 10 * s('hipTurnLow');
  // upper body first in transition
  K.P5.sh -= 26 * s('otTorso'); K.P5.hip += 14 * s('otTorso'); K.P5.h[2] += 0.12 * s('otTorso'); K.P6.sh -= 16 * s('otTorso'); K.P6.h[2] += 0.08 * s('otTorso');
  // early extension
  K.P6.pz += 0.06 * s('earlyExt'); K.P7.pz += 0.12 * s('earlyExt'); K.R.pz += 0.13 * s('earlyExt');
  K.P6.fwd -= 7 * s('earlyExt'); K.P7.fwd -= 15 * s('earlyExt'); K.R.fwd -= 16 * s('earlyExt');
  K.P7.h[2] -= 0.03 * s('earlyExt');
  // balance
  ['P8', 'END'].forEach(k => { K[k].px -= 0.2 * s('balanceLoss'); K[k].trailHeel *= 1 - s('balanceLoss'); K[k].sh += 30 * s('balanceLoss'); });
  // arms
  K.P4.tp = s('elbowFly'); K.P3.tp = 0.5 * s('elbowFly'); K.P5.tp = 0.4 * s('elbowFly');
  const coll = s('leadArmCollapse'); if (coll) { K.P4.collapse = coll; K.P3.collapse = coll * 0.4; }
  if (hasClub) {
    K.P2.c[2] -= 0.42 * s('insideTakeaway'); K.P2.h[2] -= 0.05 * s('insideTakeaway');
    K.P3.c[1] -= 0.35 * s('flatPlane'); K.P3.c[2] -= 0.4 * s('flatPlane');
    K.P4.c[2] += 0.55 * s('acrossLine') - 0.6 * s('laidOff');
    K.P5.c[2] += 0.42 * s('ott'); K.P5.c[1] += 0.12 * s('ott'); K.P5.h[2] += 0.06 * s('ott');
    K.P6.c = V.lerp(K.P6.c, [-0.45, -0.55, 0.4], 0.75 * s('casting'));
    K.P5.c = V.lerp(K.P5.c, [-0.55, 0.2, -0.1], 0.5 * s('casting'));
    K.P7.h[0] -= 0.15 * s('scooping'); K.P7.h[1] += 0.03 * s('scooping');
    K.R.lw = s('chickenWing'); K.P7.scoop = s('scooping');
  }
  // keep the transition unwinding from the top, whatever the faults did
  K.P5.sh = Math.min(K.P5.sh, K.P4.sh - 10); K.P5.hip = Math.min(K.P5.hip, K.P4.hip - 2);
  K.P3.sh = Math.min(K.P3.sh, K.P4.sh - 12); K.P3.hip = Math.min(K.P3.hip, K.P4.hip - 4);
}

export function profileFromSeed(seed, opts = {}) {
  const r = rng(seed);
  const hasClub = opts.hasClub !== false;
  const faults = {};
  const bias = opts.bias || {};
  const shrink = opts.improvement ?? 0; // 0 = raw, 1 = fixed
  for (const f of FAULTS) {
    if (f.club && !hasClub) continue;
    if (f.id === 'cPosture' && faults.sPosture) continue;
    if (f.id === 'laidOff' && faults.acrossLine) continue;
    let sv = bias[f.id] != null ? bias[f.id] : (r() < 0.13 ? 0.25 + r() * 0.75 : r() * 0.12);
    if (hasClub && ['earlyExt', 'otTorso', 'elbowFly', 'sPosture'].includes(f.id)) sv += 0.12 * (opts.clubTension ?? 1);
    faults[f.id] = clamp(sv * (1 - shrink) + (r() - 0.5) * 0.08, 0, 1);
  }
  return { seed: String(seed), faults, tempo: 0.92 + r() * 0.2, height: 1.68 + r() * 0.22 };
}

// Build a sampled 3D swing. Returns frames [{t, kp:{name:[x,y,z]}}].
export function synthesize(profile, { mode = 'outdoor', club = 'iron7', freeStyle = 'clasp', fps = 60 } = {}) {
  const hasClub = mode !== 'indoor-free';
  const C = clubById(club);
  const K = {}; for (const k of KEYS) K[k] = clone(BASE[k]);
  // club-specific setup: driver = more tilt away, ball forward, wider/taller
  for (const k of KEYS) { K[k].side += C.tilt - 5; }
  K.P1.h[0] -= C.ballFwd * 0.25; K.P1a.h[0] = K.P1.h[0];
  if (club === 'driver') ['P1a', 'P1'].forEach(k => { K[k].fwd -= 4; K[k].h[2] += 0.03; });
  applyFaults(K, profile.faults, hasClub);
  const scale = profile.height / 1.78;
  const T = TIMES.map(t => t / profile.tempo);
  const ball = [C.ballFwd, 0.02, 0.41 + C.shaft * 0.43];
  const dur = T[T.length - 1];
  const keyed = name => KEYS.map((k, i) => ({ t: T[i], v: K[k][name] || 0 }));
  const keyedV = (name, idx) => KEYS.map((k, i) => ({ t: T[i], v: K[k][name][idx] }));
  const scalars = ['px', 'py', 'pz', 'hip', 'sh', 'fwd', 'side', 'curve', 'trailHeel'];
  const tracks = {}; scalars.forEach(n => tracks[n] = keyed(n));
  ['tp', 'collapse', 'lw'].forEach(n => tracks[n] = KEYS.map((k, i) => ({ t: T[i], v: K[k][n] || 0 })));
  const hTr = [0, 1, 2].map(i => keyedV('h', i));
  // club head offsets: resolve 'ball' and P1 to point at the ball
  const cvec = KEYS.map(k => {
    const c = K[k].c;
    if (c === null) return V.norm(V.sub(ball, K[k].h));
    if (c === 'ball') return V.norm(V.add(V.norm(V.sub(ball, K[k].h)), [0.45 * (K[k].scoop || 0), 0.1 * (K[k].scoop || 0), 0]));
    return V.norm(c);
  });
  const cTr = [0, 1, 2].map(i => KEYS.map((k, j) => ({ t: T[j], v: cvec[j][i] })));
  const frames = [];
  const n = Math.round(dur * fps);
  for (let f = 0; f <= n; f++) {
    const t = f / fps;
    const p = {}; for (const s of scalars) p[s] = spline(tracks[s], t);
    const tp = spline(tracks.tp, t), col = spline(tracks.collapse, t), lw = spline(tracks.lw, t);
    const pelvis = [p.px, p.py, p.pz];
    // spine as two segments (lower / upper) to express S and C posture
    const fl = (p.fwd - p.curve / 2) * Math.PI / 180, fu = (p.fwd + p.curve / 2) * Math.PI / 180, sd = p.side * Math.PI / 180;
    const dirL = V.norm([-Math.sin(sd), Math.cos(fl), Math.sin(fl)]);
    const dirU = V.norm([-Math.sin(sd), Math.cos(fu), Math.sin(fu)]);
    const mid = V.add(pelvis, V.mul(dirL, 0.27));
    const neck = V.add(mid, V.mul(dirU, 0.29));
    const up = V.norm(V.sub(neck, pelvis));
    const shLine = (() => { let l = V.rotY([1, 0, 0], p.sh); l = V.sub(l, V.mul(up, V.dot(l, up))); return V.norm(l); })();
    const hipLine = V.rotY([1, 0, 0], p.hip);
    const lSh = V.add(neck, V.mul(shLine, 0.19)), rSh = V.add(neck, V.mul(shLine, -0.19));
    const lHip = V.add(pelvis, V.mul(hipLine, 0.13)), rHip = V.add(pelvis, V.mul(hipLine, -0.13));
    const head = V.add(neck, V.add(V.mul(up, 0.13), [0, 0, 0.06]));
    // feet planted; trail heel lifts in the finish
    const lAn = [0.2, 0.07, 0.03], rAn = [-0.2, 0.07 + p.trailHeel, 0.03 - p.trailHeel * 0.4];
    const lToe = [0.25, 0.02, 0.18], rToe = [-0.2, 0.02, 0.2];
    const kneeOut = (hip, an, lead) => {
      const m = V.lerp(hip, an, 0.5);
      return V.add(m, [lead ? 0.02 : 0.02 + Math.max(0, -p.hip - 30) / 900, 0, 0.09 - (lead ? Math.max(0, -p.hip) / 1500 : 0)]);
    };
    const lKn = kneeOut(lHip, lAn, true), rKn = kneeOut(rHip, rAn, false);
    // hands follow the body's lateral/depth movement
    let hands = [spline(hTr[0], t) + p.px * 0.6, spline(hTr[1], t) + (p.py - 0.92) * 0.5, spline(hTr[2], t) + p.pz * 0.8];
    if (col) hands = V.lerp(hands, rSh, 0.38 * col);
    const cdir = V.norm([spline(cTr[0], t), spline(cTr[1], t), spline(cTr[2], t)]);
    const A = 0.3;
    const kp = { head, neck, mid, pelvis, lSh, rSh, lHip, rHip, lKn, rKn, lAn, rAn, lToe, rToe };
    if (!hasClub && freeStyle === 'cross') {
      // arms crossed over chest: wrists on the opposite shoulders
      const fwd = V.norm(V.cross(shLine, up));
      kp.lWr = V.add(rSh, V.mul(fwd, 0.1)); kp.rWr = V.add(lSh, V.mul(fwd, 0.12));
      kp.lEl = V.add(V.lerp(lSh, rSh, 0.25), V.add(V.mul(fwd, 0.22), V.mul(up, -0.12)));
      kp.rEl = V.add(V.lerp(rSh, lSh, 0.25), V.add(V.mul(fwd, 0.2), V.mul(up, -0.16)));
      kp.hands = V.lerp(kp.lWr, kp.rWr, 0.5);
    } else {
      const gripDir = cdir; // clasped hands mirror the grip of the intended club
      kp.lWr = V.sub(hands, V.mul(gripDir, 0.03)); kp.rWr = V.add(hands, V.mul(gripDir, 0.05));
      const leadPole = V.norm(V.add([0, -0.6, 0], V.mul(shLine, 0.6 + lw * 0.2))).map((v, i) => v + (i === 1 ? lw * 1.6 : 0));
      const trailPole = V.norm(V.lerp([0, -1, -0.15], [-0.2, 0.55, -1], tp));
      kp.lEl = ik(lSh, kp.lWr, A, A, lw ? [0.3, 1, -0.5] : leadPole);
      if (lw) kp.lEl = V.lerp(kp.lEl, V.add(V.lerp(lSh, kp.lWr, 0.5), [0.02, 0.1 * lw, -0.12 * lw]), 0.8);
      kp.rEl = ik(rSh, kp.rWr, A, A, trailPole);
      kp.hands = hands;
      if (hasClub) kp.club = V.add(hands, V.mul(cdir, C.shaft));
    }
    for (const k in kp) kp[k] = V.mul(kp[k], scale);
    frames.push({ t, kp });
  }
  return { frames, fps, duration: dur, ball: V.mul(ball, scale), hasClub, scale };
}

// Provider object conforming to vision/provider.js
export const MockProvider = {
  id: 'mock', name: 'Simulated vision (built-in)', realtime: false,
  isAvailable: () => true,
  async analyze({ seed, mode, club, freeStyle, profile, onProgress }) {
    const prof = profile || profileFromSeed(seed, { hasClub: mode !== 'indoor-free' });
    for (let i = 1; i <= 4; i++) { onProgress?.(i / 4); await new Promise(r => setTimeout(r, 90)); }
    return { ...synthesize(prof, { mode, club, freeStyle }), profile: prof, world: true, synthetic: true };
  },
};
