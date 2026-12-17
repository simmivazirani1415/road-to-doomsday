// Road to Doomsday v5 · power: Repulsor (Iron Man, 2008 · the Mark I arc reactor).
//
// Show an open palm and a repulsor emitter lights in it. Keep it there and it charges: HUD rings converge and spin up,
// light rays and heat haze build, the whine rises. Push toward the camera (or release the mouse) and it fires: a
// white-blue blast toward the viewer, a full-screen shockwave that refracts the page, embers, then cool-down steam.
// Hold the full charge for 2 s and the arc reactor itself fires the unibeam toward your hand until you let go.
// The "Fire" button charges the reactor instantly and blasts from it.
//
// Drawing: one WebGL2 layer (an uber quad shader for the glows, rings, shock, beam, flare, steam; instanced
// motion-blurred particles). Page refraction: an SVG displacement backdrop-filter (Chromium), a blur band elsewhere.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const HINT = { hand: 'Show your palm, then push', pointer: 'Hold to charge, release to fire', touch: 'Hold to charge, release to fire' };
const CHARGE_S = 0.8;      // palm charge time
const SHOCK_T = 0.86;      // main shock ring lifetime (s)
const MAXP = 1400;         // particles
const PS = 12;             // floats per particle: x y vx vy | size heat alpha kind | life age drag grav
const MAXS = 40;           // steam puffs
const SS = 11;             // floats per puff: x y vx vy r0 r1 life age seed alpha spin
let UID = 0;

/* ------------------------------------------------------------------ shaders ------------------------------------------------------------------ */
const QVS = `#version 300 es
layout(location=0) in vec2 a_p;
uniform vec2 u_res, u_c, u_ax, u_ay;
out vec2 v_q; out vec2 v_l;
void main(){
  vec2 px = u_c + a_p.x*u_ax + a_p.y*u_ay;
  v_q = a_p; v_l = vec2(a_p.x*length(u_ax), a_p.y*length(u_ay));
  gl_Position = vec4(px.x/u_res.x*2.-1., 1.-px.y/u_res.y*2., 0., 1.);
}`;

const COMMON = `
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a*vn(p); p = p*2.07 + vec2(13.1, 7.7); a *= .5; } return s/.9375; }
float ln(float x, float x0, float w){ float d = (x - x0)/w; return exp(-d*d); }
vec3 tone(vec3 e){ float m = max(e.b, e.g); e += vec3(max(0., m - .8)*.6); return 1. - exp(-e*1.15); }
`;

const QFS = `#version 300 es
precision highp float;
in vec2 v_q; in vec2 v_l;
uniform int u_k;
uniform vec4 u_a, u_b, u_d;
uniform float u_t, u_g;

out vec4 o;
${COMMON}
// a dashed arc: n dashes around the ring, 'duty' of each period lit, rotated by rot turns; anti-aliased by radius
float dash(float a, float n, float duty, float rot, float r){
  float f = fract((a/6.2831853 + rot)*n); float aa = n/(6.2831853*max(r, 1.))*1.4;
  return smoothstep(0., aa, f)*(1. - smoothstep(duty - aa, duty, f));
}
vec3 lineC(float r, float r0, float w, float bloom){ return vec3(.82,.94,1.)*ln(r, r0, w) + vec3(.14,.4,1.)*ln(r, r0, w*5.)*bloom; }
vec4 add(vec3 c){ c *= u_g; return vec4(c, max(c.r, max(c.g, c.b))*.42); }

void main(){
  float ef = smoothstep(1., .82, length(v_q));
  if (u_k == 0) {                                   // core glow: white-hot centre, chromatic falloff, optional halo ring
    float r = length(v_l), d = r/u_a.x;
    vec3 e = u_a.y*(exp(-d*d*5.)*vec3(1.) + vec3(exp(-d*2.3), exp(-d*1.6), exp(-d*1.12))*vec3(.3,.64,1.)*u_a.z);
    e += u_b.y*(ln(r, u_b.x, u_b.z)*vec3(.35,.75,1.) + ln(r, u_b.x, u_b.z*4.)*vec3(.1,.3,1.)*.3);
    o = add(tone(e)*ef);
  } else if (u_k == 1) {                            // the repulsor emitter: core, lens ring, HUD rings, rays, heat haze
    float R = u_a.x, c = u_a.y, vis = u_a.z, fl = u_a.w, heat = u_d.x, idle = u_d.z;
    vec2 p = v_l; vec2 q = p/R;
    p += (vec2(vn(q*1.25 + vec2(0., u_t*2.6)), vn(q*1.25 + vec2(5.3, u_t*2.6 + 1.7))) - .5)*R*.26*heat;
    float r = length(p), d = r/R, a = atan(p.y, p.x);
    vec3 e = vec3(0.);
    float ci = vis*(.14 + .12*idle) + c*c*2.4 + fl*5.;
    float hs = 1. - .35*c;
    e += ci*(exp(-d*d*7.)*vec3(1.) + vec3(exp(-d*2.8*hs), exp(-d*2.*hs), exp(-d*1.45*hs))*vec3(.3,.62,1.)*(.55 + .9*c + fl));
    e += vis*(.12 + 1.1*c)*smoothstep(.56, .4, d)*vec3(.75,.92,1.);
    float r0 = R*.62*(1. + fl*.9);
    float li = vis*(.5 + 1.1*c)*(1. - fl*.75);
    e += li*(vec3(ln(r, r0 + .7, .85), ln(r, r0, .85), ln(r, r0 - .7, .85))*vec3(.85,.95,1.) + ln(r, r0, 4.5)*vec3(.12,.35,1.)*.45);
    float fo = 1. + fl*2.4, fade = vis*(1. - fl);
    float s0 = min(1., smoothstep(0., .35, c) + .42*idle), s1 = min(1., smoothstep(.12, .55, c) + .26*idle);
    float s2 = smoothstep(.3, .75, c), s3 = smoothstep(.5, .95, c);
    float rA = R*(1. + .9*(1. - s0))*fo;
    e += fade*s0*(.45 + 1.1*c)*dash(a, 3., .86, u_b.x, r)*lineC(r, rA, .85, .55);
    float rB = R*1.38*(1. + .7*(1. - s1))*fo;
    float nB = floor(6.2831853*R*1.38/6.5);
    float tick = dash(a, nB, .24, u_b.y, r)*smoothstep(R*.1, R*.055, abs(r - rB));
    e += fade*s1*(.3 + .9*c)*(tick*vec3(.8,.93,1.) + lineC(r, rB - R*.13, .65, .3)*.5);
    float rC = R*1.85*(1. + .6*(1. - s2))*fo;
    e += fade*s2*(.4 + .8*c)*dash(a, 2., .36, u_b.z, r)*lineC(r, rC, .9, .55);
    e += fade*s2*.16*lineC(r, rC + R*.12, .6, 0.);
    float rD = R*2.5*(1. + .5*(1. - s3))*fo;
    e += fade*s3*.8*dash(a, 8., .07, u_b.w, r)*lineC(r, rD, 1.1, .6);
    e += fade*s3*.1*lineC(r, rD, .6, 0.);
    float r1 = length(v_l); vec2 cs = v_l/max(r1, 1e-3);
    float n1 = vn(cs*7. + vec2(u_t*.35, -u_t*.25)), n2 = vn(cs*23. + vec2(-u_t*.6, u_t*.45));
    float ray = pow(clamp(n1*.5 + n2*.5, 0., 1.), 5.)*7.;
    float rl = R*(.8 + 2.2*c*c + 2.*fl);
    e += vis*(c*c*.55 + fl*.8)*ray*exp(-max(r1 - R*.45, 0.)/rl)*smoothstep(R*.35, R*.9, r1)*vec3(.4,.72,1.);
    float rp = fract(u_t*1.7);
    e += vis*u_d.y*(1. - rp)*(1. - rp)*lineC(r, R*(.7 + rp*2.6), 1. + rp*2.5, .5)*.7;
    o = add(tone(e)*ef);
  } else if (u_k == 2) {                            // shockwave ring: chromatic split, breakup, trailing light
    float r = length(v_l); vec2 cs = v_l/max(r, 1.);
    float Rs = u_a.x, ch = u_a.w;
    float n = fbm(cs*2.4 + u_b.x);
    float w = u_a.y*(.55 + .9*n);
    vec3 e = vec3(ln(r, Rs + ch, w), ln(r, Rs, w), ln(r, Rs - ch, w))*vec3(.75,.78,1.)*1.1;
    e += ln(r, Rs, w*.3)*.8;
    e += vec3(.2,.45,1.)*exp(-abs(r - Rs)/(w*4.))*.4;
    e += vec3(.12,.32,.95)*(r < Rs ? exp((r - Rs)/(w*12.)) : 0.)*u_b.y;
    e *= u_a.z*(.45 + 1.05*n)*(.8 + .4*vn(cs*48. + u_b.x));
    o = add(tone(e)*smoothstep(1., .9, max(abs(v_q.x), abs(v_q.y))));
  } else if (u_k == 3) {                            // the blast toward the viewer: white disc, blue fringe, zoom streaks
    float r = length(v_l), d = r/u_a.x; vec2 cs = v_l/max(r, 1.);
    float streak = pow(vn(cs*64. + u_a.w), 3.)*smoothstep(.1, .8, d)*exp(-d*1.1)*2.2;
    vec3 e = u_a.y*(exp(-d*d*2.2)*vec3(1.)*1.7 + vec3(exp(-d*1.7), exp(-d*1.2), exp(-d*.85))*vec3(.3,.6,1.)*1.1
      + ln(d, .95, .16)*vec3(.5,.78,1.)*.8 + streak*vec3(.5,.75,1.));
    o = add(tone(e)*ef);
  } else if (u_k == 4) {                            // anamorphic streak
    float x = v_l.x, y = v_l.y, h = u_a.x, L = u_a.y;
    vec3 e = u_a.z*(exp(-pow(y/h, 2.))*exp(-abs(x)/(L*.26))*vec3(.28,.58,1.)*.9
      + exp(-pow(y/(h*.33), 2.))*exp(-abs(x)/(L*.08))*vec3(.85,.95,1.)
      + exp(-abs(y)/(h*2.6))*exp(-abs(x)/(L*.45))*vec3(.08,.22,.8)*.3);
    o = add(tone(e)*smoothstep(1., .88, abs(v_q.x))*smoothstep(1., .7, abs(v_q.y)));
  } else if (u_k == 5) {                            // lens ghost
    float d = length(v_l)/u_a.x;
    vec3 e = u_a.y*(vec3(smoothstep(1.05, .88, d), smoothstep(1., .84, d), smoothstep(.95, .8, d))*vec3(.22,.48,1.)*.3
      + vec3(ln(d, 1.01, .05), ln(d, .97, .05), ln(d, .93, .05))*vec3(.55,.75,1.)*.55);
    o = add(e*ef);
  } else if (u_k == 6) {                            // unibeam
    float u = v_q.x*.5 + .5, L = u_a.y, hw = u_a.z, t = u_b.x;
    float al = u*L;
    float wob = fbm(vec2(al/80. - t*7., t*1.3)) - .5;
    float y = v_l.y/hw, yy = abs(y + wob*.4);
    float k = 1. + .22*sin(al/30. - t*38.);
    float turb = fbm(vec2(al/46. - t*11., y*1.6 + t*2.));
    float bands = pow(.5 + .5*sin(al/24. - t*44.), 8.);
    float sheath = exp(-yy*yy/.72);
    vec3 e = u_a.x*(exp(-yy*yy/.1)*vec3(1.)*2.4*k + sheath*vec3(.34,.7,1.)*(.55 + 1.*turb)
      + exp(-yy*1.2)*vec3(.1,.28,1.)*.6 + bands*sheath*vec3(.5,.85,1.)*.7);
    e *= smoothstep(0., .02, u)*(1. - smoothstep(1. - u_a.w, 1., u));
    o = add(tone(e)*smoothstep(1., .75, abs(v_q.y)));
  } else {                                          // steam puff (premultiplied over)
    vec2 q = v_l/u_a.x; float d = length(q);
    float sa = u_d.x, ca = cos(sa), sn = sin(sa); q = mat2(ca, -sn, sn, ca)*q;
    float n = fbm(q*1.1 + vec2(u_a.z, u_a.z*.7) + vec2(0., u_a.w*.45));
    float n2 = fbm(q*2.7 + vec2(-u_a.w*.3, u_a.z*1.3));
    float dens = smoothstep(1., .1, d)*smoothstep(.32, .78, n*.72 + n2*.36 + .22*(1. - d));
    float al = dens*u_a.y*u_g;
    vec3 c = mix(vec3(.6,.7,.84), vec3(.92,.96,1.), n2);
    o = vec4(c*al, al);
  }
}`;

const PVS = `#version 300 es
layout(location=0) in vec2 a_p;
layout(location=1) in vec4 a_i;
layout(location=2) in vec4 a_m;
uniform vec2 u_res; uniform float u_sh;
out vec2 v_q; flat out float v_seg; flat out float v_w; out float v_heat; out float v_al; flat out float v_kind;
void main(){
  vec2 v = a_i.zw; float sp = length(v);
  vec2 dir = sp > .01 ? v/sp : vec2(1., 0.);
  vec2 nr = vec2(-dir.y, dir.x);
  float w = a_m.x, tl = sp*u_sh;
  float hl = w + tl*.5;
  vec2 c = a_i.xy - dir*tl*.5;
  vec2 ext = vec2(hl + w*2., w*3.);
  vec2 px = c + dir*a_p.x*ext.x + nr*a_p.y*ext.y;
  v_q = a_p*ext; v_seg = hl - w; v_w = w;
  v_heat = a_m.y; v_al = a_m.z*inversesqrt(max(1., hl/w)); v_kind = a_m.w;
  gl_Position = vec4(px.x/u_res.x*2.-1., 1.-px.y/u_res.y*2., 0., 1.);
}`;

const PFS = `#version 300 es
precision highp float;
in vec2 v_q; flat in float v_seg; flat in float v_w; in float v_heat; in float v_al; flat in float v_kind;
uniform float u_g;
out vec4 o;
vec3 tone(vec3 e){ float m = max(e.b, e.g); e += vec3(max(0., m - .8)*.6); return 1. - exp(-e*1.15); }
void main(){
  float along = max(abs(v_q.x) - v_seg, 0.);
  float d = length(vec2(along, v_q.y))/v_w;
  float a = exp(-d*d*1.5)*v_al;
  float h = v_heat; vec3 c;
  if (v_kind < .5 || v_kind > 1.5) {
    c = mix(vec3(.06,.2,.9)*.8, vec3(.42,.76,1.)*1.3, smoothstep(0., .55, h));
    c = mix(c, vec3(1.)*2., smoothstep(.62, 1., h));
  } else {
    c = mix(vec3(.55,.07,.02)*.7, vec3(1.,.46,.12)*1.4, smoothstep(0., .5, h));
    c = mix(c, vec3(1.,.9,.72)*2., smoothstep(.65, 1., h));
  }
  c = tone(c*a*3.)*u_g;
  o = vec4(c, max(c.r, max(c.g, c.b))*.42);
}`;

/* ------------------------------------------------------------------ module ------------------------------------------------------------------ */
export default {
  name: 'Repulsor',
  label: 'Fire',
  hint: HINT,
  sfx: ['repulsor-charge', 'repulsor-blast'],
  vfx: [],
  create(host) { return createRepulsor(host); },
};

function createRepulsor(host) {
  const reduced = !!host.reduced;
  const uid = 'rtdrep' + (++UID) + Math.random().toString(36).slice(2, 6);
  const dist = makeDistort(host, uid);   // created first: it sits under the light layer
  const cv = host.layer({ z: 'over' });
  let gl = null;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  let lost = !gl;
  const onLost = (e) => { e.preventDefault(); lost = true; };
  cv.addEventListener('webglcontextlost', onLost);

  /* ---------- GL resources ---------- */
  let qp = null, pp = null, vaoQ = null, vaoP = null, bufC = null, bufI = null, U = {}, UP = {};
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('repulsor shader', gl.getShaderInfoLog(s)); return s; };
    const prog = (vs, fs) => { const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); gl.deleteShader(a); gl.deleteShader(b); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('repulsor link', gl.getProgramInfoLog(p)); gl.deleteProgram(p); return null; } return p; };
    qp = prog(QVS, QFS); pp = prog(PVS, PFS);
    if (!qp || !pp) lost = true;
    else {
      ['res', 'c', 'ax', 'ay', 'k', 'a', 'b', 'd', 't', 'g'].forEach((n) => { U[n] = gl.getUniformLocation(qp, 'u_' + n); });
      ['res', 'sh', 'g'].forEach((n) => { UP[n] = gl.getUniformLocation(pp, 'u_' + n); });
      bufC = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      vaoQ = gl.createVertexArray(); gl.bindVertexArray(vaoQ); gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      bufI = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufI); gl.bufferData(gl.ARRAY_BUFFER, MAXP * 8 * 4, gl.DYNAMIC_DRAW);
      vaoP = gl.createVertexArray(); gl.bindVertexArray(vaoP);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufI);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    }
  }

  /* ---------- state ---------- */
  let T = 0, gA = 0, closing = false, dead = false, W = host.W, H = host.H;
  const mk = () => ({ x: 0, y: 0, R: 20, c: 0, vis: 0, fl: 0, heat: 0, ready: 0, idle: 0, rot: [0, .37, .61, .13], init: false });
  const E = mk();   // the palm / pointer emitter
  const HE = mk();  // the arc reactor's emitter (button)
  let armT = 0, fullT = 0, coolT = 0, lastFire = -9, ptrWas = false, lostT = 0, lastSrc = null;
  let snap = null, heroSeq = null, beam = null, chargeSnd = null, heroSnd = null, beamSnd = null;
  let breath = 0, drawK = 0, hintSet = null;
  const blasts = [];
  const P = new Float32Array(MAXP * PS), IB = new Float32Array(MAXP * 8); let np = 0;
  const S = new Float32Array(MAXS * SS); let ns = 0;
  const anims = [];
  const canAdd = typeof KeyframeEffect !== 'undefined' && 'composite' in KeyframeEffect.prototype;
  const mobile = () => host.mobile;
  const ptrR = () => clamp(Math.min(W, H) * .03, 16, 30);

  /* ---------- particles ---------- */
  function spawn(x, y, vx, vy, size, life, drag, grav, kind) {
    if (np >= MAXP) return;
    const o = np++ * PS;
    P[o] = x; P[o + 1] = y; P[o + 2] = vx; P[o + 3] = vy; P[o + 4] = size; P[o + 5] = 1; P[o + 6] = 1; P[o + 7] = kind;
    P[o + 8] = life; P[o + 9] = 0; P[o + 10] = drag; P[o + 11] = grav;
  }
  function stepParticles(dt) {
    for (let i = 0; i < np; i++) {
      const o = i * PS;
      const age = (P[o + 9] += dt), life = P[o + 8], kind = P[o + 7];
      let dead_ = age >= life;
      if (!dead_ && kind === 2) {                     // charge motes: pulled into the emitter, swirling
        const dx = E.x - P[o], dy = E.y - P[o + 1], d = Math.hypot(dx, dy) || 1;
        if (d < E.R * .45 || E.vis < .05) dead_ = true;
        else {
          const acc = (1800 + 2600 * E.c) * clamp(E.R / 22, .6, 2.2);
          P[o + 2] += (dx / d * acc - dy / d * acc * .32) * dt; P[o + 3] += (dy / d * acc + dx / d * acc * .32) * dt;
          const k = Math.exp(-3.2 * dt); P[o + 2] *= k; P[o + 3] *= k;
          P[o + 5] = clamp(.55 + .5 * (1 - d / (E.R * 6)), .5, 1); P[o + 6] = Math.min(1, age * 5) * clamp(d / (E.R * 1.2), 0, 1);
        }
      } else if (!dead_) {
        const k = Math.exp(-P[o + 10] * dt); P[o + 2] *= k; P[o + 3] = P[o + 3] * k + P[o + 11] * dt;
        const u = age / life;
        if (kind === 1) { P[o + 2] += (Math.random() - .5) * 90 * dt; P[o + 5] = (1 - u) * (.82 + .18 * Math.random()); P[o + 6] = Math.pow(1 - u, .7); }
        else { P[o + 5] = Math.pow(1 - u, 1.6); P[o + 6] = Math.pow(1 - u, .55); }
      }
      if (dead_) { const l = (--np) * PS; if (l !== o) P.copyWithin(o, l, l + PS); i--; continue; }
      P[o] += P[o + 2] * dt; P[o + 1] += P[o + 3] * dt;
    }
  }
  function burst(x, y, power, R, scale) {
    const s = Math.min(W, H) / 900 * scale;
    const n = Math.round((mobile() ? 130 : 240) * (reduced ? .4 : 1) * (.55 + .45 * power));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (260 + 1700 * Math.pow(Math.random(), 1.7)) * s * (.6 + .4 * power);
      spawn(x + Math.cos(a) * R * .5, y + Math.sin(a) * R * .5, Math.cos(a) * sp, Math.sin(a) * sp, .9 + Math.random() * 1.5, .45 + Math.random() * 1.1, 1.6 + Math.random() * 2, 30 + Math.random() * 90, 0);
    }
    const nw = Math.round(n * .16);
    for (let i = 0; i < nw; i++) {
      const a = Math.random() * TAU, sp = (140 + 720 * Math.random()) * s;
      spawn(x + Math.cos(a) * R * .4, y + Math.sin(a) * R * .4, Math.cos(a) * sp, Math.sin(a) * sp - 120 * s, 1.1 + Math.random() * 1.3, 1 + Math.random() * 1.6, 1.4 + Math.random(), 260 + Math.random() * 260, 1);
    }
  }

  /* ---------- steam ---------- */
  function puff(x, y, R, k = 1) {
    if (ns >= MAXS) return;
    const o = ns++ * SS, s = clamp(R / 22, .7, 3.5);
    S[o] = x + (Math.random() - .5) * R * .6; S[o + 1] = y + (Math.random() - .5) * R * .4;
    S[o + 2] = (Math.random() - .5) * 24 * s; S[o + 3] = -(26 + Math.random() * 46) * s;
    S[o + 4] = R * (.8 + Math.random() * .4); S[o + 5] = R * (3 + Math.random() * 1.8);
    S[o + 6] = 1.7 + Math.random() * 1.3; S[o + 7] = 0; S[o + 8] = Math.random() * 50; S[o + 9] = (.62 + Math.random() * .25) * k; S[o + 10] = (Math.random() - .5) * .5;
  }
  function stepSteam(dt) {
    for (let i = 0; i < ns; i++) {
      const o = i * SS;
      if ((S[o + 7] += dt) >= S[o + 6]) { const l = (--ns) * SS; if (l !== o) S.copyWithin(o, l, l + SS); i--; continue; }
      S[o + 2] += Math.sin(T * 1.7 + S[o + 8]) * 14 * dt; S[o + 3] *= Math.exp(-.35 * dt);
      S[o] += S[o + 2] * dt; S[o + 1] += S[o + 3] * dt;
    }
  }

  /* ---------- blasts ---------- */
  const ringR = (b, t, Tt) => { const u = clamp(t / Tt, 0, 1); return b.R * .6 + (b.maxR - b.R * .6) * (1 - Math.pow(1 - u, 2.6)); };
  const timeTo = (b, d) => { const f = clamp((d - b.R * .6) / Math.max(1, b.maxR - b.R * .6), 0, .999); return (1 - Math.pow(1 - f, 1 / 2.6)) * SHOCK_T; };
  function fire(x, y, power, src, em) {
    if (T - lastFire < .42) return false;
    lastFire = T; coolT = .55; fullT = 0;
    if (chargeSnd) { chargeSnd.stop(70); chargeSnd = null; }
    if (heroSnd) { heroSnd.stop(70); heroSnd = null; }
    em.c = 0; em.fl = 1; em.heat = 0; em.ready = 0;
    const pan = clamp((x / Math.max(1, W)) * 2 - 1, -1, 1) * .45;
    host.sfx('repulsor-blast', { vol: .6 + .4 * power, rate: 1.04 - .08 * power + Math.random() * .04, pan });
    host.flash('#cfe9ff', .5 * (.65 + .35 * power));
    host.shake(18 * (.55 + .45 * power), 520);
    if (src === 'hero') host.heroPulse();
    const maxR = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) * 1.12;
    const b = { x, y, t: 0, power, R: em.R, maxR, seed: Math.random() * 90, src, steamAcc: 0, em };
    blasts.push(b); if (blasts.length > 3) blasts.shift();
    burst(x, y, power, em.R, src === 'hero' ? 1.15 : 1);
    knock(b);
    restoreHint();
    return true;
  }
  function knock(b) {
    if (reduced || !canAdd) return;
    let blocks = [];
    try { blocks = host.textBlocks() || []; } catch { blocks = []; }
    const diag = Math.hypot(W, H);
    for (const el of blocks) {
      if (!el || !el.animate || el.closest?.('.em-pill')) continue;
      const r = el.getBoundingClientRect(); if (!r.width) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = cx - b.x, dy = cy - b.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      const A = 15 * b.power * clamp(1.25 - d / diag, .3, 1);
      const kf = [];
      for (let i = 0; i <= 16; i++) { const t = i / 16 * .95, s = Math.exp(-t * 6.2) * Math.sin(t * 21); kf.push({ transform: `translate(${(dx * A * s).toFixed(2)}px,${(dy * A * s).toFixed(2)}px)` }); }
      try { anims.push(el.animate(kf, { duration: 950, delay: timeTo(b, d) * 1000, easing: 'linear', composite: 'add' })); } catch {}
    }
    if (anims.length > 60) anims.splice(0, anims.length - 60);
  }

  /* ---------- unibeam ---------- */
  function startBeam(rx, ry) {
    const dx = E.x - rx, dy = E.y - ry, d = Math.hypot(dx, dy) || 1;
    beam = { t: 0, end: -1, dx: d > 4 ? dx / d : 0, dy: d > 4 ? dy / d : -1, head: 0, shakeT: 0, w: 0, len: 0 };
    if (chargeSnd) { chargeSnd.stop(120); chargeSnd = null; }
    host.sfx('repulsor-blast', { vol: .85, rate: .7 });
    beamSnd = host.sfx('repulsor-charge', { vol: .5, rate: 1.85, loop: true, offset: .25 });
    host.flash('#cfe9ff', .35, 320); host.shake(12, 520); host.heroPulse();
    restoreHint();
  }
  function endBeam(blast) {
    if (!beam || beam.end >= 0) return;
    beam.end = beam.t;
    if (beamSnd) { beamSnd.stop(380); beamSnd = null; }
    E.c = 0; fullT = 0; coolT = .65; armT = 0;
    const h = host.hero(), rs = h.s;
    for (let i = 0; i < 5; i++) puff(h.x - rs * .05, h.y - rs * .014, rs * .07, .8);
    for (let i = 0; i < 4; i++) puff(E.x, E.y, E.R, .9);
    if (blast) { lastFire = -9; fire(E.x, E.y, 1, 'hand', E); }
  }

  /* ---------- hint (only while the unibeam is one hold away) ---------- */
  function setHint(t) { try { host.hint(t); hintSet = t; } catch {} }
  function restoreHint() {
    if (hintSet == null) return;
    hintSet = null;
    try { const touch = matchMedia('(hover: none)').matches; host.hint(lastSrc === 'hand' ? HINT.hand : touch ? HINT.touch : HINT.pointer); } catch {}
  }

  /* ---------- pointer over the backdrop (for the idle reticle) ---------- */
  let overT = -9, overV = false;
  function overArt(x, y) {
    if (T - overT < .12) return overV; overT = T;
    try { const el = document.elementFromPoint(x, y); overV = !!(el && el.closest('#art') && !el.closest('.art-cap,button,a')); } catch { overV = false; }
    return overV;
  }

  /* ---------- input ---------- */
  function updateInput(dt, inp, rx, ry, rs) {
    const isHand = inp.src === 'hand', isPtr = inp.src === 'pointer';
    const open = isHand && inp.pose === 'open';
    const pdown = isPtr && !!inp.down;
    if (isHand || isPtr) lastSrc = inp.src;
    let tx = E.x, ty = E.y, tR = E.R, tv = 0;
    if (isHand) { tx = inp.x; ty = inp.y; tR = clamp(inp.palm || 90, 30, 420) * .24; tv = open || beam || snap ? 1 : 0; E.idle = 1; }
    else if (isPtr) { tx = inp.x; ty = inp.y; tR = ptrR(); tv = pdown || snap ? 1 : overArt(inp.x, inp.y) ? .5 : 0; E.idle = pdown ? 1 : .55; }
    if (snap) { tx = snap.x; ty = snap.y; }
    if (!E.init || E.vis < .015) { E.x = tx; E.y = ty; E.R = tR; E.init = true; }
    else { const k = 1 - Math.exp(-dt * (isPtr ? 38 : 20)); E.x += (tx - E.x) * k; E.y += (ty - E.y) * k; E.R += (tR - E.R) * (1 - Math.exp(-dt * 8)); }
    E.vis += (tv - E.vis) * (1 - Math.exp(-dt * (tv > E.vis ? 11 : 4.5)));

    armT = open ? armT + dt : 0;
    coolT = Math.max(0, coolT - dt);
    const holding = (open && armT > .28) || pdown;
    if (snap) {                                          // a push without a charge: a short, sharp charge first
      snap.t += dt; E.c = Math.max(E.c, Math.min(1, snap.t / .14));
      if (snap.t >= .14) { const s = snap; snap = null; fire(E.x, E.y, s.power, 'hand', E); }
    } else if (beam) {
      if (beam.end < 0) {
        const still = isHand ? open : pdown;
        if (!still) { lostT += dt; if (lostT > (isHand ? .22 : 0)) endBeam(false); } else lostT = 0;
      }
    } else if (holding && coolT <= 0) {
      if (E.c <= .001 && !chargeSnd) chargeSnd = host.sfx('repulsor-charge', { vol: .8, rate: .9 });
      E.c = Math.min(1, E.c + dt / CHARGE_S);
      if (chargeSnd) chargeSnd.rate(.9 + .55 * E.c);
      if (E.c >= 1) {
        fullT += dt;
        if (hintSet == null && fullT > .35) setHint(isHand ? 'Push to fire · hold for the unibeam' : 'Release to fire · keep holding for the unibeam');
        if (fullT > 2) startBeam(rx, ry);
      }
    } else {
      fullT = 0;
      if (E.c > 0) { E.c = Math.max(0, E.c - dt * 2.2); if (chargeSnd) chargeSnd.rate(.9 + .55 * E.c); }
      if (E.c <= 0 && chargeSnd) { chargeSnd.stop(220); chargeSnd = null; }
      if (E.c <= 0) restoreHint();
    }
    if (ptrWas && !pdown) {                               // pointer released: fire (or end the unibeam)
      if (beam) endBeam(false);
      else if (coolT <= 0 && !snap) fire(E.x, E.y, Math.max(E.c, .45), 'ptr', E);
    }
    ptrWas = pdown;
    E.ready = E.c >= 1 && !beam ? Math.min(1, E.ready + dt * 4) : Math.max(0, E.ready - dt * 6);
  }

  function stepEmitter(em, dt) {
    em.fl = Math.max(0, em.fl - dt * (em.fl > .5 ? 5 : 3));
    em.heat += (Math.max(em.c, em.fl * .6) - em.heat) * (1 - Math.exp(-dt * 6));
    const c2 = em.c * em.c, rm = reduced ? .5 : 1;
    em.rot[0] += (.05 + .95 * c2) * dt * rm; em.rot[1] -= (.03 + .62 * c2) * dt * rm;
    em.rot[2] += (.02 + .46 * c2) * dt * rm; em.rot[3] -= (.012 + .26 * c2) * dt * rm;
    for (let i = 0; i < 4; i++) em.rot[i] -= Math.floor(em.rot[i]);
  }

  /* ---------- drawing helpers ---------- */
  function Q(k, cx, cy, axx, axy, ayx, ayy, a0, a1, a2, a3, b0, b1, b2, b3, d0, d1, d2, d3) {
    gl.uniform1i(U.k, k); gl.uniform2f(U.c, cx, cy); gl.uniform2f(U.ax, axx, axy); gl.uniform2f(U.ay, ayx, ayy);
    gl.uniform4f(U.a, a0, a1, a2, a3); gl.uniform4f(U.b, b0, b1, b2, b3); gl.uniform4f(U.d, d0, d1, d2, d3);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const vis = (x, y, h) => x + h > 0 && x - h < W && y + h > 0 && y - h < H;
  function drawEmitter(em) {
    if (em.vis < .01 && em.fl < .01) return;
    const h = em.R * (3.4 + 7 * em.c * em.c + 9 * em.fl);
    if (!vis(em.x, em.y, h)) return;
    Q(1, em.x, em.y, h, 0, 0, h, em.R, em.c, Math.max(em.vis, em.fl), em.fl, em.rot[0], em.rot[1], em.rot[2], em.rot[3], em.heat, em.ready, em.idle, 0);
    if (em.c > .5 || em.fl > .05) {                        // anamorphic streak through a charged / firing emitter
      const k = Math.max((em.c - .5) * 2 * .13 * em.vis, em.fl * .7), L = em.R * (7 + 22 * em.fl);
      Q(4, em.x, em.y, L, 0, 0, em.R * .8, em.R * .07 + .8, L, k, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    }
  }

  /* ---------- frame ---------- */
  function frame(dt, input) {
    if (dead) return;
    dt = Math.min(Math.max(+dt || 0, 0), .05);
    T += dt; W = host.W; H = host.H;
    gA = closing ? Math.max(0, gA - dt / .38) : Math.min(1, gA + dt / .8);
    const hero = host.hero(), rs = hero.s || Math.min(W, H) * .5;
    const rx = hero.x - rs * .05, ry = hero.y - rs * .014;

    if (!closing) updateInput(dt, input, rx, ry, rs);
    else { E.vis = Math.max(0, E.vis - dt * 3); E.c = Math.max(0, E.c - dt * 3); }

    // the button: the reactor charges in a beat, then blasts
    if (heroSeq) {
      heroSeq.t += dt; HE.x = rx; HE.y = ry; HE.R = rs * .085; HE.vis = 1; HE.idle = 1;
      HE.c = Math.min(1, heroSeq.t / .24);
      if (heroSeq.t >= .24 && fire(rx, ry, 1, 'hero', HE)) heroSeq = null;
      else if (heroSeq.t > 1.2) heroSeq = null;
    } else { HE.x = rx; HE.y = ry; HE.R = rs * .085; HE.vis = Math.max(0, HE.vis - dt * 1.6); HE.c = Math.max(0, HE.c - dt * 4); }
    stepEmitter(E, dt); stepEmitter(HE, dt);

    // charge motes drawn into the palm
    if (E.c > .02 && E.vis > .3 && !beam && !closing) {
      E.mAcc = (E.mAcc || 0) + dt * (mobile() ? 50 : 90) * E.c * (reduced ? .4 : 1);
      while (E.mAcc >= 1) {
        E.mAcc -= 1;
        const a = Math.random() * TAU, d = E.R * (3 + Math.random() * 3.5);
        spawn(E.x + Math.cos(a) * d, E.y + Math.sin(a) * d, -Math.sin(a) * 60, Math.cos(a) * 60, .7 + Math.random() * .6, 1.2, 0, 0, 2);
      }
    }

    // blasts: shock timing, steam
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i]; b.t += dt;
      if (b.t > .22 && b.t < 1.7) {
        b.steamAcc += dt * (b.t < .8 ? 9 : 4) * (reduced ? .6 : 1);
        const em = b.em, follow = em.vis > .3 && b.src !== 'hero';
        while (b.steamAcc >= 1) { b.steamAcc -= 1; puff(follow ? em.x : b.x, follow ? em.y : b.y, Math.max(b.R, 20), b.src === 'hero' ? .75 : 1); }
      }
      if (b.t > 1.9) blasts.splice(i, 1);
    }
    stepParticles(dt); stepSteam(dt);

    // unibeam
    let bw = 0, bL = 0;
    if (beam) {
      beam.t += dt;
      const dx = E.x - rx, dy = E.y - ry, d = Math.hypot(dx, dy);
      if (d > rs * .22) { const k = 1 - Math.exp(-dt * 9); beam.dx += (dx / d - beam.dx) * k; beam.dy += (dy / d - beam.dy) * k; const n = Math.hypot(beam.dx, beam.dy) || 1; beam.dx /= n; beam.dy /= n; }
      const ex = beam.dx > 1e-4 ? (W - rx) / beam.dx : beam.dx < -1e-4 ? -rx / beam.dx : 1e6;
      const ey = beam.dy > 1e-4 ? (H - ry) / beam.dy : beam.dy < -1e-4 ? -ry / beam.dy : 1e6;
      const Lmax = Math.max(40, Math.min(ex, ey)) + 60;
      beam.head = Math.min(Lmax, beam.head + dt * 5200);
      let wk = Math.min(1, beam.t / .1);
      if (beam.end >= 0) { const u = (beam.t - beam.end) / .32; if (u >= 1) { beam = null; } else wk *= (1 - u) * (1 - u); }
      if (beam) {
        bw = clamp(rs * .07, 18, 62) * wk * (1 + .06 * Math.sin(T * 31) + .04 * Math.sin(T * 53.7));
        bL = beam.head; beam.w = bw; beam.len = bL;
        if (beam.end < 0) {
          if (beam.t > 6) endBeam(false);
          beam.shakeT -= dt; if (beam.shakeT <= 0) { beam.shakeT = .11; host.shake(4.5, 170); }
          const along = (E.x - rx) * beam.dx + (E.y - ry) * beam.dy;   // sparks where the beam passes the palm
          if (along > 0 && along < bL) {
            const px = rx + beam.dx * along, py = ry + beam.dy * along;
            for (let i = 0; i < (mobile() ? 2 : 4); i++) {
              const a = Math.atan2(beam.dy, beam.dx) + (Math.random() - .5) * 2.4, sp = 300 + Math.random() * 900;
              spawn(px, py, Math.cos(a) * sp, Math.sin(a) * sp, .7 + Math.random(), .25 + Math.random() * .4, 3, 60, 3);
            }
          }
          if (Math.random() < dt * 30) { const u = Math.random() * bL, a = Math.random() * TAU, sp = 80 + Math.random() * 260; spawn(rx + beam.dx * u, ry + beam.dy * u, Math.cos(a) * sp, Math.sin(a) * sp - 40, .8, .5 + Math.random() * .5, 2, -40, 0); }
        }
      }
    }

    // page refraction (backdrop) layers
    let sb = null; for (const b of blasts) if (b.t < SHOCK_T && (!sb || b.t < sb.t)) sb = b;
    if (sb && !closing) dist.shock(sb.x, sb.y, ringR(sb, sb.t, SHOCK_T), (reduced ? 22 : 62) * sb.power * Math.pow(1 - sb.t / SHOCK_T, 1.3), W, H);
    else dist.shock(0, 0, 0, 0, W, H);

    // reactor breathing (and drawing power while the palm charges)
    breath = .5 - .5 * Math.cos(T * TAU / 3.6);
    drawK += ((beam ? 1.6 : E.c * E.vis * .8) - drawK) * (1 - Math.exp(-dt * 6));

    if (!gl || lost) return;
    draw(rx, ry, rs, bw, bL, dt);
  }

  function draw(rx, ry, rs, bw, bL, dt) {
    const dpw = cv.width, dph = cv.height;
    gl.viewport(0, 0, dpw, dph); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (gA <= .001) return;
    gl.useProgram(qp); gl.bindVertexArray(vaoQ);
    gl.uniform2f(U.res, W, H); gl.uniform1f(U.t, T); gl.uniform1f(U.g, gA);

    // steam (premultiplied over)
    if (ns) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (let i = 0; i < ns; i++) {
        const o = i * SS, u = S[o + 7] / S[o + 6];
        const r = S[o + 4] + (S[o + 5] - S[o + 4]) * (1 - Math.pow(1 - u, 1.8));
        const al = S[o + 9] * Math.min(1, u * 10) * Math.pow(1 - u, 1.25);
        if (!vis(S[o], S[o + 1], r)) continue;
        Q(7, S[o], S[o + 1], r, 0, 0, r, r, al, S[o + 8], S[o + 7], 0, 0, 0, 0, S[o + 10] * S[o + 7], 0, 0, 0);
      }
    }
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);

    // the arc reactor: breathing, drawing power, firing
    {
      const I = (.2 + .16 * breath) + .3 * drawK + 1.6 * HE.fl + .6 * HE.c;
      const R = rs * (.06 + .01 * breath + .012 * drawK);
      const h = R * 6.2;
      Q(0, rx, ry, h, 0, 0, h, R, I, .55 + .35 * drawK, .3 + drawK, rs * .176, .05 + .05 * breath + .25 * drawK, rs * .012, 0, 0, 0, 0, 0);
    }

    // unibeam
    if (beam && bw > .5) {
      const hl = bL * .5, cx = rx + beam.dx * hl, cy = ry + beam.dy * hl, hw = bw * 3;
      const fadeHead = beam.head >= bL - 1 && bL < 1e5 ? .05 : .2;
      Q(6, cx, cy, beam.dx * hl, beam.dy * hl, -beam.dy * hw, beam.dx * hw, Math.min(1, beam.t / .08) * 1.1, bL, bw, fadeHead, T, 0, 0, 0, 0, 0, 0, 0);
      const fr = bw * 1.3;                                  // the reactor blazing at the source
      Q(0, rx, ry, fr * 7, 0, 0, fr * 7, fr, 1.6, 1.1, 1, 0, 0, 1, 0, 0, 0, 0, 0);
      Q(4, rx, ry, fr * 14, 0, 0, fr * 3, fr * .2 + 1.5, fr * 14, .9, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      const along = (E.x - rx) * beam.dx + (E.y - ry) * beam.dy;   // a hot ring where it passes the palm
      if (along > 0 && along < bL) Q(0, rx + beam.dx * along, ry + beam.dy * along, bw * 4, 0, 0, bw * 4, bw * .7, .9, .9, 0, 0, 0, 1, 0, 0, 0, 0, 0);
    }

    // emitters
    drawEmitter(HE); drawEmitter(E);

    // blasts
    for (const b of blasts) {
      const t = b.t, pw = b.power, big = Math.max(W, H);
      if (t < .42) {                                        // the blast toward the viewer
        const Rb = b.R * 1.2 + big * .5 * pw * (1 - Math.exp(-t * 13));
        const I = pw * (t < .025 ? t / .025 : Math.exp(-(t - .025) * 8.5)) * 1.25;
        Q(3, b.x, b.y, Rb * 2.6, 0, 0, Rb * 2.6, Rb, I, pw, b.seed, 0, 0, 0, 0, 0, 0, 0, 0);
      }
      if (t < SHOCK_T) {                                    // main shock ring
        const Rs = ringR(b, t, SHOCK_T), u = t / SHOCK_T;
        const w = 2.2 + Rs * .011, ch = .8 + Rs * .0035, I = pw * Math.pow(1 - u, 1.25) * (reduced ? .6 : 1) * Math.min(1, t / .03);
        const h = Rs + w * 16 + ch;
        Q(2, b.x, b.y, h, 0, 0, h, Rs, w, I, ch, b.seed, .5 * (1 - u), 0, 0, 0, 0, 0, 0);
      }
      const t2 = t - .075, T2 = 1.2;
      if (t2 > 0 && t2 < T2) {                              // a slower echo ring
        const Rs = ringR(b, t2, T2) * .82, u = t2 / T2;
        const w = 2 + Rs * .02, I = pw * .38 * Math.pow(1 - u, 1.6);
        const h = Rs + w * 16;
        Q(2, b.x, b.y, h, 0, 0, h, Rs, w, I, .5, b.seed + 7, .2 * (1 - u), 0, 0, 0, 0, 0, 0);
      }
      if (t < .6) {                                         // anamorphic flare + lens ghosts
        const I = pw * Math.exp(-t * 6.5) * (t < .02 ? t / .02 : 1);
        const L = W * .62;
        Q(4, b.x, b.y, L, 0, 0, 30, 3.2, L, I * 1.4, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        const cx = W / 2, cy = H / 2, gx = cx - b.x, gy = cy - b.y;
        const G = [[.55, .05, .9], [1.35, .03, .55], [1.75, .07, .7], [2.3, .045, 1.1]];
        for (let i = 0; i < 4; i++) {
          const g = G[i], px = b.x + gx * g[0], py = b.y + gy * g[0], R = Math.min(W, H) * g[1] * (1 + t * 1.2);
          Q(5, px, py, R * 1.2, 0, 0, R * 1.2, R, I * .22 * g[2], 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        }
      }
    }

    // particles
    if (np) {
      for (let i = 0; i < np; i++) {
        const o = i * PS, j = i * 8;
        IB[j] = P[o]; IB[j + 1] = P[o + 1]; IB[j + 2] = P[o + 2]; IB[j + 3] = P[o + 3];
        IB[j + 4] = P[o + 4]; IB[j + 5] = P[o + 5]; IB[j + 6] = P[o + 6]; IB[j + 7] = P[o + 7];
      }
      gl.useProgram(pp); gl.bindVertexArray(vaoP);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufI); gl.bufferSubData(gl.ARRAY_BUFFER, 0, IB, 0, np * 8);
      gl.uniform2f(UP.res, W, H); gl.uniform1f(UP.sh, reduced ? 1 / 120 : 1 / 45); gl.uniform1f(UP.g, gA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, np);
    }
    gl.bindVertexArray(null);
  }

  function stopSounds(ms = 160) {
    if (chargeSnd) { chargeSnd.stop(ms); chargeSnd = null; }
    if (heroSnd) { heroSnd.stop(ms); heroSnd = null; }
    if (beamSnd) { beamSnd.stop(ms); beamSnd = null; }
  }

  return {
    frame,
    event(ev) {
      if (closing || !ev) return false;
      switch (ev.type) {
        case 'push': {
          if (beam && beam.end < 0) { endBeam(true); return true; }
          if (T - lastFire < .42 || snap) return true;
          const x = Number.isFinite(ev.x) ? ev.x : E.x, y = Number.isFinite(ev.y) ? ev.y : E.y;
          if (!E.init || E.vis < .05) { E.x = x; E.y = y; E.init = true; }
          if (E.c < .35) snap = { t: E.c * .14, x, y, power: Math.max(.7, E.c) };
          else fire(E.x, E.y, Math.max(E.c, .55), 'hand', E);
          return true;
        }
        case 'tap': case 'hold': case 'holdend': return true;
        case 'throw': return ev.src === 'pointer';
        default: return false;
      }
    },
    trigger() {
      if (closing) return;
      if (beam && beam.end < 0) { endBeam(true); return; }
      if (heroSeq) return;
      heroSeq = { t: 0 };
      heroSnd = host.sfx('repulsor-charge', { vol: .7, rate: 1.6, offset: .35 });
    },
    resize() {},
    release() {
      closing = true;
      stopSounds(300); snap = null; heroSeq = null;
      if (beam) beam.end = beam.end < 0 ? beam.t : beam.end;
      dist.hide(); restoreHint();
      return 450;
    },
    destroy() {
      if (dead) return; dead = true;
      stopSounds(60);
      anims.forEach((a) => { try { a.cancel(); } catch {} }); anims.length = 0;
      restoreHint();
      dist.destroy();
      cv.removeEventListener('webglcontextlost', onLost);
      if (gl) {
        try {
          if (bufC) gl.deleteBuffer(bufC); if (bufI) gl.deleteBuffer(bufI);
          if (vaoQ) gl.deleteVertexArray(vaoQ); if (vaoP) gl.deleteVertexArray(vaoP);
          if (qp) gl.deleteProgram(qp); if (pp) gl.deleteProgram(pp);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {}
        gl = null;
      }
      cv.remove();
    },
  };
}

/* ------------------------------------------------------------------ page refraction ------------------------------------------------------------------ */
// Chromium renders SVG filters in backdrop-filter, so the shock ring truly displaces the page behind it while it travels
// (the layer exists only for those ~0.9 s). Other engines get a bright blur band riding the ring instead.
function makeDistort(host, uid) {
  const ua = navigator.userAgent || '';
  const svgOK = /Chrome\/|Chromium\//.test(ua) && !/Firefox\//.test(ua) && typeof CSS !== 'undefined' && !!CSS.supports?.('backdrop-filter', 'url(#a)');
  const box = host.dom('over');
  box.innerHTML = (svgOK ? `<svg width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true"><defs>
<filter id="${uid}s" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
<feFlood flood-color="rgb(128,128,128)" result="f"/><feImage href="${ringMap()}" x="0" y="0" width="10" height="10" preserveAspectRatio="none" result="m"/>
<feMerge result="d"><feMergeNode in="f"/><feMergeNode in="m"/></feMerge>
<feDisplacementMap in="SourceGraphic" in2="d" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter></defs></svg>` : '') + '<div></div>';
  const sDiv = box.querySelector(':scope > div');
  sDiv.style.cssText = 'position:absolute;left:0;top:0;display:none;pointer-events:none;' + (svgOK ? `backdrop-filter:url(#${uid}s);`
    : 'width:100%;height:100%;-webkit-backdrop-filter:blur(3px) brightness(1.35) saturate(1.4);backdrop-filter:blur(3px) brightness(1.35) saturate(1.4);');
  const sImg = svgOK ? box.querySelector('feImage') : null, sDisp = svgOK ? box.querySelector('feDisplacementMap') : null;
  let on = false;
  const show = (v) => { if (v !== on) { on = v; sDiv.style.display = v ? 'block' : 'none'; } };
  return {
    shock(x, y, Rs, st, W, H) {
      if (!(st > .6 && Rs > 2)) { show(false); return; }
      if (svgOK) {
        const Rm = Rs / .85 + 2;
        const L = Math.max(0, Math.floor(x - Rm)), Tp = Math.max(0, Math.floor(y - Rm)), Rr = Math.min(W, Math.ceil(x + Rm)), Bt = Math.min(H, Math.ceil(y + Rm));
        if (Rr - L < 2 || Bt - Tp < 2) { show(false); return; }
        sDiv.style.left = L + 'px'; sDiv.style.top = Tp + 'px'; sDiv.style.width = (Rr - L) + 'px'; sDiv.style.height = (Bt - Tp) + 'px';
        sImg.setAttribute('x', (x - Rm - L).toFixed(1)); sImg.setAttribute('y', (y - Rm - Tp).toFixed(1));
        sImg.setAttribute('width', (Rm * 2).toFixed(1)); sImg.setAttribute('height', (Rm * 2).toFixed(1));
        sDisp.setAttribute('scale', st.toFixed(1));
      } else {
        const w = 6 + Rs * .05, a = clamp(st / 60, 0, 1).toFixed(2);
        const m = `radial-gradient(circle at ${x.toFixed(0)}px ${y.toFixed(0)}px,transparent ${Math.max(0, Rs - w * 2.5).toFixed(0)}px,rgba(0,0,0,${a}) ${Rs.toFixed(0)}px,transparent ${(Rs + w).toFixed(0)}px)`;
        sDiv.style.webkitMaskImage = m; sDiv.style.maskImage = m;
      }
      show(true);
    },
    hide() { show(false); },
    destroy() { box.replaceChildren(); box.remove(); },
  };
}

// a radial displacement map: a lens-like ridge near the rim (derivative of a gaussian), neutral grey elsewhere
function ringMap(n = 256) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), im = g.createImageData(n, n), d = im.data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + .5) / n * 2 - 1, v = (y + .5) / n * 2 - 1, r = Math.hypot(u, v), i = (y * n + x) * 4;
    const k = (r - .85) / .075;
    let s = -k * Math.exp(-k * k) * 2.33 * (1 - clamp((r - .97) / .03, 0, 1));
    const nx = r > 1e-4 ? u / r : 0, ny = r > 1e-4 ? v / r : 0;
    d[i] = Math.round(128 + 127 * nx * s); d[i + 1] = Math.round(128 + 127 * ny * s); d[i + 2] = 128; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL('image/png');
}
