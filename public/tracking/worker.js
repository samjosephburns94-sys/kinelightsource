/* Lumen people-tracking worker.
 *
 * Two engines:
 *  • RTMO (default) — OpenMMLab's one-pass multi-person pose model (Apache-2.0, from Hugging Face, Xenova/RTMO-s and
 *    RTMO-t), run with ONNX Runtime Web on the graphics card (WebGPU) or the processor. One pass over an area gives
 *    every person's box AND skeleton, and it was made for crowds.
 *  • Classic — MediaPipe: a person detector, then each body read from a crop round that person.
 *
 * Runs off the main thread so a big crowd never stutters the lights or the screen. For each camera frame it:
 *  1. finds every person with a person detector, run over overlapping tiles of the stage area, zoomed so each
 *     tile is about twice a dancer's height — small, far-away dancers in a crowd are then big enough to see
 *     (whole-frame pose trackers only find a handful and merge neighbours into one skeleton);
 *  2. takes a colour signature of each person (top half / bottom half) to help tell people apart;
 *  3. reads the full body pose (head, shoulders, hands, hips, feet) from a crop around each person asked for.
 * Everything is in 0..1 picture coordinates.
 */
let vision = null, detector = null, poser = null, ready = null;
let engine = 'rtmo', rtmo = null, rtmoSize = 640, backend = '';
const canvases = {};
function canvas(key, w, h) {
  let c = canvases[key];
  if (!c) { c = new OffscreenCanvas(w, h); canvases[key] = c; }
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

async function initRtmo(o) {
  if (!self.ort) importScripts(o.origin + '/tracking/ort/ort.webgpu.min.js');
  const ort = self.ort;
  ort.env.wasm.wasmPaths = o.origin + '/tracking/ort/';
  ort.env.wasm.numThreads = 1;
  try { rtmo && rtmo.release(); } catch (e) { /* ignore */ }
  const url = o.origin + '/tracking/models/' + (o.best ? 'rtmo-m' : o.fine ? 'rtmo-s' : 'rtmo-t') + '.onnx';
  rtmoSize = o.fine ? 640 : 416;
  const make = (eps) => ort.InferenceSession.create(url, { executionProviders: eps, graphOptimizationLevel: 'all' });
  if (o.gpu && self.navigator && navigator.gpu) {
    try {
      rtmo = await make(['webgpu']); backend = 'Graphics card';
      // Make sure the graphics card actually gives answers (some drivers don't).
      // (The first run compiles the graphics card's programs and can take a few seconds; much longer means it's no good.)
      const warm = rtmo.run({ input: new ort.Tensor('float32', new Float32Array(3 * rtmoSize * rtmoSize), [1, 3, rtmoSize, rtmoSize]) });
      const ok = await Promise.race([warm.then(() => true), new Promise((r) => setTimeout(() => r(false), o.gpuTimeout || 15000))]);
      if (ok) return;
      // Too slow: the tracker restarts this worker on the processor (which also stops the stuck run).
      throw new Error('GPU_SLOW');
    } catch (e) {
      if (e && e.message === 'GPU_SLOW') throw e;
      try { rtmo && rtmo.release(); } catch (x) { /* ignore */ } rtmo = null;
    }
  }
  rtmo = await make(['wasm']); backend = 'Processor';
}

async function init(o) {
  engine = o.engine || 'rtmo';
  if (engine === 'rtmo') { await initRtmo(o); return; }
  backend = o.gpu ? 'Graphics card' : 'Processor';
  if (!vision) {
    const code = await (await fetch(o.origin + '/tracking/vision_bundle.mjs')).text();
    vision = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  }
  const files = await vision.FilesetResolver.forVisionTasks(o.origin + '/tracking/wasm');
  try { detector && detector.close(); poser && poser.close(); } catch (e) { /* ignore */ }
  const make = async (delegate) => [
    await vision.ObjectDetector.createFromOptions(files, {
      // EfficientDet-Lite0 is both the quickest and (on small, zoomed-in areas) finds the most people in a crowd.
      // Always on the processor: on some Macs its graphics-card version runs without an error but finds nobody
      // (that's what stopped Classic tracking) — and it's small enough to be quick on the processor anyway.
      baseOptions: { modelAssetPath: o.origin + '/tracking/efficientdet_lite0.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE', scoreThreshold: 0.15, maxResults: 40, categoryAllowlist: ['person'],
    }),
    await vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: o.origin + '/tracking/pose_landmarker_' + (o.fine ? 'full' : 'lite') + '.task', delegate },
      runningMode: 'IMAGE', numPoses: 2, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
    }),
  ];
  try { [detector, poser] = await make(o.gpu ? 'GPU' : 'CPU'); } catch (e) { [detector, poser] = await make('CPU'); }
}

const iou = (a, b) => {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return { iou: i / (a.w * a.h + b.w * b.h - i || 1), inSmall: i / (Math.min(a.w * a.h, b.w * b.h) || 1) };
};

/**
 * What someone is wearing, as colours: three bands down the body (head and shoulders, middle, legs), each a mix of
 * hue (12 bins, for coloured clothes) and 4 grey levels (black / white / grey clothes and skin in low light).
 */
function signature(g, W, H, b) {
  const x = Math.round((b.x + b.w * 0.22) * W), w = Math.max(1, Math.round(b.w * 0.56 * W));
  const y = Math.round((b.y + b.h * 0.1) * H), h = Math.max(3, Math.round(b.h * 0.85 * H));
  if (x < 0 || y < 0 || x + w > W || y + h > H) return null;
  const d = g.getImageData(x, y, w, h).data;
  const out = new Float32Array(48);
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 700)));
  for (let yy = 0; yy < h; yy += step) for (let xx = 0; xx < w; xx += step) {
    const k = (yy * w + xx) * 4, r = d[k] / 255, gg = d[k + 1] / 255, bl = d[k + 2] / 255;
    const mx = Math.max(r, gg, bl), mn = Math.min(r, gg, bl), s = mx ? (mx - mn) / mx : 0;
    const band = yy < h * 0.33 ? 0 : yy < h * 0.6 ? 16 : 32;
    if (s > 0.25 && mx > 0.15) {
      let hu = mx === r ? (gg - bl) / (mx - mn) : mx === gg ? 2 + (bl - r) / (mx - mn) : 4 + (r - gg) / (mx - mn);
      hu = ((hu / 6) % 1 + 1) % 1;
      out[band + Math.min(11, Math.floor(hu * 12))] += 1;
    } else out[band + 12 + Math.min(3, Math.floor(mx * 4))] += 1;
  }
  for (const o of [0, 16, 32]) { let t = 0; for (let i = 0; i < 16; i++) t += out[o + i]; if (t) for (let i = 0; i < 16; i++) out[o + i] /= t; }
  return out;
}

// COCO's 17 body points → the 33-point layout the tracker uses (MediaPipe's): hands and feet copy wrists / ankles.
const coco2mp = { 0: 0, 1: 2, 2: 5, 3: 7, 4: 8, 5: 11, 6: 12, 7: 13, 8: 14, 9: 15, 10: 16, 11: 23, 12: 24, 13: 25, 14: 26, 15: 27, 16: 28 };
const copies = { 17: 15, 19: 15, 21: 15, 18: 16, 20: 16, 22: 16, 29: 27, 31: 27, 30: 28, 32: 28, 1: 2, 3: 2, 4: 5, 6: 5, 9: 0, 10: 0 };
let rtmoBuf = null;
/** Run RTMO on one area of the frame: letterboxed into the model's square input, BGR, 0–255. */
async function rtmoArea(full, px, py, pw, ph, W, H) {
  const Z = rtmoSize, k = Math.min(Z / pw, Z / ph);
  const c = canvas('rtmo', Z, Z), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, Z, Z);
  g.drawImage(full, px, py, pw, ph, 0, 0, pw * k, ph * k);
  const d = g.getImageData(0, 0, Z, Z).data, n = Z * Z;
  if (!rtmoBuf || rtmoBuf.length !== 3 * n) rtmoBuf = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { rtmoBuf[i] = d[i * 4 + 2]; rtmoBuf[n + i] = d[i * 4 + 1]; rtmoBuf[2 * n + i] = d[i * 4]; }
  const o = await rtmo.run({ input: new self.ort.Tensor('float32', rtmoBuf, [1, 3, Z, Z]) });
  const dets = o.dets.data, kps = o.keypoints.data, N = o.dets.dims[1], out = [];
  for (let i = 0; i < N; i++) {
    const score = dets[i * 5 + 4];
    if (score < 0.15) continue;
    const X = (v) => (px + v / k) / W, Y = (v) => (py + v / k) / H;
    const x0 = X(dets[i * 5]), y0 = Y(dets[i * 5 + 1]), x1 = X(dets[i * 5 + 2]), y1 = Y(dets[i * 5 + 3]);
    const lm = new Array(33);
    for (let j = 0; j < 17; j++) { const b = (i * 17 + j) * 3; lm[coco2mp[j]] = [X(kps[b]), Y(kps[b + 1]), Math.max(0, Math.min(1, kps[b + 2]))]; }
    for (const [to, from] of Object.entries(copies)) { const f = lm[from]; lm[to] = [f[0], f[1], f[2] * (to >= 29 ? 0.9 : 0.6)]; }
    for (let j = 0; j < 33; j++) if (!lm[j]) lm[j] = [(x0 + x1) / 2, (y0 + y1) / 2, 0];
    out.push({ bx: x0 * W, by: y0 * H, bw: (x1 - x0) * W, bh: (y1 - y0) * H, score, lm });
  }
  return out;
}

/**
 * The whole stage in ONE run of the model: the stage is cut into a few side-by-side strips (overlapping a little)
 * and the strips are stacked one above the other, so a wide, short stage fills the model's square input instead of
 * mostly grey letterbox — about as sharp as several separate tiles, for the price of one. Returns what was found in
 * each strip, in picture pixels.
 */
async function rtmoStack(full, strips, W, H) {
  const Z = rtmoSize;
  const px = strips.map((t) => ({ x: t.x * W, y: t.y * H, w: t.w * W, h: t.h * H }));
  const cw = Math.max(...px.map((p) => p.w)), ch = px.reduce((n, p) => n + p.h, 0);
  const k = Math.min(Z / cw, Z / ch);
  const c = canvas('rtmo', Z, Z), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, Z, Z);
  const tops = [];
  let at = 0;
  for (const p of px) { tops.push(at); g.drawImage(full, p.x, p.y, p.w, p.h, 0, at * k, p.w * k, p.h * k); at += p.h; }
  const d = g.getImageData(0, 0, Z, Z).data, n = Z * Z;
  if (!rtmoBuf || rtmoBuf.length !== 3 * n) rtmoBuf = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { rtmoBuf[i] = d[i * 4 + 2]; rtmoBuf[n + i] = d[i * 4 + 1]; rtmoBuf[2 * n + i] = d[i * 4]; }
  const o = await rtmo.run({ input: new self.ort.Tensor('float32', rtmoBuf, [1, 3, Z, Z]) });
  const dets = o.dets.data, kps = o.keypoints.data, N = o.dets.dims[1];
  const per = px.map(() => []);
  for (let i = 0; i < N; i++) {
    const score = dets[i * 5 + 4];
    if (score < 0.15) continue;
    const y0c = dets[i * 5 + 1] / k, y1c = dets[i * 5 + 3] / k, mid = (y0c + y1c) / 2;
    let s = 0; while (s < px.length - 1 && mid >= tops[s + 1]) s++;
    const p = px[s], top = tops[s];
    // A box reaching well into the strip above or below is two half-people stuck together: not a person.
    if (y0c < top - p.h * 0.04 || y1c > top + p.h * 1.04) continue;
    const X = (v) => (p.x + v / k) / W, Y = (v) => (p.y + v / k - top) / H;
    const x0 = X(dets[i * 5]), y0 = Y(dets[i * 5 + 1]), x1 = X(dets[i * 5 + 2]), y1 = Y(dets[i * 5 + 3]);
    const lm = new Array(33);
    for (let j = 0; j < 17; j++) { const b = (i * 17 + j) * 3; lm[coco2mp[j]] = [X(kps[b]), Y(kps[b + 1]), Math.max(0, Math.min(1, kps[b + 2]))]; }
    for (const [to, from] of Object.entries(copies)) { const f = lm[from]; lm[to] = [f[0], f[1], f[2] * (to >= 29 ? 0.9 : 0.6)]; }
    for (let j = 0; j < 33; j++) if (!lm[j]) lm[j] = [(x0 + x1) / 2, (y0 + y1) / 2, 0];
    per[s].push({ bx: x0 * W, by: Math.max(p.y, y0 * H), bw: (x1 - x0) * W, bh: Math.min(p.y + p.h, y1 * H) - Math.max(p.y, y0 * H), score, lm });
  }
  return per;
}

async function detect(bitmap, m) {
  const W = bitmap.width, H = bitmap.height;
  const full = canvas('full', W, H), fg = full.getContext('2d', { willReadFrequently: true });
  fg.drawImage(bitmap, 0, 0);
  bitmap.close();
  // Masked-out areas are painted plain grey, so the tracker never sees anyone there.
  // (Inverted: everything OUTSIDE the drawn areas is painted grey — only the stage is looked at.)
  if (m.masks && m.masks.length) {
    fg.fillStyle = 'rgb(114,114,114)';
    fg.beginPath();
    if (m.maskInvert) fg.rect(0, 0, W, H);
    for (const poly of m.masks) { poly.forEach(([u, v], i) => (i ? fg.lineTo(u * W, v * H) : fg.moveTo(u * W, v * H))); fg.closePath(); }
    fg.fill('evenodd');
  }
  const t0 = performance.now();
  // The areas to search this frame (chosen by the tracker: a few tiles of a rolling sweep across the stage, sized to
  // about twice a dancer's height, plus a close look round each person being followed).
  const R = m.roi, raw = [], scanned = [];
  let failed = '';
  const near = (a, b) => Math.abs(a - b) < 0.004;
  // Stacked strips (RTMO, live): one run of the model for the whole stage.
  let stacked = null;
  // (Several stacks: e.g. the whole stage, then a closer look at the back half where dancers are small.)
  const stacks = engine === 'rtmo' ? (m.stacks && m.stacks.length ? m.stacks : m.strips && m.strips.length ? [m.strips] : null) : null;
  let stackAreas = null;
  if (stacks) {
    stacked = []; stackAreas = [];
    for (const st of stacks) {
      try { const per = await rtmoStack(full, st, W, H); stacked.push(...per); stackAreas.push(...st); } catch (e) { failed = String(e && e.message || e); }
    }
    if (!stackAreas.length) { stacked = null; stackAreas = null; }
  }
  const areas = stacked ? stackAreas : m.rects;
  for (let ai = 0; ai < areas.length; ai++) {
    const t = areas[ai];
    const px = t.x * W, py = t.y * H, pw = t.w * W, ph = t.h * H;
    if (pw < 8 || ph < 8) continue;
    let found = [];
    if (stacked) found = stacked[ai];
    else if (engine === 'rtmo') {
      try { found = await rtmoArea(full, px, py, pw, ph, W, H); } catch (e) { failed = String(e && e.message || e); continue; }
    } else {
      const k = Math.min(1, 480 / Math.max(pw, ph));
      const cw = Math.max(8, Math.round(pw * k)), ch = Math.max(8, Math.round(ph * k));
      const tc = canvas('tile', cw, ch), tg = tc.getContext('2d');
      tg.drawImage(full, px, py, pw, ph, 0, 0, cw, ch);
      let res;
      try { res = detector.detect(tc); } catch (e) { failed = String(e && e.message || e); continue; }
      found = (res.detections || []).map((d) => ({ bx: px + d.boundingBox.originX / k, by: py + d.boundingBox.originY / k, bw: d.boundingBox.width / k, bh: d.boundingBox.height / k, score: d.categories && d.categories[0] ? d.categories[0].score : 0 }));
    }
    scanned.push({ x: t.x, y: t.y, w: t.w, h: t.h });
    // Which sides of this area cut through the stage (a box touching one of those is only part of someone).
    const cutL = !near(t.x, R.x), cutR = !near(t.x + t.w, R.x + R.w), cutT = !near(t.y, R.y), cutB = !near(t.y + t.h, R.y + R.h);
    for (const { bx, by, bw, bh, score, lm } of found) {
      const m2 = Math.max(3, pw / 160);
      const edge = (cutL && bx - px < m2) || (cutR && px + pw - (bx + bw) < m2) || (cutT && by - py < m2) || (cutB && py + ph - (by + bh) < m2);
      raw.push({ x: bx / W, y: by / H, w: bw / W, h: bh / H, score, edge, rank: score - (edge ? 0.3 : 0), lm });
    }
  }
  // One box per person: keep the best, drop boxes that are mostly the same person.
  raw.sort((a, b) => b.rank - a.rank);
  const dets = [];
  for (const d of raw) {
    if (d.w <= 0 || d.h <= 0) continue;
    if (dets.some((k) => { const o = iou(k, d); return o.iou > 0.5 || o.inSmall > 0.82; })) continue;
    dets.push(d);
  }
  for (const d of dets) d.sig = signature(fg, W, H, d);
  const t1 = performance.now();

  // Body pose from a crop around each person asked for (Classic only — RTMO already gave everyone's skeleton).
  const poses = [];
  for (const q of engine === 'rtmo' ? [] : m.poses || []) {
    const b = q.box;
    const x0 = Math.max(0, b.x - b.w * 0.18), y0 = Math.max(0, b.y - b.h * 0.08);
    const x1 = Math.min(1, b.x + b.w * 1.18), y1 = Math.min(1, b.y + b.h * 1.08);
    const pw = (x1 - x0) * W, ph = (y1 - y0) * H;
    if (pw < 8 || ph < 16) continue;
    const k = Math.min(2.5, 256 / Math.max(pw, ph));
    const cw = Math.round(pw * k), ch = Math.round(ph * k);
    const pc = canvas('pose', cw, ch), pg = pc.getContext('2d');
    pg.drawImage(full, x0 * W, y0 * H, pw, ph, 0, 0, cw, ch);
    let res;
    try { res = poser.detect(pc); } catch (e) { continue; }
    // In a crowd the crop also catches neighbours: take the body whose hips are nearest the middle.
    const cx = (b.x + b.w / 2 - x0) / (x1 - x0), cy = (b.y + b.h * 0.55 - y0) / (y1 - y0);
    let best = null, bd = 1e9;
    for (const lm of res.landmarks || []) {
      const hx = (lm[23].x + lm[24].x) / 2, hy = (lm[23].y + lm[24].y) / 2, dd = Math.hypot(hx - cx, (hy - cy) * 0.6);
      if (dd < bd) { bd = dd; best = lm; }
    }
    if (!best || bd > 0.3) continue;
    poses.push({ id: q.id, lm: best.map((l) => [x0 + l.x * (x1 - x0), y0 + l.y * (y1 - y0), l.visibility == null ? 1 : l.visibility]) });
  }
  // Every area failed: say so (it used to come back as "nobody there", and tracking silently stopped).
  const error = !scanned.length && failed ? failed : undefined;
  return { dets: dets.filter((d) => !d.edge || d.score > 0.6), poses, scanned, tiles: scanned.length, detectMs: t1 - t0, poseMs: performance.now() - t1, w: W, h: H, backend, error };
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    ready = init(m).then(() => self.postMessage({ type: 'ready', backend }), (err) => self.postMessage({ type: 'error', message: String(err && err.message || err) }));
    return;
  }
  if (m.type === 'frame') {
    // One frame at a time: the model and the drawing canvases can't work on two frames at once (two together made
    // every area fail, and nobody was found). A frame that arrives while one is being worked on waits; if a newer
    // one comes, the waiting one is skipped (answered as skipped, so the tracker isn't left waiting for it).
    if (waiting) { try { waiting.bitmap.close(); } catch (x) { /* ignore */ } self.postMessage({ type: 'result', seq: waiting.seq, dets: [], poses: [], scanned: [], skipped: true }); }
    waiting = m;
    if (!working) pump();
  }
};

let working = false, waiting = null;
async function pump() {
  working = true;
  while (waiting) {
    const m = waiting; waiting = null;
    try {
      await ready;
      if (engine === 'rtmo' ? !rtmo : !detector) throw new Error('not loaded');
      self.postMessage({ type: 'result', seq: m.seq, ...(await detect(m.bitmap, m)) });
    } catch (err) {
      try { m.bitmap.close(); } catch (x) { /* ignore */ }
      self.postMessage({ type: 'result', seq: m.seq, dets: [], poses: [], scanned: [], error: String(err && err.message || err) });
    }
  }
  working = false;
}
