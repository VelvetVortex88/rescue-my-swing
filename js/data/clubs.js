// Club-specific context. Tolerances scale the diagnostic thresholds so a Driver setup
// (more spine tilt away from target, slightly wider stance) is not flagged as a fault
// that would be one with a wedge. During air swings the user picks a "club intent".

export const CLUBS = [
  { id: 'driver', name: 'Driver', shaft: 1.15, lie: 56, tilt: 12, swayTol: 1.25, spineTol: 1.15, ballFwd: 0.18, postureTol: 1.1 },
  { id: 'wood',   name: 'Fairway wood', shaft: 1.07, lie: 57, tilt: 9, swayTol: 1.15, spineTol: 1.1, ballFwd: 0.12, postureTol: 1.05 },
  { id: 'hybrid', name: 'Hybrid', shaft: 1.01, lie: 59, tilt: 7, swayTol: 1.1, spineTol: 1.05, ballFwd: 0.08, postureTol: 1 },
  { id: 'iron7',  name: '7-iron', shaft: 0.95, lie: 62, tilt: 5, swayTol: 1, spineTol: 1, ballFwd: 0.03, postureTol: 1 },
  { id: 'wedge',  name: 'Wedge', shaft: 0.9, lie: 64, tilt: 3, swayTol: 0.85, spineTol: 0.9, ballFwd: 0, postureTol: 0.95 },
];

export const clubById = id => CLUBS.find(c => c.id === id) || CLUBS[3];

export const MODES = [
  { id: 'outdoor', name: 'Outdoor full swing', short: 'Outdoor', hasClub: true, env: 'range',
    blurb: 'Club and ball. All body and club checks run.' },
  { id: 'indoor-club', name: 'Indoor with club or aid', short: 'Indoor + club', hasClub: true, env: 'indoor',
    blurb: 'High-ceiling room, short trainer or alignment stick. Body checks plus shaft checks.' },
  { id: 'indoor-free', name: 'Indoor club-free air swing', short: 'Club-free', hasClub: false, env: 'indoor',
    blurb: 'Empty hands, arms crossed or hands clasped. Pure pivot, posture and sequencing.' },
];
export const modeById = id => MODES.find(m => m.id === id) || MODES[0];

export const ANGLES = [
  { id: 'dtl', name: 'Down-the-line', short: 'DTL', checks: 'Swing plane, hand path, spine posture, hip depth, early extension' },
  { id: 'fo', name: 'Face-on', short: 'FO', checks: 'Sway and slide, weight shift, spine tilt, head stability, torso rotation' },
  { id: 'ob', name: 'Overhead / oblique 45°', short: '45°', checks: 'Shoulder-to-hip separation (X-Factor), trail elbow position' },
];
export const angleById = id => ANGLES.find(a => a.id === id) || ANGLES[0];

export const P_POSITIONS = [
  { id: 'P1', name: 'Address', look: 'Spine tilt, knee flex, natural arm hang' },
  { id: 'P2', name: 'Takeaway', look: 'Lead arm and hands at hip height' },
  { id: 'P3', name: 'Mid-backswing', look: 'Lead arm parallel to the ground' },
  { id: 'P4', name: 'Top', look: 'Shoulder turn, hip turn, elbow spacing' },
  { id: 'P5', name: 'Transition', look: 'Lower-body initiation, weight shift' },
  { id: 'P6', name: 'Delivery', look: 'Trail elbow tucked, hands at hip height' },
  { id: 'P7', name: 'Impact', look: 'Lead hip cleared, chest open, spine angle held' },
  { id: 'P8', name: 'Finish', look: 'Weight on lead side, chest facing target' },
];

export const MISSES = [
  { id: 'slice', name: 'Slice' }, { id: 'hook', name: 'Hook' }, { id: 'push', name: 'Push' },
  { id: 'pull', name: 'Pull' }, { id: 'fat', name: 'Fat' }, { id: 'thin', name: 'Thin' },
  { id: 'top', name: 'Topped' }, { id: 'shank', name: 'Shank' }, { id: 'popup', name: 'Pop-up' },
  { id: 'short', name: 'Short / weak' },
];
