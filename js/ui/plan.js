// Training Plan: personalized routine for the #1 root cause + searchable drill library.
import { $, $$, esc, toast } from './dom.js';
import { state, save } from '../store.js';
import { FAULTS, faultById } from '../data/faults.js';
import { DRILLS, ENV, drillById } from '../data/drills.js';
import { angleById } from '../data/clubs.js';
import { buildPlan, topRoot } from '../engine/plan.js';
import { drillCard } from './drillui.js';

const lib = { q: '', env: '', fault: '' };

export function renderPlan() {
  const el = $('#view-plan');
  const auto = topRoot(state.swings);
  const fid = state.planFault || auto || 'otTorso';
  const f = faultById(fid), env = state.planEnv || 'all';
  const plan = buildPlan(fid, env);
  const done = Object.keys(state.planDone).filter(k => plan.sessions.some(s => s.id === k)).length;
  el.innerHTML = `
  <div class="hero"><div><h1>${/ first$/i.test(f.name) ? `Fix it: ${esc(f.name.toLowerCase())}` : `Fix ${esc(f.name.toLowerCase())} first`}</h1>
    <p class="mute">${state.planFault && state.planFault !== auto ? 'Chosen by you.' : auto ? 'Your most frequent root cause across recent analyses.' : 'An example plan: analyze a swing and this becomes a plan for your own #1 fault. You can also pick a fault.'} Occurs at ${f.pos}. ${done}/${plan.sessions.length} sessions done.</p></div>
    <div class="grid" style="gap:10px">
      <label class="field">Target fault<select id="pFault">${FAULTS.map(x => `<option value="${x.id}" ${x.id === fid ? 'selected' : ''}>${esc(x.name)}${x.id === auto ? ' (detected #1)' : ''}</option>`).join('')}</select></label>
      <div class="seg" role="group" aria-label="Session type">${[['indoor', 'Indoor / no club needed'], ['range', 'Range'], ['all', 'Both']].map(([k, n]) => `<button type="button" data-penv="${k}" aria-pressed="${env === k}">${n}</button>`).join('')}</div>
    </div></div>
  <div class="card" style="margin-bottom:16px"><p style="margin:0 0 8px"><b>Why it matters.</b> ${esc(f.chain)}</p><p style="margin:0 0 8px"><b>On the course.</b> ${esc(f.flight)}</p><div class="cue"><b>Session cue:</b> ${esc(f.cue)}</div></div>
  <h2>Your ${plan.sessions.length}-session routine</h2>
  <div class="plan">${plan.sessions.map((s, i) => { const isDone = !!state.planDone[s.id]; return `<article class="card sess ${isDone ? 'done' : ''}">
    <div class="row between"><h3>Session ${i + 1}: ${esc(s.name)}</h3><span class="pill">Day ${s.day} · ${s.mins} min</span></div>
    <p class="small mute" style="margin:0">${esc(s.focus)} Tempo: ${esc(s.tempo)}.</p>
    <ol>${s.blocks.map(b => b.drill ? `<li><b>${esc(b.kind)}:</b> <button class="btn sm ghost" type="button" data-open-drill="${b.drill}" style="min-height:30px;padding:0 6px">${esc(drillById(b.drill).name)}</button><br><span class="small mute">${esc(b.reps)}</span></li>` : `<li><b>${esc(b.kind)}:</b> ${esc(b.reps)}, ${esc(angleById(b.angle).name)} angle</li>`).join('')}</ol>
    <label class="chk"><input type="checkbox" data-sess="${s.id}" ${isDone ? 'checked' : ''}> ${isDone ? 'Completed' : 'Mark complete'}</label>
  </article>`; }).join('')}</div>

  <div class="head" style="margin-top:32px"><div><h2>Drill library</h2><p class="mute" style="margin:0">${DRILLS.length} drills · tap a card's steps to expand.</p></div></div>
  <div class="filters" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)">
    <label class="field">Search<input type="search" id="lQ" placeholder="Drill, fault or equipment" value="${esc(lib.q)}"></label>
    <label class="field">Environment<select id="lEnv"><option value="">All</option>${Object.entries(ENV).map(([k, v]) => `<option value="${k}" ${lib.env === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
    <label class="field">Fault<select id="lFault"><option value="">All</option>${FAULTS.map(x => `<option value="${x.id}" ${lib.fault === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
  </div>
  <div class="drills" id="drillGrid"></div>`;
  $('#pFault').onchange = e => { state.planFault = e.target.value; save(); renderPlan(); };
  $$('[data-penv]', el).forEach(b => b.onclick = () => { state.planEnv = b.dataset.penv; save(); renderPlan(); });
  $$('[data-sess]', el).forEach(c => c.onchange = () => {
    const id = c.dataset.sess;
    if (c.checked) { state.planDone[id] = { at: Date.now(), env: env === 'range' ? 'range' : 'indoor' }; toast('Session logged: streak updated'); } else delete state.planDone[id];
    save(); renderPlan();
  });
  ['lQ', 'lEnv', 'lFault'].forEach(id => $('#' + id).addEventListener(id === 'lQ' ? 'input' : 'change', e => { lib[{ lQ: 'q', lEnv: 'env', lFault: 'fault' }[id]] = e.target.value; grid(); }));
  grid();
}

function grid() {
  const q = lib.q.trim().toLowerCase();
  const list = DRILLS.filter(d => (!lib.env || d.env === lib.env) && (!lib.fault || d.faults.includes(lib.fault))
    && (!q || [d.name, d.equip.join(' '), d.faults.map(x => faultById(x)?.name).join(' '), d.steps.join(' ')].join(' ').toLowerCase().includes(q)));
  $('#drillGrid').innerHTML = list.length ? list.map(d => drillCard(d)).join('') : '<div class="empty">No drills match.</div>';
}
