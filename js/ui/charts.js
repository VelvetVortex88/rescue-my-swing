// Minimal SVG line chart with crosshair tooltip, drawn at real pixel size.
import { esc } from './dom.js';

export function lineChart(fig, series, { unit = '', yMin, yMax, fmt = v => v.toFixed(0) } = {}) {
  const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  const all = series.flatMap(s => s.points);
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
    if (!all.length) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--mute)" font-size="14">No swings in this series yet</text>`; return; }
    const narrow = W < 520, m = { l: 40, r: narrow ? 14 : 92, t: 12, b: 26 };
    const xs = all.map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + 1;
    let lo = yMin ?? Math.min(...all.map(p => p.y)), hi = yMax ?? Math.max(...all.map(p => p.y));
    if (yMin == null) lo = Math.floor(lo - (hi - lo) * 0.15 - 1); if (yMax == null) hi = Math.ceil(hi + (hi - lo) * 0.15 + 1);
    const X = x => m.l + (x - x0) / ((x1 - x0) || 1) * (W - m.l - m.r), Y = y => m.t + (1 - (y - lo) / ((hi - lo) || 1)) * (H - m.t - m.b);
    const ticks = 4, grid = Array.from({ length: ticks + 1 }, (_, i) => lo + (hi - lo) * i / ticks);
    const dates = narrow ? [x0, x1] : [x0, (x0 + x1) / 2, x1];
    let out = grid.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${fmt(v)}</text>`).join('');
    out += dates.map((d, i) => `<text x="${X(d)}" y="${H - 6}" font-size="12" fill="var(--mute)" text-anchor="${i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}">${new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</text>`).join('');
    const labels = [];
    series.forEach(s => {
      if (!s.points.length) return;
      const pts = [...s.points].sort((a, b) => a.x - b.x);
      out += `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="6 4"' : ''}/>`;
      out += pts.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${s.color}" stroke="var(--panel)" stroke-width="2"/>`).join('');
      const last = pts[pts.length - 1]; labels.push({ y: Y(last.y), x: X(last.x), t: `${s.name} ${fmt(last.y)}${unit}` });
    });
    if (!narrow) { labels.sort((a, b) => a.y - b.y); for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 16) labels[i].y = labels[i - 1].y + 16; out += labels.map(l => `<text x="${l.x + 8}" y="${l.y + 4}" font-size="12" fill="var(--ink)">${esc(l.t)}</text>`).join(''); }
    out += `<line id="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--mute)" stroke-width="1" visibility="hidden"/><rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>`;
    svg.innerHTML = out;
    const hit = svg.querySelector('#hit'), xh = svg.querySelector('#xh');
    hit.onpointermove = e => {
      const r = svg.getBoundingClientRect(), px = e.clientX - r.left;
      let best = null; all.forEach(p => { const d = Math.abs(X(p.x) - px); if (!best || d < best.d) best = { d, p }; });
      const same = series.map(s => ({ s, p: s.points.find(q => q.x === best.p.x) })).filter(v => v.p);
      xh.setAttribute('x1', X(best.p.x)); xh.setAttribute('x2', X(best.p.x)); xh.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = `<b>${new Date(best.p.x).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</b>` + same.map(v => `<div><i style="display:inline-block;width:10px;height:3px;background:${v.s.color};margin-right:6px;vertical-align:middle"></i>${esc(v.s.name)}: <b>${fmt(v.p.y)}${unit}</b>${v.p.note ? ` · ${esc(v.p.note)}` : ''}</div>`).join('');
      const tx = Math.min(X(best.p.x) + 12, W - tip.offsetWidth - 4); tip.style.left = Math.max(4, tx) + 'px'; tip.style.top = '8px';
    };
    hit.onpointerleave = () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); };
  };
  if (fig._ro) fig._ro.disconnect();
  fig._ro = new ResizeObserver(draw); fig._ro.observe(svg);
  draw();
}
