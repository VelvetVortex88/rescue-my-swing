// Progress dashboard: efficiency trend (club-free vs with-club), body metrics, practice
// streak calendar, root-cause frequency and the ball-flight miss-pattern correlator.
import { $, $$, esc, dayKey, toast, fmtDate, shotDate } from './dom.js';
import { state, save, uid } from '../store.js';
import { MISSES, CLUBS, clubById, modeById } from '../data/clubs.js';
import { FAULTS, faultById } from '../data/faults.js';
import { lineChart } from './charts.js';

const METRICS = [
  { id: 'spineLoss', name: 'Spine angle maintenance', unit: '°', note: 'Change from P1 to P7; lower is better', fmt: v => v.toFixed(1) },
  { id: 'sway', name: 'Hip sway', unit: ' in', note: 'Pelvis slide away from target at P4; lower is better', fmt: v => v.toFixed(1) },
  { id: 'xFactor', name: 'Shoulder-to-hip separation', unit: '°', note: 'Shoulder turn minus hip turn at P4; 40–55° is typical for good players', fmt: v => v.toFixed(0) },
  { id: 'balance', name: 'Balance score', unit: '%', note: 'Weight on the lead side at the finish; higher is better', fmt: v => v.toFixed(0) },
];
let metric = 'spineLoss';

export function practiceDays() {
  const days = new Map();
  const add = (ts, env) => { const k = dayKey(ts); const v = days.get(k) || new Set(); v.add(env); days.set(k, v); };
  state.swings.forEach(s => add(shotDate(s), modeById(s.mode).env === 'indoor' ? 'indoor' : 'range'));
  Object.values(state.planDone).forEach(v => add(v.at || v, v.env || 'indoor'));
  return days;
}
export function streaks() {
  const days = practiceDays(), today = new Date(); today.setHours(12);
  let d = 0; const t = new Date(today); if (!days.has(dayKey(t))) t.setDate(t.getDate() - 1);
  while (days.has(dayKey(t))) { d++; t.setDate(t.getDate() - 1); }
  // weekly streak: consecutive weeks (Mon-Sun) with 2+ practice days, counting this week if already met
  const wk = new Date(today); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7));
  const count = start => { let n = 0; for (let i = 0; i < 7; i++) { const x = new Date(start); x.setDate(x.getDate() + i); if (days.has(dayKey(x))) n++; } return n; };
  let w = 0; const cur = count(wk); if (cur >= 2) w++;
  const s = new Date(wk); s.setDate(s.getDate() - 7); while (count(s) >= 2) { w++; s.setDate(s.getDate() - 7); }
  const indoor = [...days.values()].filter(v => v.has('indoor')).length, range = [...days.values()].filter(v => v.has('range')).length;
  return { days: d, weeks: w, thisWeek: cur, indoor, range };
}

export function renderProgress() {
  const el = $('#view-progress');
  const sw = [...state.swings].sort((a, b) => shotDate(a) - shotDate(b));
  const free = sw.filter(s => s.mode === 'indoor-free'), club = sw.filter(s => s.mode !== 'indoor-free');
  const st = streaks();
  const last = a => a[a.length - 1], first30 = a => a.find(s => shotDate(s) > Date.now() - 30 * 864e5) || a[0];
  const delta = a => a.length > 1 ? last(a).diag.score - first30(a).diag.score : 0;
  const dTxt = v => v ? `<em style="color:${v > 0 ? 'var(--green)' : 'var(--red)'}">${v > 0 ? '▲' : '▼'} ${Math.abs(v)} in 30 days</em>` : '<em class="mute">first reading</em>';
  const avg = (a, k) => { const v = a.map(x => x.metrics[k]).filter(x => x != null).slice(-3); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const spineNow = avg(sw, 'spineLoss');
  el.innerHTML = `
  <div class="head"><div><h1>${headline(free, club)}</h1><p class="mute">${sw.length} analyzed swings · ${st.indoor} indoor and ${st.range} range practice days.</p></div></div>
  <div class="kpis">
    <div class="card kpi"><span>Club-free efficiency</span><b style="color:var(--s1)">${free.length ? last(free).diag.score : '–'}</b>${free.length ? dTxt(delta(free)) : '<em class="mute">no air swings yet</em>'}</div>
    <div class="card kpi"><span>With-club efficiency</span><b style="color:var(--s2)">${club.length ? last(club).diag.score : '–'}</b>${club.length ? dTxt(delta(club)) : '<em class="mute">no club swings yet</em>'}</div>
    <div class="card kpi"><span>Practice streak</span><b>${st.weeks} wk</b><em class="mute">${st.thisWeek} day${st.thisWeek === 1 ? '' : 's'} this week · ${st.days ? st.days + '-day run' : 'none yet today'}</em></div>
    <div class="card kpi"><span>Spine angle change</span><b>${spineNow == null ? '–' : spineNow.toFixed(1) + '°'}</b><em class="mute">average of last 3, P1→P7</em></div>
  </div>
  <div class="card"><div class="row between"><h2 style="margin:0">Swing efficiency score</h2><div class="legend"><span><i style="background:var(--s1)"></i>Club-free</span><span><i style="background:var(--s2);background:repeating-linear-gradient(90deg,var(--s2) 0 6px,transparent 6px 9px)"></i>With club</span></div></div>
    <div class="fig" id="effFig"><svg role="img" aria-label="Swing efficiency over time"></svg><div class="tip" hidden></div></div>
    <details><summary class="small mute" style="cursor:pointer">Show as table</summary><div class="scroll"><table><thead><tr><th>Date</th><th>Mode</th><th>Club</th><th style="text-align:right">Score</th><th>Root cause</th></tr></thead><tbody>${[...sw].reverse().map(s => `<tr><td>${fmtDate(shotDate(s))}</td><td>${esc(modeById(s.mode).short)}</td><td>${esc(clubById(s.club).name)}</td><td class="n">${s.diag.score}</td><td>${esc(faultById(s.diag.root)?.name || '–')}</td></tr>`).join('')}</tbody></table></div></details>
  </div>
  <div class="card" style="margin-top:16px"><div class="row between"><h2 style="margin:0">Body metrics</h2><div class="seg" role="group" aria-label="Metric">${METRICS.map(m => `<button type="button" data-metric="${m.id}" aria-pressed="${m.id === metric}">${esc(m.name.split(' ')[0] === 'Shoulder-to-hip' ? 'Separation' : m.name.split(' ').slice(0, 2).join(' '))}</button>`).join('')}</div></div>
    <p class="small mute" id="metricNote" style="margin:6px 0 0"></p>
    <div class="fig" id="metFig"><svg role="img" aria-label="Body metric over time"></svg><div class="tip" hidden></div></div>
  </div>
  <div class="two" style="margin-top:16px">
    <div class="card"><h2>Practice calendar</h2><p class="small mute">Last 8 weeks, Monday first. Home sessions and range sessions both count.</p>${calendar()}
      <div class="legend" style="margin-top:10px"><span><i style="background:var(--cyan);height:10px;width:10px"></i>Indoor</span><span><i style="background:var(--green);height:10px;width:10px"></i>Range</span><span><i style="background:linear-gradient(135deg,var(--cyan) 50%,var(--green) 50%);height:10px;width:10px"></i>Both</span></div></div>
    <div class="card"><h2>Root causes, last 30 days</h2>${rootBars()}</div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Ball flight and miss-pattern correlator</h2>
    <p class="small mute">Log your typical misses from the course or range. They are matched against the body faults found in your indoor and outdoor analyses.</p>
    <div class="row"><select id="missSel" aria-label="Miss" style="width:auto">${MISSES.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><select id="missClub" aria-label="Club" style="width:auto">${CLUBS.map(c => `<option value="${c.id}" ${c.id === 'driver' ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button class="btn primary" type="button" id="logMiss">Log miss</button></div>
    <div class="two" style="margin-top:14px"><div>${missBars()}</div><div id="corr">${correlate()}</div></div>
  </div>`;
  $$('[data-metric]', el).forEach(b => b.onclick = () => { metric = b.dataset.metric; $$('[data-metric]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); drawMetric(sw); });
  $('#logMiss').onclick = () => { state.misses.push({ id: uid(), miss: $('#missSel').value, club: $('#missClub').value, date: Date.now() }); save(); toast('Miss logged'); renderProgress(); };
  const css = getComputedStyle(document.documentElement);
  const c1 = css.getPropertyValue('--s1').trim(), c2 = css.getPropertyValue('--s2').trim();
  lineChart($('#effFig'), [
    { name: 'Club-free', color: c1, points: free.map(s => ({ x: shotDate(s), y: s.diag.score, note: faultById(s.diag.root)?.name })) },
    { name: 'With club', color: c2, dash: true, points: club.map(s => ({ x: shotDate(s), y: s.diag.score, note: faultById(s.diag.root)?.name })) },
  ], { yMin: 20, yMax: 100 });
  drawMetric(sw);
}

function drawMetric(sw) {
  const m = METRICS.find(x => x.id === metric), css = getComputedStyle(document.documentElement);
  $('#metricNote').textContent = m.note + '.';
  lineChart($('#metFig'), [
    { name: 'Club-free', color: css.getPropertyValue('--s1').trim(), points: sw.filter(s => s.mode === 'indoor-free' && s.metrics[metric] != null).map(s => ({ x: shotDate(s), y: s.metrics[metric] })) },
    { name: 'With club', color: css.getPropertyValue('--s2').trim(), dash: true, points: sw.filter(s => s.mode !== 'indoor-free' && s.metrics[metric] != null).map(s => ({ x: shotDate(s), y: s.metrics[metric] })) },
  ], { unit: m.unit, fmt: m.fmt, yMin: metric === 'balance' ? 0 : undefined, yMax: metric === 'balance' ? 100 : undefined });
}

function headline(free, club) {
  if (!free.length && !club.length) return 'Your progress starts with one swing';
  const all = [...free, ...club].sort((a, b) => shotDate(a) - shotDate(b));
  const recent = all.slice(-4), early = all.slice(0, 4);
  const avg = a => a.reduce((s, x) => s + x.diag.score, 0) / a.length;
  const d = Math.round(avg(recent) - avg(early));
  if (all.length < 4) return 'Building your baseline';
  return d > 2 ? `Efficiency up ${d} points since you started` : d < -2 ? `Efficiency down ${-d} points: time to revisit the basics` : 'Holding steady: consistency is building';
}

function calendar() {
  const days = practiceDays(), today = new Date(); today.setHours(12);
  const start = new Date(today); start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 49);
  let out = '<div class="cal" role="img" aria-label="Practice days over the last 8 weeks">';
  for (let i = 0; i < 56; i++) {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const v = days.get(dayKey(d)), cls = v ? (v.size > 1 ? 'b' : v.has('range') ? 'r' : 'i') : '';
    out += `<div class="${cls} ${dayKey(d) === dayKey(today) ? 't' : ''}" title="${d.toDateString()}${v ? ': ' + [...v].join(' + ') : ''}"${d > today ? ' style="opacity:.3"' : ''}></div>`;
  }
  return out + '</div>';
}

function rootBars() {
  const recent = state.swings.filter(s => shotDate(s) > Date.now() - 30 * 864e5 && s.diag.root);
  if (!recent.length) return '<div class="empty">No root causes logged in the last 30 days.</div>';
  const t = {}; recent.forEach(s => t[s.diag.root] = (t[s.diag.root] || 0) + 1);
  const rows = Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 6), max = rows[0][1];
  return `<div class="bars">${rows.map(([id, n]) => `<div class="bar"><span>${esc(faultById(id).name)}</span><div class="tr"><i style="width:${n / max * 100}%"></i></div><span class="num">${n}</span></div>`).join('')}</div>`;
}

function missBars() {
  if (!state.misses.length) return '<div class="empty">No misses logged yet.</div>';
  const t = {}; state.misses.forEach(m => t[m.miss] = (t[m.miss] || 0) + 1);
  const rows = Object.entries(t).sort((a, b) => b[1] - a[1]), max = rows[0][1];
  return `<div class="bars">${rows.map(([id, n]) => `<div class="bar"><span>${esc(MISSES.find(m => m.id === id).name)}</span><div class="tr"><i style="width:${n / max * 100}%;background:var(--cyan)"></i></div><span class="num">${n}</span></div>`).join('')}</div>`;
}

function correlate() {
  if (!state.misses.length || !state.swings.length) return '<p class="mute">Log a few misses and analyze a few swings to see correlations.</p>';
  const t = {}; state.misses.forEach(m => t[m.miss] = (t[m.miss] || 0) + 1);
  const top = Object.entries(t).sort((a, b) => b[1] - a[1])[0][0], name = MISSES.find(m => m.id === top).name;
  const recent = state.swings.slice(0, 12);
  const links = FAULTS.filter(f => f.misses.includes(top)).map(f => {
    const seen = recent.filter(s => s.diag.faults.some(x => x.id === f.id));
    return { f, n: seen.length, free: seen.filter(s => s.mode === 'indoor-free').length, root: recent.filter(s => s.diag.root === f.id).length };
  }).filter(x => x.n).sort((a, b) => b.root - a.root || b.n - a.n).slice(0, 3);
  if (!links.length) return `<p>Your most common miss is the <b>${esc(name.toLowerCase())}</b>, but none of its usual body causes showed up in your last ${recent.length} analyses. Record from a second camera angle to look again.</p>`;
  const L = links[0];
  return `<p>Your most common miss is the <b>${esc(name.toLowerCase())}</b>. The strongest link in your swings is <b>${esc(L.f.name.toLowerCase())}</b>: found in ${L.n} of your last ${recent.length} analyses${L.free ? `, including ${L.free} club-free swing${L.free > 1 ? 's' : ''}, so it is a body pattern, not just a club issue` : ''}.</p>
    <p class="small mute" style="margin:0 0 8px">${esc(L.f.flight)}</p>
    ${links.slice(1).length ? `<p class="small">Also linked: ${links.slice(1).map(x => `${esc(x.f.name)} (${x.n}/${recent.length})`).join(', ')}.</p>` : ''}
    <div class="cue"><b>Try:</b> ${esc(L.f.cue)}</div>`;
}
