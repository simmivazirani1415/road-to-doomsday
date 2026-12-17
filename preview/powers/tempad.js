// Road to Doomsday v5 · artifact power for lk1 (Loki, season 1): "Time Door", the TVA TemPad.
//
// Idle: the TemPad's screen glows amber under a retro gauge of ticks; a faint orange temporal haze and motes drift.
// Draw a door: point (hand) or drag (mouse / touch) a rough rectangle within 3 s. The light trail snaps to a clean
// outline, a white-hot seam splits open into a tall orange time door (electric edges, warm spill, sparks, embers), and
// the inside swirls with warped time-space and the ghost of another stop's artifact (a hint of another moment).
// A spread, or the button: a door at the centre. A push, a tap / pinch inside it, or the button again: step through.
// The door rushes at you, the screen goes orange, a TVA-style time-slip plays (CRT glitch, a big retro clock,
// TEMPORAL RESET), then calm returns. A single fist closes an open door. Pointer: trace the rectangle, or drag corner
// to corner. Rendering: one WebGL2 layer (door, interior, light, particles, time-slip) under one 2D layer (trail, HUD).

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sat = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const eOutC = (t) => 1 - Math.pow(1 - sat(t), 3);
const eInC = (t) => Math.pow(sat(t), 3);
const eInOut = (t) => { t = sat(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const eOutBack = (t) => { t = sat(t); const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const rnd = (a, b) => a + Math.random() * (b - a);

const SEAM = .34, SPLIT = .62, CLOSE = .5;      // door: the seam grows, then the edges part; closing
const S_IN = .18, S_CARD = 1.35, S_CALM = 1.2;  // step-through: inhale, time-slip card, calm return
const PS = 15, PMAX = 1800;                      // particle stride / capacity
const SCAP = 1024;                               // stroke points
const GHOSTS = ['av', 'iw', 'cw', 'eg', 'doom', 'nwh', 'wi', 'mom'];
const AMB = '#ffb04a';

/* ---------------- shaders ---------------- */
const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const NOISE = `
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
float fbm2(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a * n2(p); p = p * 2.03 + vec2(17.1, 9.2); a *= .5; } return s; }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1., 0., 0.)), f.x), mix(h31(i + vec3(0., 1., 0.)), h31(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(h31(i + vec3(0., 0., 1.)), h31(i + vec3(1., 0., 1.)), f.x), mix(h31(i + vec3(0., 1., 1.)), h31(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
float fbm3(vec3 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a * n3(p); p = p * 2.02 + vec3(3.1, 7.7, 1.3); a *= .5; } return s; }
`;

const FS_DOOR = `#version 300 es
precision highp float;
uniform vec2 uRes, uView; uniform float uK, uT, uVidAmt, uVidAsp;
uniform vec4 uDoor, uP, uQ, uPh, uIdle;
uniform sampler2D uGhost, uVid;
out vec4 o;
${NOISE}
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
vec3 ramp(float x){
  x = clamp(x, 0., 1.);
  vec3 c = mix(vec3(.09, .022, .004), vec3(.5, .1, .015), smoothstep(0., .28, x));
  c = mix(c, vec3(1., .4, .06), smoothstep(.22, .52, x));
  c = mix(c, vec3(1., .7, .3), smoothstep(.5, .78, x));
  return mix(c, vec3(1., .94, .8), smoothstep(.76, 1., x));
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uK;
  float T = uT;
  vec3 col = vec3(0.); float A = 0.;
  // idle: a faint temporal haze around the TemPad
  if (uIdle.w > .001) {
    vec2 r = (p - uIdle.xy) / uIdle.z;
    float dd = length(r);
    if (dd < 1.5) {
      float n = fbm2(r * 2.4 + vec2(T * .06, -T * .1));
      float m = n2(r * 7. + vec2(-T * .3, T * .2) + n * 2.);
      float ring = exp(-pow((dd - .72) / .2, 2.));
      float haze = (ring * .9 + .3 * exp(-dd * 2.)) * smoothstep(.42, .8, n * .7 + m * .45);
      col += vec3(1., .42, .08) * haze * .17 * uIdle.w;
    }
  }
  if (uDoor.z + uDoor.w > .5) {
    vec2 hb = max(uDoor.zw, vec2(.35));
    vec2 q = p - uDoor.xy;
    float d = sdBox(q, hb);
    float open = uP.x, glow = uP.y, spill = uP.z, flick = uP.w;
    float rush = uQ.x, white = uQ.y, flare = uQ.z, seam = uQ.w;
    float od = max(d, 0.);
    // ---- inside: swirling, warped time-space, a light at the far end, a ghost of another moment
    if (d < 3. && open > .001) {
      vec2 uv = q / hb.y;
      vec2 rel = (uv - vec2(0., -.12)) * vec2(1., .82);
      float r = length(rel) + 1e-3;
      float ang = atan(rel.y, rel.x);
      float tw = ang + .6 / (r + .22) + uPh.y;
      float depth = .34 / (r + .05) + uPh.x;
      vec2 cs = vec2(cos(tw), sin(tw));
      float w = fbm3(vec3(cs * 1.25, depth));
      float fil = fbm3(vec3(cs * 2.6 + w * 1.4, depth * 1.6));
      float ridge = pow(1. - abs(2. * fil - 1.), 6.);
      float lum = .1 + .62 * w + .62 * ridge;
      lum *= mix(1., 1.25, smoothstep(.9, .1, r));
      vec3 ic = ramp(lum);
      ic += vec3(1., .8, .52) * exp(-r * 3.6) * (1.05 + rush * 1.5);
      ic += vec3(1., .55, .18) * exp(d / 10.) * .9;
      ic *= .94 + .06 * sin(p.y * 1.3 + T * 24.);
      if (uPh.z > .001) {
        vec2 gw = vec2(w - .5, fil - .5) * .09;
        vec2 guv = (uv - vec2(0., -.06)) / uPh.w * .5 + .5 + gw;
        float gm = step(0., guv.x) * step(guv.x, 1.) * step(0., guv.y) * step(guv.y, 1.);
        float gr = texture(uGhost, guv + vec2(.008, 0.)).r, gg = texture(uGhost, guv).g, gb = texture(uGhost, guv - vec2(.008, 0.)).b;
        float gx = dot(vec3(gr, gg, gb), vec3(.33, .5, .17));
        vec3 gc = vec3(1., .8, .55) * smoothstep(.04, .65, gx) * gm * uPh.z;
        ic = 1. - (1. - ic) * (1. - gc);
      }
      if (uVidAmt > .001) {
        vec2 vs = vec2(hb.y * 2.9 * uVidAsp, hb.y * 2.9);
        vec2 vuv = q / vs + .5;
        vec3 vc = texture(uVid, vuv).rgb * uVidAmt * smoothstep(0., .08, vuv.x) * smoothstep(1., .92, vuv.x);
        ic = 1. - (1. - ic) * (1. - vc);
      }
      float aIn = open * smoothstep(1.2, -1.2, d);
      col = col * (1. - aIn) + ic * aIn;
      A = aIn;
    }
    // ---- the edges: a white-hot core, orange bloom, crawling electric arcs, hot corners
    float nE = n2(p * .045 + vec2(0., T * 2.6));
    float nF = n2(p * .17 + vec2(T * 9.1, -T * 7.3));
    float de = abs(d + ((nE - .5) * 5. + (nF - .5) * 2.2) * flick);
    float seg = mix(1. - .5 * flick, 1. + .3 * flick, n2(vec2((q.x - q.y) * .03, T * 5.)));
    vec3 e = vec3(1., .95, .84) * exp(-de * de / 1.4) * 1.25 + vec3(1., .6, .18) * exp(-de / 5.) * .8 + vec3(1., .4, .07) * exp(-de / 22.) * .5;
    float rr = 1. - abs(2. * n2(p * .05 + vec2(T * 1.9, -T * 2.7)) - 1.);
    float rr2 = 1. - abs(2. * n2(p * .11 + vec2(-T * 3.3, T * 1.4)) - 1.);
    e += vec3(1., .76, .42) * (pow(rr, 20.) + .7 * pow(rr2, 26.)) * exp(-abs(d) / 15.) * 1.6 * flick;
    e += vec3(1., .72, .38) * exp(-length(abs(q) - hb) / 9.) * .7;
    e *= seg * glow;
    e += vec3(1., .66, .3) * seam * exp(-abs(q.x) / 7.) * smoothstep(hb.y + 60., hb.y - 20., abs(q.y)) * .9;
    e += vec3(1., .5, .12) * seam * exp(-abs(q.x) / 40.) * smoothstep(hb.y + 160., hb.y - 40., abs(q.y)) * .35;
    // ---- warm light spilling onto the screen: falloff, god rays, a glossy floor, an anamorphic streak
    float H = uView.y;
    vec3 L = vec3(1., .46, .1) * spill * (exp(-od / (.07 * H)) * .36 + exp(-od / (.32 * H)) * .14);
    vec2 rq = q / max(hb, vec2(1.));
    float ra = atan(rq.y, rq.x);
    float rays = pow(n2(vec2(cos(ra), sin(ra)) * 5. + vec2(T * .07, -T * .05)), 3.) * exp(-od / (.2 * H)) * smoothstep(0., 12., od);
    L += vec3(1., .55, .16) * rays * spill * .5;
    float fy = q.y - hb.y;
    if (fy > 0.) {
      float spr = hb.x + fy * .45;
      float rx = smoothstep(spr, spr * .3, abs(q.x));
      L += vec3(1., .52, .16) * rx * exp(-fy / (.5 * hb.y)) * .34 * spill * (.85 + .15 * sin(fy * .22 - T * 2.4)) * (1. - rush);
    }
    L += vec3(1., .6, .25) * exp(-abs(fy) / 2.5) * exp(-abs(q.x) / (hb.x * 2.6 + 30.)) * .45 * spill * (1. - rush);
    L += vec3(1., .62, .3) * flare * (exp(-abs(q.y) / 2.) * exp(-abs(q.x) / (.42 * uView.x)) + .4 * exp(-abs(q.y) / 10.) * exp(-abs(q.x) / (.18 * uView.x)));
    col += e + L;
    col = mix(col, vec3(1., .8, .55), white);
    A = max(A, white);
  }
  vec3 k = step(vec3(.8), col);
  col = mix(col, 1. - .2 * exp(-(col - .8) * 5.), k);
  col = max(col + (h21(gl_FragCoord.xy + fract(T) * 91.) - .5) / 255., 0.);
  A = max(A, max(col.r, max(col.g, col.b)));
  o = vec4(min(col, vec3(A)), A);
}`;

const VS_PART = `#version 300 es
layout(location = 0) in vec2 aC;
layout(location = 1) in vec4 aP;
layout(location = 2) in vec4 aS;
uniform vec2 uView;
out vec2 vC; out float vA; out float vH; out float vS;
void main(){
  vec2 s = aP.zw; float L = length(s);
  vec2 ax = L > .001 ? s / L : vec2(1., 0.);
  vec2 ay = vec2(-ax.y, ax.x);
  float w = max(aS.x, .7);
  float hl = w + L * .5;
  vec2 p = aP.xy - s * .5 + ax * aC.x * hl + ay * aC.y * w;
  vC = aC; vA = aS.y; vH = aS.z; vS = L / (L + w);
  vec2 n = p / uView * 2. - 1.;
  gl_Position = vec4(n.x, -n.y, 0., 1.);
}`;

const FS_PART = `#version 300 es
precision mediump float;
in vec2 vC; in float vA; in float vH; in float vS;
out vec4 o;
void main(){
  float r = dot(vC, vC);
  float g = max(exp(-r * 3.2) - .04, 0.) + exp(-r * 16.) * smoothstep(.55, 1., vH) * .8;
  float along = mix(1., .3 + .7 * (vC.x * .5 + .5), vS);
  vec3 h = mix(mix(vec3(.6, .12, .02), vec3(1., .5, .1), smoothstep(0., .5, vH)), vec3(1., .93, .8), smoothstep(.55, 1., vH));
  vec3 c = h * g * along * vA;
  o = vec4(c, max(c.r, max(c.g, c.b)));
}`;

const FS_SLIP = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uK, uT, uA, uSplit, uTear, uSqY, uSqX, uOff, uBlack, uSeed;
uniform sampler2D uCard;
out vec4 o;
float h11(float x){ return fract(sin(x * 127.1 + uSeed) * 43758.5453); }
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = fc / uRes;
  vec2 cc = uv - .5;
  vec2 c2 = cc / vec2(max(uSqX, .002), max(uSqY, .002));
  float inside = step(abs(c2.x), .5) * step(abs(c2.y), .5);
  float r2 = dot(c2, c2);
  vec2 b = c2 * (1. + .11 * r2 + .04 * r2 * r2);
  float band = floor(uv.y * 28.);
  float tear = (h11(band * 1.7 + floor(uT * 13.)) - .5) * uTear * step(.72, h11(band + floor(uT * 18.)));
  tear += sin(uv.y * 40. + uT * 30.) * uTear * .05;
  vec2 tuv = b + .5 + vec2(tear, 0.);
  vec2 off = vec2(uSplit, 0.);
  vec3 c = vec3(texture(uCard, tuv + off).r, texture(uCard, tuv).g, texture(uCard, tuv - off).b);
  c += textureLod(uCard, tuv, 2.).rgb * .25 + textureLod(uCard, tuv, 4.5).rgb * .5;
  float edge = step(0., tuv.x) * step(tuv.x, 1.) * step(0., tuv.y) * step(tuv.y, 1.);
  c *= .74 + .26 * sin(fc.y * 3.14159 / (1.5 * uK));
  float rb = fract(uv.y * .5 - uT * .45);
  c += vec3(.12, .07, .02) * smoothstep(0., .06, rb) * smoothstep(.12, .06, rb);
  c *= smoothstep(1.2, .35, length(b) * 1.35);
  c += (h11(fc.x * .0137 + fc.y * 7.31 + floor(uT * 60.)) - .5) * .06;
  c = max(c, 0.) * edge;
  c = mix(c, vec3(1., .86, .66) * 1.3, uOff);
  c *= inside;
  float lg = uOff * exp(-abs(cc.y) * uRes.y / (7. * uK)) * exp(-abs(cc.x) / max(uSqX, .01) * 2.2);
  vec3 outc = min(c + vec3(1., .7, .4) * lg, 1.) * uA;
  float a = uA * max(max(inside, uBlack), min(1., lg));
  o = vec4(min(outc, vec3(a)), a);
}`;

export default {
  name: 'Time Door',
  label: 'Open a door',
  hint: { hand: 'Point and draw a door', pointer: 'Drag to draw a door', touch: 'Drag to draw a door' },
  sfx: ['tempad-beep', 'door-open', 'whoosh', 'impact', 'shimmer'],
  vfx: ['vfx-tva-door'],
  create(host) {
    const RM = !!host.reduced;
    let W = host.W, H = host.H, SC = 1;
    let dead = false, t = 0, fade = 1, releasing = false, lastSrc = null, doors = 0, ghostIx = (Math.random() * GHOSTS.length) | 0;

    /* ---------- layers ---------- */
    const gcv = host.layer({ dpr: Math.min(host.dpr || 1, 1.25) });
    const cv = host.layer();
    const g = cv.getContext('2d');
    let gl = null, G = null;
    try { gl = gcv.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false }); } catch { gl = null; }

    /* ---------- the wide retro face for the time-slip card (the site's own Archivo; optional) ---------- */
    let font = null;
    try {
      const u1 = new URL('../fonts/Archivo-normal.woff2', import.meta.url).href, u2 = new URL('../../fonts/Archivo-normal.woff2', import.meta.url).href;
      font = new FontFace('TempadWide', `url(${u1}) format('woff2'), url(${u2}) format('woff2')`, { weight: '100 900', stretch: '62% 125%' });
      document.fonts.add(font); font.load().catch(() => {});
    } catch { font = null; }

    /* ---------- the optional video layer (screen-blended into the door in the shader) ---------- */
    let vid = null, vidOn = false, vidAmt = 0;
    try { Promise.resolve(host.vfx('vfx-tva-door')).then((v) => { if (!dead) vid = v || null; }).catch(() => {}); } catch {}

    /* ---------- ghost images: another stop's artifact, seen through the door ---------- */
    const imgs = new Map(); let ghostId = null, ghostReady = false;
    function loadGhost(id) {
      ghostReady = false; ghostId = id;
      if (!gl) return;
      let im = imgs.get(id);
      if (!im) { im = new Image(); im.decoding = 'async'; try { im.src = new URL(`../media/artifacts/${id}.webp`, import.meta.url).href; } catch {} imgs.set(id, im); }
      const done = () => { if (dead || ghostId !== id || !gl) return; try { upload(G.tGhost, im, true); ghostReady = true; } catch {} };
      if (im.complete && im.naturalWidth) done(); else im.addEventListener('load', done, { once: true });
    }

    /* ---------- the time-slip card (drawn in 2D, glitched in GL) ---------- */
    const card = document.createElement('canvas'); const cg = card.getContext('2d');
    function sizeCard() { const k = Math.min(1.5, 1100 / Math.max(W, H, 1)); const w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)); if (card.width !== w || card.height !== h) { card.width = w; card.height = h; } }

    /* ---------- particles (CPU physics, GPU instanced streak sprites) ---------- */
    const P = new Float32Array(PMAX * PS), I = new Float32Array(PMAX * 8); let pn = 0;
    const radC = { x: 0, y: 0 };
    function spawn(x, y, vx, vy, life, size, heat, drag, acc, streak, floor, turb, amp, rad) {
      if (pn >= PMAX) return; const o = pn++ * PS;
      P[o] = x; P[o + 1] = y; P[o + 2] = vx; P[o + 3] = vy; P[o + 4] = life; P[o + 5] = life; P[o + 6] = size; P[o + 7] = heat;
      P[o + 8] = drag; P[o + 9] = acc; P[o + 10] = streak; P[o + 11] = floor; P[o + 12] = turb; P[o + 13] = amp; P[o + 14] = rad;
    }
    function stepParticles(dt) {
      for (let i = 0; i < pn; i++) {
        const o = i * PS;
        const life = P[o + 4] - dt;
        if (life <= 0) { pn--; if (i < pn) { P.copyWithin(o, pn * PS, pn * PS + PS); i--; } continue; }
        P[o + 4] = life;
        let x = P[o], y = P[o + 1], vx = P[o + 2], vy = P[o + 3];
        const tb = P[o + 12];
        if (tb) { vx += Math.sin(y * .021 + t * 1.7 + i) * tb * dt; vy += Math.cos(x * .017 - t * 1.3) * tb * dt; }
        vy += P[o + 9] * dt;
        const rd = P[o + 14];
        if (rd) { const dx = x - radC.x, dy = y - radC.y, l = Math.hypot(dx, dy) + 1; vx += dx / l * rd * dt; vy += dy / l * rd * dt; }
        const k = Math.exp(-P[o + 8] * dt); vx *= k; vy *= k;
        x += vx * dt; y += vy * dt;
        if (y > P[o + 11] && vy > 0) { y = P[o + 11]; vy *= -.3; vx *= .72; }
        P[o] = x; P[o + 1] = y; P[o + 2] = vx; P[o + 3] = vy;
        const f = life / P[o + 5];
        let a = P[o + 13] * sat(f * 3) * sat((1 - f) * 14);
        if (tb) a *= .78 + .22 * Math.sin(t * 23 + i * 1.7);
        const sk = P[o + 10], q = i * 8;
        I[q] = x; I[q + 1] = y; I[q + 2] = vx * sk; I[q + 3] = vy * sk; I[q + 4] = P[o + 6]; I[q + 5] = a; I[q + 6] = P[o + 7] * (.6 + .4 * f); I[q + 7] = 0;
      }
    }

    /* ---------- WebGL ---------- */
    // (initialised below, once the particle buffers exist)
    function initGL() {
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('tempad shader', gl.getShaderInfoLog(s)); gl.deleteShader(s); return null; } return s; };
      const prog = (vs, fs, names) => {
        const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs); if (!v || !f) return null;
        const p = gl.createProgram(); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); gl.deleteShader(v); gl.deleteShader(f);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('tempad link', gl.getProgramInfoLog(p)); gl.deleteProgram(p); return null; }
        const u = {}; names.forEach((n) => { u[n] = gl.getUniformLocation(p, n); }); return { p, u };
      };
      const door = prog(VS_FULL, FS_DOOR, ['uRes', 'uView', 'uK', 'uT', 'uVidAmt', 'uVidAsp', 'uDoor', 'uP', 'uQ', 'uPh', 'uIdle', 'uGhost', 'uVid']);
      const part = prog(VS_PART, FS_PART, ['uView']);
      const slip = prog(VS_FULL, FS_SLIP, ['uRes', 'uK', 'uT', 'uA', 'uSplit', 'uTear', 'uSqY', 'uSqX', 'uOff', 'uBlack', 'uSeed', 'uCard']);
      if (!door || !part || !slip) return null;
      const vaoFull = gl.createVertexArray();
      const vaoPart = gl.createVertexArray(); gl.bindVertexArray(vaoPart);
      const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, I.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      const mk = (mip) => {
        const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return tx;
      };
      return { door, part, slip, vaoFull, vaoPart, qb, ib, tGhost: mk(true), tVid: mk(false), tCard: mk(true) };
    }
    function upload(tx, src, mip) {
      gl.bindTexture(gl.TEXTURE_2D, tx); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    }

    if (gl) { try { G = initGL(); } catch (e) { console.warn('tempad gl', e); G = null; } if (!G) gl = null; }

    /* ---------- state ---------- */
    const U = { on: false, cx: 0, cy: 0, hw: 0, hh: 0, open: 0, glow: 0, spill: 0, flick: 1, rush: 0, white: 0, flare: 0, seam: 0 };
    const S = { on: false, a: 0, split: 0, tear: 0, sqY: 1, sqX: 1, off: 0, black: 1, seed: 0 };
    const sx = new Float32Array(SCAP), sy = new Float32Array(SCAP), st = new Float32Array(SCAP); let sN = 0, s0 = 0;
    const stroke = { on: false, src: null, x0: 0, y0: 0, cx: 0, cy: 0, hx: 0, hy: 0, len: 0, off: 0, chk: 0, beeped: false };
    let lock = 0, lockT = 0, trailFade = 0, snap = null, door = null, step = null, ring = null;
    let idleA = 0, rec = 0, phD = 0, phS = 0, hintT = 0, hintBack = false, glDirty = true, dirty2 = true;
    const acc = { crack: 0, ember: 0, mote: 0, pull: 0, warp: 0 };
    const hero = { x: 0, y: 0, s: 0 };
    const R0 = { x0: 0, y0: 0, x1: 0, y1: 0, i0: 0, i1: 0 };
    const cmin = new Float64Array(4);
    const minSide = () => Math.max(34, .065 * Math.min(W, H));
    const touch = () => { try { return matchMedia('(hover: none)').matches; } catch { return false; } };
    const doorHint = () => (lastSrc === 'hand' ? 'Push your palm through the door' : 'Tap the door to step through');

    const tmpP = { x: 0, y: 0, nx: 0, ny: 0 };
    function perim(cx, cy, hw, hh, u) {
      const w = hw * 2, h = hh * 2; let d = (((u % 1) + 1) % 1) * 2 * (w + h); const x0 = cx - hw, y0 = cy - hh;
      if (d < w) { tmpP.x = x0 + d; tmpP.y = y0; tmpP.nx = 0; tmpP.ny = -1; return tmpP; } d -= w;
      if (d < h) { tmpP.x = x0 + w; tmpP.y = y0 + d; tmpP.nx = 1; tmpP.ny = 0; return tmpP; } d -= h;
      if (d < w) { tmpP.x = x0 + w - d; tmpP.y = y0 + h; tmpP.nx = 0; tmpP.ny = 1; return tmpP; } d -= w;
      tmpP.x = x0; tmpP.y = y0 + h - d; tmpP.nx = -1; tmpP.ny = 0; return tmpP;
    }

    /* ---------- recognising a drawn door ---------- */
    function rectFit(i0, i1, L, dd, fin) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = i0; i <= i1; i++) { const x = sx[i], y = sy[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const w = x1 - x0, h = y1 - y0, ms = Math.min(w, h), mn = minSide();
      if (ms < mn || Math.max(w, h) < mn * 1.5) return null;
      if (dd > (fin ? .42 : .3) * (w + h) / 2) return null;              // roughly closed
      if (L < (fin ? 1.45 : 1.65) * (w + h)) return null;               // goes all the way round
      const tol = .17 * ms; let err = 0, bins = 0; cmin.fill(1e9);
      for (let i = i0; i <= i1; i++) {
        const x = sx[i], y = sy[i], dl = x - x0, dr = x1 - x, dt = y - y0, db = y1 - y, m = Math.min(dl, dr, dt, db);
        err += m;
        if (m < tol) {
          let b; if (m === dt) b = Math.min(2, (dl / w * 3) | 0); else if (m === dr) b = 3 + Math.min(2, (dt / h * 3) | 0); else if (m === db) b = 6 + Math.min(2, (dl / w * 3) | 0); else b = 9 + Math.min(2, (dt / h * 3) | 0);
          bins |= 1 << b;
        }
        const c0 = Math.hypot(dl, dt), c1 = Math.hypot(dr, dt), c2 = Math.hypot(dr, db), c3 = Math.hypot(dl, db);
        if (c0 < cmin[0]) cmin[0] = c0; if (c1 < cmin[1]) cmin[1] = c1; if (c2 < cmin[2]) cmin[2] = c2; if (c3 < cmin[3]) cmin[3] = c3;
      }
      if (err / ((i1 - i0 + 1) * ms) > (fin ? .15 : .12)) return null;   // hugs a rectangle
      let nb = 0; for (let b = 0; b < 12; b++) if (bins & (1 << b)) nb++;
      if (nb < (fin ? 10 : 11)) return null;                             // all four sides
      const ct = (fin ? .19 : .17) * ms; if (cmin[0] > ct || cmin[1] > ct || cmin[2] > ct || cmin[3] > ct) return null; // has corners (not a circle)
      R0.x0 = x0; R0.y0 = y0; R0.x1 = x1; R0.y1 = y1; R0.i0 = i0; R0.i1 = i1; return R0;
    }
    function tryClose(fin) {
      if (sN - s0 < 12) return null;
      const ex = sx[sN - 1], ey = sy[sN - 1], mn = minSide(); let L = 0;
      for (let i = sN - 2; i >= s0; i--) {
        L += Math.hypot(sx[i + 1] - sx[i], sy[i + 1] - sy[i]);
        if (L < mn * 3.2) continue;
        const dd = Math.hypot(sx[i] - ex, sy[i] - ey);
        if (dd > L * (fin ? .2 : .14)) continue;
        const r = rectFit(i, sN - 1, L, dd, fin); if (r) return r;
      }
      return null;
    }
    function marquee() {
      const ex = stroke.cx, ey = stroke.cy, dx = Math.abs(ex - stroke.x0), dy = Math.abs(ey - stroke.y0), mn = minSide();
      if (dx < mn || dy < mn || stroke.len > 1.6 * Math.hypot(dx, dy)) return null;
      R0.x0 = Math.min(ex, stroke.x0); R0.x1 = Math.max(ex, stroke.x0); R0.y0 = Math.min(ey, stroke.y0); R0.y1 = Math.max(ey, stroke.y0); R0.i0 = s0; R0.i1 = sN - 1; return R0;
    }
    const isMarquee = () => { const dx = Math.abs(stroke.cx - stroke.x0), dy = Math.abs(stroke.cy - stroke.y0), mn = minSide() * .7; return stroke.src === 'pointer' && dx > mn && dy > mn && stroke.len < 1.45 * Math.hypot(dx, dy); };

    function fitDoor(x0, y0, x1, y1) {
      const hh = clamp((y1 - y0) / 2, .16 * H, .42 * H), hw = Math.min(clamp((x1 - x0) / 2, .3 * hh, .62 * hh), .45 * W), m = .03 * Math.min(W, H);
      return { cx: clamp((x0 + x1) / 2, hw + m, W - hw - m), cy: clamp((y0 + y1) / 2, hh + m, H - hh - m), hw, hh };
    }
    function defaultDoor() {
      const mob = W < 720 || W < H * .8, s = hero.s, hx = s ? hero.x : W / 2, hy = s ? hero.y : H / 2;
      const hh = mob ? .25 * H : Math.min(.34 * H, s ? .55 * s : .34 * H), hw = .42 * hh, cy = mob ? hy + .05 * H : hy;
      return fitDoor(hx - hw, cy - hh, hx + hw, cy + hh);
    }

    /* ---------- strokes ---------- */
    function beginStroke(src, x, y) {
      sN = s0 = 0; trailFade = 0;
      Object.assign(stroke, { on: true, src, x0: x, y0: y, cx: x, cy: y, hx: x, hy: y, len: 0, off: 0, chk: 0, beeped: false });
    }
    function addPoint(x, y) {
      if (sN > s0) { const d = Math.hypot(x - sx[sN - 1], y - sy[sN - 1]); if (d < 2.5) return; stroke.len += d; }
      if (sN >= SCAP) { if (s0 === 0) s0 = 1; sx.copyWithin(0, s0, sN); sy.copyWithin(0, s0, sN); st.copyWithin(0, s0, sN); sN -= s0; s0 = 0; }
      sx[sN] = x; sy[sN] = y; st[sN] = t; sN++;
      if (!stroke.beeped && stroke.len > 70) { stroke.beeped = true; host.sfx('tempad-beep', { vol: .2, rate: 1.5 }); }
    }
    function endStroke() {
      stroke.on = false;
      const r = tryClose(true) || (stroke.src === 'pointer' ? marquee() : null);
      if (r) { accept(r); return; }
      if (stroke.len > minSide() * 2.2) reject(); else trailFade = .5;
    }
    function reject() {
      trailFade = 1;
      for (let i = s0; i < sN; i += 3) spawn(sx[i], sy[i], rnd(-30, 30) * SC, rnd(-40, 10) * SC, rnd(.5, 1.1), rnd(1.2, 2.4) * SC, rnd(.55, .8), 1.2, 160 * SC, .01, 1e9, 40 * SC, .8, 0);
      host.sfx('tempad-beep', { vol: .4, rate: .62 });
      host.hint(lastSrc === 'hand' ? 'Close the loop: four sides, under 3 seconds' : 'Close the loop: trace all four sides');
      hintT = t + 2.6; hintBack = true;
    }
    function accept(r) {
      const rect = fitDoor(r.x0, r.y0, r.x1, r.y1);
      const i0 = Math.max(s0, r.i0), i1 = Math.max(i0, r.i1), n = Math.min(160, i1 - i0 + 1), ss = (i1 - i0) / Math.max(1, n - 1);
      const ox = new Float32Array(n), oy = new Float32Array(n), tx = new Float32Array(n), ty = new Float32Array(n);
      const L = rect.cx - rect.hw, Rr = rect.cx + rect.hw, T = rect.cy - rect.hh, B = rect.cy + rect.hh;
      for (let j = 0; j < n; j++) {
        const i = Math.round(i0 + j * ss), x = sx[i], y = sy[i]; ox[j] = x; oy[j] = y;
        const cx = clamp(x, L, Rr), cy = clamp(y, T, B), dl = cx - L, dr = Rr - cx, dt = cy - T, db = B - cy, m = Math.min(dl, dr, dt, db);
        tx[j] = m === dl ? L : m === dr ? Rr : cx; ty[j] = m === dt ? T : m === db ? B : cy;
        if (m !== dl && m !== dr) tx[j] = cx; if (m === dl || m === dr) ty[j] = cy;
      }
      stroke.on = false; lock = stroke.src === 'pointer' ? 1 : 2; lockT = t + 1.1; trailFade = 0; sN = s0 = 0;
      host.sfx('tempad-beep', { vol: .75 });
      const d = openDoor(rect, .26);
      snap = { n, ox, oy, tx, ty, t0: t, rect, door: d };
    }

    /* ---------- the door ---------- */
    function openDoor(rect, delay) {
      const d = { ...rect, t0: t + delay, st: 'open', split: false, snd: false, act: t, queue: false, next: null, ghost: GHOSTS[ghostIx++ % GHOSTS.length], kw: 1, open0: 1, done: false };
      if (door && door.st !== 'close') { closeDoor(true); door.next = d; d.t0 = Math.max(d.t0, t + CLOSE); }
      else if (door) { door.next = d; d.t0 = Math.max(d.t0, door.tc + CLOSE); }
      else door = d;
      loadGhost(d.ghost); doors++;
      return d;
    }
    function closeDoor(quiet) {
      if (!door || door.st === 'close') return;
      door.st = 'close'; door.tc = t; door.kw = door.hw > 0 ? U.hw / door.hw : 0; door.open0 = U.open; door.hh0 = U.hh || door.hh;
      if (!quiet) host.sfx('whoosh', { vol: .3, rate: 1.5 });
      host.hint(null); hintBack = false;
    }
    function openDefault() {
      if (step) return;
      host.sfx('tempad-beep', { vol: .7 });
      const d = openDoor(defaultDoor(), .08); snap = null; void d;
    }
    function requestStep() {
      if (!door || step || door.st === 'close') return;
      if (t - door.t0 < SEAM + .3) { door.queue = true; return; }
      startStep();
    }
    function startStep() {
      step = { t0: t, cx: U.cx, cy: U.cy, hw: Math.max(U.hw, 20), hh: Math.max(U.hh, 40), cine: false, env: false, slip: false, calm: false, seed: Math.random() * 100 };
      door.act = t; snap = null;
      host.sfx('whoosh', { vol: .95 });
      host.hint(null); hintBack = false;
    }
    function doorHit(x, y) { return !!door && door.st === 'open' && door.split && !step && Math.abs(x - U.cx) < U.hw + 14 && Math.abs(y - U.cy) < U.hh + 14; }

    function updateDoor() {
      U.on = false;
      if (!door || step) return;
      const age = t - door.t0;
      U.cx = door.cx; U.cy = door.cy; U.flick = RM ? .35 : 1; U.rush = 0; U.white = 0;
      if (door.st === 'close') {
        const c = t - door.tc;
        if (c >= CLOSE) {
          for (let i = 0; i < (RM ? 10 : 30); i++) { const an = rnd(0, TAU), v = rnd(60, 260) * SC; spawn(door.cx, door.cy, Math.cos(an) * v, Math.sin(an) * v, rnd(.3, .7), rnd(.9, 1.7) * SC, .95, 2, 500 * SC, .03, 1e9, 0, 1, 0); }
          const nx = door.next; door = nx; if (door) loadGhost(door.ghost);
          return;
        }
        const e = sat(c / .3), f = sat((c - .3) / .2);
        U.on = true; U.hw = Math.max(.35, door.hw * door.kw * (1 - eInC(e))); U.hh = door.hh0 * (1 - eInC(f));
        U.open = door.open0 * (1 - sstep(0, .8, e)); U.glow = (1 + .5 * e) * (1 - f * .5); U.seam = sstep(.5, 1, e) * (1 - f); U.spill = (1 - e * .6) * (1 - f); U.flare = .3 * e * (1 - f);
        return;
      }
      if (age < 0) return;
      if (!door.snd) { door.snd = true; host.sfx('door-open', { vol: .9 }); }
      U.on = true;
      if (age < SEAM) {
        const u = age / SEAM;
        U.hw = .35; U.hh = door.hh * eOutC(u); U.glow = sstep(0, .25, u) * 1.3; U.seam = sstep(0, .3, u); U.spill = .3 * u; U.flare = .5 * u; U.open = 0;
        return;
      }
      const k = (age - SEAM) / SPLIT, kk = Math.min(k, 1);
      if (!door.split) {
        door.split = true;
        host.flash('#ff9a3c', .26, 340); host.shake(RM ? 0 : 5, 380); host.heroPulse?.();
        const n = RM ? 50 : 170;
        for (let i = 0; i < n; i++) {
          const y = door.cy + rnd(-1, 1) * door.hh, side = Math.random() < .5 ? -1 : 1;
          spawn(door.cx, y, side * rnd(200, 950) * SC, rnd(-320, 140) * SC, rnd(.35, .95), rnd(.9, 2) * SC, rnd(.85, 1), 1.8, 900 * SC, .035, door.cy + door.hh + 2, 0, 1, 0);
        }
        for (let i = 0; i < (RM ? 12 : 40); i++) spawn(door.cx + rnd(-8, 8), door.cy + rnd(-1, 1) * door.hh, rnd(-140, 140) * SC, rnd(-90, 30) * SC, rnd(1.2, 2.6), rnd(1.6, 3.2) * SC, rnd(.55, .8), 1.1, -30 * SC, .012, 1e9, 70 * SC, .9, 0);
        if (vid) { try { vid.currentTime = 0; const pr = vid.play(); if (pr && pr.catch) pr.catch(() => {}); vidOn = true; } catch {} }
        host.hint(doorHint()); hintBack = false;
      }
      U.hw = Math.max(.35, door.hw * eOutBack(kk)); U.hh = door.hh;
      U.open = sstep(0, .35, kk); U.seam = 1 - sstep(0, .4, kk);
      U.glow = (1 + .7 * Math.exp(-kk * 4)) * (RM || k < 1 ? 1 : .93 + .1 * Math.random());
      U.spill = 1 + .8 * Math.exp(-kk * 4.5) * sstep(0, .08, kk); U.flare = 1.2 * Math.exp(-kk * 3.2) + .1;
      if (door.queue && age > SEAM + .3) { door.queue = false; startStep(); return; }
      if (k >= 1 && t - door.act > 22) closeDoor(false);
    }

    /* ---------- stepping through ---------- */
    function updateStep() {
      S.on = false;
      if (!step) return;
      const a = t - step.t0, RU = RM ? .9 : .62, ENV = S_IN + RU, SL0 = ENV + .06, CL0 = SL0 + S_CARD, END = CL0 + S_CALM;
      if (door && a < SL0 + .2) {
        let sc, cx = step.cx, cy = step.cy, rush = 0;
        if (a < S_IN) sc = 1 - .045 * eOutC(a / S_IN);
        else {
          rush = sat((a - S_IN) / RU);
          const Smax = 1.4 * Math.max(W / (2 * step.hw), H / (2 * step.hh)), m = eInOut(rush);
          sc = .955 + (Smax - .955) * (RM ? eInOut(rush) : Math.pow(rush, 2.6)); cx = lerp(step.cx, W / 2, m); cy = lerp(step.cy, H / 2, m);
        }
        Object.assign(U, { on: true, cx, cy, hw: step.hw * sc, hh: step.hh * sc, open: 1, glow: 1.2 + rush * .5, spill: 1 + rush * 1.2, flick: RM ? .35 : 1, rush, white: a >= ENV ? 1 : sstep(.8, 1, rush), flare: .15 + rush * .5, seam: 0 });
        radC.x = cx; radC.y = cy;
        if (a > S_IN && a < ENV && !RM) {
          acc.warp += 520 * (1 / 60);
          while (acc.warp > 1) { acc.warp--; const ang = rnd(0, TAU), rr = rnd(.05, .55), x = cx + Math.cos(ang) * U.hw * rr, y = cy + Math.sin(ang) * U.hh * rr * .7, v = rnd(150, 420) * SC; spawn(x, y, Math.cos(ang) * v, Math.sin(ang) * v, rnd(.35, .6), rnd(1.1, 2.4) * SC, rnd(.75, 1), .2, 0, .07, 1e9, 0, .9, 2600 * SC); }
        }
        host.heroHide(sstep(.25, .85, rush) + (a >= ENV ? 1 : 0));
      }
      if (!step.cine && a >= S_IN) { step.cine = true; host.cinematic(true); }
      if (!step.env && a >= ENV) { step.env = true; host.flash('#ffc888', .55, 600); host.shake(RM ? 0 : 9, 650); host.sfx('impact', { vol: .55 }); }
      if (a >= SL0 && a < CL0) {
        const s = a - SL0, offT = S_CARD - .4;
        step.slip = true; S.on = true; S.seed = step.seed;
        S.a = sstep(0, .12, s);
        S.split = RM ? .0025 : .03 * Math.exp(-s * 5) + .0035 + (Math.random() < .07 ? .018 : 0);
        S.tear = RM ? 0 : .06 * Math.exp(-s * 4) + (Math.random() < .05 ? .035 : 0);
        S.sqY = 1; S.sqX = 1; S.off = 0; S.black = 1;
        if (s > offT) {
          const o = (s - offT) / .4;
          if (RM) S.a *= 1 - sstep(0, 1, o);
          else { S.sqY = 1 - .995 * eInC(sat(o / .38)); S.sqX = 1 - eInC(sat((o - .38) / .42)); S.off = sstep(0, .3, o); S.black = 1 - sstep(.55, 1, o); }
        }
        if (s > .14 && door) { door = null; pn = 0; snap = null; }
        drawCard(s);
      }
      if (!step.calm && a >= CL0) {
        step.calm = true; host.cinematic(false); host.sfx('shimmer', { vol: .5 });
        if (hero.s) ring = { t0: t, x: hero.x + .028 * hero.s, y: hero.y - .205 * hero.s, s: hero.s };
        for (let i = 0; i < (RM ? 25 : 70); i++) spawn(rnd(0, W), rnd(-.1, .75) * H, rnd(-15, 15) * SC, rnd(8, 40) * SC, rnd(2.4, 4.4), rnd(1.4, 3) * SC, rnd(.5, .75), .4, 10 * SC, .01, 1e9, 25 * SC, .75, 0);
      }
      if (step.calm) host.heroHide(1 - sstep(0, .7, a - CL0));
      if (a >= END) { step = null; host.heroHide(0); }
    }

    /* ---------- the time-slip card: a big retro clock and TEMPORAL RESET (original design) ---------- */
    function hand(c, cx, cy, an, len, w, al) {
      c.save(); c.translate(cx, cy); c.rotate(an); c.globalAlpha = al;
      c.beginPath(); if (c.roundRect) c.roundRect(-w / 2, -len, w, len + w * 1.2, w / 2); else c.rect(-w / 2, -len, w, len + w * 1.2); c.fill(); c.restore();
    }
    function label(c, txt, x, y, size, al, maxW) {
      c.font = `600 ${size}px "RTD Label", RTD, sans-serif`; if ('letterSpacing' in c) c.letterSpacing = `${(size * .28).toFixed(1)}px`;
      const w = c.measureText(txt).width; if (maxW && w > maxW) { size *= maxW / w; c.font = `600 ${size}px "RTD Label", RTD, sans-serif`; if ('letterSpacing' in c) c.letterSpacing = `${(size * .28).toFixed(1)}px`; }
      c.globalAlpha = al; c.fillText(txt, x, y);
    }
    function drawCard(s) {
      sizeCard();
      const c = cg, w = card.width, h = card.height, m = Math.min(w, h), port = h > w * 1.1;
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.shadowBlur = 0;
      const cx = w / 2, cy = h * (port ? .38 : .4), R = m * (port ? .3 : .23);
      const bg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) * .55);
      bg.addColorStop(0, '#3a1a07'); bg.addColorStop(.5, '#1a0b04'); bg.addColorStop(1, '#070302');
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(255,150,60,.07)'; c.lineWidth = 1; const gs = m / 9; c.beginPath();
      for (let x = cx % gs; x < w; x += gs) { c.moveTo(x, 0); c.lineTo(x, h); }
      for (let y = cy % gs; y < h; y += gs) { c.moveTo(0, y); c.lineTo(w, y); }
      c.stroke();
      const ins = m * .045, lw = Math.max(1.5, m * .0035);
      c.strokeStyle = 'rgba(255,176,74,.42)'; c.lineWidth = lw; c.strokeRect(ins, ins, w - ins * 2, h - ins * 2);
      c.fillStyle = AMB; const nb = lw * 4;
      c.fillRect(ins - nb / 2, ins - nb / 2, nb, nb); c.fillRect(w - ins - nb / 2, ins - nb / 2, nb, nb); c.fillRect(ins - nb / 2, h - ins - nb / 2, nb, nb); c.fillRect(w - ins - nb / 2, h - ins - nb / 2, nb, nb);
      // the clock
      c.strokeStyle = AMB; c.lineWidth = R * .075; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
      c.lineWidth = R * .014; c.beginPath(); c.arc(cx, cy, R * .86, 0, TAU); c.stroke();
      c.save(); c.translate(cx, cy);
      for (let i = 0; i < 60; i++) { if (i) c.rotate(TAU / 60); if (i % 5 === 0) c.fillRect(-R * .036, -R * .8, R * .072, R * .17); else c.fillRect(-R * .008, -R * .8, R * .016, R * .065); }
      c.restore();
      const u = sat(s / .95), sp = -TAU * 5 * (1 - Math.pow(1 - u, 4)), vel = 4 * TAU * 5 * Math.pow(1 - u, 3) / .95;
      const mA = sp, hA = sp / 12 + TAU * 5 / 12;
      if (!RM) { const gn = Math.min(6, Math.ceil(vel / 6)), span = Math.min(.9, vel * .03); for (let j = gn; j >= 1; j--) hand(c, cx, cy, mA + span * j / gn, R * .74, R * .055, .38 * (1 - j / (gn + 1))); }
      c.fillStyle = 'rgba(255,140,40,.16)'; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R * .78, -Math.PI / 2, -Math.PI / 2 + (((mA % TAU) + TAU) % TAU), false); c.closePath(); c.globalAlpha = u < 1 ? 1 : 1 - sat((s - .95) / .2); c.fill();
      c.fillStyle = AMB; hand(c, cx, cy, hA, R * .5, R * .085, 1); hand(c, cx, cy, mA, R * .74, R * .055, 1);
      c.globalAlpha = 1; c.beginPath(); c.arc(cx, cy, R * .075, 0, TAU); c.fill();
      c.fillStyle = '#1a0b04'; c.beginPath(); c.arc(cx, cy, R * .028, 0, TAU); c.fill();
      // type
      c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = AMB;
      label(c, 'TIME VARIANCE  ·  DOOR TRANSIT', cx, cy - R - m * (port ? .075 : .06), Math.max(9, m * .026), .8, w * .84);
      let ta = s < .3 ? 0 : s < .38 ? (s - .3) / .08 : 1; if (!RM && s > .38 && s < .47 && ((s * 40) | 0) % 2) ta *= .45;
      const sc = 1 + .25 * (1 - eOutC(sat((s - .3) / .12)));
      let fs = m * (port ? .11 : .1);
      const setF = () => { c.font = `900 ${fs.toFixed(1)}px TempadWide, RTD, sans-serif`; if ('fontStretch' in c) c.fontStretch = 'expanded'; if ('letterSpacing' in c) c.letterSpacing = `${(fs * .05).toFixed(1)}px`; };
      setF(); const tw = c.measureText('TEMPORAL RESET').width, maxW = w * .84; if (tw > maxW) { fs *= maxW / tw; setF(); }
      const ty = cy + R + m * (port ? .2 : .155);
      if (ta > 0) { c.save(); c.translate(cx, ty); c.scale(sc, sc); c.globalAlpha = ta; c.fillText('TEMPORAL RESET', 0, 0); c.restore(); }
      if ('fontStretch' in c) c.fontStretch = 'normal';
      // progress blocks and timecode
      const bw = Math.min(w * .62, m * .9), nB = 14, gap = bw / nB, by = ty + m * .045, bh = m * .018, fill = Math.floor(sat((s - .15) / .6) * nB);
      c.globalAlpha = 1;
      for (let i = 0; i < nB; i++) { c.fillStyle = i < fill ? AMB : 'rgba(255,176,74,.18)'; c.fillRect(cx - bw / 2 + i * gap + gap * .1, by, gap * .8, bh); }
      const tc = s < .75 ? [0, 0, 0, 0].map(() => String((Math.random() * 60) | 0).padStart(2, '0')).join(':') : '00:00:00:00';
      c.fillStyle = AMB; label(c, `TC ${tc}   ·   BRANCH CONTAINED`, cx, by + bh + m * .055, Math.max(9, m * .024), .7, w * .84);
      if ('letterSpacing' in c) c.letterSpacing = '0px';
      c.globalAlpha = 1;
    }

    /* ---------- spawners ---------- */
    function spawners(dt) {
      if (door && U.on && !step && door.st === 'open') {
        const age = t - door.t0;
        if (age >= 0 && age < SEAM) {
          acc.pull += (RM ? 40 : 130) * dt;
          while (acc.pull > 1) { acc.pull--; const side = Math.random() < .5 ? -1 : 1, x = door.cx + side * rnd(60, 260) * SC, y = door.cy + rnd(-.9, .9) * door.hh, k = rnd(2.4, 3.2); spawn(x, y, (door.cx - x) * k, 0, 1 / k, rnd(.9, 1.8) * SC, .8, 0, 0, .05, 1e9, 0, .8, 0); }
        } else if (door.split) {
          acc.crack += (RM ? 6 : 20) * dt; acc.ember += (RM ? 4 : 9) * dt;
          while (acc.crack > 1) { acc.crack--; const q = perim(U.cx, U.cy, U.hw, U.hh, Math.random()), v = rnd(40, 230) * SC; spawn(q.x, q.y, q.nx * v + rnd(-40, 40) * SC, q.ny * v - rnd(0, 120) * SC, rnd(.35, .8), rnd(.9, 1.8) * SC, rnd(.85, 1), 1.2, 800 * SC, .03, U.cy + U.hh + 2, 0, 1, 0); }
          while (acc.ember > 1) { acc.ember--; const q = perim(U.cx, U.cy, U.hw, U.hh, Math.random()), v = rnd(10, 50) * SC; spawn(q.x, q.y, q.nx * v, q.ny * v - rnd(10, 40) * SC, rnd(1.6, 3.2), rnd(1.6, 3.2) * SC, rnd(.55, .8), .9, -30 * SC, .012, 1e9, 70 * SC, .85, 0); }
        }
      }
      if (idleA > .3 && hero.s && !door && !step) {
        acc.mote += 5 * dt;
        while (acc.mote > 1) { acc.mote--; const an = rnd(0, TAU), r = rnd(.28, .5) * hero.s; spawn(hero.x + Math.cos(an) * r, hero.y + Math.sin(an) * r * .9, rnd(-8, 8), rnd(-20, -6), rnd(3, 5.5), rnd(1.1, 2.2) * SC, rnd(.45, .6), .3, -4, .01, 1e9, 18 * SC, .55 * idleA, 0); }
      }
    }

    /* ---------- input ---------- */
    function handleInput(inp, dt) {
      const canDraw = !step && !releasing;
      let want = false, px = 0, py = 0;
      if (inp && inp.src === 'hand' && inp.pose === 'point' && inp.tip) { want = true; px = inp.tip.x; py = inp.tip.y; }
      else if (inp && inp.src === 'pointer' && inp.down) { want = true; px = inp.x; py = inp.y; }
      if (lock) { if (!want || (lock === 2 && t > lockT)) lock = 0; if (lock) want = false; }
      if (want && canDraw) {
        const src = inp.src;
        if (!stroke.on || stroke.src !== src) beginStroke(src, px, py);
        stroke.off = 0;
        if (src === 'hand') { const k = 1 - Math.exp(-dt * 26); stroke.hx += (px - stroke.hx) * k; stroke.hy += (py - stroke.hy) * k; px = stroke.hx; py = stroke.hy; }
        addPoint(px, py); stroke.cx = px; stroke.cy = py;
        if (++stroke.chk % 2 === 0) { const r = tryClose(false); if (r) accept(r); }
      } else if (stroke.on) {
        stroke.off += dt;
        if (!canDraw) { stroke.on = false; trailFade = .5; }
        else if (stroke.src === 'pointer' || stroke.off > .14) endStroke();
      }
      if (stroke.on) { const win = stroke.src === 'hand' ? 3 : 4.5; while (s0 < sN && t - st[s0] > win) s0++; }
    }

    /* ---------- 2D: trail, snap, HUD ---------- */
    function strokePath(xs, ys, from, to, ageArr, win, mul) {
      // three passes (bloom, body, white-hot core), chunked so the alpha can follow the age of the stroke
      const PASS = [[16, '#ff5a10', .1], [6, '#ff8a2a', .36], [2.1, '#ffe2b0', .95]];
      const k = clamp(Math.min(W, H) / 800, .7, 1.3);
      for (const [lw, colr, pa] of PASS) {
        g.lineWidth = lw * k; g.strokeStyle = colr;
        for (let i = from; i < to - 1; i += 6) {
          const j = Math.min(to - 1, i + 6), age = ageArr ? t - ageArr[(i + j) >> 1] : 0;
          const a = (ageArr ? 1 - sstep(win - .6, win, age) : 1) * mul * pa; if (a <= .003) continue;
          g.globalAlpha = a; g.beginPath(); g.moveTo(xs[i], ys[i]); for (let q = i + 1; q <= j; q++) g.lineTo(xs[q], ys[q]); g.stroke();
        }
      }
    }
    function dot(x, y, r, a) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,245,220,1)'); gr.addColorStop(.18, 'rgba(255,190,100,.85)'); gr.addColorStop(.5, 'rgba(255,110,25,.25)'); gr.addColorStop(1, 'rgba(255,80,10,0)');
      g.globalAlpha = a; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    function drawIdle(a) {
      const s = hero.s; if (s < 10 || a < .003) return;
      const scx = hero.x + .028 * s, scy = hero.y - .205 * s, br = (.82 + .18 * Math.sin(t * 1.9)) * (1 + rec * .9);
      // the screen: an amber CRT glow with a slow roll band
      g.save(); g.translate(scx, scy); g.rotate(.14); g.scale(1, .66);
      const r = .25 * s, gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, `rgba(255,186,96,${(.3 * a * br).toFixed(3)})`); gr.addColorStop(.45, `rgba(255,140,40,${(.13 * a * br).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,90,10,0)');
      g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(-r, -r, r * 2, r * 2);
      const yb = (((t * .42) % 1.5) - .75) * r;
      g.beginPath(); g.ellipse(0, 0, r * .62, r * .62, 0, 0, TAU); g.clip();
      g.globalAlpha = .1 * a * br; g.fillStyle = '#ffc070'; g.fillRect(-r, yb, r * 2, r * .07);
      g.restore();
      // a retro gauge above the screen: ticks, a sweeping read head, two tiny readouts
      g.save(); g.translate(scx, scy); g.rotate(.1);
      const Rg = .34 * s, n = 41, a0 = -Math.PI * .8, a1 = -Math.PI * .2, lw = Math.max(1, s * .0028);
      g.lineWidth = lw; g.strokeStyle = '#ffa040'; g.globalAlpha = .24 * a; g.beginPath();
      for (let i = 0; i < n; i++) { const an = a0 + (a1 - a0) * i / (n - 1), l = i % 5 === 0 ? .045 * s : .022 * s, c = Math.cos(an), sn = Math.sin(an); g.moveTo(Rg * c, Rg * sn); g.lineTo((Rg + l) * c, (Rg + l) * sn); }
      g.stroke();
      g.globalAlpha = .14 * a; g.beginPath(); g.arc(0, 0, Rg - .01 * s, a0, a1); g.stroke();
      const hu = .5 + .5 * Math.sin(t * .8 + Math.sin(t * .31) * 1.4), hi = hu * (n - 1);
      g.lineWidth = lw * 1.6;
      for (let i = Math.max(0, Math.floor(hi - 4)); i <= Math.min(n - 1, Math.ceil(hi + 4)); i++) {
        const an = a0 + (a1 - a0) * i / (n - 1), l = (i % 5 === 0 ? .045 : .022) * s + .012 * s, c = Math.cos(an), sn = Math.sin(an);
        g.globalAlpha = .85 * a * Math.exp(-Math.pow((i - hi) / 1.6, 2)); g.beginPath(); g.moveTo(Rg * c, Rg * sn); g.lineTo((Rg + l) * c, (Rg + l) * sn); g.stroke();
      }
      const fsz = Math.round(clamp(s * .019, 9, 12));
      g.font = `600 ${fsz}px "RTD Label", RTD, sans-serif`; g.fillStyle = '#ffae55'; g.textBaseline = 'middle';
      if ('letterSpacing' in g) g.letterSpacing = `${(fsz * .2).toFixed(1)}px`;
      const lx = Math.cos(a0) * (Rg + .075 * s), ly = Math.sin(a0) * (Rg + .075 * s), rx = Math.cos(a1) * (Rg + .075 * s), ry = Math.sin(a1) * (Rg + .075 * s);
      g.globalAlpha = .42 * a; g.textAlign = 'right'; g.fillText('TVA · TP', lx, ly);
      g.textAlign = 'left'; g.fillText(`T ${(hu * 99.9).toFixed(1).padStart(4, '0')}`, rx, ry);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.restore();
      // the first time round, a faint light traces a door to show the move
      if (!doors && !stroke.on && trailFade <= 0) {
        const ph = (t - 1.6) % 7;
        if (t > 1.6 && ph < 1.9) {
          const d = defaultDoor(), u = eInOut(ph / 1.55), al = .5 * a * (1 - sstep(1.55, 1.9, ph)) * sstep(0, .15, ph), hw = d.hw * .9, hh = d.hh * .9;
          g.lineWidth = 2; g.strokeStyle = '#ff9a3c';
          for (let j = 0; j < 14; j++) {
            const u0 = Math.max(0, u - .24 * (1 - j / 14)), u1 = Math.max(0, u - .24 * (1 - (j + 1) / 14));
            if (u1 <= u0) continue;
            const p0 = perim(d.cx, d.cy, hw, hh, u0), x0 = p0.x, y0 = p0.y, p1 = perim(d.cx, d.cy, hw, hh, u1);
            g.globalAlpha = al * (j + 1) / 14; g.beginPath(); g.moveTo(x0, y0); g.lineTo(p1.x, p1.y); g.stroke();
          }
          const hp = perim(d.cx, d.cy, hw, hh, u); dot(hp.x, hp.y, 14, al);
        }
      }
    }
    function render2D() {
      const k = cv.width / Math.max(1, W);
      const live = stroke.on && sN - s0 > 1, any = idleA > .003 || live || trailFade > 0 || snap || ring || (!gl && (U.on || pn || S.on));
      if (!any) { if (dirty2) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); dirty2 = false; } return; }
      dirty2 = true;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, cv.width, cv.height);
      g.setTransform(k, 0, 0, k, 0, 0); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
      if (!gl) fallback2D();
      drawIdle(idleA);
      if (live || trailFade > 0) {
        strokePath(sx, sy, s0, sN, st, stroke.src === 'hand' ? 3 : 4.5, live ? 1 : trailFade);
        if (live) {
          dot(sx[sN - 1], sy[sN - 1], 22 * clamp(Math.min(W, H) / 800, .7, 1.3), 1);
          if (isMarquee()) {
            g.setLineDash([7, 7]); g.lineDashOffset = -t * 40; g.lineWidth = 1.5; g.strokeStyle = '#ffb060'; g.globalAlpha = .55;
            g.strokeRect(Math.min(stroke.x0, stroke.cx), Math.min(stroke.y0, stroke.cy), Math.abs(stroke.cx - stroke.x0), Math.abs(stroke.cy - stroke.y0)); g.setLineDash([]);
          }
        }
      }
      if (snap) {
        const u = eInOut((t - snap.t0) / .26), d = snap.door, age = d ? t - d.t0 : 9;
        const al = d === door || (door && door.next === d) ? 1 - sstep(SEAM, SEAM + .3, age) : 0;
        if (al <= .003 || t - snap.t0 > 4) snap = null;
        else {
          const n = snap.n, xs = TX.subarray(0, n), ys = TY.subarray(0, n);
          for (let j = 0; j < n; j++) { xs[j] = lerp(snap.ox[j], snap.tx[j], u); ys[j] = lerp(snap.oy[j], snap.ty[j], u); }
          strokePath(xs, ys, 0, n, null, 0, al * (1 + .5 * (1 - u)));
          if (u >= 1) { const r = snap.rect; g.lineWidth = 1.6; g.strokeStyle = '#ffd09a'; g.globalAlpha = .5 * al * (.8 + .2 * Math.sin(t * 40)); g.strokeRect(r.cx - r.hw, r.cy - r.hh, r.hw * 2, r.hh * 2); }
        }
      }
      if (ring) {
        const u = (t - ring.t0) / 1.1;
        if (u >= 1) ring = null;
        else { g.lineWidth = 1.5 + 2 * (1 - u); g.strokeStyle = '#ffa850'; g.globalAlpha = .55 * Math.pow(1 - u, 2); g.beginPath(); g.ellipse(ring.x, ring.y, (.06 + .7 * eOutC(u)) * ring.s, (.04 + .5 * eOutC(u)) * ring.s, .12, 0, TAU); g.stroke(); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    const TX = new Float32Array(160), TY = new Float32Array(160);

    /* ---------- no-WebGL fallback: a simpler door, particles and card in 2D ---------- */
    function fallback2D() {
      if (U.on && U.hh > 1) {
        const { cx, cy, hw, hh } = U, r = Math.max(hh * 2.4, 10);
        let gr = g.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(255,120,30,${(.35 * Math.min(U.spill, 1.6)).toFixed(3)})`); gr.addColorStop(1, 'rgba(255,80,10,0)');
        g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        if (U.open > .01 && hw > 1) {
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = U.open;
          gr = g.createRadialGradient(cx, cy - hh * .12, 0, cx, cy, hh * 1.1); gr.addColorStop(0, '#fff1d6'); gr.addColorStop(.25, '#ffb04a'); gr.addColorStop(.6, '#e0560f'); gr.addColorStop(1, '#4a1404');
          g.fillStyle = gr; g.fillRect(cx - hw, cy - hh, hw * 2, hh * 2); g.globalCompositeOperation = 'lighter';
        }
        for (const [lw, colr, a] of [[18, '#ff5a10', .12], [6, '#ff9a3c', .45], [2, '#fff0d8', 1]]) { g.lineWidth = lw; g.strokeStyle = colr; g.globalAlpha = Math.min(1, a * U.glow); g.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2); }
        if (U.white > 0) { g.globalCompositeOperation = 'source-over'; g.globalAlpha = U.white; g.fillStyle = '#ffcc8c'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; }
      }
      for (let i = 0; i < pn; i++) { const q = i * 8; g.globalAlpha = Math.min(1, I[q + 5]); g.fillStyle = I[q + 6] > .8 ? '#fff0d0' : I[q + 6] > .55 ? '#ff9a3c' : '#c8400c'; g.beginPath(); g.arc(I[q], I[q + 1], Math.max(.8, I[q + 4]), 0, TAU); g.fill(); }
      if (S.on) { g.globalCompositeOperation = 'source-over'; g.globalAlpha = S.a * Math.max(S.black, .001); const h2 = H * S.sqY, w2 = W * S.sqX; g.drawImage(card, (W - w2) / 2, (H - h2) / 2, w2, h2); g.globalCompositeOperation = 'lighter'; }
    }

    /* ---------- GL render ---------- */
    function renderGL() {
      if (!gl || gl.isContextLost()) return;
      const idleOn = idleA > .003 && hero.s > 10;
      const doorOn = U.on && !(S.on && S.a >= 1);
      if (!doorOn && !idleOn && !pn && !S.on) { if (glDirty) { gl.viewport(0, 0, gcv.width, gcv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); glDirty = false; } return; }
      glDirty = true;
      const cw = gcv.width, ch = gcv.height, K = cw / Math.max(1, W);
      gl.viewport(0, 0, cw, ch); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (doorOn || idleOn) {
        gl.disable(gl.BLEND);
        if (!doorOn) { const r = hero.s * .85; gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor((hero.x - r) * K), Math.floor(ch - (hero.y + r) * K), Math.ceil(r * 2 * K), Math.ceil(r * 2 * K)); }
        const { p, u } = G.door; gl.useProgram(p);
        gl.uniform2f(u.uRes, cw, ch); gl.uniform2f(u.uView, W, H); gl.uniform1f(u.uK, K); gl.uniform1f(u.uT, t % 1000);
        gl.uniform4f(u.uDoor, doorOn ? U.cx : 0, doorOn ? U.cy : 0, doorOn ? U.hw : 0, doorOn ? U.hh : 0);
        gl.uniform4f(u.uP, U.open, U.glow, U.spill, U.flick); gl.uniform4f(u.uQ, U.rush, U.white, U.flare, U.seam);
        const ga = ghostReady ? (.24 + .1 * Math.sin(t * .7)) * U.open * (1 - U.rush) : 0;
        gl.uniform4f(u.uPh, phD % 500, phS % 500, ga, .55 + .04 * Math.sin(t * .23));
        gl.uniform4f(u.uIdle, hero.x, hero.y, Math.max(1, hero.s * .62), idleOn ? idleA : 0);
        gl.uniform1f(u.uVidAmt, vidAmt); gl.uniform1f(u.uVidAsp, vid && vid.videoHeight ? vid.videoWidth / vid.videoHeight : 16 / 9);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.tGhost); gl.uniform1i(u.uGhost, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.tVid); gl.uniform1i(u.uVid, 1);
        gl.bindVertexArray(G.vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }
      if (pn) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(G.part.p); gl.uniform2f(G.part.u.uView, W, H);
        gl.bindVertexArray(G.vaoPart); gl.bindBuffer(gl.ARRAY_BUFFER, G.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, I, 0, pn * 8);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pn);
      }
      if (S.on) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.activeTexture(gl.TEXTURE2); upload(G.tCard, card, true);
        const { p, u } = G.slip; gl.useProgram(p);
        gl.uniform2f(u.uRes, cw, ch); gl.uniform1f(u.uK, K); gl.uniform1f(u.uT, t % 1000); gl.uniform1f(u.uA, S.a);
        gl.uniform1f(u.uSplit, S.split); gl.uniform1f(u.uTear, S.tear); gl.uniform1f(u.uSqY, S.sqY); gl.uniform1f(u.uSqX, S.sqX);
        gl.uniform1f(u.uOff, S.off); gl.uniform1f(u.uBlack, S.black); gl.uniform1f(u.uSeed, S.seed); gl.uniform1i(u.uCard, 2);
        gl.bindVertexArray(G.vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.activeTexture(gl.TEXTURE0);
    }

    /* ---------- the instance ---------- */
    return {
      frame(dt, input) {
        if (dead) return;
        dt = Math.min(Math.max(+dt || 0, 0), .05); t += dt;
        W = host.W; H = host.H; SC = clamp(Math.min(W, H) / 850, .55, 1.3);
        const h = host.hero(); hero.x = h && +h.x || 0; hero.y = h && +h.y || 0; hero.s = h && +h.s || 0;
        if (input && input.src) lastSrc = input.src;
        if (releasing) { fade = Math.max(0, fade - dt / .45); const o = fade.toFixed(3); gcv.style.opacity = o; cv.style.opacity = o; }
        handleInput(input, dt);
        updateDoor(); updateStep(); spawners(dt); stepParticles(dt);
        phD += dt * (.5 + U.rush * 6); phS += dt * (.22 + U.rush * 1.5);
        idleA += ((!door && !step && hero.s > 10 && !releasing ? 1 : 0) - idleA) * (1 - Math.exp(-dt * 3));
        rec += ((stroke.on ? 1 : 0) - rec) * (1 - Math.exp(-dt * 8));
        if (trailFade > 0) trailFade = Math.max(0, trailFade - dt / .5);
        if (hintBack && t > hintT) { hintBack = false; host.hint(door && door.split && !step ? doorHint() : null); }
        if (vidOn && vid) {
          const dur = vid.duration || 0;
          vidAmt = door && !step ? .5 * (1 - (dur ? sstep(dur - .6, dur, vid.currentTime) : 0)) * U.open : 0;
          if (gl && vidAmt > .001 && vid.readyState >= 2) { try { upload(G.tVid, vid, false); } catch { vidAmt = 0; } }
          if (!door || vid.ended) { vidOn = false; vidAmt = 0; }
        }
        renderGL(); render2D();
      },
      event(ev) {
        if (dead || releasing || !ev) return false;
        switch (ev.type) {
          case 'spread': if (!door && !step) { openDefault(); return true; } return false;
          case 'push': if (door && door.st !== 'close' && !step) { requestStep(); return true; } return false;
          case 'tap': case 'pinch': if (doorHit(+ev.x, +ev.y)) { requestStep(); return true; } return false;
          case 'back': if (!ev.repeat && door && door.st === 'open' && !step) { closeDoor(false); return true; } return false;
          default: return false;
        }
      },
      trigger() {
        if (dead || releasing || step) return;
        if (door && door.st !== 'close') { if (door.act !== undefined) door.act = t; requestStep(); return; }
        openDefault();
      },
      keepOpen() { return !!step; },
      resize(w, h) { W = w; H = h; },
      release() {
        releasing = true; stroke.on = false;
        if (step) { host.cinematic(false); host.heroHide(0); }
        if (vid && vidOn) { try { vid.pause(); } catch {} }
        return 500;
      },
      destroy() {
        if (dead) return; dead = true;
        if (vid && vidOn) { try { vid.pause(); } catch {} }
        vidOn = false; vid = null;
        if (font) { try { document.fonts.delete(font); } catch {} font = null; }
        if (gl && G) {
          try {
            gl.deleteProgram(G.door.p); gl.deleteProgram(G.part.p); gl.deleteProgram(G.slip.p);
            gl.deleteVertexArray(G.vaoFull); gl.deleteVertexArray(G.vaoPart); gl.deleteBuffer(G.qb); gl.deleteBuffer(G.ib);
            gl.deleteTexture(G.tGhost); gl.deleteTexture(G.tVid); gl.deleteTexture(G.tCard);
            const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
          } catch {}
        }
        gl = null; G = null; imgs.clear(); card.width = card.height = 1; pn = 0;
      },
    };
  },
};
