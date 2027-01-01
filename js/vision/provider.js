// Vision provider registry: the single seam between the app and any pose engine.
//
// A provider implements:
//   id, name, isAvailable(): boolean
//   analyze({ video, seed, mode, club, freeStyle, angle, onProgress }) -> Promise<{
//     frames: [{ t: seconds, kp: { head, neck, mid, pelvis, lSh, rSh, lEl, rEl, lWr, rWr, hands,
//                                   lHip, rHip, lKn, rKn, lAn, rAn, lToe, rToe, club? } }],
//     fps, duration, ball: [x,y,z], hasClub, world: true, synthetic: boolean }>
// Keypoints are WORLD coordinates in metres for a right-handed golfer:
//   x toward the target, y up, z toward the ball line (golfer faces +z).
// For a left-handed golfer, mirror x before returning. Everything downstream
// (phase detection, metrics, root-cause engine, overlays) consumes only this format.
import { MockProvider } from './mock.js';
import { MediaPipeProvider } from './mediapipe.js';
import { LLMProvider } from './llm.js';

const providers = [MockProvider, MediaPipeProvider, LLMProvider];
let active = 'mock';

export const listProviders = () => providers.map(p => ({ id: p.id, name: p.name, available: p.isAvailable() }));
export const setProvider = id => { if (providers.some(p => p.id === id && p.isAvailable())) active = id; return active; };
export const getProvider = () => providers.find(p => p.id === active) || MockProvider;
export const registerProvider = p => { providers.push(p); };
