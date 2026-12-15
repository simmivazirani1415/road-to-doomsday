// Hand control: MediaPipe HandLandmarker (Apache-2.0), self-hosted in vendor/mediapipe.
// One hand, one job per move:
//   point                 -> aim (the cursor follows your index finger)
//   pinch (tap)           -> go: the stop you aim at, or the next one; also presses the button under the cursor
//   pinch + drag          -> grab: scrub along the timeline, or turn the artifact in the viewer
//   swipe left / right    -> next / previous stop (fast flick of the hand; repeatable)
//   fist (hold)           -> back: closes the viewer, else one stop back; keep holding to keep going back
//   open palm (hold)      -> open the artifact viewer
//   thumbs up (hold)      -> add this stop to your path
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
  return { ext, curl, nExt, nCurl, flat, thumbUp, palm, idxReach: d(P, 8, 0), gap: d(P, 4, 8, cfg.pinchZ), c, tip: lm[8] };
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class GestureEngine {
  constructor(cfg = {}) {
    this.cfg = { ...CFG, ...cfg, euro: { ...CFG.euro, ...cfg.euro }, drag: { ...CFG.drag, ...cfg.drag }, margin: { ...CFG.margin, ...cfg.margin } };
    this.fx = new OneEuro(this.cfg.euro); this.fy = new OneEuro(this.cfg.euro); this.gx = new OneEuro(this.cfg.drag); this.gy = new OneEuro(this.cfg.drag);
    this.t = 0; this.aspect = 4 / 3; this.lastPinch = this.pinchEnd = this.lastSwipe = -1e9; this.swipeDir = 0; this.gone = null; this.home = null; this.homeRest = 0; this.reset();
  }
  reset() { // hand gone: forget everything but the cooldowns (an open grab is ended by update())
    Object.assign(this, { hand: false, lost: 0, seen: 0, palm: 0, cPrev: null, speed: 0, gapPrev: null, gapVel: 0, fastT: -1e9,
      pinched: false, below: 0, above: 0, trail: [], hist: [], chist: [], hold: {}, cur: null, pose: null, lock: null, freeze: false,
      grab: null, prog: 0, holdKey: null, close: 0, fist: { on: false, start: 0, last: 0, next: 0, stop: false }, swipeShow: -1e9, stroke: null });
    this.fx.reset(); this.fy.reset(); this.gx.reset(); this.gy.reset();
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
  update(lm, t, { W = 1280, H = 800, aspect = 4 / 3, score = 1, wl = null } = {}) {
    const C = this.cfg, dt = Math.min(100, Math.max(0, t - (this.t || t))); this.t = t; this.aspect = aspect;
    const out = { events: [], pose: this.pose, prog: this.prog, hold: this.holdKey, pinching: this.pinched, dragging: !!this.grab?.on, closeness: this.close, hand: this.hand, size: this.palm };
    if (!lm || score < C.minScore) { // dropped frame: keep the last state, and only give up after lostGrace
      // a stroke under way when the hand blurs out or leaves the camera's view still counts (common with a phone held close)
      if (this.hand && this.lost === 0) {
        const S = this.stroke, l = this.hist[this.hist.length - 1];
        if (S && !S.fired && l && t - S.lastFast < 160 && S.peak >= C.swipePeak * .8 && S.len >= this.swipeThr() * .45 && S.ok) { this.trySwipe(-S.dir, t, out, l.x, S.o.x); S.fired = true; }
        if (l) this.gone = { t, x: l.x, y: l.y, fired: !!(S && S.fired) || t - this.lastSwipe < 200 };
        this.stroke = null;
      }
      this.lost += dt;
      if (this.hand && this.lost > C.lostGrace) { if (this.grab?.on) out.events.push({ type: 'grabend', dx: this.grab.dx, dy: this.grab.dy }); this.reset(); }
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

    // ---- pose
    const idxOut = F.idxReach > palm * C.idxOut;
    const r = idxOut ? F.gap / palm : 9;
    const fistish = !idxOut && F.nCurl >= 3 && F.nExt === 0;
    const isThumb = fistish && F.thumbUp, isFist = fistish && !F.thumbUp;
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
        else if (t - g.at < C.tapMaxMs) out.events.push({ type: 'pinch', x: this.lock.x, y: this.lock.y });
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
      if (!fs.on || t - fs.last > C.lostGrace) Object.assign(fs, { on: true, start: t, next: t + C.fistFirst, stop: false });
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

    // ---- what the UI shows
    const P = { fist: fistProg, palm: palmP === 2 ? 1 : palmP, thumb: thumbP === 2 ? 1 : thumbP };
    const key = Object.keys(P).reduce((a, b) => (P[b] > P[a] ? b : a));
    out.prog = P[key]; out.hold = out.prog > 0 ? key : null;
    let name = this.grab?.on ? 'drag' : this.pinched || r < C.pinchOn ? 'pinch' : isThumb ? 'thumb' : isFist ? 'fist'
      : open ? 'palm' : F.ext[0] && F.nExt === 1 ? 'point' : 'hand';
    if (t - this.swipeShow < 350) name = 'swipe';
    this.pose = out.pose = name; this.prog = out.prog; this.holdKey = out.hold; this.close = out.closeness;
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
}

const NAMES = { pinch: 'Fingers together: let go to select', drag: 'Fingers together', swipe: 'Swipe', fist: 'Fist: back (hold to keep going)', palm: 'Open hand: swipe or point', thumb: 'Thumbs up: hold to save', point: 'Pointing: touch thumb + finger', hand: 'Hand found' };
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
