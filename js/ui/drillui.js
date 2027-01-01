// Drill card rendering + diagram placeholders (simple stick figures with the drill's prop).
import { esc, openModal } from './dom.js';
import { ENV, drillById } from '../data/drills.js';
import { faultById } from '../data/faults.js';

const envPill = env => `<span class="pill ${env === 'range' ? 'g' : env === 'aid' ? 'a' : 'c'}">${esc(ENV[env].name)}</span>`;
export { envPill };

export function diagram(d) {
  const prop = {
    wall: '<rect x="18" y="20" width="10" height="120" fill="var(--line)"/><text x="32" y="30" class="dl">wall</text>',
    mirror: '<rect x="196" y="22" width="40" height="118" rx="4" fill="none" stroke="var(--cyan)" stroke-width="3"/><text x="198" y="16" class="dl">mirror</text>',
    cross: '<path d="M92 66l40 14M132 66l-40 14" stroke="var(--amber)" stroke-width="5" stroke-linecap="round"/>',
    step: '<path d="M140 136h30" stroke="var(--amber)" stroke-width="4" stroke-dasharray="5 4"/><path d="M162 128l10 8-10 8" fill="none" stroke="var(--amber)" stroke-width="3"/>',
    towel: '<rect x="96" y="80" width="34" height="10" rx="5" fill="var(--amber)"/>',
    clap: '<circle cx="112" cy="96" r="7" fill="var(--amber)"/><path d="M100 84l-6-6M124 84l6-6" stroke="var(--amber)" stroke-width="3"/>',
    stick: '<path d="M60 58l110 16" stroke="var(--amber)" stroke-width="5" stroke-linecap="round"/><path d="M150 140l60-90" stroke="var(--cyan)" stroke-width="4" stroke-linecap="round"/>',
    headcover: '<ellipse cx="94" cy="70" rx="12" ry="8" fill="var(--amber)"/>',
    club: '<path d="M116 96l60 40" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/><ellipse cx="180" cy="138" rx="9" ry="4" fill="var(--ink)"/>',
  }[d.prop] || '';
  return `<svg class="dia" viewBox="0 0 260 150" role="img" aria-label="Diagram placeholder for ${esc(d.name)}"><style>.dl{font:600 11px Barlow,sans-serif;fill:var(--mute)}</style>
  <path d="M10 140h240" stroke="var(--line)" stroke-width="2"/>
  <g stroke="var(--mute)" stroke-width="7" stroke-linecap="round" fill="none"><path d="M100 84l8 56M120 84l2 56"/><path d="M96 86l14-38 18 4 -6 34z" fill="var(--mute)"/><path d="M110 52l-10 34M126 54l-8 32"/></g>
  <circle cx="126" cy="36" r="11" fill="var(--mute)"/>${prop}
  <text x="250" y="146" text-anchor="end" class="dl">${esc(d.pos)}</text></svg>`;
}

export function drillCard(d, { compact = false } = {}) {
  const faults = d.faults.map(id => faultById(id)?.name).filter(Boolean);
  return `<article class="card drill" data-drill="${d.id}">
    <div class="row between"><h3>${esc(d.name)}</h3>${envPill(d.env)}</div>
    ${compact ? '' : diagram(d)}
    <dl class="kv"><dt>Target</dt><dd>${esc(faults.slice(0, 3).join(', '))} · ${esc(d.pos)}</dd><dt>Equipment</dt><dd>${esc(d.equip.join(', '))}</dd><dt>Reps</dt><dd>${esc(d.reps)}</dd></dl>
    ${compact ? `<button class="btn sm" type="button" data-open-drill="${d.id}">Open drill</button>` : `<details><summary class="btn sm">Step-by-step</summary><ol>${d.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>`}
  </article>`;
}

export function openDrill(id) {
  const d = drillById(id); if (!d) return;
  openModal(`<h2 id="modalTitle">${esc(d.name)}</h2><p>${envPill(d.env)} <span class="pill">${esc(d.pos)}</span></p>${diagram(d)}
    <dl class="kv" style="margin:12px 0"><dt>Target faults</dt><dd>${esc(d.faults.map(f => faultById(f)?.name).join(', '))}</dd><dt>Equipment</dt><dd>${esc(d.equip.join(', '))}</dd><dt>Prescription</dt><dd><b>${esc(d.reps)}</b></dd></dl>
    <ol>${d.steps.map(s => `<li style="margin-bottom:6px">${esc(s)}</li>`).join('')}</ol>`);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-open-drill]'); if (b) openDrill(b.dataset.openDrill); });
