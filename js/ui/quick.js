// Quick-Check: 5-minute living-room check, or a range pre-round warm-up from the last session.
import { $, esc, openModal, toast } from './dom.js';
import { state, save } from '../store.js';
import { faultById } from '../data/faults.js';
import { drillById, DRILLS } from '../data/drills.js';
import { MISSES, modeById } from '../data/clubs.js';
import { topRoot } from '../engine/plan.js';
import { diagram } from './drillui.js';

let timer = null;

function bodyFault() {
  // most recent body (non-club) fault, preferring the latest root cause
  for (const s of state.swings) {
    const r = s.diag.root && faultById(s.diag.root);
    if (r && !r.club) return r;
    const b = s.diag.faults.map(x => faultById(x.id)).find(f => !f.club);
    if (b) return b;
  }
  return faultById('otTorso');
}

export function openQuick(tab = 'home') {
  clearInterval(timer);
  const body = openModal(`<h2 id="modalTitle">Quick check</h2>
    <div class="seg" role="group" aria-label="Quick check type" style="margin-bottom:14px"><button type="button" data-q="home" aria-pressed="${tab === 'home'}">5-minute living room check</button><button type="button" data-q="range" aria-pressed="${tab === 'range'}">Range pre-round warm-up</button></div>
    <div id="qBody"></div>`, () => clearInterval(timer));
  body.querySelectorAll('[data-q]').forEach(b => b.onclick = () => openQuick(b.dataset.q));
  tab === 'home' ? home() : range();
}

function home() {
  const f = bodyFault();
  const d = (f.drills.map(drillById).find(x => x.env === 'free')) || DRILLS.find(x => x.env === 'free' && x.faults.includes(f.id)) || drillById('crossChest');
  let left = 300, run = false;
  $('#qBody').innerHTML = `<p class="mute small">No club, no ball. Based on ${state.swings.length ? 'your latest analysis' : 'a common amateur pattern'}.</p>
    <h3>1 body-position cue</h3><div class="cue"><b>${esc(f.name)} · ${f.pos}:</b> ${esc(f.cue)}</div>
    <h3 style="margin-top:16px">1 club-free drill: ${esc(d.name)}</h3>${diagram(d)}
    <ol style="margin:10px 0">${d.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="small"><b>Reps:</b> ${esc(d.reps)}</p>
    <div class="row between" style="margin-top:12px"><span class="timer" id="qT">5:00</span><div class="row"><button class="btn primary" type="button" id="qGo">Start 5 minutes</button><button class="btn" type="button" id="qReset">Reset</button><button class="btn" type="button" id="qDone">Log as done</button></div></div>`;
  const show = () => { $('#qT').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; };
  $('#qGo').onclick = () => {
    run = !run; $('#qGo').textContent = run ? 'Pause' : 'Resume';
    clearInterval(timer);
    if (run) timer = setInterval(() => { left--; show(); if (left <= 0) { clearInterval(timer); log(); $('#qGo').textContent = 'Done'; } }, 1000);
  };
  $('#qReset').onclick = () => { clearInterval(timer); run = false; left = 300; show(); $('#qGo').textContent = 'Start 5 minutes'; };
  $('#qDone').onclick = () => { clearInterval(timer); log(); };
  function log() { state.planDone['quick-' + new Date().toDateString()] = { at: Date.now(), env: 'indoor' }; save(); toast('Living room check logged'); }
}

function range() {
  const last = state.swings[0];
  const f = last?.diag.root ? faultById(last.diag.root) : faultById(topRoot(state.swings) || 'otTorso');
  const dr = f.drills.map(drillById)[0] || drillById('stepChange');
  const t = {}; state.misses.forEach(m => t[m.miss] = (t[m.miss] || 0) + 1);
  const topMiss = Object.entries(t).sort((a, b) => b[1] - a[1])[0];
  $('#qBody').innerHTML = `<p class="mute small">${last ? `From your ${esc(modeById(last.mode).short.toLowerCase())} session on ${new Date(last.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} (score ${last.diag.score}).` : 'No sessions yet: a general warm-up.'} About 20 minutes.</p>
    <div class="cue"><b>One swing thought today:</b> ${esc(f.cue)}</div>
    <ol style="margin:14px 0;display:grid;gap:10px">
      <li><b>Body first (3 min).</b> 10 club-free rehearsals of <button class="btn sm ghost" type="button" data-open-drill="${dr.id}">${esc(dr.name)}</button>, slow to full speed.</li>
      <li><b>Wedges (5 min).</b> 10 half swings. Feel the cue only; ignore results.</li>
      <li><b>Mid-irons (6 min).</b> 10 balls: one rehearsal without a ball, then hit. Hold every finish for 3 seconds.</li>
      <li><b>Driver (4 min).</b> 6 balls at 80% speed, then 3 full. Pick a target for each.</li>
      <li><b>Putting green (rest).</b> Leave the swing thought on the range.</li>
    </ol>
    ${topMiss ? `<p class="note">Your logged miss is the ${esc(MISSES.find(m => m.id === topMiss[0]).name.toLowerCase())}. If it shows up early, go back to step 1 for five rehearsals rather than adding a new fix.</p>` : ''}
    <button class="btn primary" type="button" id="qLog" style="margin-top:12px">Log range warm-up</button>`;
  $('#qLog').onclick = () => { state.planDone['warm-' + new Date().toDateString()] = { at: Date.now(), env: 'range' }; save(); toast('Range warm-up logged'); };
}
