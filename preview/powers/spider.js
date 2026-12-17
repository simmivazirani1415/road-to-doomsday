// Road to Doomsday v5 · power for Spider-Man (2002), "the genetically engineered spider".
//
// Spider-Sense. A small red-and-blue spider drops on its dragline and follows the hand (or pointer) with a lag, swinging on
// its thread. When it reaches the hand it bites, and the spider-sense tingles around it (wavy lines of light, comic style).
// Wave (or press Web) and organic, biological webbing bursts across the whole screen: strands fly from the hand, splat open
// into irregular radial nets stuck to the screen edges and to the page's UI boxes, bridged by long sagging strands, all on
// Verlet physics. Throw / swipe / a fast fling tears it off; a click or tap shoots a single strand from below.
// Everything is drawn by this file (Canvas 2D). Sounds: spider-sense, thwip, web-splat, web-tear.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const irnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const eOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const eBack = (t) => { t = clamp(t, 0, 1) - 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; };

export default {
  name: 'Spider-Sense',
  label: 'Web',
  hint: { hand: 'Wave your hand', pointer: 'Press Web, or click to shoot', touch: 'Tap Web, or tap to shoot' },
  sfx: ['spider-sense', 'thwip', 'web-splat', 'web-tear'],
  vfx: [],
  create(host) { return createSpider(host); },
};

function createSpider(host) {
  const cv = host.layer({ z: 'over' });
  const ctx = cv.getContext('2d');
  const MOB = host.mobile, RED = host.reduced;
  const TOUCH = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
  let W = 0, H = 0, DIAG = 1, RB = 100, LW = 1, U = 1, dpr = 1;
  function measure() {
    W = host.W; H = host.H; DIAG = Math.hypot(W, H);
    RB = clamp((W + H) * .075, 70, 290);           // a web splat's base radius
    LW = clamp((W + H) / 2340, .85, 1.5);          // line-width scale
    U = clamp((W + H) / 2340 * 1.22, 1, 1.65);     // spider unit (its body is ~28 U long)
  }
  measure();

  let T = 0, released = false, relT = 0, master = 1, dead = false;
  const todo = [];
  const later = (s, fn) => todo.push({ at: T + s, fn });

  /* ================= sprites (offscreen, made once) ================= */
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
  const GLOW = mk(64, 64);
  { const g = GLOW.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.16, 'rgba(242,247,255,.62)'); r.addColorStop(.45, 'rgba(205,220,255,.16)'); r.addColorStop(1, 'rgba(190,210,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const SHADE = mk(64, 64);
  { const g = SHADE.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(.5, 'rgba(0,0,0,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const SPARK = mk(96, 96);
  { const g = SPARK.getContext('2d'), r = g.createRadialGradient(48, 48, 0, 48, 48, 14);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(235,243,255,.45)'); r.addColorStop(1, 'rgba(220,232,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 96, 96);
    const lh = g.createLinearGradient(0, 0, 96, 0); lh.addColorStop(0, 'rgba(255,255,255,0)'); lh.addColorStop(.5, 'rgba(255,255,255,.85)'); lh.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lh; g.fillRect(0, 47.2, 96, 1.6);
    const lv = g.createLinearGradient(0, 18, 0, 78); lv.addColorStop(0, 'rgba(255,255,255,0)'); lv.addColorStop(.5, 'rgba(255,255,255,.6)'); lv.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lv; g.fillRect(47.4, 18, 1.2, 60); }

  /* ================= the spider's body (pre-rendered, crisp) ================= */
  let BODY = null, bodyQ = 1, bodyKey = '';
  function buildBody() {
    const q = Math.min(4, dpr * 2.4), u = U * q, key = q.toFixed(2) + '|' + U.toFixed(3);
    if (key === bodyKey) return; bodyKey = key; bodyQ = q;
    const w = Math.ceil(17 * u), h = Math.ceil(31 * u), c = mk(w, h), g = c.getContext('2d');
    g.translate(w / 2, 1.4 * u);                    // origin: the spinnerets; +y runs toward the head
    const E = (x, y, rx, ry, rot = 0) => { g.beginPath(); g.ellipse(x * u, y * u, rx * u, ry * u, rot, 0, TAU); };
    // fine hairs around the abdomen (a soft, living edge)
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const a = i / 90 * TAU + rnd(-.03, .03), ex = Math.cos(a) * 6.1, ey = 8.2 + Math.sin(a) * 8.4, l = rnd(.5, 1.25);
      g.strokeStyle = `rgba(${a > Math.PI ? '190,205,255' : '150,120,170'},${rnd(.18, .38).toFixed(2)})`; g.lineWidth = .17 * u;
      g.beginPath(); g.moveTo(ex * u, ey * u); g.lineTo((ex + Math.cos(a + rnd(-.4, .4)) * l) * u, (ey + Math.sin(a + rnd(-.4, .4)) * l) * u); g.stroke();
    }
    // abdomen: deep iridescent blue
    E(0, 8.2, 6.1, 8.4);
    let gr = g.createRadialGradient(-2.4 * u, 5 * u, .3 * u, 0, 8.2 * u, 9.6 * u);
    gr.addColorStop(0, '#7f9bff'); gr.addColorStop(.28, '#2f49c4'); gr.addColorStop(.68, '#111b66'); gr.addColorStop(1, '#04071d');
    g.fillStyle = gr; g.fill();
    g.save(); E(0, 8.2, 6.1, 8.4); g.clip();
    // red dorsal chevrons + lateral flames: the "genetically engineered" markings
    const rg = g.createLinearGradient(0, 0, 0, 17 * u); rg.addColorStop(0, '#ff5068'); rg.addColorStop(1, '#a3102b');
    g.fillStyle = rg;
    for (let k = 0; k < 4; k++) {
      const yy = 2.6 + k * 3.4, s = 1 - k * .1;
      g.beginPath(); g.moveTo(0, (yy - 1.5 * s) * u);
      g.quadraticCurveTo(2.7 * s * u, yy * u, 3.6 * s * u, (yy + 1.7 * s) * u);
      g.quadraticCurveTo(1.3 * s * u, (yy + .9 * s) * u, 0, (yy + 1.5 * s) * u);
      g.quadraticCurveTo(-1.3 * s * u, (yy + .9 * s) * u, -3.6 * s * u, (yy + 1.7 * s) * u);
      g.quadraticCurveTo(-2.7 * s * u, yy * u, 0, (yy - 1.5 * s) * u); g.fill();
    }
    g.globalAlpha = .85;
    for (const s of [-1, 1]) { E(s * 5, 9.4, 1.5, 4, s * .22); g.fill(); E(s * 3.6, 14.2, 1, 1.6, s * .4); g.fill(); }
    g.globalAlpha = 1;
    // sheen
    gr = g.createRadialGradient(-2.5 * u, 4.4 * u, 0, -2.5 * u, 4.4 * u, 3.6 * u);
    gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(.35, 'rgba(220,230,255,.25)'); gr.addColorStop(1, 'rgba(220,230,255,0)');
    g.fillStyle = gr; g.fillRect(-7 * u, 0, 14 * u, 10 * u);
    gr = g.createLinearGradient(4 * u, 0, 7 * u, 0); gr.addColorStop(0, 'rgba(0,0,10,0)'); gr.addColorStop(1, 'rgba(0,0,10,.55)');
    g.fillStyle = gr; g.fillRect(3 * u, 0, 4 * u, 17 * u);
    g.restore();
    E(0, 8.2, 6.1, 8.4); g.strokeStyle = 'rgba(150,180,255,.5)'; g.lineWidth = .32 * u; g.stroke();
    // spinnerets and pedicel
    E(0, .5, .9, .8); g.fillStyle = '#1a0d22'; g.fill();
    E(0, 16.8, 1.2, 1.1); g.fillStyle = '#16050d'; g.fill();
    // cephalothorax: lacquered crimson
    E(0, 21.2, 4.4, 5.1);
    gr = g.createRadialGradient(-1.4 * u, 19.4 * u, .2 * u, 0, 21.2 * u, 6 * u);
    gr.addColorStop(0, '#ff7a8b'); gr.addColorStop(.25, '#c81d39'); gr.addColorStop(.7, '#5c0619'); gr.addColorStop(1, '#1c0208');
    g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(30,0,8,.55)'; g.lineWidth = .28 * u;
    for (const a of [-.9, -.35, .35, .9]) { g.beginPath(); g.moveTo(0, 20.2 * u); g.lineTo(Math.sin(a) * 3.6 * u, (20.2 + Math.cos(a) * 3.2) * u); g.stroke(); }
    E(0, 20, .35, 1); g.fillStyle = 'rgba(20,0,6,.7)'; g.fill();
    E(0, 21.2, 4.4, 5.1); g.strokeStyle = 'rgba(255,150,170,.35)'; g.lineWidth = .3 * u; g.stroke();
    // eight eyes: glossy black beads with pin-point speculars
    const eyes = [[-1.15, 24.5, .9], [1.15, 24.5, .9], [-2.5, 23.6, .6], [2.5, 23.6, .6], [-1, 22.9, .5], [1, 22.9, .5], [-2.9, 22.2, .45], [2.9, 22.2, .45]];
    for (const [x, y, r] of eyes) {
      E(x, y, r, r); g.fillStyle = '#05030a'; g.fill();
      E(x - r * .3, y - r * .3, r * .32, r * .32); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill();
      E(x, y, r, r); g.strokeStyle = 'rgba(255,120,140,.35)'; g.lineWidth = .15 * u; g.stroke();
    }
    // chelicerae (fangs)
    for (const s of [-1, 1]) { E(s * .95, 26.4, .85, 1.25, s * .15); g.fillStyle = '#3d0613'; g.fill(); E(s * .8, 26, .25, .4); g.fillStyle = 'rgba(255,170,180,.5)'; g.fill(); }
    BODY = c;
  }

  /* ================= Verlet web engine (flat typed arrays, no per-frame allocation) ================= */
  const MAXN = MOB ? 5000 : 10000, MAXL = MAXN * 2;
  const X = new Float32Array(MAXN), Y = new Float32Array(MAXN), PX = new Float32Array(MAXN), PY = new Float32Array(MAXN);
  const IM = new Float32Array(MAXN), GR = new Float32Array(MAXN), AD = new Float32Array(MAXN), RX = new Float32Array(MAXN), RY = new Float32Array(MAXN);
  const LA = new Int32Array(MAXL), LB = new Int32Array(MAXL), LR = new Float32Array(MAXL), L0 = new Float32Array(MAXL);
  const LON = new Uint8Array(MAXL), LBR = new Float32Array(MAXL), LAL = new Float32Array(MAXL);
  let nN = 0, nL = 0;
  const GRAV = 1500, ITER = MOB ? 4 : 5, ADW = 320;    // gravity px/s², solver passes, adhesion stiffness (ω²)
  function nd(x, y, im, g, ad) { if (nN >= MAXN) return -1; const i = nN++; X[i] = PX[i] = RX[i] = x; Y[i] = PY[i] = RY[i] = y; IM[i] = im; GR[i] = g; AD[i] = ad; return i; }
  function ln(a, b, rest) {
    if (nL >= MAXL || a < 0 || b < 0) return -1;
    const l = nL++; LA[l] = a; LB[l] = b; LR[l] = L0[l] = rest; LON[l] = 1; LBR[l] = 0; LAL[l] = 0; return l;
  }
  const restOf = (a, b, s) => Math.hypot(RX[b] - RX[a], RY[b] - RY[a]) * s;
  let subH = 1 / 120;
  function simWeb(h) {
    subH = h;
    const damp = Math.exp(-1.7 * h), h2 = h * h, gh = GRAV * h2;
    for (let i = 0; i < nN; i++) {
      if (IM[i] === 0) continue;
      const vx = (X[i] - PX[i]) * damp, vy = (Y[i] - PY[i]) * damp, ad = AD[i] * h2;
      PX[i] = X[i]; PY[i] = Y[i];
      X[i] += vx + (RX[i] - X[i]) * ad;
      Y[i] += vy + (RY[i] - Y[i]) * ad + GR[i] * gh;
    }
    for (let it = 0; it < ITER; it++) {
      for (let l = 0; l < nL; l++) {
        if (!LON[l]) continue;
        const a = LA[l], b = LB[l], wa = IM[a], wb = IM[b], w = wa + wb;
        if (w === 0) continue;
        const dx = X[b] - X[a], dy = Y[b] - Y[a], d = Math.sqrt(dx * dx + dy * dy), r = LR[l];
        if (d <= r || d < 1e-4) continue;                     // silk only resists stretching
        if (LBR[l] > 0 && d > r * LBR[l]) { LON[l] = 0; fluff((X[a] + X[b]) * .5, (Y[a] + Y[b]) * .5, 2); continue; }
        const k = (d - r) / (d * w);
        X[a] += dx * k * wa; Y[a] += dy * k * wa; X[b] -= dx * k * wb; Y[b] -= dy * k * wb;
      }
    }
  }

  /* ================= web structures ================= */
  // items: { type:'splat'|'chain', tier 0 far (stuck to the page) .. 2 near (on the glass), alpha, q (alpha bucket), links, ... }
  const items = [];
  let shotsLive = 0;
  function rayExit(x, y, c, s) {
    let t = 1e9;
    if (c > 1e-6) t = Math.min(t, (W - x) / c); else if (c < -1e-6) t = Math.min(t, -x / c);
    if (s > 1e-6) t = Math.min(t, (H - y) / s); else if (s < -1e-6) t = Math.min(t, -y / s);
    return Math.max(0, t);
  }
  function makeSplat(cx, cy, R, tier, small = false) {
    const K = small ? irnd(7, 9) : MOB ? irnd(9, 11) : irnd(11, 14);
    const M = small ? irnd(3, 4) : MOB ? irnd(4, 5) : irnd(5, 7);
    if (nN + K * (M + 1) + 4 > MAXN || nL + K * M * 3 + 4 > MAXL) return null;
    const hub = nd(cx, cy, 0, 0, 0);
    const base = Math.random() * TAU, lens = new Float32Array(K), raw = new Float32Array(K), ang = new Float32Array(K);
    for (let k = 0; k < K; k++) raw[k] = R * rnd(.66, 1.14);
    for (let k = 0; k < K; k++) lens[k] = raw[k] * .56 + (raw[(k + K - 1) % K] + raw[(k + 1) % K]) * .22;
    for (let k = 0; k < K; k++) ang[k] = base + (k + rnd(-.3, .3)) * TAU / K;
    const ring = new Int32Array(K * M).fill(-1), spokes = [], tips = [], inner = [], links = [];
    for (let k = 0; k < K; k++) {
      const ca = Math.cos(ang[k]), sa = Math.sin(ang[k]);
      let L = lens[k], edge = false;
      const te = rayExit(cx, cy, ca, sa) - 1;
      if (te < L) { L = te; edge = true; }
      if (L < 10) continue;
      const sn = [hub], sl = [];
      let prev = hub;
      for (let j = 1; j <= M; j++) {
        let r = lens[k] * Math.pow(j / M, .93) * (j < M ? rnd(.93, 1.07) : 1);
        const tip = j === M || r >= L - 4;
        if (tip) r = L;
        const wob = tip ? 0 : rnd(-1, 1) * R * .02;
        const n = nd(cx + ca * r - sa * wob, cy + sa * r + ca * wob, tip ? 0 : 1, .4, tip ? 0 : ADW * rnd(.75, 1.25));
        const l = ln(prev, n, restOf(prev, n, .985)); sl.push(l); links.push(l);
        sn.push(n); prev = n;
        if (tip) { tips.push(n); break; }
        ring[k * M + j - 1] = n; inner.push(n);
      }
      spokes.push({ nodes: Int32Array.from(sn), links: Int32Array.from(sl), edge, ca, sa });
    }
    // capture threads: scalloped rings between neighbouring spokes, a few missing, a few skipping a ring
    const spir = [], sag = [];
    for (let j = 0; j < M - 1; j++) for (let k = 0; k < K; k++) {
      const a = ring[k * M + j];
      let b = ring[((k + 1) % K) * M + j];
      if (a < 0) continue;
      if (Math.random() < .07 && j < M - 2) b = ring[((k + 1) % K) * M + j + 1];
      if (b < 0 || Math.random() < .07) continue;
      const l = ln(a, b, restOf(a, b, .975)); if (l < 0) continue;
      spir.push(a, b, l); sag.push(rnd(.07, .17)); links.push(l);
    }
    const sp = { type: 'splat', tier, alpha: 1, q: 4, hub, cx, cy, R, spokes, tips: Int32Array.from(tips), inner: Int32Array.from(inner),
      spir: Int32Array.from(spir), sag: Float32Array.from(sag), links: Int32Array.from(links), open: 0, kick: false, born: T, torn: false, tearAt: 0, fade: 0 };
    // collapse to the hub: it opens over the next frames
    for (let i = 0; i < sp.inner.length; i++) { const n = sp.inner[i]; IM[n] = 0; X[n] = PX[n] = cx; Y[n] = PY[n] = cy; }
    for (let i = 0; i < sp.tips.length; i++) { const n = sp.tips[i]; X[n] = PX[n] = cx; Y[n] = PY[n] = cy; }
    items.push(sp);
    return sp;
  }
  // a strand between two points / nodes; a or b < 0 → a new pinned anchor ("glue") there
  function makeChain(x0, y0, x1, y1, a, b, slack, tier, opt = {}) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = clamp(Math.round(d / (MOB ? 34 : 30)), 6, MOB ? 26 : 34);
    if (nN + n + 2 > MAXN || nL + n + 2 > MAXL || d < 12) return null;
    const A = a >= 0 ? a : nd(x0, y0, 0, 0, 0), nodes = new Int32Array(n), links = new Int32Array(n - 1);
    nodes[0] = A;
    const sagD = Math.sqrt(Math.max(0, 3 / 8 * d * d * (slack - 1))) * (opt.preSag ?? 0);
    for (let i = 1; i < n - 1; i++) { const u = i / (n - 1); nodes[i] = nd(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sagD * 4 * u * (1 - u), 1, opt.g ?? 1, 0); }
    nodes[n - 1] = b >= 0 ? b : nd(x1, y1, 0, 0, 0);
    const rest = d * slack / (n - 1);
    for (let i = 0; i < n - 1; i++) links[i] = ln(nodes[i], nodes[i + 1], rest);
    const ch = { type: 'chain', role: opt.role || 'bridge', cls: opt.cls ?? 2, tier, alpha: 1, q: 4, nodes, links, grow: opt.grow ? 0 : 1, growRate: opt.grow ? 2800 / Math.max(60, d) : 0,
      glueA: a < 0, glueB: b < 0, seed: rnd(0, TAU), born: T, torn: false, tearAt: 0, fade: 0, shot: null };
    items.push(ch);
    return ch;
  }
  function splatTipToward(sp, dx, dy) {
    let best = -1, bd = -2; const l = Math.hypot(dx, dy) || 1;
    for (let i = 0; i < sp.tips.length; i++) {
      const n = sp.tips[i], vx = RX[n] - sp.cx, vy = RY[n] - sp.cy, vl = Math.hypot(vx, vy) || 1, d = (vx * dx + vy * dy) / (vl * l);
      if (d > bd) { bd = d; best = n; }
    }
    return best;
  }
  function bridge(A, B, slack, tier, grow = true) {
    if (!A || !B || A === B) return null;
    const ta = splatTipToward(A, B.cx - A.cx, B.cy - A.cy), tb = splatTipToward(B, A.cx - B.cx, A.cy - B.cy);
    if (ta < 0 || tb < 0) return null;
    return makeChain(RX[ta], RY[ta], RX[tb], RY[tb], ta, tb, slack, tier, { grow, role: 'bridge' });
  }

  /* ================= particles: silk droplets and torn fluff ================= */
  const PMAX = 800;
  const QX = new Float32Array(PMAX), QY = new Float32Array(PMAX), QVX = new Float32Array(PMAX), QVY = new Float32Array(PMAX);
  const QL = new Float32Array(PMAX), QM = new Float32Array(PMAX), QS = new Float32Array(PMAX), QR = new Float32Array(PMAX), QK = new Uint8Array(PMAX);
  let qN = 0;
  function part(x, y, vx, vy, life, kind, size) {
    if (qN >= PMAX) return; const i = qN++;
    QX[i] = x; QY[i] = y; QVX[i] = vx; QVY[i] = vy; QL[i] = QM[i] = life; QK[i] = kind; QS[i] = size; QR[i] = rnd(0, TAU);
  }
  function fluff(x, y, n) { for (let i = 0; i < n; i++) part(x, y, rnd(-60, 60), rnd(-90, 20), rnd(.6, 1.3), 1, rnd(5, 12) * LW); }
  const flares = [];       // impact light at a splat
  const tingles = [];      // spider-sense
  function tingle(x, y, r, dur = 1.15) { tingles.push({ x, y, r, t0: T, dur }); }

  /* ================= input state ================= */
  let inSrc = null, inX = 0, inY = 0, inVX = 0, inVY = 0, inPalm = 90, lastHandT = -99, lastPtrT = -99;
  const handOn = () => T - lastHandT < 1.5;

  /* ================= hint label (a small caption near the bite) ================= */
  const domL = host.dom('over');
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;left:0;top:0;padding:6px 10px 6px 12px;border-left:1px solid rgba(255,255,255,.55);font:500 11px/1.35 var(--mono,monospace);letter-spacing:.16em;text-transform:uppercase;color:#f3f6fa;text-shadow:0 0 14px rgba(150,190,255,.6),0 1px 10px rgba(0,0,0,.95);background:linear-gradient(90deg,rgba(6,9,14,.55),rgba(6,9,14,0));opacity:0;transform:translate3d(0,0,0);transition:opacity .5s;white-space:nowrap;pointer-events:none';
  domL.append(tag);
  let tagT = -1;
  const baseHint = () => (handOn() ? 'Wave your hand' : TOUCH ? 'Tap Web, or tap to shoot' : 'Press Web, or click to shoot');
  const tearHint = () => (handOn() ? 'Throw or swipe to tear it off' : TOUCH ? 'Flick to tear it off, or tap to shoot' : 'Fling to tear it off, or click to shoot');
  function showTag(x, y, text) {
    tag.innerHTML = '<b style="font-weight:500;color:#ff6f86">Spider-sense</b>&ensp;·&ensp;' + text;
    const w = tag.offsetWidth || 260;
    const lx = clamp(x + 26, 12, W - w - 12), ly = clamp(y - 64, 70, H - 60);
    tag.style.transform = `translate3d(${lx.toFixed(0)}px,${ly.toFixed(0)}px,0)`; tag.style.opacity = '1'; tagT = T + 2.8;
  }

  /* ================= the spider on its dragline ================= */
  const SN = 22;
  const SX = new Float32Array(SN), SY = new Float32Array(SN), SPX = new Float32Array(SN), SPY = new Float32Array(SN), SW = new Float32Array(SN).fill(1);
  SW[SN - 1] = .05;
  const idleX = () => (MOB ? W * .8 : W * .79), idleY = () => (MOB ? H * .2 : H * .3);
  let sNear = 1e9, sAx = idleX(), sAy = -16, sAxV = 0, sL = 0, sLV = 0, sAng = Math.PI / 2, sSpd = 0, sGrab = 0, sLunge = 0, biteT = -99, retreatT = -99, spiderOn = 1;
  for (let i = 0; i < SN; i++) { SX[i] = SPX[i] = sAx; SY[i] = SPY[i] = sAy; }
  function spiderStep(dt) {
    // where it wants its head to be
    let tx = idleX() + Math.sin(T * .37) * 14, ty = idleY() + Math.sin(T * .53) * 10, hasT = false;
    if (inSrc) { tx = inX; ty = inSrc === 'hand' ? inY - inPalm * .32 : inY - 18 * U; hasT = true; }
    const busy = shotsLive > 0 || T < retreatT;
    if (busy || released) { ty = Math.min(ty, H * .1); }
    if (released) ty = -60;
    const headOff = 28 * U;
    // anchor x: springy lag; dragline length: spooled at a capped speed
    const k = 5.5, c = 2 * Math.sqrt(k);
    sAxV += (k * (tx - sAx) - c * sAxV) * dt; sAx += sAxV * dt;
    const wantL = Math.max(10, ty - sAy - headOff) + sLunge;
    const k2 = 7, c2 = 2 * Math.sqrt(k2);
    sLV += (k2 * (wantL - sL) - c2 * sLV) * dt; sLV = clamp(sLV, released ? -2400 : -900, 520); sL = Math.max(4, sL + sLV * dt);
    // rope
    const steps = 3, h = dt / steps, h2 = h * h, damp = Math.exp(-(.9 + 3.2 * clamp(1 - sNear / (150 * U), 0, 1)) * h), rest = sL / (SN - 1);   // brakes as it nears the hand
    for (let s = 0; s < steps; s++) {
      for (let i = 1; i < SN; i++) {
        const vx = (SX[i] - SPX[i]) * damp, vy = (SY[i] - SPY[i]) * damp;
        SPX[i] = SX[i]; SPY[i] = SY[i]; SX[i] += vx; SY[i] += vy + GRAV * h2;
      }
      SX[0] = SPX[0] = sAx; SY[0] = SPY[0] = sAy;
      for (let it = 0; it < 14; it++) for (let i = 0; i < SN - 1; i++) {
        const dx = SX[i + 1] - SX[i], dy = SY[i + 1] - SY[i], d = Math.sqrt(dx * dx + dy * dy);
        if (d <= rest || d < 1e-4) continue;
        const wa = i === 0 ? 0 : SW[i], wb = SW[i + 1], w = wa + wb, kk = (d - rest) / (d * w);
        SX[i] += dx * kk * wa; SY[i] += dy * kk * wa; SX[i + 1] -= dx * kk * wb; SY[i + 1] -= dy * kk * wb;
      }
    }
    const e = SN - 1, vx = (SX[e] - SPX[e]) / h, vy = (SY[e] - SPY[e]) / h;
    sSpd += (Math.hypot(vx, vy) - sSpd) * Math.min(1, dt * 6);
    const ax = SX[e] - SX[e - 3], ay = SY[e] - SY[e - 3];
    if (ax * ax + ay * ay > 1) { let da = Math.atan2(ay, ax) - sAng; da = Math.atan2(Math.sin(da), Math.cos(da)); sAng += da * Math.min(1, dt * 10); }
    sLunge *= Math.exp(-dt * 7);
    // the bite
    const hx = SX[e] + Math.cos(sAng) * headOff, hy = SY[e] + Math.sin(sAng) * headOff;
    const near = hasT ? Math.hypot(hx - tx, hy - ty) : 1e9;
    sNear = near;
    sGrab += ((near < 60 * U ? 1 - near / (60 * U) : 0) - sGrab) * Math.min(1, dt * 5);
    if (hasT && !busy && !released && !hasWeb() && near < 22 * U && sSpd < 420 && T - biteT > 7) bite(inSrc === 'hand' ? inX : hx, inSrc === 'hand' ? inY : hy);
  }
  function bite(x, y) {
    biteT = T; sLunge = 9 * U; retreatT = T + 1.1;
    const r = inSrc === 'hand' ? clamp(inPalm * .9, 46, 140) : 40 * LW;
    tingle(x, y, r);
    host.sfx('spider-sense', { vol: .85, pan: clamp(x / W * 2 - 1, -1, 1) * .5 });
    const hint = baseHint();
    host.hint(hint);
    showTag(x + r * .6, y - r * .2, hint);
  }

  /* ================= burst: webs everywhere ================= */
  let lastBurst = -99, burstCount = 0;
  function vis(el) {
    let o = 1;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      o *= +cs.opacity; if (o < .25) return false;
    }
    return true;
  }
  function pickSites(ox, oy, N) {
    const C = [];
    const ins = () => RB * rnd(.08, .26);
    C.push({ x: ins(), y: ins(), k: 0 }, { x: W - ins(), y: ins(), k: 0 }, { x: ins(), y: H - ins(), k: 0 }, { x: W - ins(), y: H - ins(), k: 0 });
    for (const u of [.28, .5, .72]) { C.push({ x: W * u + rnd(-30, 30), y: RB * rnd(.04, .18), k: 1 }); C.push({ x: W * u + rnd(-30, 30), y: H - RB * rnd(.04, .18), k: 1 }); }
    for (const v of [.36, .64]) { C.push({ x: RB * rnd(.04, .18), y: H * v, k: 1 }); C.push({ x: W - RB * rnd(.04, .18), y: H * v, k: 1 }); }
    try {
      for (const el of host.textBlocks()) {
        if (el.closest?.('.em-pill') || !vis(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.bottom < 8 || r.top > H - 8 || r.right < 8 || r.left > W - 8) continue;
        const rect = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        C.push({ x: r.left, y: r.top, k: 2, rect }, { x: r.right, y: r.top, k: 2, rect }, { x: r.left, y: r.bottom, k: 2, rect }, { x: r.right, y: r.bottom, k: 2, rect });
      }
      for (const s of host.stations()) if (s.x > 0 && s.x < W && s.y > 0 && s.y < H) C.push({ x: s.x, y: s.y, k: 3, st: s });
    } catch {}
    const occ = [];
    for (const it of items) if (it.type === 'splat' && !it.torn) occ.push(it);
    const out = []; let ui = 0;
    const uiQuota = Math.min(MOB ? 1 : 2, C.filter((c) => c.k >= 2).length);
    for (let n = 0; n < N; n++) {
      const needUI = ui < uiQuota && N - n <= uiQuota - ui;
      let best = null, bs = -1;
      for (const c of C) {
        if (c.used || (needUI && c.k < 2)) continue;
        let md = DIAG;
        for (const o of occ) md = Math.min(md, Math.hypot(c.x - o.cx, c.y - o.cy) * 1.15);
        for (const o of out) md = Math.min(md, Math.hypot(c.x - o.x, c.y - o.y));
        let s = md * rnd(.78, 1.25) * (c.k === 3 ? .75 : c.k === 2 ? 1.1 : 1);
        if (Math.hypot(c.x - ox, c.y - oy) < DIAG * .12) s *= .35;
        if (s > bs) { bs = s; best = c; }
      }
      if (!best) break;
      best.used = true; out.push(best); if (best.k >= 2) ui++;
      for (const c of C) if (!c.used && Math.hypot(c.x - best.x, c.y - best.y) < RB * .7) c.used = true;
    }
    return out;
  }
  function splatFX(x, y, R, big) {
    flares.push({ x, y, r: R, t0: T });
    for (let i = 0, n = big ? 16 : 9; i < n; i++) {
      const a = rnd(0, TAU), v = rnd(250, 900) * (big ? 1 : .7);
      part(x, y, Math.cos(a) * v, Math.sin(a) * v - 120, rnd(.25, .55), 0, rnd(.8, 1.6) * LW);
    }
    host.sfx('web-splat', { vol: big ? .75 : .55, rate: rnd(.9, 1.12), pan: clamp(x / W * 2 - 1, -1, 1) * .7 });
  }
  // one strand flies from (ox,oy) to (tx,ty); onLand(chain) when it arrives
  function fireShot(ox, oy, tx, ty, o) {
    const d = Math.hypot(tx - ox, ty - oy), n = clamp(Math.round(d / 40), 8, 28);
    if (nN + n + 4 > MAXN || nL + n + 4 > MAXL) return null;
    const nodes = new Int32Array(n), links = new Int32Array(n - 1);
    for (let i = 0; i < n; i++) nodes[i] = nd(ox, oy, 0, .55, 0);
    const rest = d * 1.015 / (n - 1);
    for (let i = 0; i < n - 1; i++) links[i] = ln(nodes[i], nodes[i + 1], rest);
    const px = -(ty - oy) / (d || 1), py = (tx - ox) / (d || 1), bend = d * rnd(-.07, .07);
    const ch = { type: 'chain', role: 'shot', cls: 2, tier: 1, alpha: 1, q: 4, nodes, links, grow: 1, growRate: 0, glueA: false, glueB: false, seed: rnd(0, TAU), born: T, torn: false, tearAt: 0, fade: 0,
      shot: { ox, oy, tx, ty, cx: (ox + tx) / 2 + px * bend, cy: (oy + ty) / 2 + py * bend, px, py, d, t: 0, T: clamp(d / 5200, .075, .21), phase: 'fly', follow: !!o.follow, hold: o.hold ?? .3, land: o.land, rt: 0 } };
    items.push(ch); shotsLive++;
    host.sfx('thwip', { vol: o.vol ?? .6, rate: rnd(.92, 1.12), pan: clamp(tx / W * 2 - 1, -1, 1) * .6 });
    return ch;
  }
  function stepShot(ch, dt) {
    const s = ch.shot, n = ch.nodes.length;
    if (s.follow && inSrc === 'hand') { s.ox = inX; s.oy = inY; }
    if (s.phase === 'fly') {
      s.t += dt;
      const f = 1 - Math.pow(1 - clamp(s.t / s.T, 0, 1), 1.5);
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1)) * f, iu = 1 - u;
        let x = iu * iu * s.ox + 2 * u * iu * s.cx + u * u * s.tx, y = iu * iu * s.oy + 2 * u * iu * s.cy + u * u * s.ty;
        const w = Math.sin(u * 22 + ch.seed - s.t * 55) * s.d * .018 * (1 - f * .7) * Math.sin(Math.PI * (i / (n - 1)));
        x += s.px * w; y += s.py * w;
        const k = ch.nodes[i]; X[k] = PX[k] = x; Y[k] = PY[k] = y;
      }
      if (s.t >= s.T) {
        s.phase = 'hold'; shotsLive--;
        for (let i = 1; i < n - 1; i++) { const k = ch.nodes[i]; IM[k] = 1; PX[k] = X[k] - s.px * .4; PY[k] = Y[k] - s.py * .4; }
        if (!ch.torn && s.land) s.land(ch);
      }
    } else if (s.phase === 'hold') {
      if (s.follow && inSrc === 'hand' && !ch.torn) { const k = ch.nodes[0]; X[k] = s.ox; Y[k] = s.oy; }
      s.hold -= dt;
      if (s.hold <= 0) { s.phase = 'recoil'; IM[ch.nodes[0]] = 1; GR[ch.nodes[0]] = .8; }
    } else if (s.phase === 'recoil') {
      s.rt += dt; const e = eOut(s.rt / .42);
      for (let i = 0; i < ch.links.length; i++) LR[ch.links[i]] = L0[ch.links[i]] * (1 - .66 * e);
      if (s.rt >= .42) { s.phase = 'done'; ch.role = 'tail'; ch.cls = 1; }
    }
  }
  function attachHead(ch, sp) {      // the strand's head becomes the splat's hub
    const n = ch.nodes.length, old = ch.nodes[n - 1];
    LB[ch.links[n - 2]] = sp.hub; ch.nodes[n - 1] = sp.hub; IM[old] = 0; X[old] = -9999; Y[old] = -9999;
  }

  function burst(ox, oy, fromHand) {
    if (T - lastBurst < 1.25 || shotsLive > 0) return;
    lastBurst = T; burstCount++;
    // too much web already? the old layer falls while the new one bursts
    let live = 0; for (const it of items) if (it.type === 'splat' && !it.torn) live++;
    const N = MOB ? 5 : 7;
    if (live + N > (MOB ? 9 : 13)) tearAll(0, 1, 900, ox, oy, true);
    host.unveil(1, 700);
    if (fromHand) tingle(ox, oy, clamp(inPalm * .85, 46, 130), .8);
    host.sfx('spider-sense', { vol: .45, rate: 1.08 });
    const sites = pickSites(ox, oy, N), landed = [];
    let first = true;
    sites.forEach((site, i) => {
      later(.17 + i * .072, () => {
        if (released) return;
        if (i === 0) host.heroPulse();
        const R = RB * (site.k === 0 ? rnd(1.05, 1.4) : site.k === 1 ? rnd(.8, 1.08) : site.k === 2 ? rnd(.62, .88) : rnd(.45, .6));
        const tier = site.k === 0 ? 2 : site.k === 1 ? (Math.random() < .5 ? 2 : 1) : 0;
        const sx = fromHand ? (inSrc === 'hand' ? inX : ox) : ox + rnd(-40, 40), sy = fromHand ? (inSrc === 'hand' ? inY : oy) : oy;
        fireShot(sx, sy, site.x, site.y, { follow: fromHand, hold: .25 + (sites.length - i) * .072, vol: .62, land: (ch) => {
          const sp = makeSplat(site.x, site.y, R, tier);
          if (!sp) return;
          sp.site = site; attachHead(ch, sp);
          splatFX(site.x, site.y, R, true);
          if (first) { first = false; host.flash('#e6eeff', .1, 240); host.shake(6, 340); }
          // bridge to the nearest webs already stuck (this burst first, then older ones)
          let best = null, bd = 1e9, best2 = null, bd2 = 1e9;
          const pool = landed.length ? landed : items.filter((it) => it.type === 'splat' && !it.torn && it !== sp);
          for (const o of pool) { const d = Math.hypot(o.cx - sp.cx, o.cy - sp.cy); if (d < bd) { best2 = best; bd2 = bd; best = o; bd = d; } else if (d < bd2) { best2 = o; bd2 = d; } }
          if (best && bd < DIAG * .75) bridge(sp, best, rnd(1.03, 1.09), Math.round((sp.tier + best.tier) / 2));
          if (best2 && bd2 < DIAG * .5 && Math.random() < .55) bridge(sp, best2, rnd(1.04, 1.1), 1);
          landed.push(sp);
        } });
      });
    });
    // after the volley: long sagging strands across the screen, guy lines to the edges, glue to UI boxes and stations
    later(.17 + sites.length * .072 + .22, () => {
      if (released) return;
      const L = landed.filter((s) => !s.torn);
      const pairs = [];
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const d = Math.hypot(L[i].cx - L[j].cx, L[i].cy - L[j].cy); if (d > DIAG * .3 && d < DIAG * .85) pairs.push([L[i], L[j], d * rnd(.7, 1.3)]); }
      pairs.sort((a, b) => b[2] - a[2]);
      const nLong = MOB ? 2 : 3;
      for (let i = 0; i < Math.min(nLong, pairs.length); i++) { const [a, b] = pairs[i * 2 < pairs.length ? i * 2 : i]; later(i * .05, () => { if (!a.torn && !b.torn) bridge(a, b, rnd(1.06, 1.13), 2); }); }
      let gi = 0;
      for (const sp of L) {
        const site = sp.site;
        if (site?.rect) {        // run along the box's edge to its next corner: the web is stuck to the box
          const r = site.rect, cx = Math.abs(site.x - r.l) < 2 ? r.r : r.l, cy = site.y;
          const ta = splatTipToward(sp, cx - sp.cx, cy - sp.cy);
          if (ta >= 0 && Math.abs(cx - sp.cx) > RB * .6) later(.04 * gi++, () => { if (!sp.torn) makeChain(RX[ta], RY[ta], cx, cy, ta, -1, 1.015, 0, { grow: true, role: 'anchor' }); });
          const oy = Math.abs(site.y - r.t) < 2 ? r.b : r.t;
          const tb = splatTipToward(sp, 0, oy - sp.cy);
          if (tb >= 0 && Math.abs(oy - sp.cy) > 24) later(.04 * gi++, () => { if (!sp.torn) makeChain(RX[tb], RY[tb], site.x + rnd(-6, 6), oy, tb, -1, 1.01, 0, { grow: true, role: 'anchor' }); });
        } else if (sp.cy > H * .22 && sp.cy < H * .8 && Math.random() < .7) {   // guy line up to the top edge
          const gx = clamp(sp.cx + rnd(-.5, .5) * RB * 2, 6, W - 6), ta = splatTipToward(sp, gx - sp.cx, -sp.cy);
          if (ta >= 0) later(.04 * gi++, () => { if (!sp.torn) makeChain(RX[ta], RY[ta], gx, 0, ta, -1, 1.02, 1, { grow: true, role: 'anchor' }); });
        }
      }
      // the lowest webs grab a timeline station on the rail
      try {
        const st = host.stations().filter((s) => s.x > 0 && s.x < W && s.y > 0 && s.y < H);
        const low = L.slice().sort((a, b) => b.cy - a.cy).slice(0, MOB ? 1 : 2);
        for (const sp of low) {
          let bs = null, bd = 1e9;
          for (const s of st) { const d = Math.hypot(s.x - sp.cx, s.y - sp.cy); if (d < bd && d > RB * .5) { bd = d; bs = s; } }
          if (bs && bd < DIAG * .45) { const ta = splatTipToward(sp, bs.x - sp.cx, bs.y - sp.cy); if (ta >= 0) later(.04 * gi++, () => { if (!sp.torn) makeChain(RX[ta], RY[ta], bs.x, bs.y - bs.r * .4, ta, -1, 1.04, 0, { grow: true, role: 'anchor' }); }); }
        }
      } catch {}
      host.hint(tearHint());
    });
  }

  // a click / tap: one strand from below the screen, a small splat at the point
  function shootAt(x, y) {
    const ox = clamp(x + (W / 2 - x) * .3 + rnd(-30, 30), 10, W - 10), oy = H + 14;
    const R = RB * rnd(.38, .52), tier = Math.random() < .5 ? 2 : 1;
    host.unveil(1, 700);
    fireShot(ox, oy, x, y, { hold: .3, vol: .7, land: (ch) => {
      let live = 0, oldest = null;
      for (const it of items) if (it.type === 'splat' && !it.torn) { live++; if (!oldest) oldest = it; }
      if (live >= (MOB ? 10 : 16) && oldest) tearItem(oldest, 0, 1, 500);
      const sp = makeSplat(x, y, R, tier, true);
      if (!sp) return;
      attachHead(ch, sp); splatFX(x, y, R, false);
      let best = null, bd = 1e9;
      for (const o of items) if (o.type === 'splat' && !o.torn && o !== sp) { const d = Math.hypot(o.cx - x, o.cy - y); if (d < bd) { bd = d; best = o; } }
      if (best && bd < DIAG * .38) bridge(sp, best, rnd(1.03, 1.08), 1);
      host.hint(tearHint());
    } });
  }
  // the web-shooter sign from the hand: one strand along the pointing direction
  function thwipShot(x, y, dx, dy) {
    const l = Math.hypot(dx, dy); if (!l) return false;
    dx /= l; dy /= l;
    const t = Math.min(rayExit(x, y, dx, dy) - RB * .25, DIAG * rnd(.35, .55));
    if (t < 60) return false;
    const tx = x + dx * t, ty = y + dy * t, R = RB * rnd(.5, .7);
    host.unveil(1, 700);
    fireShot(x, y, tx, ty, { follow: true, hold: .35, vol: .7, land: (ch) => {
      const sp = makeSplat(tx, ty, R, 1, true); if (!sp) return;
      attachHead(ch, sp); splatFX(tx, ty, R, false); host.hint(tearHint());
    } });
    return true;
  }

  /* ================= tearing it off ================= */
  function tearItem(it, dx, dy, sp, delay = 0) {
    if (it.torn) return;
    it.torn = true; it.tearAt = T + delay; it.tdx = dx; it.tdy = dy; it.tsp = sp; it.tdone = false;
  }
  function applyTear(it) {
    it.tdone = true;
    const dx = it.tdx, dy = it.tdy, k = clamp(it.tsp, 500, 2600), h = subH;
    const kick = (n, s) => {
      if (n < 0) return;
      if (IM[n] === 0) { IM[n] = 1; PX[n] = X[n]; PY[n] = Y[n]; }
      GR[n] = 1; AD[n] = 0;
      const v = k * s * rnd(.55, 1.15);
      PX[n] -= (dx * v + rnd(-180, 180)) * h; PY[n] -= (dy * v + rnd(-240, 60)) * h;
    };
    for (let i = 0; i < it.links.length; i++) { const l = it.links[i]; LBR[l] = 1.45; }
    if (it.type === 'splat') {
      kick(it.hub, .5);
      for (let i = 0; i < it.inner.length; i++) kick(it.inner[i], .55);
      for (let i = 0; i < it.tips.length; i++) kick(it.tips[i], .7);
      for (let i = 0; i < it.spir.length; i += 3) if (Math.random() < .28) { LON[it.spir[i + 2]] = 0; fluff(X[it.spir[i]], Y[it.spir[i]], 1); }
      for (let s = 0; s < it.spokes.length; s++) if (Math.random() < .3) { const sl = it.spokes[s].links; LON[sl[irnd(0, sl.length - 1)]] = 0; }
    } else {
      for (let i = 0; i < it.nodes.length; i++) kick(it.nodes[i], .6);
      if (it.links.length > 3 && Math.random() < .75) { const l = it.links[irnd(1, it.links.length - 2)]; LON[l] = 0; fluff(X[LA[l]], Y[LA[l]], 3); }
      if (it.shot && it.shot.phase === 'fly') { it.shot.phase = 'done'; shotsLive--; for (let i = 0; i < it.nodes.length; i++) { const n = it.nodes[i]; IM[n] = 1; GR[n] = 1; } }
    }
  }
  function tearAll(dx, dy, sp, ox, oy, quiet = false) {
    let any = false, mn = 1e9, mx = -1e9;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    for (const it of items) if (!it.torn) { const c = center(it), p = c[0] * dx + c[1] * dy; mn = Math.min(mn, p); mx = Math.max(mx, p); any = true; }
    if (!any) return false;
    for (const it of items) if (!it.torn) { const c = center(it); tearItem(it, dx, dy, sp, ((c[0] * dx + c[1] * dy) - mn) / Math.max(1, mx - mn) * .3); }
    if (!quiet) {
      host.sfx('web-tear', { vol: 1, pan: clamp(ox / W * 2 - 1, -1, 1) * .4 });
      later(.16, () => host.sfx('web-tear', { vol: .45, rate: 1.25, pan: clamp(dx, -1, 1) * .6 }));
      host.shake(5, 360);
    }
    return true;
  }
  const C2 = [0, 0];
  function center(it) {
    if (it.type === 'splat') { C2[0] = it.cx; C2[1] = it.cy; } else { const n = it.nodes[it.nodes.length >> 1]; C2[0] = X[n]; C2[1] = Y[n]; }
    return C2;
  }
  const hasWeb = () => { for (const it of items) if (!it.torn) return true; return false; };

  /* ================= per-frame web update ================= */
  function stepWebs(dt) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.type === 'splat' && it.open < 1) {
        it.open = Math.min(1, it.open + dt / .14);
        const e = eOut(it.open), eb = eBack(it.open), cx = it.cx, cy = it.cy;
        for (let j = 0; j < it.inner.length; j++) { const n = it.inner[j]; X[n] = PX[n] = cx + (RX[n] - cx) * e; Y[n] = PY[n] = cy + (RY[n] - cy) * e; }
        for (let j = 0; j < it.tips.length; j++) { const n = it.tips[j]; X[n] = PX[n] = cx + (RX[n] - cx) * eb; Y[n] = PY[n] = cy + (RY[n] - cy) * eb; }
        if (it.open >= 1 && !it.torn) {        // let go: it overshoots and wobbles on its springs
          for (let j = 0; j < it.inner.length; j++) { const n = it.inner[j], kk = .028 * rnd(.5, 1.5); IM[n] = 1; PX[n] = X[n] - (RX[n] - cx) * kk; PY[n] = Y[n] - (RY[n] - cy) * kk; }
        }
      }
      if (it.shot && it.shot.phase !== 'done') stepShot(it, dt);
      if (it.grow < 1) it.grow = Math.min(1, it.grow + it.growRate * dt);
      if (it.torn) {
        if (!it.tdone && T >= it.tearAt) {
          if (it.type === 'splat' && it.open < 1) { it.open = 1; for (let j = 0; j < it.inner.length; j++) IM[it.inner[j]] = 1; }
          applyTear(it);
        }
        if (it.tdone) {
          it.fade += dt;
          it.alpha = clamp(1 - (it.fade - .35) / .9, 0, 1);
          let n = it.type === 'splat' ? it.hub : it.nodes[it.nodes.length >> 1];
          if (Y[n] > H + 300) it.alpha = Math.min(it.alpha, .3);
        }
      }
      const q = it.alpha >= .995 ? 4 : Math.ceil(it.alpha * 4 - .001);
      it.q = q;
      const la = it.grow < 1 ? 0 : it.alpha;
      for (let j = 0; j < it.links.length; j++) LAL[it.links[j]] = la;
    }
    for (let i = items.length - 1; i >= 0; i--) if (items[i].alpha <= 0) items.splice(i, 1);
    if (!items.length && nN) {                  // all gone: recycle the arrays, give the page back
      nN = 0; nL = 0; shotsLive = 0;
      if (!released) { host.unveil(0, 900); host.hint(baseHint()); }
    }
  }
  // the hand (or pointer) brushing through the silk jiggles it
  function brush(dt) {
    if (!inSrc || !nN) return;
    const sp = Math.hypot(inVX, inVY); if (sp < 40) return;
    const r = inSrc === 'hand' ? clamp(inPalm * 1.1, 50, 160) : 60, r2 = r * r, k = Math.min(.6, dt * 14);
    const mx = inVX * dt * .55, my = inVY * dt * .55;
    for (let i = 0; i < nN; i++) {
      if (IM[i] === 0) continue;
      const dx = X[i] - inX, dy = Y[i] - inY, d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const f = (1 - Math.sqrt(d2) / r) * k * 1.7;
      X[i] += mx * f; Y[i] += my * f;
    }
  }
  function stepParts(dt) {
    for (let i = 0; i < qN; i++) {
      QL[i] -= dt;
      if (QL[i] <= 0) { const j = --qN; QX[i] = QX[j]; QY[i] = QY[j]; QVX[i] = QVX[j]; QVY[i] = QVY[j]; QL[i] = QL[j]; QM[i] = QM[j]; QK[i] = QK[j]; QS[i] = QS[j]; QR[i] = QR[j]; i--; continue; }
      if (QK[i] === 0) { QVY[i] += 1300 * dt; QVX[i] *= Math.exp(-2 * dt); QVY[i] *= Math.exp(-1 * dt); }
      else { QVY[i] += 160 * dt; QVX[i] *= Math.exp(-2.4 * dt); QVY[i] *= Math.exp(-2.4 * dt); QR[i] += dt * 2.2; }
      QX[i] += QVX[i] * dt; QY[i] += QVY[i] * dt;
    }
  }

  /* ================= drawing ================= */
  const SILK = 'rgb(226,233,242)', CORE = '#ffffff', HALO = 'rgb(176,198,236)';
  const CLSW = [.6, 1, 1.5];                         // capture threads, spokes, strands
  // per tier: the stroke passes [width, alpha, colour, additive]. Near strands (on the glass) are thicker and softer.
  const PASSES = [
    [[1, .72, SILK, 0, 1], [.4, .55, CORE, 0, 0]],
    [[3.2, .065, HALO, 1, 0], [1.3, .64, SILK, 0, 0], [.5, .72, CORE, 0, 0]],
    [[6.5, .05, HALO, 1, 0], [2.3, .36, SILK, 0, 0], [.95, .44, CORE, 0, 0]],
  ];
  function pathChainLike(nodes, links, grow, fib, amp, seed) {
    const n = nodes.length; if (n < 2) return false;
    let last = n - 1, frac = 1;
    if (grow < 1) { const g = grow * (n - 1); last = Math.min(n - 1, Math.floor(g) + 1); frac = g - Math.floor(g); if (g <= 0) return false; }
    let run = 0, cx = 0, cy = 0, any = false;
    for (let i = 0; i <= last; i++) {
      const a = nodes[i];
      let x = X[a], y = Y[a];
      if (i === last && grow < 1 && i > 0) { const p = nodes[i - 1]; x = X[p] + (x - X[p]) * frac; y = Y[p] + (y - Y[p]) * frac; }
      if (fib && i > 0 && i < n - 1) {
        const p = nodes[i - 1], q = nodes[i + 1], tx = X[q] - X[p], ty = Y[q] - Y[p], tl = Math.hypot(tx, ty) || 1, o = Math.sin(i * 1.9 + seed) * amp;
        x += -ty / tl * o; y += tx / tl * o;
      }
      if (run === 0) { ctx.moveTo(x, y); run = 1; }
      else if (run === 1) { run = 2; }
      else ctx.quadraticCurveTo(cx, cy, (cx + x) * .5, (cy + y) * .5);
      cx = x; cy = y;
      const broken = i < last && !LON[links[i]];
      if (i === last || broken) { if (run >= 2) ctx.lineTo(cx, cy); run = 0; any = true; }
    }
    return any;
  }
  function addItem(it, cls, fib) {
    let any = false;
    if (it.type === 'splat') {
      if (cls === 1) for (let s = 0; s < it.spokes.length; s++) { const k = it.spokes[s]; any = pathChainLike(k.nodes, k.links, 1, fib, .7 * LW, s * 2.3) || any; }
      else if (cls === 0 && !fib) {
        const hx = X[it.hub], hy = Y[it.hub], sp = it.spir;
        for (let i = 0; i < sp.length; i += 3) {
          if (!LON[sp[i + 2]]) continue;
          const a = sp[i], b = sp[i + 1], ax = X[a], ay = Y[a], bx = X[b], by = Y[b];
          const mx = (ax + bx) * .5, my = (ay + by) * .5, vx = hx - mx, vy = hy - my, vl = Math.hypot(vx, vy) || 1, c = Math.hypot(bx - ax, by - ay) * it.sag[i / 3] * 2;
          ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx + vx / vl * c, my + vy / vl * c, bx, by); any = true;
        }
      }
    } else if (it.cls === cls) any = pathChainLike(it.nodes, it.links, it.grow, fib, (cls === 2 ? 1.1 : .7) * LW, it.seed);
    return any;
  }
  function drawWebs() {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let tier = 0; tier < 3; tier++) for (let cls = 0; cls < 3; cls++) for (let q = 4; q >= 1; q--) {
      ctx.beginPath(); let any = false;
      for (let i = 0; i < items.length; i++) { const it = items[i]; if (it.tier === tier && it.q === q) any = addItem(it, cls, false) || any; }
      if (!any) continue;
      const P = PASSES[tier], am = q / 4 * master, wm = CLSW[cls] * LW;
      for (let p = 0; p < P.length; p++) {
        const pp = P[p], w = pp[0], a = pp[1], col = pp[2], add = pp[3], shadow = pp[4];
        if (add && lowQ) continue;
        ctx.globalCompositeOperation = add ? 'lighter' : 'source-over';
        ctx.globalAlpha = a * am * (cls === 0 && tier === 2 ? .85 : 1); ctx.strokeStyle = col; ctx.lineWidth = Math.max(.35, w * wm);
        if (shadow) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowOffsetX = 1 * dpr; ctx.shadowOffsetY = 1.8 * dpr; ctx.shadowBlur = 0; }
        ctx.stroke();
        if (shadow) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
      }
      // a second, finer fibre twisting around the strand: biological silk is a bundle, not a wire
      if (cls > 0 && tier > 0 && !lowQ) {
        ctx.beginPath(); let f = false;
        for (let i = 0; i < items.length; i++) { const it = items[i]; if (it.tier === tier && it.q === q) f = addItem(it, cls, true) || f; }
        if (f) { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = (tier === 2 ? .3 : .42) * am; ctx.strokeStyle = SILK; ctx.lineWidth = .5 * LW * (tier === 2 ? 1.3 : 1); ctx.stroke(); }
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  // specular glints: segments lying across the light catch it (concentric sheen around the light, like a real web)
  let lightX = 0, lightY = 0;
  const SPK = new Float32Array(3 * 64);
  function drawGlints() {
    if (!nL) return;
    const lr2 = (DIAG * .42) * (DIAG * .42);
    let ns = 0;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    ctx.beginPath(); let any = false;
    for (let l = 0; l < nL; l++) {
      const al = LAL[l]; if (!LON[l] || al < .05) continue;
      const a = LA[l], b = LB[l], dx = X[b] - X[a], dy = Y[b] - Y[a], len = Math.sqrt(dx * dx + dy * dy); if (len < 3) continue;
      const mx = X[a] + dx * .5, my = Y[a] + dy * .5, vx = lightX - mx, vy = lightY - my, d2 = vx * vx + vy * vy;
      let s = Math.abs(dx * vy - dy * vx) / (len * Math.sqrt(d2) + 1e-3);
      s *= s; s *= s; s *= s; s *= s;                     // ^16: a tight highlight
      const spec = s * lr2 / (lr2 + d2) * (.62 + .38 * Math.sin(T * 1.6 + mx * .011 - my * .007)) * al;
      if (spec < .2) continue;
      ctx.moveTo(mx - dx * .32, my - dy * .32); ctx.lineTo(mx + dx * .32, my + dy * .32); any = true;
      if (spec > .5 && ns < 64 && ((l * 7919) % 5) === 0) { SPK[ns * 3] = mx; SPK[ns * 3 + 1] = my; SPK[ns * 3 + 2] = spec; ns++; }
    }
    if (any) {
      if (!lowQ) { ctx.strokeStyle = HALO; ctx.globalAlpha = .1 * master; ctx.lineWidth = 5 * LW; ctx.stroke(); }
      ctx.strokeStyle = CORE; ctx.globalAlpha = .55 * master; ctx.lineWidth = 1.3 * LW; ctx.stroke();
    }
    for (let i = 0; i < ns; i++) {
      const s = (10 + 14 * SPK[i * 3 + 2]) * LW;
      ctx.globalAlpha = Math.min(1, SPK[i * 3 + 2]) * .8 * master; ctx.drawImage(SPARK, SPK[i * 3] - s, SPK[i * 3 + 1] - s, s * 2, s * 2);
    }
  }
  function drawBlobs() {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < items.length; i++) {
      const it = items[i], am = it.alpha * master; if (am < .02) continue;
      if (it.type === 'splat') {
        const hx = X[it.hub], hy = Y[it.hub], o = Math.min(1, it.open * 1.4);
        let s = it.R * (it.tier === 2 ? .3 : .22) * o;
        ctx.globalAlpha = .32 * am; ctx.drawImage(GLOW, hx - s, hy - s, s * 2, s * 2);
        s = 6 * LW * (it.tier === 2 ? 1.4 : 1);
        ctx.globalAlpha = .9 * am; ctx.drawImage(GLOW, hx - s, hy - s, s * 2, s * 2);
        for (let j = 0; j < it.tips.length; j++) {
          const n = it.tips[j]; if (IM[n] !== 0 && it.torn) continue;
          const edge = X[n] < 3 || Y[n] < 3 || X[n] > W - 3 || Y[n] > H - 3, ss = (edge ? 9 : 4.5) * LW;
          ctx.globalAlpha = (edge ? .7 : .45) * am * o; ctx.drawImage(GLOW, X[n] - ss, Y[n] - ss, ss * 2, ss * 2);
        }
      } else {
        if (it.glueB && it.grow >= 1) { const n = it.nodes[it.nodes.length - 1], ss = 7 * LW; ctx.globalAlpha = .6 * am; ctx.drawImage(GLOW, X[n] - ss, Y[n] - ss, ss * 2, ss * 2); }
        if (it.shot && it.shot.phase === 'fly') {      // the flying glob: a hot head and a short motion streak
          const n = it.nodes[it.nodes.length - 1], m = it.nodes[Math.max(0, it.nodes.length - 4)], ss = 16 * LW;
          ctx.globalAlpha = .95 * am; ctx.drawImage(GLOW, X[n] - ss, Y[n] - ss, ss * 2, ss * 2);
          ctx.beginPath(); ctx.moveTo(X[m], Y[m]); ctx.lineTo(X[n], Y[n]); ctx.strokeStyle = CORE; ctx.globalAlpha = .7 * am; ctx.lineWidth = 2.6 * LW; ctx.stroke();
        }
      }
    }
    for (let i = flares.length - 1; i >= 0; i--) {
      const f = flares[i], a = (T - f.t0) / .32; if (a >= 1) { flares.splice(i, 1); continue; }
      const s = f.r * (.35 + .9 * eOut(a));
      ctx.globalAlpha = .55 * (1 - a) * (1 - a) * master; ctx.drawImage(GLOW, f.x - s, f.y - s, s * 2, s * 2);
    }
  }
  function drawParts() {
    if (!qN) return;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.strokeStyle = CORE;
    for (let b = 1; b <= 3; b++) for (let kind = 0; kind < 2; kind++) {
      ctx.beginPath(); let any = false;
      for (let i = 0; i < qN; i++) {
        if (QK[i] !== kind) continue;
        const lf = QL[i] / QM[i], bk = lf > .66 ? 3 : lf > .33 ? 2 : 1; if (bk !== b) continue;
        if (kind === 0) { ctx.moveTo(QX[i], QY[i]); ctx.lineTo(QX[i] - QVX[i] * .022, QY[i] - QVY[i] * .022); }
        else { const c = Math.cos(QR[i]) * QS[i], s = Math.sin(QR[i]) * QS[i]; ctx.moveTo(QX[i] - c, QY[i] - s); ctx.quadraticCurveTo(QX[i] - s * .6, QY[i] + c * .6, QX[i] + c, QY[i] + s); }
        any = true;
      }
      if (!any) continue;
      ctx.globalAlpha = b / 3 * (kind ? .45 : .8) * master; ctx.lineWidth = (kind ? .7 : 1.3) * LW; ctx.stroke();
    }
  }
  const RAYS = [-58, -34, -10, 14].map((d) => d * Math.PI / 180);
  const TCOL = ['rgba(90,170,255,1)', '#ffffff', 'rgba(255,80,110,1)'];
  function drawTingles() {
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let gI = tingles.length - 1; gI >= 0; gI--) {
      const g = tingles[gI], a = (T - g.t0) / g.dur;
      if (a >= 1) { tingles.splice(gI, 1); continue; }
      const rs = g.r * (.8 + 1.5 * eOut(a));
      ctx.globalAlpha = .28 * (1 - a) * master; ctx.drawImage(GLOW, g.x - rs, g.y - rs, rs * 2, rs * 2);
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r * (.9 + 1.3 * eOut(a)), 0, TAU); ctx.strokeStyle = HALO; ctx.lineWidth = 1.1 * LW; ctx.globalAlpha = .35 * (1 - a) * (1 - a) * master; ctx.stroke();
      for (let p = 0; p < 2; p++) {                    // tin-gle: two pulses
        const u = (a - p * .2) / .8; if (u <= 0 || u >= 1) continue;
        const al = Math.pow(Math.sin(Math.PI * u), .8) * (p ? .65 : 1) * master;
        const r1 = g.r * (1 + .55 * eOut(u)), len = g.r * (.55 - .15 * u), amp = g.r * .045, ph = T * 24 + p;
        for (let c = 0; c < 3; c++) {
          ctx.beginPath();
          const off = (c - 1) * .9 * LW;
          for (let s = -1; s <= 1; s += 2) for (let k = 0; k < RAYS.length; k++) {
            const th = s < 0 ? Math.PI - RAYS[k] : RAYS[k], ca = Math.cos(th), sa = Math.sin(th), ri = r1 + (k & 1) * g.r * .14 + off;
            for (let m = 0; m <= 12; m++) {
              const v = m / 12, rr = ri + len * v, w = Math.sin(v * TAU * 1.6 + ph + k * 1.3) * amp * Math.sin(Math.PI * v);
              const x = g.x + ca * rr - sa * w, y = g.y + sa * rr + ca * w;
              if (m) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
          }
          ctx.strokeStyle = TCOL[c];
          if (c === 1) { ctx.globalAlpha = .13 * al; ctx.lineWidth = 6 * LW; ctx.stroke(); ctx.globalAlpha = .9 * al; ctx.lineWidth = 1.4 * LW; ctx.stroke(); }
          else { ctx.globalAlpha = .26 * al; ctx.lineWidth = 1 * LW; ctx.stroke(); }
        }
      }
    }
  }
  // legs: [femur, tibia, tarsus] angles (deg from the head axis) and lengths (U); the knees bend outward
  const LEGS = [
    { at: 40, ang: [52, 24, 10], len: [9, 10, 7] },
    { at: 68, ang: [80, 56, 44], len: [8.5, 9, 6] },
    { at: 108, ang: [104, 128, 140], len: [7.5, 7.5, 5.5] },
    { at: 140, ang: [128, 156, 168], len: [9.5, 10, 7] },
  ];
  const LEGW = [1.55, 1.2, .8];
  const LEGC = ['#8e1230', '#1d2f7a', '#101a48'];
  const LJ = new Float32Array(4 * 2 * 4 * 2);   // joint positions: leg × side × 4 points × xy
  let sbx0 = 0, sby1 = 0, sbx1 = 0;
  function drawSpider() {
    if (spiderOn <= .01) return;
    buildBody();
    const e = SN - 1;
    // the dragline
    ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(SX[0], SY[0]);
    for (let i = 1; i < e; i++) ctx.quadraticCurveTo(SX[i], SY[i], (SX[i] + SX[i + 1]) * .5, (SY[i] + SY[i + 1]) * .5);
    ctx.lineTo(SX[e], SY[e]);
    ctx.strokeStyle = HALO; ctx.globalAlpha = .08 * spiderOn * master; ctx.lineWidth = 3 * LW; ctx.stroke();
    ctx.strokeStyle = SILK; ctx.globalAlpha = .62 * spiderOn * master; ctx.lineWidth = .85 * LW; ctx.stroke();
    // a glint running down the line
    const gi = Math.floor((T * .35 % 1) * (e - 1)), gn = gi + 1;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .5 * spiderOn * master;
    ctx.drawImage(GLOW, SX[gn] - 5 * LW, SY[gn] - 5 * LW, 10 * LW, 10 * LW);
    // the spider
    const x = SX[e], y = SY[e], rot = sAng - Math.PI / 2, sc = U;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = .55 * spiderOn * master; ctx.drawImage(SHADE, x + Math.cos(sAng) * 15 * sc + 3 * sc - 17 * sc, y + Math.sin(sAng) * 15 * sc + 5 * sc - 17 * sc, 34 * sc, 34 * sc);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    const splay = clamp(sSpd / 700, 0, 1), grab = clamp(sGrab + (T - biteT < .5 ? 1 - (T - biteT) / .5 : 0), 0, 1);
    for (let li = 0; li < 4; li++) {
      const L = LEGS[li], ar = L.at * Math.PI / 180;
      for (let s = 0; s < 2; s++) {
        const sg = s ? 1 : -1, o = (li * 2 + s) * 8;
        let px = sg * Math.sin(ar) * 3.9 * sc, py = (21.2 + Math.cos(ar) * 4.3) * sc;
        LJ[o] = px; LJ[o + 1] = py;
        for (let j = 0; j < 3; j++) {
          let a = L.ang[j];
          a = 90 + (a - 90) * (1 - .3 * splay);                                     // swinging: legs flare out
          if (li < 2) a *= 1 - grab * (li ? .2 : .45);                              // reaching for the hand
          a += Math.sin(T * (2.1 + li * .3) + li * 1.7 + s * 2.4 + j) * (2.5 + j * 1.5); // alive
          const r = a * Math.PI / 180, l = L.len[j] * sc * (li < 2 ? 1 + grab * .08 : 1);
          px += sg * Math.sin(r) * l; py += Math.cos(r) * l;
          LJ[o + 2 + j * 2] = px; LJ[o + 3 + j * 2] = py;
        }
      }
    }
    ctx.globalAlpha = spiderOn * master;
    for (let j = 0; j < 3; j++) {                  // dark silhouette, then colour, then a rim of light
      for (let pass = 0; pass < 3; pass++) {
        ctx.beginPath();
        for (let k = 0; k < 8; k++) { const o = k * 8; ctx.moveTo(LJ[o + j * 2], LJ[o + j * 2 + 1]); ctx.lineTo(LJ[o + 2 + j * 2], LJ[o + 3 + j * 2]); }
        if (pass === 0) { ctx.strokeStyle = 'rgba(4,3,10,.75)'; ctx.lineWidth = (LEGW[j] + .9) * sc; }
        else if (pass === 1) { ctx.strokeStyle = LEGC[j]; ctx.lineWidth = LEGW[j] * sc; }
        else { ctx.strokeStyle = j ? 'rgba(150,180,255,.55)' : 'rgba(255,140,160,.6)'; ctx.lineWidth = LEGW[j] * .32 * sc; }
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#d42a46';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) { const o = k * 8; for (let j = 1; j < 3; j++) { const jx = LJ[o + j * 2], jy = LJ[o + j * 2 + 1]; ctx.moveTo(jx + .75 * sc, jy); ctx.arc(jx, jy, .75 * sc, 0, TAU); } }
    ctx.fill();
    const bw = BODY.width / bodyQ, bh = BODY.height / bodyQ;
    ctx.drawImage(BODY, -bw / 2, -1.4 * U, bw, bh);
    ctx.restore();
    sbx0 = Math.min(x, sAx) - 60 * U; sbx1 = Math.max(x, sAx) + 60 * U; sby1 = y + 60 * U;
    for (let i = 0; i < SN; i++) { if (SX[i] < sbx0 + 40 * U) sbx0 = SX[i] - 40 * U; if (SX[i] > sbx1 - 40 * U) sbx1 = SX[i] + 40 * U; }
  }

  /* ================= the frame ================= */
  let lastClear = false, fAvg = 1 / 60, slowT = 0, lowQ = false;
  function frame(dt0, input) {
    if (dead) return;
    const dt = Math.min(.05, Math.max(0, dt0 || .016));
    // adaptive quality: if frames run slow while the web is up, shed the halo and fibre passes (hysteresis)
    fAvg += (dt - fAvg) * .08;
    slowT = items.length && fAvg > 1 / 40 ? slowT + dt : 0;
    if (!lowQ && slowT > 1.2) lowQ = true; else if (lowQ && (fAvg < 1 / 52 || !items.length)) lowQ = false;
    if (host.shared.smHQ) lowQ = false;
    T += dt;
    if (host.W !== W || host.H !== H) measure();
    dpr = cv.width / Math.max(1, W);
    // input
    if (!released && input && input.src) {
      inSrc = input.src;
      inX = input.src === 'hand' ? input.x : input.tip.x; inY = input.src === 'hand' ? input.y : input.tip.y;
      inVX = input.vx; inVY = input.vy; inPalm = input.palm || 90;
      if (input.src === 'hand') lastHandT = T; else lastPtrT = T;
    } else inSrc = null;
    if (released) { relT += dt; master = clamp(1 - relT / .5, 0, 1); }
    for (let i = todo.length - 1; i >= 0; i--) if (T >= todo[i].at) { const f = todo[i].fn; todo.splice(i, 1); f(); }
    if (tagT > 0 && T > tagT) { tag.style.opacity = '0'; tagT = -1; }
    // light: the hand / pointer is the lamp the silk catches; otherwise a slow sweep from the top-left
    const lx = inSrc ? inX : W * (.3 + .25 * Math.sin(T * .13)), ly = inSrc ? inY - H * .1 : -H * .15 + H * .2 * Math.sin(T * .17);
    lightX += (lx - lightX) * Math.min(1, dt * 4); lightY += (ly - lightY) * Math.min(1, dt * 4);

    spiderStep(dt);
    if (items.length) {
      stepWebs(dt);
      brush(dt);
      const sub = MOB ? 2 : 2;
      for (let s = 0; s < sub; s++) simWeb(dt / sub);
    }
    stepParts(dt);

    // draw
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const busy = items.length || qN || tingles.length || flares.length;
    if (busy || lastClear) ctx.clearRect(0, 0, cv.width, cv.height);
    else ctx.clearRect(Math.max(0, sbx0 * dpr) - 2, 0, (sbx1 - sbx0) * dpr + 4, Math.min(cv.height, sby1 * dpr + 4));
    lastClear = !!busy;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (items.length) { drawWebs(); drawGlints(); drawBlobs(); }
    else if (flares.length) drawBlobs();
    drawParts();
    drawSpider();
    drawTingles();
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  return {
    frame,
    event(ev) {
      if (released || !ev) return false;
      const x = ev.x ?? inX, y = ev.y ?? inY;
      switch (ev.type) {
        case 'wave': burst(x, y, true); return true;
        case 'throw': if (hasWeb()) { tearAll(ev.vx || 0, ev.vy || 1, Math.hypot(ev.vx || 0, ev.vy || 0), x, y); return true; } return false;
        case 'swipe': if (hasWeb()) { tearAll((ev.dir || 1) * 1, .35, 1800, inX, inY); return true; } return false;
        case 'tap': shootAt(x, y); return true;
        case 'thwip': return thwipShot(x, y, ev.dx || 0, ev.dy || -1);
      }
      return false;
    },
    trigger() {
      if (released) return;
      if (inSrc === 'hand') burst(inX, inY, true);
      else burst(W * .5, H + 24, false);
    },
    resize() { measure(); },
    release() { released = true; relT = 0; tag.style.opacity = '0'; return 550; },
    destroy() {
      dead = true; items.length = 0; todo.length = 0; tingles.length = 0; flares.length = 0; nN = nL = qN = 0;
      tag.remove();
    },
  };
}
