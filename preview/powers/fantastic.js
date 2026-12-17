// Road to Doomsday v5 · power: "Four Powers" (artifact ff: The Fantastic Four: First Steps, the Fantastic Four emblem).
//
// One power per member, each on a natural move (pointer equivalents in brackets):
//   Human Torch       point and move: a roaring flame trail off the fingertip [move]; throw: a fireball [fling].
//   Invisible Woman   open-palm push: a refractive force-field bubble that shoves the air aside [tap].
//   Mister Fantastic  pinch and drag: the emblem stretches out to your hand, then snaps back [drag].
//   The Thing         fist (clench, then push): "It's clobberin' time!", the screen cracks [hold, release].
// The "Use powers" button cycles the four, one per press.
//
// Rendering: one WebGL2 layer. Fire, smoke and dust are splatted into a half-resolution float buffer, then composited
// full screen with scrolling turbulence, flame-tongue erosion, a blackbody ramp and mip bloom. Embers are
// motion-blurred streaks, rock debris is faceted lit chunks flying toward the camera, the force field is a fresnel /
// dispersion rim with caustic filaments, and the stretched emblem is a warped mesh of the artifact render. A 2D
// layer holds the fractures, and a DOM lens (backdrop-filter displacement) really refracts the page inside the field.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ART_URL = new URL('../media/artifacts/ff.webp', import.meta.url).href;

export default {
  name: 'Four Powers',
  label: 'Use powers',
  hint: { hand: 'Point to burn, push to shield, fist to smash', pointer: 'Move, drag, tap, fling, hold', touch: 'Drag, tap, fling, hold' },
  sfx: ['flame-whoosh', 'forcefield', 'stretch', 'rock-crunch', 'impact'],
  create(host) { return createFour(host); },
};

/* ================================================================================================================ */
/* Shaders                                                                                                          */
/* ================================================================================================================ */

const NDC = `vec4 ndc(vec2 p, vec2 view) { return vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0); }`;

// heat / smoke / dust splats into the field buffer (additive)
const BLOB_VS = `#version 300 es
layout(location=0) in vec2 a_q;
layout(location=1) in vec4 a_p;    // x, y (css px), radius, seed
layout(location=2) in vec3 a_c;    // heat, smoke, dust
uniform vec2 u_view;
out vec2 v_q; out vec3 v_c; out float v_s;
${NDC}
void main() { v_q = a_q; v_c = a_c; v_s = a_p.w; gl_Position = ndc(a_p.xy + a_q * a_p.z, u_view); }`;
const BLOB_FS = `#version 300 es
precision highp float;
uniform sampler2D u_noise; uniform float u_gain;
in vec2 v_q; in vec3 v_c; in float v_s; out vec4 o;
void main() {
  float r2 = dot(v_q, v_q); if (r2 > 1.0) discard;
  float g = max(exp(-r2 * 3.2) - 0.04, 0.0);
  float n = texture(u_noise, v_q * 0.17 + vec2(v_s, v_s * 1.7)).r;
  g *= 0.35 + 1.3 * n;
  o = vec4(v_c * (g * u_gain), 0.0);
}`;

const QUAD_VS = `#version 300 es
layout(location=0) in vec2 a_q; out vec2 v_uv;
void main() { v_uv = a_q * 0.5 + 0.5; gl_Position = vec4(a_q, 0.0, 1.0); }`;

// the field buffer -> fire, smoke and dust on screen
const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex; uniform sampler2D u_noise;
uniform vec2 u_view; uniform float u_t, u_k, u_gain, u_fade;
in vec2 v_uv; out vec4 o;
void main() {
  vec2 px = vec2(v_uv.x, 1.0 - v_uv.y) * u_view;
  vec2 q = px / u_k;
  float ig = 1.0 / u_gain;
  vec4 n1 = texture(u_noise, q * 0.19 + vec2(0.0, u_t * 0.31));
  vec4 n2 = texture(u_noise, q * 0.43 + vec2(0.37, u_t * 0.74));
  vec2 off = ((n1.rg - 0.5) * 0.85 + (n2.ba - 0.5) * 0.6) * u_k * 0.55;
  float h = texture(u_tex, v_uv + vec2(off.x, -off.y) / u_view).r * ig;
  float e = texture(u_noise, q * vec2(0.34, 0.2) + vec2(0.61, u_t * 0.9)).g * 0.62 + n2.r * 0.38;
  float hf = h * smoothstep(0.12, 0.56, e * 0.85 + min(h, 2.5) * 0.3);
  vec3 fire = (1.0 - exp(-hf * vec3(2.6, 1.02, 0.36) * 1.25)) * smoothstep(0.0, 0.08, hf);
  float b1 = textureLod(u_tex, v_uv, 2.5).r, b2 = textureLod(u_tex, v_uv, 4.5).r;
  vec3 glow = vec3(1.0, 0.33, 0.07) * (b1 * 0.2 + b2 * 0.45) * ig;
  vec2 offS = (n1.ba - 0.5) * u_k * 0.9;
  vec2 sd = texture(u_tex, v_uv + vec2(offS.x, -offS.y) / u_view).gb * ig;
  float smA = clamp((1.0 - exp(-sd.x * 1.15)) * (0.55 + 0.6 * n2.g), 0.0, 0.92);
  float duA = clamp((1.0 - exp(-sd.y * 1.35)) * (0.62 + 0.55 * n1.b), 0.0, 0.95);
  vec3 smC = vec3(0.12, 0.112, 0.108) + glow * 0.8;
  vec3 duC = vec3(0.56, 0.44, 0.33) * (0.68 + 0.6 * n1.r) + glow * 0.5;
  vec3 rgb = duC * duA; float a = duA;
  rgb = smC * smA + rgb * (1.0 - smA); a = smA + a * (1.0 - smA);
  rgb = rgb * (1.0 - clamp(hf * 0.5, 0.0, 0.8)) + fire + glow;
  a = clamp(a + max(fire.r, max(fire.g, fire.b)) * 0.2, 0.0, 1.0);
  o = vec4(rgb, a) * u_fade;
}`;

// embers, sparks, motes: motion-blurred capsules (additive)
const SPARK_VS = `#version 300 es
layout(location=0) in vec2 a_q;
layout(location=1) in vec4 a_seg;  // head xy, tail xy
layout(location=2) in vec4 a_d;    // width, alpha, temperature, mode
uniform vec2 u_view;
out vec2 v_p; out float v_L; out vec4 v_d;
${NDC}
void main() {
  vec2 h = a_seg.xy, t = a_seg.zw, d = h - t; float L = length(d);
  vec2 dir = L > 0.01 ? d / L : vec2(1.0, 0.0), nr = vec2(-dir.y, dir.x);
  float w = max(a_d.x, 0.35) * 2.5;
  float al = a_q.x * 0.5 + 0.5;
  vec2 p = mix(t - dir * w, h + dir * w, al) + nr * a_q.y * w;
  v_p = vec2(mix(-w, L + w, al), a_q.y * w); v_L = L; v_d = a_d;
  gl_Position = ndc(p, u_view);
}`;
const SPARK_FS = `#version 300 es
precision highp float;
uniform float u_fade;
in vec2 v_p; in float v_L; in vec4 v_d; out vec4 o;
void main() {
  float w = max(v_d.x, 0.35);
  float dx = v_p.x - clamp(v_p.x, 0.0, v_L);
  float d = length(vec2(dx, v_p.y)) / w;
  float I = (exp(-d * d * 2.4) + exp(-d * 1.5) * 0.22) * v_d.y * (w / (w + v_L * 0.07));
  vec3 c;
  if (v_d.w < 0.5) c = 1.0 - exp(-v_d.z * vec3(2.7, 1.1, 0.42));          // ember: blackbody
  else if (v_d.w < 1.5) c = vec3(0.6, 0.73, 1.0) * (0.55 + 0.45 * v_d.z);  // force-field mote
  else c = vec3(1.0, 0.62, 0.32) * v_d.z;                                  // rock grit
  o = vec4(c * I * u_fade, 0.0);
}`;

// rock debris: faceted, bevelled chunks lit from the upper left
const ROCK_VS = `#version 300 es
layout(location=0) in vec2 a_q;
layout(location=1) in vec4 a_a;    // x, y, radius, rotation
layout(location=2) in vec4 a_b;    // seed, heat, alpha, stretch
uniform vec2 u_view;
out vec2 v_q; out vec4 v_b; out float v_rot;
${NDC}
void main() {
  float c = cos(a_a.w), s = sin(a_a.w);
  vec2 q = a_q * 1.04;
  v_q = q; v_b = a_b; v_rot = a_a.w;
  gl_Position = ndc(a_a.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y) * a_a.z, u_view);
}`;
const ROCK_FS = `#version 300 es
precision highp float;
uniform sampler2D u_noise; uniform float u_fade;
in vec2 v_q; in vec4 v_b; in float v_rot; out vec4 o;
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float seed = v_b.x, d = -1e3; vec2 fn = vec2(0.0);
  for (int k = 0; k < 7; k++) {
    float fk = float(k);
    float a = (fk + 0.3 + 0.55 * h1(seed * 7.13 + fk * 1.91)) * 0.8975979;
    vec2 n = vec2(cos(a), sin(a));
    float dk = dot(v_q, n) - (0.6 + 0.34 * h1(seed * 3.71 + fk * 5.37));
    if (dk > d) { d = dk; fn = n; }
  }
  float aa = fwidth(d) * 1.2;
  float a = 1.0 - smoothstep(-aa, aa, d);
  if (a <= 0.0) discard;
  float bev = smoothstep(0.0, 0.24, -d);
  vec4 nz = texture(u_noise, v_q * 0.33 + seed * 0.37);
  vec4 nf = texture(u_noise, v_q * 1.1 + seed * 0.71);
  vec3 N = normalize(vec3(fn * (1.0 - bev) * 1.6 + (nz.rg - 0.5) * 1.2 + (nf.ba - 0.5) * 0.9, 0.48 + bev * 0.8));
  float c = cos(v_rot), s = sin(v_rot);
  vec2 Ls = vec2(-0.55, -0.68);
  vec3 L = normalize(vec3(c * Ls.x + s * Ls.y, -s * Ls.x + c * Ls.y, 0.62));
  float dif = max(dot(N, L), 0.0);
  float cr = smoothstep(0.06, 0.0, abs(nz.b - 0.5)) * 0.5 + smoothstep(0.3, 0.15, nf.r) * 0.35;
  vec3 alb = mix(vec3(0.32, 0.15, 0.065), vec3(0.7, 0.39, 0.19), smoothstep(0.2, 0.8, nz.a * 0.7 + nf.g * 0.3)) * (1.0 - cr);
  float ao = 0.55 + 0.45 * bev;
  vec3 col = alb * (0.1 + 1.35 * dif) * ao + vec3(1.0, 0.84, 0.68) * pow(dif, 10.0) * 0.18 * nf.a;
  col += vec3(1.0, 0.42, 0.08) * v_b.y * (0.3 + 0.7 * (1.0 - bev));
  a *= v_b.z * u_fade;
  o = vec4(col * a, a);
}`;

// Invisible Woman's force field: wobbling sphere, dispersed fresnel rim, caustic filaments, highlight, forming ring
const FIELD_VS = `#version 300 es
layout(location=0) in vec2 a_q;
uniform vec2 u_view; uniform vec4 u_b;   // cx, cy, R, alpha
out vec2 v_d;
${NDC}
void main() { vec2 d = a_q * u_b.z * 1.5; v_d = d; gl_Position = ndc(u_b.xy + d, u_view); }`;
const FIELD_FS = `#version 300 es
precision highp float;
uniform sampler2D u_noise;
uniform vec4 u_b;     // cx, cy, R, alpha
uniform vec4 u_w;     // a2, phase2, a3, forming-ring progress
uniform vec3 u_tm;    // time, seed, strength of the interior (0 = rim-only aura)
in vec2 v_d; out vec4 o;
void main() {
  float r = length(v_d), ang = atan(v_d.y, v_d.x), t = u_tm.x;
  float wob = 1.0 + u_w.x * cos(2.0 * (ang - u_w.y)) + u_w.z * cos(3.0 * ang + t * 2.3 + u_tm.y) + 0.006 * sin(7.0 * ang - t * 4.0);
  float Rw = u_b.z * wob, x = r / Rw, px = 1.0 / Rw;
  float inside = 1.0 - smoothstep(1.0 - px, 1.0 + px, x);
  float z = sqrt(max(0.0, 1.0 - x * x));
  float fres = pow(1.0 - z, 3.0) * inside;
  float wr = max(2.0 * px, 0.009);
  vec3 rim = vec3(exp(-pow((x - 1.0 + 0.2 * wr) / wr, 2.0)),
                  exp(-pow((x - 1.0 + 1.0 * wr) / (wr * 1.25), 2.0)),
                  exp(-pow((x - 1.0 + 2.0 * wr) / (wr * 1.6), 2.0)));
  vec2 sp = v_d / Rw;
  vec2 suv = sp / (1.0 + z) * 1.3 + u_tm.y;
  float n = texture(u_noise, suv * 0.9 + vec2(t * 0.05, -t * 0.035)).r * 0.62 + texture(u_noise, suv * 2.1 - vec2(t * 0.08, t * 0.05)).g * 0.38;
  float fil = pow(1.0 - abs(n * 2.0 - 1.0), 22.0);
  float shim = fil * (0.04 + 0.96 * fres) * inside * u_tm.z;
  float arc = smoothstep(0.16, 0.0, abs(length(sp - vec2(0.05, 0.06)) - 0.8)) * smoothstep(-0.3, -0.85, dot(normalize(sp + 1e-4), vec2(0.7071)));
  vec2 hp = sp - vec2(-0.4, -0.46);
  float hl = exp(-dot(hp, hp) / 0.005) * 0.7;
  float rr = u_w.w * 1.3;
  float ring = exp(-pow((x - rr) / 0.03, 2.0)) * (1.0 - u_w.w) * smoothstep(0.0, 0.06, u_w.w);
  vec3 col = rim * vec3(0.64, 0.68, 1.0) * 0.95
           + vec3(0.55, 0.68, 1.0) * shim * 0.4
           + vec3(0.86, 0.9, 1.0) * (arc * 0.26 + hl * inside) * u_tm.z
           + vec3(0.62, 0.76, 1.0) * ring * 0.75
           + vec3(0.32, 0.38, 1.0) * fres * 0.32 + vec3(0.28, 0.34, 0.95) * 0.022 * inside * u_tm.z;
  float a = inside * (0.025 + fres * 0.07) * u_tm.z;
  o = vec4(col, a) * u_b.w;
}`;

// Mister Fantastic: the emblem as a rubber sheet (a grid mesh warped toward the hand)
const GHOST_VS = `#version 300 es
layout(location=0) in vec2 a_uv;
uniform vec2 u_view;
uniform vec4 u_hero;   // cx, cy, plane side, alpha
uniform vec4 u_g;      // anchor xy, pull xy
uniform vec4 u_g2;     // dir xy, longitudinal falloff, lateral falloff
uniform float u_thin;
out vec2 v_uv; out float v_str;
${NDC}
void main() {
  vec2 p = u_hero.xy + (a_uv - 0.5) * u_hero.z;
  vec2 rel = p - u_g.xy, dir = u_g2.xy, perp = vec2(-dir.y, dir.x);
  float along = dot(rel, dir), across = dot(rel, perp);
  float lon = along >= 0.0 ? 1.0 : exp(-pow(along / u_g2.z, 2.0));
  float lat = exp(-pow(across / u_g2.w, 2.0));
  float w = lon * lat;
  float P = length(u_g.zw);
  float neck = 4.0 * w * (1.0 - w);
  float thin = u_thin * neck * clamp(P / (u_g2.z * 1.4), 0.0, 1.0);
  vec2 q = p + u_g.zw * w - perp * across * thin;
  v_uv = a_uv; v_str = neck * clamp(P / u_g2.z * 0.6, 0.0, 1.0);
  gl_Position = ndc(q, u_view);
}`;
const GHOST_FS = `#version 300 es
precision highp float;
uniform sampler2D u_img; uniform vec4 u_hero; uniform float u_t;
in vec2 v_uv; in float v_str; out vec4 o;
void main() {
  vec2 c2 = v_uv - 0.5; float r = length(c2) * 2.0;
  float mask = 1.0 - smoothstep(0.8, 0.995, r);
  vec3 col = texture(u_img, v_uv).rgb;
  float mx = max(col.r, max(col.g, col.b));
  float a = smoothstep(0.03, 0.2, mx) * mask;
  col *= smoothstep(0.012, 0.05, mx) * mask;
  float s = clamp(v_str, 0.0, 1.0);
  vec3 tint = vec3(0.3, 0.55, 1.0);
  col = mix(col, col * vec3(0.9, 0.97, 1.1), s * 0.35) + tint * s * s * 0.12 * a;
  float sheen = pow(max(0.0, sin((c2.x * 0.8 - c2.y * 0.6) * 9.0 - u_t * 1.4)), 12.0);
  col += vec3(1.0, 0.95, 0.85) * sheen * s * 0.3 * a;
  o = vec4(col, a) * u_hero.w;
}`;

/* ================================================================================================================ */
/* Helpers                                                                                                          */
/* ================================================================================================================ */

function hash3(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function vnoise(x, y, per, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const i0 = ((ix % per) + per) % per, i1 = (i0 + 1) % per, j0 = ((iy % per) + per) % per, j1 = (j0 + 1) % per;
  const a = hash3(i0, j0, seed), b = hash3(i1, j0, seed), c = hash3(i0, j1, seed), d = hash3(i1, j1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
// a tileable fbm noise texture, 4 independent channels
function noiseData(n) {
  const out = new Uint8Array(n * n * 4);
  for (let c = 0; c < 4; c++) {
    const seed = 17 + c * 101;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0, a = 0.5, nm = 0;
      for (let o = 0; o < 4; o++) { const per = 4 << o; s += a * vnoise(x / n * per, y / n * per, per, seed + o * 31); nm += a; a *= 0.5; }
      out[(y * n + x) * 4 + c] = clamp(Math.round(((s / nm - 0.5) * 1.7 + 0.5) * 255), 0, 255);
    }
  }
  return out;
}
// the force field's refraction map: a sphere lens (R = x offset, G = y offset, 128 = none)
function lensMapURL(n) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), im = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1, r = Math.hypot(u, v);
    let dx = 0, dy = 0;
    if (r < 1) { const z = Math.sqrt(1 - r * r), k = 0.1 + 0.9 * Math.pow(1 - z, 1.5); dx = -u * k; dy = -v * k; }
    const o = (j * n + i) * 4;
    im.data[o] = Math.round(128 + dx * 127); im.data[o + 1] = Math.round(128 + dy * 127); im.data[o + 2] = 128; im.data[o + 3] = 255;
  }
  x.putImageData(im, 0, 0); return c.toDataURL('image/png');
}

/* ================================================================================================================ */
/* The power                                                                                                        */
/* ================================================================================================================ */

function createFour(host) {
  const mobile = !!host.mobile, reduced = !!host.reduced;
  // stacking (bottom -> top): refraction lens (DOM), fractures (2D), everything else (WebGL)
  const lensRoot = host.dom('over');
  const cvC = host.layer({ z: 'over' });
  const glDpr = Math.min(host.dpr, mobile ? 1.25 : 1.5);
  const cvG = host.layer({ z: 'over', dpr: glDpr });
  const c2 = cvC.getContext('2d');
  let gl = null;
  try { gl = cvG.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }); } catch { gl = null; }

  let W = host.W, H = host.H, S = Math.min(W, H);
  let T = 0, closing = false, fade = 1, dead = false, said = {}, cyc = 0;
  let hero = host.hero();
  const sfx = (name, o) => { try { return host.sfx(name, o); } catch { return null; } };
  const pan = (x) => clamp(x / W * 2 - 1, -1, 1) * 0.6;
  function say(key, text, force) {
    const now = host.now();
    if (!force && said[key] && now - said[key] < 9000) return;
    said[key] = now; host.say(text, 1700);
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Particle pools (flat typed arrays, compacted in place; no per-frame allocation)                              */
  /* ------------------------------------------------------------------------------------------------------------ */

  // blobs: heat / smoke / dust splats
  const BMAX = mobile ? 2600 : 5600, BS = 16;
  const B = new Float32Array(BMAX * BS), BI = new Float32Array(BMAX * 7);
  let bn = 0;
  function blob(x, y, vx, vy, life, r0, r1, h, sm, du, drag, buoy, turb) {
    if (bn >= BMAX) return;
    const o = bn++ * BS;
    B[o] = x; B[o + 1] = y; B[o + 2] = vx; B[o + 3] = vy; B[o + 4] = 0; B[o + 5] = life; B[o + 6] = r0; B[o + 7] = r1;
    B[o + 8] = h; B[o + 9] = sm; B[o + 10] = du; B[o + 11] = drag; B[o + 12] = buoy; B[o + 13] = Math.random() * 64; B[o + 14] = turb;
  }
  // sparks: embers (mode 0), force-field motes (1), rock grit (2)
  const SMAX = mobile ? 1000 : 2000, SS = 12;
  const SP = new Float32Array(SMAX * SS), SI = new Float32Array(SMAX * 8);
  let sn = 0;
  function spark(x, y, vx, vy, life, size, temp, mode, drag, grav, alpha = 1) {
    if (sn >= SMAX) return;
    const o = sn++ * SS;
    SP[o] = x; SP[o + 1] = y; SP[o + 2] = vx; SP[o + 3] = vy; SP[o + 4] = 0; SP[o + 5] = life; SP[o + 6] = size; SP[o + 7] = temp;
    SP[o + 8] = mode; SP[o + 9] = drag; SP[o + 10] = grav; SP[o + 11] = alpha;
  }
  // rocks: 3D chunks (z toward the camera)
  const RMAX = 180, RS = 14;
  const RK = new Float32Array(RMAX * RS), RI = new Float32Array(RMAX * 8);
  let rn = 0;
  function rock(x, y, z, vx, vy, vz, size, life, heat) {
    if (rn >= RMAX) return;
    const o = rn++ * RS;
    RK[o] = x; RK[o + 1] = y; RK[o + 2] = z; RK[o + 3] = vx; RK[o + 4] = vy; RK[o + 5] = vz; RK[o + 6] = rnd(0, TAU); RK[o + 7] = rnd(-11, 11);
    RK[o + 8] = size; RK[o + 9] = rnd(0, 97); RK[o + 10] = 0; RK[o + 11] = life; RK[o + 12] = heat;
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* WebGL resources                                                                                              */
  /* ------------------------------------------------------------------------------------------------------------ */

  const G = {};
  if (gl) {
    try { initGL(); } catch (e) { console.warn('fantastic: webgl init failed', e); gl = null; }
  }
  function compile(vs, fs) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); gl.deleteShader(a); gl.deleteShader(b);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function instVAO(inst, layout, stride) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (const [loc, size, off] of layout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null); return vao;
  }
  function initGL() {
    G.cbf = !!gl.getExtension('EXT_color_buffer_float');
    G.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    G.blob = compile(BLOB_VS, BLOB_FS); G.comp = compile(QUAD_VS, COMP_FS); G.spark = compile(SPARK_VS, SPARK_FS);
    G.rock = compile(ROCK_VS, ROCK_FS); G.field = compile(FIELD_VS, FIELD_FS); G.ghost = compile(GHOST_VS, GHOST_FS);
    G.bBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.bBuf); gl.bufferData(gl.ARRAY_BUFFER, BI.byteLength, gl.DYNAMIC_DRAW);
    G.sBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.sBuf); gl.bufferData(gl.ARRAY_BUFFER, SI.byteLength, gl.DYNAMIC_DRAW);
    G.rBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.rBuf); gl.bufferData(gl.ARRAY_BUFFER, RI.byteLength, gl.DYNAMIC_DRAW);
    G.bVAO = instVAO(G.bBuf, [[1, 4, 0], [2, 3, 4]], 7);
    G.sVAO = instVAO(G.sBuf, [[1, 4, 0], [2, 4, 4]], 8);
    G.rVAO = instVAO(G.rBuf, [[1, 4, 0], [2, 4, 4]], 8);
    G.qVAO = gl.createVertexArray(); gl.bindVertexArray(G.qVAO); gl.bindBuffer(gl.ARRAY_BUFFER, G.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    // the stretch mesh
    const N = 56, verts = new Float32Array((N + 1) * (N + 1) * 2), idx = new Uint16Array(N * N * 6);
    for (let j = 0, k = 0; j <= N; j++) for (let i = 0; i <= N; i++) { verts[k++] = i / N; verts[k++] = j / N; }
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.set([a, b, c, b, d, c], k); k += 6; }
    G.gCount = idx.length;
    G.gVAO = gl.createVertexArray(); gl.bindVertexArray(G.gVAO);
    G.gBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.gBuf); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    G.gIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.gIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    // noise
    const NN = 128;
    G.noise = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.noise);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NN, NN, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseData(NN));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    // artifact image for the stretch
    G.img = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, G.img);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    G.imgOk = false;
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    im.onload = () => {
      if (dead || !gl) return;
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, G.img);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D); G.imgOk = true;
    };
    im.src = ART_URL;
    gl.activeTexture(gl.TEXTURE0);
    G.fbW = 0; G.fbH = 0;
  }
  // the half-resolution field buffer (float if possible; RGBA8 with a gain otherwise)
  function ensureFB() {
    const w = Math.max(4, Math.round(cvG.width / 2)), h = Math.max(4, Math.round(cvG.height / 2));
    if (w === G.fbW && h === G.fbH && G.fb) return;
    if (G.fb) { gl.deleteFramebuffer(G.fb); gl.deleteTexture(G.fbTex); }
    const tryMake = (f) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
      if (f) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteFramebuffer(fb); gl.deleteTexture(t); return null; }
      return { fb, t };
    };
    let r = G.cbf ? tryMake(true) : null; G.gain = 1;
    if (!r) { r = tryMake(false); G.gain = 0.3; }
    G.fb = r ? r.fb : null; G.fbTex = r ? r.t : null; G.fbW = w; G.fbH = h;
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Force-field refraction lens (DOM: backdrop-filter with an SVG displacement map; Chromium refracts for real,  */
  /* other engines get a soft lensing brighten)                                                                    */
  /* ------------------------------------------------------------------------------------------------------------ */

  const SVGNS = 'http://www.w3.org/2000/svg';
  const lensUid = 'ffl' + Math.random().toString(36).slice(2, 8);
  const lensURL = lensMapURL(mobile ? 160 : 224);
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  lensRoot.append(svg);
  const lenses = [0, 1, 2].map((i) => {
    const id = lensUid + i;
    const f = document.createElementNS(SVGNS, 'filter');
    const at = (el, o) => { for (const k in o) el.setAttribute(k, String(o[k])); return el; };
    at(f, { id, x: 0, y: 0, width: 100, height: 100, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    const im = at(document.createElementNS(SVGNS, 'feImage'), { href: lensURL, x: 0, y: 0, width: 100, height: 100, preserveAspectRatio: 'none', result: 'm' });
    im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', lensURL);
    const dm = at(document.createElementNS(SVGNS, 'feDisplacementMap'), { in: 'SourceGraphic', in2: 'm', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G' });
    f.append(im, dm); svg.append(f);
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:100px;border-radius:50%;pointer-events:none;opacity:0;visibility:hidden';
    d.style.backdropFilter = 'brightness(1.12) saturate(1.3)';
    d.style.backdropFilter = `url(#${id}) brightness(1.07) saturate(1.2)`;
    d.style.webkitBackdropFilter = 'brightness(1.12) saturate(1.3)';
    lensRoot.append(d);
    return { d, f, im, dm, busy: false, w: -1, h: -1 };
  });
  function lensSet(L, x, y, rx, ry, scale, alpha) {
    const w = Math.max(2, Math.round(rx * 2)), h = Math.max(2, Math.round(ry * 2));
    if (w !== L.w || h !== L.h) {
      L.w = w; L.h = h;
      L.d.style.width = w + 'px'; L.d.style.height = h + 'px';
      L.f.setAttribute('width', w); L.f.setAttribute('height', h); L.im.setAttribute('width', w); L.im.setAttribute('height', h);
    }
    L.d.style.transform = `translate3d(${(x - w / 2).toFixed(1)}px,${(y - h / 2).toFixed(1)}px,0)`;
    L.dm.setAttribute('scale', scale.toFixed(1));
    L.d.style.opacity = alpha.toFixed(3); L.d.style.visibility = alpha > 0.002 ? 'visible' : 'hidden';
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* State                                                                                                         */
  /* ------------------------------------------------------------------------------------------------------------ */

  const fireballs = [];                  // {x, y, vx, vy, age, dist, maxDist, r}
  const bubbles = [];                    // {x, y, R, v, Rmax, age, life, seed, p2, lens, motes}
  const aura = { a: 0, x: 0, y: 0, r: 0 }; // open-palm shimmer (hand affordance)
  const st = { mode: 0, ax: 0, ay: 0, gx: 0, gy: 0, px: 0, py: 0, vx: 0, vy: 0, reach: 0, dx: 1, dy: 0, show: 0, hid: false, demo: null };
  const ch = { on: false, x: 0, y: 0, t: 0, src: '', spin: 0, shake: 0 };
  const cracks = [];                     // fracture sets
  const demo = { flame: null, clob: null };
  const fl = { on: false, lastX: 0, lastY: 0, has: false, moveT: -9, offT: -9, whooshT: -9, ign: 0, speed: 0 };
  let lastSmash = -9, lastPushT = -9, armT = -9, idleT = 0, capR = null, capT = -9, lastInputSrc = null, downPrev = false;
  let ptrDown = { on: false, x0: 0, y0: 0, held: false, moved: false };

  const noSelect = (e) => { const t = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement; if (!t || !t.closest?.('.art-cap,input,textarea')) e.preventDefault(); };
  document.addEventListener('selectstart', noSelect);

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Human Torch                                                                                                   */
  /* ------------------------------------------------------------------------------------------------------------ */

  // emit flame along the segment (x0,y0) -> (x1,y1) this frame. sz: flame radius (px). speed: px/s.
  function emitFlame(x0, y0, x1, y1, dt, speed, sz, persist = 1) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const sp = Math.min(speed / 1400, 1.6);
    const rate = (mobile ? 0.8 : 1) * (85 + 520 * sp);
    let n = rate * dt + dist / (sz * 0.42);
    n = Math.min(n, mobile ? 40 : 80);
    const cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    const vx = dt > 0 ? (x1 - x0) / dt : 0, vy = dt > 0 ? (y1 - y0) / dt : 0;
    for (let i = 0; i < cnt; i++) {
      const u = (i + Math.random()) / cnt, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
      const big = sz * rnd(0.75, 1.2) * (1 + sp * 0.45);
      const j = sz * 0.3;
      if (Math.random() < 0.62) {   // rising tongues
        blob(x + rnd(-j, j), y + rnd(-j, j), vx * rnd(0.04, 0.16) + rnd(-1, 1) * sz * 1.2, vy * rnd(0.04, 0.14) - rnd(sz * 2, sz * 5),
          rnd(0.4, 0.75) * Math.sqrt(persist), big * 1.1, big * 0.45, rnd(0.56, 0.8), 0, 0, 1.4, sz * 16 / persist, sz * 10);
      } else {                      // the lingering path
        blob(x + rnd(-j, j) * 0.6, y + rnd(-j, j) * 0.6, vx * 0.03 + rnd(-1, 1) * sz * 0.5, vy * 0.03 - rnd(0, sz * 0.9),
          rnd(0.6, 1.05) * persist, big * 0.65, big * 0.95, rnd(0.4, 0.55), 0, 0, 3, sz * 3 / persist, sz * 4);
      }
    }
    // smoke, a little behind the flame
    const ns = n * 0.1;
    if (Math.random() < ns % 1 || ns >= 1) {
      const u = Math.random(), x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
      blob(x + rnd(-sz, sz), y - sz * rnd(0.6, 1.4), vx * 0.05 + rnd(-1, 1) * sz, -rnd(sz * 1.5, sz * 3.5), rnd(1.3, 2.2) * persist, sz * 1.0, sz * 3.6, 0, rnd(0.35, 0.6), 0, 0.9, sz * 1.5, sz * 6);
    }
    // embers
    const ne = rate * dt * 0.05 + dist * 0.004;
    for (let i = 0, m = Math.floor(ne) + (Math.random() < ne % 1 ? 1 : 0); i < m; i++) {
      const u = Math.random();
      spark(x0 + (x1 - x0) * u + rnd(-sz, sz) * 0.5, y0 + (y1 - y0) * u, vx * rnd(0.1, 0.35) + rnd(-1, 1) * sz * 6, vy * rnd(0.1, 0.3) - rnd(sz * 3, sz * 11),
        rnd(0.6, 1.5), rnd(0.7, 1.5) * (mobile ? 0.9 : 1), rnd(1.3, 2.4), 0, 1.2, -sz * 4);
    }
  }
  function flameSz() { return clamp(S * 0.028, 11, 30); }
  function fireball(x, y, vx, vy) {
    const sp = Math.hypot(vx, vy) || 1;
    const speed = clamp(sp * 1.05, S * 1.4, S * 3.4) * (reduced ? 0.6 : 1);
    const r = clamp(S * 0.034, 14, 34);
    fireballs.push({ x, y, vx: vx / sp * speed, vy: vy / sp * speed, age: 0, dist: 0, maxDist: clamp(speed * 0.42, S * 0.45, S * 1.05), r });
    sfx('flame-whoosh', { vol: 0.95, rate: rnd(1.0, 1.15), pan: pan(x) });
    // muzzle burst
    for (let i = 0; i < (mobile ? 22 : 40); i++) { const a = rnd(0, TAU), s = rnd(0.2, 1) * r * 6; blob(x, y, Math.cos(a) * s + vx / sp * speed * 0.15, Math.sin(a) * s + vy / sp * speed * 0.15, rnd(0.25, 0.45), r * 0.5, r * 1.3, 0.5, 0, 0, 4, r * 2, r * 3); }
    say('torch', 'Flame on!');
  }
  function explode(x, y, r) {
    const k = mobile ? 0.6 : 1;
    for (let i = 0; i < 230 * k; i++) {
      const a = rnd(0, TAU), s = Math.pow(Math.random(), 0.6) * S * 0.95;
      blob(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3, Math.cos(a) * s, Math.sin(a) * s - S * 0.1, rnd(0.45, 0.95), r * rnd(0.6, 1.1), r * rnd(1.8, 3.0), rnd(0.4, 0.65), 0, 0, 4.2, r * 5, r * 8);
    }
    for (let i = 0; i < 60 * k; i++) {
      const a = rnd(0, TAU), s = Math.pow(Math.random(), 0.7) * S * 0.45;
      blob(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.cos(a) * s, Math.sin(a) * s - S * 0.05, rnd(1.4, 2.6), r * 1.1, r * rnd(3.2, 4.6), 0, rnd(0.35, 0.6), 0, 2.2, r * 2.4, r * 6);
    }
    for (let i = 0; i < 110 * k; i++) {
      const a = rnd(0, TAU), s = rnd(0.3, 1) * S * 2.1;
      spark(x, y, Math.cos(a) * s, Math.sin(a) * s - S * 0.3, rnd(0.6, 1.6), rnd(0.8, 1.9), rnd(1.6, 2.8), 0, 1.6, S * 0.9);
    }
    if (!reduced) host.flash('#ffb36b', 0.26, 260);
    host.shake(7, 380);
    sfx('flame-whoosh', { vol: 1, rate: 0.72, pan: pan(x) });
  }
  function flameBurst(x, y) { // a snap of the fingers: ignition puff
    const sz = flameSz();
    for (let i = 0; i < (mobile ? 30 : 60); i++) { const a = rnd(0, TAU), s = rnd(0.2, 1) * sz * 9; blob(x, y, Math.cos(a) * s, Math.sin(a) * s - sz * 4, rnd(0.35, 0.7), sz * 0.6, sz * 1.8, rnd(0.4, 0.6), 0, 0, 3, sz * 6, sz * 8); }
    for (let i = 0; i < 26; i++) { const a = rnd(0, TAU), s = rnd(0.3, 1) * S * 1.1; spark(x, y, Math.cos(a) * s, Math.sin(a) * s - S * 0.2, rnd(0.5, 1.2), rnd(0.8, 1.6), rnd(1.6, 2.6), 0, 2, S * 0.7); }
    sfx('flame-whoosh', { vol: 0.8, rate: 1.2, pan: pan(x) });
    say('torch', 'Flame on!');
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Invisible Woman                                                                                               */
  /* ------------------------------------------------------------------------------------------------------------ */

  function spawnBubble(x, y, Rmax) {
    if (bubbles.length >= 3) { const old = bubbles.shift(); if (old.lens) old.lens.busy = false, lensSet(old.lens, 0, 0, 1, 1, 0, 0); }
    const lens = lenses.find((L) => !L.busy) || null; if (lens) lens.busy = true;
    const b = { x, y, R: Rmax * 0.06, v: Rmax * 6, Rmax, age: 0, life: 2.9, seed: rnd(0, 40), p2: rnd(0, TAU), lens };
    bubbles.push(b);
    const nm = mobile ? 150 : 300;
    for (let i = 0; i < nm; i++) {
      const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * Rmax * 1.25;
      spark(x + Math.cos(a) * r, y + Math.sin(a) * r, rnd(-8, 8), rnd(-8, 8), rnd(1.3, 2.4), rnd(0.55, 1.25), rnd(0.4, 1), 1, 3.2, 0, rnd(0.35, 0.85));
    }
    sfx('forcefield', { vol: 0.9, pan: pan(x) });
    say('sue', 'Force field!');
  }
  function stepBubbles(dt) {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i]; b.age += dt;
      // a springy pop out to full size, then a slow breath, then it dissolves outward
      const tgt = b.Rmax * (1 + 0.012 * Math.sin(b.age * 2.4) + (b.age > b.life - 0.6 ? 0.12 * sstep(b.life - 0.6, b.life, b.age) : 0));
      const k = 150, c = 10;
      for (let s = 0; s < 2; s++) { const h = dt / 2; b.v += (k * (tgt - b.R) - c * b.v) * h; b.R += b.v * h; }
      if (b.age >= b.life || (closing && fade <= 0.01)) { if (b.lens) { b.lens.busy = false; lensSet(b.lens, 0, 0, 1, 1, 0, 0); } bubbles.splice(i, 1); continue; }
      b.a2 = 0.075 * Math.exp(-2.4 * b.age) * Math.sin(b.age * 15 + 0.6) + 0.01 * Math.sin(b.age * 2.2 + b.seed);
      b.a3 = 0.03 * Math.exp(-2.8 * b.age) * Math.sin(b.age * 21 + 1.1);
      b.alpha = sstep(0, 0.05, b.age) * (1 - sstep(b.life - 0.55, b.life, b.age)) * fade;
      b.ring = Math.min(1, b.age / 0.6);
      if (b.lens) {
        const e = b.a2 * Math.cos(2 * b.p2);
        lensSet(b.lens, b.x, b.y, b.R * (1 + e), b.R * (1 - e), b.R * 0.55 * b.alpha, b.alpha);
      }
    }
  }
  // the field shoves everything that is in the air out of the sphere
  function pushOut(x, y, vx, vy, out) {
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i]; if (b.alpha < 0.05) continue;
      const dx = x - b.x, dy = y - b.y, d2 = dx * dx + dy * dy, R = b.R * 1.03;
      if (d2 < R * R && d2 > 1e-4) {
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = R - d;
        x += nx * pen * 0.85; y += ny * pen * 0.85;
        const vn = vx * nx + vy * ny, want = Math.min(Math.max(0, b.v), b.Rmax * 2.2) + 30;
        if (vn < want) { vx += nx * (want - vn); vy += ny * (want - vn); }
      }
    }
    out[0] = x; out[1] = y; out[2] = vx; out[3] = vy;
  }
  const PO = new Float32Array(4);

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Mister Fantastic                                                                                              */
  /* ------------------------------------------------------------------------------------------------------------ */

  function emblemR() { return hero.s * 0.4; }
  function stretchBegin(gx, gy) {
    const rc = emblemR() * 0.82, dx = gx - hero.x, dy = gy - hero.y, d = Math.hypot(dx, dy);
    st.ax = d > rc ? hero.x + dx / d * rc : gx; st.ay = d > rc ? hero.y + dy / d * rc : gy;
    st.gx = gx; st.gy = gy; st.mode = 1; st.reach = d > rc ? 0 : 1;
    if (st.show < 0.01) { st.px = 0; st.py = 0; st.vx = 0; st.vy = 0; }
    sfx('stretch', { vol: 0.85, pan: pan(gx) });
    say('reed', 'Stretch!');
  }
  function stretchDrag(hx, hy, dt) {
    st.reach = Math.min(1, st.reach + dt / 0.3);
    const r = st.reach, re = 1 + 2.2 * Math.pow(r - 1, 3) + 1.2 * Math.pow(r - 1, 2); // ease-out-back
    let tx = (hx - st.gx) + (st.gx - st.ax) * re, ty = (hy - st.gy) + (st.gy - st.ay) * re;
    const m = Math.hypot(tx, ty), mx = Math.max(W, H) * 0.62;
    if (m > mx) { tx *= mx / m; ty *= mx / m; }
    springPull(tx, ty, 560, 0.42, dt);
    const pm = Math.hypot(st.px, st.py); if (pm > 2) { st.dx = st.px / pm; st.dy = st.py / pm; }
  }
  function stretchRelease() {
    if (st.mode !== 1 && st.mode !== 3) return;
    st.mode = 2;
    if (Math.hypot(st.px, st.py) > hero.s * 0.08) sfx('stretch', { vol: 0.7, rate: 1.35, pan: pan(st.ax + st.px) });
  }
  function springPull(tx, ty, k, zeta, dt) {
    const c = 2 * zeta * Math.sqrt(k), n = Math.max(1, Math.ceil(dt / 0.006)), h = dt / n;
    for (let i = 0; i < n; i++) {
      st.vx += (k * (tx - st.px) - c * st.vx) * h; st.vy += (k * (ty - st.py) - c * st.vy) * h;
      st.px += st.vx * h; st.py += st.vy * h;
    }
  }
  function stepStretch(dt) {
    if (st.mode === 3 && st.demo) {   // the button: reach out, hold, let go
      const d = st.demo; d.t += dt;
      const u = sstep(0, 0.6, d.t), tx = d.tx * u, ty = d.ty * u;
      springPull(tx, ty, 420, 0.5, dt);
      const pm = Math.hypot(st.px, st.py); if (pm > 2) { st.dx = st.px / pm; st.dy = st.py / pm; }
      if (d.t > 0.95) { st.demo = null; stretchRelease(); }
    } else if (st.mode === 2) {
      springPull(0, 0, 300, 0.14, dt);
      if (Math.hypot(st.px, st.py) < 0.6 && Math.hypot(st.vx, st.vy) < 10) { st.mode = 0; st.px = st.py = st.vx = st.vy = 0; }
    }
    const want = st.mode ? 1 : 0;
    st.show += (want - st.show) * Math.min(1, dt * (want ? 16 : 10));
    if (st.mode === 0 && st.show < 0.01) st.show = 0;
    if (st.show > 0 || st.hid) { host.heroHide(st.show); st.hid = st.show > 0; }
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* The Thing                                                                                                     */
  /* ------------------------------------------------------------------------------------------------------------ */

  function chargeStart(x, y, src) {
    if (ch.on) return;
    Object.assign(ch, { on: true, x, y, t: 0, src, shake: 0 });
    say('ben', 'It’s clobberin’ time!');
  }
  function stepCharge(dt) {
    if (!ch.on) return;
    ch.t += dt;
    const k = Math.min(1, ch.t / 0.6), rr = S * (0.16 - 0.08 * k);
    const n = (mobile ? 40 : 80) * dt * (0.5 + k);
    for (let i = 0, m = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i < m; i++) {
      const a = rnd(0, TAU), r = rr * rnd(0.8, 1.5), x = ch.x + Math.cos(a) * r, y = ch.y + Math.sin(a) * r;
      const s = r / rnd(0.18, 0.3);
      spark(x, y, -Math.cos(a) * s, -Math.sin(a) * s, 0.25, rnd(0.7, 1.4), rnd(0.5, 0.9), 2, 0, 0, 0.8);
    }
    if (Math.random() < dt * 14) blob(ch.x + rnd(-1, 1) * rr, ch.y + rnd(-1, 1) * rr, 0, 0, 0.5, S * 0.02, S * 0.04, 0, 0, 0.18, 2, 0, 0);
    ch.shake -= dt;
    if (ch.shake <= 0 && !reduced) { host.shake(1.5 + 2.5 * k, 160); ch.shake = 0.11; }
    if (ch.t > 2.2) ch.on = false; // never smashed: let it go
  }
  function smash(x, y, k = 1) {
    const now = host.now() / 1000;
    if (now - lastSmash < 0.35) return;
    lastSmash = now; ch.on = false;
    say('ben', 'It’s clobberin’ time!');
    makeCracks(x, y, k);
    const m = mobile ? 0.6 : 1, sp = reduced ? 0.45 : 1;
    for (let i = 0; i < 12 * m; i++) { const a = rnd(0, TAU), s = rnd(0.35, 1.15) * S * 1.2 * sp; rock(x, y, 0, Math.cos(a) * s, Math.sin(a) * s - S * 0.35 * sp, rnd(0.1, 1.0) * S * sp, S * rnd(0.016, 0.034) * k, rnd(1.6, 2.4), 1); }
    for (let i = 0; i < 120 * m; i++) { const a = rnd(0, TAU), s = rnd(0.4, 1.5) * S * 1.5 * sp; rock(x, y, 0, Math.cos(a) * s, Math.sin(a) * s - S * 0.4 * sp, rnd(-0.2, 0.8) * S * sp, S * rnd(0.004, 0.013), rnd(1.0, 1.9), 1); }
    for (let i = 0; i < 70 * m; i++) { const a = rnd(0, TAU), s = rnd(0.5, 1) * S * 2.4 * sp; spark(x, y, Math.cos(a) * s, Math.sin(a) * s - S * 0.5, rnd(0.35, 0.9), rnd(0.7, 1.4), rnd(1.6, 2.6), 0, 2.2, S * 2.2); }
    for (let i = 0; i < 80 * m; i++) { const a = rnd(0, TAU), s = rnd(0.3, 1.2) * S * 1.6 * sp; spark(x, y, Math.cos(a) * s, Math.sin(a) * s - S * 0.2, rnd(0.6, 1.4), rnd(0.6, 1.2), rnd(0.5, 1), 2, 2.4, S * 1.8, 0.8); }
    // dust: a fast ring that slows, and a heavy central cloud
    for (let i = 0; i < 34 * m; i++) { const a = i / (34 * m) * TAU + rnd(-0.1, 0.1), s = S * rnd(1.1, 1.7) * sp; blob(x + Math.cos(a) * S * 0.03, y + Math.sin(a) * S * 0.03, Math.cos(a) * s, Math.sin(a) * s, rnd(1.2, 2.0), S * 0.03, S * 0.085, 0, 0, rnd(0.45, 0.7), 4.2, S * 0.04, S * 0.3); }
    for (let i = 0; i < 30 * m; i++) { const a = rnd(0, TAU), s = S * rnd(0.05, 0.5) * sp; blob(x + Math.cos(a) * S * 0.02, y + Math.sin(a) * S * 0.02, Math.cos(a) * s, Math.sin(a) * s - S * 0.06, rnd(1.6, 2.8), S * 0.035, S * rnd(0.1, 0.16), 0, 0, rnd(0.5, 0.85), 2.2, S * 0.06, S * 0.4); }
    // a hot breath of fire right at the strike
    for (let i = 0; i < 26 * m; i++) { const a = rnd(0, TAU), s = rnd(0.2, 1) * S * 0.6; blob(x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.12, 0.24), S * 0.02, S * 0.05, 0.6, 0, 0, 6, 0, 0); }
    if (!reduced) host.flash('#ffd6a8', 0.32, 240);
    host.shake(16 * k, 560);
    sfx('rock-crunch', { vol: 1, pan: pan(x) });
    sfx('impact', { vol: 0.55, rate: 0.82, pan: pan(x) });
    host.heroPulse();
  }

  // ---- fractures: radial cracks with branches and concentric rings, drawn on a 2D layer
  function walk(x, y, ang, len, step) {
    const pts = [x, y]; let a = ang, d = 0;
    while (d < len) {
      a += rnd(-0.38, 0.38); a += (ang - a) * 0.3;
      const s = step * rnd(0.55, 1.45); x += Math.cos(a) * s; y += Math.sin(a) * s; d += s; pts.push(x, y);
    }
    return pts;
  }
  function cum(pts) { const c = [0]; for (let i = 2; i < pts.length; i += 2) c.push(c[c.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])); return c; }
  function makeCracks(cx, cy, k) {
    if (cracks.length >= 2) cracks.shift();
    const lines = [], step = S * 0.024, nMain = Math.round(rnd(9, 12));
    const a0 = rnd(0, TAU), mains = [];
    for (let i = 0; i < nMain; i++) {
      const ang = a0 + (i + rnd(-0.3, 0.3)) / nMain * TAU, len = S * rnd(0.2, 0.48) * (0.75 + 0.25 * k);
      const pts = walk(cx + Math.cos(ang) * S * 0.02, cy + Math.sin(ang) * S * 0.02, ang, len, step);
      mains.push(pts); lines.push({ pts, c: cum(pts), w: S * 0.0078, d: rnd(0, 0.025), lvl: 0 });
      for (let j = 3; j < pts.length / 2 - 2; j += Math.round(rnd(2, 5))) {
        if (Math.random() > 0.3) continue;
        const bx = pts[j * 2], by = pts[j * 2 + 1], ba = Math.atan2(by - pts[j * 2 - 1], bx - pts[j * 2 - 2]) + (Math.random() < 0.5 ? -1 : 1) * rnd(0.35, 0.85);
        const bp = walk(bx, by, ba, len * rnd(0.1, 0.26), step * 0.7);
        lines.push({ pts: bp, c: cum(bp), w: S * 0.0042, d: 0.025 + j * 0.0035, lvl: 1 });
      }
    }
    for (const rf of [rnd(0.045, 0.07), rnd(0.1, 0.15), rnd(0.19, 0.25)]) {
      const r0 = S * rf;
      for (let i = 0; i < nMain; i++) {
        if (Math.random() > 0.6) continue;
        const A = mains[i], Bm = mains[(i + 1) % nMain], pa = atR(A, cx, cy, r0), pb = atR(Bm, cx, cy, r0);
        if (!pa || !pb) continue;
        let a1 = Math.atan2(pa[1] - cy, pa[0] - cx), a2 = Math.atan2(pb[1] - cy, pb[0] - cx);
        while (a2 < a1) a2 += TAU; if (a2 - a1 > Math.PI) continue;
        const n = 2 + Math.round(Math.random()), pts = [];   // concentric fractures run as near-straight chords
        for (let s = 0; s <= n; s++) { const u = s / n, a = a1 + (a2 - a1) * u, r = r0 * (1 + (s && s < n ? rnd(-0.08, 0.1) : 0)); pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        pts[0] = pa[0]; pts[1] = pa[1]; pts[pts.length - 2] = pb[0]; pts[pts.length - 1] = pb[1];
        lines.push({ pts, c: cum(pts), w: S * 0.0036, d: 0.05 + rf * 0.7, lvl: 2 });
      }
    }
    const chips = [];
    for (let i = 0; i < 40; i++) { const a = rnd(0, TAU), r = S * rnd(0.008, 0.055); chips.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, S * rnd(0.004, 0.012), rnd(0, TAU)); }
    cracks.push({ x: cx, y: cy, lines, chips, t: 0, life: 3.4, k });
  }
  function atR(pts, cx, cy, r) { for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - cx, pts[i + 1] - cy) >= r) return [pts[i], pts[i + 1]]; return null; }
  const CRACK_V = () => S * 3.6; // growth speed, px/s
  function pathTo(ctx, L, grown, from, to) {
    // stroke the part of the line between arc lengths [from, to] (clipped to what has grown)
    const end = Math.min(to, grown); if (end <= from) return false;
    const p = L.pts, c = L.c; let started = false;
    for (let i = 1; i < c.length; i++) {
      if (c[i] < from) continue;
      const i0 = i - 1;
      if (!started) {
        const u = clamp((from - c[i0]) / Math.max(1e-3, c[i] - c[i0]), 0, 1);
        ctx.moveTo(p[i0 * 2] + (p[i * 2] - p[i0 * 2]) * u, p[i0 * 2 + 1] + (p[i * 2 + 1] - p[i0 * 2 + 1]) * u); started = true;
      }
      if (c[i] >= end) { const u = clamp((end - c[i0]) / Math.max(1e-3, c[i] - c[i0]), 0, 1); ctx.lineTo(p[i0 * 2] + (p[i * 2] - p[i0 * 2]) * u, p[i0 * 2 + 1] + (p[i * 2 + 1] - p[i0 * 2 + 1]) * u); break; }
      ctx.lineTo(p[i * 2], p[i * 2 + 1]);
    }
    return started;
  }
  function strokeCracks(ctx, C, pass, dpr) {
    const v = CRACK_V();
    for (const L of C.lines) {
      const grown = (C.t - L.d) * v; if (grown <= 0) continue;
      const tot = L.c[L.c.length - 1];
      for (let seg = 0; seg < 3; seg++) {   // taper: three widths along the crack
        const from = tot * seg / 3, to = tot * (seg + 1) / 3, wk = [1, 0.62, 0.32][seg];
        ctx.beginPath(); if (!pathTo(ctx, L, grown, from, to)) break;
        if (pass === 0) { ctx.lineWidth = Math.max(1, L.w * wk * 2.6) * dpr; ctx.stroke(); }                    // glow
        else if (pass === 1) { ctx.lineWidth = Math.max(1.2, L.w * wk * 1.9) * dpr; ctx.stroke(); }             // shadow
        else if (pass === 2) { ctx.lineWidth = Math.max(0.7, L.w * wk) * dpr; ctx.stroke(); }                   // dark core
        else { ctx.lineWidth = Math.max(0.7, L.w * wk * 0.4) * dpr; ctx.stroke(); }                           // lit edge
      }
    }
  }
  function drawCracks(dt) {
    const dpr = cvC.width / Math.max(1, W);
    if (!cracks.length) { if (cvC._dirty) { c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cvC.width, cvC.height); cvC._dirty = false; } return; }
    c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cvC.width, cvC.height); cvC._dirty = true;
    for (let i = cracks.length - 1; i >= 0; i--) { cracks[i].t += dt; if (cracks[i].t > cracks[i].life) cracks.splice(i, 1); }
    c2.lineCap = 'round'; c2.lineJoin = 'round';
    for (const C of cracks) {
      const a = (1 - sstep(C.life - 0.9, C.life, C.t)) * fade, heat = (0.8 * Math.exp(-C.t * 2.0) + 0.22 * Math.exp(-C.t * 0.55)) * a;
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      // crater: crushed, shadowed centre
      const g = c2.createRadialGradient(C.x, C.y, 0, C.x, C.y, S * 0.065);
      g.addColorStop(0, `rgba(8,4,2,${0.82 * a})`); g.addColorStop(0.45, `rgba(20,10,4,${0.45 * a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      c2.fillStyle = g; c2.beginPath(); c2.arc(C.x, C.y, S * 0.065, 0, TAU); c2.fill();
      // pass 1: soft shadow under the cracks
      c2.setTransform(dpr, 0, 0, dpr, dpr * 1.1, dpr * 1.4);
      c2.strokeStyle = `rgba(0,0,0,${0.5 * a})`; strokeCracksCss(C, 1);
      // pass 2: dark core
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      c2.strokeStyle = `rgba(9,5,3,${0.95 * a})`; strokeCracksCss(C, 2);
      // pass 3: the lit upper-left lip of each fracture
      c2.setTransform(dpr, 0, 0, dpr, -dpr * 1.1, -dpr * 1.1);
      c2.strokeStyle = `rgba(255,224,196,${0.42 * a})`; strokeCracksCss(C, 3);
      // pass 0: hot glow in the fissures, fading as they cool
      if (heat > 0.01) {
        c2.setTransform(dpr, 0, 0, dpr, 0, 0);
        c2.globalCompositeOperation = 'lighter';
        const hg = c2.createRadialGradient(C.x, C.y, 0, C.x, C.y, S * 0.34);
        hg.addColorStop(0, `rgba(255,214,150,${0.95 * heat})`); hg.addColorStop(0.3, `rgba(255,122,34,${0.75 * heat})`); hg.addColorStop(1, 'rgba(255,70,10,0)');
        c2.strokeStyle = hg; strokeCracksCss(C, 0);
        const cg = c2.createRadialGradient(C.x, C.y, 0, C.x, C.y, S * 0.09);
        cg.addColorStop(0, `rgba(255,190,110,${0.7 * heat})`); cg.addColorStop(1, 'rgba(255,90,20,0)');
        c2.fillStyle = cg; c2.beginPath(); c2.arc(C.x, C.y, S * 0.09, 0, TAU); c2.fill();
        c2.globalCompositeOperation = 'source-over';
      }
      // chips around the crater
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (let i = 0; i < C.chips.length; i += 4) {
        const x = C.chips[i], y = C.chips[i + 1], r = C.chips[i + 2], rot = C.chips[i + 3];
        c2.fillStyle = (i / 4) % 2 ? `rgba(255,226,196,${0.4 * a})` : `rgba(6,3,2,${0.7 * a})`;
        c2.beginPath(); c2.moveTo(x + Math.cos(rot) * r, y + Math.sin(rot) * r); c2.lineTo(x + Math.cos(rot + 2.3) * r * 0.8, y + Math.sin(rot + 2.3) * r * 0.8); c2.lineTo(x + Math.cos(rot + 4.1) * r * 0.9, y + Math.sin(rot + 4.1) * r * 0.9); c2.closePath(); c2.fill();
      }
    }
    c2.setTransform(1, 0, 0, 1, 0, 0);
    function strokeCracksCss(C, pass) { strokeCracks(c2, C, pass, 1); }
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* The button: one member per press                                                                              */
  /* ------------------------------------------------------------------------------------------------------------ */

  // the Torch writes a flaming "4" across the emblem (one stroke: crossbar right->left, diagonal up, stem down)
  const FOUR = [[0.3, 0.1], [-0.3, 0.1], [0.06, -0.4], [0.06, 0.42]];
  function demoFlame() {
    const pts = FOUR.map(([x, y]) => [hero.x + x * hero.s * 0.95, hero.y + y * hero.s * 0.95]);
    const segs = []; let tot = 0;
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(l); tot += l; }
    demo.flame = { pts, segs, tot, t: 0, dur: 0.95, px: pts[0][0], py: pts[0][1] };
    sfx('flame-whoosh', { vol: 0.9, pan: pan(pts[0][0]) });
    say('torch', 'Flame on!', true);
  }
  function stepDemoFlame(dt) {
    const d = demo.flame; if (!d) return;
    d.t += dt;
    const u = clamp(d.t / d.dur, 0, 1), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    let L = e * d.tot, i = 0;
    while (i < d.segs.length - 1 && L > d.segs[i]) { L -= d.segs[i]; i++; }
    const f = clamp(L / d.segs[i], 0, 1), a = d.pts[i], b = d.pts[i + 1];
    const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
    const sp = Math.hypot(x - d.px, y - d.py) / Math.max(dt, 1e-3);
    emitFlame(d.px, d.py, x, y, dt, sp, clamp(hero.s * 0.042, 12, 32), 2.1);
    if (i === 2 && !d.w2) { d.w2 = true; sfx('flame-whoosh', { vol: 0.6, rate: 1.2, pan: pan(x) }); }
    d.px = x; d.py = y;
    if (u >= 1) demo.flame = null;
  }
  function demoField() { spawnBubble(hero.x, hero.y, clamp(hero.s * 0.5, S * 0.24, S * 0.4)); say('sue', 'Force field!', true); }
  function demoStretch() {
    const flip = (cyc >> 2) % 2 ? -1 : 1, ang = flip > 0 ? -0.45 : Math.PI + 0.45;
    const rc = emblemR() * 0.8;
    stretchBegin(hero.x + Math.cos(ang) * rc, hero.y + Math.sin(ang) * rc);
    const reachLen = Math.min(hero.s * 0.62, (flip > 0 ? W - hero.x : hero.x) * 0.8);
    st.mode = 3; st.reach = 1; st.demo = { t: 0, tx: Math.cos(ang) * reachLen, ty: Math.sin(ang) * reachLen * 0.8 };
    say('reed', 'Stretch!', true);
  }
  function demoClobber() { chargeStart(hero.x, hero.y, 'button'); demo.clob = { t: 0 }; say('ben', 'It’s clobberin’ time!', true); }
  function stepDemoClob(dt) { const d = demo.clob; if (!d) return; d.t += dt; if (d.t >= 0.48) { demo.clob = null; smash(hero.x + hero.s * 0.04, hero.y + hero.s * 0.03, 1.1); } }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Input                                                                                                         */
  /* ------------------------------------------------------------------------------------------------------------ */

  function overCaption(x, y) {
    const now = T;
    if (now - capT > 0.5) { capT = now; const el = document.querySelector('.art-cap'); capR = el ? el.getBoundingClientRect() : null; }
    return !!capR && x >= capR.left && x <= capR.right && y >= capR.top && y <= capR.bottom;
  }
  function handleInput(dt, inp) {
    const src = inp.src;
    if (src !== lastInputSrc) { fl.has = false; lastInputSrc = src; }
    let flameTip = null, flameScale = 1;
    if (src === 'hand') {
      const pose = inp.pose;
      if (pose === 'point') { flameTip = inp.tip; flameScale = clamp((inp.palm || 90) / 90, 0.6, 1.6); }
      // open palm: the dormant field shimmers around it
      aura.x = inp.x; aura.y = inp.y; aura.r = (inp.palm || 90) * 1.25;
      aura.a += ((pose === 'open' ? 0.55 : 0) - aura.a) * Math.min(1, dt * 6);
      // fist: wind up the punch (rock grit gathers); it lands on the first fist "back", a push, or after the clench
      if (pose === 'fist') { if (!ch.on && host.now() / 1000 - lastSmash > 0.6) chargeStart(inp.x, inp.y, 'hand'); if (ch.on && ch.src === 'hand') { ch.x += (inp.x - ch.x) * 0.5; ch.y += (inp.y - ch.y) * 0.5; } }
      else if (ch.on && ch.src === 'hand' && ch.t > 0.12) ch.on = false;
      // pinch-drag: stretch
      if (inp.down) { if (st.mode !== 1) stretchBegin(inp.tip.x, inp.tip.y); stretchDrag(inp.tip.x, inp.tip.y, dt); }
      else if (st.mode === 1) stretchRelease();
    } else if (src === 'pointer') {
      aura.a += (0 - aura.a) * Math.min(1, dt * 6);
      if (inp.down) {
        if (!downPrev) ptrDown = { on: true, x0: inp.x, y0: inp.y, held: false, moved: false };
        if (!ptrDown.moved && !ch.on && Math.hypot(inp.x - ptrDown.x0, inp.y - ptrDown.y0) > 10) { ptrDown.moved = true; stretchBegin(ptrDown.x0, ptrDown.y0); }
        if (ptrDown.moved && st.mode === 1) stretchDrag(inp.x, inp.y, dt);
        if (ch.on && ch.src === 'pointer') { ch.x = inp.x; ch.y = inp.y; }
      } else {
        if (downPrev && st.mode === 1) stretchRelease();
        if (ch.on && ch.src === 'pointer' && downPrev) smash(inp.x, inp.y, clamp(0.75 + ch.t * 0.5, 0.75, 1.2));
        if (!overCaption(inp.x, inp.y)) flameTip = inp.tip;
      }
      downPrev = inp.down;
    } else {
      aura.a += (0 - aura.a) * Math.min(1, dt * 6);
      if (st.mode === 1) stretchRelease();
      downPrev = false;
    }
    if (src !== 'pointer') downPrev = false;

    // Human Torch trail
    if (flameTip && !closing) {
      const x = flameTip.x, y = flameTip.y;
      if (!fl.has) { fl.lastX = x; fl.lastY = y; fl.has = true; }
      const d = Math.hypot(x - fl.lastX, y - fl.lastY);
      if (d > S * 0.3) { fl.lastX = x; fl.lastY = y; }   // a jump (new touch, tracking glitch): no streak across the screen
      const sp = d / Math.max(dt, 1e-3);
      fl.speed += (sp - fl.speed) * Math.min(1, dt * 12);
      if (d > 0.6) fl.moveT = T;
      // pointer: burns while it moves (and a moment after); hand: burns while pointing
      const live = src === 'hand' ? 1 : 1 - sstep(0.15, 0.6, T - fl.moveT);
      if (live > 0.02) {
        if (!fl.on) { fl.on = true; if (T - fl.offT > 0.8) { sfx('flame-whoosh', { vol: 0.5, rate: 1.1, pan: pan(x) }); } say('torch', 'Flame on!'); }
        const sz = flameSz() * flameScale * (0.55 + 0.45 * live);
        emitFlame(fl.lastX, fl.lastY, x, y, dt * live, fl.speed, sz);
        if (fl.speed > S * 1.1 && T - fl.whooshT > 0.42) { fl.whooshT = T; sfx('flame-whoosh', { vol: clamp(fl.speed / (S * 3), 0.25, 0.8), rate: rnd(0.95, 1.2), pan: pan(x) }); }
      } else if (fl.on) { fl.on = false; fl.offT = T; }
      fl.lastX = x; fl.lastY = y;
    } else { if (fl.on) { fl.on = false; fl.offT = T; } fl.has = false; }
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Simulation                                                                                                    */
  /* ------------------------------------------------------------------------------------------------------------ */

  function simBlobs(dt) {
    let w = 0;
    const k1 = 1 / (S * 0.05), k2 = 1 / (S * 0.022);
    for (let i = 0; i < bn; i++) {
      const o = i * BS, age = B[o + 4] + dt;
      if (age >= B[o + 5]) continue;
      if (w !== i) B.copyWithin(w * BS, o, o + BS);
      const q = w * BS; B[q + 4] = age;
      let x = B[q], y = B[q + 1], vx = B[q + 2], vy = B[q + 3];
      const sd = B[q + 13], tb = B[q + 14];
      if (tb > 0) {
        vx += (Math.sin(y * k1 + T * 2.3 + sd) + 0.6 * Math.sin(y * k2 - T * 3.1 + sd * 1.7)) * tb * dt;
        vy += Math.cos(x * k1 + T * 1.7 + sd * 0.7) * tb * 0.45 * dt;
      }
      vy -= B[q + 12] * dt;
      const dr = Math.exp(-B[q + 11] * dt); vx *= dr; vy *= dr;
      if (bubbles.length) { pushOut(x, y, vx, vy, PO); x = PO[0]; y = PO[1]; vx = PO[2]; vy = PO[3]; }
      B[q] = x + vx * dt; B[q + 1] = y + vy * dt; B[q + 2] = vx; B[q + 3] = vy;
      w++;
    }
    bn = w;
  }
  function simSparks(dt) {
    let w = 0;
    for (let i = 0; i < sn; i++) {
      const o = i * SS, age = SP[o + 4] + dt;
      if (age >= SP[o + 5]) continue;
      if (w !== i) SP.copyWithin(w * SS, o, o + SS);
      const q = w * SS; SP[q + 4] = age;
      let x = SP[q], y = SP[q + 1], vx = SP[q + 2], vy = SP[q + 3];
      vy += SP[q + 10] * dt;
      const dr = Math.exp(-SP[q + 9] * dt); vx *= dr; vy *= dr;
      if (SP[q + 8] === 0) { vx += Math.sin(age * 7 + i) * S * 0.4 * dt; }   // embers flutter
      if (bubbles.length) { pushOut(x, y, vx, vy, PO); x = PO[0]; y = PO[1]; vx = PO[2]; vy = PO[3]; }
      SP[q] = x + vx * dt; SP[q + 1] = y + vy * dt; SP[q + 2] = vx; SP[q + 3] = vy;
      w++;
    }
    sn = w;
  }
  function simRocks(dt) {
    let w = 0; const D = S * 1.8, g = S * 2.4 * (reduced ? 0.5 : 1);
    for (let i = 0; i < rn; i++) {
      const o = i * RS, age = RK[o + 10] + dt;
      if (age >= RK[o + 11]) continue;
      if (w !== i) RK.copyWithin(w * RS, o, o + RS);
      const q = w * RS; RK[q + 10] = age;
      RK[q + 4] += g * dt;
      const dr = Math.exp(-0.35 * dt); RK[q + 3] *= dr; RK[q + 4] *= dr;
      RK[q] += RK[q + 3] * dt; RK[q + 1] += RK[q + 4] * dt; RK[q + 2] += RK[q + 5] * dt; RK[q + 6] += RK[q + 7] * dt;
      if (D - RK[q + 2] < D * 0.2) continue;
      w++;
    }
    rn = w;
  }
  function stepFireballs(dt) {
    for (let i = fireballs.length - 1; i >= 0; i--) {
      const f = fireballs[i]; f.age += dt;
      const ox = f.x, oy = f.y;
      f.vy += S * 0.25 * dt;
      const dr = Math.exp(-0.5 * dt); f.vx *= dr; f.vy *= dr;
      f.x += f.vx * dt; f.y += f.vy * dt; f.dist += Math.hypot(f.x - ox, f.y - oy);
      const sp = Math.hypot(f.vx, f.vy), r = f.r;
      // the head: a dense white-hot core with fire peeling off backward
      const n = (mobile ? 260 : 520) * dt + Math.hypot(f.x - ox, f.y - oy) / (r * 0.3);
      for (let k = 0, m = Math.min(70, Math.floor(n)); k < m; k++) {
        const u = Math.random(), x = ox + (f.x - ox) * u, y = oy + (f.y - oy) * u, a = rnd(0, TAU), s = rnd(0, r * 3.5);
        blob(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35, -f.vx * rnd(0.02, 0.12) + Math.cos(a) * s, -f.vy * rnd(0.02, 0.12) + Math.sin(a) * s - r * 2,
          rnd(0.28, 0.55), r * rnd(0.6, 0.95), r * rnd(0.9, 1.6), rnd(0.45, 0.7), 0, 0, 2.6, r * 6, r * 6);
      }
      if (Math.random() < dt * 30) blob(f.x - f.vx * 0.03, f.y - f.vy * 0.03, -f.vx * 0.05, -f.vy * 0.05 - r * 2, rnd(1.2, 2), r * 0.9, r * 3.2, 0, 0.45, 0, 1.2, r * 1.6, r * 5);
      for (let k = 0; k < 2; k++) if (Math.random() < dt * 60) spark(f.x, f.y, -f.vx * rnd(0.1, 0.3) + rnd(-1, 1) * r * 10, -f.vy * rnd(0.1, 0.3) + rnd(-1, 1) * r * 10, rnd(0.5, 1.1), rnd(0.8, 1.6), rnd(1.8, 2.6), 0, 1.5, S * 0.5);
      const out = f.x < r || f.x > W - r || f.y < r || f.y > H - r;
      if (f.dist >= f.maxDist || out || f.age > 1.6 || sp < S * 0.25 || closing) {
        fireballs.splice(i, 1);
        if (!closing) explode(clamp(f.x, r * 2, W - r * 2), clamp(f.y, r * 2, H - r * 2), r);
      }
    }
  }
  function idleEmbers(dt) {
    if (closing) return;
    idleT += dt;
    const busy = bn > 40 || st.mode || ch.on;
    const rate = busy ? 0 : (T < 2.5 ? 7 : 2.6);
    if (Math.random() < rate * dt) {
      const a = rnd(0.15, Math.PI - 0.15), r = emblemR() * rnd(0.92, 1.05);   // the lower rim
      spark(hero.x + Math.cos(a) * r, hero.y + Math.sin(a) * r * 0.9, rnd(-1, 1) * S * 0.02, -S * rnd(0.05, 0.12), rnd(1.8, 3.0), rnd(0.8, 1.4), rnd(1.2, 1.9), 0, 0.4, -S * 0.04, 0.85);
    }
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* Render                                                                                                        */
  /* ------------------------------------------------------------------------------------------------------------ */

  function packAndDraw() {
    if (!gl) return;
    if (gl.isContextLost()) return;
    const any = bn || sn || rn || bubbles.length || st.show > 0 || aura.a > 0.01;
    if (!any) { if (G.dirty) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cvG.width, cvG.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); G.dirty = false; } return; }
    G.dirty = true;
    const view = [W, H];
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.noise);

    // 1. the field buffer
    let field = false;
    if (bn) {
      ensureFB();
      if (G.fb) {
        for (let i = 0; i < bn; i++) {
          const o = i * BS, p = i * 7, u = B[o + 4] / B[o + 5];
          BI[p] = B[o]; BI[p + 1] = B[o + 1]; BI[p + 2] = B[o + 6] + (B[o + 7] - B[o + 6]) * Math.pow(u, 0.65); BI[p + 3] = B[o + 13];
          BI[p + 4] = B[o + 8] * sstep(0, 0.07, u) * Math.pow(1 - u, 1.35);
          BI[p + 5] = B[o + 9] * sstep(0, 0.3, u) * Math.pow(1 - u, 1.25);
          BI[p + 6] = B[o + 10] * sstep(0, 0.05, u) * Math.pow(1 - u, 1.4);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, G.fb); gl.viewport(0, 0, G.fbW, G.fbH);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(G.blob.p); gl.uniform2fv(G.blob.u.u_view, view); gl.uniform1i(G.blob.u.u_noise, 1); gl.uniform1f(G.blob.u.u_gain, G.gain);
        gl.bindBuffer(gl.ARRAY_BUFFER, G.bBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, BI, 0, bn * 7);
        gl.bindVertexArray(G.bVAO); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bn);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.fbTex); gl.generateMipmap(gl.TEXTURE_2D);
        field = true;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cvG.width, cvG.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // 2. the stretched emblem
    if (st.show > 0.001 && G.imgOk) {
      const g = G.ghost; gl.useProgram(g.p);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, G.img);
      gl.uniform1i(g.u.u_img, 2); gl.uniform2fv(g.u.u_view, view);
      gl.uniform4f(g.u.u_hero, hero.x, hero.y, hero.s * 1.2, st.show * fade);
      gl.uniform4f(g.u.u_g, st.ax, st.ay, st.px, st.py);
      const pm = Math.hypot(st.px, st.py);
      gl.uniform4f(g.u.u_g2, st.dx, st.dy, hero.s * 0.24 + pm * 0.16, hero.s * 0.2 + pm * 0.05);
      gl.uniform1f(g.u.u_thin, 0.42); gl.uniform1f(g.u.u_t, T);
      gl.bindVertexArray(G.gVAO); gl.drawElements(gl.TRIANGLES, G.gCount, gl.UNSIGNED_SHORT, 0);
    }

    // 3. fire, smoke, dust
    if (field) {
      const c = G.comp; gl.useProgram(c.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.fbTex);
      gl.uniform1i(c.u.u_tex, 0); gl.uniform1i(c.u.u_noise, 1); gl.uniform2fv(c.u.u_view, view);
      gl.uniform1f(c.u.u_t, T); gl.uniform1f(c.u.u_k, S * 0.06); gl.uniform1f(c.u.u_gain, G.gain); gl.uniform1f(c.u.u_fade, fade);
      gl.bindVertexArray(G.qVAO); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 4. force fields (and the open-palm aura)
    if (bubbles.length || aura.a > 0.01) {
      const f = G.field; gl.useProgram(f.p); gl.uniform1i(f.u.u_noise, 1); gl.uniform2fv(f.u.u_view, view);
      gl.bindVertexArray(G.qVAO);
      for (const b of bubbles) {
        if (b.alpha < 0.002) continue;
        gl.uniform4f(f.u.u_b, b.x, b.y, b.R, b.alpha); gl.uniform4f(f.u.u_w, b.a2, b.p2, b.a3, b.ring); gl.uniform3f(f.u.u_tm, T, b.seed, 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      if (aura.a > 0.01) {
        gl.uniform4f(f.u.u_b, aura.x, aura.y, aura.r * (1 + 0.03 * Math.sin(T * 3)), aura.a * 0.5 * fade); gl.uniform4f(f.u.u_w, 0.02 * Math.sin(T * 2.1), T * 0.3, 0.01, 1); gl.uniform3f(f.u.u_tm, T, 3.3, 0.35);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // 5. rock debris (perspective toward the camera)
    if (rn) {
      const D = S * 1.8, cx = W / 2, cy = H / 2;
      for (let i = 0; i < rn; i++) {
        const o = i * RS, p = i * 8, k = D / (D - RK[o + 2]), age = RK[o + 10], life = RK[o + 11];
        RI[p] = cx + (RK[o] - cx) * k; RI[p + 1] = cy + (RK[o + 1] - cy) * k; RI[p + 2] = RK[o + 8] * k; RI[p + 3] = RK[o + 6];
        RI[p + 4] = RK[o + 9]; RI[p + 5] = RK[o + 12] * Math.exp(-age * 2.6); RI[p + 6] = 1 - sstep(life - 0.35, life, age); RI[p + 7] = 0;
      }
      const r = G.rock; gl.useProgram(r.p); gl.uniform1i(r.u.u_noise, 1); gl.uniform2fv(r.u.u_view, view); gl.uniform1f(r.u.u_fade, fade);
      gl.bindBuffer(gl.ARRAY_BUFFER, G.rBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, RI, 0, rn * 8);
      gl.bindVertexArray(G.rVAO); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rn);
    }

    // 6. embers, motes, grit, and the fireball cores
    gl.blendFunc(gl.ONE, gl.ONE);
    const nf = fireballs.length;
    if (sn || nf) {
      const blur = 0.03;
      let m = 0;
      for (let i = 0; i < sn; i++, m++) {
        const o = i * SS, p = m * 8, u = SP[o + 4] / SP[o + 5], mode = SP[o + 8];
        const x = SP[o], y = SP[o + 1];
        SI[p] = x; SI[p + 1] = y; SI[p + 2] = x - SP[o + 2] * blur; SI[p + 3] = y - SP[o + 3] * blur;
        SI[p + 4] = SP[o + 6];
        let a = SP[o + 11];
        if (mode === 1) a *= sstep(0, 0.12, u) * (1 - sstep(0.55, 1, u));
        else a *= sstep(0, 0.05, u) * Math.pow(1 - u, 1.1) * (mode === 0 ? 0.78 + 0.22 * Math.sin(SP[o + 4] * 38 + i) : 1);
        SI[p + 5] = a; SI[p + 6] = mode === 0 ? SP[o + 7] * (1 - 0.55 * u) : SP[o + 7]; SI[p + 7] = mode;
      }
      for (let i = 0; i < nf && m < SMAX; i++, m++) {
        const f = fireballs[i], p = m * 8;
        SI[p] = f.x; SI[p + 1] = f.y; SI[p + 2] = f.x - f.vx * 0.008; SI[p + 3] = f.y - f.vy * 0.008;
        SI[p + 4] = f.r * 0.72; SI[p + 5] = 1.0; SI[p + 6] = 3.4; SI[p + 7] = 0;
      }
      const s = G.spark; gl.useProgram(s.p); gl.uniform2fv(s.u.u_view, view); gl.uniform1f(s.u.u_fade, fade);
      gl.bindBuffer(gl.ARRAY_BUFFER, G.sBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, SI, 0, m * 8);
      gl.bindVertexArray(G.sVAO); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m);
    }

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /* ------------------------------------------------------------------------------------------------------------ */
  /* The instance                                                                                                  */
  /* ------------------------------------------------------------------------------------------------------------ */

  return {
    frame(dtIn, inp) {
      if (dead) return;
      const dt = Math.min(Math.max(dtIn || 0, 0), 0.05);
      T += dt; W = host.W; H = host.H; S = Math.min(W, H); hero = host.hero();
      if (closing) fade = Math.max(0, fade - dt / 0.6);
      if (inp && !closing) handleInput(dt, inp);
      stepDemoFlame(dt); stepDemoClob(dt); stepCharge(dt);
      stepStretch(dt); stepBubbles(dt); stepFireballs(dt); idleEmbers(dt);
      simBlobs(dt); simSparks(dt); simRocks(dt);
      drawCracks(dt);
      packAndDraw();
    },
    event(ev) {
      if (dead || closing || !ev) return false;
      const now = host.now() / 1000;
      switch (ev.type) {
        case 'tap': spawnBubble(ev.x, ev.y, clamp(S * 0.26, 100, 300)); return true;
        case 'push': {
          // a push right after a clench is the punch landing; a plain open-palm push is the force field
          if (now - armT < 1.5 || (ch.on && ch.src === 'hand')) { smash(ev.x ?? ch.x, ev.y ?? ch.y, 1.1); armT = -9; return true; }
          if (now - lastSmash < 1.2) return true;
          if (now - lastPushT < 0.5) return true;
          lastPushT = now;
          const R0 = clamp(S * 0.3 * (0.85 + 0.35 * clamp(ev.strength ?? 0.6, 0, 1)), 120, 360);
          spawnBubble(ev.x ?? W / 2, ev.y ?? H / 2, R0); return true;
        }
        case 'clench': armT = now; chargeStart(ev.x ?? W / 2, ev.y ?? H / 2, 'hand'); return true;
        case 'back': {
          if (ev.repeat) return false;           // a held fist still closes the viewer
          if (now - lastSmash < 1.0) return true;
          const x = ch.on ? ch.x : (ev.x ?? hero.x), y = ch.on ? ch.y : (ev.y ?? hero.y);
          smash(x, y, 1); return true;
        }
        case 'throw': {
          if (ev.src === 'pointer') { stretchRelease(); if (now - lastSmash < 0.2) return true; }
          fireball(ev.x ?? W / 2, ev.y ?? H / 2, ev.vx || 1, ev.vy || 0); return true;
        }
        case 'snap': flameBurst(ev.x ?? W / 2, ev.y ?? H / 2); return true;
        case 'hold': if (ev.src === 'pointer' && st.mode !== 1) { chargeStart(ev.x, ev.y, 'pointer'); return true; } return false;
        case 'holdend': if (ch.on && ch.src === 'pointer') { smash(ev.x, ev.y, clamp(0.75 + ch.t * 0.5, 0.75, 1.2)); return true; } return false;
        default: return false;
      }
    },
    trigger() {
      if (dead || closing) return;
      const k = cyc % 4; cyc++;
      if (k === 0) demoFlame(); else if (k === 1) demoField(); else if (k === 2) demoStretch(); else demoClobber();
    },
    resize() { W = host.W; H = host.H; S = Math.min(W, H); },
    release() {
      closing = true; ch.on = false; demo.flame = null; demo.clob = null;
      if (st.mode === 1 || st.mode === 3) { st.demo = null; stretchRelease(); }
      return 650;
    },
    destroy() {
      dead = true;
      document.removeEventListener('selectstart', noSelect);
      if (st.hid) host.heroHide(0);
      for (const L of lenses) { L.d.remove(); }
      svg.remove();
      if (gl) {
        try {
          const del = (k, f) => { if (G[k]) gl[f](G[k]); };
          for (const k of ['blob', 'comp', 'spark', 'rock', 'field', 'ghost']) if (G[k]) gl.deleteProgram(G[k].p);
          ['quad', 'bBuf', 'sBuf', 'rBuf', 'gBuf', 'gIdx'].forEach((k) => del(k, 'deleteBuffer'));
          ['bVAO', 'sVAO', 'rVAO', 'qVAO', 'gVAO'].forEach((k) => del(k, 'deleteVertexArray'));
          ['noise', 'img', 'fbTex'].forEach((k) => del(k, 'deleteTexture'));
          del('fb', 'deleteFramebuffer');
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {}
        gl = null;
      }
      c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cvC.width, cvC.height);
      bn = sn = rn = 0; bubbles.length = 0; fireballs.length = 0; cracks.length = 0;
    },
  };
}
