// Virtual camera rigs for the three tagged angles. Indoor rigs sit closer with a wider
// lens (more perspective), matching a living-room setup.
import { V } from '../engine/math.js';

const RIGS = {
  fo:  { eye: [0, 1.0, 1], look: [0, 0.95, 0.2] },
  dtl: { eye: [-1, 1.05, 0.42], look: [0, 0.9, 0.42] },
  ob:  { eye: [-0.62, 1.55, 0.72], look: [0, 0.85, 0.25] },
};
export const CAM_DIST = { range: 4.2, indoor: 2.5 };

export function makeCamera(angle = 'dtl', env = 'range') {
  const rig = RIGS[angle] || RIGS.dtl, D = CAM_DIST[env] || 4.2;
  const dir = V.norm(V.sub(rig.eye, rig.look));
  const eye = V.add(rig.look, V.mul(dir, D));
  const f = V.norm(V.sub(rig.look, eye));
  const r = V.norm(V.cross(f, [0, 1, 0]));
  const u = V.cross(r, f);
  const depth0 = V.dist(eye, rig.look);
  return {
    angle, env, eye,
    project(p) {
      const d = V.sub(p, eye);
      const z = V.dot(d, f) || 1e-3;
      return [V.dot(d, r) / z * depth0, V.dot(d, u) / z * depth0, z];
    },
  };
}
