// Road to Doomsday v5 · power: The Watcher (What If...?, "The Watcher's eye").
//
// Behind the artifact a vast cosmic eye opens and watches the visitor. Its iris is multiverse light (gold and violet
// fibres swirling like a galaxy), its pupil a hole into deep space. It follows the hand or pointer with real eye
// mechanics: smooth pursuit, catch-up saccades with a little overshoot, microsaccades, lids that ride the gaze, a
// pupil that breathes and widens when it notices you. A fast move (throw / swipe / click) makes it blink.
// "Look" (button, pointer hold, push, or an open palm held still) dilates the pupil and you fall into it: a starry
// void with fragments of other realities (the site's own artifact renders, colour-graded) drifting past. Then the
// eye closes on you and you're back.
//
// One WebGL2 canvas on the 'under' layer (the viewer's blur is cleared with host.unveil so the eye stays sharp):
//   pass 1  full-screen shader: dimmed starfield, the eye, the void (inside the pupil / after the fall)
//   pass 2  reality fragments (textured shards, perspective-projected, clipped to the pupil)
//   pass 3  the closing lids seen from inside + fade to black

const ARTS = ['im', 'av', 'cw', 'iw', 'eg', 'lk1', 'nwh', 'mom', 'tb', 'ff', 'doom'];
const TINTS = [ // [shadow, highlight] colour grades, one per reality
  [[.10, .035, .24], [1.0, .78, .45]],   // violet / gold
  [[.012, .085, .12], [.62, .95, 1.0]],  // abyssal teal / pale cyan
  [[.17, .02, .05], [1.0, .62, .32]],    // crimson / amber
  [[.05, .05, .21], [.82, .72, 1.0]],    // indigo / lavender
  [[.02, .1, .06], [.88, 1.0, .64]],     // deep green / pale gold
  [[.14, .05, .02], [1.0, .86, .62]],    // umber / champagne
];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
const rnd = (a, b) => a + Math.random() * (b - a);
const ioc = (k) => (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2); // ease in-out cubic

/* ------------------------------------------------------------------ shaders ------------------------------------------------------------------ */
const VS_FULL = `#version 300 es
in vec2 aP; void main(){ gl_Position = vec4(aP, 0., 1.); }`;

const COMMON = `
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .103, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
const mat2 M2 = mat2(1.6, 1.2, -1.2, 1.6);
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++){ s += a * noise(p); p = M2 * p + 3.7; a *= .5; } return s / .875; }
float fbm4(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a * noise(p); p = M2 * p + 3.7; a *= .5; } return s / .9375; }
`;

const FS_MAIN = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes; uniform float uPx, uT;
uniform vec2 uC; uniform float uR; uniform vec2 uG; uniform vec2 uLid;
uniform float uOpen, uPupil, uDim, uVis, uIn, uZoom, uEnergy, uWarp, uSpeed, uVoidB, uFade;
uniform vec2 uP;
${COMMON}
// one jittered star per cell; p in cells, cs = cell size in canvas px, rad = star radius in canvas px
vec3 starCell(vec2 p, float cs, float dens, float rad){
  vec2 id = floor(p); float h = hash(id);
  if (h > dens) return vec3(0.);
  vec2 f = fract(p) - (hash2(id + 7.7) * .8 + .1);
  float d = length(f) * cs;
  float m = hash(id + 3.3);
  float tw = .7 + .3 * sin(uT * (1. + 3. * m) + h * 60.);
  float b = (.12 + .88 * m * m * m) * tw;
  vec3 c = mix(vec3(.72, .8, 1.), vec3(1., .82, .58), hash(id + 1.9));
  return c * b * (smoothstep(rad, 0., d) + .2 * exp(-d / (rad * 2.4)));
}
// a star that streaks radially (dir) when we travel fast
vec3 starWarp(vec2 p, float cs, float dens, float rad, vec2 dir, float stretch){
  vec2 id = floor(p); float h = hash(id);
  if (h > dens) return vec3(0.);
  vec2 f = fract(p) - (hash2(id + 7.7) * .8 + .1);
  vec2 e = vec2(dot(f, dir) / stretch, dot(f, vec2(-dir.y, dir.x))) * cs;
  float d = length(e);
  float m = hash(id + 3.3);
  float b = (.2 + .8 * m * m) / sqrt(stretch);
  vec3 c = mix(vec3(.7, .78, 1.), vec3(1., .8, .55), hash(id + 1.9));
  return c * b * (smoothstep(rad, 0., d) + .25 * exp(-d / (rad * 2.)));
}
// the deep space seen through the pupil, and that you fall into
vec3 voidCol(vec2 fc){
  float vs = pow(uZoom, .5);
  vec2 v = (fc - uP) / (uRes.y * vs);
  float r = length(v);
  vec3 c = vec3(.004, .003, .013);
  float rot = uT * .015 + uWarp * .012;
  mat2 R = mat2(cos(rot), -sin(rot), sin(rot), cos(rot));
  vec2 w = R * v * 2.1;
  float n1 = fbm4(w + vec2(0., uWarp * .05));
  float n2 = fbm4(w * 1.9 - n1 * 1.7 + 4.2);
  c += vec3(.3, .11, .6) * pow(n1, 3.) * 1.15;
  c += vec3(1., .52, .18) * pow(n2, 5.) * 1.2 * smoothstep(.04, .5, r);
  c += vec3(.1, .2, .5) * pow(noise(w * 3.2 + 9.), 4.) * .4;
  // a galaxy at the centre of everything
  float gs = .055 * (1. + .05 * uWarp);
  vec2 gv = mat2(.8, -.6, .6, .8) * v / gs; gv.y *= 2.1;
  float gr = length(gv), ga = atan(gv.y, gv.x);
  float arms = .5 + .5 * sin(2. * ga - 3.4 * log(gr + .06) + uT * .22);
  c += vec3(1., .84, .6) * exp(-gr * gr * 5.) * 1.1;
  c += vec3(.78, .56, 1.) * exp(-gr * 1.25) * (.25 + .75 * arms * smoothstep(.04, .5, gr)) * .5;
  // stars streaming past
  vec2 rd = r > 1e-4 ? v / r : vec2(1., 0.);
  for (int i = 0; i < 4; i++){
    float fi = float(i);
    float ph = fi * .25 + uWarp * .09;
    float z = fract(ph);
    float d = 1. - z * .94;
    vec2 sp = v * d * 24. + hash2(vec2(fi, floor(ph))) * 97.;
    float cs = uRes.y * vs / (d * 24.);
    float fade = smoothstep(0., .3, z) * (1. - smoothstep(.82, 1., z));
    c += starWarp(sp, cs, .2, uPx * (.8 + 2. * z), rd, 1. + uSpeed * 7. * z) * fade * 1.4;
  }
  c += starCell(v * 90. / vs * vs, uRes.y * vs / 90., .1, uPx * .9) * .5;
  return c;
}
// the iris: radial fibres in gold and violet, swirling like a galaxy; the pupil opens onto the void
vec3 iris(vec2 qf, float r, float aa){
  float ang = atan(qf.y, qf.x);
  float pr = uPupil * (1. + (.007 * sin(ang * 11. + uT * .7) + .005 * sin(ang * 23. - uT * 1.1) + .004 * sin(ang * 37. + uT * .4)) / uZoom);
  float s = clamp((r - pr) / (1. - pr), 0., 1.);
  float sw = ang + (1. - s) * (1. - s) * (1.1 + 1.6 * uEnergy) + uT * (.03 + .32 * uEnergy);
  vec2 cs = vec2(cos(sw), sin(sw));
  float n1 = fbm3(cs * 2.1 + vec2(s * 2.6, uT * .04));
  float n2 = noise(cs * 4.6 + vec2(s * 3.8 + 9., uT * .03));
  float n3 = fbm3(cs * 3.1 + vec2(s * 1.6, uT * .025) + 21.);
  float clump = .25 + 1.15 * smoothstep(.25, .8, n3);                     // fibres gather in bundles
  float fib1 = pow(.5 + .5 * sin(sw * 88. + n1 * 19. + s * 3.), 5.) * smoothstep(.2, .6, noise(cs * 7. + s * 2.5));
  float fib2 = pow(.5 + .5 * sin(sw * 147. + n2 * 12. + s * 7.), 9.);
  float fib3 = pow(.5 + .5 * sin(sw * 233. + n3 * 9. - s * 5.), 14.);
  float fib = (fib1 * .8 + fib2 * .55 + fib3 * .4) * clump;
  float arms = .55 + .45 * sin(2. * sw + log(s + .08) * 3.6 - uT * .05);  // galaxy arms through the stroma
  float coll = .3 + .1 * (n1 - .5) + .03 * sin(ang * 9.);
  float ring = exp(-pow((s - coll) / .07, 2.));
  float inner = 1. - smoothstep(coll - .04, coll + .1, s);
  float crypt = smoothstep(.5, .74, fbm3(cs * 3.3 + vec2(s * 5.5, 2.))) * smoothstep(.34, .52, s) * (1. - smoothstep(.82, .95, s));
  vec3 gold = vec3(1., .7, .3), amber = vec3(.95, .36, .08), vio = vec3(.4, .18, .95), mag = vec3(.72, .2, .7), ind = vec3(.05, .04, .22), teal = vec3(.2, .5, .9);
  vec3 b = mix(vio, ind, smoothstep(.45, 1., s));
  b = mix(b, mag, smoothstep(.5, .85, n2) * .5);
  b = mix(b, teal, smoothstep(.62, .9, n3) * .25 * smoothstep(.5, .9, s));
  b = mix(b, mix(amber * .7, gold, smoothstep(.15, .9, n1)), inner);
  vec3 c = b * (.1 + 1.25 * fib) * mix(.55, 1.15, arms) + b * .12 * clump;
  c += gold * ring * (.12 + 1.1 * fib1 + .5 * fib2) * clump;
  c += vec3(.55, .3, 1.) * pow(n3, 3.) * .25 * (1. - inner);              // nebular haze
  c *= 1. - crypt * .65;
  vec2 sq = cs * (pr + s * (1. - pr)) * 26.;
  c += starCell(sq, uR / 26., .22, 1.2 * uPx) * (1. - inner * .5) * 1.5;   // sparks of other worlds
  c *= mix(1., .05, smoothstep(.8, .985, s));                              // limbal ring
  c *= 1. + uEnergy * .7;
  float pm = 1. - smoothstep(pr - aa * 1.5, pr + aa * 1.5, r);
  if (pm > 0.){
    vec3 pc = voidCol(gl_FragCoord.xy) * uVoidB;
    pc += vec3(.45, .25, .9) * exp(-max(pr - r, 0.) / .05) * .3;
    c = mix(c, pc, pm);
  }
  c += vec3(1., .78, .5) * exp(-pow((r - pr) / .018, 2.)) * .45;          // the pupil's edge burns
  return c;
}
vec3 eyeball(vec2 p, float aa, float dU, float dL, float fl){
  const float Rb = 2.7;
  vec2 g = uG;
  float zb = sqrt(max(0., Rb * Rb - dot(p, p)));
  float sh = zb / Rb;
  vec2 sp = p - g * .85;                                   // the sclera's texture turns with the ball
  float mn = fbm3(sp * 1.5 + 11.);
  vec3 c = mix(vec3(.06, .05, .12), vec3(.27, .24, .38), mn);
  c += vec3(.22, .1, .38) * pow(fbm3(sp * 2.6 - 4.), 4.) * .9;                // nebular wisps under the surface
  float vn = fbm3(sp * 3.4 + 5.);
  float veins = pow(1. - abs(vn * 2. - 1.), 12.) * smoothstep(.8, 2.2, length(p));
  c = mix(c, vec3(.36, .04, .2), veins * .7);
  c *= .18 + .82 * pow(sh, 2.2);
  c += starCell(sp * 14., uR / 14., .06, 1.1 * uPx) * .35;                     // the sky reflected in it
  vec2 q = p - g;
  float gl = length(g);
  float ct = sqrt(max(.25, 1. - gl * gl / (Rb * Rb)));
  vec2 gd = gl > 1e-4 ? g / gl : vec2(1., 0.);
  vec2 qf = q + gd * dot(q, gd) * (1. / ct - 1.);           // the iris foreshortens as the eye turns
  float r = length(qf);
  c += vec3(.55, .32, .9) * exp(-max(r - 1., 0.) * 3.5) * .1 * (1. + uEnergy);
  if (r < 1.08){
    vec3 ic = iris(qf, r, aa);
    float im = 1. - smoothstep(1. - aa * 1.5 - .02, 1. + .02, r);
    c = mix(c, ic, im);
  }
  float ao = mix(.1, 1., smoothstep(0., .5, dU)) * mix(.42, 1., smoothstep(0., .14, dL));
  c *= ao;
  c += vec3(.75, .8, 1.) * exp(-pow((dL - .02) / .012, 2.)) * .2 * fl;   // wet waterline
  vec2 hp = mat2(.93, .37, -.37, .93) * (p - (g * .6 + vec2(-.5, .44)));
  hp.y += hp.x * hp.x * 1.6;                                               // bent around the cornea
  float win = length(max(abs(hp) - vec2(.085, .032), 0.)) - .018;
  float spec = smoothstep(.012, -.012, win) * (.55 + .45 * smoothstep(-.1, .1, hp.x + hp.y)) + exp(-max(win, 0.) / .035) * .22;
  spec += (smoothstep(.022, 0., length(p - (g * .6 + vec2(.38, -.34)))) * .5 + exp(-length(p - (g * .6 + vec2(.38, -.34))) / .05) * .1);
  spec *= smoothstep(1.25, 1., r) * (1. - smoothstep(1., 1.35, uZoom));   // we pass through the cornea as we fall
  c += vec3(.9, .94, 1.) * spec * mix(.15, 1., smoothstep(0., .4, dU)) * .8;
  return c;
}
void main(){
  vec2 fc = gl_FragCoord.xy;
  float grain = (hash(fc + fract(uT * 7.13) * 91.) - .5) * .012;
  if (uIn > .999){ o = vec4(voidCol(fc) + grain, 1.) * uFade; return; }
  vec2 bq = fc / uRes.y;
  vec3 col = vec3(.006, .005, .013);
  col += vec3(.035, .016, .06) * pow(fbm3(bq * 2.4 + vec2(uT * .006, 1.3)), 3.5) * 1.2;
  col += starCell(fc / (24. * uPx), 24. * uPx, .08, 1.1 * uPx) * .5;
  col += starCell(fc / (57. * uPx) + 31., 57. * uPx, .14, 1.4 * uPx) * .75;
  vec2 p = (fc - uC) / uR;
  float aa = 1.2 * uPx / uR;
  const float We = 2.45, Hu = 1., Hl = .8, cl = -.14;
  float xn = clamp(p.x / We, -1., 1.);
  float f0 = max(0., 1. - xn * xn);
  float fu = pow(f0, 1.1), fl = pow(f0, 1.3);
  float op = uOpen;
  float yu = mix(cl * fl, (Hu + uLid.x) * fu, op);
  float yl = mix(cl * fl, (-Hl + uLid.y) * fl, min(op, 1.));
  float dU = yu - p.y, dL = p.y - yl;
  float inEye = smoothstep(-aa, aa, dU) * smoothstep(-aa, aa, dL) * step(abs(p.x), We);
  float dOut = length(vec2(max(abs(p.x) - We, 0.), max(max(-dU, -dL), 0.)));
  float awake = uVis * (.3 + .7 * min(op, 1.));
  col += vec3(.13, .06, .25) * exp(-dOut * 2.4) * smoothstep(We + 1.4, We * .2, abs(p.x)) * .45 * awake;   // light spilling from the eye
  col += vec3(.55, .34, .18) * exp(-dOut * 10.) * .14 * awake * f0;
  col += vec3(1., .76, .46) * exp(-abs(p.y - cl * fl) / (.01 + .05 * op)) * fl * (1. - smoothstep(0., .3, op)) * .55 * uVis; // the seam of a closed eye
  if (inEye > 0.){
    vec3 ec = eyeball(p, aa, dU, dL, fl);
    col = mix(col, ec, inEye * uVis);
  }
  float alpha = max(uDim, inEye * uVis);
  if (uIn > 0.){ col = mix(col, voidCol(fc), uIn); alpha = mix(alpha, 1., uIn); }
  col += grain;
  o = vec4(max(col, 0.) * alpha, alpha) * uFade;
}`;

const VS_PANE = `#version 300 es
in vec2 aP;
uniform vec3 uPos; uniform vec2 uHalf; uniform vec3 uRot; uniform float uF, uAsp, uM; uniform vec2 uOff;
out vec2 vC;
void main(){
  vec2 c = aP * (1. + uM);
  vec3 a = uRot; float cy = cos(a.x), sy = sin(a.x), cx = cos(a.y), sx = sin(a.y), cz = cos(a.z), sz = sin(a.z);
  vec3 w = vec3(c * uHalf, 0.);
  w.xy = mat2(cz, sz, -sz, cz) * w.xy;
  w.yz = mat2(cx, sx, -sx, cx) * w.yz;
  w.xz = mat2(cy, -sy, sy, cy) * w.xz;
  w += uPos;
  vC = c;
  gl_Position = vec4(w.x * uF / uAsp + uOff.x * w.z, w.y * uF + uOff.y * w.z, 0., w.z);
}`;

const FS_PANE = `#version 300 es
precision highp float;
in vec2 vC; out vec4 o;
uniform sampler2D uTex; uniform float uHasTex, uA, uT, uSeed, uM;
uniform vec2 uHalf; uniform vec3 uCut1, uCut2, uTA, uTB, uClip;
${COMMON}
void main(){
  vec2 pw = vC * uHalf;
  vec2 dd = abs(pw) - uHalf;
  float d = max(dd.x, dd.y);
  d = max(d, dot(pw, uCut1.xy) - uCut1.z);
  d = max(d, dot(pw, uCut2.xy) - uCut2.z);
  float px = max(fwidth(d), 1e-5);
  float inM = smoothstep(px, -px, d);
  float hm = max(uHalf.x, uHalf.y);
  vec3 col = vec3(0.);
  if (inM > 0.){
    vec2 rip = .005 * vec2(sin(vC.y * 9. + uT * 1.3 + uSeed), cos(vC.x * 8. - uT * 1.1 + uSeed));
    vec2 tuv = .5 + vec2(pw.x, -pw.y) / hm * .5 * .8 + rip;
    vec3 im;
    if (uHasTex > .5){
      vec2 ca = (tuv - .5) * .012;
      im = vec3(texture(uTex, tuv + ca).r, texture(uTex, tuv).g, texture(uTex, tuv - ca).b);
    } else {
      float n = fbm4(tuv * 3. + uSeed + uT * .05);
      im = vec3(pow(n, 3.) * 1.3);
    }
    float lum = dot(im, vec3(.3, .59, .11));
    vec3 g = mix(uTA, uTB, smoothstep(.02, .8, lum));
    col = mix(g * (.3 + lum * 1.25), im * uTB * 1.3, .28);
    col += uTA * .35;
    float edge = smoothstep(-.32 * hm, 0., d);
    col *= 1. - .55 * edge;
    col += uTB * .07 * smoothstep(.1, 1., dot(vC, vec2(-.6, .8)));          // glass sheen
    col += (hash(gl_FragCoord.xy + uT) - .5) * .03;
  }
  float line = exp(-abs(d) / (px * 1.1 + .0035 * hm));
  float glow = exp(-max(d, 0.) / (.09 * hm)) * (1. - inM);
  vec3 lc = mix(uTB, vec3(1.), .45);
  vec3 rgb = col * inM + lc * line * .85 + uTB * glow * .3;
  float cl = 1. - smoothstep(uClip.z - 30., uClip.z, length(gl_FragCoord.xy - uClip.xy));
  o = vec4(rgb, inM * .94) * uA * cl;
}`;

const FS_CLOSE = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes; uniform float uClose, uBlack, uFade;
void main(){
  vec2 v = (gl_FragCoord.xy - uRes * .5) / (uRes.y * .5);
  float A = uRes.x / uRes.y, e = uClose, x2 = v.x * v.x;
  float yt = mix(1.3 + .38 * A * A, -.04, e) - .38 * x2 * (1. - .9 * e);
  float yb = mix(-1.3 - .28 * A * A, -.04, e) + .28 * x2 * (1. - .9 * e);
  float bl = .02 + .07 * (1. - e);
  float lid = max(smoothstep(yt - bl, yt + bl, v.y), 1. - smoothstep(yb - bl, yb + bl, v.y));
  vec3 c = vec3(.025, .006, .02) * (1. - lid * .5);
  float rim = exp(-abs(v.y - yt) / .012) + exp(-abs(v.y - yb) / .012) * .6;
  c += vec3(1., .7, .42) * rim * .35 * e * (1. - uBlack);
  float a = max(lid, uBlack);
  o = vec4(c * a, a) * uFade;
}`;

/* ------------------------------------------------------------------ module ------------------------------------------------------------------ */
export default {
  name: 'The Watcher',
  label: 'Look',
  hint: { hand: "Move your hand; it's watching", pointer: 'Hold to look into the eye', touch: 'Hold to look into the eye' },
  sfx: ['watcher-drone', 'shimmer', 'whoosh'],
  vfx: [],
  create(host) {
    const mob = host.mobile;
    const cv = host.layer({ z: 'under', dpr: Math.min(host.dpr, mob ? 1.5 : 1.25) });
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    let lost = !gl;
    const onLost = (e) => { e.preventDefault(); lost = true; };
    cv.addEventListener('webglcontextlost', onLost);

    /* ---------- GL setup ---------- */
    let P = null, vao = null, vbo = null;
    function compile(vs, fs, names) {
      const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, a); gl.attachShader(p, b); gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
      gl.deleteShader(a); gl.deleteShader(b);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; names.split(' ').forEach((n) => { u[n] = gl.getUniformLocation(p, n); });
      return { p, u };
    }
    if (gl) {
      try {
        P = {
          main: compile(VS_FULL, FS_MAIN, 'uRes uPx uT uC uR uG uLid uOpen uPupil uDim uVis uIn uZoom uEnergy uWarp uSpeed uVoidB uFade uP'),
          pane: compile(VS_PANE, FS_PANE, 'uPos uHalf uRot uF uAsp uM uOff uTex uHasTex uA uT uSeed uCut1 uCut2 uTA uTB uClip'),
          close: compile(VS_FULL, FS_CLOSE, 'uRes uClose uBlack uFade'),
        };
        vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      } catch (e) { console.warn('watcher: GL init failed', e); lost = true; }
    }

    /* ---------- the realities: the site's own artifact renders, loaded in the background ---------- */
    const tex = []; const pending = []; const imgs = [];
    ARTS.slice().sort(() => Math.random() - .5).slice(0, mob ? 7 : 9).forEach((id) => {
      const im = new Image(); im.decoding = 'async'; im.crossOrigin = 'anonymous';
      im.onload = () => { if (!dead) pending.push(im); }; im.src = `./media/artifacts/${id}.webp`; imgs.push(im);
    });
    function uploadOne() {
      if (!pending.length || lost) return;
      const im = pending.shift(), t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); } catch { gl.deleteTexture(t); return; }
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      tex.push(t);
    }

    /* ---------- sound ---------- */
    const drone = host.sfx('watcher-drone', { loop: true, vol: 0 });
    let droneV = 0, droneSet = -1, droneR = 1, droneRSet = 1;

    /* ---------- state ---------- */
    let dead = false, T = 0, panes = [];
    const st = {
      phase: 'wake', wake: 0, lt: 0, fired: {}, reset: false,
      gx: 0, gy: 0, tx: 0, ty: 0, sac: null, since: 1, micro: .8, wander: 1.2,
      lidU: 0, lidL: 0, blinkT: -1, blinkDur: .3, nextBlink: rnd(5, 8), dbl: false,
      open: 0, wide: 0, dim: 0, vis: 0, pupil: .34, interest: 0, energy: 0, charge: 0,
      still: 0, pdown: 0, cool: 0, zoom: 1, inside: 0, warp: 0, speed: .3, voidB: .5,
      cx: host.W / 2, cy: host.H * .45, close: 0, black: 0, rel: -1, fade: 1, lastSrc: null, hide: 0,
    };

    function startSac(x, y) {
      const amp = Math.hypot(x - st.gx, y - st.gy);
      st.sac = { x0: st.gx, y0: st.gy, x1: x, y1: y, t: 0, dur: .03 + .085 * Math.min(amp, 1.6) * (host.reduced ? 1.6 : 1) };
      if (amp > .45) st.interest = Math.max(st.interest, .6);
    }
    function blink(slow) {
      if (st.blinkT >= 0 && st.blinkT < st.blinkDur * .5) return;
      st.blinkT = 0; st.blinkDur = slow ? rnd(.36, .46) : rnd(.24, .3);
    }
    function blinkAmt() {
      if (st.blinkT < 0) return 0;
      const t = st.blinkT, c = st.blinkDur * .26, h = st.blinkDur * .38;
      if (t < c) { const k = t / c; return k * k; }
      if (t < h) return 1;
      const k = clamp((t - h) / (st.blinkDur - h), 0, 1); return 1 - (1 - Math.pow(1 - k, 3));
    }
    function wakeCurve(t) { return .28 * sm(.1, 1., t) + .72 * sm(1.35, 3.1, t); } // opens a crack, hesitates, then opens fully

    function look() {
      if (st.phase === 'look' || st.rel >= 0) return;
      st.phase = 'look'; st.lt = 0; st.fired = {}; st.reset = false; st.still = 0; st.pdown = 0;
      st.tx = 0; st.ty = 0; startSac(0, 0); st.blinkT = -1;
      host.cinematic(true);
      host.sfx('shimmer', { vol: .8 });
      // choose the realities that will drift past
      const n = mob ? 5 : 7, order = tex.slice().sort(() => Math.random() - .5), tints = TINTS.slice().sort(() => Math.random() - .5);
      const a0 = rnd(0, Math.PI * 2);
      panes = [];
      for (let i = 0; i < n; i++) {
        let ang = a0 + (i / n) * Math.PI * 2 + rnd(-.25, .25); const dA = Math.atan2(Math.sin(ang - Math.PI / 2), Math.cos(ang - Math.PI / 2)); if (Math.abs(dA) < .5) ang += Math.sign(dA || 1) * (.5 - Math.abs(dA)); const z0 = rnd(3.4, 6.4), sr = rnd(.34, .62) * (mob ? .9 : 1);
        const asp = Math.random() < .5 ? rnd(1.2, 1.5) : rnd(.72, .9), hy = rnd(.42, .56) * (mob ? .82 : 1);
        const cut = () => { const a = rnd(0, Math.PI * 2); return [Math.cos(a), Math.sin(a), rnd(.55, .9) * Math.hypot(hy * asp, hy)]; };
        panes.push({
          tex: order.length ? order[i % order.length] : null, tint: tints[i % tints.length], seed: rnd(0, 50),
          x: Math.cos(ang) * sr * z0 / 1.6 * (mob ? 1 : 1.25), y: Math.sin(ang) * sr * z0 / 1.6, z: z0,
          vz: rnd(.42, .62) * (host.reduced ? .25 : 1), hx: hy * asp, hy,
          rot: [rnd(-.5, .5), rnd(-.4, .4), rnd(-.22, .22)], vr: [rnd(-.07, .07), rnd(-.06, .06), rnd(-.05, .05)],
          delay: i * .14 + rnd(0, .2), cut1: cut(), cut2: Math.random() < .6 ? cut() : [1, 0, 99],
        });
      }
    }

    /* ---------- gaze (shared by idle and the look) ---------- */
    function gaze(dt) {
      if (st.sac) {
        const s = st.sac; s.t += dt; const k = Math.min(1, s.t / s.dur);
        const c1 = .5, e = 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); // fast in, slight overshoot, settle
        st.gx = lerp(s.x0, s.x1, e); st.gy = lerp(s.y0, s.y1, e);
        if (k >= 1) { st.sac = null; st.since = 0; }
        return;
      }
      st.since += dt;
      const ex = st.tx - st.gx, ey = st.ty - st.gy, err = Math.hypot(ex, ey);
      if (err > .085 && st.since > .1) { startSac(st.tx, st.ty); return; }
      const k = 1 - Math.exp(-dt * 4.2);                                     // smooth pursuit
      st.gx += ex * k; st.gy += ey * k;
      st.micro -= dt;
      if (st.micro <= 0) { st.micro = rnd(.45, 1.5); startSac(st.gx + rnd(-.028, .028), st.gy + rnd(-.018, .018)); } // microsaccade
    }

    /* ---------- per-frame logic ---------- */
    function idle(dt, input, W, H) {
      const src = input.src;
      if (src) {
        const ax = src === 'hand' ? input.tip.x : input.x, ay = src === 'hand' ? input.tip.y : input.y;
        st.tx = .95 * Math.tanh((ax - st.cx) / (.42 * W) * 1.2);
        st.ty = -.42 * Math.tanh((ay - st.cy) / (.42 * H) * 1.3);
        if (src !== st.lastSrc) st.interest = 1;                             // it notices you
        st.wander = rnd(1.5, 3);
      } else if ((st.wander -= dt) <= 0) {                                   // alone, it surveys
        st.wander = rnd(1.4, 3.8);
        if (Math.random() < .38) { st.tx = rnd(-.05, .05); st.ty = rnd(-.03, .03); }
        else { st.tx = rnd(-.75, .75); st.ty = rnd(-.34, .3); }
      }
      st.lastSrc = src;
      // look-inside charge: an open palm held still, or a pointer press (the hold event completes it)
      if (src === 'hand' && input.pose === 'open' && st.cool <= 0) {
        const sp = Math.hypot(input.vx, input.vy), thr = Math.max(60, (input.palm || 90) * .9);
        st.still = sp < thr ? st.still + dt : Math.max(0, st.still - dt * 2.5);
      } else st.still = Math.max(0, st.still - dt * 2.5);
      st.pdown = src === 'pointer' && input.down ? st.pdown + dt : 0;
      st.charge = Math.max(sm(.2, 1.5, st.still), sm(.05, .45, st.pdown) * .45);
      if (st.still >= 1.5) { look(); return; }
      // blinks: spontaneous, sometimes doubled
      if (st.phase === 'idle' && (st.nextBlink -= dt) <= 0) { blink(true); st.nextBlink = Math.random() < .2 ? .5 : rnd(4.5, 10); }
      const target = st.phase === 'wake' ? wakeCurve(st.wake) : 1;
      st.open = target;
      st.wide = damp(st.wide, st.charge * .1, 6, dt);
      st.pupil = .34 + .018 * Math.sin(T * .83) + .011 * Math.sin(T * 2.17 + 1.3) + .08 * st.interest + .3 * st.charge;
      st.energy = damp(st.energy, st.charge * .8 + (src ? .08 : 0), 4, dt);
      st.cx = damp(st.cx, st.hx, 8, dt); st.cy = damp(st.cy, st.hy, 8, dt);
      st.zoom = 1; st.inside = 0; st.voidB = .55;
      st.hide = damp(st.hide, 0, 5, dt);
      droneV = .16 + .2 * st.charge; droneR = 1 - .08 * st.charge;
    }

    function lookFrame(dt, W, H) {
      const t = (st.lt += dt), red = host.reduced, F = st.fired;
      const once = (k, at, fn) => { if (!F[k] && t >= at) { F[k] = 1; fn(); } };
      st.tx = 0; st.ty = 0;
      // 1. anticipation: it looks straight at you, the pupil blooms, the artifact melts into the eye
      const a = sm(0, .85, t);
      st.wide = lerp(0, .12, a);
      st.pupil = lerp(.36, .9, 1 - Math.pow(1 - a, 3));
      if (!st.reset) st.energy = Math.max(st.energy, sm(0, .9, t));
      st.hide = sm(.05, .8, t);
      const mv = sm(.1, 1.6, t);
      const tx = lerp(st.hx, W / 2, mv), ty = lerp(st.hy, H / 2, mv);
      st.cx = tx; st.cy = ty;
      // 2. the fall
      const R0 = st.R0, cornerD = Math.hypot(Math.max(st.cx, W - st.cx), Math.max(st.cy, H - st.cy));
      const zEnd = 1.5 * Math.hypot(W / 2, H / 2) / (R0 * .9);
      const k = clamp((t - .9) / 1.45, 0, 1);
      if (red) { st.zoom = 1; st.inside = sm(1.1, 2.2, t); }
      else { st.zoom = Math.pow(zEnd, ioc(k)); st.inside = R0 * st.zoom * st.pupil > cornerD * 1.03 ? 1 : 0; }
      st.voidB = lerp(.55, 1, sm(.5, 2, t));
      st.speed = t < 2.4 ? lerp(.3, 3.2, sm(.8, 1.7, t)) * (1 - sm(2.0, 2.6, t)) + .35 : .35;
      st.warp += dt * (red ? .25 : st.speed);
      once('whoosh', .95, () => host.sfx('whoosh', { vol: .45, rate: .8 }));
      once('flash', 2.05, () => { if (!red) host.flash('#8f6bff', .16, 700); });
      once('say', 2.45, () => host.say('I am the Watcher.', 2800));
      // 3. inside: the realities drift past (see draw)
      // 4. the eye closes on you
      st.close = ioc(sm(5.6, 6.4, t));
      once('closeS', 5.55, () => host.sfx('shimmer', { vol: .35, rate: .7 }));
      st.black = t < 6.75 ? sm(6.25, 6.45, t) : 1 - sm(6.75, 7.2, t);
      droneV = t < 5.6 ? lerp(.16, .46, sm(0, 1.2, t)) : lerp(.46, .16, sm(5.6, 7, t));
      droneR = t < 5.6 ? lerp(1, .86, sm(0, 1.5, t)) : lerp(.86, 1, sm(5.6, 7, t));
      // 5. back: reset behind the black, then the eye opens again
      if (t >= 6.55 && !st.reset) {
        st.reset = true; st.zoom = 1; st.inside = 0; st.close = 0; st.wide = 0; st.energy = .2; st.pupil = .34;
        st.cx = st.hx; st.cy = st.hy; st.gx = st.gy = 0; st.sac = null; panes = [];
      }
      if (st.reset) {
        st.zoom = 1; st.inside = 0; st.close = 0; st.wide = 0; st.cx = st.hx; st.cy = st.hy; st.speed = .3;
        st.open = wakeCurve((t - 6.8) * 1.6);
        st.pupil = .34 + .03 * Math.sin(T * .83);
        st.hide = 1 - sm(6.9, 7.9, t);
        st.energy = damp(st.energy, 0, 2, dt);
        once('cine', 6.9, () => host.cinematic(false));
        if (t >= 8.8) { st.phase = 'idle'; st.cool = 1.6; st.interest = 0; st.nextBlink = rnd(4, 7); st.open = 1; }
      } else st.open = damp(st.open, 1, 7, dt);
    }

    /* ---------- draw ---------- */
    function draw(W, H) {
      const cw = cv.width, ch = cv.height, px = cw / W;
      gl.viewport(0, 0, cw, ch);
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      const R = st.R0 * st.zoom * px, cx = st.cx * px, cy = (H - st.cy) * px;
      const open = Math.max(0, st.open * (1 - blinkAmt()) + st.wide);
      const m = P.main, u = m.u; gl.useProgram(m.p);
      gl.uniform2f(u.uRes, cw, ch); gl.uniform1f(u.uPx, px); gl.uniform1f(u.uT, T);
      gl.uniform2f(u.uC, cx, cy); gl.uniform1f(u.uR, R);
      gl.uniform2f(u.uG, st.gx, st.gy - .05 * blinkAmt()); gl.uniform2f(u.uLid, st.lidU, st.lidL);
      gl.uniform1f(u.uOpen, open); gl.uniform1f(u.uPupil, st.pupil); gl.uniform1f(u.uDim, st.dim); gl.uniform1f(u.uVis, st.vis);
      gl.uniform1f(u.uIn, st.inside); gl.uniform1f(u.uZoom, st.zoom); gl.uniform1f(u.uEnergy, st.energy);
      gl.uniform1f(u.uWarp, st.warp); gl.uniform1f(u.uSpeed, st.speed); gl.uniform1f(u.uVoidB, st.voidB); gl.uniform1f(u.uFade, st.fade);
      const pX = cx + st.gx * R, pY = cy + st.gy * R;
      gl.uniform2f(u.uP, pX, pY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // the realities
      if (panes.length && st.phase === 'look') {
        const t = st.lt, q = P.pane, v = q.u; gl.useProgram(q.p);
        gl.uniform1f(v.uF, 1.6); gl.uniform1f(v.uAsp, cw / ch); gl.uniform1f(v.uM, .35); gl.uniform1f(v.uT, T);
        gl.uniform2f(v.uOff, pX / cw * 2 - 1, pY / ch * 2 - 1);
        gl.uniform3f(v.uClip, pX, pY, st.inside >= 1 ? 1e6 : st.R0 * st.zoom * st.pupil * px);
        gl.uniform1i(v.uTex, 0); gl.activeTexture(gl.TEXTURE0);
        const out = 1 - sm(5.5, 6.3, t);
        panes.sort((a, b) => b.z - a.z);
        for (const pn of panes) {
          const al = sm(0, .8, t - 1.75 - pn.delay) * sm(8, 5.2, pn.z) * sm(.55, 1.15, pn.z) * out * st.fade;
          if (al <= .002) continue;
          gl.uniform3f(v.uPos, pn.x, pn.y, pn.z); gl.uniform2f(v.uHalf, pn.hx, pn.hy);
          gl.uniform3f(v.uRot, pn.rot[0], pn.rot[1], pn.rot[2]);
          gl.uniform1f(v.uA, al); gl.uniform1f(v.uSeed, pn.seed);
          gl.uniform3f(v.uCut1, ...pn.cut1); gl.uniform3f(v.uCut2, ...pn.cut2);
          gl.uniform3f(v.uTA, ...pn.tint[0]); gl.uniform3f(v.uTB, ...pn.tint[1]);
          gl.uniform1f(v.uHasTex, pn.tex ? 1 : 0);
          gl.bindTexture(gl.TEXTURE_2D, pn.tex);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
      if (st.close > .001 || st.black > .001) {
        const c = P.close, w = c.u; gl.useProgram(c.p);
        gl.uniform2f(w.uRes, cw, ch); gl.uniform1f(w.uClose, st.close); gl.uniform1f(w.uBlack, st.black); gl.uniform1f(w.uFade, st.fade);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // hold the canvas resolution down if the machine struggles (the eye is soft; it survives it)
    let perfT = 0, perfN = 0, perfS = 0;
    function adapt(dt) {
      perfS += dt; perfN++; perfT += dt;
      if (perfT < 1.2) return;
      const avg = perfS / perfN; perfT = perfS = perfN = 0;
      const d = cv.width / host.W;
      if (avg > .026 && d > .62) {
        cv._dpr = Math.max(.6, d * .8);
        cv.width = Math.round(host.W * cv._dpr); cv.height = Math.round(host.H * cv._dpr);
      }
    }

    host.unveil(1);
    let cleared = false;

    return {
      frame(dt, input) {
        if (dead || lost || !P) return;
        dt = Math.min(Math.max(dt, 0), .05); T += dt;
        const W = host.W, H = host.H, hero = host.hero();
        st.hx = hero.s > 0 ? hero.x : W / 2; st.hy = hero.s > 0 ? hero.y : H * .45;
        st.R0 = W >= H ? Math.min(.235 * W, .39 * H) : Math.min(.36 * W, .2 * H);
        uploadOne();
        if (st.blinkT >= 0) { st.blinkT += dt; if (st.blinkT > st.blinkDur) st.blinkT = -1; }
        st.interest = damp(st.interest, 0, 1.3, dt);
        st.cool = Math.max(0, st.cool - dt);
        if (st.rel >= 0) {                                                   // the viewer is closing: the eye shuts, the dark lifts
          st.rel += dt;
          st.open = damp(st.open, 0, 9, dt); st.fade = 1 - sm(.15, .7, st.rel);
          gaze(dt);
        } else {
          st.wake += dt;
          if (st.phase === 'wake' && st.wake > 3.2) st.phase = 'idle';
          st.dim = damp(st.dim, st.phase === 'look' ? 1 : .96, 5, dt);
          st.vis = sm(.05, .9, st.wake);
          if (st.phase === 'look') lookFrame(dt, W, H); else idle(dt, input, W, H);
          gaze(dt);
          st.lidU = damp(st.lidU, .26 * st.gy, 14, dt); st.lidL = damp(st.lidL, .14 * st.gy, 12, dt);
          host.heroHide(st.hide);
          if (Math.abs(droneV - droneSet) > .004) { droneSet = droneV; drone.vol(droneV); }
          if (Math.abs(droneR - droneRSet) > .004) { droneRSet = droneR; drone.rate(droneR); }
          if (st.phase === 'look' && panes.length) {
            for (const pn of panes) {
              if (st.lt > 1.5) pn.z -= pn.vz * dt * (st.lt < 2.4 && !host.reduced ? 2.2 : 1);
              pn.rot[0] += pn.vr[0] * dt; pn.rot[1] += pn.vr[1] * dt; pn.rot[2] += pn.vr[2] * dt;
            }
          }
        }
        if (st.fade <= .001) { if (!cleared) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cleared = true; } return; }
        if (st.rel < 0) adapt(dt);
        draw(W, H);
      },
      event(ev) {
        if (dead || st.rel >= 0) return false;
        if (st.phase === 'look') return ['tap', 'hold', 'holdend', 'throw', 'swipe', 'push'].includes(ev.type);
        switch (ev.type) {
          case 'tap': case 'throw': case 'swipe': blink(false); st.interest = Math.max(st.interest, .5); return true;
          case 'hold': case 'push': look(); return true;
          case 'holdend': return false;
          default: return false;
        }
      },
      trigger() { if (!dead) look(); },
      release() {
        if (st.rel >= 0) return 0;
        st.rel = 0; drone.stop(650);
        return 750;
      },
      destroy() {
        dead = true;
        drone.stop(200);
        cv.removeEventListener('webglcontextlost', onLost);
        imgs.forEach((im) => { im.onload = null; });
        if (gl && !lost) {
          tex.forEach((t) => gl.deleteTexture(t));
          if (P) Object.values(P).forEach((p) => gl.deleteProgram(p.p));
          if (vbo) gl.deleteBuffer(vbo); if (vao) gl.deleteVertexArray(vao);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
        tex.length = 0; pending.length = 0; panes = [];
      },
    };
  },
};
