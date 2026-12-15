// Road to Doomsday v5: the full-screen background effects layer.
//
// One fixed <canvas> behind the UI. Two GPU passes per frame, no per-frame allocations:
//   1. stars: one draw of camera-facing quads (a 3D starfield that stretches into hyperspace streaks),
//      additively blended into an offscreen texture;
//   2. one full-screen fragment shader that composites everything else on top of that texture:
//      deep-space sky and nebula, the warp tunnel, portal shockwaves, Doom's takeover (veins, pulse,
//      colour drain), the finale ring and the Incursion, the glitch, vignette and film-grain dither.
// WebGL2 first, WebGL1 second (both run the same GLSL ES 1.00 shaders), Canvas2D only when neither exists.
//
// API (the app drives it every frame):
//   const fx = createFX(canvas, { reducedMotion })
//   fx.frame(dt, { f, speed, color, color2, mix, doom, active })
//   fx.burst('#FF4B3A')   fx.glitch(ms)   fx.resize()   fx.destroy()

const STAR_COUNT = 3200;   // ~45% distant layer, the rest fly (about a third of those are on screen)
const NOISE_SIZE = 256;    // tileable gradient-noise texture, 4 channels at 4 frequencies
const BURST_LIFE = 0.9;    // seconds
const MAX_DPR = 1.5;

/* ------------------------------------------------------------------------------------------------ */
/* Shaders (GLSL ES 1.00: valid in both WebGL1 and WebGL2 contexts)                                  */
/* ------------------------------------------------------------------------------------------------ */

const STAR_VS = `
precision highp float;
attribute vec4 a_seed;   // world x, world y, depth phase, size/brightness seed
attribute vec4 a_meta;   // along (0 tail | 1 head), side (-1 | 1), colour seed, layer seed
uniform vec2  u_res;
uniform float u_px;      // device pixels per CSS pixel
uniform float u_travel;  // distance flown (depth units, wrapped)
uniform float u_vel;     // depth units per second, signed
uniform float u_streak;  // seconds of motion trail (0 = no streaks)
uniform float u_time;
uniform float u_warp;    // 0..1 hyperspace amount
uniform float u_twinkle;
uniform float u_bright;
uniform vec2  u_cam;     // lateral camera offset (parallax)
varying vec2  v_q;       // quad-local position in px: x along the streak (0 = tail), y across
varying vec3  v_shape;   // streak length px, core half-width px, halo amount
varying vec3  v_col;
varying float v_bright;
const float F = 0.6;
void main(){
  float asp = u_res.x / u_res.y;
  float r0 = a_seed.w, r1 = a_meta.z, r2 = a_meta.w;
  vec2 head; vec2 tail; float size; float bright;
  if (r2 < 0.45) {
    // distant layer: no depth travel, slow parallax, gives way to the streaks in hyperspace
    head = a_seed.xy * vec2(0.5 * asp + 0.03, 0.53) - u_cam * 0.035;
    tail = head;
    float hero = step(0.975, r0);
    size = 0.55 + 0.5 * r0 * r0 + hero * 1.6;
    bright = (0.16 + 0.6 * r0 * r0 * r0 * r0 + hero * 0.3) * (1.0 - 0.92 * u_warp);
  } else {
    float d = mix(0.035, 1.0, fract(a_seed.z - u_travel));
    vec2 xy = a_seed.xy * vec2(0.5 * asp + 0.06, 0.56) / F - u_cam;
    head = xy * (F / d);
    float dt = clamp(d + u_vel * u_streak, 0.035, 1.0);
    tail = xy * (F / dt);
    vec2 sv = head - tail;
    float sl = length(sv);
    if (sl > 1.1) tail = head - sv * (1.1 / sl);
    size = (0.6 + 1.4 * pow(r0, 7.0)) * clamp(0.3 / d, 0.62, 2.2);
    bright = (0.2 + 0.8 * r0 * r0) * clamp(0.22 / d, 0.28, 1.5);
    bright *= smoothstep(1.0, 0.8, d) * smoothstep(0.035, 0.07, d);
    bright *= 1.0 + 0.8 * u_warp;
  }
  float tw = step(0.55, fract(r1 * 13.7));
  bright *= 1.0 - u_twinkle * tw * 0.45 * (0.5 + 0.5 * sin(u_time * (0.7 + 2.3 * r1) + r1 * 91.0));
  vec3 c = mix(vec3(0.64, 0.72, 0.86), vec3(1.0, 0.97, 0.93), fract(r1 * 7.31));
  float em = step(r1, 0.075);
  c = mix(c, vec3(0.30, 1.0, 0.58), em);
  bright *= (1.0 + em * 0.35) * u_bright;

  vec2 hp = head * u_res.y + 0.5 * u_res;
  vec2 tp = tail * u_res.y + 0.5 * u_res;
  float wpx = size * u_px * 0.5;
  float hw = max(wpx, 0.75);
  float e = min(wpx / 0.75, 1.0);
  bright *= e;                          // sub-pixel stars get dimmer, not thinner (no shimmer)
  float glow = smoothstep(1.3, 2.6, size) * 0.5;
  vec2 dv = hp - tp;
  float len = length(dv);
  vec2 dir = len > 0.001 ? dv / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float pad = hw * (2.6 + glow * 9.0) + 0.75;
  vec2 pos = mix(tp - dir * pad, hp + dir * pad, a_meta.x) + nrm * (a_meta.y * pad);
  v_q = vec2(mix(-pad, len + pad, a_meta.x), a_meta.y * pad);
  v_shape = vec3(len, hw, glow);
  v_col = c;
  v_bright = bright;
  if (bright < 0.004) pos = vec2(-1.0e5);  // culled: the quad lands far outside the viewport
  gl_Position = vec4(pos / u_res * 2.0 - 1.0, 0.0, 1.0);
}`;

const STAR_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3  u_c1;
uniform vec3  u_c2;
uniform float u_warp;
varying vec2  v_q;
varying vec3  v_shape;
varying vec3  v_col;
varying float v_bright;
void main(){
  float len = v_shape.x, hw = v_shape.y, glow = v_shape.z;
  float ax = clamp(v_q.x, 0.0, len);
  float dx = v_q.x - ax;
  float d2 = dx * dx + v_q.y * v_q.y;
  float core = exp(-d2 / (hw * hw));
  float halo = glow * exp(-sqrt(d2) / (hw * 2.2)) * 0.6;
  float sw = smoothstep(1.5, 14.0, len);            // 0 = round star, 1 = streak
  float t = len > 0.001 ? ax / len : 1.0;
  float prof = mix(1.0, t * t * (0.3 + 0.7 * t), sw);
  vec3 tint = mix(u_c1, u_c2, t);                   // current universe at the tail, next one at the head
  vec3 c = mix(v_col, tint * 1.25 + 0.12, u_warp * 0.7 * sw);
  c += pow(t, 12.0) * u_warp * sw * 0.7;            // white-hot head
  gl_FragColor = vec4(c * ((core + halo) * prof * v_bright), 1.0);
}`;

const QUAD_VS = `
attribute vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const COMP_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_stars;
uniform sampler2D u_noise;
uniform vec2  u_res;
uniform float u_px;
uniform float u_time;
uniform float u_travel;
uniform vec2  u_cam;
uniform vec3  u_c1;
uniform vec3  u_c2;
uniform vec3  u_tint;    // mix(color, color2, mix), smoothed as one colour
uniform float u_speed;   // smoothed, signed
uniform float u_warp;    // 0..1 (always 0 with reduced motion)
uniform float u_doom;
uniform float u_fin;     // finale amount (doom near 1)
uniform float u_pulse;   // slow emerald pulse 0..1
uniform float u_act;
uniform float u_rm;
uniform vec4  u_b0;      // burst: rgb, age in seconds (negative = idle)
uniform vec4  u_b1;
uniform vec4  u_gl;      // glitch: amount, seed, full (1) or gentle (0), unused
uniform vec2  u_shake;

#define TAU 6.2831853
const vec3 EMER  = vec3(0.239, 1.0, 0.541);
const vec3 STEEL = vec3(0.60, 0.66, 0.74);
const vec3 LUMA  = vec3(0.2126, 0.7152, 0.0722);
const vec2 FIN_C = vec2(0.16, 0.0);   // where the Incursion happens (height units from centre)

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec4 N(vec2 p){ return texture2D(u_noise, p); }
// a shock front: hard leading edge (x > 0, width lw), soft wake behind it (x < 0, length w)
float front(float x, float lw, float w){ float f = max(x, 0.0); float b = min(x, 0.0); return exp(-f * f / (lw * lw)) * exp(b / w); }

// Doom's lightning: level lines of (angle cells + a smooth warp), so veins never cross and keep their width.
// They start at the screen edge (e = 0) and reach inward a random fraction of 'reach'.
float vein(float a, float r, float e, float reach, float K, float seed, float wid){
  if (e > reach) return 0.0;                      // most of the screen: no taps at all
  float an = a / TAU;
  float wv = (N(vec2(an * 2.0 + seed, r * 0.7 + seed)).r - 0.5) * 2.2     // long sweeps (~130 px)
           + (N(vec2(an + seed * 0.37, r * 1.3 - seed)).b - 0.5) * 0.45       // bends (~40 px)
           + (N(vec2(an - seed * 0.21, r * 2.2 + seed * 2.0)).a - 0.5) * 0.14; // fine jag (~12 px)
  float uu = an * K + wv;
  float cell = floor(uu);
  float dist = abs(uu - cell - 0.5) * TAU * r / K;
  float h = h12(vec2(mod(cell, K), seed * 17.0 + 3.0));
  float on = step(0.42, fract(h * 7.13));
  float rv = reach * (0.35 + 0.65 * fract(h * 3.7)) * (0.86 + 0.14 * sin(u_time * 0.45 * (1.0 - u_rm) + h * 40.0));
  float tip = smoothstep(rv, rv * 0.25, e);
  float wd = wid * (0.35 + 1.1 * tip * tip);
  float core = exp(-dist * dist / (wd * wd));
  float glow = exp(-dist / (wid * 5.0)) * 0.16 + exp(-dist / (wid * 22.0)) * 0.05;
  // energy running inward along the vein
  float run = fract(u_time * 0.35 + h * 5.3) * rv * 1.3;
  float surge = 1.0 + 1.6 * exp(-(e - run) * (e - run) / 0.0009) * (1.0 - u_rm);
  return (core + glow) * tip * on * surge;
}

void shock(vec4 b, vec2 p, float r, float a, inout vec3 add, inout float disp, inout float ca){
  if (b.w < 0.0 || b.w > ${BURST_LIFE.toFixed(2)}) return;
  float t = b.w / ${BURST_LIFE.toFixed(2)};
  float k = 1.0 - t;
  if (u_rm > 0.5) { add += b.rgb * (exp(-r * 1.6) * 0.16 + 0.02) * k * k; return; }
  float R = (1.0 - pow(k, 1.8)) * 1.2;
  float lw = 0.003 + 0.006 * t;
  float w = 0.008 + 0.055 * t;
  float x = r - R;
  float o = 0.003 + 0.014 * t;
  float fade = pow(k, 1.2);
  vec4 nz = N(vec2(a / TAU * 6.0, t * 0.4 + b.r * 0.3));
  float var = 0.45 + 1.1 * nz.a;                     // fine energy break-up on the front
  float pr = front(x, lw, w);
  float e0 = exp(-x * x / (lw * lw));
  vec3 split = vec3(exp(-(x - o) * (x - o) / (lw * lw)), e0, exp(-(x + o) * (x + o) / (lw * lw)));
  add += b.rgb * pr * fade * (0.6 + 0.5 * nz.b);     // the body of the wave, in the stop's colour
  add += split * fade * var * 0.45;                  // a chromatic leading edge
  add += b.rgb * front(r - R * 0.7, lw * 1.6, w * 0.6) * fade * fade * 0.18 * (0.6 + 0.5 * nz.b);   // a fainter echo
  add += b.rgb * (exp(-r * 4.5) * 0.7 + 0.045) * pow(k, 9.0);                         // the flash
  add += vec3(1.0) * exp(-r * 16.0) * pow(k, 14.0) * 0.5;                              // white-hot core
  disp += front(x, lw * 3.0, w) * fade * 0.025;
  ca += fade * 0.004;
}

void planet(vec2 d, float R, vec3 atm, float lit, float seed, float rimK, inout vec3 col){
  float l = length(d);
  float aa = 1.5 / u_res.y;
  float body = smoothstep(R + aa, R - aa, l);
  float outside = max(l - R, 0.0);
  col += atm * (exp(-outside / 0.005) * 0.45 + exp(-outside / 0.045) * 0.09) * rimK;
  if (body > 0.0) {
    float inside = max(R - l, 0.0);
    float x = min(l / R, 1.0);
    vec3 n = vec3(d / R, sqrt(1.0 - x * x));
    vec2 su = vec2(atan(n.x, n.z) * 0.3 + seed + u_time * 0.0015, n.y * 0.5 + seed);
    float land = N(su).r * 0.65 + N(su * 2.9).b * 0.35;
    float cont = smoothstep(0.46, 0.6, land);
    vec3 surf = vec3(0.008, 0.009, 0.012) + vec3(0.016, 0.018, 0.021) * cont;
    surf += atm * lit * (0.05 + 0.12 * cont);
    surf += atm * (exp(-inside / 0.0035) * 0.55 + exp(-inside / 0.03) * 0.12 + exp(-inside / 0.14) * 0.035) * rimK;
    col = mix(col, surf, body);
  }
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = fc / u_res;
  float asp = u_res.x / u_res.y;
  float g = u_gl.x;
  float gFull = g * u_gl.z;
  float band = 0.0;
  if (gFull > 0.001) {                                      // scanline tear
    float s = floor(u_gl.y * 61.0);
    float b1 = h12(vec2(floor(uv.y * 14.0), s));
    float b2 = h12(vec2(floor(uv.y * 85.0) + 7.0, s));
    band = max(step(0.8, b1), step(0.92, b2));
    uv.x += (step(0.8, b1) * (b1 - 0.9) * 0.36 + step(0.92, b2) * (b2 - 0.96) * 0.2) * gFull;
  }
  vec2 p = (uv - 0.5) * vec2(asp, 1.0) + u_shake;
  float r = length(p);
  float a = atan(p.y, p.x);
  vec2 dir = p / max(r, 1.0e-4);

  // the text-safe zone: centre-left stays dark
  float tm = 1.0 - smoothstep(0.4, 1.2, length((uv - vec2(0.27, 0.5)) / vec2(0.30, 0.42)));

  float dm = u_doom;
  vec3 doomTint = mix(STEEL * 0.85, EMER * 0.8, 0.4);
  vec3 c1 = mix(u_c1, doomTint, dm * 0.8);
  vec3 c2 = mix(u_c2, doomTint, dm * 0.8);
  vec3 tint = mix(u_tint, doomTint, dm * 0.8);

  // ---- deep space
  vec3 col = mix(vec3(0.006, 0.008, 0.011), vec3(0.013, 0.016, 0.022), smoothstep(-0.8, 0.9, p.x * 0.6 + p.y));
  vec2 q = p * 0.36 + u_cam * 0.1 + vec2(u_time * 0.0024, -u_time * 0.0013);
  vec4 n1 = N(q);
  vec4 n2 = N(q * 2.2 + (n1.rg - 0.5) * 0.18 + vec2(0.37, 0.61));
  vec4 n3 = N(q * 4.7 + (n2.ba - 0.5) * 0.1 + vec2(0.11, 0.83));
  float fb = n1.r * 0.5 + n2.g * 0.3 + n3.b * 0.2;
  float dens = smoothstep(0.40, 0.78, fb);
  float fil = 1.0 - abs(n1.b * 0.7 + n2.g * 0.3 - 0.5) * 2.0;
  fil = pow(fil, 5.0) * dens;
  float shape = smoothstep(-0.55, 0.7, p.x + 0.2 * p.y) * (0.75 + 0.25 * u_act);
  vec3 dust = vec3(0.016, 0.021, 0.030) * smoothstep(0.3, 0.75, fb);
  col += (dust + tint * dens * 0.06 + tint * fil * 0.11 + c2 * dens * dens * n3.a * 0.06) * shape;
  col += tint * exp(-length(p - vec2(0.62, 0.24)) * 2.6) * 0.025 * shape;
  col *= 1.0 - smoothstep(0.55, 0.85, n3.r) * 0.45 * dens;   // dark dust lanes

  // ---- portal shockwaves (computed first: they refract the stars)
  vec3 badd = vec3(0.0); float disp = 0.0; float bca = 0.0;
  shock(u_b0, p, r, a, badd, disp, bca);
  shock(u_b1, p, r, a, badd, disp, bca);

  // ---- stars, bent by the vortex, the shock fronts and the glitch
  vec2 sp = p;
  if (u_warp > 0.001) {
    float sw = u_warp * u_warp * 0.24 * sign(u_speed) * smoothstep(1.1, 0.0, r);
    float cs = cos(sw), sn = sin(sw);
    sp = vec2(cs * sp.x - sn * sp.y, sn * sp.x + cs * sp.y);
    sp *= 1.0 - u_warp * u_warp * 0.05 * smoothstep(1.0, 0.0, r);
  }
  sp += dir * disp;
  vec2 suv = (sp - u_shake) / vec2(asp, 1.0) + 0.5;
  float ca = u_warp * u_warp * 0.004 + bca;
  vec3 st;
  if (ca + gFull > 0.0002) {
    vec2 co = (dir * ca + vec2(gFull * 0.012, 0.0)) / vec2(asp, 1.0);
    st = vec3(texture2D(u_stars, suv + co).r, texture2D(u_stars, suv).g, texture2D(u_stars, suv - co).b);
  } else {
    st = texture2D(u_stars, suv).rgb;
  }
  col += st;

  // ---- the warp tunnel
  if (u_warp > 0.001 && r > 0.04) {
    float z = 0.15 / r;
    float an = a / TAU;
    float spin = sign(u_speed) * z * 0.035;
    vec4 t1 = N(vec2(an * 3.0 + spin, z * 0.05 + u_travel * 0.25));
    vec4 t2 = N(vec2(an * 7.0 - spin * 1.5, z * 0.11 + u_travel * 0.5));
    float wall = max(t1.b * 0.6 + t2.a * 0.4 - 0.42, 0.0) * 3.0;
    wall = wall * wall * (0.6 + 0.8 * t1.r);
    float rad = smoothstep(0.06, 0.55, r) * (1.0 - 0.6 * tm);
    vec3 wc = mix(c1, c2, smoothstep(0.3, 0.7, t2.r));
    col += wc * wall * rad * u_warp * u_warp * 0.30;
  }
  col += mix(c1, c2, 0.5) * exp(-r * 6.0) * u_warp * 0.06;     // glow at the vanishing point

  col += badd;

  // ---- Doom drains the colour toward steel and emerald
  float L = dot(col, LUMA);
  col = mix(col, L * mix(vec3(0.82, 0.92, 1.0), vec3(0.5, 1.2, 0.8), 0.45), dm * 0.55);

  // vignette, before the Doom overlays so the veins keep their edge light
  col *= 0.5 + 0.5 * smoothstep(1.25, 0.2, length(p * vec2(0.72, 1.0)));

  // ---- the finale: the Incursion and Doom's ring
  if (u_fin > 0.002) {
    float fin = u_fin;
    vec2 fp = p - FIN_C;
    float fr = length(fp);
    float gap = (1.0 - fin) * 1.2 * (1.0 - u_rm);
    float PR = 1.05;
    vec3 before = col;
    float rimL = 0.3 + 0.7 * exp(-abs(fp.x) * 2.6);
    float lit = exp(-fr * 4.5);                      // the flash lighting the surfaces near the contact
    planet(fp - vec2(0.0, -PR - gap * 0.5), PR, STEEL * 0.9 + vec3(0.0, 0.05, 0.1), lit, 0.13, rimL, col);
    planet(fp - vec2(0.0,  PR + gap * 0.5), PR, EMER * 0.85, lit, 0.71, rimL, col);
    col = mix(before, col, smoothstep(0.0, 0.35, fin) * (1.0 - 0.35 * tm));
    // where the worlds touch
    float cf = fin * fin;
    float anam = exp(-abs(fp.y) * 220.0) * exp(-abs(fp.x) * 2.0);
    col += (EMER * (anam * 0.55 + exp(-fr * 5.0) * 0.16) + vec3(0.8, 1.0, 0.9) * exp(-fr * 30.0) * 0.9) * cf * (0.85 + 0.15 * u_pulse) * (1.0 - 0.5 * tm);
    // the ring
    float RR = 0.34;
    float dr = fr - RR;
    if (abs(dr) < 0.22) {
      float fa = atan(fp.y, fp.x) / TAU;
      float ring = exp(-dr * dr / 0.0000045) * 0.85 + exp(-abs(dr) / 0.03) * 0.16;
      float rmod = 0.7 + 0.6 * N(vec2(fa * 4.0 + u_time * 0.008, u_time * 0.02)).b;
      float dr3 = fr - RR * 0.93;
      float inner = exp(-dr3 * dr3 / 0.0000012) * 0.18;
      col += (EMER * (ring * rmod + inner) + vec3(0.85, 1.0, 0.9) * exp(-dr * dr / 0.0000008) * 0.35) * smoothstep(0.15, 0.85, fin) * (1.0 - 0.45 * tm);
    }
  }

  // ---- the takeover: veins over everything, a slow emerald pulse at the edges
  if (dm > 0.004) {
    float ex = min(uv.x, 1.0 - uv.x) * asp;
    float ey = min(uv.y, 1.0 - uv.y);
    float e = -log(exp(-ex * 14.0) + exp(-ey * 14.0)) / 14.0;   // rounded distance to the edge
    float pulse = u_pulse;
    float en = -log(exp(-min(uv.x, 1.0 - uv.x) * 30.0) + exp(-min(uv.y, 1.0 - uv.y) * 30.0)) / 30.0;
    float reach = (0.02 + 0.27 * dm) * (0.94 + 0.06 * pulse);
    float wid = 1.1 * u_px / u_res.y;
    float vv = vein(a, r, en, reach, 32.0, 0.0, wid) + vein(a, r, en, reach * 0.5, 79.0, 0.43, wid * 0.6) * 0.55;
    float flick = mix(0.82 + 0.18 * sin(u_time * 19.0) * sin(u_time * 7.3 + 1.7), 1.0, u_rm);
    float vk = smoothstep(0.0, 0.25, dm) * (0.6 + 0.4 * pulse) * flick * (1.0 - 0.8 * tm);
    col += mix(EMER, vec3(0.8, 1.0, 0.88), 0.35) * vv * vk * 1.2;
    col += EMER * smoothstep(0.5, 0.0, e) * dm * (0.012 + 0.045 * pulse) * (1.0 - 0.6 * tm);
  }

  // ---- glitch: scanlines, emerald noise, a hot tear line
  if (g > 0.001) {
    if (u_gl.z > 0.5) {
      float sl = 0.5 + 0.5 * sin(fc.y * 1.5707963 / u_px);
      col *= 1.0 - g * 0.3 * sl;
      float row = floor(fc.y / (2.0 * u_px));
      float hn = h12(vec2(floor((fc.x / u_px + h12(vec2(row, 5.0)) * 300.0) / 56.0), row) + floor(u_gl.y * 97.0));
      col += EMER * band * (step(0.86, hn) * 0.34 + 0.035) * g;
      col += vec3(0.08, 0.0, 0.06) * band * g * step(0.5, fract(uv.x * 3.0 + u_gl.y * 9.0));
      col += mix(EMER, vec3(1.0), 0.3) * exp(-abs(uv.y - fract(u_gl.y * 3.7)) * 320.0) * g * 0.55;
    }
    col += EMER * g * 0.045;
  }

  // keep the reading zone dark, dim behind the intro
  col *= mix(1.0, 0.5, tm);
  col *= mix(0.78, 1.0, u_act);
  col = 1.0 - exp(-col * 1.1);

  // film grain + triangular dither (no banding in the dark gradients)
  float gt = u_rm > 0.5 ? 0.0 : floor(fract(u_time * 0.37) * 1024.0);
  float d1 = h12(fc + gt * 1.618);
  float d2 = h12(fc.yx + gt * 2.414 + 31.7);
  col += (d1 + d2 - 1.0) * (1.4 / 255.0);
  col += (d1 - 0.5) * 0.03 * sqrt(dot(col, LUMA) + 0.0005);
  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------------------------------------------------------------------ */
/* Helpers                                                                                          */
/* ------------------------------------------------------------------------------------------------ */

function rng(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Four channels of tileable 2D gradient noise at 8, 8, 16 and 32 cells per tile.
function makeNoise(size) {
  const data = new Uint8Array(size * size * 4);
  const freqs = [8, 8, 16, 32];
  const rnd = rng(1337);
  for (let c = 0; c < 4; c++) {
    const P = freqs[c], cell = size / P;
    const gx = new Float32Array(P * P), gy = new Float32Array(P * P);
    for (let i = 0; i < P * P; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    for (let y = 0; y < size; y++) {
      const fy = y / cell, iy = Math.floor(fy), ty = fy - iy;
      const y0 = iy % P, y1 = (iy + 1) % P;
      const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      for (let x = 0; x < size; x++) {
        const fx = x / cell, ix = Math.floor(fx), tx = fx - ix;
        const x0 = ix % P, x1 = (ix + 1) % P;
        const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
        const i00 = y0 * P + x0, i10 = y0 * P + x1, i01 = y1 * P + x0, i11 = y1 * P + x1;
        const n00 = gx[i00] * tx + gy[i00] * ty;
        const n10 = gx[i10] * (tx - 1) + gy[i10] * ty;
        const n01 = gx[i01] * tx + gy[i01] * (ty - 1);
        const n11 = gx[i11] * (tx - 1) + gy[i11] * (ty - 1);
        const nx0 = n00 + (n10 - n00) * sx, nx1 = n01 + (n11 - n01) * sx;
        const v = nx0 + (nx1 - nx0) * sy;
        data[(y * size + x) * 4 + c] = Math.max(0, Math.min(255, Math.round(128 + v * 190)));
      }
    }
  }
  return data;
}

// Per star: 4 vertices x (seed vec4 + meta vec4). Positions are computed on the GPU from these.
function makeStars(n) {
  const v = new Float32Array(n * 4 * 8);
  const idx = new Uint16Array(n * 6);
  const rnd = rng(20260501);
  const corners = [0, -1, 1, -1, 1, 1, 0, 1];
  for (let i = 0; i < n; i++) {
    const x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = rnd(), r0 = rnd(), r1 = rnd(), r2 = rnd();
    for (let k = 0; k < 4; k++) {
      const o = (i * 4 + k) * 8;
      v[o] = x; v[o + 1] = y; v[o + 2] = z; v[o + 3] = r0;
      v[o + 4] = corners[k * 2]; v[o + 5] = corners[k * 2 + 1]; v[o + 6] = r1; v[o + 7] = r2;
    }
    const b = i * 4, j = i * 6;
    idx[j] = b; idx[j + 1] = b + 1; idx[j + 2] = b + 2; idx[j + 3] = b; idx[j + 4] = b + 2; idx[j + 5] = b + 3;
  }
  return { v, idx };
}

function parseColor(c, out) {
  if (Array.isArray(c) || (c && typeof c.length === 'number' && typeof c !== 'string')) {
    out[0] = +c[0] || 0; out[1] = +c[1] || 0; out[2] = +c[2] || 0;
    if (out[0] > 1 || out[1] > 1 || out[2] > 1) { out[0] /= 255; out[1] /= 255; out[2] /= 255; }
    return out;
  }
  let h = String(c == null ? '' : c).trim().replace(/^#/, '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  if (h.length < 6 || !Number.isFinite(n)) { out[0] = 0.24; out[1] = 1; out[2] = 0.54; return out; }
  out[0] = ((n >> 16) & 255) / 255; out[1] = ((n >> 8) & 255) / 255; out[2] = (n & 255) / 255;
  return out;
}

const EMPTY = Object.freeze({});
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const num = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : d);

/* ------------------------------------------------------------------------------------------------ */
/* createFX                                                                                         */
/* ------------------------------------------------------------------------------------------------ */

export function createFX(canvas, { reducedMotion = false } = {}) {
  const RM = !!reducedMotion;
  const attrs = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
    preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  let gl = null;
  try { gl = canvas.getContext('webgl2', attrs); } catch (e) { gl = null; }
  const isGL2 = !!gl;
  if (!gl) {
    try { gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs); } catch (e) { gl = null; }
  }
  if (!gl) return createFX2D(canvas, RM);

  /* ---- state (all preallocated) ---- */
  let W = 1, H = 1, pxRatio = 1, quality = 1;
  let time = 0, travel = 0, nebT = 0;
  let spd = 0, doomS = 0, actS = 1, fS = 0, pulseT = 0;
  let camX = 0, camY = 0;
  const c1 = new Float32Array([0.55, 0.62, 0.72]);
  const c2 = new Float32Array([0.55, 0.62, 0.72]);
  const tint = new Float32Array([0.55, 0.62, 0.72]);
  const tmpC = new Float32Array(3), tmpD = new Float32Array(3);
  const bursts = new Float32Array(8);          // 2 slots: r, g, b, start time
  bursts[3] = bursts[7] = -1e9;
  let burstSlot = 0;
  let gStart = -1e9, gDur = 0, gSeed = 0, gAmt = 0, gStep = -1;
  let shakeX = 0, shakeY = 0;
  let seed = 0x2545F491;
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  let lastNow = 0, sampled = 0, slow = 0;
  let destroyed = false, lost = false;

  /* ---- GL resources ---- */
  let starProg, compProg, starU, compU, starBuf, idxBuf, triBuf, noiseTex, starTex, fbo;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('fx shader: ' + log);
    }
    return s;
  }
  function link(vs, fs, binds) {
    const p = gl.createProgram();
    const v = compile(gl.VERTEX_SHADER, vs), f = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v); gl.attachShader(p, f);
    for (let i = 0; i < binds.length; i++) gl.bindAttribLocation(p, i, binds[i]);
    gl.linkProgram(p);
    gl.deleteShader(v); gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('fx link: ' + gl.getProgramInfoLog(p));
    return p;
  }
  function uniforms(p, names) {
    const o = {};
    for (const n of names) o[n] = gl.getUniformLocation(p, n);
    return o;
  }

  function init() {
    starProg = link(STAR_VS, STAR_FS, ['a_seed', 'a_meta']);
    compProg = link(QUAD_VS, COMP_FS, ['a_pos']);
    starU = uniforms(starProg, ['u_res', 'u_px', 'u_travel', 'u_vel', 'u_streak', 'u_time', 'u_warp', 'u_twinkle',
      'u_bright', 'u_cam', 'u_c1', 'u_c2']);
    compU = uniforms(compProg, ['u_stars', 'u_noise', 'u_res', 'u_px', 'u_time', 'u_travel', 'u_cam', 'u_c1', 'u_c2',
      'u_tint', 'u_speed', 'u_warp', 'u_doom', 'u_fin', 'u_pulse', 'u_act', 'u_rm', 'u_b0', 'u_b1', 'u_gl', 'u_shake']);

    const s = makeStars(STAR_COUNT);
    starBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, s.v, gl.STATIC_DRAW);
    idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, s.idx, gl.STATIC_DRAW);
    triBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, triBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    noiseTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NOISE_SIZE, NOISE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise(NOISE_SIZE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    starTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, starTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, starTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
  }

  function resize() {
    if (destroyed) return;
    const cw = canvas.clientWidth || window.innerWidth || 1;
    const ch = canvas.clientHeight || window.innerHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR) * quality;
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    pxRatio = w / cw;
    if (w === W && h === H && canvas.width === w && canvas.height === h) return;
    W = w; H = h;
    canvas.width = w; canvas.height = h;
    if (!lost && starTex) {
      gl.bindTexture(gl.TEXTURE_2D, starTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  function onLost(e) { e.preventDefault(); lost = true; }
  function onRestored() {
    lost = false;
    try { init(); } catch (err) { console.error(err); lost = true; }
  }
  canvas.addEventListener('webglcontextlost', onLost, false);
  canvas.addEventListener('webglcontextrestored', onRestored, false);

  try { init(); } catch (err) {
    console.error(err);
    return { frame() {}, burst() {}, glitch() {}, resize() {}, destroy() {}, info: { backend: 'none' } };
  }
  resize();

  // Safety net for weak GPUs: if most frames over ~2.5 s arrive late (>24 ms), render 15% fewer pixels per axis
  // (at most twice, down to 0.7x). Never steps back up, so it cannot oscillate.
  function watchPerformance() {
    const now = performance.now();
    if (lastNow && !document.hidden) {
      const iv = now - lastNow;
      if (iv < 200) { sampled++; if (iv > 24) slow++; }
      if (sampled >= 150) {
        if (slow > 110 && quality > 0.71) { quality = Math.max(0.7, quality - 0.15); resize(); }
        sampled = slow = 0;
      }
    }
    lastNow = now;
  }

  function frame(dt, s) {
    if (destroyed || lost) return;
    dt = num(dt, 1 / 60);
    if (dt < 0) dt = 0; else if (dt > 0.1) dt = 0.1;
    time += dt;
    watchPerformance();

    const st = s || EMPTY;
    const tSpeed = Math.max(-1.5, Math.min(1.5, num(st.speed, 0)));
    const tDoom = clamp01(num(st.doom, 0));
    const tAct = st.active === false ? 0 : 1;
    const kS = 1 - Math.exp(-dt * 7), kD = 1 - Math.exp(-dt * 2.2), kC = 1 - Math.exp(-dt * 4), kA = 1 - Math.exp(-dt * 1.6);
    spd += (tSpeed - spd) * kS;
    doomS += (tDoom - doomS) * kD;
    actS += (tAct - actS) * kA;
    fS += (num(st.f, fS) - fS) * kC;
    // smooth the blended tint itself, so swapping (color, color2, mix) on arrival never wobbles the hue
    if (st.color) {
      parseColor(st.color, tmpC);
      if (st.color2) parseColor(st.color2, tmpD); else { tmpD[0] = tmpC[0]; tmpD[1] = tmpC[1]; tmpD[2] = tmpC[2]; }
      const m = clamp01(num(st.mix, 0));
      for (let i = 0; i < 3; i++) {
        c1[i] += (tmpC[i] - c1[i]) * kC;
        c2[i] += (tmpD[i] - c2[i]) * kC;
        tint[i] += (tmpC[i] + (tmpD[i] - tmpC[i]) * m - tint[i]) * kC;
      }
    }

    const aSpd = Math.abs(spd);
    const warp = RM ? 0 : Math.min(1, aSpd * 1.15);
    const vel = RM ? 0.004 : (0.011 * (0.55 + 0.45 * actS) + spd * 1.5);
    travel += vel * dt;
    if (travel > 20 || travel < -20) travel -= 20 * Math.sign(travel);
    nebT += dt;
    pulseT += dt * (RM ? 0.45 : 1.25);
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(pulseT), 2);
    const fin = clamp01((doomS - 0.92) / 0.08);           // the Incursion: only on the last leg (app doom ~0.91 at stop 17)
    const finE = fin * fin * (3 - 2 * fin);

    // parallax: the camera drifts slightly across the journey (and very slowly on its own)
    const driftT = RM ? 0 : time;
    camX = (fS / 18 - 0.5) * 0.28 + Math.sin(driftT * 0.05) * 0.02;
    camY = Math.cos(fS * 0.31) * 0.03 + Math.cos(driftT * 0.037) * 0.015;

    // glitch envelope (stepped, so it reads as a digital fault rather than a fade)
    gAmt = 0;
    const gAge = time - gStart;
    if (gAge >= 0 && gAge < gDur) {
      const k = 1 - gAge / gDur;
      const step = Math.floor(gAge * 24);
      if (step !== gStep) { gStep = step; gSeed = rand(); }
      gAmt = RM ? k * k * 0.8 : k * (0.55 + 0.45 * ((gSeed * 7.31) % 1));
    }

    // camera shake: shock fronts, glitches, a whisper of rumble at full warp
    shakeX = shakeY = 0;
    if (!RM) {
      let amp = warp * warp * 0.0012 + gAmt * 0.004;
      for (let b = 0; b < 2; b++) {
        const age = time - bursts[b * 4 + 3];
        if (age >= 0 && age < 0.35) { const k = 1 - age / 0.35; amp += k * k * 0.006; }
      }
      if (amp > 0) { shakeX = (rand() - 0.5) * 2 * amp; shakeY = (rand() - 0.5) * 2 * amp; }
    }

    /* pass 1: stars */
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(starProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.uniform2f(starU.u_res, W, H);
    gl.uniform1f(starU.u_px, pxRatio);
    gl.uniform1f(starU.u_travel, travel);
    gl.uniform1f(starU.u_vel, vel);
    gl.uniform1f(starU.u_streak, RM ? 0 : 0.1);
    gl.uniform1f(starU.u_time, time);
    gl.uniform1f(starU.u_warp, warp);
    gl.uniform1f(starU.u_twinkle, RM ? 0 : 1 - warp);
    gl.uniform1f(starU.u_bright, 0.8 + 0.2 * actS);
    gl.uniform2f(starU.u_cam, camX, camY);
    gl.uniform3f(starU.u_c1, c1[0], c1[1], c1[2]);
    gl.uniform3f(starU.u_c2, c2[0], c2[1], c2[2]);
    gl.drawElements(gl.TRIANGLES, STAR_COUNT * 6, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(1);

    /* pass 2: the full-screen composite */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(compProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, triBuf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, starTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(compU.u_stars, 0);
    gl.uniform1i(compU.u_noise, 1);
    gl.uniform2f(compU.u_res, W, H);
    gl.uniform1f(compU.u_px, pxRatio);
    gl.uniform1f(compU.u_time, nebT);
    gl.uniform1f(compU.u_travel, travel);
    gl.uniform2f(compU.u_cam, camX, camY);
    gl.uniform3f(compU.u_c1, c1[0], c1[1], c1[2]);
    gl.uniform3f(compU.u_c2, c2[0], c2[1], c2[2]);
    gl.uniform3f(compU.u_tint, tint[0], tint[1], tint[2]);
    gl.uniform1f(compU.u_speed, spd);
    gl.uniform1f(compU.u_warp, warp);
    gl.uniform1f(compU.u_doom, doomS);
    gl.uniform1f(compU.u_fin, finE);
    gl.uniform1f(compU.u_pulse, pulse);
    gl.uniform1f(compU.u_act, actS);
    gl.uniform1f(compU.u_rm, RM ? 1 : 0);
    gl.uniform4f(compU.u_b0, bursts[0], bursts[1], bursts[2], time - bursts[3]);
    gl.uniform4f(compU.u_b1, bursts[4], bursts[5], bursts[6], time - bursts[7]);
    gl.uniform4f(compU.u_gl, gAmt, gSeed, RM ? 0 : 1, 0);
    gl.uniform2f(compU.u_shake, shakeX, shakeY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function burst(hex) {
    if (destroyed) return;
    parseColor(hex, tmpC);
    const o = burstSlot * 4;
    bursts[o] = tmpC[0]; bursts[o + 1] = tmpC[1]; bursts[o + 2] = tmpC[2]; bursts[o + 3] = time;
    burstSlot ^= 1;
  }

  function glitch(ms) {
    if (destroyed) return;
    gStart = time;
    gDur = Math.max(0.05, Math.min(3, num(ms, 450) / 1000));
    gStep = -1;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    canvas.removeEventListener('webglcontextlost', onLost, false);
    canvas.removeEventListener('webglcontextrestored', onRestored, false);
    if (!gl.isContextLost()) {
      gl.deleteProgram(starProg); gl.deleteProgram(compProg);
      gl.deleteBuffer(starBuf); gl.deleteBuffer(idxBuf); gl.deleteBuffer(triBuf);
      gl.deleteTexture(noiseTex); gl.deleteTexture(starTex); gl.deleteFramebuffer(fbo);
    }
  }

  return {
    frame, burst, glitch, resize, destroy,
    get info() { return { backend: isGL2 ? 'webgl2' : 'webgl1', width: W, height: H, quality }; },
  };
}

/* ------------------------------------------------------------------------------------------------ */
/* Canvas2D fallback: a calm version of the same sky (no WebGL available)                           */
/* ------------------------------------------------------------------------------------------------ */

function createFX2D(canvas, RM) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return { frame() {}, burst() {}, glitch() {}, resize() {}, destroy() {}, info: { backend: 'none' } };
  const STARS = 420;
  const rnd = rng(7);
  const sx = new Float32Array(STARS), sy = new Float32Array(STARS), sz = new Float32Array(STARS), sb = new Float32Array(STARS);
  const se = new Uint8Array(STARS);
  for (let i = 0; i < STARS; i++) { sx[i] = rnd() * 2 - 1; sy[i] = rnd() * 2 - 1; sz[i] = rnd(); sb[i] = rnd(); se[i] = rnd() < 0.07 ? 1 : 0; }
  const tint = new Float32Array([0.55, 0.62, 0.72]), tmp = new Float32Array(3), tmpD = new Float32Array(3), bc = new Float32Array(3);
  let W = 1, H = 1, dpr = 1, time = 0, travel = 0, spd = 0, doomS = 0, bT = -1e9, gT = -1e9, gD = 0, destroyed = false;
  let haze = null, hazeKey = -1, shade = null, doomGlow = null, burstStyle = '';

  function resize() {
    if (destroyed) return;
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const cw = canvas.clientWidth || window.innerWidth || 1, ch = canvas.clientHeight || window.innerHeight || 1;
    W = canvas.width = Math.max(1, Math.round(cw * dpr));
    H = canvas.height = Math.max(1, Math.round(ch * dpr));
    hazeKey = -1;
    // the reading zone (centre-left) stays dark
    shade = ctx.createLinearGradient(0, 0, W * 0.62, 0);
    shade.addColorStop(0, 'rgba(0,0,0,0.5)');
    shade.addColorStop(1, 'rgba(0,0,0,0)');
    // Doom's emerald creeping in from the edges (drawn with globalAlpha = doom)
    doomGlow = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.55);
    doomGlow.addColorStop(0, 'rgba(61,255,138,0)');
    doomGlow.addColorStop(1, 'rgba(61,255,138,0.3)');
  }
  const rgb = (r, g, b, a) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;

  function frame(dt, s) {
    if (destroyed) return;
    dt = Math.max(0, Math.min(0.1, num(dt, 1 / 60)));
    time += dt;
    const st = s || EMPTY;
    const k = 1 - Math.exp(-dt * 4);
    spd += (num(st.speed, 0) - spd) * (1 - Math.exp(-dt * 7));
    doomS += (clamp01(num(st.doom, 0)) - doomS) * (1 - Math.exp(-dt * 2.2));
    if (st.color) {
      parseColor(st.color, tmp);
      if (st.color2) parseColor(st.color2, tmpD); else { tmpD[0] = tmp[0]; tmpD[1] = tmp[1]; tmpD[2] = tmp[2]; }
      const m = clamp01(num(st.mix, 0));
      for (let i = 0; i < 3; i++) tint[i] += (tmp[i] + (tmpD[i] - tmp[i]) * m - tint[i]) * k;
    }
    travel += (RM ? 0.004 : 0.011 + spd * 1.5) * dt;
    // the haze gradient is rebuilt only when its colour moves noticeably
    const key = ((tint[0] * 24) | 0) * 1e6 + ((tint[1] * 24) | 0) * 1e4 + ((tint[2] * 24) | 0) * 100 + ((doomS * 24) | 0);
    if (key !== hazeKey) {
      hazeKey = key;
      const d = doomS * 0.8;
      haze = ctx.createRadialGradient(W * 0.78, H * 0.35, 0, W * 0.78, H * 0.35, Math.max(W, H) * 0.75);
      haze.addColorStop(0, rgb(tint[0] * (1 - d) + 0.42 * d, tint[1] * (1 - d) + 0.62 * d, tint[2] * (1 - d) + 0.55 * d, 0.1));
      haze.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, H);
    const warp = RM ? 0 : Math.min(1, Math.abs(spd) * 1.15);
    const cx = W / 2, cy = H / 2, sc = H * 0.6;
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? '#50ff96' : '#dce4f0';
      for (let i = 0; i < STARS; i++) {
        if (se[i] !== pass) continue;
        const d = 0.035 + 0.965 * ((((sz[i] - travel) % 1) + 1) % 1);
        const x = sx[i] * (W / H * 0.5 + 0.06) / 0.6, y = sy[i] * 0.56 / 0.6;
        const px = cx + x * sc / d, py = cy + y * sc / d;
        if (px < -50 || px > W + 50 || py < -50 || py > H + 50) continue;
        ctx.globalAlpha = Math.min(1, (0.2 + 0.8 * sb[i] * sb[i]) * Math.min(1.5, 0.22 / d)) * Math.min(1, (1 - d) * 5);
        ctx.lineWidth = Math.max(1, dpr * (0.6 + sb[i]) * Math.min(2, 0.3 / d));
        const dt2 = Math.max(0.035, Math.min(1, d + spd * 0.15 * warp));
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(cx + x * sc / dt2 + 0.01, cy + y * sc / dt2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    const bAge = (time - bT) / BURST_LIFE;
    if (bAge >= 0 && bAge < 1) {
      const kk = 1 - bAge;
      if (RM) { ctx.globalAlpha = 0.12 * kk * kk; ctx.fillStyle = burstStyle; ctx.fillRect(0, 0, W, H); }
      else {
        ctx.globalAlpha = 0.7 * kk;
        ctx.strokeStyle = burstStyle;
        ctx.lineWidth = (2 + 24 * bAge) * dpr;
        ctx.beginPath(); ctx.arc(cx, cy, (1 - Math.pow(kk, 1.8)) * H * 1.2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (doomS > 0.01) {
      ctx.globalAlpha = doomS * (0.75 + 0.25 * Math.sin(time * (RM ? 0.45 : 1.25)));
      ctx.fillStyle = doomGlow;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    const gA = (time - gT) / gD;
    if (gA >= 0 && gA < 1) { ctx.globalAlpha = 0.08 * (1 - gA); ctx.fillStyle = '#3dff8a'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
  }

  resize();
  return {
    frame,
    burst(hex) { parseColor(hex, bc); burstStyle = rgb(bc[0], bc[1], bc[2], 1); bT = time; },
    glitch(ms) { gT = time; gD = Math.max(0.05, num(ms, 450) / 1000); },
    resize,
    destroy() { destroyed = true; },
    get info() { return { backend: 'canvas2d', width: W, height: H, quality: 1 }; },
  };
}
