// Road to Doomsday v5 · powers/dust.js: the shared disintegration library (the Snap and the Blip).
//
//   select(seed)  picks a deterministic, "randomly balanced" half of the page: half of the rail stations, and in every
//                 text block half of its words, buttons and logos. Picked words are wrapped in <rtd-w> (a custom tag, so
//                 no page CSS matches it and the layout doesn't move). restore() undoes every DOM change.
//   capture(o)    rasterises the picked pieces into a copy at layer resolution: text per character from Range rects, in
//                 the element's own webfont, colour or gradient fill; images with drawImage and their CSS filter; buttons
//                 and stations as their box + content. It also writes the release-time field (per piece: start, duration
//                 and a 0..1 sweep along the wind) and samples one particle per opaque pixel (budgeted).
//   play(o)       dir +1: the copy burns away from one edge, every pixel leaving as its own particle on curl-noise wind.
//                 dir -1: the same flight played in, landing pixel by pixel. reverse() plays a running dissolve backwards.
//
// Drawing: one WebGL2 layer under the viewer. Instanced quads draw what is left of each piece (with a burning or golden
// edge at the front), then one point per particle. Particle flight is analytic in age, so time can run backwards and
// the dust lands exactly where it left. Nothing is simulated on the CPU; nothing is drawn while idle.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const SEED = 0x5a4e;
const TS = 3.2;               // max start time encodable in the release field (s)
const TD = 2.4;               // max sweep duration encodable (s)
const LIFE = 3.6;             // base particle flight time (s)
const SKIP = '.em-pill,.pow,#artClose,.hud,.cam,script,style,noscript,template,svg,rtd-w';
const BLOCK_EXTRA = '.guide,.rail-key';

export function hash(str, seed = SEED) {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}
const rnd01 = (s) => (hash(s, 0x51ed) & 0xffffff) / 16777216;

/* ------------------------------------------------------------------------------------------------ */
/* Shaders                                                                                          */
/* ------------------------------------------------------------------------------------------------ */
const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_col;   // the copy, premultiplied
uniform sampler2D u_ord;   // R: start / TS, G: sweep 0..1, B: duration / TD, A: piece mask
uniform vec4 u_tm;         // x: time, y: dir (+1 out, -1 in), z: TS, w: TD
uniform vec4 u_nz;         // x: front noise freq (1/device px), y: front jaggedness, z: device px per CSS px, w: edge width (s)
float h12(vec2 p) { vec3 p3 = fract(p.xyx * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
// release time of a device pixel: the piece's start + its sweep, made ragged by two octaves of noise and a speckle
float relOf(ivec2 q, vec4 o) {
  vec2 p = vec2(q);
  float n = vn(p * u_nz.x) * 0.62 + vn(p * u_nz.x * 2.7 + 7.3) * 0.38;
  float s = (o.g + n * u_nz.y + (h12(p) - 0.5) * 0.07) / (1.0 + u_nz.y);
  return o.r * u_tm.z + o.b * u_tm.w * clamp(s, 0.0, 1.0);
}
`;

const REM_VS = `#version 300 es
layout(location=1) in vec4 a_r;  // piece rect in device px (x0, y0, x1, y1), y down
uniform vec2 u_res;
void main() {
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = mix(a_r.xy, a_r.zw, k);
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
}`;

const REM_FS = COMMON + `
uniform vec2 u_res;
uniform float u_ghost;     // alpha of a pixel that has left (0 gone, >0 a faint ghost)
uniform vec3 u_edge;       // colour of the front
out vec4 o;
void main() {
  ivec2 q = ivec2(int(gl_FragCoord.x), int(u_res.y) - 1 - int(gl_FragCoord.y));
  vec4 c = texelFetch(u_col, q, 0);
  if (c.a < 0.003) discard;
  vec4 od = texelFetch(u_ord, q, 0);
  if (od.a < 0.5) discard;
  float age = (u_tm.x - relOf(q, od)) * u_tm.y;
  float w = u_nz.w;
  if (age > 0.0) { if (u_ghost <= 0.0) discard; o = c * u_ghost; return; }
  float heat = exp(age / w);                       // 1 right at the front, fading inward
  vec3 rgb = c.rgb;
  if (u_tm.y > 0.0) rgb = mix(rgb, rgb * 0.22 + vec3(0.05, 0.03, 0.02) * c.a, smoothstep(0.0, 1.0, heat) * 0.9);   // charring
  vec3 em = u_edge * c.a * heat * heat * (u_tm.y > 0.0 ? 1.7 : 1.2);
  o = vec4(rgb + em, c.a);
}`;

const PART_VS = COMMON + `
layout(location=0) in uvec2 a_h;   // home pixel (device px, y down)
uniform vec2 u_res;
uniform vec4 u_wind;       // xy: wind (CSS px/s), z: lift (CSS px/s), w: turbulence (CSS px)
uniform vec4 u_pp;         // x: dust size (device px), y: life (s), z: turbulence freq (1/CSS px), w: alpha
uniform vec3 u_edge;
uniform float u_flake;     // share of tumbling flakes
out vec4 v_c;
out vec3 v_e;
out vec3 v_f;
uint ih(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(uint x) { return float(ih(x) >> 8) * (1.0 / 16777216.0); }
float pot(vec2 p) { return vn(p) + 0.5 * vn(p * 2.13 + 3.7); }
vec2 curl2(vec2 p) {
  const float e = 0.3;
  float n0 = pot(p), nx = pot(p + vec2(e, 0.0)), ny = pot(p + vec2(0.0, e));
  return vec2(ny - n0, n0 - nx) / e;
}
void main() {
  ivec2 q = ivec2(a_h);
  vec4 c = texelFetch(u_col, q, 0);
  vec4 od = texelFetch(u_ord, q, 0);
  float age = (u_tm.x - relOf(q, od)) * u_tm.y;
  uint id = uint(gl_VertexID) * 8u + 977u;
  float r0 = rnd(id), r1 = rnd(id + 1u), r2 = rnd(id + 2u), r3 = rnd(id + 3u), r4 = rnd(id + 4u), r5 = rnd(id + 5u), r6 = rnd(id + 6u), r7 = rnd(id + 7u);
  float life = u_pp.y * (0.5 + 0.75 * r1);
  if (age <= 0.0 || age >= life || c.a < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; v_c = vec4(0.0); v_e = vec3(0.0); v_f = vec3(0.0); return; }
  float dpr = u_nz.z;
  vec2 pos = (vec2(q) + 0.5) / dpr;
  // 1. peel: a flake lifts off the surface
  pos += (vec2(r4, r5) - 0.5) * vec2(9.0, 7.0) * (1.0 - exp(-age * 4.5));
  pos.y -= (3.0 + 6.0 * r3) * (1.0 - exp(-age * 3.0));
  // 2. the wind picks it up (velocity eases in), lighter flakes travel further and rise more
  float k = 0.9 + 1.4 * r2;
  float wt = age - (1.0 - exp(-k * age)) / k;
  float sp = 0.45 + 0.9 * r0 * r0 + 0.35 * r3;
  pos += u_wind.xy * sp * wt;
  pos.y -= u_wind.z * (0.35 + 0.9 * r3) * wt;
  // 3. turbulence: curl noise sampled along the drifting path, so the offsets swirl as the flake moves through it
  float tg = 1.0 - exp(-age * 0.9);
  pos += curl2(pos * u_pp.z + r6 * 0.4) * u_wind.w * tg * (0.45 + 0.9 * r2);
  vec2 ndc = vec2(pos.x * dpr / u_res.x * 2.0 - 1.0, 1.0 - pos.y * dpr / u_res.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  // colour: the element's own colour turns to ash; embers glow and die; arriving dust glows warm and settles into colour
  vec3 base = c.rgb / c.a;
  vec3 ash = mix(vec3(0.33, 0.31, 0.29), vec3(0.70, 0.66, 0.61), r3 * r3);
  bool ember = r5 < 0.15;
  float flake = step(r7, u_flake);
  float lt = age / life;
  vec3 col, em;
  if (u_tm.y > 0.0) {
    col = mix(base, ash, smoothstep(0.0, 0.85, age) * 0.92);
    em = u_edge * (exp(-age * 9.0) * 0.8 + (ember ? exp(-age * (0.7 + 1.6 * r2)) * 1.1 : 0.0));
  } else {
    float near = exp(-age * 3.2);
    col = mix(mix(ash, u_edge, 0.4), base, near);
    em = u_edge * ((ember ? 1.1 : 0.22) * (0.35 + 0.65 * exp(-age * 1.5)) + exp(-age * 7.0) * 0.9);
  }
  float fade = (1.0 - smoothstep(0.42, 1.0, lt)) * min(1.0, age * 40.0 + 0.35);
  float a = c.a * fade * u_pp.w;
  float sz = u_pp.x * (0.75 + 0.7 * r2) * mix(1.0, 0.55, lt);
  float kind = 0.0;
  if (flake > 0.5) { sz = dpr * (2.0 + 3.2 * r4 * r4) * mix(1.0, 0.45, lt); kind = 1.0; a *= 0.95; }
  else if (ember) { sz = dpr * (2.2 + 2.6 * r4) * mix(1.0, 0.5, lt); kind = 2.0; a *= 0.35; }
  gl_PointSize = max(sz, 1.0);
  float dim = clamp(sz, 0.0, 1.0);
  v_c = vec4(col * a, a) * dim;
  v_e = em * fade * u_pp.w * c.a;
  float spin = (2.0 + 7.0 * r1) * (r6 < 0.5 ? -1.0 : 1.0);
  v_f = vec3(r0 * 6.2831 + age * spin, abs(cos(age * (2.5 + 6.0 * r3) + r4 * 6.2831)), kind);
}`;

const PART_FS = `#version 300 es
precision highp float;
in vec4 v_c;
in vec3 v_e;
in vec3 v_f;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float m = 1.0;
  if (v_f.z > 1.5) {                                // ember: a hot core in a soft glow
    float r2 = dot(d, d); if (r2 >= 1.0) discard;
    m = exp(-r2 * 5.0);
    o = vec4(v_c.rgb * m + v_e * (m * 2.2), v_c.a * m);
    return;
  } else if (v_f.z > 0.5) {                         // flake: a tumbling, irregular sliver
    float ca = cos(v_f.x), sa = sin(v_f.x);
    vec2 r = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y);
    r.y /= max(v_f.y, 0.12);
    float poly = max(abs(r.x) * 0.92 + abs(r.y) * 0.32, abs(r.y) + r.x * 0.18);
    m = 1.0 - smoothstep(0.72, 0.98, poly);
    if (m <= 0.0) discard;
    float lit = 0.75 + 0.5 * v_f.y;                 // catches the light as it turns
    o = vec4(v_c.rgb * m * lit + v_e * m, v_c.a * m);
    return;
  }
  o = vec4(v_c.rgb + v_e, v_c.a);                   // fine dust: a crisp pixel
}`;

/* ------------------------------------------------------------------------------------------------ */
/* DOM helpers                                                                                      */
/* ------------------------------------------------------------------------------------------------ */
function rgbaOf(s) {
  const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return [0, 0, 0, 0];
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
  return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 ? p[3] : 1];
}
function splitTop(s) { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; }
// the first linear-gradient of a computed background-image as a canvas gradient over a box
function gradientOf(ctx, str, x, y, w, h) {
  const i = str.indexOf('linear-gradient('); if (i < 0) return null;
  let d = 0, j = i + 16; for (; j < str.length; j++) { if (str[j] === '(') d++; else if (str[j] === ')') { if (!d) break; d--; } }
  const parts = splitTop(str.slice(i + 16, j)); if (!parts.length) return null;
  let ang = 180;
  if (/deg$/.test(parts[0])) ang = parseFloat(parts.shift());
  else if (/^to /.test(parts[0])) { const t = parts.shift(); ang = /top/.test(t) ? 0 : /right/.test(t) ? 90 : /left/.test(t) ? 270 : 180; }
  const stops = parts.map((p) => { const m = /(rgba?\([^)]*\)|#[0-9a-f]{3,8}|[a-z]+)\s*([\d.]+%)?/i.exec(p); return m ? [m[1], m[2] ? parseFloat(m[2]) / 100 : null] : null; }).filter(Boolean);
  if (stops.length < 2) return null;
  stops.forEach((s, k) => { if (s[1] == null) s[1] = k / (stops.length - 1); });
  const a = ang * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), L = Math.abs(w * dx) + Math.abs(h * dy), cx = x + w / 2, cy = y + h / 2;
  const g = ctx.createLinearGradient(cx - dx * L / 2, cy - dy * L / 2, cx + dx * L / 2, cy + dy * L / 2);
  try { stops.forEach(([c, p]) => g.addColorStop(clamp(p, 0, 1), c)); } catch { return null; }
  return g;
}
const STRETCH = [[50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded']];
function stretchKw(v) { if (!/%$/.test(v || '')) return v || 'normal'; const p = parseFloat(v); let best = STRETCH[4]; for (const s of STRETCH) if (Math.abs(s[0] - p) < Math.abs(best[0] - p)) best = s; return best[1]; }
function opacityChain(el) { let o = 1; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; }
function shown(el) { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.03 && (cs.clipPath === 'none' || !cs.clipPath); }
const isBoxy = (el, cs) => {
  if (el.tagName === 'BUTTON') return true;
  const bg = rgbaOf(cs.backgroundColor)[3] > 0.04 || (cs.backgroundImage && cs.backgroundImage !== 'none');
  const bd = parseFloat(cs.borderTopWidth) > 0 && rgbaOf(cs.borderTopColor)[3] > 0.05;
  if (!bg && !bd) return false;
  if (/(^|\s)text(\s|$)/.test(cs.webkitBackgroundClip || cs.backgroundClip || '')) return false;   // gradient text, not a box
  const r = el.getBoundingClientRect(); return r.width * r.height < innerWidth * innerHeight * 0.08;
};

/* ------------------------------------------------------------------------------------------------ */
/* The library                                                                                      */
/* ------------------------------------------------------------------------------------------------ */
const LIVE = new Set();   // live instances: a new selection makes any other one hand the page back first

export function createDust(host, opt = {}) {
  const mobile = host.mobile;
  const dprWant = Math.min(window.devicePixelRatio || 1, 2);
  const cv = host.layer({ z: opt.z || 'under', dpr: dprWant });
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  // a software rasteriser (SwiftShader, llvmpipe) can't push desktop counts: degrade hard
  let soft = false;
  try { const ext = gl && gl.getExtension('WEBGL_debug_renderer_info'); const rn = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : ''; soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rn); } catch {}
  const BUDGET = opt.budget || (soft ? 16000 : mobile ? 55000 : 170000);
  let pieces = [], wraps = [], selected = false, domState = 'shown';
  let src = null, sctx = null, ord = null, octx = null;
  let P = null, tCol = null, tOrd = null, vbo = null, ibo = null, vao = null, rvao = null;
  let nPart = 0, nRect = 0, cover = 1, bw = 0, bh = 0, dpr = 1, capW = 0, capH = 0;
  const run = { on: false, T: 0, dir: 1, speed: 1, end: 1, ghost: 0, edge: [1, 0.45, 0.14], life: LIFE, onEnd: null, wind: [1, 0, 0, 0] };
  let drewLast = false, dead = false;

  /* ---------- GL ---------- */
  function sh(type, s) { const o = gl.createShader(type); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }
  function prog(vs, fs) {
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  if (gl) {
    try {
      P = { rem: prog(REM_VS, REM_FS), part: prog(PART_VS, PART_FS) };
      const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
      tCol = tex(); tOrd = tex();
      vbo = gl.createBuffer(); ibo = gl.createBuffer();
      vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_SHORT, 0, 0);
      rvao = gl.createVertexArray(); gl.bindVertexArray(rvao); gl.bindBuffer(gl.ARRAY_BUFFER, ibo); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
      gl.bindVertexArray(null);
    } catch (e) { console.warn('dust: GL init failed', e); P = null; }
  }
  const glOk = () => !!(P && gl && !gl.isContextLost());

  /* ---------- selection: half the page, deterministic ---------- */
  function blocks() {
    const list = [...host.textBlocks(), ...document.querySelectorAll(BLOCK_EXTRA)];
    const out = [];
    for (const b of list) {
      if (!b || out.includes(b) || b.closest('.em-pill') || out.some((o) => o.contains(b) || b.contains(o))) continue;
      const r = b.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      if (opacityChain(b) < 0.08 || getComputedStyle(b).visibility === 'hidden') continue;
      out.push(b);
    }
    return out;
  }
  function units(block) {
    const out = [];
    const walk = (el) => {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) { const re = /\S+/g; let m; while ((m = re.exec(n.data))) out.push({ kind: 'word', node: n, s: m.index, e: m.index + m[0].length, text: m[0] }); continue; }
        if (n.nodeType !== 1 || n.matches(SKIP) || !shown(n)) continue;
        const cs = getComputedStyle(n);
        if (n.tagName === 'IMG') { if (n.complete && n.naturalWidth) out.push({ kind: 'img', el: n, text: 'img:' + (n.getAttribute('src') || '') }); continue; }
        if (n !== block && isBoxy(n, cs)) { const r = n.getBoundingClientRect(); if (r.width > 1 && r.height > 1) out.push({ kind: 'box', el: n, text: 'box:' + n.textContent.trim().slice(0, 40) }); continue; }
        walk(n);
      }
    };
    if (block.tagName === 'IMG') { if (block.complete && block.naturalWidth) out.push({ kind: 'img', el: block, text: 'img:' + block.getAttribute('src') }); }
    else walk(block);
    return out;
  }
  function select(seed = SEED) {
    if (selected) return pieces.length;
    for (const o of LIVE) if (o !== me) o();
    LIVE.add(me);
    pieces = []; wraps = [];
    // stations: half, by a hash of their id
    const st = host.stations().filter((s) => s.el && s.el.isConnected);
    const keep = Math.round(st.length / 2);
    st.map((s) => ({ s, h: hash('st:' + s.id, seed) })).sort((a, b) => a.h - b.h).slice(0, keep)
      .forEach(({ s }) => pieces.push({ kind: 'st', el: s.el, id: s.id, own: +getComputedStyle(s.el).opacity || 1, key: 'st:' + s.id }));
    // text blocks: half of every block's units; single-unit blocks are balanced against each other
    const singles = [], picked = [];
    blocks().forEach((b, bi) => {
      const us = units(b); if (!us.length) return;
      const seen = {};
      us.forEach((u) => { const k = u.text; seen[k] = (seen[k] || 0) + 1; u.h = hash(k + '#' + seen[k], seed); });
      if (us.length === 1) { singles.push(us[0]); return; }
      const n = Math.floor(us.length / 2) + (us.length % 2 ? hash('odd:' + bi + us[0].text, seed) & 1 : 0);
      [...us].sort((a, b) => a.h - b.h).slice(0, n).forEach((u) => picked.push(u));
    });
    singles.sort((a, b) => a.h - b.h).slice(0, Math.ceil(singles.length / 2)).forEach((u) => picked.push(u));
    // wrap the picked words (grouped per text node), keep boxes and images as they are
    const byNode = new Map();
    for (const u of picked) {
      if (u.kind === 'word') { if (!byNode.has(u.node)) byNode.set(u.node, []); byNode.get(u.node).push(u); }
      else pieces.push({ kind: u.kind, el: u.el, own: +getComputedStyle(u.el).opacity || 1, key: u.text });
    }
    for (const [node, us] of byNode) {
      const parent = node.parentNode; if (!parent) continue;
      us.sort((a, b) => a.s - b.s);
      const frag = document.createDocumentFragment(), ins = []; let at = 0;
      for (const u of us) {
        if (u.s > at) { const t = document.createTextNode(node.data.slice(at, u.s)); frag.append(t); ins.push(t); }
        const w = document.createElement('rtd-w'); w.textContent = node.data.slice(u.s, u.e); frag.append(w); ins.push(w);
        pieces.push({ kind: 'word', el: w, own: 1, key: u.text });
        at = u.e;
      }
      if (at < node.data.length) { const t = document.createTextNode(node.data.slice(at)); frag.append(t); ins.push(t); }
      parent.replaceChild(frag, node);
      wraps.push({ node, parent, ins });
    }
    selected = true;
    return pieces.length;
  }

  /* ---------- DOM state of the picked pieces ---------- */
  function setDom(state, ghostA = 0.14) {
    domState = state;
    for (const pc of pieces) {
      const s = pc.el.style;
      if (!pc.saved) pc.saved = { v: s.visibility, o: s.opacity, t: s.transition };
      if (state === 'hidden') { s.visibility = 'hidden'; s.opacity = pc.saved.o; }
      else if (state === 'ghost') { s.visibility = pc.saved.v; s.transition = 'opacity .8s'; s.opacity = String(+(pc.own * ghostA).toFixed(3)); }
      else { s.visibility = pc.saved.v; s.opacity = pc.saved.o; s.transition = pc.saved.t; }
    }
  }
  // ghosts fade back to full strength through their own opacity transition (restoreDom() later drops the overrides)
  function fadeBack(ms = 900) {
    for (const pc of pieces) { if (!pc.saved) continue; const s = pc.el.style; s.transition = `opacity ${ms}ms`; s.visibility = pc.saved.v; s.opacity = pc.saved.o || String(pc.own); }
    domState = 'shown';
  }
  function restoreDom() {
    for (const pc of pieces) if (pc.saved) { const s = pc.el.style; s.visibility = pc.saved.v; s.opacity = pc.saved.o; s.transition = pc.saved.t; }
    for (let i = wraps.length - 1; i >= 0; i--) {
      const { node, parent, ins } = wraps[i];
      if (ins[0] && ins[0].parentNode === parent) { parent.insertBefore(node, ins[0]); ins.forEach((n) => n.remove()); }
    }
    pieces = []; wraps = []; selected = false; domState = 'shown';
  }

  /* ---------- rasterise ---------- */
  const fontCache = new Map();
  function styleFor(ctx, el) {
    let st = fontCache.get(el); if (st) return st;
    const cs = getComputedStyle(el);
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.font = font; const kw = stretchKw(cs.fontStretch); if ('fontStretch' in ctx) { try { ctx.fontStretch = kw; } catch {} }
    const m = ctx.measureText('Hg');
    st = { font, kw, asc: m.fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8, desc: m.fontBoundingBoxDescent || parseFloat(cs.fontSize) * 0.2, tt: cs.textTransform, fill: cs.color, grad: null };
    if (rgbaOf(cs.webkitTextFillColor || cs.color)[3] < 0.02) {      // gradient text: the nearest ancestor that paints it
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const c2 = getComputedStyle(e);
        if (c2.backgroundImage && c2.backgroundImage !== 'none' && /text/.test(c2.webkitBackgroundClip || c2.backgroundClip || '')) { const r = e.getBoundingClientRect(); st.grad = gradientOf(ctx, c2.backgroundImage, r.left, r.top, r.width, r.height); break; }
      }
      if (!st.grad) { const r = el.getBoundingClientRect(); st.grad = gradientOf(ctx, 'linear-gradient(180deg,#F4F5F2 0%,#DCDFDB 36%,#9FA7A3 61%,#CBD0CC 100%)', r.left, r.top, r.width, r.height); }
    }
    fontCache.set(el, st); return st;
  }
  const range = document.createRange();
  function drawText(ctx, root, alpha) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const pe = n.parentElement; if (!pe) continue;
      if (pe !== root && (pe.closest(SKIP.replace(',rtd-w', '')) || !shown(pe))) continue;
      const st = styleFor(ctx, pe);
      ctx.font = st.font; if ('fontStretch' in ctx) { try { ctx.fontStretch = st.kw; } catch {} }
      ctx.fillStyle = st.grad || st.fill; ctx.globalAlpha = alpha;
      const d = n.data; let prevSpace = true;
      for (let i = 0; i < d.length; i++) {
        const ch = d[i];
        if (/\s/.test(ch)) { prevSpace = true; continue; }
        range.setStart(n, i); range.setEnd(n, i + 1);
        const rs = range.getClientRects(); if (!rs.length) { prevSpace = false; continue; }
        const r = rs[0]; if (r.width <= 0) { prevSpace = false; continue; }
        let g = ch;
        if (st.tt === 'uppercase') g = ch.toUpperCase(); else if (st.tt === 'lowercase') g = ch.toLowerCase(); else if (st.tt === 'capitalize' && prevSpace) g = ch.toUpperCase();
        prevSpace = false;
        ctx.fillText(g, r.left, r.top + (r.height - st.asc - st.desc) / 2 + st.asc);
      }
    }
    ctx.globalAlpha = 1;
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect && r > 0) ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else ctx.rect(x, y, w, h); }
  function drawBox(ctx, el, alpha) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    ctx.globalAlpha = alpha;
    const rad = parseFloat(cs.borderTopLeftRadius) || 0;
    roundRect(ctx, r.left, r.top, r.width, r.height, rad);
    const g = cs.backgroundImage && cs.backgroundImage !== 'none' ? gradientOf(ctx, cs.backgroundImage, r.left, r.top, r.width, r.height) : null;
    const bgc = rgbaOf(cs.backgroundColor);
    if (g) { ctx.fillStyle = g; ctx.fill(); } else if (bgc[3] > 0.01) { ctx.fillStyle = cs.backgroundColor; ctx.fill(); }
    const bwid = parseFloat(cs.borderTopWidth) || 0;
    if (bwid > 0 && rgbaOf(cs.borderTopColor)[3] > 0.02) { ctx.lineWidth = bwid; ctx.strokeStyle = cs.borderTopColor; roundRect(ctx, r.left + bwid / 2, r.top + bwid / 2, r.width - bwid, r.height - bwid, Math.max(0, rad - bwid / 2)); ctx.stroke(); }
    ctx.globalAlpha = 1;
    drawText(ctx, el, alpha);
    return [r.left, r.top, r.width, r.height, 3];
  }
  function drawImg(ctx, el, alpha) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    let x = r.left, y = r.top, w = r.width, h = r.height;
    const iw = el.naturalWidth, ih = el.naturalHeight;
    if (cs.objectFit === 'contain' && iw && ih) { const k = Math.min(w / iw, h / ih); const dw = iw * k, dh = ih * k; x += (w - dw) / 2; y += (h - dh) / 2; w = dw; h = dh; }
    const f = (cs.filter || 'none').replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, '').trim();
    if ('filter' in ctx && f && f !== 'none') ctx.filter = f;
    ctx.globalAlpha = alpha; try { ctx.drawImage(el, x, y, w, h); } catch {}
    ctx.globalAlpha = 1; if ('filter' in ctx) ctx.filter = 'none';
    return [r.left, r.top, r.width, r.height, 4];
  }
  function drawStation(ctx, el, alpha) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = r.width / 2;
    ctx.save(); ctx.globalAlpha = alpha;
    const bc = cs.borderTopColor, bwid = parseFloat(cs.borderTopWidth) || 1.5;
    if (cs.boxShadow && cs.boxShadow !== 'none') { ctx.shadowColor = bc; ctx.shadowBlur = rad * 0.9 * dpr; }
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, TAU); ctx.fillStyle = rgbaOf(cs.backgroundColor)[3] > 0 ? cs.backgroundColor : '#070A08'; ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    const th = el.querySelector('.th'), img = th && th.querySelector('img');
    if (th && shown(th)) {
      const tr = th.getBoundingClientRect();
      ctx.save(); ctx.beginPath(); ctx.arc(tr.left + tr.width / 2, tr.top + tr.height / 2, tr.width / 2, 0, TAU); ctx.clip();
      if (img && img.complete && img.naturalWidth && +getComputedStyle(img).opacity > 0.3) { try { ctx.drawImage(img, tr.left, tr.top, tr.width, tr.height); } catch {} }
      ctx.restore();
    }
    ctx.lineWidth = bwid; ctx.strokeStyle = bc; ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.5, rad - bwid / 2), 0, TAU); ctx.stroke();
    const af = getComputedStyle(el, '::after');
    if (af && af.content && af.content !== 'none' && af.display !== 'none') {   // the 'essential' dot
      const ar = (parseFloat(af.width) || 7) / 2;
      ctx.beginPath(); ctx.arc(r.right - (parseFloat(af.right) || 0) - ar, r.top + (parseFloat(af.top) || 0) + ar, ar, 0, TAU); ctx.fillStyle = af.backgroundColor; ctx.fill();
    }
    ctx.restore();
    const pad = cs.boxShadow && cs.boxShadow !== 'none' ? rad * 1.1 + 4 : 5;
    return [r.left, r.top, r.width, r.height, pad];
  }

  // o.timing(piece, rect) -> { ts, td }; o.wind: [x, y] unit direction the front sweeps along
  function capture(o = {}) {
    if (!selected) select(o.seed);
    if (!glOk()) return false;
    const t0 = performance.now();
    bw = cv.width; bh = cv.height; dpr = bw / innerWidth; capW = innerWidth; capH = innerHeight;
    if (!src || src.width !== bw || src.height !== bh) {
      src = document.createElement('canvas'); src.width = bw; src.height = bh; sctx = src.getContext('2d', { willReadFrequently: true });
      ord = document.createElement('canvas'); ord.width = bw; ord.height = bh; octx = ord.getContext('2d');
    }
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, bw, bh); sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.textBaseline = 'alphabetic'; sctx.textAlign = 'left'; if ('letterSpacing' in sctx) sctx.letterSpacing = '0px';
    octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, bw, bh);
    fontCache.clear();
    for (const pc of pieces) if (pc.saved) pc.el.style.visibility = pc.saved.v;   // inherited visibility would hide box contents
    const wind = o.wind || [0.95, -0.31];
    const rects = [];
    let maxEnd = 0;
    for (const pc of pieces) {
      if (!pc.el.isConnected) continue;
      const alpha = clamp(pc.own * opacityChain(pc.el.parentElement), 0, 1);
      let b;
      if (pc.kind === 'st') b = drawStation(sctx, pc.el, alpha);
      else if (pc.kind === 'img') b = drawImg(sctx, pc.el, alpha);
      else if (pc.kind === 'box') b = drawBox(sctx, pc.el, alpha);
      else { const r = pc.el.getBoundingClientRect(); drawText(sctx, pc.el, alpha); b = [r.left, r.top, r.width, r.height, 3]; }
      const [x, y, w, h, pad] = b;
      if (w <= 0 || h <= 0 || x > innerWidth || y > innerHeight || x + w < 0 || y + h < 0) continue;
      const tm = (o.timing && o.timing(pc, { x, y, w, h, cx: x + w / 2, cy: y + h / 2 })) || { ts: 0.2, td: 0.8 };
      const ts = clamp(tm.ts, 0, TS), td = clamp(tm.td, 0.08, TD);
      maxEnd = Math.max(maxEnd, ts + td);
      const x0 = Math.max(0, Math.floor((x - pad) * dpr)), y0 = Math.max(0, Math.floor((y - pad) * dpr)), x1 = Math.min(bw, Math.ceil((x + w + pad) * dpr)), y1 = Math.min(bh, Math.ceil((y + h + pad) * dpr));
      if (x1 <= x0 || y1 <= y0) continue;
      // release field: R start, G sweep along the wind (with a little per-piece jitter), B duration
      const ja = (rnd01(pc.key + pc.kind) - 0.5) * 0.5, ca = Math.cos(ja), sa = Math.sin(ja);
      const dx = wind[0] * ca - wind[1] * sa, dy = wind[0] * sa + wind[1] * ca;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2, hh = (y1 - y0) / 2, ext = Math.abs(dx) * hw + Math.abs(dy) * hh;
      const R = Math.round(ts / TS * 255), B = Math.round(td / TD * 255);
      const g = octx.createLinearGradient(cx - dx * ext, cy - dy * ext, cx + dx * ext, cy + dy * ext);
      g.addColorStop(0, `rgb(${R},0,${B})`); g.addColorStop(1, `rgb(${R},255,${B})`);
      octx.fillStyle = g; octx.fillRect(x0, y0, x1 - x0, y1 - y0);
      rects.push(x0, y0, x1, y1);
    }
    if (domState === 'hidden') for (const pc of pieces) pc.el.style.visibility = 'hidden';
    // the copy is drawn as one quad over the union of the pieces (no double blending where padded rects overlap)
    nRect = rects.length ? 1 : 0;
    if (nRect) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < rects.length; i += 4) { a = Math.min(a, rects[i]); b = Math.min(b, rects[i + 1]); c = Math.max(c, rects[i + 2]); d = Math.max(d, rects[i + 3]); } uni[0] = a; uni[1] = b; uni[2] = c; uni[3] = d; }
    // particles: one per opaque pixel, budgeted
    let cap = 1 << 18, list = new Uint16Array(cap * 2), n = 0;
    const seen = new Uint8Array(bw * bh);
    for (let i = 0; i < rects.length; i += 4) {
      const x0 = rects[i], y0 = rects[i + 1], w = rects[i + 2] - x0, h = rects[i + 3] - y0;
      const px = sctx.getImageData(x0, y0, w, h).data;
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        if (px[(yy * w + xx) * 4 + 3] < 30) continue;
        const gi = (y0 + yy) * bw + x0 + xx; if (seen[gi]) continue; seen[gi] = 1;
        if (n >= cap) { const nl = new Uint16Array(cap * 4); nl.set(list); list = nl; cap *= 2; }
        list[n * 2] = x0 + xx; list[n * 2 + 1] = y0 + yy; n++;
      }
    }
    let keep = n;
    if (n > BUDGET) {   // thin evenly (a hashed keep test, so the sample has no pattern)
      const p = BUDGET / n; let j = 0, s = 0x9e3779b9;
      for (let i = 0; i < n; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; if ((s >>> 0) / 4294967296 < p) { list[j * 2] = list[i * 2]; list[j * 2 + 1] = list[i * 2 + 1]; j++; } }
      keep = j;
    }
    cover = n ? n / Math.max(1, keep) : 1;
    nPart = keep;
    // upload
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, tCol); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, tOrd); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ord);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, keep * 2), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, ibo); gl.bufferData(gl.ARRAY_BUFFER, uni, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    run.maxEnd = maxEnd;
    stats.soft = soft;
    stats.capture = { ms: Math.round(performance.now() - t0), pieces: pieces.length, rects: rects.length / 4, pixels: n, particles: keep, buffer: bw + 'x' + bh };
    return true;
  }
  const stats = {}, uni = new Float32Array(4);

  /* ---------- playback ---------- */
  // o: { dir: 1 | -1, speed, ghost (alpha of the not-yet-rebuilt / gone copy), edge [r,g,b], life, onEnd }
  function play(o = {}) {
    const W = innerWidth, H = innerHeight, red = host.reduced;
    run.on = true; run.dir = o.dir || 1; run.speed = o.speed || 1; run.ghost = o.ghost || 0; run.edge = o.edge || (run.dir > 0 ? [1, 0.42, 0.12] : [1, 0.74, 0.36]);
    run.life = (o.life || LIFE) * (red ? 0.8 : 1);
    const ws = (o.windSpeed || 1) * Math.max(110, Math.min(W, 1600) * 0.12) * (red ? 0.45 : 1);
    const wd = o.wind || [0.95, -0.31];
    run.wind = [wd[0] * ws, wd[1] * ws * 0.4, (o.lift ?? 1) * Math.max(26, H * 0.045) * (red ? 0.5 : 1), (o.turb ?? 1) * Math.max(40, Math.min(W, H) * 0.09) * (red ? 0.35 : 1)];
    run.end = run.dir > 0 ? (run.maxEnd || 2) + run.life * 1.25 + 0.2 : (run.maxEnd || 2) + 0.1;
    run.T = o.from ?? 0;
    run.onEnd = o.onEnd || null;
    if (o.hideNow !== false && run.dir > 0) setDom('hidden');
    if (run.dir < 0) setDom('hidden');   // the GL copy (with its ghost) stands in for the DOM until everything has landed
    draw();
  }
  function reverse(speed = 1.5, onEnd) {
    if (!run.on) return false;
    run.speed = -Math.abs(speed); if (onEnd !== undefined) run.onEnd = onEnd;
    if (run.dir > 0) run.T = Math.min(run.T, (run.maxEnd || 2) + run.life * 1.25);
    return true;
  }
  function finish() {
    const dir = run.dir, sp = run.speed;
    run.on = false;
    // out finished forwards: the pieces stay hidden. Anything that ends with the copy whole hands back to the DOM.
    const whole = (dir > 0 && sp < 0) || (dir < 0 && sp > 0);
    if (whole) setDom('shown');
    clear();
    const cb = run.onEnd; run.onEnd = null; if (cb) cb(whole ? 'whole' : 'gone');
  }
  function clear() { if (glOk() && drewLast) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } drewLast = false; }
  function draw() {
    if (!glOk() || !run.on) return;
    if (cv.width !== bw || cv.height !== bh) { run.T = run.speed > 0 ? run.end : 0; finish(); return; }   // resized mid-run: settle
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, bw, bh);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tCol);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tOrd);
    const nf = 1 / (9 * dpr), edgeW = 0.11;
    const common = (u) => { gl.uniform1i(u.u_col, 0); gl.uniform1i(u.u_ord, 1); gl.uniform4f(u.u_tm, run.T, run.dir, TS, TD); gl.uniform4f(u.u_nz, nf, 0.42, dpr, edgeW); gl.uniform2f(u.u_res, bw, bh); gl.uniform3fv(u.u_edge, run.edge); };
    // what is left of each piece
    let u = P.rem.u; gl.useProgram(P.rem.p); common(u); gl.uniform1f(u.u_ghost, run.ghost);
    gl.bindVertexArray(rvao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nRect);
    // the dust
    u = P.part.u; gl.useProgram(P.part.p); common(u);
    gl.uniform4fv(u.u_wind, run.wind);
    gl.uniform4f(u.u_pp, dpr * (mobile ? 1.15 : 1.0) * Math.sqrt(cover) * 1.05, run.life, 1 / Math.max(90, Math.min(innerWidth, innerHeight) * 0.16), 1);
    gl.uniform1f(u.u_flake, host.reduced ? 0.03 : 0.075);
    gl.bindVertexArray(vao); gl.drawArrays(gl.POINTS, 0, nPart);
    gl.bindVertexArray(null);
    drewLast = true;
  }
  function frame(dt) {
    if (!run.on) return false;
    run.T += dt * run.speed;
    if ((run.speed > 0 && run.T >= run.end) || (run.speed < 0 && run.T <= 0)) { finish(); return false; }
    draw();
    return true;
  }
  function me() { run.on = false; run.onEnd = null; restoreDom(); clear(); }
  function destroy() {
    if (dead) return; dead = true; LIVE.delete(me);
    run.on = false; run.onEnd = null;
    restoreDom();
    if (gl && !gl.isContextLost()) {
      [tCol, tOrd].forEach((t) => t && gl.deleteTexture(t)); [vbo, ibo].forEach((b) => b && gl.deleteBuffer(b));
      [vao, rvao].forEach((v) => v && gl.deleteVertexArray(v)); if (P) { gl.deleteProgram(P.rem.p); gl.deleteProgram(P.part.p); }
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    src = ord = sctx = octx = null;
  }

  return {
    select, capture, play, reverse, frame, setDom, fadeBack, restoreDom, destroy, clear,
    get running() { return run.on; }, get T() { return run.T; }, get dir() { return run.dir; }, get speed() { return run.speed; },
    get end() { return run.end; }, get maxEnd() { return run.maxEnd || 0; }, get dom() { return domState; }, get count() { return pieces.length; },
    get pieces() { return pieces; }, get gl() { return glOk(); }, stats, canvas: cv,
  };
}

/* ------------------------------------------------------------------------------------------------ */
/* Shared FX helpers for the two Gauntlets                                                          */
/* ------------------------------------------------------------------------------------------------ */
const CAM_D = 1 / Math.tan(14 * Math.PI / 180);   // artifact.js camera (28° fov): the image plane fills the hero square

// Where points of the artifact image land on screen. The stage tilts the relief toward the pointer on a spring (copied
// here) and sways on its own clock (unknown here), so every few frames the stones are found in the rendered stage
// (a tiny scaled read of #art3d around them) and the prediction is corrected by their measured offset.
export function createTracker(host, refs) {
  // refs: [{ u, v, hue }] stones with a distinctive hue, used to measure the offset
  let rx = 0, ry = 0, vx = 0, vy = 0, px = 0, py = 0, ox = 0, oy = 0, n = 0, miss = 0;
  const art = document.getElementById('art3d');
  const PW = 72, PH = 48;
  let probe = null, pc = null;
  try { probe = document.createElement('canvas'); probe.width = PW; probe.height = PH; pc = probe.getContext('2d'); } catch { pc = null; }
  const out = [0, 0];
  function raw(u, v, z, h) {
    const x = (u - 0.5) * 2, y = (0.5 - v) * 2;
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
    const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
    const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
    const k = CAM_D / (CAM_D - z2);
    out[0] = h.x + x2 * k * h.s * 0.6; out[1] = h.y - y1 * k * h.s * 0.6;
    return out;
  }
  function rgbHue(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 1) return [0, 0, mx / 255];
    let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360;
    return [hh, d / mx, mx / 255];
  }
  function measure(h) {
    if (!pc || !art || !art.width || h.s < 40) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const pts = refs.map((r) => { const p = raw(r.u, r.v, r.z ?? 0.12, h); const q = [p[0] + ox, p[1] + oy]; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); return q; });
    const pad = h.s * 0.08; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const k = art.width / innerWidth, sw = (x1 - x0), sh = (y1 - y0);
    if (sw <= 2 || sh <= 2) return;
    let d;
    try { pc.clearRect(0, 0, PW, PH); pc.drawImage(art, x0 * k, y0 * k, sw * k, sh * k, 0, 0, PW, PH); d = pc.getImageData(0, 0, PW, PH).data; } catch { pc = null; return; }
    const fx = PW / sw, fy = PH / sh, win = h.s * 0.05;
    let sx = 0, sy = 0, sw2 = 0;
    refs.forEach((r, i) => {
      const cx = (pts[i][0] - x0) * fx, cy = (pts[i][1] - y0) * fy, rx2 = win * fx, ry2 = win * fy;
      let ax = 0, ay = 0, aw = 0;
      for (let yy = Math.max(0, Math.floor(cy - ry2)); yy < Math.min(PH, Math.ceil(cy + ry2)); yy++) for (let xx = Math.max(0, Math.floor(cx - rx2)); xx < Math.min(PW, Math.ceil(cx + rx2)); xx++) {
        const j = (yy * PW + xx) * 4; const [hu, s, v] = rgbHue(d[j], d[j + 1], d[j + 2]);
        let dh = Math.abs(hu - r.hue); if (dh > 180) dh = 360 - dh;
        if (dh > 24 || s < 0.45 || v < 0.45) continue;
        const w = s * v * v; ax += xx * w; ay += yy * w; aw += w;
      }
      if (aw > 0.6) { const w = Math.min(aw, 6); sx += (ax / aw / fx + x0 - pts[i][0]) * w; sy += (ay / aw / fy + y0 - pts[i][1]) * w; sw2 += w; }
    });
    if (sw2 > 0.6) { const lim = h.s * 0.09; ox = clamp(ox + clamp(sx / sw2, -lim, lim) * 0.6, -h.s * 0.12, h.s * 0.12); oy = clamp(oy + clamp(sy / sw2, -lim, lim) * 0.6, -h.s * 0.12, h.s * 0.12); miss = 0; }
    else if (++miss > 6) { ox *= 0.9; oy *= 0.9; }
  }
  return {
    frame(dt, input) {
      if (input && input.src) { px = clamp(input.x / innerWidth * 2 - 1, -1, 1); py = -clamp(input.y / innerHeight * 2 - 1, -1, 1); }
      const range = 35 * Math.PI / 180, tY = px * range, tX = -py * range;
      const ns = Math.max(1, Math.ceil(Math.min(dt, 0.1) * 120)), hh = Math.min(dt, 0.1) / ns;
      for (let i = 0; i < ns; i++) { vx += (40 * (tX - rx) - 9.5 * vx) * hh; rx += vx * hh; vy += (40 * (tY - ry) - 9.5 * vy) * hh; ry += vy * hh; }
      if ((++n % 5) === 0) measure(host.hero());
    },
    // screen position of image point (u, v) at relief depth z
    at(u, v, z = 0.12, h = host.hero()) { const p = raw(u, v, z, h); return [p[0] + ox, p[1] + oy]; },
    get offset() { return [ox, oy]; },
  };
}

// a soft glow and a four-point star, pre-tinted (drawn with 'lighter')
export function glowSprite(rgb, size = 128, core = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  const [r, gg, b] = rgb;
  g.addColorStop(0, `rgba(${Math.min(255, r + 160 * core)},${Math.min(255, gg + 160 * core)},${Math.min(255, b + 160 * core)},1)`);
  g.addColorStop(0.1, `rgba(${r},${gg},${b},0.85)`); g.addColorStop(0.32, `rgba(${r},${gg},${b},0.28)`); g.addColorStop(0.62, `rgba(${r},${gg},${b},0.07)`); g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
}
export function starSprite(rgb, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); const h = size / 2;
  const [r, g, b] = rgb;
  const ray = (ang, len, wid, a) => {
    x.save(); x.translate(h, h); x.rotate(ang); x.scale(1, wid / len);
    const gr = x.createRadialGradient(0, 0, 0, 0, 0, len);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.08, `rgba(${Math.min(255, r + 90)},${Math.min(255, g + 90)},${Math.min(255, b + 90)},${a * 0.8})`);
    gr.addColorStop(0.35, `rgba(${r},${g},${b},${a * 0.25})`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr; x.beginPath(); x.arc(0, 0, len, 0, TAU); x.fill(); x.restore();
  };
  x.globalCompositeOperation = 'lighter';
  ray(0, h, 3.2, 1); ray(Math.PI / 2, h * 0.62, 2.6, 0.85); ray(Math.PI / 4, h * 0.3, 1.6, 0.4); ray(-Math.PI / 4, h * 0.3, 1.6, 0.4);
  const gl2 = x.createRadialGradient(h, h, 0, h, h, h * 0.16); gl2.addColorStop(0, 'rgba(255,255,255,1)'); gl2.addColorStop(0.4, `rgba(${r},${g},${b},0.6)`); gl2.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gl2; x.fillRect(0, 0, size, size);
  return c;
}
// a ring band drawn as an annulus filled with a radial gradient: stops = [[t (0 inner .. 1 outer), 'rgba(...)'], ...]
export function ring(ctx, x, y, r0, r1, stops) {
  if (r1 <= 0.5) return; r0 = Math.max(0, r0);
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r1, 0, TAU); if (r0 > 0) ctx.arc(x, y, r0, 0, TAU, true); ctx.fill('evenodd');
}
