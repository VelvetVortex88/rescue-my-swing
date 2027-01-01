// Small 3D vector toolkit + seeded RNG + spline helpers.
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  // rotate around the vertical (y) axis; positive = backswing direction for a right-hander
  rotY: (v, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]; },
  angle: (a, b) => { const d = V.dot(V.norm(a), V.norm(b)); return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI; },
};
export const D2R = Math.PI / 180, R2D = 180 / Math.PI, IN = 39.37;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function rng(seed) {
  let s = (typeof seed === 'string' ? hash(seed) : seed) >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// Catmull-Rom through keyframes [{t, v}] (v is a number). Clamped at ends.
export function spline(keys, t) {
  if (t <= keys[0].t) return keys[0].v;
  const n = keys.length;
  if (t >= keys[n - 1].t) return keys[n - 1].v;
  let i = 0; while (i < n - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  if (k1.v === k2.v) return k1.v;
  const u = (t - k1.t) / (k2.t - k1.t);
  const m1 = (k2.v - k0.v) / ((k2.t - k0.t) || 1) * (k2.t - k1.t);
  const m2 = (k3.v - k1.v) / ((k3.t - k1.t) || 1) * (k2.t - k1.t);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * k1.v + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * k2.v + (u3 - u2) * m2;
}

// Two-bone IK: returns elbow position for shoulder S, hand H, segment lengths a, b, pole direction.
export function ik(S, H, a, b, pole) {
  const d = Math.min(V.dist(S, H), a + b - 1e-4);
  const dir = V.norm(V.sub(H, S));
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  let p = V.sub(pole, V.mul(dir, V.dot(pole, dir)));
  if (V.len(p) < 1e-6) p = [0, -1, 0];
  p = V.norm(p);
  return V.add(V.add(S, V.mul(dir, x)), V.mul(p, h));
}
