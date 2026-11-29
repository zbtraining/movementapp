// Revive Movement Score — stage 1: capture
import { FilesetResolver, PoseLandmarker } from './vendor/vision_bundle.mjs';
import { scoreAssessment } from './scoring.js';

const $ = id => document.getElementById(id);
const VERSION = '2.1';

// ---------- settings (kept on this iPad) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('rms.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('rms.' + k, JSON.stringify(v)); } catch {} }
};
const S = {
  facing: store.get('facing', 'user'),   // 'user' = front camera (client sees themselves)
  target: store.get('target', 0.55),     // nose-to-heel height as a fraction of frame height
  tol: 0.15   // ±15% of the calibrated body size (≈ ±45 cm at 3 m); the tape marks do the fine work
};

// ---------- tempo protocol: 3 down, 1 hold, 2 up, 2 s reset ----------
const REPS = 3, COUNTDOWN = 3000, DOWN = 3000, HOLD = 1000, UP = 2000, RESET = 2000;
const REP_LEN = DOWN + HOLD + UP;
function buildTimeline() {
  const t = [];
  t.push({ at: 0, say: 'Ready', big: '3' }, { at: 1000, beep: 1, big: '2' }, { at: 2000, beep: 1, big: '1' });
  for (let r = 0; r < REPS; r++) {
    const o = COUNTDOWN + r * (REP_LEN + RESET);
    t.push({ at: o, say: 'Down', big: 'DOWN', phase: 'down', rep: r + 1 },
      { at: o + 1000, beep: 1, big: '2' }, { at: o + 2000, beep: 1, big: '3' },
      { at: o + DOWN, say: 'Hold', big: 'HOLD', phase: 'hold', rep: r + 1 },
      { at: o + DOWN + HOLD, say: 'Up', big: 'UP', phase: 'up', rep: r + 1 },
      { at: o + DOWN + HOLD + 1000, beep: 1, big: '2' },
      { at: o + REP_LEN, say: r < REPS - 1 ? '' : 'Relax', big: r < REPS - 1 ? '' : '✓', phase: 'stand', rep: r + 1 });
  }
  const end = COUNTDOWN + REPS * REP_LEN + (REPS - 1) * RESET + 800;
  t.push({ at: end, end: true });
  return t;
}

// ---------- audio ----------
let ac = null;
function unlockAudio() {
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch {}
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
}
function beep(freq = 880, ms = 120) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = freq; g.gain.setValueAtTime(0.0001, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.4, ac.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + ms / 1000);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + ms / 1000 + 0.02);
}
function say(text) {
  if (!text) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; u.volume = 1; speechSynthesis.speak(u); } catch { beep(660, 200); }
}

// ---------- pose tracker ----------
let landmarker = null, delegateUsed = '';
S.model = store.get('model', 'lite');   // 'lite' = fast live tracking; 'full' = more accurate, heavier
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
S.delegate = store.get('delegate', 'auto');   // auto = CPU on iPad/iPhone (Safari's GPU path freezes), GPU elsewhere
let files = null, switching = false, errCount = 0, lastErr = '', sameCount = 0, prevKey = '';
async function createTracker(d, exact = false) {
  const opts = d => ({ baseOptions: { modelAssetPath: `./models/pose_landmarker_${S.model}.task`, delegate: d }, runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  if (d === 'GPU') {
    try { landmarker = await PoseLandmarker.createFromOptions(files, opts('GPU')); delegateUsed = 'GPU'; return; }
    catch (e) { if (exact) throw e; console.warn('GPU failed, using CPU', e); }
  }
  landmarker = await PoseLandmarker.createFromOptions(files, opts('CPU')); delegateUsed = 'CPU';
}
async function loadTracker() {
  files = await FilesetResolver.forVisionTasks('./vendor/wasm');
  const want = S.delegate === 'auto' ? (IS_IOS ? 'CPU' : 'GPU') : S.delegate;
  await createTracker(want);
}
// if the GPU path errors or freezes mid-test, rebuild the tracker on CPU without stopping the test
async function fallbackToCPU(reason) {
  if (switching || delegateUsed === 'CPU') return;
  switching = true; lastErr = 'switched to CPU: ' + reason;
  try { const old = landmarker; landmarker = null; try { old.close(); } catch {} await createTracker('CPU'); }
  finally { switching = false; errCount = 0; sameCount = 0; }
}

// ---------- geometry helpers (normalized image coords, y down) ----------
const vis = (p, v = 0.5) => p && p.visibility > v && p.x > 0.005 && p.x < 0.995 && p.y > 0.005 && p.y < 0.995;
const avg = (...xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function bodySize(lm) { return avg(lm[29].y, lm[30].y) - lm[0].y; }             // nose → heels
function sideScore(lm) { return Math.abs(lm[11].x - lm[12].x) / Math.max(bodySize(lm), 1e-3); }
function rightToCamera(lm) {
  const r = avg(lm[12].visibility, lm[24].visibility, lm[26].visibility, lm[28].visibility);
  const l = avg(lm[11].visibility, lm[23].visibility, lm[25].visibility, lm[27].visibility);
  return r >= l - 0.05;
}
function armsUp(lm) { return lm[15].y < lm[0].y && lm[16].y < lm[0].y; }

// Position check → { ok, msg }
function checkPosition(lm, view) {
  if (!lm) return { ok: false, msg: 'Step onto the foot marks' };
  const need = view === 'front' ? [0, 11, 12, 23, 24, 27, 28, 29, 30, 31, 32] : [0, 12, 24, 26, 28, 30, 32];
  if (!need.every(i => vis(lm[i]))) return { ok: false, msg: 'Whole body in view, please' };
  const size = bodySize(lm), ss = sideScore(lm);
  if (view === 'front' && ss < 0.12) return { ok: false, msg: 'Face the camera' };
  if (view === 'side') {
    if (ss > 0.08) return { ok: false, msg: 'Turn to your left' };
    if (!rightToCamera(lm)) return { ok: false, msg: 'Turn around — right side to the camera' };
  }
  if (size > S.target * (1 + S.tol)) return { ok: false, msg: 'Step back to the marks' };
  if (size < S.target * (1 - S.tol)) return { ok: false, msg: 'Step forward to the marks' };
  const hx = avg(lm[23].x, lm[24].x);
  if (hx < 0.3 || hx > 0.7) return { ok: false, msg: 'Move to the centre mark' };
  const wristsOk = view === 'front' ? vis(lm[15], 0.3) && vis(lm[16], 0.3) && armsUp(lm) : vis(lm[16], 0.3) && lm[16].y < lm[0].y;
  if (!wristsOk) return { ok: false, msg: 'Raise your arms into a V', almost: true };
  return { ok: true, msg: 'Hold still…' };
}

// ---------- camera + main loop ----------
const video = $('video'), ov = $('ov'), ctx = ov.getContext('2d');
let stream = null, running = false, lastVT = -1, cur = null, curWorld = null;
let onFrame = null; // per-frame hook used by the capture state machine

async function openCamera() {
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: S.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
  video.srcObject = stream; await video.play();
  const m = S.facing === 'user'; video.classList.toggle('mirror', m); ov.classList.toggle('mirror', m);
}
function closeCamera() { running = false; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }

function fitOverlay() {
  const r = video.getBoundingClientRect();
  const k = Math.min(1, 720 / Math.max(video.videoWidth, 1));
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
  ov.style.width = r.width + 'px'; ov.style.height = r.height + 'px';
}
const BONES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,29],[29,31],[27,31],[28,30],[30,32],[28,32]];
function draw(lm, good) {
  fitOverlay(); ctx.clearRect(0, 0, ov.width, ov.height);
  if (!lm) return;
  const W = ov.width, H = ov.height, lw = Math.max(3, W / 220);
  ctx.lineWidth = lw; ctx.strokeStyle = good ? '#F9E4C6' : 'rgba(216,224,216,.85)'; ctx.fillStyle = good ? '#F9E4C6' : '#ECECEE';
  for (const [a, b] of BONES) { if (lm[a].visibility < .3 || lm[b].visibility < .3) continue;
    ctx.beginPath(); ctx.moveTo(lm[a].x * W, lm[a].y * H); ctx.lineTo(lm[b].x * W, lm[b].y * H); ctx.stroke(); }
  for (let i = 11; i < 33; i++) if (lm[i].visibility > .3) { ctx.beginPath(); ctx.arc(lm[i].x * W, lm[i].y * H, lw * 1.3, 0, 7); ctx.fill(); }
}

const small = document.createElement('canvas'), sctx = small.getContext('2d');
S.input = store.get('input', 'canvas');   // 'canvas' = shrunk copy of the frame; 'video' = full camera frame
S.inSize = store.get('inSize', 384);      // longest side of the shrunk copy, px
let stats = { calls: 0, unique: 0, errs: 0, last: '' }, noFallback = false;
let fpsT = [], fpsShown = 0;
function processFrame() {
  const ts = performance.now(); lastProc = ts;
  if (!landmarker || switching) { if (onFrame) onFrame(ts); return; }
  // feed the tracker a small copy of the frame (max 640 px): same landmarks, far less work
  let src = video;
  if (S.input === 'canvas') {
    const k = Math.min(1, S.inSize / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
    sctx.drawImage(video, 0, 0, w, h); src = small;
  }
  stats.calls++;
  fpsT.push(ts); while (fpsT.length && ts - fpsT[0] > 1000) fpsT.shift();
  if (ts - fpsShown > 500) { fpsShown = ts; $('fps').textContent = `${fpsT.length} fps · ${S.model} · ${delegateUsed}${lastErr ? ' · ' + lastErr : ''}`; }
  try {
    landmarker.detectForVideo(src, ts, res => {
      cur = res.landmarks && res.landmarks[0] ? res.landmarks[0].map(p => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 0 })) : null;
      curWorld = res.worldLandmarks && res.worldLandmarks[0] ? res.worldLandmarks[0].map(p => [p.x, p.y, p.z]) : null;
    });
    errCount = 0;
    // frozen-result check: identical landmarks for ~1.5 s while the camera keeps running
    const key = cur ? cur[0].x.toFixed(5) + cur[0].y.toFixed(5) + cur[24].y.toFixed(5) : '';
    if (key && key !== prevKey) stats.unique++;
    sameCount = key && key === prevKey ? sameCount + 1 : 0; prevKey = key;
    if (!noFallback && sameCount > 45 && delegateUsed === 'GPU') fallbackToCPU('frozen results');
  } catch (e) {
    console.warn(e); errCount++; stats.errs++; lastErr = String(e && e.message || e).slice(0, 60); stats.last = lastErr;
    if (!noFallback && errCount >= 3 && delegateUsed === 'GPU') fallbackToCPU('errors');
  }
  if (onFrame) onFrame(ts);
}
// iPad Safari can pause the live camera element when the voice count plays: resume it straight away
video.addEventListener('pause', () => { if (running) video.play().catch(() => {}); });
let lastProc = 0, watchdog = null;
function startWatchdog() {
  clearInterval(watchdog);
  watchdog = setInterval(() => {
    if (!running) { clearInterval(watchdog); return; }
    if (video.paused) video.play().catch(() => {});
    // if animation frames stall (e.g. screen busy), keep tracking from a timer
    if (performance.now() - lastProc > 250 && video.readyState >= 2) processFrame();
  }, 100);
}
// Frame pump: requestAnimationFrame, capped at ~33 tracker runs per second.
// (requestVideoFrameCallback does not fire for live camera video in iPad Safari, so it is not used.)
function loop() {
  if (!running) return;
  const now = performance.now();
  if (video.readyState >= 2 && now - lastProc >= 30) processFrame();
  requestAnimationFrame(loop);
}

// ---------- capture state machine ----------
const VIEWS = { front: 'Front view', side: 'Right side view' };
let session = null;
const ui = {
  msg(t, good) { $('msg').textContent = t; $('msg').classList.toggle('good', !!good); $('msg').style.display = t ? '' : 'none'; },
  big(t) { $('big').textContent = t || ''; },
  rep(t) { $('repl').textContent = t || ''; },
  rec(on) { $('rec').classList.toggle('on', on); }
};

function pickMime() {
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'])
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

function captureView(view) {
  return new Promise((resolve, reject) => {
    $('viewlbl').textContent = VIEWS[view];
    $('sub').textContent = view === 'front' ? 'Face the camera on the foot marks' : 'Turn to your left — right side to the camera';
    ui.big(''); ui.rep(''); ui.rec(false);
    say(view === 'front' ? 'Face the camera and raise your arms into a V' : 'Turn to your left, and raise your arms into a V');
    let okSince = 0, phase = 'position', rec = null, chunks = [], t0 = 0, tl = null, ti = 0, frames = [], markers = [], curPhase = 'countdown', curRep = 0;
    session.cancel = () => { done = true; clearInterval(clock); onFrame = null; if (rec && rec.state !== 'inactive') rec.stop(); reject(new Error('cancel')); };

    onFrame = (ts) => {
      const lm = cur;
      if (phase === 'position') {
        const c = checkPosition(lm, view);
        draw(lm, c.ok); ui.msg(c.msg, c.ok);
        if (c.ok) { okSince = okSince || ts; if (ts - okSince > 1500) start(ts); } else okSince = 0;
        return;
      }
      // recording phase
      draw(lm, true);
      const t = ts - t0;
      frames.push([Math.round(t), lm ? lm.map(p => [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4), +p.visibility.toFixed(3)]) : null,
        curWorld ? curWorld.map(p => p.map(v => +v.toFixed(4))) : null]);
    };
    // tempo clock: runs on its own timer so the count never stalls, even if camera frames pause
    function tick() {
      if (phase !== 'recording' || done) return;
      const t = performance.now() - t0;
      while (ti < tl.length && t >= tl[ti].at) {
        const e = tl[ti++];
        if (e.end) { finish(); return; }
        if (e.say) say(e.say); else if (e.beep) beep();
        if (e.big !== undefined) ui.big(e.big);
        if (e.phase) { curPhase = e.phase; curRep = e.rep; markers.push({ t: Math.round(e.at), rep: e.rep, phase: e.phase });
          ui.rep(e.phase === 'stand' ? '' : `Rep ${e.rep} of ${REPS}`); }
      }
    }
    let done = false, clock = null;

    function start(ts) {
      phase = 'recording'; ui.msg(''); ui.rec(true);
      const mime = pickMime();
      try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined); }
      catch { rec = new MediaRecorder(stream); }
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.start(500);
      t0 = ts; tl = buildTimeline(); ti = 0;
      clock = setInterval(tick, 40);
    }
    function finish() {
      done = true; clearInterval(clock); onFrame = null; ui.rec(false); ui.big(''); ui.rep('');
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType || 'video/mp4' });
        resolve({ view, blob, mime: blob.type, frames, markers,
          size: { w: video.videoWidth, h: video.videoHeight }, protocol: { REPS, COUNTDOWN, DOWN, HOLD, UP, RESET } });
      };
      rec.stop();
    }
  });
}

async function runCapture(views) {
  show('cap'); ui.msg('Starting camera…');
  try { await openCamera(); } catch (e) { ui.msg('Camera blocked — allow camera access in Safari settings'); return; }
  running = true; lastVT = -1; loop(); startWatchdog();
  try {
    for (const v of views) {
      session.views[v] = await captureView(v);
      if (v === 'front' && views.includes('side')) { ui.msg('Great. Now turn to your left', true); say('Great. Now turn to your left'); await wait(2500); }
    }
  } catch (e) { closeCamera(); if (e.message === 'cancel') { show(session.views.front || session.views.side ? 'review' : 'home'); if (session.views.front || session.views.side) renderReview(); } return; }
  closeCamera(); say('All done'); renderReview(); show('review');
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- review + export ----------
function quality(v) {
  if (!v) return '';
  const f = v.frames, dur = f.length ? f[f.length - 1][0] / 1000 : 0, tracked = f.filter(x => x[1]).length;
  const fps = dur ? f.length / dur : 0, pct = f.length ? tracked / f.length * 100 : 0;
  const row = (k, val, ok) => `<div class="stat"><span>${k}</span><b class="${ok ? 'ok' : 'bad'}">${val}</b></div>`;
  return row('Body tracked', pct.toFixed(0) + '% of frames', pct > 95) + row('Tracking speed', fps.toFixed(0) + ' fps', fps >= 20) + row('Length', dur.toFixed(1) + ' s', dur > 20);
}
const urls = [];
function renderReview() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls.length = 0;
  $('revTitle').textContent = session.client || 'Capture complete';
  $('revSub').textContent = 'Movement assessment · ' + new Date(session.date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  for (const [k, el, q] of [['front', 'vFront', 'qFront'], ['side', 'vSide', 'qSide']]) {
    const v = session.views[k];
    if (v) { const u = URL.createObjectURL(v.blob); urls.push(u); $(el).src = u; } else $(el).removeAttribute('src');
    $(q).innerHTML = v ? quality(v) : '<p class="mute">Not captured yet.</p>';
  }
  renderReport();
}

// ---------- client-facing report ----------
const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COL = { good: '#9DBB98', work: '#E9C58F', focus: '#D98B6F' };
function rating(n) { return n >= 85 ? 'moving <em>well.</em>' : n >= 70 ? 'a solid base, <em>room to grow.</em>' : n >= 50 ? 'clear areas <em>to work on.</em>' : 'plenty of room <em>to gain.</em>'; }
function renderReport() {
  const ok = session.views.front && session.views.side;
  for (const id of ['report', 'report2', 'detailsBox']) $(id).style.display = ok ? '' : 'none';
  if (!ok) { session.score = null; return; }
  let r;
  try { r = scoreAssessment(session.views); } catch (e) { reportError('scoring: ' + e.message); return; }
  session.score = r;
  if (!r.reps.front || !r.reps.side) {
    $('scoreNum').textContent = '–'; $('rating').textContent = `Couldn't find the squats in the ${!r.reps.front ? 'front' : 'side'} view — please redo it.`;
    $('cats').innerHTML = ''; $('report2').style.display = 'none'; $('detailsBox').style.display = 'none'; return;
  }
  $('scoreNum').textContent = r.total; $('rating').innerHTML = rating(r.total);
  const C = 2 * Math.PI * 54, ring = $('ringVal');
  ring.style.strokeDasharray = C; ring.style.strokeDashoffset = C; requestAnimationFrame(() => requestAnimationFrame(() => ring.style.strokeDashoffset = C * (1 - r.total / 100)));
  $('cats').innerHTML = ['Mobility', 'Stability', 'Posture', 'Symmetry'].map(k => { const c = r.cats[k];
    return `<div class="cat"><div class="top"><span>${k.toLowerCase()}</span><span>${c.pts.toFixed(0)} / ${c.max}</span></div><div class="bar"><i style="width:${(c.pts / c.max * 100).toFixed(1)}%"></i></div></div>`; }).join('');
  $('bodymap').innerHTML = bodyMap(r);
  $('focusList').innerHTML = r.focus.length ? r.focus.map(f => `<li>${esc(f.text)}</li>`).join('') : '<li>No major issues found — keep moving like this.</li>';
  let lastCat = '';
  $('details').innerHTML = '<table class="dt"><tr><th>Checkpoint</th><th class="n">Measured</th><th class="n">Points</th></tr>' + r.checkpoints.map(c => {
    const head = c.cat !== lastCat ? `<tr class="cat"><td colspan="3">${c.cat} · ${r.cats[c.cat].pts.toFixed(1)} / ${r.cats[c.cat].max}</td></tr>` : ''; lastCat = c.cat;
    return head + `<tr><td>${esc(c.label)}${c.note ? ` <span class="mute">(${esc(c.note)})</span>` : ''}</td><td class="n">${c.measured ? c.value.toFixed(1) : '–'} <span class="mute">${esc(c.unit)}</span></td><td class="n">${c.pts.toFixed(1)} / ${c.max}</td></tr>`;
  }).join('') + `</table><p class="mute" style="font-size:13px">Rubric v${r.rubric} · reps found: front ${r.reps.front}, side ${r.reps.side}</p>`;
}
// front-facing figure, arms in a V. Client's left side is drawn on the viewer's right (mirror of the client).
function bodyMap(r) {
  const st = k => COL[(r.regions[k] || {}).status || 'good'];
  const kL = COL[r.kneeSide.L], kR = COL[r.kneeSide.R];
  const P = { shR: [80, 82], shL: [128, 82], hdR: [46, 14], hdL: [162, 14], core: [104, 118], hipR: [90, 158], hipL: [118, 158], knR: [84, 214], knL: [124, 214], anR: [86, 270], anL: [122, 270] };
  const line = (a, b) => `<line x1="${P[a][0]}" y1="${P[a][1]}" x2="${P[b][0]}" y2="${P[b][1]}"/>`;
  const dot = (p, c, rad = 8) => `<circle cx="${P[p][0]}" cy="${P[p][1]}" r="${rad + 7}" fill="${c}" opacity=".18"/><circle cx="${P[p][0]}" cy="${P[p][1]}" r="${rad}" fill="${c}"/>`;
  const lab = (y, t) => `<line x1="168" y1="${y}" x2="178" y2="${y}" stroke="rgba(236,236,238,.25)"/><text x="182" y="${y + 4}">${t}</text>`;
  return `<g stroke="rgba(236,236,238,.16)" stroke-width="10" stroke-linecap="round" fill="none">${line('shR', 'hdR')}${line('shL', 'hdL')}${line('shR', 'shL')}${line('shR', 'hipR')}${line('shL', 'hipL')}${line('hipR', 'hipL')}${line('hipR', 'knR')}${line('knR', 'anR')}${line('hipL', 'knL')}${line('knL', 'anL')}</g>
    <circle cx="104" cy="42" r="17" fill="rgba(236,236,238,.16)"/>
    ${dot('shR', st('shoulders'))}${dot('shL', st('shoulders'))}${dot('core', st('core'), 10)}${dot('hipR', st('hips'))}${dot('hipL', st('hips'))}${dot('knR', kR)}${dot('knL', kL)}${dot('anR', st('ankles'))}${dot('anL', st('ankles'))}
    <g font-size="10.5" fill="rgba(236,236,238,.7)" font-family="DM Sans, sans-serif" letter-spacing=".04em">${lab(82, 'Shoulders')}${lab(118, 'Core')}${lab(158, 'Hips')}${lab(214, 'Knees')}${lab(270, 'Ankles')}
    <text x="84" y="294" text-anchor="middle" fill="rgba(216,224,216,.5)">R</text><text x="122" y="294" text-anchor="middle" fill="rgba(216,224,216,.5)">L</text></g>`;
}

function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
function exportCapture() {
  const slug = (session.client || 'client').trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const stamp = session.date.slice(0, 16).replace(/[:T]/g, '-');
  const data = { app: VERSION, client: session.client, date: session.date, settings: { facing: S.facing, target: S.target },
    device: navigator.userAgent, score: session.score ? { total: session.score.total, cats: session.score.cats, focus: session.score.focus, regions: session.score.regions,
      checkpoints: session.score.checkpoints.map(({ key, pts, max, value, note }) => ({ key, pts, max, value, note })) } : null, views: {} };
  for (const [k, v] of Object.entries(session.views)) if (v) {
    const { blob, ...rest } = v; data.views[k] = rest;
    download(v.blob, `${slug}_${stamp}_${k}.${v.mime.includes('mp4') ? 'mp4' : 'webm'}`);
  }
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${slug}_${stamp}_landmarks.json`);
}

// ---------- calibration: set the standard distance from a person on the marks ----------
async function calibrate() {
  unlockAudio(); show('cap'); $('viewlbl').textContent = 'Set standard distance'; $('sub').textContent = 'Stand on the foot marks, arms down, face the camera';
  ui.big(''); ui.rep('');
  try { await openCamera(); } catch { ui.msg('Camera blocked'); return; }
  running = true; lastVT = -1; loop(); startWatchdog();
  const sizes = [];
  await new Promise((resolve, reject) => {
    session = { cancel: () => { onFrame = null; reject(new Error('cancel')); } };
    let lastKey = '';
    onFrame = () => {
      const lm = cur; const k = lm ? lm[0].x.toFixed(4) + lm[0].y.toFixed(4) : '';
      if (k === lastKey) return; lastKey = k;
      const okBody = lm && [0, 27, 28, 29, 30].every(i => vis(lm[i])) && sideScore(lm) > 0.12;
      draw(lm, okBody);
      if (!okBody) { ui.msg('Whole body in view, facing the camera'); sizes.length = 0; return; }
      sizes.push(bodySize(lm)); ui.msg(`Hold still… ${Math.min(100, Math.round(sizes.length / 60 * 100))}%`, true);
      if (sizes.length >= 60) { onFrame = null; resolve(); }
    };
  }).catch(() => {});
  closeCamera();
  try {
    if (sizes.length >= 60) {
      sizes.sort((a, b) => a - b); S.target = +sizes[30].toFixed(3); store.set('target', S.target);
      say('Standard distance saved');
    }
  } catch (e) { reportError('calibration: ' + e.message); }
  renderSettings(); show('home');
}

// ---------- speed test: tries each tracking setup for 4 s and reports real tracking speed ----------
const CONFIGS = [
  { label: 'GPU · full frame', d: 'GPU', input: 'video', size: 0 },
  { label: 'GPU · 384 px', d: 'GPU', input: 'canvas', size: 384 },
  { label: 'CPU · 256 px', d: 'CPU', input: 'canvas', size: 256 },
  { label: 'CPU · 384 px', d: 'CPU', input: 'canvas', size: 384 },
];
async function speedTest() {
  unlockAudio(); show('cap'); $('viewlbl').textContent = 'Speed test'; $('sub').textContent = 'Stand in view, move your arms slowly';
  ui.big(''); ui.rep('');
  try { await openCamera(); } catch { ui.msg('Camera blocked'); return; }
  const keep = { input: S.input, inSize: S.inSize };
  noFallback = true; running = true; lastVT = -1; loop(); startWatchdog();
  onFrame = () => draw(cur, true);
  const out = [];
  for (const c of CONFIGS) {
    ui.msg(`Testing ${c.label}…`);
    switching = true; try { landmarker && landmarker.close(); } catch {} landmarker = null; cur = null; prevKey = '';
    try { await createTracker(c.d, true); }
    catch (e) { out.push(`${c.label}: could not start (${String(e.message || e).slice(0, 50)})`); switching = false; continue; }
    S.input = c.input; S.inSize = c.size; lastErr = '';
    await wait(800); stats = { calls: 0, unique: 0, errs: 0, last: '' }; switching = false;
    await wait(4000);
    out.push(`${c.label}: ${(stats.unique / 4).toFixed(1)} fps live (${(stats.calls / 4).toFixed(1)} attempts/s)${stats.errs ? `, ${stats.errs} errors: ${stats.last}` : ''}`);
  }
  onFrame = null; closeCamera(); noFallback = false;
  Object.assign(S, keep);
  const txt = `Speed test ${new Date().toLocaleString()} · ${navigator.userAgent}\n` + out.join('\n');
  store.set('speedtest', txt);
  try { landmarker && landmarker.close(); } catch {} landmarker = null;
  await loadTracker(); renderSettings(); show('home');
}

// ---------- error capture: show any crash on screen and keep it for next launch ----------
function reportError(msg) {
  const t = `${new Date().toLocaleTimeString()} · ${String(msg).slice(0, 200)}`;
  store.set('lastErr', t);
  let b = $('errbar'); if (!b) { b = document.createElement('div'); b.id = 'errbar';
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;background:#d64545;color:#fff;padding:12px 16px;border-radius:12px;font-size:14px';
    b.onclick = () => b.remove(); document.body.appendChild(b); }
  b.textContent = 'Error: ' + t + ' (tap to hide)';
}
window.addEventListener('error', e => reportError(e.message + (e.filename ? ` @${e.filename.split('/').pop()}:${e.lineno}` : '')));
window.addEventListener('unhandledrejection', e => reportError('Promise: ' + (e.reason && (e.reason.message || e.reason))));

// ---------- screens + wiring ----------
function show(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); }
function renderSettings() {
  $('camBtn').textContent = S.facing === 'user' ? 'Front · client sees screen' : 'Back';
  const st = store.get('speedtest', ''), le = store.get('lastErr', '');
  $('diag').style.display = st || le ? '' : 'none';
  $('diagTxt').textContent = [st, le ? 'Last error: ' + le : ''].filter(Boolean).join('\n\n');
  $('delBtn').textContent = S.delegate === 'auto' ? `Auto (${IS_IOS ? 'CPU' : 'GPU'})` : S.delegate;
  $('modelBtn').textContent = S.model === 'lite' ? 'Fast (lite)' : 'Accurate (full)';
  $('calTxt').textContent = `· body fills ${(S.target * 100).toFixed(0)}% of frame height`;
}
$('client').addEventListener('input', () => { $('startBtn').disabled = !landmarker || !$('client').value.trim(); });
$('startBtn').onclick = () => { unlockAudio(); session = { client: $('client').value.trim(), date: new Date().toISOString(), views: {} }; runCapture(['front', 'side']); };
$('redoFront').onclick = () => { unlockAudio(); runCapture(['front']); };
$('redoSide').onclick = () => { unlockAudio(); runCapture(['side']); };
$('cancelBtn').onclick = () => { onFrame = null; if (session && session.cancel) session.cancel(); else { closeCamera(); show('home'); } };
$('exportBtn').onclick = exportCapture;
$('newBtn').onclick = () => { session = null; $('client').value = ''; $('startBtn').disabled = true; show('home'); };
$('camBtn').onclick = () => { S.facing = S.facing === 'user' ? 'environment' : 'user'; store.set('facing', S.facing); renderSettings(); };
$('delBtn').onclick = () => { S.delegate = { auto: 'GPU', GPU: 'CPU', CPU: 'auto' }[S.delegate]; store.set('delegate', S.delegate); location.reload(); };
$('modelBtn').onclick = () => { S.model = S.model === 'lite' ? 'full' : 'lite'; store.set('model', S.model); location.reload(); };
$('speedBtn').onclick = () => { if (landmarker) speedTest(); };
$('copyDiag').onclick = () => { const t = $('diagTxt').textContent; try { navigator.clipboard.writeText(t); $('copyDiag').textContent = 'Copied'; } catch {} };
$('calBtn').onclick = () => { if (landmarker) calibrate(); };
renderSettings();

loadTracker().then(() => {
  $('load').textContent = `Ready · ${S.model} model · ${delegateUsed}`; $('startBtn').disabled = !$('client').value.trim();
}).catch(e => { $('load').textContent = 'Could not load the tracker: ' + e.message; console.error(e); });

// test hook (used only by automated checks)
window.__rms = { S, get session() { return session; }, checkPosition };
