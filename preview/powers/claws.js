// Road to Doomsday v5 · power "Snikt! & Slice" (Deadpool & Wolverine: katanas and adamantium claws).
//
// Wolverine: a fist pops three adamantium claws from between the knuckles (snikt). With the claws out, a fast stroke
// rips three parallel tears across the screen: molten edges, a dark void inside, sparks with gravity. A beat later the
// healing factor knits them shut from the ends inward with a soft gold seam. Deadpool: an open-hand fast stroke (or
// every second press of Slash) swings two katanas in an X: two crossed light trails and a red-and-black impact frame.
// Pointer: tap = snikt at the pointer, fast drag = claw slash along the drag. Button: alternates claws and katanas.
// All drawn in Canvas 2D on one 'over' layer: cached Path2D blades and gradients, typed-array particles, LUT colours.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const outCubic = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const cubicIO = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const backOut = (t) => { const c = 1.9, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash(i), hash(i + 1), u) * 2 - 1; };
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
const rnd = (a, b) => a + Math.random() * (b - a);

// heat ramp for molten edges and sparks: 0 = dull ember .. 1 = white-hot
const HEAT_STOPS = [[0, 70, 10, 6], [.2, 170, 36, 14], [.42, 250, 104, 34], [.64, 255, 170, 80], [.82, 255, 226, 160], [1, 255, 251, 238]];
const HEAT = [];
for (let i = 0; i < 64; i++) {
  const t = i / 63; let j = 0; while (j < HEAT_STOPS.length - 2 && t > HEAT_STOPS[j + 1][0]) j++;
  const a = HEAT_STOPS[j], b = HEAT_STOPS[j + 1], f = (t - a[0]) / (b[0] - a[0]);
  HEAT.push(`rgb(${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))},${Math.round(lerp(a[3], b[3], f))})`);
}
const heat = (h) => HEAT[clamp(Math.round(h * 63), 0, 63)];
const HEAL = 'rgb(255,232,190)', HEAL2 = 'rgb(255,246,226)';

const MAXP = 200;            // path points per slash
const HOLD = 950, HEALMS = 900, SEAM = 520; // tear stays open, then knits shut, then the seam fades (ms)
const TEAR_A = [16, 0, 30], TEAR_B = [30, 0, 16], TEAR_W = [.8, 1, .88]; // per claw: start/end inset (px·sc), width

function glowSprite(r, g, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(.14, `rgba(${r},${g},${b},.62)`);
  gr.addColorStop(.42, `rgba(${r},${g},${b},.14)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
}
function streakSprite(r, g, b) { // anamorphic lens streak: long, thin, bright core
  const c = document.createElement('canvas'); c.width = 256; c.height = 16; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, `rgba(${r},${g},${b},0)`); gr.addColorStop(.38, `rgba(${r},${g},${b},.35)`); gr.addColorStop(.5, `rgba(${r},${g},${b},1)`);
  gr.addColorStop(.62, `rgba(${r},${g},${b},.35)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; for (let y = 0; y < 16; y++) { x.globalAlpha = Math.exp(-(((y - 7.5) / 2.6) ** 2)); x.fillRect(0, y, 256, 1); }
  return c;
}

export default {
  name: 'Snikt! & Slice',
  label: 'Slash',
  hint: { hand: 'Make a fist, then slash', pointer: 'Drag fast to slash', touch: 'Swipe fast to slash' },
  sfx: ['snikt', 'slash', 'katana-swish', 'impact', 'shimmer'],
  vfx: ['vfx-sparks'],
  create(host) {
    const RED = host.reduced, MOB = host.mobile;
    const cv = host.layer({ z: 'over' }), ctx = cv.getContext('2d');
    let W, H, MIN, DIAG, SC, STEP, D = 1, drew = false, dead = false;
    function dims() { W = host.W; H = host.H; MIN = Math.min(W, H); DIAG = Math.hypot(W, H); SC = clamp(MIN / 900, .45, 1.6); STEP = clamp(DIAG * 1.5 / (MAXP - 8), 4, 16); }
    dims();

    /* ---------- cached art: sprites, blade paths, gradients ---------- */
    const SPR = { hot: glowSprite(255, 238, 205), fire: glowSprite(255, 120, 40), red: glowSprite(255, 34, 56), steel: glowSprite(205, 228, 255), heal: glowSprite(255, 228, 182), shadow: glowSprite(0, 0, 0) };
    const STK = { steel: streakSprite(196, 222, 255), warm: streakSprite(255, 196, 140), red: streakSprite(255, 52, 70) };
    const grad = (x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
    // claw, reference length 100 along +x, base at x = 0, cutting edge on +y
    const CL = (() => {
      const top = [], bot = [], bev = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28, u = t * 100, bend = 3 * Math.pow(t, 2.2);
        top.push([u, -4.2 + 2.1 * Math.pow(sstep(.8, 1, t), 1.4) + bend]);
        const b = (t < .42 ? 4.2 : 4.2 - 6.3 * Math.pow((t - .42) / .58, 1.65)) + bend; bot.push([u, b]);
        bev.push([u, b - 2.3 * (1 - Math.pow(t, 2.5))]);
      }
      const poly = (a, b) => { const p = new Path2D(); p.moveTo(a[0][0], a[0][1]); a.forEach((q) => p.lineTo(q[0], q[1])); for (let i = b.length - 1; i >= 0; i--) p.lineTo(b[i][0], b[i][1]); p.closePath(); return p; };
      const line = (a) => { const p = new Path2D(); p.moveTo(a[0][0], a[0][1]); a.forEach((q) => p.lineTo(q[0], q[1])); return p; };
      return { blade: poly(top, bot), bevel: poly(bev, bot), spine: line(top), edge: line(bot), bevLine: line(bev.slice(0, 26)) };
    })();
    const G = {
      steel: grad(0, -4.4, 0, 4.4, [[0, '#161b21'], [.1, '#5a6570'], [.22, '#d9e2ea'], [.3, '#f8fbff'], [.4, '#a5b0ba'], [.56, '#57616c'], [.7, '#262d35'], [.8, '#8792a0'], [1, '#c8d2dc']]),
      bevel: grad(0, -1, 0, 4.4, [[0, '#8f9ba7'], [.45, '#f2f7fb'], [.75, '#bcc6cf'], [1, '#ffffff']]),
      band: grad(-16, 0, 16, 0, [[0, 'rgba(255,255,255,0)'], [.5, 'rgba(232,243,255,.95)'], [1, 'rgba(255,255,255,0)']]),
      kblade: grad(0, -2.4, 0, 2.2, [[0, '#262c34'], [.12, '#7a8592'], [.3, '#edf3f8'], [.36, '#ffffff'], [.43, '#98a3ae'], [.62, '#d6dde4'], [.8, '#f3f6f9'], [.92, '#bcc5ce'], [1, '#ffffff']]),
      brass: grad(0, -2.6, 0, 2.6, [[0, '#5e4416'], [.35, '#e6c46e'], [.55, '#fff1c2'], [1, '#7a5a1e']]),
      tsuba: grad(0, -7, 0, 7, [[0, '#0b0d0f'], [.3, '#2a3134'], [.5, '#3f8f7e'], [.7, '#20272a'], [1, '#0b0d0f']]),
      grip: grad(0, -2.8, 0, 2.8, [[0, '#050506'], [.3, '#2a2a30'], [.55, '#101013'], [1, '#030304']]),
    };
    // katana, reference blade length 100: tip at x = 0, blade back to x = -100, handle beyond; edge on +y
    const KT = (() => {
      const sp = [], ed = [], ridge = [], ham = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40, u = -100 + t * 100, c = -1.0 * t * t;
        sp.push([u, (t <= .94 ? -2.0 : -2.0 + .7 * (t - .94) / .06) + c]);
        ed.push([u, (t <= .88 ? 2.0 : 2.0 - 3.3 * Math.pow((t - .88) / .12, 1.5)) + c]);
        if (t <= .88) ridge.push([u, -.5 + c]);
        if (t <= .9) ham.push([u, .95 + .32 * Math.sin(t * 46) + .14 * Math.sin(t * 97) + c]);
      }
      const p = new Path2D(); p.moveTo(sp[0][0], sp[0][1]); sp.forEach((q) => p.lineTo(q[0], q[1])); for (let i = ed.length - 1; i >= 0; i--) p.lineTo(ed[i][0], ed[i][1]); p.closePath();
      const line = (a) => { const q = new Path2D(); q.moveTo(a[0][0], a[0][1]); a.forEach((r) => q.lineTo(r[0], r[1])); return q; };
      const dia = new Path2D(); for (let j = 0; j < 7; j++) { const c = -110.5 - j * 4.1; dia.moveTo(c - 1.7, 0); dia.lineTo(c, -2.1); dia.lineTo(c + 1.7, 0); dia.lineTo(c, 2.1); dia.closePath(); }
      const tsuba = new Path2D(); tsuba.ellipse(-105.6, 0, 1.6, 6.6, 0, 0, TAU);
      return { blade: p, edge: line(ed), spine: line(sp), ridge: line(ridge), hamon: line(ham), dia, tsuba };
    })();

    /* ---------- particles (typed arrays, ring buffer) ---------- */
    const NP = MOB ? 520 : 1100;
    const PX = new Float32Array(NP), PY = new Float32Array(NP), PVX = new Float32Array(NP), PVY = new Float32Array(NP);
    const PL = new Float32Array(NP), PM = new Float32Array(NP), PS = new Float32Array(NP), PA = new Float32Array(NP);
    const PK = new Uint8Array(NP), PB = new Uint8Array(NP);
    let pI = 0, pLive = 0;
    const DENS = RED ? .35 : MOB ? .55 : 1;
    // kinds: 0 hot spark, 1 steel spark, 2 ember, 3 heal stitch, 4 red spark
    function spawn(k, x, y, vx, vy, life, s = 1, a = 0) { const i = pI; pI = (pI + 1) % NP; PX[i] = x; PY[i] = y; PVX[i] = vx; PVY[i] = vy; PL[i] = life; PM[i] = life; PK[i] = k; PS[i] = s; PA[i] = a; }
    function burst(k, x, y, n, dx, dy, spread, v0, v1, l0, l1) {
      n = Math.max(1, Math.round(n * DENS)); const base = Math.atan2(dy, dx);
      for (let j = 0; j < n; j++) { const a = base + rnd(-spread, spread), v = rnd(v0, v1) * SC; spawn(k, x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(l0, l1), rnd(.7, 1.3)); }
    }
    const BCOL = [heat(1), heat(.83), heat(.64), heat(.45), heat(.26), 'rgb(228,242,255)', 'rgb(130,168,212)', 'rgb(255,222,226)', 'rgb(255,36,58)'];

    /* ---------- flashes: never more than 3 a second (my canvas impact frames count too) ---------- */
    const flashT = [];
    function canFlash() { const n = host.now(); while (flashT.length && n - flashT[0] > 1000) flashT.shift(); if (RED || flashT.length >= 3) return false; flashT.push(n); return true; }
    const pan = (x) => clamp((x / W) * 2 - 1, -1, 1) * .6;
    let shimT = -1e9;

    /* ---------- the claw rig (three blades that follow the hand, the pointer, or a scripted slash) ---------- */
    const rig = { out: false, ext: 0, e0: 0, popT: -1e9, inT: -1e9, mode: 'pointer', x: W / 2, y: H / 2, ang: -1.35, av: 0, L: 160, sp: 32, lead: 0,
      bx: new Float32Array(3), by: new Float32Array(3), vx: 0, vy: 0, px: 0, py: 0, burst: false, lm: false, autoEnd: -1e9 };
    function pop(mode, x, y) {
      const now = host.now();
      if (mode) rig.mode = mode;
      if (x != null) { rig.x = x; rig.y = y; }
      rig.popT = now; rig.burst = true;
      if (!rig.out) rig.ang = rig.mode === 'hand' ? rig.ang : -1.35;
      rig.out = true;
      host.sfx('snikt', { vol: .95, rate: rnd(.97, 1.05), pan: pan(rig.x) });
      host.shake(2.5, 140);
    }
    function sheathe(quiet) {
      if (!rig.out) return; rig.out = false; rig.inT = host.now(); rig.e0 = rig.ext;
      if (!quiet) host.sfx('snikt', { vol: .38, rate: .8, pan: pan(rig.x) });
    }

    /* ---------- slashes (claw tears) ---------- */
    function mkSlash() {
      return { on: false, p: new Float32Array(MAXP * 2), nm: new Float32Array(MAXP * 2), tp: new Float32Array(MAXP), n: 0, total: 0, head: 0, lastHead: 0, passed: 0,
        live: false, speed: 1, t0: 0, ripEnd: 0, healP: 0, seamA: 1, shim: false, sp: 40, w: 12, seed: 0, sx: 0, sy: 0, ox: 0, oy: 0, x0: 0, y0: 0,
        slow: 0, src: 'pointer', a: new Float32Array(3), b: new Float32Array(3), fr: new Float32Array(12), frN: 0, stT: 0, big: false };
    }
    const slashes = [mkSlash(), mkSlash(), mkSlash(), mkSlash()];
    let live = null, lastSlashT = -1e9, lastLiveEnd = -1e9, ringHeat = 0;
    function freeSlash() {
      let best = slashes[0];
      for (const s of slashes) { if (!s.on) return s; if (s.t0 < best.t0) best = s; }
      return best;
    }
    function resetSlash(S, now, src) {
      Object.assign(S, { on: true, n: 0, total: 0, head: 0, lastHead: 0, passed: 0, live: false, t0: now, ripEnd: 0, healP: 0, seamA: 1, shim: false, slow: 0, src, frN: 0, stT: 0, big: false });
      S.seed = Math.random() * 100;
      S.w = clamp(MIN * .016, 6, 20);
      S.sp = clamp(MIN * .05, 18, 54);
      if (src === 'hand' && rig.lm) S.sp = clamp(rig.sp * 1.5, MIN * .035, MIN * .07);
    }
    function normals(S, from) {
      for (let i = Math.max(0, from); i < S.n; i++) {
        const a = Math.max(0, i - 3), b = Math.min(S.n - 1, i + 3);
        let tx = S.p[b * 2] - S.p[a * 2], ty = S.p[b * 2 + 1] - S.p[a * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        S.nm[i * 2] = -ty; S.nm[i * 2 + 1] = tx;
      }
    }
    function addPt(S, x, y, tp) {
      if (S.n === 0) { S.p[0] = x; S.p[1] = y; S.tp[0] = tp; S.n = 1; return; }
      const lx = S.p[(S.n - 1) * 2], ly = S.p[(S.n - 1) * 2 + 1], dx = x - lx, dy = y - ly, d = Math.hypot(dx, dy);
      if (d < STEP) return;
      const k = Math.floor(d / STEP);
      for (let j = 1; j <= k && S.n < MAXP; j++) { const t = j * STEP / d, i = S.n; S.p[i * 2] = lx + dx * t; S.p[i * 2 + 1] = ly + dy * t; S.tp[i] = tp; S.n++; }
      S.total = (S.n - 1) * STEP;
    }
    // a pre-built slash from A to B with a gentle bow, ripped open by an animated head
    function scripted(ax, ay, bx, by, ms, src, bow = .05) {
      const now = host.now(), S = freeSlash(); resetSlash(S, now, src);
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, h = L * bow * (Math.random() < .5 ? -1 : 1);
      const N = Math.min(MAXP - 2, Math.ceil(L / STEP) * 2);
      for (let i = 0; i <= N; i++) { const t = i / N, b = 4 * t * (1 - t) * h; addPt(S, ax + dx * t + nx * b, ay + dy * t + ny * b, 1e12); }
      normals(S, 0); S.speed = S.total / ms; S.x0 = ax; S.y0 = ay; S.big = true;
      slashFx(S, ax, ay, bx, by);
      return S;
    }
    function slashFx(S, ax, ay, bx, by) {
      const now = host.now(); lastSlashT = now;
      host.sfx('slash', { vol: 1, rate: rnd(.94, 1.08), pan: pan((ax + bx) / 2) });
      host.shake(MOB ? 5 : 7, 260);
      if (vid && !RED) { vidS = { t: now, x: (ax + bx) / 2, y: (ay + by) / 2, a: Math.atan2(by - ay, bx - ax) }; try { vid.currentTime = 0; vid.play().catch(() => {}); } catch {} }
    }
    function startLive(src, x, y, fx, fy, ox, oy) {
      const now = host.now(), S = freeSlash(); resetSlash(S, now, src);
      S.live = true; S.ox = ox; S.oy = oy; S.sx = x; S.sy = y; S.x0 = fx; S.y0 = fy;
      addPt(S, fx + ox, fy + oy, now); addPt(S, x + ox, y + oy, now); normals(S, 0); S.head = S.total;
      live = S; slashFx(S, fx, fy, x, y);
    }
    function feedLive(x, y, now) {
      const S = live; S.sx += (x - S.sx) * .62; S.sy += (y - S.sy) * .62;
      const n0 = S.n; addPt(S, S.sx + S.ox, S.sy + S.oy, now); if (S.n !== n0) normals(S, n0 - 4); S.head = S.total;
    }
    function endLive() {
      const S = live; live = null; if (!S) return; lastLiveEnd = host.now(); S.live = false;
      if (S.n < 3) { S.on = S.n > 1; }
      // follow-through: the rip keeps going a little past the release, along the end tangent
      const i = S.n - 1, j = Math.max(0, i - 4);
      let tx = S.p[i * 2] - S.p[j * 2], ty = S.p[i * 2 + 1] - S.p[j * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const ext = Math.min(S.total * .28 + 30 * SC, DIAG * .16), n0 = S.n, x = S.p[i * 2], y = S.p[i * 2 + 1];
      addPt(S, x + tx * ext, y + ty * ext, 1e12); normals(S, n0 - 4);
      S.speed = Math.max(3, ext / 70);
      S.big = S.total > DIAG * .35;
    }

    /* ---------- Deadpool: two katanas in an X ---------- */
    const kat = { on: false, t0: -1e9, cx: 0, cy: 0, sw: [{}, {}], imp: false, impT: -1e9, Lb: 300, Wt: 8 };
    function katana(cx, cy) {
      const now = host.now(); if (now - kat.t0 < 620) return;
      const th = clamp(Math.atan2(H, W) * 1.12, .55, 1.12), Lt = clamp(DIAG * .82, 300, 1900), h = Lt * .075;
      Object.assign(kat, { on: true, t0: now, cx, cy, imp: false, Lb: clamp(MIN * .5, 150, 430), Wt: clamp(MIN * .011, 4, 13) });
      [[Math.cos(th), Math.sin(th)], [-Math.cos(th), Math.sin(th)]].forEach(([dx, dy], k) => {
        let nx = dy, ny = -dx; if (ny > 0) { nx = -nx; ny = -ny; } // bow toward the top
        const sx = cx - dx * Lt / 2 - nx * h * .5, sy = cy - dy * Lt / 2 - ny * h * .5, ex = cx + dx * Lt / 2 - nx * h * .5, ey = cy + dy * Lt / 2 - ny * h * .5;
        const R = (Lt * Lt / 4 + h * h) / (2 * h), mx = (sx + ex) / 2, my = (sy + ey) / 2, px = mx - nx * (R - h), py = my - ny * (R - h);
        const sA = Math.atan2(sy - py, sx - px), sE = sA + angDiff(sA, Math.atan2(ey - py, ex - px)), sg = Math.sign(sE - sA) || 1, dl = kat.Lb * .7 / R;
        Object.assign(kat.sw[k], { px, py, R, sA, sE, sg, a0: sA - sg * dl, a1: sE + sg * dl, delay: k * 115, dur: RED ? 340 : 210, snd: false, end: 0 });
      });
    }

    /* ---------- optional video bonus (resolves null unless the host ships it) ---------- */
    let vid = null, vidS = null;
    host.vfx('vfx-sparks').then((v) => { if (!dead) vid = v; }).catch(() => {});

    /* ---------- idle: glints on the artifact's metal, steel pins at the knuckles ---------- */
    const SPOTS = [[-.32, .17], [-.255, .21], [-.195, .25], [-.36, .33], [.38, .32], [-.16, -.16], [.17, -.16], [-.1, .03]];
    const glint = { on: false, t: 0, x: 0, y: 0, s: 0, next: host.now() + 900, k: 0 };
    let lastAct = -1e9, handAff = 0, kn = new Float32Array(6);

    /* ---------- input ---------- */
    let wasDown = false, dsx = 0, dsy = 0, dragSlashed = false, fistT = 0, lastFist = -1e9, lastPtrMove = -1e9, lpx = 0, lpy = 0, lastHand = -1e9, handAng = -1.5;
    const RX = new Float32Array(24), RY = new Float32Array(24), RT = new Float32Array(24); let rI = 0, rN = 0;
    function ringPush(x, y, t) { RX[rI] = x; RY[rI] = y; RT[rI] = t; rI = (rI + 1) % 24; rN = Math.min(24, rN + 1); }
    function ringBack(ms, now) { // oldest ring sample no older than ms
      let bx = RX[(rI + 23) % 24], by = RY[(rI + 23) % 24];
      for (let j = 1; j <= rN; j++) { const i = (rI - j + 24) % 24; if (now - RT[i] > ms) break; bx = RX[i]; by = RY[i]; }
      return [bx, by];
    }
    let auto = null, next = 0;
    function autoSlash() {
      const now = host.now(), hr = host.hero(), cx = hr.x || W / 2, cy = hr.y || H / 2;
      const angs = [2.45, .55, -.1, 2.7], a = angs[next >> 1 & 3] + rnd(-.12, .12), dx = Math.cos(a), dy = Math.sin(a), Ls = clamp(DIAG * .62, 260, 1300);
      const ax = cx - dx * Ls / 2, ay = cy - dy * Ls / 2 + rnd(-.04, .04) * H, bx = cx + dx * Ls / 2, by = cy + dy * Ls / 2;
      const wait = rig.out && rig.mode === 'auto' ? 90 : 300;
      rig.L = clamp(MIN * .23, 80, 240); rig.sp = rig.L * .2;
      rig.mode = 'auto'; rig.x = ax - dx * MIN * .04; rig.y = ay - dy * MIN * .04; rig.ang = a - .3; rig.av = 0; rig.lead = 1;
      if (!rig.out || now - rig.popT > 400) pop('auto');
      auto = { t: now + wait, ax, ay, bx, by, dx, dy, a, S: null, done: false };
    }
    function trigger() { lastAct = host.now(); if (next++ % 2 === 0) autoSlash(); else { const hr = host.hero(); katana(hr.x || W / 2, (hr.y || H / 2) - MIN * .02); } }

    function handleInput(inp, now, dt) {
      const src = inp.src;
      if (src === 'hand') {
        lastHand = now; lastAct = now;
        const lm = inp.lm; rig.lm = !!lm;
        if (lm) {
          for (let i = 0; i < 3; i++) { const a = lm[5 + 4 * i], b = lm[9 + 4 * i]; kn[i * 2] = lerp(a.x, b.x, .42); kn[i * 2 + 1] = lerp(a.y, b.y, .42); }
          handAng = Math.atan2(lm[9].y - lm[0].y, lm[9].x - lm[0].x);
          rig.sp = Math.hypot(kn[4] - kn[0], kn[5] - kn[1]) / 2;
          rig.L = clamp((inp.palm || 90) * 1.8, 60, MIN * .42);
        } else {
          handAng = -1.5; rig.L = clamp((inp.palm || 90) * 1.8, 60, MIN * .42); rig.sp = rig.L * .2;
          for (let i = 0; i < 3; i++) { kn[i * 2] = inp.x + (i - 1) * rig.sp; kn[i * 2 + 1] = inp.y - rig.L * .18; }
        }
        rig.x = kn[2]; rig.y = kn[3];
        if (inp.pose === 'fist') { if (!fistT) fistT = now; lastFist = now; if (!rig.out && now - fistT > 110) pop('hand'); } else fistT = 0;
        if (rig.out && rig.mode === 'pointer') rig.mode = 'hand';
        if (rig.out && rig.mode === 'hand' && !live && now - Math.max(lastFist, lastSlashT, rig.popT) > 2300) sheathe();
        const sp = Math.hypot(inp.vx, inp.vy), T = clamp(MIN * 1.25, 700, 1500);
        if (live && live.src === 'hand') {
          feedLive(inp.x, inp.y, now);
          live.slow = sp < T * .4 ? live.slow + 1 : 0;
          const dx = live.sx - live.x0, dy = live.sy - live.y0, dl = Math.hypot(dx, dy) || 1;
          if (live.slow > 2 || live.n >= MAXP - 4 || now - live.t0 > 650 || (dl > 40 && (inp.vx * dx + inp.vy * dy) / dl < -sp * .25)) endLive();
        } else if (rig.out && rig.mode === 'hand' && sp > T && now - lastLiveEnd > 120 && now - rig.popT > 60) {
          const [fx, fy] = ringBack(90, now), u = Math.cos(rig.ang), v = Math.sin(rig.ang);
          startLive('hand', inp.x, inp.y, fx, fy, u * rig.L * .8, v * rig.L * .8);
        }
        ringPush(inp.x, inp.y, now);
        wasDown = false;
      } else if (src === 'pointer') {
        if (inp.x !== lpx || inp.y !== lpy) { lastPtrMove = now; lastAct = now; lpx = inp.x; lpy = inp.y; }
        if (rig.mode === 'hand' && rig.out && now - lastHand > 500) rig.mode = 'pointer';
        if (rig.mode === 'pointer') { rig.x = inp.x; rig.y = inp.y; rig.L = clamp(MIN * .23, 80, 240); rig.sp = rig.L * .2; }
        if (inp.down) {
          if (!wasDown) { dsx = inp.x; dsy = inp.y; dragSlashed = false; rN = 0; }
          ringPush(inp.x, inp.y, now);
          const sp = Math.hypot(inp.vx, inp.vy), T = clamp(MIN * 1.5, 650, 1500);
          if (live && live.src === 'pointer') {
            feedLive(inp.x, inp.y, now);
            live.slow = sp < T * .38 ? live.slow + 1 : 0;
            const dx = live.sx - live.x0, dy = live.sy - live.y0, dl = Math.hypot(dx, dy) || 1;
            if (live.slow > 2 || live.n >= MAXP - 4 || now - live.t0 > 700 || (dl > 40 && (inp.vx * dx + inp.vy * dy) / dl < -sp * .25)) endLive();
          } else if (sp > T && Math.hypot(inp.x - dsx, inp.y - dsy) > MIN * .045 && now - lastLiveEnd > 90) {
            if (!rig.out || rig.mode !== 'pointer') pop('pointer', inp.x, inp.y);
            const [fx, fy] = ringBack(80, now); startLive('pointer', inp.x, inp.y, fx, fy, 0, 0); dragSlashed = true;
          }
        } else if (wasDown && live && live.src === 'pointer') endLive();
        wasDown = inp.down;
        if (rig.out && rig.mode === 'pointer' && !live && now - Math.max(lastPtrMove, rig.popT, lastSlashT) > 4500) sheathe();
      } else {
        if (live) endLive();
        wasDown = false;
        if (rig.out && rig.mode !== 'auto' && now - Math.max(lastAct, rig.popT, lastSlashT) > 1200) sheathe();
      }
      if (rig.out && rig.mode === 'auto' && auto?.done && now - rig.autoEnd > 1300) sheathe();
    }

    /* ---------- per-frame update ---------- */
    function updRig(dt, now) {
      // extension: fast overshoot pop, quick ease-in retract
      if (rig.out) { const t = now - rig.popT; rig.ext = t < 0 ? 0 : t < 75 ? outCubic(t / 75) * 1.07 : t < 170 ? lerp(1.07, 1, sstep(75, 170, t)) : 1; }
      else { const t = (now - rig.inT) / 150; rig.ext = t >= 1 ? 0 : rig.e0 * (1 - t * t); }
      if (rig.ext <= 0 && !rig.out) return;
      // direction: base pose, swinging toward the motion when moving fast (spring with mass)
      const vx = (rig.x - rig.px) / Math.max(dt, 1e-3), vy = (rig.y - rig.py) / Math.max(dt, 1e-3);
      rig.vx += (vx - rig.vx) * .35; rig.vy += (vy - rig.vy) * .35; rig.px = rig.x; rig.py = rig.y;
      let target = rig.mode === 'hand' ? handAng : -1.35;
      const sp = Math.hypot(rig.vx, rig.vy), w = sstep(250, 1400, sp) * (rig.mode === 'hand' ? .55 : .85);
      if (rig.mode === 'auto' && auto) target = auto.a - .3;
      else if (w > 0) target += angDiff(target, Math.atan2(rig.vy, rig.vx)) * w;
      rig.av += (angDiff(rig.ang, target) * 240 - rig.av * 22) * dt; rig.ang += rig.av * dt;
      const tl = (live && live.src === 'pointer') || rig.mode === 'auto' ? 1 : 0; rig.lead += (tl - rig.lead) * Math.min(1, dt * 16);
      const u = Math.cos(rig.ang), v = Math.sin(rig.ang);
      if (rig.mode === 'hand' && rig.lm) { for (let i = 0; i < 3; i++) { rig.bx[i] = kn[i * 2]; rig.by[i] = kn[i * 2 + 1]; } }
      else {
        const ax = rig.x - u * rig.L * .92 * rig.lead, ay = rig.y - v * rig.L * .92 * rig.lead;
        for (let i = 0; i < 3; i++) { const o = (i - 1) * rig.sp, back = Math.abs(i - 1) * rig.L * .05; rig.bx[i] = ax - v * o - u * back; rig.by[i] = ay + u * o - v * back; }
      }
      if (rig.burst && rig.ext > .3) { // the snikt: steel sparks and a tick of light where the blades leave the knuckles
        rig.burst = false;
        for (let i = 0; i < 3; i++) burst(1, rig.bx[i] + u * rig.L * .1, rig.by[i] + v * rig.L * .1, 5, u, v, 1.1, 200, 700, .12, .3);
      }
    }
    function updAuto(now) {
      if (!auto || auto.done) return;
      const A = auto;
      if (now < A.t) { // wind-up: claws pull back against the slash
        const k = 1 - (A.t - now) / 300;
        rig.x = A.ax - A.dx * MIN * (.04 + .06 * outCubic(clamp(k, 0, 1))); rig.y = A.ay - A.dy * MIN * (.04 + .06 * outCubic(clamp(k, 0, 1)));
        return;
      }
      if (!A.S) A.S = scripted(A.ax, A.ay, A.bx, A.by, 150, 'auto', .04);
      const S = A.S, t = clamp(S.head / (S.total || 1), 0, 1.4);
      rig.x = A.ax + (A.bx - A.ax) * t; rig.y = A.ay + (A.by - A.ay) * t;
      if (S.head >= S.total) { // follow-through, then done
        const ft = now - (S.ripEnd || now); rig.x = A.bx + A.dx * MIN * .12 * outCubic(clamp(ft / 260, 0, 1)); rig.y = A.by + A.dy * MIN * .12 * outCubic(clamp(ft / 260, 0, 1));
        if (ft > 260) { A.done = true; rig.autoEnd = now; }
      }
    }
    function updSlash(S, now, dtms) {
      if (!S.on) return;
      if (S.live) S.head = S.total; else if (S.head < S.total) S.head = Math.min(S.total, S.head + S.speed * dtms);
      const ih = Math.min(S.n - 1, Math.floor(S.head / STEP));
      for (let i = S.passed; i <= ih; i++) if (S.tp[i] > now) S.tp[i] = now;
      S.passed = Math.max(S.passed, ih + 1);
      for (let k = 0; k < 3; k++) { S.a[k] = TEAR_A[k] * SC; S.b[k] = S.head - TEAR_B[k] * SC; }
      // sparks spray from the three ripping heads
      const adv = S.head - S.lastHead; S.lastHead = S.head;
      if (adv > 0 && S.n > 2) {
        const i = Math.min(S.n - 1, Math.max(0, Math.round(S.head / STEP))), j = Math.max(0, i - 3);
        let tx = S.p[i * 2] - S.p[j * 2], ty = S.p[i * 2 + 1] - S.p[j * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        const cnt = Math.min(9, adv / (9 * SC));
        for (let k = 0; k < 3; k++) {
          const o = (k - 1) * S.sp, hx = S.p[i * 2] + S.nm[i * 2] * o, hy = S.p[i * 2 + 1] + S.nm[i * 2 + 1] * o;
          burst(0, hx, hy, cnt, tx, ty - .25, .75, 300, 1500, .25, .75);
          if (Math.random() < .3 * DENS) spawn(1, hx, hy, (tx * 600 + rnd(-200, 200)) * SC, (ty * 600 - rnd(100, 400)) * SC, rnd(.1, .25));
        }
      }
      if (!S.live && S.head >= S.total && !S.ripEnd) {
        S.ripEnd = now;
        const i = S.n - 1;
        for (let k = 0; k < 3; k++) { const o = (k - 1) * S.sp; burst(0, S.p[i * 2] + S.nm[i * 2] * o, S.p[i * 2 + 1] + S.nm[i * 2 + 1] * o, 6, 0, -1, 1.6, 120, 600, .2, .6); }
        if (S.big && canFlash()) host.flash('#ffdcb0', .14, 200);
      }
      if (!S.ripEnd) return;
      const t = now - S.ripEnd;
      S.healP = clamp((t - HOLD) / HEALMS, 0, 1); S.healP = S.healP * S.healP * (3 - 2 * S.healP);
      S.seamA = t < HOLD + HEALMS ? 1 : 1 - (t - HOLD - HEALMS) / SEAM;
      if (t > HOLD && !S.shim) { S.shim = true; if (now - shimT > 500) { shimT = now; host.sfx('shimmer', { vol: .3, rate: 1.15, pan: pan(S.p[0]) }); } }
      if (t > HOLD + HEALMS + SEAM) { S.on = false; return; }
      // embers lift off the cooling edges while open
      if (t < HOLD + HEALMS * .6 && Math.random() < .55 * DENS) {
        const i = Math.floor(Math.random() * S.n), k = Math.floor(Math.random() * 3), o = (k - 1) * S.sp + rnd(-1, 1) * S.w * .4;
        spawn(2, S.p[i * 2] + S.nm[i * 2] * o, S.p[i * 2 + 1] + S.nm[i * 2 + 1] * o, rnd(-30, 30) * SC, rnd(-90, -20) * SC, rnd(.5, 1.2), rnd(.6, 1.4));
      }
      // the knitting fronts: stitches of light cross the seam where it closes
      S.frN = 0;
      if (S.healP > 0 && S.healP < 1) {
        const hf = S.healP * 1.35 - .15;
        if (hf > 0 && hf < 1) {
          const st = now - S.stT > 28; if (st) S.stT = now;
          for (let k = 0; k < 3; k++) {
            const a = S.a[k], b = S.b[k], Lk = b - a; if (Lk < 10) continue;
            for (let side = -1; side <= 1; side += 2) {
              const l = a + Lk * (1 + side * hf) / 2, i = clamp(Math.round(l / STEP), 0, S.n - 1), o = (k - 1) * S.sp;
              const x = S.p[i * 2] + S.nm[i * 2] * o, y = S.p[i * 2 + 1] + S.nm[i * 2 + 1] * o;
              S.fr[S.frN * 2] = x; S.fr[S.frN * 2 + 1] = y; S.frN++;
              if (st) spawn(3, x, y, 0, 0, .34, S.w * TEAR_W[k] * 1.1 + 5 * SC, Math.atan2(S.nm[i * 2 + 1], S.nm[i * 2]) + rnd(-.55, .55));
            }
          }
        }
      }
    }
    function updParticles(dt) {
      const g = 1500 * SC; let n = 0;
      for (let i = 0; i < NP; i++) {
        if (PL[i] <= 0) continue; PL[i] -= dt; if (PL[i] <= 0) continue; n++;
        const k = PK[i];
        if (k === 0 || k === 1 || k === 4) { PVY[i] += g * dt; const d = 1 - 1.7 * dt; PVX[i] *= d; PVY[i] *= d; }
        else if (k === 2) { PVY[i] -= 25 * SC * dt; PVX[i] += (Math.random() - .5) * 240 * SC * dt; const d = 1 - .9 * dt; PVX[i] *= d; PVY[i] *= d; }
        PX[i] += PVX[i] * dt; PY[i] += PVY[i] * dt;
      }
      pLive = n;
    }

    /* ---------- drawing ---------- */
    const EL = new Float32Array(MAXP * 2), ER = new Float32Array(MAXP * 2), CX = new Float32Array(MAXP * 2), MUL = new Float32Array(MAXP), AGE = new Float32Array(MAXP);
    function setT(x, y, c, s, k = 1, f = 1) { ctx.setTransform(D * c * k, D * s * k, -D * s * k * f, D * c * k * f, D * x, D * y); }
    function resetT() { ctx.setTransform(D, 0, 0, D, 0, 0); }
    function spr(img, x, y, s, a) { if (a <= .003) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(img, x - s / 2, y - s / 2, s, s); }
    function streak(img, x, y, w, h, a, ang = 0) {
      if (a <= .003) return; ctx.globalAlpha = Math.min(1, a);
      if (ang) { setT(x, y, Math.cos(ang), Math.sin(ang)); ctx.drawImage(img, -w / 2, -h / 2, w, h); resetT(); } else ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
    }
    function star(x, y, s, a, img = SPR.steel, stk = STK.steel) { // anamorphic glint: soft core, long horizontal streak, short vertical
      spr(img, x, y, s, a * .9); spr(SPR.hot, x, y, s * .3, a);
      streak(stk, x, y, s * 4.2, s * .16, a * .8); streak(stk, x, y, s * 1.3, s * .07, a * .6, Math.PI / 2);
    }

    function tearGeom(S, k, now) {
      const a = S.a[k], b = S.b[k]; if (b - a < 6 * SC) return 0;
      const Lk = b - a, Te = Math.min(Lk * .2, 150 * SC), Tx = Math.min(Lk * .5, 420 * SC), Wm = S.w * TEAR_W[k] * .5, off = (k - 1) * S.sp, hf = S.healP * 1.35, sd = S.seed + k * 17.3;
      const i0 = Math.max(0, Math.ceil(a / STEP)), i1 = Math.min(S.n - 1, Math.floor(b / STEP)); let m = 0;
      for (let i = i0; i <= i1; i++) {
        const l = i * STEP, d0 = l - a, d1 = b - l;
        const f = Math.pow(Math.sin(Math.min(d0 / Te, 1) * 1.5708), .7) * Math.pow(clamp(d1 / Tx, 0, 1), .85);
        const age = now - S.tp[i], op = age <= 0 ? 0 : age < 110 ? backOut(age / 110) : 1 + .14 * sstep(110, 600, age);
        const hz = 1 - Math.abs(2 * d0 / Lk - 1), mul = S.healP > 0 ? sstep(hf - .3, hf, hz) : 1, w = Wm * f * op * mul;
        const jl = 1 + .26 * noise(l * .06 + sd) + .1 * noise(l * .27 + sd * 2.1), jr = 1 + .26 * noise(l * .06 + sd + 50) + .1 * noise(l * .27 + sd * 1.7 + 9);
        const wob = off * (1 + .06 * noise(l * .004 + sd)) + 2.5 * SC * noise(l * .011 + sd + 5);
        const nx = S.nm[i * 2], ny = S.nm[i * 2 + 1], cx = S.p[i * 2] + nx * wob, cy = S.p[i * 2 + 1] + ny * wob;
        CX[m * 2] = cx; CX[m * 2 + 1] = cy; EL[m * 2] = cx + nx * w * jl; EL[m * 2 + 1] = cy + ny * w * jl; ER[m * 2] = cx - nx * w * jr; ER[m * 2 + 1] = cy - ny * w * jr;
        MUL[m] = mul; AGE[m] = age; m++;
      }
      return m;
    }
    function drawTear(S, k, now) {
      const m = tearGeom(S, k, now); if (m < 2) return;
      const cool = 1 - S.healP;
      // the void: a dark rip in the picture
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = .94;
      ctx.beginPath(); ctx.moveTo(EL[0], EL[1]); for (let j = 1; j < m; j++) ctx.lineTo(EL[j * 2], EL[j * 2 + 1]); for (let j = m - 1; j >= 0; j--) ctx.lineTo(ER[j * 2], ER[j * 2 + 1]); ctx.closePath();
      ctx.fillStyle = '#070303'; ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      const hAvg = Math.max(.14 * cool, Math.exp(-AGE[m >> 1] / 520)) * (.35 + .65 * cool);
      ctx.strokeStyle = heat(hAvg * .8); ctx.globalAlpha = .1 * cool; ctx.lineWidth = S.w * 1.8 + 12 * SC; ctx.stroke(); // bloom
      const CH = Math.max(5, Math.ceil(m / 9));
      for (let c0 = 0; c0 < m - 1; c0 += CH) {
        const c1 = Math.min(m - 1, c0 + CH), mid = (c0 + c1) >> 1, mu = MUL[mid];
        const h = Math.max(.16 * cool, Math.exp(-AGE[mid] / 420)) * (.3 + .7 * cool), ea = .25 + .75 * mu;
        if (ea * cool > .02 || S.healP === 0) {
          ctx.beginPath(); ctx.moveTo(EL[c0 * 2], EL[c0 * 2 + 1]); for (let j = c0 + 1; j <= c1; j++) ctx.lineTo(EL[j * 2], EL[j * 2 + 1]);
          ctx.moveTo(ER[c0 * 2], ER[c0 * 2 + 1]); for (let j = c0 + 1; j <= c1; j++) ctx.lineTo(ER[j * 2], ER[j * 2 + 1]);
          ctx.strokeStyle = heat(h * .85); ctx.globalAlpha = .5 * ea; ctx.lineWidth = 3.6 * SC; ctx.stroke();
          ctx.strokeStyle = heat(Math.min(1, h + .25)); ctx.globalAlpha = .95 * ea; ctx.lineWidth = 1.2 * SC; ctx.stroke();
        }
        if (S.healP > 0 && mu < .995) { // the healed seam: soft warm gold
          const sa = (1 - mu) * S.seamA;
          ctx.beginPath(); ctx.moveTo(CX[c0 * 2], CX[c0 * 2 + 1]); for (let j = c0 + 1; j <= c1; j++) ctx.lineTo(CX[j * 2], CX[j * 2 + 1]);
          ctx.strokeStyle = HEAL; ctx.globalAlpha = .2 * sa; ctx.lineWidth = 10 * SC; ctx.stroke();
          ctx.strokeStyle = HEAL2; ctx.globalAlpha = .75 * sa; ctx.lineWidth = 1.5 * SC; ctx.stroke();
        }
      }
      // the ripping head: a white-hot flare running ahead of the tear
      const hx = CX[(m - 1) * 2], hy = CX[(m - 1) * 2 + 1], ha = S.live || S.head < S.total ? 1 : clamp(1 - (now - S.ripEnd) / 160, 0, 1);
      if (ha > 0) {
        spr(SPR.fire, hx, hy, 90 * SC, .55 * ha); spr(SPR.hot, hx, hy, 34 * SC, ha);
        const j = Math.max(0, m - 5); streak(STK.warm, hx, hy, 150 * SC, 7 * SC, .7 * ha, Math.atan2(hy - CX[j * 2 + 1], hx - CX[j * 2]));
      }
    }
    function drawSlashExtras(S, now) {
      if (!S.ripEnd) return;
      const t = now - S.ripEnd;
      for (let f = 0; f < S.frN; f++) { spr(SPR.heal, S.fr[f * 2], S.fr[f * 2 + 1], 46 * SC, .55); spr(SPR.hot, S.fr[f * 2], S.fr[f * 2 + 1], 12 * SC, .8); }
      if (t > HOLD + HEALMS && t < HOLD + HEALMS + SEAM) { // a last shimmer runs along the closed seam
        const q = (t - HOLD - HEALMS) / SEAM, i = clamp(Math.round(lerp(S.a[1], S.b[1], q) / STEP), 0, S.n - 1), a = Math.sin(q * Math.PI);
        star(S.p[i * 2], S.p[i * 2 + 1], 30 * SC, .7 * a, SPR.heal, STK.warm);
      }
    }
    function drawParticles() {
      if (!pLive) return;
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (let i = 0; i < NP; i++) {
        if (PL[i] <= 0) { PB[i] = 255; continue; }
        const k = PK[i], h = PL[i] / PM[i];
        PB[i] = k === 0 ? (h > .8 ? 0 : h > .6 ? 1 : h > .42 ? 2 : h > .24 ? 3 : 4) : k === 1 ? (h > .5 ? 5 : 6) : k === 4 ? (h > .5 ? 7 : 8) : 254;
      }
      const ml = 70 * SC;
      for (let b = 0; b < 9; b++) {
        ctx.beginPath(); let any = false;
        for (let i = 0; i < NP; i++) {
          if (PB[i] !== b) continue; any = true;
          let tx = PVX[i] * .022, ty = PVY[i] * .022; const l = Math.hypot(tx, ty); if (l > ml) { tx *= ml / l; ty *= ml / l; }
          ctx.moveTo(PX[i] - tx, PY[i] - ty); ctx.lineTo(PX[i], PY[i]);
        }
        if (!any) continue;
        ctx.strokeStyle = BCOL[b]; ctx.globalAlpha = .28; ctx.lineWidth = 3 * SC; ctx.stroke();
        ctx.globalAlpha = .95; ctx.lineWidth = 1.05 * SC; ctx.stroke();
      }
      // embers and heal stitches
      let st = false;
      for (let i = 0; i < NP; i++) {
        if (PB[i] !== 254) continue; const h = PL[i] / PM[i];
        if (PK[i] === 2) spr(SPR.fire, PX[i], PY[i], 13 * SC * PS[i], h * (.55 + .45 * Math.sin(PL[i] * 40 + i)));
        else if (PK[i] === 3) st = true;
      }
      if (st) {
        ctx.beginPath();
        for (let i = 0; i < NP; i++) {
          if (PB[i] !== 254 || PK[i] !== 3) continue; const h = PL[i] / PM[i], r = PS[i] * .5 * h, c = Math.cos(PA[i]) * r, s = Math.sin(PA[i]) * r;
          ctx.moveTo(PX[i] - c, PY[i] - s); ctx.lineTo(PX[i] + c, PY[i] + s);
        }
        ctx.strokeStyle = HEAL; ctx.globalAlpha = .35; ctx.lineWidth = 4 * SC; ctx.stroke();
        ctx.strokeStyle = HEAL2; ctx.globalAlpha = .9; ctx.lineWidth = 1 * SC; ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
    function drawClaw(x, y, ang, L, ext, sweep, warm, alpha) {
      const k = L / 100, c = Math.cos(ang), s = Math.sin(ang);
      setT(x, y, c, s, k);
      ctx.save(); ctx.beginPath(); ctx.rect(0, -14, 130, 28); ctx.clip(); ctx.translate(-(1 - Math.min(1, ext)) * 100 + Math.max(0, ext - 1) * 100, 0);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      ctx.fillStyle = G.steel; ctx.fill(CL.blade);
      ctx.fillStyle = G.bevel; ctx.fill(CL.bevel);
      ctx.lineWidth = .7; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke(CL.blade);
      ctx.lineWidth = .35; ctx.strokeStyle = 'rgba(40,48,58,.8)'; ctx.stroke(CL.bevLine);
      ctx.lineWidth = .5; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(CL.edge);
      ctx.lineWidth = .35; ctx.strokeStyle = 'rgba(190,212,236,.6)'; ctx.stroke(CL.spine);
      ctx.globalCompositeOperation = 'lighter';
      if (warm > .01) { ctx.globalAlpha = warm * alpha; ctx.fillStyle = 'rgb(255,110,40)'; ctx.fill(CL.bevel); ctx.globalAlpha = warm * .5 * alpha; ctx.fill(CL.blade); }
      if (sweep > -.2 && sweep < 1.25) { ctx.clip(CL.blade); ctx.translate(sweep * 112 - 6, 0); ctx.globalAlpha = alpha; ctx.fillStyle = G.band; ctx.fillRect(-16, -8, 32, 16); }
      ctx.restore(); resetT();
    }
    function drawRig(now) {
      if (rig.ext <= .002) return;
      const u = Math.cos(rig.ang), v = Math.sin(rig.ang), e = rig.ext, L = rig.L, warm = .35 * ringHeat;
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 3; i++) spr(SPR.shadow, rig.bx[i], rig.by[i], L * .5, .5 * Math.min(1, e * 2));
      const fast = Math.hypot(rig.vx, rig.vy), gh = fast > 900 && !RED ? 3 : 0;
      for (let g = gh; g >= 0; g--) { // motion ghosts trail fast swings
        const gx = -rig.vx * .007 * g, gy = -rig.vy * .007 * g, ga = g ? .2 / g : 1;
        for (let i = 0; i < 3; i++) {
          const a = rig.ang + (i - 1) * .05, len = L * (i === 1 ? 1 : .93), tS = (now - rig.popT - 40 - i * 28) / 170, cyc = ((now - rig.popT) % 3400) / 700;
          drawClaw(rig.bx[i] + gx, rig.by[i] + gy, a, len, e, g ? -1 : tS < 1.25 ? tS : cyc, warm, ga);
        }
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) { // knuckle tick of light, then a star on each tip
        const t0 = now - rig.popT, a = rig.ang + (i - 1) * .05, len = L * (i === 1 ? 1 : .93) * Math.min(1, e);
        if (t0 < 160) spr(SPR.steel, rig.bx[i], rig.by[i], L * .45, (1 - t0 / 160) * .7);
        const ts = t0 - 190 - i * 34; if (ts > 0 && ts < 520 && rig.out) star(rig.bx[i] + Math.cos(a) * len, rig.by[i] + Math.sin(a) * len, 40 * SC, Math.sin(Math.PI * ts / 520) * .9);
      }
    }
    function drawSword(sw, a, alpha) {
      const Lb = kat.Lb, k = Lb / 100, r = sw.R + .12 * Lb;
      const c = Math.cos(a), s = Math.sin(a);
      // local frame: +x outward from the pivot, origin at the blade tip; edge side faces the swing
      setT(sw.px + c * r, sw.py + s * r, c, s, k, sw.sg);
      ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = G.grip; ctx.fillRect(-138, -2.7, 31, 5.4);
      ctx.fillStyle = '#7d0d1b'; ctx.fill(KT.dia);
      ctx.fillStyle = '#2b3036'; ctx.fillRect(-141, -2.9, 3.2, 5.8);
      ctx.fillStyle = G.tsuba; ctx.fill(KT.tsuba); ctx.lineWidth = .5; ctx.strokeStyle = 'rgba(120,230,200,.55)'; ctx.stroke(KT.tsuba);
      ctx.fillStyle = G.brass; ctx.fillRect(-104, -2.45, 4.2, 4.9);
      ctx.fillStyle = G.kblade; ctx.fill(KT.blade);
      ctx.lineWidth = .45; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke(KT.blade);
      ctx.lineWidth = .3; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke(KT.ridge);
      ctx.lineWidth = .7; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.stroke(KT.hamon);
      ctx.lineWidth = .45; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke(KT.edge);
      resetT();
    }
    function swingAngle(sw, t) { return lerp(sw.a0, sw.a1, cubicIO(clamp(t, 0, 1))); }
    function trailPath(sw, upto, wMul) { // a lens-shaped crescent along the swing arc
      const N = 44, span = sw.sE - sw.sA, end = clamp((upto - sw.sA) / span, 0, 1); if (end <= 0) return false;
      ctx.beginPath();
      for (let j = 0; j <= N; j++) { const f = end * j / N, a = sw.sA + span * f, w = kat.Wt * wMul * Math.pow(Math.sin(Math.PI * f), .55) * .5, r = sw.R + w; ctx.lineTo(sw.px + Math.cos(a) * r, sw.py + Math.sin(a) * r); }
      for (let j = N; j >= 0; j--) { const f = end * j / N, a = sw.sA + span * f, w = kat.Wt * wMul * Math.pow(Math.sin(Math.PI * f), .55) * .5, r = sw.R - w; ctx.lineTo(sw.px + Math.cos(a) * r, sw.py + Math.sin(a) * r); }
      ctx.closePath(); return true;
    }
    function drawKatana(now) {
      if (!kat.on) return;
      const t = now - kat.t0; let alive = false;
      kat.sw.forEach((sw, k) => {
        const st = t - sw.delay; if (st < 0) { alive = true; return; }
        const q = st / sw.dur, a = swingAngle(sw, q), upto = sw.sg > 0 ? Math.min(a, sw.sE) : Math.max(a, sw.sE);
        if (!sw.snd) { sw.snd = true; host.sfx('katana-swish', { vol: .95, rate: k ? 1.07 : .97, pan: k ? .45 : -.45 }); }
        const age = q >= 1 ? st - sw.dur : 0, life = 1 - sstep(140, 950, age), wM = (1 - .55 * sstep(100, 900, age)) * (q < 1 ? 1 : 1 + .25 * Math.exp(-age / 90));
        if (life > 0) alive = true;
        const prog = sw.sg > 0 ? (upto - sw.sA) / (sw.sE - sw.sA) : (sw.sA - upto) / (sw.sA - sw.sE);
        if (prog > 0 && life > 0) {
          // black ink under the light: the Deadpool accent
          ctx.globalCompositeOperation = 'source-over';
          if (trailPath(sw, upto, 3.4)) { ctx.globalAlpha = .55 * life; ctx.fillStyle = '#000'; ctx.fill(); }
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath(); ctx.arc(sw.px, sw.py, sw.R, sw.sA, upto, sw.sg < 0);
          ctx.strokeStyle = 'rgb(255,30,58)'; ctx.globalAlpha = .16 * life; ctx.lineWidth = kat.Wt * 5.5 * wM; ctx.stroke();
          ctx.strokeStyle = 'rgb(255,70,84)'; ctx.globalAlpha = .45 * life; ctx.lineWidth = kat.Wt * 1.7 * wM; ctx.stroke();
          if (trailPath(sw, upto, wM)) { ctx.fillStyle = '#fff'; ctx.globalAlpha = (1 - sstep(80, 700, age)) * life; ctx.fill(); ctx.fillStyle = 'rgb(255,120,130)'; ctx.globalAlpha = sstep(80, 700, age) * life; ctx.fill(); }
          if (age > 60 && Math.random() < .5 * DENS * life) { // red embers peel off the cooling trail
            const f = Math.random(), aa = sw.sA + (sw.sE - sw.sA) * f; spawn(4, sw.px + Math.cos(aa) * sw.R, sw.py + Math.sin(aa) * sw.R, rnd(-60, 60) * SC, rnd(-120, 40) * SC, rnd(.3, .7));
          }
        }
        if (q < 1.15) { // the sword itself, with a smear and motion ghosts
          const vis = sstep(-.05, .12, q) * (1 - sstep(.9, 1.15, q)), r0 = sw.R + .12 * kat.Lb - kat.Lb * .95, r1 = sw.R + .12 * kat.Lb;
          const ap = swingAngle(sw, q - .2);
          if (vis > 0) {
            ctx.globalCompositeOperation = 'lighter'; ctx.beginPath(); ctx.arc(sw.px, sw.py, r1, ap, a, sw.sg < 0); ctx.arc(sw.px, sw.py, r0, a, ap, sw.sg > 0); ctx.closePath();
            if (ctx.createConicGradient) {
              const s0 = sw.sg > 0 ? ap : a, fr = Math.abs(a - ap) / TAU + 1e-4, g = ctx.createConicGradient(s0, sw.px, sw.py);
              g.addColorStop(0, sw.sg > 0 ? 'rgba(255,220,225,0)' : 'rgba(255,236,238,.5)'); g.addColorStop(Math.min(.999, fr), sw.sg > 0 ? 'rgba(255,236,238,.5)' : 'rgba(255,220,225,0)'); g.addColorStop(1, 'rgba(255,220,225,0)');
              ctx.fillStyle = g; ctx.globalAlpha = vis;
            } else { ctx.fillStyle = 'rgb(255,230,232)'; ctx.globalAlpha = .12 * vis; }
            ctx.fill();
            for (let g = 4; g >= 1; g--) drawSword(sw, swingAngle(sw, q - g * .03), .13 * vis);
            drawSword(sw, a, vis);
          }
        }
        // the crossing: impact frame, flare, sparks (once, on the second blade)
        if (k === 1 && !kat.imp && q >= .5) {
          kat.imp = true; kat.impT = now;
          host.sfx('impact', { vol: .6, rate: 1.1 }); host.shake(MOB ? 7 : 10, 340); host.heroPulse?.();
          if (canFlash()) host.flash('#ff2338', .22, 260); else kat.impT = -1e9;
          burst(4, kat.cx, kat.cy, 34, 0, -1, Math.PI, 300, 1500, .3, .8); burst(0, kat.cx, kat.cy, 18, 0, -1, Math.PI, 300, 1300, .2, .6);
        }
      });
      // impact frame: two frames of red with the X burned in black and white
      const it = now - kat.impT;
      if (!RED && it >= 0 && it < 290) {
        const kk = it < 70 ? 1 : 1 - (it - 70) / 220;
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = .46 * kk; ctx.fillStyle = '#9e0618'; ctx.fillRect(0, 0, W, H);
        kat.sw.forEach((sw) => { ctx.beginPath(); ctx.arc(sw.px, sw.py, sw.R, sw.sA, sw.sE, sw.sg < 0); ctx.strokeStyle = '#000'; ctx.globalAlpha = .85 * kk; ctx.lineWidth = kat.Wt * 6; ctx.stroke(); });
        ctx.globalCompositeOperation = 'lighter';
        kat.sw.forEach((sw) => { ctx.beginPath(); ctx.arc(sw.px, sw.py, sw.R, sw.sA, sw.sE, sw.sg < 0); ctx.strokeStyle = '#fff'; ctx.globalAlpha = kk; ctx.lineWidth = kat.Wt * 1.1; ctx.stroke(); });
      }
      const ft = now - (kat.impT > 0 ? kat.impT : kat.t0 + 220);
      if (kat.imp && ft >= 0 && ft < 520) { // the flare where the blades cross
        ctx.globalCompositeOperation = 'lighter'; const fa = Math.pow(1 - ft / 520, 1.6);
        spr(SPR.red, kat.cx, kat.cy, MIN * .55, .7 * fa); spr(SPR.hot, kat.cx, kat.cy, MIN * .14, fa);
        streak(STK.red, kat.cx, kat.cy, MIN * 1.6, MIN * .05, .9 * fa); streak(STK.warm, kat.cx, kat.cy, MIN * .7, MIN * .02, fa);
      }
      if (!alive && (!kat.imp || ft > 520)) kat.on = false;
    }
    function drawIdle(now) {
      // knuckle pins: a quiet invitation to make a fist
      if (handAff > .01) {
        ctx.globalCompositeOperation = 'lighter';
        const p = .5 + .5 * Math.sin(now * .004);
        for (let i = 0; i < 3; i++) { spr(SPR.steel, kn[i * 2], kn[i * 2 + 1], 26 * SC, handAff * (.25 + .2 * p)); spr(SPR.hot, kn[i * 2], kn[i * 2 + 1], 5 * SC, handAff * .6); }
      }
      if (glint.on) {
        const q = (now - glint.t) / 700; if (q >= 1) { glint.on = false; return; }
        ctx.globalCompositeOperation = 'lighter'; star(glint.x, glint.y, glint.s, Math.sin(Math.PI * q) * .85);
      }
    }
    function drawVid(now) {
      if (!vid || !vidS) return; const t = now - vidS.t; if (t > 1400) { vidS = null; return; }
      const w = MIN * .8, h = w * 9 / 16; ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .85 * (1 - sstep(900, 1400, t));
      setT(vidS.x, vidS.y, Math.cos(vidS.a), Math.sin(vidS.a)); try { ctx.drawImage(vid, -w / 2, -h / 2, w, h); } catch {} resetT();
    }

    function render(now) {
      const anyS = slashes.some((s) => s.on);
      const busy = rig.ext > .002 || anyS || kat.on || pLive > 0 || glint.on || handAff > .01 || !!vidS;
      if (!busy) { if (drew) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); drew = false; } return; }
      drew = true; D = cv.width / W;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, cv.width, cv.height);
      resetT(); ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
      for (const S of slashes) if (S.on) for (let k = 0; k < 3; k++) drawTear(S, k, now);
      ctx.globalCompositeOperation = 'lighter'; for (const S of slashes) if (S.on) drawSlashExtras(S, now);
      drawVid(now);
      drawKatana(now);
      drawParticles();
      drawIdle(now);
      drawRig(now);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    let releasing = false;
    return {
      frame(dt, input) {
        if (dead) return;
        dt = Math.min(dt || .016, .05); const now = host.now();
        if (!releasing) handleInput(input, now, dt); else if (live) endLive();
        updAuto(now); updRig(dt, now);
        ringHeat = 0;
        for (const S of slashes) { updSlash(S, now, dt * 1000); if (S.on) ringHeat = Math.max(ringHeat, (1 - S.healP) * Math.exp(-(now - S.t0) / 700)); }
        updParticles(dt);
        // idle affordances
        const handHere = input.src === 'hand' && !rig.out;
        handAff += ((handHere ? 1 : 0) - handAff) * Math.min(1, dt * 6);
        const quiet = !rig.out && !kat.on && !slashes.some((s) => s.on) && now - lastSlashT > 1500;
        if (!glint.on && quiet && now > glint.next && !releasing) {
          const hr = host.hero(); if (hr && hr.s > 0) { const s = SPOTS[glint.k++ % SPOTS.length]; Object.assign(glint, { on: true, t: now, x: hr.x + s[0] * hr.s, y: hr.y + s[1] * hr.s, s: clamp(hr.s * .07, 18, 46) }); }
          glint.next = now + rnd(2000, 3400);
        }
        render(now);
      },
      event(ev) {
        if (dead || releasing) return false;
        const now = host.now(), hand = ev.src !== 'pointer' && ['clench', 'back', 'throw', 'swipe'].includes(ev.type) && now - lastHand < 600;
        switch (ev.type) {
          case 'clench': lastFist = now; if (!rig.out || now - rig.popT > 500) pop(now - lastHand < 600 ? 'hand' : 'pointer', now - lastHand < 600 ? null : ev.x, now - lastHand < 600 ? null : ev.y); return true;
          case 'back': if (ev.repeat) return false; lastFist = now; if (!rig.out) pop(now - lastHand < 600 ? 'hand' : 'pointer'); return true;
          case 'tap': lastAct = now; if (rig.mode === 'auto' && auto && !auto.done) return true; pop('pointer', ev.x, ev.y); return true;
          case 'hold': lastAct = now; if (!rig.out) pop('pointer', ev.x, ev.y); return true;
          case 'throw': {
            lastAct = now;
            if (ev.src === 'pointer') {
              if (dragSlashed || now - lastLiveEnd < 250) return true;
              const [fx, fy] = ringBack(160, now), dx = ev.x - fx, dy = ev.y - fy, l = Math.hypot(dx, dy);
              if (l < 20) return true;
              if (!rig.out) pop('pointer', ev.x, ev.y);
              const e = Math.min(l * .35, DIAG * .15); scripted(fx - dx / l * e * .3, fy - dy / l * e * .3, ev.x + dx / l * e, ev.y + dy / l * e, 130, 'pointer', .02);
              return true;
            }
            if (rig.out) {
              if (live || now - lastLiveEnd < 400) return true;
              const v = Math.hypot(ev.vx, ev.vy) || 1, dx = ev.vx / v, dy = ev.vy / v, Ls = clamp(DIAG * .5, 240, 1100), ox = Math.cos(rig.ang) * rig.L * .8, oy = Math.sin(rig.ang) * rig.L * .8;
              scripted(ev.x + ox - dx * Ls * .65, ev.y + oy - dy * Ls * .65, ev.x + ox + dx * Ls * .35, ev.y + oy + dy * Ls * .35, 140, 'hand', .03);
            } else { const hr = host.hero(); katana(lerp(hr.x || W / 2, ev.x ?? W / 2, .3), lerp(hr.y || H / 2, ev.y ?? H / 2, .3)); }
            return true;
          }
          case 'swipe': {
            if (!hand && now - lastHand > 600) return false;
            lastAct = now;
            if (rig.out) {
              if (live || now - lastLiveEnd < 400 || now - lastSlashT < 400) return true;
              const dx = (ev.dir || 1) < 0 ? -1 : 1, Ls = clamp(DIAG * .5, 240, 1100), x = rig.x + Math.cos(rig.ang) * rig.L * .8, y = rig.y + Math.sin(rig.ang) * rig.L * .8;
              scripted(x - dx * Ls * .65, y, x + dx * Ls * .35, y + rnd(-.1, .1) * Ls, 140, 'hand', .04);
            } else { const hr = host.hero(); katana(hr.x || W / 2, hr.y || H / 2); }
            return true;
          }
        }
        return false;
      },
      trigger,
      keepOpen() { const now = host.now(); return rig.out && rig.mode === 'hand' && (now - rig.popT < 2000 || now - lastSlashT < 1200); },
      resize() { dims(); },
      release() {
        releasing = true; const now = host.now();
        sheathe(true); if (live) endLive();
        for (const S of slashes) if (S.on) { if (!S.ripEnd) { S.head = S.total; S.ripEnd = now - HOLD; } else if (now - S.ripEnd < HOLD) S.ripEnd = now - HOLD; }
        return 1600;
      },
      destroy() {
        dead = true; live = null; auto = null;
        try { vid?.pause(); } catch {}
        vid = null; vidS = null; PL.fill(0);
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      },
    };
  },
};
