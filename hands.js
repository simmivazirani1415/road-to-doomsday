// Hand control: MediaPipe HandLandmarker (Apache-2.0), loaded from jsDelivr on demand.
// Every gesture maps to something that happens in the multiverse:
//   point (index finger)   -> aim, like a TVA agent's TemPad
//   pinch                  -> go through the portal: into the star you point at, or on to the next stop
//   close an open hand     -> click whatever you are pointing at (grab)
//   open palm up / down    -> move forward / back through time (scroll)
//   swipe left / right     -> jump to the next or previous chapter
//   fist (hold 1.6 s)      -> prune: close the case file or go back a chapter
//   thumbs up (hold)       -> stamp the case file into your watch path
//   raise an open hand     -> on the landing page, step onto the timeline
//   pull two fists apart   -> break the timeline open (Nexus event)
//   two hands clap         -> trigger an incursion; crossovers light up
//   twist your hand        -> rotate the starmap
//   both arms wide, hold   -> hold the timelines together, like Loki
//   two-hand pinch, spread -> zoom the starmap in and out
// Two hands can belong to two people, so two people can play together.
// Served from this site (vendor/mediapipe) so it works anywhere the page does; the CDN is only a fallback.
const VER = '0.10.18';
const LOCAL = new URL('./vendor/mediapipe', import.meta.url).href;
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = [`${LOCAL}/hand_landmarker.task`, 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'];

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function pose(lm) {
  const palm = d2(lm[0], lm[9]) || 1e-3;
  const ext = (tip, pip) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.12;
  const fingers = [ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)];
  const n = fingers.filter(Boolean).length;
  const idxOut = d2(lm[8], lm[0]) > palm * 1.0;
  const pinch = idxOut ? d2(lm[4], lm[8]) / palm : 9;
  const thumbUp = lm[4].y < lm[3].y && lm[3].y < lm[2].y && d2(lm[4], lm[0]) > palm * 1.1 && n === 0;
  let name = 'hand';
  if (pinch < .28) name = 'pinch';
  else if (thumbUp) name = 'thumbs';
  else if (n === 0) name = 'fist';
  else if (n >= 4) name = 'palm';
  else if (fingers[0] && n <= 2) name = 'point';
  const c = { x: (lm[0].x + lm[9].x) / 2, y: (lm[0].y + lm[9].y) / 2 };
  const ang = Math.atan2(lm[9].y - lm[0].y, lm[9].x - lm[0].x);
  return { name, pinch, tip: lm[8], c, ang, palm };
}
const NAMES = { pinch: 'Pinch: through the portal', thumbs: 'Thumbs up: stamp', fist: 'Fist: hold to go back', palm: 'Open palm: move through time', point: 'Point: aim', hand: 'Hand found' };

export async function startHands(cb) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NoCamera' });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  let vision, base = LOCAL;
  try { vision = await import(/* @vite-ignore */ `${LOCAL}/vision_bundle.mjs`); } catch { base = CDN; vision = await import(/* @vite-ignore */ `${CDN}/vision_bundle.mjs`); }
  const files = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
  let lmk, lastErr;
  for (const model of MODELS) for (const delegate of ['GPU', 'CPU']) {
    if (lmk) break;
    try { lmk = await vision.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numHands: 2 }); } catch (e) { lastErr = e; }
  }
  if (!lmk) throw lastErr || new Error('hand model failed to load');
  const { video, canvas, label } = cb; video.srcObject = stream; await video.play();
  const g = canvas.getContext('2d');
  let running = true, last = -1, raf;
  const S = { cx: innerWidth / 2, cy: innerHeight / 2, pinchOn: false, pinchFrames: 0, hold: {}, palmY: null, hist: [], lastSwipe: 0, wasTwo: null, wide: false, fistsGap: null, lastClap: 0, angle: null, raiseY: null, zoomGap: null, lastPalm: 0, palmX: 0, palmYc: 0, prevName: '' };
  const now = () => performance.now();
  function held(key, on, ms, fire) { // fire once when a pose is held for ms
    const h = S.hold[key] || (S.hold[key] = { t: 0, done: false });
    if (!on) { h.t = 0; h.done = false; return 0; }
    if (!h.t) h.t = now(); const p = Math.min(1, (now() - h.t) / ms);
    if (p >= 1 && !h.done) { h.done = true; fire(); } return p;
  }
  function draw(res) {
    canvas.width = video.videoWidth; canvas.height = video.videoHeight; g.clearRect(0, 0, canvas.width, canvas.height);
    const C = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
    res.landmarks.forEach((lm, k) => { g.strokeStyle = k ? '#B48CFA' : '#5EEBB5'; g.lineWidth = 2; g.beginPath();
      C.forEach(([a, b]) => { g.moveTo(lm[a].x * canvas.width, lm[a].y * canvas.height); g.lineTo(lm[b].x * canvas.width, lm[b].y * canvas.height); }); g.stroke(); });
  }
  function loop() {
    if (!running) return; raf = requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === last) return; last = video.currentTime;
    const res = lmk.detectForVideo(video, now()); draw(res);
    const hs = res.landmarks.map(pose);
    if (!hs.length) { label.textContent = 'Show your hand'; S.palmY = null; cb.onPalmRest(); held('fist', false); held('thumbs', false); held('wide', false); if (S.wide) { S.wide = false; cb.onArmsWide(false); } S.angle = null; return; }

    /* two hands: clap, arms wide, pull apart */
    if (hs.length === 2) {
      const [a, b] = hs; const gap = Math.abs(a.c.x - b.c.x);
      if (S.wasTwo != null && S.wasTwo - gap > .12 && gap < .14 && now() - S.lastClap > 1200) { S.lastClap = now(); label.textContent = 'Clap: incursion'; cb.onClap(); }
      S.wasTwo = gap;
      const wide = gap > .42 && a.name === 'palm' && b.name === 'palm';
      const pw = held('wide', wide, 700, () => { S.wide = true; cb.onArmsWide(true); });
      if (!wide && S.wide) { S.wide = false; cb.onArmsWide(false); }
      if (wide) label.textContent = S.wide ? 'Holding every timeline' : `Arms wide: hold the timelines ${Math.round(pw * 100)}%`;
      if (a.name === 'fist' && b.name === 'fist') { if (S.fistsGap == null) S.fistsGap = gap; if (gap - S.fistsGap > .25) { S.fistsGap = 1e9; label.textContent = 'Pulled apart: the timeline breaks'; cb.onBreak(); } } else S.fistsGap = null;
      const zooming = a.name === 'pinch' && b.name === 'pinch';
      if (zooming) { const dist = Math.hypot(a.c.x - b.c.x, a.c.y - b.c.y); if (S.zoomGap != null && Math.abs(dist - S.zoomGap) > .004) cb.onZoom(dist - S.zoomGap); S.zoomGap = dist; label.textContent = 'Two-hand pinch: zoom the multiverse'; return; } else S.zoomGap = null;
      if (wide || (a.name === 'fist' && b.name === 'fist')) return;
    } else { S.wasTwo = null; held('wide', false); if (S.wide) { S.wide = false; cb.onArmsWide(false); } }

    /* one primary hand (the first one found) */
    const h = hs[0];
    const tx = (1 - h.tip.x) * innerWidth, ty = h.tip.y * innerHeight; // mirrored like a mirror
    S.cx += (tx - S.cx) * .35; S.cy += (ty - S.cy) * .35;
    // pinch with hysteresis: fire on the closing edge
    const closing = S.pinchOn ? h.pinch < .38 : h.pinch < .26;
    if (closing && !S.pinchOn) { S.pinchOn = true; label.textContent = 'Pinch: through the portal'; cb.onPinch(S.cx, S.cy); }
    if (!closing) S.pinchOn = false;
    // grab: an open hand closing into a fist clicks where the open hand was pointing
    if (h.name === 'palm') { S.lastPalm = now(); S.palmX = S.cx; S.palmYc = S.cy; }
    if (h.name === 'fist' && S.prevName !== 'fist' && now() - S.lastPalm < 650) { S.hold.fist = { t: now(), done: false }; label.textContent = 'Grab: click'; cb.onGrab(S.palmX, S.palmYc); }
    S.prevName = h.name;
    let prog = 0;
    // palm: scroll by vertical motion, swipe by fast horizontal motion
    S.hist.push({ x: h.c.x, y: h.c.y, t: now() }); while (S.hist.length && now() - S.hist[0].t > 220) S.hist.shift();
    if (h.name === 'palm') {
      if (S.palmY != null) { const dy = (h.c.y - S.palmY) * innerHeight * 3.2; if (Math.abs(dy) > 1.5) cb.onPalmScroll(dy); }
      S.palmY = h.c.y;
      const f = S.hist[0]; const vx = (h.c.x - f.x) / Math.max(1, now() - f.t) * 1000;
      if (Math.abs(vx) > 1.8 && now() - S.lastSwipe > 900) { S.lastSwipe = now(); S.hist = []; label.textContent = vx < 0 ? 'Swipe: next chapter' : 'Swipe: previous chapter'; cb.onSwipe(vx < 0 ? 1 : -1); }
      if (S.raiseY != null && S.raiseY - h.c.y > .22) { S.raiseY = null; cb.onRaise(); }
      if (S.raiseY == null || h.c.y > S.raiseY) S.raiseY = h.c.y;
    } else { if (S.palmY != null) cb.onPalmRest(); S.palmY = null; S.raiseY = null; }
    // twist (point or hand): rotate the map
    if (h.name === 'point' || h.name === 'hand') { if (S.angle != null) { let d = h.ang - S.angle; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; if (Math.abs(d) > .01) cb.onTwist(-d); } S.angle = h.ang; } else S.angle = null;
    prog = Math.max(prog, held('fist', h.name === 'fist', 1600, () => cb.onFist()));
    prog = Math.max(prog, held('thumbs', h.name === 'thumbs', 500, () => cb.onThumbsUp()));
    cb.onCursor(S.cx, S.cy, prog, S.pinchOn, h.name);
    if (!label.textContent.startsWith('Swipe') || now() - S.lastSwipe > 700) label.textContent = (prog > 0 && prog < 1 ? Math.round(prog * 100) + '% · ' : '') + (NAMES[h.name] || '') + (hs.length === 2 ? ' · 2 hands' : '');
  }
  loop();
  return { stop() { running = false; cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); try { lmk.close(); } catch {} } };
}
