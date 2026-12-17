// Road to Doomsday v5 · power: Shield Throw (Captain America: Civil War · Captain America's shield).
//
// Throw the shield: a throwing stroke of the hand, a drag-and-fling of the shield itself, a tap where it should go,
// or the Throw button. The viewer lifts so the page shows through; the shield winds up, launches spinning, and
// ricochets 2-4 times off the screen edges and the page's own boxes (title, synopsis, header, the station rail).
// Every hit lands together: a clang panned to its side, a vibranium spark burst, a shockwave, an edge flare, a jolt
// of the box it struck and a shake. Then it curves back, spinning down, into your hand (camera) or onto its pedestal.
// A fist clench bashes: the shield lunges and a shockwave rolls across the page, knocking every box it passes.
//
// Drawing: one WebGL2 layer. The shield IS the artifact image: at load it is rectified to a front-facing disc (plus a
// copy with its baked lighting flattened). It is drawn as a foreshortened spinning disc with an analytic motion blur
// (12 samples along the spin arc and the path at once), screen-fixed lathe highlights that stay put while the decal
// spins, a rim band for thickness and a soft drop shadow. Sparks are instanced, motion-blurred streaks with gravity
// and drag. Rings, flares and glints share one quad shader. Nothing is drawn while idle except the occasional glint.

const TAU = Math.PI * 2, HP = Math.PI / 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const eo3 = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const wrapH = (a) => a - Math.PI * Math.round(a / Math.PI);   // an ellipse axis: equal mod π
const wrapP = (a) => a - TAU * Math.round(a / TAU);
const rnd = (a, b) => a + Math.random() * (b - a);

// The shield's rim in media/artifacts/cw.webp (1024²): an ellipse fitted to the silhouette. The artifact stage draws the
// image across COVER × hero.s, centred on the hero.
const IMG = { cx: 506.1, cy: 525.4, ra: 353.0, rb: 401.3, th: -30.07 * Math.PI / 180 };
const COVER = 1.2;
const MAXP = 1600, PS = 12;     // particle floats: x y vx vy | size heat alpha kind | life age drag grav
const HIST = 48, NFX = 72;
const C_HOT = [0.86, 0.93, 1.0];

/* ------------------------------------------------------------------ shaders ------------------------------------------------------------------ */
const QVS = `#version 300 es
layout(location=0) in vec2 a_p;
uniform vec2 u_res, u_c, u_ax, u_ay;
out vec2 v_q;
void main(){ vec2 px = u_c + a_p.x*u_ax + a_p.y*u_ay; v_q = a_p; gl_Position = vec4(px.x/u_res.x*2.-1., 1.-px.y/u_res.y*2., 0., 1.); }`;

// uber quad: 0 glow · 1 shockwave ring · 2 streak · 3 star glint · 4 shadow · 5 sheen band
const QFS = `#version 300 es
precision highp float;
in vec2 v_q;
uniform int u_k;
uniform vec4 u_a, u_b;
uniform vec3 u_col;
uniform float u_g;
out vec4 o;
float ln(float x, float x0, float w){ float d = (x - x0)/w; return exp(-d*d); }
float arm(vec2 q, float th){ float x = abs(q.x); return exp(-q.y*q.y*th) * pow(max(1. - x, 0.), 3.); }
void main(){
  vec2 q = v_q; float r = length(q);
  vec3 c = vec3(0.);
  if (u_k == 0) {
    c = u_col * (exp(-r*r*4.5)*.5 + exp(-r*r*26.)*.85) * (1. - smoothstep(.75, 1., r));
  } else if (u_k == 1) {
    float R0 = u_a.x, w = u_a.y;
    vec3 edge = vec3(ln(r, R0 + w*.7, w), ln(r, R0, w), ln(r, R0 - w*.7, w)*1.15);
    float haze = smoothstep(R0 - w*9., R0 - w, r) * (1. - smoothstep(R0 - w*.5, R0 + w*.5, r));
    c = edge * mix(vec3(1.), u_col, .3) * 1.1 + haze * u_col * u_a.z;
    if (dot(u_b.xy, u_b.xy) > .1) c *= smoothstep(-.25, .5, dot(q/max(r, 1e-4), u_b.xy));
    c *= 1. - smoothstep(.9, 1., r);
  } else if (u_k == 2) {
    float x = abs(q.x);
    c = u_col * (exp(-q.y*q.y*5.)*pow(max(1. - x, 0.), 2.2)*.55 + exp(-q.y*q.y*60.)*pow(max(1. - x, 0.), 4.));
  } else if (u_k == 3) {
    c = u_col * (arm(q, 220.) + arm(q.yx, 220.) + .55*arm(mat2(.7071, .7071, -.7071, .7071)*q, 900.)*u_a.x + exp(-r*r*40.)*1.2 + exp(-r*r*6.)*.25);
  } else if (u_k == 4) {
    o = vec4(0., 0., 0., exp(-r*r*2.4) * (1. - smoothstep(.8, 1., r)) * u_g); return;
  } else if (u_k == 5) {
    float m = 1. - smoothstep(.8, 1., r);
    c = u_col * ln(dot(q, u_a.xy), u_a.z, u_a.w) * m;
  }
  o = vec4(c * u_g, 0.);
}`;

const SVS = `#version 300 es
layout(location=0) in vec2 a_p;
uniform vec2 u_res; uniform vec4 u_box;
out vec2 v_px;
void main(){ vec2 px = u_box.xy + a_p*u_box.zw; v_px = px; gl_Position = vec4(px.x/u_res.x*2.-1., 1.-px.y/u_res.y*2., 0., 1.); }`;

// the shield: analytic motion blur (path + spin arc), relit, with a rim band for thickness
const SFS = `#version 300 es
precision highp float;
in vec2 v_px;
uniform sampler2D u_lit, u_flat;
uniform vec2 u_c, u_blur, u_thick, u_L;
uniform mat2 u_inv;
uniform vec4 u_sp;   // x decal angle, y spin arc over the shutter, z dynamic-light mix, w edge AA (disc units)
uniform vec4 u_m;    // x alpha, y exposure, z impact heat, w glow rim
uniform vec3 u_tint;
uniform int u_ns;    // blur samples: 1 when still (the big pedestal pose), up to 12 in flight
out vec4 o;
vec3 shade(vec2 q, float r, vec2 d, float mixF){
  vec2 uv = d*.5 + .5;
  vec3 lit = texture(u_lit, uv).rgb;
  vec3 c = lit;
  if (mixF > .001) {
    vec3 fl = texture(u_flat, uv).rgb;
    vec2 nq = q / max(r, 1e-4);
    float lum = dot(fl, vec3(.3, .59, .11));
    float mx = max(fl.r, max(fl.g, fl.b)), mn = min(fl.r, min(fl.g, fl.b));
    float metal = smoothstep(.2, .5, lum) * (1. - smoothstep(.08, .26, mx - mn));
    float k = dot(nq, u_L);
    float lathe = (pow(max(k, 0.), 30.) + .55*pow(max(-k, 0.), 46.)) * smoothstep(.05, .3, r);
    float broad = .76 + .34*dot(q, u_L);
    vec3 dyn = fl*broad + metal*lathe*vec3(1., .97, .92)*1.25 + metal*fl*.1;
    float rim = smoothstep(.86, .985, r);
    dyn += rim * (max(k, 0.)*vec3(.85, .92, 1.)*.6 + max(-k, 0.)*u_tint*.75);
    c = mix(lit, dyn, mixF);
  }
  return c;
}
void main(){
  vec4 acc = vec4(0.);
  float aa = u_sp.w;
  bool thick = dot(u_thick, u_thick) > .04;
  float ns = float(u_ns);
  for (int i = 0; i < 12; i++){
    if (i >= u_ns) break;
    float t = u_ns > 1 ? (float(i) + .5)/ns - .5 : 0.;
    vec2 p = v_px - u_c - u_blur*t;
    vec2 q = u_inv * p;
    float r = length(q);
    float cov = 1. - smoothstep(1. - aa, 1. + aa, r);
    if (cov > 0.){
      float a = u_sp.x + u_sp.y*t;
      float ca = cos(a), sa = sin(a);
      vec2 d = vec2(ca*q.x + sa*q.y, -sa*q.x + ca*q.y);
      acc += vec4(shade(q, r, d, u_sp.z) * cov, cov);
    }
    if (thick && cov < 1.){
      float rc = 0.; vec2 qb = q;
      for (int j = 1; j <= 3; j++){
        vec2 qq = u_inv * (p - u_thick*(float(j)/3.));
        float cv = 1. - smoothstep(1. - aa, 1. + aa, length(qq));
        if (cv > rc){ rc = cv; qb = qq; }
      }
      rc *= 1. - cov;
      if (rc > 0.){
        vec2 nb = qb / max(length(qb), 1e-4);
        float l = dot(nb, u_L);
        vec3 band = mix(vec3(.12, .12, .15), vec3(.74, .76, .82), .5 + .5*l) + u_tint*.35*max(-l, 0.);
        acc += vec4(band*rc, rc);
      }
    }
  }
  vec4 res = acc / ns;
  res.rgb *= u_m.y;
  res.rgb += res.a * u_m.z * vec3(.7, .85, 1.);
  o = res * u_m.x;
}`;

const PVS = `#version 300 es
layout(location=0) in vec2 a_p;
layout(location=1) in vec4 a_i0;
layout(location=2) in vec4 a_i1;
uniform vec2 u_res; uniform float u_st;
out vec2 v_u; out vec3 v_c;
vec3 heat(float h, float k){
  vec3 hot = vec3(1., .97, .93);
  vec3 a = mix(vec3(1., .66, .26), vec3(.5, .76, 1.), k);
  vec3 b = mix(vec3(.8, .2, .03), vec3(.36, .2, .95), k);
  return h > .55 ? mix(a, hot, (h - .55)/.45) : mix(b, a, h/.55);
}
void main(){
  vec2 v = a_i0.zw; float sp = length(v);
  vec2 dir = sp > 1. ? v/sp : vec2(1., 0.);
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = a_i1.x;
  float len = sp*u_st + w;
  float s = a_p.x*.5 + .5;
  vec2 px = a_i0.xy + dir*mix(w, -len, s) + nrm*a_p.y*w*1.6;
  v_u = vec2(s, a_p.y);
  v_c = heat(a_i1.y, a_i1.w) * a_i1.z * (.6 + .9*a_i1.y);
  gl_Position = vec4(px.x/u_res.x*2.-1., 1.-px.y/u_res.y*2., 0., 1.);
}`;
const PFS = `#version 300 es
precision highp float;
in vec2 v_u; in vec3 v_c;
out vec4 o;
void main(){
  float y = v_u.y; float s = v_u.x;
  float I = (exp(-y*y*9.)*.9 + exp(-y*y*2.2)*.22) * pow(1. - s, 1.3) * smoothstep(0., .08, s + .04);
  o = vec4(v_c * I, 0.);
}`;

const TVS = `#version 300 es
layout(location=0) in vec4 a_v;
uniform vec2 u_res;
out vec2 v_t;
void main(){ v_t = a_v.zw; gl_Position = vec4(a_v.x/u_res.x*2.-1., 1.-a_v.y/u_res.y*2., 0., 1.); }`;
const TFS = `#version 300 es
precision highp float;
in vec2 v_t;
uniform vec3 u_col; uniform float u_g;
out vec4 o;
void main(){
  float a = 1. - v_t.y, x = v_t.x;
  vec3 c = mix(u_col, vec3(.88, .94, 1.), a) * (exp(-x*x*2.6)*.16*a*a + exp(-x*x*48.)*.34*a*a*a);
  o = vec4(c*u_g, 0.);
}`;

/* ------------------------------------------------------------------ module ------------------------------------------------------------------ */
export default {
  name: 'Shield Throw',
  label: 'Throw',
  hint: { hand: 'Throw it', pointer: 'Drag and fling the shield', touch: 'Drag and fling the shield' },
  sfx: ['shield-throw', 'shield-clang', 'shield-catch', 'whoosh'],
  vfx: [],
  create(host) { return createShield(host); },
};

function hexRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
  if (!m) return [0.43, 0.61, 1];
  const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

function createShield(host) {
  const RM = !!host.reduced;
  const cv = host.layer({ z: 'over' });
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  const dbg = host.shared.shieldDbg = { ts: 1, phase: 'idle', bounces: 0, ready: false };
  if (!gl) return minimal(host, dbg);

  let lost = false;
  const onLost = (e) => { e.preventDefault(); lost = true; };
  cv.addEventListener('webglcontextlost', onLost);

  /* ---------- GL setup ---------- */
  function prog(vs, fs) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.warn('shield shader:', gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh); gl.deleteShader(sh);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.warn('shield link:', gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, nm); }
    return { p, u };
  }
  const PQ = prog(QVS, QFS), PSH = prog(SVS, SFS), PP = prog(PVS, PFS), PT = prog(TVS, TFS);
  const quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const quadVao = gl.createVertexArray(); gl.bindVertexArray(quadVao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const P = new Float32Array(MAXP * PS); let np = 0;
  const pBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pBuf); gl.bufferData(gl.ARRAY_BUFFER, P.byteLength, gl.DYNAMIC_DRAW);
  const pVao = gl.createVertexArray(); gl.bindVertexArray(pVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, PS * 4, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, PS * 4, 16); gl.vertexAttribDivisor(2, 1);
  const TR = new Float32Array(HIST * 2 * 4);
  const tBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tBuf); gl.bufferData(gl.ARRAY_BUFFER, TR.byteLength, gl.DYNAMIC_DRAW);
  const tVao = gl.createVertexArray(); gl.bindVertexArray(tVao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  let texLit = null, texFlat = null, ready = false;

  /* ---------- the shield texture: rectify the artifact image to a front-facing disc ---------- */
  const img = new Image(); img.decoding = 'async';
  img.onload = () => { try { buildTextures(); } catch (e) { console.warn('shield texture', e); } };
  img.src = './media/artifacts/cw.webp';
  function buildTextures() {
    if (dead) return;
    const N = host.mobile ? 384 : 512, h = N / 2;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    const ct = Math.cos(IMG.th), st = Math.sin(IMG.th);
    const put = (k) => { // disc coords d = diag(1/ra,1/rb) R(-th) (p - C); texture px = h (1 + d); k > 1 grows the disc (fills past the rim)
      const m00 = h * k * ct / IMG.ra, m01 = h * k * st / IMG.ra, m10 = -h * k * st / IMG.rb, m11 = h * k * ct / IMG.rb;
      g.setTransform(m00, m10, m01, m11, h - (m00 * IMG.cx + m01 * IMG.cy), h - (m10 * IMG.cx + m11 * IMG.cy));
      g.drawImage(img, 0, 0);
    };
    g.imageSmoothingQuality = 'high';
    put(1 / 0.93); g.setTransform(1, 0, 0, 1, 0, 0);
    g.save(); g.beginPath(); g.arc(h, h, h * 0.975, 0, TAU); g.clip(); put(1); g.restore(); g.setTransform(1, 0, 0, 1, 0, 0);
    const id = g.getImageData(0, 0, N, N), D = id.data;
    // flattened copy: divide out the baked key light (the rings are concentric, so the angular variation of a ring is light)
    const AB = 72, sum = new Float32Array(AB), cnt = new Float32Array(AB);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (x + 0.5) / h - 1, dy = (y + 0.5) / h - 1, r = Math.hypot(dx, dy);
      if (r < 0.5 || r > 0.94) continue;
      const b = Math.floor((Math.atan2(dy, dx) + Math.PI) / TAU * AB) % AB, i = (y * N + x) * 4;
      sum[b] += D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11; cnt[b]++;
    }
    let M = 0, MC = 0; for (let b = 0; b < AB; b++) { M += sum[b]; MC += cnt[b]; } M /= Math.max(MC, 1);
    const f0 = new Float32Array(AB), f = new Float32Array(AB);
    for (let b = 0; b < AB; b++) f0[b] = cnt[b] ? sum[b] / cnt[b] / M : 1;
    for (let b = 0; b < AB; b++) { let s = 0, ws = 0; for (let k = -6; k <= 6; k++) { const w = Math.exp(-k * k / 12); s += f0[(b + k + AB) % AB] * w; ws += w; } f[b] = s / ws; }
    const F = new Uint8ClampedArray(D.length);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (x + 0.5) / h - 1, dy = (y + 0.5) / h - 1, r = Math.hypot(dx, dy), i = (y * N + x) * 4;
      const fa = (Math.atan2(dy, dx) + Math.PI) / TAU * AB - 0.5, b0 = Math.floor(fa), t = fa - b0;
      const fv = f[(b0 + AB) % AB] * (1 - t) + f[(b0 + 1) % AB] * t;
      const fac = clamp(1 + (fv - 1) * (0.6 + 0.4 * sstep(0.15, 0.6, r)), 0.42, 2.2);
      let R = D[i] / fac, G = D[i + 1] / fac, B = D[i + 2] / fac;
      if (G > R * 1.15 && G > B * 1.05) { const l = (R + G + B) / 3; R = l * 0.96; G = l; B = l * 1.06; } // the green rim light is baked: neutral steel
      F[i] = R; F[i + 1] = G; F[i + 2] = B; F[i + 3] = 255;
    }
    const up = (data) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    texLit = up(new Uint8Array(D.buffer)); texFlat = up(new Uint8Array(F.buffer));
    ready = true; dbg.ready = true;
  }

  /* ---------- state ---------- */
  let dead = false, cleared = true, tintHex = host.color, tint = hexRgb(tintHex);
  let phase = 'idle', pt = 0;                  // phase and time in it
  let px = 0, py = 0, vx = 0, vy = 0;           // shield centre and velocity (px, px/s)
  let w = 0, al = IMG.th;                       // spin (rad/s) and the decal's angle
  let psiF = 0, Rf = 80, Rc = 74, V0 = 2000, Dm = 1000;
  let bounces = 0, maxB = 3, lastB = -1, tf = 0, heat = 0, flashN = 0;
  let from = { scale: 0, psi: 0, c: 1, al: 0, x: 0, y: 0 };
  const hs = { x: 0, y: 0, s: 0, scale: 0, psi: 0, c: 1, alpha: 0 };   // the hero shield's transform (rest pose)
  const vis = { x: 0, y: 0, scale: 0, psi: 0, c: 1, al: 0, thick: 0, lmix: 0, op: 0, bx: 0, by: 0, arc: 0, glow: 0, shadow: 0 };
  let heroH = 0, heroHT = 0, heroHRate = 8;     // heroHide: current, target, rate (1/s)
  let unveiled = false;
  // return path
  let ret = null; const RT = { p0x: 0, p0y: 0, p1x: 0, p1y: 0, tx: 0, ty: 0, Tr: 1, spinA: 0, hand: false, al0: 0, w0: 0 };
  let arrVX = 0, arrVY = 0;
  // pointer drag
  let prevDown = false, grabX = 0, grabY = 0, dragT = 0, dragX0 = 0, dragY0 = 0;
  // obstacles (DOM boxes and stations), captured at launch
  let obs = [];
  const jolts = new Map();
  // trail history
  const hx = new Float32Array(HIST), hy = new Float32Array(HIST), ht = new Float32Array(HIST); let hn = 0, hHead = 0;
  // fx pool
  const FX = []; for (let i = 0; i < NFX; i++) FX.push({ on: false, k: 0, x: 0, y: 0, t: 0, life: 1, a: 0, b: 0, ang: 0, nx: 0, ny: 0, col: [1, 1, 1], g: 1, att: 0 });
  // idle glint
  let glintT = 0.6, glintNext = 2.2, idleTime = 0;
  // bash
  let bashFired = false, bashR = 0;
  let clock = 0, snd = null;

  function heroShield(o) {
    const h = host.hero(); let s = +h.s, x = +h.x, y = +h.y;
    if (!(s > 20)) { s = Math.min(host.W, host.H) * 0.5; x = host.W / 2; y = host.H / 2; }
    const k = COVER * s / 1024;
    o.x = x + k * (IMG.cx - 512); o.y = y + k * (IMG.cy - 512); o.s = s;
    o.scale = k * IMG.rb; o.psi = IMG.th + HP; o.c = IMG.ra / IMG.rb; o.alpha = IMG.th;
    return o;
  }
  function sizes() {
    const W = host.W, H = host.H; Dm = Math.max(W, H);
    Rf = clamp(Math.min(W, H) * 0.105 + 6, 40, 118); Rc = Rf * 0.93;
  }
  const scl = () => clamp(Math.min(host.W, host.H) / 820, 0.5, 1.5);
  function setHero(target, rate) { heroHT = target; heroHRate = rate; }
  function unveil(on) {
    if (on === unveiled) return; unveiled = on;
    host.unveil(on ? 1 : 0, on ? 450 : 700); host.cinematic(on);
  }
  function pan(x) { return clamp((x / host.W) * 2 - 1, -1, 1) * 0.85; }

  /* ---------- obstacles ---------- */
  function buildObstacles() {
    const out = [], W = host.W, H = host.H;
    const els = new Set();
    try { host.textBlocks().forEach((e) => els.add(e)); } catch {}
    document.querySelectorAll('.hd .hd-right > *').forEach((e) => els.add(e));
    for (const el of els) {
      if (!el || el.closest('.em-pill') || el.closest('.art-cap')) continue; // never the Emergent pill; the viewer caption hides during the throw
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.right < 0 || r.bottom < 0 || r.left > W || r.top > H) continue;
      if (r.width * r.height > W * H * 0.35) continue;
      let o = 1; for (let n = el; n && n !== document.body; n = n.parentElement) { o *= +getComputedStyle(n).opacity; if (o < 0.15) break; }
      if (o < 0.15) continue;
      out.push({ k: 0, el, x0: r.left, y0: r.top, x1: r.right, y1: r.bottom, ghost: false, hitT: -9 });
    }
    try { for (const s of host.stations()) if (s.r > 2 && s.y < H + s.r) out.push({ k: 1, el: s.el, x: s.x, y: s.y, r: s.r, ghost: false, hitT: -9 }); } catch {}
    return out;
  }
  // overlap of the shield circle with an obstacle: writes OV.nx, OV.ny, OV.pen; returns true if overlapping
  const OV = { nx: 0, ny: 0, pen: 0, d: 0 };
  function overlap(o, x, y, R) {
    if (o.k === 1) {
      const dx = x - o.x, dy = y - o.y, d = Math.hypot(dx, dy), rr = R + o.r;
      OV.d = d - o.r; if (d >= rr) return false;
      OV.nx = d > 1e-6 ? dx / d : 0; OV.ny = d > 1e-6 ? dy / d : -1; OV.pen = rr - d; return true;
    }
    const qx = clamp(x, o.x0, o.x1), qy = clamp(y, o.y0, o.y1), dx = x - qx, dy = y - qy, d2 = dx * dx + dy * dy;
    OV.d = Math.sqrt(d2);
    if (d2 >= R * R) return false;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); OV.nx = dx / d; OV.ny = dy / d; OV.pen = R - d; return true; }
    const l = x - o.x0, r = o.x1 - x, t = y - o.y0, b = o.y1 - y, m = Math.min(l, r, t, b); // centre inside: leave by the nearest side
    if (m === l) { OV.nx = -1; OV.ny = 0; } else if (m === r) { OV.nx = 1; OV.ny = 0; } else if (m === t) { OV.nx = 0; OV.ny = -1; } else { OV.nx = 0; OV.ny = 1; }
    OV.pen = R + m; return true;
  }

  /* ---------- DOM jolts (restored when they settle) ---------- */
  function jolt(el, ix, iy) {
    if (RM || !el || el.closest('.em-pill')) return;
    let j = jolts.get(el);
    if (!j) { j = { x: 0, y: 0, vx: 0, vy: 0, orig: el.style.translate }; jolts.set(el, j); }
    j.vx += ix; j.vy += iy;
  }
  function stepJolts(dt) {
    if (!jolts.size) return;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (const [el, j] of jolts) {
      for (let k = 0; k < n; k++) { j.vx += (-560 * j.x - 15 * j.vx) * h; j.vy += (-560 * j.y - 15 * j.vy) * h; j.x += j.vx * h; j.y += j.vy * h; }
      if (Math.abs(j.x) + Math.abs(j.y) < 0.04 && Math.abs(j.vx) + Math.abs(j.vy) < 0.6) { el.style.translate = j.orig; jolts.delete(el); }
      else el.style.translate = `${j.x.toFixed(2)}px ${j.y.toFixed(2)}px`;
    }
  }
  function restoreJolts() { for (const [el, j] of jolts) el.style.translate = j.orig; jolts.clear(); }

  /* ---------- particles ---------- */
  function spark(x, y, vx_, vy_, size, life, kind, drag, grav) {
    if (np >= MAXP) return;
    const o = np * PS; np++;
    P[o] = x; P[o + 1] = y; P[o + 2] = vx_; P[o + 3] = vy_; P[o + 4] = size; P[o + 5] = 1; P[o + 6] = 1; P[o + 7] = kind;
    P[o + 8] = life; P[o + 9] = 0; P[o + 10] = drag; P[o + 11] = grav;
  }
  function burst(cx, cy, nx, ny, n, k, tx, ty) {
    const s = scl(), tlen = Math.hypot(tx, ty) || 1, bt = (tx * -ny + ty * nx) / tlen; // skid bias along the surface
    for (let i = 0; i < n; i++) {
      const kind = Math.random() < 0.42 ? 1 : 0;
      const side = Math.random() < 0.5 + bt * 0.3 ? 1 : -1;
      const ang = side * Math.pow(Math.random(), 0.75) * 1.45;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const dx = nx * ca + -ny * sa, dy = ny * ca + nx * sa;
      const sp = (220 + 1500 * Math.pow(Math.random(), 1.6)) * s * (0.55 + 0.6 * k) * (RM ? 0.6 : 1);
      spark(cx + rnd(-2, 2), cy + rnd(-2, 2), dx * sp, dy * sp, (0.9 + 1.5 * Math.random()) * Math.sqrt(s) * (kind ? 1.1 : 1),
        kind ? rnd(0.22, 0.6) : rnd(0.3, 0.95), kind, kind ? 3.2 : 1.8, (kind ? 700 : 1500) * s);
    }
    const ne = RM ? 3 : Math.round(5 + 5 * k);   // slow embers: the aftermath
    for (let i = 0; i < ne; i++) {
      const a = Math.atan2(ny, nx) + rnd(-1.2, 1.2), sp = rnd(60, 260) * s;
      spark(cx, cy, Math.cos(a) * sp, Math.sin(a) * sp - 80 * s, rnd(1.6, 2.6) * Math.sqrt(s), rnd(1.1, 2.0), Math.random() < 0.5 ? 1 : 0, 1.4, 260 * s);
    }
  }
  function stepParticles(dt) {
    for (let i = 0; i < np; i++) {
      const o = i * PS;
      P[o + 9] += dt;
      if (P[o + 9] >= P[o + 8]) { np--; if (i < np) P.copyWithin(o, np * PS, np * PS + PS); i--; continue; }
      const dr = Math.exp(-P[o + 10] * dt);
      P[o + 2] *= dr; P[o + 3] = P[o + 3] * dr + P[o + 11] * dt;
      P[o] += P[o + 2] * dt; P[o + 1] += P[o + 3] * dt;
      const u = P[o + 9] / P[o + 8];
      P[o + 5] = Math.max(0, 1 - u * 1.25);
      P[o + 6] = (1 - u) * (1 - u) * Math.min(1, P[o + 9] * 60 + 0.3);
    }
  }

  /* ---------- fx ---------- */
  function fx(k, x, y, life, a, b, ang, col, g, nx = 0, ny = 0, att = 0.04) {
    let f = null; for (let i = 0; i < NFX; i++) if (!FX[i].on) { f = FX[i]; break; }
    if (!f) return;
    f.on = true; f.k = k; f.x = x; f.y = y; f.t = 0; f.life = life; f.a = a; f.b = b; f.ang = ang; f.col = col; f.g = g; f.nx = nx; f.ny = ny; f.att = att;
  }

  /* ---------- actions ---------- */
  function defaultDir(o, x, y) { // toward the biggest page box (a sure ricochet), with a little variety
    let best = null, ba = 0;
    for (const b of buildObstacles()) if (b.k === 0) { const a = (b.x1 - b.x0) * (b.y1 - b.y0); if (a > ba) { ba = a; best = b; } }
    let dx, dy;
    if (best) { dx = (best.x0 + best.x1) / 2 - x; dy = (best.y0 + best.y1) / 2 - y; } else { dx = -1; dy = -0.35; }
    const a = Math.atan2(dy, dx) + rnd(-0.28, 0.28); o.x = Math.cos(a); o.y = Math.sin(a); return o;
  }
  const DIR = { x: 0, y: 0 };
  function speedFor(sp) {
    const k = sp > 0 ? clamp((sp - 900) / 3600, 0, 1) : 0.45;
    return Dm * lerp(1.45, 2.15, k) * (RM ? 0.72 : 1);
  }
  function windUp(dx, dy, sp) {
    if (!ready) return;
    sizes(); heroShield(hs);
    phase = 'wind'; pt = 0; DIR.x = dx; DIR.y = dy; V0 = speedFor(sp);
    from.x = hs.x; from.y = hs.y; from.scale = hs.scale; from.psi = hs.psi; from.c = hs.c; from.al = hs.alpha;
    al = hs.alpha; w = 0;
    setHero(1, 9); unveil(true);
  }
  function launch(x, y, dx, dy, V) {
    phase = 'fly'; pt = 0; tf = 0; px = x; py = y; vx = dx * V; vy = dy * V; V0 = V;
    from.scale = vis.scale || hs.scale; from.psi = vis.psi; from.c = vis.c; from.al = al;
    const sg = Math.abs(dx) > 0.2 ? Math.sign(dx) : (Math.random() < 0.5 ? -1 : 1);
    w = sg * clamp(V / Rf * 1.05, 9, 44);
    psiF = Math.atan2(dy, dx);
    bounces = 0; lastB = -1; flashN = 0;
    maxB = host.mobile ? [2, 3, 3][Math.floor(Math.random() * 3)] : [2, 3, 3, 4][Math.floor(Math.random() * 4)];
    obs = buildObstacles();
    for (const o of obs) o.ghost = overlap(o, px, py, Rc);
    hn = 0;
    snd = host.sfx('shield-throw', { vol: 0.9, pan: pan(px) + dx * 0.3, rate: rnd(0.96, 1.05) });
    host.shake(2.5, 160);
    fx(1, px, py, 0.42, Rf * 0.6, Rf * 2.6, 0, C_HOT, 0.45, -dx, -dy);   // air pushed back by the throw
    fx(0, px, py, 0.22, Rf * 2.2, 0, 0, tint, 0.35);
    setHero(1, 10); unveil(true);
    dbg.phase = phase; dbg.bounces = 0;
  }
  function startReturn() {
    phase = 'ret'; pt = 0;
    const V = Math.max(Math.hypot(vx, vy), V0 * 0.6);
    const tg = target();
    const dist = Math.hypot(tg.x - px, tg.y - py);
    RT.hand = tg.hand; RT.tx = tg.x; RT.ty = tg.y;
    RT.Tr = clamp(dist / (V * 0.62) + 0.28, 0.62, 1.3);
    const k = V * RT.Tr / (3 * 1.75), sp = Math.hypot(vx, vy) || 1;
    RT.p0x = px; RT.p0y = py;
    const m = Rf * 0.6;
    RT.p1x = clamp(px + vx / sp * k, m, host.W - m); RT.p1y = clamp(py + vy / sp * k, m, host.H - m);
    // spin down so the decal lands at its rest angle exactly as the shield arrives
    const dNat = w * RT.Tr / 3; let dT = wrapP(hs.alpha - al);
    dT += TAU * Math.round((dNat - dT) / TAU);
    RT.spinA = 3 * dT / RT.Tr; RT.al0 = al;
    host.sfx('whoosh', { vol: 0.35, pan: pan(px), rate: rnd(0.9, 1.05) });
    dbg.phase = phase;
  }
  const TG = { x: 0, y: 0, hand: false };
  let lastInput = null;
  function target() {
    const inp = lastInput;
    if (inp && inp.src === 'hand') { TG.x = inp.x; TG.y = inp.y; TG.hand = true; }
    else { heroShield(hs); TG.x = hs.x; TG.y = hs.y; TG.hand = false; }
    return TG;
  }
  function catchIt(hand) {
    phase = hand ? 'hold' : 'catch'; pt = 0;
    host.sfx('shield-catch', { vol: 0.95, pan: pan(px) });
    host.shake(hand ? 3 : 4, 200);
    fx(3, px, py, 0.22, (hand ? Rf : hs.scale) * 0.9, 0, 0.3, C_HOT, 0.7);
    fx(1, px, py, 0.4, (hand ? Rf : hs.scale) * 0.7, (hand ? Rf : hs.scale) * 1.7, 0, tint, 0.35);
    if (!hand) { host.heroPulse(); setHero(0, 1 / 0.34); }
    dbg.phase = phase;
  }
  function goHome() {
    phase = 'home'; pt = 0;
    from.x = vis.x; from.y = vis.y; from.scale = vis.scale; from.psi = vis.psi; from.c = vis.c; from.al = al;
    let dT = wrapP(IMG.th - al); from.dal = dT;
    dbg.phase = phase;
  }
  function bash() {
    if (!ready || phase !== 'idle') return false;
    sizes(); heroShield(hs);
    phase = 'bash'; pt = 0; bashFired = false; bashR = 0; al = hs.alpha;
    obs = buildObstacles(); obs.forEach((o) => { o.ghost = false; });
    setHero(1, 14); unveil(true);
    dbg.phase = phase; return true;
  }

  /* ---------- flight ---------- */
  function bounce(nx, ny, ob) {
    const vn = vx * nx + vy * ny; if (vn >= 0) return;
    const tx = -ny, ty = nx, vt = vx * tx + vy * ty, spd = Math.hypot(vx, vy);
    // a spinning disc at a wall: restitution on the normal, a little friction between rim spin and the surface
    const slip = vt - w * Rf, f = 0.06;
    const vt2 = vt - f * slip / 3; w += 2 * f * slip / (3 * Rf);
    const vn2 = -0.84 * vn;
    vx = vn2 * nx + vt2 * tx; vy = vn2 * ny + vt2 * ty;
    const s2 = Math.hypot(vx, vy), vmin = V0 * 0.62; if (s2 < vmin) { vx *= vmin / s2; vy *= vmin / s2; }
    w = Math.sign(w || 1) * clamp(Math.abs(w) * 1.04, 9, 46);
    const major = tf - lastB > 0.09;
    impact(nx, ny, Math.abs(vn) * 0.6 + spd * 0.4, ob, major, vt);
    if (major) { lastB = tf; bounces++; dbg.bounces = bounces; if (bounces >= maxB) startReturn(); }
  }
  function impact(nx, ny, spd, ob, major, vt) {
    const cx = px - nx * Rc, cy = py - ny * Rc, k = clamp(spd / Math.max(V0, 1), 0.35, 1.25);
    const n = Math.round((major ? 70 + 70 * k : 16) * (host.mobile ? 0.6 : 1) * (RM ? 0.5 : 1));
    burst(cx, cy, nx, ny, n, k, -ny * vt, nx * vt);
    if (ob) { ob.hitT = tf; jolt(ob.el, -nx * (150 + 190 * k) * (host.mobile ? 0.7 : 1), -ny * (150 + 190 * k) * (host.mobile ? 0.7 : 1)); }
    if (!major) { host.sfx('shield-clang', { vol: 0.35, pan: pan(cx), rate: rnd(1.1, 1.25) }); return; }
    heat = 1;
    fx(0, cx, cy, 0.3, Rf * 1.7, 0, 0, C_HOT, 1.0);
    fx(2, cx, cy, 0.32, Rf * 5.5, Rf * 0.09, 0, [0.55, 0.75, 1], 0.9);                        // anamorphic streak
    fx(2, cx, cy, 0.34, Rf * 2.6, Rf * 0.05, Math.atan2(nx, -ny), [1, 0.95, 0.88], 1.1);       // the struck edge flares
    fx(3, cx, cy, 0.18, Rf * 1.1, 0, rnd(0, 1), C_HOT, 1.0);
    fx(1, cx, cy, 0.55, Rf * 0.25, Rf * 3.1, 0, tint, 0.9, nx, ny);
    host.sfx('shield-clang', { vol: clamp(0.55 + 0.45 * k, 0, 1), pan: pan(cx), rate: rnd(0.93, 1.07) });
    host.shake((host.mobile ? 5 : 8) * (0.6 + 0.4 * k), 280);
    if (flashN++ === 0 && !RM) host.flash('#dfe9ff', 0.08, 150);
  }
  function stepFly(dt) {
    tf += dt;
    const W = host.W, H = host.H;
    const n = Math.max(1, Math.ceil(Math.hypot(vx, vy) * dt / (Rf * 0.3))), h = dt / n;
    const curv = Math.sign(w) * 0.32 / Dm;               // spin lift: a gentle curve
    for (let s = 0; s < n && phase === 'fly'; s++) {
      const sp = Math.hypot(vx, vy);
      vx += -vy * sp * curv * h; vy += vx * sp * curv * h;
      const dr = Math.exp(-0.1 * h); vx *= dr; vy *= dr;
      px += vx * h; py += vy * h;
      // screen edges
      if (px < Rc) { px = Rc; bounce(1, 0, null); } else if (px > W - Rc) { px = W - Rc; bounce(-1, 0, null); }
      if (phase !== 'fly') break;
      if (py < Rc) { py = Rc; bounce(0, 1, null); } else if (py > H - Rc) { py = H - Rc; bounce(0, -1, null); }
      if (phase !== 'fly') break;
      for (let i = 0; i < obs.length && phase === 'fly'; i++) {
        const o = obs[i];
        const hit = overlap(o, px, py, Rc);
        if (o.ghost) { if (!hit) o.ghost = false; continue; }
        if (!hit) continue;
        px += OV.nx * OV.pen; py += OV.ny * OV.pen;
        bounce(OV.nx, OV.ny, o);
      }
    }
    if (phase === 'fly' && ((tf > 2.6 && bounces >= 1) || tf > 3.4)) startReturn();
  }

  /* ---------- per frame ---------- */
  const PSI_K = 14;
  function frame(dt0, input) {
    if (dead) return;
    lastInput = input;
    let dt = Math.min(Math.max(dt0 || 0, 0), 0.05) * (dbg.ts ?? 1);
    clock += dt;
    const hc = host.color; if (hc !== tintHex) { tintHex = hc; tint = hexRgb(hc); }
    if (lost) return;
    const W = host.W, H = host.H;

    // pointer: press on the shield to pick it up
    const down = input.src === 'pointer' && input.down;
    if (down && !prevDown && ready && phase === 'idle') {
      heroShield(hs); sizes();
      const dx = input.x - hs.x, dy = input.y - hs.y;
      if (Math.hypot(dx, dy) < hs.scale * 0.95) {
        phase = 'drag'; pt = 0; px = hs.x; py = hs.y; vx = vy = 0; grabX = hs.x - input.x; grabY = hs.y - input.y; dragX0 = input.x; dragY0 = input.y;
        al = hs.alpha; w = 0; setHero(1, 12); unveil(true); dbg.phase = phase;
      }
    }
    pt += dt;

    switch (phase) {
      case 'idle': {
        heroShield(hs);
        idleTime += dt; glintT += dt;
        if (glintT > glintNext) { glintT = 0; glintNext = rnd(2.6, 4.2) * (input.src === 'hand' ? 0.7 : 1); }
        break;
      }
      case 'drag': {
        heroShield(hs);
        if (!down) { // released without a fling event: throw if it was moving, else set it back
          const sp = Math.hypot(input.vx, input.vy), moved = Math.hypot(input.x - dragX0, input.y - dragY0);
          if (sp > 380 && moved > 30) launch(px, py, input.vx / sp, input.vy / sp, speedFor(sp));
          else goHome();
          break;
        }
        dragT = pt;
        const lift = eo3(clamp(pt / 0.28, 0, 1));
        const tx = input.x + grabX * (1 - lift), ty = input.y + grabY * (1 - lift);
        const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
        for (let k = 0; k < n; k++) { vx += ((tx - px) * 420 - vx * 34) * h; vy += ((ty - py) * 420 - vy * 34) * h; px += vx * h; py += vy * h; }
        const sp = Math.hypot(vx, vy), mv = clamp(sp / 1400, 0, 1);
        if (sp > 60) psiF = psiF + wrapH(Math.atan2(vy, vx) - psiF) * (1 - Math.exp(-dt * 10));
        const b = lift * 0.85;
        vis.x = px; vis.y = py; vis.scale = lerp(hs.scale, Math.max(Rf * 1.25, hs.scale * 0.55), b);
        vis.psi = hs.psi + wrapH(psiF - hs.psi) * b * mv; vis.c = lerp(hs.c, 0.92 - 0.16 * mv, b);
        al = hs.alpha + clamp(vx / 3000, -0.3, 0.3);
        vis.thick = vis.scale * 0.1 * Math.sqrt(Math.max(0, 1 - vis.c * vis.c)) * b; vis.lmix = 0.25 * b; vis.op = 1; vis.glow = 0.4 * (1 - b) + 0.2;
        vis.shadow = 0.22 * lift; vis.bx = vx * 0.012; vis.by = vy * 0.012; vis.arc = 0;
        break;
      }
      case 'wind': {
        heroShield(hs);
        const u = clamp(pt / 0.13, 0, 1), e = Math.sin(u * HP);
        vis.x = hs.x - DIR.x * hs.s * 0.05 * e; vis.y = hs.y - DIR.y * hs.s * 0.05 * e;
        vis.scale = hs.scale * (1 - 0.04 * e); vis.psi = hs.psi; vis.c = hs.c;
        al = hs.alpha - 0.24 * e * Math.sign(DIR.x || 1);
        vis.thick = 0; vis.lmix = 0; vis.op = 1; vis.glow = 0.55 + 0.4 * e; vis.shadow = 0; vis.bx = vis.by = 0; vis.arc = 0;
        if (u >= 1) { sizes(); launch(vis.x, vis.y, DIR.x, DIR.y, V0); }
        break;
      }
      case 'fly': {
        stepFly(dt);
        if (phase !== 'fly') break;
        break;
      }
    }
    if (phase === 'fly' || phase === 'ret') {
      if (phase === 'fly') {
        psiF = psiF + wrapH(Math.atan2(vy, vx) - psiF) * (1 - Math.exp(-dt * PSI_K));
        w *= Math.exp(-0.12 * dt); al += w * dt;
        const b = eo3(clamp(tf / 0.22, 0, 1));
        vis.x = px; vis.y = py; vis.scale = lerp(from.scale, Rf, b);
        vis.psi = from.psi + wrapH(psiF - from.psi) * b; vis.c = lerp(from.c, 0.8, b);
        vis.lmix = clamp(Math.abs(w) / 12, 0, 1) * b; vis.glow = 0.5 * (1 - b);
        vis.shadow = 0.3 * b;
      } else {
        // the curved return: a cubic from here (leaving along the current velocity) into the target, easing down
        const tg = target();
        if (tg.hand !== RT.hand) RT.hand = tg.hand;
        const kT = 1 - Math.exp(-dt * 12); RT.tx += (tg.x - RT.tx) * kT; RT.ty += (tg.y - RT.ty) * kT;
        const u = clamp(pt / RT.Tr, 0, 1), beta = 0.25;
        const s = (1 - beta) * (1 - (1 - u) * (1 - u)) + beta * u;
        const dist = Math.hypot(RT.tx - RT.p1x, RT.ty - RT.p1y) || 1;
        const p2x = RT.tx - (RT.tx - RT.p1x) / dist * dist * 0.35, p2y = RT.ty - (RT.ty - RT.p1y) / dist * dist * 0.35;
        const a = 1 - s, b0 = a * a * a, b1 = 3 * a * a * s, b2 = 3 * a * s * s, b3 = s * s * s;
        const nx = b0 * RT.p0x + b1 * RT.p1x + b2 * p2x + b3 * RT.tx, ny = b0 * RT.p0y + b1 * RT.p1y + b2 * p2y + b3 * RT.ty;
        if (dt > 0) { vx = (nx - px) / dt; vy = (ny - py) / dt; }
        px = nx; py = ny;
        const tt = pt;
        const om = RT.spinA * (1 - u) * (1 - u); w = om;
        al = RT.al0 + RT.spinA * (tt - tt * tt / RT.Tr + tt * tt * tt / (3 * RT.Tr * RT.Tr)) * (u < 1 ? 1 : 0) + (u >= 1 ? RT.spinA * RT.Tr / 3 : 0);
        const sp = Math.hypot(vx, vy);
        if (sp > 40) psiF = psiF + wrapH(Math.atan2(vy, vx) - psiF) * (1 - Math.exp(-dt * PSI_K));
        heroShield(hs);
        if (RT.hand) {
          const Rh = clamp((lastInput?.palm || 90) * 1.35, Rf, Rf * 1.7), g = sstep(0.4, 1, u);
          vis.scale = lerp(Rf, Rh, g); vis.psi = psiF; vis.c = lerp(0.8, 0.9, g); vis.shadow = 0.3;
        } else {
          const g = sstep(0.42, 1, u), gg = g * g;
          vis.scale = lerp(Rf, hs.scale, gg); vis.psi = psiF + wrapH(hs.psi - psiF) * g; vis.c = lerp(0.8, hs.c, g);
          vis.shadow = 0.3 * (1 - g);
        }
        vis.x = px; vis.y = py;
        vis.lmix = clamp(Math.abs(w) / 12, 0, 1) * (RT.hand ? 1 : 1 - sstep(0.6, 0.95, u)); vis.glow = RT.hand ? 0 : 0.5 * sstep(0.6, 1, u);
        if (u >= 1) { arrVX = vx; arrVY = vy; catchIt(RT.hand); }
      }
      if (phase === 'fly' || phase === 'ret') {
        const thinF = Math.sqrt(Math.max(0, 1 - vis.c * vis.c));
        vis.thick = vis.scale * 0.14 * thinF; vis.op = 1;
        const sh = Math.min(dt, 1 / 45);
        vis.bx = vx * sh * 0.8; vis.by = vy * sh * 0.8; vis.arc = clamp(w * sh, -1.4, 1.4);
        // trail history
        hHead = (hHead + 1) % HIST; hx[hHead] = px; hy[hHead] = py; ht[hHead] = clock; hn = Math.min(hn + 1, HIST);
      }
    }
    if (phase === 'catch') {
      heroShield(hs);
      const u = clamp(pt / 0.34, 0, 1), e = pt * Math.exp(-pt * 16);
      vis.x = hs.x + arrVX * e * 0.5; vis.y = hs.y + arrVY * e * 0.5; vis.scale = hs.scale * (1 + 0.03 * Math.exp(-pt * 10)); vis.psi = hs.psi; vis.c = hs.c;
      al = hs.alpha; vis.thick = 0; vis.lmix = 0; vis.op = 1 - sstep(0.04, 1, u); vis.glow = 0.6 * (1 - u); vis.shadow = 0; vis.bx = vis.by = 0; vis.arc = 0;
      heroH = vis.op; heroHT = vis.op;
      if (u >= 1) { phase = 'idle'; setHero(0, 20); heroH = 0; unveil(false); glintT = -1; dbg.phase = phase; }
    }
    if (phase === 'hold') {
      const inp = lastInput;
      if (inp && inp.src === 'hand') { const k = 1 - Math.exp(-dt * 18); px += (inp.x - px) * k; py += (inp.y - py) * k; }
      const e = pt * Math.exp(-pt * 16);
      vis.x = px + arrVX * e * 0.4; vis.y = py + arrVY * e * 0.4;
      vis.lmix = 0; vis.op = 1; vis.glow = 0.3 * Math.exp(-pt * 4); vis.shadow = 0.3; vis.bx = vis.by = 0; vis.arc = 0;
      al = hs.alpha + 0.05 * Math.sin(pt * 6) * Math.exp(-pt * 3);
      if (pt > 0.7 || !inp || inp.src !== 'hand') goHome();
    }
    if (phase === 'home') {
      heroShield(hs);
      const u = clamp(pt / 0.5, 0, 1), e = u * u * (3 - 2 * u);
      vis.x = lerp(from.x, hs.x, e); vis.y = lerp(from.y, hs.y, e); vis.scale = lerp(from.scale, hs.scale, e);
      vis.psi = from.psi + wrapH(hs.psi - from.psi) * e; vis.c = lerp(from.c, hs.c, e); al = from.al + from.dal * e;
      vis.thick = (1 - e) * vis.scale * 0.1; vis.lmix = 0; vis.op = 1; vis.glow = 0.4 * e; vis.shadow = 0.25 * (1 - e); vis.bx = vis.by = 0; vis.arc = 0;
      px = vis.x; py = vis.y; arrVX = arrVY = 0;
      if (u >= 1) { phase = 'catch'; pt = 0; host.sfx('shield-catch', { vol: 0.6, pan: pan(hs.x), rate: 1.08 }); setHero(0, 3); dbg.phase = phase; }
    }
    if (phase === 'bash') stepBash(dt);

    // heroHide easing (catch drives it directly)
    if (phase !== 'catch') { const k = 1 - Math.exp(-dt * heroHRate); heroH += (heroHT - heroH) * k; if (Math.abs(heroHT - heroH) < 0.002) heroH = heroHT; }
    host.heroHide(heroH);

    heat = Math.max(0, heat - dt * 6);
    stepParticles(dt);
    stepJolts(dt);
    for (const f of FX) if (f.on) { f.t += dt; if (f.t >= f.life) f.on = false; }

    prevDown = down;
    draw(input);
  }

  function stepBash(dt) {
    heroShield(hs);
    const T_HIT = 0.1;
    let sc = 1;
    if (pt < 0.05) sc = 1 - 0.04 * Math.sin(pt / 0.05 * HP);
    else if (pt < T_HIT) sc = lerp(0.96, 1.13, eo3((pt - 0.05) / (T_HIT - 0.05)));
    else sc = 1 + 0.13 * Math.exp(-(pt - T_HIT) * 7) * Math.cos((pt - T_HIT) * 9);
    vis.x = hs.x; vis.y = hs.y; vis.scale = hs.scale * sc; vis.psi = hs.psi; vis.c = hs.c; al = hs.alpha;
    vis.thick = 0; vis.lmix = 0; vis.bx = vis.by = 0; vis.arc = 0; vis.shadow = 0; vis.glow = pt < T_HIT ? 0.6 : 0.6 + 0.6 * Math.exp(-(pt - T_HIT) * 5);
    vis.op = 1;
    if (!bashFired && pt >= T_HIT) {
      bashFired = true; heat = 1;
      const s = scl();
      host.sfx('shield-clang', { vol: 1, pan: pan(hs.x), rate: 0.78 });
      host.shake(host.mobile ? 7 : 11, 420); if (!RM) host.flash('#e8f0ff', 0.12, 220);
      host.heroPulse();
      fx(1, hs.x, hs.y, 0.95, hs.scale * 0.8, Math.hypot(host.W, host.H) * 0.62, 0, tint, 1.2);
      fx(1, hs.x, hs.y, 0.7, hs.scale * 0.6, Math.hypot(host.W, host.H) * 0.4, 0, C_HOT, 0.6);
      fx(0, hs.x, hs.y, 0.4, hs.scale * 2.4, 0, 0, C_HOT, 0.55);
      fx(2, hs.x, hs.y, 0.45, hs.scale * 3.4, hs.scale * 0.05, 0, [0.55, 0.75, 1], 1.0);
      const n = RM ? 40 : host.mobile ? 90 : 160;
      for (let i = 0; i < n; i++) { // sparks thrown off the whole rim
        const a = Math.random() * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const L = hs.scale * (ca * ca + hs.c * hs.c * sa * sa) ** 0.5;
        const sp = rnd(400, 1700) * s;
        spark(hs.x + ca * L, hs.y + sa * L, ca * sp, sa * sp, rnd(1, 2.4) * Math.sqrt(s), rnd(0.3, 0.9), Math.random() < 0.55 ? 1 : 0, 2.4, 900 * s);
      }
    }
    if (bashFired) { // the wave reaches each box and knocks it outward
      const u = clamp((pt - T_HIT) / 0.95, 0, 1), R = Math.hypot(host.W, host.H) * 0.62 * (1 - (1 - u) ** 3);
      for (const o of obs) {
        if (o.ghost) continue;
        const cx = o.k ? o.x : clamp(hs.x, o.x0, o.x1), cy = o.k ? o.y : clamp(hs.y, o.y0, o.y1);
        const d = Math.hypot(cx - hs.x, cy - hs.y);
        if (d <= R) { o.ghost = true; const k = clamp(1.4 - d / (host.W * 0.8), 0.4, 1.2) * (host.mobile ? 0.7 : 1); jolt(o.el, (cx - hs.x) / (d || 1) * 260 * k, (cy - hs.y) / (d || 1) * 260 * k); }
      }
    }
    if (pt > 0.55) heroHT = 1 - sstep(0.55, 0.9, pt);
    if (pt > 0.55) vis.op = 1 - sstep(0.55, 0.9, pt);
    if (pt > 0.9) { heroHT = 0; heroH = 0; }
    if (pt > 1.25) { phase = 'idle'; unveil(false); dbg.phase = phase; }
  }

  /* ---------- drawing ---------- */
  function useQ() { gl.useProgram(PQ.p); gl.uniform2f(PQ.u.u_res, host.W, host.H); gl.bindVertexArray(quadVao); }
  function quad(k, x, y, axx, axy, ayx, ayy, a0, a1, a2, a3, b0, b1, col, g) {
    const u = PQ.u;
    gl.uniform1i(u.u_k, k); gl.uniform2f(u.u_c, x, y); gl.uniform2f(u.u_ax, axx, axy); gl.uniform2f(u.u_ay, ayx, ayy);
    gl.uniform4f(u.u_a, a0, a1, a2, a3); gl.uniform4f(u.u_b, b0, b1, 0, 0); gl.uniform3f(u.u_col, col[0], col[1], col[2]); gl.uniform1f(u.u_g, g);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // the ellipse frame of the shield's face (unit disc -> screen)
  const E = { ax: 0, ay: 0, bx: 0, by: 0 };
  function ellipse(scale, psi, c) { const cp = Math.cos(psi), sp = Math.sin(psi); E.ax = scale * cp; E.ay = scale * sp; E.bx = -scale * c * sp; E.by = scale * c * cp; return E; }

  function draw(input) {
    const W = host.W, H = host.H;
    const showShield = ready && phase !== 'idle' && vis.op > 0.002;
    const glinting = phase === 'idle' && ready && glintT >= 0 && glintT < 1.15 && !RM;
    let fxOn = false; for (let i = 0; i < NFX; i++) if (FX[i].on) { fxOn = true; break; }
    const busy = showShield || np > 0 || fxOn || glinting;
    if (!busy) { if (!cleared) { gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cleared = true; } return; }
    cleared = false;
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);

    if (showShield) {
      const e = ellipse(vis.scale, vis.psi, vis.c);
      // soft drop shadow on the page (light from the upper left)
      if (vis.shadow > 0.01) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); useQ();
        const k = 1.25; quad(4, vis.x + vis.scale * 0.16, vis.y + vis.scale * 0.3, e.ax * k, e.ay * k, e.bx * k, e.by * k, 0, 0, 0, 0, 0, 0, C_HOT, vis.shadow * vis.op);
      }
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      // trail: the air it tears through
      if ((phase === 'fly' || phase === 'ret') && hn > 2) drawTrail();
      // halo behind the shield while it is near the pedestal
      if (vis.glow > 0.01) { useQ(); const k = 1.55; quad(0, vis.x, vis.y, e.ax * k, e.ay * k, e.bx * k, e.by * k, 0, 0, 0, 0, 0, 0, tint, vis.glow * 0.35 * vis.op); }
      drawShield();
    }
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    if (np > 0) {
      gl.useProgram(PP.p); gl.uniform2f(PP.u.u_res, W, H); gl.uniform1f(PP.u.u_st, 0.02);
      gl.bindBuffer(gl.ARRAY_BUFFER, pBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, P, 0, np * PS);
      gl.bindVertexArray(pVao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, np);
    }
    useQ();
    for (const f of FX) {
      if (!f.on) continue;
      const u = f.t / f.life, env = Math.min(1, f.t / Math.max(f.att, 1e-3));
      if (f.k === 0) { const s = f.a * (0.7 + 0.5 * eo3(u)), g = f.g * env * (1 - u) * (1 - u); quad(0, f.x, f.y, s, 0, 0, s, 0, 0, 0, 0, 0, 0, f.col, g); }
      else if (f.k === 1) {
        const R = lerp(f.a, f.b, eo3(u)), Q = R * 1.25, wd = 0.022 + 0.03 * u;
        quad(1, f.x, f.y, Q, 0, 0, Q, R / Q, wd, 0.35, 0, f.nx, f.ny, f.col, f.g * (1 - u) * (1 - u) * env);
      } else if (f.k === 2) {
        const L = f.a * (0.6 + 0.4 * eo3(u)), T = f.b * (1 - 0.5 * u), c = Math.cos(f.ang), s = Math.sin(f.ang);
        quad(2, f.x, f.y, c * L, s * L, -s * T * 4, c * T * 4, 0, 0, 0, 0, 0, 0, f.col, f.g * (1 - u) * (1 - u) * env);
      } else if (f.k === 3) {
        const S = f.a * (0.6 + 0.5 * Math.sin(Math.min(u, 1) * Math.PI)), c = Math.cos(f.ang), s = Math.sin(f.ang);
        quad(3, f.x, f.y, c * S, s * S, -s * S, c * S, 1, 0, 0, 0, 0, 0, f.col, f.g * Math.sin(u * Math.PI));
      }
    }
    if (glinting) drawGlint();
  }

  function drawShield() {
    const u = PSH.u;
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(PSH.p); gl.bindVertexArray(quadVao);
    const s = vis.scale, c = Math.max(vis.c, 0.05), cp = Math.cos(vis.psi), sp = Math.sin(vis.psi);
    // Lin = s R(psi) diag(1,c) R(-psi); inverse with 1/s, 1/c
    const ic = 1 / c, is = 1 / s;
    const i00 = is * (cp * cp + ic * sp * sp), i01 = is * (1 - ic) * cp * sp, i11 = is * (sp * sp + ic * cp * cp);
    // the rim band shows on the lower side of the squash axis
    const sx = -sp, sy = cp, sgn = (sx * 0.3 + sy) >= 0 ? 1 : -1, tk = vis.thick * Math.min(1, Math.abs(sx * 0.3 + sy) * 3);
    const tx = sx * sgn * tk, ty = sy * sgn * tk;
    const ex = s * Math.sqrt(cp * cp + c * c * sp * sp), ey = s * Math.sqrt(sp * sp + c * c * cp * cp);
    const bx = Math.abs(vis.bx) * 0.5 + Math.abs(tx) + 3, by = Math.abs(vis.by) * 0.5 + Math.abs(ty) + 3;
    gl.uniform2f(u.u_res, host.W, host.H);
    gl.uniform4f(u.u_box, vis.x, vis.y, ex + bx, ey + by);
    gl.uniform2f(u.u_c, vis.x, vis.y);
    gl.uniform2f(u.u_blur, vis.bx, vis.by);
    gl.uniform2f(u.u_thick, tx, ty);
    gl.uniform2f(u.u_L, -0.55, -0.835);
    gl.uniformMatrix2fv(u.u_inv, false, [i00, i01, i01, i11]);
    gl.uniform4f(u.u_sp, al, vis.arc, vis.lmix, 1.1 / Math.max(s * c, 8));
    gl.uniform4f(u.u_m, vis.op, 1.06 + 0.06 * vis.lmix, heat * 0.55, 0);
    gl.uniform3f(u.u_tint, tint[0], tint[1], tint[2]);
    // samples: enough that neither the path nor the spin arc steps by more than ~2.5 px (1 when still)
    const blurPx = Math.max(Math.hypot(vis.bx, vis.by), Math.abs(vis.arc) * s);
    gl.uniform1i(u.u_ns, blurPx < 1.5 ? 1 : clamp(Math.ceil(blurPx / 2.5), 3, host.mobile ? 8 : 12));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texLit); gl.uniform1i(u.u_lit, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texFlat); gl.uniform1i(u.u_flat, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
  }

  function drawTrail() {
    const AGE = 0.13; let m = 0;
    for (let i = 0; i < hn && m < HIST; i++) {
      const j = (hHead - i + HIST) % HIST, age = clock - ht[j];
      if (age > AGE) break;
      const jp = (j - 1 + HIST) % HIST, jn = (j + 1) % HIST;
      const ax = i + 1 < hn ? hx[jp] : hx[j], ay = i + 1 < hn ? hy[jp] : hy[j], bx = i > 0 ? hx[jn] : hx[j], by = i > 0 ? hy[jn] : hy[j];
      let tx = bx - ax, ty = by - ay; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const a = age / AGE, wd = vis.scale * 0.62 * Math.pow(1 - a, 0.6);
      const o = m * 8;
      TR[o] = hx[j] - ty * wd; TR[o + 1] = hy[j] + tx * wd; TR[o + 2] = -1; TR[o + 3] = a;
      TR[o + 4] = hx[j] + ty * wd; TR[o + 5] = hy[j] - tx * wd; TR[o + 6] = 1; TR[o + 7] = a;
      m++;
    }
    if (m < 2) return;
    gl.useProgram(PT.p); gl.uniform2f(PT.u.u_res, host.W, host.H); gl.uniform3f(PT.u.u_col, tint[0], tint[1], tint[2]);
    const sp = Math.hypot(vx, vy); gl.uniform1f(PT.u.u_g, clamp(sp / (V0 || 1), 0, 1) * 0.9);
    gl.bindBuffer(gl.ARRAY_BUFFER, tBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, TR, 0, m * 8);
    gl.bindVertexArray(tVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, m * 2);
  }

  function drawGlint() {
    // a slow specular glint: a star that slides along the upper rim, and a sheen band across the face
    const u = glintT / 1.15, I = Math.pow(Math.sin(u * Math.PI), 2);
    const e = ellipse(hs.scale, hs.psi, hs.c);
    // rim point in a screen direction: walk from upper-left to upper-right
    const ang = lerp(-2.45, -0.55, u * u * (3 - 2 * u));
    const dx = Math.cos(ang), dy = Math.sin(ang);
    // Lin^-1 d, normalised, then Lin -> boundary point
    const cp = Math.cos(hs.psi), sp = Math.sin(hs.psi), ic = 1 / hs.c;
    const qx = (cp * cp + ic * sp * sp) * dx + (1 - ic) * cp * sp * dy, qy = (1 - ic) * cp * sp * dx + (sp * sp + ic * cp * cp) * dy;
    const ql = Math.hypot(qx, qy) || 1, ux = qx / ql * 0.97, uy = qy / ql * 0.97;
    const L00 = cp * cp + hs.c * sp * sp, L01 = (1 - hs.c) * cp * sp, L11 = sp * sp + hs.c * cp * cp;
    const gx = hs.x + hs.scale * (L00 * ux + L01 * uy), gy = hs.y + hs.scale * (L01 * ux + L11 * uy);
    useQ();
    quad(5, hs.x, hs.y, e.ax, e.ay, e.bx, e.by, 0.6, 0.8, lerp(-1.3, 1.3, u), 0.16, 0, 0, [0.9, 0.95, 1], 0.1 * I);
    const S = hs.scale * 0.2 * (0.6 + 0.4 * I);
    quad(3, gx, gy, S, 0, 0, S, 0.6, 0, 0, 0, 0, 0, [1, 0.98, 0.94], 0.9 * I);
    quad(0, gx, gy, S * 0.9, 0, 0, S * 0.9, 0, 0, 0, 0, 0, 0, tint, 0.35 * I);
  }

  /* ---------- instance ---------- */
  sizes(); heroShield(hs);
  return {
    frame,
    event(ev) {
      if (dead) return false;
      const t = ev.type;
      if (t === 'throw') {
        const sp = Math.hypot(ev.vx || 0, ev.vy || 0); if (sp < 1) return false;
        const dx = ev.vx / sp, dy = ev.vy / sp;
        if (phase === 'drag' || phase === 'hold') { sizes(); launch(phase === 'drag' ? px : vis.x, phase === 'drag' ? py : vis.y, dx, dy, speedFor(sp)); return true; }
        if (phase === 'idle' || phase === 'home') { if (!ready) return false; windUp(dx, dy, sp); return true; }
        return true;
      }
      if (t === 'tap') {
        if (phase === 'drag') { sizes(); defaultDir(DIR, px, py); launch(px, py, DIR.x, DIR.y, speedFor(0)); return true; }
        if (phase === 'idle') {
          if (!ready) return false;
          heroShield(hs); let dx = ev.x - hs.x, dy = ev.y - hs.y; const L = Math.hypot(dx, dy);
          if (L < hs.scale * 0.9) { defaultDir(DIR, hs.x, hs.y); dx = DIR.x; dy = DIR.y; } else { dx /= L; dy /= L; }
          windUp(dx, dy, 0); return true;
        }
        return true;
      }
      if (t === 'clench') return bash();
      return false;
    },
    trigger() {
      if (!ready) return;
      if (phase === 'idle') { heroShield(hs); defaultDir(DIR, hs.x, hs.y); windUp(DIR.x, DIR.y, 0); }
      else if (phase === 'hold') { defaultDir(DIR, vis.x, vis.y); sizes(); launch(vis.x, vis.y, DIR.x, DIR.y, speedFor(0)); }
    },
    resize() { sizes(); },
    release() {
      restoreJolts();
      if (phase !== 'idle') { snd?.stop?.(150); }
      return 0;
    },
    destroy() {
      dead = true; restoreJolts(); snd?.stop?.(80);
      cv.removeEventListener('webglcontextlost', onLost);
      if (!lost) {
        [texLit, texFlat].forEach((t) => t && gl.deleteTexture(t));
        [quadBuf, pBuf, tBuf].forEach((b) => gl.deleteBuffer(b));
        [quadVao, pVao, tVao].forEach((v) => gl.deleteVertexArray(v));
        [PQ, PSH, PP, PT].forEach((p) => gl.deleteProgram(p.p));
      }
      img.onload = null;
      if (host.shared.shieldDbg === dbg) delete host.shared.shieldDbg;
    },
  };
}

// no WebGL2: keep the power usable (sound, shake, the artifact's own flare)
function minimal(host, dbg) {
  const go = () => { host.heroPulse(); host.sfx('shield-throw'); setTimeout(() => { host.sfx('shield-clang'); host.shake(6, 260); }, 350); setTimeout(() => host.sfx('shield-catch'), 1100); };
  return {
    frame() {}, event(ev) { if (ev.type === 'throw' || ev.type === 'tap') { go(); return true; } return false; }, trigger: go,
    release() { return 0; }, destroy() { if (host.shared.shieldDbg === dbg) delete host.shared.shieldDbg; },
  };
}
