// Frame-by-frame pictures for tracked swings. The tracker measures the body on particular
// video frames; keeping a small JPEG of each of those frames lets the analyzer show exactly the
// picture each skeleton came from. Phones are unreliable at jumping to an exact time in a video
// (recordings made in the browser especially), which left the video and skeleton out of step.
const LONG_SIDE = 640, QUALITY = 0.72;

let cv = null;
export async function grabFrame(v) {
  const s = Math.min(1, LONG_SIDE / Math.max(v.videoWidth, v.videoHeight));
  const w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
  cv ||= document.createElement('canvas');
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  cv.getContext('2d').drawImage(v, 0, 0, w, h);
  return new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', QUALITY));
}

const once = (el, ev, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(ev)), ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });

// For swings tracked before frames were kept: seek to each tracked time and take the picture.
export async function extractFrames(blob, times, onProgress = () => { }) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(blob);
  try {
    await once(v, 'loadeddata', 15000);
    try { await v.play(); v.pause(); } catch { }
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; try { await once(v, 'seeked', 5000); } catch { } }
    const blobs = [];
    for (let i = 0; i < times.length; i++) {
      v.currentTime = times[i];
      await once(v, 'seeked', 4000);
      blobs.push(await grabFrame(v));
      onProgress((i + 1) / times.length);
    }
    return { w: v.videoWidth, h: v.videoHeight, blobs };
  } finally { URL.revokeObjectURL(v.src); }
}

// Stored blobs -> images the stage can draw (decoded by the browser as they are needed).
export function frameImages(fr) {
  if (!fr?.blobs?.length) return null;
  const imgs = fr.blobs.map(b => { const i = new Image(); i.decoding = 'async'; i.src = URL.createObjectURL(b); return i; });
  return { w: fr.w, h: fr.h, imgs, free() { imgs.forEach(i => URL.revokeObjectURL(i.src)); } };
}
