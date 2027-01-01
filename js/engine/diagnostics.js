// Root-cause diagnostic engine.
// 1) Score every applicable fault 1-10 from its metric (club tolerances applied).
// 2) Build the cause -> effect graph among detected faults.
// 3) The root cause is the detected fault with no detected upstream cause, ranked by
//    severity, how early it occurs (P-position) and how many detected faults it explains.
import { FAULTS, faultById } from '../data/faults.js';
import { clubById, modeById } from '../data/clubs.js';
import { clamp } from './math.js';

const pIndex = p => parseInt(String(p).slice(1), 10) || 9;

export function severity(f, v, club) {
  if (v == null || Number.isNaN(v)) return 0;
  const tol = f.tol ? club[f.tol] || 1 : 1;
  const start = f.start * tol, max = f.max * tol;
  const worse = max > start ? v - start : start - v;
  if (worse <= 0) return 0;
  return Math.round(clamp(1 + 9 * worse / Math.abs(max - start), 1, 10) * 10) / 10;
}

// With real tracking from one camera, the direction pointing at the lens is estimated, not
// seen: face-on can't judge forward/back (depth toward the ball), down-the-line can't judge
// side-to-side (toward the target). Those checks are skipped and listed instead of guessed.
// Turn (shoulders, hips, sequencing) is measured face-on, where the picture shows it.
// Posture curve needs a mid-spine point the tracker doesn't provide.
export const UNSEEN = {
  fo: { metrics: ['reach', 'earlyExt'], film: 'dtl' },
  dtl: { metrics: ['sway', 'reversePivot', 'balance', 'shoulderTurn', 'hipTurn', 'transSeq'], film: 'fo' },
  ob: { metrics: ['shoulderTurn', 'hipTurn', 'transSeq'], film: 'fo' },
};
export function skippedChecks({ mode = 'outdoor', angle = 'dtl', tracked = false } = {}) {
  if (!tracked) return [];
  const M = modeById(mode), unseen = new Set([...(UNSEEN[angle]?.metrics || []), 'postureCurve']);
  return FAULTS.filter(f => (f.club && M.hasClub) || unseen.has(f.metric)).map(f => ({ id: f.id, why: f.club ? 'club' : f.metric === 'postureCurve' ? 'posture' : 'view', film: UNSEEN[angle]?.film }));
}

// Measurements a tracked clip can't see from its camera view are stored as null (shown as
// "film face-on/down-the-line"), so a guess never reaches the progress charts.
export function maskMetrics(metrics, { angle = 'dtl', tracked = false } = {}) {
  if (!tracked) return metrics;
  const out = { ...metrics }, hide = [...(UNSEEN[angle]?.metrics || []), 'postureCurve'];
  if (hide.includes('shoulderTurn')) hide.push('xFactor', 'chestOpenP7', 'hipOpenP7');
  if (hide.includes('earlyExt')) hide.push('spineP1', 'spineP7', 'spineLoss');
  for (const k of hide) if (k in out) out[k] = null;
  return out;
}

export function diagnose(metrics, { mode = 'outdoor', club = 'iron7', freeStyle = 'clasp', angle = 'dtl', tracked = false } = {}) {
  const C = clubById(club), M = modeById(mode);
  const found = [];
  const skipped = skippedChecks({ mode, angle, tracked }), skip = new Set(skipped.map(x => x.id));
  for (const f of FAULTS) {
    if (f.club && !M.hasClub) continue;
    if (skip.has(f.id)) continue;
    if (!M.hasClub && freeStyle === 'cross' && f.cat === 'Arms') continue; // arms are pinned to the chest
    const sev = severity(f, metrics[f.metric], C);
    if (sev >= 1) found.push({ id: f.id, sev, value: metrics[f.metric] });
  }
  const ids = new Set(found.map(x => x.id));
  // transitive downstream among detected faults
  const down = id => { const out = new Set(), st = [...(faultById(id).leadsTo || [])]; while (st.length) { const n = st.pop(); if (out.has(n)) continue; out.add(n); st.push(...(faultById(n)?.leadsTo || [])); } return [...out].filter(x => ids.has(x)); };
  const explained = new Set(found.flatMap(x => down(x.id)));
  const rank = x => x.sev + (9 - pIndex(faultById(x.id).pos)) * 0.35 + down(x.id).length * 0.9;
  let candidates = found.filter(x => !explained.has(x.id) || found.every(y => explained.has(y.id)));
  if (!candidates.length) candidates = found;
  candidates.sort((a, b) => rank(b) - rank(a));
  const root = candidates[0] || null;
  // primary chain: root -> strongest detected downstream path
  const chain = [];
  if (root) {
    let cur = root.id; const seen = new Set();
    while (cur && !seen.has(cur)) {
      chain.push(cur); seen.add(cur);
      const next = (faultById(cur).leadsTo || []).map(id => found.find(x => x.id === id)).filter(Boolean).sort((a, b) => b.sev - a.sev)[0];
      cur = next?.id;
    }
  }
  const comp = root ? down(root.id) : [];
  found.forEach(x => { x.role = root && x.id === root.id ? 'root' : comp.includes(x.id) ? 'compensation' : candidates.some(c => c.id === x.id) ? 'secondary' : 'compensation'; });
  found.sort((a, b) => (a.role === 'root' ? -1 : b.role === 'root' ? 1 : 0) || pIndex(faultById(a.id).pos) - pIndex(faultById(b.id).pos));
  const penalty = found.reduce((s, x) => s + x.sev * (x.role === 'root' ? 2.6 : x.role === 'secondary' ? 1.6 : 1.0), 0);
  const spinePenalty = skip.has('earlyExt') ? 0 : (metrics.spineLoss || 0) * 0.3; // spine tilt is depth in a face-on clip
  const score = Math.round(clamp(99 - penalty - spinePenalty, 28, 99));
  return { faults: found, root: root?.id || null, chain, score, skipped };
}

export function summaryText(diag, mode) {
  if (!diag.root) return 'No significant faults detected. Keep grooving this motion and re-check from another camera angle.';
  const f = faultById(diag.root);
  const n = diag.faults.length - 1;
  const ex = diag.chain.length - 1;
  const others = n <= 0 ? '' : n === 1 ? (ex ? ' It also explains the other issue we saw.' : ' The other issue we saw is separate.') : ` It explains ${ex || 'none'} of the ${n} other issues we saw.`;
  const free = mode === 'indoor-free' ? ' Because this was a club-free swing, this is a pure body pattern, not a club compensation.' : '';
  return `Your #1 root cause is ${f.name.toLowerCase()} at ${f.pos}.${others}${free} Fix this first; the downstream faults often clean up on their own.`;
}
