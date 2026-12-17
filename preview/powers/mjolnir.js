// Road to Doomsday v5 · power "God of Thunder" (Mjolnir's lightning) for The Avengers (2012), artifact id `av`.
// Runs beside powers/tesseract.js on the same artifact and keeps to its own moves: clench / a raised fist (summon),
// throw (strike), pointer tap (a strike from the sky), pointer fling (a bolt), the fallback button (a strike onto the
// Tesseract). It never consumes `spread`, `pull` or the pointer hold (the Tesseract's moves).
//
// Rendering (one WebGL2 layer, everything procedural):
//  - bolts are fractal polylines: midpoint displacement whose coarse levels come from a fixed seed and whose fine levels
//    are re-rolled every few frames, so the channel stays put while it writhes; branches thin and fade toward their tips;
//  - drawn as instanced capsules into an HDR buffer (white core + tight blue glow, MAX-blended so joints stay seamless);
//  - a 6-level dual-filter bloom tinted from blue (near) to violet (wide), a persistence buffer for the afterimage;
//  - a procedural storm-cloud sky (domain-warped fbm) that rolls down from the top and is lit from inside by the bolts;
//  - one tone-mapped composite, written as premultiplied light over the page (screen-like, valid premultiplied alpha).
// Canvas 2D fallback when WebGL2 is missing.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = Math.random;
const rr = (a, b) => a + (b - a) * Math.random();

class Rng {
  constructor(s) { this.s = s >>> 0 || 1; }
  seed(s) { this.s = s >>> 0 || 1; }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + (b - a) * this.next(); }
  gauss() { return (this.next() + this.next() + this.next() - 1.5) * 2; }
}
const hash2 = (a, b) => { let h = Math.imul((a ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) >>> 0, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return (h ^ (h >>> 16)) >>> 0; };
const seed32 = () => (rnd() * 4294967296) >>> 0;

/* ---------------- fractal bolt geometry (module scratch: generation is synchronous, so instances can share it) ---------------- */
const MAXP = 2048, MAXD = 4;
const PA = new Float32Array(MAXP * 2), PB = new Float32Array(MAXP * 2);
const DEP = [], ARR = [], BRS = [], BP = [];
for (let i = 0; i < MAXD; i++) { DEP.push(new Float32Array(MAXP * 2)); ARR.push(new Float32Array(MAXP)); BRS.push(new Float32Array(4)); BP.push(new Float32Array(48)); }
const rc = new Rng(1), rf = new Rng(2); // coarse (persistent) and fine (re-rolled) random streams
let OUT = PA;

// Midpoint displacement over a polyline: each pass splits every segment longer than minLen at a jittered midpoint pushed
// sideways by gauss * length * jag (capped at jcap px). Levels below `coarse` draw from rc (stable), the rest from rf.
function displace(src, ns, minLen, jag, jcap, coarse) {
  let a = PA, c = PB, m = ns;
  for (let i = 0; i < ns * 2; i++) a[i] = src[i];
  for (let lv = 0; lv < 12; lv++) {
    const r = lv < coarse ? rc : rf, jj = lv >= 3 ? jag * 1.2 : jag;
    let k = 0, split = false;
    for (let i = 0; i < m - 1; i++) {
      const x0 = a[2 * i], y0 = a[2 * i + 1], dx = a[2 * i + 2] - x0, dy = a[2 * i + 3] - y0, L = Math.sqrt(dx * dx + dy * dy);
      c[2 * k] = x0; c[2 * k + 1] = y0; k++;
      if (L > minLen && k < MAXP - 2) {
        let off = r.gauss() * L * jj; if (off > jcap) off = jcap; else if (off < -jcap) off = -jcap;
        const s = 0.5 + (r.next() - 0.5) * 0.3;
        c[2 * k] = x0 + dx * s - (dy / L) * off; c[2 * k + 1] = y0 + dy * s + (dx / L) * off; k++; split = true;
      }
    }
    c[2 * k] = a[2 * m - 2]; c[2 * k + 1] = a[2 * m - 1]; k++;
    const t = a; a = c; c = t; m = k;
    if (!split) break;
  }
  OUT = a; return m;
}

// Grow one channel (and recursively its branches) into bolt b's segment list: [x0,y0,x1,y1, width, intensity, arrival, depth].
// `arrival` is the distance along the channel from the bolt's root in units of the trunk length, so a leader can reveal
// trunk and branches at one speed.
function grow(b, src, ns, w, I, depth, arr0, br, id, lenRef) {
  rc.seed(hash2(b.seedA, id));
  const m = displace(src, ns, b.minLen * (1 + 0.35 * depth), b.jag * (depth ? 1.12 : 1), b.jcap, b.coarse);
  const P = DEP[depth], A = ARR[depth], O = OUT;
  let L = 0; P[0] = O[0]; P[1] = O[1]; A[0] = 0;
  for (let i = 1; i < m; i++) { const x = O[2 * i], y = O[2 * i + 1]; L += Math.hypot(x - P[2 * i - 2], y - P[2 * i - 1]); P[2 * i] = x; P[2 * i + 1] = y; A[i] = L; }
  if (depth === 0) lenRef = L || 1;
  for (let i = 0; i < m; i++) A[i] = arr0 + A[i] / lenRef;
  const S = b.seg, inv = 1 / Math.max(1, m - 1);
  for (let i = 0; i < m - 1 && b.n < b.cap; i++) {
    const t = (i + 0.5) * inv; let ww = w, ii = I;
    if (depth > 0) { ww *= 1 - 0.72 * t; ii *= 1 - 0.55 * t; } else if (b.taper) { const s = Math.sin(Math.PI * t); ww *= 0.3 + 0.7 * s; ii *= 0.45 + 0.55 * s; }
    ww *= 0.8 + 0.4 * rf.next();
    const o = b.n++ * 8;
    S[o] = P[2 * i]; S[o + 1] = P[2 * i + 1]; S[o + 2] = P[2 * i + 2]; S[o + 3] = P[2 * i + 3]; S[o + 4] = ww; S[o + 5] = ii; S[o + 6] = A[i]; S[o + 7] = depth;
  }
  if (depth >= b.maxDepth || depth >= MAXD - 1 || br <= 0 || m < 6) return;
  const nb = Math.min(9, Math.floor(br * (1 + rc.next() * 2.4) + rc.next()));
  const Q = BP[depth];
  for (let j = 0; j < nb; j++) { Q[j * 5] = rc.next(); Q[j * 5 + 1] = rc.next() < 0.5 ? -1 : 1; Q[j * 5 + 2] = rc.range(0.3, 0.85); Q[j * 5 + 3] = rc.range(0.2, 0.55); Q[j * 5 + 4] = 0; }
  const gx = src[2 * ns - 2] - src[0], gy = src[2 * ns - 1] - src[1], gl = Math.hypot(gx, gy) || 1;
  for (let j = 0; j < nb; j++) {
    if (rf.next() < 0.12) continue; // this branch blinks out for this regen
    const k = clamp(Math.floor(lerp(0.04, 0.86, Math.pow(Q[j * 5], 1.1)) * (m - 1)), 1, m - 3), k2 = Math.min(m - 1, k + 5);
    let dx = P[2 * k2] - P[2 * k], dy = P[2 * k2 + 1] - P[2 * k + 1]; const dl = Math.hypot(dx, dy) || 1;
    dx = (dx / dl) * 0.55 + (gx / gl) * 0.45; dy = (dy / dl) * 0.55 + (gy / gl) * 0.45;
    const an = Q[j * 5 + 1] * Q[j * 5 + 2], ca = Math.cos(an), sa = Math.sin(an);
    const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca, rl = Math.hypot(rx, ry) || 1;
    const rem = (1 - k / (m - 1)) * L;
    const bl = clamp(rem * Q[j * 5 + 3] * 1.3, L * 0.06, L * 0.42) * (depth ? 0.75 : 1) * (0.85 + 0.3 * rf.next());
    const B = BRS[depth]; B[0] = P[2 * k]; B[1] = P[2 * k + 1]; B[2] = B[0] + (rx / rl) * bl; B[3] = B[1] + (ry / rl) * bl;
    grow(b, B, 2, w * 0.5, I * 0.62, depth + 1, A[k], br * 0.5, id * 10 + j + 1, lenRef);
  }
}

// kinds (envelope), end modes (how a regen finds its endpoints), connect actions
const K_STRIKE = 0, K_CHANNEL = 1, K_ARC = 2, K_FEED = 3, K_BRANCH = 4, K_CRAWL = 5;
const E_FIXED = 0, E_HAND = 1, E_HANDARC = 2, E_HERO = 3, E_HEROARC = 4, E_PARENT = 5, E_RECT = 6;
const C_NONE = 0, C_SUMMON = 1, C_TAP = 2, C_CUBE = 3, C_THROW = 4, C_HITEL = 5, C_HITST = 6, C_FEED = 7;
const BASE = { kind: K_ARC, ends: E_FIXED, t: 0, lead: 0, life: 0.2, glowLife: 0, w: 1, I: 1, gk: 3.5, hue: 0, jag: 0.15, jcap: 1e9, minLen: 6, branch: 0, maxDepth: 0, coarse: 3, taper: false,
  regen: 0.05, regenT: 0, coarseRegen: 0, coarseT: 0, a: 0, b: 0, c: -1, d: -1, e: 0, f: 0, rx: 0, ry: 0, rw: 0, rh: 0, parent: null, ps: 0, conn: C_NONE, el: null, top: false,
  started: false, connected: false, fl: 1, n: 0, ns: 2 };
function mkBolt(cap) { return Object.assign({ cap, seg: new Float32Array(cap * 8), src: new Float32Array(20), live: false, born: 0, seedA: 1, seedB: 1 }, BASE); }

/* ---------------- shaders ---------------- */
const SEG_VS = `#version 300 es
layout(location=0) in vec2 aQ; layout(location=1) in vec4 aS; layout(location=2) in vec4 aP;
uniform vec2 uRes; out vec2 vP; flat out vec4 vS; flat out vec4 vA;
void main(){
  vec2 a=aS.xy, b=aS.zw, d=b-a; float L=length(d); vec2 t=L>1e-3?d/L:vec2(1.,0.), n=vec2(-t.y,t.x);
  float R=max(aP.x*.5+1.5, aP.z*2.3);
  vec2 c=(aQ.x<0.?a-t*R:b+t*R)+n*(aQ.y*R);
  vP=c; vS=aS; vA=aP; gl_Position=vec4(c.x/uRes.x*2.-1., 1.-c.y/uRes.y*2., 0., 1.);
}`;
const SEG_FS = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vS; flat in vec4 vA; uniform float uPx, uGain; out vec4 o;
void main(){
  vec2 pa=vP-vS.xy, ba=vS.zw-vS.xy; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-4),0.,1.); float d=length(pa-ba*h);
  float hw=vA.x*.5, core=0.;
  if(hw>0.) core=clamp((hw+.5*uPx-d)/uPx,0.,1.)*min(1.,vA.x/uPx);
  float g=vA.z, glow=g>0.?exp(-d*d/(g*g)):0.;
  float hue=vA.w;
  vec3 cc=mix(vec3(1.), vec3(.74,.85,1.), clamp(hue,0.,1.));
  vec3 gc=mix(vec3(.34,.56,1.), vec3(.58,.34,1.), clamp(hue-.3,0.,1.));
  o=vec4((cc*core+gc*glow*.5)*vA.y*uGain, 1.);
}`;
const FS_VS = `#version 300 es
out vec2 vUv; void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
const DOWN_FS = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uT; uniform vec2 uH; out vec4 o;
void main(){ vec3 s=texture(uT,vUv).rgb*4.; s+=texture(uT,vUv-uH).rgb; s+=texture(uT,vUv+uH).rgb; s+=texture(uT,vUv+vec2(uH.x,-uH.y)).rgb; s+=texture(uT,vUv-vec2(uH.x,-uH.y)).rgb; o=vec4(s*.125,1.); }`;
const UP_FS = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uT, uAdd; uniform vec2 uH; uniform vec3 uTintIn, uTint; uniform float uK; out vec4 o;
void main(){ vec2 h=uH;
  vec3 s=texture(uT,vUv+vec2(-2.*h.x,0.)).rgb+texture(uT,vUv+vec2(2.*h.x,0.)).rgb+texture(uT,vUv+vec2(0.,2.*h.y)).rgb+texture(uT,vUv+vec2(0.,-2.*h.y)).rgb
   +2.*(texture(uT,vUv+vec2(-h.x,h.y)).rgb+texture(uT,vUv+vec2(h.x,h.y)).rgb+texture(uT,vUv+vec2(h.x,-h.y)).rgb+texture(uT,vUv+vec2(-h.x,-h.y)).rgb);
  o=vec4(s/12.*uTintIn+texture(uAdd,vUv).rgb*uTint*uK,1.); }`;
const AFTER_FS = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uPrev, uCur; uniform float uDecay, uGain; out vec4 o;
void main(){ o=vec4(texture(uPrev,vUv).rgb*uDecay+texture(uCur,vUv).rgb*uGain,1.); }`;
const SKY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform float uAmt, uTime, uAsp, uBk; uniform vec4 uL[4]; uniform sampler2D uB;
float hash(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s+=a*noise(p); p=m*p; a*=.5; } return s; }
void main(){
  vec2 uv=vUv, p=vec2(uv.x*uAsp, uv.y); float t=uTime;
  vec2 q=vec2(fbm(p*1.3+vec2(t*.025,0.)), fbm(p*1.3+vec2(5.2,1.3-t*.018)));
  float n=fbm(p*2.3+q*1.5+vec2(t*.02,t*.004));
  float edge=uv.y+(n-.5)*.34;
  float lo=mix(.99,.56,uAmt);
  float mask=smoothstep(lo,lo+.24,edge);
  float dens=mask*smoothstep(.22,.72,n+.18*mask);
  float lit=0.;
  for(int i=0;i<4;i++){ vec4 L=uL[i]; if(L.w<=0.) continue; vec2 d=(p-vec2(L.x*uAsp,L.y))/L.z; lit+=exp(-dot(d,d))*L.w; }
  float shade=.35+1.1*n;
  vec3 col=vec3(.40,.50,1.)*lit*dens*shade*1.5 + vec3(.85,.88,1.)*lit*lit*dens*dens*.35;
  col+=texture(uB,uv).rgb*dens*uBk;
  col+=vec3(.10,.12,.30)*uAmt*dens*(.12+.75*n*n);
  float rim=mask*(1.-mask)*4.*smoothstep(.3,.7,n);
  col+=vec3(.22,.28,.62)*rim*uAmt*(.10+.9*min(lit,1.));
  float vig=smoothstep(.35,1.15,length((uv-vec2(.5,.42))*vec2(uAsp*.72,1.)));
  float dark=uAmt*(.14+.62*dens+.36*vig+.2*smoothstep(.45,1.,uv.y));
  o=vec4(col, clamp(dark,0.,.86));
}`;
const COMP_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uS, uBl, uAf, uSky; uniform float uCore, uBloom, uAfter, uHasSky, uOut, uWash; uniform vec2 uWashP; uniform float uAsp;
float h12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec4 sk=uHasSky>.5?texture(uSky,vUv):vec4(0.);
  float occl=smoothstep(.45,.85,sk.a)*smoothstep(.55,.92,vUv.y);
  vec3 c=vec3(0.);
  if(uCore>0.) c+=texture(uS,vUv).rgb*uCore*(1.-.7*occl)+texture(uBl,vUv).rgb*uBloom*(1.+.7*occl);
  if(uAfter>0.) c+=texture(uAf,vUv).rgb*vec3(.62,.48,1.)*uAfter;
  c*=uOut;
  c+=sk.rgb;
  if(uWash>0.){ vec2 d=(vUv-uWashP)*vec2(uAsp,1.); c+=vec3(.5,.6,1.)*uWash*(.1+.9*exp(-dot(d,d)*2.6)); }
  c=1.-exp(-c*1.4);
  c=max(c+(h12(gl_FragCoord.xy)-.5)/255.,0.);
  float m=max(c.r,max(c.g,c.b));
  o=vec4(c, m+sk.a*(1.-m));
}`;

function initGL(cv) {
  let gl = null;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  if (!gl) return null;
  let half = !!gl.getExtension('EXT_color_buffer_float');
  const shaders = [];
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('mjolnir shader', gl.getShaderInfoLog(s)); shaders.push(s); return s; }
  function prog(vs, fs, names) {
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('mjolnir link', gl.getProgramInfoLog(p)); return null; }
    const u = {}; names.forEach((n) => { u[n] = gl.getUniformLocation(p, n); }); return { p, u };
  }
  const P = {
    seg: prog(SEG_VS, SEG_FS, ['uRes', 'uPx', 'uGain']),
    down: prog(FS_VS, DOWN_FS, ['uT', 'uH']),
    up: prog(FS_VS, UP_FS, ['uT', 'uAdd', 'uH', 'uTintIn', 'uTint', 'uK']),
    after: prog(FS_VS, AFTER_FS, ['uPrev', 'uCur', 'uDecay', 'uGain']),
    sky: prog(FS_VS, SKY_FS, ['uAmt', 'uTime', 'uAsp', 'uBk', 'uL', 'uB']),
    comp: prog(FS_VS, COMP_FS, ['uS', 'uBl', 'uAf', 'uSky', 'uCore', 'uBloom', 'uAfter', 'uHasSky', 'uOut', 'uWash', 'uWashP', 'uAsp']),
  };
  if (Object.values(P).some((x) => !x)) return null;
  const MAXI = 16384, IB = new Float32Array(MAXI * 8);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, IB.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
  const fsv = gl.createVertexArray(); gl.bindVertexArray(null);
  const T = { w: 0, h: 0, scene: null, down: [], up: [], af: [], sky: null, all: [] };
  function target(w, h, hdr) {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    if (hdr && half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const t = { tex, fb, w, h }; T.all.push(t); return t;
  }
  function freeTargets() { T.all.forEach((t) => { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }); T.all = []; T.down = []; T.up = []; T.af = []; }
  function alloc(cw, ch, levels) {
    freeTargets(); T.w = cw; T.h = ch; T.N = levels;
    T.scene = target(cw, ch, true);
    if (half && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { half = false; freeTargets(); T.scene = target(cw, ch, true); }
    for (let i = 1; i <= levels; i++) T.down[i] = target(Math.max(1, Math.ceil(cw / 2 ** i)), Math.max(1, Math.ceil(ch / 2 ** i)), true);
    for (let i = 1; i < levels; i++) T.up[i] = target(T.down[i].w, T.down[i].h, true);
    T.af = [target(T.down[2].w, T.down[2].h, true), target(T.down[2].w, T.down[2].h, true)]; T.afi = 0;
    T.sky = target(T.down[2].w, T.down[2].h, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function destroy() {
    try {
      freeTargets(); Object.values(P).forEach((x) => gl.deleteProgram(x.p)); shaders.forEach((s) => gl.deleteShader(s));
      gl.deleteBuffer(qb); gl.deleteBuffer(ib); gl.deleteVertexArray(vao); gl.deleteVertexArray(fsv);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {}
  }
  return { gl, P, T, IB, MAXI, vao, ib, fsv, alloc, destroy, get half() { return half; } };
}

/* ---------------- the power ---------------- */
export default {
  name: 'God of Thunder',
  label: 'Summon lightning',
  hint: { hand: 'Raise your fist', pointer: 'Click to call lightning', touch: 'Tap to call lightning' },
  sfx: ['thunder', 'crackle', 'hammer-spin'],
  vfx: [],
  create(host) { return createThunder(host); },
};

function createThunder(host) {
  const RED = !!host.reduced;
  let W = host.W, H = host.H, U = unitOf(W, H);
  const cv = host.layer({ z: 'over', dpr: Math.min(host.dpr, Math.max(1, Math.sqrt(3.4e6 / Math.max(1, W * H)))) });
  let G = initGL(cv);
  const ctx = G ? null : cv.getContext('2d');
  let lost = false;
  const onLost = (e) => { e.preventDefault(); lost = true; };
  cv.addEventListener('webglcontextlost', onLost);

  // pools
  const BIG = [], MED = [], SMALL = [];
  for (let i = 0; i < 4; i++) BIG.push(mkBolt(3600));
  for (let i = 0; i < 26; i++) MED.push(mkBolt(900));
  for (let i = 0; i < 56; i++) SMALL.push(mkBolt(240));
  const POOLS = [BIG, MED, SMALL];

  // sparks (SoA), flares
  const SC = 1400, sx = new Float32Array(SC), sy = new Float32Array(SC), svx = new Float32Array(SC), svy = new Float32Array(SC), sl = new Float32Array(SC), sm = new Float32Array(SC), sk = new Uint8Array(SC), ss = new Float32Array(SC);
  let sPtr = 0, sAlive = 0;
  const FC = 40, fx = new Float32Array(FC), fy = new Float32Array(FC), fr = new Float32Array(FC), fi = new Float32Array(FC), fl = new Float32Array(FC), fm = new Float32Array(FC), fh = new Float32Array(FC);
  let fPtr = 0, fAlive = 0;

  // state
  let time = 0, frameNo = 0, dead = false, closing = false;
  let HERO = host.hero();
  const hand = { ok: false, x: W / 2, y: H / 2, palm: 90, pose: null, vx: 0, vy: 0, lm: new Float32Array(42), hasLm: false, seen: -1e9 };
  const HIST = new Float32Array(48); let hiP = 0; // ring of (t, x, y)
  let pDown = false, dragX = 0, dragY = 0, dragT = -1e9, held = false, holdEndT = -1e9;
  let sky = 0, skyHoldUntil = 0, gatherLv = 0;
  const LT = new Float32Array(16); // sky lights: x, y (uv), radius, intensity
  let sheetT = 1.1, sheet2T = -1, sheetX = 0.5, wash = 0, washX = 0.5, washY = 0.5;
  let charged = false, chargeLv = 0, chargeUntil = 0, summonUntil = 0, fistHold = 0, feedT = 1.5, arcT = 0, idleArcT = 1, cubeUntil = 0, cubeArcT = 0;
  let lastStrike = -1e9, pendTap = null, unveiled = false, unveilUntil = 0, hintSaved = null;
  const flT = [-9, -9, -9];
  const anims = new Set();
  let crk = null, crkV = 0, crkPing = 0, spin = null, spinV = 0;
  let ni = 0, afterE = 0, afterLive = false, cleared = true;
  const PP = new Float32Array(2), FT = new Float32Array(2), PQ = new Float32Array(2);

  function unitOf(w, h) { return clamp(Math.sqrt(w * h) / 1140, 0.6, 1.7); }

  /* ---------- bolts ---------- */
  function spawn(pool, o) {
    let b = null;
    for (const x of pool) { if (!x.live) { b = x; break; } if (!b || x.born < b.born) b = x; }
    const keep = b.src, pts = o.src; o.src = undefined;
    Object.assign(b, BASE, o); b.src = keep; b.live = true; b.born = time; b.seedA = seed32(); b.seedB = seed32();
    if (pts) { for (let i = 0; i < pts.length && i < 20; i++) b.src[i] = pts[i]; b.ns = pts.length >> 1; }
    return b;
  }
  function fistTop() {
    if (hand.hasLm) { let mx = 0, my = 1e9; const K = [5, 9, 13, 17]; for (const k of K) { mx += hand.lm[2 * k]; my = Math.min(my, hand.lm[2 * k + 1]); } FT[0] = mx / 4; FT[1] = my - hand.palm * 0.08; }
    else { FT[0] = hand.x; FT[1] = hand.y - hand.palm * 0.38; }
  }
  function parentPoint(p, ps) {
    const S = p.seg;
    for (let i = 0, o = 0; i < p.n; i++, o += 8) { if (S[o + 7] > 0) break; if (S[o + 6] >= ps) { PP[0] = S[o]; PP[1] = S[o + 1]; return; } }
    PP[0] = lerp(p.src[0], p.src[2], ps); PP[1] = lerp(p.src[1], p.src[3], ps);
  }
  function perimPt(l, t, w, h, P, s) {
    s = ((s % P) + P) % P;
    if (s < w) { PQ[0] = l + s; PQ[1] = t; } else if (s < w + h) { PQ[0] = l + w; PQ[1] = t + s - w; }
    else if (s < 2 * w + h) { PQ[0] = l + w - (s - w - h); PQ[1] = t + h; } else { PQ[0] = l; PQ[1] = t + h - (s - 2 * w - h); }
  }
  function rectPath(b) {
    const g = 3 * U, l = b.rx - g, t = b.ry - g, w = b.rw + 2 * g, h = b.rh + 2 * g, P = 2 * (w + h);
    const s = b.e * P, e = s + b.f * P, base = Math.floor(s / P) * P; let n = 0;
    perimPt(l, t, w, h, P, s); b.src[n++] = PQ[0]; b.src[n++] = PQ[1];
    for (let lap = 0; lap < 2; lap++) for (let c = 0; c < 4; c++) {
      const cs = base + lap * P + (c === 0 ? w : c === 1 ? w + h : c === 2 ? 2 * w + h : P);
      if (cs > s && cs < e && n < 16) { perimPt(l, t, w, h, P, cs); b.src[n++] = PQ[0]; b.src[n++] = PQ[1]; }
    }
    perimPt(l, t, w, h, P, e); b.src[n++] = PQ[0]; b.src[n++] = PQ[1]; b.ns = n >> 1;
  }
  function regen(b) {
    switch (b.ends) {
      case E_HAND: fistTop(); b.src[0] = b.a; b.src[1] = b.b; b.src[2] = FT[0]; b.src[3] = FT[1]; b.ns = 2; break;
      case E_HANDARC: {
        const p = hand.palm;
        if (hand.hasLm && b.c >= 0) { b.src[0] = hand.lm[b.c * 2]; b.src[1] = hand.lm[b.c * 2 + 1]; } else { b.src[0] = hand.x + Math.cos(b.a) * b.b * p; b.src[1] = hand.y + Math.sin(b.a) * b.b * p; }
        if (hand.hasLm && b.d >= 0) { b.src[2] = hand.lm[b.d * 2]; b.src[3] = hand.lm[b.d * 2 + 1]; } else { b.src[2] = hand.x + Math.cos(b.e) * b.f * p; b.src[3] = hand.y + Math.sin(b.e) * b.f * p; }
        b.ns = 2; break;
      }
      case E_HERO: b.src[0] = b.a; b.src[1] = b.b; b.src[2] = HERO.x + b.e * HERO.s; b.src[3] = HERO.y + b.f * HERO.s; b.ns = 2; break;
      case E_HEROARC: { const s = HERO.s; b.src[0] = HERO.x + Math.cos(b.a) * b.b * s; b.src[1] = HERO.y + Math.sin(b.a) * b.b * s; b.src[2] = HERO.x + Math.cos(b.e) * b.f * s; b.src[3] = HERO.y + Math.sin(b.e) * b.f * s; b.ns = 2; break; }
      case E_PARENT: parentPoint(b.parent, b.ps); b.src[0] = PP[0]; b.src[1] = PP[1]; b.src[2] = b.c; b.src[3] = b.d; b.ns = 2; break;
      case E_RECT: rectPath(b); break;
      default: break;
    }
    b.seedB = seed32(); rf.seed(b.seedB); b.fl = RED ? 0.92 : rr(0.55, 1);
    b.n = 0; grow(b, b.src, b.ns, b.w, b.I, 0, 0, b.branch, 1, 1);
  }

  function envStrike(tr) {
    if (tr < 0) return 0;
    if (RED) return 0.3 + 0.7 * Math.exp(-tr / 0.3);
    let e = Math.exp(-tr / 0.07);
    if (tr > 0.11) e = Math.max(e, 0.72 * Math.exp(-(tr - 0.11) / 0.07));
    if (tr > 0.25) e = Math.max(e, 0.56 * Math.exp(-(tr - 0.25) / 0.09));
    return Math.max(e, 0.42 * Math.exp(-tr / 0.42));
  }
  function boltEnv(b, tr, out) { // out[0] trunk, out[1] branches
    const fade = clamp((b.life - tr) / (0.25 * b.life + 1e-3), 0, 1), fl = 0.78 + 0.22 * b.fl;
    let e0 = 0, eb = 0;
    switch (b.kind) {
      case K_STRIKE: e0 = envStrike(tr) * fade * fl; eb = e0 * Math.exp(-Math.max(0, tr) / 0.17); break;
      case K_BRANCH: { const e = Math.max(Math.exp(-tr / 0.06), 0.5 * Math.exp(-tr / 0.28)); e0 = e * fade * fl; eb = e0 * 0.8; break; }
      case K_FEED: e0 = (Math.exp(-tr / 0.06) * 0.85 + 0.3 * Math.exp(-tr / 0.2)) * fade * fl; eb = e0 * Math.exp(-tr / 0.1); break;
      case K_CHANNEL: { const fin = clamp(tr / 0.05, 0, 1); e0 = (0.55 + 0.45 * b.fl) * fin * fade; eb = e0 * 0.7; break; }
      default: { const x = clamp(tr / b.life, 0, 1); e0 = Math.pow(Math.sin(Math.PI * x), 0.5) * (0.55 + 0.45 * b.fl); eb = e0 * 0.8; }
    }
    out[0] = e0; out[1] = eb;
  }
  const ENV = new Float32Array(2);

  function updateBolts(dt) {
    let topI = 0, topX = 0.5;
    for (const pool of POOLS) for (const b of pool) {
      if (!b.live) continue;
      b.t += dt; if (b.t < 0) continue;
      if (!b.started) { b.started = true; b.regenT = 0; }
      const tr = b.t - b.lead;
      if (!b.connected && tr >= 0) { b.connected = true; if (b.n === 0) regen(b); onConnect(b); }
      if (tr < b.life) {
        if (b.coarseRegen > 0) { b.coarseT -= dt; if (b.coarseT <= 0) { b.coarseT = b.coarseRegen * rr(0.7, 1.3); b.seedA = seed32(); b.regenT = 0; } }
        b.regenT -= dt;
        if (b.regenT <= 0) { b.regenT = b.regen * (RED ? 2.6 : 1) * rr(0.8, 1.25); regen(b); }
      }
      if (b.top) {
        let I = 0;
        if (tr < 0) I = 0.28 * (b.t / Math.max(0.01, b.lead));
        else if (tr < b.life) { boltEnv(b, tr, ENV); I = ENV[0]; }
        I *= b.I / 2.2;
        if (I > topI) { topI = I; topX = b.src[0] / W; }
      }
      if (tr > b.life + b.glowLife) b.live = false;
    }
    LT[0] = topX; LT[1] = 1.04; LT[2] = 0.36; LT[3] = topI * 1.5;
  }

  /* ---------- feedback ---------- */
  function flash(color, a, ms, w, x, y) {
    let n = 0, oi = 0; for (let i = 0; i < 3; i++) { if (time - flT[i] < 1.05) n++; if (flT[i] < flT[oi]) oi = i; }
    if (n >= 3) return false;
    flT[oi] = time; host.flash(color, a, ms);
    wash = Math.max(wash, w * (RED ? 0.3 : 1)); washX = x / W; washY = 1 - y / H; return true;
  }
  function thunder(vol, x) { host.sfx('thunder', { vol, rate: rr(0.9, 1.08), pan: clamp((x / W) * 2 - 1, -1, 1) * 0.45 }); }
  function flashEl(el, strong) {
    if (!el || !el.animate || el.closest?.('.em-pill')) return;
    try {
      const a = el.animate([
        { filter: `brightness(${strong ? 2.5 : 2}) saturate(.7) drop-shadow(0 0 ${Math.round(9 * U)}px rgba(150,185,255,.95))` },
        { filter: 'brightness(1) saturate(1) drop-shadow(0 0 0px rgba(150,185,255,0))' },
      ], { duration: RED ? 900 : 680, easing: 'cubic-bezier(.12,.75,.3,1)' });
      anims.add(a); a.onfinish = () => anims.delete(a); a.oncancel = () => anims.delete(a);
    } catch {}
  }
  function emit(x, y, n, spd, dx, dy, spread, kind, life) {
    n = Math.round(n * (RED ? 0.5 : 1) * (host.mobile ? 0.7 : 1));
    const base = Math.atan2(dy, dx);
    for (let i = 0; i < n; i++) {
      const j = sPtr; sPtr = (sPtr + 1) % SC;
      const a = base + (rnd() - 0.5) * 2 * spread, v = spd * (0.25 + 0.75 * Math.pow(rnd(), 0.6));
      sx[j] = x; sy[j] = y; svx[j] = Math.cos(a) * v; svy[j] = Math.sin(a) * v; sm[j] = sl[j] = life * rr(0.45, 1.1); sk[j] = kind; ss[j] = rnd() * 100;
    }
  }
  function flare(x, y, r, I, life, hue) { const j = fPtr; fPtr = (fPtr + 1) % FC; fx[j] = x; fy[j] = y; fr[j] = r; fi[j] = I; fl[j] = fm[j] = life; fh[j] = hue; }
  function hintSet(t) { if (hintSaved === null) hintSaved = document.querySelector('.pow .pow-hint')?.textContent ?? ''; host.hint(t); }
  function hintRestore() { if (hintSaved !== null) { host.hint(null); hintSaved = null; } }
  function unveil(sec) { if (!unveiled) { host.unveil(1, 250); unveiled = true; } unveilUntil = Math.max(unveilUntil, time + sec); }

  /* ---------- the moves ---------- */
  function topOrigin(x) { return clamp(x + rr(-0.22, 0.22) * Math.min(W, 900), W * 0.05, W * 0.95); }

  function summon() {
    if (time < summonUntil || closing) return;
    fistTop();
    const ox = topOrigin(FT[0]), delay = 0.16;
    summonUntil = time + delay + 0.45; skyHoldUntil = Math.max(skyHoldUntil, time + 1.2);
    sheetX = FT[0] / W; sheetT = 0;
    spawn(BIG, { kind: K_STRIKE, ends: E_HAND, a: ox, b: -40, src: [ox, -40, FT[0], FT[1]], t: -delay, lead: 0.1, life: 0.72, glowLife: 1.0, w: 2.8 * U, I: 2.3, gk: 3.4, jag: 0.15, minLen: 7 * U, branch: 1.5, maxDepth: 2, coarse: 4, regen: 0.05, conn: C_SUMMON, top: true });
    chargeLv = Math.max(chargeLv, 0.25);
  }
  function impact(x, y, big) {
    emit(x, y, big ? 46 : 26, (big ? 900 : 650) * U, 0, -1, 1.9, 0, 0.6);
    emit(x, y, big ? 16 : 8, 170 * U, 0, -1, Math.PI, 1, 2.4);
    flare(x, y, (big ? 120 : 80) * U, big ? 1.5 : 1.1, 0.5, 0.1);
    flare(x, y, (big ? 46 : 32) * U, 2.2, 0.18, 0);
  }
  function tapStrike(x, y) {
    if (time - lastStrike < 0.34) { pendTap = [x, y]; return; }
    lastStrike = time;
    const ox = topOrigin(x);
    skyHoldUntil = Math.max(skyHoldUntil, time + 1.3);
    const b = spawn(BIG, { kind: K_STRIKE, src: [ox, -40, x, y], t: -0.04, lead: 0.1, life: 0.62, glowLife: 0.9, w: 2.6 * U, I: 2.1, gk: 3.4, jag: 0.15, minLen: 7 * U, branch: 1.4, maxDepth: 2, coarse: 4, regen: 0.05, conn: C_TAP, top: true });
    b.rx = x; b.ry = y;
  }
  function cubeStrike() {
    if (time - lastStrike < 0.5) return;
    lastStrike = time;
    const h = HERO, ex = rr(-0.04, 0.04), ey = -0.2, ox = topOrigin(h.x + ex * h.s);
    skyHoldUntil = Math.max(skyHoldUntil, time + 3.3);
    sheetX = ox / W; sheetT = 0;
    spawn(BIG, { kind: K_STRIKE, ends: E_HERO, a: ox, b: -40, e: ex, f: ey, src: [ox, -40, h.x + ex * h.s, h.y + ey * h.s], t: -0.14, lead: 0.11, life: 0.72, glowLife: 1.0, w: 3 * U, I: 2.4, gk: 3.4, jag: 0.15, minLen: 7 * U, branch: 1.4, maxDepth: 2, coarse: 4, regen: 0.05, conn: C_CUBE, top: true });
  }
  function rayExit(ox, oy, dx, dy) {
    let t = 1e9;
    if (dx > 1e-4) t = Math.min(t, (W - ox) / dx); else if (dx < -1e-4) t = Math.min(t, -ox / dx);
    if (dy > 1e-4) t = Math.min(t, (H - oy) / dy); else if (dy < -1e-4) t = Math.min(t, -oy / dy);
    return Math.max(60 * U, t);
  }
  function visibleRect(el) {
    if (!el || el.closest?.('.em-pill')) return null;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 6 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return null;
    return r;
  }
  function strike(ox, oy, dx, dy) {
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    lastStrike = time;
    const reach = rayExit(ox, oy, dx, dy) + 70 * U, ex = ox + dx * reach, ey = oy + dy * reach, lead = 0.075;
    const main = spawn(BIG, { kind: K_STRIKE, src: [ox, oy, ex, ey], lead, life: 0.95, glowLife: 1.3, w: 3.8 * U, I: 2.7, gk: 3.6, jag: 0.12, minLen: 7 * U, branch: 1.1, maxDepth: 2, coarse: 4, regen: 0.045, conn: C_THROW });
    main.rx = (ox + ex) / 2; main.ry = (oy + ey) / 2;
    unveil(2.4); skyHoldUntil = Math.max(skyHoldUntil, time + 1.9);
    emit(ox, oy, 22, 650 * U, dx, dy, 0.9, 0, 0.5);
    flare(ox, oy, 90 * U, 1.6, 0.35, 0);
    // branches that seek the page's text blocks: forward of the hand, nearest to the bolt's line first
    const cand = [];
    let blocks = []; try { blocks = host.textBlocks() || []; } catch {}
    for (const el of blocks) {
      const r = visibleRect(el); if (!r) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, vx = cx - ox, vy = cy - oy, dist = Math.hypot(vx, vy) || 1;
      const along = vx * dx + vy * dy, perp = Math.abs(-vx * dy + vy * dx);
      if (along / dist < 0.12 && dist > 170 * U) continue;
      cand.push({ el, r, along, perp, score: perp + Math.max(0, -along) * 2 });
    }
    cand.sort((a, b) => a.score - b.score);
    const maxB = host.mobile ? 3 : 5, pick = [];
    for (const c of cand) {
      if (pick.length >= maxB) break;
      const r = c.r; let clash = false;
      for (const q of pick) { const o = q.r, ix = Math.min(r.right, o.right) - Math.max(r.left, o.left), iy = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top); if (ix > -14 * U && iy > -14 * U) { clash = true; break; } }
      if (!clash) pick.push(c);
    }
    pick.forEach((c, i) => {
      const ps = clamp((c.along - c.perp * 0.35) / reach, 0.03, 0.95);
      const sxp = ox + dx * reach * ps, syp = oy + dy * reach * ps;
      const r = c.r;
      let hx = clamp(sxp, r.left, r.right), hy = clamp(syp, r.top, r.bottom);
      if (hx === sxp && hy === syp) { hx = r.left + r.width / 2; hy = r.top + r.height / 2; }
      if (hy === r.top || hy === r.bottom) hx = clamp(hx + rr(-0.3, 0.3) * r.width, r.left + 4, r.right - 4);
      else hy = clamp(hy + rr(-0.3, 0.3) * r.height, r.top + 2, r.bottom - 2);
      const len = Math.hypot(hx - sxp, hy - syp), bl = clamp(len / (5200 * U), 0.03, 0.09);
      const b = spawn(MED, { kind: K_BRANCH, ends: E_PARENT, parent: main, ps, c: hx, d: hy, t: -(ps * lead + rr(0, 0.05) + i * 0.012), lead: bl, life: 0.55, glowLife: 0.6, w: 2.1 * U, I: 1.7, gk: 3.4, jag: 0.16, minLen: 6 * U, branch: 0.7, maxDepth: 1, coarse: 3, regen: 0.05, conn: C_HITEL, el: c.el });
      b.rx = r.left; b.ry = r.top; b.rw = r.width; b.rh = r.height;
    });
    // stations: a branch to the one nearest the bolt, then chain lightning hopping along the rail
    let st = []; try { st = host.stations() || []; } catch {}
    if (st.length) {
      let best = -1, bd = 1e9, bps = 0;
      st.forEach((s, i) => {
        const vx = s.x - ox, vy = s.y - oy, along = clamp(vx * dx + vy * dy, 0, reach), px = ox + dx * along, py = oy + dy * along, d = Math.hypot(s.x - px, s.y - py);
        if (s.y > H || s.y < 0 || s.x < 0 || s.x > W) return;
        if (d < bd) { bd = d; best = i; bps = along / reach; }
      });
      if (best >= 0 && bd < Math.max(H * 0.5, 260 * U)) {
        const s0 = st[best], ps = clamp(bps - 0.04, 0.03, 0.95), sxp = ox + dx * reach * ps, syp = oy + dy * reach * ps;
        const ang = Math.atan2(sxp - s0.x, -(syp - s0.y)); // rim point facing the bolt
        const hx = s0.x + Math.sin(ang) * s0.r, hy = s0.y - Math.cos(ang) * s0.r;
        const len = Math.hypot(hx - sxp, hy - syp), bl = clamp(len / (5200 * U), 0.03, 0.1), t0 = ps * lead + 0.03;
        spawn(MED, { kind: K_BRANCH, ends: E_PARENT, parent: main, ps, c: hx, d: hy, t: -t0, lead: bl, life: 0.6, glowLife: 0.6, w: 2.2 * U, I: 1.8, gk: 3.4, jag: 0.16, minLen: 6 * U, branch: 0.7, maxDepth: 1, coarse: 3, regen: 0.05, conn: C_HITST, el: s0.el, rx: s0.x, ry: s0.y, rw: s0.r });
        const hops = host.mobile ? 3 : 4;
        for (const dir of [-1, 1]) {
          let prev = s0, delay = t0 + bl + 0.04;
          for (let k = 1; k <= hops; k++) {
            const s = st[best + dir * k]; if (!s || s.x < -20 || s.x > W + 20) break;
            const a0 = Math.sign(s.x - prev.x) || 1;
            spawn(SMALL, { kind: K_BRANCH, src: [prev.x + a0 * prev.r, prev.y, s.x - a0 * s.r, s.y], t: -delay, lead: 0.03, life: 0.42, glowLife: 0.45, w: 1.7 * U, I: 1.45, gk: 3.3, jag: 0.2, minLen: 5 * U, branch: 0.5, maxDepth: 1, coarse: 2, regen: 0.045, conn: C_HITST, el: s.el, rx: s.x, ry: s.y, rw: s.r });
            prev = s; delay += 0.055 + rr(0, 0.03);
          }
        }
      }
    }
  }

  function onConnect(b) {
    const n = b.ns, x = b.src[2 * n - 2], y = b.src[2 * n - 1];
    switch (b.conn) {
      case C_SUMMON:
        flash('#d4e2ff', 0.26, 300, 0.7, x, y); host.shake(10 * U, 520); thunder(0.9, x); impact(x, y, true);
        charged = true; chargeUntil = time + 12; chargeLv = Math.max(chargeLv, 0.6); feedT = rr(1.3, 2.4);
        hintSet('Now throw it: hurl the lightning');
        break;
      case C_TAP: {
        flash('#d4e2ff', 0.22, 260, 0.5, x, y); host.shake(6 * U, 380); thunder(0.75, x); impact(x, y, false);
        const h = HERO; if (Math.hypot(x - h.x, y - h.y) < h.s * 0.34) { host.heroPulse(); cubeUntil = Math.max(cubeUntil, time + 0.9); }
        break;
      }
      case C_CUBE:
        flash('#d4e2ff', 0.28, 320, 0.75, x, y); host.shake(9 * U, 560); thunder(0.95, x); impact(x, y, true); host.heroPulse();
        cubeUntil = time + 2;
        spawn(MED, { kind: K_CHANNEL, ends: E_HERO, a: b.a, b: b.b, e: b.e, f: b.f, src: [b.a, b.b, x, y], life: 2.0, glowLife: 0.8, w: 2.1 * U, I: 1.35, gk: 3.4, jag: 0.15, minLen: 7 * U, branch: 0.9, maxDepth: 2, coarse: 4, regen: 0.045, coarseRegen: 0.4, top: true });
        break;
      case C_THROW: {
        const mx = b.rx, my = b.ry;
        flash('#dfe8ff', 0.36, 360, 0.9, mx, my); host.shake(18 * U, 720); thunder(1, mx);
        // embers drifting off the channel
        const S = b.seg; for (let i = 0, o = 0; i < b.n; i += 6, o += 48) { if (S[o + 7] > 0) break; emit(S[o], S[o + 1], 1, 60 * U, 0, -1, Math.PI, 1, 2.6); }
        break;
      }
      case C_HITEL: {
        flashEl(b.el, true); emit(x, y, 9, 480 * U, 0, -1, 1.6, 0, 0.45); emit(x, y, 4, 90 * U, 0, -1, Math.PI, 1, 2); flare(x, y, 46 * U, 1.3, 0.3, 0.2);
        const P = 2 * (b.rw + b.rh), s0 = (() => { // perimeter position of the hit point
          const l = b.rx, t = b.ry, w = b.rw, h = b.rh;
          if (Math.abs(y - t) < 3) return (x - l) / P; if (Math.abs(x - (l + w)) < 3) return (w + y - t) / P;
          if (Math.abs(y - (t + h)) < 3) return (w + h + (l + w - x)) / P; return (2 * w + h + (t + h - y)) / P;
        })();
        const nCrawl = b.rh >= 30 * U && b.rw >= 60 * U ? 1 + (rnd() < 0.35 ? 1 : 0) : 0;
        for (let k = 0; k < nCrawl; k++) {
          const f = rr(0.18, 0.4);
          spawn(SMALL, { kind: K_CRAWL, ends: E_RECT, rx: b.rx, ry: b.ry, rw: b.rw, rh: b.rh, e: k ? s0 : s0 - f, f, life: rr(0.45, 0.75), glowLife: 0.25, w: 1.25 * U, I: 1.15, gk: 3.2, jag: 0.1, jcap: 6 * U, minLen: 5 * U, branch: 0.6, maxDepth: 1, coarse: 1, regen: 0.05, hue: 0.25 });
        }
        break;
      }
      case C_HITST:
        flashEl(b.el, true); emit(b.rx, b.ry, 7, 400 * U, 0, -1, 1.5, 0, 0.45); flare(b.rx, b.ry, Math.max(b.rw * 2.6, 34 * U), 1.4, 0.35, 0.15);
        break;
      case C_FEED:
        emit(x, y, 12, 420 * U, 0, -1, Math.PI, 0, 0.6); flare(x, y, 60 * U, 0.9, 0.25, 0.1);
        break;
      default: break;
    }
  }

  function handThrow(ev) {
    // the stroke started ~0.12 s ago: fire from there so the bolt passes through the hand
    let ox = hand.x, oy = hand.y;
    for (let i = 0; i < 16; i++) { const j = ((hiP - 1 - i + 16) % 16) * 3; if (time - HIST[j] >= 0.12 && HIST[j] > 0) { ox = HIST[j + 1]; oy = HIST[j + 2]; break; } }
    let dx = ev.vx || 0, dy = ev.vy || 0; if (Math.hypot(dx, dy) < 1) { dx = hand.x - ox; dy = hand.y - oy; } if (Math.hypot(dx, dy) < 1) { dx = 1; dy = -0.2; }
    strike(ox, oy, dx, dy);
    charged = false; chargeUntil = 0; summonUntil = 0; hintRestore();
  }
  function discharge() { charged = false; hintRestore(); if (hand.ok || time - hand.seen < 2) emit(hand.x, hand.y, 10, 120 * U, 0, -1, Math.PI, 1, 2); }

  /* ---------- per-frame logic ---------- */
  function readInput(inp) {
    if (inp && inp.src === 'hand') {
      hand.ok = true; hand.x = inp.x; hand.y = inp.y; hand.palm = inp.palm || 90; hand.pose = inp.pose; hand.vx = inp.vx || 0; hand.vy = inp.vy || 0; hand.seen = time;
      const lm = inp.lm;
      if (lm && lm.length >= 21) { for (let i = 0; i < 21; i++) { hand.lm[2 * i] = lm[i].x; hand.lm[2 * i + 1] = lm[i].y; } hand.hasLm = true; } else hand.hasLm = false;
      const j = hiP * 3; HIST[j] = time; HIST[j + 1] = inp.x; HIST[j + 2] = inp.y; hiP = (hiP + 1) % 16;
    } else hand.ok = false;
    if (inp && inp.src === 'pointer') { if (inp.down && !pDown) { dragX = inp.x; dragY = inp.y; dragT = time; } pDown = !!inp.down; } else pDown = false;
  }
  const KN = [2, 3, 5, 6, 9, 10, 13, 14, 17, 18, 0];
  function spawnHandArc(I, life, leap) {
    const o = { kind: K_ARC, ends: E_HANDARC, life, glowLife: 0, w: (leap ? 1.6 : 1.3) * U, I, gk: 3.6, jag: 0.22, minLen: 4 * U, branch: leap ? 0.8 : 0.35, maxDepth: 1, coarse: 1, regen: 0.033, taper: true, hue: 0.15 };
    if (hand.hasLm) {
      o.c = KN[(rnd() * KN.length) | 0];
      if (rnd() < 0.55) { let d = o.c; for (let k = 0; k < 6 && d === o.c; k++) d = KN[(rnd() * KN.length) | 0]; o.d = d; }
      else { const sx0 = hand.lm[o.c * 2] - hand.x, sy0 = hand.lm[o.c * 2 + 1] - hand.y; o.d = -1; o.e = Math.atan2(sy0, sx0) + rr(-0.7, 0.7); o.f = leap ? rr(1.4, 2.2) : rr(0.75, 1.35); }
    } else { o.a = rr(0, Math.PI * 2); o.b = rr(0.25, 0.45); o.e = o.a + rr(0.5, 1.5) * (rnd() < 0.5 ? -1 : 1); o.f = leap ? rr(1.3, 2) : rr(0.55, 1.25); }
    spawn(SMALL, o);
  }
  function spawnHeroArc() {
    const a = rr(0, Math.PI * 2);
    spawn(SMALL, { kind: K_ARC, ends: E_HEROARC, a, b: rr(0.1, 0.28), e: a + rr(0.5, 1.4) * (rnd() < 0.5 ? -1 : 1), f: rr(0.22, 0.44), life: rr(0.08, 0.18), w: 1.4 * U, I: 1.25, gk: 3.5, jag: 0.2, minLen: 5 * U, branch: 0.5, maxDepth: 1, coarse: 1, regen: 0.035, taper: true, hue: 0.1 });
  }

  function logic(dt) {
    // fist raised in the upper half for 0.4 s summons; the storm gathers as it rises
    const isFist = hand.ok && hand.pose === 'fist';
    if (isFist && !charged && time >= summonUntil) { if (hand.y < H * 0.5) fistHold = Math.min(0.45, fistHold + dt); else fistHold = Math.max(0, fistHold - dt); }
    else fistHold = Math.max(0, fistHold - dt * 3);
    if (isFist && fistHold >= 0.4 && !charged && time >= summonUntil) { fistHold = 0; summon(); }
    gatherLv += ((fistHold > 0 && !charged ? clamp(fistHold / 0.4, 0, 1) : 0) - gatherLv) * (1 - Math.exp(-dt * 8));
    if (charged && (time > chargeUntil || time - hand.seen > 1.6)) discharge();
    if (pendTap && time - lastStrike >= 0.34) { const p = pendTap; pendTap = null; tapStrike(p[0], p[1]); }
    // electricity on the hand: idle glints invite the move; a charged fist crackles constantly
    const chargeWant = charged ? 1 : time < summonUntil ? 0.35 : 0;
    chargeLv += (chargeWant - chargeLv) * (1 - Math.exp(-dt * (chargeWant > chargeLv ? 6 : 3)));
    if (hand.ok) {
      if (chargeLv > 0.08) {
        arcT -= dt;
        if (arcT <= 0) { spawnHandArc(rr(0.9, 1.5) * (0.45 + 0.55 * chargeLv), rr(0.06, 0.16), chargeLv > 0.6 && rnd() < 0.3); arcT = rr(0.012, 0.04) / Math.max(0.3, chargeLv) * (RED ? 2.5 : 1); }
        if (rnd() < dt * 14 * chargeLv) emit(hand.x + rr(-0.4, 0.4) * hand.palm, hand.y + rr(-0.5, 0.1) * hand.palm, 1, 300 * U, rr(-1, 1), -0.8, 1.1, 0, 0.45);
        if (charged && rnd() < dt * 3) emit(hand.x, hand.y, 1, 70 * U, 0, -1, 1.5, 1, 2);
      } else {
        idleArcT -= dt;
        if (idleArcT <= 0) {
          spawnHandArc(hand.pose === 'fist' ? 0.85 : 0.6, rr(0.06, 0.1));
          idleArcT = hand.pose === 'fist' ? rr(0.1, 0.28) * (1.3 - gatherLv) : rr(0.9, 1.9);
        }
      }
    }
    if (charged && chargeLv > 0.8 && hand.ok) {
      feedT -= dt;
      if (feedT <= 0) {
        feedT = rr(1.5, 3.2); fistTop(); const ox = topOrigin(FT[0]);
        spawn(MED, { kind: K_FEED, ends: E_HAND, a: ox, b: -40, src: [ox, -40, FT[0], FT[1]], lead: 0.06, life: 0.26, glowLife: 0.35, w: 1.6 * U, I: 1.3, gk: 3.3, jag: 0.16, minLen: 7 * U, branch: 0.9, maxDepth: 1, coarse: 3, regen: 0.045, conn: C_FEED, top: true });
      }
    }
    // the Tesseract crackles after the button strike (and after a tap on it)
    if (time < cubeUntil) { cubeArcT -= dt; if (cubeArcT <= 0) { spawnHeroArc(); cubeArcT = rr(0.03, 0.08) * (RED ? 2.5 : 1); } }
  }

  function updateAmbient(dt) {
    const want = closing ? 0 : Math.max(0.16, charged || time < skyHoldUntil || time < summonUntil ? 1 : 0, gatherLv * 0.75, time < cubeUntil ? 1 : 0);
    sky += (want - sky) * (1 - Math.exp(-dt * (want > sky ? 5.5 : closing ? 5 : 1.0)));
    if (closing && sky < 0.004) sky = 0;
    // sheet lightning inside the clouds: rare in idle (the affordance), frequent while charged, rapid while gathering
    if (!closing) {
      sheetT -= dt;
      if (sheetT <= 0) {
        const busy = gatherLv > 0.2 || time < summonUntil;
        const x = busy ? sheetX + rr(-0.08, 0.08) : rr(0.08, 0.92);
        const I = busy ? rr(0.3, 0.55) : charged || time < cubeUntil ? rr(0.25, 0.6) : rr(0.18, 0.32);
        const k = LT[7] < LT[11] ? 1 : 2; LT[k * 4] = x; LT[k * 4 + 1] = rr(0.9, 1.0); LT[k * 4 + 2] = rr(0.18, 0.32); LT[k * 4 + 3] = I * (RED ? 0.5 : 1);
        if (!busy && rnd() < 0.6) sheet2T = rr(0.07, 0.14);
        sheetT = busy ? rr(0.06, 0.13) : charged || time < cubeUntil ? rr(0.35, 1.0) : rr(6, 11);
        if (busy) sheetX = clamp(sheetX, 0.05, 0.95);
      }
      if (sheet2T > 0) { sheet2T -= dt; if (sheet2T <= 0) { const k = LT[7] > LT[11] ? 1 : 2; LT[k * 4] = LT[(3 - k) * 4] + rr(-0.05, 0.05); LT[k * 4 + 1] = 0.95; LT[k * 4 + 2] = 0.22; LT[k * 4 + 3] = rr(0.2, 0.35); } }
    }
    const d1 = Math.exp(-dt / 0.09); LT[7] *= d1; LT[11] *= d1;
    // a gathering glow over the fist
    LT[12] = hand.x / W; LT[13] = 0.98; LT[14] = 0.3; LT[15] = gatherLv * (0.12 + 0.1 * rnd()) * (RED ? 0.5 : 1);
    wash *= Math.exp(-dt / 0.16); if (wash < 0.002) wash = 0;
    if (unveiled && time > unveilUntil) { host.unveil(0, 700); unveiled = false; }
    // sound beds
    const cvol = closing ? 0 : Math.max(chargeLv * 0.55, time < cubeUntil ? 0.6 : 0, gatherLv * 0.3);
    if (cvol > 0.02 && !crk) { crk = host.sfx('crackle', { loop: true, vol: cvol }); crkV = cvol; crkPing = 0; }
    if (crk) {
      crkPing -= dt;
      if (Math.abs(cvol - crkV) > 0.03 || crkPing <= 0) { crk.vol(cvol); crkV = cvol; crkPing = 0.3; }
      if (cvol <= 0.02) { crk.stop(350); crk = null; crkV = 0; }
    }
    const spd = Math.hypot(hand.vx, hand.vy), svol = !closing && charged && hand.ok ? clamp((spd - 250) / 2200, 0, 1) * 0.5 : 0;
    if (svol > 0.03 && !spin) { spin = host.sfx('hammer-spin', { loop: true, vol: svol }); spinV = svol; }
    if (spin) {
      if (Math.abs(svol - spinV) > 0.04) { spin.vol(svol); spin.rate(0.85 + clamp(spd / 4000, 0, 0.45)); spinV = svol; }
      if (!charged || closing) { spin.stop(300); spin = null; spinV = 0; }
    }
  }

  function updateSparks(dt) {
    const g = 1500 * U, dragK = Math.exp(-1.7 * dt), dragE = Math.exp(-0.9 * dt);
    sAlive = 0;
    for (let j = 0; j < SC; j++) {
      if (sl[j] <= 0) continue;
      sl[j] -= dt; if (sl[j] <= 0) continue; sAlive++;
      if (sk[j] === 0) {
        svy[j] += g * dt; svx[j] *= dragK; svy[j] *= dragK;
        if (sy[j] > H && svy[j] > 0) { svy[j] *= -0.35; svx[j] *= 0.6; }
      } else {
        svx[j] = svx[j] * dragE + Math.sin(time * 1.7 + ss[j]) * 26 * U * dt;
        svy[j] = svy[j] * dragE + (-28 * U - svy[j] * 0.2) * dt;
      }
      sx[j] += svx[j] * dt; sy[j] += svy[j] * dt;
    }
    fAlive = 0;
    for (let j = 0; j < FC; j++) { if (fl[j] > 0) { fl[j] -= dt; if (fl[j] > 0) fAlive++; } }
  }

  /* ---------- instances ---------- */
  const IB = G ? G.IB : new Float32Array(16384 * 8), MAXI = G ? G.MAXI : 16384;
  function put(x0, y0, x1, y1, w, I, gr, hue) {
    if (ni >= MAXI) return; const o = ni * 8;
    IB[o] = x0; IB[o + 1] = y0; IB[o + 2] = x1; IB[o + 3] = y1; IB[o + 4] = w; IB[o + 5] = I; IB[o + 6] = gr; IB[o + 7] = hue; ni++;
  }
  function drawBolt(b) {
    if (b.t < 0 || b.n === 0) return;
    const tr = b.t - b.lead, S = b.seg;
    if (tr < 0) { // stepped leader: a dim, branchy feeler with a bright head
      const prog = Math.pow(b.t / Math.max(0.01, b.lead), 1.25);
      for (let i = 0, o = 0; i < b.n; i++, o += 8) {
        const arr = S[o + 6]; if (arr > prog) continue;
        const head = prog - arr < 0.06 ? 2.4 : 1, w = S[o + 4] * 0.75;
        put(S[o], S[o + 1], S[o + 2], S[o + 3], w, S[o + 5] * 0.3 * head, w * b.gk, b.hue + S[o + 7] * 0.35);
      }
      return;
    }
    if (tr < b.life) {
      boltEnv(b, tr, ENV); const e0 = ENV[0], eb = ENV[1];
      for (let i = 0, o = 0; i < b.n; i++, o += 8) {
        const dep = S[o + 7], I = S[o + 5] * (dep < 0.5 ? e0 : eb * (dep > 1.5 ? 0.8 : 1));
        if (I < 0.004) continue;
        put(S[o], S[o + 1], S[o + 2], S[o + 3], S[o + 4], I, S[o + 4] * b.gk, b.hue + dep * 0.35);
      }
    } else if (b.glowLife > 0) { // afterglow: the ionised channel lingers, violet, glow only
      const x = (tr - b.life) / b.glowLife, I = 0.2 * (1 - x) * (1 - x) * (b.I / 2.2);
      if (I < 0.004) return;
      for (let i = 0, o = 0; i < b.n; i++, o += 8) { if (S[o + 7] > 0.5) continue; put(S[o], S[o + 1], S[o + 2], S[o + 3], 0, I, b.w * 4.2, 1.3); }
    }
  }
  function buildInstances() {
    ni = 0;
    for (const pool of POOLS) for (const b of pool) if (b.live) drawBolt(b);
    // the charge around the hand / the cube: a soft orb under the arcs
    if (chargeLv > 0.03 && (hand.ok || time - hand.seen < 1)) {
      const f = 0.85 + 0.3 * rnd() * (RED ? 0.3 : 1);
      put(hand.x, hand.y - hand.palm * 0.1, hand.x, hand.y - hand.palm * 0.1, 0, 0.3 * chargeLv * f, hand.palm * 1.25, 0.7);
      put(hand.x, hand.y - hand.palm * 0.1, hand.x, hand.y - hand.palm * 0.1, 0, 0.55 * chargeLv * f, hand.palm * 0.5, 0.2);
    }
    if (time < cubeUntil) { const k = clamp((cubeUntil - time) / 0.4, 0, 1); put(HERO.x, HERO.y, HERO.x, HERO.y, 0, 0.16 * k * (0.85 + 0.3 * rnd()), HERO.s * 0.36, 0.6); }
    for (let j = 0; j < FC; j++) {
      if (fl[j] <= 0) continue; const f = fl[j] / fm[j];
      put(fx[j], fy[j], fx[j], fy[j], 0, fi[j] * f * f, fr[j] * (1 + 0.35 * (1 - f)), fh[j]);
    }
    for (let j = 0; j < SC; j++) {
      if (sl[j] <= 0) continue; const f = sl[j] / sm[j];
      if (sk[j] === 0) {
        let tx = svx[j] * 0.016, ty = svy[j] * 0.016; const L = Math.hypot(tx, ty), cap = 26 * U; if (L > cap) { tx *= cap / L; ty *= cap / L; }
        const sz = 0.6 + (ss[j] % 1) * 0.8, I = 1.6 * Math.pow(f, 1.6);
        put(sx[j], sy[j], sx[j] - tx, sy[j] - ty, 0.75 * U * sz, I * 0.55, 2.2 * U * sz, 0.35 + (1 - f) * 0.7);
        put(sx[j], sy[j], sx[j], sy[j], 1.7 * U * sz, I, 3 * U * sz, (1 - f) * 0.6);
      } else {
        const fk = 0.55 + 0.45 * Math.sin(time * 19 + ss[j] * 7);
        put(sx[j], sy[j], sx[j] - svx[j] * 0.05, sy[j] - svy[j] * 0.05, 1.5 * U, 0.5 * Math.min(1, f * 2) * f * fk, 5.5 * U, 0.85);
      }
    }
  }

  /* ---------- render ---------- */
  const UP_K = [0, 0.55, 0.6, 0.72, 0.82, 0.92, 1];
  const UP_TINT = [null, [0.82, 0.9, 1], [0.64, 0.74, 1], [0.56, 0.58, 1], [0.56, 0.47, 1], [0.56, 0.42, 1], [0.52, 0.38, 1]];
  function render() {
    if (!G) return render2D();
    const { gl, P, T } = G;
    if (gl.isContextLost()) return;
    const cw = cv.width, ch = cv.height, N = host.mobile ? 5 : 6;
    if (cw !== T.w || ch !== T.h || T.N !== N) G.alloc(cw, ch, N);
    const hasScene = ni > 0, hasSky = sky > 0.003, lightsOn = LT[3] + LT[7] + LT[11] + LT[15] > 0.01;
    const afterOn = hasScene || afterE > 0.02;
    if (!hasScene && !afterOn && !hasSky && wash <= 0) {
      if (!cleared) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cleared = true; }
      return;
    }
    // only the idle sky: 30 fps is plenty for slow clouds
    if (!hasScene && !afterOn && wash <= 0 && !lightsOn && !cleared && (frameNo & 1)) return;
    cleared = false;
    gl.disable(gl.DEPTH_TEST);
    if (hasScene) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.fb); gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(P.seg.p); gl.uniform2f(P.seg.u.uRes, W, H); gl.uniform1f(P.seg.u.uPx, W / cw); gl.uniform1f(P.seg.u.uGain, G.half ? 1 : 0.25);
      gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ARRAY_BUFFER, G.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, IB, 0, ni * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ni);
      gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
      gl.bindVertexArray(G.fsv);
      let src = T.scene;
      gl.useProgram(P.down.p); gl.uniform1i(P.down.u.uT, 0); gl.activeTexture(gl.TEXTURE0);
      for (let i = 1; i <= N; i++) {
        const d = T.down[i]; gl.bindFramebuffer(gl.FRAMEBUFFER, d.fb); gl.viewport(0, 0, d.w, d.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform2f(P.down.u.uH, 0.5 / src.w, 0.5 / src.h); gl.drawArrays(gl.TRIANGLES, 0, 3); src = d;
      }
      gl.useProgram(P.up.p); gl.uniform1i(P.up.u.uT, 0); gl.uniform1i(P.up.u.uAdd, 1);
      for (let i = N - 1; i >= 1; i--) {
        const s = i === N - 1 ? T.down[N] : T.up[i + 1], d = T.up[i], tn = UP_TINT[N];
        gl.bindFramebuffer(gl.FRAMEBUFFER, d.fb); gl.viewport(0, 0, d.w, d.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.down[i].tex);
        gl.uniform2f(P.up.u.uH, 0.5 / s.w, 0.5 / s.h);
        if (i === N - 1) gl.uniform3f(P.up.u.uTintIn, tn[0] * UP_K[N], tn[1] * UP_K[N], tn[2] * UP_K[N]); else gl.uniform3f(P.up.u.uTintIn, 1, 1, 1);
        gl.uniform3f(P.up.u.uTint, UP_TINT[i][0], UP_TINT[i][1], UP_TINT[i][2]); gl.uniform1f(P.up.u.uK, UP_K[i]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindVertexArray(G.fsv);
    // afterimage: a persistence buffer fed by the quarter-res scene
    if (afterOn) {
      const a0 = T.af[T.afi], a1 = T.af[1 - T.afi];
      const dtf = Math.min(0.05, lastDt || 1 / 60), dk = Math.exp(-dtf / 0.24);
      gl.useProgram(P.after.p); gl.bindFramebuffer(gl.FRAMEBUFFER, a1.fb); gl.viewport(0, 0, a1.w, a1.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a0.tex); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.down[2].tex);
      gl.uniform1i(P.after.u.uPrev, 0); gl.uniform1i(P.after.u.uCur, 1); gl.uniform1f(P.after.u.uDecay, dk); gl.uniform1f(P.after.u.uGain, hasScene ? (1 - dk) * 0.9 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); T.afi = 1 - T.afi;
      afterE = afterE * dk + (hasScene ? (1 - dk) : 0);
      afterLive = true;
    } else if (afterLive) {
      afterLive = false; afterE = 0;
      T.af.forEach((a) => { gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); });
    }
    if (hasSky) {
      gl.useProgram(P.sky.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.sky.fb); gl.viewport(0, 0, T.sky.w, T.sky.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.down[Math.min(4, N)].tex);
      gl.uniform1i(P.sky.u.uB, 0); gl.uniform1f(P.sky.u.uAmt, sky); gl.uniform1f(P.sky.u.uTime, time); gl.uniform1f(P.sky.u.uAsp, W / H);
      gl.uniform1f(P.sky.u.uBk, hasScene ? (G.half ? 2.2 : 0.55) : 0); gl.uniform4fv(P.sky.u.uL, LT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch);
    gl.useProgram(P.comp.p);
    const tex = [T.scene, T.up[1], T.af[T.afi], T.sky];
    tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); });
    gl.uniform1i(P.comp.u.uS, 0); gl.uniform1i(P.comp.u.uBl, 1); gl.uniform1i(P.comp.u.uAf, 2); gl.uniform1i(P.comp.u.uSky, 3);
    gl.uniform1f(P.comp.u.uCore, hasScene ? 1 : 0); gl.uniform1f(P.comp.u.uBloom, hasScene ? 0.42 : 0); gl.uniform1f(P.comp.u.uAfter, afterLive ? 0.6 : 0);
    gl.uniform1f(P.comp.u.uHasSky, hasSky ? 1 : 0); gl.uniform1f(P.comp.u.uOut, G.half ? 1 : 4); gl.uniform1f(P.comp.u.uWash, wash);
    gl.uniform2f(P.comp.u.uWashP, washX, washY); gl.uniform1f(P.comp.u.uAsp, W / H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
  let lastDt = 1 / 60;

  // Canvas 2D fallback (no WebGL2): darkened sky, three stroke passes per segment, additive.
  function render2D() {
    if (!ctx) return;
    const d = cv.width / W; ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, W, H);
    if (sky > 0.003) {
      const gr = ctx.createLinearGradient(0, 0, 0, H * 0.65); gr.addColorStop(0, `rgba(5,7,18,${0.8 * sky})`); gr.addColorStop(1, 'rgba(5,7,18,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H * 0.65);
    }
    if (wash > 0.01) { ctx.fillStyle = `rgba(140,165,255,${Math.min(0.35, wash * 0.3)})`; ctx.fillRect(0, 0, W, H); }
    if (!ni) return;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    const n = Math.min(ni, 2500);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const o = i * 8, w = IB[o + 4], I = IB[o + 5], g = IB[o + 6];
        if (pass < 2 && g <= 0) continue; if (pass === 2 && w <= 0) continue;
        const a = clamp(I * (pass === 0 ? 0.07 : pass === 1 ? 0.22 : 0.9), 0, 1); if (a < 0.01) continue;
        ctx.strokeStyle = pass === 0 ? `rgba(120,90,255,${a})` : pass === 1 ? `rgba(110,165,255,${a})` : `rgba(235,242,255,${a})`;
        ctx.lineWidth = pass === 0 ? g * 2.2 : pass === 1 ? g * 0.9 : Math.max(0.8, w);
        ctx.beginPath(); ctx.moveTo(IB[o], IB[o + 1]); ctx.lineTo(IB[o + 2] + 0.01, IB[o + 3]); ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------- the instance ---------- */
  return {
    frame(dt, inp) {
      if (dead || lost) return;
      dt = clamp(dt || 0, 0, 0.05); lastDt = dt || 1 / 60; time += dt; frameNo++;
      if (host.W !== W || host.H !== H) { W = host.W; H = host.H; U = unitOf(W, H); }
      try { HERO = host.hero() || HERO; } catch {}
      readInput(inp);
      if (!closing) logic(dt);
      updateAmbient(dt);
      updateBolts(dt);
      updateSparks(dt);
      buildInstances();
      render();
    },
    event(ev) {
      if (dead || closing || !ev) return false;
      switch (ev.type) {
        case 'clench': if (!charged) summon(); else chargeUntil = time + 12; return true;
        case 'back': // the first fist summons, like a clench (holding it still closes the viewer: the host's rule)
          if (ev.repeat || !hand.ok) return false;
          if (!charged) summon(); else chargeUntil = time + 12;
          return true;
        case 'throw':
          if (ev.src === 'pointer') {
            if (held || time - holdEndT < 0.3) return false; // that was the Tesseract's hold
            let ox = dragX, oy = dragY;
            if (time - dragT > 1.2 || Math.hypot(ev.x - ox, ev.y - oy) < 30) { ox = ev.x - (ev.vx || 0) * 0.12; oy = ev.y - (ev.vy || 0) * 0.12; }
            strike(ox, oy, (ev.vx || ev.x - ox), (ev.vy || ev.y - oy)); return true;
          }
          if (charged || time < summonUntil) { handThrow(ev); return true; }
          return false;
        case 'tap': if (ev.x == null) return false; tapStrike(ev.x, ev.y); return true;
        case 'hold': held = true; return false;
        case 'holdend': held = false; holdEndT = time; return false;
        default: return false; // spread, pull, snap, wave, push ... are not ours
      }
    },
    trigger() { if (!dead && !closing) cubeStrike(); },
    keepOpen() { return charged && !closing && !dead; }, // a raised, charged fist must not close the viewer
    resize() { W = host.W; H = host.H; U = unitOf(W, H); },
    release() {
      closing = true; charged = false; cubeUntil = 0; pendTap = null; hintRestore();
      if (crk) { crk.stop(400); crk = null; } if (spin) { spin.stop(300); spin = null; }
      if (unveiled) { host.unveil(0, 600); unveiled = false; }
      return 900;
    },
    destroy() {
      dead = true;
      if (crk) crk.stop(80); if (spin) spin.stop(80); crk = spin = null;
      anims.forEach((a) => { try { a.cancel(); } catch {} }); anims.clear();
      if (unveiled) { host.unveil(0, 300); unveiled = false; }
      hintRestore();
      cv.removeEventListener('webglcontextlost', onLost);
      if (G) G.destroy(); G = null;
    },
  };
}
