// Hand control: MediaPipe HandLandmarker (Apache-2.0), self-hosted in vendor/mediapipe.
// One hand, one job per move:
//   point                 -> aim (the cursor follows your index finger)
//   pinch (tap)           -> go: the stop you aim at, or the next one; also presses the button under the cursor
//   pinch + drag          -> grab: scrub along the timeline, or turn the artifact in the viewer
//   swipe left / right    -> next / previous stop (fast flick of the hand; repeatable)
//   fist (hold)           -> back: closes the viewer, else one stop back; keep holding to keep going back
//   open palm (hold)      -> open the artifact viewer
//   thumbs up (hold)      -> add this stop to your path
// Power moves for the artifact viewer, passed to cb.onGesture(ev) for the page to use as it likes: snap, wave, throw,
// push / pull, clench / spread, thwip (web-shooter sign). cb.onHand(h) streams the live hand every frame (see stream()).
// Served from this site (vendor/mediapipe) so it works anywhere the page does; the CDN is only a fallback.
//
// Recognition lives in GestureEngine: a pure state machine (landmarks + timestamp in, events + cursor out),
// tested off-line in source-assets/studio/hands-test/run-v5.mjs. startHands() only wires it to the camera.
const VER = '0.10.18';
const LOCAL = new URL('../vendor/mediapipe', import.meta.url).href;
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = [`${LOCAL}/hand_landmarker.task`, 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'];

// Every threshold in one place. Distances are in palm lengths, times in ms, speeds in palm lengths per second,
// so nothing depends on how far you sit from the camera or on the camera's frame rate.
export const CFG = {
  // pinch (thumb tip to index tip over palm size); tap fires on release, drag starts once the palm moves far enough
  pinchOn: .25, pinchOff: .38, pinchArm: .55, pinchConfirm: 2, releaseConfirm: 2, pinchCooldown: 450,
  pinchMaxSpeed: 2.5, pinchZ: .5, idxOut: 1.0, tapMaxMs: 2500, dragEnabled: false, dragFrac: .03, dragMinPx: 34,
  // swipe: one sideways stroke of an open-ish hand at a natural speed (not a flick). It counts once the hand has
  // travelled swipeLen palms (or swipeFrame of the camera width, whichever is less) within swipeMaxMs, peaking above
  // swipePeak palms/s. Pointing (one finger) never swipes, so aiming is safe.
  swipeLen: 1.1, swipeFrame: .2, swipeStart: 1.3, swipePeak: 2.3, swipeRest: .5, swipeMaxMs: 950, swipeRatio: 1.3, swipeOpen: .4,
  swipeRearm: 450, swipeOpposite: 600, swipeAfterPinch: 400, swipeLostMs: 650,
  // after a swipe, the hand going back toward where that swipe started is the hand returning, not a swipe the other way:
  // it only counts once it sweeps swipePast x threshold beyond that point. The rule lifts when the hand settles back there.
  swipePast: .5, swipeHomeMs: 8000, swipeHomeRest: 300,
  // an open hand held still is how people rest their hand, so it triggers nothing unless palmEnabled
  palmEnabled: false,
  // holds
  fistFirst: 250, fistRepeat: 750,         // back: first after 0.25 s, then every 0.75 s while the fist stays closed
  palmHold: 650, palmMaxSpeed: 1.6, palmRange: .3, palmRangeMs: 300, palmEntry: 500, palmAfterSwipe: 700, palmAfterPinch: 800,
  palmFlat: .7,                            // a deliberate flat palm: least-straight finger, smoothed (relaxed hands sit at ~.45-.6)
  thumbHold: 400,
  poseGrace: 150,                          // a pose may flicker away this long without resetting a hold
  lostGrace: 300,                          // the hand may vanish this long without resetting anything
  minScore: .5,                            // handedness confidence below this counts as a dropped frame
  euro: { minCutoff: .7, beta: .006, dCutoff: 1.0 }, // One Euro cursor filter (screen px)
  drag: { minCutoff: 1.2, beta: .01, dCutoff: 1.0 },  // One Euro filter for the grab offset (screen px)
  predict: 20,                             // ms the display may extrapolate the cursor between camera frames
  margin: { l: .08, r: .08, t: .06, b: .2 }, // camera edges you need not reach: the screen maps to the inner box

  // ---- power moves: extra events for the artifact viewer (snap, wave, throw, push/pull, clench/spread, thwip).
  // They never change the moves above; the page decides what each one does. A missed move is better than a false one.
  // Finger extension is a reach ratio: fingertip vs middle joint distance from the wrist (~1.3 straight, < 1 curled).
  // Distances hold up far better than joint angles under landmark noise. ext 0..1 maps extLo..extHi.
  extLo: .72, extHi: 1.3,
  // snap: the thumb pad on the MIDDLE fingertip (nearer it than to the index tip by snapNearer palms), the middle finger
  // reaching out (tip snapReach palms from the wrist, so not a fist), the hand steady, held snapHold ms. Then the middle finger
  // flicks into the palm. A real snap takes 30-70 ms, one or two camera frames, so the release is judged against the last
  // contact frame, never frame to frame. Clean: within snapWin the gap grows snapJump and the middle tip's reach drops
  // snapDrop. Forgiving: within snapLoose the gap grows snapLooseJump to at least snapOut and the middle ends curled
  // (reach <= snapCurl). A middle finger that straightens instead (a thumb-middle pinch let go) is never a snap.
  snapOn: .3, snapNearer: .08, snapReach: .82, snapHold: 60, snapGrace: 100, snapStill: .05, snapWin: 150, snapJump: .3, snapDrop: .2,
  snapLoose: 160, snapLooseJump: .2, snapOut: .45, snapCurl: .78, snapCool: 600,
  snapEatFist: 400,                        // the hand closes after a snap: a fist that starts within this is not "back"
  snapPendMax: 1000,                       // a pinch tap held back while a snap may still follow is dropped if older than this
  // wave: an open hand (waveFingers extended) swinging side to side. A turn counts once the hand has come back waveSwing
  // palms from its furthest point. waveTurns turns, all within waveWin of the first swing's start, no half-swing longer than
  // waveHalf, sideways (|dx| >= waveRatio |dy|), the smallest swing at least waveAmp of the largest. A pause (waveDwell ms
  // under waveRest palms/s) ends it: that is a swipe and its return. Re-arms after waveRestRearm ms of rest or waveRearm ms.
  waveFingers: 3, waveSwing: .35, waveTurns: 2, waveWin: 1600, waveHalf: 700, waveRatio: .8, waveAmp: .3,
  waveRest: .6, waveDwell: 200, waveRestRearm: 400, waveRearm: 1200,
  // throw: one fast stroke of the palm, any direction, any hand shape but pointing, pinching or the web sign. It counts at
  // release (speed under throwEnd x its peak) if it peaked over throwPeak palms/s and covered throwLen palms in the last
  // throwMs, then fires throwConfirm ms later unless the hand swings straight back (over throwBack x the peak: a wave).
  // A stroke that starts right after a fast stroke the other way (over throwRebound x its peak) is a wave's swing too.
  throwStart: 2, throwPeak: 3.5, throwLen: .7, throwMs: 350, throwEnd: .45, throwConfirm: 100, throwBack: .45, throwRebound: .6,
  throwCool: 500, throwAfterPinch: 400,
  // after a throw, the hand coming back toward where it started is the return, not a throw: it only counts once it ends
  // throwPast palms beyond that start. The rule lifts once the hand rests there throwHomeRest ms (or after throwHomeMs).
  throwPast: .5, throwHomeRest: 300, throwHomeMs: 8000,
  // push / pull: the open palm moving toward / away from the camera. Palm size grows (shrinks) by pushGrow within pushMs
  // on two frames running, with at least pushOpen of the frames open, and the palm staying within pushSide palms sideways
  // once the perspective drift of a nearing hand is taken out. strength 0..1 = growth rate / pushRate (per second).
  // The way back (a pull after a push) is the hand returning unless it ends pushPast beyond the starting size.
  pushGrow: 1.18, pushMs: 300, sizeMs: 50, pushOpen: .75, pushSide: .5, pushRate: 2, pushCool: 600, pushPast: .07, pushHomeRest: 300, pushEntry: 300,
  // clench / spread: open hand <-> fist within gripMs (last frame of one to first frame of the other). The old pose must have
  // lasted 2 frames and the new one must hold 2 frames, so a single misread frame never counts. Open: mean finger extension
  // >= gripOpen with 3+ fingers out (a relaxed open hand counts; the web sign does not). Bunched fingertips (all within bunch
  // palms of the thumb tip) also count as closed for spread. Eased motion crosses the poses fast even when slow overall, so
  // the fingers must also move: mean extension changing at gripRate per second (over ~60 ms) somewhere in the move.
  gripMs: 300, gripCool: 300, gripOpen: .55, gripRate: 3, bunch: .45,
  // thwip (web-shooter sign): index + pinky out (reach >= thwipOut), middle + ring curled (<= thwipIn), thumb free; two frames
  // to form, then it holds through looser readings. Fires once held thwipHold ms, then on each quick flick while held:
  // palm speed over thwipFlick palms/s or palm size up thwipGrow within thwipGrowMs. Re-arms under thwipRearm palms/s.
  thwipOut: 1.15, thwipIn: .92, thwipKeepOut: 1.05, thwipKeepIn: 1.0, thwipHold: 120, thwipCool: 350, thwipFlick: 2.5, thwipRearm: 1.2,
  thwipGrow: 1.08, thwipGrowMs: 150,
  // the live hand stream (onHand): palm centre One Euro (screen px); smoothing of velocity, finger extension, palm size (ms)
  handEuro: { minCutoff: 1.5, beta: .02, dCutoff: 1.0 }, handV: 60, handExt: 40, handSize: 80,
};

// One Euro filter (Casiez et al. 2012): heavy smoothing when still, light when moving. Real timestamps.
export class OneEuro {
  constructor({ minCutoff, beta, dCutoff }) { Object.assign(this, { minCutoff, beta, dCutoff }); this.reset(); }
  reset() { this.x = null; this.dx = 0; this.t = 0; }
  static a(cut, dt) { const r = 2 * Math.PI * cut * dt; return r / (r + 1); }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.dx = 0; this.t = t; return x; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    this.dx += OneEuro.a(this.dCutoff, dt) * ((x - this.x) / dt - this.dx);
    this.x += OneEuro.a(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
}

// Geometry from one frame. lm: image landmarks (x/width, y/height, z); wl: optional world landmarks (metres, true 3D).
// aspect = video width / height, so image x, y and z share one unit.
const PALM = [0, 5, 9, 13, 17], FING = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const v3 = (P, a, b) => [P[b][0] - P[a][0], P[b][1] - P[a][1], P[b][2] - P[a][2]];
const cosv = (u, v) => (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1e-9);
export function features(lm, aspect = 4 / 3, cfg = CFG, wl = null) {
  const P = lm.map((p) => [p.x * aspect, p.y, (p.z || 0) * aspect]);
  const Q = wl && wl.length === 21 ? wl.map((p) => [p.x, p.y, p.z || 0]) : P; // joint angles: true 3D when we have it
  const d = (A, a, b, zw = 1) => Math.hypot(A[a][0] - A[b][0], A[a][1] - A[b][1], (A[a][2] - A[b][2]) * zw);
  // palm size from five rigid segments (four wrist-to-knuckle + knuckle width), so it survives tilt and turn
  const palm = (d(P, 0, 5) + d(P, 0, 9) + d(P, 0, 13) + d(P, 0, 17) + d(P, 5, 17) * 1.27) / 5 || 1e-3;
  // each finger: how straight it is (knuckle->middle joint vs middle joint->tip) and whether the tip reaches past the joint
  const bend = FING.map(([m, p, t]) => cosv(v3(Q, m, p), v3(Q, p, t)));
  const reach = FING.map(([, p, t]) => d(Q, t, 0, .5) > d(Q, p, 0, .5));
  const ext = bend.map((c, i) => c > .5 && reach[i]);
  const curl = bend.map((c, i) => c < .2 || !reach[i]);
  const nExt = ext.filter(Boolean).length, nCurl = curl.filter(Boolean).length, flat = Math.min(...bend);
  // thumb up: the thumb is straight, points up in the image and its tip sits clearly above the index knuckle
  const tUp = P[2][1] - P[4][1], tSide = Math.abs(P[4][0] - P[2][0]);
  const thumbUp = cosv(v3(Q, 2, 3), v3(Q, 3, 4)) > .4 && tUp > .3 * palm && tUp > tSide * .8 && P[4][1] < P[5][1] - .25 * palm;
  const c = [0, 0]; PALM.forEach((i) => { c[0] += P[i][0] / 5; c[1] += P[i][1] / 5; });
  // ---- for the power moves. rho: fingertip vs middle joint distance from the wrist (~1.3 straight, < 1 curled).
  const rho = FING.map(([, p, t]) => d(Q, t, 0, .5) / (d(Q, p, 0, .5) || 1e-9));
  const s = rho.map((v) => clamp01((v - cfg.extLo) / (cfg.extHi - cfg.extLo)));
  // image z is noisy: half weight (as for the pinch gap); world landmarks are true 3D
  const zw = Q === P ? .5 : 1, vz = (a, b) => [Q[b][0] - Q[a][0], Q[b][1] - Q[a][1], (Q[b][2] - Q[a][2]) * zw];
  const tb = (cosv(vz(1, 2), vz(2, 3)) + cosv(vz(2, 3), vz(3, 4))) / 2; // thumb: mean cosine of its two joints
  let sp = 0; for (let i = 0; i < 3; i++) { // spread: angle between neighbouring fingers, counted only as far as both are straight
    const a = Math.acos(Math.max(-1, Math.min(1, cosv(vz(FING[i][0], FING[i][2]), vz(FING[i + 1][0], FING[i + 1][2])))));
    sp += a * Math.min(s[i], s[i + 1]) / 3;
  }
  let wx = 0; for (const i of WAVEPTS) wx += P[i][0] / 8; // wave point: knuckles + fingertips, so a wave from the wrist counts too
  let bunch = 0; for (const i of [8, 12, 16, 20]) bunch = Math.max(bunch, d(P, i, 4, .5) / palm);
  // palm size for push / pull: as palm, with the noisy image z at half weight (a still hand's size then holds within ~2%)
  const ps = (d(P, 0, 5, .5) + d(P, 0, 9, .5) + d(P, 0, 13, .5) + d(P, 0, 17, .5) + d(P, 5, 17, .5) * 1.27) / 5 || 1e-3;
  return { ext, curl, nExt, nCurl, flat, thumbUp, palm, idxReach: d(P, 8, 0), gap: d(P, 4, 8, cfg.pinchZ), c, tip: lm[8],
    rho, s: [clamp01((tb - .3) / .65), ...s], spread: clamp01((sp * 180 / Math.PI - 4) / 16), wx, bunch, ps,
    m: d(P, 4, 12, cfg.pinchZ) / palm, gi: d(P, 4, 8, cfg.pinchZ) / palm, midR: d(P, 12, 0, .5) / palm,
    mc: [(P[4][0] + P[12][0]) / 2, (P[4][1] + P[12][1]) / 2], idir: [P[8][0] - P[5][0], P[8][1] - P[5][1]], hdir: [P[9][0] - P[0][0], P[9][1] - P[0][1]] };
}
const WAVEPTS = [5, 9, 13, 17, 8, 12, 16, 20];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class GestureEngine {
  constructor(cfg = {}) {
    this.cfg = { ...CFG, ...cfg, euro: { ...CFG.euro, ...cfg.euro }, drag: { ...CFG.drag, ...cfg.drag }, margin: { ...CFG.margin, ...cfg.margin } };
    this.fx = new OneEuro(this.cfg.euro); this.fy = new OneEuro(this.cfg.euro); this.gx = new OneEuro(this.cfg.drag); this.gy = new OneEuro(this.cfg.drag);
    this.hx = new OneEuro(this.cfg.handEuro); this.hy = new OneEuro(this.cfg.handEuro);
    this.t = 0; this.aspect = 4 / 3; this.W = 1280; this.H = 800; this.lastPinch = this.pinchEnd = this.lastSwipe = -1e9; this.swipeDir = 0; this.gone = null; this.home = null; this.homeRest = 0;
    // power-move cooldowns and "returning hand" memories outlive a lost hand, like the swipe's
    this.lastSnap = this.snapT = this.lastThrow = this.lastPush = this.lastThwip = this.lastGrip = -1e9; this.thHome = null; this.pushHome = null; this.pend = null;
    this.reset();
  }
  reset() { // hand gone: forget everything but the cooldowns (an open grab is ended by update())
    Object.assign(this, { hand: false, lost: 0, seen: 0, palm: 0, cPrev: null, speed: 0, gapPrev: null, gapVel: 0, fastT: -1e9,
      pinched: false, below: 0, above: 0, trail: [], hist: [], chist: [], hold: {}, cur: null, pose: null, lock: null, freeze: false,
      grab: null, prog: 0, holdKey: null, close: 0, fist: { on: false, start: 0, last: 0, next: 0, stop: false }, swipeShow: -1e9, stroke: null });
    // power moves: motion history (palm centre, wave point, size, velocity), and one small state per move
    Object.assign(this, { mh: [], vel: [0, 0], sn: { acc: 0, lastT: -1e9, armed: false, m: 0, r: 0, x: 0, y: 0 }, wv: { q: null, rest: 0, off: 0, armed: true, fired: -1e9 },
      th: null, thPend: null, pushN: 0, gr: { cls: null, n: 0, start: 0, prev: null, prevN: 0, prevEnd: -1e9 },
      tw: { n: 0, on: false, off: 0, acc: 0, done: false, armed: false }, hs: null });
    this.fx.reset(); this.fy.reset(); this.gx.reset(); this.gy.reset(); this.hx.reset(); this.hy.reset();
  }
  held(key, on, ms, dt) { // accumulate time in a pose; short flickers pause instead of resetting; fires once per hold
    const h = this.hold[key] || (this.hold[key] = { acc: 0, off: 0, done: false });
    if (on) { h.off = 0; if (!h.done) h.acc += dt; } else if ((h.off += dt) > this.cfg.poseGrace) { h.acc = 0; h.done = false; }
    if (!h.done && h.acc >= ms) { h.done = true; return 2; } // 2 = fire now
    return h.done ? 0 : clamp01(h.acc / ms);
  }
  stopRepeat() { this.fist.stop = true; }
  // swipe distance: swipeLen palms, but never more than swipeFrame of the camera width (a hand close to the camera is big)
  swipeThr() { return Math.min(this.cfg.swipeLen * this.palm, this.cfg.swipeFrame * this.aspect); }
  // dir is in screen terms: -1 = to the left (next), +1 = to the right (previous)
  // x: where the palm is now, x0: where this stroke started (image units). After a swipe, a stroke the other way that
  // stays on the near side of where that swipe started ("home") is the hand returning: it never counts, however fast.
  returning(dir, t, x) {
    const H = this.home; return !!H && dir !== this.swipeDir && t - H.t < this.cfg.swipeHomeMs && x != null && (x - H.x) * -dir < this.cfg.swipePast * this.swipeThr();
  }
  trySwipe(dir, t, out, x = null, x0 = null) {
    const C = this.cfg, since = t - this.lastSwipe;
    if (since <= C.swipeRearm || (dir !== this.swipeDir && since < C.swipeOpposite) || this.returning(dir, t, x)) return false;
    out.events.push({ type: 'swipe', dir }); this.lastSwipe = t; this.swipeDir = dir; this.swipeShow = t;
    this.home = x0 != null ? { x: x0, t } : null; this.homeRest = 0;
    this.hold.palm = { acc: 0, off: 0, done: false }; return true;
  }
  // a palm-centre offset (image units, aspect-scaled) as screen px, mirrored like the cursor
  toScreen(c, W, H) { const M = this.cfg.margin; return [-c[0] / this.aspect / (1 - M.l - M.r) * W, c[1] / (1 - M.t - M.b) * H]; }
  // lm: 21 landmarks or null; t: ms; W,H: screen px; aspect: video w/h; score: handedness confidence; wl: world landmarks
  // out.h: the live hand (see stream()) when this frame had one; null once, on the frame the hand is given up for lost
  update(lm, t, { W = 1280, H = 800, aspect = 4 / 3, score = 1, wl = null } = {}) {
    const C = this.cfg, dt = Math.min(100, Math.max(0, t - (this.t || t))); this.t = t; this.aspect = aspect; this.W = W; this.H = H;
    const out = { events: [], pose: this.pose, prog: this.prog, hold: this.holdKey, pinching: this.pinched, dragging: !!this.grab?.on, closeness: this.close, hand: this.hand, size: this.palm };
    if (!lm || score < C.minScore) { // dropped frame: keep the last state, and only give up after lostGrace
      // a stroke under way when the hand blurs out or leaves the camera's view still counts (common with a phone held close)
      if (this.hand && this.lost === 0) {
        const S = this.stroke, l = this.hist[this.hist.length - 1];
        if (S && !S.fired && l && t - S.lastFast < 160 && S.peak >= C.swipePeak * .8 && S.len >= this.swipeThr() * .45 && S.ok) { this.trySwipe(-S.dir, t, out, l.x, S.o.x); S.fired = true; }
        if (l) this.gone = { t, x: l.x, y: l.y, fired: !!(S && S.fired) || t - this.lastSwipe < 200 };
        this.stroke = null;
        this.throwLost(t, out);
      }
      this.lost += dt;
      this.flushTap(t, out);
      if (this.hand && this.lost > C.lostGrace) { if (this.grab?.on) out.events.push({ type: 'grabend', dx: this.grab.dx, dy: this.grab.dy }); this.reset(); out.h = null; }
      if (!this.hand) Object.assign(out, { hand: false, pose: null, prog: 0, hold: null, pinching: false, dragging: false, closeness: 0 });
      return out;
    }
    this.lost = 0; const first = !this.hand; if (first) this.seen = t; this.hand = true; out.hand = true;
    const F = features(lm, aspect, C, wl);
    // the hand came back after a short blur or exit, clearly further along: that was a swipe too fast for the camera
    const G = this.gone; this.gone = null;
    if (G && !G.fired && t - G.t <= C.swipeLostMs && this.palm && !this.pinched && t - this.pinchEnd > C.swipeAfterPinch) {
      const dx = F.c[0] - G.x, dy = F.c[1] - G.y;
      if (Math.abs(dx) >= this.swipeThr() && Math.abs(dx) >= C.swipeRatio * Math.abs(dy) && F.nExt >= 2) this.trySwipe(dx > 0 ? -1 : 1, t, out, F.c[0], G.x);
    }
    const ka = first ? 1 : 1 - Math.exp(-dt / 200); this.palm += (F.palm - this.palm) * ka; // smoothed palm size
    const palm = this.palm;
    if (this.cPrev && dt > 0) { // palm-centre speed; any fast frame blocks pinches for a moment (blur can fake a pinch)
      const v = Math.hypot(F.c[0] - this.cPrev[0], F.c[1] - this.cPrev[1]) / palm / (dt / 1000); this.speed += (v - this.speed) * (1 - Math.exp(-dt / 100));
      if (v > C.pinchMaxSpeed) this.fastT = t;
    }
    this.cPrev = F.c;
    this.flat = first ? F.flat : this.flat + (F.flat - this.flat) * (1 - Math.exp(-dt / 100));
    this.chist.push({ t, x: F.c[0], y: F.c[1] }); while (t - this.chist[0].t > 400) this.chist.shift();
    this.motion(F, t, first);
    // the snap runs before the pose and the pinch: its set pose is not a fist, and a snap eats the pinch of the same contact
    const snapSet = this.snapStep(F, t, dt, out);

    // ---- pose
    const idxOut = F.idxReach > palm * C.idxOut;
    const r = idxOut ? F.gap / palm : 9;
    const fistish = !idxOut && F.nCurl >= 3 && F.nExt === 0;
    const isThumb = fistish && F.thumbUp, isFist = fistish && !F.thumbUp && !snapSet;
    const open = F.nExt >= 4 && r > C.pinchArm; // thumb away from the index: a hand closing into a pinch is not a palm

    // cursor: index tip, mirrored, inner camera box mapped to the screen, One Euro filtered.
    // A curled index (fist, thumbs up) would drag the cursor down, so the cursor holds still then.
    if (!fistish || !this.cur) {
      const M = C.margin, u = clamp01((1 - F.tip.x - M.l) / (1 - M.l - M.r)), v = clamp01((F.tip.y - M.t) / (1 - M.t - M.b));
      const cx = this.fx.filter(u * W, t), cy = this.fy.filter(v * H, t);
      const pc = this.cur, ds = pc && dt > 0 ? 1000 / dt : 0;
      this.cur = { x: cx, y: cy, vx: pc ? (cx - pc.x) * ds : 0, vy: pc ? (cy - pc.y) * ds : 0, t };
    } else this.cur = { ...this.cur, vx: 0, vy: 0, t };
    const cx = this.cur.x, cy = this.cur.y;

    // ---- pinch: hysteresis, N-sample confirm, motion + fist gates. Tap = release without moving; drag = moved while pinched
    if (this.gapPrev !== null && dt > 0) this.gapVel += ((r - this.gapPrev) / (dt / 1000) - this.gapVel) * (1 - Math.exp(-dt / 60));
    this.gapPrev = idxOut ? r : null; if (!idxOut) this.gapVel = 0;
    this.trail.push({ t, x: cx, y: cy, r }); while (t - this.trail[0].t > 500) this.trail.shift();
    if (!this.pinched) {
      this.below = r < C.pinchOn && !fistish && this.speed < C.pinchMaxSpeed && t - this.fastT > 200 ? this.below + 1 : 0;
      if (this.below >= C.pinchConfirm && t - this.lastPinch > C.pinchCooldown) {
        this.pinched = true; this.above = 0; this.lastPinch = t;
        this.lock = this.aimAt(t); this.gx.reset(); this.gy.reset();
        this.grab = { c0: F.c.slice(), at: t, on: false, dx: 0, dy: 0 };
      }
    } else {
      this.above = r > C.pinchOff ? this.above + 1 : 0;
      const g = this.grab, raw = this.toScreen([F.c[0] - g.c0[0], F.c[1] - g.c0[1]], W, H);
      g.dx = this.gx.filter(raw[0], t); g.dy = this.gy.filter(raw[1], t);
      if (C.dragEnabled && !g.on && Math.hypot(g.dx, g.dy) > Math.max(C.dragMinPx, C.dragFrac * W)) { g.on = true; out.events.push({ type: 'grabstart', x: this.lock.x, y: this.lock.y }); }
      if (g.on) out.events.push({ type: 'grab', dx: g.dx, dy: g.dy });
      if (this.above >= C.releaseConfirm) {
        // after a drag the hand usually travels back: treat the drag like a swipe so its return stroke is swallowed
        if (g.on) { out.events.push({ type: 'grabend', dx: g.dx, dy: g.dy }); if (Math.abs(g.dx) > Math.abs(g.dy)) { this.swipeDir = g.dx < 0 ? -1 : 1; this.lastSwipe = t; } }
        else if (t - g.at < C.tapMaxMs && !g.eaten) { // eaten: a snap fired from this contact
          const ev = { type: 'pinch', x: this.lock.x, y: this.lock.y };
          if (this.snapLive(t)) this.pend = { ev, t }; else out.events.push(ev); // a snap may still follow: hold the tap back
        }
        this.pinched = false; this.lock = null; this.grab = null; this.pinchEnd = t;
      }
    }
    // the cursor holds still while the fingers close (so the pinch does not drag the aim off a star) and while pinched
    this.freeze = this.pinched || (r < C.pinchArm && this.gapVel < -1.2);
    if (this.freeze && !this.pinched) this.lock = this.aimAt(t);
    out.closeness = this.pinched ? 1 : clamp01((C.pinchArm - r) / (C.pinchArm - C.pinchOn));
    out.pinching = this.pinched; out.dragging = !!this.grab?.on;

    // ---- swipe: follow one sideways stroke of the palm centre from where it started moving to where it is now
    const Q = this.hist, qL = Q[Q.length - 1];
    // a tracking glitch: no hand moves 0.8 palm within one 30 fps frame (a hard flick peaks near 0.55). Start the stroke history over rather than call it a swipe
    if (qL && t - qL.t < 50 && Math.abs(F.c[0] - qL.x) > .8 * palm) { Q.length = 0; this.stroke = null; }
    Q.push({ t, x: F.c[0], y: F.c[1], open: F.nExt >= 2 && !this.pinched });
    while (Q.length && t - Q[0].t > 1200) Q.shift();
    out.stroke = null;
    if (this.pinched || t - this.pinchEnd <= C.swipeAfterPinch) this.stroke = null;
    else if (Q.length >= 3) {
      let j = Q.length - 1; while (j > 0 && t - Q[j].t < 70) j--; // horizontal speed over the last ~70 ms, palms/s
      const vx = (F.c[0] - Q[j].x) / palm / Math.max(.001, (t - Q[j].t) / 1000);
      // the hand has come back and settled near where the last swipe started: a swipe either way counts again
      if (this.home) { if (Math.abs(vx) < C.swipeRest && Math.abs(F.c[0] - this.home.x) < .5 * this.swipeThr()) { if ((this.homeRest += dt) >= C.swipeHomeRest) this.home = null; } else this.homeRest = 0; }
      let S = this.stroke;
      if (S && (vx * S.dir < -C.swipeRest || t - S.lastFast > 170)) S = this.stroke = null; // reversed, or came to rest
      if (!S && Math.abs(vx) > C.swipeStart) { // a stroke begins: walk back to where this movement started
        const dir = Math.sign(vx); let o = Q.length - 1, rest = 0;
        for (let i = Q.length - 2; i >= 0; i--) {
          const seg = (Q[i + 1].x - Q[i].x) * dir, sdt = Math.max(1, Q[i + 1].t - Q[i].t);
          if (seg < -.03 * palm || t - Q[i].t > C.swipeMaxMs) break;
          if (seg / palm / (sdt / 1000) < C.swipeRest) { rest += sdt; if (rest > 90) break; } else { rest = 0; o = i; }
        }
        S = this.stroke = { dir, o: Q[o], peak: 0, lastFast: t, fired: false, len: 0, ok: false };
      }
      if (S) {
        if (vx * S.dir > C.swipeRest) S.lastFast = t;
        S.peak = Math.max(S.peak, vx * S.dir);
        const thr = this.swipeThr(); S.len = (F.c[0] - S.o.x) * S.dir;
        const seg = Q.filter((p) => p.t >= S.o.t), openFrac = seg.filter((p) => p.open).length / seg.length;
        S.ok = openFrac >= C.swipeOpen && S.len >= C.swipeRatio * Math.abs(F.c[1] - S.o.y);
        if (!S.fired && S.ok && !this.returning(-S.dir, t, F.c[0])) { // no meter for a returning hand
          out.stroke = { dir: -S.dir, p: clamp01(S.len / thr) }; // screen direction (the image is mirrored)
          if (S.len >= thr && t - S.o.t <= C.swipeMaxMs && S.peak >= C.swipePeak && this.trySwipe(-S.dir, t, out, F.c[0], S.o.x)) { S.fired = true; out.stroke = null; }
        }
      }
    }

    // ---- fist held: back, then again every fistRepeat while it stays closed. Wall-clock timing, so dropped
    // camera frames neither pause nor reset it; it only resets once the fist has been open for poseGrace.
    const fs = this.fist;
    if (isFist && !this.pinched) {
      if (!fs.on || t - fs.last > C.lostGrace) Object.assign(fs, { on: true, start: t, next: t + C.fistFirst, stop: t - this.snapT < C.snapEatFist });
      fs.last = t;
      if (!fs.stop && t >= fs.next) { out.events.push({ type: 'back' }); fs.next = t + C.fistRepeat; }
    } else if (fs.on && t - fs.last > C.poseGrace) fs.on = false;
    const fistProg = fs.on && !fs.stop ? clamp01(1 - (fs.next - t) / (fs.next - fs.start <= C.fistFirst ? C.fistFirst : C.fistRepeat)) : 0;

    // ---- open palm held still: open the artifact viewer (not right after the hand appears, not after a swipe)
    let still = false;
    if (open) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, span = 0;
      for (const p of this.chist) if (t - p.t <= C.palmRangeMs) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); span = Math.max(span, t - p.t); }
      still = span >= 150 && Math.max(x1 - x0, y1 - y0) < C.palmRange * palm && this.speed < C.palmMaxSpeed;
    }
    const pOk = C.palmEnabled && still && this.flat > C.palmFlat && t - this.seen > C.palmEntry && t - this.lastSwipe > C.palmAfterSwipe && t - this.pinchEnd > C.palmAfterPinch;
    const palmP = this.held('palm', pOk, C.palmHold, dt);
    if (palmP === 2) out.events.push({ type: 'palm' });
    const thumbP = this.held('thumb', isThumb && !this.pinched, C.thumbHold, dt);
    if (thumbP === 2) out.events.push({ type: 'thumb' });

    // ---- power moves: after the moves above, whose state they read but never change (a snap's eaten pinch/fist aside)
    this.thwipStep(F, t, dt, out);
    this.throwStep(F, t, dt, out);
    this.waveStep(F, t, dt, out);
    this.pushStep(F, t, dt, out);
    this.gripStep(F, t, out, isFist, r > C.pinchArm && F.nExt >= 3 && (F.s[1] + F.s[2] + F.s[3] + F.s[4]) / 4 >= C.gripOpen);
    this.flushTap(t, out);

    // ---- what the UI shows
    const P = { fist: fistProg, palm: palmP === 2 ? 1 : palmP, thumb: thumbP === 2 ? 1 : thumbP };
    const key = Object.keys(P).reduce((a, b) => (P[b] > P[a] ? b : a));
    out.prog = P[key]; out.hold = out.prog > 0 ? key : null;
    // the web sign outranks point: it holds through a pinky misread for a frame, so the two never swap back and forth
    const base = this.pinched || r < C.pinchOn ? 'pinch' : isThumb ? 'thumb' : isFist ? 'fist'
      : open ? 'palm' : this.tw.on ? 'thwip' : F.ext[0] && F.nExt === 1 ? 'point' : 'hand';
    let name = this.grab?.on ? 'drag' : base;
    if (t - this.swipeShow < 350) name = 'swipe';
    this.pose = out.pose = name; this.prog = out.prog; this.holdKey = out.hold; this.close = out.closeness;
    out.h = this.stream(lm, F, t, base);
    return out;
  }
  // where you were aiming before the fingers started to close: 60 ms before the gap last read "open"
  aimAt(t) {
    const T = this.trail; let i = T.length - 1; while (i >= 0 && T[i].r < this.cfg.pinchArm) i--;
    const ref = i >= 0 ? T[i].t - 60 : t - 120; let j = T.length - 1; while (j > 0 && T[j].t > ref) j--;
    return { x: T[j].x, y: T[j].y };
  }
  // where to draw the cursor at display time t: frozen during a pinch (and carried along by a grab), else nudged forward
  cursorAt(t) {
    const c = this.cur; if (!c) return null;
    if (this.freeze && this.lock) return this.grab?.on ? { x: this.lock.x + this.grab.dx, y: this.lock.y + this.grab.dy } : { x: this.lock.x, y: this.lock.y };
    const k = Math.min(Math.max(0, t - c.t), this.cfg.predict) / 1000;
    return { x: c.x + c.vx * k, y: c.y + c.vy * k };
  }

  // ================================ power moves ================================
  // image point (x / video width, y / video height) -> screen px, mirrored through the cursor's inner box, clamped to the screen
  scr(x, y) { const M = this.cfg.margin; return [clamp01((1 - x - M.l) / (1 - M.l - M.r)) * this.W, clamp01((y - M.t) / (1 - M.t - M.b)) * this.H]; }
  evAt(type, c, extra) { const [x, y] = this.scr(c[0] / this.aspect, c[1]); return { type, x, y, ...extra }; } // c: aspect-scaled, like F.c

  // motion history for the power moves: palm centre, wave point, palm size, palm velocity (palms/s over ~60 ms), last 1.2 s
  motion(F, t) {
    const C = this.cfg, H = this.mh, l = H[H.length - 1], palm = this.palm;
    // a tracking glitch (0.8 palm in one frame, as for the swipe): start the history and every stroke over
    if (l && t - l.t < 50 && Math.hypot(F.c[0] - l.x, F.c[1] - l.y) > .8 * palm) { H.length = 0; this.th = null; this.thPend = null; this.wv.q = null; }
    let j = H.length - 1; while (j > 0 && t - H[j].t < 60) j--;
    const b = H[j], k = b && t > b.t ? 1000 / (t - b.t) / palm : 0;
    this.vel = b ? [(F.c[0] - b.x) * k, (F.c[1] - b.y) * k] : [0, 0];
    const sz = l ? l.s + (F.ps - l.s) * (1 - Math.exp(-(t - l.t) / C.sizeMs)) : F.ps; // palm size, smoothed over ~sizeMs
    H.push({ t, x: F.c[0], y: F.c[1], wx: F.wx, s: sz, e: (F.s[1] + F.s[2] + F.s[3] + F.s[4]) / 4, vx: this.vel[0], vy: this.vel[1], open: F.nExt >= 4, pt: F.ext[0] && F.nExt === 1 });
    while (t - H[0].t > 1200) H.shift();
  }

  // ---- snap. Returns true while the hand holds the snap's set pose (thumb on the middle fingertip).
  snapStep(F, t, dt, out) {
    const C = this.cfg, S = this.sn;
    if (F.m < C.snapOn && F.m + C.snapNearer < F.gi && F.midR >= C.snapReach && this.speed < C.pinchMaxSpeed) {
      if (t - S.lastT > C.snapGrace) { S.acc = 0; S.armed = false; S.m = F.m; S.r = F.midR; } // a new contact
      // the set pose still intact (not already sliding toward the palm): the release is timed from the last such frame,
      // so a middle finger curling in slowly never passes for a snap
      if (F.m < S.m + C.snapStill && F.midR > S.r - 2 * C.snapStill) {
        S.acc += dt; S.lastT = t; S.m = Math.min(S.m, F.m); S.r = Math.max(S.r, F.midR); S.x = F.mc[0]; S.y = F.mc[1]; // anchored: no drifting along
        if (S.acc >= C.snapHold) S.armed = true;
      }
      return S.armed; // only a set held snapHold stops a fist: one jittery fist frame must not
    }
    if (!S.armed) return false;
    const el = t - S.lastT, jump = F.m - S.m;
    if (el > C.snapLoose) { S.armed = false; S.acc = 0; return false; }
    const clean = el <= C.snapWin && jump >= C.snapJump && S.r - F.midR >= C.snapDrop;
    const loose = jump >= C.snapLooseJump && F.m >= C.snapOut && F.midR <= C.snapCurl;
    if ((clean || loose) && t - this.lastSnap > C.snapCool) {
      out.events.push(this.evAt('snap', [S.x, S.y]));
      this.lastSnap = this.snapT = t; S.armed = false; S.acc = 0;
      if (this.grab) this.grab.eaten = true; this.pend = null; // the pinch from the same contact never fires
      if (this.fist.on) this.fist.stop = true;                 // nor does the fist the hand snaps into
    }
    return false;
  }
  snapLive(t) { const S = this.sn; return S.armed && t - S.lastT <= this.cfg.snapLoose; }
  // a held-back pinch tap goes out once no snap can follow it any more (or is dropped if it has gone stale)
  flushTap(t, out) { if (this.pend && !this.snapLive(t)) { if (t - this.pend.t <= this.cfg.snapPendMax) out.events.push(this.pend.ev); this.pend = null; } }

  // ---- throw
  throwStep(F, t, dt, out) {
    const C = this.cfg, palm = this.palm, v = this.vel, sp = Math.hypot(v[0], v[1]), H = this.mh;
    const Hm = this.thHome; // the return rule lifts once the hand rests back near where the last throw started
    if (Hm) { if (t - Hm.t > C.throwHomeMs) this.thHome = null;
      else if (sp < C.swipeRest && Math.hypot(F.c[0] - Hm.o[0], F.c[1] - Hm.o[1]) < .5 * Hm.len) { if ((Hm.rest += dt) >= C.throwHomeRest) this.thHome = null; } else Hm.rest = 0; }
    const P = this.thPend;
    if (P) { if (v[0] * P.u[0] + v[1] * P.u[1] < -C.throwBack * P.peak) this.thPend = null; else if (t - P.t >= C.throwConfirm) this.throwFire(P, t, out); }
    let T = this.th;
    if (!T && sp >= C.throwStart) { // a stroke begins: walk back to where this movement started (as for the swipe)
      const u = [v[0] / sp, v[1] / sp]; let o = H.length - 1, rest = 0;
      for (let i = H.length - 2; i >= 0; i--) {
        const seg = ((H[i + 1].x - H[i].x) * u[0] + (H[i + 1].y - H[i].y) * u[1]) / palm, sdt = Math.max(1, H[i + 1].t - H[i].t);
        if (seg < -.03 || t - H[i].t > 600) break;
        if (seg / (sdt / 1000) < C.swipeRest) { rest += sdt; if (rest > 90) break; } else { rest = 0; o = i; }
      }
      T = this.th = { o: H[o], u, peak: 0, n: 0, pt: 0, bad: false };
    }
    if (!T) return;
    T.n++; if (F.ext[0] && F.nExt === 1) T.pt++;
    if (this.pinched || t - this.pinchEnd <= C.throwAfterPinch || this.tw.on) T.bad = true; // dragging, or the web sign's own flick
    T.peak = Math.max(T.peak, sp);
    if (sp >= C.throwEnd * T.peak) { if (sp > C.throwStart && v[0] * T.u[0] + v[1] * T.u[1] < .5 * sp) this.th = null; return; } // veered off: not one stroke
    this.th = null; // released: the hand has slowed
    const cand = this.throwCheck(T, F.c, t);
    if (cand) this.thPend = cand; // fires throwConfirm later unless the hand swings straight back
  }
  throwCheck(T, c, t) {
    const C = this.cfg, palm = this.palm, H = this.mh;
    if (T.bad || T.pt * 2 > T.n || T.peak < C.throwPeak || t - this.lastThrow < C.throwCool || this.thPend) return null;
    const dx = c[0] - T.o.x, dy = c[1] - T.o.y, len = Math.hypot(dx, dy); if (!len) return null;
    const u = [dx / len, dy / len], lim = Math.max(T.o.t, t - C.throwMs);
    let j = H.length - 1; while (j > 0 && H[j - 1].t >= lim) j--;
    if (Math.hypot(c[0] - H[j].x, c[1] - H[j].y) < C.throwLen * palm) return null; // too short within throwMs
    for (const p of H) if (p.t < T.o.t && T.o.t - p.t < 300 && p.vx * u[0] + p.vy * u[1] < -C.throwRebound * T.peak) return null; // a wave's swing
    const Hm = this.thHome; // the way back after a throw, unless it ends well past where that throw started
    if (Hm && u[0] * Hm.u[0] + u[1] * Hm.u[1] < -.5 && (c[0] - Hm.o[0]) * Hm.u[0] + (c[1] - Hm.o[1]) * Hm.u[1] > -C.throwPast * palm) return null;
    const pk = T.peak * palm, s = this.toScreen([u[0] * pk, u[1] * pk], this.W, this.H);
    return { t, u, peak: T.peak, o: [T.o.x, T.o.y], len, ev: this.evAt('throw', c, { vx: s[0], vy: s[1] }) };
  }
  throwFire(P, t, out) { out.events.push(P.ev); this.thPend = null; this.lastThrow = t; this.thHome = { o: P.o, u: P.u, len: P.len, t, rest: 0 }; }
  // the hand vanished (blur, or out of the camera's view): a throw waiting to confirm goes now, and a stroke still at
  // speed counts from where the hand was last seen
  throwLost(t, out) {
    if (this.thPend) this.throwFire(this.thPend, t, out);
    const T = this.th, l = this.mh[this.mh.length - 1];
    if (T && l && Math.hypot(l.vx, l.vy) >= this.cfg.throwEnd * T.peak) { const cand = this.throwCheck(T, [l.x, l.y], t); if (cand) { this.th = null; this.throwFire(cand, t, out); } }
  }

  // ---- wave
  waveStep(F, t, dt, out) {
    const C = this.cfg, V = this.wv, palm = this.palm, H = this.mh;
    let j = H.length - 1; while (j > 0 && t - H[j].t < 60) j--; // sideways speed of the wave point, palms/s over ~60 ms
    const vx = t > H[j].t ? (F.wx - H[j].wx) / palm / ((t - H[j].t) / 1000) : 0;
    if (Math.abs(vx) < C.waveRest) { V.rest += dt; if (V.rest >= C.waveRestRearm) V.armed = true; } else V.rest = 0;
    if (!V.armed && t - V.fired >= C.waveRearm) V.armed = true;
    if (F.nExt >= C.waveFingers && !this.pinched) V.off = 0; else V.off += dt;
    if (V.off > C.poseGrace || V.rest > C.waveDwell) { V.q = null; return; } // not an open hand, or a pause: no wave under way
    const x = F.wx / palm, y = F.c[1] / palm, sw = C.waveSwing, p = { x, y, t };
    const q = V.q || (V.q = { dir: 0, lo: p, hi: p, ext: null, pts: [], turns: 0 });
    if (!q.dir) { // which way the first swing goes
      if (x < q.lo.x) q.lo = p; if (x > q.hi.x) q.hi = p;
      if (x - q.lo.x >= sw) { q.dir = 1; q.pts.push(q.lo); q.ext = p; } else if (q.hi.x - x >= sw) { q.dir = -1; q.pts.push(q.hi); q.ext = p; }
      return;
    }
    if ((x - q.ext.x) * q.dir > 0) q.ext = p; // still swinging out
    else if ((q.ext.x - x) * q.dir >= sw) { q.pts.push(q.ext); if (q.pts.length > C.waveTurns + 1) q.pts.shift(); q.dir = -q.dir; q.ext = p; q.turns++; } // turned
    if (q.turns < C.waveTurns || !V.armed) return;
    const E = q.pts, last = E[E.length - 1]; if (t - E[0].t > C.waveWin || t - last.t > C.waveHalf) return;
    let amin = 1e9, amax = 0;
    for (let i = 1; i < E.length; i++) {
      const ax = Math.abs(E[i].x - E[i - 1].x);
      if (E[i].t - E[i - 1].t > C.waveHalf || ax < C.waveRatio * Math.abs(E[i].y - E[i - 1].y)) return;
      amin = Math.min(amin, ax); amax = Math.max(amax, ax);
    }
    // the swing under way must carry as far: a big stroke, its return and a little bounce is a swipe coming to rest
    if (amin < C.waveAmp * amax || Math.abs(x - last.x) < C.waveAmp * amax) return;
    out.events.push(this.evAt('wave', F.c, { count: q.turns })); V.armed = false; V.fired = t;
  }

  // ---- push / pull
  pushStep(F, t, dt, out) {
    const C = this.cfg, H = this.mh, n = H.length, s = H[n - 1].s;
    const Hm = this.pushHome; // the way-back rule lifts once the size settles near where the last push / pull started
    if (Hm) { if (t - Hm.t > C.throwHomeMs) this.pushHome = null; else if (Math.abs(s / Hm.s - 1) < C.pushPast) { if ((Hm.rest += dt) >= C.pushHomeRest) this.pushHome = null; } else Hm.rest = 0; }
    if (t - this.seen < C.pushEntry || this.pinched || t - this.lastPush < C.pushCool || F.nExt < 4) { this.pushN = 0; return; }
    let i0 = n - 1; while (i0 > 0 && t - H[i0 - 1].t <= C.pushMs) i0--;
    let lo = n - 1, hi = n - 1; for (let i = i0; i < n; i++) { if (H[i].s < H[lo].s) lo = i; if (H[i].s > H[hi].s) hi = i; }
    const dir = s / H[lo].s >= C.pushGrow ? 1 : H[hi].s / s >= C.pushGrow ? -1 : 0;
    const b = dir > 0 ? lo : hi, B = H[b], k = s / B.s;
    let no = 0; for (let i = b; i < n; i++) if (H[i].open) no++;
    // sideways: where the palm would be had it only come nearer (or gone further): perspective about the image centre
    const cx = .5 * this.aspect + (B.x - .5 * this.aspect) * k, cy = .5 + (B.y - .5) * k;
    const back = this.pushHome && dir !== this.pushHome.dir && (dir > 0 ? s <= this.pushHome.s * (1 + C.pushPast) : s >= this.pushHome.s * (1 - C.pushPast));
    if (!dir || no < C.pushOpen * (n - b) || Math.hypot(F.c[0] - cx, F.c[1] - cy) > C.pushSide * Math.max(s, B.s) || back) { this.pushN = 0; return; }
    if (++this.pushN < 2) return; // two frames running: one odd frame never pushes
    const rate = Math.abs(Math.log(k)) / Math.max(.033, (t - B.t) / 1000);
    out.events.push(this.evAt(dir > 0 ? 'push' : 'pull', F.c, { strength: clamp01(rate / C.pushRate) }));
    this.lastPush = t; this.pushN = 0; this.pushHome = { s: B.s, dir, t, rest: 0 };
  }

  // ---- clench / spread: runs of 'open', 'fist' and 'bunch' frames (anything else is null)
  gripStep(F, t, out, fist, open) {
    const C = this.cfg, G = this.gr, cls = fist ? 'fist' : open && !this.pinched ? 'open' : F.bunch < C.bunch ? 'bunch' : null;
    if (cls === G.cls) G.n++;
    else { if (G.cls && G.n >= 2) { G.prev = G.cls; G.prevEnd = G.last; } G.cls = cls; G.n = 1; G.start = t; }
    if (cls) G.last = t;
    if (G.n !== 2 || G.start - G.prevEnd > C.gripMs) return;
    const type = cls === 'fist' && G.prev === 'open' ? 'clench' : cls === 'open' && (G.prev === 'fist' || G.prev === 'bunch') ? 'spread' : null;
    if (!type || t - (G[type] ?? -1e9) <= C.gripCool) return;
    const H = this.mh; let rate = 0;
    for (let i = H.length - 1, j = i; i > 0 && H[i].t >= G.prevEnd - 70; i--) { while (j > 0 && H[i].t - H[j].t < 60) j--; if (H[i].t > H[j].t) rate = Math.max(rate, Math.abs(H[i].e - H[j].e) * 1000 / (H[i].t - H[j].t)); }
    if (rate >= C.gripRate) { out.events.push(this.evAt(type, F.c)); G[type] = t; }
  }

  // ---- thwip (web-shooter sign)
  thwipStep(F, t, dt, out) {
    const C = this.cfg, W = this.tw, R = F.rho, free = !this.pinched;
    W.n = free && F.ext[0] && F.ext[3] && F.curl[1] && F.curl[2] && R[0] >= C.thwipOut && R[3] >= C.thwipOut && R[1] <= C.thwipIn && R[2] <= C.thwipIn ? W.n + 1 : 0;
    if (!W.on && W.n >= 2) Object.assign(W, { on: true, off: 0, acc: 0, done: false, armed: false });
    if (!W.on) return;
    if (!(free && R[0] >= C.thwipKeepOut && R[3] >= C.thwipKeepOut && R[1] <= C.thwipKeepIn && R[2] <= C.thwipKeepIn)) { if ((W.off += dt) > C.poseGrace) W.on = false; return; }
    W.off = 0; W.acc += dt;
    if (!W.done) { if (W.acc >= C.thwipHold && t - this.lastThwip > C.thwipCool) { this.thwipFire(F, t, out); W.done = true; } return; }
    // flicks while the sign is held: a burst of palm speed, or the palm jumping toward the camera
    const H = this.mh; let i = H.length - 1, smin = H[i].s; while (i > 0 && t - H[i - 1].t <= C.thwipGrowMs) smin = Math.min(smin, H[--i].s);
    const sp = Math.hypot(this.vel[0], this.vel[1]), g = H[H.length - 1].s / smin;
    if (W.armed && (sp >= C.thwipFlick || g >= C.thwipGrow) && t - this.lastThwip > C.thwipCool) { this.thwipFire(F, t, out); W.armed = false; }
    else if (!W.armed && sp < C.thwipRearm && g < 1 + (C.thwipGrow - 1) / 2) W.armed = true;
  }
  thwipFire(F, t, out) { // aim: index knuckle -> tip; a finger aimed at the lens is too short to read, so then the hand's own direction
    const d = this.toScreen(Math.hypot(F.idir[0], F.idir[1]) > .35 * F.palm ? F.idir : F.hdir, this.W, this.H), n = Math.hypot(d[0], d[1]) || 1;
    const [x, y] = this.scr(F.tip.x, F.tip.y);
    out.events.push({ type: 'thwip', x, y, dx: d[0] / n, dy: d[1] / n }); this.lastThwip = t;
  }

  // ---- the live hand, every frame with a hand (see startHands' onHand). All fresh objects, so the page may keep them.
  stream(lm, F, t, base) {
    const C = this.cfg, M = C.margin, A = this.aspect, kx = this.W / (1 - M.l - M.r), ky = this.H / (1 - M.t - M.b), kz = A / this.palm, z0 = lm[0].z || 0;
    const L = new Array(21); // not clamped: a hand at the edge of the box is drawn running off the screen, as it is
    for (let i = 0; i < 21; i++) { const p = lm[i]; L[i] = { x: (1 - p.x - M.l) * kx, y: (p.y - M.t) * ky, z: ((p.z || 0) - z0) * kz }; }
    const cx = (1 - F.c[0] / A - M.l) * kx, cy = (F.c[1] - M.t) * ky;
    let S = this.hs;
    if (!S) S = this.hs = { t, px: cx, py: cy, vx: 0, vy: 0, ext: F.s.slice(), spread: F.spread, size: F.palm };
    else if (t > S.t) {
      const dt = t - S.t, av = 1 - Math.exp(-dt / C.handV), ae = 1 - Math.exp(-dt / C.handExt), as = 1 - Math.exp(-dt / C.handSize);
      S.vx += ((cx - S.px) * 1000 / dt - S.vx) * av; S.vy += ((cy - S.py) * 1000 / dt - S.vy) * av; S.px = cx; S.py = cy; S.t = t;
      for (let i = 0; i < 5; i++) S.ext[i] += (F.s[i] - S.ext[i]) * ae;
      S.spread += (F.spread - S.spread) * ae; S.size += (F.palm - S.size) * as;
    }
    return { lm: L, c: { x: this.hx.filter(cx, t), y: this.hy.filter(cy, t) }, tip: { x: this.cur.x, y: this.cur.y }, v: { x: S.vx, y: S.vy },
      palm: S.size * Math.sqrt(kx / A * ky), ext: S.ext.slice(), spread: S.spread, pose: STREAM_POSE[base] || 'other', t };
  }
}
const STREAM_POSE = { pinch: 'pinch', thumb: 'thumb', fist: 'fist', palm: 'open', thwip: 'thwip', point: 'point', hand: 'other' };

const NAMES = { pinch: 'Fingers together: let go to select', drag: 'Fingers together', swipe: 'Swipe', fist: 'Fist: back (hold to keep going)', palm: 'Open hand: swipe or point', thumb: 'Thumbs up: hold to save', thwip: 'Web-shooter sign', point: 'Pointing: touch thumb + finger', hand: 'Hand found' };
const HOLDS = { fist: 'Fist: back', palm: 'Open hand', thumb: 'Thumbs up: save' };
const SAY = { pinch: 'Select', grabstart: 'Fingers together', back: 'Fist: back', palm: 'Open hand', thumb: 'Thumbs up: saved' };

export async function startHands(cb) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NoCamera' });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  let vision, base = LOCAL;
  try { vision = await import(/* @vite-ignore */ `${LOCAL}/vision_bundle.mjs`); } catch { base = CDN; vision = await import(/* @vite-ignore */ `${CDN}/vision_bundle.mjs`); }
  const files = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
  const make = async (delegates) => { // GPU first, CPU fallback; local model first, Google's copy as a fallback
    let lastErr;
    for (const model of MODELS) for (const delegate of delegates) {
      try { return { lmk: await vision.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numHands: 1 }), delegate }; } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('hand model failed to load');
  };
  let { lmk, delegate } = await make(['GPU', 'CPU']);
  const { video, canvas, label } = cb; video.srcObject = stream; await video.play();
  const g = canvas.getContext('2d');
  const now = () => performance.now();
  const debug = typeof location !== 'undefined' && /[?&]handsdebug\b/.test(location.search);
  const eng = new GestureEngine();
  let running = true, raf = 0, vfc = 0, lastMedia = -1, lastTs = 0, lastDetect = -1e9, cost = 0, msgT = -1e9, out = null, swapping = false;
  const say = (m) => { if (!m) return; msgT = now(); label.textContent = m; };
  const C = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  function draw(res) {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
    g.clearRect(0, 0, canvas.width, canvas.height);
    res.landmarks.forEach((lm) => { g.strokeStyle = doomStroke(); g.lineWidth = 2; g.beginPath();
      C.forEach(([a, b]) => { g.moveTo(lm[a].x * canvas.width, lm[a].y * canvas.height); g.lineTo(lm[b].x * canvas.width, lm[b].y * canvas.height); }); g.stroke(); });
  }
  function fire(ev) {
    say(ev.type === 'swipe' ? (ev.dir < 0 ? 'Swipe left: next' : 'Swipe right: back') : SAY[ev.type]);
    cb.onFire?.(ev.type, ev);
    switch (ev.type) {
      case 'pinch': cb.onPinch(ev.x, ev.y); break;
      case 'grabstart': cb.onGrabStart?.(ev.x, ev.y); break;
      case 'grab': cb.onGrab?.(ev.dx, ev.dy); break;
      case 'grabend': cb.onGrabEnd?.(ev.dx, ev.dy); break;
      case 'swipe': cb.onSwipe?.(ev.dir); break;
      case 'back': if (cb.onBack() === false) eng.stopRepeat(); break;
      case 'palm': cb.onPalm?.(); break;
      case 'thumb': cb.onThumb?.(); break;
      default: cb.onGesture?.(ev); // the power moves (snap, wave, throw, push, pull, clench, spread, thwip): the page decides
    }
  }
  function detect() {
    const t = now();
    // on a slow (CPU) delegate, leave the render loop room: detect at most every 1.5x the detection cost
    if (cost > 16 && t - lastDetect < cost * 1.5) return;
    let res;
    try { res = lmk.detectForVideo(video, (lastTs = Math.max(t, lastTs + 1))); } catch (e) {
      if (delegate === 'GPU' && !swapping) { swapping = true; make(['CPU']).then((r) => { try { lmk.close(); } catch {} ({ lmk, delegate } = r); swapping = false; }, () => { swapping = false; }); }
      return;
    }
    const t1 = now(); cost += ((t1 - t) - cost) * .1; lastDetect = t;
    draw(res);
    const lm = res.landmarks[0], wl = res.worldLandmarks?.[0] || null, aspect = (video.videoWidth || 4) / (video.videoHeight || 3);
    const score = res.handedness?.[0]?.[0]?.score ?? res.handednesses?.[0]?.[0]?.score ?? 1;
    out = eng.update(lm || null, t, { W: innerWidth, H: innerHeight, aspect, score, wl });
    out.events.forEach(fire);
    if (out.h !== undefined) cb.onHand?.(out.h); // the live hand every frame it is seen; null once when it is given up for lost
    cb.onStroke?.(out.hand && out.stroke || null);
    if (out.hand) cb.onSize?.(out.size);
    cb.onPose(out.hand ? out.pose : null);
    if (debug && lm) { const F = features(lm, aspect, CFG, wl);
      label.textContent = `${out.pose} · ext ${F.nExt} curl ${F.nCurl}${F.thumbUp ? ' thumb' : ''} · gap ${(F.gap / F.palm).toFixed(2)} · v ${eng.speed.toFixed(1)}`; return; }
    if (now() - msgT > 900) {
      if (!out.hand) label.textContent = 'Show your hand';
      else if (out.prog > 0) label.textContent = Math.round(out.prog * 100) + '% · ' + HOLDS[out.hold];
      else if (out.closeness > 0 && !out.pinching) label.textContent = 'Pinch ' + Math.round(out.closeness * 100) + '%';
      else label.textContent = NAMES[out.pose] || '';
    }
  }
  // one detection per new camera frame: requestVideoFrameCallback where available, else rAF + currentTime
  const hasVFC = typeof video.requestVideoFrameCallback === 'function';
  function onVideoFrame(_, meta) { if (!running) return; vfc = video.requestVideoFrameCallback(onVideoFrame); if (meta.mediaTime === lastMedia) return; lastMedia = meta.mediaTime; detect(); }
  if (hasVFC) vfc = video.requestVideoFrameCallback(onVideoFrame);
  // the display loop draws the cursor every screen frame, so it glides between 30 fps camera frames
  function tick() {
    if (!running) return; raf = requestAnimationFrame(tick);
    if (!hasVFC && video.readyState >= 2 && video.currentTime !== lastMedia) { lastMedia = video.currentTime; detect(); }
    if (out?.hand) { const c = eng.cursorAt(now()); if (c) cb.onCursor(c.x, c.y, out.prog, out.pinching, out.closeness, out.dragging); }
  }
  tick();
  return { stop() { running = false; cancelAnimationFrame(raf); if (hasVFC) video.cancelVideoFrameCallback?.(vfc); stream.getTracks().forEach((t) => t.stop()); try { lmk.close(); } catch {} } };
}
// skeleton overlay in the site's Doom green (read once from the CSS token)
let _doomStroke = '';
function doomStroke() { return _doomStroke || (_doomStroke = (typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue('--doom').trim()) || '#3DFF8A'); }
