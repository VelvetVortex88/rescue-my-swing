// Sync Comparison: two swings side by side, time-warped so P1-P8 line up.
// Default pairing is Club-Free vs With-Club to show what holding a club changes.
import { $, $$, esc, fmtDate, icon } from './dom.js';
import { state } from '../store.js';
import { modeById, angleById, clubById, P_POSITIONS } from '../data/clubs.js';
import { faultById } from '../data/faults.js';
import { rebuild } from '../engine/pipeline.js';
import { Stage } from './stage.js';

const ROWS = [
  ['spineLoss', 'Spine angle change P1→P7', '°', -1], ['earlyExt', 'Hip depth loss (early extension)', ' in', -1], ['sway', 'Hip sway at P4', ' in', -1],
  ['shoulderTurn', 'Shoulder turn at P4', '°', 1], ['hipTurn', 'Hip turn at P4', '°', 0], ['xFactor', 'Shoulder-to-hip separation', '°', 1],
  ['transSeq', 'Upper-body-first index', '°', -1], ['headMove', 'Head movement P1→P4', ' in', -1], ['balance', 'Finish balance', '%', 1],
];
const KEYS = P_POSITIONS.map(p => p.id);
let stages = [], raf = 0;

export function renderCompare(el, prefer) {
  stages.forEach(s => s.destroy()); stages = []; cancelAnimationFrame(raf);
  const sw = state.swings;
  const label = r => `${r.label ? r.label + ' · ' : ''}${fmtDate(r.shotAt || r.date)} · ${modeById(r.mode).short} · ${clubById(r.club).name} · ${angleById(r.angle).short} · ${r.diag.score}`;
  if (sw.length < 2) { el.innerHTML = `<div class="head"><h1>Sync comparison</h1><a class="btn" href="#analyze">Back</a></div><div class="empty">Analyze at least two swings (ideally one club-free and one with a club) to compare them.</div>`; return; }
  let a = (prefer && prefer.mode === 'indoor-free' ? prefer : null) || sw.find(r => r.mode === 'indoor-free') || sw[0];
  let b = sw.find(r => r.mode !== 'indoor-free' && r.angle === a.angle && r !== a) || sw.find(r => r.mode !== 'indoor-free' && r !== a) || sw.find(r => r !== a);
  const opts = sel => sw.map(r => `<option value="${r.id}" ${r === sel ? 'selected' : ''}>${esc(label(r))}</option>`).join('');
  el.innerHTML = `<div class="head"><div><h1>Sync comparison</h1><p class="mute">Both swings are time-aligned on P1–P8. Club-free against with-club shows whether holding a club costs you the posture or turn you own in air swings.</p></div><a class="btn" href="#analyze">${icon.prev}Back to analyzer</a></div>
   <div class="cmp" style="margin-bottom:10px"><label class="field">Left<select id="selA">${opts(a)}</select></label><label class="field">Right<select id="selB">${opts(b)}</select></label></div>
   <div class="cmp"><div class="stagebox" id="sbA"></div><div class="stagebox" id="sbB"></div></div>
   <div class="card" style="margin-top:12px">
     <div class="row between"><div class="row"><button class="btn sm primary" type="button" id="cPlay" aria-label="Play both">${icon.play}</button><div class="seg" role="group" aria-label="Speed">${[0.25, 0.5, 1].map(v => `<button type="button" data-crate="${v}" aria-pressed="${v === 0.5}">${v}x</button>`).join('')}</div></div>
     <div class="seg" role="group" aria-label="Jump both to position">${KEYS.map(k => `<button type="button" data-cp="${k}">${k}</button>`).join('')}</div></div>
     <input type="range" id="cScrub" min="0" max="700" value="0" aria-label="Synced scrubber" style="margin-top:8px">
   </div>
   <div class="card" style="margin-top:16px"><h2>What changes between them</h2><p id="insight"></p><div class="scroll"><table><thead><tr><th>Metric</th><th style="text-align:right">Left</th><th style="text-align:right">Right</th><th style="text-align:right">Change</th></tr></thead><tbody id="cmpRows"></tbody></table></div></div>`;
  let u = 0, rate = 0.5, playing = false;
  const sA = new Stage($('#sbA'), { compact: true }), sB = new Stage($('#sbB'), { compact: true });
  stages = [sA, sB];
  const load = () => {
    const sa = rebuild(a), sb = rebuild(b);
    sA.setSwing(sa, a); sB.setSwing(sb, b);
    [sA, sB].forEach(s => { s.layers = new Set(['skeleton', 'spine', 'lines', 'head']); });
    sync(); table();
  };
  const frameAt = (s, rec) => { const seg = Math.min(6, Math.floor(u / 100)), fr = u / 100 - seg, P = rec.phases; return P[KEYS[seg]] + (P[KEYS[seg + 1]] - P[KEYS[seg]]) * fr; };
  const sync = () => { sA.setFrame(frameAt(sA, a)); sB.setFrame(frameAt(sB, b)); $('#cScrub').value = u; };
  const table = () => {
    const ma = a.metrics, mb = b.metrics; let worst = null;
    $('#cmpRows').innerHTML = ROWS.map(([k, n, unit, good]) => {
      const va = ma[k], vb = mb[k]; if (va == null || vb == null) return '';
      const dlt = vb - va, bad = good === 0 ? 0 : -good * dlt;
      const scaled = bad / (unit === '°' ? 6 : unit === '%' ? 10 : 1.5);
      if (scaled > 0.8 && (!worst || scaled > worst.s)) worst = { s: scaled, n, dlt, unit };
      return `<tr><td>${esc(n)}</td><td class="n">${va}${unit}</td><td class="n">${vb}${unit}</td><td class="n" style="color:${scaled > 0.8 ? 'var(--red)' : scaled < -0.8 ? 'var(--green)' : 'var(--mute)'}">${dlt > 0 ? '+' : ''}${dlt.toFixed(1)}${unit}</td></tr>`;
    }).join('');
    const fa = a.diag.root ? faultById(a.diag.root).name : 'no root fault', fb = b.diag.root ? faultById(b.diag.root).name : 'no root fault';
    const pair = a.mode === 'indoor-free' && b.mode !== 'indoor-free' ? ' Holding the club' : ' The right-hand swing';
    $('#insight').textContent = worst ? `${pair} changes ${worst.n.toLowerCase()} by ${worst.dlt > 0 ? '+' : ''}${worst.dlt.toFixed(1)}${worst.unit.trim()}. Root cause: ${fa} (left) vs ${fb} (right). ${a.mode === 'indoor-free' && b.mode !== 'indoor-free' ? 'Rehearse the club-free feel, then add a short club with the same tempo before going back to full swings.' : ''}`
      : `These swings match closely. Root cause: ${fa} (left) vs ${fb} (right).`;
  };
  $('#selA').onchange = e => { a = sw.find(r => r.id === e.target.value); load(); };
  $('#selB').onchange = e => { b = sw.find(r => r.id === e.target.value); load(); };
  $('#cScrub').oninput = e => { stop(); u = +e.target.value; sync(); };
  $$('[data-cp]').forEach(btn => btn.onclick = () => { stop(); u = KEYS.indexOf(btn.dataset.cp) * 100; sync(); });
  $$('[data-crate]').forEach(btn => btn.onclick = () => { rate = +btn.dataset.crate; $$('[data-crate]').forEach(x => x.setAttribute('aria-pressed', x === btn)); });
  const stop = () => { playing = false; cancelAnimationFrame(raf); const p = $('#cPlay'); if (p) p.innerHTML = icon.play; };
  $('#cPlay').onclick = () => {
    if (playing) return stop();
    playing = true; $('#cPlay').innerHTML = icon.pause; if (u >= 700) u = 0;
    const secs = (a.phases.P8 - a.phases.P1) / 60; let last = performance.now();
    const step = now => { if (!playing || !$('#cPlay')) return; u += (now - last) / 1000 * rate * 700 / secs; last = now; if (u >= 700) { u = 700; sync(); return stop(); } sync(); raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  };
  load();
}
export function leaveCompare() { stages.forEach(s => s.destroy()); stages = []; cancelAnimationFrame(raf); }
