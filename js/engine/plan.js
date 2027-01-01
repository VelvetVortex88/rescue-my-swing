// Practice-plan generator: a multi-session routine aimed at the #1 root-cause fault.
import { DRILLS, drillById } from '../data/drills.js';
import { faultById } from '../data/faults.js';

// Which camera angle best shows each fault (for the "check swing" at the end of a session)
export const BEST_ANGLE = {
  sPosture: 'dtl', cPosture: 'dtl', reach: 'dtl', earlyExt: 'dtl', insideTakeaway: 'dtl', flatPlane: 'dtl', acrossLine: 'dtl', laidOff: 'dtl', ott: 'dtl', casting: 'dtl',
  sway: 'fo', reversePivot: 'fo', balanceLoss: 'fo', scooping: 'fo', chickenWing: 'fo', leadArmCollapse: 'fo',
  restrictedTurn: 'ob', hipTurnLow: 'ob', otTorso: 'ob', elbowFly: 'ob',
};

const envOk = (d, env) => env === 'all' || (env === 'indoor' ? d.env !== 'range' : d.env === 'range' || d.env === 'free');

// Most common recent root cause (latest 6 analyses, newest weighted most)
export function topRoot(swings) {
  const tally = {};
  swings.slice(0, 6).forEach((s, i) => { if (s.diag?.root) tally[s.diag.root] = (tally[s.diag.root] || 0) + (6 - i) + s.diag.faults[0].sev / 3; });
  return Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

export function drillsFor(faultId, env = 'all') {
  const f = faultById(faultId);
  const primary = (f?.drills || []).map(drillById).filter(Boolean);
  const extra = DRILLS.filter(d => d.faults.includes(faultId) && !primary.includes(d));
  return [...primary, ...extra].filter(d => envOk(d, env));
}

export function buildPlan(faultId, env = 'all') {
  const f = faultById(faultId);
  if (!f) return null;
  let list = drillsFor(faultId, env);
  if (!list.length) list = drillsFor(faultId, 'all');
  const warm = env === 'range' ? drillById('stepChange') : drillById('crossChest');
  const angle = BEST_ANGLE[faultId] || 'dtl';
  const phases = [
    { name: 'Feel it', focus: 'Slow motion, no ball. Learn the new position at ' + f.pos + '.', tempo: 'Slow motion (25% speed)' },
    { name: 'Own it', focus: 'Half-speed reps with pauses at the key checkpoint.', tempo: 'Half speed' },
    { name: 'Blend it', focus: 'Alternate drill reps with full motions; record one check swing.', tempo: 'Three-quarter speed' },
    { name: 'Test it', focus: 'Full speed. Record and compare against your first analysis.', tempo: 'Full speed' },
  ];
  return {
    fault: faultId, env,
    sessions: phases.map((p, i) => ({
      id: `${faultId}-${env}-${i + 1}`, day: [1, 3, 5, 8][i], ...p,
      blocks: [
        { kind: 'Warm-up', drill: [warm, drillById('stepChange'), drillById('clap')].find(w => w.id !== list[i % list.length].id && w.id !== list[(i + 1) % list.length].id).id, reps: '1 set of 8 reps' },
        { kind: 'Main drill', drill: list[i % list.length].id, reps: list[i % list.length].reps },
        ...(list.length > 1 ? [{ kind: 'Support drill', drill: list[(i + 1) % list.length].id, reps: 'Half the prescribed volume' }] : []),
        { kind: 'Check swing', angle, reps: i < 2 ? 'Record 1 club-free swing' : env === 'indoor' ? 'Record 1 club-free and 1 with a short aid' : 'Record 1 club-free and 1 with a club' },
      ],
      cue: f.cue,
      mins: 12 + i * 4,
    })),
  };
}
