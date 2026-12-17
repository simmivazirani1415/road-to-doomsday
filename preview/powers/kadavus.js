// Road to Doomsday v5 · power: The Spell Breaks (Spider-Man: No Way Home, the Macchina di Kadavus).
//
// Idle    a faint Strange-style mandala (original glyph rings, orange-gold) turns behind the box; the box glows and
//         the circles sparkle.
// Twist   roll the wrist (angle of the index→pinky knuckle line, lm 5→17) by ≥ 60°, or drag circles around the box:
//         sigil rings trace themselves in (two tilted like gyroscopes, passing behind and in front of the box), spin
//         faster with every twist and throw sling-ring sparks that spiral off and fall like molten metal.
// Break   2 twists, a clench / first fist, the button, (anticipation: rings contract and race) → the screen cracks like
//         glass from the box outward: golden fractures race and branch, the shards pop and tilt, each refracting the
//         page differently (backdrop filters; offset refraction on desktop Chromium), some show other universes
//         (nebulae, a mirror-dimension tunnel, a recoloured Kadavus box). Then the shards fall away into darkness,
//         the loose spell spirals back into the box and a golden ring heals the page from the centre out.
//
// Layers (all 'over'): canvas A (dpr 1) the void + other universes, DOM the glass shards (backdrop-filter),
// canvas B the rings, cracks, glass highlights, sparks.

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapA = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU; return a; };
const backOut = (q) => { const c1 = 1.70158, c3 = c1 + 1, u = q - 1; return 1 + c3 * u * u * u + c1 * u * u; };
const sgn = (v) => (v < 0 ? -1 : 1);
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };

// the box silhouette (hexagon) in hero units (image corners × COVER 1.2), used to tuck the mandala behind the box
const HEX = [[-.3656, -.2484], [.0211, -.4066], [.402, -.2543], [.3902, .3023], [.0328, .4313], [-.348, .273]];

// how each glass shard refracts the page (backdrop-filter); index 0 is plain glass and the most common
const PAGE_FX = [
  'brightness(1.22) contrast(1.08) saturate(1.25)',
  'hue-rotate(-28deg) saturate(2) brightness(1.15)',
  'grayscale(1) contrast(1.55) brightness(1.05)',
  'invert(.9) hue-rotate(180deg) saturate(1.5)',
  'hue-rotate(95deg) saturate(1.8) brightness(1.12)',
  'hue-rotate(205deg) saturate(1.9) brightness(1.22)',
  'sepia(1) saturate(2.8) hue-rotate(-16deg) brightness(1.08)',
  'blur(2.5px) brightness(1.4) saturate(1.3)',
];
const PASS = [[9, .07, 'rgb(255,86,10)'], [3.4, .3, 'rgb(255,148,38)'], [1.25, .95, 'rgb(255,232,182)']];
const SPC = ['rgb(255,246,220)', 'rgb(255,178,62)', 'rgb(255,96,24)'];

/* ---------------- glyphs and rings (original designs, built once as Path2D in unit-radius space) ---------------- */
function makeGlyphs(rand, n) {
  const bases = ['stem', 'arcL', 'arcR', 'chev', 'ring', 'fork'], decos = ['barT', 'barM', 'diag', 'dotT', 'circT', 'hook', 'tick', 'barB'];
  const G = [];
  for (let i = 0; i < n; i++) {
    const g = [bases[(rand() * bases.length) | 0]], k = 1 + (rand() < .55 ? 1 : 0);
    for (let j = 0; j < k; j++) { const d = decos[(rand() * decos.length) | 0]; if (!g.includes(d)) g.push(d); }
    G.push(g);
  }
  return G;
}
function addGlyph(p, g, a, r, sz) { // glyph "up" points outward
  const ca = Math.cos(a), sa = Math.sin(a);
  const X = (u, v) => ca * (r + v * sz) - sa * u * sz, Y = (u, v) => sa * (r + v * sz) + ca * u * sz;
  const L = (q) => { p.moveTo(X(q[0], q[1]), Y(q[0], q[1])); for (let i = 2; i < q.length; i += 2) p.lineTo(X(q[i], q[i + 1]), Y(q[i], q[i + 1])); };
  const C = (u, v, rr) => { const x = X(u, v), y = Y(u, v); p.moveTo(x + rr * sz, y); p.arc(x, y, rr * sz, 0, TAU); };
  const A = (u, v, rr, a0, a1) => { const q = []; for (let i = 0; i <= 8; i++) { const t = a0 + (a1 - a0) * i / 8; q.push(u + Math.cos(t) * rr, v + Math.sin(t) * rr); } L(q); };
  for (const k of g) {
    switch (k) {
      case 'stem': L([0, -.5, 0, .5]); break;
      case 'arcL': A(.05, 0, .38, Math.PI * .5, Math.PI * 1.5); break;
      case 'arcR': A(-.05, 0, .38, -Math.PI * .5, Math.PI * .5); break;
      case 'chev': L([-.32, .5, 0, -.45, .32, .5]); break;
      case 'ring': C(0, 0, .26); break;
      case 'fork': L([0, -.5, 0, .05, -.3, .5]); L([0, .05, .3, .5]); break;
      case 'barT': L([-.3, .5, .3, .5]); break;
      case 'barM': L([-.28, 0, .28, 0]); break;
      case 'barB': L([-.22, -.5, .22, -.5]); break;
      case 'diag': L([-.3, -.35, .3, .25]); break;
      case 'dotT': C(.28, .38, .06); break;
      case 'circT': C(0, .64, .12); break;
      case 'hook': L([.3, -.5, .3, -.2, .05, -.05]); break;
      case 'tick': L([-.35, .2, -.2, .35]); break;
    }
  }
}
const circ = (p, r) => { p.moveTo(r, 0); p.arc(0, 0, r, 0, TAU); };
function poly(p, n, r, a0) { for (let i = 0; i <= n; i++) { const a = a0 + i * TAU / n, x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) p.lineTo(x, y); else p.moveTo(x, y); } }
function buildRings(rand, mobile) {
  const G = makeGlyphs(rand, 24), gi = () => G[(rand() * G.length) | 0], k = mobile ? .7 : 1;
  // A: glyph band with a tick crown
  const A = new Path2D(); circ(A, 1); circ(A, .86);
  const nA = Math.round(40 * k); for (let i = 0; i < nA; i++) addGlyph(A, gi(), i / nA * TAU, .93, .085);
  for (let i = 0; i < 120; i++) { const a = i / 120 * TAU, l = i % 5 === 0 ? 1.075 : 1.035; A.moveTo(Math.cos(a) * 1.012, Math.sin(a) * 1.012); A.lineTo(Math.cos(a) * l, Math.sin(a) * l); }
  // B: the seal (octagram, vertex rings, inner glyph band)
  const B = new Path2D(); circ(B, 1); circ(B, .965); poly(B, 4, .965, 0); poly(B, 4, .965, Math.PI / 4); circ(B, .682);
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8, x = Math.cos(a) * .965, y = Math.sin(a) * .965; B.moveTo(x + .045, y); B.arc(x, y, .045, 0, TAU); }
  const nB = Math.round(26 * k); for (let i = 0; i < nB; i++) addGlyph(B, gi(), i / nB * TAU, .6, .068);
  circ(B, .54);
  // C: runic outer band with a hexagram
  const C = new Path2D(); circ(C, 1); circ(C, .958); circ(C, .8); circ(C, .785);
  const nC = Math.round(56 * k); for (let i = 0; i < nC; i++) addGlyph(C, gi(), i / nC * TAU + .02, .879, .062);
  poly(C, 3, .785, -Math.PI / 2); poly(C, 3, .785, Math.PI / 2);
  // D: orbit of dashes and diamonds
  const D = new Path2D(); const nd = 16;
  for (let i = 0; i < nd; i++) {
    const a0 = i / nd * TAU + .03, a1 = (i + 1) / nd * TAU - .07; D.moveTo(Math.cos(a0), Math.sin(a0)); D.arc(0, 0, 1, a0, a1);
    const a = (i + 1) / nd * TAU - .02, ca = Math.cos(a), sa = Math.sin(a), q = .024;
    D.moveTo(ca * (1 + q), sa * (1 + q)); D.lineTo(ca - sa * q, sa + ca * q); D.lineTo(ca * (1 - q), sa * (1 - q)); D.lineTo(ca + sa * q, sa - ca * q); D.closePath();
  }
  circ(D, .935);
  for (let i = 0; i < 48; i++) { const a = i / 48 * TAU, x = Math.cos(a) * 1.055, y = Math.sin(a) * 1.055; D.moveTo(x + .006, y); D.arc(x, y, .006, 0, TAU); }
  return [A, B, C, D];
}

/* ---------------- painted textures (once) ---------------- */
function paintUniverse(kind, w, h) { // 0 violet deep, 1 crimson, 2 emerald aurora, 3 mirror-dimension tunnel, 4 the void
  const c = mk(w, h), g = c.getContext('2d'), r = mulberry(1013 + kind * 7919);
  g.fillStyle = ['#06040f', '#0c0205', '#010a08', '#0a0502', '#020106'][kind]; g.fillRect(0, 0, w, h);
  const PAL = [[[92, 64, 255], [40, 130, 255], [210, 70, 230]], [[255, 46, 36], [190, 20, 90], [255, 120, 40]], [[24, 255, 160], [20, 170, 255], [130, 255, 90]], [[255, 150, 40], [255, 90, 20], [255, 210, 120]], [[70, 50, 160], [30, 60, 120], [110, 40, 120]]][kind];
  g.globalCompositeOperation = 'lighter';
  const M = Math.max(w, h), nb = kind === 4 ? 4 : 7;
  for (let i = 0; i < nb; i++) {
    const x = r() * w, y = r() * h, rr = M * (.15 + r() * .4), col = PAL[i % 3].join(','), a = (kind === 4 ? .07 : .22) * (.5 + r());
    const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(.5, `rgba(${col},${a * .35})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }
  if (kind === 2) {
    for (let x = 0; x < w; x += 2) {
      const a = Math.max(0, Math.sin(x * .012 + Math.sin(x * .004) * 3)) * .09; if (a < .005) continue;
      const top = h * (.15 + .1 * Math.sin(x * .007)); g.fillStyle = `rgba(40,255,170,${a})`; g.fillRect(x, top, 2, h * .45 * (.6 + .4 * Math.sin(x * .02)));
    }
  }
  if (kind === 3) {
    const cx = w * (.3 + r() * .4), cy = h * (.3 + r() * .4); g.lineWidth = 1;
    for (let j = 0; j < 36; j++) {
      const R = 5 * Math.pow(1.16, j); g.strokeStyle = `rgba(255,${150 + (j % 3) * 25},60,${.12 + .14 * (j % 2)})`;
      g.beginPath(); for (let q = 0; q <= 4; q++) { const a = j * .13 + q * TAU / 4; if (q) g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); else g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); } g.stroke();
      g.beginPath(); g.arc(cx, cy, R * .78, 0, TAU); g.stroke();
    }
  }
  const ns = Math.round(w * h / (kind === 4 ? 1100 : 900));
  for (let i = 0; i < ns; i++) {
    const x = r() * w, y = r() * h, big = r() < .04, rad = big ? .9 + r() * 1.1 : .3 + r() * .55, a = .35 + r() * .65, t = r();
    g.fillStyle = t < .15 ? `rgba(255,210,170,${a})` : t < .3 ? `rgba(170,200,255,${a})` : `rgba(255,255,255,${a})`;
    g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    if (big) { g.fillRect(x - rad * 4, y - .25, rad * 8, .5); g.fillRect(x - .25, y - rad * 4, .5, rad * 8); }
  }
  return c;
}
function paintEcho(img, hue) { // the box as another universe sees it (recoloured)
  const S = 512, c = mk(S, S), g = c.getContext('2d');
  g.drawImage(img, 0, 0, S, S); g.globalCompositeOperation = 'hue'; g.fillStyle = hue; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0, S, S); return c;
}
function paintSheen() {
  const c = mk(256, 256), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, 'rgba(255,248,235,0)'); gr.addColorStop(.18, 'rgba(255,248,235,.18)'); gr.addColorStop(.3, 'rgba(255,248,235,0)');
  gr.addColorStop(.47, 'rgba(255,248,235,0)'); gr.addColorStop(.52, 'rgba(255,248,235,1)'); gr.addColorStop(.58, 'rgba(255,248,235,.3)'); gr.addColorStop(.72, 'rgba(255,248,235,0)'); gr.addColorStop(1, 'rgba(255,248,235,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return c;
}
function paintHalo() {
  const c = mk(256, 256), g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,140,40,.6)'); gr.addColorStop(.42, 'rgba(255,112,28,.38)'); gr.addColorStop(.7, 'rgba(255,90,20,.1)'); gr.addColorStop(1, 'rgba(255,80,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return c;
}

/* ---------------- the crack pattern: radial spokes from the box + concentric breaks → glass shards ---------------- */
function jag(out, x0, y0, x1, y1, seg, amp, rand) {
  const L = Math.hypot(x1 - x0, y1 - y0), m = Math.max(2, Math.round(L / seg)), nx = -(y1 - y0) / (L || 1), ny = (x1 - x0) / (L || 1);
  out.push(x0, y0);
  for (let j = 1; j < m; j++) { const t = j / m, o = (rand() - .5) * 2 * amp * Math.sin(Math.PI * t); out.push(x0 + (x1 - x0) * t + nx * o, y0 + (y1 - y0) * t + ny * o); }
  out.push(x1, y1);
}
function mkEdge(arr, t0, dur, spoke) {
  const pts = new Float32Array(arr), n = pts.length / 2, cum = new Float32Array(n);
  for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(pts[2 * j] - pts[2 * j - 2], pts[2 * j + 1] - pts[2 * j - 1]);
  return { pts, cum, L: cum[n - 1] || 1, t0, dur, spoke };
}
function buildCracks(hx, hy, s, W, H, mobile, rand, RM) {
  const R0 = s * .44, far = Math.max(Math.hypot(hx, hy), Math.hypot(W - hx, hy), Math.hypot(hx, H - hy), Math.hypot(W - hx, H - hy)) + 40;
  const N = mobile ? 9 : 13, base = rand() * TAU, speed = Math.max(600, (far - R0) / .42);
  const ang = []; for (let i = 0; i < N; i++) ang.push(base + (i + (rand() - .5) * .55) / N * TAU);
  const radii = [R0]; let r = R0; const gf = mobile ? 1.85 : 1.6;
  while (r < far) { r *= gf + (rand() - .5) * .25; radii.push(r); }
  const K = radii.length, P = [];
  for (let i = 0; i < N; i++) {
    const row = [];
    for (let k = 0; k < K; k++) {
      const rr = radii[k] * (k === 0 ? 1 + (rand() - .5) * .06 : 1 + (rand() - .5) * .22), aa = ang[i] + (k ? (rand() - .5) * .18 / N * TAU : 0);
      row.push([hx + Math.cos(aa) * rr, hy + Math.sin(aa) * rr, aa, rr]);
    }
    P.push(row);
  }
  const seg = clamp(s * .05, 14, 34), tmp = [];
  const spokes = [], rings = [];
  for (let i = 0; i < N; i++) {
    spokes.push([]); rings.push([]);
    for (let k = 0; k < K - 1; k++) {
      const a = P[i][k], b = P[i][k + 1]; tmp.length = 0; jag(tmp, a[0], a[1], b[0], b[1], seg, Math.min(9, (b[3] - a[3]) * .05), rand);
      spokes[i].push(mkEdge(tmp, (radii[k] - R0) / speed * (.9 + rand() * .2), Math.max(.04, (radii[k + 1] - radii[k]) / speed), true));
    }
    for (let k = 0; k < K; k++) {
      const a = P[i][k], b = P[(i + 1) % N][k], da = wrapA(b[2] - a[2]) < 0 ? wrapA(b[2] - a[2]) + TAU : wrapA(b[2] - a[2]);
      const m = Math.max(3, Math.round(da * (a[3] + b[3]) * .5 / seg)); tmp.length = 0; tmp.push(a[0], a[1]);
      for (let j = 1; j < m; j++) {
        const t = j / m, aa = a[2] + da * t, rr = a[3] + (b[3] - a[3]) * t + (rand() - .5) * Math.min(10, a[3] * .03);
        tmp.push(hx + Math.cos(aa) * rr, hy + Math.sin(aa) * rr);
      }
      tmp.push(b[0], b[1]);
      rings[i].push(mkEdge(tmp, k === 0 ? rand() * .05 : (radii[k] - R0) / speed + .03 + rand() * .08, k === 0 ? .1 : .09 + rand() * .06, false));
    }
  }
  // the box hole (inside the first ring of breaks)
  const hole = [];
  for (let i = 0; i < N; i++) { const p = rings[i][0].pts; for (let j = 0; j < p.length - 2; j++) hole.push(p[j]); }
  // shards
  const shards = [], kS = clamp(s / 600, .6, 1.5);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < K - 1; k++) {
      const e = [[spokes[i][k], 0], [rings[i][k + 1], 0], [spokes[(i + 1) % N][k], 1], [rings[i][k], 1]], v = [];
      e.forEach(([ed, rev], q) => {
        const p = ed.pts, n = p.length / 2;
        for (let j = 0; j < n - 1; j++) { const jj = rev ? n - 1 - j : j; if (q > 0 && j === 0) continue; v.push(p[2 * jj], p[2 * jj + 1]); }
        if (q < 3) { const jj = rev ? 0 : n - 1; v.push(p[2 * jj], p[2 * jj + 1]); }
      });
      // dedupe consecutive duplicates
      const pv = []; for (let j = 0; j < v.length; j += 2) { const L = pv.length; if (L && Math.abs(pv[L - 2] - v[j]) < .01 && Math.abs(pv[L - 1] - v[j + 1]) < .01) continue; pv.push(v[j], v[j + 1]); }
      let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, cx = 0, cy = 0; const n = pv.length / 2;
      for (let j = 0; j < n; j++) { const x = pv[2 * j], y = pv[2 * j + 1]; cx += x; cy += y; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
      if (maxx < -10 || maxy < -10 || minx > W + 10 || miny > H + 10) continue;
      cx /= n; cy /= n;
      const dist = Math.hypot(cx - hx, cy - hy), ra = Math.atan2(cy - hy, cx - hx), gap = (3 + rand() * 9) * kS;
      shards.push({
        band: k, poly: new Float32Array(pv), n, pts: new Float32Array(pv.length), edges: e.map((x) => x[0]),
        cx, cy, bx: minx, by: miny, bw: maxx - minx, bh: maxy - miny, dist, ra,
        tAp: clamp((dist - R0) / speed, 0, 1) + .1 + rand() * .08,
        rxT: (rand() - .5) * 2 * (RM ? 4 : 13) * DEG, ryT: (rand() - .5) * 2 * (RM ? 4 : 13) * DEG, rzT: (rand() - .5) * 2 * (RM ? 1 : 3.5) * DEG,
        dxT: Math.cos(ra) * gap, dyT: Math.sin(ra) * gap, scT: 1 + (rand() - .5) * .04, wob: rand() * TAU, sheen: rand() * TAU,
        kind: 0, uni: 0, fx: 0, el: null, off: null, tF: 0, vx: 0, vy: 0, wz: 0, wx: 0, wy: 0, fallen: false,
        rx: 0, ry: 0, rz: 0, dx: 0, dy: 0, sc: 1, a: 1, hole: 1, _c: [1, 0, 1, 0, 1, 0],
      });
    }
  }
  return { N, K, R0, far, speed, spokes, rings, hole: new Float32Array(hole), shards, kS };
}

/* ---------------- the power ---------------- */
export default {
  name: 'The Spell Breaks',
  label: 'Break the spell',
  hint: { hand: 'Twist your wrist, then make a fist', pointer: 'Drag in circles around the box', touch: 'Circle the box with your finger' },
  sfx: ['spell-break', 'glass-crack', 'shimmer'],
  vfx: ['vfx-cracks'],
  create(host) { return createSpell(host); },
};

function createSpell(host) {
  const mobile = !!host.mobile, RM = !!host.reduced;
  const rand = mulberry((Math.random() * 1e9) | 0);
  const RINGS = buildRings(mulberry(0x4b4144), mobile);
  const cvV = host.layer({ z: 'over', dpr: 1 }), vctx = cvV.getContext('2d');
  const shardRoot = host.dom('over');
  const cv = host.layer({ z: 'over' }), ctx = cv.getContext('2d');
  const UA = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const CHROMIUM = !mobile && typeof window !== 'undefined' && !!window.chrome && /Chrome\//.test(UA);
  const HAS_BDF = typeof CSS !== 'undefined' && !!CSS.supports && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  const UID = 'kad' + ((Math.random() * 1e6) | 0);
  const SVGNS = 'http://www.w3.org/2000/svg';
  let svg = null;

  let dead = false, fading = 0, fadeMul = 1, vDirty = false;
  // textures
  const sheen = paintSheen(), halo = paintHalo();
  const UNI = [null, null, null, null, null]; let uniW = 0, uniH = 0, uniNext = 0, idleT = 0;
  const ECHO = []; const img = new Image(); img.onload = () => { if (dead) return; try { ECHO.push(paintEcho(img, '#19c8ff'), paintEcho(img, '#b44dff')); } catch {} };
  img.src = './media/artifacts/nwh.webp';
  let vid = null, vidOn = false; host.vfx?.('vfx-cracks')?.then?.((v) => { if (!dead) vid = v; }).catch?.(() => {});
  let eras = null, erasS = 0, erasD = 0;

  // sparks (ring buffer, struct of arrays)
  const NS = mobile ? 700 : 1600;
  const SX = new Float32Array(NS), SY = new Float32Array(NS), VX = new Float32Array(NS), VY = new Float32Array(NS), LF = new Float32Array(NS), LM = new Float32Array(NS), HT = new Float32Array(NS), GR = new Float32Array(NS);
  let sCur = 0, sAlive = 0;
  const spark = (x, y, vx, vy, life, heat, grav) => { const i = sCur; sCur = (sCur + 1) % NS; SX[i] = x; SY[i] = y; VX[i] = vx; VY[i] = vy; LF[i] = life; LM[i] = life; HT[i] = heat; GR[i] = grav; };
  // twinkles (4-point glints on the circles)
  const NT = 56, TX = new Float32Array(NT), TY = new Float32Array(NT), TL = new Float32Array(NT), TM = new Float32Array(NT), TS = new Float32Array(NT); let tCur = 0;
  const twinkle = (x, y, sz, life = .45) => { const i = tCur; tCur = (tCur + 1) % NT; TX[i] = x; TY[i] = y; TL[i] = life; TM[i] = life; TS[i] = sz; };
  // tap sigils
  const minis = [];

  // ring state: A B C D (flat), G1 G2 (tilted gyroscopes)
  const RF = [.56, .7, .88, 1.06, .63, .77], RP = [0, 1, 2, 3, 0, 2], RSP = [1, -.6, .45, -1.3, 2, -1.6];
  const rA = new Float32Array(6), rTr = new Float32Array(6); rA[0] = rA[1] = 0; let phi1 = .4, phi2 = -1.1;
  let rot = 0, spinV = .1, spinDir = 1, heat = .26, twists = 0, lastAct = -1e9, boom = -1, kick = 0;
  let rollPrev = null, rollU = 0; const RH_T = new Float64Array(64), RH_A = new Float32Array(64); let rhN = 0, rhI = 0;
  let pPrev = null, pAcc = 0, hintSet = false, lastSrc = null;
  let brk = null, tI = -1, healR = -1;
  let hx = 0, hy = 0, hs = 0, W = 0, H = 0, dpr = 1, now = 0, dtL = 1 / 60;

  /* ----- drawing helpers ----- */
  function ringMat(c, cx, cy, R, spin, tc, phi) {
    const cs = Math.cos(spin), ss = Math.sin(spin), cp = Math.cos(phi), sp = Math.sin(phi);
    c.setTransform((cp * cs - sp * tc * ss) * R * dpr, (sp * cs + cp * tc * ss) * R * dpr, (-cp * ss - sp * tc * cs) * R * dpr, (-sp * ss + cp * tc * cs) * R * dpr, cx * dpr, cy * dpr);
  }
  function strokeRing(c, path, R, e, passes = 0) {
    const gk = clamp(hs / 600, .7, 1.4);
    for (let p = passes; p < 3; p++) { const [w, a, col] = PASS[p]; c.lineWidth = (p === 2 ? Math.max(1, w * gk) : w * gk) / R; c.globalAlpha = clamp(a * e * fadeMul, 0, 1); c.strokeStyle = col; c.stroke(path); }
  }
  // draw one ring; half: 0 whole, -1 back half, 1 front half
  function drawRing(i, R, spin, tc, phi, e, trace, half) {
    const c = ctx, path = RINGS[RP[i]];
    c.save();
    if (half) { const cp = Math.cos(phi), sp = Math.sin(phi); c.setTransform(cp * dpr, sp * dpr, -sp * tc * dpr, cp * tc * dpr, hx * dpr, hy * dpr); c.beginPath(); c.rect(-1e5, half < 0 ? -1e5 : 0, 2e5, 1e5); c.clip(); }
    ringMat(c, hx, hy, R, spin, tc, phi);
    if (trace < 1) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 1.2, -Math.PI / 2, -Math.PI / 2 + trace * TAU); c.closePath(); c.clip(); }
    strokeRing(c, path, R, e);
    const om = Math.abs(spinV * RSP[i] * dtL);
    if (om > .05 && !RM) for (let j = 1; j <= 2; j++) { ringMat(c, hx, hy, R, spin - spinV * RSP[i] * dtL * j / 3, tc, phi); strokeRing(c, path, R, e * (j === 1 ? .45 : .2), 1); }
    c.restore();
  }
  const ringPt = (i, R, spin, tc, phi, a) => { // a point on ring i's main circle, in screen px
    const x = Math.cos(a + spin) * R, y = Math.sin(a + spin) * R * tc, cp = Math.cos(phi), sp = Math.sin(phi);
    PX = hx + x * cp - y * sp; PY = hy + x * sp + y * cp;
  };
  let PX = 0, PY = 0;
  function eraser() {
    const d = cv.width / Math.max(1, W);
    if (eras && Math.abs(hs - erasS) / hs < .03 && d === erasD) return eras;
    const S = Math.ceil(hs * 1.3 * d), off = S * 2, c = eras && eras.width === S ? eras : mk(S, S), g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.shadowColor = '#000'; g.shadowBlur = hs * .035 * d; g.shadowOffsetX = off; g.fillStyle = '#000';
    g.beginPath(); HEX.forEach(([x, y], i) => { const X = S / 2 + x * .97 * hs * d - off, Y = S / 2 + y * .97 * hs * d; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill();
    eras = c; erasS = hs; erasD = d; return c;
  }

  /* ----- shard transforms (mirrors the CSS transform exactly) ----- */
  let PERS = 1400;
  function prep(sh) { const c = sh._c; c[0] = Math.cos(sh.rz); c[1] = Math.sin(sh.rz); c[2] = Math.cos(sh.ry); c[3] = Math.sin(sh.ry); c[4] = Math.cos(sh.rx); c[5] = Math.sin(sh.rx); }
  function proj(sh, x, y) {
    const c = sh._c, px = (x - sh.cx) * sh.sc, py = (y - sh.cy) * sh.sc;
    const x1 = px * c[0] - py * c[1], y1 = px * c[1] + py * c[0];
    const x2 = x1 * c[2], z2 = -x1 * c[3];
    const y3 = y1 * c[4] - z2 * c[5], z3 = y1 * c[5] + z2 * c[4];
    const w = Math.max(.2, 1 - z3 / PERS);
    PX = sh.cx + x2 / w + sh.dx; PY = sh.cy + y3 / w + sh.dy;
  }
  function polyPath(c, sh, inset) {
    const p = sh.pts, n = sh.n;
    for (let j = 0; j < n; j++) {
      let x = p[2 * j], y = p[2 * j + 1];
      if (inset) { const ddx = sh.pcx - x, ddy = sh.pcy - y, d = Math.hypot(ddx, ddy) || 1, k = Math.min(inset, d * .3) / d; x += ddx * k; y += ddy * k; }
      if (j) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.closePath();
  }
  function edgePath(c, sh, e) {
    const p = clamp((tI - e.t0) / e.dur, 0, 1); if (p <= 0) return;
    const Lp = p * e.L, pts = e.pts, cum = e.cum, n = cum.length;
    proj(sh, pts[0], pts[1]); c.moveTo(PX, PY);
    for (let j = 1; j < n; j++) {
      if (cum[j] <= Lp) { proj(sh, pts[2 * j], pts[2 * j + 1]); c.lineTo(PX, PY); }
      else { const t = (Lp - cum[j - 1]) / Math.max(1e-3, cum[j] - cum[j - 1]); proj(sh, pts[2 * j - 2] + (pts[2 * j] - pts[2 * j - 2]) * t, pts[2 * j - 1] + (pts[2 * j + 1] - pts[2 * j - 1]) * t); c.lineTo(PX, PY); break; }
    }
  }

  /* ----- actions ----- */
  function sparkAt(x, y, n = 40) {
    const k = clamp(hs / 600, .6, 1.4);
    for (let i = 0; i < n; i++) { const a = rand() * TAU, v = (120 + rand() * 520) * k; spark(x, y, Math.cos(a) * v, Math.sin(a) * v - 80 * k, .35 + rand() * .55, .8 + rand() * .4, 1); }
    twinkle(x, y, 16 * k, .5); minis.push({ x, y, t: 0 }); if (minis.length > 6) minis.shift();
    host.sfx('shimmer', { vol: .3, rate: 1.5 + rand() * .3 });
  }
  function twist(hand) {
    if (brk) return;
    twists++; lastAct = now; heat = Math.min(1.35, heat + .45); kick = 1;
    host.sfx('shimmer', { vol: .55 + .2 * twists, rate: 1 + .22 * twists });
    host.shake(4, 220);
    const k = clamp(hs / 600, .6, 1.4);
    for (let i = 0; i < (mobile ? 60 : 130); i++) { const a = rand() * TAU, R = hs * RF[3]; spark(hx + Math.cos(a) * R, hy + Math.sin(a) * R, -Math.sin(a) * spinDir * (300 + rand() * 400) * k, Math.cos(a) * spinDir * (300 + rand() * 400) * k, .5 + rand() * .6, 1.1, 1); }
    if (twists >= 2) startBreak();
    else { host.hint(hand ? 'Once more, then make a fist' : 'Once more around the box'); hintSet = true; }
  }
  function startBreak() {
    if (brk || dead || fading) return false;
    if (!(hs > 10)) { const h = host.hero(); if (!h || !(h.s > 10)) return false; hx = h.x; hy = h.y; hs = h.s; }
    brk = { T: 0, CH: RM ? .5 : twists >= 2 ? .55 : .85, hit: false, geo: null, f: {} };
    lastAct = now; ensureUniverses(true);
    host.sfx('shimmer', { vol: .8, rate: .8 });
    return true;
  }
  function ensureUniverses(all) {
    const w = Math.ceil(Math.max(64, W * .6)), h = Math.ceil(Math.max(64, H * .6));
    if (Math.abs(w - uniW) > w * .2 || Math.abs(h - uniH) > h * .2) { uniW = w; uniH = h; for (let i = 0; i < 5; i++) UNI[i] = null; uniNext = 0; }
    while (uniNext < 5) { UNI[uniNext] = paintUniverse(uniNext, uniW, uniH); uniNext++; if (!all) break; }
  }
  function impact() {
    const b = brk; b.hit = true; tI = 0;
    const h = host.hero(); if (h && h.s > 10) { hx = h.x; hy = h.y; hs = h.s; }
    PERS = Math.max(W, H) * 1.15;
    const g = b.geo = buildCracks(hx, hy, hs, W, H, mobile, rand, RM);
    // kinds: echoes of the box near it, other universes, refracted page
    let nUni = 0;
    g.shards.forEach((sh) => {
      if (sh.band === 0 && ECHO.length && rand() < .4) { sh.kind = 2; sh.uni = (rand() * ECHO.length) | 0; return; }
      if (rand() < .28) { sh.kind = 1; sh.uni = (rand() * 4) | 0; nUni++; return; }
      sh.kind = 0; sh.fx = rand() < .4 ? 0 : 1 + ((rand() * (PAGE_FX.length - 1)) | 0);
    });
    if (!nUni && g.shards.length > 3) { const sh = g.shards[(rand() * g.shards.length) | 0]; sh.kind = 1; sh.uni = (rand() * 4) | 0; }
    // the fall order: outside in
    const order = g.shards.slice().sort((a, c) => c.dist - a.dist), n = order.length;
    b.FALL0 = 1.9; const STAG = .75; order.forEach((sh, i) => { sh.tF = b.FALL0 + (n > 1 ? i / (n - 1) : 0) * STAG + rand() * .1; });
    b.HEAL0 = RM ? 2.9 : b.FALL0 + STAG + 1.15; b.END = b.HEAL0 + .95;
    buildShardDom(g);
    host.sfx('spell-break', { vol: 1 }); host.sfx('glass-crack', { vol: .95 });
    host.flash('#ffc27a', .5, 420); host.shake(18, 750); host.heroPulse(); host.unveil(1, 300); host.cinematic(true);
    const k = g.kS;
    for (let i = 0; i < (mobile ? 260 : 560); i++) { const a = rand() * TAU, R = g.R0 * (.9 + rand() * .2), v = (250 + rand() * 1100) * k; spark(hx + Math.cos(a) * R, hy + Math.sin(a) * R, Math.cos(a) * v, Math.sin(a) * v, .5 + rand() * .9, 1.2, .6); }
    boom = 0;
    if (vid) { try { vid.currentTime = 0; const p = vid.play(); p?.catch?.(() => {}); vidOn = true; } catch {} }
  }
  function buildShardDom(g) {
    if (CHROMIUM && HAS_BDF && !svg) {
      svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
      svg.appendChild(document.createElementNS(SVGNS, 'defs')); shardRoot.appendChild(svg);
    }
    const defs = svg?.firstChild; if (defs) while (defs.firstChild) defs.removeChild(defs.firstChild);
    const M = 22;
    g.shards.forEach((sh, i) => {
      if (sh.kind !== 0) return;
      const el = document.createElement('div'), L = sh.bx - M, T = sh.by - M;
      let pts = ''; for (let j = 0; j < sh.n; j++) pts += (j ? ',' : '') + (sh.poly[2 * j] - L).toFixed(1) + 'px ' + (sh.poly[2 * j + 1] - T).toFixed(1) + 'px';
      let f = PAGE_FX[sh.fx];
      if (defs) {
        const id = `${UID}-${i}`, fe = document.createElementNS(SVGNS, 'filter'), off = document.createElementNS(SVGNS, 'feOffset');
        fe.setAttribute('id', id); fe.setAttribute('color-interpolation-filters', 'sRGB'); fe.setAttribute('x', '-5%'); fe.setAttribute('y', '-5%'); fe.setAttribute('width', '110%'); fe.setAttribute('height', '110%');
        const a = rand() * TAU, d = 6 + rand() * 12; off.setAttribute('dx', (Math.cos(a) * d).toFixed(1)); off.setAttribute('dy', (Math.sin(a) * d).toFixed(1));
        fe.appendChild(off); defs.appendChild(fe); f = `url(#${id}) ${f}`;
      }
      el.style.cssText = `position:absolute;left:${L.toFixed(1)}px;top:${T.toFixed(1)}px;width:${(sh.bw + 2 * M).toFixed(1)}px;height:${(sh.bh + 2 * M).toFixed(1)}px;` +
        `transform-origin:${(sh.cx - L).toFixed(1)}px ${(sh.cy - T).toFixed(1)}px;clip-path:polygon(${pts});-webkit-clip-path:polygon(${pts});` +
        `-webkit-backdrop-filter:${f};backdrop-filter:${f};background:rgba(255,196,140,.035);opacity:0`;
      shardRoot.appendChild(el); sh.el = el;
    });
  }
  function clearShards() {
    if (brk?.geo) brk.geo.shards.forEach((sh) => { sh.el?.remove(); sh.el = null; });
    const defs = svg?.firstChild; if (defs) while (defs.firstChild) defs.removeChild(defs.firstChild);
  }
  function endBreak() {
    clearShards(); brk = null; tI = -1; healR = -1; boom = -1; vidOn = false;
    try { vid?.pause(); } catch {}
    vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.clearRect(0, 0, cvV.width, cvV.height); vDirty = false;
    host.cinematic(false); host.unveil(0); host.hint(null); hintSet = false;
    twists = 0; heat = .4; spinV = .3 * spinDir; pAcc = 0;
    for (let i = 0; i < 6; i++) { rA[i] = 0; rTr[i] = 0; } // the mandala re-traces itself: the spell is contained
  }

  /* ----- per frame ----- */
  function frame(dt, inp) {
    if (dead) return;
    dt = clamp(dt || 0, 0, .1); dtL = Math.max(dt, 1 / 240); now = host.now();
    W = host.W; H = host.H; dpr = cv.width / Math.max(1, W);
    const h = host.hero(); if (h && h.s > 10) { hx = h.x; hy = h.y; hs = h.s; }
    if (fading) { fadeMul = Math.max(0, fadeMul - dt / .5); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!(hs > 10)) return;
    idleT += dt;
    if (!brk && idleT > .6 && uniNext < 5 && !fading) ensureUniverses(false); // paint one texture per frame while idle

    /* input → twist */
    const k = clamp(hs / 600, .6, 1.4);
    if (inp && inp.src !== lastSrc) { lastSrc = inp.src; }
    if (!brk && !fading && inp) {
      if (inp.src === 'hand' && inp.lm && inp.lm.length > 17) {
        const lm = inp.lm, a = Math.atan2(lm[17].y - lm[5].y, lm[17].x - lm[5].x);
        if (rollPrev === null) { rollPrev = a; rhN = 0; }
        let d = wrapA(a - rollPrev); rollPrev = a; if (Math.abs(d) > 1.3) d = 0;
        rollU += d; RH_T[rhI] = now; RH_A[rhI] = rollU; rhI = (rhI + 1) % 64; rhN = Math.min(64, rhN + 1);
        let mn = 1e9, mx = -1e9; for (let j = 0; j < rhN; j++) { const q = (rhI - 1 - j + 64) % 64; if (now - RH_T[q] > 900) break; if (RH_A[q] < mn) mn = RH_A[q]; if (RH_A[q] > mx) mx = RH_A[q]; }
        rot += d * 1.1;
        if (Math.abs(d) / dtL > 1.2) { lastAct = now; spinDir = sgn(d); spinV += (d / dtL * .8 - spinV) * .2; }
        if (mx - mn >= 60 * DEG) { rhN = 0; twist(true); }
      } else rollPrev = null;
      if (inp.src === 'pointer' && inp.down) {
        const ddx = inp.x - hx, ddy = inp.y - hy, r = Math.hypot(ddx, ddy);
        if (r > hs * .12) {
          const a = Math.atan2(ddy, ddx);
          if (pPrev !== null) {
            const d = wrapA(a - pPrev);
            if (Math.abs(d) < 1.2) {
              pAcc = sgn(d) !== sgn(pAcc) && Math.abs(pAcc) > .3 ? pAcc * .5 + d : pAcc + d; rot += d * .9;
              if (Math.abs(d) > .002) { lastAct = now; spinDir = sgn(d); spinV += (clamp(d / dtL, -8, 8) - spinV) * .25; if (!RM && rand() < .7) spark(inp.x, inp.y, -Math.sin(a) * spinDir * 260 * k + (rand() - .5) * 120, Math.cos(a) * spinDir * 260 * k + (rand() - .5) * 120, .3 + rand() * .4, 1, 1); }
              if (Math.abs(pAcc) >= 1.65 * Math.PI) { pAcc = 0; twist(false); }
            }
          }
          pPrev = a;
        } else pPrev = null;
      } else pPrev = null;
      if (twists && now - lastAct > 3500) { twists = 0; if (hintSet) { host.hint(null); hintSet = false; } }
    }
    const engaged = now - lastAct < 2600;

    /* spin / heat / ring visibility */
    const charging = brk && !brk.hit;
    let spinT = (.1 + (engaged ? .5 + 1.1 * twists : 0)) * spinDir, heatT = engaged ? .55 + .2 * twists : .26;
    if (charging) { spinT = (RM ? 3 : 11) * spinDir; heatT = 1.45; }
    if (RM) spinT *= .5;
    spinV += (spinT - spinV) * (1 - Math.exp(-dt * (charging ? 3 : 1.6)));
    heat += (heatT - heat) * (1 - Math.exp(-dt * 3)); kick = Math.max(0, kick - dt * 2.5);
    rot += spinV * dt; phi1 += (.25 + Math.abs(spinV) * .05) * dt; phi2 -= (.18 + Math.abs(spinV) * .04) * dt;
    const want = [1, 1, engaged && twists >= 1, twists >= 1, engaged, twists >= 1];
    for (let i = 0; i < 6; i++) {
      const on = brk ? !brk.hit : want[i];
      if (on && !(brk && brk.hit)) { rA[i] = Math.min(1, rA[i] + dt * 4); rTr[i] = Math.min(1, rTr[i] + dt * (charging ? 3.2 : i < 2 && !engaged ? .9 : 1.7)); }
      else if (!(brk && brk.hit)) { rA[i] = Math.max(0, rA[i] - dt * .9); if (rA[i] <= 0) rTr[i] = 0; }
    }

    /* the break timeline */
    if (brk) {
      brk.T += dt;
      if (!brk.hit) { if (brk.T >= brk.CH) impact(); }
      else {
        tI = brk.T - brk.CH;
        if (boom >= 0) { boom += dt; if (boom > .55) { boom = -1; for (let i = 0; i < 6; i++) { rA[i] = 0; rTr[i] = 0; } } }
        const f = brk.f;
        if (!f.fall && tI >= brk.FALL0 && !RM) { f.fall = 1; host.sfx('glass-crack', { vol: .55, rate: .72 }); }
        if (!f.heal && tI >= brk.HEAL0) { f.heal = 1; host.sfx('shimmer', { vol: .9, rate: .9 }); host.heroPulse(); host.flash('#ffb24a', .22, 500); host.unveil(0); }
        if (!f.cine && tI >= brk.HEAL0 + .6) { f.cine = 1; host.cinematic(false); }
        if (tI >= brk.END) endBreak();
      }
    }

    /* ----- draw: the mandala / rings (behind the box) ----- */
    const c = ctx;
    c.globalCompositeOperation = 'lighter';
    const e0 = heat * (1 + .5 * kick);
    const bscale = boom >= 0 ? 1 + .9 * (1 - Math.pow(1 - clamp(boom / .5, 0, 1), 3)) : charging ? 1 - .12 * sstep(0, brk.CH, brk.T) : 1;
    const bfade = boom >= 0 ? 1 - clamp(boom / .5, 0, 1) : 1;
    // the box glows
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const hp = .32 + .08 * Math.sin(now * .0021) + .35 * Math.min(1, heat - .26) + (charging ? .3 * sstep(0, brk.CH, brk.T) : 0);
    c.globalAlpha = clamp(hp, 0, 1) * fadeMul * (brk && brk.hit ? Math.max(.3, bfade) : 1); c.drawImage(halo, hx - hs * .82, hy - hs * .82, hs * 1.64, hs * 1.64);
    const flat = (i, R, sp) => { if (rA[i] > .005) drawRing(i, R * bscale, sp, 1, 0, e0 * rA[i] * bfade, rTr[i], 0); };
    flat(3, hs * RF[3], rot * RSP[3]); flat(2, hs * RF[2], rot * RSP[2]); flat(1, hs * RF[1], rot * RSP[1]); flat(0, hs * RF[0], rot * RSP[0]);
    const g1 = rA[4] > .005, g2 = rA[5] > .005;
    if (g1) drawRing(4, hs * RF[4] * bscale, rot * RSP[4], .3, phi1, e0 * rA[4] * bfade, rTr[4], -1);
    if (g2) drawRing(5, hs * RF[5] * bscale, rot * RSP[5], .42, phi2, e0 * rA[5] * bfade, rTr[5], -1);
    // tuck it all behind the box
    const er = eraser(); c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(er, hx * dpr - er.width / 2, hy * dpr - er.height / 2);
    c.globalCompositeOperation = 'lighter';
    if (g1) drawRing(4, hs * RF[4] * bscale, rot * RSP[4], .3, phi1, e0 * rA[4] * bfade, rTr[4], 1);
    if (g2) drawRing(5, hs * RF[5] * bscale, rot * RSP[5], .42, phi2, e0 * rA[5] * bfade, rTr[5], 1);

    // the hand's own sigil (affordance: it turns with your wrist)
    if (inp && inp.src === 'hand' && !brk) {
      const R = Math.max(30, (inp.palm || 90) * 1.05), roll = rollPrev ?? 0;
      ctx.save(); ringMat(c, inp.x, inp.y, R, roll * 1.5 + rot * .5, 1, 0); strokeRing(c, RINGS[0], R, .35 + .5 * Math.min(1, heat)); ctx.restore();
      if (engaged && rand() < .5) { const a = rand() * TAU; spark(inp.x + Math.cos(a) * R, inp.y + Math.sin(a) * R, -Math.sin(a) * spinDir * 200 * k, Math.cos(a) * spinDir * 200 * k, .3 + rand() * .3, 1, 1); }
    }
    for (let i = minis.length - 1; i >= 0; i--) {
      const m = minis[i]; m.t += dt; const p = m.t / .6; if (p >= 1) { minis.splice(i, 1); continue; }
      const R = (24 + 40 * (1 - Math.pow(1 - p, 3))) * k; ctx.save(); ringMat(c, m.x, m.y, R, rot + p * 2, 1, 0); strokeRing(c, RINGS[0], R, 1.1 * (1 - p)); ctx.restore();
    }

    /* emitters */
    if (!fading) {
      if (!brk && rand() < dt * (engaged ? 14 : 5)) { const i = rand() < .5 ? 0 : 1; ringPt(i, hs * RF[i], 0, 1, 0, rand() * TAU); twinkle(PX, PY, (5 + rand() * 6) * k); }
      const em = (charging ? 1400 : engaged ? 60 + 650 * clamp(Math.abs(spinV) / 4, 0, 1) * heat : 0) * (mobile ? .5 : 1) * (RM ? .3 : 1);
      let ne = em * dt; while (ne > 0) {
        if (ne < 1 && rand() > ne) break; ne -= 1;
        const which = rand(), a = rand() * TAU;
        if (charging) { // sparks spiral inward and lick off the racing rings
          const R = hs * (1.1 + rand() * .7); ringPt(0, R, 0, 1, 0, a);
          spark(PX, PY, (-Math.cos(a) * 500 - Math.sin(a) * spinDir * 700) * k, (-Math.sin(a) * 500 + Math.cos(a) * spinDir * 700) * k, .35 + rand() * .3, 1.2, 0);
          continue;
        }
        let i = 3, tc = 1, ph = 0, sp = rot * RSP[3];
        if (which < .25 && rA[4] > .5) { i = 4; tc = .3; ph = phi1; sp = rot * RSP[4]; } else if (which < .45 && rA[5] > .5) { i = 5; tc = .42; ph = phi2; sp = rot * RSP[5]; } else if (which < .7 && rA[2] > .5) { i = 2; sp = rot * RSP[2]; }
        const R = hs * RF[i]; ringPt(i, R, sp, tc, ph, a);
        const tx = -Math.sin(a + sp), ty = Math.cos(a + sp) * tc, cp = Math.cos(ph), spp = Math.sin(ph), dir = sgn(spinV * RSP[i]);
        const vt = Math.min(760, 140 + Math.abs(spinV * RSP[i]) * R * .22) * dir, out = 40 + rand() * 90;
        const vx = (tx * cp - ty * spp) * vt + (PX - hx) / R * out, vy = (tx * spp + ty * cp) * vt + (PY - hy) / R * out;
        spark(PX, PY, vx * (.75 + rand() * .4), vy * (.75 + rand() * .4) - 40 * k, .45 + rand() * .7, .9 + rand() * .4, 1);
      }
    }

    /* ----- the break: void, universes, shards, cracks ----- */
    if (brk && brk.hit) drawBreak(dt, k);
    else if (vDirty) { vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.clearRect(0, 0, cvV.width, cvV.height); vDirty = false; }

    /* ----- sparks and glints ----- */
    stepSparks(dt, k); drawSparks(c);
    drawTwinkles(c, dt);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  function stepSparks(dt, k) {
    const drag = Math.exp(-dt * 1.4), g = 720 * k, inward = brk && brk.hit && tI > (brk.FALL0 || 9) + .4;
    sAlive = 0;
    for (let i = 0; i < NS; i++) {
      if (LF[i] <= 0) continue; LF[i] -= dt; sAlive++;
      if (GR[i] < 0) { // drawn back into the box
        const ddx = hx - SX[i], ddy = hy - SY[i], d = Math.hypot(ddx, ddy) + 1, q = 1 - Math.exp(-dt * 4);
        VX[i] += ((ddx * 1100 - ddy * 700) / d * k - VX[i]) * q; VY[i] += ((ddy * 1100 + ddx * 700) / d * k - VY[i]) * q;
        if (d < hs * .14) LF[i] = Math.min(LF[i], .04);
      } else { VX[i] *= drag; VY[i] = VY[i] * drag + g * GR[i] * dt; }
      SX[i] += VX[i] * dt; SY[i] += VY[i] * dt;
    }
    if (inward && !fading && tI < brk.HEAL0 + .2) { // the loose spell spirals home
      const n = (mobile ? 90 : 220) * dt * 4; for (let j = 0; j < n; j++) { const a = rand() * TAU, R = Math.max(W, H) * (.45 + rand() * .4); spark(hx + Math.cos(a) * R, hy + Math.sin(a) * R, 0, 0, 1.4, 1.1, -1); }
    }
  }
  function drawSparks(c) {
    if (!sAlive) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (let b = 0; b < 3; b++) {
      c.beginPath(); let any = false;
      for (let i = 0; i < NS; i++) {
        if (LF[i] <= 0) continue; const ht = HT[i] * LF[i] / LM[i], bb = ht > .62 ? 0 : ht > .3 ? 1 : 2; if (bb !== b) continue;
        any = true; c.moveTo(SX[i], SY[i]); c.lineTo(SX[i] - VX[i] * .022 + .01, SY[i] - VY[i] * .022);
      }
      if (!any) continue;
      c.strokeStyle = SPC[b]; c.globalAlpha = .2 * fadeMul; c.lineWidth = 4.2; c.stroke();
      c.globalAlpha = fadeMul; c.lineWidth = b === 0 ? 1.5 : 1.15; c.stroke();
    }
  }
  function drawTwinkles(c, dt) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.beginPath(); let any = false;
    for (let i = 0; i < NT; i++) {
      if (TL[i] <= 0) continue; TL[i] -= dt; any = true;
      const p = 1 - TL[i] / TM[i], a = Math.sin(Math.PI * clamp(p, 0, 1)), L = TS[i] * a, d = L * .4;
      c.moveTo(TX[i] - L, TY[i]); c.lineTo(TX[i] + L, TY[i]); c.moveTo(TX[i], TY[i] - L); c.lineTo(TX[i], TY[i] + L);
      c.moveTo(TX[i] - d, TY[i] - d); c.lineTo(TX[i] + d, TY[i] + d); c.moveTo(TX[i] - d, TY[i] + d); c.lineTo(TX[i] + d, TY[i] - d);
    }
    if (!any) return;
    c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgb(255,190,90)'; c.globalAlpha = .3 * fadeMul; c.lineWidth = 3; c.stroke();
    c.strokeStyle = 'rgb(255,248,225)'; c.globalAlpha = .95 * fadeMul; c.lineWidth = 1; c.stroke();
  }

  function drawBreak(dt, k) {
    const b = brk, g = b.geo, c = ctx, v = vctx, vd = cvV.width / Math.max(1, W), t = tI;
    const healing = t >= b.HEAL0, hp = healing ? clamp((t - b.HEAL0) / (b.END - b.HEAL0 - .1), 0, 1) : 0;
    healR = healing ? g.R0 + (g.far - g.R0 + 80) * (hp < .5 ? 2 * hp * hp : 1 - Math.pow(-2 * hp + 2, 2) / 2) : -1;
    const G = 1700 * H / 900;
    // shard motion
    for (const sh of g.shards) {
      const q = clamp((t - sh.tAp) / .45, 0, 1), e = q > 0 ? backOut(q) : 0, wob = RM ? 0 : 1.3 * DEG;
      let heal = 1; if (RM && t > 2.2) heal = 1 - sstep(2.2, 2.9, t);
      sh.rx = (sh.rxT * e + Math.sin(t * 1.3 + sh.wob) * wob * e) * heal; sh.ry = (sh.ryT * e + Math.cos(t * 1.1 + sh.wob) * wob * e) * heal; sh.rz = sh.rzT * e * heal;
      sh.dx = sh.dxT * e * heal; sh.dy = sh.dyT * e * heal; sh.sc = 1 + (sh.scT - 1) * e * heal; sh.a = 1; sh.hole = 1;
      const tf = RM ? -1 : t - sh.tF;
      if (tf > 0) {
        if (!sh.fallen) {
          sh.fallen = true; const r = rand;
          sh.vx = Math.cos(sh.ra) * (80 + r() * 160) * k + (r() - .5) * 120; sh.vy = -(60 + r() * 220) * k; sh.wz = (r() - .5) * 5; sh.wx = (r() - .5) * 3.2; sh.wy = (r() - .5) * 3.2;
          if (!mobile) for (let j = 0; j < 10; j++) spark(sh.cx, sh.cy, (r() - .5) * 300, -r() * 200, .5 + r() * .4, .8, 1);
        }
        sh.dx += sh.vx * tf; sh.dy += sh.vy * tf + .5 * G * tf * tf; sh.rz += sh.wz * tf;
        sh.rx = clamp(sh.rx + sh.wx * tf, -1.2, 1.2); sh.ry = clamp(sh.ry + sh.wy * tf, -1.2, 1.2);
        sh.sc *= 1 - .3 * sstep(0, 1, tf); sh.a = 1 - sstep(.35, 1, tf); sh.hole = 1 - sstep(0, .3, tf);
      }
      sh.a *= fadeMul;
      prep(sh);
      const p = sh.poly, o = sh.pts; let pcx = 0, pcy = 0;
      for (let j = 0; j < sh.n; j++) { proj(sh, p[2 * j], p[2 * j + 1]); o[2 * j] = PX; o[2 * j + 1] = PY; pcx += PX; pcy += PY; }
      sh.pcx = pcx / sh.n; sh.pcy = pcy / sh.n;
      if (sh.el) {
        const vis = q > 0 || t > .05;
        sh.el.style.opacity = vis ? sh.a.toFixed(3) : '0';
        sh.el.style.transform = `translate(${sh.dx.toFixed(2)}px,${sh.dy.toFixed(2)}px) perspective(${PERS.toFixed(0)}px) rotateX(${sh.rx.toFixed(4)}rad) rotateY(${sh.ry.toFixed(4)}rad) rotateZ(${sh.rz.toFixed(4)}rad) scale(${sh.sc.toFixed(4)})`;
      }
    }

    /* the void layer: darkness between the shards, other universes inside some of them */
    v.setTransform(1, 0, 0, 1, 0, 0); v.clearRect(0, 0, cvV.width, cvV.height); vDirty = true;
    const voidA = sstep(0, .3, t) * fadeMul;
    if (voidA > 0) {
      v.globalCompositeOperation = 'source-over'; v.globalAlpha = voidA; v.fillStyle = '#030207'; v.fillRect(0, 0, cvV.width, cvV.height);
      if (UNI[4]) { v.globalAlpha = voidA * .9; v.drawImage(UNI[4], 0, 0, cvV.width, cvV.height); }
      if (vidOn && vid && !vid.ended && vid.readyState >= 2) {
        const vw = vid.videoWidth || 16, vh = vid.videoHeight || 9, sc = Math.max(cvV.width / vw, cvV.height / vh);
        v.globalCompositeOperation = 'screen'; v.globalAlpha = .85 * fadeMul; v.drawImage(vid, hx * vd - vw * sc / 2, hy * vd - vh * sc / 2, vw * sc, vh * sc); v.globalCompositeOperation = 'source-over';
      }
      v.setTransform(vd, 0, 0, vd, 0, 0);
      v.globalCompositeOperation = 'destination-out'; v.globalAlpha = 1;
      v.beginPath(); const hl = g.hole; for (let j = 0; j < hl.length; j += 2) { if (j) v.lineTo(hl[j], hl[j + 1]); else v.moveTo(hl[j], hl[j + 1]); } v.closePath(); v.fill();
      for (const sh of g.shards) { if (sh.kind !== 0 || sh.hole <= .003) continue; v.globalAlpha = sh.hole; v.beginPath(); polyPath(v, sh, 0); v.fill(); }
      v.globalCompositeOperation = 'source-over';
      for (const sh of g.shards) {
        if (sh.kind === 0 || sh.a <= .003) continue;
        const tex = sh.kind === 2 ? ECHO[sh.uni] : UNI[sh.uni]; if (!tex) continue;
        v.save(); v.beginPath(); polyPath(v, sh, 0); v.clip();
        v.globalAlpha = sh.a * Math.min(1, t / .25 + .2);
        const cz = sh._c[0] * sh.sc, sz = sh._c[1] * sh.sc, ox = sh.cx + sh.dx, oy = sh.cy + sh.dy;
        v.setTransform(cz * vd, sz * vd, -sz * vd, cz * vd, (ox - (cz * sh.cx - sz * sh.cy)) * vd, (oy - (sz * sh.cx + cz * sh.cy)) * vd);
        if (sh.kind === 2) { const S = hs * 1.2 * 1.07; v.drawImage(tex, hx - S / 2 + Math.cos(sh.ra) * hs * .05, hy - S / 2 + Math.sin(sh.ra) * hs * .05, S, S); }
        else v.drawImage(tex, 0, 0, W, H);
        v.restore();
      }
      if (healR > 0) {
        v.setTransform(vd, 0, 0, vd, 0, 0); v.globalCompositeOperation = 'destination-out'; v.globalAlpha = 1;
        const fe = Math.max(40, hs * .25), gr = v.createRadialGradient(hx, hy, Math.max(0, healR - fe), hx, hy, healR);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); v.fillStyle = gr; v.fillRect(0, 0, W, H);
        v.globalCompositeOperation = 'source-over';
      }
      v.globalAlpha = 1;
    }

    /* glass: sheen + shade (clipped per shard), bevel rims */
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const sh of g.shards) {
      if (sh.a <= .01 || t < sh.tAp) continue;
      const lit = clamp(.5 + (sh.ry * 1.6 - sh.rx * 1.2), 0, 1.4), shade = clamp(-(sh.ry * 1.2 - sh.rx * .9), 0, .6);
      c.save(); c.beginPath(); polyPath(c, sh, 0); c.clip();
      if (shade > .02) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = shade * .45 * sh.a; c.fillStyle = '#05030a'; c.fillRect(sh.pcx - sh.bw, sh.pcy - sh.bh, sh.bw * 2, sh.bh * 2); }
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = (.06 + .14 * lit) * sh.a;
      const L = Math.hypot(sh.bw, sh.bh) * 1.3, ang = sh.sheen + sh.rz, off = (sh.ry - sh.rx) * 2.2 * L;
      c.translate(sh.pcx, sh.pcy); c.rotate(ang); c.drawImage(sheen, -L / 2 + off, -L / 2, L, L);
      c.restore();
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'lighter';
    c.beginPath(); for (const sh of g.shards) { if (sh.a > .05 && t >= sh.tAp) polyPath(c, sh, 2.5); }
    c.strokeStyle = 'rgb(255,250,240)'; c.globalAlpha = .22 * fadeMul; c.lineWidth = 1; c.stroke();

    /* cracks: glowing golden fractures (shared edges drawn with each shard's transform) */
    const cI = (1.7 * Math.exp(-t * 2.4) + .55) * (healing ? 1 - hp : 1) * fadeMul;
    if (cI > .01) {
      const gk = clamp(hs / 600, .7, 1.3);
      // steady shards in one batch
      c.beginPath();
      for (const sh of g.shards) { if (sh.a < .999 * fadeMul && sh.fallen) continue; for (const e of sh.edges) edgePath(c, sh, e); }
      for (let p = 0; p < 3; p++) { const [w, a, col] = PASS[p]; c.lineWidth = p === 2 ? Math.max(1, 1.5 * gk) : w * 1.25 * gk; c.globalAlpha = clamp(a * cI * 1.3, 0, 1); c.strokeStyle = col; c.stroke(); }
      // falling shards one by one (their light dies with them)
      for (const sh of g.shards) {
        if (!(sh.fallen && sh.a < .999 * fadeMul) || sh.a < .02) continue;
        c.beginPath(); for (const e of sh.edges) edgePath(c, sh, e);
        for (let p = 1; p < 3; p++) { const [w, a, col] = PASS[p]; c.lineWidth = p === 2 ? 1.2 : w * gk; c.globalAlpha = clamp(a * cI * sh.a * 1.2, 0, 1); c.strokeStyle = col; c.stroke(); }
      }
      // sparks race along the growing fractures
      if (t < .6 && !RM) for (const row of g.spokes) for (const e of row) {
        const p = (t - e.t0) / e.dur; if (p <= 0 || p >= 1 || rand() > .5) continue;
        const Lp = p * e.L, cum = e.cum; let j = 1; while (j < cum.length - 1 && cum[j] < Lp) j++;
        spark(e.pts[2 * j], e.pts[2 * j + 1], (rand() - .5) * 220 * k, (rand() - .5) * 220 * k, .3 + rand() * .3, 1.2, .4);
      }
    }
    /* impact: shockwave + flare */
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (t < .6) {
      const p = t / .6, R = g.R0 + (g.far - g.R0) * (1 - Math.pow(1 - p, 3));
      c.globalCompositeOperation = 'lighter'; c.beginPath(); c.arc(hx, hy, R, 0, TAU);
      c.strokeStyle = 'rgb(255,170,70)'; c.globalAlpha = .45 * (1 - p) * fadeMul; c.lineWidth = 14 * (1 - p) + 2; c.stroke();
      c.strokeStyle = 'rgb(255,240,210)'; c.globalAlpha = .8 * (1 - p) * fadeMul; c.lineWidth = 1.5; c.stroke();
      const fa = Math.exp(-t * 6) * (RM ? .4 : 1) * fadeMul;
      if (fa > .01) {
        const fr = hs * 1.1, gr = c.createRadialGradient(hx, hy, 0, hx, hy, fr);
        gr.addColorStop(0, 'rgba(255,248,230,.9)'); gr.addColorStop(.25, 'rgba(255,190,90,.45)'); gr.addColorStop(1, 'rgba(255,110,30,0)');
        c.globalAlpha = fa; c.fillStyle = gr; c.fillRect(hx - fr, hy - fr, fr * 2, fr * 2);
        c.save(); c.translate(hx, hy); c.scale(6, .16); const g2 = c.createRadialGradient(0, 0, 0, 0, 0, hs * .5);
        g2.addColorStop(0, 'rgba(255,236,200,.85)'); g2.addColorStop(1, 'rgba(255,140,40,0)'); c.fillStyle = g2; c.globalAlpha = fa * .8; c.fillRect(-hs * .5, -hs * .5, hs, hs); c.restore();
      }
    }
    /* heal: a golden mandala sweeps out from the box and restores the page */
    if (healR > 0 && hp < 1) {
      const e = 1.3 * (1 - hp * .75);
      c.save(); ringMat(c, hx, hy, healR, rot, 1, 0); strokeRing(c, RINGS[0], healR, e); c.restore();
      c.save(); ringMat(c, hx, hy, healR * .9, -rot * 1.3, 1, 0); strokeRing(c, RINGS[3], healR * .9, e * .6); c.restore();
      if (!fading) for (let j = 0; j < (mobile ? 6 : 14); j++) { const a = rand() * TAU; spark(hx + Math.cos(a) * healR, hy + Math.sin(a) * healR, Math.cos(a) * 140 * k, Math.sin(a) * 140 * k, .3 + rand() * .4, 1, .3); }
    }
    c.globalAlpha = 1;
  }

  return {
    frame,
    event(ev) {
      if (dead || !ev) return false;
      switch (ev.type) {
        case 'clench': startBreak(); return true;
        case 'back': if (ev.repeat) return !!brk; startBreak(); return true;
        case 'tap': if (typeof ev.x === 'number') sparkAt(ev.x, ev.y, mobile ? 26 : 44); return true;
        default: return false;
      }
    },
    trigger() { startBreak(); },
    keepOpen() { return !!brk; },
    resize() { eras = null; },
    release() {
      fading = 1; host.hint(null);
      if (brk) { brk.geo?.shards.forEach((sh) => { if (sh.el) { sh.el.style.transition = 'opacity .4s'; sh.el.style.opacity = '0'; } }); }
      return 520;
    },
    destroy() {
      dead = true;
      clearShards(); brk = null;
      try { svg?.remove(); } catch {}
      try { if (vid) { vid.pause(); } } catch {}
      img.onload = null;
      try { vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.clearRect(0, 0, cvV.width, cvV.height); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); } catch {}
    },
  };
}
