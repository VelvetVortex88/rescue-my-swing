// When was a clip shot? Read from the video file itself, without uploading it anywhere.
// MP4 / MOV (iPhone, Android, most cameras) keep it in the 'moov' box:
//   - Apple's com.apple.quicktime.creationdate: local time with its time zone (best)
//   - an ISO date in the user data (some Android phones and editors)
//   - mvhd creation_time: seconds since 1904, UTC (often 0 or the export time)
// Falls back to the file's own date when that is clearly older than now.
const EPOCH_1904 = 2082844800;

const valid = ms => Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1) && ms < Date.now() + 864e5;

async function readBytes(blob, start, len) { return new Uint8Array(await blob.slice(start, start + len).arrayBuffer()); }

async function findMoov(blob) {
  let pos = 0;
  for (let i = 0; i < 64 && pos + 8 <= blob.size; i++) {
    const h = await readBytes(blob, pos, 16), dv = new DataView(h.buffer);
    let size = dv.getUint32(0), head = 8;
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (size === 1) { size = Number(dv.getBigUint64(8)); head = 16; } else if (size === 0) size = blob.size - pos;
    if (size < head) return null;
    if (type === 'moov') return size > 32e6 ? null : readBytes(blob, pos, size);
    pos += size;
  }
  return null;
}

function parseIsoWithZone(s) {
  // "2026-12-20T15:10:22-0800" -> "...-08:00" so Date understands it
  const m = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)([+-]\d{2}):?(\d{2})$|^(.+Z)$/);
  if (!m) return NaN;
  return Date.parse(m[4] || `${m[1]}${m[2]}:${m[3]}`);
}

export async function readCaptureDate(file) {
  try {
    const moov = await findMoov(file);
    if (moov) {
      const text = new TextDecoder('latin1').decode(moov);
      // dates written as text: Apple creationdate, ©day and similar
      const iso = [...text.matchAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})/g)].map(m => parseIsoWithZone(m[0])).find(valid);
      if (iso) return { at: iso, source: 'video' };
      const i = text.indexOf('mvhd');
      if (i > 0) {
        const dv = new DataView(moov.buffer, moov.byteOffset + i + 4);
        const secs = dv.getUint8(0) === 1 ? Number(dv.getBigUint64(4)) : dv.getUint32(4);
        const ms = (secs - EPOCH_1904) * 1000;
        if (valid(ms)) return { at: ms, source: 'video' };
      }
    }
  } catch { /* not an MP4/MOV we can read */ }
  if (file.lastModified && valid(file.lastModified) && Date.now() - file.lastModified > 120000) return { at: file.lastModified, source: 'file' };
  return null;
}
