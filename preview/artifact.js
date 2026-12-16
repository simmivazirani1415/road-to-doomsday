// Road to Doomsday v5: the hero artifact stage.
//
// One transparent full-screen <canvas> (premultiplied alpha) between the 3D timeline and the text UI.
// Raw WebGL2, no dependencies, no per-frame allocations. Everything is drawn only around the hero.
//
//   back glow   one quad: soft halo in the stop colour, emerald under-glow, viewer pedestal ring
//   relief      the artifact as a 2.5D object: a 256x256 grid displaced by its depth map, perspective
//               camera, relit with a specular glint, a two-tone rim (stop colour + emerald) and a light sweep
//   particles   40,960 samples per artifact (importance-sampled from its bright pixels). In a transition the
//               relief burns away pixel by pixel and each pixel leaves as its own particle (same order field
//               on both sides, so the hand-off is exact); B assembles the same way in reverse.
//   motes       orbiting motes and rising embers; denser in the viewer
//   burst       shockwave ring in the object's plane, a flare through the object, an anamorphic streak
//
// API
//   const stage = createArtifactStage(canvas, { reducedMotion })
//   stage.load(id, { img, depth }) -> Promise (idempotent; resolves even on 404: that id then has no artifact)
//   stage.frame(dt, { a, b, mix, dir, pointer, open, color, active, anchor, scale })
//   stage.burst()   stage.resize()   stage.destroy()   stage.info
//
// Transition direction: A always leaves toward the lower-left (down the line, the way the track slides when you
// go forward) and B arrives from the right. This is a pure function of mix, so it scrubs both ways. If the app
// passes a = the stop you are leaving while going backwards (mix rising with dir = -1) the flow mirrors itself.

const MAX_DPR = 1.5;
const GRID = 256;                       // relief mesh vertices per side (65,536 verts, 16-bit indices)
const FIELD = 256;                      // CPU analysis / displacement field resolution
const SAMP_W = 256, SAMP_H = 160;       // particle samples per artifact
const NSAMP = SAMP_W * SAMP_H;          // 40,960 (two sets in flight during a transition)
const NMOTES = 6144;
const FOV = 28 * Math.PI / 180;
const CAM_D = 1 / Math.tan(FOV / 2);    // camera distance at which the image plane fills the hero square
const HALF = 1;                         // image plane spans [-1, 1]
const COVER = 1.2;                      // image plane side / hero size (renders leave a margin around the object)
const AMP = 0.46;                       // relief depth in plane units (plane is 2 wide)
const R_REL = 0.36;                     // share of a dissolve spent releasing pixels (the rest is flight)
const A_END = 0.84;                     // mix at which A's last particles are gone (A's relief is gone at R_REL * A_END)
const B_START = 0.16;                   // mix at which B's first particles appear (B's relief starts at 1 - R_REL * (1 - B_START))
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------------------------------------ */
/* Shaders                                                                                          */
/* ------------------------------------------------------------------------------------------------ */

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_disp;   // R: relief (blurred, softened at the silhouette)  G: wide matte (outer glow)
uniform vec4 u_surf;        // x: plane half-size, y: relief amplitude, z: pivot depth
uniform vec4 u_sweep;       // xy: dissolve sweep direction (uv), z: noise seed
const vec3 EM = vec3(0.239, 1.0, 0.541);
vec3 surf(vec2 uv) {
  float d = textureLod(u_disp, uv, 0.0).r;
  return vec3((uv.x - 0.5) * 2.0 * u_surf.x, (0.5 - uv.y) * 2.0 * u_surf.x, (d - u_surf.z) * u_surf.y);
}
float hash12(vec2 p) { vec3 p3 = fract(p.xyx * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
// The dissolve order of every point of the image: 0 leaves first, 1 last. Mesh pixels and particles both use it.
float dorder(vec2 uv) {
  vec2 q = uv * 6.0 + u_sweep.z;
  float n = vnoise(q) * 0.5 + vnoise(q * 2.07 + 5.3) * 0.3 + vnoise(q * 4.31 + 1.7) * 0.2;
  float s = clamp(0.5 + 0.5 * dot(uv * 2.0 - 1.0, u_sweep.xy), 0.0, 1.0);
  return clamp(s * 0.62 + (n - 0.5) * 0.9 + 0.19, 0.0, 1.0);
}
uint ih(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(uint x) { return float(ih(x) >> 8) * (1.0 / 16777216.0); }
`;

// analytic curl of a sum-of-sines vector potential: swirling, nearly divergence-free, cheap for 80k particles
const CURL = `
vec3 curl(vec3 p) {
  p += 0.35 * sin(p.yzx * 1.31 + vec3(0.7, 2.1, 4.3));
  float k1 = cos(1.3 * p.y + 1.7 * p.z), k2 = cos(2.9 * p.y - 2.3 * p.z + 1.3);
  float k3 = cos(1.5 * p.z + 1.1 * p.x + 2.1), k4 = cos(3.1 * p.z - 2.7 * p.x + 0.7);
  float k5 = cos(1.9 * p.x + 1.4 * p.y + 4.2), k6 = cos(2.5 * p.x - 3.3 * p.y + 2.9);
  return vec3((1.4 * k5 - 1.65 * k6) - (1.5 * k3 + 1.55 * k4),
              (1.7 * k1 - 1.15 * k2) - (1.9 * k5 + 1.25 * k6),
              (1.1 * k3 - 1.35 * k4) - (1.3 * k1 + 1.45 * k2)) * 0.25;
}
`;

const MESH_VS = COMMON + `
uniform mat4 u_mvp;
uniform mat4 u_mv;
uniform vec4 u_ndc;         // xy: hero half-size in NDC, zw: hero centre in NDC
out vec2 v_uv;
out vec3 v_vp;
void main() {
  vec2 uv = vec2(float(gl_VertexID % ${GRID}), float(gl_VertexID / ${GRID})) / ${(GRID - 1).toFixed(1)};
  vec3 p = surf(uv);
  v_uv = uv;
  v_vp = (u_mv * vec4(p, 1.0)).xyz;
  vec4 c = u_mvp * vec4(p, 1.0);
  gl_Position = vec4(c.xy * u_ndc.xy + u_ndc.zw * c.w, c.zw);
}`;

const MESH_FS = COMMON + `
uniform sampler2D u_col;
uniform sampler2D u_dep;
uniform vec4 u_dl;          // x: depth background level, y: 1/(max - bg), z: normal strength, w: normal step (uv)
uniform mat3 u_nrm;
uniform vec3 u_tint;
uniform vec4 u_t;           // x: time, y: open, z: exposure, w: alpha
uniform vec4 u_dis;         // x: dissolve progress, y: release share, z: on, w: heat width
uniform vec4 u_fx;          // x: flare radius, y: flare strength, z: hologram, w: device px per CSS px
in vec2 v_uv;
in vec3 v_vp;
out vec4 o;
float dep(vec2 uv, float lod) { return clamp((textureLod(u_dep, uv, lod).r - u_dl.x) * u_dl.y, 0.0, 1.0); }
void main() {
  vec2 uv = v_uv, c2 = uv - 0.5;
  float r = length(c2) * 2.0;
  float mask = 1.0 - smoothstep(0.80, 0.995, r);
  if (mask <= 0.001) discard;
  float keep = 1.0, heat = 0.0;
  if (u_dis.z > 0.5) {
    float rel = dorder(uv) * u_dis.y;
    keep = 1.0 - smoothstep(rel - 0.004, rel + 0.002, u_dis.x);
    if (keep <= 0.0) discard;
    heat = smoothstep(rel - u_dis.w, rel, u_dis.x);
  }
  vec3 col = texture(u_col, uv).rgb;
  float d = clamp((texture(u_dep, uv).r - u_dl.x) * u_dl.y, 0.0, 1.0);
  float mx = max(col.r, max(col.g, col.b));
  float matte = max(smoothstep(0.03, 0.16, d), smoothstep(0.04, 0.26, mx));
  col *= smoothstep(0.012, 0.05, mx + d);                       // kill near-black background noise
  float a = matte * mask * keep;
  float wide = textureLod(u_disp, uv, 0.0).g;
  // relief normal from the full-resolution depth (mip 1: no pixel noise)
  float t = u_dl.w;
  float dx = dep(uv + vec2(t, 0.0), 1.0) - dep(uv - vec2(t, 0.0), 1.0);
  float dy = dep(uv + vec2(0.0, t), 1.0) - dep(uv - vec2(0.0, t), 1.0);
  vec3 n = normalize(u_nrm * vec3(-dx * u_dl.z, dy * u_dl.z, 1.0));
  vec3 v = normalize(-v_vp);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // a slowly turning two-tone rim: stop colour on one side, emerald on the other
  float ang = u_t.x * 0.21;
  float side = smoothstep(-0.8, 0.8, dot(normalize(c2 + 1e-4), vec2(cos(ang), sin(ang))));
  vec3 rimC = mix(u_tint, EM, side);
  vec3 L = normalize(vec3(-0.5, 0.62, 0.6));
  float spec = pow(max(dot(n, normalize(L + v)), 0.0), 56.0);
  float fres = pow(1.0 - ndv, 2.2);
  // light sweep: a soft band gliding over the surface, bent by the relief
  float sw = fract(u_t.x / 7.5) * 3.4 - 1.2;
  float q = dot(c2, vec2(0.8, -0.6)) + 0.5 + dot(n.xy, vec2(0.18, -0.12));
  float band = exp(-pow((q - sw) / 0.055, 2.0));
  vec3 c = col;
  vec3 lit = vec3(1.0, 0.96, 0.9) * spec * (0.2 + 0.8 * luma) * 0.55;
  lit += rimC * fres * 1.1;
  lit += mix(vec3(1.0), mix(u_tint, EM, 0.5), 0.45) * band * (0.06 + luma) * 0.6;
  float fl = exp(-pow((r - u_fx.x) / 0.08, 2.0)) * u_fx.y;          // burst flare passing through
  lit += (vec3(0.7) + u_tint) * fl * (0.3 + luma);
  lit += mix(u_tint, vec3(1.0, 0.98, 0.9), 0.35) * heat * heat * 1.8; // burning edge of the dissolve
  if (u_fx.z > 0.001) {                                             // viewer: hologram scanlines + sweep
    float lines = 0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159 / (1.5 * u_fx.w));
    c *= 1.0 - u_fx.z * 0.16 * lines;
    float sv = fract(u_t.x * 0.2) * 1.5 - 0.25;
    float sb = exp(-pow((uv.y - sv) / 0.01, 2.0)) * 0.8 + exp(-pow((uv.y - sv + 0.05) / 0.05, 2.0)) * 0.25;
    lit += EM * sb * u_fx.z;
    c = mix(c, c * vec3(0.86, 1.08, 0.96), u_fx.z * 0.3);
  }
  vec3 rgb = c * mask * keep + lit * a;                              // the render is already "premultiplied" on black
  rgb += rimC * wide * (1.0 - matte) * mask * keep * 0.22;           // rim light bleeding off the silhouette
  o = vec4(rgb * u_t.z, a) * u_t.w;
}`;

const PART_VS = COMMON + CURL + `
uniform sampler2D u_samp;   // packed 16-bit uv per particle
uniform sampler2D u_col;
uniform mat4 u_model;
uniform mat4 u_vp;
uniform vec4 u_ndc;
uniform vec4 u_pp;          // x: progress, y: release share, z: mode (0 transition, 1 idle trickle), w: intensity
uniform vec4 u_pt;          // x: time, y: shimmer, z: size (device px), w: alpha
uniform vec3 u_flow;        // world direction the particles stream toward
uniform vec3 u_tint;
out vec3 v_c;
void main() {
  int i = gl_VertexID;
  uint id = uint(i);
  vec4 s = texelFetch(u_samp, ivec2(i % ${SAMP_W}, i / ${SAMP_W}), 0);
  vec2 uv = vec2(s.r * 65280.0 + s.g * 255.0, s.b * 65280.0 + s.a * 255.0) / 65535.0;
  float r0 = rnd(id * 4u + 1u), r1 = rnd(id * 4u + 2u), r2 = rnd(id * 4u + 3u), r3 = rnd(id * 4u + 4u);
  bool idle = u_pp.z > 0.5;
  float e = idle ? fract(u_pt.x * (0.045 + 0.05 * r0) + r1) : (u_pp.x - dorder(uv) * u_pp.y) / (1.0 - u_pp.y);
  if (e <= 0.0 || e >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; v_c = vec3(0.0); return; }
  vec3 p0 = (u_model * vec4(surf(uv), 1.0)).xyz;
  vec3 q = p0;
  vec3 kick = normalize(vec3(r0 - 0.5, r1 - 0.5, 0.25 + r2));
  float hot, fade, en;
  if (!idle) {
    // 1. burst off the surface into a swirling cloud around the hero
    float ex = 1.0 - exp(-e * 5.0);
    vec3 rad = vec3(p0.xy - u_model[3].xy, 0.0);
    q += (rad * 0.42 + kick * 0.3) * ex * (0.55 + 0.9 * r2);
    q += curl(p0 * 1.1 + r3 * 0.5) * 0.5 * ex;
    // 2. sucked into a sink far down the line, with turbulence along the way
    float sk = max(0.0, (e - 0.45) / 0.55);
    float pull = sk * sk * (3.0 - 2.0 * sk) * sk;
    vec3 sink = u_model[3].xyz + u_flow * 3.6 + (vec3(r1, r2, r0) - 0.5) * 0.5;
    q = mix(q, sink, pull) + curl(q * 0.7 + 3.1 + r0) * (pull * (1.0 - pull) * 2.4);
    float cloud = ex * (1.0 - sk);
    q += curl(q * 1.3 + vec3(0.0, u_pt.x * 0.18, u_pt.x * 0.07)) * 0.16 * cloud * u_pt.y;   // alive when the scroll stops
    hot = exp(-e * 14.0);
    fade = 1.0 - smoothstep(0.8, 1.0, e);
    en = 0.3 * ex + 0.6 * pull;
  } else {
    q += (kick * 0.22 + u_flow * 0.5) * e + curl(q * 1.3 + u_pt.x * 0.1) * 0.12 * e;
    hot = 0.0;
    fade = sin(3.14159 * e) * 0.6;
    en = 0.6;
  }
  float live = sin(1.5708 * min(e * 6.0, 1.0));
  vec3 tc = textureLod(u_col, uv, 1.5).rgb;
  float lum = dot(tc, vec3(0.2126, 0.7152, 0.0722));
  vec3 base = tc * (0.55 / (0.1 + lum));                                    // equal energy: density carries brightness
  vec3 energy = (r1 > 0.6 ? EM : u_tint) * 1.15;
  vec3 c = mix(base, energy, en) + vec3(1.0, 0.95, 0.85) * hot * 0.9;
  float tw = 1.0 - 0.35 * live * (0.5 + 0.5 * sin(u_pt.x * (4.0 + 6.0 * r2) + r3 * 6.2831)) * u_pt.y;
  vec4 cp = u_vp * vec4(q, 1.0);
  gl_Position = vec4(cp.xy * u_ndc.xy + u_ndc.zw * cp.w, cp.zw);
  float sz = (1.0 + 1.8 * r2 * r2) * (1.0 + 0.8 * hot) * u_pt.z * (${CAM_D.toFixed(4)} / max(cp.w, 0.2));
  float dim = clamp(sz, 0.0, 1.0);
  gl_PointSize = max(sz, 1.0);
  v_c = c * fade * tw * dim * dim * u_pp.w * u_pt.w;
}`;

const MOTE_VS = COMMON + `
uniform mat4 u_vp;
uniform vec4 u_ndc;
uniform vec3 u_ctr;         // world centre of the hero
uniform vec4 u_mt;          // x: time, y: count, z: radius scale, w: alpha
uniform vec4 u_mb;          // x: burst push, y: burst glow, z: size (device px), w: twinkle
uniform vec3 u_tint;
out vec3 v_c;
void main() {
  int i = gl_VertexID;
  if (float(i) >= u_mt.y) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; v_c = vec3(0.0); return; }
  uint id = uint(i) * 8u + 99991u;
  float a = rnd(id), b = rnd(id + 1u), c = rnd(id + 2u), d = rnd(id + 3u), e = rnd(id + 4u), f = rnd(id + 5u), g = rnd(id + 6u), h = rnd(id + 7u);
  float T = u_mt.x;
  vec3 p; float br;
  if (h < 0.2) {                                   // embers rising out of the under-glow
    float life = fract(T * (0.05 + 0.07 * a) + b);
    p = vec3((c - 0.5) * 1.5 * (1.0 - 0.4 * life), -1.15 + life * 2.2, (d - 0.5) * 0.9);
    p.x += sin(T * 0.7 + e * 6.28 + life * 3.0) * 0.08;
    br = sin(3.14159 * life) * (0.35 + 0.65 * f) * 0.75;
  } else {                                         // tilted orbits around the object
    float R = mix(0.95, 1.8, a * a) * u_mt.z + u_mb.x * (0.4 + 0.8 * b);
    float ang = c * 6.2831 + T * (0.10 + 0.22 * d) * (e < 0.8 ? 1.0 : -1.0);
    vec3 o3 = vec3(cos(ang) * R, (f - 0.5) * 0.25 + sin(ang * 2.0 + a * 6.0) * 0.05, sin(ang) * R);
    float inc = (b - 0.5) * 0.9 + 0.25, rz = (g - 0.5) * 0.7;
    o3 = vec3(o3.x, o3.y * cos(inc) - o3.z * sin(inc), o3.y * sin(inc) + o3.z * cos(inc));
    p = vec3(o3.x * cos(rz) - o3.y * sin(rz), o3.x * sin(rz) + o3.y * cos(rz), o3.z);
    br = (0.25 + 0.75 * f * f) * (1.0 - u_mb.w * 0.3 + u_mb.w * 0.3 * sin(T * (1.5 + 3.0 * g) + h * 40.0));
    float behind = smoothstep(0.1, -0.25, p.z) * (1.0 - smoothstep(0.55, 0.95, length(p.xy) / max(u_mt.z, 0.3)));
    br *= 1.0 - 0.88 * behind;
  }
  br *= 1.0 + u_mb.y * 2.5;
  vec4 cp = u_vp * vec4(u_ctr + p, 1.0);
  gl_Position = vec4(cp.xy * u_ndc.xy + u_ndc.zw * cp.w, cp.zw);
  float sz = (0.8 + 1.9 * f * f * f) * u_mb.z * (${CAM_D.toFixed(4)} / max(cp.w, 0.2));
  float dim = clamp(sz, 0.0, 1.0);
  gl_PointSize = max(sz, 1.0);
  vec3 col = mix(u_tint, EM, step(0.55, g));
  col = mix(col, vec3(1.0), 0.25 * f);
  v_c = col * br * dim * dim * u_mt.w * 1.5;
}`;

const POINT_FS = `#version 300 es
precision highp float;
in vec3 v_c;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 >= 1.0) discard;
  o = vec4(v_c * (exp(-r2 * 3.5) * (1.0 - r2)), 0.0);
}`;

const QUAD_VS = COMMON + `
uniform float u_mode;       // 0: back glow (screen), 1: shockwave ring (object plane), 2: streak (screen)
uniform vec4 u_q;           // screen modes: xy centre NDC, zw half-size NDC
uniform vec2 u_ext;         // half-extent in local units
uniform mat4 u_mvp;
uniform vec4 u_ndc;
out vec2 v_p;
void main() {
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  v_p = k * u_ext;
  if (u_mode > 0.5 && u_mode < 1.5) {
    vec4 c = u_mvp * vec4(v_p, 0.0, 1.0);
    gl_Position = vec4(c.xy * u_ndc.xy + u_ndc.zw * c.w, c.zw);
  } else {
    gl_Position = vec4(u_q.xy + k * u_q.zw, 0.0, 1.0);
  }
}`;

const QUAD_FS = `#version 300 es
precision highp float;
uniform float u_mode;
uniform vec3 u_tint;
uniform vec4 u_g;
in vec2 v_p;
out vec4 o;
const vec3 EM = vec3(0.239, 1.0, 0.541);
void main() {
  vec2 p = v_p;
  vec3 c;
  if (u_mode < 0.5) {
    // x: alpha, y: lift (bob), z: open, w: time
    float halo = exp(-dot(p, p) * 3.6) * (0.09 + 0.02 * sin(u_g.w * 1.1));
    vec2 u = vec2(p.x / 0.36, (p.y + 0.56) / 0.055);
    vec2 u2 = vec2(p.x / 0.7, (p.y + 0.56) / 0.2);
    float under = (exp(-dot(u, u)) * 0.34 + exp(-dot(u2, u2)) * 0.07) * (0.8 + 0.4 * u_g.y);
    float rr = length(vec2(p.x, (p.y + 0.64) * 4.2));
    float ring = exp(-pow((rr - 0.46) / 0.012, 2.0)) * 0.7 + exp(-pow((rr - 0.46) / 0.07, 2.0)) * 0.16;
    c = (u_tint * halo + EM * under + EM * ring * u_g.z) * u_g.x;
    vec2 k = abs(p) / 1.4;
    c *= 1.0 - smoothstep(0.75, 1.0, max(k.x, k.y));
  } else if (u_mode < 1.5) {
    // x: life 0..1, y: radius, z: strength
    float bt = u_g.x, R = u_g.y, r = length(p);
    float w = 0.025 + 0.16 * bt;
    vec3 cc = vec3(0.8) * exp(-pow((r - R) / w, 2.0))
            + u_tint * 0.9 * exp(-pow((r - R - w * 1.1) / (w * 1.3), 2.0))
            + EM * 0.9 * exp(-pow((r - R + w * 1.1) / (w * 1.3), 2.0));
    float flash = exp(-r * r * 3.0) * smoothstep(0.25, 0.0, bt) * 0.6;
    c = (cc + (u_tint + 0.6) * flash) * pow(1.0 - bt, 1.5) * u_g.z;
  } else {
    // x: strength
    float st = exp(-abs(p.y) * 60.0) * exp(-abs(p.x) * 1.2);
    float core = exp(-dot(p, p) * 18.0);
    c = (mix(u_tint, vec3(1.0), 0.5) * st * 0.9 + vec3(1.0) * core * 0.4) * u_g.x * (1.0 - smoothstep(1.8, 2.4, abs(p.x)));
  }
  o = vec4(c, 0.0);
}`;

/* ------------------------------------------------------------------------------------------------ */
/* Small math (column-major, preallocated)                                                          */
/* ------------------------------------------------------------------------------------------------ */

function mul4(o, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return o;
}
function perspective(o, fovy, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  o.fill(0); o[0] = f; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
  return o;
}
// model = T(0, ty, 0) * Rz(z) * Ry(y) * Rx(x); also writes the 3x3 rotation into n
function model(o, n, x, y, z, ty) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  // R = Rz * Ry * Rx (columns)
  const r00 = cz * cy, r10 = sz * cy, r20 = -sy;
  const r01 = cz * sy * sx - sz * cx, r11 = sz * sy * sx + cz * cx, r21 = cy * sx;
  const r02 = cz * sy * cx + sz * sx, r12 = sz * sy * cx - cz * sx, r22 = cy * cx;
  o[0] = r00; o[1] = r10; o[2] = r20; o[3] = 0;
  o[4] = r01; o[5] = r11; o[6] = r21; o[7] = 0;
  o[8] = r02; o[9] = r12; o[10] = r22; o[11] = 0;
  o[12] = 0; o[13] = ty; o[14] = 0; o[15] = 1;
  n[0] = r00; n[1] = r10; n[2] = r20; n[3] = r01; n[4] = r11; n[5] = r21; n[6] = r02; n[7] = r12; n[8] = r22;
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ------------------------------------------------------------------------------------------------ */
/* Image analysis (once per artifact, at load)                                                      */
/* ------------------------------------------------------------------------------------------------ */

const FN = FIELD, FNN = FIELD * FIELD;
let SCR = null; // shared scratch (analysis runs synchronously, one artifact at a time)
function scratch() {
  if (SCR) return SCR;
  const f = () => new Float32Array(FNN);
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(FN, FN) : Object.assign(document.createElement('canvas'), { width: FN, height: FN });
  const cx = cv.getContext('2d', { willReadFrequently: true });
  SCR = { cv, cx, lum: f(), mx: f(), dep: f(), matte: f(), g: f(), fine: f(), wide: f(), mb: f(), edge: f(), tmp: f(), w: new Float64Array(FNN), u8: new Uint8Array(FNN * 2), samp: new Uint8Array(NSAMP * 4), d8: new Uint8Array(FNN) };
  return SCR;
}
function boxPass(src, dst, r, horiz) {
  const inv = 1 / (2 * r + 1);
  for (let l = 0; l < FN; l++) {
    const base = horiz ? l * FN : l, st = horiz ? 1 : FN;
    let acc = src[base] * (r + 1);
    for (let k = 1; k <= r; k++) acc += src[base + Math.min(k, FN - 1) * st];
    for (let k = 0; k < FN; k++) {
      dst[base + k * st] = acc * inv;
      acc += src[base + Math.min(k + r + 1, FN - 1) * st] - src[base + Math.max(k - r, 0) * st];
    }
  }
}
function blur(src, dst, r, tmp) { // two box passes ~ gaussian
  boxPass(src, tmp, r, true); boxPass(tmp, dst, r, false);
  boxPass(dst, tmp, r, true); boxPass(tmp, dst, r, false);
}
function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

function analyse(img, depImg, seed) {
  const S = scratch(), { cx, lum, mx, dep, matte, g, fine, wide, mb, edge, tmp, w } = S;
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.clearRect(0, 0, FN, FN); cx.drawImage(img, 0, 0, FN, FN);
  let px = cx.getImageData(0, 0, FN, FN).data;
  for (let i = 0; i < FNN; i++) {
    const r = px[i * 4] / 255, gg = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
    lum[i] = 0.2126 * r + 0.7152 * gg + 0.0722 * b; mx[i] = Math.max(r, gg, b);
  }
  const radial = (i) => { const x = ((i % FN) + 0.5) / FN - 0.5, y = (((i / FN) | 0) + 0.5) / FN - 0.5; return 1 - sstep(0.8, 0.995, Math.sqrt(x * x + y * y) * 2); };
  let d0 = 0, d1 = 1, hasDepth = false;
  if (depImg) {
    cx.clearRect(0, 0, FN, FN); cx.drawImage(depImg, 0, 0, FN, FN);
    px = cx.getImageData(0, 0, FN, FN).data;
    for (let i = 0; i < FNN; i++) dep[i] = px[i * 4] / 255;
    // background level: median of the outer ring; top: 98th percentile of the object
    const ring = [];
    for (let k = 0; k < FN; k += 2) for (let j = 0; j < 3; j++) ring.push(dep[j * FN + k], dep[(FN - 1 - j) * FN + k], dep[k * FN + j], dep[k * FN + FN - 1 - j]);
    ring.sort((p, q) => p - q); d0 = ring[ring.length >> 1];
    const hist = new Uint32Array(256); let cnt = 0;
    for (let i = 0; i < FNN; i++) if (dep[i] > d0 + 0.04 || mx[i] > 0.06) { hist[Math.min(255, (dep[i] * 255) | 0)]++; cnt++; }
    let acc = 0, k = 255; const lim = cnt * 0.02;
    while (k > 0 && acc + hist[k] < lim) acc += hist[k--];
    d1 = k / 255;
    hasDepth = cnt > FNN * 0.01 && d1 - d0 > 0.08;
    if (!hasDepth) { d0 = 0; d1 = 1; }
  }
  const inv = 1 / Math.max(1e-3, d1 - d0);
  for (let i = 0; i < FNN; i++) {
    const dn = hasDepth ? clamp01((dep[i] - d0) * inv) : 0;
    dep[i] = dn;
    matte[i] = Math.max(sstep(0.03, 0.16, dn), sstep(0.04, 0.26, mx[i])) * radial(i);
  }
  if (!hasDepth) {
    // no depth map: inflate the silhouette into a soft dome, plus a hint of luminance relief
    blur(matte, fine, 12, tmp); blur(fine, wide, 10, tmp);
    let top = 1e-3; for (let i = 0; i < FNN; i++) top = Math.max(top, wide[i]);
    for (let i = 0; i < FNN; i++) dep[i] = clamp01(Math.sqrt(wide[i] / top) * 0.85 + lum[i] * 0.15) * matte[i];
  }
  // geometry: mild blur inside the object, a wide gentle slope outside it (no tearing at the silhouette)
  for (let i = 0; i < FNN; i++) g[i] = dep[i] * matte[i];
  blur(g, fine, 1, tmp); blur(g, wide, 9, tmp); blur(matte, mb, 2, tmp); blur(matte, edge, 7, tmp);
  let piv = 0, pw = 0, mxd = 1e-3;
  for (let i = 0; i < FNN; i++) {
    const v = mb[i] * fine[i] + (1 - mb[i]) * wide[i] * 0.9;
    g[i] = v; mxd = Math.max(mxd, v); piv += v * matte[i]; pw += matte[i];
  }
  const u8 = S.u8;
  for (let i = 0; i < FNN; i++) { u8[i * 2] = Math.round(clamp01(g[i] / mxd) * 255); u8[i * 2 + 1] = Math.round(clamp01(edge[i] * 1.6) * 255); }
  piv = pw > 0 ? piv / pw / mxd : 0.5;
  // particle samples: importance-sampled by brightness inside the matte; skip black
  let total = 0;
  for (let i = 0; i < FNN; i++) { const m = matte[i]; const v = m > 0.08 ? m * (0.1 + Math.pow(lum[i], 0.9)) : 0; w[i] = v; total += v; }
  const samp = S.samp, rand = rng32(seed);
  let n = 0;
  if (total > 1e-3) {
    const step = total / NSAMP; let u = rand() * step, idx = 0, cum = w[0];
    for (let k = 0; k < NSAMP; k++) {
      while (cum < u && idx < FNN - 1) cum += w[++idx];
      const X = Math.round(clamp01(((idx % FN) + rand()) / FN) * 65535), Y = Math.round(clamp01((((idx / FN) | 0) + rand()) / FN) * 65535);
      samp[k * 4] = X >> 8; samp[k * 4 + 1] = X & 255; samp[k * 4 + 2] = Y >> 8; samp[k * 4 + 3] = Y & 255;
      u += step;
    }
    const u32 = new Uint32Array(samp.buffer);
    for (let k = NSAMP - 1; k > 0; k--) { const j = (rand() * (k + 1)) | 0; const t = u32[k]; u32[k] = u32[j]; u32[j] = t; }
    n = NSAMP;
  }
  let d8 = null;
  if (!hasDepth) { d8 = S.d8; for (let i = 0; i < FNN; i++) d8[i] = Math.round(dep[i] * 255); }
  return { disp: u8, samp, n, piv, d0, d1, hasDepth, d8 };
}

function loadImage(url) {
  return new Promise((res) => {
    if (!url) { res(null); return; }
    const im = new Image();
    im.decoding = 'async';
    im.crossOrigin = 'anonymous';
    try { im.fetchPriority = 'high'; } catch (e) {}
    im.onload = () => { (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => res(im.naturalWidth ? im : null)); };
    im.onerror = () => res(null);
    im.src = url;
  });
}

/* ------------------------------------------------------------------------------------------------ */
/* The stage                                                                                        */
/* ------------------------------------------------------------------------------------------------ */

export function createArtifactStage(canvas, { reducedMotion = false } = {}) {
  const RM = !!reducedMotion;
  const attrs = { alpha: true, premultipliedAlpha: true, antialias: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  let gl = null;
  try { gl = canvas.getContext('webgl2', attrs); } catch (e) { gl = null; }
  if (!gl) throw new Error('artifact stage: WebGL2 unavailable');

  let P = null, meshVao = null, emptyVao = null, idxBuf = null, aniso = null;
  let lost = false, dead = false, blank = false;
  let W = 1, H = 1, dpr = 1, bw = 1, bh = 1;
  const arts = new Map();

  // state
  let time = 0, moteT = 0, burstT = 99, burstN = 0;
  let rx = 0, ry = 0, vx = 0, vy = 0;
  let openS = 0, activeS = 0, flowS = 1, flowT = 1, lastMix = -1;
  const tint = new Float32Array([0.83, 0.69, 0.33]);
  let tintInit = false;

  // scratch matrices
  const PRJ = new Float32Array(16), VIEW = new Float32Array(16), MOD = new Float32Array(16), MV = new Float32Array(16);
  const MVP = new Float32Array(16), VP = new Float32Array(16), NRM = new Float32Array(9), NDC = new Float32Array(4);
  VIEW.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -CAM_D, 1]);
  perspective(PRJ, FOV, 0.3, 40);
  mul4(VP, PRJ, VIEW);

  /* ---------------- GL setup ---------------- */
  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('artifact shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    const a = compile(gl.VERTEX_SHADER, vs), b = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('artifact link: ' + gl.getProgramInfoLog(p));
    gl.deleteShader(a); gl.deleteShader(b);
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function initGL() {
    P = {
      mesh: program(MESH_VS, MESH_FS),
      part: program(PART_VS, POINT_FS),
      mote: program(MOTE_VS, POINT_FS),
      quad: program(QUAD_VS, QUAD_FS),
    };
    // samplers: 0 colour, 1 depth, 2 relief field, 3 particle samples
    gl.useProgram(P.mesh.p); gl.uniform1i(P.mesh.u.u_col, 0); gl.uniform1i(P.mesh.u.u_dep, 1); gl.uniform1i(P.mesh.u.u_disp, 2);
    gl.useProgram(P.part.p); gl.uniform1i(P.part.u.u_col, 0); gl.uniform1i(P.part.u.u_disp, 2); gl.uniform1i(P.part.u.u_samp, 3);
    const idx = new Uint16Array((GRID - 1) * (GRID - 1) * 6);
    let k = 0;
    for (let y = 0; y < GRID - 1; y++) for (let x = 0; x < GRID - 1; x++) {
      const i = y * GRID + x;
      idx[k++] = i; idx[k++] = i + GRID; idx[k++] = i + 1; idx[k++] = i + 1; idx[k++] = i + GRID; idx[k++] = i + GRID + 1;
    }
    meshVao = gl.createVertexArray(); gl.bindVertexArray(meshVao);
    idxBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    emptyVao = gl.createVertexArray();
    aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER);
    gl.depthFunc(gl.LEQUAL);
    blank = false;
  }

  function tex(w, h, internal, format, data, { mip = false, linear = true } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (data && !(ArrayBuffer.isView(data))) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : linear ? gl.LINEAR : gl.NEAREST);
    if (mip) { gl.generateMipmap(gl.TEXTURE_2D); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4); }
    return t;
  }

  /* ---------------- sizing ---------------- */
  function resize() {
    if (dead) return;
    W = Math.max(1, canvas.clientWidth || innerWidth); H = Math.max(1, canvas.clientHeight || innerHeight);
    dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    bw = Math.max(1, Math.round(W * dpr)); bh = Math.max(1, Math.round(H * dpr));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    blank = false;
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  if (ro) ro.observe(canvas);

  /* ---------------- loading ---------------- */
  function texSide() {
    const phone = innerWidth < 860 ? Math.min(innerWidth * 0.6, innerHeight * 0.28) : 0; // the phone artifact stage
    const hero = Math.max(Math.min(innerHeight * 0.46, innerWidth * 0.34), phone) * 1.6 * COVER * Math.min(MAX_DPR, window.devicePixelRatio || 1);
    return hero > 560 ? 1024 : 512;
  }
  function fit(img, side) { // returns something texImage2D accepts at <= side
    if (img.naturalWidth <= side && img.naturalHeight <= side) return img;
    const c = document.createElement('canvas'); c.width = side; c.height = side;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, side, side);
    return c;
  }
  function load(id, { img, depth } = {}) {
    if (arts.has(id)) return arts.get(id).promise;
    const art = { id, urls: { img, depth }, ready: false, failed: false, readyAt: 0, promise: null, tCol: null, tDep: null, tDisp: null, tSamp: null, n: 0, piv: 0.5, dl: new Float32Array(4), seed: (hashStr(String(id)) % 1000) / 97 };
    arts.set(id, art);
    art.promise = (async () => {
      try {
        const [im, dm] = await Promise.all([loadImage(img), loadImage(depth)]);
        if (!im || dead || arts.get(id) !== art) { art.failed = true; return; }
        while (lost && !dead) await new Promise((r) => setTimeout(r, 250));
        if (dead || arts.get(id) !== art) return;
        const A = analyse(im, dm, hashStr(String(id)));
        const side = texSide();
        const ci = fit(im, side);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
        art.tCol = tex(0, 0, gl.RGBA, gl.RGBA, ci, { mip: true });
        let dsize;
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        if (A.hasDepth) { const di = fit(dm, side); art.tDep = tex(0, 0, gl.R8, gl.RED, di, { mip: true }); dsize = di.naturalWidth || di.width; }
        else { art.tDep = tex(FN, FN, gl.R8, gl.RED, A.d8, { mip: true }); dsize = FN; }
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
        art.tDisp = tex(FN, FN, gl.RG8, gl.RG, A.disp);
        art.tSamp = tex(SAMP_W, SAMP_H, gl.RGBA8, gl.RGBA, A.samp, { linear: false });
        art.n = A.n; art.piv = A.piv;
        const step = 1.5 / dsize;
        art.dl[0] = A.d0; art.dl[1] = 1 / Math.max(1e-3, A.d1 - A.d0); art.dl[2] = AMP / (4 * step * HALF) * 0.55; art.dl[3] = step;
        art.ready = true; art.readyAt = time;
      } catch (e) {
        art.failed = true;
        if (typeof console !== 'undefined') console.warn('artifact ' + id + ' failed', e);
      }
    })();
    return art.promise;
  }

  /* ---------------- drawing helpers ---------------- */
  const S4 = new Float32Array(4);
  function bindArt(art) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, art.tCol);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, art.tDep);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, art.tDisp);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, art.tSamp);
  }
  function drawMesh(art, alpha, prog, sweepX, sweepY, front, expo, flR, flS, holo) {
    const u = P.mesh.u;
    gl.useProgram(P.mesh.p); bindArt(art);
    gl.uniformMatrix4fv(u.u_mvp, false, MVP); gl.uniformMatrix4fv(u.u_mv, false, MV); gl.uniformMatrix3fv(u.u_nrm, false, NRM);
    gl.uniform4fv(u.u_ndc, NDC);
    gl.uniform4f(u.u_surf, HALF, AMP, art.piv, 0);
    gl.uniform4f(u.u_sweep, sweepX, sweepY, art.seed + (front ? 3.7 : 0), 0);
    gl.uniform4fv(u.u_dl, art.dl);
    gl.uniform3fv(u.u_tint, tint);
    gl.uniform4f(u.u_t, time, holo, expo, alpha);
    gl.uniform4f(u.u_dis, prog, R_REL, prog > 0 ? 1 : 0, 0.035);
    gl.uniform4f(u.u_fx, flR, flS, holo, dpr);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    if (front) gl.depthRange(0, 0.5); else gl.depthRange(0.5, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(meshVao);
    gl.drawElements(gl.TRIANGLES, (GRID - 1) * (GRID - 1) * 6, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  }
  function drawParts(art, prog, mode, count, fx, fy, fz, sweepX, sweepY, front, sizePx, alpha, intensity) {
    if (!art.n || count <= 0) return;
    const u = P.part.u;
    gl.useProgram(P.part.p); bindArt(art);
    gl.uniformMatrix4fv(u.u_model, false, MOD); gl.uniformMatrix4fv(u.u_vp, false, VP);
    gl.uniform4fv(u.u_ndc, NDC);
    gl.uniform4f(u.u_surf, HALF, AMP, art.piv, 0);
    gl.uniform4f(u.u_sweep, sweepX, sweepY, art.seed + (front ? 3.7 : 0), 0);
    gl.uniform4f(u.u_pp, prog, R_REL, mode, intensity);
    gl.uniform4f(u.u_pt, time, RM ? 0 : 1, sizePx, alpha);
    gl.uniform3f(u.u_flow, fx, fy, fz);
    gl.uniform3fv(u.u_tint, tint);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.POINTS, 0, Math.min(count, art.n));
  }
  function drawQuad(mode, ex, ey, g0, g1, g2, g3, cxN, cyN, hxN, hyN) {
    const u = P.quad.u;
    gl.useProgram(P.quad.p);
    gl.uniform1f(u.u_mode, mode);
    gl.uniform4f(u.u_q, cxN, cyN, hxN, hyN);
    gl.uniform2f(u.u_ext, ex, ey);
    gl.uniformMatrix4fv(u.u_mvp, false, MVP);
    gl.uniform4fv(u.u_ndc, NDC);
    gl.uniform3fv(u.u_tint, tint);
    gl.uniform4f(u.u_g, g0, g1, g2, g3);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const readyArt = (id) => { if (id == null) return null; const a = arts.get(id); return a && a.ready ? a : null; };

  /* ---------------- per frame ---------------- */
  const heroPos = { x: 0, y: 0, s: 0 };
  function frame(dt, s) {
    if (dead || lost || !s || !P) return;
    dt = dt > 0 ? Math.min(dt, 0.1) : 0;
    time += dt; burstT += dt;
    const act = s.active !== false;
    activeS += ((act ? 1 : 0) - activeS) * (1 - Math.exp(-dt * (act ? 3.5 : 7)));
    if (RM) activeS = act ? 1 : 0;
    const col = s.color;
    if (col && col.length >= 3) {
      if (!tintInit) { tint[0] = col[0]; tint[1] = col[1]; tint[2] = col[2]; tintInit = true; }
      const k = 1 - Math.exp(-dt * 5);
      tint[0] += (col[0] - tint[0]) * k; tint[1] += (col[1] - tint[1]) * k; tint[2] += (col[2] - tint[2]) * k;
    }
    const ot = clamp01(+s.open || 0);
    openS = RM ? ot : openS + (ot - openS) * (1 - Math.exp(-dt * 9));
    const oe = openS * openS * (3 - 2 * openS);

    if (activeS < 0.003) {
      if (!blank) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, bw, bh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); blank = true; }
      return;
    }
    blank = false;

    // pointer tilt on a slightly under-damped spring (feels like inertia, never wobbles)
    const pt = s.pointer;
    const px = pt ? clamp(+pt[0] || 0, -1, 1) : 0, py = pt ? clamp(+pt[1] || 0, -1, 1) : 0;
    const range = (15 + 20 * oe) * DEG;
    const tY = px * range, tX = -py * range;
    const nSub = Math.max(1, Math.ceil(dt * 120)), h = dt / nSub;
    for (let k = 0; k < nSub; k++) {
      vx += (40 * (tX - rx) - 9.5 * vx) * h; rx += vx * h;
      vy += (40 * (tY - ry) - 9.5 * vy) * h; ry += vy * h;
    }
    // zero-g hover
    const T = time, mo = RM ? 0 : 1;
    const bob = mo * (Math.sin(T * 0.85) * 0.045 + Math.sin(T * 0.37 + 1.3) * 0.025);
    const swY = mo * ((Math.sin(T * 0.29) * 5 + Math.sin(T * 0.11 + 2) * 2.5) + Math.sin(T * 0.33) * 16 * oe) * DEG;
    const swX = mo * Math.sin(T * 0.41 + 0.7) * 2.6 * DEG;
    const swZ = mo * Math.sin(T * 0.23 + 2.1) * 2.4 * DEG;
    model(MOD, NRM, rx + swX, ry + swY, swZ, bob);
    mul4(MV, VIEW, MOD); mul4(MVP, PRJ, MV);

    // where the hero sits (CSS px) and how big it is
    const mobile = W < 720 || W < H * 0.8;
    const an = s.anchor;
    const ax = an ? +an[0] : W * (mobile ? 0.5 : 0.7), ay = an ? +an[1] : H * (mobile ? 0.24 : 0.44);
    const sc = +s.scale || Math.min(H * 0.46, W * 0.34);
    const oa = s.openAnchor, ox = oa ? +oa[0] : W * 0.5, oy = oa ? +oa[1] : H * 0.5; // where the viewer holds it
    const cx = ax + (ox - ax) * oe, cy = ay + (oy - ay) * oe, size = sc * (1 + 0.6 * oe);
    heroPos.x = cx; heroPos.y = cy; heroPos.s = size; // read by the powers (CSS px)
    NDC[0] = size * COVER / W; NDC[1] = size * COVER / H; NDC[2] = cx / W * 2 - 1; NDC[3] = 1 - cy / H * 2;
    const ncx = NDC[2], ncy = NDC[3];

    // which artifacts, how far along
    const A = readyArt(s.a), B = s.b !== s.a ? readyArt(s.b) : null;
    let m = s.a === s.b ? 0 : clamp01(+s.mix || 0);
    const dir = +s.dir < 0 ? -1 : 1;
    if (lastMix >= 0 && Math.abs(m - lastMix) > 1e-5 && Math.abs(m - lastMix) < 0.3) flowT = dir < 0 && m > lastMix ? -1 : 1;
    lastMix = m;
    flowS += (flowT - flowS) * (1 - Math.exp(-dt * 6));
    const fadeA = A ? clamp01((time - A.readyAt) / 0.7) : 0, fadeB = B ? clamp01((time - B.readyAt) / 0.7) : 0;
    const hero = m < 0.5 ? (A || B) : (B || A);
    const has = !!hero;
    const presence = A && B ? 1 : A ? fadeA * (1 - sstep(0.3, 0.6, m)) : B ? fadeB * sstep(0.4, 0.75, m) : 0;

    // burst
    const bt = clamp01(burstT / 1.15);
    const bOn = burstT < 1.15;
    const pop = bOn ? Math.exp(-burstT * 6) : 0;
    const expo = 1 + 0.42 * pop + 0.08 * oe;
    const flR = bOn ? (1 - Math.pow(1 - bt, 3)) * 1.55 : 9, flS = bOn ? Math.pow(1 - bt, 2) * 1.3 : 0;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, bw, bh);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);

    // 1. back glow (halo, under-glow, viewer pedestal)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    const lift = 0.5 + bob * 8;
    drawQuad(0, 1.4, 1.4, activeS * (0.3 + 0.7 * presence) * (1 + 0.6 * pop), lift, oe, T, ncx, ncy, 2.8 * size / W, 2.8 * size / H);

    // 2. relief(s)
    const sxA = flowS, holo = oe;
    if (RM) {
      if (A && m < 1) drawMesh(A, activeS * fadeA * (1 - m), 0, sxA, -0.35, false, expo, flR, flS, holo);
      if (B && m > 0) drawMesh(B, activeS * fadeB * m, 0, sxA, 0.35, true, expo, flR, flS, holo);
    } else {
      const pA = clamp01(m / A_END), pB = 1 - clamp01((m - B_START) / (1 - B_START));
      if (A && pA < R_REL + 0.01) drawMesh(A, activeS * fadeA, m > 0 ? Math.max(pA, 1e-4) : 0, sxA, -0.35, false, expo, flR, flS, holo);
      if (B && m > 0 && pB < R_REL + 0.01) drawMesh(B, activeS * fadeB, pB, sxA, 0.35, true, expo, flR, flS, holo);

      // 3. particles
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      const sizePx = dpr * clamp(Math.sqrt(size / 420), 0.7, 1.5);
      const k = 1 / Math.hypot(1, 0.3, 0.5);
      if (A && m > 0 && pA < 1) drawParts(A, pA, 0, NSAMP, -flowS * k, -0.3 * k, -0.5 * k, sxA, -0.35, false, sizePx, activeS * fadeA, 1.25);
      if (B && pB > 0 && pB < 1) drawParts(B, pB, 0, NSAMP, flowS * k, -0.3 * k, -0.5 * k, sxA, 0.35, true, sizePx, activeS * fadeB, 1.25);
      // idle trickle off the surface of whichever artifact is parked
      const parked = 1 - clamp01(Math.min(m, 1 - m) * 6);
      if (hero && parked > 0) drawParts(hero, 0, 1, Math.round(1400 + 3600 * oe), 0, 0.35, 0.25, sxA, 0, false, sizePx, activeS * (hero === A ? fadeA : fadeB) * parked * (0.8 + 0.6 * oe), 0.5);
    }

    // 4. motes (or a faint wisp when there is no artifact)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    {
      const u = P.mote.u;
      gl.useProgram(P.mote.p);
      gl.uniformMatrix4fv(u.u_vp, false, VP); gl.uniform4fv(u.u_ndc, NDC);
      gl.uniform3f(u.u_ctr, 0, bob * 0.5, 0);
      const count = has ? 2400 + (NMOTES - 2400) * oe : 700;
      const rad = has ? (1 + 0.18 * oe) * (1 + 0.15 * Math.sin(Math.PI * m)) : 0.6;
      moteT += dt * (1 + 1.5 * Math.sin(Math.PI * m));
      gl.uniform4f(u.u_mt, RM ? 7 : moteT, count, rad, activeS * (has ? 0.55 + 0.45 * presence : 0.45));
      const push = bOn && !RM ? Math.sin(Math.PI * bt) * (1 - bt) * 1.1 : 0;
      gl.uniform4f(u.u_mb, push, bOn ? Math.pow(1 - bt, 3) : 0, dpr * clamp(Math.sqrt(size / 420), 0.75, 1.4), RM ? 0 : 1);
      gl.uniform3fv(u.u_tint, tint);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.POINTS, 0, Math.round(count));
    }

    // 5. burst: shockwave ring in the object's plane + anamorphic streak
    if (bOn && has) {
      if (!RM) drawQuad(1, 2.8, 2.8, bt, 0.35 + 2.15 * (1 - Math.pow(1 - bt, 3)), activeS * 0.75, 0, 0, 0, 0, 0);
      drawQuad(2, 2.4, 0.35, activeS * (RM ? 0.4 : 1) * Math.exp(-burstT * 4.5), 0, 0, 0, ncx, ncy, 4.8 * size / W, 0.7 * size / H);
    }
    gl.bindVertexArray(null);
    gl.depthRange(0, 1);
  }

  function burst() {
    if (dead) return;
    burstT = 0; burstN++;
    if (!RM) vy += (burstN & 1 ? 1 : -1) * 0.55; // a small jolt through the spring
  }

  function onLost(e) { e.preventDefault(); lost = true; }
  function onRestored() {
    lost = false; initGL(); resize();
    const list = [...arts.values()]; arts.clear();
    for (const a of list) load(a.id, a.urls);
  }
  canvas.addEventListener('webglcontextlost', onLost, false);
  canvas.addEventListener('webglcontextrestored', onRestored, false);

  function destroy() {
    if (dead) return; dead = true;
    if (ro) ro.disconnect();
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    if (!gl.isContextLost()) {
      for (const a of arts.values()) for (const t of [a.tCol, a.tDep, a.tDisp, a.tSamp]) if (t) gl.deleteTexture(t);
      for (const k in P) gl.deleteProgram(P[k].p);
      gl.deleteBuffer(idxBuf); gl.deleteVertexArray(meshVao); gl.deleteVertexArray(emptyVao);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    arts.clear();
  }

  initGL();
  resize();

  return {
    load, frame, burst, resize, destroy,
    get hero() { return heroPos; },
    get info() { return { backend: 'webgl2', particlesPerArtifact: NSAMP, motes: NMOTES, grid: GRID, dpr, buffer: bw + 'x' + bh, loaded: [...arts.values()].filter((a) => a.ready).map((a) => a.id) }; },
  };
}
