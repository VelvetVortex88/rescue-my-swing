// Swing walkthrough: a description of every position, P1 to P8, not just the root fault.
// For each position: what should happen, what was measured there, and a verdict per check
// (good / watch / work on it). Checks linked to a fault use that fault's own thresholds;
// the rest use common coaching ranges. Tracked clips only report what their camera view
// can see (see UNSEEN in diagnostics.js).
import { V, IN, R2D, clamp } from './math.js';
import { rotationSeries } from './analysis.js';
import { severity, UNSEEN } from './diagnostics.js';
import { faultById } from '../data/faults.js';
import { clubById, modeById, angleById } from '../data/clubs.js';

const DOES = {
  P1: 'Set up: hips hinged back, spine tilted toward the ball, soft knees, arms hanging under the shoulders.',
  P2: 'Takeaway: hands, arms and chest move away together until the hands reach hip height; head stays put.',
  P3: 'Mid-backswing: lead arm parallel to the ground, shoulders well into their turn, trail hip turning in place.',
  P4: 'Top: a full shoulder turn over a smaller hip turn, lead arm fairly straight, elbows a constant width apart.',
  P5: 'Transition: the lower body starts down first while the chest stays turned away.',
  P6: 'Delivery: hips opening, trail elbow tucked in front of the hip, hands back at hip height.',
  P7: 'Impact: hips clearly open, chest a little open, hips still back where they started, spine angle held.',
  P8: 'Finish: weight on the lead foot, chest facing the target, balanced enough to hold the pose.',
};

const fwdAngle = (a, b) => Math.atan2(b[2] - a[2], b[1] - a[1]) * R2D;
const bend = (s, e, w) => 180 - V.angle(V.sub(s, e), V.sub(w, e));
const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);

// which directions this record can see: x = toward target, z = toward the ball
function sight(rec) {
  const t = !!rec.track, a = rec.angle;
  return { x: !t || a !== 'dtl', z: !t || a !== 'fo', turn: !t || a === 'fo', armEarly: !t || a === 'fo', film: t ? UNSEEN[a]?.film : null };
}

export function walkthrough(rec, swing) {
  const F = swing.frames, P = rec.phases, see = sight(rec), club = clubById(rec.club), M = modeById(rec.mode);
  const k = p => F[P[p]].kp, K1 = k('P1');
  const rotSh = rotationSeries(F), rotHip = rotationSeries(F, 'rHip', 'lHip');
  const sh = p => rotSh[P[p]] - rotSh[P.P1], hip = p => rotHip[P[p]] - rotHip[P.P1];
  const spine = kp => fwdAngle(kp.pelvis, kp.neck);
  const head = kp => { const d = V.sub(kp.head, K1.head); return Math.hypot(see.x ? d[0] : 0, d[1], see.z ? d[2] : 0) * IN; };
  const sway = kp => (K1.pelvis[0] - kp.pelvis[0]) * IN;            // + = away from the target
  const depth = kp => (kp.pelvis[2] - K1.pelvis[2]) * IN;           // + = toward the ball
  const gap = kp => (V.dist(kp.lEl, kp.rEl) - V.dist(K1.lEl, K1.rEl)) * IN;
  const lead = kp => clamp((kp.pelvis[0] - kp.rAn[0]) / (kp.lAn[0] - kp.rAn[0]), 0, 1) * 100;
  const knee = kp => (bend(kp.lHip, kp.lKn, kp.lAn) + bend(kp.rHip, kp.rKn, kp.rAn)) / 2;
  const range = (v, lo, hi, slack) => v >= lo && v <= hi ? 'good' : v >= lo - slack && v <= hi + slack ? 'watch' : 'work';
  const under = (v, good, watch) => v <= good ? 'good' : v <= watch ? 'watch' : 'work';
  const fault = (id, v) => { const s = severity(faultById(id), v, club); return s === 0 ? 'good' : s < 4 ? 'watch' : 'work'; };

  // each check: [label, needs, value fn, text fn, status fn, what good looks like]
  const C = {
    spine: ['Spine tilt', 'z', kp => spine(kp), v => `${r0(v)}° toward the ball`, v => range(v, 28, 45, 8), '28–45° at address'],
    knee: ['Knee flex', 'z', kp => knee(kp), v => `${r0(v)}°`, v => range(v, 12, 35, 8), 'about 15–30°'],
    reach: ['Hands vs shoulders', 'z', () => rec.metrics.reach, v => v > 0 ? `${r1(v)} in reaching out` : 'hanging under the shoulders', v => fault('reach', v), 'arms hang straight down'],
    turnSh: ['Shoulder turn', 'turn', (kp, p) => sh(p), v => `${r0(v)}°`, null, ''],
    turnHip: ['Hip turn', 'turn', (kp, p) => hip(p), v => `${r0(v)}°`, null, ''],
    xf: ['X-factor', 'turn', (kp, p) => sh(p) - hip(p), v => `${r0(v)}°`, v => v >= 30 ? 'good' : v >= 20 ? 'watch' : 'work', '30° or more of shoulders over hips'],
    arm: ['Lead arm bend', '', kp => bend(kp.lSh, kp.lEl, kp.lWr), v => `${r0(v)}°`, null, ''],
    armE: ['Lead arm bend', 'armEarly', kp => bend(kp.lSh, kp.lEl, kp.lWr), v => `${r0(v)}°`, null, ''],
    head: ['Head movement', '', kp => head(kp), v => `${r1(v)} in from address`, v => under(v, 2, 4), 'under 2 in'],
    sway: ['Hip sway', 'x', kp => sway(kp), v => v >= 0 ? `${r1(Math.abs(v))} in away from the target` : `${r1(Math.abs(v))} in toward the target`, null, ''],
    gap: ['Elbow spacing', '', kp => gap(kp), v => v > 0 ? `${r1(v)} in wider than address` : `${r1(-v)} in narrower than address`, null, ''],
    depth: ['Hip depth', 'z', kp => depth(kp), v => v > 0 ? `hips ${r1(v)} in closer to the ball` : `hips ${r1(-v)} in further back`, null, ''],
    spineChg: ['Spine angle vs address', 'z', kp => spine(kp) - spine(K1), v => `${v >= 0 ? '+' : ''}${r0(v)}°`, v => under(Math.abs(v), 5, 9), 'within 5° of address'],
    weight: ['Weight on lead side', 'x', kp => lead(kp), v => `${r0(v)}%`, null, ''],
  };
  const PLAN = {
    P1: [['spine'], ['knee'], ['reach']],
    P2: [['turnSh', v => range(v, 20, 50, 10), '20–50° by hip height'], ['armE', v => under(v, 15, 28), 'nearly straight'], ['head'], ['sway', v => under(Math.abs(v), 1.5, 3), 'under 1.5 in']],
    P3: [['turnSh', v => range(v, 50, 85, 12), 'about 55–80°'], ['armE', v => under(v, 18, 30), 'under 20°'], ['sway', v => under(Math.abs(v), 2, 4), 'under 2 in']],
    P4: [['turnSh', v => fault('restrictedTurn', v), '80° or more'], ['turnHip', v => fault('hipTurnLow', v), '35–55°'], ['xf'], ['arm', v => fault('leadArmCollapse', v), 'under 22°'],
      ['gap', v => fault('elbowFly', v), 'within 1.5 in of address'], ['sway', v => fault('sway', v), 'under 2 in'], ['head'], ['spineChg']],
    P5: [['turnHip', v => v < sh('P5') ? 'good' : 'watch', 'hips unwinding ahead of the chest'], ['turnSh', null, 'chest still turned away'], ['depth', v => under(v, 1, 2.5), 'hips staying back'], ['gap', v => under(v, 2, 4), 'elbows close together']],
    P6: [['turnHip', v => v <= 5 ? 'good' : 'watch', 'hips square or opening'], ['depth', v => under(v, 1.2, 3), 'hips staying back'], ['gap', v => under(v, 1.5, 3.5), 'trail elbow tucked']],
    P7: [['turnHip', v => range(-v, 25, 55, 12), '30–50° open'], ['turnSh', v => range(-v, 5, 35, 10), '10–30° open'], ['depth', v => fault('earlyExt', v), 'within 1.5 in of address'], ['spineChg'], ['head'], ['weight', v => v >= 60 ? 'good' : v >= 45 ? 'watch' : 'work', '60% or more']],
    P8: [['weight', v => v >= 75 ? 'good' : v >= 55 ? 'watch' : 'work', '80% or more'], ['turnSh', v => -v >= 80 ? 'good' : -v >= 60 ? 'watch' : 'work', 'chest facing the target (90°)']],
  };
  if (M.hasClub && !rec.track) PLAN.P8.push(['arm', v => fault('chickenWing', v), 'lead arm extending']);
  if (P.P8 === undefined) return [];

  return Object.keys(PLAN).map(p => {
    const kp = k(p), items = [], hidden = [];
    for (const [key, st, goodTxt] of PLAN[p]) {
      const [label, needs, val, txt, st0, good0] = C[key];
      if (needs && !see[needs]) { hidden.push(label.toLowerCase()); continue; }
      const v = val(kp, p);
      if (v == null || Number.isNaN(v)) { hidden.push(label.toLowerCase()); continue; }
      const fn = st || st0;
      items.push({ label, value: txt(v), status: fn ? fn(v) : 'info', good: goodTxt ?? good0 });
    }
    const faults = rec.diag.faults.filter(x => faultById(x.id).pos === p);
    const bad = items.filter(i => i.status === 'work'), watch = items.filter(i => i.status === 'watch');
    const status = faults.some(x => x.sev >= 4) || bad.length ? 'work' : faults.length || watch.length ? 'watch' : items.length ? 'good' : 'info';
    const name = it => `${it.label.toLowerCase()} (${it.value})`;
    const summary = bad.length ? `Work on ${bad.map(name).join(', ')}.` + (watch.length ? ` Also watch ${watch.map(i => i.label.toLowerCase()).join(', ')}.` : '')
      : watch.length ? `Mostly solid; watch ${watch.map(name).join(', ')}.`
      : items.length ? 'Solid: every check here is in range.' : 'Nothing measurable from this camera view.';
    return { id: p, frame: P[p], does: DOES[p], items, faults, status, summary,
      hidden: hidden.length ? { what: hidden, film: see.film ? angleById(see.film).name.toLowerCase() : null } : null };
  });
}
