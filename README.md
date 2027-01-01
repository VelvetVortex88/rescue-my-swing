# Rescue My Swing

**Swing coach and analysis.** Record or upload a clip and get your swing measured, explained position by position, and a plan to fix it.

A golf swing analysis and training app that works like a biomechanics coach. It is a static web app: plain HTML, CSS and JavaScript modules, with no build step.

**Try it:** https://velvetvortex88.github.io/rescue-my-swing/

Open the link on a phone or computer, then record or upload a clip of your swing. Everything runs in your browser: your videos and swings stay on your device and are never uploaded. Because of that, clearing your browser data removes your saved swings, so use **Back up** in the Swing Vault to keep a copy. The first analysis downloads the pose tracker (about 25 MB).

## What it does

- **Capture**: three session modes (outdoor full swing, indoor with a club or training aid, indoor club-free air swing). Record in the app with a countdown and optional auto swing detection, or upload an MP4/MOV. A clip with several swings shows a picker: choose one, or analyze them all as separate swings. After each clip you confirm the camera view (down-the-line, face-on, 45°) and the session type.
- **Analyze**: P1–P8 segmentation (from hand positions when there is no club), a skeleton overlay, telestrator drawing tools and a frame-by-frame scrubber with slow playback.
- **Diagnose**: root-cause chains with a 1–10 severity, the P-position, cause → effect → ball flight, and one feel cue per fault. Club checks run only when a club is used.
- **Train**: multi-session plans for the #1 root fault, filterable for indoor/no-club or range, plus a searchable drill library.
- **Swing walkthrough**: every position, P1 to P8, described with what should happen, what was measured and a good / watch / work-on-it verdict per check (`js/engine/walkthrough.js`).
- **Swing Vault and Progress**: filterable swing history with a label per clip, the date it was filmed (read from the MP4/MOV file, `js/vision/meta.js`) and the date it was uploaded, sortable by either; coaching history, progress charts (by filmed date) and a practice streak.

## Real pose tracking

Uploaded or recorded clips are measured with Google's MediaPipe Pose Landmarker, running entirely in the browser: the video never leaves the device. The engine (v1.4.0, Apache-2.0) and the full pose model ship in `vendor/mediapipe/`, so the app works offline from its own files and sends nothing to other sites. They load the first time a clip is analyzed (about 25 MB).

How a clip becomes a swing (`js/vision/track.js`):

- **Find the swing** from hand height in the picture: quiet and low at address, highest at the top, fastest drop in the downswing, high and quiet at the finish. This works for slow-motion clips too. A quick pass at 8 samples a second finds the swing, then about 30 a second are taken around it.
- **Golfer frame** from the body at address: target = trail-to-lead hips and shoulders, up = the camera's up corrected for tilt using the legs, toward the ball = the side the hands and head hang over. If the hands at the top are on the "lead" side, the labels are mirrored (a left-hander, or the tracker swapping left and right from behind).
- **Hip travel** (sway, early extension): MediaPipe's 3D points are centred on the hips in every frame, so the hips' path in the picture is added back, scaled to metres by leg length.
- **Camera view** is detected from how wide the shoulders and hips look compared with the torso.
- **Turn** is measured face-on from how much shorter the shoulder and hip lines look in the picture, because the tracker's depth guess can miss a turn.

What each view can judge (one camera can't see depth toward the lens):

| View | Measured | Not judged (shown as "film … to check") |
| --- | --- | --- |
| Face-on | Turn, X-factor, sequencing, sway, reverse pivot, balance, arms, head | Early extension, reach, spine tilt |
| Down-the-line | Early extension, reach, spine tilt, arms, head | Turn, sequencing, sway, reverse pivot, balance |
| 45° | Most body checks | Turn and sequencing |

The club is not tracked yet, so club checks (plane, lag, shaft lean, face) are skipped for tracked clips. Posture curve is skipped because the tracker has no mid-spine point.

The simulated practice engine (`js/vision/mock.js`) is still there for the "Simulated swing" button, for sample data and as a fallback when a clip can't be tracked.

### Tests

`js/vision/track.js` was checked against simulated swings with known values, projected through a camera from each view (including squashed depth). Camera view and handedness were detected correctly in 48 of 48 swings with clean depth. Face-on turn came within about 3° even with squashed depth. It was also run on a real swing clip in Chromium, where address, top, impact and finish lined up with the video.

## Run locally

```sh
python3 -m http.server 8765
# open http://localhost:8765
```

Swings are kept in the browser (and in the user's account when the app runs inside Claude).

## Layout

| Path | Contents |
| --- | --- |
| `index.html`, `css/app.css` | App shell and styles (Range dark and Indoor Studio light looks) |
| `js/app.js` | Routing and startup |
| `js/store.js` | State and saving: one account document per swing, merged with a local cache |
| `js/data/` | Clubs, modes, angles, faults and drills |
| `js/engine/` | Phase detection, metrics, diagnostics, training plans |
| `js/vision/` | Pose providers (real tracking in `mediapipe.js` + `track.js`, simulated, LLM stub) and camera projection |
| `vendor/mediapipe/` | MediaPipe Tasks Vision 1.4.0 engine and pose model, with its licence and notices |
| `js/ui/` | Screens: capture/analyze, compare, vault, plan, progress, quick check |
