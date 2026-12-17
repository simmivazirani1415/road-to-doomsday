// Road to Doomsday v5 power: "The X" (Logan, 2017). Logan's grave marker: the wooden cross Laura tips into an X.
//
// A farewell, not a fight. Idle: dusk. A warm low sun glows behind the marker (on the 'under' layer, so the viewer's
// own blur softens it), golden haze and faint light shafts drift over it, embers and dust motes ride a soft wind.
// Main action: draw an X (two diagonal strokes, by hand or by dragging; two taps; or the "Lay to rest" button).
// Each stroke burns into the screen as a brand of ember light along the marker's own bars. When the X completes it
// blooms, holds, then the wind picks up: the brand burns away from its upwind edge into embers and petal-like ash
// that stream across the screen, the light goes golden, the line is said, and the dusk settles back to calm.
// A clench pops three faint claw-glints at the knuckles, and arms the next diagonal stroke to lay the whole X.
//
// One WebGL2 'over' canvas (a full-screen dusk + brand pass, then instanced particles), one small 2D 'under' canvas.
// Everything is written as premultiplied light (alpha = brightest channel), so it composites like a screen blend.

const QUOTE = 'So this is what it feels like.';
const CX = -0.0357, CY = -0.0882;          // where the two bars cross, from the hero centre, in hero.s units
const BARS = [                              // unit direction, then reach back / forward from the crossing (hero.s units)
  [0.588, 0.809, 0.437, 0.664],             // A "\": the long post, top-left to bottom-right
  [0.806, -0.592, 0.402, 0.449],            // B "/": the crossbar, bottom-left to top-right
];
const BRAND_K = 1.24;                       // the brand of light reaches a little past the wood

const HEAT = `vec3 heat(float t){ t=clamp(t,0.,1.2);
  vec3 c=mix(vec3(.32,.025,.0),vec3(1.,.30,.035),smoothstep(0.,.42,t));
  c=mix(c,vec3(1.,.64,.22),smoothstep(.38,.72,t));
  return mix(c,vec3(1.,.94,.82),smoothstep(.72,1.05,t)); }`;

const VS_FULL = `#version 300 es
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); gl_Position=vec4(p*2.-1.,0.,1.); }`;

const FS_FULL = `#version 300 es
precision highp float;
uniform vec2 u_res; uniform float u_dpr;
uniform vec4 u_hero;   // crossing x, y (css px), hero size s, time
uniform vec4 u_env;    // level, gold, wind, bloom
uniform vec4 u_sa[2];  // stroke ends: a.xy, b.xy (css px)
uniform vec4 u_sp[2];  // progress, heat, dissolve, -
uniform vec4 u_gh;     // ghost hint: stroke, position, intensity, -
uniform vec2 u_wd;     // wind direction
uniform vec2 u_off;    // haze drift
out vec4 o;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y); }
${HEAT}
vec3 brand(int i, vec2 p, float T, float s, float W){
  vec4 sp=u_sp[i];
  vec2 a=u_sa[i].xy, ba=u_sa[i].zw-a; float L2=max(dot(ba,ba),1.), L=sqrt(L2);
  vec2 pa=p-a; float hr=dot(pa,ba)/L2;
  vec3 col=vec3(0.);
  if(sp.y>.002 && sp.x>0.){
    float h=clamp(hr,0.,sp.x); vec2 q=pa-ba*h; float d=length(q);
    float par=dot(q,u_wd), per=dot(q,vec2(-u_wd.y,u_wd.x));
    float dg=length(vec2(par/(1.+u_env.z*5.*step(0.,par)),per));      // the glow smears downwind
    float al=h*L, fi=float(i);
    float n1=vn(vec2(al/(s*.035)+fi*17.,T*1.6)), n2=vn(vec2(al/(s*.009),T*.7+fi*3.));
    float e=min(h,1.-h), w=W*(.35+.65*smoothstep(0.,.09,e));          // tapered, burning ends
    float xr=clamp((p.x-u_hero.x)/(s*1.3)+.5,0.,1.);                      // burns away from the upwind (left) side
    float m=.42*vn(vec2(al/(s*.06),fi*9.))+.58*xr, thr=sp.z*1.2-.1;
    float alive=sp.z>0.?smoothstep(thr,thr+.07,m):1.;
    float fq=(m-thr-.02)/.03; float front=sp.z>0.?exp(-fq*fq):0.;
    float tH=sp.y*(.72+.38*n1);
    float core=exp(-(d*d)/(w*w)), gN=exp(-dg/(w*3.2)), gW=exp(-dg/(s*.06));
    col+=heat(tH*1.08)*core*(.75+.5*n2)*1.5*alive;
    col+=heat(tH*.78)*gN*.6*alive;
    col+=heat(tH*.55)*gW*.3*(.25+.75*alive)*sp.y;
    col+=vec3(1.,.42,.08)*front*exp(-d/(w*1.6))*1.4*sp.y;
    if(sp.x<1.){ float hd=length(p-(a+ba*sp.x)); col+=heat(1.)*(exp(-hd/(w*1.8))*1.3+exp(-hd/(s*.05))*.45)*sp.y; }
  }
  if(u_gh.z>0. && abs(u_gh.x-float(i))<.5){                               // a faint spark tracing the bar: "draw me"
    float pos=u_gh.y, h=clamp(hr,max(0.,pos-.3),pos); float dd=length(pa-ba*h), tr=smoothstep(pos-.3,pos,h);
    col+=vec3(1.,.62,.28)*exp(-(dd*dd)/(W*W*1.2))*tr*tr*.5*u_gh.z;
    float hd=length(p-(a+ba*pos)); col+=vec3(1.,.8,.55)*(exp(-hd/(W*1.6))*.9+exp(-hd/(s*.035))*.2)*u_gh.z;
  }
  return col;
}
void main(){
  vec2 R=u_res/u_dpr, p=vec2(gl_FragCoord.x,u_res.y-gl_FragCoord.y)/u_dpr;
  float s=max(u_hero.z,1.), T=u_hero.w, gold=u_env.y;
  vec2 r=(p-u_hero.xy)/s;
  // golden-hour haze, lit most around the marker and low in the frame
  vec2 hp=p/max(s*.9,R.y*.3)+u_off;
  float hz=vn(hp)*.62+vn(hp*2.17+vec2(7.1,3.3))*.38; hz*=hz;
  float halo=exp(-dot(r-vec2(.02,.08),r-vec2(.02,.08))*1.15);
  float low=smoothstep(.15,1.,p.y/R.y);
  vec3 col=vec3(1.,.58,.28)*hz*(.035+.075*halo+.03*low)*(1.+gold*2.2);
  // low sun shafts from above-left
  vec2 dv=p-vec2(R.x*.16,-R.y*.5); float ang=atan(dv.y,dv.x), dist=length(dv)/R.y;
  float ry=vn(vec2(ang*16.,T*.06))*vn(vec2(ang*37.+2.,-T*.045+5.));
  ry=ry*ry*smoothstep(.35,1.,dist)*exp(-max(dist-.9,0.)*1.4);
  col+=vec3(1.,.7,.38)*ry*(.05+.06*halo)*(1.+gold*3.5);
  // the light goes golden; the bloom when the X completes
  col+=vec3(1.,.7,.36)*gold*(.045+.2*halo);
  float rl=length(r); col+=vec3(1.,.86,.62)*u_env.w*(exp(-rl*5.5)*.9+exp(-rl*1.6)*.16);
  float W=max(1.1,s*.0042);
  col+=brand(0,p,T,s,W)+brand(1,p,T,s,W);
  col=max(col*u_env.x+(h21(p+fract(T))-.5)/255.,0.);
  o=vec4(min(col,vec3(1.)),clamp(max(col.r,max(col.g,col.b)),0.,1.));
}`;

const VS_P = `#version 300 es
layout(location=0) in vec2 a_c;
layout(location=1) in vec4 a_p;   // x, y, vx, vy (css px)
layout(location=2) in vec4 a_q;   // size, temperature, alpha, kind
layout(location=3) in vec2 a_r;   // rotation, flip phase / seed
uniform vec2 u_R;
out vec2 v_uv; out vec4 v_q; out vec2 v_r; out float v_st;
void main(){
  float k=a_q.w, sz=a_q.x, st=1.; vec2 dir, hs;
  if(k<1.5){ float sp=length(a_p.zw); dir=sp>.001?a_p.zw/sp:vec2(1.,0.); float L=sz+min(sp*.022,sz*7.); hs=vec2(L,sz); st=L/sz; }
  else { dir=vec2(cos(a_r.x),sin(a_r.x)); hs=k<2.5?vec2(sz,sz*(.1+.48*abs(cos(a_r.y)))):(k<3.5?vec2(sz):vec2(sz,sz*.16)); }
  vec2 n=vec2(-dir.y,dir.x), pos=a_p.xy+dir*a_c.x*hs.x+n*a_c.y*hs.y, ndc=pos/u_R*2.-1.;
  gl_Position=vec4(ndc.x,-ndc.y,0.,1.);
  v_uv=a_c; v_q=a_q; v_r=a_r; v_st=st;
}`;

const FS_P = `#version 300 es
precision mediump float;
in vec2 v_uv; in vec4 v_q; in vec2 v_r; in float v_st;
uniform float u_gold, u_lv;
out vec4 o;
${HEAT}
void main(){
  float k=v_q.w, tp=v_q.y, al=v_q.z; vec2 u=v_uv; float r2=dot(u,u); vec3 c; float a;
  if(k<.5){            // ember: white-hot core, coloured halo, stretched by its own motion
    float e=1./pow(v_st,.55);
    c=(heat(tp*1.05)*exp(-r2*14.)*1.25+heat(tp*.7)*exp(-r2*3.6)*.4)*al*e; a=max(c.r,max(c.g,c.b));
  } else if(k<1.5){    // dust mote caught in the low sun
    c=vec3(1.,.86,.66)*exp(-r2*5.)*al*(1.+u_gold*1.6); a=max(c.r,max(c.g,c.b));
  } else if(k<2.5){    // ash petal: a tumbling grey flake with a smouldering rim
    float lens=(1.-u.x*u.x)-abs(u.y), body=smoothstep(0.,.12,lens), rim=body*(1.-smoothstep(.04,.3,lens));
    vec3 ash=vec3(.46,.41,.37)*(.55+.45*abs(cos(v_r.y)))*(1.+u_gold*.9);
    c=ash*body*al*.8+heat(tp)*rim*al*1.1; a=max(body*al*.85,max(c.r,max(c.g,c.b)));
  } else if(k<3.5){    // glint star
    float s=exp(-r2*40.)+(exp(-abs(u.y)*38.)*exp(-abs(u.x)*2.6)+exp(-abs(u.x)*38.)*exp(-abs(u.y)*2.6))*.55;
    c=vec3(1.,.95,.86)*s*al; a=max(c.r,max(c.g,c.b));
  } else {             // claw glint: light running along a thin blade
    float f=(1.-u.x*u.x); float s=exp(-u.y*u.y*30.)*f*f*.55, x0=tp*1.8-.9;
    s+=exp(-(u.x-x0)*(u.x-x0)*28.-u.y*u.y*45.)*1.4;
    c=vec3(.92,.95,1.)*s*al; a=max(c.r,max(c.g,c.b));
  }
  c*=u_lv; a*=u_lv;
  o=vec4(min(c,vec3(1.)),clamp(a,0.,1.));
}`;

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const env = (t, a, b, c, d) => (t <= a || t >= d ? 0 : t < b ? sstep(a, b, t) : t <= c ? 1 : 1 - sstep(c, d, t));

export default {
  name: 'The X',
  label: 'Lay to rest',
  hint: { hand: 'Draw an X in the air', pointer: 'Draw an X', touch: 'Draw an X' },
  sfx: ['slash', 'shimmer', 'whoosh'],
  vfx: [],
  create(host) {
    const RED = !!host.reduced, MOB = !!host.mobile;
    const RATE = (MOB ? 0.5 : 1) * (RED ? 0.5 : 1);
    const N = MOB ? 1400 : 3000;
    const cv = host.layer({ z: 'over' });
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    const ucv = host.layer({ z: 'under', dpr: 0.5 });
    const ux = ucv.getContext('2d');
    const sounds = [];
    const snd = (name, o) => { try { const h = host.sfx(name, o); if (h) { sounds.push(h); if (sounds.length > 16) sounds.shift(); } return h; } catch { return null; } };

    /* ---------- GL ---------- */
    let P1 = null, P2 = null, vaoF = null, vaoP = null, qb = null, ib = null, U1 = {}, U2 = {};
    const INST = new Float32Array(N * 10);
    function prog(vs, fs) {
      const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
      const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); gl.deleteShader(a); gl.deleteShader(b);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }
    let glOk = false;
    if (gl) {
      try {
        P1 = prog(VS_FULL, FS_FULL); P2 = prog(VS_P, FS_P);
        for (const n of ['u_res', 'u_dpr', 'u_hero', 'u_env', 'u_sa', 'u_sp', 'u_gh', 'u_wd', 'u_off']) U1[n] = gl.getUniformLocation(P1, n);
        for (const n of ['u_R', 'u_gold', 'u_lv']) U2[n] = gl.getUniformLocation(P2, n);
        vaoF = gl.createVertexArray();
        vaoP = gl.createVertexArray(); gl.bindVertexArray(vaoP);
        qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, INST.byteLength, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 0); gl.vertexAttribDivisor(1, 1);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 16); gl.vertexAttribDivisor(2, 1);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 40, 32); gl.vertexAttribDivisor(3, 1);
        gl.bindVertexArray(null);
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        glOk = true;
      } catch (e) { console.warn('logan power: GL setup failed', e); }
    }

    /* ---------- particles (struct of arrays, no per-frame allocation) ---------- */
    const X = new Float32Array(N), Y = new Float32Array(N), VX = new Float32Array(N), VY = new Float32Array(N);
    const AGE = new Float32Array(N).fill(1), TTL = new Float32Array(N), SZ = new Float32Array(N), TP = new Float32Array(N);
    const AL = new Float32Array(N), KD = new Float32Array(N), RO = new Float32Array(N), RV = new Float32Array(N);
    const FP = new Float32Array(N), FV = new Float32Array(N), DG = new Float32Array(N), BY = new Float32Array(N);
    const CL = new Float32Array(N), SD = new Float32Array(N);
    let cur = 0;
    function spawn(kind, x, y, vx, vy, size, temp, alpha, ttl, drag, buoy, cool) {
      for (let n = 0; n < N; n++) {
        const i = cur; cur = cur + 1 === N ? 0 : cur + 1;
        if (AGE[i] < TTL[i]) continue;
        X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy; AGE[i] = 0; TTL[i] = ttl; SZ[i] = size; TP[i] = temp; AL[i] = alpha;
        KD[i] = kind; DG[i] = drag; BY[i] = buoy; CL[i] = cool; SD[i] = Math.random();
        RO[i] = rnd(0, 6.283); RV[i] = kind === 2 ? rnd(1.5, 5) * (Math.random() < 0.5 ? -1 : 1) : 0;
        FP[i] = rnd(0, 6.283); FV[i] = kind === 2 ? rnd(2.5, 8) : 0;
        return i;
      }
      return -1;
    }

    /* ---------- state ---------- */
    let T = 0, lv = 0, releasing = false, dead = false;
    let W = host.W, H = host.H, MN = Math.min(W, H), S = MN * 0.5, KX = W / 2, KY = H / 2;
    const BE = new Float32Array(8);           // brand ends: A ax ay bx by, B ax ay bx by
    const ST = [0, 1].map(() => ({ on: false, prog: 0, heat: 0, dis: 0, flip: 0 }));
    let mode = 'idle', oneIdx = 0, oneT = 0, xT = 0, flags = {}, pend = null;
    let windE = 0, gold = 0, bloom = 0, offX = 0, offY = 0;
    let lastAct = -1e9, ghostT0 = -1, ghostNext = host.now() + 1700;
    let clenchT = -1e9, armT = -1e9, glintQ = [];
    const lastReg = [-1e9, -1e9];
    const acc = { ember: 0, mote: 0, spark0: 0, spark1: 0, dis: 0, stream: 0, petal: 0 };
    // hand tip tracking
    let hx = 0, hy = 0, ht = 0, hOk = false, hvx = 0, hvy = 0, palm = 90;
    const run = { on: false, x0: 0, y0: 0, t0: 0, x1: 0, y1: 0, t1: 0, len: 0, dx: 0, dy: 0, fast: 0 };
    const KN = new Float32Array(8); let knOk = false;
    // pointer drag
    let pDown = false, px0 = 0, py0 = 0, plx = 0, ply = 0, plen = 0;
    let underK = -1, underX = 0, underY = 0, underS = 0;

    const hintIdle = () => host.hint(null);

    function bars() {
      const m = MN * 0.035; let k = BRAND_K;
      for (const [dx, dy, back, fwd] of BARS) {
        for (const [sg, len] of [[-1, back], [1, fwd]]) {
          const ex = dx * sg * len * S, ey = dy * sg * len * S;
          if (ex > 0) k = Math.min(k, (W - m - KX) / ex); else if (ex < 0) k = Math.min(k, (m - KX) / ex);
          if (ey > 0) k = Math.min(k, (H - m - KY) / ey); else if (ey < 0) k = Math.min(k, (m - KY) / ey);
        }
      }
      k = Math.max(0.6, k);
      for (let i = 0; i < 2; i++) {
        const [dx, dy, back, fwd] = BARS[i];
        BE[i * 4] = KX - dx * back * k * S; BE[i * 4 + 1] = KY - dy * back * k * S;
        BE[i * 4 + 2] = KX + dx * fwd * k * S; BE[i * 4 + 3] = KY + dy * fwd * k * S;
      }
    }
    const pt = (i, h, flip) => { const f = flip ? 1 - h : h, o = i * 4; return [BE[o] + (BE[o + 2] - BE[o]) * f, BE[o + 1] + (BE[o + 3] - BE[o + 1]) * f]; };

    /* ---------- the moves ---------- */
    function ignite(i, flip) {
      const now = host.now(), S0 = ST[i];
      if (mode === 'x') return;
      if (mode === 'one' && i === oneIdx && S0.on) { S0.heat = 1; oneT = now; return; } // the same stroke again: rekindle it
      S0.on = true; S0.prog = 0; S0.heat = 1; S0.dis = 0; S0.flip = flip ? 1 : 0;
      const [sx, sy] = pt(i, 0, S0.flip), pan = clamp((sx / W - 0.5) * 1.2, -0.8, 0.8);
      snd('slash', { vol: 0.14, rate: 0.62, pan });
      setTimeout(() => { if (!dead) snd('shimmer', { vol: 0.3, rate: i ? 0.84 : 0.76, pan }); }, 70);
      for (let n = 0; n < 26 * RATE + 6; n++) { const a = rnd(0, 6.283), v = rnd(0.05, 0.22) * MN; spawn(0, sx, sy, Math.cos(a) * v, Math.sin(a) * v - 0.05 * MN, rnd(1.6, 3), rnd(0.85, 1.05), 1, rnd(0.4, 1.1), 2.2, 0.08 * MN, 0.6); }
      if (mode === 'idle') { mode = 'one'; oneIdx = i; oneT = now; host.hint('One more stroke'); }
      else if (mode === 'one' && i !== oneIdx) complete();
    }
    function complete() {
      mode = 'x'; xT = host.now(); flags = {}; pend = null;
      for (const s of ST) { s.on = true; s.heat = Math.max(s.heat, 0.95); s.dis = 0; }
      hintIdle();
    }
    function registerStroke(cls, dx, dy) {
      const now = host.now(); lastAct = now; ghostT0 = -1;
      if (mode === 'x') return;
      if (now - lastReg[cls] < 380) return;
      lastReg[cls] = now;
      const flip = dx * BARS[cls][0] + dy * BARS[cls][1] < 0 ? 1 : 0;
      if (now < armT) { armT = -1e9; ignite(cls, flip); pend = { t: now + 520, i: 1 - cls }; return; }
      ignite(cls, flip);
    }
    function diag(dx, dy, lo = 20, hi = 70) { // -1, or 0 for "\" and 1 for "/"
      const a = Math.atan2(Math.abs(dy), Math.abs(dx)) * 57.2958;
      if (a < lo || a > hi) return -1;
      return dx * dy > 0 ? 0 : 1;
    }
    function trigger() {
      const now = host.now(); lastAct = now; ghostT0 = -1;
      if (mode === 'x') return;
      if (mode === 'one') { ignite(1 - oneIdx, 0); return; }
      ignite(0, 0); pend = { t: now + 600, i: 1 };
    }
    function clench(ev) {
      const now = host.now(); clenchT = now; armT = now + 3000; lastAct = now;
      const pl = palm || 90;
      let k = [], ux = 0, uy = -1;
      if (knOk) { ux = KN[6]; uy = KN[7]; k = [[KN[0], KN[1]], [KN[2], KN[3]], [KN[4], KN[5]]]; }
      else { const x = ev.x ?? hx, y = ev.y ?? hy; k = [[x - 0.2 * pl, y - 0.3 * pl], [x, y - 0.34 * pl], [x + 0.2 * pl, y - 0.3 * pl]]; }
      const ang = Math.atan2(uy, ux);
      k.forEach(([x, y], j) => glintQ.push({ t: now + j * 70, x, y, ux, uy, ang: ang + (j - 1) * 0.07, len: pl * 0.95 }));
      snd('shimmer', { vol: 0.16, rate: 1.6 });
    }

    /* ---------- input tracking ---------- */
    function endRun() {
      run.on = false;
      const dx = run.x1 - run.x0, dy = run.y1 - run.y0, L = Math.hypot(dx, dy), dur = run.t1 - run.t0;
      if (L < Math.max(0.13 * MN, 1.0 * palm) || L / Math.max(run.len, 1) < 0.72 || dur > 1500) return;
      const c = diag(dx, dy); if (c >= 0) registerStroke(c, dx, dy);
    }
    function trail(x0, y0, x1, y1, dens) {
      const d = Math.hypot(x1 - x0, y1 - y0), n = Math.min(14, Math.floor(d / dens));
      for (let j = 1; j <= n; j++) { const f = j / n; spawn(0, x0 + (x1 - x0) * f + rnd(-1, 1), y0 + (y1 - y0) * f + rnd(-1, 1), rnd(-12, 12), rnd(-18, 6), rnd(1.6, 2.8), rnd(0.8, 1), 0.85, rnd(0.3, 0.55), 4, 0.02 * MN, 1.1); }
    }
    function handTrack(inp, now) {
      palm = inp.palm || 90;
      const lm = inp.lm;
      if (lm && lm.length >= 21) {
        KN[0] = (lm[5].x + lm[9].x) / 2; KN[1] = (lm[5].y + lm[9].y) / 2; KN[2] = (lm[9].x + lm[13].x) / 2; KN[3] = (lm[9].y + lm[13].y) / 2;
        KN[4] = (lm[13].x + lm[17].x) / 2; KN[5] = (lm[13].y + lm[17].y) / 2;
        const ux = lm[9].x - lm[0].x, uy = lm[9].y - lm[0].y, ul = Math.hypot(ux, uy) || 1; KN[6] = ux / ul; KN[7] = uy / ul; knOk = true;
      } else knOk = false;
      const x = inp.tip.x, y = inp.tip.y;
      if (!hOk) { hx = x; hy = y; ht = now; hOk = true; return; }
      const vMin = 0.2 * MN;
      if (x !== hx || y !== hy) {
        const ddt = Math.max(8, now - ht) / 1000, ivx = (x - hx) / ddt, ivy = (y - hy) / ddt;
        hvx = hvx * 0.45 + ivx * 0.55; hvy = hvy * 0.45 + ivy * 0.55;
        const sp = Math.hypot(hvx, hvy), seg = Math.hypot(x - hx, y - hy);
        if (sp > vMin * 1.1) trail(hx, hy, x, y, 4);
        if (sp > vMin) {
          const ux = hvx / sp, uy = hvy / sp;
          if (run.on && ux * run.dx + uy * run.dy < 0.45) endRun();
          if (!run.on) Object.assign(run, { on: true, x0: hx, y0: hy, t0: ht, len: 0, dx: ux, dy: uy });
          else { const nx = run.dx * 0.8 + ux * 0.2, ny = run.dy * 0.8 + uy * 0.2, nl = Math.hypot(nx, ny) || 1; run.dx = nx / nl; run.dy = ny / nl; }
          run.len += seg; run.x1 = x; run.y1 = y; run.t1 = now; run.fast = now;
        }
        hx = x; hy = y; ht = now;
      } else if (now - ht > 120) { hvx *= 0.5; hvy *= 0.5; }
      if (run.on && now - run.fast > 110) endRun();
    }
    function pointerTrack(inp) {
      const x = inp.x, y = inp.y;
      if (inp.down && !pDown) { pDown = true; px0 = plx = x; py0 = ply = y; plen = 0; }
      else if (inp.down) { const d = Math.hypot(x - plx, y - ply); if (d > 0.5) { trail(plx, ply, x, y, 3); plen += d; plx = x; ply = y; } }
      else if (pDown) {
        pDown = false;
        const dx = plx - px0, dy = ply - py0, L = Math.hypot(dx, dy);
        if (L >= Math.max(36, 0.07 * MN) && L / Math.max(plen, 1) > 0.7) { const c = diag(dx, dy, 18, 72); if (c >= 0) registerStroke(c, dx, dy); }
      }
    }

    /* ---------- the under layer: a low warm sun behind the marker (softened by the viewer's blur) ---------- */
    function drawUnder() {
      const k = lv * (0.8 + 0.12 * Math.sin(T * 0.9) + 1.1 * gold + 0.35 * bloom);
      if (Math.abs(k - underK) < 0.004 && Math.abs(KX - underX) < 0.5 && Math.abs(KY - underY) < 0.5 && Math.abs(S - underS) < 0.5) return;
      underK = k; underX = KX; underY = KY; underS = S;
      const d = ucv.width / W; ux.setTransform(d, 0, 0, d, 0, 0); ux.clearRect(0, 0, W, H);
      if (k < 0.002) return;
      const sy = KY + 0.14 * S;
      let g = ux.createRadialGradient(KX, sy, 0, KX, sy, S * 1.1);
      g.addColorStop(0, `rgba(255,198,124,${(0.55 * k).toFixed(3)})`); g.addColorStop(0.32, `rgba(255,142,62,${(0.24 * k).toFixed(3)})`); g.addColorStop(1, 'rgba(255,110,40,0)');
      ux.fillStyle = g; ux.fillRect(0, 0, W, H);
      ux.save(); ux.translate(KX, KY + 0.62 * S); ux.scale(1, 0.26);
      g = ux.createRadialGradient(0, 0, 0, 0, 0, W * 0.75);
      g.addColorStop(0, `rgba(255,152,72,${(0.22 * k).toFixed(3)})`); g.addColorStop(1, 'rgba(255,120,50,0)');
      ux.fillStyle = g; ux.fillRect(-W, -H * 4, W * 2, H * 8); ux.restore();
    }

    /* ---------- per frame ---------- */
    function frame(dt, inp) {
      if (dead) return;
      dt = Math.min(dt || 0.016, 0.05); T += dt;
      const now = host.now();
      W = host.W; H = host.H; MN = Math.min(W, H);
      const hero = host.hero ? host.hero() : null;
      if (hero && hero.s > 10) { S = hero.s; KX = hero.x + CX * S; KY = hero.y + CY * S; } else { S = MN * 0.5; KX = W / 2; KY = H * 0.46; }
      lv = releasing ? Math.max(0, lv - dt / 0.75) : Math.min(1, lv + dt / 1.3);
      bars();

      if (!releasing && inp) {
        if (inp.src === 'hand') handTrack(inp, now); else { hOk = false; knOk = false; if (run.on) run.on = false; }
        if (inp.src === 'pointer') pointerTrack(inp); else pDown = false;
      }
      if (pend && now >= pend.t) { const i = pend.i; pend = null; ignite(i, 0); }
      while (glintQ.length && now >= glintQ[0].t) {
        const g = glintQ.shift();
        spawn(4, g.x + g.ux * g.len * 0.55, g.y + g.uy * g.len * 0.55, 0, 0, g.len * 0.55, 0, 0.6, 0.6, 0, 0, 0);
        const j = spawn(3, g.x + g.ux * g.len * 1.08, g.y + g.uy * g.len * 1.08, 0, 0, palm * 0.32, 0, 0.55, 0.5, 0, 0, 0);
        if (j >= 0) RO[j] = 0.785;
      }
      for (let i = 0; i < 2; i++) { const s = ST[i]; if (s.on && s.prog < 1) s.prog = Math.min(1, s.prog + dt / 0.46); }

      // timeline
      let wTarget = 0, gTarget = 0, bl = 0;
      if (mode === 'one') {
        const s = ST[oneIdx];
        if (now - oneT > 3200) { s.heat -= dt / 1.7; if (s.heat <= 0) { s.on = false; s.heat = 0; mode = 'idle'; hintIdle(); } }
      } else if (mode === 'x') {
        const tx = (now - xT) / 1000;
        bl = sstep(0.38, 0.56, tx) * (1 - sstep(0.56, 1.7, tx));
        if (tx >= 0.46 && !flags.peak) {
          flags.peak = 1; snd('shimmer', { vol: 0.42, rate: 0.66 });
          if (!RED) host.flash('#ffd6a0', 0.13, 1100);
          for (let n = 0; n < 46 * RATE + 10; n++) { const a = rnd(0, 6.283), v = rnd(0.08, 0.3) * MN; spawn(0, KX, KY, Math.cos(a) * v, Math.sin(a) * v, rnd(1.6, 3.2), rnd(0.8, 1), 1, rnd(0.8, 1.8), 1.4, 0.05 * MN, 0.35); }
        }
        if (tx >= 1.5 && !flags.wind) {
          flags.wind = 1; host.cinematic(true);
          snd('whoosh', { vol: 0.5, rate: 0.55, pan: -0.3 });
          setTimeout(() => { if (!dead) snd('whoosh', { vol: 0.32, rate: 0.45, pan: 0.4 }); }, 420);
        }
        if (tx >= 2.35 && !flags.gold) { flags.gold = 1; snd('shimmer', { vol: 0.34, rate: 0.5 }); for (let n = 0; n < 130 * RATE; n++) spawn(1, KX + rnd(-1, 1) * S * 0.9, KY + rnd(-0.6, 0.8) * S, rnd(-6, 6), rnd(-8, 4), rnd(1.2, 2.4), 0, rnd(0.35, 0.8), rnd(3, 6), 0.6, 0, 0); }
        if (tx >= 2.9 && !flags.say) { flags.say = 1; host.say(QUOTE, 4400); }
        wTarget = env(tx, 1.45, 2.15, 3.3, 6.2);
        gTarget = env(tx, 2.2, 3.4, 4.6, 8.2);
        for (let i = 0; i < 2; i++) { const s = ST[i]; s.dis = clamp((tx - 1.55 - i * 0.16) / 1.7, 0, 1); if (s.dis >= 1) { s.on = false; s.heat = 0; } }
        if (tx >= 8) { mode = 'idle'; host.cinematic(false); hintIdle(); for (const s of ST) { s.on = false; s.heat = 0; s.dis = 0; } }
      }
      windE += (wTarget - windE) * Math.min(1, dt * 3); gold += (gTarget - gold) * Math.min(1, dt * 2.5); bloom = bl;

      // ghost hint: a faint spark traces the two bars, inviting the X
      let gh = 0, gi = 0, gp = 0;
      if (mode === 'idle' && !releasing && ghostT0 < 0 && now > ghostNext && now - lastAct > 5000) { ghostT0 = now; ghostNext = now + (RED ? 18000 : 12000); }
      if (ghostT0 >= 0) {
        const g = (now - ghostT0) / 1000;
        if (g > 2.3 || mode !== 'idle') ghostT0 = -1;
        else { gi = g < 1.15 ? 0 : 1; const f = (g - gi * 1.15) / 1.15; gp = sstep(0, 1, f) * 1.1 - 0.05; gh = Math.sin(clamp(f, 0, 1) * Math.PI) * 0.8; }
      }

      // wind
      const wx = MN * (0.035 + 0.95 * windE), wy = -MN * (0.012 + 0.16 * windE), tb = MN * (0.03 + 0.14 * windE) * (RED ? 0.6 : 1);
      const wl = Math.hypot(wx, wy); offX -= wx / wl * dt * (0.02 + 0.9 * windE); offY -= wy / wl * dt * 0.02 * (1 + 4 * windE);

      // spawning
      if (!releasing) {
        acc.ember += dt * (MOB ? 5 : 9) * (RED ? 0.6 : 1) * (1 + windE);
        while (acc.ember >= 1) {
          acc.ember--;
          if (Math.random() < 0.62) spawn(0, KX + rnd(-0.75, 0.75) * S, KY + rnd(0.35, 0.85) * S, rnd(-8, 8), -rnd(10, 30), rnd(1.6, 3.4), rnd(0.55, 0.95), rnd(0.6, 1), rnd(4, 7.5), 1.1, 0.045 * MN, 0.07);
          else spawn(0, rnd(-0.05, 0.4) * W, rnd(0.35, 0.95) * H, rnd(5, 20), -rnd(5, 20), rnd(1.4, 2.8), rnd(0.5, 0.85), rnd(0.5, 0.9), rnd(5, 9), 1.0, 0.035 * MN, 0.06);
        }
        acc.mote += dt * (MOB ? 5 : 9);
        while (acc.mote >= 1) { acc.mote--; spawn(1, KX + rnd(-1.15, 1.15) * S, KY + rnd(-0.8, 0.95) * S, rnd(-5, 5), rnd(-5, 5), rnd(1.1, 2.3), 0, rnd(0.25, 0.6), rnd(6, 12), 0.5, rnd(-0.004, 0.006) * MN, 0); }
        for (let i = 0; i < 2; i++) {
          const s = ST[i]; if (!s.on || s.heat < 0.25 || s.dis > 0.98) continue;
          const key = i ? 'spark1' : 'spark0';
          acc[key] += dt * (s.prog < 1 ? 130 : 34 * s.heat) * RATE * (s.dis > 0 ? 0.3 : 1);
          while (acc[key] >= 1) {
            acc[key]--;
            const h = s.prog < 1 && Math.random() < 0.6 ? s.prog : Math.random() * s.prog;
            const [x, y] = pt(i, h, s.flip), o = i * 4, nx = -(BE[o + 3] - BE[o + 1]), ny = BE[o + 2] - BE[o], nl = Math.hypot(nx, ny) || 1, sg = Math.random() < 0.5 ? -1 : 1, v = rnd(0.02, s.prog < 1 ? 0.16 : 0.07) * MN;
            spawn(0, x, y, nx / nl * sg * v + rnd(-10, 10), ny / nl * sg * v - rnd(10, 40), rnd(1.4, 2.8), rnd(0.85, 1.05), rnd(0.7, 1), rnd(0.5, 1.5), 1.6, 0.09 * MN, 0.4);
          }
          if (s.dis > 0 && s.dis < 1) { // the brand burns away into the wind
            acc.dis += dt * 560 * RATE;
            while (acc.dis >= 1) {
              acc.dis--;
              const thr = s.dis * 1.2 - 0.1, xr = (thr - 0.42 * Math.random()) / 0.58, xs = KX + (xr - 0.5) * S * 1.3;
              const o = i * 4, ax = BE[o], bx = BE[o + 2]; if (Math.abs(bx - ax) < 1) continue;
              const h = (xs - ax) / (bx - ax); if (h < 0 || h > 1) continue;
              const x = ax + (bx - ax) * h + rnd(-2, 2), y = BE[o + 1] + (BE[o + 3] - BE[o + 1]) * h + rnd(-2, 2);
              if (Math.random() < 0.2) spawn(2, x, y, wx * 0.3 + rnd(-20, 20), rnd(-40, 10), rnd(3.5, 7.5), rnd(0.55, 0.85), rnd(0.6, 0.95), rnd(1.8, 3.4), 1.0, -0.01 * MN, 0.25);
              else spawn(0, x, y, wx * 0.25 + rnd(-30, 30), rnd(-50, 15), rnd(1.5, 3.4), rnd(0.75, 1.02), 1, rnd(1.1, 2.8), 1.4, 0.05 * MN, 0.3);
            }
          }
        }
        if (windE > 0.05) { // embers and petal-like ash stream across the screen
          acc.stream += dt * 160 * RATE * windE; acc.petal += dt * 70 * RATE * windE;
          while (acc.stream >= 1) { acc.stream--; const fromMarker = Math.random() < 0.35; spawn(0, fromMarker ? KX + rnd(-0.6, 0.4) * S : rnd(-0.08, 0.35) * W, fromMarker ? KY + rnd(-0.4, 0.6) * S : rnd(0.1, 0.92) * H, wx * rnd(0.4, 0.9), wy + rnd(-30, 30), rnd(1.3, 3), rnd(0.6, 0.98), rnd(0.6, 1), rnd(1.6, 3.4), 1.3, 0.03 * MN, 0.2); }
          while (acc.petal >= 1) { acc.petal--; spawn(2, rnd(-0.1, 0.3) * W, rnd(0.08, 0.92) * H, wx * rnd(0.4, 0.8), wy + rnd(-30, 30), rnd(4, 10) * (MOB ? 0.8 : 1), rnd(0.35, 0.8), rnd(0.55, 0.9), rnd(2.4, 4.4), 0.9, -0.015 * MN, 0.12); }
        }
      }

      // particle update + instance fill
      const k1 = 5.5 / MN; let n = 0;
      for (let i = 0; i < N; i++) {
        if (AGE[i] >= TTL[i]) continue;
        const age = (AGE[i] += dt), ttl = TTL[i];
        if (age >= ttl) continue;
        const kd = KD[i];
        let x = X[i], y = Y[i];
        if (kd < 2.5) {
          const fx = wx + tb * (Math.sin(y * k1 + T * 0.9) + 0.5 * Math.sin((x + y) * k1 * 1.7 - T * 1.3));
          const fy = wy + tb * (Math.cos(x * k1 * 1.3 - T * 0.8) + 0.5 * Math.cos((x - y) * k1 * 2.1 + T * 1.1));
          const dg = Math.min(1, DG[i] * dt);
          VX[i] += (fx - VX[i]) * dg; VY[i] += (fy - VY[i]) * dg - BY[i] * dt;
          if (kd === 2) { RO[i] += RV[i] * dt; FP[i] += FV[i] * dt; VX[i] += Math.sin(T * 3.1 + SD[i] * 40) * 26 * dt; }
          x += VX[i] * dt; y += VY[i] * dt; X[i] = x; Y[i] = y;
          TP[i] = Math.max(0, TP[i] - CL[i] * dt);
          if (x < -60 || x > W + 60 || y < -60 || y > H + 60) { AGE[i] = ttl; continue; }
        }
        const fin = Math.min(1, age / Math.min(0.15, ttl * 0.2)), fl = age / ttl, fout = fl > 0.65 ? 1 - (fl - 0.65) / 0.35 : 1;
        let a = AL[i] * fin * fout;
        if (kd === 0) a *= Math.min(1, TP[i] * 2.2 + 0.1) * (0.82 + 0.18 * Math.sin(T * 17 + SD[i] * 60));
        else if (kd === 1) a *= 0.55 + 0.45 * Math.sin(T * 1.7 + SD[i] * 6.283);
        const o = n * 10;
        INST[o] = x; INST[o + 1] = y; INST[o + 2] = VX[i]; INST[o + 3] = VY[i];
        INST[o + 4] = SZ[i]; INST[o + 5] = kd === 4 ? fl : TP[i]; INST[o + 6] = a; INST[o + 7] = kd;
        INST[o + 8] = RO[i]; INST[o + 9] = kd === 2 ? FP[i] : SD[i];
        n++;
      }

      if (ux) drawUnder();
      if (!glOk) return;
      if (gl.isContextLost()) return;
      const dpr = cv.width / Math.max(1, W);
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (lv <= 0.001) return;
      gl.useProgram(P1);
      gl.uniform2f(U1.u_res, cv.width, cv.height); gl.uniform1f(U1.u_dpr, dpr);
      gl.uniform4f(U1.u_hero, KX, KY, S, T); gl.uniform4f(U1.u_env, lv, gold, windE, bloom);
      const sa = SA, sp = SP;
      for (let i = 0; i < 2; i++) {
        const s = ST[i], o = i * 4, f = s.flip;
        sa[o] = BE[o + (f ? 2 : 0)]; sa[o + 1] = BE[o + (f ? 3 : 1)]; sa[o + 2] = BE[o + (f ? 0 : 2)]; sa[o + 3] = BE[o + (f ? 1 : 3)];
        const pe = 1 - Math.pow(1 - s.prog, 2.2);
        sp[o] = s.on ? pe : 0; sp[o + 1] = s.on ? s.heat : 0; sp[o + 2] = s.dis; sp[o + 3] = 0;
      }
      gl.uniform4fv(U1.u_sa, sa); gl.uniform4fv(U1.u_sp, sp);
      gl.uniform4f(U1.u_gh, gi, gp, gh, 0);
      gl.uniform2f(U1.u_wd, wx / wl, wy / wl); gl.uniform2f(U1.u_off, offX, offY);
      gl.bindVertexArray(vaoF); gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (n) {
        gl.useProgram(P2);
        gl.uniform2f(U2.u_R, W, H); gl.uniform1f(U2.u_gold, gold); gl.uniform1f(U2.u_lv, lv);
        gl.bindVertexArray(vaoP); gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, INST, 0, n * 10);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      }
      gl.bindVertexArray(null);
    }
    const SA = new Float32Array(8), SP = new Float32Array(8);

    return {
      frame,
      event(ev) {
        if (!ev || dead || releasing) return false;
        const now = host.now();
        switch (ev.type) {
          case 'tap': lastAct = now; ghostT0 = -1; if (mode === 'x') return true; ignite(mode === 'one' ? 1 - oneIdx : 0, 0); return true;
          case 'throw': { const c = diag(ev.vx || 0, ev.vy || 0); if (c < 0) return false; registerStroke(c, ev.vx, ev.vy); return true; }
          case 'clench': clench(ev); return true;
          case 'back': return !ev.repeat && now - clenchT < 900; // the fist that follows a clench is the gesture, not "close"
          default: return false;
        }
      },
      trigger,
      resize() { underK = -1; },
      release() { releasing = true; host.cinematic(false); hintIdle(); return 800; },
      destroy() {
        dead = true; glintQ = []; pend = null;
        sounds.forEach((h) => { try { h.stop(200); } catch {} });
        try { host.cinematic(false); } catch {}
        if (gl) {
          try {
            gl.deleteProgram(P1); gl.deleteProgram(P2); gl.deleteBuffer(qb); gl.deleteBuffer(ib); gl.deleteVertexArray(vaoF); gl.deleteVertexArray(vaoP);
            gl.getExtension('WEBGL_lose_context')?.loseContext();
          } catch {}
        }
      },
    };
  },
};
