// Road to Doomsday v5 · power: Doom's Sorcery (Avengers: Doomsday · Doctor Doom's mask). The finale stop.
//
// Idle: the mask's eyes burn emerald and faint runic sigils orbit it on a tilted ring.
// Channel: raise an open palm (or hold the mouse / a finger on the backdrop). Mystic lightning crackles from every
//   fingertip (or the pointer) to the mask and between the fingers; the sigils spin up, the edges of the screen darken.
// Unleash: spread / push (or release the pointer, or the "Unleash" button). The page is unveiled, a blast of light and
//   three rings of runes expand from the mask, bolts strike every text box on the page and the screen's edges, then
//   lightning crawls along their outlines. Flash, shake, "Doom reigns."
// Clench: a fast fist crushes it all: every bolt, rune and spark spirals into the fist, one point of light, then quiet.
//
// Drawing: one WebGL2 layer. Every bolt, rune, spark and glow is light, accumulated additively into a half-float
// energy buffer (green energy + white-hot core), bloomed at 1/4 and 1/16 resolution, then tone-mapped emerald
// (hot cores saturate to white). The eye glows follow the 3D relief: the stage's turn/sway/bob is modelled from
// artifact.js and corrected a couple of times a second by finding the emerald-lit eye openings in the stage canvas
// (a tiny readback; skipped during the big moments). Debug: host.shared.doomDbg.debug (removed on destroy).

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const eOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const HINT = { hand: 'Raise your open hand', pointer: "Hold to channel Doom's power", touch: "Hold to channel Doom's power" };

// artifact.js stage geometry: the image plane spans [-1, 1] and fills hero.s * COVER CSS px
const COVER = 1.2, CAM_D = 1 / Math.tan(14 * DEG);
// points on the mask in plane units (x right, y up, z = relief height about the pivot), measured from doom.webp + depth
const EYE_L = [-0.34, 0.108, 0.01], EYE_R = [-0.03, 0.118, -0.06];
const ANCH = [
  [-0.34, 0.108, 0.01], [-0.03, 0.118, -0.06], [-0.18, 0.24, 0.2], [-0.15, 0.4, 0.15], [-0.22, -0.08, 0.2],
  [-0.2, -0.25, 0.17], [0.05, -0.12, 0.04], [-0.36, -0.1, 0.04], [-0.18, -0.4, 0.12], [0.08, 0.3, 0.02],
];
const NA = ANCH.length;

// runes: polylines in a unit box (y down); 'c' entries are circles [x, y, r]
const RUNE_SRC = [
  [[0, 1, 0, -1], [0, -0.2, 0.6, -0.8], [0, 0.25, 0.6, -0.35]],
  [[0, 1, 0, -1], [0, -0.3, -0.6, -1], [0, -0.3, 0.6, -1]],
  [[0, -1, 0.55, 0, 0, 1, -0.55, 0, 0, -1], [0, -0.5, 0, 0.5]],
  [[-0.5, -1, -0.5, 1, 0.5, -1, 0.5, 1, -0.5, -1]],
  [[-0.6, 1, 0.45, -0.1, 0, -0.65, -0.45, -0.1, 0.6, 1]],
  [[0, 1, 0, -1], [-0.55, -0.45, 0, -1, 0.55, -0.45]],
  [[0.45, -1, -0.35, -0.15, 0.35, 0.15, -0.45, 1]],
  [[0, 1, 0, -1], { c: [0, -0.05, 0.42] }],
  [[-0.45, -1, -0.45, 1], [0.45, -1, 0.45, 1], [-0.45, -0.3, 0.45, 0.3]],
  [[0, -1, 0, 1], [0, 0.3, -0.6, 1], [0, 0.3, 0.6, 1], [-0.4, -0.45, 0.4, -0.45]],
  [[0, -1, 0.7, 0.8, -0.7, 0.8, 0, -1], { c: [0, 0.3, 0.16] }],
  [[-0.5, -1, 0.5, 1], [0.5, -1, -0.5, 1], [-0.5, -1, 0.5, -1], [-0.5, 1, 0.5, 1]],
];
const RUNES = RUNE_SRC.map((r) => r.map((s) => {
  if (Array.isArray(s)) return s;
  const [cx, cy, rr] = s.c, o = [];
  for (let i = 0; i <= 14; i++) { const a = i / 14 * TAU; o.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  return o;
}));

/* ------------------------------------------------------------------ shaders ------------------------------------------------------------------ */
const GEO_VS = `#version 300 es
layout(location=0) in vec2 a_p;
layout(location=1) in vec3 a_u;     // u (along, in half-widths), v (across), Lh (segment length in half-widths)
layout(location=2) in vec2 a_i;     // green energy, white-hot energy
uniform vec2 u_res;
out vec3 v_u; out vec2 v_i;
void main() {
  v_u = a_u; v_i = a_i;
  gl_Position = vec4(a_p.x / u_res.x * 2.0 - 1.0, 1.0 - a_p.y / u_res.y * 2.0, 0.0, 1.0);
}`;
const GEO_FS = `#version 300 es
precision highp float;
in vec3 v_u; in vec2 v_i;
uniform float u_enc;
out vec4 o;
void main() {
  float du = max(-v_u.x, max(v_u.x - v_u.z, 0.0));
  float r2 = du * du + v_u.y * v_u.y;
  if (r2 >= 1.0) discard;
  float e = exp(-4.2 * r2) * (1.0 - r2);
  o = vec4(v_i.x * e, v_i.y * e * e * e, 0.0, 0.0) * u_enc;
}`;
const FS_VS = `#version 300 es
out vec2 v_uv;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v_uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const DOWN_FS = `#version 300 es
precision highp float;
in vec2 v_uv; uniform sampler2D u_t; uniform vec2 u_px; out vec4 o;
void main() {
  o = 0.25 * (texture(u_t, v_uv + u_px * vec2(-1.0, -1.0)) + texture(u_t, v_uv + u_px * vec2(1.0, -1.0))
            + texture(u_t, v_uv + u_px * vec2(-1.0, 1.0)) + texture(u_t, v_uv + u_px * vec2(1.0, 1.0)));
}`;
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv; uniform sampler2D u_t; uniform vec2 u_d; out vec4 o;
void main() {
  vec4 c = texture(u_t, v_uv) * 0.2270270270;
  c += (texture(u_t, v_uv + u_d * 1.3846153846) + texture(u_t, v_uv - u_d * 1.3846153846)) * 0.3162162162;
  c += (texture(u_t, v_uv + u_d * 3.2307692308) + texture(u_t, v_uv - u_d * 3.2307692308)) * 0.0702702703;
  o = c;
}`;
const COMP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_e, u_b1, u_b2;
uniform vec4 u_k;      // x: 1/enc, y: bloom1 gain, z: bloom2 gain, w: exposure
uniform vec4 u_v;      // x: vignette darkness, y: aspect, z: global light gain, w: lift (soft emerald wash)
out vec4 o;
float hash(vec2 p) { vec3 p3 = fract(p.xyx * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 e = texture(u_e, v_uv).rg * u_k.x;
  vec2 b1 = texture(u_b1, v_uv).rg * u_k.x, b2 = texture(u_b2, v_uv).rg * u_k.x;
  float g = e.r + u_k.y * (b1.r + 0.7 * b1.g) + u_k.z * (b2.r + 0.7 * b2.g) + u_v.w;
  vec3 L = vec3(0.12, 1.0, 0.36) * g + vec3(0.82, 1.0, 0.9) * e.g;
  vec3 col = (1.0 - exp(-L * u_k.w)) * u_v.z;
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  col = max(col, 0.0);
  float a = clamp(max(col.r, max(col.g, col.b)) * 0.62, 0.0, 1.0);
  vec2 q = v_uv - 0.5; q.x *= u_v.y;
  float vg = smoothstep(0.28, 0.95, length(q) * 1.25) * u_v.x;
  o = vec4(col, max(a, vg));
}`;

function compile(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
  gl.deleteShader(a); gl.deleteShader(b);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
  return { p, u };
}

/* ------------------------------------------------------------------ the power ------------------------------------------------------------------ */
export default {
  name: "Doom's Sorcery",
  label: 'Unleash',
  hint: HINT,
  sfx: ['doom-surge', 'crackle', 'thunder', 'impact', 'whoosh'],
  vfx: [],
  create(host) { return makeDoom(host); },
};

function makeDoom(host) {
  const RM = !!host.reduced;
  const cv = host.layer({ z: 'over' });
  let gl = null;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { gl = null; }

  /* ---------- GL ---------- */
  let P = null, vbo = null, vaoGeo = null, vaoFS = null, fmt = null, T = {}, eW = 0, eH = 0, lost = false;
  const VF = 7, MAXQ = 14000, MAXV = MAXQ * 6;
  const VB = new Float32Array(MAXV * VF);
  function initGL() {
    if (!gl) return false;
    try {
      P = { geo: compile(gl, GEO_VS, GEO_FS), down: compile(gl, FS_VS, DOWN_FS), blur: compile(gl, FS_VS, BLUR_FS), comp: compile(gl, FS_VS, COMP_FS) };
    } catch (e) { console.warn('doom: shaders', e); return false; }
    vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, VB.byteLength, gl.DYNAMIC_DRAW);
    vaoGeo = gl.createVertexArray(); gl.bindVertexArray(vaoGeo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VF * 4, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, VF * 4, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, VF * 4, 20);
    vaoFS = gl.createVertexArray(); gl.bindVertexArray(null);
    // energy format: half float if renderable, else RGBA8 with scaled-down energies
    const f32 = gl.getExtension('EXT_color_buffer_float'), f16 = gl.getExtension('EXT_color_buffer_half_float');
    const cands = [];
    if (f32 || f16) cands.push({ i: gl.RG16F, f: gl.RG, t: gl.HALF_FLOAT, enc: 1 }, { i: gl.RGBA16F, f: gl.RGBA, t: gl.HALF_FLOAT, enc: 1 });
    cands.push({ i: gl.RGBA8, f: gl.RGBA, t: gl.UNSIGNED_BYTE, enc: 1 / 10 });
    for (const c of cands) { fmt = c; if (targets(true)) return true; }
    return false;
  }
  function mkTarget(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt.i, w, h, 0, fmt.f, fmt.t, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f, w, h, ok };
  }
  function freeTargets() { for (const k in T) { gl.deleteTexture(T[k].t); gl.deleteFramebuffer(T[k].f); } T = {}; }
  function targets(force) {
    const q = Math.min(host.dpr || 1, 1);
    const w = Math.max(16, Math.round(innerWidth * q)), h = Math.max(16, Math.round(innerHeight * q));
    if (!force && w === eW && h === eH) return true;
    freeTargets(); eW = w; eH = h;
    const w1 = Math.max(4, Math.ceil(w / 4)), h1 = Math.max(4, Math.ceil(h / 4)), w2 = Math.max(2, Math.ceil(w1 / 4)), h2 = Math.max(2, Math.ceil(h1 / 4));
    T = { e: mkTarget(w, h), a1: mkTarget(w1, h1), b1: mkTarget(w1, h1), a2: mkTarget(w2, h2), b2: mkTarget(w2, h2) };
    for (const k in T) if (!T[k].ok) { freeTargets(); eW = eH = 0; return false; }
    return true;
  }
  const glOK = initGL();
  const onLost = (e) => { e.preventDefault(); lost = true; };
  const onRestored = () => { lost = false; T = {}; eW = eH = 0; initGL(); };
  cv.addEventListener('webglcontextlost', onLost, false);
  cv.addEventListener('webglcontextrestored', onRestored, false);

  /* ---------- geometry emission ---------- */
  let nv = 0, GI = 1;                       // vertex count, global intensity
  let WK = 0, WX = 0, WY = 0;               // implosion warp: amount, centre
  function vtx(x, y, u, v, L, I, Wt) {
    if (WK > 0) {
      const dx = x - WX, dy = y - WY, d = Math.sqrt(dx * dx + dy * dy);
      const th = WK * 2.1 * (260 / (260 + d)), c = Math.cos(th), s = Math.sin(th), k = 1 - WK;
      x = WX + (dx * c - dy * s) * k; y = WY + (dx * s + dy * c) * k;
    }
    const o = nv * VF;
    VB[o] = x; VB[o + 1] = y; VB[o + 2] = u; VB[o + 3] = v; VB[o + 4] = L; VB[o + 5] = I * GI; VB[o + 6] = Wt * GI;
    nv++;
  }
  const room = (q) => nv + q * 6 <= MAXV;
  // capsule segment a→b, half-width hw (rounded ends)
  function seg(ax, ay, bx, by, hw, I, Wt) {
    if (!room(1) || I <= 0.002) return;
    if (hw < 1.1) { I *= hw / 1.1; Wt *= hw / 1.1; hw = 1.1; }
    let dx = bx - ax, dy = by - ay; const L = Math.sqrt(dx * dx + dy * dy);
    if (L < 1e-3) { dx = 1; dy = 0; } else { dx /= L; dy /= L; }
    const nx = -dy * hw, ny = dx * hw, tx = dx * hw, ty = dy * hw, Lh = L / hw;
    const x0 = ax - tx, y0 = ay - ty, x1 = bx + tx, y1 = by + ty;
    vtx(x0 + nx, y0 + ny, -1, 1, Lh, I, Wt); vtx(x0 - nx, y0 - ny, -1, -1, Lh, I, Wt); vtx(x1 - nx, y1 - ny, Lh + 1, -1, Lh, I, Wt);
    vtx(x0 + nx, y0 + ny, -1, 1, Lh, I, Wt); vtx(x1 - nx, y1 - ny, Lh + 1, -1, Lh, I, Wt); vtx(x1 + nx, y1 + ny, Lh + 1, 1, Lh, I, Wt);
  }
  // elliptical glow sprite, radii rx, ry, rotated by ang
  function sprite(x, y, rx, ry, ang, I, Wt) {
    if (!room(1) || I <= 0.002) return;
    const c = Math.cos(ang), s = Math.sin(ang), ax = c * rx, ay = s * rx, bx = -s * ry, by = c * ry;
    vtx(x - ax - bx, y - ay - by, -1, -1, 0, I, Wt); vtx(x + ax - bx, y + ay - by, 1, -1, 0, I, Wt); vtx(x + ax + bx, y + ay + by, 1, 1, 0, I, Wt);
    vtx(x - ax - bx, y - ay - by, -1, -1, 0, I, Wt); vtx(x + ax + bx, y + ay + by, 1, 1, 0, I, Wt); vtx(x - ax + bx, y - ay + by, -1, 1, 0, I, Wt);
  }
  // polyline strip with soft cross profile (no double brightness at joints)
  const PX = new Float32Array(8192), PY = new Float32Array(8192);
  function strip(b, n, hw0, hw1, I0, I1, Wt) {
    if (n < 2 || !room(n - 1)) return;
    let plx = 0, ply = 0, prx = 0, pry = 0, pI = 0;
    for (let i = 0; i < n; i++) {
      const a = i > 0 ? i - 1 : 0, c = i < n - 1 ? i + 1 : n - 1;
      let tx = PX[b + c] - PX[b + a], ty = PY[b + c] - PY[b + a];
      const tl = Math.sqrt(tx * tx + ty * ty) || 1; tx /= tl; ty /= tl;
      const f = i / (n - 1);
      let hw = hw0 + (hw1 - hw0) * f, I = I0 + (I1 - I0) * f;
      if (hw < 1.1) { I *= hw / 1.1; hw = 1.1; }
      const x = PX[b + i], y = PY[b + i], lx = x - ty * hw, ly = y + tx * hw, rx = x + ty * hw, ry = y - tx * hw;
      if (i > 0) {
        vtx(plx, ply, 0, -1, 0, pI, pI * Wt); vtx(prx, pry, 0, 1, 0, pI, pI * Wt); vtx(rx, ry, 0, 1, 0, I, I * Wt);
        vtx(plx, ply, 0, -1, 0, pI, pI * Wt); vtx(rx, ry, 0, 1, 0, I, I * Wt); vtx(lx, ly, 0, -1, 0, I, I * Wt);
      }
      plx = lx; ply = ly; prx = rx; pry = ry; pI = I;
    }
  }

  /* ---------- seeded randomness (bolts keep their shape between re-jags) ---------- */
  let rs = 1;
  const rnd = () => { rs = (rs + 0x6D2B79F5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const seed = (s) => { rs = (s * 2654435761) | 0; rnd(); };

  // midpoint-displacement path a→b written at PX/PY[b0 ..], returns the point count (2^depth + 1)
  function path(b0, ax, ay, bx, by, depth, rough, bow) {
    const n = 1 << depth;
    PX[b0] = ax; PY[b0] = ay; PX[b0 + n] = bx; PY[b0 + n] = by;
    for (let st = n; st > 1; st >>= 1) {
      const h = st >> 1;
      for (let i = 0; i < n; i += st) {
        const x0 = PX[b0 + i], y0 = PY[b0 + i], x1 = PX[b0 + i + st], y1 = PY[b0 + i + st];
        const dx = x1 - x0, dy = y1 - y0, off = (rnd() * 2 - 1) * rough;
        PX[b0 + i + h] = (x0 + x1) * 0.5 - dy * off; PY[b0 + i + h] = (y0 + y1) * 0.5 + dx * off;
      }
    }
    if (bow) {
      const dx = bx - ax, dy = by - ay;
      for (let i = 1; i < n; i++) { const s = Math.sin(Math.PI * i / n) * bow; PX[b0 + i] += -dy * s; PY[b0 + i] += dx * s; }
    }
    return n + 1;
  }
  // a full lightning bolt: jagged main channel + forks
  function bolt(sd, ax, ay, bx, by, o) {
    seed(sd);
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 2) return;
    const depth = L > 520 ? 7 : L > 200 ? 6 : L > 70 ? 5 : 4;
    const n = path(0, ax, ay, bx, by, depth, o.rough ?? 0.42, o.bow ? (rnd() * 2 - 1) * o.bow : 0);
    const reach = o.reach ?? 1, m = Math.max(2, Math.round((n - 1) * reach) + 1);
    strip(0, m, o.hw, o.hw * (o.taper ?? 0.6), o.I, o.I * (o.fade ?? 0.85), o.W ?? 0.8);
    const nb = o.br ?? 2;
    for (let k = 0; k < nb; k++) {
      const i = 1 + Math.floor(rnd() * (m - 2) * 0.85);
      if (i >= m - 1) continue;
      const tx = PX[i + 1] - PX[i - 1], ty = PY[i + 1] - PY[i - 1], tl = Math.hypot(tx, ty) || 1;
      const ang = Math.atan2(ty, tx) + (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.55);
      const bl = L * (0.12 + rnd() * 0.22) * (1 - i / n * 0.5);
      const ex = PX[i] + Math.cos(ang) * bl, ey = PY[i] + Math.sin(ang) * bl;
      const bn = path(1024, PX[i], PY[i], ex, ey, Math.max(3, depth - 2), 0.45, 0);
      strip(1024, bn, o.hw * 0.55, o.hw * 0.25, o.I * 0.6, o.I * 0.15, (o.W ?? 0.8) * 0.6);
      if (rnd() < 0.4 && bn > 4) { // a twig off the fork
        const j = 1 + Math.floor(rnd() * (bn - 3)), a2 = ang + (rnd() < 0.5 ? -1 : 1) * 0.6, l2 = bl * 0.45;
        const tn = path(2048, PX[1024 + j], PY[1024 + j], PX[1024 + j] + Math.cos(a2) * l2, PY[1024 + j] + Math.sin(a2) * l2, 3, 0.5, 0);
        strip(2048, tn, o.hw * 0.3, o.hw * 0.15, o.I * 0.35, 0.05, 0.3);
      }
    }
    if (o.tipGlow) { sprite(PX[m - 1], PY[m - 1], o.tipGlow, o.tipGlow, 0, o.I * 0.25, 0.25); }
  }
  // a rune glyph centred at x, y; half-height h; rotation r
  function glyph(idx, x, y, h, r, I, Wt) {
    const R = RUNES[idx % RUNES.length], c = Math.cos(r) * h, s = Math.sin(r) * h, hw = Math.max(1.1, h * 0.075);
    for (const pl of R) {
      for (let i = 0; i + 3 < pl.length; i += 2) {
        const ax = pl[i] * 0.62, ay = pl[i + 1], bx = pl[i + 2] * 0.62, by = pl[i + 3];
        seg(x + ax * c - ay * s, y + ax * s + ay * c, x + bx * c - by * s, y + bx * s + by * c, hw, I, Wt);
      }
    }
  }
  // circle / ellipse (as a strip), optional rotation of the ellipse
  function ellipse(cx, cy, a, b, rot, hw, I, Wt, segs) {
    const n = Math.min(segs + 1, 400), c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < n; i++) { const t = i / (n - 1) * TAU, x = Math.cos(t) * a, y = Math.sin(t) * b; PX[i] = cx + x * c - y * s; PY[i] = cy + x * s + y * c; }
    strip(0, n, hw, hw, I, I, Wt);
  }

  /* ---------- sparks (SoA pool, motion-blurred streaks) ---------- */
  const MAXS = 1500;
  const sX = new Float32Array(MAXS), sY = new Float32Array(MAXS), sVX = new Float32Array(MAXS), sVY = new Float32Array(MAXS);
  const sL = new Float32Array(MAXS), sT = new Float32Array(MAXS), sS = new Float32Array(MAXS), sI = new Float32Array(MAXS), sW = new Float32Array(MAXS), sG = new Float32Array(MAXS), sD = new Float32Array(MAXS);
  let sN = 0;
  function spark(x, y, vx, vy, life, size, I, W, g, drag) {
    let i = sN < MAXS ? sN++ : (Math.random() * MAXS) | 0;
    sX[i] = x; sY[i] = y; sVX[i] = vx; sVY[i] = vy; sL[i] = life; sT[i] = life; sS[i] = size; sI[i] = I; sW[i] = W; sG[i] = g; sD[i] = drag;
  }
  function stepSparks(dt) {
    for (let i = 0; i < sN; i++) {
      sL[i] -= dt;
      if (sL[i] <= 0) { sN--; if (i < sN) { sX[i] = sX[sN]; sY[i] = sY[sN]; sVX[i] = sVX[sN]; sVY[i] = sVY[sN]; sL[i] = sL[sN]; sT[i] = sT[sN]; sS[i] = sS[sN]; sI[i] = sI[sN]; sW[i] = sW[sN]; sG[i] = sG[sN]; sD[i] = sD[sN]; } i--; continue; }
      const k = Math.exp(-sD[i] * dt);
      sVX[i] *= k; sVY[i] = sVY[i] * k + sG[i] * dt;
      sX[i] += sVX[i] * dt; sY[i] += sVY[i] * dt;
    }
  }
  function drawSparks() {
    for (let i = 0; i < sN; i++) {
      const f = sL[i] / sT[i], fl = 0.75 + 0.25 * Math.sin(sL[i] * 53 + i);
      const bl = 0.028;
      seg(sX[i], sY[i], sX[i] - sVX[i] * bl, sY[i] - sVY[i] * bl, sS[i] * (0.6 + 0.4 * f), sI[i] * Math.pow(f, 1.2) * fl, sW[i] * f * f);
    }
  }

  /* ---------- the stage's 3D pose (replicates artifact.js so the eye glows sit in the eye openings) ---------- */
  const ptrN = [0, 0];
  let srx = 0, sry = 0, svx = 0, svy = 0;
  let stT = host.now() / 1000 - 1;             // estimate of the stage's clock (its sway/bob phase); corrected by the probe
  const onMove = (e) => { ptrN[0] = e.clientX / innerWidth * 2 - 1; ptrN[1] = -(e.clientY / innerHeight * 2 - 1); };
  addEventListener('pointermove', onMove, { passive: true });
  let cxR = 1, sxR = 0, cyR = 1, syR = 0, czR = 1, szR = 0, bob = 0;
  function poseStep(dt) {
    stT += dt;
    const range = 35 * DEG, tY = ptrN[0] * range, tX = -ptrN[1] * range;
    const ns = Math.max(1, Math.ceil(dt * 120)), h = dt / ns;
    for (let k = 0; k < ns; k++) { svx += (40 * (tX - srx) - 9.5 * svx) * h; srx += svx * h; svy += (40 * (tY - sry) - 9.5 * svy) * h; sry += svy * h; }
    const T = stT, mo = RM ? 0 : 1;
    bob = mo * (Math.sin(T * 0.85) * 0.045 + Math.sin(T * 0.37 + 1.3) * 0.025);
    const swY = mo * (Math.sin(T * 0.29) * 5 + Math.sin(T * 0.11 + 2) * 2.5 + Math.sin(T * 0.33) * 16) * DEG;
    const swX = mo * Math.sin(T * 0.41 + 0.7) * 2.6 * DEG, swZ = mo * Math.sin(T * 0.23 + 2.1) * 2.4 * DEG;
    const ax = srx + swX, ay = sry + swY;
    cxR = Math.cos(ax); sxR = Math.sin(ax); cyR = Math.cos(ay); syR = Math.sin(ay); czR = Math.cos(swZ); szR = Math.sin(swZ);
  }
  const PJ = new Float32Array(2);
  function project(p) {
    const x = p[0], y = p[1], z = p[2];
    const y1 = y * cxR - z * sxR, z1 = y * sxR + z * cxR;
    const x2 = x * cyR + z1 * syR, z2 = -x * syR + z1 * cyR;
    const x3 = x2 * czR - y1 * szR, y3 = x2 * szR + y1 * czR + bob;
    const w = CAM_D / (CAM_D - z2), half = H.s * COVER * 0.5;
    PJ[0] = H.x + x3 * w * half; PJ[1] = H.y - y3 * w * half;
    return PJ;
  }
  const H = { x: 0, y: 0, s: 0 };
  const EYE = new Float32Array(4), ANX = new Float32Array(NA), ANY = new Float32Array(NA);
  const corr = new Float32Array(4); // per-eye measured correction (CSS px)
  let corrOK = 0;

  /* ---------- probe: find the eye openings in the stage canvas (its emerald rim light pools in them) ---------- */
  const PRW = 112, PRH = 56;
  let probe = null, pctx = null, probeT = 0, probeMs = 0, probeHit = 0, hsPrev = 0, hsStable = 0;
  const gmap = new Float32Array(PRW * PRH), sat = new Float32Array((PRW + 1) * (PRH + 1));
  const EYEBOX = [[0.05, 0.026], [0.08, 0.028]];
  function runProbe() {
    const sc = document.getElementById('art3d');
    if (!sc || !sc.width || H.s < 60) return;
    if (!probe) { probe = document.createElement('canvas'); probe.width = PRW; probe.height = PRH; pctx = probe.getContext('2d', { willReadFrequently: true }); }
    const t0 = performance.now();
    const ex0 = EYE[0] - corr[0], ey0 = EYE[1] - corr[1], ex1 = EYE[2] - corr[2], ey1 = EYE[3] - corr[3]; // model-only positions
    const wx = 0.07 * H.s, wy = 0.065 * H.s;
    const x0 = Math.min(ex0, ex1) - wx - 0.05 * H.s, x1 = Math.max(ex0, ex1) + wx + 0.05 * H.s, y0 = Math.min(ey0, ey1) - wy - 0.03 * H.s, y1 = Math.max(ey0, ey1) + wy + 0.03 * H.s;
    const c = Math.max((x1 - x0) / PRW, (y1 - y0) / PRH), gw = Math.min(PRW, Math.ceil((x1 - x0) / c)), gh = Math.min(PRH, Math.ceil((y1 - y0) / c));
    const k = sc.width / innerWidth;
    let data;
    try {
      pctx.clearRect(0, 0, PRW, PRH);
      pctx.drawImage(sc, x0 * k, y0 * k, gw * c * k, gh * c * k, 0, 0, gw, gh);
      data = pctx.getImageData(0, 0, gw, gh).data;
    } catch { return; }
    // green dominance: the lit eye openings are emerald, the steel around them is grey
    let tot = 0;
    for (let i = 0; i < gw * gh; i++) {
      const o = i * 4, g = data[o + 3] < 110 ? 0 : Math.max(0, data[o + 1] - Math.max(data[o], data[o + 2])) / 255;
      gmap[i] = g; tot += g;
    }
    const SW = gw + 1;
    for (let y = 0; y <= gh; y++) sat[y * SW] = 0;
    for (let x = 0; x <= gw; x++) sat[x] = 0;
    for (let y = 1; y <= gh; y++) { let row = 0; for (let x = 1; x <= gw; x++) { row += gmap[(y - 1) * gw + x - 1]; sat[y * SW + x] = sat[(y - 1) * SW + x] + row; } }
    const mean = tot / (gw * gh);
    const box = (cx, cy, hx, hy) => { const a = clamp(Math.round(cx - hx), 0, gw), b = clamp(Math.round(cx + hx), 0, gw), d = clamp(Math.round(cy - hy), 0, gh), e = clamp(Math.round(cy + hy), 0, gh); const n = (b - a) * (e - d); return n > 0 ? (sat[e * SW + b] - sat[d * SW + b] - sat[e * SW + a] + sat[d * SW + a]) / n : 0; };
    const lx = (ex0 - x0) / c, ly = (ey0 - y0) / c, rx = (ex1 - x0) / c, ry = (ey1 - y0) / c;
    const hxL = Math.max(1, EYEBOX[0][0] * H.s / c * 0.5), hyL = Math.max(1, EYEBOX[0][1] * H.s / c * 0.5);
    const hxR = Math.max(1, EYEBOX[1][0] * H.s / c * 0.5), hyR = Math.max(1, EYEBOX[1][1] * H.s / c * 0.5);
    const sx = wx / c, sy = wy / c;
    // both eyes move together (bob, sway): search one shared offset
    let best = -1, bx = 0, by = 0;
    for (let oy = -Math.round(sy); oy <= sy; oy++) for (let ox = -Math.round(sx); ox <= sx; ox++) {
      const dx = ox / sx, dy = oy / sy;
      const sc2 = (box(lx + ox, ly + oy, hxL, hyL) + box(rx + ox, ry + oy, hxR, hyR)) * (1 - 0.22 * (dx * dx + dy * dy));
      if (sc2 > best) { best = sc2; bx = ox; by = oy; }
    }
    const gL = box(lx + bx, ly + by, hxL, hyL), gR = box(rx + bx, ry + by, hxR, hyR);
    probeMs = performance.now() - t0;
    if (Math.min(gL, gR) < 0.06 || gL + gR < 3.2 * mean + 0.05) return; // no clear signature: keep the model
    const mx = bx * c, my = by * c, a = corrOK ? 0.35 : 1;
    corr[0] += (mx - corr[0]) * a; corr[1] += (my - corr[1]) * a; corr[2] = corr[0]; corr[3] = corr[1];
    corrOK = 1; probeHit++;
  }

  /* ---------- state ---------- */
  let clock = 0, alive = 0, fade = 1, fading = false;
  let charge = 0, chSrc = null, chanT = 0, surgeAt = -9, pDown = 0, pWas = false, zapT = 9, zapX = 0, zapY = 0, zapSeed = 0;
  const SRCX = new Float32Array(6), SRCY = new Float32Array(6); let srcN = 0, palmX = 0, palmY = 0, palmR = 40, handSeen = -9;
  let blast = null;                // { t, hit, x, y, rects[], crawl[], bolts[], rings[] }
  let imp = null;                  // { t, x, y }
  let quiet = 0, quietMax = 1;     // after an implosion: eyes dim, runes hidden, then they return
  let clenchAt = -9, shownHint = '';
  let crackle = null, crackV = 0, crackSet = -1, idleOnce = false;

  const unitS = () => clamp(H.s / 620, 0.5, 1.6);
  function sfx(n, o) { try { return host.sfx(n, o); } catch { return null; } }
  function setHint(t) { if (t !== shownHint) { shownHint = t; host.hint(t); } }
  function restHint() { return srcIsHand() ? HINT.hand : matchMedia('(hover: none)').matches ? HINT.touch : HINT.pointer; }
  function srcIsHand() { return clock - handSeen < 1.2; }

  /* ---------- unleash ---------- */
  function collectRects() {
    const W = innerWidth, Hh = innerHeight, out = [];
    let list = [];
    try { list = host.textBlocks() || []; } catch { list = []; }
    for (const el of list) {
      if (!el || el.closest?.('.em-pill')) continue;
      let op = 1, e = el;
      while (e && e !== document.body && op > 0.05) { const cs = getComputedStyle(e); op *= +cs.opacity || 0; if (cs.visibility === 'hidden' || cs.display === 'none') op = 0; e = e.parentElement; }
      if (op < 0.35) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 10 || r.bottom < 4 || r.top > Hh - 4 || r.right < 4 || r.left > W - 4) continue;
      out.push([r.left, r.top, r.right, r.bottom]);
    }
    // merge stacked blocks into boxes
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), gap = Math.max(a[1], b[1]) - Math.min(a[3], b[3]);
        if (ox > 0.35 * Math.min(a[2] - a[0], b[2] - b[0]) && gap < 18) { a[0] = Math.min(a[0], b[0]); a[1] = Math.min(a[1], b[1]); a[2] = Math.max(a[2], b[2]); a[3] = Math.max(a[3], b[3]); out.splice(j, 1); again = true; break; }
      }
    }
    out.sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
    const pad = 7;
    return out.slice(0, 8).map((r) => [clamp(r[0] - pad, 3, W - 3), clamp(r[1] - pad, 3, Hh - 3), clamp(r[2] + pad, 3, W - 3), clamp(r[3] + pad, 3, Hh - 3)]);
  }
  const perim = (r) => 2 * ((r[2] - r[0]) + (r[3] - r[1]));
  const PP = new Float32Array(4);
  function perimPt(r, s) { // point + outward normal at arc length s along the rect (clockwise from top-left)
    const w = r[2] - r[0], h = r[3] - r[1], p = 2 * (w + h);
    s = ((s % p) + p) % p;
    if (s < w) { PP[0] = r[0] + s; PP[1] = r[1]; PP[2] = 0; PP[3] = -1; }
    else if (s < w + h) { PP[0] = r[2]; PP[1] = r[1] + s - w; PP[2] = 1; PP[3] = 0; }
    else if (s < 2 * w + h) { PP[0] = r[2] - (s - w - h); PP[1] = r[3]; PP[2] = 0; PP[3] = 1; }
    else { PP[0] = r[0]; PP[1] = r[3] - (s - 2 * w - h); PP[2] = -1; PP[3] = 0; }
    return PP;
  }
  function nearestS(r, x, y) {
    const w = r[2] - r[0], h = r[3] - r[1];
    const cx = clamp(x, r[0], r[2]), cy = clamp(y, r[1], r[3]);
    const dT = Math.abs(cy - r[1]), dB = Math.abs(r[3] - cy), dL = Math.abs(cx - r[0]), dR = Math.abs(r[2] - cx), m = Math.min(dT, dB, dL, dR);
    if (m === dT) return cx - r[0];
    if (m === dR) return w + (cy - r[1]);
    if (m === dB) return w + h + (r[2] - cx);
    return 2 * w + h + (r[3] - cy);
  }
  function unleash(src) {
    if (imp) return;
    if (blast && !blast.hit) return;
    if (blast && blast.t - blast.A < 0.9) return; // the blast is still landing
    const A = charge > 0.55 ? 0.2 : 0.34;
    blast = { t: 0, A, hit: false, rects: [], crawl: [], bolts: [], rings: [], screen: null, src };
    sfx('doom-surge', { vol: 0.95 });
    host.unveil(1, 450);
    setHint(restHint());
  }
  function impact() {
    const b = blast; b.hit = true;
    const U = unitS(), W = innerWidth, Hh = innerHeight, D = Math.hypot(W, Hh);
    host.flash('#3DFF8A', 0.45, 340);
    host.shake(RM ? 0 : 15, 750);
    try { host.heroPulse(); } catch {}
    host.say('Doom reigns.', 2600);
    sfx('thunder', { vol: 0.9 }); sfx('impact', { vol: 0.7, rate: 0.8 });
    const cx = H.x - 0.08 * H.s, cy = H.y;
    b.x = cx; b.y = cy;
    // rings of runes
    const nR = RM ? 2 : 3;
    for (let i = 0; i < nR; i++) b.rings.push({ d: i * 0.09, dur: 1.25 + i * 0.35, r0: H.s * (0.3 + i * 0.05), r1: D * (0.34 + i * 0.2), n: 10 + i * 6, rot: (i & 1 ? -1 : 1) * (0.5 + i * 0.15), off: Math.random() * TAU, g: (i * 5) % RUNES.length });
    // targets: every visible box on the page, plus the screen's edges
    const rects = collectRects();
    const scr = [3, 3, W - 3, Hh - 3];
    b.rects = rects; b.screen = scr;
    const all = rects.concat([scr]);
    all.forEach((r, ri) => {
      const isScr = ri === all.length - 1;
      const hits = isScr ? (RM ? 3 : 5) : 1;
      for (let k = 0; k < hits; k++) {
        let s;
        if (isScr) { s = perim(r) * (k + 0.2 + Math.random() * 0.6) / hits; }
        else s = nearestS(r, cx, cy);
        const p = perimPt(r, s), tx = p[0], ty = p[1];
        const dist = Math.hypot(tx - cx, ty - cy), delay = 0.03 + dist / (2400 * Math.max(0.7, U));
        const ai = (Math.random() * NA) | 0;
        b.bolts.push({ ai, tx, ty, d: delay - 0.07, life: 0.55 + Math.random() * 0.15, sd: (Math.random() * 1e6) | 0 });
        const P0 = perim(r), half = isScr ? P0 / (hits * 2) : P0 / 2;
        const dur = clamp(half / (900 * U), 0.55, 1.35);
        for (const dir of [-1, 1]) b.crawl.push({ r, s0: s, dir, len: half * (isScr ? 1.02 : 1), d: delay, dur, sd: (Math.random() * 1e6) | 0, scr: isScr });
      }
    });
    // extra free bolts radiating outward
    const nFree = RM ? 3 : 7;
    for (let i = 0; i < nFree; i++) {
      const a = Math.random() * TAU, L = D * (0.3 + Math.random() * 0.3);
      b.bolts.push({ ai: (Math.random() * NA) | 0, tx: cx + Math.cos(a) * L, ty: cy + Math.sin(a) * L, d: -0.04, life: 0.35 + Math.random() * 0.2, sd: (Math.random() * 1e6) | 0 });
    }
    // sparks
    const nS = RM ? 70 : 280;
    for (let i = 0; i < nS; i++) {
      const a = Math.random() * TAU, sp = (300 + Math.random() * 1300) * U, r0 = H.s * 0.12 * Math.random();
      spark(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 1.1, (1.2 + Math.random() * 1.6) * U, 1.4 + Math.random() * 1.5, 0.9, 380 * U, 2.2);
    }
    charge = Math.min(charge, 0.3);
  }
  function endBlast() { if (!blast) return; blast = null; host.unveil(0, 900); }

  /* ---------- implosion ---------- */
  function implode(x, y) {
    if (imp) return true;
    const live = charge > 0.08 || !!blast || zapT < 0.25;
    if (!live) return false;
    imp = { t: 0, x, y, crushed: false };
    clenchAt = clock;
    sfx('whoosh', { vol: 0.55, rate: 0.75 });
    return true;
  }
  function crush() {
    imp.crushed = true;
    sfx('impact', { vol: 0.75, rate: 0.62 });
    host.shake(RM ? 0 : 6, 260);
    if (crackle) { crackle.stop(160); crackle = null; crackSet = -1; }
    sN = 0; charge = 0; chanT = 0;
    if (blast) { blast = null; host.unveil(0, 700); }
    quiet = quietMax = 2.2;
    setHint(restHint());
  }

  /* ---------- per-frame drawing pieces ---------- */
  function drawEyes(e, t) {
    if (e <= 0.01) return;
    const s = H.s;
    for (let i = 0; i < 2; i++) {
      const x = EYE[i * 2], y = EYE[i * 2 + 1], fl = i ? 1 : 0.8;   // the left opening is foreshortened
      const fk = 1 + (RM ? 0 : 0.07 * Math.sin(t * 23 + i * 2) * Math.sin(t * 7.3 + i));
      sprite(x, y, s * 0.03 * fl, s * 0.0105, 0, 1.6 * e * fk, 0.45 * e);
      sprite(x, y, s * 0.062 * fl, s * 0.03, 0, 0.42 * e, 0);
      const ex = clamp(e - 1, 0, 1.5);
      sprite(x, y, s * (0.07 + 0.11 * ex) * fl, Math.max(1.4, s * 0.0038), 0, 0.1 * e, 0.03 * e);
    }
  }
  function drawOrbit(t, vis, ch, U) {
    if (vis <= 0.01) return;
    const s = H.s, cx = H.x - 0.03 * s, cy = H.y + 0.05 * s;
    const mx = H.x - 0.07 * s, my = H.y + 0.01 * s, mrx = 0.3 * s, mry = 0.42 * s;
    const grow = 0.85 + 0.15 * vis;
    const rings = ch > 0.02 ? 2 : 1;
    for (let ri = 0; ri < rings; ri++) {
      const a = s * (ri ? 0.43 : 0.56) * grow * (1 - 0.06 * ch), b = s * (ri ? 0.17 : 0.11) * grow, tilt = (ri ? 9 : -6) * DEG;
      const rv = ri ? ch : 1, n = ri ? 6 : 8, w = (ri ? -1 : 1) * (0.16 + 1.5 * ch);
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      // the orbit itself: a faint dashed ellipse
      const dashes = 64;
      for (let k = 0; k < dashes; k++) {
        const a0 = (k / dashes) * TAU + t * w * 0.25, a1 = a0 + TAU / dashes * 0.42;
        const x0 = Math.cos(a0) * a, y0 = Math.sin(a0) * b, x1 = Math.cos(a1) * a, y1 = Math.sin(a1) * b;
        const front = 0.5 + 0.5 * Math.sin(a0), occl = behind(cx + x0 * ct - y0 * st, cy + x0 * st + y0 * ct, front, mx, my, mrx, mry);
        seg(cx + x0 * ct - y0 * st, cy + x0 * st + y0 * ct, cx + x1 * ct - y1 * st, cy + x1 * st + y1 * ct, 0.9 * U, (0.08 + 0.16 * front) * vis * rv * occl * (1 + 1.5 * ch), 0);
      }
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * TAU + t * w;
        const x = Math.cos(ang) * a, y = Math.sin(ang) * b, front = 0.5 + 0.5 * Math.sin(ang);
        const gx = cx + x * ct - y * st, gy = cy + x * st + y * ct;
        const occl = behind(gx, gy, front, mx, my, mrx, mry);
        const h = s * 0.034 * (0.72 + 0.35 * front) * (ri ? 0.85 : 1);
        const pulse = 0.8 + 0.2 * Math.sin(t * 1.3 + k * 1.7), gI = (0.25 + 0.55 * front) * pulse * vis * rv * occl * (1 + 1.6 * ch);
        glyph(k * 5 + ri * 3, gx, gy, h * 0.78, Math.sin(t * 0.4 + k) * 0.08, gI, 0.08 * ch);
        ellipse(gx, gy, h * 1.22, h * 1.22, 0, Math.max(1.1, h * 0.045), gI * 0.45, 0, 30);
      }
    }
  }
  function behind(x, y, front, mx, my, mrx, mry) { // fade glyphs on the back half of the orbit where the mask covers them
    if (front > 0.5) return 1;
    const dx = (x - mx) / mrx, dy = (y - my) / mry, d = Math.sqrt(dx * dx + dy * dy);
    return 1 - (1 - sstep(0.75, 1.05, d)) * sstep(0.5, 0.25, front);
  }
  function drawChannel(t, ch, U, rate) {
    if (ch <= 0.01 || !srcN) return;
    const reach = sstep(0.12, 0.62, ch), I = (1.5 + 1.8 * ch);
    const tick = Math.floor(t * rate);
    for (let i = 0; i < srcN; i++) {
      const sx = SRCX[i], sy = SRCY[i];
      const sd = (tick + i * 13) * 7919 + i * 104729;
      seed(sd); const ai = Math.floor(rnd() * NA), on = rnd() > 0.12 || RM;
      const tx = ANX[ai] + (rnd() - 0.5) * H.s * 0.05, ty = ANY[ai] + (rnd() - 0.5) * H.s * 0.05;
      const flick = RM ? 1 : 0.7 + 0.45 * rnd();
      // fingertip charge ball
      sprite(sx, sy, 9 * U * (0.6 + ch), 9 * U * (0.6 + ch), 0, (0.5 + 1.1 * ch) * flick, 0.5 * ch);
      if (on && reach > 0.02) bolt(sd, sx, sy, tx, ty, { hw: (2.6 + 1.4 * ch) * U, I: I * flick, W: 0.85, reach, br: 2, bow: 0.18, taper: 0.7, tipGlow: reach > 0.95 ? 12 * U : 0 });
      if (reach > 0.95 && on) { sprite(tx, ty, 16 * U, 16 * U, 0, 0.9 * ch * flick, 0.4); if (!RM && Math.random() < 0.5) { const a = Math.random() * TAU, sp = (120 + Math.random() * 380) * U; spark(tx, ty, Math.cos(a) * sp, Math.sin(a) * sp - 120 * U, 0.25 + Math.random() * 0.35, 1.1 * U, 1.4, 0.8, 600 * U, 3); } }
      // short arcs between neighbouring fingertips
      if (i + 1 < srcN && chSrc === 'hand') {
        const sd2 = (tick * 3 + i) * 31337 + 7;
        seed(sd2);
        if (rnd() < 0.75) bolt(sd2, sx, sy, SRCX[i + 1], SRCY[i + 1], { hw: 1.7 * U, I: (0.9 + 1.4 * ch) * flick, W: 0.7, br: 1, bow: 0.35, rough: 0.5 });
      }
      if (!RM && Math.random() < 0.25 * ch) { const a = Math.random() * TAU, sp = (60 + Math.random() * 200) * U; spark(sx, sy, Math.cos(a) * sp, Math.sin(a) * sp, 0.2 + Math.random() * 0.3, 1 * U, 1.2, 0.7, 300 * U, 3); }
    }
    // a runic circle in front of the palm / at the pointer
    const r = palmR * (0.95 + 0.08 * Math.sin(t * 3)), n = 6, vis = sstep(0.05, 0.5, ch);
    ellipse(palmX, palmY, r, r, 0, 1.1 * U, 0.35 * vis, 0, 72);
    ellipse(palmX, palmY, r * 0.78, r * 0.78, 0, 0.9 * U, 0.18 * vis, 0, 60);
    for (let k = 0; k < n; k++) { const a = k / n * TAU + t * 1.4; glyph(k * 2 + 1, palmX + Math.cos(a) * r * 0.89, palmY + Math.sin(a) * r * 0.89, r * 0.085, a + Math.PI / 2, 0.55 * vis, 0.1); }
  }
  function drawBlast(dt, t, U, rate) {
    const b = blast;
    b.t += dt;
    if (!b.hit) {
      // anticipation: the light rushes into the mask, the eyes flare
      const k = b.t / b.A;
      const tick = Math.floor(t * rate);
      for (let i = 0; i < 4; i++) {
        const sd = (tick + i * 5) * 7717 + i;
        seed(sd); const a = rnd() * TAU, L = H.s * (0.9 - 0.55 * k);
        const ai = Math.floor(rnd() * NA);
        bolt(sd, ANX[ai] + Math.cos(a) * L, ANY[ai] + Math.sin(a) * L, ANX[ai], ANY[ai], { hw: 2.2 * U, I: 1.2 + 2 * k, W: 0.8, br: 1, bow: 0.25 });
      }
      sprite(H.x - 0.08 * H.s, H.y, H.s * (0.5 - 0.3 * k), H.s * (0.5 - 0.3 * k), 0, 0.18 * k, 0);
      if (b.t >= b.A) { b.t = b.A; impact(); }
      return;
    }
    const te = b.t - b.A; // time since impact
    // core flash and shock fronts
    if (te < 0.5) {
      const f = te / 0.5;
      sprite(b.x, b.y, H.s * (0.35 + 1.1 * eOut(f)), H.s * (0.35 + 1.1 * eOut(f)), 0, 1.6 * (1 - f) * (1 - f), 0.7 * (1 - f) * (1 - f) * (1 - f));
    }
    const D = Math.hypot(innerWidth, innerHeight);
    if (te < 0.9) {
      const f = te / 0.9, r = H.s * 0.3 + D * 0.62 * eOut(f);
      ellipse(b.x, b.y, r, r, 0, (2 + 6 * f) * U, 1.6 * (1 - f) * (1 - f), 0.6 * (1 - f), 160);
      const r2 = H.s * 0.25 + D * 0.45 * eOut(f * 0.9);
      ellipse(b.x, b.y, r2, r2, 0, (14 + 30 * f) * U, 0.22 * (1 - f), 0, 120);
    }
    // rings of runes
    for (const R of b.rings) {
      const lt = te - R.d; if (lt < 0 || lt > R.dur) continue;
      const f = lt / R.dur, r = R.r0 + (R.r1 - R.r0) * eOut(f), env = sstep(0, 0.08, lt) * Math.pow(1 - f, 1.6);
      ellipse(b.x, b.y, r, r, 0, 1.4 * U, 0.55 * env, 0.1 * env, 180);
      ellipse(b.x, b.y, r * 0.93, r * 0.93, 0, 1 * U, 0.3 * env, 0, 160);
      const h = (0.026 * H.s + r * 0.035) * 0.75;
      for (let k = 0; k < R.n; k++) {
        const a = R.off + k / R.n * TAU + R.rot * lt;
        glyph(R.g + k, b.x + Math.cos(a) * r * 0.965, b.y + Math.sin(a) * r * 0.965, h, a + Math.PI / 2, 1.5 * env, 0.35 * env);
      }
    }
    // strike bolts from the mask
    const tick = Math.floor(t * rate);
    for (let i = 0; i < b.bolts.length; i++) {
      const B = b.bolts[i], lt = te - B.d;
      if (lt < 0 || lt > B.life) continue;
      const reach = Math.min(1, lt / 0.08), env = Math.pow(1 - lt / B.life, 0.8);
      const sd = B.sd + (tick + i) * 977;
      bolt(sd, ANX[B.ai], ANY[B.ai], B.tx, B.ty, { hw: 3.4 * U, I: 3.2 * env, W: 0.9, reach, br: 3, bow: 0.12, taper: 0.5, tipGlow: reach >= 1 ? 22 * U : 0 });
      if (reach >= 1 && lt < 0.12 && !RM) for (let k = 0; k < 3; k++) { const a = Math.random() * TAU, sp = (150 + Math.random() * 500) * U; spark(B.tx, B.ty, Math.cos(a) * sp, Math.sin(a) * sp, 0.3 + Math.random() * 0.5, 1.2 * U, 1.6, 0.8, 500 * U, 2.5); }
    }
    // lightning crawling along the boxes and the screen edges
    let anyLive = false;
    for (let i = 0; i < b.crawl.length; i++) {
      const C = b.crawl[i], lt = te - C.d;
      const total = C.dur + 0.9;
      if (lt > total) continue;
      anyLive = true;
      if (lt < 0) continue;
      const pr = Math.min(1, lt / C.dur), head = C.len * eOut(pr) * 0.97 + C.len * 0.03 * pr;
      const after = lt > C.dur ? 1 - (lt - C.dur) / 0.9 : 1;
      // burn: the travelled outline keeps a dim glow
      const step = 10, nb = Math.min(380, Math.max(2, Math.ceil(head / step) + 1));
      for (let k = 0; k < nb; k++) { const p = perimPt(C.r, C.s0 + C.dir * Math.min(head, k * step)); PX[k] = p[0]; PY[k] = p[1]; }
      strip(0, nb, 1.6 * U, 1.6 * U, 0.55 * after, 0.55 * after, 0.15);
      if (pr < 1 || lt < C.dur + 0.15) {
        // the live arc around the head
        const Lt = Math.min(head, (C.scr ? 210 : 150) * U), m = 22;
        const sd = C.sd + (tick + i) * 6007; seed(sd);
        const amp = (C.scr ? 9 : 6) * U, env = pr < 1 ? 1 : 1 - (lt - C.dur) / 0.15;
        for (let k = 0; k < m; k++) {
          const f = k / (m - 1), p = perimPt(C.r, C.s0 + C.dir * (head - Lt + Lt * f));
          const o = (rnd() * 2 - 1) * amp * Math.sin(Math.PI * f) + (rnd() * 2 - 1) * amp * 0.35;
          PX[3000 + k] = p[0] + p[2] * o; PY[3000 + k] = p[1] + p[3] * o;
        }
        strip(3000, m, 1.2 * U, 2.6 * U, 0.6 * env, 2.6 * env, 0.85);
        const hp = perimPt(C.r, C.s0 + C.dir * head);
        sprite(hp[0], hp[1], 14 * U, 14 * U, 0, 0.9 * env, 0.4 * env);
        seed(sd + 1);
        if (rnd() < 0.35) { // a fork leaping off the outline
          const hx = hp[0], hy = hp[1], nx = hp[2], ny = hp[3], fl = (18 + rnd() * 40) * U;
          bolt(sd + 2, hx, hy, hx + nx * fl + (rnd() - 0.5) * fl, hy + ny * fl + (rnd() - 0.5) * fl, { hw: 1.4 * U, I: 1.3 * env, W: 0.6, br: 0, rough: 0.5 });
        }
        if (!RM && Math.random() < 0.6) { const a = Math.random() * TAU, sp = (80 + Math.random() * 260) * U; spark(hp[0], hp[1], Math.cos(a) * sp + hp[2] * 120 * U, Math.sin(a) * sp + hp[3] * 120 * U, 0.3 + Math.random() * 0.4, 1 * U, 1.3, 0.7, 420 * U, 2.6); }
      }
    }
    // aftermath embers rising off the mask
    if (te > 0.15 && te < 1.9 && !RM && Math.random() < 0.5) {
      const a = Math.random() * TAU, r = H.s * (0.1 + 0.3 * Math.random());
      spark(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r * 0.8, (Math.random() - 0.5) * 30 * U, -(20 + Math.random() * 60) * U, 1.2 + Math.random() * 1.4, 0.9 * U, 0.8, 0, -25 * U, 0.6);
    }
    if (te > 1.0 && !anyLive && te > 2.2) endBlast();
    else if (te > 3.4) endBlast();
  }

  /* ---------- render ---------- */
  let drewLast = true;
  function render(dark, wash) {
    if (!glOK || lost || gl.isContextLost()) return;
    if (!targets(false)) return;
    const empty = nv === 0 && dark < 0.003 && wash < 0.003;
    if (empty && !drewLast) return;
    drewLast = !empty;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    // 1. energy
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.e.f); gl.viewport(0, 0, T.e.w, T.e.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (nv) {
      gl.useProgram(P.geo.p);
      gl.uniform2f(P.geo.u.u_res, innerWidth, innerHeight); gl.uniform1f(P.geo.u.u_enc, fmt.enc);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, VB, 0, nv * VF);
      gl.bindVertexArray(vaoGeo);
      gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, nv);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(vaoFS);
    // 2. bloom: E → 1/4 → blur; → 1/16 → blur
    const pass = (prog, src, dst, setup) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); gl.useProgram(prog.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(prog.u.u_t, 0); setup(prog.u, src); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const down = (u, s) => gl.uniform2f(u.u_px, 1 / s.w, 1 / s.h);
    pass(P.down, T.e, T.a1, down);
    pass(P.blur, T.a1, T.b1, (u, s) => gl.uniform2f(u.u_d, 1.25 / s.w, 0));
    pass(P.blur, T.b1, T.a1, (u, s) => gl.uniform2f(u.u_d, 0, 1.25 / s.h));
    pass(P.down, T.a1, T.a2, down);
    pass(P.blur, T.a2, T.b2, (u, s) => gl.uniform2f(u.u_d, 1.5 / s.w, 0));
    pass(P.blur, T.b2, T.a2, (u, s) => gl.uniform2f(u.u_d, 0, 1.5 / s.h));
    // 3. composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height);
    const C = P.comp;
    gl.useProgram(C.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.e.t); gl.uniform1i(C.u.u_e, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.a1.t); gl.uniform1i(C.u.u_b1, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.a2.t); gl.uniform1i(C.u.u_b2, 2);
    gl.uniform4f(C.u.u_k, 1 / fmt.enc, 2.2, 3.4, 1.0);
    gl.uniform4f(C.u.u_v, dark, innerWidth / innerHeight, 1, wash);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /* ---------- the frame ---------- */
  function frame(dtIn, input) {
    const dt = clamp(dtIn || 0, 0, 0.05);
    clock += dt; alive += dt;
    const t = clock;
    if (fading) fade = Math.max(0, fade - dt / 0.45);
    // where the mask is
    const h = host.hero();
    if (h && h.s > 10) { H.x = h.x; H.y = h.y; H.s = h.s; } else if (!H.s) { H.x = innerWidth / 2; H.y = innerHeight / 2; H.s = Math.min(innerWidth, innerHeight) * 0.5; }
    hsStable = Math.abs(H.s - hsPrev) < H.s * 0.002 ? hsStable + dt : 0; hsPrev = H.s;
    const U = unitS();
    if (input.src === 'hand' && input.tip) { ptrN[0] = input.tip.x / innerWidth * 2 - 1; ptrN[1] = -(input.tip.y / innerHeight * 2 - 1); }
    poseStep(dt);
    let p = project(EYE_L); EYE[0] = p[0] + corr[0]; EYE[1] = p[1] + corr[1];
    p = project(EYE_R); EYE[2] = p[0] + corr[2]; EYE[3] = p[1] + corr[3];
    const ccx = (corr[0] + corr[2]) * 0.5, ccy = (corr[1] + corr[3]) * 0.5;
    for (let i = 0; i < NA; i++) { p = project(ANCH[i]); ANX[i] = p[0] + ccx; ANY[i] = p[1] + ccy; }
    probeT -= dt;
    if (probeT <= 0 && hsStable > 0.35 && !fading && !blast && !imp && !host.shared.doomNoProbe) { probeT = !corrOK ? 0.15 : probeHit > 6 ? 0.6 : 0.3; runProbe(); }

    // input → channel sources
    srcN = 0; chSrc = null;
    const busy = !!imp || (blast && !blast.hit);
    if (input.src === 'hand') {
      handSeen = clock;
      if (input.pose === 'open' && !busy) {
        chSrc = 'hand';
        const lm = input.lm, pl = input.palm || 90;
        if (lm && lm.length >= 21) { for (const k of [4, 8, 12, 16, 20]) { SRCX[srcN] = lm[k].x; SRCY[srcN] = lm[k].y; srcN++; } palmX = (lm[0].x + lm[9].x) * 0.5; palmY = (lm[0].y + lm[9].y) * 0.5; }
        else { for (let k = 0; k < 5; k++) { const a = (-160 + k * 32) * DEG; SRCX[srcN] = input.x + Math.cos(a) * pl * 1.15; SRCY[srcN] = input.y + Math.sin(a) * pl * 1.15 - pl * 0.2; srcN++; } palmX = input.x; palmY = input.y; }
        palmR = pl * 0.62;
      }
    }
    // pointer: hold to channel, release to unleash
    const pdn = input.src === 'pointer' && input.down;
    if (pdn) { pDown += dt; if (pDown > 0.1 && !busy) { chSrc = 'pointer'; for (let k = 0; k < 3; k++) { SRCX[srcN] = input.x + (k - 1) * 4; SRCY[srcN] = input.y + (k === 1 ? -3 : 2); srcN++; } palmX = input.x; palmY = input.y; palmR = 30 * U; } }
    else if (pWas) { if (charge > 0.28 && !imp) unleash('pointer'); pDown = 0; }
    pWas = pdn;

    if (chSrc) { chanT += dt; charge = Math.min(1, charge + dt / 0.85); }
    else { chanT = 0; charge = Math.max(0, charge - dt / (imp ? 1 : 0.32)); }
    if (chSrc && chanT > 0 && chanT <= dt + 1e-6 && clock - surgeAt > 1.6) { surgeAt = clock; sfx('doom-surge', { vol: 0.5, rate: 1.06 }); }
    if (chSrc && charge > 0.3) setHint(chSrc === 'hand' ? 'Spread or push to unleash · clench to crush' : 'Release to unleash');
    else if (!chSrc && !blast && shownHint && shownHint !== restHint() && charge < 0.05) setHint(restHint());

    // implosion clock
    let WKv = 0;
    if (imp) {
      imp.t += dt;
      const DUR = 0.46;
      if (input.src === 'hand' && !imp.crushed) { imp.x += ((input.x) - imp.x) * Math.min(1, dt * 12); imp.y += ((input.y) - imp.y) * Math.min(1, dt * 12); }
      if (!imp.crushed) { WKv = Math.pow(Math.min(1, imp.t / DUR), 2.3) * 0.985; if (imp.t >= DUR) crush(); }
    }
    if (quiet > 0) quiet = Math.max(0, quiet - dt);
    const calm = quiet > 0 ? Math.pow(1 - quiet / quietMax, 2) : 1; // 0 right after the crush, back to 1

    // sound: crackle follows the energy in the air
    const blastLive = blast && blast.hit ? Math.max(0, 1 - (blast.t - blast.A) / 2.2) : 0;
    const want = fading ? 0 : Math.max(charge * 0.85, blastLive * 0.9, imp && !imp.crushed ? 0.9 : 0, zapT < 0.2 ? 0.5 : 0);
    if (want > 0.03 && !crackle && !(imp && imp.crushed)) { crackle = sfx('crackle', { loop: true, vol: 0 }); crackSet = -1; }
    if (crackle) {
      crackV += (want - crackV) * Math.min(1, dt * 10);
      if (Math.abs(crackV - crackSet) > 0.03) { crackle.vol(crackV); crackle.rate?.(0.9 + 0.25 * crackV); crackSet = crackV; }
      if (want < 0.02 && crackV < 0.04) { crackle.stop(250); crackle = null; crackV = 0; }
    }

    // ---- emit ----
    nv = 0; GI = fade; WK = 0;
    const rate = RM ? 8 : 19;
    // implosion warps everything drawn this frame toward the fist
    if (imp && !imp.crushed) { WK = WKv; WX = imp.x; WY = imp.y; GI = fade * (1 + 1.6 * WKv); }
    const ign = sstep(0, 0.35, alive) * (RM ? 1 : (alive < 0.9 ? (0.55 + 0.45 * Math.sign(Math.sin(alive * 31))) : 1)); // eyes ignite with a flicker
    const blastEye = blast ? (blast.hit ? Math.max(0, 1.6 * (1 - (blast.t - blast.A) / 1.2)) : 2.2 * (blast.t / blast.A)) : 0;
    const eyeE = ign * (0.85 + 0.15 * Math.sin(t * 1.6)) * (1 + 1.4 * charge + blastEye) * (0.18 + 0.82 * calm);
    drawEyes(eyeE, t);
    drawOrbit(t, sstep(0, 1.4, alive) * calm * (blast && blast.hit ? 0.35 : 1), charge, U);
    drawChannel(t, charge, U, rate);
    if (zapT < 0.22) { zapT += dt; const e = 1 - zapT / 0.22; bolt(zapSeed + Math.floor(t * rate) * 3, zapX, zapY, ANX[zapSeed % NA], ANY[zapSeed % NA], { hw: 2.4 * U, I: 2.4 * e, W: 0.85, br: 2, bow: 0.15, tipGlow: 12 * U }); sprite(zapX, zapY, 10 * U, 10 * U, 0, 1.2 * e, 0.6 * e); }
    if (blast) drawBlast(dt, t, U, rate);
    stepSparks(dt);
    drawSparks();
    if (imp) {
      if (!imp.crushed) {
        const k = WKv; sprite(imp.x, imp.y, (40 + 30 * k) * U, (40 + 30 * k) * U, 0, 0.6 * k, 0.4 * k);
      } else {
        const ft = imp.t - 0.46, f = ft / 0.5;
        WK = 0; GI = fade;
        if (f < 1) {
          const r = (10 + 70 * eOut(Math.min(1, f * 3))) * U * (1 - f);
          sprite(imp.x, imp.y, r, r, 0, 3 * (1 - f) * (1 - f), 1.8 * (1 - f) * (1 - f));
          sprite(imp.x, imp.y, r * 4, 2.2 * U, 0, 0.8 * (1 - f) * (1 - f), 0.3 * (1 - f));
        } else imp = null;
      }
    }
    // vignette darkness: menace while channelling and in the breath before the blast
    let dark = 0.32 * charge;
    if (blast) dark = blast.hit ? 0 : Math.max(dark, 0.55 * (blast.t / blast.A));
    if (imp && !imp.crushed) dark = Math.max(dark, 0.35 * WKv);
    dark *= fade;
    render(dark, 0);
  }

  /* ---------- the instance ---------- */
  const inst = {
    frame,
    event(ev) {
      if (fading) return false;
      switch (ev.type) {
        case 'spread': case 'push': unleash('hand'); return true;
        case 'clench': return implode(ev.x ?? palmX, ev.y ?? palmY);
        case 'back':
          if (ev.repeat) return false;
          if (imp || clock - clenchAt < 2.2) return true;
          if (charge > 0.15 || blast) { implode(ev.x ?? palmX, ev.y ?? palmY); return true; }
          return false;
        case 'hold': case 'holdend': return true;
        case 'tap': if (imp || blast) return true; zapT = 0; zapX = ev.x; zapY = ev.y; zapSeed = (Math.random() * 1e6) | 0; return true;
        case 'throw': if (ev.src === 'pointer') { unleash('pointer'); return true; } return false;
        default: return false;
      }
    },
    trigger() { if (fading) return; unleash('button'); },
    resize() {},
    release() {
      fading = true;
      if (crackle) { crackle.stop(300); crackle = null; }
      if (blast) { blast = null; host.unveil(0, 400); }
      return 480;
    },
    destroy() {
      removeEventListener('pointermove', onMove);
      if (crackle) { try { crackle.stop(80); } catch {} crackle = null; }
      cv.removeEventListener('webglcontextlost', onLost);
      cv.removeEventListener('webglcontextrestored', onRestored);
      if (gl && !gl.isContextLost()) {
        freeTargets();
        if (P) for (const k in P) gl.deleteProgram(P[k].p);
        if (vbo) gl.deleteBuffer(vbo);
        if (vaoGeo) gl.deleteVertexArray(vaoGeo);
        if (vaoFS) gl.deleteVertexArray(vaoFS);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      probe = null; pctx = null; blast = null; imp = null;
      if (host.shared.doomDbg === inst) delete host.shared.doomDbg;
    },
    get debug() { return { probeMs, probeHit, corr: [...corr], corrOK, eyes: [...EYE], hero: { ...H }, stT, nv, sN, charge, blast: !!blast, imp: !!imp, eW, eH, fmt: fmt && fmt.enc }; },
  };
  host.shared.doomDbg = inst;
  return inst;
}
