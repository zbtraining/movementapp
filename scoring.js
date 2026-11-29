// Revive Movement Score — scoring engine, rubric v1.2 (see RUBRIC.md)
// Input: one captured view { frames: [[tMs, landmarks33x[x,y,z,vis] | null, world]], size: {w,h} }
// Pure functions: no DOM, so the same file runs in the app and in tests.

export const RUBRIC_VERSION = '1.2';

// ---------- small math helpers ----------
const deg = r => r * 180 / Math.PI;
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
const median = a => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const pct = (a, p) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); const i = (b.length - 1) * p / 100, lo = Math.floor(i), hi = Math.ceil(i); return b[lo] + (b[hi] - b[lo]) * (i - lo); };
const max = a => a.reduce((m, v) => (v > m ? v : m), -Infinity);
const min = a => a.reduce((m, v) => (v < m ? v : m), Infinity);
const range = (s, e) => Array.from({ length: Math.max(0, e - s) }, (_, i) => s + i);
function angleAt(a, b, c) {
  const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  return d ? deg(Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d)))) : NaN;
}
// sliding scale: full points at `full`, zero at `zero`, straight line between
export function lin(v, full, zero, pts) {
  if (!isFinite(v)) return 0;
  const f = zero > full ? (zero - v) / (zero - full) : (v - zero) / (full - zero);
  return Math.max(0, Math.min(1, f)) * pts;
}

// ---------- prepare a view: pixel coordinates, light smoothing ----------
function prepare(view) {
  const W = view.size.w, H = view.size.h;
  const fr = view.frames.filter(f => f[1]);
  const t = fr.map(f => f[0]);
  const raw = fr.map(f => f[1].map(p => [p[0] * W, p[1] * H, p[3]]));
  const smooth = (k) => raw.map((_, i) => {
    const s = Math.max(0, i - (k >> 1)), e = Math.min(raw.length, i + (k >> 1) + 1), n = e - s;
    return raw[i].map((_, j) => { let x = 0, y = 0; for (let q = s; q < e; q++) { x += raw[q][j][0]; y += raw[q][j][1]; } return [x / n, y / n, raw[i][j][2]]; });
  });
  return { t, raw, P: smooth(5), P9: smooth(9) };
}

// ---------- find squat reps from the hip path ----------
function findReps(P) {
  const hip = P.map(p => (p[23][1] + p[24][1]) / 2);
  const base = pct(hip, 10), low = pct(hip, 99);
  const span = low - base; if (!(span > 0)) return { reps: [], hip };
  const thr = base + 0.25 * span, bot = base + 0.9 * span, eps = base + 0.04 * span;
  const reps = []; let i = 0;
  while (i < hip.length) {
    if (hip[i] > thr) {
      let s = i; while (s > 0 && hip[s - 1] > eps) s--;
      let e = i; while (e < hip.length - 1 && hip[e] > thr) e++;
      while (e < hip.length - 1 && hip[e] > eps) e++;
      const idx = range(s, e + 1), deep = idx.filter(k => hip[k] > bot);
      const repLow = max(idx.map(k => hip[k]));
      if (deep.length && repLow - base > 0.5 * span && s >= 3) reps.push({ s, e, b0: deep[0], b1: deep[deep.length - 1] });
      i = e + 1;
    } else i++;
  }
  return { reps, hip };
}

// standing body height in px (nose → heels, ×1.1 for the top of the head)
function standingHeight(P, s, heelIdx) {
  const idx = range(Math.max(0, s - 10), Math.max(1, s));
  return mean(idx.map(i => mean(heelIdx.map(h => P[i][h][1])) - P[i][0][1])) * 1.1;
}
// shaking: RMS of the tracked points around their own smoothed path, as % of height
function jitter(raw, P9, idx, pts, height) {
  let ss = 0, n = 0;
  for (const i of idx) for (const j of pts) { const dx = raw[i][j][0] - P9[i][j][0], dy = raw[i][j][1] - P9[i][j][1]; ss += dx * dx + dy * dy; n++; }
  return n ? Math.sqrt(ss / n) / height * 100 : NaN;
}

// ---------- SIDE VIEW (client's right side to the camera) ----------
export function measureSide(view) {
  const { raw, P, P9 } = prepare(view);
  const { reps } = findReps(P);
  const out = [];
  for (const r of reps) {
    const { s, e, b0, b1 } = r;
    const g = j => i => P[i][j];
    const sh = g(12), hp = g(24), kn = g(26), an = g(28), he = g(30), to = g(32), wr = g(16), el = g(14), ear = g(8);
    const all = range(s, e + 1), pre = range(Math.max(0, s - 15), s);
    // feet don't move during a squat, and the tracker often loses them at depth (thighs block the view),
    // so heel/toe/ankle positions come from the standing frames just before the rep
    const fixed = j => { const x = median(pre.map(i => P[i][j][0])), y = median(pre.map(i => P[i][j][1])); return () => [x, y]; };
    const heF = fixed(30), toF = fixed(32), anF = fixed(28);
    const face = Math.sign(toF()[0] - heF()[0]) || 1;   // +1: facing image-right
    const fwd = x => x * face;
    const height = standingHeight(P, s, [30]);
    const trunk = i => deg(Math.atan2(fwd(sh(i)[0] - hp(i)[0]), hp(i)[1] - sh(i)[1]));
    const knee = i => angleAt(hp(i), kn(i), anF());
    const arm = i => deg(Math.atan2(fwd(wr(i)[0] - sh(i)[0]), sh(i)[1] - wr(i)[1])) - trunk(i);
    const flen = Math.hypot(toF()[0] - heF()[0], toF()[1] - heF()[1]);
    const com = i => { const w = [[0.08, [ear(i)]], [0.5, [sh(i), hp(i)]], [0.1, [el(i), wr(i)]], [0.2, [hp(i), kn(i)]], [0.12, [kn(i), an(i)]]];
      let x = 0; for (const [wt, ps] of w) x += wt * mean(ps.map(p => p[0])); return x; };
    const comOff = i => fwd(com(i) - (heF()[0] + toF()[0]) / 2) / flen * 100;   // + toward toes, % foot length
    const stackHip = mean(pre.map(i => fwd(hp(i)[0] - anF()[0]))) / height * 100;
    const stackSh = mean(pre.map(i => fwd(sh(i)[0] - anF()[0]))) / height * 100;
    const desc = range(s, b0 + 1), bottom = range(b0, b1 + 1), asc = range(b1, e + 1);
    const tr = range(s, b1 + 1).map(trunk);
    const peak = max(range(s, b0 + 1).map(trunk));
    const i90 = s + Math.max(0, tr.findIndex(v => v >= 0.9 * peak));
    const plateau = range(i90, b1 + 1).map(trunk);
    // up path vs down path: trunk angle at matching knee angles
    const curve = ix => { const pts = ix.map(i => [knee(i), trunk(i)]).filter(p => isFinite(p[0])).sort((a, b) => a[0] - b[0]); return pts; };
    const interp = (pts, x) => { if (!pts.length) return NaN; if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
      let k = 1; while (pts[k][0] < x) k++; const [x0, y0] = pts[k - 1], [x1, y1] = pts[k]; return x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0); };
    const cd = curve(desc), ca = curve(asc);
    const lo = Math.max(cd[0]?.[0] ?? 999, ca[0]?.[0] ?? 999), hi = Math.min(cd.at(-1)?.[0] ?? 0, ca.at(-1)?.[0] ?? 0);
    const ks = []; for (let k = Math.ceil(lo / 5) * 5; k <= hi; k += 5) ks.push(k);
    const path = ks.length ? mean(ks.map(k => Math.abs(interp(cd, k) - interp(ca, k)))) : NaN;
    const cb = bottom.map(comOff);
    const heelBase = mean(pre.map(i => he(i)[1]));
    out.push({
      depth: min(all.map(knee)), peakTrunk: peak, trunkHold: max(plateau) - min(plateau),
      armForward: pct(range(s, b1 + 1).map(arm), 90),
      comBottom: mean(cb), comDrift: max(cb) - min(cb),
      stack: Math.max(Math.abs(stackHip), Math.abs(stackSh)),
      path, shake: jitter(raw, P9, bottom, [12, 24, 26, 16], height), control: jitter(raw, P9, all, [12, 24, 26, 16], height),
      heelLift: (heelBase - min(all.map(i => he(i)[1]))) / height * 100,
      tempo: { down: (b0 - s), hold: (b1 - b0), up: (e - b1) }
    });
  }
  return { reps: out.length, perRep: out, avg: average(out) };
}

// ---------- FRONT VIEW ----------
export function measureFront(view) {
  const { raw, P, P9 } = prepare(view);
  const { reps } = findReps(P);
  const out = [];
  for (const r of reps) {
    const { s, e, b0, b1 } = r, all = range(s, e + 1), bottom = range(b0, b1 + 1), pre = range(Math.max(0, s - 15), s);
    const g = j => i => P[i][j];
    const height = standingHeight(P, s, [29, 30]);
    const shank = (k, a) => mean(pre.map(i => Math.hypot(g(k)(i)[0] - g(a)(i)[0], g(k)(i)[1] - g(a)(i)[1])));
    const shL = shank(25, 27), shR = shank(26, 28);
    // feet stay planted; the tracker loses them at depth (knees block the view), so use standing positions
    const fx = j => median(pre.map(i => P[i][j][0]));
    const toeX = { 31: fx(31), 32: fx(32) }, ankL = fx(27), ankR = fx(28), mid = (ankL + ankR) / 2;
    const midx = () => mid;
    // + = knee toward the midline (caving in), − = knee outside the toes (bowing out)
    const kneeDev = (k, toe, len) => i => { const off = g(k)(i)[0] - toeX[toe]; return deg(Math.atan2(Math.sign(mid - toeX[toe]) * off, len)); };
    const kL = kneeDev(25, 31, shL), kR = kneeDev(26, 32, shR);
    const tilt = (l, r) => i => deg(Math.atan2(g(l)(i)[1] - g(r)(i)[1], Math.abs(g(l)(i)[0] - g(r)(i)[0])));
    const hipT = tilt(23, 24), shT = tilt(11, 12);
    const hip0 = mean(pre.map(hipT)), sh0 = mean(pre.map(shT));   // client's own standing tilt (cancels a crooked camera)
    const stance = Math.abs(ankL - ankR);
    const rightSign = Math.sign(ankR - ankL) || 1;   // image direction of the client's right side
    const hipShift = i => ((g(23)(i)[0] + g(24)(i)[0]) / 2 - midx(i)) / stance * 100;
    const shShift = i => ((g(11)(i)[0] + g(12)(i)[0]) / 2 - midx(i)) / stance * 100;
    const shiftVals = all.map(i => Math.abs(hipShift(i)) > Math.abs(shShift(i)) ? hipShift(i) : shShift(i));
    const shiftMax = max(shiftVals.map(Math.abs));
    const biggest = shiftVals.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
    const shiftDir = Math.sign(biggest) * rightSign > 0 ? 'right' : 'left';
    // judge knee tracking only while actually squatting (lower half of the rep), not while standing
    const hipY = i => (g(23)(i)[1] + g(24)(i)[1]) / 2, h0 = hipY(s), hB = hipY(b0);
    const squat = all.filter(i => hipY(i) >= h0 + 0.5 * (hB - h0));
    const kLv = squat.map(kL), kRv = squat.map(kR);
    const bigAbs = a => a.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
    out.push({
      kneeL: max(kLv.map(Math.abs)), kneeR: max(kRv.map(Math.abs)), kneeLdir: bigAbs(kLv) > 0 ? 'in' : 'out', kneeRdir: bigAbs(kRv) > 0 ? 'in' : 'out',
      hipTilt: max(all.map(i => Math.abs(hipT(i) - hip0))), shTilt: max(all.map(i => Math.abs(shT(i) - sh0))),
      wristDiff: max(all.map(i => Math.abs(g(15)(i)[1] - g(16)(i)[1]))) / height * 100,
      shift: shiftMax, shiftDir,
      shake: jitter(raw, P9, bottom, [11, 12, 23, 24, 25, 26, 15, 16], height)
    });
  }
  return { reps: out.length, perRep: out, avg: average(out) };
}

function average(list) {
  if (!list.length) return null;
  const o = {};
  for (const k of Object.keys(list[0])) {
    const v = list[0][k];
    if (typeof v === 'number') o[k] = mean(list.map(x => x[k]).filter(isFinite));
    else if (typeof v === 'string') { const c = {}; list.forEach(x => c[x[k]] = (c[x[k]] || 0) + 1); o[k] = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; }
  }
  return o;
}

// ---------- score: rubric v1.2 ----------
const REGION_LABEL = { ankles: 'Ankles', knees: 'Knees', hips: 'Hips', core: 'Core', shoulders: 'Shoulders' };
export function scoreAssessment(captures) {
  const side = captures.side ? measureSide(captures.side) : null;
  const front = captures.front ? measureFront(captures.front) : null;
  const S = side && side.avg, F = front && front.avg;
  const hinge = h => !isFinite(h) ? 0 : (h >= 20 && h <= 25 ? 9 : h < 20 ? lin(h, 20, 5, 9) : lin(h, 25, 50, 9));
  const C = [];   // checkpoints
  const add = (cat, key, label, pts, max, value, unit, regions, note) => C.push({ cat, key, label, pts: Math.round(pts * 10) / 10, max, value, unit, regions, note, measured: value !== null && isFinite(value) });
  const shakeShift = 0; // stability scales start from the reference baseline (≈0.2–0.4 % of height)
  // Mobility
  add('Mobility', 'depth', 'Depth', S ? lin(S.depth, 40, 120, 10) : 0, 10, S?.depth ?? null, '° knee angle', ['ankles', 'hips']);
  add('Mobility', 'trunkHold', 'Trunk hold', S ? lin(S.trunkHold, 5, 30, 10) : 0, 10, S?.trunkHold ?? null, '° change after peak', ['ankles', 'core']);
  add('Mobility', 'arms', 'Arms overhead', S ? lin(S.armForward, 10, 40, 10) : 0, 10, S?.armForward ?? null, '° forward of trunk', ['shoulders']);
  // Stability
  add('Stability', 'shake', 'Bottom pause steadiness', S || F ? lin(mean([S?.shake, F?.shake].filter(isFinite)) + shakeShift, 0.6, 2.0, 10) : 0, 10, mean([S?.shake, F?.shake].filter(isFinite)), '% of height', ['core']);
  add('Stability', 'drift', 'Balance over mid-foot', S ? lin(Math.abs(S.comBottom) + S.comDrift / 2, 10, 50, 10) : 0, 10, S ? Math.abs(S.comBottom) + S.comDrift / 2 : null, '% of foot length', ['core', 'ankles'],
    S ? (S.comBottom >= 0 ? 'toes' : 'heels') : null);
  add('Stability', 'control', 'Whole-rep control', S ? lin(S.control, 0.6, 2.0, 5) : 0, 5, S?.control ?? null, '% of height', ['core']);
  // Posture
  add('Posture', 'stack', 'Starting stack', S ? lin(S.stack, 2, 10, 8) : 0, 8, S?.stack ?? null, '% of height', ['core', 'hips']);
  add('Posture', 'hinge', 'Hinge', S ? hinge(S.peakTrunk) : 0, 9, S?.peakTrunk ?? null, '° peak lean', ['hips'], S ? (S.peakTrunk < 20 ? 'little' : S.peakTrunk > 25 ? 'much' : null) : null);
  add('Posture', 'path', 'Up path matches down path', S ? lin(S.path, 5, 25, 8) : 0, 8, S?.path ?? null, '° difference', ['core', 'hips']);
  // Symmetry
  add('Symmetry', 'kneeL', 'Left knee tracking', F ? lin(F.kneeL, 5, 20, 3) : 0, 3, F?.kneeL ?? null, '° off toe line', ['knees'], F?.kneeLdir);
  add('Symmetry', 'kneeR', 'Right knee tracking', F ? lin(F.kneeR, 5, 20, 3) : 0, 3, F?.kneeR ?? null, '° off toe line', ['knees'], F?.kneeRdir);
  add('Symmetry', 'hipLevel', 'Hip level', F ? lin(F.hipTilt, 2, 10, 4) : 0, 4, F?.hipTilt ?? null, '° tilt change', ['hips']);
  add('Symmetry', 'shLevel', 'Shoulder level', F ? lin(F.shTilt, 2, 10, 4) : 0, 4, F?.shTilt ?? null, '° tilt change', ['shoulders']);
  add('Symmetry', 'armSym', 'Arm symmetry', F ? lin(F.wristDiff, 3, 15, 3) : 0, 3, F?.wristDiff ?? null, '% of height', ['shoulders']);
  add('Symmetry', 'shift', 'Shift off centre', F ? lin(F.shift, 3, 20, 3) : 0, 3, F?.shift ?? null, '% of stance width', ['hips', 'core'], F?.shiftDir);

  const cats = {};
  for (const c of C) { cats[c.cat] = cats[c.cat] || { pts: 0, max: 0 }; cats[c.cat].pts += c.pts; cats[c.cat].max += c.max; }
  for (const k in cats) cats[k].pts = Math.round(cats[k].pts * 10) / 10;
  const total = Math.round(C.reduce((s, c) => s + c.pts, 0));

  // body map: share of the region's points lost → green / yellow / red
  const regions = {};
  for (const c of C) for (const r of c.regions) { regions[r] = regions[r] || { lost: 0, max: 0 }; regions[r].lost += c.max - c.pts; regions[r].max += c.max; }
  for (const r in regions) { const f = regions[r].lost / regions[r].max; regions[r].status = f < 0.15 ? 'good' : f < 0.4 ? 'work' : 'focus'; regions[r].label = REGION_LABEL[r]; }
  const kneeSide = {
    L: F ? (lin(F.kneeL, 5, 20, 3) / 3 > 0.85 ? 'good' : lin(F.kneeL, 5, 20, 3) / 3 > 0.6 ? 'work' : 'focus') : 'good',
    R: F ? (lin(F.kneeR, 5, 20, 3) / 3 > 0.85 ? 'good' : lin(F.kneeR, 5, 20, 3) / 3 > 0.6 ? 'work' : 'focus') : 'good'
  };
  if (S && S.heelLift > 2.5 && regions.ankles.status === 'good') regions.ankles.status = 'work';

  // top focus areas: biggest point losses, in plain words
  const focus = C.filter(c => c.measured && c.max - c.pts >= 0.8)
    .sort((a, b) => (b.max - b.pts) / Math.sqrt(b.max) - (a.max - a.pts) / Math.sqrt(a.max)).slice(0, 3).map(c => ({ key: c.key, text: plain(c), lost: Math.round((c.max - c.pts) * 10) / 10 }));

  return { rubric: RUBRIC_VERSION, total, cats, checkpoints: C, regions, kneeSide, focus,
    reps: { front: front?.reps ?? 0, side: side?.reps ?? 0 }, raw: { side: S, front: F } };
}

function plain(c) {
  switch (c.key) {
    case 'depth': return 'Squat depth is limited — not yet reaching full depth.';
    case 'trunkHold': return 'Your chest keeps dropping forward as you go deeper — often a sign of tight ankles.';
    case 'arms': return 'Your arms drift forward as you squat — shoulder and upper-back mobility.';
    case 'shake': return 'Shaky in the bottom hold — strength and control at depth.';
    case 'drift': return `Your weight shifts toward your ${c.note || 'toes'} at the bottom — balance over the mid-foot.`;
    case 'control': return 'Some wobble during the movement — overall control.';
    case 'stack': return 'Your standing posture isn’t stacked over your ankles.';
    case 'hinge': return c.note === 'little' ? 'Your hips don’t sit back enough as you squat — hip hinge.' : 'You lean too far forward as you squat — hip hinge and trunk control.';
    case 'path': return 'You come up differently than you go down — control on the way up.';
    case 'kneeL': return `Your left knee ${c.note === 'in' ? 'caves inward' : 'pushes out past your toes'} as you squat.`;
    case 'kneeR': return `Your right knee ${c.note === 'in' ? 'caves inward' : 'pushes out past your toes'} as you squat.`;
    case 'hipLevel': return 'Your hips tilt to one side as you squat.';
    case 'shLevel': return 'Your shoulders tilt to one side as you squat.';
    case 'armSym': return 'One arm sits lower than the other overhead.';
    case 'shift': return `You shift toward your ${c.note || 'one'} side as you squat.`;
    default: return c.label;
  }
}
