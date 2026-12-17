// Road to Doomsday v5 · power: "Space Stone portal" (The Avengers, 2012 · the Tesseract).
// Idle: the cube's cyan light breathes and pours thin light filaments toward the hand / pointer.
// Open: `spread` (fist bursting open), an open hand held still near the cube for 1 s, a pointer hold, or the button.
//   A portal tears open (swirling vortex, bright crackling rim, spiral particles, a parallax star tunnel into another
//   place), follows the hand with lag and grows with input.spread. A cyan beam shoots from the cube to the top of the
//   screen and a braided stream feeds the portal (Stark Tower). Close: `pull`, hand gone, 8 s (hand) / 5 s (button),
//   pointer release: the portal collapses and implodes in a flash.
// Shares the stop with Thor (mjolnir.js): never consumes clench, throw, tap, back or fling.
// One WebGL2 layer, premultiplied blending: alpha 0 = additive light, alpha 1 = the portal's opaque interior.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (c, t, rate, dt) => c + (t - c) * (1 - Math.exp(-rate * dt));
const outBack = (x, s) => { const y = x - 1; return 1 + (s + 1) * y * y * y + s * y * y; };
const outCubic = (x) => 1 - (1 - x) * (1 - x) * (1 - x);
function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function noise1(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = hash1(i); return (a + (hash1(i + 1) - a) * u) * 2 - 1; }

const COL = [
  [0.85, 0.98, 1.0], // 0 white-cyan
  [0.42, 0.88, 1.0], // 1 cyan
  [0.20, 0.52, 1.0], // 2 blue
  [0.10, 0.28, 0.95], // 3 deep blue
  [0.62, 0.70, 1.0], // 4 pale violet-blue
];
const K_ORBIT = 1, K_SPARK = 2, K_RISER = 3, K_FEED = 4, K_MOTE = 5, K_EMBER = 6, K_GLINT = 7;
const CT = 0.46; // collapse duration (s)

/* ---------------- shaders ---------------- */
const NOISE = `
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p, float P){ vec2 i = floor(p), f = fract(p), u = f*f*(3.-2.*f); float x0 = mod(i.x, P), x1 = mod(i.x + 1., P);
  return mix(mix(h12(vec2(x0, i.y)), h12(vec2(x1, i.y)), u.x), mix(h12(vec2(x0, i.y + 1.)), h12(vec2(x1, i.y + 1.)), u.x), u.y); }
float fbm3(vec2 p, float P){ return .5*vn(p, P) + .25*vn(p*2., P*2.) + .125*vn(p*4., P*4.); }
float fbm4(vec2 p, float P){ return fbm3(p, P) + .0625*vn(p*8., P*8.); }
`;

const VS_RECT = `#version 300 es
layout(location=0) in vec2 aC;
uniform vec4 uRect; uniform vec2 uView;
out vec2 vPx;
void main(){ vPx = mix(uRect.xy, uRect.zw, aC); vec2 c = vPx / uView * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0.0, 1.0); }`;

const FS_PORTAL = `#version 300 es
precision highp float;
in vec2 vPx; out vec4 o;
uniform vec2 uC, uPar;
uniform float uR, uR0, uAp, uE, uT, uSpin, uWarp, uStreak, uTear, uShock, uShockA, uCore, uVidA;
uniform mat2 uM;
uniform sampler2D uVid;
const float TAU = 6.2831853;
${NOISE}
void main(){
  vec2 rp = vPx - uC;
  vec2 q = uM * (rp / uR);
  float r = length(q);
  float an = atan(q.y, q.x) / TAU + .5;
  float px = 1. / uR;
  float ap = uAp;
  vec3 col = vec3(0.); float al = 0.;
  float en = fbm3(vec2(an*10., uT*.55), 10.);
  float tn = vn(vec2(an*36., uT*4.), 36.);
  float edge = ap * (1. + .07*(en - .44) + uTear*.32*(tn - .5));
  float d = r - edge;
  float vis = smoothstep(0., .06, ap);
  if (vis > 0.) {
    // ---------- inside: another place ----------
    if (d < 2.*px) {
      float qn = clamp(r / max(edge, 1e-4), 0., 1.);
      vec2 fv = uM * (rp / uR0) * .85 + uPar;
      float cs = cos(uSpin*.04), sn = sin(uSpin*.04);
      fv = mat2(cs, -sn, sn, cs) * fv;
      float n1 = fbm4(fv*1.4 + vec2(3.1, uT*.015), 4096.);
      float n2 = fbm3(fv*3.1 + vec2(n1*1.6, -uT*.02), 4096.);
      vec3 sp = vec3(.003, .006, .022);
      sp += vec3(.16, .07, .42) * pow(n1, 3.2) * 1.5;
      sp += vec3(.02, .30, .42) * pow(n2, 4.) * 2.4 * smoothstep(.3, .7, n1);
      vec2 g = fv * 26.; vec2 ci = floor(g), cf = fract(g) - .5;
      float hs = h12(ci);
      vec2 off = vec2(h12(ci + 7.3), h12(ci + 1.9)) - .5;
      float sd = length(cf - off*.7) * (uR0 / (.85*26.));
      sp += vec3(.75, .85, 1.) * exp(-sd*sd*1.6) * step(.86, hs) * (.55 + .45*sin(uT*2.3 + hs*60.)) * (hs - .86) * 9.;
      // parallax star tunnel
      float z0 = .42 / max(qn, .002);
      float tw = an + uSpin*.015 + z0*.012;
      vec3 tun = vec3(0.);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float N = 40. + fi*28.;
        float k = 1. + fi*.55;
        float den = 2.2 + fi*.9;
        vec2 gg = vec2(fract(tw + fi*.31) * N, (z0*k + uWarp*(1. + fi*.35)) * den);
        vec2 c2 = floor(gg), f2 = fract(gg) - .5;
        c2.x = mod(c2.x, N);
        float h = h12(c2 + fi*17.13);
        if (h > .55) {
          vec2 o2 = (vec2(h12(c2 + 3.7), h12(c2 + 9.1)) - .5) * vec2(.5, .3);
          vec2 dd = f2 - o2;
          float pxx = N / (TAU * max(r, 1e-3) * uR);
          float pxy = den * .42 * k / (qn*qn*max(edge, 1e-3)*uR);
          dd.y = sign(dd.y) * max(abs(dd.y) - uStreak*.5, 0.);
          vec2 dp = dd / vec2(pxx, pxy);
          float sz = .6 + 1.0*h12(c2 + 5.5);
          float s = exp(-dot(dp, dp) / (sz*sz));
          float br = smoothstep(.05, .55, qn) * (h - .55) * 2.6 / (1. + uStreak*1.5);
          tun += mix(vec3(.55, .75, 1.), vec3(.9, .97, 1.), h) * s * br;
        }
      }
      // vortex wall (log-polar swirl), darkening toward the vanishing point
      float lq = log(max(qn, 1e-3));
      float P = 7.;
      float w = fbm3(vec2(an*P + (lq*1.3 + uSpin/TAU)*P, lq*2.2 - uT*.5 - uWarp*.3), P);
      float wall = smoothstep(.25, 1., qn) * pow(w, 2.2) * 2.2;
      vec3 wallC = mix(vec3(.05, .25, .9), vec3(.45, .9, 1.), smoothstep(.6, 1., qn));
      vec3 inC = sp * (.55 + .45*smoothstep(1., .3, qn)) + tun + wallC * wall * .9;
      inC += vec3(.55, .7, 1.) * exp(-qn*qn*40.) * .35 * uCore;
      inC += vec3(.2, .6, 1.) * pow(qn, 6.) * .5;
      if (uVidA > 0.) {
        vec2 vq = q / max(edge, .05);
        float c3 = cos(uSpin*.3), s3 = sin(uSpin*.3);
        vq = mat2(c3, -s3, s3, c3) * vq;
        vec3 vc = texture(uVid, vec2(.5) + vq * vec2(.28, .5) * .9).rgb;
        inC = 1. - (1. - inC) * (1. - vc * uVidA * smoothstep(1., .7, qn));
      }
      float inside = 1. - smoothstep(-1.2*px, 1.2*px, d);
      col += inC * inside;
      al += inside;
    }
    // ---------- rim ----------
    if (d > -.45 && d < .7) {
      float ad = abs(d);
      float rn = fbm3(vec2(an*20. + uSpin*3.18, uT*1.3), 20.);
      float core = exp(-pow(ad / (1.5*px), 2.));
      float g1 = exp(-ad / (6.*px));
      float g2 = exp(-ad / .11);
      float g3 = exp(-max(d, 0.) / .35) * step(0., d);
      float kn = .45 + 1.2*rn;
      vec3 rim = vec3(.92, 1., 1.) * core * 1.1
               + vec3(.4, .88, 1.) * g1 * .75 * kn
               + vec3(.12, .45, 1.) * g2 * .45 * kn
               + vec3(.06, .2, .75) * g3 * .22;
      for (int j = 0; j < 2; j++) {
        float fj = float(j);
        float P2 = 26. + fj*14.;
        float wob = vn(vec2(an*P2, uT*(5. + fj*3.) + fj*9.), P2) - .5;
        float dd2 = d - (wob*.09 + (fj - .5)*.03) * (1. + uTear);
        float line = exp(-pow(dd2 / (1.1*px), 2.)) + .35*exp(-abs(dd2) / (5.*px));
        float P3 = 7. + fj*4.;
        float seg = smoothstep(.55, .8, vn(vec2(an*P3, uT*2.2 + fj*4.), P3));
        rim += vec3(.55, .92, 1.) * line * seg * .8;
      }
      col += rim * vis;
    }
    // ---------- outside: swirling cloud arms + a dark halo for contrast ----------
    if (d > 0.) {
      float ro = r / max(edge, .05);
      float lr = log(ro);
      float P4 = 5.;
      float u = an*P4 + (-lr*1.15 + uSpin/TAU)*P4;
      float v = lr*2.4 - uT*.2;
      float a1 = fbm4(vec2(u, v), P4);
      float a2 = fbm3(vec2(u*2. + 1.7, v*2.6 - uT*.3), P4*2.);
      float cut = 1. - smoothstep(1.9, 2.4, r);
      float fall = exp(-(ro - 1.)*2.1) * cut * smoothstep(0., .05, d);
      float cl = smoothstep(.3, .78, a1*.8 + a2*.35) * fall;
      vec3 armC = mix(vec3(.05, .22, .85), vec3(.5, .92, 1.), pow(cl, 1.5));
      col += armC * cl * .75 * vis;
      float halo = exp(-(ro - 1.)*1.4) * cut;
      al += halo * .5 * vis * (1. - cl*.6);
    }
  }
  if (uShockA > 0.) {
    float sd2 = r - uShock;
    float sw = .02 + .03*uShock;
    float ring = exp(-sd2*sd2 / (sw*sw));
    float trail = exp(-max(-sd2, 0.) / .25) * step(sd2, 0.) * .25;
    col += (vec3(.6, .92, 1.)*ring + vec3(.15, .45, 1.)*trail) * uShockA * (1. - smoothstep(2.0, 2.45, r / max(1., uShock / 2.)));
  }
  o = vec4(col, clamp(al, 0., 1.)) * uE;
}`;

const FS_BEAM = `#version 300 es
precision highp float;
in vec2 vPx; out vec4 o;
uniform vec2 uB; uniform float uTop, uW, uA, uT;
${NOISE}
void main(){
  float dx = vPx.x - uB.x, y = vPx.y;
  float m = smoothstep(uTop - 4., uTop + uW*14., y) * (1. - smoothstep(uB.y - uW*6., uB.y + uW*2., y));
  if (m <= 0.) { o = vec4(0.); return; }
  float n1 = vn(vec2(dx / (uW*3.), (y + uT*1400.) / (uW*30.)), 4096.);
  float n2 = vn(vec2(dx / (uW*1.2), (y + uT*2600.) / (uW*9.)), 4096.);
  float ax = abs(dx);
  float core = exp(-pow(ax / uW, 2.));
  float g1 = exp(-ax / (uW*3.));
  float g2 = exp(-ax / (uW*12.));
  float ph = y / (uW*9.) + uT*16.;
  float hx = sin(ph) * uW*2.4;
  float hl = exp(-pow((dx - hx) / (uW*.35), 2.)) * (.35 + .65*max(cos(ph), 0.));
  float hl2 = exp(-pow((dx + hx) / (uW*.35), 2.)) * (.35 + .65*max(-cos(ph), 0.));
  vec3 c = vec3(.92, 1., 1.)*core*1.4 + vec3(.35, .85, 1.)*g1*(.5 + .6*n1) + vec3(.08, .35, 1.)*g2*(.22 + .25*n2) + vec3(.6, .95, 1.)*(hl + hl2)*.55;
  float fl = .88 + .12*sin(uT*41.)*sin(uT*23.);
  o = vec4(c * uA * m * fl, 0.);
}`;

const VS_SPRITE = `#version 300 es
layout(location=0) in vec2 aC;
layout(location=1) in vec2 iP;
layout(location=2) in vec2 iS;
layout(location=3) in float iR;
layout(location=4) in vec4 iCol;
uniform vec2 uView;
out vec2 vL; out float vLen; out float vR; out vec4 vCol;
void main(){
  float L = length(iS);
  vec2 dir = L > 1e-3 ? iS / L : vec2(1., 0.);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 mid = iP - iS*.5;
  float hl = L*.5;
  vec2 loc = vec2(aC.x * (hl + iR), aC.y * iR);
  vec2 p = mid + dir*loc.x + nrm*loc.y;
  vL = loc; vLen = hl; vR = iR; vCol = iCol;
  vec2 c = p / uView * 2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.);
}`;
const FS_SPRITE = `#version 300 es
precision mediump float;
in vec2 vL; in float vLen; in float vR; in vec4 vCol; out vec4 o;
void main(){
  float ax = max(abs(vL.x) - vLen, 0.);
  float d = length(vec2(ax, vL.y)) / vR;
  float I = (exp(-d*d*10.) + .22*exp(-d*d*2.6)) * clamp(1. - d*d, 0., 1.);
  if (vCol.a > 0.) I *= exp(-pow(vL.x / (vLen + vR), 2.) * 3.5 * vCol.a);
  o = vec4(vCol.rgb * I, 0.);
}`;

const VS_STRAND = `#version 300 es
layout(location=0) in vec2 aP; layout(location=1) in float aA; layout(location=2) in vec3 aCol;
uniform vec2 uView; out float vA; out vec3 vCol;
void main(){ vA = aA; vCol = aCol; vec2 c = aP / uView * 2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.); }`;
const FS_STRAND = `#version 300 es
precision mediump float;
in float vA; in vec3 vCol; out vec4 o;
void main(){
  float a = vA, core = exp(-a*a*28.), halo = exp(-a*a*4.5);
  float m = max(max(vCol.r, vCol.g), vCol.b);
  vec3 c = vCol * (core + halo*.35) + vec3(.6, .8, 1.) * core*core * m * .6;
  o = vec4(c * (1. - a*a), 0.);
}`;

/* ---------------- module ---------------- */
export default {
  name: 'Space Stone portal',
  label: 'Open portal',
  hint: { hand: 'Open your fist wide', pointer: 'Hold to open a portal', touch: 'Press and hold to open a portal' },
  sfx: ['portal-open', 'cube-hum', 'whoosh', 'impact'],
  vfx: ['vfx-portal-blue'],
  create(host) { return createPortal(host); },
};

function createPortal(host) {
  const MOB = !!host.mobile, RED = !!host.reduced;
  const cv = host.layer({ z: 'over' });
  let gl = null, G = null, c2 = null, lost = false, dead = false, released = false;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  const onLost = (e) => { e.preventDefault(); lost = true; G = null; };
  const onRestored = () => { lost = false; try { G = initGL(gl); } catch { G = null; } };

  /* ---------- particles (struct of arrays, no per-frame allocation) ---------- */
  const NP = MOB ? 900 : 1800;
  const pk = new Uint8Array(NP), pc = new Uint8Array(NP);
  const px = new Float32Array(NP), py = new Float32Array(NP), pvx = new Float32Array(NP), pvy = new Float32Array(NP);
  const pl = new Float32Array(NP), pm = new Float32Array(NP), ps = new Float32Array(NP), pI = new Float32Array(NP);
  const pu = new Float32Array(NP), pw = new Float32Array(NP);
  let pCur = 0, orbitN = 0;
  function spawn(k, x, y, vx, vy, life, size, inten, col, u, w) {
    for (let n = 0; n < NP; n++) {
      const i = (pCur + n) % NP; if (pk[i]) continue;
      pk[i] = k; px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy; pl[i] = life; pm[i] = life; ps[i] = size; pI[i] = inten; pc[i] = col; pu[i] = u || 0; pw[i] = w ?? Math.random();
      pCur = (i + 1) % NP; return i;
    }
    return -1;
  }
  const MAXI = NP + 48, inst = new Float32Array(MAXI * 9); let ni = 0;
  function putSprite(x, y, sx, sy, size, r, g, b, taper) {
    if (ni >= MAXI || size <= 0) return; const o = ni * 9;
    inst[o] = x; inst[o + 1] = y; inst[o + 2] = sx; inst[o + 3] = sy; inst[o + 4] = size; inst[o + 5] = r; inst[o + 6] = g; inst[o + 7] = b; inst[o + 8] = taper; ni++;
  }
  const MAXV = 2600, sv = new Float32Array(MAXV * 6); let nv = 0;
  const SX = new Float32Array(64), SY = new Float32Array(64), SI = new Float32Array(64);
  function writeStrand(n, halfW, r, g, b) {
    if (n < 2 || nv + n * 2 + 2 > MAXV) return;
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? j - 1 : j, c = j < n - 1 ? j + 1 : j;
      let tx = SX[c] - SX[a], ty = SY[c] - SY[a]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
      const nx = -ty * halfW, ny = tx * halfW, I = SI[j];
      if (j === 0 && nv > 0) { // degenerate join with the previous strand
        const p = (nv - 1) * 6; for (let k = 0; k < 6; k++) sv[nv * 6 + k] = sv[p + k]; nv++;
        vert(SX[0] + nx, SY[0] + ny, 1, r * I, g * I, b * I);
      }
      vert(SX[j] + nx, SY[j] + ny, 1, r * I, g * I, b * I);
      vert(SX[j] - nx, SY[j] - ny, -1, r * I, g * I, b * I);
    }
  }
  function vert(x, y, a, r, g, b) { const o = nv * 6; sv[o] = x; sv[o + 1] = y; sv[o + 2] = a; sv[o + 3] = r; sv[o + 4] = g; sv[o + 5] = b; nv++; }
  // GL needs the instance / strand buffers above, so it is set up here
  if (gl) {
    cv.addEventListener('webglcontextlost', onLost); cv.addEventListener('webglcontextrestored', onRestored);
    try { G = initGL(gl); } catch (e) { console.warn('tesseract: GL init failed', e); G = null; }
  }
  if (!G) { try { c2 = (gl ? host.layer({ z: 'over' }) : cv).getContext('2d'); } catch { c2 = null; } }

  /* ---------- state ---------- */
  const S = { state: 'idle', mode: null, via: null, t0: 0, antic: .3, tear: -99, end: 0, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0,
    R: 100, Rt: 100, ap: 0, apC: 0, spin: 0, warp: 0, streak: 0, tearAmt: 0, shock: 0, shockA: 0, flashT: -99, fx: 0, fy: 0, fR: 100,
    beamK: 0, beamA: 0, feedA: 0, cool: 0, energy: 0, collK: 0 };
  let time = 0, fade = 1, R0 = 160, hero = { x: 0, y: 0, s: 300 };
  let inX = 0, inY = 0, inOn = 0, near = 0, palm = 90, spreadS = .5, lastPose = null, fistT = -99, fistLast = -99, spreadSeen = false, throwT = -99;
  let holdC = 0, pressC = 0, fistC = 0, charge = 0, rearm = true, rearmX = 0, rearmY = 0, lostT = 0;
  let downPrev = false, downX0 = 0, downY0 = 0, downT0 = 0, hasIn = false, srcNow = null;
  let mtx = 0, mty = 0, filA = 0;
  const acc = { orbit: 0, riser: 0, feed: 0, mote: 0, glint: 0 };
  const NF = MOB ? 5 : 7;
  const fil = [];
  for (let i = 0; i < NF; i++) fil.push({ off: (i / (NF - 1) - .5) * 1.3, seed: i * 7.31 + 1.7, ex: 0, ey: 0, init: false, reach: 0, bend: (i % 2 ? 1 : -1) * (.5 + .5 * hash1(i * 3.3)), land: hash1(i * 5.1) * TAU });
  let hum = null, humV = 0, humR = 1, humQuiet = 0;
  let video = null, vidOn = false, vidReady = false;
  host.vfx('vfx-portal-blue').then((v) => { if (!dead && v) { video = v; v.loop = true; } }).catch(() => {});

  const canOpen = () => !released && !dead && S.state === 'idle' && S.cool <= 0;
  function targetR(mode) {
    const lim = Math.min(host.W, host.H) * .44;
    if (mode === 'hand') return Math.min(lim, R0 * (.55 + .9 * spreadS));
    if (mode === 'pointer') return Math.min(lim, R0 * (1 + .12 * clamp((time - S.tear) / 3, 0, 1)));
    return Math.min(lim, R0 * 1.12);
  }
  function open(mode, x, y, antic, via) {
    if (!canOpen()) return false;
    Object.assign(S, { state: 'charge', mode, via: via || mode, t0: time, antic: RED ? Math.max(antic, .2) : antic, x, y, tx: x, ty: y, vx: 0, vy: 0, ap: 0, beamK: 0 });
    S.R = S.Rt = targetR(mode);
    S.end = time + S.antic + (mode === 'button' ? 5 : mode === 'hand' ? 8 : 30);
    lostT = 0; holdC = 0; pressC = 0; fistLast = -99;
    host.heroPulse?.();
    for (let i = 0; i < (MOB ? 24 : 48); i++) { // energy pours out of the cube toward the seed
      const a = Math.random() * TAU, rr = hero.s * (.05 + Math.random() * .16);
      spawn(K_MOTE, hero.x + Math.cos(a) * rr, hero.y + Math.sin(a) * rr, 0, 0, 1.2, 2 + Math.random() * 1.8, 1, Math.random() < .5 ? 0 : 1, 0);
    }
    return true;
  }
  function tear() {
    S.state = 'open'; S.tear = time; S.ap = 0;
    host.sfx('portal-open', { vol: .95 });
    if (!RED) host.flash('#a8ecff', .26, 420);
    host.shake(MOB ? 5 : 8, 520);
    host.heroPulse?.();
    const sc = R0 / 180, n = RED ? 40 : MOB ? 70 : 140;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (250 + Math.random() * 900) * sc;
      spawn(K_SPARK, S.x + Math.cos(a) * 4, S.y + Math.sin(a) * 4, Math.cos(a) * sp, Math.sin(a) * sp, .45 + Math.random() * .7, 2 + Math.random() * 2.2, 1.3, Math.random() < .5 ? 0 : 1, 0);
    }
    for (let i = 0; i < (MOB ? 110 : 240); i++) spawnOrbiter(1.15, 2.3);
    if (video) { try { video.currentTime = 0; video.play().catch(() => {}); vidOn = true; } catch {} }
  }
  function spawnOrbiter(r0, r1) {
    const a = Math.random() * TAU, rho = r0 + Math.random() * (r1 - r0), d = rho * S.R;
    const x = S.x + Math.cos(a) * d, y = S.y + Math.sin(a) * d, vt = 1.25 * S.R / Math.sqrt(rho);
    spawn(K_ORBIT, x, y, Math.sin(a) * vt, -Math.cos(a) * vt, 3 + Math.random() * 4, 1.6 + Math.random() * 2.2, .55 + Math.random() * .6, 2, 0);
  }
  function collapse() {
    if (S.state === 'charge') S.apC = .12; else if (S.state === 'open') S.apC = Math.max(S.ap, .15); else return;
    S.state = 'collapse'; S.t0 = time;
    host.sfx('whoosh', { vol: .55, rate: .75 });
    if (S.mode === 'hand') { rearm = false; rearmX = inX; rearmY = inY; }
  }
  function implode() {
    Object.assign(S, { state: 'idle', ap: 0, flashT: time, cool: .55, mode: null, fx: S.x, fy: S.y, fR: S.R });
    host.sfx('impact', { vol: .6, rate: 1.25 });
    if (!RED) host.flash('#cdf6ff', .3, 300);
    host.shake(MOB ? 4 : 6, 380);
    host.heroPulse?.();
    const sc = R0 / 180, n = RED ? 30 : MOB ? 50 : 100;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (180 + Math.random() * 650) * sc;
      spawn(K_SPARK, S.x, S.y, Math.cos(a) * sp, Math.sin(a) * sp, .35 + Math.random() * .6, 1.8 + Math.random() * 2, 1.4, Math.random() < .6 ? 0 : 1, 0);
    }
    for (let i = 0; i < (MOB ? 20 : 40); i++) {
      const a = Math.random() * TAU, sp = (30 + Math.random() * 120) * sc;
      spawn(K_EMBER, S.x, S.y, Math.cos(a) * sp, Math.sin(a) * sp, 1 + Math.random() * 1.4, 1.6 + Math.random() * 1.6, .8, Math.random() < .5 ? 1 : 2, 0);
    }
    if (video && vidOn) { try { video.pause(); } catch {} vidOn = false; }
  }
  function fizzle() { S.state = 'idle'; S.mode = null; S.cool = .3; S.ap = 0; }

  /* ---------- logic ---------- */
  function logic(dt, inp) {
    const W = host.W, H = host.H;
    R0 = clamp(Math.min(W, H) * (MOB ? .27 : .2), 70, 240);
    const src = released ? null : inp.src; srcNow = src;
    hasIn = src === 'hand' || src === 'pointer';
    if (hasIn) { inX = inp.x; inY = inp.y; }
    inOn = damp(inOn, hasIn ? 1 : 0, hasIn ? 6 : 2.5, dt);
    const dist = hasIn ? Math.hypot(inp.x - hero.x, inp.y - hero.y) : 1e9;
    near = damp(near, hasIn ? 1 - sstep(hero.s * .35, hero.s * 1.25, dist) : 0, 5, dt);
    const pose = src === 'hand' ? inp.pose : null;
    if (src === 'hand') { palm = inp.palm || 90; spreadS = damp(spreadS, clamp(inp.spread || 0, 0, 1), 8, dt); }
    if (pose === 'fist') { if (lastPose !== 'fist') fistT = time; fistLast = time; }
    // fallback when hands.js sends no `spread`: fist (>= .1 s) then open within .3 s
    if (!spreadSeen && pose === 'open' && lastPose !== 'open' && time - fistLast < .3 && fistLast - fistT > .1 && time - throwT > .5) open('hand', inp.x, inp.y, .14, 'spread');
    lastPose = pose;
    // open hand held still near the cube for 1 s
    const speed = Math.hypot(inp.vx || 0, inp.vy || 0);
    if (!rearm && (src !== 'hand' || pose !== 'open' || Math.hypot(inp.x - rearmX, inp.y - rearmY) > palm * 1.3)) rearm = true;
    const still = src === 'hand' && pose === 'open' && speed < Math.max(150, palm * 1.9) && dist < hero.s * .85;
    if (still && rearm && canOpen()) { holdC = Math.min(1, holdC + dt); if (holdC >= 1) open('hand', inp.x, inp.y, .16, 'still'); }
    else holdC = Math.max(0, holdC - dt * 2.5);
    // pointer press: charge for the 450 ms before the host's `hold`
    const pdown = src === 'pointer' && !!inp.down;
    if (pdown && !downPrev) { downX0 = inp.x; downY0 = inp.y; downT0 = time; }
    downPrev = pdown;
    if (pdown && S.state === 'idle' && Math.hypot(inp.x - downX0, inp.y - downY0) < 24) pressC = Math.min(1, (time - downT0) / .45);
    else pressC = Math.max(0, pressC - dt * 4);
    fistC = damp(fistC, pose === 'fist' && S.state === 'idle' ? 1 : 0, pose === 'fist' ? 5 : 3, dt);
    charge = Math.max(holdC, pressC, fistC * .7);
    if (S.cool > 0) S.cool -= dt;

    // portal follows its owner
    if (S.state === 'charge' || S.state === 'open') {
      if (S.mode === 'hand') { if (src === 'hand') { S.tx = inp.x; S.ty = inp.y; lostT = 0; } else { lostT += dt; if (lostT > .3) collapse(); } }
      else if (S.mode === 'pointer') { if (pdown) { S.tx = inp.x; S.ty = inp.y; lostT = 0; } else { lostT += dt; if (lostT > .2) collapse(); } }
      else { S.tx = W / 2 + Math.sin(time * .7) * W * .006; S.ty = H / 2 + Math.sin(time * .53) * H * .006; }
      if (time >= S.end) collapse();
    }
    if (S.state === 'charge' && time - S.t0 >= S.antic) tear();
    if (S.state !== 'idle') {
      S.Rt = targetR(S.mode || 'button'); S.R = damp(S.R, S.Rt, 5, dt);
      const w = 7.5;
      S.vx += (w * w * (S.tx - S.x) - 2 * w * S.vx) * dt; S.vy += (w * w * (S.ty - S.y) - 2 * w * S.vy) * dt;
      S.x += S.vx * dt; S.y += S.vy * dt;
    }
    // aperture
    let spinV = .8, warpV = .2; S.collK = 0;
    if (S.state === 'charge') S.ap = 0;
    else if (S.state === 'open') {
      const e = time - S.tear, k = clamp(e / .62, 0, 1);
      S.ap = outBack(k, 1.9) * (1 + .018 * Math.sin(time * 2.3) + .01 * Math.sin(time * 5.1));
      S.tearAmt = 1 - sstep(0, .9, e);
      spinV += 3.2 * Math.exp(-e * 2.2); warpV += 2.6 * Math.exp(-e * 1.8);
    } else if (S.state === 'collapse') {
      const k = clamp((time - S.t0) / CT, 0, 1); S.collK = k;
      S.ap = k < .16 ? S.apC * (1 + .08 * Math.sin(k / .16 * Math.PI / 2)) : S.apC * 1.08 * (1 - Math.pow((k - .16) / .84, 3));
      S.tearAmt = sstep(.1, .9, k);
      spinV += 6 * k * k; warpV = .2 + 1.5 * k;
      if (k >= 1) implode();
    }
    if (RED) { spinV *= .5; warpV = Math.min(warpV, .6); }
    S.spin += spinV * dt; S.warp += warpV * dt; S.streak = Math.min(.55, warpV * .17);
    // shock rings: the tear (outward), then the implosion
    S.shockA = 0;
    const eT = time - S.tear, eF = time - S.flashT;
    if (eT >= 0 && eT < .6 && S.state !== 'idle') { S.shock = .25 + eT * 5; S.shockA = (1 - eT / .6) ** 2; }
    if (eF >= 0 && eF < .45) { S.shock = .1 + eF * 6; S.shockA = .8 * (1 - eF / .45) ** 2; }
    // beam + feed
    if (S.state === 'charge' || S.state === 'open') { S.beamK = outCubic(clamp((time - S.t0) / .3, 0, 1)); S.beamA = damp(S.beamA, 1, 10, dt); }
    else S.beamA = damp(S.beamA, 0, S.state === 'collapse' ? 6 : 8, dt);
    S.feedA = damp(S.feedA, S.state === 'open' ? 1 : 0, 4, dt);
    S.energy = S.state === 'open' ? 1 : S.state === 'charge' ? .6 : S.state === 'collapse' ? .8 * (1 - S.collK) : 0;
    fade = released ? damp(fade, 0, 7, dt) : damp(fade, 1, 4, dt);

    // sound: the cube hums when you come near, swells with the portal
    const humT = released ? 0 : Math.min(.85, .12 * near + .3 * charge + .6 * S.energy);
    if (!hum && humT > .04) { hum = host.sfx('cube-hum', { loop: true, vol: humT }); humV = humT; humR = 1; humQuiet = 0; }
    if (hum) {
      if (Math.abs(humT - humV) > .02) { hum.vol(humT); humV = humT; }
      const rate = 1 + .14 * S.energy; if (Math.abs(rate - humR) > .01) { hum.rate(rate); humR = rate; }
      if (humT < .03) { humQuiet += dt; if (humQuiet > 1.5) { hum.stop(500); hum = null; } } else humQuiet = 0;
    }
    if (host.shared) host.shared.portal = { open: S.state === 'open', x: S.x, y: S.y, r: S.R * S.ap };
  }

  /* ---------- particles ---------- */
  function emit(dt) {
    const beamX = hero.x, by = hero.y - hero.s * .08;
    if (S.state === 'open') {
      const pop = RED ? 120 : MOB ? 200 : 420;
      acc.orbit += Math.max(0, pop - orbitN) * 2 * dt;
      while (acc.orbit >= 1) { acc.orbit--; spawnOrbiter(1.6, 2.35); }
    } else acc.orbit = 0;
    if (S.beamA > .3 && S.beamK > .5) {
      acc.riser += (MOB ? 40 : 70) * dt;
      while (acc.riser >= 1) { acc.riser--; spawn(K_RISER, beamX, by - Math.random() * 40, 0, -(700 + Math.random() * 900), 2, 1.6 + Math.random() * 1.6, .9, Math.random() < .5 ? 0 : 1, 0); }
    }
    if (S.feedA > .2) {
      acc.feed += (MOB ? 50 : 90) * dt;
      while (acc.feed >= 1) { acc.feed--; spawn(K_FEED, beamX, by, 0, 0, 3, 1.5 + Math.random() * 1.7, .9, Math.random() < .5 ? 0 : 1, 0); }
    }
    // motes: gather on the seed (charge) or on the hand / pointer while charging
    let mr = 0;
    if (S.state === 'charge') { mtx = S.x; mty = S.y; mr = 160; }
    else if (S.state === 'idle' && charge > .02 && hasIn) { mtx = inX; mty = inY; mr = 70 * charge; }
    if (mr > 0) {
      acc.mote += mr * dt * (MOB ? .6 : 1);
      while (acc.mote >= 1) {
        acc.mote--; const a = Math.random() * TAU, rr = (30 + R0 * .6) * (.7 + Math.random() * .6);
        spawn(K_MOTE, mtx + Math.cos(a) * rr, mty + Math.sin(a) * rr, 0, 0, 1.2, 1.6 + Math.random() * 1.6, .9, Math.random() < .5 ? 0 : 1, 0);
      }
    } else acc.mote = 0;
    if (S.state === 'idle' && !released) {
      acc.glint += (MOB ? 2 : 3.5) * dt;
      while (acc.glint >= 1) { acc.glint--; spawn(K_GLINT, hero.x + (Math.random() - .5) * hero.s * .5, hero.y + (Math.random() - .5) * hero.s * .55, (Math.random() - .5) * 6, -4 - Math.random() * 8, 1.2 + Math.random(), 1.6 + Math.random() * 1.4, .7, 0, 0); }
    }
  }
  // feed curve: beam origin -> up the beam -> into the portal (quadratic bezier)
  let f0x = 0, f0y = 0, f1x = 0, f1y = 0, f2x = 0, f2y = 0;
  function feedCurve() {
    f0x = hero.x; f0y = hero.y - hero.s * .08; f1x = hero.x; f1y = Math.min(f0y - hero.s * .3, S.y); f2x = S.x; f2y = S.y;
  }
  function stepParticles(dt) {
    const blur = 1 / 45, live = S.state === 'open' || S.state === 'collapse';
    const Rm = S.R * Math.max(S.ap, .55), Re = S.R * S.ap * .95, k = S.collK, bw = Math.max(2.2, hero.s * .0075);
    const sw = Math.sin(1.2 * dt), cw = Math.cos(1.2 * dt);
    let on = 0;
    for (let i = 0; i < NP; i++) {
      const kind = pk[i]; if (!kind) continue;
      pl[i] -= dt; if (pl[i] <= 0) { pk[i] = 0; continue; }
      let x = px[i], y = py[i], vx = pvx[i], vy = pvy[i];
      const age = pm[i] - pl[i], lf = pl[i] / pm[i];
      let I = pI[i], sz = ps[i], col = pc[i], svx = 0, svy = 0;
      if (kind === K_ORBIT) {
        if (!live) { pk[i] = K_EMBER; pl[i] = Math.min(pl[i], .6 + pw[i]); pm[i] = pl[i]; continue; }
        const rx = x - S.x, ry = y - S.y, d = Math.hypot(rx, ry) + .001, rho = d / Rm;
        const tx = ry / d, ty = -rx / d;
        const vt = (1.25 + k * 2.5) * Rm / Math.sqrt(Math.max(rho, .3)) * (RED ? .6 : 1);
        const vr = -(.1 + k * 2.2) * Rm * (1 + .3 / rho);
        const a = 1 - Math.exp(-dt * 5);
        vx += (S.vx + tx * vt + rx / d * vr - vx) * a; vy += (S.vy + ty * vt + ry / d * vr - vy) * a;
        x += vx * dt; y += vy * dt;
        if ((S.ap > .2 && d < Re && age > .05) || d < 3) { pk[i] = 0; continue; }
        const heat = sstep(1.9, 1.0, rho);
        I *= Math.min(1, age * 4) * (.45 + 1.1 * heat) * Math.min(1, lf * 4);
        col = heat > .6 ? 0 : heat > .25 ? 1 : 2; sz *= .8 + .5 * heat; svx = vx * blur; svy = vy * blur; on++;
      } else if (kind === K_SPARK) {
        const dr = Math.exp(-dt * 2.4); const nx = (vx * cw + vy * sw) * dr, ny = (-vx * sw + vy * cw) * dr; vx = nx; vy = ny;
        x += vx * dt; y += vy * dt; I *= Math.pow(lf, 1.4); svx = vx * blur * 1.4; svy = vy * blur * 1.4;
      } else if (kind === K_RISER) {
        const ox = x, oy = y; y += vy * dt;
        x = hero.x + Math.sin(pw[i] * TAU + time * 9 + y * .015) * bw * (2 + 3 * pw[i]);
        if (y < -10) { pk[i] = 0; continue; }
        I *= Math.min(1, age * 6) * S.beamA * (.4 + .6 * lf); svx = (x - ox) / dt * blur; svy = (y - oy) / dt * blur;
      } else if (kind === K_FEED) {
        const u = pu[i] += dt * (.9 + .6 * pw[i]);
        if (u >= 1 || !live) { pk[i] = 0; continue; }
        const m = 1 - u, bx = m * m * f0x + 2 * m * u * f1x + u * u * f2x, byy = m * m * f0y + 2 * m * u * f1y + u * u * f2y;
        let tx = 2 * m * (f1x - f0x) + 2 * u * (f2x - f1x), ty = 2 * m * (f1y - f0y) + 2 * u * (f2y - f1y); const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const off = Math.sin(u * 8 - time * 6 + pw[i] * TAU) * (4 + S.R * .04);
        const ox = x, oy = y; x = bx - ty * off; y = byy + tx * off;
        if (Math.hypot(x - S.x, y - S.y) < S.R * S.ap * .9) { pk[i] = 0; continue; }
        I *= S.feedA * sstep(0, .1, u); svx = (x - ox) / dt * blur; svy = (y - oy) / dt * blur; if (age < dt * 1.5) { svx = 0; svy = 0; }
      } else if (kind === K_MOTE) {
        const rx = x - mtx, ry = y - mty, d = Math.hypot(rx, ry) + .001;
        if (d < 5) { pk[i] = 0; continue; }
        const a = 1 - Math.exp(-dt * 6), vin = 120 + 2.5 * d, vt = 80 + 1.2 * d;
        vx += (-rx / d * vin + ry / d * vt - vx) * a; vy += (-ry / d * vin - rx / d * vt - vy) * a;
        x += vx * dt; y += vy * dt; I *= Math.min(1, age * 3); svx = vx * blur; svy = vy * blur;
      } else if (kind === K_EMBER) {
        const dr = Math.exp(-dt * 1.2); vx = vx * dr + noise1(time * .8 + pw[i] * 40) * 20 * dt; vy = vy * dr - 12 * dt;
        x += vx * dt; y += vy * dt; I *= Math.pow(lf, 1.2); svx = vx * blur; svy = vy * blur;
      } else if (kind === K_GLINT) {
        x += vx * dt; y += vy * dt; const s = Math.sin(Math.PI * (1 - lf)); I *= s * s;
      }
      px[i] = x; py[i] = y; pvx[i] = vx; pvy[i] = vy;
      let L = Math.hypot(svx, svy); if (L > 80) { svx *= 80 / L; svy *= 80 / L; L = 80; }
      I *= fade * Math.min(1, (sz * 3) / (sz * 3 + L * .5));
      const c = COL[col]; putSprite(x, y, svx, svy, sz, c[0] * I, c[1] * I, c[2] * I, 0);
    }
    orbitN = on;
  }
  function flares() {
    const s = hero.s, W = host.W, pulse = .5 + .5 * Math.sin(time * 2.2);
    let g = (.05 + .04 * pulse + .12 * charge + .1 * S.beamA) * fade;
    putSprite(hero.x, hero.y, 0, 0, s * .42, .25 * g, .7 * g, g, 0);
    g = (.06 + .05 * pulse) * (1 + 2 * charge + S.beamA) * fade;
    putSprite(hero.x, hero.y, 0, 0, s * .13, .7 * g, .95 * g, g, 0);
    const a = S.beamA * fade;
    if (a > .01) {
      const bx = hero.x, by = hero.y - s * .08, top = lerp(by, -30, S.beamK);
      putSprite(bx, by, 0, 0, s * .09, .7 * a, .95 * a, a, 0);
      putSprite(bx + s * .45, by, s * .9, 0, s * .012 + 1.5, .3 * a, .75 * a, a, 1);
      if (S.beamK < .97) putSprite(bx, top, 0, -s * .25, 6 + s * .02, .8 * a, a, a, 0);
      else { putSprite(bx, 4, 0, 0, 40 + s * .06, .3 * a, .7 * a, a, 0); putSprite(bx + W * .175, 2, W * .35, 0, 3, .25 * a, .6 * a, a, 1); }
    }
    if (S.state === 'charge') {
      const k = clamp((time - S.t0) / S.antic, 0, 1), I = (.5 + 1.5 * k) * fade, sz = S.R * (.12 + .4 * k);
      putSprite(S.x, S.y, 0, 0, sz, .55 * I, .9 * I, I, 0);
      putSprite(S.x + S.R * 1.5 * k, S.y, S.R * 3 * k + 1, 0, 2 + S.R * .02, .4 * I, .8 * I, I, 1);
    }
    if (S.state === 'idle' && charge > .02 && hasIn) {
      const c = charge * fade, sz = (srcNow === 'hand' ? palm : 40) * (.5 + .6 * charge);
      putSprite(inX, inY, 0, 0, sz, .3 * c, .75 * c, c, 0);
    }
    const eT = time - S.tear;
    if (eT >= 0 && eT < .5 && S.state !== 'idle') {
      const f = Math.exp(-eT * 7) * fade * (RED ? .5 : 1);
      putSprite(S.x, S.y, 0, 0, S.R * (.8 + eT * 2), .5 * f, .9 * f, 1.1 * f, 0);
      putSprite(S.x + W * .35, S.y, W * .7, 0, 2 + S.R * .05, .4 * f, .8 * f, .9 * f, 1);
    }
    if (S.state === 'collapse' && S.collK > .55) {
      const f = sstep(.55, 1, S.collK) * fade;
      putSprite(S.x, S.y, 0, 0, S.R * .15 + 4, .8 * f, f, f, 0);
    }
    const eF = time - S.flashT;
    if (eF >= 0 && eF < .8) {
      const f = Math.exp(-eF * 5.5) * fade * (RED ? .4 : 1);
      putSprite(S.fx, S.fy, 0, 0, S.fR * (.35 + eF * 1.6), .9 * f, 1.3 * f, 1.6 * f, 0);
      const L = W * .9 * (.5 + eF);
      putSprite(S.fx + L / 2, S.fy, L, 0, 2 + S.fR * .03, .5 * f, .9 * f, 1.2 * f, 1);
    }
  }

  /* ---------- strands: idle filaments + the feed braid ---------- */
  function strands(dt) {
    nv = 0;
    const s = hero.s, cs = Math.max(charge, S.state === 'charge' ? 1 : 0);
    const portal = S.state === 'open' || S.state === 'collapse';
    filA = damp(filA, portal ? 0 : 1, portal ? 6 : 3, dt);
    const A = filA * fade * (S.state === 'charge' ? 1.3 : .3 + .45 * near * inOn + 1.1 * charge);
    if (A > .01) {
      const tgt = S.state === 'charge' ? 2 : hasIn || inOn > .05 ? 1 : 0;
      const landR = S.state === 'charge' ? 0 : (srcNow === 'hand' ? palm * .35 : 10) * (1 - .7 * charge);
      const want = tgt === 2 ? 1 : tgt === 1 ? .35 + .65 * Math.max(near, charge) : .55;
      for (let i = 0; i < NF; i++) {
        const f = fil[i]; let dx, dy;
        if (tgt === 2) { dx = S.x; dy = S.y; }
        else if (tgt === 1) { dx = inX + Math.cos(f.land + time * .6) * landR; dy = inY + Math.sin(f.land + time * .6) * landR; }
        else { const an = f.off * 2.4 + time * .15 * (i % 2 ? 1 : -1) + noise1(time * .3 + f.seed) * 1.2, rr = s * (.42 + .08 * Math.sin(time * .7 + f.seed)); dx = hero.x + Math.cos(an) * rr; dy = hero.y + Math.sin(an) * rr; }
        if (!f.init) { f.ex = dx; f.ey = dy; f.init = true; }
        const rate = 4 + 6 * cs; f.ex = damp(f.ex, dx, rate, dt); f.ey = damp(f.ey, dy, rate, dt);
        f.reach = damp(f.reach, want, 3, dt);
        const th = Math.atan2(f.ey - hero.y, f.ex - hero.x) + f.off * .6;
        const ox = hero.x + Math.cos(th) * s * .09, oy = hero.y + Math.sin(th) * s * .09;
        const ex = f.ex - ox, ey = f.ey - oy, L = Math.hypot(ex, ey) || 1, nx = -ey / L, ny = ex / L;
        const n = 22, reach = f.reach, straight = 1 - .5 * cs;
        for (let j = 0; j < n; j++) {
          const u = j / (n - 1) * reach;
          const disp = (f.bend * .16 * Math.sin(Math.PI * u) + noise1(u * 2.6 - time * .9 + f.seed) * .07 * u + noise1(u * 7 - time * 2.3 + f.seed * 2) * .018) * L * straight;
          SX[j] = ox + ex * u + nx * disp; SY[j] = oy + ey * u + ny * disp;
          const tip = reach > .97 ? 1 : 1 - sstep(reach * .55, reach, u);
          const pul = .55 + .9 * Math.pow(.5 + .5 * Math.sin(u * 14 - time * 6.5 + f.seed), 4);
          SI[j] = A * sstep(0, .22, u) * tip * pul * (.8 + .2 * Math.sin(time * 3 + f.seed));
        }
        writeStrand(n, 3.2 + 2.5 * cs, .35, .85, 1);
      }
    }
    if (S.feedA > .01) {
      feedCurve();
      const n = 34, fa = S.feedA * fade;
      for (let b = -1; b < 3; b++) {
        for (let j = 0; j < n; j++) {
          const u = j / (n - 1), m = 1 - u;
          const bx = m * m * f0x + 2 * m * u * f1x + u * u * f2x, by = m * m * f0y + 2 * m * u * f1y + u * u * f2y;
          let tx = 2 * m * (f1x - f0x) + 2 * u * (f2x - f1x), ty = 2 * m * (f1y - f0y) + 2 * u * (f2y - f1y); const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          const off = b < 0 ? 0 : Math.sin(u * 9 - time * 8 + b * TAU / 3) * (3 + S.R * .035) * Math.pow(Math.sin(Math.PI * Math.min(u * 1.2, 1)) + .001, .6);
          SX[j] = bx - ty * off; SY[j] = by + tx * off;
          SI[j] = fa * (b < 0 ? .22 : .55 * (.5 + .8 * Math.pow(.5 + .5 * Math.sin(u * 12 - time * 10 + b), 3)));
        }
        writeStrand(n, b < 0 ? 10 : 3.5, .35, .85, 1);
      }
    } else feedCurve();
  }

  /* ---------- render ---------- */
  function render() {
    const W = host.W, H = host.H;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (S.beamA * fade > .01) {
      const P = G.beam, bw = Math.max(2.2, hero.s * .0075) * (S.state === 'collapse' ? Math.max(.15, S.beamA) : 1);
      const bx = hero.x, by = hero.y - hero.s * .08, top = lerp(by, -30, S.beamK);
      gl.useProgram(P.p); gl.bindVertexArray(G.vaoRect);
      gl.uniform4f(P.uRect, bx - bw * 40, Math.min(top, 0) - bw * 4, bx + bw * 40, by + bw * 4); gl.uniform2f(P.uView, W, H);
      gl.uniform2f(P.uB, bx, by); gl.uniform1f(P.uTop, top); gl.uniform1f(P.uW, bw); gl.uniform1f(P.uA, S.beamA * fade); gl.uniform1f(P.uT, time % 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (nv > 0) {
      const P = G.strand; gl.useProgram(P.p); gl.uniform2f(P.uView, W, H);
      gl.bindVertexArray(G.vaoStrand); gl.bindBuffer(gl.ARRAY_BUFFER, G.strandBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sv, 0, nv * 6);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, nv);
    }
    const idleShock = S.state === 'idle' && S.shockA > 0;
    if ((S.ap > .001 || S.shockA > 0) && fade > .01) {
      const P = G.portal, cx = idleShock ? S.fx : S.x, cy = idleShock ? S.fy : S.y, R = idleShock ? S.fR : S.R;
      const half = R * Math.max(2.45, S.shock + .4);
      // tilt: squash along the motion (the disc leans like a sail), plus a slight base perspective
      const sp = Math.hypot(S.vx, S.vy), tau = idleShock ? 0 : Math.min(.32, sp / 2600), kk = 1 / (1 - tau) - 1;
      const nx = sp > 1 ? S.vx / sp : 1, ny = sp > 1 ? S.vy / sp : 0, byS = 1 / .94;
      const a00 = 1 + kk * nx * nx, a01 = kk * nx * ny, a11 = 1 + kk * ny * ny;
      gl.useProgram(P.p); gl.bindVertexArray(G.vaoRect);
      gl.uniform4f(P.uRect, cx - half, cy - half, cx + half, cy + half); gl.uniform2f(P.uView, W, H);
      gl.uniform2f(P.uC, cx, cy); gl.uniform2f(P.uPar, (cx - W / 2) / R0 * .6, (cy - H / 2) / R0 * .6);
      gl.uniform1f(P.uR, R); gl.uniform1f(P.uR0, R0); gl.uniform1f(P.uAp, idleShock ? 0 : S.ap); gl.uniform1f(P.uE, fade);
      gl.uniform1f(P.uT, time % 1000); gl.uniform1f(P.uSpin, S.spin % 6283.1853); gl.uniform1f(P.uWarp, S.warp % 1000); gl.uniform1f(P.uStreak, S.streak);
      gl.uniform1f(P.uTear, S.tearAmt); gl.uniform1f(P.uShock, S.shock); gl.uniform1f(P.uShockA, S.shockA * (RED ? .5 : 1));
      gl.uniform1f(P.uCore, 1 + 2 * Math.max(0, S.streak - .04));
      gl.uniformMatrix2fv(P.uM, false, [a00, a01, a01 * byS, a11 * byS]);
      let vA = 0;
      if (video && vidOn && video.readyState >= 2) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.vid);
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video); vidReady = true; } catch { vidReady = false; }
        vA = vidReady ? .55 : 0;
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.vid); gl.uniform1i(P.uVid, 0); gl.uniform1f(P.uVidA, vA);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (ni > 0) {
      const P = G.sprite; gl.useProgram(P.p); gl.uniform2f(P.uView, W, H);
      gl.bindVertexArray(G.vaoSprite); gl.bindBuffer(gl.ARRAY_BUFFER, G.instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, ni * 9);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ni);
    }
    gl.bindVertexArray(null);
  }
  // minimal Canvas 2D fallback (no WebGL2): glow, beam and a gradient portal
  function render2d() {
    const c = c2, cvs = c.canvas, d = cvs.width / host.W;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cvs.width, cvs.height); c.setTransform(d, 0, 0, d, 0, 0);
    c.globalCompositeOperation = 'lighter';
    if (S.beamA * fade > .01) { const by = hero.y - hero.s * .08; c.globalAlpha = S.beamA * fade; c.fillStyle = 'rgba(120,220,255,.35)'; c.fillRect(hero.x - 8, 0, 16, by); c.fillStyle = '#dff8ff'; c.fillRect(hero.x - 1.5, lerp(by, 0, S.beamK), 3, by); }
    if (S.ap > .01) {
      const R = S.R * S.ap; c.globalAlpha = fade; c.globalCompositeOperation = 'source-over';
      let g = c.createRadialGradient(S.x, S.y, 0, S.x, S.y, R); g.addColorStop(0, '#0a0f2a'); g.addColorStop(.8, '#061235'); g.addColorStop(1, '#0d3a9a');
      c.fillStyle = g; c.beginPath(); c.arc(S.x, S.y, R, 0, TAU); c.fill();
      c.globalCompositeOperation = 'lighter';
      g = c.createRadialGradient(S.x, S.y, R * .9, S.x, S.y, R * 1.6); g.addColorStop(0, 'rgba(140,230,255,.9)'); g.addColorStop(.15, 'rgba(60,140,255,.4)'); g.addColorStop(1, 'rgba(0,40,160,0)');
      c.fillStyle = g; c.beginPath(); c.arc(S.x, S.y, R * 1.6, 0, TAU); c.fill();
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  /* ---------- the instance ---------- */
  return {
    frame(dt, inp) {
      if (dead) return;
      dt = Math.min(Math.max(dt || 0, 0), .05); time += dt;
      try { const h = host.hero(); if (h && h.s > 0) hero = h; } catch {}
      logic(dt, inp || {});
      ni = 0; emit(dt); stepParticles(dt); flares(); strands(dt);
      if (G && !lost) render(); else if (c2) render2d();
    },
    event(ev) {
      if (dead || released || !ev) return false;
      switch (ev.type) {
        case 'spread':
          spreadSeen = true; if (time - throwT < .5) return false;
          return open('hand', ev.x ?? inX, ev.y ?? inY, .14, 'spread');
        case 'pull': if (S.state === 'open' || S.state === 'charge') { collapse(); return true; } return false;
        case 'hold': if (ev.src && ev.src !== 'pointer') return false; return open('pointer', ev.x ?? inX, ev.y ?? inY, .1, 'hold');
        case 'holdend': if (S.mode === 'pointer' && (S.state === 'open' || S.state === 'charge')) { collapse(); return true; } return false;
        case 'throw': throwT = time; if (S.state === 'charge' && S.via === 'spread') fizzle(); return false; // Thor's move: never consumed
        default: return false; // clench, back, tap, snap, wave, push ... are not ours
      }
    },
    trigger() {
      if (dead || released) return;
      if (S.state === 'open') { collapse(); return; }
      if (S.state !== 'idle') return;
      S.cool = 0; open('button', host.W / 2, host.H / 2, .34, 'button');
    },
    resize() {},
    release() {
      released = true;
      if (hum) { hum.stop(500); hum = null; }
      if (S.state === 'open' || S.state === 'charge') { collapse(); return 850; }
      return 400;
    },
    destroy() {
      dead = true;
      if (hum) { hum.stop(80); hum = null; }
      if (video && vidOn) { try { video.pause(); } catch {} vidOn = false; }
      if (host.shared) delete host.shared.portal;
      if (gl) { cv.removeEventListener('webglcontextlost', onLost); cv.removeEventListener('webglcontextrestored', onRestored); }
      if (G && gl && !lost) {
        try {
          [G.portal, G.beam, G.sprite, G.strand].forEach((P) => gl.deleteProgram(P.p));
          [G.rectBuf, G.spriteBuf, G.instBuf, G.strandBuf].forEach((b) => gl.deleteBuffer(b));
          [G.vaoRect, G.vaoSprite, G.vaoStrand].forEach((v) => gl.deleteVertexArray(v));
          gl.deleteTexture(G.vid);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {}
      }
      G = null;
    },
  };

  /* ---------- GL setup ---------- */
  function initGL(gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const l = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('tesseract shader: ' + l); } return s; };
    const prog = (vs, fs, names) => {
      const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); gl.deleteShader(a); gl.deleteShader(b);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('tesseract link: ' + gl.getProgramInfoLog(p));
      const o = { p }; names.forEach((n) => { o[n] = gl.getUniformLocation(p, n); }); return o;
    };
    const R = {};
    R.portal = prog(VS_RECT, FS_PORTAL, ['uRect', 'uView', 'uC', 'uPar', 'uR', 'uR0', 'uAp', 'uE', 'uT', 'uSpin', 'uWarp', 'uStreak', 'uTear', 'uShock', 'uShockA', 'uCore', 'uVidA', 'uM', 'uVid']);
    R.beam = prog(VS_RECT, FS_BEAM, ['uRect', 'uView', 'uB', 'uTop', 'uW', 'uA', 'uT']);
    R.sprite = prog(VS_SPRITE, FS_SPRITE, ['uView']);
    R.strand = prog(VS_STRAND, FS_STRAND, ['uView']);
    R.vaoRect = gl.createVertexArray(); gl.bindVertexArray(R.vaoRect);
    R.rectBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.rectBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    R.vaoSprite = gl.createVertexArray(); gl.bindVertexArray(R.vaoSprite);
    R.spriteBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.spriteBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    R.instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    const st = 36;
    [[1, 2, 0], [2, 2, 8], [3, 1, 16], [4, 4, 20]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off); gl.vertexAttribDivisor(loc, 1); });
    R.vaoStrand = gl.createVertexArray(); gl.bindVertexArray(R.vaoStrand);
    R.strandBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.strandBuf); gl.bufferData(gl.ARRAY_BUFFER, sv.byteLength, gl.DYNAMIC_DRAW);
    [[0, 2, 0], [1, 1, 8], [2, 3, 12]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 24, off); });
    gl.bindVertexArray(null);
    R.vid = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, R.vid);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return R;
  }
}
