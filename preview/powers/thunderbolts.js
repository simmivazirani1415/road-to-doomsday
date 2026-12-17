// Road to Doomsday v5 · power for the Thunderbolts* badge (stop "tb"): "Rebrand*".
//
// Thumbs up, a click / tap, or the Stamp button: a giant steel-and-enamel rubber stamp drops in from above (its shadow
// gathering on the "paper"), winds up, SLAMS, squashes and lifts away, leaving a distressed ink mark on a dark
// translucent sticker plate. Every stamp rebrands the team again ("THE NEW AVENGERS*", "THUNDERBOLTS*", ...); after
// four, a footnote slides in ("* Results may vary."). A throw, a swipe or a pointer fling peels every sticker off.
//
// Drawing: one Canvas 2D 'over' layer plus one small DOM banner. Each mark is rendered once (ink, distress, bleed,
// plate) into its own canvas when the stamp starts falling, so a frame is a handful of drawImage calls and paths.

const YEL = '241,231,8';                                   // the title logo's yellow (sampled from media/logos/tb.png)
const INKS = ['243,229,26', '237,231,214'];                // yellow ink, off-white ink
const INKC = INKS.map((c) => `rgb(${c})`);
// "RTD" at font-stretch 62% resolves to Barlow Condensed; "RTD Display" is the same face without needing fontStretch
// support in canvas, so it leads the list.
const FD = '"RTD Display","RTD","Arial Narrow",Impact,sans-serif';
const FL = '"RTD Label","RTD","Arial Narrow",sans-serif';
const VARIANTS = [
  { main: ['THE NEW AVENGERS'], star: 1, top: 'FOR IMMEDIATE RELEASE', bot: 'O.X.E. GROUP · WATCHTOWER' },
  { main: ['THUNDERBOLTS'], star: 1, top: 'WORKING TITLE', bot: 'NAME UNDER REVIEW' },
  { main: ['NEW AVENGERS'], star: 1, top: 'APPROVED', bot: 'TRADEMARK PENDING' },
  { main: ['TERMS AND', 'CONDITIONS APPLY'], star: 2, top: 'THE FINE PRINT', bot: 'SEE FOOTNOTE' },
  { main: ['ASSETS'], star: 1, top: 'DISPOSABLE · DENIABLE', bot: 'PROPERTY OF O.X.E.' },
  { main: ['NOT AVENGERS'], star: 1, top: 'LEGAL DEPARTMENT', bot: 'DO NOT ASSEMBLE' },
];
const PAT = [[0, .02], [-.15, -.21], [.16, .2], [-.04, .33], [.18, -.3], [-.19, .12]]; // button stamps, around the badge
const MAX = 6;
const T_IN = .11, T_WIND = .25, T_HIT = .335, T_UP = .54, T_END = .92;                 // the slam, in seconds
const TAU = Math.PI * 2;
const NX = [0, 1, 0, -1], NY = [-1, 0, 1, 0], CX = [-1, 1, 1, -1], CY = [-1, -1, 1, 1];  // box sides / corners
const STL_T = [158, 164, 171], STL_B = [56, 60, 66], RUB_T = [44, 40, 37], RUB_B = [16, 15, 14];
const NECK = [0, '#25282c', .2, '#a3a9af', .34, '#e6e9ec', .6, '#5a5f65', 1, '#17191c'];
const KNOB = [0, '#3f3a00', .2, '#c4b800', .34, '#fff5a0', .56, '#d6c900', 1, '#353000'];

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const eOut = (u) => 1 - (1 - u) ** 3;
const eInOut = (u) => (u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const rgbK = (c, k) => `rgb(${c[0] * k | 0},${c[1] * k | 0},${c[2] * k | 0})`;

function rrect(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
// the Thunderbolts* asterisk: three flat-ended bars (one upright, two at ±30°), like the one on the badge
function starPath(c, x, y, size, armW, rot = 0) {
  const L = size / 2, w = armW / 2;
  for (let i = 0; i < 3; i++) {
    const a = rot + Math.PI / 2 + i * Math.PI / 3, dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
    c.moveTo(x + dx * L + px * w, y + dy * L + py * w); c.lineTo(x - dx * L + px * w, y - dy * L + py * w);
    c.lineTo(x - dx * L - px * w, y - dy * L - py * w); c.lineTo(x + dx * L - px * w, y + dy * L - py * w); c.closePath();
  }
}
const STAR_D = (() => { // the same asterisk as an SVG path (the footnote banner)
  let d = ''; const L = 42, w = 10.5;
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + i * Math.PI / 3, dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx, f = (v) => v.toFixed(2);
    d += `M${f(dx * L + px * w)} ${f(dy * L + py * w)}L${f(-dx * L + px * w)} ${f(-dy * L + py * w)}L${f(-dx * L - px * w)} ${f(-dy * L - py * w)}L${f(dx * L - px * w)} ${f(dy * L - py * w)}Z`;
  }
  return d;
})();
function spacedWidth(c, s, sp) { let w = 0; for (const ch of s) w += c.measureText(ch).width; return w + sp * (s.length - 1); }
function spacedText(c, s, cx, y, sp) { let x = cx - spacedWidth(c, s, sp) / 2; for (const ch of s) { c.fillText(ch, x, y); x += c.measureText(ch).width + sp; } }
function noise(w, h, f) {
  const c = mkCanvas(w, h), x = c.getContext('2d'), d = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = 255; d.data[i * 4 + 3] = f(Math.random()) * 255; }
  x.putImageData(d, 0, 0); return c;
}

/* ---------- the ink mark: typeset, distress, bleed, plate (rendered once per stamp) ---------- */
function buildMark(v, ink, F, maxW, dpr, NOISE, GRAIN) {
  const U = 100, mc = mkCanvas(4, 4).getContext('2d');
  mc.font = `900 ${U}px ${FD}`;
  const lw = v.main.map((s) => mc.measureText(s).width);
  const S = U * .62, SG = U * .045, LH = U * .84, CAP = U * .7, LS = U * 1.2;
  const SF = U * .165, SCAP = SF * .7, SP = U * .05, RULE = U * .34;
  mc.font = `700 ${SF}px ${FL}`;
  const topW = v.top ? spacedWidth(mc, v.top, SP) : 0, botW = v.bot ? spacedWidth(mc, v.bot, SP) : 0;
  const mainW = v.star === 2 ? LS + SG * 2 + Math.max(...lw) : Math.max(0, ...lw.slice(0, -1), lw[lw.length - 1] + SG + S);
  const cw = Math.max(mainW, topW, botW ? botW + 2 * (RULE + U * .1) : 0);
  const t1 = U * .08, g1 = U * .05, t2 = U * .024, px = U * .22, py = U * .13, inset = t1 + g1 + t2;
  const CH = (v.top ? SCAP + U * .12 : 0) + CAP + (v.main.length - 1) * LH + (v.bot ? U * .13 + SCAP : 0);
  const FW = cw + 2 * (inset + px), FH = CH + 2 * (inset + py);
  const PP = U * .2, MG = U * .3, PW = FW + 2 * PP, PH = FH + 2 * PP, TW = PW + 2 * MG, TH = PH + 2 * MG;
  const sc = Math.min(F / U, maxW / PW), R = sc * dpr;

  // 1. the print, in flat ink
  const I = mkCanvas(TW * R, TH * R), ic = I.getContext('2d');
  ic.setTransform(R, 0, 0, R, (MG + PP) * R, (MG + PP) * R);
  ic.fillStyle = ic.strokeStyle = `rgb(${ink})`;
  ic.lineWidth = t1; ic.beginPath(); rrect(ic, t1 / 2, t1 / 2, FW - t1, FH - t1, U * .07); ic.stroke();
  const ii = t1 + g1 + t2 / 2; ic.lineWidth = t2; ic.beginPath(); rrect(ic, ii, ii, FW - 2 * ii, FH - 2 * ii, U * .03); ic.stroke();
  ic.textBaseline = 'alphabetic'; ic.textAlign = 'left';
  let y = inset + py;
  if (v.top) { ic.font = `700 ${SF}px ${FL}`; spacedText(ic, v.top, FW / 2, y + SCAP, SP); y += SCAP + U * .12; }
  ic.font = `900 ${U}px ${FD}`;
  if (v.star === 2) {                                        // a leading footnote asterisk spanning both lines
    const bw = LS + SG * 2 + Math.max(...lw), x0 = FW / 2 - bw / 2;
    ic.beginPath(); starPath(ic, x0 + LS / 2, y + LS / 2 - U * .02, LS, LS * .23); ic.fill();
    v.main.forEach((s, i) => ic.fillText(s, x0 + LS + SG * 2, y + CAP + i * LH));
  } else {
    v.main.forEach((s, i) => {
      const last = i === v.main.length - 1, gw = lw[i] + (last ? SG + S : 0), x0 = FW / 2 - gw / 2, yb = y + CAP + i * LH;
      ic.fillText(s, x0, yb);
      if (last) { ic.beginPath(); starPath(ic, x0 + lw[i] + SG + S / 2, yb - CAP + S * .47, S, S * .25); ic.fill(); } // superscript
    });
  }
  y += CAP + (v.main.length - 1) * LH;
  if (v.bot) {
    y += U * .13; ic.font = `700 ${SF}px ${FL}`; spacedText(ic, v.bot, FW / 2, y + SCAP, SP);
    const ry = y + SCAP / 2 - U * .016, rh = U * .032, l = inset + px, r = FW - inset - px, gap = botW / 2 + U * .1;
    ic.fillRect(l, ry, FW / 2 - gap - l, rh); ic.fillRect(FW / 2 + gap, ry, r - FW / 2 - gap, rh);
  }

  // 2. distress: uneven pressure, mottled density, paper tooth, speckle, worn scratches
  ic.setTransform(1, 0, 0, 1, 0, 0);
  const w = I.width, h = I.height;
  ic.globalCompositeOperation = 'destination-out'; ic.imageSmoothingEnabled = true;
  ic.globalAlpha = .5; ic.drawImage(NOISE, rnd(0, 48), rnd(0, 48), 12, 12 * h / w + .5, 0, 0, w, h);
  ic.globalAlpha = .38; ic.drawImage(NOISE, rnd(0, 20), rnd(0, 20), 40, 40 * h / w + .5, 0, 0, w, h);
  const a = rnd(0, TAU), rr = Math.hypot(w, h) / 2, g = ic.createLinearGradient(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr, w / 2, h / 2);
  g.addColorStop(0, 'rgba(0,0,0,.72)'); g.addColorStop(.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ic.globalAlpha = 1; ic.fillStyle = g; ic.fillRect(0, 0, w, h);
  ic.globalAlpha = .75; ic.fillStyle = ic.createPattern(GRAIN, 'repeat'); ic.fillRect(0, 0, w, h);
  ic.fillStyle = '#000';
  const n = Math.min(2400, (w * h) / (260 * dpr));
  for (let i = 0; i < n; i++) {
    ic.globalAlpha = rnd(.5, 1); ic.beginPath();
    ic.arc(Math.random() * w, Math.random() * h, rnd(.35, 1.4) * dpr * (Math.random() < .05 ? 2.6 : 1), 0, TAU); ic.fill();
  }
  ic.strokeStyle = '#000'; ic.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const x = Math.random() * w, yy = Math.random() * h, an = rnd(-.35, .35) + (Math.random() < .5 ? 0 : Math.PI), L = w * rnd(.08, .26);
    ic.globalAlpha = rnd(.5, .9); ic.lineWidth = rnd(.6, 1.7) * dpr; ic.beginPath(); ic.moveTo(x, yy);
    ic.quadraticCurveTo(x + Math.cos(an) * L * .5 + rnd(-6, 6) * dpr, yy + Math.sin(an) * L * .5 + rnd(-6, 6) * dpr, x + Math.cos(an) * L, yy + Math.sin(an) * L); ic.stroke();
  }
  ic.globalAlpha = 1; ic.globalCompositeOperation = 'source-over';

  // 3. the sticker: a dark translucent plate with a soft drop shadow, a sheen and a fine grain; then the ink, bled
  const M = mkCanvas(I.width, I.height), mx = M.getContext('2d');
  mx.setTransform(R, 0, 0, R, MG * R, MG * R);
  mx.shadowColor = 'rgba(0,0,0,.55)'; mx.shadowBlur = U * .18 * R; mx.shadowOffsetY = U * .04 * R;
  mx.fillStyle = 'rgba(10,10,12,.64)'; mx.beginPath(); rrect(mx, 0, 0, PW, PH, U * .05); mx.fill();
  mx.shadowColor = 'transparent'; mx.shadowBlur = 0; mx.shadowOffsetY = 0;
  mx.globalCompositeOperation = 'source-atop';
  const sh = mx.createLinearGradient(0, 0, PW * .7, PH * 1.2);
  sh.addColorStop(0, 'rgba(255,255,255,.08)'); sh.addColorStop(.45, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(255,255,255,.035)');
  mx.fillStyle = sh; mx.fillRect(0, 0, PW, PH);
  mx.setTransform(1, 0, 0, 1, 0, 0); mx.globalAlpha = .08; mx.fillStyle = mx.createPattern(GRAIN, 'repeat'); mx.fillRect(0, 0, M.width, M.height);
  mx.globalAlpha = 1; mx.globalCompositeOperation = 'source-over';
  mx.setTransform(R, 0, 0, R, MG * R, MG * R);
  mx.strokeStyle = 'rgba(255,255,255,.1)'; mx.lineWidth = 1 / R; mx.beginPath(); rrect(mx, .5 / R, .5 / R, PW - 1 / R, PH - 1 / R, U * .05); mx.stroke();
  mx.setTransform(1, 0, 0, 1, 0, 0);
  mx.shadowColor = `rgba(${ink},.8)`; mx.shadowBlur = Math.max(2, U * .05 * R); mx.globalAlpha = .5; mx.drawImage(I, 0, 0);
  mx.shadowColor = 'transparent'; mx.shadowBlur = 0; mx.globalAlpha = 1; mx.drawImage(I, 0, 0);

  return {
    tex: M, ink: I, F: U * sc, cw: TW * sc, ch: TH * sc, pw: PW * sc, ph: PH * sc, fw: FW * sc, fh: FH * sc,
    label: v.star === 2 ? '*' + v.main.join(' ') : v.main.join(' ') + '*',
  };
}

/* ---------- the stamp's mount, seen from above: brushed steel, bevel, a yellow enamel index label ---------- */
function buildTop(mk, dpr) {
  const w = mk.pw, h = mk.ph, c = mkCanvas(w * dpr, h * dpr), x = c.getContext('2d'), r = mk.F * .09;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = x.createLinearGradient(0, 0, w * .35, h * 1.3);
  g.addColorStop(0, '#c4c9ce'); g.addColorStop(.45, '#80868c'); g.addColorStop(1, '#3e4247');
  x.fillStyle = g; x.beginPath(); rrect(x, 0, 0, w, h, r); x.fill();
  x.save(); x.clip();
  for (let i = 0; i < 170; i++) { x.globalAlpha = rnd(.04, .14); x.fillStyle = Math.random() < .5 ? '#fff' : '#000'; x.fillRect(rnd(-w * .2, w), rnd(0, h), rnd(w * .2, w * .9), rnd(.4, 1.1)); }
  x.globalAlpha = 1;
  const lh = h * .22, ly = h * .7, lx = w * .08, lW = w * .84;
  x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); rrect(x, lx, ly + 1.2, lW, lh, lh * .14); x.fill();
  x.fillStyle = `rgb(${YEL})`; x.beginPath(); rrect(x, lx, ly, lW, lh, lh * .14); x.fill();
  let fs = lh * .74; x.font = `900 ${fs}px ${FD}`;
  const tw = x.measureText(mk.label).width; if (tw > lW * .9) { fs *= lW * .9 / tw; x.font = `900 ${fs}px ${FD}`; }
  x.fillStyle = '#0c0c0d'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(mk.label, lx + lW / 2, ly + lh / 2 + fs * .05);
  const sk = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, mk.F * .5);
  sk.addColorStop(0, 'rgba(0,0,0,.55)'); sk.addColorStop(.7, 'rgba(0,0,0,.2)'); sk.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = sk; x.fillRect(0, 0, w, h);
  x.restore();
  const bv = x.createLinearGradient(0, 0, w, h);
  bv.addColorStop(0, 'rgba(255,255,255,.7)'); bv.addColorStop(.5, 'rgba(255,255,255,.12)'); bv.addColorStop(1, 'rgba(0,0,0,.55)');
  x.strokeStyle = bv; x.lineWidth = 2; x.beginPath(); rrect(x, 1, 1, w - 2, h - 2, r); x.stroke();
  return c;
}

export default {
  name: 'Rebrand*',
  label: 'Stamp',
  hint: { hand: 'Give it a thumbs up', pointer: 'Click to stamp', touch: 'Tap to stamp' },
  sfx: ['stamp', 'impact', 'whoosh'],
  vfx: [],
  create(host) { return createRebrand(host); },
};

function createRebrand(host) {
  const cv = host.layer({ z: 'over' });
  const ctx = cv.getContext('2d');
  const RM = !!host.reduced;
  let W = host.W, H = host.H, DPR = cv.width / Math.max(1, W);
  let time = 0, dead = false, closing = 0;
  let count = 0, since = 0, footIn = -1, footOnF = false, peelSnd = 0;
  let hx = W / 2, hy = H / 2, handT = -1e9, lastEv = -1e9;
  let charge = 0, ax = W / 2, ay = H / 2, pDown = false, downT = 0, px0 = 0, py0 = 0;
  let kick = 0, shx = 0, shy = 0, glintT = 1.2, glint = -1, tilt = 0;
  const marks = [], slams = [], rings = [];
  const PT = new Float64Array(16), FP = new Float64Array(12), FQ = new Float64Array(12), CR = new Float64Array(4);

  try { document.fonts?.load?.(`900 100px "RTD Display"`); document.fonts?.load?.(`700 20px "RTD Label"`); } catch {}

  // shared textures and sprites
  const NOISE = noise(64, 64, (r) => r ** 2.2);
  const GRAIN = noise(128, 128, (r) => (r > .7 ? (r - .7) / .3 : 0));
  const PUFF = (() => { const c = mkCanvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(232,228,214,1)'); g.addColorStop(.4, 'rgba(232,228,214,.5)'); g.addColorStop(1, 'rgba(232,228,214,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; })();
  const FLARE = (() => { const c = mkCanvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,244,1)'); g.addColorStop(.18, 'rgba(255,250,190,.75)'); g.addColorStop(.5, `rgba(${YEL},.18)`); g.addColorStop(1, `rgba(${YEL},0)`); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; })();
  const STAR = (blur, core) => { const c = mkCanvas(64, 64), x = c.getContext('2d'); x.shadowColor = `rgba(${YEL},.95)`; x.shadowBlur = blur; x.fillStyle = core; x.beginPath(); starPath(x, 32, 32, 30, 7.5); x.fill(); return c; };
  const STAR_A = STAR(5, `rgb(${YEL})`), STAR_B = STAR(14, `rgba(${YEL},.55)`);

  // particles (pooled): 1 ink droplet, 2 squeezed-out ink blob, 3 dust puff
  const P = []; for (let i = 0; i < 240; i++) P.push({ on: 0, k: 0, x: 0, y: 0, vx: 0, vy: 0, r: 0, r1: 0, age: 0, life: 1, land: 0, c: 0 });
  const spawn = () => { for (let i = 0; i < P.length; i++) if (!P[i].on) return P[i]; return null; };
  // idle: faint yellow asterisks drifting up around the badge
  const motes = []; for (let i = 0; i < (W < 720 ? 9 : 15); i++) motes.push({ x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, s: 0, al: 0, life: 1, age: 0, ph: 0, soft: false });

  // the footnote banner
  const box = host.dom('over');
  const css = document.createElement('style');
  css.textContent = `
.tbp-foot{position:absolute;display:flex;align-items:stretch;transform:translateX(calc(100% + 90px));opacity:0;transition:transform .75s cubic-bezier(.16,1.18,.3,1),opacity .3s;filter:drop-shadow(0 18px 36px rgba(0,0,0,.55))}
.tbp-foot.on{transform:none;opacity:1}
.tbp-foot.out{transform:translateX(calc(100% + 90px));opacity:0;transition:transform .45s cubic-bezier(.6,0,.8,.4),opacity .45s}
.tbp-mk{flex:none;width:clamp(56px,6.2vw,96px);display:grid;place-items:center;background:#F1E708}
.tbp-mk svg{width:64%;height:auto;fill:#0b0b0c;transform:rotate(-120deg) scale(.3);transition:transform .9s cubic-bezier(.2,1.4,.3,1) .12s}
.tbp-foot.on .tbp-mk svg{transform:none}
.tbp-tx{min-width:0;padding:clamp(10px,1.3vw,16px) clamp(14px,1.8vw,24px) clamp(11px,1.3vw,16px);background:linear-gradient(90deg,rgba(10,10,12,.92),rgba(10,10,12,.8));border-top:2px solid #F1E708;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.tbp-tx b{display:block;font-family:RTD,"RTD Display",sans-serif;font-stretch:62%;font-weight:900;font-size:clamp(30px,4.3vw,64px);line-height:.88;text-transform:uppercase;color:#EEE9DA;letter-spacing:.004em;white-space:nowrap}
.tbp-tx small{display:block;margin-top:.75em;font-family:"RTD Label",RTD,sans-serif;font-weight:600;font-size:clamp(9px,.78vw,11px);line-height:1.4;letter-spacing:.13em;text-transform:uppercase;color:rgba(238,233,218,.56)}
.tbp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`;
  const foot = document.createElement('div'); foot.className = 'tbp-foot';
  foot.innerHTML = `<div class="tbp-mk"><svg viewBox="-50 -50 100 100" aria-hidden="true"><path d="${STAR_D}"/></svg></div><div class="tbp-tx"><b><span class="tbp-sr">* </span>Results may vary.</b><small>Asset performance not guaranteed. O.X.E. Group accepts no liability for voids, rebrands or collateral damage.</small></div>`;
  box.append(css, foot);

  function placeFoot() {
    const cap = document.querySelector('.art-cap'), r = cap?.getBoundingClientRect(), s = foot.style;
    if (r && r.width && W - r.right > 600) { s.left = 'auto'; s.right = Math.round(Math.max(24, W * .04)) + 'px'; s.bottom = Math.round(H - r.bottom) + 'px'; s.maxWidth = Math.round(W - r.right - 80) + 'px'; }
    else { s.left = '12px'; s.right = '12px'; s.bottom = Math.round(r && r.height ? Math.min(H * .6, H - r.top + 10) : 110) + 'px'; s.maxWidth = 'none'; }
  }
  function footShow() { placeFoot(); foot.classList.remove('out'); void foot.offsetWidth; foot.classList.add('on'); footOnF = true; host.sfx('whoosh', { vol: .32, rate: .78 }); }
  function footHide() { footIn = -1; if (!footOnF) return; footOnF = false; foot.classList.remove('on'); foot.classList.add('out'); }

  const hero = () => { const h = host.hero(); return h && h.s > 10 ? h : { x: W / 2, y: H / 2, s: Math.min(W, H) * .5 }; };
  const fontPx = () => (W < 720 ? clamp(W * .14, 44, 66) : clamp(Math.min(W, H * 1.6) * .052, 52, 96));
  const maxPlateW = () => (W < 720 ? W * .9 : Math.min(W * .58, 900));

  /* ---------- stamping ---------- */
  function stamp(x, y) {
    if (closing || dead || slams.length >= 3) return false;
    const n = count++, v = VARIANTS[n % VARIANTS.length], ink = n % 2;
    const mk = buildMark(v, INKS[ink], fontPx(), maxPlateW(), DPR, NOISE, GRAIN);
    const hw = mk.pw / 2, hh = mk.ph / 2;
    x = W > 2 * hw + 20 ? clamp(x, hw * .85 + 10, W - hw * .85 - 10) : W / 2;
    y = H - hh - 50 > hh + 70 ? clamp(y, hh + 70, H - hh - 50) : H / 2;
    const ang = (n % 2 ? 1 : -1) * rnd(2.5, 8) * Math.PI / 180, F = mk.F;
    const D = Math.max(F * 24, H * 1.15), Zk = (k) => D * (1 - 1 / k);
    slams.push({
      x, y, ang, ca: 1, sa: 0, mk, ink, top: buildTop(mk, DPR), t: 0, hit: false, z: Zk(1.9), a: 0, sq: 1, wob: 0,
      cx: lerp(W / 2, x, .55), cy: H * 1.38 + F * 2, D,
      ZE: Zk(RM ? 1.18 : 1.9), Z0: Zk(RM ? 1.1 : 1.3), ZW: Zk(RM ? 1.1 : 1.38), ZL: Zk(RM ? 1.15 : 1.85),
      bw: mk.pw / 2, bh: mk.ph / 2, tr: F * .12, T: F * .44, rn: F * .27, Hn: F * .66, rk: Math.min(F * .62, mk.ph * .34), Hk: F * .5,
    });
    host.sfx('whoosh', { vol: .3, rate: rnd(1.3, 1.5) });
    return true;
  }
  function autoStamp() { const h = hero(), p = PAT[since % PAT.length]; return stamp(h.x + p[0] * h.s + rnd(-14, 14), h.y + p[1] * h.s + rnd(-10, 10)); }

  function impact(S) {
    S.hit = true;
    const mk = S.mk;
    marks.push({ tex: mk.tex, ink: mk.ink, cw: mk.cw, ch: mk.ch, pw: mk.pw, ph: mk.ph, x: S.x, y: S.y, ang: S.ang, a: 1, st: 0, age: 0, ox: 0, oy: 0, rot: 0, sc: 1, pk: null });
    since++;
    let live = 0; for (const m of marks) if (m.st === 0) live++;
    for (let i = 0; live > MAX && i < marks.length; i++) if (marks[i].st === 0) { marks[i].st = 1; live--; } // the oldest fade
    burst(S);
    host.sfx('stamp', { vol: 1, rate: rnd(.94, 1.06), pan: clamp(S.x / W * 2 - 1, -1, 1) * .4 });
    host.sfx('impact', { vol: .5, rate: rnd(.86, 1) });
    if (!RM) { host.shake(10); kick = 1; }
    host.flash(`rgb(${YEL})`, RM ? .03 : .06, 200);
    if (since === 4) footIn = .5;
  }

  function burst(S) {
    const F = S.mk.F, k = F / 74, hw = S.bw - F * .03, hh = S.bh - F * .03, per = 2 * (hw + hh);
    const edge = (o, out) => { // a random point on the stamp's edge, and the outward direction, in world space
      const side = Math.random() * per < 2 * hw ? (Math.random() < .5 ? 0 : 2) : (Math.random() < .5 ? 1 : 3), t = rnd(-1, 1);
      const lx = side === 1 ? hw : side === 3 ? -hw : t * hw, ly = side === 0 ? -hh : side === 2 ? hh : t * hh;
      const sp = rnd(-.6, .6), dx = NX[side] - NY[side] * sp, dy = NY[side] + NX[side] * sp, dl = Math.hypot(dx, dy);
      const ex = lx + dx / dl * out, ey = ly + dy / dl * out;
      o.x = S.x + ex * S.ca - ey * S.sa; o.y = S.y + ex * S.sa + ey * S.ca;
      return [(dx * S.ca - dy * S.sa) / dl, (dx * S.sa + dy * S.ca) / dl];
    };
    for (let i = 0; i < (RM ? 10 : 34); i++) {                 // ink flicked out from under the rubber
      const p = spawn(); if (!p) break;
      const [dx, dy] = edge(p, 0), v = rnd(260, 1150) * k * (Math.random() < .2 ? 1.5 : 1);
      Object.assign(p, { on: 1, k: 1, vx: dx * v, vy: dy * v, r: rnd(.7, 2.6) * k, age: 0, life: rnd(1.4, 2.4), land: 0, c: S.ink });
    }
    for (let i = 0; i < 10; i++) {                            // fat beads squeezed out at the edge
      const p = spawn(); if (!p) break;
      const [dx, dy] = edge(p, rnd(2, 9) * k), r = rnd(1.8, 4.6) * k;
      Object.assign(p, { on: 1, k: 2, vx: dx * r * 1.3, vy: dy * r * 1.3, r, r1: r * rnd(.35, .6), age: 0, life: rnd(1.6, 2.6), land: 1, c: S.ink });
    }
    for (let i = 0; i < (RM ? 8 : 20); i++) {                 // the dust puff
      const p = spawn(); if (!p) break;
      const [dx, dy] = edge(p, F * .1), v = rnd(110, 430) * k;
      Object.assign(p, { on: 1, k: 3, vx: dx * v, vy: dy * v, r: rnd(.22, .45) * F, r1: rnd(1, 1.8) * F, age: 0, life: rnd(.5, .95), land: 0, c: 0 });
    }
    let ring = rings.find((r) => !r.on); if (!ring && rings.length < 4) rings.push(ring = {});
    if (ring) Object.assign(ring, { on: 1, t: 0, x: S.x, y: S.y, ang: S.ang, w: S.bw * 2, h: S.bh * 2 });
  }

  /* ---------- peeling ---------- */
  function peelAll(vx, vy) {
    let n = 0; for (const m of marks) if (m.st === 0) n++;
    if (!n || closing) return false;
    const L = Math.hypot(vx, vy); let dx = 1, dy = -.15;
    if (L > 1) { dx = vx / L; dy = vy / L; } else { const l = Math.hypot(dx, dy); dx /= l; dy /= l; }
    const sp = clamp(L, 700, 2600);
    let lo = Infinity, hi = -Infinity;
    for (const m of marks) if (m.st === 0) { const s = m.x * dx + m.y * dy; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    for (const m of marks) {
      if (m.st !== 0) continue;
      const s = m.x * dx + m.y * dy, delay = (hi > lo ? (s - lo) / (hi - lo) : 0) * .22 + Math.random() * .04; // the sweep reaches the trailing ones first
      const c = Math.cos(-m.ang), sn = Math.sin(-m.ang), ldx = dx * c - dy * sn, ldy = dx * sn + dy * c;
      const ext = Math.abs(ldx) * m.pw / 2 + Math.abs(ldy) * m.ph / 2;
      m.st = 2; m.pk = { t: -delay, dx, dy, ldx, ldy, s0: -ext, s1: ext, f: -ext, sp, spin: (Math.random() < .5 ? -1 : 1) * rnd(1.3, 2.4), snd: false };
    }
    since = 0; peelSnd = 0; footHide();
    host.sfx('whoosh', { vol: .55, rate: rnd(.85, 1) });
    return true;
  }
  function updPeel(m, dt) {
    const k = m.pk; k.t += dt; if (k.t < 0) return false;
    const FOLD = RM ? .4 : .24, span = k.s1 - k.s0;
    if (k.t < FOLD) { k.f = k.s0 + span * .55 * eInOut(k.t / FOLD); m.sc = 1 + .025 * (k.t / FOLD); return false; }
    const tf = k.t - FOLD;
    if (!k.snd) { k.snd = true; if (peelSnd++ < 2) host.sfx('whoosh', { vol: .3, rate: rnd(1.1, 1.4) }); }
    k.f = k.s0 + span * (.55 + .25 * clamp(tf / .3));
    const dist = k.sp * .35 * tf + .5 * (RM ? 1400 : 3400) * tf * tf;
    m.ox = k.dx * dist; m.oy = k.dy * dist;
    if (!RM) m.rot = k.spin * (tf * .9 + tf * tf * 1.6);
    m.a = 1 - sstep(.18, .5, tf);
    return tf > .55;
  }

  /* ---------- drawing helpers ---------- */
  const base = () => ctx.setTransform(DPR, 0, 0, DPR, shx * DPR, shy * DPR);
  function proj(S, lx, ly, z, i) {
    const wx = S.x + lx * S.ca - ly * S.sa, wy = S.y + lx * S.sa + ly * S.ca, k = S.D / (S.D - z);
    PT[i * 2] = S.cx + (wx - S.cx) * k; PT[i * 2 + 1] = S.cy + (wy - S.cy) * k;
  }
  function level(S, z) { // the affine map of a horizontal plane at height z (perspective about the camera point)
    const k = S.D / (S.D - z);
    ctx.setTransform(DPR * k, 0, 0, DPR * k, DPR * (S.cx * (1 - k) + shx), DPR * (S.cy * (1 - k) + shy));
    ctx.translate(S.x, S.y); ctx.rotate(S.ang + S.wob);
  }
  function hull(x1, y1, r1, x2, y2, r2) { // convex hull of two circles (a cylinder seen in perspective)
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
    if (L <= Math.abs(r1 - r2) + 1e-3) { const b = r1 > r2; ctx.arc(b ? x1 : x2, b ? y1 : y2, Math.max(r1, r2), 0, TAU); return; }
    const a = Math.atan2(dy, dx), b = Math.acos(clamp((r1 - r2) / L, -1, 1));
    ctx.arc(x1, y1, r1, a + b, a - b + TAU); ctx.arc(x2, y2, r2, a - b, a + b); ctx.closePath();
  }
  function cyl(x1, y1, r1, x2, y2, r2, stops) {
    ctx.beginPath(); hull(x1, y1, r1, x2, y2, r2);
    let vx = x2 - x1, vy = y2 - y1, L = Math.hypot(vx, vy); if (L < 1e-3) { vx = 0; vy = -1; L = 1; }
    const nx = -vy / L, ny = vx / L, r = Math.max(r1, r2), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const g = ctx.createLinearGradient(mx - nx * r, my - ny * r, mx + nx * r, my + ny * r);
    for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
    ctx.fillStyle = g; ctx.fill();
  }
  function drawBox(S, hw, hh, za, zb, cTop, cBot) {
    for (let i = 0; i < 4; i++) { proj(S, CX[i] * hw, CY[i] * hh, za, i); proj(S, CX[i] * hw, CY[i] * hh, zb, i + 4); }
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3, nx = NX[i] * S.ca - NY[i] * S.sa, ny = NX[i] * S.sa + NY[i] * S.ca;
      const lx = (CX[i] + CX[j]) * .5 * hw, ly = (CY[i] + CY[j]) * .5 * hh;
      const mx = S.x + lx * S.ca - ly * S.sa, my = S.y + lx * S.sa + ly * S.ca;
      if (nx * (S.cx - mx) + ny * (S.cy - my) <= 0) continue;   // faces away from the camera
      const lit = clamp(.58 - .32 * nx + .06 * ny, .22, 1);
      const g = ctx.createLinearGradient((PT[i * 2] + PT[j * 2]) / 2, (PT[i * 2 + 1] + PT[j * 2 + 1]) / 2, (PT[i * 2 + 8] + PT[j * 2 + 8]) / 2, (PT[i * 2 + 9] + PT[j * 2 + 9]) / 2);
      g.addColorStop(0, rgbK(cBot, lit)); g.addColorStop(1, rgbK(cTop, lit));
      ctx.fillStyle = g; ctx.beginPath();
      ctx.moveTo(PT[i * 2], PT[i * 2 + 1]); ctx.lineTo(PT[j * 2], PT[j * 2 + 1]); ctx.lineTo(PT[j * 2 + 8], PT[j * 2 + 9]); ctx.lineTo(PT[i * 2 + 8], PT[i * 2 + 9]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.38)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PT[i * 2 + 8], PT[i * 2 + 9]); ctx.lineTo(PT[j * 2 + 8], PT[j * 2 + 9]); ctx.stroke();
    }
  }
  function softRect(x, y, w, h, ang, blur, alpha) { // a blurred dark rounded rectangle (via an offset canvas shadow)
    if (alpha < .005) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const K = 20000;
    ctx.globalAlpha = 1; ctx.shadowColor = `rgba(0,0,0,${alpha.toFixed(3)})`; ctx.shadowBlur = blur; ctx.shadowOffsetX = K;
    ctx.translate((x + shx) * DPR - K, (y + shy) * DPR); ctx.rotate(ang);
    ctx.fillStyle = '#000'; ctx.beginPath(); rrect(ctx, -w / 2 * DPR, -h / 2 * DPR, w * DPR, h * DPR, 6 * DPR); ctx.fill();
    ctx.restore();
  }

  function drawStamp(S, z, alpha) {
    ctx.globalAlpha = alpha;
    const F = S.mk.F, sq = S.sq, ex = 1 + (1 - sq) * .05;
    const z1 = z + S.tr * (.7 + .3 * sq), z2 = z1 + S.T * (.88 + .12 * sq), z3 = z2 + S.Hn * sq, z4 = z3 + S.Hk * (.8 + .2 * sq);
    drawBox(S, S.bw * ex - F * .04, S.bh * ex - F * .04, z, z1, RUB_T, RUB_B);     // rubber
    drawBox(S, S.bw * ex, S.bh * ex, z1, z2, STL_T, STL_B);                      // steel mount
    level(S, z2); if (ex !== 1) ctx.scale(ex, ex);
    ctx.drawImage(S.top, -S.bw, -S.bh, S.bw * 2, S.bh * 2); base();
    const kk = (zz) => S.D / (S.D - zz);
    proj(S, 0, 0, z2, 0); proj(S, 0, 0, z2 + F * .08, 1);                       // collar
    cyl(PT[0], PT[1], S.rn * 1.4 * kk(z2), PT[2], PT[3], S.rn * 1.3 * kk(z2 + F * .08), NECK);
    proj(S, 0, 0, z2 + F * .08, 0); proj(S, 0, 0, z3, 1);                        // neck
    cyl(PT[0], PT[1], S.rn * kk(z2), PT[2], PT[3], S.rn * .86 * kk(z3), NECK);
    const zm = z3 + (z4 - z3) * .45;                                              // enamel knob
    proj(S, 0, 0, z3, 0); proj(S, 0, 0, zm, 1); proj(S, 0, 0, z4, 2);
    cyl(PT[0], PT[1], S.rk * .7 * kk(z3), PT[2], PT[3], S.rk * kk(zm), KNOB);
    cyl(PT[2], PT[3], S.rk * kk(zm), PT[4], PT[5], S.rk * .84 * kk(z4), KNOB);
    const cx = PT[4], cy = PT[5], kc = S.rk * .84 * kk(z4);
    const g = ctx.createRadialGradient(cx - kc * .35, cy - kc * .42, kc * .05, cx, cy, kc);
    g.addColorStop(0, '#fffbe2'); g.addColorStop(.26, `rgb(${YEL})`); g.addColorStop(.8, '#a69a00'); g.addColorStop(1, '#5a5300');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, kc, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,252,220,.5)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(14,14,14,.92)'; ctx.beginPath(); starPath(ctx, cx, cy, kc * 1.18, kc * .3, S.ang + S.wob); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(cx - kc * .4, cy - kc * .5, kc * .3, kc * .13, -.55, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function flapPath(n) { ctx.beginPath(); ctx.moveTo(FQ[0], FQ[1]); for (let i = 1; i < n; i++) ctx.lineTo(FQ[i * 2], FQ[i * 2 + 1]); ctx.closePath(); }
  function drawPeeled(m, a) {
    const k = m.pk, dx = k.ldx, dy = k.ldy, nx = -dy, ny = dx, f = k.f, L = (m.cw + m.ch) * 2, fx = dx * f, fy = dy * f;
    ctx.save(); ctx.beginPath();                                                   // the part still stuck down
    ctx.moveTo(fx + nx * L, fy + ny * L); ctx.lineTo(fx - nx * L, fy - ny * L); ctx.lineTo(fx - nx * L + dx * L, fy - ny * L + dy * L); ctx.lineTo(fx + nx * L + dx * L, fy + ny * L + dy * L);
    ctx.closePath(); ctx.clip(); ctx.drawImage(m.tex, -m.cw / 2, -m.ch / 2, m.cw, m.ch); ctx.restore();
    const hw = m.pw / 2, hh = m.ph / 2; let n = 0, nc = 0;                        // the flap: plate ∩ {s < f}, folded over
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3, x1 = CX[i] * hw, y1 = CY[i] * hh, x2 = CX[j] * hw, y2 = CY[j] * hh, s1 = x1 * dx + y1 * dy - f, s2 = x2 * dx + y2 * dy - f;
      if (s1 <= 0) { FP[n * 2] = x1; FP[n * 2 + 1] = y1; n++; }
      if ((s1 < 0) !== (s2 < 0) && s1 !== s2) { const t = s1 / (s1 - s2), cx = x1 + (x2 - x1) * t, cy = y1 + (y2 - y1) * t; FP[n * 2] = cx; FP[n * 2 + 1] = cy; n++; if (nc < 2) { CR[nc * 2] = cx; CR[nc * 2 + 1] = cy; nc++; } }
    }
    if (n < 3) return;
    for (let i = 0; i < n; i++) { const x = FP[i * 2], y = FP[i * 2 + 1], s = x * dx + y * dy - f; FQ[i * 2] = x - 2 * s * dx; FQ[i * 2 + 1] = y - 2 * s * dy; }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 16 * DPR; ctx.shadowOffsetX = (k.dx * 7 + 2) * DPR; ctx.shadowOffsetY = (k.dy * 7 + 7) * DPR;
    ctx.fillStyle = 'rgb(34,34,38)'; flapPath(n); ctx.fill(); ctx.restore();
    ctx.save(); flapPath(n); ctx.clip();                                         // the print, mirrored through the backing
    ctx.transform(1 - 2 * dx * dx, -2 * dx * dy, -2 * dx * dy, 1 - 2 * dy * dy, 2 * f * dx, 2 * f * dy);
    ctx.globalAlpha = a * .3; ctx.drawImage(m.tex, -m.cw / 2, -m.ch / 2, m.cw, m.ch); ctx.restore();
    const w = Math.max(1, f - k.s0), g = ctx.createLinearGradient(fx, fy, fx + dx * w, fy + dy * w); // curl: bright crease, darker lip
    g.addColorStop(0, 'rgba(255,255,255,.36)'); g.addColorStop(.18, 'rgba(255,255,255,.1)'); g.addColorStop(.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = g; flapPath(n); ctx.fill();
    if (nc === 2) { ctx.strokeStyle = 'rgba(255,248,215,.6)'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(CR[0], CR[1]); ctx.lineTo(CR[2], CR[3]); ctx.stroke(); }
  }
  function drawMark(m, ga) {
    const a = m.a * ga; if (a <= .004) return;
    ctx.save(); ctx.translate(m.x + m.ox, m.y + m.oy); ctx.rotate(m.ang + m.rot); if (m.sc !== 1) ctx.scale(m.sc, m.sc);
    ctx.globalAlpha = a;
    const pk = m.pk;
    if (!pk || pk.f <= pk.s0 + .5) {
      ctx.drawImage(m.tex, -m.cw / 2, -m.ch / 2, m.cw, m.ch);
      if (m.ink) { // wet ink: brighter and a touch wider right after the print, drying over a second and a half
        const w = 1 - sstep(0, 1.6, m.age), s = 1 + .014 * w;
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * w * .5;
        ctx.drawImage(m.ink, -m.cw * s / 2, -m.ch * s / 2, m.cw * s, m.ch * s); ctx.globalCompositeOperation = 'source-over';
      }
    } else drawPeeled(m, a);
    ctx.restore();
  }
  function resetMote(o, first) {
    const h = hero(), a = Math.random() * TAU, r = h.s * rnd(.3, .95);
    Object.assign(o, { x: h.x + Math.cos(a) * r * 1.25, y: h.y + Math.sin(a) * r * .85, vx: rnd(-6, 6), vy: rnd(-22, -7), rot: rnd(0, TAU), vr: rnd(-.6, .6), s: rnd(5, 13) * (W < 720 ? .8 : 1), al: rnd(.14, .42), life: rnd(5, 10), ph: rnd(0, TAU), soft: Math.random() < .45 });
    o.age = first ? rnd(0, o.life) : 0;
  }
  motes.forEach((o) => resetMote(o, true));

  /* ---------- the instance ---------- */
  return {
    frame(dt, input) {
      if (dead) return;
      dt = Math.min(.05, Math.max(0, dt || 0)); time += dt;
      if (closing) closing += dt;
      const ga = closing ? 1 - clamp(closing / .45) : 1;
      W = host.W; H = host.H; DPR = cv.width / Math.max(1, W);
      const now = host.now();

      // input: remember the hand, read pointer presses (a long press that isn't a tap still stamps on release)
      if (input.src === 'hand') { hx = input.x; hy = input.y; handT = now; }
      if (input.src === 'pointer') {
        if (input.down && !pDown) { pDown = true; downT = now; px0 = input.x; py0 = input.y; }
        else if (!input.down && pDown) { pDown = false; if (now - lastEv > 90 && now - downT > 300 && Math.hypot(input.x - px0, input.y - py0) < 26) stamp(input.x, input.y); }
      } else pDown = false;
      if (input.src) tilt += ((clamp(input.tip.x / W * 2 - 1, -1, 1) * .55) - tilt) * (1 - Math.exp(-dt * 4));
      const aiming = !closing && ((input.src === 'hand' && input.pose === 'thumb') || (input.src === 'pointer' && input.down && now - downT > 110));
      if (aiming) { const k = 1 - Math.exp(-dt * 14); ax += (input.x - ax) * k; ay += (input.y - ay) * k; if (charge <= 0) { ax = input.x; ay = input.y; } }
      charge = clamp(charge + (aiming ? dt / .5 : -dt * 4));

      // updates
      if (footIn > 0) { footIn -= dt; if (footIn <= 0) { footIn = -1; if (since >= 4 && !closing) footShow(); } }
      for (let i = slams.length - 1; i >= 0; i--) {
        const S = slams[i]; S.t += dt; const t = S.t; let z, a = 1, sq = 1, wob = 0;
        if (t < T_IN) { const u = t / T_IN; z = lerp(S.ZE, S.Z0, eOut(u)); a = eOut(u); }
        else if (t < T_WIND) z = lerp(S.Z0, S.ZW, eInOut((t - T_IN) / (T_WIND - T_IN)));       // wind-up
        else if (t < T_HIT) { const u = (t - T_WIND) / (T_HIT - T_WIND); z = lerp(S.ZW, 0, u * u * u); } // the slam
        else if (t < T_UP) { const u = t - T_HIT; z = 0; sq = 1 - (RM ? .06 : .22) * Math.exp(-u * 16) * Math.cos(u * 40); wob = Math.sin(u * 30) * Math.exp(-u * 10) * (RM ? 0 : .012); }
        else { const u = Math.min(1, (t - T_UP) / (T_END - T_UP)); z = S.ZL * u * u; a = 1 - sstep(.3, 1, u); } // lift away
        S.z = z; S.a = a; S.sq = sq; S.wob = wob; S.ca = Math.cos(S.ang + wob); S.sa = Math.sin(S.ang + wob);
        if (!S.hit && t >= T_HIT) impact(S);
        if (t >= T_END) slams.splice(i, 1);
      }
      for (let i = marks.length - 1; i >= 0; i--) {
        const m = marks[i]; m.age += dt;
        if (m.ink && m.age > 1.7) m.ink = null;
        if (m.st === 1) { m.a -= dt / .45; m.sc = 1 - (1 - Math.max(0, m.a)) * .03; if (m.a <= 0) marks.splice(i, 1); }
        else if (m.st === 2 && updPeel(m, dt)) marks.splice(i, 1);
      }
      for (let i = 0; i < P.length; i++) {
        const p = P[i]; if (!p.on) continue; p.age += dt;
        if (p.age >= p.life) { p.on = 0; continue; }
        if (p.k === 1 && !p.land) { const d = Math.exp(-7.5 * dt); p.vx *= d; p.vy *= d; p.x += p.vx * dt; p.y += p.vy * dt; if (p.vx * p.vx + p.vy * p.vy < 900) p.land = 1; }
        else if (p.k === 3) { const d = Math.exp(-4 * dt); p.vx *= d; p.vy *= d; p.x += p.vx * dt; p.y += p.vy * dt - 14 * dt; }
      }
      for (const o of motes) { o.age += dt; if (o.age > o.life) resetMote(o, false); o.x += (o.vx + Math.sin(time * .7 + o.ph) * 5) * dt; o.y += o.vy * dt; o.rot += o.vr * dt; }
      glintT -= dt; if (glintT <= 0 && glint < 0) { glint = 0; glintT = rnd(2.6, 4.4); }
      if (glint >= 0) { glint += dt / .85; if (glint >= 1) glint = -1; }
      if (kick > 0) { kick = Math.max(0, kick - dt / .32); const s = 6 * kick * kick; shx = rnd(-s, s); shy = rnd(-s, s); } else shx = shy = 0;

      // draw
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (ga <= 0) return;
      const h = hero();
      // idle asterisks
      for (const o of motes) {
        const env = Math.sin(Math.PI * clamp(o.age / o.life)) * (.65 + .35 * Math.sin(time * 1.3 + o.ph));
        const al = o.al * env * ga; if (al < .01) continue;
        const sc = o.s / 30, c = Math.cos(o.rot) * sc * DPR, s = Math.sin(o.rot) * sc * DPR;
        ctx.setTransform(c, s, -s, c, (o.x + shx) * DPR, (o.y + shy) * DPR); ctx.globalAlpha = al; ctx.drawImage(o.soft ? STAR_B : STAR_A, -32, -32);
      }
      // the badge's asterisk glints
      if (glint >= 0) {
        const I = Math.sin(Math.PI * glint) ** 2, gx = h.x + h.s * .13 * Math.cos(tilt), gy = h.y + h.s * .01, r = .3 + glint * .35;
        ctx.globalCompositeOperation = 'lighter';
        const fl = (lx, ly, rot, al) => { const c = Math.cos(rot) * DPR, s = Math.sin(rot) * DPR; ctx.setTransform(c * lx / 64, s * lx / 64, -s * ly / 64, c * ly / 64, (gx + shx) * DPR, (gy + shy) * DPR); ctx.globalAlpha = al * ga; ctx.drawImage(FLARE, -32, -32); };
        fl(h.s * .16 * I, h.s * .16 * I, 0, .85 * I);
        fl(h.s * .62 * I, h.s * .016, r, .8 * I);
        fl(h.s * .3 * I, h.s * .012, r + Math.PI / 2, .6 * I);
        const sc = h.s * .075 / 30, c = Math.cos(r) * sc * DPR, s = Math.sin(r) * sc * DPR;
        ctx.setTransform(c, s, -s, c, (gx + shx) * DPR, (gy + shy) * DPR); ctx.globalAlpha = .55 * I * ga; ctx.drawImage(STAR_A, -32, -32);
        ctx.globalCompositeOperation = 'source-over';
      }
      base();
      // anticipation: the shadow of the stamp gathers where it will land
      if (charge > .01) { const F = fontPx(); softRect(ax, ay, Math.min(maxPlateW(), F * 7), F * 2.4, (count % 2 ? 1 : -1) * .08, (42 - 30 * charge) * DPR, .34 * charge * ga); }
      // marks
      for (const m of marks) drawMark(m, ga);
      base(); ctx.globalAlpha = 1;
      // ink droplets and beads
      ctx.lineCap = 'round';
      for (let i = 0; i < P.length; i++) {
        const p = P[i]; if (!p.on || p.k === 3) continue;
        const al = (1 - sstep(p.life - .6, p.life, p.age)) * ga; if (al < .01) continue;
        ctx.globalAlpha = al;
        if (p.k === 1 && !p.land) { ctx.strokeStyle = INKC[p.c]; ctx.lineWidth = p.r * 2; ctx.beginPath(); ctx.moveTo(p.x - p.vx * .022, p.y - p.vy * .022); ctx.lineTo(p.x, p.y); ctx.stroke(); }
        else {
          const g = p.k === 2 ? Math.min(1, p.age / .07) : 1; ctx.fillStyle = INKC[p.c]; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.12 * g, 0, TAU); ctx.fill();
          if (p.k === 2) { ctx.beginPath(); ctx.arc(p.x + p.vx, p.y + p.vy, p.r1 * g, 0, TAU); ctx.fill(); }
        }
      }
      // dust
      for (let i = 0; i < P.length; i++) {
        const p = P[i]; if (!p.on || p.k !== 3) continue;
        const u = p.age / p.life, r = lerp(p.r, p.r1, eOut(u)), al = .24 * (1 - u) ** 1.5 * Math.min(1, u / .08) * ga; if (al < .005) continue;
        ctx.globalAlpha = al; ctx.drawImage(PUFF, p.x - r, p.y - r, r * 2, r * 2);
      }
      // the air ring pushed out from under the stamp
      for (const g of rings) {
        if (!g.on) continue; g.t += dt; const u = g.t / .38; if (u >= 1) { g.on = 0; continue; }
        const s = 1 + .28 * eOut(u); ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.ang);
        ctx.globalAlpha = .4 * (1 - u) * ga; ctx.strokeStyle = '#ece6d4'; ctx.lineWidth = 2.5 * (1 - u) + .5;
        ctx.beginPath(); rrect(ctx, -g.w * s / 2, -g.h * s / 2, g.w * s, g.h * s, 8); ctx.stroke(); ctx.restore();
      }
      // the stamps in flight: shadow on the paper, motion-blur ghosts while slamming, then the stamp
      for (const S of slams) {
        const z = S.z, off = z * .12;
        softRect(S.x + off * .55, S.y + off, S.bw * 2 * (1 + z / S.D * .5), S.bh * 2 * (1 + z / S.D * .5), S.ang + S.wob, (3 + z * .1) * DPR, (.62 * (1 - clamp(z / (S.Z0 * 1.6))) ** 1.3 + .05) * S.a * ga);
        if (!RM && S.t > T_WIND && S.t < T_HIT) { drawStamp(S, z + (S.ZW - z) * .3, .16 * ga); drawStamp(S, z + (S.ZW - z) * .14, .3 * ga); }
        drawStamp(S, z, S.a * ga);
      }
      ctx.globalAlpha = 1;
    },
    event(ev) {
      if (dead || closing || !ev) return false;
      switch (ev.type) {
        case 'thumb': // consumed, so a thumbs up in this viewer stamps instead of saving the stop
          if (host.now() - handT < 600) stamp(hx, hy); else autoStamp();
          return true;
        case 'tap': lastEv = host.now(); stamp(ev.x, ev.y); return true;
        case 'throw': lastEv = host.now(); return peelAll(ev.vx || 0, ev.vy || 0);
        case 'swipe': return peelAll((ev.dir < 0 ? -1 : 1) * 1500, -140);
        default: return false;
      }
    },
    trigger() { autoStamp(); },
    resize(w, h) { W = w; H = h; DPR = cv.width / Math.max(1, W); },
    release() { closing = 1e-4; footHide(); return 480; },
    destroy() { dead = true; marks.length = 0; slams.length = 0; rings.length = 0; for (const p of P) p.on = 0; },
  };
}
