// Road to Doomsday v5 · power for "mom" (Doctor Strange in the Multiverse of Madness): The Darkhold, "Chaos Magic".
//
// Wanda's hex magic. A GPU stable-fluids smoke sim (vorticity confinement, buoyancy, curl-noise turbulence, Jacobi
// pressure) carries crimson dye; a transform-feedback particle system rides the same flow as sparks and embers.
//   Idle:   the book breathes a dark red aura, red smoke curls off its edges, faint runes crawl round the cover sigil.
//   Hand:   wisps of chaos magic stream from every fingertip (lm 4, 8, 12, 16, 20); wiggling the fingers feeds them.
//   Cast:   spread / push / the Cast button (pointer: hold to gather an orb, release). A charge, then a burst, hex bolts
//           spiralling across the screen, the page's text glowing red and warping, rune rings flaring round the book,
//           spectral pages flipping, a red flash.
//   Clench: the magic is drawn back into the fist and snuffed out.
// Everything is drawn in code. No per-frame allocations in the hot paths; all timing runs inside frame() (no timers).

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const TIPS = [4, 8, 12, 16, 20];
const SAYS = ['This is chaos magic.', 'The Darkhold answers.', 'Chaos magic.'];
const POSEW = { open: [0.8, 1, 1, 1, 1], point: [0.2, 1, 0, 0, 0], thwip: [0.3, 1, 0, 0, 1], pinch: [0.3, 0.3, 1, 1, 1], thumb: [1, 0, 0, 0, 0], other: [0.5, 0.6, 0.6, 0.6, 0.6], fist: [0, 0, 0, 0, 0] };
// The Darkhold in the artifact render, relative to hero centre in units of hero.s (the image spans 1.2 s).
const COVER = [[-0.137, -0.401], [0.390, -0.372], [0.168, 0.336], [-0.425, 0.256]]; // cover TL TR BR BL (spine on the left)
const SIGIL = { x: -0.014, y: -0.067, rx: 0.152, ry: 0.135, rot: -0.2 };            // the engraved sigil on the cover
const BOOK = { c: [0.01, -0.02], e1: [0.31, 0.03], e2: [-0.14, 0.385] };          // affine frame of the whole book (aura)
const RUNE_N = 24, RUNE_PX = 96, WARPN = 14;

export default {
  name: 'Chaos Magic',
  label: 'Cast',
  hint: { hand: 'Spread your fingers and move them', pointer: 'Move, then hold to cast', touch: 'Drag, then hold to cast' },
  sfx: ['chaos-whisper', 'page-flip', 'doom-surge', 'whoosh'],
  vfx: [],
  create(host) { return createChaos(host); },
};

/* ================================================================================================================ */
/* The power                                                                                                        */
/* ================================================================================================================ */
function createChaos(host) {
  const MOB = !!host.mobile, RM = !!host.reduced;
  const TOUCH = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
  let W = host.W, H = host.H, SH = Math.min(W, H);
  const runeCv = host.layer({ z: 'over' });
  const rc = runeCv.getContext('2d');
  const glCv = host.layer({ z: 'over', dpr: MOB ? Math.min(host.dpr, 1.5) : host.dpr });
  let G = null;
  try { G = makeRenderer(glCv, MOB); } catch (e) { console.warn('darkhold: WebGL2 path unavailable', e); G = null; }
  const cpu = G ? null : makeCPU();
  const FX = G || cpu;
  const atlas = makeRuneAtlas(RUNE_N, RUNE_PX);
  let pageGrad = null;

  // ---------- state ----------
  let t = 0, fade = 1, releasing = false, dead = false;
  let hx = W * 0.5, hy = H * 0.5, hs = SH * 0.5;
  const bk = { cx: 0, cy: 0, e1x: 0, e1y: 0, e2x: 0, e2y: 0, m: new Float32Array(4) };
  const tip = new Float32Array(50);   // per tip (stride 10): x, y, px, py, vx, vy, wig, w, dx, dy
  const tipAcc = new Float32Array(5);
  let src = null, handWas = false, handOn = 0, pX = 0, pY = 0, pVX = 0, pVY = 0, palm = 90, pose = null, avgWig = 0;
  let ptrOk = false, ptrX = 0, ptrY = 0, ptrPX = 0, ptrPY = 0, ptrVX = 0, ptrVY = 0, ptrDown = false, ptrMoveT = -9, ptrAcc = 0, ptrUpT = 0;
  let cast = null, clench = null, orb = null, sayN = 0, idleAcc = 0, breath = 0.5, near = 0, dissB = 1, aura = 0.6;
  let ringT = 9, pageT = 9, flareT = 9;
  const bolts = [];
  const PT = { x: 0, y: 0 };
  const FP = { W, H, curl: 18, turb: 2.2, buoy: 5, de: 0.95, ds: 0.5, dv: 0.35, rad: new Float32Array(4), radP: -1, att: new Float32Array(4), attP: -1, kill: 0, alpha: 1, bk: new Float32Array(4), bm: bk.m, iters: MOB ? 12 : 20 };
  const warps = [], filt = [];
  let svgHost = null, dirty = false;
  let whisper = host.sfx('chaos-whisper', { loop: true, vol: 0 }), whV = 0;

  function setRad(x, y, speed, sig, prio) { if (prio < FP.radP) return; FP.radP = prio; const r = FP.rad; r[0] = x; r[1] = y; r[2] = speed; r[3] = Math.max(sig, 1); }
  function setAtt(x, y, str, rad, prio) { if (prio < FP.attP) return; FP.attP = prio; const a = FP.att; a[0] = x; a[1] = y; a[2] = str; a[3] = Math.max(rad, 1); }

  /* ---------- the book's frame on screen ---------- */
  function bookFrame() {
    bk.cx = hx + BOOK.c[0] * hs; bk.cy = hy + BOOK.c[1] * hs;
    bk.e1x = BOOK.e1[0] * hs; bk.e1y = BOOK.e1[1] * hs; bk.e2x = BOOK.e2[0] * hs; bk.e2y = BOOK.e2[1] * hs;
    const det = bk.e1x * bk.e2y - bk.e2x * bk.e1y || 1;
    bk.m[0] = bk.e2y / det; bk.m[1] = -bk.e1y / det; bk.m[2] = -bk.e2x / det; bk.m[3] = bk.e1x / det; // inverse, column-major mat2
  }

  /* ---------- input ---------- */
  function readInput(inp, dt) {
    src = inp ? inp.src : null;
    const ks = 1 - Math.exp(-dt * 12);
    if (src === 'hand') {
      const fresh = !handWas; handWas = true;
      palm = inp.palm || 90; pose = inp.pose || 'open';
      const ox = fresh ? inp.x : pX, oy = fresh ? inp.y : pY;
      pX = inp.x; pY = inp.y;
      pVX += ((pX - ox) / dt - pVX) * ks; pVY += ((pY - oy) / dt - pVY) * ks;
      if (fresh) { pVX = 0; pVY = 0; }
      const open = pose !== 'fist';
      handOn += ((open ? 1 : 0) - handOn) * (1 - Math.exp(-dt * (open ? 5 : 16)));
      const lm = inp.lm && inp.lm.length >= 21 ? inp.lm : null, ext = inp.ext && inp.ext.length >= 5 ? inp.ext : null;
      const pw = POSEW[pose] || POSEW.other;
      let wsum = 0, wn = 0;
      for (let i = 0; i < 5; i++) {
        const o = i * 10;
        let x, y, dx, dy, w;
        if (lm) { const a = lm[TIPS[i]], c = lm[TIPS[i] - 2]; x = a.x; y = a.y; dx = a.x - c.x; dy = a.y - c.y; w = ext ? clamp((ext[i] - 0.35) / 0.45, 0, 1) * (i === 0 ? 0.8 : 1) : pw[i]; }
        else if (i === 1 && inp.tip) { x = inp.tip.x; y = inp.tip.y; dx = x - pX; dy = y - pY; w = pose === 'fist' ? 0 : 1; }
        else { x = pX; y = pY; dx = 0; dy = -1; w = 0; }
        const dl = Math.hypot(dx, dy); if (dl > 1e-3) { dx /= dl; dy /= dl; } else { dx = 0; dy = -1; }
        const ptx = fresh ? x : tip[o], pty = fresh ? y : tip[o + 1];
        tip[o + 2] = ptx; tip[o + 3] = pty; tip[o] = x; tip[o + 1] = y;
        tip[o + 4] += ((x - ptx) / dt - tip[o + 4]) * ks; tip[o + 5] += ((y - pty) / dt - tip[o + 5]) * ks;
        if (fresh) { tip[o + 4] = 0; tip[o + 5] = 0; tip[o + 6] = 0; }
        const rel = Math.hypot(tip[o + 4] - pVX, tip[o + 5] - pVY);
        const wt = clamp((rel - 70) / 520, 0, 1);
        tip[o + 6] += (wt - tip[o + 6]) * (1 - Math.exp(-dt * (wt > tip[o + 6] ? 10 : 2.5)));
        tip[o + 7] = w; tip[o + 8] = dx; tip[o + 9] = dy;
        if (w > 0.05) { wsum += tip[o + 6]; wn++; }
      }
      avgWig = wn ? wsum / wn : 0;
    } else {
      handWas = false; handOn += (0 - handOn) * (1 - Math.exp(-dt * 8)); avgWig *= Math.exp(-dt * 3);
    }
    if (src === 'pointer') {
      if (!ptrOk) { ptrPX = inp.x; ptrPY = inp.y; ptrMoveT = t; } else { ptrPX = ptrX; ptrPY = ptrY; }
      ptrX = inp.x; ptrY = inp.y; ptrOk = true; ptrVX = inp.vx || 0; ptrVY = inp.vy || 0;
      if (ptrDown && !inp.down) ptrUpT = t;
      ptrDown = !!inp.down;
      if (Math.hypot(ptrX - ptrPX, ptrY - ptrPY) > 0.4) ptrMoveT = t;
    } else { ptrOk = false; ptrDown = false; }
    // how close the active hand / cursor is to the book (the aura leans in)
    let nt = 0;
    if (src === 'hand' && handOn > 0.1) nt = clamp(1.2 - Math.hypot(pX - bk.cx, pY - bk.cy) / (hs * 0.75), 0, 1) * handOn;
    else if (ptrOk) nt = clamp(1.2 - Math.hypot(ptrX - bk.cx, ptrY - bk.cy) / (hs * 0.75), 0, 1) * Math.exp(-(t - ptrMoveT) * 0.6);
    near += (nt - near) * (1 - Math.exp(-dt * 3));
  }

  /* ---------- idle: the book breathes ---------- */
  function idle(dt) {
    breath = 0.5 + 0.5 * Math.sin(t * 1.25) * Math.sin(t * 0.37 + 1.1);
    const rate = (MOB ? 5 : 8) * (0.55 + 0.8 * breath) * (1 + 1.4 * near);
    idleAcc += rate * dt;
    let guard = 6;
    while (idleAcc >= 1 && guard--) {
      idleAcc -= 1;
      const a = Math.random() * TAU, c = Math.cos(a), s = Math.sin(a), m = Math.max(Math.abs(c), Math.abs(s));
      const qx = c / m * 1.02, qy = s / m * 1.02;
      const x = bk.cx + bk.e1x * qx + bk.e2x * qy, y = bk.cy + bk.e1y * qx + bk.e2y * qy;
      let ox = x - bk.cx, oy = y - bk.cy; const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
      FX.dye(x, y, hs * rnd(0.02, 0.034), 0.32 * (0.7 + near), 0.42, rnd(0, 0.35));
      FX.vel(x, y, hs * 0.06, ox * 45, oy * 45 - 75);
      if (Math.random() < 0.55) FX.spawn(x + rnd(-6, 6), y + rnd(-6, 6), ox * 25 + rnd(-15, 15), oy * 20 - rnd(25, 70), rnd(1.8, 3.6), 1);
    }
  }

  /* ---------- open hand: wisps from every fingertip ---------- */
  function fingers(dt) {
    if (src !== 'hand' || handOn < 0.03 || clench) return;
    const k60 = dt * 60, kk = 1 - Math.exp(-dt * 7);
    const sp = Math.hypot(pVX, pVY), ps = palm / 100;
    const sig = Math.max(2.5, palm * 0.05);
    for (let i = 0; i < 5; i++) {
      const o = i * 10, w = tip[o + 7]; if (w < 0.05) continue;
      const x = tip[o], y = tip[o + 1], px = tip[o + 2], py = tip[o + 3], wig = tip[o + 6], dx = tip[o + 8], dy = tip[o + 9];
      const inten = w * handOn * (0.5 + 1.25 * wig + Math.min(sp / 1400, 0.6));
      // dye along the fingertip's path: bright core + dark smoke; a moving hand leaves a trail
      const seg = Math.hypot(x - px, y - py), n = Math.min(12, Math.max(1, Math.ceil(seg / (sig * 0.7))));
      const amp = (n > 1 ? 0.6 : 1) * k60;
      for (let j = 1; j <= n; j++) {
        const f = j / n;
        FX.dye(px + (x - px) * f, py + (y - py) * f, sig * rnd(0.8, 1.15), 0.32 * inten * amp, 0.13 * inten * amp, 0.2 + 0.55 * wig);
      }
      // a jet along the finger that sways and curls (each finger at its own rhythm)
      const wob = Math.sin(t * (2.3 + i * 0.41) + i * 1.9) * 0.85 + Math.sin(t * 5.1 + i * 2.3) * 0.35 * (0.3 + wig);
      const ca = Math.cos(wob), sa = Math.sin(wob), jx = dx * ca - dy * sa, jy = dx * sa + dy * ca;
      const js = (55 + 230 * wig) * ps * (0.6 + 0.4 * w);
      FX.vel(x + dx * sig, y + dy * sig, sig * 1.9, (jx * js + tip[o + 4] * 0.35) * kk * 2.2, (jy * js + tip[o + 5] * 0.35) * kk * 2.2);
      // sparks
      tipAcc[i] += (10 + 120 * wig + sp * 0.04) * w * handOn * dt;
      let g = 8;
      while (tipAcc[i] >= 1 && g--) {
        tipAcc[i] -= 1;
        const a = (Math.random() - 0.5) * 1.4, c = Math.cos(a), s = Math.sin(a), v = rnd(50, 220) * (0.5 + wig) * ps;
        FX.spawn(x + rnd(-sig, sig), y + rnd(-sig, sig), (jx * c - jy * s) * v + tip[o + 4] * 0.3, (jx * s + jy * c) * v + tip[o + 5] * 0.3, rnd(0.45, 1.3), 0);
      }
    }
  }

  /* ---------- pointer: the cursor trails wisps ---------- */
  function pointerTrail(dt) {
    if (!ptrOk || clench) return;
    const rec = Math.exp(-(t - ptrMoveT) * (TOUCH && !ptrDown ? 6 : 1.3));
    if (rec < 0.02 && !ptrDown) return;
    const k60 = dt * 60, sp = Math.hypot(ptrVX, ptrVY);
    const inten = (0.3 + Math.min(sp / 1100, 1.3)) * Math.max(rec, ptrDown ? 0.6 : 0) * (ptrDown ? 1.3 : 1) * (orb ? 0.4 : 1);
    const sig = SH * 0.011 + 3;
    const seg = Math.hypot(ptrX - ptrPX, ptrY - ptrPY), n = Math.min(16, Math.max(1, Math.ceil(seg / (sig * 0.8))));
    const amp = (n > 1 ? 0.6 : 1) * k60;
    for (let j = 1; j <= n; j++) {
      const f = j / n;
      FX.dye(ptrPX + (ptrX - ptrPX) * f, ptrPY + (ptrY - ptrPY) * f, sig * rnd(0.85, 1.15), 0.3 * inten * amp, 0.12 * inten * amp, rnd(0.25, 0.7));
    }
    const wob = t * 1.7, sw = 45 * rec;
    FX.vel(ptrX, ptrY, sig * 2.6, ptrVX * 0.35 + Math.cos(wob) * sw, ptrVY * 0.35 + Math.sin(wob) * sw - 20 * rec);
    ptrAcc += (12 + sp * 0.06) * inten * dt;
    let g = 10;
    while (ptrAcc >= 1 && g--) {
      ptrAcc -= 1;
      const a = Math.random() * TAU, v = rnd(30, 150);
      FX.spawn(ptrX + rnd(-sig, sig), ptrY + rnd(-sig, sig), ptrVX * 0.25 + Math.cos(a) * v, ptrVY * 0.25 + Math.sin(a) * v, rnd(0.4, 1.1), 0);
    }
  }

  /* ---------- pointer hold: a gathering orb ---------- */
  function updOrb(dt) {
    const o = orb; if (!o) return;
    o.t += dt;
    if (src === 'pointer') { const k = 1 - Math.exp(-dt * 14); o.x += (ptrX - o.x) * k; o.y += (ptrY - o.y) * k; }
    if (o.t > 0.25 && !ptrDown && t - ptrUpT > 0.25) { orb = null; castAt(o.x, o.y, (0.28 + 0.2 * o.k) * hs, 0.05, 0.6 + 0.4 * o.k); return; } // holdend never came
    if (o.t > 6) { orb = null; return; }
    const k = clamp(o.t / 1.1, 0, 1); o.k = k;
    const k60 = dt * 60;
    FX.swirl(o.x, o.y, 70 + 70 * k, (2600 + 2400 * k) * o.sign);
    FX.dye(o.x, o.y, 7 + 12 * k, (0.25 + 0.75 * k) * k60, 0.05 * k60, 0.45);
    setRad(o.x, o.y, -(260 + 220 * k), 150 + 60 * k, 3);
    setAtt(o.x, o.y, 1800 + 1600 * k, 160 + 40 * k, 3);
    o.acc += (150 + 350 * k) * dt * (MOB ? 0.6 : 1);
    let g = 20;
    while (o.acc >= 1 && g--) {
      o.acc -= 1;
      const a = Math.random() * TAU, r = (120 + 60 * k) * rnd(0.8, 1.2), c = Math.cos(a), s = Math.sin(a), v = 220 + 200 * k;
      FX.spawn(o.x + c * r, o.y + s * r, -s * v * o.sign - c * 120, c * v * o.sign - s * 120, rnd(0.7, 1.2), 3);
    }
  }

  /* ---------- clench: draw it all into the fist, snuff it out ---------- */
  function doClench(x, y) {
    if (releasing) return false;
    clench = { t: 0, x, y, snuff: false };
    if (cast && !cast.fired) cast = null;
    orb = null;
    host.sfx('whoosh', { vol: 0.5, rate: 0.55 });
    return true;
  }
  function updClench(dt) {
    const c = clench;
    if (!c) { dissB += (1 - dissB) * (1 - Math.exp(-dt * 2.5)); return; }
    c.t += dt; const k = c.t;
    if (src === 'hand') { const f = 1 - Math.exp(-dt * 12); c.x += (pX - c.x) * f; c.y += (pY - c.y) * f; }
    if (k < 0.6) {
      setRad(c.x, c.y, -SH * (1.2 + 2.2 * Math.min(k / 0.3, 1)), SH * 0.75, 9);
      setAtt(c.x, c.y, 7000, SH * 0.8, 9);
      FX.swirl(c.x, c.y, SH * 0.3, 2600);
      FP.kill = Math.max(FP.kill, k > 0.25 ? 3 : 0.4);
      dissB = 1 + 7 * sstep(0.18, 0.55, k);
    } else dissB += (1 - dissB) * (1 - Math.exp(-dt * 2.5));
    if (!c.snuff && k > 0.48) {
      c.snuff = true;
      FX.dye(c.x, c.y, palm * 0.3, 0.5, 1.3, 0.2); // a last ember-glow, then dark smoke
      for (let i = 0; i < 22; i++) FX.spawn(c.x + rnd(-palm * 0.2, palm * 0.2), c.y + rnd(-palm * 0.2, palm * 0.2), rnd(-40, 40), rnd(-90, -20), rnd(0.8, 1.8), 1);
    }
    if (k > 1.0) clench = null;
  }

  /* ---------- cast ---------- */
  function castAt(x, y, S, charge, power) {
    if (releasing) return false;
    if (cast && (!cast.fired || cast.t - cast.charge < 0.6)) return true; // mid-cast: swallow the repeat
    if (cast) endWarp();
    cast = { t: 0, x, y, S: Math.max(S, 90), charge, power, fired: false, unveiled: false, flips: 0, sign: Math.random() < 0.5 ? -1 : 1 };
    clench = null; orb = null;
    if (charge > 0.12) host.sfx('whoosh', { vol: 0.35, rate: 0.6 });
    return true;
  }
  function castFromHand(ev) {
    const x = ev.x ?? pX, y = ev.y ?? pY;
    return castAt(x, y, Math.max(palm * 2.3, hs * 0.34), 0.13, 1);
  }
  function updCast(dt) {
    const c = cast; if (!c) return;
    c.t += dt;
    const k60 = dt * 60;
    if (!c.fired) {
      const k = clamp(c.t / Math.max(c.charge, 1e-3), 0, 1);
      FX.swirl(c.x, c.y, c.S * 0.55, (2200 + 3000 * k) * c.S / 260 * c.sign);
      FX.dye(c.x, c.y, c.S * (0.04 + 0.05 * k), (0.3 + 1.2 * k * k) * k60, 0.08 * k60, 0.45);
      setRad(c.x, c.y, -c.S * 1.6, c.S * 0.7, 5);
      setAtt(c.x, c.y, 3200 * c.S / 260, c.S * 0.9, 5);
      c.acc = (c.acc || 0) + 700 * dt * (MOB ? 0.6 : 1);
      let g = 30;
      while (c.acc >= 1 && g--) {
        c.acc -= 1;
        const a = Math.random() * TAU, r = c.S * rnd(0.6, 0.9), co = Math.cos(a), s = Math.sin(a), v = rnd(200, 420);
        FX.spawn(c.x + co * r, c.y + s * r, -s * v * c.sign - co * 260, co * v * c.sign - s * 260, rnd(0.35, 0.6), 3);
      }
      if (releasing) { cast = null; return; }
      if (c.t >= c.charge) fire(c);
      return;
    }
    const ft = c.t - c.charge;
    if (ft < 0.3) {
      const e = 1 - ft / 0.3;
      setRad(c.x, c.y, c.S * 7 * e * c.power, c.S * 0.5 + ft * c.S * 2.2, 6);
      FX.swirl(c.x, c.y, c.S * 0.9, 3400 * e * c.S / 260 * c.sign);
    }
    if (c.flips === 0 && ft > 0.1) { c.flips = 1; if (!releasing) host.sfx('page-flip', { vol: 0.75, rate: 1 }); }
    if (c.flips === 1 && ft > 0.3) { c.flips = 2; if (!releasing) host.sfx('page-flip', { vol: 0.5, rate: 1.18, pan: -0.2 }); }
    updWarp(ft);
    if (c.unveiled && (ft > 1.6 || releasing)) { c.unveiled = false; host.unveil(0, releasing ? 400 : 900); }
    if (ft > 3.4) { endWarp(); cast = null; }
  }
  function fire(c) {
    c.fired = true;
    const S = c.S, P = c.power, x = c.x, y = c.y;
    host.flash('#ff2a3d', 0.35, 340);
    if (!RM) host.shake(7 + 5 * P, 560);
    host.say(SAYS[sayN++ % SAYS.length], 2300);
    try { host.heroPulse(); } catch {}
    host.sfx('doom-surge', { vol: 0.8, rate: 0.8 });
    host.sfx('whoosh', { vol: 0.85, rate: 0.92 });
    // a white-hot core and a ring of crimson with rotational kicks (the burst itself is the dye's radial flow)
    FX.dye(x, y, S * 0.1, 1.8 * P, 1.4 * P, 0.35);
    const nr = 20;
    for (let i = 0; i < nr; i++) {
      const a = i / nr * TAU + Math.random() * 0.25, r = S * rnd(0.12, 0.34), px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      FX.dye(px, py, S * rnd(0.03, 0.06), 0.8 * P, 0.8 * P, Math.random());
      const ta = a + c.sign * 1.1;
      FX.vel(px, py, S * 0.1, Math.cos(ta) * 1500 * P, Math.sin(ta) * 1500 * P);
    }
    const sc = Math.sqrt(S / 260);
    const n = Math.round((MOB ? 1000 : 2000) * P * (RM ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (260 + Math.pow(Math.random(), 0.7) * 1500) * sc, sw = c.sign * rnd(0.2, 0.65), ca = Math.cos(a), sa = Math.sin(a), r0 = Math.random() * S * 0.1;
      FX.spawn(x + ca * r0, y + sa * r0, (ca - sa * sw) * sp, (sa + ca * sw) * sp, rnd(0.6, 1.9), 2);
    }
    const ne = MOB ? 160 : 320;
    for (let i = 0; i < ne; i++) {
      const a = Math.random() * TAU, sp = rnd(60, 300) * sc;
      FX.spawn(x + rnd(-S * 0.15, S * 0.15), y + rnd(-S * 0.15, S * 0.15), Math.cos(a) * sp, Math.sin(a) * sp - 40, rnd(1.8, 3.8), 1);
    }
    const nb = RM ? 4 : MOB ? 5 : 7, a0 = Math.random() * TAU;
    for (let i = 0; i < nb; i++) bolts.push(spiralBolt(x, y, S, a0 + i / nb * TAU + (Math.random() - 0.5) * 0.4, c.sign, P, i * 0.03));
    ringT = 0; pageT = 0; flareT = 0;
    startWarp(x, y);
    host.unveil(1, 260); c.unveiled = true;
  }

  /* ---------- hex bolts: twin threads twisting along a spiral (cast) or a line (fling) ---------- */
  function farFrom(ox, oy) { return Math.max(Math.hypot(ox, oy), Math.hypot(W - ox, oy), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy)) + 120; }
  function spiralBolt(ox, oy, S, a0, sign, P, delay) {
    return { type: 0, ox, oy, a0, sign, r0: S * 0.16, far: farFrom(ox, oy), t: -delay, dur: rnd(0.95, 1.3) * (RM ? 1.4 : 1), turn: rnd(2.2, 3.3), ph: Math.random() * TAU,
      amp: 8 + S * 0.03, freq: rnd(16, 24), P, sig: Math.max(2.2, SH * 0.0042), cx: ox, cy: oy, p0x: NaN, p0y: 0, p1x: NaN, p1y: 0, glyph: (Math.random() * RUNE_N) | 0, u: 0, on: false };
  }
  function lineBolt(ox, oy, vx, vy, P) {
    const l = Math.hypot(vx, vy) || 1;
    return { type: 1, ox, oy, dx: vx / l, dy: vy / l, sign: 1, far: farFrom(ox, oy), t: 0, dur: 0.75, ph: Math.random() * TAU, amp: 10 + SH * 0.012, freq: 22, P,
      sig: Math.max(2.2, SH * 0.0042), cx: ox, cy: oy, p0x: NaN, p0y: 0, p1x: NaN, p1y: 0, glyph: (Math.random() * RUNE_N) | 0, u: 0, on: false };
  }
  function boltPoint(b, u) {
    if (b.type === 0) {
      const r = b.r0 + (b.far - b.r0) * Math.pow(u, 1.35), th = b.a0 + b.sign * (b.turn * Math.pow(u, 0.85) + 0.12 * Math.sin(u * 7 + b.ph));
      PT.x = b.ox + Math.cos(th) * r; PT.y = b.oy + Math.sin(th) * r;
    } else {
      const d = b.far * Math.pow(u, 1.1), wob = Math.sin(u * 6 + b.ph) * 40 * (1 - u);
      PT.x = b.ox + b.dx * d - b.dy * wob; PT.y = b.oy + b.dy * d + b.dx * wob;
    }
  }
  function updBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i]; b.t += dt; if (b.t < 0) continue;
      const u = Math.min(1, b.t / b.dur); b.u = u; b.on = true;
      boltPoint(b, u);
      let tx = PT.x - b.cx, ty = PT.y - b.cy; const sl = Math.hypot(tx, ty);
      if (sl < 0.01) { if (u >= 1) bolts.splice(i, 1); continue; }
      tx /= sl; ty /= sl; const nx = -ty, ny = tx, life = 1 - u, spd = sl / Math.max(dt, 1e-3);
      for (let th = 0; th < 2; th++) {
        const off = Math.sin(u * b.freq + b.ph + th * Math.PI) * b.amp * (0.35 + 0.65 * Math.min(1, u * 4));
        const x = PT.x + nx * off, y = PT.y + ny * off;
        const px = th ? b.p1x : b.p0x, py = th ? b.p1y : b.p0y;
        if (px === px) { // not NaN
          const seg = Math.hypot(x - px, y - py), n = Math.min(14, Math.max(1, Math.ceil(seg / (b.sig * 2.2))));
          for (let j = 1; j <= n; j++) { const f = j / n; FX.dye(px + (x - px) * f, py + (y - py) * f, b.sig * rnd(1, 1.4), (1.1 * life + 0.25) * b.P, 0.25 * b.P, 0.5 + 0.35 * th); }
        }
        if (th) { b.p1x = x; b.p1y = y; } else { b.p0x = x; b.p0y = y; }
      }
      FX.dye(PT.x, PT.y, b.sig * 4.5, 0.18 * b.P * life, 0.4 * b.P, 0.4);
      FX.vel(PT.x, PT.y, b.sig * 7, tx * spd * 0.32, ty * spd * 0.32);
      for (let k = 0; k < (MOB ? 2 : 3); k++) FX.spawn(PT.x + rnd(-4, 4), PT.y + rnd(-4, 4), tx * spd * 0.18 + rnd(-180, 180), ty * spd * 0.18 + rnd(-180, 180), rnd(0.3, 0.8), 0);
      b.cx = PT.x; b.cy = PT.y;
      if (u >= 1) bolts.splice(i, 1);
    }
  }

  /* ---------- small moves: tap puff, fling bolt ---------- */
  function puff(x, y) {
    FX.dye(x, y, SH * 0.02, 1.6, 0.5, 0.5);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; FX.vel(x + Math.cos(a) * 14, y + Math.sin(a) * 14, SH * 0.03, -Math.sin(a) * 500 + Math.cos(a) * 150, Math.cos(a) * 500 + Math.sin(a) * 150); }
    for (let i = 0; i < (MOB ? 40 : 70); i++) { const a = Math.random() * TAU, v = rnd(150, 600); FX.spawn(x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.4, 1), 0); }
    host.sfx('whoosh', { vol: 0.25, rate: 1.5 });
  }

  /* ---------- the page's UI glows red and warps (SVG turbulence displacement + red drop-shadows; restored after) ---------- */
  function ensureSvg() {
    if (svgHost) return;
    svgHost = host.dom('over');
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true'); svg.style.position = 'absolute';
    const uid = 'rtdhex' + ((Math.random() * 1e6) | 0);
    for (let i = 0; i < WARPN; i++) {
      const f = document.createElementNS(NS, 'filter'), id = uid + '-' + i;
      f.setAttribute('id', id); f.setAttribute('x', '-30%'); f.setAttribute('y', '-60%'); f.setAttribute('width', '160%'); f.setAttribute('height', '220%'); f.setAttribute('color-interpolation-filters', 'sRGB');
      const tb = document.createElementNS(NS, 'feTurbulence');
      tb.setAttribute('type', 'fractalNoise'); tb.setAttribute('baseFrequency', '0.01 0.05'); tb.setAttribute('numOctaves', '2'); tb.setAttribute('seed', String(i * 7 + 3)); tb.setAttribute('result', 'n');
      const dm = document.createElementNS(NS, 'feDisplacementMap');
      dm.setAttribute('in', 'SourceGraphic'); dm.setAttribute('in2', 'n'); dm.setAttribute('scale', '0'); dm.setAttribute('xChannelSelector', 'R'); dm.setAttribute('yChannelSelector', 'G');
      f.append(tb, dm); svg.append(f); filt.push({ id, tb, dm });
    }
    svgHost.append(svg);
  }
  function startWarp(ox, oy) {
    endWarp();
    let els = [];
    try { els = host.textBlocks() || []; } catch { els = []; }
    if (!els.length) return;
    ensureSvg();
    for (let i = 0; i < els.length && warps.length < WARPN; i++) {
      const el = els[i];
      if (!el || !el.style || (el.closest && el.closest('.em-pill'))) continue;
      const r = el.getBoundingClientRect();
      const d = Math.hypot(r.left + r.width / 2 - ox, r.top + r.height / 2 - oy);
      warps.push({ el, f: filt[warps.length], save: el.style.filter, delay: 0.05 + d / 2000, seed: Math.random() * 10, done: false });
    }
  }
  function updWarp(ft) {
    for (let i = 0; i < warps.length; i++) {
      const w = warps[i]; if (w.done) continue;
      const tau = (ft - w.delay) / 1.05; if (tau < 0) continue;
      if (tau >= 1) { w.el.style.filter = w.save; w.done = true; continue; }
      const env = (tau < 0.1 ? tau / 0.1 : Math.exp(-(tau - 0.1) * 3.3)) * (1 - sstep(0.85, 1, tau));
      w.f.dm.setAttribute('scale', ((RM ? 5 : 22) * env).toFixed(1));
      w.f.tb.setAttribute('baseFrequency', (0.009 + 0.004 * Math.sin(t * 5 + w.seed)).toFixed(4) + ' ' + (0.045 + 0.02 * Math.cos(t * 3.7 + w.seed)).toFixed(4));
      w.el.style.filter = 'url(#' + w.f.id + ') drop-shadow(0 0 ' + (1 + 3 * env).toFixed(1) + 'px rgba(255,70,90,' + (0.9 * env).toFixed(3) + ')) drop-shadow(0 0 ' + (4 + 14 * env).toFixed(1) + 'px rgba(255,30,55,' + (0.85 * env).toFixed(3) + '))';
    }
  }
  function endWarp() {
    for (let i = 0; i < warps.length; i++) { const w = warps[i]; if (!w.done) { try { w.el.style.filter = w.save; } catch {} w.done = true; } }
    warps.length = 0;
  }

  /* ---------- 2D layer: cover runes, rune rings, hexes riding the bolts, spectral pages ---------- */
  function glyph(k, idx, x, y, ax, ay, bx, by, alpha) {
    if (alpha <= 0.004) return;
    rc.setTransform(k * ax, k * ay, k * bx, k * by, k * x, k * y);
    rc.globalAlpha = Math.min(1, alpha);
    rc.drawImage(atlas, idx * RUNE_PX, 0, RUNE_PX, RUNE_PX, -0.5, -0.5, 1, 1);
  }
  function coverRunes(k, A) {
    const cx = hx + SIGIL.x * hs, cy = hy + SIGIL.y * hs, rx = SIGIL.rx * hs * 1.22, ry = SIGIL.ry * hs * 1.22, cr = Math.cos(SIGIL.rot), sr = Math.sin(SIGIL.rot);
    const fl = flareT < 2.6 ? Math.exp(-flareT * 1.5) * sstep(0, 0.08, flareT) : 0;
    const charge = cast && !cast.fired ? clamp(cast.t / Math.max(cast.charge, 1e-3), 0, 1) : 0;
    const N = 9;
    for (let i = 0; i < N; i++) {
      const th = i / N * TAU + t * 0.06;
      const life = 0.5 + 0.5 * Math.sin(t * 0.7 + i * 2.1);                       // each rune surfaces and sinks at its own pace
      const fk = 0.5 + 0.5 * Math.sin(t * 9 + i * 5.7) * Math.sin(t * 3.1 + i);
      const a = A * ((0.07 + 0.17 * life * (0.7 + 0.3 * fk)) * (1 + 0.9 * near) + 0.6 * charge + 0.95 * fl);
      const c = Math.cos(th), s = Math.sin(th), ex = c * rx, ey = s * ry;
      const px = cx + ex * cr - ey * sr, py = cy + ex * sr + ey * cr;
      const t0x = -s * rx, t0y = c * ry, tl = Math.hypot(t0x, t0y) || 1, tx = (t0x * cr - t0y * sr) / tl, ty = (t0x * sr + t0y * cr) / tl;
      let ix = cx - px, iy = cy - py; const il = Math.hypot(ix, iy) || 1; ix /= il; iy /= il;
      const sz = hs * 0.042 * (1 + 0.35 * fl + 0.2 * charge);
      glyph(k, (i * 5 + 3) % RUNE_N, px, py, tx * sz, ty * sz, ix * sz * 0.85, iy * sz * 0.85, a);
    }
  }
  const RINGS = [{ n: 24, a: 0.66, b: 0.2, rot: -0.22, spin: 0.5, size: 0.06, g: 0 }, { n: 16, a: 0.5, b: 0.3, rot: 0.5, spin: -0.7, size: 0.045, g: 7 }];
  function rings(k, A) {
    if (ringT > 3.1) return;
    const out = 1 - sstep(2.3, 3.0, ringT);
    for (let r = 0; r < RINGS.length; r++) {
      const R = RINGS[r], a = R.a * hs, b = R.b * hs, cr = Math.cos(R.rot), sr = Math.sin(R.rot);
      const le = sstep(0, 0.18, ringT - r * 0.06) * out * A;
      if (le > 0.004) {
        rc.setTransform(k, 0, 0, k, 0, 0);
        rc.beginPath(); rc.ellipse(hx, hy, a, b, R.rot, 0, TAU);
        rc.globalAlpha = le * 0.22; rc.strokeStyle = 'rgb(255,30,58)'; rc.lineWidth = Math.max(3, hs * 0.012); rc.stroke();
        rc.globalAlpha = le * 0.7; rc.strokeStyle = 'rgb(255,150,165)'; rc.lineWidth = 1.1; rc.stroke();
      }
      for (let i = 0; i < R.n; i++) {
        const th = i / R.n * TAU + ringT * R.spin;
        const tau = ringT - r * 0.06 - i / R.n * 0.25;                               // ignition sweeps round the ring
        if (tau <= 0) continue;
        const e = (tau < 0.1 ? tau / 0.1 : 0.35 + 0.65 * Math.exp(-(tau - 0.1) * 2.2)) * out;
        const c = Math.cos(th), s = Math.sin(th);
        const lx = c * a, ly = s * b, px = hx + lx * cr - ly * sr, py = hy + lx * sr + ly * cr;
        const tx0 = -s, ty0 = c * (b / a), ax = tx0 * cr - ty0 * sr, ay = tx0 * sr + ty0 * cr; // projected tangent
        const rx0 = -c, ry0 = -s * (b / a), bx = rx0 * cr - ry0 * sr, by = rx0 * sr + ry0 * cr; // projected inward radial
        const sz = hs * R.size * (1 + 0.5 * Math.exp(-tau * 6));
        const back = s < 0 ? 0.42 : 1;                                                  // far side of the ring: behind the book
        glyph(k, (i * 3 + R.g) % RUNE_N, px, py, ax * sz, ay * sz, bx * sz, by * sz, A * e * back);
      }
    }
  }
  function boltHeads(k, A) {
    for (let i = 0; i < bolts.length; i++) {
      const b = bolts[i]; if (!b.on) continue;
      const sz = SH * 0.05 * (1 - b.u * 0.4), r = t * 6 * b.sign + b.ph, c = Math.cos(r) * sz, s = Math.sin(r) * sz;
      glyph(k, b.glyph, b.cx, b.cy, c, s, -s, c, A * Math.sqrt(1 - b.u) * 0.95);
    }
  }
  function pages(k, A) {
    if (pageT > 1.0) return;
    if (!pageGrad) {
      pageGrad = rc.createLinearGradient(0, 0, 1, 0);
      pageGrad.addColorStop(0, 'rgba(255,40,60,0)'); pageGrad.addColorStop(0.55, 'rgba(255,40,64,0.10)');
      pageGrad.addColorStop(0.94, 'rgba(255,110,130,0.42)'); pageGrad.addColorStop(1, 'rgba(255,225,230,0.95)');
    }
    const tlx = hx + COVER[0][0] * hs, tly = hy + COVER[0][1] * hs, blx = hx + COVER[3][0] * hs, bly = hy + COVER[3][1] * hs;
    const w1x = ((COVER[1][0] - COVER[0][0]) + (COVER[2][0] - COVER[3][0])) / 2 * hs, w1y = ((COVER[1][1] - COVER[0][1]) + (COVER[2][1] - COVER[3][1])) / 2 * hs;
    const upx = 0.03 * hs, upy = -0.2 * hs;
    for (let p = 0; p < 5; p++) {
      const tau = (pageT - p * 0.08) / 0.42; if (tau <= 0 || tau >= 1) continue;
      const e = tau * tau * (3 - 2 * tau), ph = e * Math.PI, co = Math.cos(ph), si = Math.sin(ph);
      const wx = w1x * co + upx * si, wy = w1y * co + upy * si;
      rc.setTransform(k * wx, k * wy, k * (blx - tlx), k * (bly - tly), k * tlx, k * tly);
      rc.globalAlpha = A * Math.sin(tau * Math.PI) * 0.6;
      rc.fillStyle = pageGrad; rc.fillRect(0, 0, 1, 1);
      rc.fillStyle = 'rgba(255,70,95,0.32)';
      for (let l = 0; l < 9; l++) rc.fillRect(0.14, 0.12 + l * 0.085, 0.7 - (l % 3) * 0.1, 0.01);
    }
  }
  function draw2D(dt) {
    if (!rc) return;
    const k = runeCv.width / Math.max(1, W);
    if (dirty) { rc.setTransform(1, 0, 0, 1, 0, 0); rc.globalAlpha = 1; rc.clearRect(0, 0, runeCv.width, runeCv.height); dirty = false; }
    if (fade <= 0.003) return;
    rc.globalCompositeOperation = 'lighter';
    coverRunes(k, fade); rings(k, fade); boltHeads(k, fade); pages(k, fade);
    if (cpu) cpu.draw(rc, k, dt, fade);
    rc.globalAlpha = 1; rc.globalCompositeOperation = 'source-over'; rc.setTransform(1, 0, 0, 1, 0, 0);
    dirty = true;
  }

  /* ---------- sound ---------- */
  function sound() {
    const castEnv = cast ? (cast.fired ? Math.exp(-(cast.t - cast.charge) * 1.2) : 0.6) : 0;
    const v = fade * Math.min(0.55, 0.05 + 0.05 * breath + 0.08 * near + 0.2 * handOn * (0.3 + avgWig) + 0.15 * (orb ? orb.k : 0) + 0.25 * castEnv);
    if (Math.abs(v - whV) > 0.015) { whV = v; whisper.vol(v); }
  }

  /* ---------- the instance ---------- */
  return {
    frame(dt, inp) {
      if (dead) return;
      dt = dt > 0 ? Math.min(dt, 0.05) : 0.016;
      t += dt; ringT += dt; pageT += dt; flareT += dt;
      W = host.W; H = host.H; SH = Math.min(W, H);
      if (releasing) fade = Math.max(0, fade - dt / 0.7);
      const hero = host.hero() || {}; hx = hero.x ?? W / 2; hy = hero.y ?? H / 2; hs = hero.s || SH * 0.5;
      bookFrame();
      FP.radP = -1; FP.attP = -1; FP.rad[2] = 0; FP.att[2] = 0; FP.kill = 0;
      if (G) G.view(W, H, t);
      readInput(inp, dt);
      if (!releasing) { idle(dt); fingers(dt); pointerTrail(dt); }
      updOrb(dt); updClench(dt); updCast(dt); updBolts(dt);
      const charge = cast && !cast.fired ? clamp(cast.t / Math.max(cast.charge, 1e-3), 0, 1) : 0;
      const flare = flareT < 2 ? Math.exp(-flareT * 2.2) : 0;
      aura += ((0.55 + 0.5 * breath) * (1 + 0.9 * near + 1.6 * charge) - aura) * (1 - Math.exp(-dt * 4));
      FP.W = W; FP.H = H; FP.alpha = fade;
      FP.de = 2.4 * dissB; FP.ds = 1.3 * dissB; FP.dv = clench ? 1.2 : 0.35;
      FP.bk[0] = bk.cx; FP.bk[1] = bk.cy; FP.bk[2] = aura * fade; FP.bk[3] = (flare + 0.6 * charge) * fade;
      if (G) G.frame(dt, t, FP);
      draw2D(dt);
      sound();
    },
    event(ev) {
      if (releasing || dead || !ev) return false;
      switch (ev.type) {
        case 'spread': case 'push': return castFromHand(ev);
        case 'clench': return doClench(ev.x ?? pX, ev.y ?? pY);
        case 'hold':
          if (src === 'hand' && ev.src !== 'pointer') return false;
          orb = { x: ev.x ?? ptrX, y: ev.y ?? ptrY, t: 0, k: 0, acc: 0, sign: Math.random() < 0.5 ? -1 : 1 };
          host.sfx('whoosh', { vol: 0.28, rate: 0.55 });
          return true;
        case 'holdend':
          if (orb) { const o = orb; orb = null; return castAt(ev.x ?? o.x, ev.y ?? o.y, (0.28 + 0.2 * o.k) * hs, 0.05, 0.6 + 0.4 * o.k); }
          return false;
        case 'tap': puff(ev.x ?? ptrX, ev.y ?? ptrY); return true;
        case 'throw':
          if (ev.x == null || (!ev.vx && !ev.vy)) return false;
          bolts.push(lineBolt(ev.x, ev.y, ev.vx, ev.vy, 0.85)); host.sfx('whoosh', { vol: 0.6, rate: 1.15 });
          return true;
        default: return false;
      }
    },
    trigger() {
      if (src === 'hand' && handOn > 0.3) castAt(pX, pY, Math.max(palm * 2.3, hs * 0.34), 0.2, 1);
      else castAt(bk.cx, bk.cy, hs * 0.5, 0.42, 1);
    },
    keepOpen() { return !!clench && clench.t < 0.9; },
    resize() { W = host.W; H = host.H; SH = Math.min(W, H); },
    release() {
      if (releasing) return 0;
      releasing = true; endWarp(); orb = null; clench = null;
      if (cast && cast.unveiled) { cast.unveiled = false; host.unveil(0, 400); }
      whisper.stop(600);
      return 750;
    },
    destroy() {
      if (dead) return;
      dead = true; endWarp(); whisper.stop(60); bolts.length = 0;
      try { if (rc) { rc.setTransform(1, 0, 0, 1, 0, 0); rc.clearRect(0, 0, runeCv.width, runeCv.height); } } catch {}
      if (G) G.destroy();
      G = null;
    },
  };
}

/* ================================================================================================================ */
/* Rune glyphs: procedural, angular, scratched (pre-rendered with their glow into one atlas strip)                  */
/* ================================================================================================================ */
function runeStrokes(r) {
  const S = [], j = () => (r() - 0.5) * 0.06;
  const lean = (r() - 0.5) * 0.22, twin = r() < 0.22;
  const staves = twin ? [-0.24, 0.24] : [0];
  const at = (sx, y) => sx + lean * (y / 0.55);
  for (const sx of staves) S.push([[at(sx, -0.55) + j(), -0.55 + j()], [at(sx, 0.55) + j(), 0.55 + j()]]);
  const nb = 1 + Math.floor(r() * 2.6);
  for (let k = 0; k < nb; k++) {
    const sx = staves[Math.floor(r() * staves.length)];
    const y0 = -0.45 + r() * 0.75, side = r() < 0.5 ? -1 : 1, dy = (r() < 0.55 ? 1 : -1) * (0.18 + r() * 0.22), dx = side * (0.26 + r() * 0.16);
    const x0 = at(sx, y0), pts = [[x0, y0], [x0 + dx + j(), y0 + dy + j()]];
    if (r() < 0.38) pts.push([at(sx, y0 + 2 * dy), y0 + 2 * dy]); // chevron back to the stave
    S.push(pts);
  }
  if (twin && r() < 0.7) { const y = -0.3 + r() * 0.3; S.push([[at(-0.24, y), y], [at(0.24, y + 0.3), y + 0.3]]); }
  if (r() < 0.28) S.push({ c: [(r() - 0.5) * 0.3, -0.1 + r() * 0.3, 0.09 + r() * 0.05] });
  if (r() < 0.25) { const y = -0.5 + r() * 0.2; S.push([[-0.22, y], [0.22, y + (r() - 0.5) * 0.1]]); }
  return S;
}
function makeRuneAtlas(n, px) {
  const cv = document.createElement('canvas'); cv.width = px * n; cv.height = px;
  const c = cv.getContext('2d'); if (!c) return cv;
  let seed = 0x5eed;
  const r = () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) {
    const g = runeStrokes(r);
    c.save(); c.translate(px * i + px / 2, px / 2); c.scale(px * 0.5, px * 0.5);
    c.lineCap = 'round'; c.lineJoin = 'round'; c.shadowColor = 'rgba(255,24,52,1)';
    const pass = (blur, col, w) => {
      c.shadowBlur = blur; c.strokeStyle = col; c.lineWidth = w; c.beginPath();
      for (const s of g) {
        if (s.c) { c.moveTo(s.c[0] + s.c[2], s.c[1]); c.arc(s.c[0], s.c[1], s.c[2], 0, TAU); }
        else { c.moveTo(s[0][0], s[0][1]); for (let q = 1; q < s.length; q++) c.lineTo(s[q][0], s[q][1]); }
      }
      c.stroke();
    };
    pass(px * 0.16, 'rgba(255,40,64,0.85)', 0.11);
    pass(px * 0.05, 'rgba(255,110,128,0.95)', 0.06);
    pass(0, 'rgba(255,226,230,1)', 0.026);
    c.restore();
  }
  return cv;
}

/* ================================================================================================================ */
/* Fallback without WebGL2: a small CPU spark system drawn on the 2D layer                                          */
/* ================================================================================================================ */
function makeCPU() {
  const N = 700, P = new Float32Array(N * 8); let head = 0;
  for (let i = 0; i < N; i++) P[i * 8 + 5] = 0;
  const dot = document.createElement('canvas'); dot.width = dot.height = 32;
  const dx = dot.getContext('2d');
  if (dx) { const g = dx.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,220,225,1)'); g.addColorStop(0.25, 'rgba(255,60,90,0.8)'); g.addColorStop(1, 'rgba(120,0,20,0)'); dx.fillStyle = g; dx.fillRect(0, 0, 32, 32); }
  const api = {
    vel() {}, swirl() {},
    dye(x, y, sig, e) { if (Math.random() < 0.3 * Math.min(1, e + 0.2)) api.spawn(x, y, rnd(-20, 20), rnd(-70, -30), rnd(0.8, 1.6), 4, sig * 3); },
    spawn(x, y, vx, vy, life, kind, size = 0) { const o = head * 8; P[o] = x; P[o + 1] = y; P[o + 2] = vx; P[o + 3] = vy; P[o + 4] = 0; P[o + 5] = life; P[o + 6] = kind; P[o + 7] = size; head = (head + 1) % N; },
    draw(rc, k, dt, A) {
      rc.setTransform(k, 0, 0, k, 0, 0);
      const dr = Math.exp(-1.5 * dt);
      for (let i = 0; i < N; i++) {
        const o = i * 8; if (P[o + 4] >= P[o + 5]) continue;
        P[o + 2] *= dr; P[o + 3] *= dr; P[o] += P[o + 2] * dt; P[o + 1] += P[o + 3] * dt; P[o + 4] += dt;
        const f = 1 - P[o + 4] / P[o + 5], s = P[o + 7] || 7;
        rc.globalAlpha = f * A * (P[o + 6] === 4 ? 0.35 : 0.9);
        rc.drawImage(dot, P[o] - s / 2, P[o + 1] - s / 2, s, s);
      }
    },
  };
  return api;
}

/* ================================================================================================================ */
/* WebGL2 renderer: stable-fluids smoke + transform-feedback particles                                              */
/* ================================================================================================================ */
const NOISE = `
vec3 m289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 m289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 perm(vec4 x){return m289(((x*34.)+1.)*x);}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.); const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=m289(i);
  vec4 p=perm(perm(perm(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  vec3 ns=.142857142857*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 nm=1.79284291400159-.85373472095314*vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3));
  p0*=nm.x; p1*=nm.y; p2*=nm.z; p3*=nm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec2 curlN(vec2 p,float t,float e){
  float a=snoise(vec3(p.x,p.y+e,t)),b=snoise(vec3(p.x,p.y-e,t)),c=snoise(vec3(p.x+e,p.y,t)),d=snoise(vec3(p.x-e,p.y,t));
  return vec2(a-b,d-c)/(2.*e);
}`;
const V_FULL = `#version 300 es
layout(location=0) in vec2 a_p;
uniform vec2 u_tx;
out vec2 vUv; out vec2 vL; out vec2 vR; out vec2 vT; out vec2 vB;
void main(){ vUv=a_p*.5+.5; vL=vUv-vec2(u_tx.x,0.); vR=vUv+vec2(u_tx.x,0.); vT=vUv+vec2(0.,u_tx.y); vB=vUv-vec2(0.,u_tx.y); gl_Position=vec4(a_p,0.,1.); }`;
const F_HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; in vec2 vL; in vec2 vR; in vec2 vT; in vec2 vB;
out vec4 o;
`;
const F_CURL = F_HEAD + `uniform sampler2D u_v;
void main(){ float L=texture(u_v,vL).y,R=texture(u_v,vR).y,T=texture(u_v,vT).x,B=texture(u_v,vB).x; o=vec4(.5*(R-L-T+B),0.,0.,1.); }`;
const F_VORT = F_HEAD + `uniform sampler2D u_v; uniform sampler2D u_c; uniform sampler2D u_d;
uniform float u_curl; uniform float u_dt; uniform float u_t; uniform float u_turb; uniform float u_buoy; uniform vec2 u_asp;
${NOISE}
void main(){
  float L=texture(u_c,vL).x,R=texture(u_c,vR).x,T=texture(u_c,vT).x,B=texture(u_c,vB).x,C=texture(u_c,vUv).x;
  vec2 f=.5*vec2(abs(T)-abs(B),abs(R)-abs(L)); f/=length(f)+1e-4; f*=u_curl*C; f.y=-f.y;
  vec2 v=texture(u_v,vUv).xy;
  vec4 d=textureLod(u_d,vUv,1.);
  float den=min(max(d.r,0.)+max(d.g,0.),2.);
  v+=f*u_dt;
  v.y+=(max(d.r,0.)*.8+max(d.g,0.)*.35)*u_buoy*u_dt;
  v+=curlN(vUv*u_asp*2.4,u_t*.13,.07)*u_turb*u_dt*(.25+.6*den);
  o=vec4(clamp(v,-3000.,3000.),0.,1.);
}`;
const F_DIV = F_HEAD + `uniform sampler2D u_v;
void main(){ float L=texture(u_v,vL).x,R=texture(u_v,vR).x,T=texture(u_v,vT).y,B=texture(u_v,vB).y; vec2 C=texture(u_v,vUv).xy;
  if(vL.x<0.)L=-C.x; if(vR.x>1.)R=-C.x; if(vT.y>1.)T=-C.y; if(vB.y<0.)B=-C.y; o=vec4(.5*(R-L+T-B),0.,0.,1.); }`;
const F_CLEAR = F_HEAD + `uniform sampler2D u_p; uniform float u_k; void main(){ o=u_k*texture(u_p,vUv); }`;
const F_PRESS = F_HEAD + `uniform sampler2D u_p; uniform sampler2D u_div;
void main(){ float L=texture(u_p,vL).x,R=texture(u_p,vR).x,T=texture(u_p,vT).x,B=texture(u_p,vB).x; o=vec4((L+R+B+T-texture(u_div,vUv).x)*.25,0.,0.,1.); }`;
const F_GRAD = F_HEAD + `uniform sampler2D u_p; uniform sampler2D u_v;
void main(){ float L=texture(u_p,vL).x,R=texture(u_p,vR).x,T=texture(u_p,vT).x,B=texture(u_p,vB).x; vec2 v=texture(u_v,vUv).xy-vec2(R-L,T-B); o=vec4(v,0.,1.); }`;
// advection; u_rad adds a compressible radial flow for the dye only (burst outward, clench / orb inward)
const F_ADV = F_HEAD + `uniform sampler2D u_v; uniform sampler2D u_s; uniform vec2 u_vtx; uniform float u_dt; uniform vec4 u_diss; uniform vec4 u_rad; uniform vec2 u_asp;
void main(){
  vec2 c=vUv-u_dt*texture(u_v,vUv).xy*u_vtx;
  if(u_rad.z!=0.){
    vec2 d=(vUv-u_rad.xy)*u_asp; float r=length(d); float s2=u_rad.w*u_rad.w;
    float pr=u_rad.z>0.?(r/u_rad.w)*exp(.5-.5*r*r/s2):min(r/(u_rad.w*.18),1.)*exp(-.5*r*r/s2);
    c-=u_dt*u_rad.z*pr*(d/max(r,1e-4))/u_asp;
  }
  o=textureLod(u_s,c,0.)/(1.+u_diss*u_dt);
}`;
const F_SWIRL = F_HEAD + `uniform sampler2D u_v; uniform vec2 u_c; uniform vec2 u_asp; uniform vec3 u_f;
void main(){ vec2 v=texture(u_v,vUv).xy; vec2 d=(vUv-u_c)*u_asp; float r=length(d); vec2 n=d/max(r,1e-4);
  float fall=exp(-.5*r*r/(u_f.y*u_f.y))*smoothstep(0.,u_f.y*.25,r); v+=vec2(-n.y,n.x)*u_f.x*fall*u_f.z; o=vec4(v,0.,1.); }`;
const V_SPLAT = `#version 300 es
layout(location=0) in vec2 a_p; layout(location=1) in vec4 i_a; layout(location=2) in vec4 i_v;
uniform vec2 u_asp; out vec2 v_d; out vec4 v_v;
void main(){ vec2 r=i_a.z*3./u_asp; v_d=a_p*3.; v_v=i_v; gl_Position=vec4((i_a.xy+a_p*r)*2.-1.,0.,1.); }`;
const F_SPLAT = `#version 300 es
precision highp float;
in vec2 v_d; in vec4 v_v; out vec4 o;
void main(){ o=v_v*exp(-.5*dot(v_d,v_d)); }`;
// composite: crimson-to-white-hot cores (absorption-style tone curve), mip bloom, the book's aura, dark smoke
const F_SHOW = F_HEAD + `uniform sampler2D u_dye; uniform vec2 u_res; uniform float u_t; uniform float u_a; uniform float u_sh;
uniform vec4 u_bk; uniform vec4 u_bm;
${NOISE}
void main(){
  vec4 d=textureLod(u_dye,vUv,0.);
  float e0=max(d.r,0.), s=max(d.g,0.), m=clamp(max(d.b,0.)/(e0+.04),0.,1.);
  float e=e0/(1.+e0*1.1); // soft knee: dense dye stays crimson-hot instead of clipping to white
  float g=max(textureLod(u_dye,vUv,1.5).r,0.)*.35+max(textureLod(u_dye,vUv,3.).r,0.)*.4+max(textureLod(u_dye,vUv,4.5).r,0.)*.42; g=g/(1.+g*1.4)*.6;
  vec2 px=vec2(vUv.x*u_res.x,(1.-vUv.y)*u_res.y);
  vec3 col=vec3(0.);
  if(e+g>.002){
    float hn=snoise(vec3(px/u_sh*2.3,u_t*.11))*.5+.5;
    vec3 k=mix(vec3(2.35,.19,.36),vec3(1.75,.14,.95),clamp(m*.75+hn*.4-.15,0.,1.));
    vec3 core=1.-exp(-e*k*1.3);
    vec3 bloom=(1.-exp(-g*k*.85))*.8;
    col=core+bloom*(1.-core*.6);
  }
  vec2 q=mat2(u_bm.xy,u_bm.zw)*(px-u_bk.xy);
  vec2 aq=abs(q)-vec2(.8);
  float dB=length(max(aq,0.))+min(max(aq.x,aq.y),0.)-.2;
  if(dB<2.5){
    float ang=atan(q.y,q.x);
    float fl=snoise(vec3(cos(ang)*1.7,sin(ang)*1.7+dB*1.2-u_t*.35,u_t*.16))*.5+.5;
    float halo=exp(-max(dB,0.)*(3.2-1.6*fl))*smoothstep(-.5,.03,dB);
    col+=vec3(.6,.025,.07)*halo*(.4+.8*fl)*u_bk.z+vec3(1.,.12,.2)*halo*halo*u_bk.w*.9;
  }
  float sa=(1.-exp(-s*1.15))*.62;
  float far=length(px-u_bk.xy)/max(u_res.x,u_res.y);
  col*=.62*(1.-.7*smoothstep(.16,.55,far)); // keep the page legible: smoke concentrates round the book
  o=vec4((col+vec3(.045,0.,.006)*sa)*u_a,sa*u_a);
}`;
const V_PUPD = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location=0) in vec4 a_pv; layout(location=1) in vec4 a_ls;
uniform sampler2D u_vel; uniform vec2 u_res; uniform float u_pxt; uniform float u_dt; uniform float u_t;
uniform vec4 u_att; uniform float u_kill; uniform float u_fluid;
out vec4 v_a; out vec4 v_b;
${NOISE}
void main(){
  vec2 p=a_pv.xy, v=a_pv.zw; float age=a_ls.x, life=a_ls.y, seed=a_ls.z, kind=a_ls.w;
  if(age<life){
    vec2 uv=vec2(p.x/u_res.x,1.-p.y/u_res.y);
    vec2 fv=texture(u_vel,uv).xy*u_pxt; fv.y=-fv.y;
    float sh=min(u_res.x,u_res.y);
    bool ember=kind>.5&&kind<1.5, burst=kind>1.5&&kind<2.5, orb=kind>2.5;
    vec2 cn=curlN(p/sh*3.1+seed*5.,u_t*.22+seed*3.,.06);
    float cp=burst?1.6:orb?2.5:4.;
    v+=(fv*u_fluid-v)*(1.-exp(-cp*u_dt))*(u_fluid>.5?1.:.35)+cn*sh*(ember?.18:.32)*u_dt;
    if(ember) v.y-=22.*u_dt;
    if(u_att.z>0.){ vec2 dd=u_att.xy-p; float r=length(dd); float f=exp(-.5*r*r/(u_att.w*u_att.w)); v+=dd/max(r,1.)*u_att.z*f*u_dt; v*=exp(-2.2*f*u_dt); if(r<14.) age=life; }
    p+=v*u_dt; age+=u_dt*(1.+u_kill);
  }
  v_a=vec4(p,v); v_b=vec4(age,life,seed,kind);
}`;
const F_NULL = `#version 300 es
precision mediump float; out vec4 o; void main(){ o=vec4(0.); }`;
const V_PDRAW = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_c; layout(location=1) in vec4 i_pv; layout(location=2) in vec4 i_ls;
uniform vec2 u_res; uniform float u_sz; uniform float u_t; uniform float u_a;
out vec2 v_c; out vec3 v_col;
void main(){
  float age=i_ls.x, life=i_ls.y, seed=i_ls.z, kind=i_ls.w;
  if(age>=life){ gl_Position=vec4(-3.,-3.,0.,1.); v_c=vec2(0.); v_col=vec3(0.); return; }
  bool ember=kind>.5&&kind<1.5, burst=kind>1.5&&kind<2.5;
  float k=age/life;
  vec2 v=i_pv.zw; float sp=length(v); vec2 dir=sp>.001?v/sp:vec2(1.,0.);
  float w=u_sz*mix(.65,1.5,fract(seed*13.7))*(burst?1.25:ember?1.1:1.);
  float len=w+min(sp*.03,60.);
  float fade=smoothstep(0.,.06,k)*(1.-smoothstep(.45,1.,k));
  if(ember) fade*=.55+.45*sin(u_t*(7.+seed*9.)+seed*40.);
  vec2 n=vec2(-dir.y,dir.x);
  vec2 pos=i_pv.xy+dir*a_c.x*len+n*a_c.y*w;
  gl_Position=vec4(pos.x/u_res.x*2.-1.,1.-pos.y/u_res.y*2.,0.,1.);
  v_c=a_c;
  float heat=(1.-k)*(burst?1.4:1.);
  vec3 kk=mix(vec3(2.4,.3,.5),vec3(1.9,.25,1.),fract(seed*7.3)*.5);
  v_col=(1.-exp(-(.35+2.6*heat*heat)*kk))*fade*(w/len*.7+.3)*u_a;
}`;
const F_PDRAW = `#version 300 es
precision highp float;
in vec2 v_c; in vec3 v_col; out vec4 o;
void main(){ float x=1.-v_c.x*v_c.x; float f=exp(-v_c.y*v_c.y*4.5)*x, c=exp(-v_c.y*v_c.y*18.)*x; o=vec4(v_col*(f*.75+c*.6),0.); }`;

function makeRenderer(cv, MOB) {
  let gl = null;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  if (!gl) return null;
  const T2 = gl.TEXTURE_2D, FB = gl.FRAMEBUFFER, AB = gl.ARRAY_BUFFER;
  gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float');
  const progs = [], bufs = [], vaos = [];

  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const e = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('darkhold shader: ' + e); }
    return s;
  }
  function program(vs, fs, tf) {
    const p = gl.createProgram(), a = compile(gl.VERTEX_SHADER, vs), b = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, a); gl.attachShader(p, b);
    if (tf) gl.transformFeedbackVaryings(p, tf, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p); gl.deleteShader(a); gl.deleteShader(b);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('darkhold link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); if (info) u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    progs.push(p); return { p, u };
  }
  const Pc = program(V_FULL, F_CURL), Pv = program(V_FULL, F_VORT), Pd = program(V_FULL, F_DIV), Pk = program(V_FULL, F_CLEAR);
  const Pp = program(V_FULL, F_PRESS), Pg = program(V_FULL, F_GRAD), Pa = program(V_FULL, F_ADV), Pw = program(V_FULL, F_SWIRL);
  const Pshow = program(V_FULL, F_SHOW), Ps = program(V_SPLAT, F_SPLAT), Pu = program(V_PUPD, F_NULL, ['v_a', 'v_b']), Pq = program(V_PDRAW, F_PDRAW);

  // geometry
  const quad = gl.createBuffer(); bufs.push(quad);
  gl.bindBuffer(AB, quad); gl.bufferData(AB, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const qVao = gl.createVertexArray(); vaos.push(qVao);
  gl.bindVertexArray(qVao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  function instVao(buf, stride) {
    const v = gl.createVertexArray(); vaos.push(v); gl.bindVertexArray(v);
    gl.bindBuffer(AB, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(AB, buf);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16); gl.vertexAttribDivisor(2, 1);
    return v;
  }
  // splat lists (0: velocity, 1: dye), drawn instanced with additive blending straight into the current field
  const MAXS = 768, sA = [new Float32Array(MAXS * 8), new Float32Array(MAXS * 8)], nS = [0, 0], sBuf = [], sVao = [];
  for (let i = 0; i < 2; i++) { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(AB, b); gl.bufferData(AB, MAXS * 32, gl.DYNAMIC_DRAW); sBuf.push(b); sVao.push(instVao(b, 32)); }
  const swz = new Float32Array(16); let nW = 0;
  // particles: 8 floats each (x, y, vx, vy | age, life, seed, kind); ping-pong through transform feedback
  const NP = MOB ? 6144 : 14336;
  const init = new Float32Array(NP * 8);
  for (let i = 0; i < NP; i++) { init[i * 8] = -9999; init[i * 8 + 1] = -9999; init[i * 8 + 4] = 1; init[i * 8 + 5] = 0; }
  const pBuf = [0, 1].map(() => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(AB, b); gl.bufferData(AB, init, gl.DYNAMIC_COPY); return b; });
  const uVao = pBuf.map((b) => { const v = gl.createVertexArray(); vaos.push(v); gl.bindVertexArray(v); gl.bindBuffer(AB, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); return v; });
  const dVao = pBuf.map((b) => instVao(b, 32));
  gl.bindVertexArray(null);
  const tfo = gl.createTransformFeedback();
  const STG = 4096, stage = new Float32Array(STG * 8);
  let cur = 0, head = 0, stN = 0, pUntil = -1, pLive = false;
  // a 1x1 zero texture (no fluid: zero velocity, empty dye)
  const zero = gl.createTexture(); gl.bindTexture(T2, zero);
  gl.texImage2D(T2, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  // float render targets
  function canRender(ifmt, fmt) {
    const t = gl.createTexture(); gl.bindTexture(T2, t); gl.texImage2D(T2, 0, ifmt, 4, 4, 0, fmt, gl.HALF_FLOAT, null);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(FB, f); gl.framebufferTexture2D(FB, gl.COLOR_ATTACHMENT0, T2, t, 0);
    const ok = gl.checkFramebufferStatus(FB) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(FB, null); gl.deleteFramebuffer(f); gl.deleteTexture(t); return ok;
  }
  const F4 = [gl.RGBA16F, gl.RGBA], fluid = canRender(F4[0], F4[1]);
  const F2 = fluid && canRender(gl.RG16F, gl.RG) ? [gl.RG16F, gl.RG] : F4;
  const F1 = fluid && canRender(gl.R16F, gl.RED) ? [gl.R16F, gl.RED] : F4;
  function fbo(w, h, F, mips) {
    const t = gl.createTexture(); gl.bindTexture(T2, t);
    if (mips) { gl.texStorage2D(T2, Math.floor(Math.log2(Math.max(w, h))) + 1, F[0], w, h); gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else { gl.texImage2D(T2, 0, F[0], w, h, 0, F[1], gl.HALF_FLOAT, null); gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
    gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T2, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T2, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(FB, f); gl.framebufferTexture2D(FB, gl.COLOR_ATTACHMENT0, T2, t, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  }
  function dbl(w, h, F, mips) { return { r: fbo(w, h, F, mips), w: fbo(w, h, F, mips), swap() { const x = this.r; this.r = this.w; this.w = x; } }; }
  function free(o) { if (o) { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f); } }
  let S = null, bw = -1, bh = -1;
  function freeSim() { if (!S) return; [S.vel.r, S.vel.w, S.pres.r, S.pres.w, S.dye.r, S.dye.w, S.curl, S.div].forEach(free); S = null; }
  function build() {
    freeSim();
    if (!fluid) return;
    const asp = Math.max(1, cv.width) / Math.max(1, cv.height);
    const dims = (r) => (asp >= 1 ? [Math.max(8, Math.round(r * asp)), r] : [r, Math.max(8, Math.round(r / asp))]);
    const [sw, sh] = dims(MOB ? 112 : 160), [dw, dh] = dims(MOB ? 340 : 520);
    S = { sw, sh, dw, dh, vel: dbl(sw, sh, F2, false), pres: dbl(sw, sh, F1, false), curl: fbo(sw, sh, F1, false), div: fbo(sw, sh, F1, false), dye: dbl(dw, dh, F4, true), mips: true };
    gl.getError();
    gl.bindTexture(T2, S.dye.r.t); gl.generateMipmap(T2); gl.bindTexture(T2, S.dye.w.t); gl.generateMipmap(T2);
    S.mips = gl.getError() === gl.NO_ERROR;
    if (!S.mips) for (const o of [S.dye.r, S.dye.w]) { gl.bindTexture(T2, o.t); gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
    gl.bindFramebuffer(FB, null);
  }

  // css-px view, set by the power at the start of each frame (splat coordinates convert with it)
  let W = 1, H = 1, SHs = 1, now = 0;
  const tex = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(T2, t); };
  const blit = (o) => { gl.bindFramebuffer(FB, o.f); gl.viewport(0, 0, o.w, o.h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  const use = (P, tx, ty) => { gl.useProgram(P.p); gl.uniform2f(P.u.u_tx, tx, ty); return P.u; };

  function simStep(dt, t, P) {
    const ax = W / SHs, ay = H / SHs, tx = 1 / S.sw, ty = 1 / S.sh;
    if (nS[0] || nS[1]) {
      gl.useProgram(Ps.p); gl.uniform2f(Ps.u.u_asp, ax, ay);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = 0; i < 2; i++) {
        if (!nS[i]) continue;
        const o = i ? S.dye.r : S.vel.r;
        gl.bindBuffer(AB, sBuf[i]); gl.bufferSubData(AB, 0, sA[i], 0, nS[i] * 8);
        gl.bindFramebuffer(FB, o.f); gl.viewport(0, 0, o.w, o.h); gl.bindVertexArray(sVao[i]);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nS[i]);
      }
      gl.disable(gl.BLEND);
    }
    nS[0] = 0; nS[1] = 0;
    gl.bindVertexArray(qVao);
    let u;
    for (let i = 0; i < nW; i++) {
      u = use(Pw, tx, ty); tex(0, S.vel.r.t); gl.uniform1i(u.u_v, 0);
      gl.uniform2f(u.u_c, swz[i * 4], swz[i * 4 + 1]); gl.uniform2f(u.u_asp, ax, ay); gl.uniform3f(u.u_f, swz[i * 4 + 3], swz[i * 4 + 2], dt);
      blit(S.vel.w); S.vel.swap();
    }
    nW = 0;
    u = use(Pc, tx, ty); tex(0, S.vel.r.t); gl.uniform1i(u.u_v, 0); blit(S.curl);
    u = use(Pv, tx, ty); tex(0, S.vel.r.t); tex(1, S.curl.t); tex(2, S.dye.r.t);
    gl.uniform1i(u.u_v, 0); gl.uniform1i(u.u_c, 1); gl.uniform1i(u.u_d, 2);
    gl.uniform1f(u.u_curl, P.curl); gl.uniform1f(u.u_dt, dt); gl.uniform1f(u.u_t, t); gl.uniform1f(u.u_turb, P.turb); gl.uniform1f(u.u_buoy, P.buoy); gl.uniform2f(u.u_asp, ax, ay);
    blit(S.vel.w); S.vel.swap();
    u = use(Pd, tx, ty); tex(0, S.vel.r.t); gl.uniform1i(u.u_v, 0); blit(S.div);
    u = use(Pk, tx, ty); tex(0, S.pres.r.t); gl.uniform1i(u.u_p, 0); gl.uniform1f(u.u_k, 0.8); blit(S.pres.w); S.pres.swap();
    u = use(Pp, tx, ty); tex(1, S.div.t); gl.uniform1i(u.u_div, 1); gl.uniform1i(u.u_p, 0);
    for (let i = 0; i < P.iters; i++) { tex(0, S.pres.r.t); blit(S.pres.w); S.pres.swap(); }
    u = use(Pg, tx, ty); tex(0, S.pres.r.t); tex(1, S.vel.r.t); gl.uniform1i(u.u_p, 0); gl.uniform1i(u.u_v, 1); blit(S.vel.w); S.vel.swap();
    u = use(Pa, tx, ty); tex(0, S.vel.r.t); tex(1, S.vel.r.t); gl.uniform1i(u.u_v, 0); gl.uniform1i(u.u_s, 1);
    gl.uniform2f(u.u_vtx, tx, ty); gl.uniform1f(u.u_dt, dt); gl.uniform4f(u.u_diss, P.dv, P.dv, P.dv, P.dv); gl.uniform4f(u.u_rad, 0, 0, 0, 1); gl.uniform2f(u.u_asp, ax, ay);
    blit(S.vel.w); S.vel.swap();
    u = use(Pa, 1 / S.dw, 1 / S.dh); tex(0, S.vel.r.t); tex(1, S.dye.r.t); gl.uniform1i(u.u_v, 0); gl.uniform1i(u.u_s, 1);
    gl.uniform2f(u.u_vtx, tx, ty); gl.uniform1f(u.u_dt, dt); gl.uniform4f(u.u_diss, P.de, P.ds, P.de, 0);
    const r = P.rad; gl.uniform4f(u.u_rad, r[0] / W, 1 - r[1] / H, r[2] / SHs, r[3] / SHs); gl.uniform2f(u.u_asp, ax, ay);
    blit(S.dye.w); S.dye.swap();
    gl.bindFramebuffer(FB, null); // the fresh dye texture is still attached to the bound FBO
    if (S.mips) { gl.bindTexture(T2, S.dye.r.t); gl.generateMipmap(T2); }
  }
  function flush() {
    if (!stN) return;
    gl.bindBuffer(AB, pBuf[cur]);
    let i = 0;
    while (i < stN) { const n = Math.min(stN - i, NP - head); gl.bufferSubData(AB, head * 32, stage, i * 8, n * 8); head = (head + n) % NP; i += n; }
    stN = 0;
  }
  function partStep(dt, t, P) {
    flush();
    pLive = t <= pUntil;
    if (!pLive) return;
    gl.useProgram(Pu.p); const u = Pu.u;
    tex(0, S ? S.vel.r.t : zero); gl.uniform1i(u.u_vel, 0);
    gl.uniform2f(u.u_res, W, H); gl.uniform1f(u.u_pxt, S ? W / S.sw : 0); gl.uniform1f(u.u_dt, dt); gl.uniform1f(u.u_t, t);
    gl.uniform4f(u.u_att, P.att[0], P.att[1], P.att[2], P.att[3]); gl.uniform1f(u.u_kill, P.kill); gl.uniform1f(u.u_fluid, S ? 1 : 0);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.bindVertexArray(uVao[cur]);
    gl.bindBuffer(AB, null); // the TF target must not stay bound to ARRAY_BUFFER (INVALID_OPERATION in Chrome)
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tfo);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, pBuf[1 - cur]);
    gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, NP); gl.endTransformFeedback();
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD);
    cur = 1 - cur;
  }
  function render(t, P) {
    gl.bindFramebuffer(FB, null); gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (P.alpha < 0.003) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(Pshow.p); let u = Pshow.u;
    tex(0, S ? S.dye.r.t : zero); gl.uniform1i(u.u_dye, 0);
    gl.uniform2f(u.u_res, W, H); gl.uniform1f(u.u_t, t); gl.uniform1f(u.u_a, P.alpha); gl.uniform1f(u.u_sh, SHs);
    gl.uniform4f(u.u_bk, P.bk[0], P.bk[1], P.bk[2], P.bk[3]); gl.uniform4f(u.u_bm, P.bm[0], P.bm[1], P.bm[2], P.bm[3]);
    gl.bindVertexArray(qVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (pLive) {
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(Pq.p); u = Pq.u;
      gl.uniform2f(u.u_res, W, H); gl.uniform1f(u.u_sz, MOB ? 1.5 : 1.7); gl.uniform1f(u.u_t, t); gl.uniform1f(u.u_a, P.alpha);
      gl.bindVertexArray(dVao[cur]); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NP);
    }
    gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }

  return {
    fluid,
    view(w, h, t) { W = Math.max(1, w); H = Math.max(1, h); SHs = Math.min(W, H); now = t; },
    vel(x, y, sig, vx, vy) {
      if (!S || nS[0] >= MAXS) return;
      const a = sA[0], o = nS[0]++ * 8, pxT = W / S.sw;
      a[o] = x / W; a[o + 1] = 1 - y / H; a[o + 2] = sig / SHs; a[o + 3] = 0; a[o + 4] = vx / pxT; a[o + 5] = -vy / pxT; a[o + 6] = 0; a[o + 7] = 0;
    },
    dye(x, y, sig, e, s, m) {
      if (!S || nS[1] >= MAXS) return;
      const a = sA[1], o = nS[1]++ * 8;
      a[o] = x / W; a[o + 1] = 1 - y / H; a[o + 2] = sig / SHs; a[o + 3] = 0; a[o + 4] = e; a[o + 5] = s; a[o + 6] = e * m; a[o + 7] = 0;
    },
    swirl(x, y, sig, acc) {
      if (!S || nW >= 4) return;
      const o = nW++ * 4; swz[o] = x / W; swz[o + 1] = 1 - y / H; swz[o + 2] = sig / SHs; swz[o + 3] = acc / (W / S.sw);
    },
    spawn(x, y, vx, vy, life, kind) {
      if (stN >= STG) return;
      const o = stN++ * 8; stage[o] = x; stage[o + 1] = y; stage[o + 2] = vx; stage[o + 3] = vy; stage[o + 4] = 0; stage[o + 5] = life; stage[o + 6] = Math.random(); stage[o + 7] = kind;
      if (now + life > pUntil) pUntil = now + life;
    },
    frame(dt, t, P) {
      if (gl.isContextLost()) return;
      if (cv.width !== bw || cv.height !== bh) { bw = cv.width; bh = cv.height; build(); }
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      if (S) simStep(dt, t, P); else { nS[0] = 0; nS[1] = 0; nW = 0; }
      partStep(dt, t, P);
      render(t, P);
    },
    destroy() {
      try {
        freeSim();
        progs.forEach((p) => gl.deleteProgram(p)); bufs.forEach((b) => gl.deleteBuffer(b)); vaos.forEach((v) => gl.deleteVertexArray(v));
        gl.deleteTexture(zero); gl.deleteTransformFeedback(tfo);
        gl.bindFramebuffer(FB, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
      } catch {}
    },
  };
}
