const waitFor = (el, ev, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(ev)), ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });

// Swing stage: renders a pose sequence (synthetic mannequin or over a real video), the
// biomechanical overlay layers, and the telestrator. Also owns playback timing.
import { makeCamera } from '../vision/camera.js';
import { V, IN } from '../engine/math.js';

const BONES = [['pelvis', 'mid'], ['mid', 'neck'], ['neck', 'lSh'], ['neck', 'rSh'], ['lSh', 'lEl'], ['lEl', 'lWr'], ['rSh', 'rEl'], ['rEl', 'rWr'],
  ['lHip', 'rHip'], ['lHip', 'lKn'], ['lKn', 'lAn'], ['rHip', 'rKn'], ['rKn', 'rAn'], ['lAn', 'lToe'], ['rAn', 'rToe'], ['neck', 'head']];
const BODY = [['pelvis', 'neck', 0.3], ['lHip', 'lKn', 0.16], ['lKn', 'lAn', 0.11], ['rHip', 'rKn', 0.16], ['rKn', 'rAn', 0.11],
  ['lSh', 'lEl', 0.095], ['lEl', 'lWr', 0.08], ['rSh', 'rEl', 0.095], ['rEl', 'rWr', 0.08], ['lAn', 'lToe', 0.09], ['rAn', 'rToe', 0.09], ['lHip', 'rHip', 0.2], ['lSh', 'rSh', 0.13]];

export const LAYERS = [
  { id: 'skeleton', name: 'Skeleton' }, { id: 'spine', name: 'Spine angle' }, { id: 'lines', name: 'Hip / shoulder' },
  { id: 'elbows', name: 'Elbow spacing' }, { id: 'head', name: 'Head box' }, { id: 'plane', name: 'Swing plane' }, { id: 'trace', name: 'Hand path' },
];

export class Stage {
  constructor(box, opts = {}) {
    this.box = box; this.opts = opts;
    this.cv = document.createElement('canvas'); box.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d');
    this.layers = new Set(opts.layers || ['skeleton', 'spine', 'lines', 'head', 'plane']);
    this.showVideo = opts.showVideo !== false;
    this.frame = 0; this.rate = 1; this.playing = false; this.tool = null; this.color = '#ffb21e';
    this.shapes = []; this.pending = null; this.listeners = {};
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(box);
    this.bindPointer();
  }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, ...a) { (this.listeners[ev] || []).forEach(f => f(...a)); }
  destroy() { this.stop(); this.ro.disconnect(); this.cv.remove(); if (this.video) { this.video.pause(); this.video.remove(); } this.pics?.free(); }

  // pics: frame pictures (see vision/frames.js). When given, they are shown instead of the
  // video, so the picture always matches the skeleton exactly.
  setSwing(swing, record, videoURL = null, pics = null) {
    this.swing = swing; this.rec = record; this.frame = record.phases?.P1 ?? 0;
    this.cam = makeCamera(record.angle, record.mode === 'outdoor' ? 'range' : 'indoor');
    this.shapes = record.drawings || []; this.overlay = record.overlay || { dx: 0, dy: 0, s: 1 };
    if (this.video) { this.video.remove(); this.video = null; }
    this.pics?.free(); this.pics = pics && pics.imgs.length === swing.frames.length ? pics : null;
    if (this.pics) this.watchPics();
    else if (videoURL) {
      const v = document.createElement('video'); v.src = videoURL; v.muted = true; v.playsInline = true; v.preload = 'auto';
      this.box.insertBefore(v, this.cv); this.video = v; v.hidden = !this.showVideo;
      v.addEventListener('loadedmetadata', () => { this.seekVideo(); this.draw(); });
      v.addEventListener('seeked', () => this.draw());
    }
    this.colors(); this.resize();
  }
  setPics(pics) { // switch a swing from its video to frame pictures
    if (!pics || pics.imgs.length !== this.n) { pics?.free(); return false; }
    this.stop(); if (this.video) { this.video.remove(); this.video = null; }
    this.pics?.free(); this.pics = pics; this.watchPics(); this.draw(); return true;
  }
  watchPics() { this.pics.imgs.forEach((im, i) => { im.onload = () => { if (i === this.frame) this.draw(); }; }); }
  get hasPic() { return !!(this.pics || this.video); }
  setShowVideo(on) { this.showVideo = on; if (this.video) this.video.hidden = !on; this.draw(); }
  colors() {
    const cs = getComputedStyle(document.documentElement), g = n => cs.getPropertyValue(n).trim();
    this.c = { bg: g('--stage'), ink: g('--ink'), mute: g('--mute'), line: g('--line'), green: g('--green'), amber: g('--amber'), red: g('--red'), cyan: g('--cyan'), bone: g('--bone'), joint: g('--joint'),
      studio: document.documentElement.dataset.look === 'studio' };
  }
  resize() {
    const r = this.box.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    if (!r.width) return;
    this.W = r.width; this.H = r.height; this.cv.width = r.width * d; this.cv.height = r.height * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0); this.draw();
  }
  get n() { return this.swing ? this.swing.frames.length : 0; }

  // --- projection: world -> stage px ---
  P(p) {
    // tracked swing over its video: every joint has its own spot in the picture
    if (this.onVideo && p.img) { const r = this.vrect(); return [r.x + p.img[0] * r.w, r.y + p.img[1] * r.h]; }
    const [x, y] = this.cam.project(p);
    const k = Math.min(this.H / 2.5, this.W / 1.75) * this.overlay.s;
    if (!this._c) { const c = this.cam.project([0, 0.95, this.rec.angle === 'fo' ? 0.2 : 0.35]); this._c = c; }
    return [this.W / 2 + (x - this._c[0]) * k + this.overlay.dx * this.W, this.H * 0.5 - (y - this._c[1]) * k + this.overlay.dy * this.H];
  }
  depth(p) { return this.cam.project(p)[2]; }
  get onVideo() { return !!(this.swing?.tracked && (this.pics || (this.video && this.video.videoWidth))); }
  vrect() { // where object-fit: contain puts the picture
    const vw = this.pics ? this.pics.w : this.video.videoWidth, vh = this.pics ? this.pics.h : this.video.videoHeight;
    const s = Math.min(this.W / vw, this.H / vh), w = vw * s, h = vh * s;
    return { x: (this.W - w) / 2, y: (this.H - h) / 2, w, h };
  }
  frameAt(sec) { // nearest tracked frame to a video time
    const t = this.swing.times; let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] < sec) lo = m; else hi = m; }
    return Math.abs(t[hi] - sec) < Math.abs(t[lo] - sec) ? hi : lo;
  }

  // --- playback ---
  setFrame(i, fromVideo) {
    this.frame = Math.max(0, Math.min(this.n - 1, Math.round(i)));
    if (!fromVideo) this.seekVideo();
    this.draw(); this.emit('frame', this.frame);
  }
  seekVideo() {
    if (!this.video) return;
    if (this.swing.times) this.video.currentTime = this.swing.times[this.frame];
    else if (this.video.duration && Number.isFinite(this.video.duration)) this.video.currentTime = this.frame / (this.n - 1) * this.video.duration;
  }
  // Plays the clip and keeps the skeleton on the matching frame. If the browser won't play
  // the video (still seeking, low power mode, a codec hiccup) or it stalls, playback carries on
  // by the clock instead, stepping the video frame by frame, so pressing play always plays.
  async play() {
    if (!this.swing || this.playing) return;
    if (this.frame >= this.n - 1) this.setFrame(0);
    this.playing = true; this.emit('play', true);
    const v = this.video, T = this.swing.times, last = this.n - 1;
    let clock = !v;
    if (v) {
      v.playbackRate = this.rate;
      try {
        if (v.seeking) await waitFor(v, 'seeked', 1500);
        await Promise.race([v.play(), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 2500))]);
      } catch { clock = true; v.pause(); }
      if (!this.playing) { v.pause(); return; }
    }
    let prev = performance.now(), t = T ? T[this.frame] : this.frame, lastVT = v ? v.currentTime : 0, still = 0;
    const end = () => { this.setFrame(last, true); this.stop(); };
    const step = now => {
      if (!this.playing) return;
      const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
      let f;
      if (!clock) {
        if (v.ended) return end();
        // stalled? (paused by the system, or time not moving) -> switch to the clock
        still = v.currentTime === lastVT ? still + dt : 0; lastVT = v.currentTime;
        if (v.paused || still > 0.6) { clock = true; v.pause(); t = T ? v.currentTime : this.frame; }
        else if (T) { if (v.currentTime > T[last] + 0.02) return end(); f = this.frameAt(v.currentTime); }
        else { const d = v.duration; f = Number.isFinite(d) && d > 0 ? v.currentTime / d * last : this.frame + dt * this.swing.fps * this.rate; }
      }
      if (clock) {
        if (T) { t += dt * this.rate; if (t > T[last]) return end(); f = this.frameAt(t); }
        else { t += dt * this.swing.fps * this.rate; f = t; }
      }
      if (f >= last) return end();
      const nf = Math.round(f);
      if (nf !== this.frame) {
        this.frame = nf;
        if (clock && v && !v.seeking) this.seekVideo();
        this.draw(); this.emit('frame', this.frame);
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  stop() { this.playing = false; cancelAnimationFrame(this.raf); if (this.video) this.video.pause(); this.emit('play', false); }
  toggle() { this.playing ? this.stop() : this.play(); }
  setRate(r) { this.rate = r; if (this.video) this.video.playbackRate = r; }

  // --- telestrator ---
  setTool(t) { this.tool = t; this.pending = null; this.cv.style.cursor = t ? (t === 'align' ? 'move' : 'crosshair') : 'default'; this.draw(); }
  undo() { this.shapes.pop(); this.pending = null; this.draw(); this.emit('draw', this.shapes); }
  clearShapes() { this.shapes = []; this.pending = null; this.draw(); this.emit('draw', this.shapes); }
  bindPointer() {
    const pt = e => { const r = this.cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    let down = false, start = null, o0 = null;
    this.cv.addEventListener('pointerdown', e => {
      if (!this.tool) return;
      e.preventDefault(); this.cv.setPointerCapture(e.pointerId); down = true; const p = pt(e);
      if (this.tool === 'align') { start = p; o0 = { ...this.overlay }; return; }
      if (this.pending && this.pending.pts.length === 3) { this.pending.pts[2] = p; this.commit(); down = false; return; }
      this.pending = { type: this.tool, pts: [p, p], color: this.color };
      this.draw();
    });
    this.cv.addEventListener('pointermove', e => {
      const p = pt(e);
      if (this.tool === 'align' && down) { this.overlay.dx = o0.dx + p[0] - start[0]; this.overlay.dy = o0.dy + p[1] - start[1]; this.draw(); return; }
      if (!this.pending) return;
      if (down) this.pending.pts[1] = p; else if (this.pending.pts.length === 3) this.pending.pts[2] = p;
      this.draw();
    });
    this.cv.addEventListener('pointerup', () => {
      if (!down) return; down = false;
      if (this.tool === 'align') { this.emit('align', this.overlay); return; }
      if (!this.pending) return;
      const [a, b] = this.pending.pts;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01 && this.pending.pts.length === 2) { this.pending = null; this.draw(); return; }
      if ((this.pending.type === 'angle' || this.pending.type === 'cone') && this.pending.pts.length === 2) { this.pending.pts.push(b); this.draw(); return; }
      this.commit();
    });
  }
  commit() { this.shapes.push(this.pending); this.pending = null; this.draw(); this.emit('draw', this.shapes); }

  // --- drawing ---
  draw() {
    const ctx = this.ctx; if (!ctx || !this.W) return;
    ctx.clearRect(0, 0, this.W, this.H);
    if (!this.swing) return;
    this._c = null;
    const f = this.swing.frames[this.frame].kp;
    if (!this.hasPic) { this.scene(); this.mannequin(f); }
    else if (this.pics && this.showVideo) {
      const r = this.vrect(), im = this.pics.imgs[this.frame];
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.W, this.H);
      if (im.complete && im.naturalWidth) ctx.drawImage(im, r.x, r.y, r.w, r.h);
      for (let k = 1; k <= 6; k++) { const nx = this.pics.imgs[this.frame + k]; if (nx && !nx.complete) nx.decode?.().catch(() => { }); }
    }
    else if (!this.showVideo) { // skeleton only: keep the figure where it was in the picture
      if (this.onVideo) { ctx.fillStyle = this.c.bg || '#111'; ctx.fillRect(0, 0, this.W, this.H); const r = this.vrect(); ctx.strokeStyle = this.c.line; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); }
      else this.scene();
      this.mannequin(f);
    }
    this.overlays(f);
    this.drawShapes();
  }
  scene() {
    const ctx = this.ctx, c = this.c, W = this.W, H = this.H, studio = c.studio, outdoor = this.rec.mode === 'outdoor';
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (outdoor) { g.addColorStop(0, studio ? '#dfeef3' : '#0d1a22'); g.addColorStop(0.55, studio ? '#eef6f2' : '#10211c'); g.addColorStop(1, studio ? '#cfe5d6' : '#0b1a12'); }
    else { g.addColorStop(0, studio ? '#f7f8f8' : '#12171b'); g.addColorStop(0.6, studio ? '#f1f3f3' : '#151b1f'); g.addColorStop(1, studio ? '#e3e7e6' : '#0e1215'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // ground grid in perspective: lines parallel and perpendicular to the target line
    ctx.lineWidth = 1; ctx.strokeStyle = outdoor ? (studio ? '#9cc7a9' : '#1d3a2b') : (studio ? '#d3d9d8' : '#222b30');
    const ext = outdoor ? 3 : 1.6;
    for (let z = -1.2; z <= 2.01; z += 0.4) { this.seg3([-ext, 0, z], [ext, 0, z]); }
    for (let x = -ext; x <= ext + 0.01; x += 0.4) { this.seg3([x, 0, -1.2], [x, 0, 2]); }
    // target line / alignment stick
    const b = this.swing.ball;
    ctx.lineWidth = 3; ctx.strokeStyle = c.amber; ctx.globalAlpha = 0.7; this.seg3([-1.2, 0.005, b[2] + 0.12], [2.4, 0.005, b[2] + 0.12]); ctx.globalAlpha = 1;
    if (this.swing.hasClub) { const p = this.P(b); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0005'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(3, this.H * 0.009), 0, 7); ctx.fill(); ctx.stroke(); }
  }
  seg3(a, b) { const p = this.P(a), q = this.P(b); this.ctx.beginPath(); this.ctx.moveTo(p[0], p[1]); this.ctx.lineTo(q[0], q[1]); this.ctx.stroke(); }
  mannequin(f) {
    const ctx = this.ctx, k = Math.min(this.H / 2.5, this.W / 1.75) * this.overlay.s, studio = this.c.studio;
    const parts = BODY.filter(([a, b]) => f[a] && f[b]).map(([a, b, w]) => ({ a: f[a], b: f[b], w, d: (this.depth(f[a]) + this.depth(f[b])) / 2 }));
    parts.push({ head: true, a: f.head, d: this.depth(f.head) });
    if (f.club) parts.push({ club: true, a: f.hands, b: f.club, d: this.depth(f.club) - 0.2 });
    parts.sort((x, y) => y.d - x.d);
    ctx.lineCap = 'round';
    for (const p of parts) {
      if (p.head) { const q = this.P(p.a); ctx.fillStyle = studio ? '#b9c4c9' : '#4a5a62'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.105 * k, 0, 7); ctx.fill(); continue; }
      const A = this.P(p.a), B = this.P(p.b);
      if (p.club) { ctx.strokeStyle = studio ? '#26343a' : '#cfd8dc'; ctx.lineWidth = Math.max(2, k * 0.012); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.ellipse(B[0], B[1], k * 0.05, k * 0.025, Math.atan2(B[1] - A[1], B[0] - A[0]), 0, 7); ctx.fill(); continue; }
      const shade = Math.max(0, Math.min(1, (p.d - 1.5) / 4));
      ctx.strokeStyle = studio ? `hsl(200 10% ${72 - shade * 10}%)` : `hsl(200 12% ${34 - shade * 8}%)`;
      ctx.lineWidth = p.w * k; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    }
  }
  label(text, x, y, color) {
    const ctx = this.ctx; ctx.font = '600 13px Barlow, sans-serif';
    const w = ctx.measureText(text).width + 10;
    const X = Math.max(4, Math.min(this.W - w - 4, x)), Y = Math.max(4, Math.min(this.H - 24, y));
    ctx.fillStyle = this.c.studio ? '#ffffffe6' : '#0b1013d9'; ctx.beginPath(); ctx.roundRect(X, Y, w, 20, 5); ctx.fill();
    ctx.fillStyle = color; ctx.fillText(text, X + 5, Y + 14.5);
  }
  overlays(f) {
    const ctx = this.ctx, c = this.c, L = this.layers, ph = this.rec.phases, p1 = this.swing.frames[ph.P1].kp;
    const lw = this.c.studio ? 3.5 : 2.5;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (L.has('trace')) {
      const key = f.club ? 'club' : 'hands';
      ctx.strokeStyle = c.cyan; ctx.lineWidth = 2; ctx.globalAlpha = 0.85; ctx.beginPath();
      for (let i = ph.P1; i <= this.frame; i++) { const q = this.P(this.swing.frames[i].kp[key]); i === ph.P1 ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1]); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (L.has('plane') && this.swing.hasClub && p1.club) {
      // shaft plane at address extended, plus hand plane through the trail shoulder (classic two-line cone)
      const b = this.P(p1.club), h = this.P(p1.hands), s = this.P(p1.rSh);
      const ext = (a, q, t) => [a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t];
      ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
      ctx.strokeStyle = c.amber; ctx.beginPath(); ctx.moveTo(b[0], b[1]); const e1 = ext(b, h, 2.4); ctx.lineTo(e1[0], e1[1]); ctx.stroke();
      ctx.strokeStyle = c.red; ctx.beginPath(); ctx.moveTo(b[0], b[1]); const e2 = ext(b, s, 1.6); ctx.lineTo(e2[0], e2[1]); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (L.has('head')) {
      const h0 = this.P(p1.head), h = this.P(f.head), r = this.H * 0.055;
      const out = Math.abs(h[0] - h0[0]) > r * 0.9 || Math.abs(h[1] - h0[1]) > r * 0.9;
      ctx.strokeStyle = out ? c.red : c.green; ctx.lineWidth = 2; ctx.strokeRect(h0[0] - r, h0[1] - r, r * 2, r * 2);
      if (out) this.label('Head out of box', h0[0] + r + 4, h0[1] - r, c.red);
    }
    if (L.has('spine')) {
      const a = this.P(f.pelvis), b = this.P(f.neck), a0 = this.P(p1.pelvis), b0 = this.P(p1.neck);
      const ext = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      ctx.setLineDash([4, 5]); ctx.strokeStyle = c.mute; ctx.lineWidth = 2; ctx.beginPath(); const s0 = ext(a0, b0, -0.35), e0 = ext(a0, b0, 1.45); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(e0[0], e0[1]); ctx.stroke(); ctx.setLineDash([]);
      const d = this.spineDelta(f, p1);
      ctx.strokeStyle = this.rec.track && this.rec.angle === 'fo' ? c.cyan : Math.abs(d) > 8 ? c.red : Math.abs(d) > 4 ? c.amber : c.green; ctx.lineWidth = lw + 1;
      ctx.beginPath(); const s = ext(a, b, -0.35), e = ext(a, b, 1.45); ctx.moveTo(s[0], s[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
      if (this.rec.track && this.rec.angle === 'fo') this.label('Spine line', e[0] + 6, e[1] - 10, c.ink); // forward tilt points at the lens face-on
      else this.label(this.W < 330 ? `${this.spineFwd(f).toFixed(0)}° (${d >= 0 ? '+' : ''}${d.toFixed(0)})` : `Spine ${this.spineFwd(f).toFixed(0)}° (${d >= 0 ? '+' : ''}${d.toFixed(0)}° vs P1)`, e[0] + 6, e[1] - 10, ctx.strokeStyle);
    }
    if (L.has('lines')) {
      ctx.lineWidth = lw + 1;
      const seg = (a, b, col) => { const p = this.P(a), q = this.P(b); ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(p[0] - (q[0] - p[0]) * 0.4, p[1] - (q[1] - p[1]) * 0.4); ctx.lineTo(q[0] + (q[0] - p[0]) * 0.4, q[1] + (q[1] - p[1]) * 0.4); ctx.stroke(); };
      seg(f.rHip, f.lHip, c.amber); seg(f.rSh, f.lSh, c.cyan);
      const rot = (a, b) => Math.atan2(b[2] - a[2], b[0] - a[0]) * 180 / Math.PI;
      const sh = rot(f.rSh, f.lSh) - rot(p1.rSh, p1.lSh), hp = rot(f.rHip, f.lHip) - rot(p1.rHip, p1.lHip);
      const q = this.P(f.lSh);
      if (this.rec.track && this.rec.angle !== 'fo') this.label('Hips (amber) · shoulders (blue)', 6, this.H - 28, c.ink);
      else this.label(this.W < 330 ? `S ${sh.toFixed(0)}° H ${hp.toFixed(0)}° X ${(sh - hp).toFixed(0)}°` : `Shoulders ${sh.toFixed(0)}°  Hips ${hp.toFixed(0)}°  X ${(sh - hp).toFixed(0)}°`, 6, this.H - 28, c.ink);
      void q;
    }
    if (L.has('elbows') && f.lEl && f.rEl) {
      const a = this.P(f.lEl), b = this.P(f.rEl), gap = V.dist(f.lEl, f.rEl) * IN, g0 = V.dist(p1.lEl, p1.rEl) * IN;
      const col = gap - g0 > 3 ? c.red : gap - g0 > 1.5 ? c.amber : c.green;
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.setLineDash([]);
      this.label(`Elbows ${gap.toFixed(1)} in`, (a[0] + b[0]) / 2 + 8, (a[1] + b[1]) / 2 - 10, col);
    }
    if (L.has('skeleton')) {
      ctx.strokeStyle = c.bone; ctx.lineWidth = lw;
      if (c.studio) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 4; }
      for (const [a, b] of BONES) { if (!f[a] || !f[b]) continue; const p = this.P(f[a]), q = this.P(f[b]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      ctx.shadowBlur = 0;
      for (const k in f) { if (k === 'club' || k === 'hands' || k === 'mid') continue; const p = this.P(f[k]); ctx.fillStyle = c.joint; ctx.beginPath(); ctx.arc(p[0], p[1], c.studio ? 4 : 3.2, 0, 7); ctx.fill(); ctx.strokeStyle = c.bone; ctx.lineWidth = 1.5; ctx.stroke(); }
      if (f.club && this.video) { const p = this.P(f.hands), q = this.P(f.club); ctx.strokeStyle = c.amber; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    }
  }
  spineFwd(f) { return Math.atan2(f.neck[2] - f.pelvis[2], f.neck[1] - f.pelvis[1]) * 180 / Math.PI; }
  spineDelta(f, p1) { return this.spineFwd(f) - this.spineFwd(p1); }
  drawShapes() {
    const ctx = this.ctx, W = this.W, H = this.H;
    const all = this.pending ? [...this.shapes, this.pending] : this.shapes;
    for (const s of all) {
      const P = s.pts.map(p => [p[0] * W, p[1] * H]);
      ctx.strokeStyle = s.color; ctx.lineWidth = 3; ctx.setLineDash([]);
      ctx.beginPath();
      if (s.type === 'line') { ctx.moveTo(...P[0]); ctx.lineTo(...P[1]); ctx.stroke(); }
      else if (s.type === 'circle') { ctx.arc(P[0][0], P[0][1], Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), 0, 7); ctx.stroke(); }
      else if (s.type === 'angle') {
        // first drag = first arm (vertex at the start point); click = second arm
        ctx.moveTo(...P[1]); ctx.lineTo(...P[0]); if (P[2]) ctx.lineTo(...P[2]); ctx.stroke();
        if (P[2]) {
          const a1 = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]), a2 = Math.atan2(P[2][1] - P[0][1], P[2][0] - P[0][0]);
          let d = Math.abs(a2 - a1) * 180 / Math.PI; if (d > 180) d = 360 - d;
          ctx.beginPath(); ctx.arc(P[0][0], P[0][1], 26, Math.min(a1, a2), Math.max(a1, a2), Math.abs(a2 - a1) > Math.PI); ctx.stroke();
          this.label(`${d.toFixed(0)}°`, P[0][0] + 30, P[0][1] - 26, s.color);
        }
      } else if (s.type === 'cone') {
        const ex = (q, t = 3) => [P[0][0] + (q[0] - P[0][0]) * t, P[0][1] + (q[1] - P[0][1]) * t];
        ctx.moveTo(...P[0]); ctx.lineTo(...ex(P[1])); if (P[2]) { ctx.moveTo(...P[0]); ctx.lineTo(...ex(P[2])); }
        ctx.stroke();
        if (P[2]) { ctx.fillStyle = s.color + '22'; ctx.beginPath(); ctx.moveTo(...P[0]); ctx.lineTo(...ex(P[1])); ctx.lineTo(...ex(P[2])); ctx.closePath(); ctx.fill(); }
      }
    }
  }
}

// Small static thumbnail of a swing at a given frame (used in the vault feed)
export function thumb(canvas, swing, record, frameIdx) {
  const d = 2, w = canvas.clientWidth || 88, h = canvas.clientHeight || 96;
  canvas.width = w * d; canvas.height = h * d;
  const fake = { clientWidth: w, clientHeight: h };
  const s = Object.create(Stage.prototype);
  Object.assign(s, { cv: canvas, ctx: canvas.getContext('2d'), opts: { compact: true }, layers: new Set(), shapes: [], overlay: { dx: 0, dy: 0, s: 1 }, W: w, H: h, swing, rec: record, frame: frameIdx, cam: makeCamera(record.angle, record.mode === 'outdoor' ? 'range' : 'indoor') });
  s.ctx.setTransform(d, 0, 0, d, 0, 0); s.colors(); s.draw(); void fake;
}
