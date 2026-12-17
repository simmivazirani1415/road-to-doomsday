// Road to Doomsday v5 power: "Thwip!", The Amazing Spider-Man (2012) mechanical web-shooter.
//
// Engineered web lines: fired from the wrist (hand) or from just below the frame (mouse / touch), they fly fast with a
// tapered tip, splat onto a page anchor (header, station, text block, screen edge) with a crisp geometric web, twang taut,
// then settle into a slight sag (Verlet rope). Hand-fired lines stay tethered to your wrist. Wave for a full-screen net;
// throw / swipe / flick-release to snap everything (lines whip and fall). One Canvas 2D layer, no per-frame allocations
// in the hot loops (typed arrays, transient objects only on events).

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const ease3 = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const backOut = (t, s) => { const u = t - 1; return u * u * ((s + 1) * u + s) + 1; };

const SUB = 1 / 120;               // physics substep (s)
const C_HALO = 'rgb(64,118,255)', C_GLOW = 'rgb(150,196,255)', C_CORE = 'rgb(236,244,255)', C_HOT = '#ffffff', C_SHADE = 'rgb(1,5,16)';

function sprite(size, paint) { const c = document.createElement('canvas'); c.width = c.height = size; paint(c.getContext('2d'), size / 2); return c; }

export default {
  name: 'Thwip!',
  label: 'Thwip',
  hint: { hand: 'Make the web-shooter sign, or wave', pointer: 'Click to thwip', touch: 'Tap to thwip' },
  sfx: ['thwip', 'web-splat', 'web-tear'],
  vfx: [],
  create(host) { return createWebShooter(host); },
};

function createWebShooter(host) {
  const cv = host.layer({ z: 'over' });
  const ctx = cv.getContext('2d');
  const reduced = !!host.reduced;
  let W = 0, H = 0, U = 1, mobile = false, NPTS = 24, ITER = 10, MAXL = 18, resized = true;
  function sizeUp() {
    W = host.W; H = host.H; mobile = !!host.mobile;
    U = clamp(Math.sqrt(W * H) / 1100, 0.62, 1.5);
    NPTS = mobile ? 18 : 24; ITER = mobile ? 8 : 10; MAXL = mobile ? 12 : 18;
    anc.t = -1; resized = true;
  }

  /* ---------- sprites ---------- */
  const GLOW = sprite(128, (g, r) => {
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.07, 'rgba(244,249,255,.92)');
    gr.addColorStop(0.22, 'rgba(170,206,255,.38)'); gr.addColorStop(0.5, 'rgba(84,134,255,.1)'); gr.addColorStop(1, 'rgba(40,80,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2);
  });
  const STAR = sprite(256, (g, r) => {
    g.globalCompositeOperation = 'lighter';
    const spike = (rot, len, thick, a) => {
      g.save(); g.translate(r, r); g.rotate(rot); g.scale(len, thick);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.18, `rgba(214,232,255,${a * 0.55})`); gr.addColorStop(1, 'rgba(120,170,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore();
    };
    spike(0, r, r * 0.028, 1); spike(Math.PI / 2, r, r * 0.028, 1);
    spike(Math.PI / 4, r * 0.42, r * 0.018, 0.45); spike(-Math.PI / 4, r * 0.42, r * 0.018, 0.45);
    const gr = g.createRadialGradient(r, r, 0, r, r, r * 0.2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(214,232,255,.5)'); gr.addColorStop(1, 'rgba(120,170,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2);
  });

  /* ---------- state ---------- */
  let T = 0, acc = 0, alive = true, releasing = false;
  const lines = [], splats = [], fx = [], queue = [];
  let net = null;
  let unveiled = false, lastActive = -1e9, lastShot = -1e9, shots = 0, hinted = false;
  // input snapshot
  const inp = { src: null, x: 0, y: 0, tx: 0, ty: 0, down: false, pose: null, wx: 0, wy: 0, hx: 0, hy: -1, palm: 90, vx: 0, vy: 0, has: false };
  let handT = -1e9, holding = false, nextRapid = 0, sawThwipEv = false, lastEvThwip = -1e9, lastPoseShot = -1e9, poseOn = false, poseT = 0, poseFired = false;
  let aimX = 0, aimY = 0, aimOk = false, aimKind = '', aimT = -1;
  let lastDrawn = false;
  const FX = new Float32Array(32), FY = new Float32Array(32), FW = new Float32Array(32);

  /* ---------- particles (droplets, fibres) ---------- */
  const PMAX = 640;
  const P = { x: new Float32Array(PMAX), y: new Float32Array(PMAX), vx: new Float32Array(PMAX), vy: new Float32Array(PMAX), life: new Float32Array(PMAX), max: new Float32Array(PMAX), w: new Float32Array(PMAX), drag: new Float32Array(PMAX), g: new Float32Array(PMAX), n: 0 };
  function spark(x, y, vx, vy, life, w, drag = 6, g = 0) {
    if (P.n >= PMAX) return; const i = P.n++;
    P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = life; P.max[i] = life; P.w[i] = w; P.drag[i] = drag; P.g[i] = g;
  }
  function burst(x, y, ang, spread, n, s0, s1, life, w, g = 0) {
    for (let k = 0; k < n; k++) { const a = ang + rnd(-spread, spread), s = rnd(s0, s1) * U; spark(x, y, Math.cos(a) * s, Math.sin(a) * s, life * rnd(0.6, 1.2), w * rnd(0.6, 1.2), rnd(5, 9), g); }
  }

  /* ---------- scheduling (no timers: everything runs from frame) ---------- */
  function later(d, fn) { queue.push({ t: T + d, fn }); }
  function runQueue() {
    for (let i = 0; i < queue.length; i++) { const q = queue[i]; if (T >= q.t) { queue.splice(i, 1); i--; q.fn(); } }
  }

  /* ---------- page anchors ---------- */
  const anc = { rects: [], circles: [], pill: null, t: -1 };
  function anchors(force) {
    if (!force && anc.t >= 0 && T - anc.t < 0.5) return anc;
    anc.t = T; anc.rects.length = 0; anc.circles.length = 0; anc.pill = null;
    const add = (el, kind) => {
      if (!el) return; const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return;
      anc.rects.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, kind });
    };
    try { add(document.querySelector('.hd'), 'header'); } catch {}
    try { (host.textBlocks() || []).forEach((el) => { if (!el.closest || !el.closest('.hd')) addText(el); }); } catch {}
    try { (host.stations() || []).forEach((s) => { if (s.x > -20 && s.x < W + 20 && s.y > -20 && s.y < H + 20) anc.circles.push({ x: s.x, y: s.y, r: s.r || 12 }); }); } catch {}
    try { const p = document.querySelector('.em-pill'); if (p) { const r = p.getBoundingClientRect(); if (r.width) anc.pill = { l: r.left - 12, t: r.top - 12, r: r.right + 12, b: r.bottom + 12 }; } } catch {}
    return anc;
  }
  // a text block's anchors are its real ink: each line of text, its logo image, its buttons (block boxes are mostly padding)
  let rg = null;
  function addText(el) {
    const before = anc.rects.length;
    try {
      rg = rg || document.createRange();
      const push = (r) => { if (r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W) anc.rects.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, kind: 'text' }); };
      el.querySelectorAll('img,svg,button,a').forEach((c) => push(c.getBoundingClientRect()));
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node, n = 0;
      while ((node = tw.nextNode()) && n < 14) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        rg.selectNodeContents(node); const rs = rg.getClientRects();
        for (let i = 0; i < rs.length && n < 14; i++, n++) push(rs[i]);
      }
    } catch {}
    if (anc.rects.length === before) add(el, 'text');
  }
  // keep splats off the "Built with Emergent" pill
  function avoidPill(hit) {
    const p = anc.pill; if (!p) return hit;
    if (hit.x > p.l && hit.x < p.r && hit.y > p.t && hit.y < p.b) { hit.x = p.r + 16 * U; hit.y = Math.max(hit.y, p.t + 10); }
    return hit;
  }
  const HIT = { x: 0, y: 0, kind: 'edge', t: 0 };
  // nearest anchor along a ray (screen edge, header, station, text block); minT ignores anything too close to the wrist
  function rayHit(ox, oy, dx, dy, minT, out = HIT) {
    const m = 5 * U; let best = Infinity, bx = 0, by = 0, kind = 'edge';
    let te = Infinity;
    if (dx > 1e-6) te = Math.min(te, (W - m - ox) / dx); else if (dx < -1e-6) te = Math.min(te, (m - ox) / dx);
    if (dy > 1e-6) te = Math.min(te, (H - m - oy) / dy); else if (dy < -1e-6) te = Math.min(te, (m - oy) / dy);
    if (te > 1 && te < 1e6) { best = te; bx = ox + dx * te; by = oy + dy * te; }
    else { best = Math.max(W, H) * 0.5; bx = clamp(ox + dx * best, m, W - m); by = clamp(oy + dy * best, m, H - m); }
    const A = anchors();
    for (const c of A.circles) {
      const fx = c.x - ox, fy = c.y - oy, tc = fx * dx + fy * dy; if (tc < minT) continue;
      const d2 = fx * fx + fy * fy - tc * tc, rr = c.r + 12 * U; if (d2 > rr * rr) continue;
      const t = tc - Math.sqrt(rr * rr - d2); if (t < best) { best = t; bx = c.x; by = c.y; kind = 'station'; }
    }
    for (const r of A.rects) {
      let t0 = -Infinity, t1 = Infinity;
      if (Math.abs(dx) < 1e-6) { if (ox < r.l || ox > r.r) continue; } else { let a = (r.l - ox) / dx, b = (r.r - ox) / dx; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (Math.abs(dy) < 1e-6) { if (oy < r.t || oy > r.b) continue; } else { let a = (r.t - oy) / dy, b = (r.b - oy) / dy; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (t0 > t1 || t0 < minT) continue; // missed, or the wrist is inside / too close
      if (t0 < best) { const ti = Math.min(t0 + 9 * U, (t0 + t1) / 2); best = t0; bx = ox + dx * ti; by = oy + dy * ti; kind = r.kind; }
    }
    out.x = bx; out.y = by; out.kind = kind; out.t = best;
    return avoidPill(out);
  }

  /* ---------- lines ---------- */
  function liveCount() { let n = 0; for (const L of lines) if (L.state === 'fly' || L.state === 'live') n++; return n; }
  function fire(ox, oy, tx, ty, o = {}) {
    if (releasing) return null;
    const n = NPTS, dx = tx - ox, dy = ty - oy, dist = Math.hypot(dx, dy) || 1;
    // cap: the oldest live line lets go of the shooter and drops
    if (liveCount() >= MAXL) { for (const L of lines) if (L.state === 'live') { cut(L); break; } }
    const L = {
      n, x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), py: new Float32Array(n),
      ox, oy, sx: ox, sy: oy, ax: tx, ay: ty, dx: dx / dist, dy: dy / dist, dist,
      tether: o.tether || 'fixed', state: 'fly', t: 0, dur: clamp(dist / 5600, 0.07, 0.19) * (reduced ? 1.3 : 1),
      rest: dist / (n - 1), slackTo: rnd(0.0025, 0.0045), age: 0, alpha: 1, w: o.w || 1, brk: -1, pinO: true, pinA: true,
      pulse: -1, fadeAt: Infinity, fadeDur: 1, unpinAt: Infinity, splat: null, kind: o.kind || 'edge', quiet: !!o.quiet, seed: Math.random() * 100,
    };
    lines.push(L);
    lastShot = T; lastActive = T; shots++;
    if (!unveiled) { unveiled = true; host.unveil(1, 520); }
    const pan = clamp((tx / W) * 2 - 1, -1, 1) * 0.55;
    host.sfx('thwip', { vol: o.quiet ? 0.5 : 0.85, rate: rnd(0.94, 1.1), pan });
    // muzzle: a tight discharge at the nozzle
    const a = Math.atan2(dy, dx);
    fx.push({ k: 'glow', x: ox, y: oy, t: 0, dur: 0.14, s: 46 * U, a: 0.9, ang: a, st: 1.8 });
    fx.push({ k: 'ring', x: ox + L.dx * 6 * U, y: oy + L.dy * 6 * U, t: 0, dur: 0.18, r0: 3 * U, r1: 20 * U, a: 0.65, w: 1.2 });
    burst(ox, oy, a, 0.22, mobile ? 4 : 6, 500, 1500, 0.13, 1.1);
    if (!hinted && shots >= 2) { hinted = true; host.hint(inp.src === 'hand' ? 'Flick to fire again · wave for a net · throw to snap' : (matchMedia('(hover: none)').matches ? 'Hold to rapid-fire · flick to snap them' : 'Hold to rapid-fire · fling to snap them')); }
    return L;
  }

  function land(L) {
    const n = L.n, x = L.x, y = L.y, px = L.px, py = L.py;
    const ox = L.ox, oy = L.oy, dx = L.ax - ox, dy = L.ay - oy, d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d, amp = rnd(150, 260) * U * (reduced ? 0.4 : 1) * SUB * (Math.random() < 0.5 ? -1 : 1);
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1), sn = Math.sin(Math.PI * s);
      x[i] = ox + dx * s; y[i] = oy + dy * s;
      px[i] = x[i] - nx * amp * sn; py[i] = y[i] - ny * amp * sn;
    }
    L.state = 'live'; L.age = 0; L.rest = d / (n - 1) * 0.997; L.pulse = 0;
    L.splat = makeSplat(L.ax, L.ay, Math.atan2(L.dy, L.dx), L.kind === 'station' ? 0.9 : 1);
    const pan = clamp((L.ax / W) * 2 - 1, -1, 1) * 0.6;
    host.sfx('web-splat', { vol: L.quiet ? 0.35 : 0.6, rate: rnd(0.92, 1.12), pan });
  }

  // let go of the shooter end: the line drops and hangs from its splat, then lets go and fades
  function cut(L, quick) {
    if (L.state === 'fly') { L.state = 'dead'; return; }
    if (L.state !== 'live') return;
    L.state = 'cut'; L.pinO = false;
    const n = L.n; for (let i = 0; i < n; i++) { const s = 1 - i / (n - 1); L.px[i] = L.x[i] - L.dx * 120 * U * SUB * s; L.py[i] = L.y[i] - L.dy * 120 * U * SUB * s; }
    L.unpinAt = T + (quick ? 0.25 : rnd(1.4, 2.0)); L.fadeAt = T + (quick ? 0.1 : 1.3); L.fadeDur = quick ? 0.6 : 1.1;
    if (L.splat) { L.splat.fadeAt = L.fadeAt + 0.2; L.splat.fadeDur = L.fadeDur; }
  }

  // tension snap: the line breaks, both halves whip back toward their ends and fall
  function snap(L) {
    if (L.state === 'fly') { L.state = 'dead'; return false; }
    if (L.state !== 'live' && L.state !== 'cut') return false;
    const n = L.n, x = L.x, y = L.y, k = Math.floor(rnd(0.3, 0.7) * (n - 1));
    L.state = 'snap'; L.brk = k; L.pinO = false;
    const rec = (reduced ? 900 : 2600) * U * SUB, kick = (reduced ? 120 : 700) * U * SUB;
    const tdx = L.dx, tdy = L.dy, side = Math.random() < 0.5 ? -1 : 1;
    for (let j = k + 1; j < n; j++) { // anchor side whips back toward the splat
      const f = 1 - (j - (k + 1)) / Math.max(1, n - 1 - (k + 1));
      L.px[j] = x[j] - tdx * rec * f * f + tdy * kick * f * side; L.py[j] = y[j] - tdy * rec * f * f - tdx * kick * f * side;
    }
    for (let i = 0; i <= k; i++) { // shooter side recoils toward the wrist and drops
      const f = i / Math.max(1, k);
      L.px[i] = x[i] + tdx * rec * 0.8 * f * f - tdy * kick * f * side; L.py[i] = y[i] + tdy * rec * 0.8 * f * f + tdx * kick * f * side;
    }
    L.unpinAt = T + rnd(0.28, 0.6); L.fadeAt = T + rnd(0.22, 0.4); L.fadeDur = 0.9;
    if (L.splat) { L.splat.fadeAt = L.unpinAt; L.splat.fadeDur = 0.5; L.splat.crack = T; }
    const bx = (x[k] + x[k + 1]) / 2, by = (y[k] + y[k + 1]) / 2;
    burst(bx, by, Math.atan2(tdy, tdx) + Math.PI / 2 * side, Math.PI, mobile ? 6 : 10, 200, 900, 0.35, 1, 900 * U);
    fx.push({ k: 'glow', x: bx, y: by, t: 0, dur: 0.2, s: 40 * U, a: 0.85, ang: 0, st: 1 });
    return true;
  }

  function snapAll(ev) {
    let any = false;
    for (const L of lines) { if (L.state === 'live' || L.state === 'cut' || L.state === 'fly') { const l = L; later(rnd(0, 0.07), () => snap(l)); any = true; } }
    if (net && net.state !== 'tear') { tearNet(net, false); any = true; }
    if (!any) return false;
    host.sfx('web-tear', { vol: 0.95, rate: rnd(0.95, 1.06) });
    if (lines.length > 4) later(0.05, () => host.sfx('web-tear', { vol: 0.5, rate: rnd(1.1, 1.25), pan: ev && ev.vx ? clamp(ev.vx / 2000, -0.6, 0.6) : 0 }));
    if (!reduced) host.shake(5, 320);
    holding = false; lastActive = T;
    return true;
  }

  /* ---------- splats: crisp geometric web patches ---------- */
  function makeSplat(x, y, ang, scale = 1) {
    const K = (mobile ? 10 : 12) + Math.floor(Math.random() * 3), R = 24 * U * scale * rnd(0.92, 1.1);
    const tip = new Float32Array(K * 2), len = new Float32Array(K), dir = new Float32Array(K * 2);
    const a0 = Math.random() * TAU, ca = Math.cos(ang), sa = Math.sin(ang);
    const SX = 1.24, SY = 0.8; // squashed along the line of flight
    const map = (lx, ly, o, i) => { lx *= SX; ly *= SY; o[i] = lx * ca - ly * sa; o[i + 1] = lx * sa + ly * ca; };
    for (let k = 0; k < K; k++) {
      const th = a0 + (k * TAU) / K + rnd(-0.12, 0.12);
      let l = R * rnd(0.55, 1.0); if (Math.random() < 0.22) l = R * rnd(1.2, 1.55); // a few long streamers
      len[k] = l; map(Math.cos(th), Math.sin(th), dir, k * 2); map(Math.cos(th) * l, Math.sin(th) * l, tip, k * 2);
    }
    // rings at absolute radii: a segment only spans two spokes that both reach it (crisp, but never icon-perfect)
    const rings = mobile ? [0.24, 0.46, 0.7] : [0.2, 0.38, 0.57, 0.78];
    const hub = new Float32Array(14); for (let k = 0; k < 7; k++) { const th = (k * TAU) / 7 + rnd(-0.2, 0.2), r = 4.2 * U * scale * rnd(0.7, 1.25); map(Math.cos(th) * r, Math.sin(th) * r, hub, k * 2); }
    const jit = new Float32Array(K), gap = new Uint8Array(K * rings.length);
    for (let k = 0; k < K; k++) jit[k] = rnd(0.86, 1.14);
    for (let i = 0; i < gap.length; i++) gap[i] = Math.random() < 0.14 ? 1 : 0;
    const S = { x, y, K, tip, len, dir, rings, hub, jit, gap, t: 0, alpha: 1, fadeAt: Infinity, fadeDur: 1, crack: -1, ang, R };
    splats.push(S);
    // impact: hot flash, crisp shock ring, fluid droplets thrown along the surface
    fx.push({ k: 'glow', x, y, t: 0, dur: 0.22, s: 90 * U * scale, a: 1, ang: 0, st: 1 });
    fx.push({ k: 'star', x, y, t: 0, dur: 0.26, s: 84 * U * scale, a: 0.9, ang: rnd(0, 1) });
    fx.push({ k: 'ring', x, y, t: 0, dur: 0.26, r0: 4 * U, r1: 44 * U * scale, a: 0.75, w: 1.3 });
    burst(x, y, ang + Math.PI, 1.9, mobile ? 7 : 11, 180, 700, 0.26, 1.1);
    return S;
  }

  /* ---------- the net (wave) ---------- */
  function launchNet(px, py) {
    if (releasing) return;
    if (net && net.state !== 'tear') tearNet(net, true);
    const cx = clamp(px, W * 0.3, W * 0.7), cy = clamp(py, H * 0.3, H * 0.62);
    const N = buildNet(cx, cy); N.state = 'charge'; N.t = 0; net = N;
    lastActive = T; lastShot = T;
    if (!unveiled) { unveiled = true; host.unveil(1, 520); }
    host.cinematic(true);
    // anticipation: fibres drawn in to the hub
    for (let k = 0; k < (mobile ? 10 : 16); k++) { const a = rnd(0, TAU), r = rnd(60, 140) * U; spark(cx + Math.cos(a) * r, cy + Math.sin(a) * r, -Math.cos(a) * r * 7, -Math.sin(a) * r * 7, 0.14, 1, 2); }
    host.sfx('thwip', { vol: 0.7, rate: 0.78 });
  }
  function buildNet(cx, cy) {
    const K = mobile ? 12 : 18, R = mobile ? 7 : 9, m = 4 * U;
    const corners = [[m, m], [W - m, m], [W - m, H - m], [m, H - m]].map(([x, y]) => ({ a: Math.atan2(y - cy, x - cx), x, y }));
    corners.sort((p, q) => p.a - q.a);
    // spread the other spokes over the gaps between the four corner spokes
    const spokes = [];
    const extra = K - 4, gaps = corners.map((c, i) => { const nx = corners[(i + 1) % 4].a + (i === 3 ? TAU : 0); return nx - c.a; });
    let given = 0; const per = gaps.map((g, i) => { const v = i < 3 ? Math.round((g / TAU) * extra) : extra - given; given += v; return v; });
    corners.forEach((c, i) => {
      spokes.push({ a: c.a, x: c.x, y: c.y, corner: true });
      for (let j = 1; j <= per[i]; j++) spokes.push({ a: c.a + (gaps[i] * j) / (per[i] + 1) + rnd(-0.04, 0.04), corner: false });
    });
    const out = { x: 0, y: 0, kind: '', t: 0 };
    for (const s of spokes) {
      if (s.corner) continue;
      const dx = Math.cos(s.a), dy = Math.sin(s.a);
      let te = Infinity; if (dx > 1e-6) te = Math.min(te, (W - m - cx) / dx); else if (dx < -1e-6) te = Math.min(te, (m - cx) / dx);
      if (dy > 1e-6) te = Math.min(te, (H - m - cy) / dy); else if (dy < -1e-6) te = Math.min(te, (m - cy) / dy);
      rayHit(cx, cy, dx, dy, te * 0.62, out); // the UI near the rim (header, rail, edge text) can hold a spoke
      s.x = out.x; s.y = out.y;
    }
    const Ks = spokes.length, nodes = 1 + Ks * R + Ks;
    const N = { K: Ks, R, n: nodes, x: new Float32Array(nodes), y: new Float32Array(nodes), px: new Float32Array(nodes), py: new Float32Array(nodes), bx: new Float32Array(nodes), by: new Float32Array(nodes), pin: new Uint8Array(nodes), cx, cy, alpha: 1, t: 0, state: 'charge', hold: 0 };
    const id = (k, r) => 1 + k * R + r, aid = (k) => 1 + Ks * R + k;
    N.bx[0] = cx; N.by[0] = cy;
    const fr = []; for (let r = 0; r < R; r++) fr.push(0.075 + 0.86 * Math.pow((r + 1) / R, 1.12));
    for (let k = 0; k < Ks; k++) {
      const s = spokes[k], j = rnd(-0.012, 0.012);
      for (let r = 0; r < R; r++) { const f = clamp(fr[r] + (r ? j : 0), 0.05, 0.97); N.bx[id(k, r)] = cx + (s.x - cx) * f; N.by[id(k, r)] = cy + (s.y - cy) * f; }
      N.bx[aid(k)] = s.x; N.by[aid(k)] = s.y; N.pin[aid(k)] = 1;
    }
    // constraints: spokes (hub > rings > anchor) and rings (around)
    const ca = [], cb = [], kind = [];
    for (let k = 0; k < Ks; k++) {
      ca.push(0); cb.push(id(k, 0)); kind.push(0);
      for (let r = 0; r < R - 1; r++) { ca.push(id(k, r)); cb.push(id(k, r + 1)); kind.push(0); }
      ca.push(id(k, R - 1)); cb.push(aid(k)); kind.push(0);
      for (let r = 0; r < R; r++) { ca.push(id(k, r)); cb.push(id((k + 1) % Ks, r)); kind.push(1); }
    }
    const nc = ca.length;
    N.nc = nc; N.ca = Int16Array.from(ca); N.cb = Int16Array.from(cb); N.kind = Uint8Array.from(kind); N.on = new Uint8Array(nc).fill(1); N.rest = new Float32Array(nc);
    for (let c = 0; c < nc; c++) { const a = N.ca[c], b = N.cb[c]; N.rest[c] = Math.hypot(N.bx[b] - N.bx[a], N.by[b] - N.by[a]) * 1.0015; }
    for (let i = 0; i < nodes; i++) { N.x[i] = N.px[i] = cx; N.y[i] = N.py[i] = cy; }
    N.spokes = spokes; N.splats = [];
    return N;
  }
  function netLaunchPose(N, e) {
    const cx = N.cx, cy = N.cy;
    for (let i = 0; i < N.n; i++) { const x = cx + (N.bx[i] - cx) * e, y = cy + (N.by[i] - cy) * e; N.px[i] = N.x[i]; N.py[i] = N.y[i]; N.x[i] = x; N.y[i] = y; }
  }
  function netImpact(N) {
    N.state = 'live'; N.t = 0;
    const cx = N.cx, cy = N.cy;
    for (let i = 0; i < N.n; i++) { N.x[i] = N.bx[i]; N.y[i] = N.by[i]; N.px[i] = cx + (N.bx[i] - cx) * 0.975; N.py[i] = cy + (N.by[i] - cy) * 0.975; }
    const md = Math.hypot(W, H) * 0.5;
    N.spokes.forEach((s, k) => {
      const d = Math.hypot(s.x - cx, s.y - cy);
      later((d / md) * 0.05, () => { if (net === N && N.state === 'live') N.splats.push(makeSplat(s.x, s.y, Math.atan2(s.y - cy, s.x - cx), s.corner ? 1.25 : 1)); });
    });
    host.sfx('web-splat', { vol: 1, rate: 0.82 });
    later(0.04, () => host.sfx('web-splat', { vol: 0.6, rate: 1.05, pan: -0.4 }));
    later(0.07, () => host.sfx('web-splat', { vol: 0.6, rate: 0.95, pan: 0.4 }));
    if (!reduced) { host.flash('#dce9ff', 0.22, 320); host.shake(9, 460); }
    host.heroPulse();
    later(1.6, () => host.cinematic(false));
  }
  function tearNet(N, quiet) {
    if (N.state === 'tear') return;
    const wasLive = N.state === 'live';
    N.state = 'tear'; N.t = 0; host.cinematic(false);
    if (!wasLive) { N.alpha = 0; return; }
    const cx = N.x[0], cy = N.y[0], kick = (reduced ? 200 : 900) * U * SUB;
    for (let c = 0; c < N.nc; c++) { const a = N.ca[c]; const near = a === 0 || (a - 1) % N.R < 2; if (Math.random() < (near ? 0.75 : 0.32)) N.on[c] = 0; }
    for (let i = 0; i < N.n; i++) {
      if (N.pin[i] && Math.random() < 0.7) N.pin[i] = 0;
      if (N.pin[i]) continue;
      const dx = N.x[i] - cx, dy = N.y[i] - cy, d = Math.hypot(dx, dy) || 1, s = rnd(0.4, 1);
      N.px[i] = N.x[i] - (dx / d) * kick * s; N.py[i] = N.y[i] - (dy / d) * kick * s + kick * 0.2;
    }
    later(rnd(0.3, 0.6), () => { for (let i = 0; i < N.n; i++) N.pin[i] = 0; });
    N.splats.forEach((S) => { S.fadeAt = T + rnd(0.2, 0.5); S.fadeDur = 0.6; S.crack = T; });
    for (let k = 0; k < (mobile ? 10 : 18); k++) { const i = 1 + Math.floor(Math.random() * (N.n - 1)); burst(N.x[i], N.y[i], rnd(0, TAU), Math.PI, 2, 200, 700, 0.35, 1, 900 * U); }
    if (quiet) host.sfx('web-tear', { vol: 0.5, rate: 1.15 });
  }

  /* ---------- physics ---------- */
  function stepLine(L, h) {
    const n = L.n, x = L.x, y = L.y, px = L.px, py = L.py;
    const live = L.state === 'live';
    const g = (live ? 760 : 1500) * U * h * h, damp = live ? 0.993 : 0.985;
    if (live) {
      L.age += h;
      const d = Math.hypot(L.ax - L.ox, L.ay - L.oy);
      const slack = lerp(-0.003, L.slackTo, smooth(0.05, 0.42, L.age)); // taut on impact, then it settles into a slight sag
      const target = (d * (1 + slack)) / (n - 1);
      L.rest += (target - L.rest) * Math.min(1, h * 14);
    }
    for (let i = 0; i < n; i++) {
      const vx = (x[i] - px[i]) * damp, vy = (y[i] - py[i]) * damp;
      px[i] = x[i]; py[i] = y[i]; x[i] += vx; y[i] += vy + g;
    }
    const r = L.rest, brk = L.brk;
    for (let it = 0; it < ITER; it++) {
      if (L.pinO) { x[0] = L.ox; y[0] = L.oy; }
      if (L.pinA) { x[n - 1] = L.ax; y[n - 1] = L.ay; }
      for (let i = 0; i < n - 1; i++) {
        if (i === brk) continue;
        const dx = x[i + 1] - x[i], dy = y[i + 1] - y[i], dd = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        const wa = i === 0 && L.pinO ? 0 : 1, wb = i + 1 === n - 1 && L.pinA ? 0 : 1, ws = wa + wb; if (!ws) continue;
        const f = (dd - r) / dd / ws;
        x[i] += dx * f * wa; y[i] += dy * f * wa; x[i + 1] -= dx * f * wb; y[i + 1] -= dy * f * wb;
      }
    }
    if (L.pinO) { x[0] = L.ox; y[0] = L.oy; }
    if (L.pinA) { x[n - 1] = L.ax; y[n - 1] = L.ay; }
  }
  function stepNet(N, h) {
    const n = N.n, x = N.x, y = N.y, px = N.px, py = N.py, pin = N.pin;
    const tear = N.state === 'tear', g = (tear ? 1400 : 240) * U * h * h, damp = tear ? 0.986 : 0.988;
    for (let i = 0; i < n; i++) {
      if (pin[i]) { x[i] = px[i] = N.bx[i]; y[i] = py[i] = N.by[i]; continue; }
      const vx = (x[i] - px[i]) * damp, vy = (y[i] - py[i]) * damp;
      px[i] = x[i]; py[i] = y[i]; x[i] += vx; y[i] += vy + g;
    }
    // the hand / pointer presses into the net
    if (!tear && inp.src) {
      const qx = inp.src === 'hand' ? inp.tx : inp.x, qy = inp.src === 'hand' ? inp.ty : inp.y, RR = 80 * U;
      for (let i = 0; i < n; i++) {
        if (pin[i]) continue; const dx = x[i] - qx, dy = y[i] - qy, d2 = dx * dx + dy * dy; if (d2 > RR * RR) continue;
        const d = Math.sqrt(d2) || 1, f = (1 - d / RR);
        if (inp.down) { x[i] -= dx * f * 0.18; y[i] -= dy * f * 0.18; } else { x[i] += (dx / d) * f * f * 2.2 * U; y[i] += (dy / d) * f * f * 2.2 * U; }
      }
    }
    const it = mobile ? 6 : 8, ca = N.ca, cb = N.cb, rest = N.rest, on = N.on, nc = N.nc;
    for (let k = 0; k < it; k++) {
      for (let c = 0; c < nc; c++) {
        if (!on[c]) continue; const a = ca[c], b = cb[c];
        const dx = x[b] - x[a], dy = y[b] - y[a], dd = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        const wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1, ws = wa + wb; if (!ws) continue;
        const f = ((dd - rest[c]) / dd / ws) * 0.95;
        x[a] += dx * f * wa; y[a] += dy * f * wa; x[b] -= dx * f * wb; y[b] -= dy * f * wb;
      }
    }
  }

  /* ---------- input ---------- */
  function readInput(input) {
    inp.src = input.src; inp.x = input.x; inp.y = input.y; inp.down = !!input.down; inp.pose = input.pose;
    inp.tx = input.tip ? input.tip.x : input.x; inp.ty = input.tip ? input.tip.y : input.y;
    inp.vx = input.vx || 0; inp.vy = input.vy || 0; inp.palm = input.palm || 90;
    inp.has = false;
    if (input.src === 'hand') {
      handT = T;
      const lm = input.lm;
      if (lm && lm[0]) {
        inp.wx = lm[0].x; inp.wy = lm[0].y;
        const m = lm[9] || lm[5]; if (m) { const dx = m.x - lm[0].x, dy = m.y - lm[0].y, d = Math.hypot(dx, dy); if (d > 1) { inp.hx = dx / d; inp.hy = dy / d; } }
      } else {
        inp.wx = input.x; inp.wy = input.y + inp.palm * 0.62;
        const dx = inp.tx - inp.wx, dy = inp.ty - inp.wy, d = Math.hypot(dx, dy); if (d > 1) { inp.hx = dx / d; inp.hy = dy / d; } else { inp.hx = 0; inp.hy = -1; }
      }
      inp.has = true;
    }
  }
  function shooterOrigin(o) { // bottom-centre, just below the frame (the visitor's own wrist)
    o.x = W / 2 + rnd(-0.035, 0.035) * W; o.y = H + 14 * U; return o;
  }
  const ORG = { x: 0, y: 0 };
  function fireHand(dx, dy) {
    const d = Math.hypot(dx, dy); if (d < 1e-3) { dx = inp.hx; dy = inp.hy; } else { dx /= d; dy /= d; }
    const ox = inp.has || T - handT < 0.3 ? inp.wx : W / 2, oy = inp.has || T - handT < 0.3 ? inp.wy : H + 14 * U;
    const hit = rayHit(ox, oy, dx, dy, 90 * U);
    return fire(ox, oy, hit.x, hit.y, { tether: inp.has ? 'hand' : 'fixed', kind: hit.kind });
  }
  function firePointer(x, y, quiet) {
    shooterOrigin(ORG);
    let tx = x, ty = y, kind = 'point';
    const A = anchors(); for (const c of A.circles) if (Math.hypot(c.x - x, c.y - y) < c.r + 10 * U) { tx = c.x; ty = c.y; kind = 'station'; break; }
    const hit = avoidPill({ x: tx, y: ty });
    return fire(ORG.x, ORG.y, hit.x, hit.y, { tether: 'fixed', kind, quiet });
  }
  function fireThree() {
    const A = anchors(true);
    const hand = inp.has;
    const ox = hand ? inp.wx : W / 2, oy = hand ? inp.wy : H + 14 * U;
    const cand = [];
    A.circles.forEach((c) => cand.push({ x: c.x, y: c.y, kind: 'station' }));
    A.rects.forEach((r) => {
      if (r.kind === 'header') { for (let i = 0; i < 3; i++) cand.push({ x: rnd(r.l + (r.r - r.l) * 0.25, r.r - 30), y: r.b - 10 * U, kind: 'header' }); }
      else cand.push({ x: rnd(r.l + 10, Math.min(r.r - 10, r.l + 260 * U)), y: rnd(r.t + 4, r.b - 4), kind: 'text' });
    });
    const m = 6 * U;
    cand.push({ x: m, y: rnd(0.12, 0.5) * H, kind: 'edge' }, { x: W - m, y: rnd(0.12, 0.5) * H, kind: 'edge' }, { x: rnd(0.55, 0.9) * W, y: m, kind: 'edge' }, { x: m, y: m, kind: 'edge' }, { x: W - m, y: m, kind: 'edge' });
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const s = cand[i]; cand[i] = cand[j]; cand[j] = s; }
    const pick = [], minD = Math.min(W, H) * 0.28;
    for (const c of cand) {
      avoidPill(c);
      if (c.y > oy - 40 * U && c.kind !== 'station') continue;
      if (Math.hypot(c.x - ox, c.y - oy) < minD) continue;
      const a = Math.atan2(c.y - oy, c.x - ox);
      if (pick.some((p) => Math.abs(Math.atan2(Math.sin(p.a - a), Math.cos(p.a - a))) < 0.3)) continue;
      c.a = a; pick.push(c); if (pick.length === 3) break;
    }
    pick.sort((p, q) => p.a - q.a);
    if (Math.random() < 0.5) pick.reverse();
    pick.forEach((c, i) => later(i * 0.095, () => {
      if (hand && inp.has) fire(inp.wx, inp.wy, c.x, c.y, { tether: 'hand', kind: c.kind });
      else { shooterOrigin(ORG); fire(ORG.x, ORG.y, c.x, c.y, { tether: 'fixed', kind: c.kind }); }
    }));
  }

  /* ---------- drawing ---------- */
  function trace(x, y, i0, i1) {
    ctx.moveTo(x[i0], y[i0]);
    if (i1 - i0 < 2) { ctx.lineTo(x[i1], y[i1]); return; }
    for (let i = i0 + 1; i < i1; i++) ctx.quadraticCurveTo(x[i], y[i], (x[i] + x[i + 1]) * 0.5, (y[i] + y[i + 1]) * 0.5);
    ctx.lineTo(x[i1], y[i1]);
  }
  // stroke the current path as an engineered web line: soft shade, blue halo, glow, bright core, white-hot centre
  function passes(a, w) {
    if (a <= 0.003) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.24 * a; ctx.strokeStyle = C_SHADE; ctx.lineWidth = 4.6 * U * w; ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.085 * a; ctx.strokeStyle = C_HALO; ctx.lineWidth = 14 * U * w; ctx.stroke();
    ctx.globalAlpha = 0.24 * a; ctx.strokeStyle = C_GLOW; ctx.lineWidth = 5 * U * w; ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.96 * a; ctx.strokeStyle = C_CORE; ctx.lineWidth = 2.05 * U * w; ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.9 * a; ctx.strokeStyle = C_HOT; ctx.lineWidth = 0.9 * U * w; ctx.stroke();
  }
  function ribbon(n, scale) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1, tx = FX[i1] - FX[i0], ty = FY[i1] - FY[i0], l = Math.hypot(tx, ty) || 1, hw = FW[i] * scale * 0.5;
      const X = FX[i] - (ty / l) * hw, Y = FY[i] + (tx / l) * hw; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    for (let i = n - 1; i >= 0; i--) {
      const i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1, tx = FX[i1] - FX[i0], ty = FY[i1] - FY[i0], l = Math.hypot(tx, ty) || 1, hw = FW[i] * scale * 0.5;
      ctx.lineTo(FX[i] + (ty / l) * hw, FY[i] - (tx / l) * hw);
    }
    ctx.closePath(); ctx.fill();
  }
  function drawFlight(L) {
    const p = clamp(L.t / L.dur), e = 1 - Math.pow(1 - p, 1.35);
    const hx = L.sx + (L.ax - L.sx) * e, hy = L.sy + (L.ay - L.sy) * e;
    const ox = L.ox, oy = L.oy, dx = hx - ox, dy = hy - oy, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    const n = 20, amp = (reduced ? 1 : 4.5) * U * (1 - p);
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1), off = amp * Math.sin(Math.PI * s) * Math.sin(s * 7 - T * 70 + L.seed);
      FX[i] = ox + dx * s + nx * off; FY[i] = oy + dy * s + ny * off;
      FW[i] = 2.05 * U * (1 - 0.3 * s) * (s > 0.72 ? Math.pow(1 - (s - 0.72) / 0.28, 0.8) : 1) + 0.05;
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.08; ctx.fillStyle = C_HALO; ribbon(n, 7);
    ctx.globalAlpha = 0.24; ctx.fillStyle = C_GLOW; ribbon(n, 2.6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1; ctx.fillStyle = C_CORE; ribbon(n, 1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.9; ctx.fillStyle = C_HOT; ribbon(n, 0.45);
    // the bolus: a hot, motion-stretched tip
    const ang = Math.atan2(L.ay - L.sy, L.ax - L.sx);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
    ctx.globalAlpha = 1; ctx.drawImage(GLOW, -150 * U, -16 * U, 170 * U, 32 * U);   // motion-stretched trail
    ctx.drawImage(GLOW, -30 * U, -16 * U, 50 * U, 32 * U); ctx.drawImage(GLOW, -12 * U, -8 * U, 20 * U, 16 * U); ctx.drawImage(GLOW, -6 * U, -4 * U, 10 * U, 8 * U);
    ctx.globalAlpha = 0.85; ctx.drawImage(STAR, -34 * U, -34 * U, 68 * U, 68 * U);
    ctx.restore();
  }
  function drawLine(L) {
    if (L.state === 'fly') { drawFlight(L); return; }
    const a = L.alpha; if (a <= 0) return;
    ctx.beginPath();
    if (L.brk < 0) trace(L.x, L.y, 0, L.n - 1); else { trace(L.x, L.y, 0, L.brk); trace(L.x, L.y, L.brk + 1, L.n - 1); }
    const tens = L.state === 'live' ? 1 + 0.5 * (1 - smooth(0, 0.35, L.age)) : 1;
    passes(a, L.w * (L.state === 'live' ? 1 : 0.9) * (tens > 1 ? 1 + (tens - 1) * 0.25 : 1));
    // tension pulse: a bright bead racing from the splat back to the shooter as the line goes taut
    if (L.pulse >= 0 && L.pulse < 1) {
      const u = (1 - L.pulse) * (L.n - 1), i = Math.min(L.n - 2, Math.floor(u)), f = u - i;
      const x = lerp(L.x[i], L.x[i + 1], f), y = lerp(L.y[i], L.y[i + 1], f), ang = Math.atan2(L.y[i + 1] - L.y[i], L.x[i + 1] - L.x[i]);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.75 * (1 - L.pulse * 0.5) * a; ctx.drawImage(GLOW, -40 * U, -7 * U, 80 * U, 14 * U);
      ctx.restore();
    }
  }
  function splatGrow(S) { return reduced ? ease3(clamp(S.t / 0.12)) : Math.max(0.05, backOut(clamp(S.t / 0.1), 2.0)); }
  function splatPath(S) {
    const t = S.t, g = splatGrow(S);
    const x0 = S.x, y0 = S.y, K = S.K, tip = S.tip, len = S.len, dir = S.dir, R = S.R;
    const cr = S.crack >= 0 ? 1 + clamp((T - S.crack) / 0.5) * 0.35 : 1; // cracked splats burst open as they fade
    for (let k = 0; k < K; k++) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + tip[k * 2] * g * cr, y0 + tip[k * 2 + 1] * g * cr); }
    for (let r = 0; r < S.rings.length; r++) {
      const ra = clamp((t - 0.025 - r * 0.018) / 0.05); if (ra <= 0) continue;
      const rad = S.rings[r] * R, f = g * cr * lerp(0.55, 1, ra), jit = S.jit;
      for (let k = 0; k < K; k++) {
        if (S.gap[r * K + k]) continue;
        const k2 = (k + 1) % K, r1 = rad * jit[k], r2 = rad * jit[k2]; if (len[k] < r1 || len[k2] < r2) continue;
        ctx.moveTo(x0 + dir[k * 2] * r1 * f, y0 + dir[k * 2 + 1] * r1 * f); ctx.lineTo(x0 + dir[k2 * 2] * r2 * f, y0 + dir[k2 * 2 + 1] * r2 * f);
      }
    }
  }
  function splatHub(S) {
    const a = S.alpha, g = splatGrow(S), x0 = S.x, y0 = S.y;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6 * a; const hs = 30 * U * g; ctx.drawImage(GLOW, x0 - hs / 2, y0 - hs / 2, hs, hs);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.96 * a; ctx.fillStyle = C_CORE;
    const hb = S.hub; ctx.beginPath(); ctx.moveTo(x0 + hb[0] * g, y0 + hb[1] * g); for (let k = 1; k < 7; k++) ctx.lineTo(x0 + hb[k * 2] * g, y0 + hb[k * 2 + 1] * g); ctx.closePath(); ctx.fill();
  }
  // settled splats share one path (5 strokes in all); growing / fading ones are drawn on their own
  function drawSplats() {
    let any = false;
    ctx.beginPath();
    for (const S of splats) if (S.alpha >= 1 && S.t > 0.2 && S.crack < 0) { splatPath(S); any = true; }
    if (any) passes(1, 0.62);
    for (const S of splats) {
      if (S.alpha <= 0) continue;
      if (!(S.alpha >= 1 && S.t > 0.2 && S.crack < 0)) { ctx.beginPath(); splatPath(S); passes(S.alpha, 0.62); }
      splatHub(S);
    }
  }
  function drawNet(N) {
    const a = N.alpha; if (a <= 0) return;
    const x = N.x, y = N.y, on = N.on, ca = N.ca, cb = N.cb, kind = N.kind, nc = N.nc;
    let e = 1;
    if (N.state === 'launch') e = clamp(N.t / N.dur);
    const hx = x[0], hy = y[0], bow = N.state === 'tear' ? 0 : 0.05;
    // spokes
    ctx.beginPath();
    for (let c = 0; c < nc; c++) { if (!on[c] || kind[c]) continue; ctx.moveTo(x[ca[c]], y[ca[c]]); ctx.lineTo(x[cb[c]], y[cb[c]]); }
    passes(a * (0.55 + 0.45 * e), 0.86);
    // rings: each thread bows a touch toward the hub, like a real orb web under tension
    ctx.beginPath();
    for (let c = 0; c < nc; c++) {
      if (!on[c] || !kind[c]) continue; const A = ca[c], B = cb[c];
      const mx = (x[A] + x[B]) * 0.5, my = (y[A] + y[B]) * 0.5;
      ctx.moveTo(x[A], y[A]); if (bow) ctx.quadraticCurveTo(mx + (hx - mx) * bow, my + (hy - my) * bow, x[B], y[B]); else ctx.lineTo(x[B], y[B]);
    }
    passes(a * (0.5 + 0.5 * e), 0.7);
    if (N.state !== 'tear') {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8 * a; const s = 54 * U; ctx.drawImage(GLOW, hx - s / 2, hy - s / 2, s, s);
    }
  }
  function drawCharge(N) {
    const p = clamp(N.t / N.dur), s = (30 + 90 * p) * U;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.4 + 0.6 * p; ctx.drawImage(GLOW, N.cx - s / 2, N.cy - s / 2, s, s);
    const st = (40 + 140 * p) * U; ctx.save(); ctx.translate(N.cx, N.cy); ctx.rotate(p * 0.8);
    ctx.globalAlpha = 0.7 * p; ctx.drawImage(STAR, -st / 2, -st / 2, st, st); ctx.restore();
  }
  function drawFx() {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], p = clamp(f.t / f.dur);
      if (f.k === 'glow') {
        const s = f.s * (0.6 + 0.6 * ease3(p)), al = f.a * (1 - p) * (1 - p);
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.ang); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = al;
        ctx.drawImage(GLOW, -s * f.st / 2, -s / 2, s * f.st, s); ctx.restore();
      } else if (f.k === 'star') {
        const s = f.s * (0.4 + 0.8 * ease3(p)), al = f.a * (1 - p);
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.ang + p * 0.3); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = al;
        ctx.drawImage(STAR, -s / 2, -s / 2, s, s); ctx.restore();
      } else if (f.k === 'ring') {
        const r = lerp(f.r0, f.r1, ease3(p)), al = f.a * (1 - p);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = al; ctx.strokeStyle = C_GLOW; ctx.lineWidth = f.w * U * (1.6 - p);
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke();
      }
    }
  }
  function drawSparks() {
    if (!P.n) return;
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = C_CORE; ctx.lineCap = 'round';
    for (let i = 0; i < P.n; i++) {
      const l = P.life[i] / P.max[i], k = 0.016;
      ctx.globalAlpha = Math.min(1, l * 1.4); ctx.lineWidth = P.w[i] * U;
      ctx.beginPath(); ctx.moveTo(P.x[i], P.y[i]); ctx.lineTo(P.x[i] - P.vx[i] * k, P.y[i] - P.vy[i] * k); ctx.stroke();
    }
  }
  // idle: a soft glint on the artifact's nozzle and a targeting reticle at the hand / pointer
  function drawIdle() {
    let drew = false;
    const h = host.hero();
    if (h && h.s > 0 && !releasing) {
      const nx = h.x + 0.262 * h.s, ny = h.y + 0.012 * h.s, per = 3.4, ph = (T % per) / per;
      if (ph < 0.26) {
        const p = ph / 0.26, s = h.s * 0.2 * Math.sin(Math.PI * p), al = Math.sin(Math.PI * p);
        ctx.save(); ctx.translate(nx, ny); ctx.rotate(0.2 + p * 0.5); ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = al; ctx.drawImage(STAR, -s / 2, -s / 2, s, s); ctx.restore();
        ctx.globalAlpha = 0.6 * al; const g = h.s * 0.1; ctx.drawImage(GLOW, nx - g / 2, ny - g / 2, g, g);
        const rp = clamp((p - 0.15) / 0.85);
        if (rp > 0) { ctx.globalAlpha = 0.45 * (1 - rp); ctx.strokeStyle = C_GLOW; ctx.lineWidth = 1.1 * U; ctx.beginPath(); ctx.arc(nx, ny, h.s * (0.012 + 0.07 * ease3(rp)), 0, TAU); ctx.stroke(); }
        drew = true;
      }
    }
    if (releasing) return drew;
    if (inp.src === 'pointer') {
      reticle(inp.x, inp.y, inp.down ? 0.7 : 1, holding ? 6 : 0.6, inp.down ? 0.8 : 0.62);
      drew = true;
    } else if (inp.src === 'hand') {
      const lock = inp.pose === 'thwip';
      reticle(inp.wx, inp.wy, lock ? 0.72 : 1, lock ? 2.4 : 0.6, lock ? 0.85 : 0.45);
      if (lock) {
        if (aimT < 0 || T - aimT > 0.05) { aimT = T; const hdx = inp.hx, hdy = inp.hy; const r = rayHit(inp.wx, inp.wy, hdx, hdy, 90 * U); aimX = r.x; aimY = r.y; aimKind = r.kind; aimOk = true; }
        if (aimOk) {
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.32; ctx.strokeStyle = C_GLOW; ctx.lineWidth = 1 * U;
          ctx.setLineDash([2 * U, 7 * U]); ctx.lineDashOffset = -T * 60 * U;
          ctx.beginPath(); ctx.moveTo(inp.wx + inp.hx * 18 * U, inp.wy + inp.hy * 18 * U); ctx.lineTo(aimX, aimY); ctx.stroke(); ctx.setLineDash([]);
          brackets(aimX, aimY, (12 + 2 * Math.sin(T * 9)) * U, 0.8);
        }
      }
      drew = true;
    }
    return drew;
  }
  function reticle(x, y, sc, spin, al) {
    const r = 13 * U * sc, rot = T * spin;
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = C_CORE; ctx.lineWidth = 1.1 * U; ctx.globalAlpha = al;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) { const a0 = rot + (k * TAU) / 4 + 0.32, a1 = a0 + TAU / 4 - 0.64; ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r); ctx.arc(x, y, r, a0, a1); }
    for (let k = 0; k < 4; k++) { const a = rot + (k * TAU) / 4; ctx.moveTo(x + Math.cos(a) * (r + 3 * U), y + Math.sin(a) * (r + 3 * U)); ctx.lineTo(x + Math.cos(a) * (r + 7 * U), y + Math.sin(a) * (r + 7 * U)); }
    ctx.stroke();
    const tw = 0.75 + 0.25 * Math.sin(T * 5.3), s = 30 * U * sc * tw;
    ctx.globalAlpha = al * 0.9; ctx.drawImage(STAR, x - s / 2, y - s / 2, s, s);
  }
  function brackets(x, y, r, al) {
    const l = r * 0.55;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = al; ctx.strokeStyle = C_CORE; ctx.lineWidth = 1.2 * U;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) { const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1; ctx.moveTo(x + sx * r, y + sy * (r - l)); ctx.lineTo(x + sx * r, y + sy * r); ctx.lineTo(x + sx * (r - l), y + sy * r); }
    ctx.stroke();
  }

  /* ---------- per frame ---------- */
  function update(dt, input) {
    readInput(input);
    runQueue();
    // pointer hold: rapid fire toward the pointer
    if (holding) {
      if (inp.src !== 'pointer' || !inp.down) holding = false;
      else if (T >= nextRapid) { nextRapid = T + rnd(0.075, 0.1); const j = 18 * U; firePointer(inp.x + rnd(-j, j), inp.y + rnd(-j, j), true); }
    }
    // the thwip pose without hands.js events (or before they arrive): fire on forming the sign, and on a flick
    if (inp.has && inp.pose === 'thwip') {
      if (!poseOn) { poseOn = true; poseT = T; poseFired = false; }
      if (!sawThwipEv) {
        if (!poseFired && T - poseT > 0.16) { poseFired = true; lastPoseShot = T; fireHand(inp.hx, inp.hy); }
        else if (poseFired && Math.hypot(inp.vx, inp.vy) > 1500 && T - lastShot > 0.24) { lastPoseShot = T; fireHand(inp.hx, inp.hy); }
      }
    } else poseOn = false;
    // hand-tethered lines follow the wrist; if the hand leaves, they let go
    const handGone = T - handT > 1.0;
    for (const L of lines) {
      if (L.tether !== 'hand') continue;
      if (inp.has) { L.ox = inp.wx; L.oy = inp.wy; }
      else if (handGone && (L.state === 'live' || L.state === 'fly')) cut(L);
    }
    // flights
    for (const L of lines) if (L.state === 'fly') { L.t += dt; if (L.t >= L.dur) land(L); }
    // physics
    acc += dt; let steps = 0;
    while (acc >= SUB && steps < 4) {
      for (const L of lines) if (L.state !== 'fly' && L.state !== 'dead') stepLine(L, SUB);
      if (net && (net.state === 'live' || net.state === 'tear')) stepNet(net, SUB);
      acc -= SUB; steps++;
    }
    if (steps === 4) acc = 0;
    // line life
    for (let i = lines.length - 1; i >= 0; i--) {
      const L = lines[i];
      if (L.pulse >= 0) { L.pulse += dt / 0.2; if (L.pulse >= 1) L.pulse = -1; }
      if (T >= L.unpinAt) L.pinA = false;
      if (T >= L.fadeAt) L.alpha = 1 - (T - L.fadeAt) / L.fadeDur;
      if (L.state === 'dead' || L.alpha <= 0) { if (L.splat) L.splat.fadeAt = Math.min(L.splat.fadeAt, T); lines.splice(i, 1); }
    }
    // auto tidy: after a long quiet spell the lines let go by themselves
    if (lines.length && T - lastShot > 26) { for (const L of lines) if (L.state === 'live') { const l = L; later(rnd(0, 0.6), () => cut(l)); } lastShot = T; }
    // net life
    if (net) {
      const N = net; N.t += dt;
      if (N.state === 'charge') { N.dur = reduced ? 0.08 : 0.15; if (N.t >= N.dur) { N.state = 'launch'; N.t = 0; N.dur = reduced ? 0.42 : 0.26; host.sfx('thwip', { vol: 1, rate: 0.72 }); } }
      if (N.state === 'launch') {
        const p = clamp(N.t / N.dur), e = reduced ? ease3(p) : Math.pow(p, 0.75) * 1.0;
        netLaunchPose(N, Math.max(0.03, e));
        if (p >= 1) netImpact(N);
      } else if (N.state === 'live') { N.hold += dt; if (N.hold > 16) tearNet(N, true); }
      else if (N.state === 'tear') { N.alpha = 1 - clamp((N.t - 0.35) / 1.0); if (N.alpha <= 0) { N.splats.forEach((S) => { S.fadeAt = Math.min(S.fadeAt, T); }); if (net === N) net = null; } }
    }
    // splats
    for (let i = splats.length - 1; i >= 0; i--) {
      const S = splats[i]; S.t += dt;
      if (T >= S.fadeAt) S.alpha = 1 - (T - S.fadeAt) / S.fadeDur;
      if (S.alpha <= 0) splats.splice(i, 1);
    }
    // fx and sparks
    for (let i = fx.length - 1; i >= 0; i--) { fx[i].t += dt; if (fx[i].t >= fx[i].dur) fx.splice(i, 1); }
    for (let i = 0; i < P.n; i++) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) { const j = --P.n; P.x[i] = P.x[j]; P.y[i] = P.y[j]; P.vx[i] = P.vx[j]; P.vy[i] = P.vy[j]; P.life[i] = P.life[j]; P.max[i] = P.max[j]; P.w[i] = P.w[j]; P.drag[i] = P.drag[j]; P.g[i] = P.g[j]; i--; continue; }
      const dr = Math.exp(-P.drag[i] * dt); P.vx[i] *= dr; P.vy[i] = P.vy[i] * dr + P.g[i] * dt; P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt;
    }
    // restore the page once everything is gone
    const busy = lines.length || splats.length || net || fx.length || P.n;
    if (busy) lastActive = T;
    if (unveiled && !busy && T - lastActive > 1.2 && !releasing) { unveiled = false; host.unveil(0, 700); }
  }

  // true when the frame would look exactly like the last one (settled webs, no input, no glint)
  function still() {
    if (inp.src || fx.length || P.n || holding) return false;
    const h = host.hero(); if (h && h.s > 0 && (T % 3.4) / 3.4 < 0.3) return false;
    if (net && !(net.state === 'live' && net.hold > 3)) return false;
    for (const L of lines) if (L.state !== 'live' || L.age < 3 || L.tether === 'hand' || L.pulse >= 0) return false;
    for (const S of splats) if (S.alpha < 1 || S.t < 0.5) return false;
    return true;
  }
  let wasStill = false;
  function draw() {
    const d = cv.width / Math.max(1, W);
    const busy = lines.length || splats.length || net || fx.length || P.n;
    const st = still();
    if (st && wasStill && !resized) return; // nothing moved: keep the last frame on the canvas
    wasStill = st; resized = false;
    if (!busy && !inp.src && !lastDrawn) {
      // idle with no input: only the artifact's periodic glint
      const h = host.hero(), ph = (T % 3.4) / 3.4;
      if (!h || !(h.s > 0) || ph >= 0.26) return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    let drew = false;
    if (net) { if (net.state === 'charge') drawCharge(net); else drawNet(net); drew = true; }
    for (const L of lines) drawLine(L);
    drawSplats();
    drawFx(); drawSparks();
    if (drawIdle()) drew = true;
    lastDrawn = drew || !!busy;
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  sizeUp();

  return {
    frame(dt, input) {
      if (!alive) return;
      dt = Math.min(0.05, Math.max(0, dt || 0)); T += dt;
      if (W !== host.W || H !== host.H) sizeUp();
      update(dt, input);
      draw();
    },
    event(ev) {
      if (!alive || releasing || !ev) return false;
      switch (ev.type) {
        case 'thwip': {
          sawThwipEv = true; lastEvThwip = T;
          if (T - lastPoseShot < 0.3 || T - lastShot < 0.07) return true; // the pose fallback already fired this one / rate limit
          let dx = +ev.dx || 0, dy = +ev.dy || 0;
          if (!inp.has && ev.x != null) { inp.wx = ev.x; inp.wy = ev.y + 40 * U; }
          if (Math.hypot(dx, dy) < 1e-3) { dx = inp.hx; dy = inp.hy; }
          fireHand(dx, dy); return true;
        }
        case 'wave': launchNet(ev.x ?? W / 2, ev.y ?? H / 2); return true;
        case 'throw': case 'swipe': return snapAll(ev);
        case 'tap': firePointer(ev.x, ev.y); return true;
        case 'hold': holding = true; nextRapid = T; return true;
        case 'holdend': { const was = holding; holding = false; return was; }
        default: return false;
      }
    },
    trigger() { if (!alive || releasing) return; fireThree(); },
    resize() { sizeUp(); },
    release() {
      releasing = true; holding = false; queue.length = 0;
      for (const L of lines) { if (L.state === 'live') cut(L, true); else if (L.state === 'fly') L.state = 'dead'; L.fadeAt = Math.min(L.fadeAt, T + 0.3); L.fadeDur = Math.min(L.fadeDur, 0.6); }
      if (net) tearNet(net, true);
      splats.forEach((S) => { S.fadeAt = Math.min(S.fadeAt, T + 0.25); S.fadeDur = Math.min(S.fadeDur, 0.6); });
      return 950;
    },
    destroy() {
      alive = false; lines.length = 0; splats.length = 0; fx.length = 0; queue.length = 0; net = null; P.n = 0;
      try { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); } catch {}
    },
  };
}
