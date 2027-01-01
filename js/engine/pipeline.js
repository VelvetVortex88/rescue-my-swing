// End-to-end: provider -> phases -> metrics -> diagnosis -> swing record.
import { getProvider } from '../vision/provider.js';
import { synthesize, profileFromSeed, MockProvider } from '../vision/mock.js';
import { detectPhases, computeMetrics } from './analysis.js';
import { diagnose, summaryText, maskMetrics } from './diagnostics.js';
import { drillsFor } from './plan.js';
import { modeById } from '../data/clubs.js';
import { FAULTS } from '../data/faults.js';
import { uid } from '../store.js';
import { decodeTrack } from '../vision/track.js';

// A clip goes to the active pose provider (real tracking by default); without a clip, or with
// the simulated engine chosen, the built-in simulator makes a practice swing. angle 'auto'
// takes the camera view the tracker detected.
// Every swing in a clip, or null when the active provider can't look (simulated engine).
export async function scanClip({ blob, onProgress, onStatus }) {
  const pr = getProvider();
  return pr.id !== 'mock' && pr.scan ? pr.scan({ blob, onProgress, onStatus }) : null;
}

export async function analyze({ blob = null, win, mode, club, angle, freeStyle, seed, onProgress, onStatus }) {
  const provider = blob && getProvider().id !== 'mock' ? getProvider() : MockProvider;
  const s = seed ?? uid();
  const result = await provider.analyze({ blob, win, seed: s, mode, club, freeStyle, angle: angle === 'auto' ? 'dtl' : angle, onProgress, onStatus });
  const detected = result.view?.angle;
  const meta = { mode, club, angle: angle === 'auto' ? (detected || 'dtl') : angle, freeStyle, seed: s, provider: provider.id };
  const out = finish(result, meta);
  if (result.tracked) {
    out.record.track = result.track;
    out.record.trackInfo = { view: result.view, autoAngle: angle === 'auto', mirrored: result.mirrored, turns: result.turns, quality: result.quality, frames: result.frames.length };
  }
  return out;
}

export function finish(result, meta) {
  const phases = detectPhases(result.frames, { p1: result.addr, p4: result.top });
  const metrics = maskMetrics(computeMetrics(result.frames, phases, result.ball), { angle: meta.angle, tracked: !!result.tracked });
  const diag = diagnose(metrics, { ...meta, tracked: !!result.tracked });
  const env = modeById(meta.mode).env === 'indoor' ? 'indoor' : 'all';
  const drills = diag.root ? drillsFor(diag.root, env).slice(0, 2).map(d => d.id) : [];
  const record = {
    id: uid(), date: Date.now(), ...meta, profile: result.profile || null,
    phases, metrics, diag: { ...diag, summary: summaryText(diag, meta.mode) }, drills, notes: '', drawings: [],
    overlay: { dx: 0, dy: 0, s: 1 }, hasVideo: false, synthetic: result.synthetic,
  };
  return { record, swing: result };
}

// Rebuild the pose sequence for a stored record (mock profiles are deterministic).
export function rebuild(record) {
  if (record.track) return decodeTrack(record.track);
  const prof = record.profile || profileFromSeed(record.seed, { hasClub: record.mode !== 'indoor-free' });
  return { ...synthesize(prof, { mode: record.mode, club: record.club, freeStyle: record.freeStyle }), profile: prof };
}

// Believable sample history: 5 weeks, a player whose root cause (early extension with a
// club, upper-body-first when club-free) improves with practice.
export function sampleHistory() {
  const out = [], now = new Date(); now.setHours(18, 0, 0, 0);
  const plan = [
    [34, 'outdoor', 'driver', 'dtl', 0], [33, 'indoor-free', 'iron7', 'fo', 0.05], [30, 'indoor-free', 'iron7', 'ob', 0.12],
    [28, 'outdoor', 'iron7', 'dtl', 0.15], [26, 'indoor-free', 'driver', 'dtl', 0.25], [23, 'indoor-club', 'wedge', 'fo', 0.3],
    [21, 'indoor-free', 'iron7', 'dtl', 0.38], [19, 'outdoor', 'iron7', 'fo', 0.36], [16, 'indoor-free', 'iron7', 'ob', 0.48],
    [14, 'indoor-club', 'iron7', 'dtl', 0.5], [11, 'indoor-free', 'iron7', 'dtl', 0.58], [9, 'outdoor', 'driver', 'dtl', 0.52],
    [6, 'indoor-free', 'iron7', 'fo', 0.66], [4, 'indoor-free', 'iron7', 'dtl', 0.7], [2, 'outdoor', 'iron7', 'dtl', 0.64],
  ];
  const bias = Object.fromEntries(FAULTS.map(f => [f.id, 0.04]));
  Object.assign(bias, { otTorso: 0.62, earlyExt: 0.55, elbowFly: 0.3, casting: 0.4, chickenWing: 0.35, ott: 0.45, sway: 0.12, reversePivot: 0.08 });
  const notes = ['Range session, felt rushed from the top', 'Living room, slow reps first', 'Office break, arms crossed', '', 'Wall drill before this one',
    'Short trainer in the garage', '', 'Wind off the right, mostly 7-irons', '', 'Felt the hips lead for the first time', '', 'Pre-round warm-up', 'Mirror checks before recording', '', 'Best strike all month'];
  plan.forEach(([days, mode, club, angle, imp], i) => {
    const hasClub = mode !== 'indoor-free';
    const profile = profileFromSeed('sample-' + i, { hasClub, bias, improvement: imp, clubTension: hasClub ? 1.4 : 0 });
    const res = { ...synthesize(profile, { mode, club, freeStyle: i % 3 === 2 ? 'cross' : 'clasp' }), profile, synthetic: true };
    const { record } = finish(res, { mode, club, angle, freeStyle: i % 3 === 2 ? 'cross' : 'clasp', seed: 'sample-' + i, provider: 'mock' });
    const d = new Date(now); d.setDate(d.getDate() - days); d.setHours(7 + (i * 5) % 12, (i * 17) % 60);
    record.date = d.getTime(); record.sample = true; record.notes = notes[i] || '';
    record.drillsDone = imp > 0.3 ? record.drills.slice(0, 1) : [];
    out.push(record);
  });
  return out.sort((a, b) => b.date - a.date);
}

export function sampleMisses() {
  const now = Date.now(), day = 864e5;
  return [['slice', 'driver', 31], ['slice', 'driver', 27], ['pull', 'iron7', 25], ['thin', 'iron7', 20], ['slice', 'driver', 18], ['push', 'iron7', 12], ['thin', 'wedge', 8], ['hook', 'iron7', 3]]
    .map(([miss, club, d], i) => ({ id: 'sm' + i, miss, club, date: now - d * day, sample: true }));
}

// Correct a swing's tags (mode, club, angle, hands) and redo the analysis, keeping its id,
// date, notes and drawings. Simulated swings are re-synthesized for the new mode; swings from
// a real pose provider keep their measurements and are re-diagnosed with the new context.
export function reanalyze(record, meta) {
  const r2 = { ...record, ...meta };
  let phases = record.phases, metrics = record.metrics;
  if (record.track) { // tracked: re-measure from the stored body positions for the corrected view
    const res = decodeTrack(record.track);
    phases = detectPhases(res.frames, { p1: res.addr, p4: res.top });
    metrics = maskMetrics(computeMetrics(res.frames, phases, res.ball), { angle: r2.angle, tracked: true });
  } else if (!record.provider || record.provider === 'mock') {
    const res = rebuild(r2);
    phases = detectPhases(res.frames); metrics = computeMetrics(res.frames, phases, res.ball);
  }
  const diag = diagnose(metrics, { ...r2, tracked: !!record.track });
  const env = modeById(r2.mode).env === 'indoor' ? 'indoor' : 'all';
  Object.assign(record, meta, { phases, metrics, diag: { ...diag, summary: summaryText(diag, r2.mode) },
    drills: diag.root ? drillsFor(diag.root, env).slice(0, 2).map(d => d.id) : [], drillsDone: [] });
  return record;
}
