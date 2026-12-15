// Hand control: MediaPipe HandLandmarker (Apache-2.0), self-hosted in vendor/mediapipe.
// Four moves, one hand:
//   point                  -> aim (the cursor follows your index finger)
//   pinch                  -> go through the portal: a slow flight to the next stop, or into the star you aim at
//   wave                   -> open the case file for what you are looking at
//   two fingers (V, hold)  -> play its video
//   open palm, hold still  -> go back: close the case file, or fly back one stop
// Served from this site (vendor/mediapipe) so it works anywhere the page does; the CDN is only a fallback.
const VER = '0.10.18';
const LOCAL = new URL('../vendor/mediapipe', import.meta.url).href;
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = [`${LOCAL}/hand_landmarker.task`, 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'];

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function pose(lm) {
  const palm = d2(lm[0], lm[9]) || 1e-3;
  const ext = (tip, pip) => d2(lm[tip], lm[0]) > d2(lm[pip], lm[0]) * 1.12;
  const f = [ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)];
  const n = f.filter(Boolean).length;
  const idxOut = d2(lm[8], lm[0]) > palm * 1.0; // a curled fist also brings thumb and index together
  const pinch = idxOut ? d2(lm[4], lm[8]) / palm : 9;
  const spread = d2(lm[8], lm[12]) / palm; // V: index and middle apart
  let name = 'hand';
  if (pinch < .28) name = 'pinch';
  else if (f[0] && f[1] && !f[2] && !f[3] && spread > .35) name = 'vee';
  else if (n >= 4) name = 'palm';
  else if (f[0] && n === 1) name = 'point';
  const c = { x: (lm[0].x + lm[9].x) / 2, y: (lm[0].y + lm[9].y) / 2 };
  return { name, pinch, tip: lm[8], c, palm };
}
const NAMES = { pinch: 'Pinch: through the portal', vee: 'Two fingers: play', palm: 'Open palm: hold to go back', point: 'Point: aim', hand: 'Hand found' };

export async function startHands(cb) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NoCamera' });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  let vision, base = LOCAL;
  try { vision = await import(/* @vite-ignore */ `${LOCAL}/vision_bundle.mjs`); } catch { base = CDN; vision = await import(/* @vite-ignore */ `${CDN}/vision_bundle.mjs`); }
  const files = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
  let lmk, lastErr;
  for (const model of MODELS) for (const delegate of ['GPU', 'CPU']) {
    if (lmk) break;
    try { lmk = await vision.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numHands: 1 }); } catch (e) { lastErr = e; }
  }
  if (!lmk) throw lastErr || new Error('hand model failed to load');
  const { video, canvas, label } = cb; video.srcObject = stream; await video.play();
  const g = canvas.getContext('2d');
  let running = true, last = -1, raf;
  const now = () => performance.now();
  const S = { cx: innerWidth / 2, cy: innerHeight / 2, pinchOn: false, hist: [], lastWave: 0, lastPinch: 0, hold: {}, msg: '', msgT: 0 };
  const say = (m) => { S.msg = m; S.msgT = now(); label.textContent = m; };
  function held(key, on, ms, fire) { // fire once when a pose is held for ms; returns progress 0..1
    const h = S.hold[key] || (S.hold[key] = { t: 0, done: false });
    if (!on) { h.t = 0; h.done = false; return 0; }
    if (!h.t) h.t = now(); const p = Math.min(1, (now() - h.t) / ms);
    if (p >= 1 && !h.done) { h.done = true; fire(); } return h.done ? 0 : p;
  }
  function draw(res) {
    canvas.width = video.videoWidth; canvas.height = video.videoHeight; g.clearRect(0, 0, canvas.width, canvas.height);
    const C = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
    res.landmarks.forEach((lm) => { g.strokeStyle = doomStroke(); g.lineWidth = 2; g.beginPath();
      C.forEach(([a, b]) => { g.moveTo(lm[a].x * canvas.width, lm[a].y * canvas.height); g.lineTo(lm[b].x * canvas.width, lm[b].y * canvas.height); }); g.stroke(); });
  }
  // a wave: the open hand swings left-right-left (3 swings) within ~1.3 s
  function waved() {
    const H = S.hist; if (H.length < 6) return false;
    let swings = 0, dir = 0, ext = H[0].x;
    for (const p of H) {
      const d = p.x - ext;
      if (dir >= 0 && d > .045) { if (dir !== 1) swings++; dir = 1; ext = p.x; }
      else if (dir <= 0 && d < -.045) { if (dir !== -1) swings++; dir = -1; ext = p.x; }
      else if ((dir === 1 && p.x > ext) || (dir === -1 && p.x < ext)) ext = p.x;
    }
    return swings >= 3;
  }
  function loop() {
    if (!running) return; raf = requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === last) return; last = video.currentTime;
    const res = lmk.detectForVideo(video, now()); draw(res);
    if (!res.landmarks.length) { label.textContent = 'Show your hand'; S.hist = []; held('palm', false); held('vee', false); cb.onPose(null); return; }
    const h = pose(res.landmarks[0]);
    const tx = (1 - h.tip.x) * innerWidth, ty = h.tip.y * innerHeight; // mirrored, like a mirror
    S.cx += (tx - S.cx) * .35; S.cy += (ty - S.cy) * .35;

    // pinch, with hysteresis: fire once on the closing edge
    const closing = S.pinchOn ? h.pinch < .38 : h.pinch < .26;
    if (closing && !S.pinchOn && now() - S.lastPinch > 900) { S.pinchOn = true; S.lastPinch = now(); say('Pinch: through the portal'); cb.onPinch(S.cx, S.cy); }
    if (!closing) S.pinchOn = false;

    // wave: track the open hand's sideways swings
    const open = h.name === 'palm';
    if (open) { S.hist.push({ x: h.c.x, t: now() }); while (S.hist.length && now() - S.hist[0].t > 1300) S.hist.shift(); } else S.hist = [];
    if (open && now() - S.lastWave > 1500 && waved()) { S.lastWave = now(); S.hist = []; S.hold.palm = { t: 0, done: true }; say('Wave: case file'); cb.onWave(S.cx, S.cy); }

    // palm held still (not waving) for 0.8 s: go back
    let still = false;
    if (open && S.hist.length > 4) { const xs = S.hist.map((p) => p.x); still = Math.max(...xs) - Math.min(...xs) < .05; }
    const back = held('palm', open && still && now() - S.lastWave > 1200, 800, () => { say('Palm: back'); cb.onBack(); });
    // V held for 0.4 s: play
    const play = held('vee', h.name === 'vee', 400, () => { say('Two fingers: play'); cb.onPlay(); });

    const prog = Math.max(back, play);
    cb.onCursor(S.cx, S.cy, prog, S.pinchOn); cb.onPose(h.name);
    if (now() - S.msgT > 900) label.textContent = (prog > 0 ? Math.round(prog * 100) + '% · ' : '') + (NAMES[h.name] || '');
  }
  loop();
  return { stop() { running = false; cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); try { lmk.close(); } catch {} } };
}
// skeleton overlay in the site's Doom green (read once from the CSS token)
let _doomStroke = '';
function doomStroke() { return _doomStroke || (_doomStroke = getComputedStyle(document.documentElement).getPropertyValue('--doom').trim() || '#3DFF8A'); }
