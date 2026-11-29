# Revive Movement Score: project notes

iPad web app for Revive Fitness & Lifestyle (Calgary). It runs an overhead squat movement assessment for the 55+ "Longevity" offer: the camera tracks the client, the app scores the movement out of 100, and it shows a client-facing report with a body map. Owner: Zorig Bayar (coach). Hosted on GitHub Pages: https://zbtraining.github.io/movementapp/

## Working with Zorig
- Build step by step with him. Bring decisions to him and don't hand over big finished changes he hasn't seen.
- Signal over noise: only raise what moves the goal.
- He knows movement, not code. Explain in plain words.

## Files
- `index.html`: all screens (home, capture, review/report) and all CSS.
- `app.js`: camera, pose tracking (MediaPipe Tasks Vision), capture state machine, tempo voice count, review/report rendering, export, settings, diagnostics.
- `scoring.js`: pure scoring engine (rubric v1.2). No DOM. Runs in Node for tests.
- `RUBRIC.md`: the scoring rules, agreed with Zorig. Change only with his sign-off, and log changes there.
- `fonts/` (self-hosted Playfair Display, DM Sans, Anton, Pinyon Script) and `brand/revive-mark.png` (the Revive Y mark, from the brand vision deck).
- `vendor/`: `@mediapipe/tasks-vision` 1.2.3 bundle and wasm (self-hosted). `models/`: pose_landmarker lite and full.

## Protocol (agreed)
- iPad portrait on a tripod at hip height, about 3 m away, taped tripod and foot marks.
- Feet shoulder width, toes out 15–20°, arms overhead in a V.
- Tempo 3 s down, 1 s hold, 2 s up, 3 reps. Front view first, then turn left so the right side faces the camera.
- Standard distance is calibrated once per room (Settings).

## Hard-won iPad facts (do not regress)
- `requestVideoFrameCallback` never fires for live camera video in iPad Safari. Use the capped rAF loop plus the watchdog timer.
- iPad Safari can pause the camera `<video>` when speech or audio plays. The `pause` listener resumes it.
- The tempo count runs on its own `setInterval` clock, not on camera frames.
- The GPU delegate froze on iPad. Default is CPU on iOS (`IS_IOS`), with auto-fallback to CPU on errors or frozen results.
- Tracker input is a downscaled canvas (384 px). The iPad Air (iOS 26.5) reaches about 28 fps.
- iPadOS Safari reports a Mac user agent. Detect iPad via `maxTouchPoints`.

## Scoring notes
- Reps are found from the hip path. Feet positions come from the standing frames before each rep (the tracker loses the feet at depth in the front view).
- Knee tracking is judged only in the lower half of each rep. Hip and shoulder tilt are measured relative to the client's own standing tilt.
- Stability thresholds (0.6% / 2.0% of height) are provisional, to be tuned after real clients.
- Reference results for Zorig: phone video 92, PC 90, iPad 83. Consistent faults: left knee pushes out, arms drift forward.

## Testing
- Headless Chrome with a fake camera: `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=<file.y4m>` (convert a squat video with ffmpeg to y4m at 360x640, 20 fps). Serve the folder with `python3 -m http.server`.
- `scoring.js` can be run in Node against exported `*_landmarks.json` files (`views.front` / `views.side`).

## Roadmap
- Stage 3: save clients on the iPad, with history and a re-test before/after comparison (e.g. Week 0 → Week 6).
- Branding done (v2.1, Nov 28, 2026) from the Revive Brand Vision deck: deep greens lead (Forest #152411, Country #002913, Club #21301B), Mist/Pale Sage neutrals, Sage #69866A and Sand #F9E4C6 accents; Playfair Display headlines with one italic word, DM Sans Light body, Anton for big numbers, Pinyon Script for the signature line; lowercase headlines; tracked small caps eyebrows.
- Tune stability thresholds with real clients. Confirm shift direction with Zorig.
