import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import Lenis from 'lenis';
import { UNIVERSES, DOOM, TITLES, TIMELINE, BRANCHES, THEMES, byId, uniById, watchUrl, trailerUrl } from './data.js';
import { createTunnel } from './tunnel.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeIO = (t) => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(pointer: coarse)').matches;
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { return (r() + r() + r() - 1.5) / 1.5; }

/* ---------------- renderer, scene, post ---------------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.25 : 1.6));
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 1); // the background tint is added in the fx pass (three encodes clear colours into linear targets)
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x07080b, 0.0016);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(0, 2, 70);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const tunnel = createTunnel();
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.3);
composer.addPass(bloom);
composer.addPass(tunnel.pass); // after bloom: crisp portal lines instead of white haze
const fx = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uGlitch: { value: 0 }, uTime: { value: 0 }, uWarm: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uGlitch, uTime, uWarm; varying vec2 vUv;
    float h(float n){ return fract(sin(n) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      float slice = floor(uv.y * 24.0 + floor(uTime * 14.0) * 3.0);
      float jump = step(0.82, h(slice)) * (h(slice + 7.0) - 0.5) * 0.06 * uGlitch;
      uv.x += jump;
      vec2 dir = uv - 0.5; float edge = dot(dir, dir);
      float ca = 0.0015 + edge * 0.006 + uGlitch * 0.012;
      vec3 c;
      c.r = texture2D(tDiffuse, uv + dir * ca).r;
      c.g = texture2D(tDiffuse, uv).g;
      c.b = texture2D(tDiffuse, uv - dir * ca).b;
      c += uGlitch * 0.04 * sin(uv.y * 900.0 + uTime * 40.0);
      c = mix(c, c * vec3(1.12, 0.98, 0.78), uWarm);
      c *= 1.0 - edge * 0.9;
      c += vec3(0.0021, 0.0024, 0.0033); // --bg #07080B in linear
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(fx);
composer.addPass(new OutputPass());

/* ---------------- shared materials ---------------- */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.18, 'rgba(255,255,255,.85)');
  gr.addColorStop(.42, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const GLOW = glowTexture();
function glowSprite(color, scale, opacity = 1) {
  const m = new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(m); s.scale.setScalar(scale); return s;
}
const pointsVS = `
  attribute float aSize; attribute float aPhase; attribute vec3 aColor; attribute float aT; attribute float aGroup; attribute vec3 aCenter;
  uniform float uTime, uPR, uAtt, uReveal, uPull, uSwirl; uniform vec3 uWell; uniform float uDim[6];
  varying vec3 vColor; varying float vAlpha;
  void main(){
    vec3 p = position;
    if (uPull > 0.0 || uSwirl > 0.0) {
      vec3 rel = p - uWell; float ang = (uPull * 3.0 + uSwirl * uTime * 0.6) * (0.4 + aPhase * 0.25);
      float cs = cos(ang), sn = sin(ang);
      rel.xz = mat2(cs, -sn, sn, cs) * rel.xz;
      float k = uPull * uPull;
      p = uWell + rel * (1.0 - k * 0.985);
    }
    p += vec3(sin(uTime * 0.3 + aPhase * 6.2), cos(uTime * 0.25 + aPhase * 4.0), 0.0) * 0.35 * uAtt;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float tw = 0.7 + 0.3 * sin(uTime * (1.0 + aPhase * 2.0) + aPhase * 30.0);
    gl_PointSize = aSize * uPR * (uAtt > 0.5 ? 260.0 / -mv.z : 1.0) * tw;
    gl_Position = projectionMatrix * mv;
    vColor = aColor;
    float rev = aT < 0.0 ? 1.0 : 1.0 - smoothstep(uReveal - 0.01, uReveal + 0.02, aT);
    float dim = aGroup < 0.0 ? 1.0 : uDim[int(aGroup)];
    vAlpha = rev * dim * tw;
  }`;
const pointsFS = `
  varying vec3 vColor; varying float vAlpha;
  void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a = a * a; gl_FragColor = vec4(vColor * a * 1.4, a * vAlpha); }`;
function makePoints(n, fill, opts = {}) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), ph = new Float32Array(n), tt = new Float32Array(n), grp = new Float32Array(n), cen = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const o = fill(i, c);
    pos.set(o.p, i * 3); col.set([c.r, c.g, c.b], i * 3); size[i] = o.s; ph[i] = Math.random(); tt[i] = o.t ?? -1; grp[i] = o.g ?? -1; cen.set(o.c || o.p, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  g.setAttribute('aT', new THREE.BufferAttribute(tt, 1));
  g.setAttribute('aGroup', new THREE.BufferAttribute(grp, 1));
  g.setAttribute('aCenter', new THREE.BufferAttribute(cen, 3));
  const m = new THREE.ShaderMaterial({
    vertexShader: pointsVS, fragmentShader: pointsFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() }, uAtt: { value: opts.att ?? 1 }, uReveal: { value: 2 }, uPull: { value: 0 }, uSwirl: { value: 0 }, uWell: { value: new THREE.Vector3() }, uDim: { value: [1, 1, 1, 1, 1, 1] } },
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; return pts;
}
const tubeVS = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const tubeFS = `uniform vec3 uColor; uniform float uTime, uReveal, uFlicker, uAlpha, uCore; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  float h(float n){ return fract(sin(n) * 43758.5453); }
  void main(){
    float f = abs(dot(normalize(vN), normalize(vV)));
    float core = pow(f, uCore);
    float pulse = smoothstep(0.985, 1.0, fract(vUv.x * 9.0 - uTime * 0.12));
    float rev = 1.0 - smoothstep(uReveal - 0.004, uReveal + 0.004, vUv.x);
    float tip = smoothstep(uReveal - 0.03, uReveal, vUv.x) * rev;
    float fl = 1.0 - uFlicker * step(0.5, h(floor(uTime * 22.0) + floor(vUv.x * 40.0))) * smoothstep(0.85, 1.0, vUv.x);
    vec3 col = uColor * (0.55 + core * 1.3) + vec3(1.0) * (pulse * 0.9 + tip * 2.0);
    gl_FragColor = vec4(col, (0.15 + core * 0.85 + pulse) * rev * uAlpha * fl);
  }`;
function glowTube(curve, color, radius, segs, opts = {}) {
  const g = new THREE.TubeGeometry(curve, segs, radius, 10, false);
  const m = new THREE.ShaderMaterial({ vertexShader: tubeVS, fragmentShader: tubeFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uReveal: { value: 0 }, uFlicker: { value: 0 }, uAlpha: { value: opts.alpha ?? 1 }, uCore: { value: opts.core ?? 1.5 } } });
  return new THREE.Mesh(g, m);
}

/* ---------------- sky (follows the camera) ---------------- */
const sky = makePoints(7000, (i, c) => {
  const r = rng(i * 7 + 1); const u = r() * 2 - 1, th = r() * Math.PI * 2, rad = 900 + r() * 900;
  const s = Math.sqrt(1 - u * u); const warm = r();
  c.set(warm > .92 ? '#FFD9A0' : warm > .8 ? '#A9C4FF' : '#E9EDF2').multiplyScalar(.35 + r() * .65);
  return { p: [s * Math.cos(th) * rad, u * rad, s * Math.sin(th) * rad], s: 1 + r() * r() * 3.2 };
}, { att: 0 });
scene.add(sky);

/* ---------------- stage A: the Sacred Timeline ---------------- */
const tlPts = []; for (let i = 0; i <= 13; i++) tlPts.push(new THREE.Vector3(Math.sin(i * .68) * 15, Math.cos(i * .5) * 6, -i * 52));
const curve = new THREE.CatmullRomCurve3(tlPts, false, 'centripetal');
const AMBER = new THREE.Color('#FFC257');
const tlCore = glowTube(curve, '#FFE7B8', .16, 900, { core: .6 });
const tlHalo = glowTube(curve, '#FFC257', .9, 900, { core: 3.0, alpha: .55 });
scene.add(tlCore, tlHalo);
const tlDust = makePoints(2600, (i, c) => {
  const r = rng(i * 13 + 5); const t = r(); const p = curve.getPointAt(t);
  const rad = 1.2 + Math.abs(gauss(r)) * 7; const a = r() * Math.PI * 2;
  c.copy(AMBER).lerp(new THREE.Color('#FFFFFF'), r() * .5).multiplyScalar(.4 + r() * .6);
  return { p: [p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad, p.z + gauss(r) * 3], s: .6 + r() * 1.6, t };
});
scene.add(tlDust);
const NODE_T = [.055, .245, .435, .625, .815];
const NEXUS_T = .965;
const E = curve.getPointAt(NEXUS_T);
const nodes = TIMELINE.map((id, i) => {
  const p = curve.getPointAt(NODE_T[i]); const t = byId[id];
  const halo = glowSprite('#FFC257', 3.5 + t.rel * 1.1, .7); halo.position.copy(p);
  const core = glowSprite('#FFFFFF', 1 + t.rel * .18); core.position.copy(p);
  scene.add(halo, core); return { id, p, t: NODE_T[i], halo, core };
});

/* nexus branches */
const branches = BRANCHES.map((id, k) => {
  const t = byId[id], u = uniById[t.u]; const a = (k / (BRANCHES.length - 1) - .5) * 2.3;
  const end = E.clone().add(new THREE.Vector3(Math.sin(a) * 120, (k - 2.5) * 9 + Math.cos(a * 2) * 10, -230 - Math.cos(a) * 35));
  const c = new THREE.CatmullRomCurve3([E.clone(), E.clone().add(new THREE.Vector3(0, 0, -22)), E.clone().add(new THREE.Vector3(Math.sin(a) * 50, (k - 2.5) * 4, -110)), end], false, 'centripetal');
  const tube = glowTube(c, u.color, .3, 260, { core: 1.2 });
  const halo = glowTube(c, u.color, 1.1, 260, { core: 3, alpha: .4 });
  const tip = glowSprite(u.color, 10, 0); tip.position.copy(end);
  scene.add(tube, halo, tip); return { id, t, u, curve: c, tube, halo, tip, end };
});
const PORTAL = E.clone().add(new THREE.Vector3(0, 6, -360));
const ringMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uTime: { value: 0 }, uA: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform float uTime, uA; varying vec2 vUv;
    void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
      float ring = smoothstep(0.06, 0.0, abs(r - 0.92)) * 1.6;
      float sw = 0.5 + 0.5 * sin(a * 7.0 + r * 18.0 - uTime * 4.0);
      float inner = smoothstep(0.95, 0.0, r) * (0.25 + sw * 0.35);
      float sparks = smoothstep(0.9, 1.0, sin(a * 60.0 + uTime * 9.0)) * smoothstep(0.12, 0.0, abs(r - 0.95));
      vec3 c = mix(vec3(0.37, 0.92, 0.71), vec3(1.0, 0.76, 0.34), sparks) * (ring + sparks * 2.0) + vec3(0.6, 1.0, 0.9) * inner;
      gl_FragColor = vec4(c, (ring + inner + sparks) * uA); }` });
const portal = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), ringMat); portal.position.copy(PORTAL); scene.add(portal);

/* ---------------- stage B: the multiverse + the Doomsday well ---------------- */
const B = new THREE.Vector3(0, 0, -3000);
const doomCol = new THREE.Color(DOOM.color);
const doomHalo = glowSprite(DOOM.color, 46, .75); const doomCore = glowSprite('#FFFFFF', 9); const doomOuter = glowSprite(DOOM.color, 180, .07);
doomHalo.position.copy(B); doomCore.position.copy(B); doomOuter.position.copy(B); scene.add(doomOuter, doomHalo, doomCore);
const discMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uTime: { value: 0 }, uA: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform float uTime, uA; varying vec2 vUv;
    void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
      float band = smoothstep(0.28, 0.42, r) * smoothstep(1.0, 0.55, r);
      float sw = a + log(max(r, 0.01)) * 2.6 - uTime * 0.35;
      float str = 0.35 + 0.35 * (0.5 + 0.5 * sin(sw * 2.0)) + 0.3 * pow(0.5 + 0.5 * sin(sw * 9.0 + r * 4.0), 6.0);
      str *= 0.55;
      vec3 c = mix(vec3(0.37, 0.92, 0.71), vec3(0.9, 1.0, 0.95), smoothstep(0.6, 0.35, r));
      gl_FragColor = vec4(c * band * str, band * str * 0.7 * uA); }` });
const disc = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), discMat); disc.position.copy(B); disc.rotation.x = -1.25; scene.add(disc);
const shock = new THREE.Mesh(new THREE.RingGeometry(.96, 1, 128), new THREE.MeshBasicMaterial({ color: DOOM.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
shock.position.copy(B); scene.add(shock);

const clusters = UNIVERSES.map((u, k) => {
  const a = k / UNIVERSES.length * Math.PI * 2 + .4;
  return { u, k, c: B.clone().add(new THREE.Vector3(Math.cos(a) * 175, ((k % 3) - 1) * 30, Math.sin(a) * 150)) };
});
const dust = makePoints(6 * 750, (i, c) => {
  const k = i % 6, r = rng(i * 31 + 9); const cl = clusters[k];
  const col = new THREE.Color(cl.u.color); c.copy(col).lerp(new THREE.Color('#ffffff'), r() * .35).multiplyScalar(.35 + r() * .65);
  const sp = 16 + r() * 14;
  return { p: [cl.c.x + gauss(r) * sp, cl.c.y + gauss(r) * sp * .6, cl.c.z + gauss(r) * sp], s: .6 + r() * r() * 2.6, g: k, c: [cl.c.x, cl.c.y, cl.c.z] };
});
dust.material.uniforms.uWell.value.copy(B); scene.add(dust);
const stars = TITLES.map((t, i) => {
  const cl = clusters.find((c) => c.u.id === t.u); const r = rng(i * 97 + 3);
  const spr = t.u === 'u616' ? 40 : 26; const home = cl.c.clone().add(new THREE.Vector3(gauss(r) * spr, gauss(r) * spr * .6, gauss(r) * spr));
  const halo = glowSprite(cl.u.color, 5 + t.rel * 1.6, .95); const core = glowSprite('#ffffff', 1.2 + t.rel * .3);
  scene.add(halo, core);
  const q = new THREE.QuadraticBezierCurve3(home, home.clone().lerp(B, .5).add(new THREE.Vector3(0, 40 + r() * 30, 0)), B);
  const pts = q.getPoints(48); const g = new THREE.BufferGeometry().setFromPoints(pts);
  const cols = new Float32Array(pts.length * 3); const ca = new THREE.Color(cl.u.color);
  pts.forEach((_, j) => { const cc = ca.clone().lerp(doomCol, j / (pts.length - 1)).multiplyScalar(1 - .5 * (j / pts.length)); cols.set([cc.r, cc.g, cc.b], j * 3); });
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .32, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(line);
  return { t, cl, home, pos: home.clone(), halo, core, line, seed: r() };
});

/* ---------------- labels (DOM, projected each frame) ---------------- */
const labelsEl = $('#labels'); const labels = [];
function addLabel({ text, sub, color, pos, onClick, cls = '', prio = 0 }) {
  const el = document.createElement(onClick ? 'button' : 'div');
  el.className = 'lab ' + cls; el.style.setProperty('--c', color);
  if (onClick) { el.type = 'button'; el.addEventListener('click', (e) => onClick(e)); }
  const o = document.createElement('span'); o.className = 'o';
  const tx = document.createElement('span'); tx.textContent = text;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; tx.append(s); }
  el.append(o, tx); labelsEl.append(el);
  const L = { el, pos, vis: 0, dim: false, prio, w: cls.includes('mini') ? 26 : 40 + Math.max(text.length, (sub || '').length * .9) * 7.2 }; labels.push(L); labels.sort((a, b) => b.prio - a.prio); return L;
}
nodes.forEach((n) => { n.label = addLabel({ text: byId[n.id].t, sub: String(byId[n.id].y), color: '#FFC257', pos: () => n.p, onClick: (e) => openFile(n.id, e.clientX, e.clientY) }); });
branches.forEach((b) => { b.label = addLabel({ text: b.t.t, sub: b.u.code + ' · ' + b.t.y, color: b.u.color, pos: () => b.end, onClick: (e) => openFile(b.id, e.clientX, e.clientY) }); });
stars.forEach((s) => { s.label = addLabel({ text: s.t.t, sub: s.t.y + (s.t.rel >= 4 ? ' · essential' : ''), color: s.cl.u.color, pos: () => s.pos, cls: s.t.rel >= 4 ? '' : 'mini', prio: s.t.rel, onClick: (e) => openFile(s.t.id, e.clientX, e.clientY) }); });
const doomLabel = addLabel({ text: 'Avengers: Doomsday', sub: 'December 18, 2026', color: DOOM.color, pos: () => B, cls: 'year', prio: 9 });
const vTmp = new THREE.Vector3();
function placeLabels() {
  const w = innerWidth, h = innerHeight; const boxes = [];
  for (const hd of heads) if (hd.ch === chapter && !hd.el.classList.contains('off') && hd.ch !== 'convergence') { const r = hd.el.getBoundingClientRect(); boxes.push([r.left - 16, r.top - 16, r.right + 24, r.bottom + 16]); }
  for (const L of labels) {
    let show = L.vis > .01, crowd = false;
    if (show) {
      vTmp.copy(L.pos()).project(camera);
      if (vTmp.z > 1 || Math.abs(vTmp.x) > 1.1 || Math.abs(vTmp.y) > 1.1) show = false;
      else {
        const x = (vTmp.x * .5 + .5) * w, y = (-vTmp.y * .5 + .5) * h;
        L.el.style.transform = `translate3d(${x - 11}px, ${y - 18}px, 0)`;
        const bx = [x - 12, y - 18, x - 12 + L.w, y + 18];
        crowd = boxes.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1]);
        if (!crowd) boxes.push(bx);
      }
    }
    L.el.classList.toggle('crowd', crowd);
    L.el.classList.toggle('on', show); L.el.style.opacity = show ? String(L.vis) : '';
    L.el.classList.toggle('dim', L.dim); L.el.tabIndex = show ? 0 : -1;
  }
}

/* ---------------- scroll: chapters and progress ---------------- */
const lenis = REDUCED ? null : new Lenis({ duration: 1.25, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, touchMultiplier: 1.4 });
const sections = $$('.ch'); const S = {}; sections.forEach((el, i) => { S[el.dataset.ch] = { el, i, p: 0 }; });
let chapter = 'intro';
function measure() { sections.forEach((el) => { const s = S[el.dataset.ch]; s.top = el.offsetTop; s.len = el.offsetHeight; }); }
function scrollY() { return lenis ? lenis.scroll : window.scrollY; }
function readScroll() {
  const y = scrollY(), vh = innerHeight; let cur = 'intro';
  for (const el of sections) { const s = S[el.dataset.ch];
    s.p = el.dataset.ch === 'exit' ? clamp((y - (s.top - vh)) / vh) : clamp((y - s.top) / Math.max(1, s.len - vh));
    if (y >= s.top - 1 && el.dataset.ch !== 'exit') cur = el.dataset.ch; }
  chapter = cur;
}
function goTo(name, frac = 0) {
  const s = S[name]; if (!s) return; const y = s.top + (name === 'exit' ? 0 : frac * Math.max(0, s.len - innerHeight));
  lenis ? lenis.scrollTo(y, { duration: 2.2 }) : window.scrollTo({ top: y });
}
const ORDER = ['intro', 'timeline', 'nexus', 'branches', 'starmap', 'convergence', 'exit'];
const TOUR = BRANCHES; // the portal run, in order
const progress = $('#progress');
ORDER.forEach((name) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.go = name;
  b.innerHTML = '<i></i><em></em><span></span>'; b.querySelector('em').textContent = String(ORDER.indexOf(name) + 1).padStart(2, '0'); b.querySelector('span').textContent = S[name].el.dataset.name; b.setAttribute('aria-label', 'Go to ' + S[name].el.dataset.name); progress.append(b); });
document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); goTo(g.dataset.go, g.dataset.go === 'starmap' ? .12 : 0); } });

/* chapter heads that build in and out with their chapter */
const heads = $$('[data-show]').map((el) => { const [a, b] = el.dataset.show.split(',').map(Number); return { el, a, b, ch: el.closest('.ch').dataset.ch }; });

/* ---------------- timeline card + years ---------------- */
const card = $('#nodeCard'); let cardId = null;
const meter = (el, rel, color) => { el.innerHTML = ''; el.style.setProperty('--c', color); el.setAttribute('aria-label', rel + ' out of 5'); for (let i = 1; i <= 5; i++) { const b = document.createElement('i'); if (i <= rel) b.className = 'on'; el.append(b); } };
function setCard(id, idx) {
  if (id === cardId) return; cardId = id; card.classList.toggle('on', !!id); if (!id) return;
  const t = byId[id];
  card.querySelector('[data-f=idx]').textContent = String(idx + 1).padStart(2, '0') + ' / 05';
  card.querySelector('[data-f=year]').textContent = t.y;
  card.querySelector('[data-f=title]').textContent = t.t;
  card.querySelector('[data-f=why]').textContent = t.why;
  meter(card.querySelector('[data-f=meter]'), t.rel, THEMES[id].accent);
  card.querySelector('[data-f=theme]').textContent = THEMES[id].name;
  card.querySelector('[data-f=watch]').href = watchUrl(t);
  card.querySelector('[data-f=open]').onclick = (e) => openFile(id, e.clientX, e.clientY);
}
const yearsEl = $('#years');

/* ---------------- universe filter chips ---------------- */
const enabled = new Set(UNIVERSES.map((u) => u.id));
const chips = $('#chips');
UNIVERSES.forEach((u) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.style.setProperty('--c', u.color); b.setAttribute('aria-pressed', 'true');
  b.innerHTML = '<i></i><span></span>'; b.querySelector('span').textContent = u.name;
  b.onclick = () => { enabled.has(u.id) ? enabled.delete(u.id) : enabled.add(u.id); if (!enabled.size) enabled.add(u.id); $$('.chip', chips).forEach((c, k) => c.setAttribute('aria-pressed', String(enabled.has(UNIVERSES[k].id)))); };
  chips.append(b); });

/* ---------------- case file drawer ---------------- */
const drawer = $('#drawer'); let fileId = null;
const path = new Set((() => { try { return JSON.parse(localStorage.getItem('rtd-path') || '[]'); } catch { return []; } })().filter((id) => byId[id]));
function savePath() { try { localStorage.setItem('rtd-path', JSON.stringify([...path])); } catch {} renderPath(); }
function portalBurst(x, y, color) { if (REDUCED) return; const p = document.createElement('div'); p.className = 'portal'; p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.setProperty('--c', color); document.body.append(p); setTimeout(() => p.remove(), 1000); }
function openFile(id, x = innerWidth * .7, y = innerHeight * .5) {
  const t = byId[id]; const u = uniById[t.u]; fileId = id;
  if (!REDUCED) dive = { t0: performance.now(), from: themeNow, to: id };
  drawer.querySelector('.ticket').style.setProperty('--accent', THEMES[id].accent); drawer.querySelector('[data-f=theme]').textContent = THEMES[id].name;
  portalBurst(x, y, u.color);
  const f = (k) => drawer.querySelector(`[data-f=${k}]`);
  f('swatch').style.setProperty('--c', u.color);
  f('uni').textContent = u.name + ' · ' + u.code; f('year').textContent = t.y; f('title').textContent = t.t; f('why').textContent = t.why;
  meter(f('meter'), t.rel, u.color);
  f('watch').href = watchUrl(t); f('where').textContent = t.disney ? 'On Disney+ in most regions · opens JustWatch' : 'Find a stream in your region · opens JustWatch';
  f('trailer').href = trailerUrl(t);
  syncAdd();
  const ul = f('cast'); ul.innerHTML = '';
  t.cast.forEach(([ch, actor, inD]) => { const li = document.createElement('li');
    const role = document.createElement('i'); role.textContent = 'as ' + ch; const b = document.createElement('b'); b.textContent = actor; li.append(role, b);
    if (inD) { const em = document.createElement('em'); em.textContent = typeof inD === 'string' ? 'In Doomsday ' + inD : 'In Doomsday'; li.append(em); }
    ul.append(li); });
  setTimeout(() => { drawer.classList.remove('pruned'); drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); $('#dClose').focus({ preventScroll: true }); }, REDUCED ? 0 : 620);
  lenis && lenis.stop();
}
function closeFile(pruned) {
  if (!drawer.classList.contains('open')) return;
  if (pruned && !REDUCED) { drawer.classList.add('pruned'); flash(0.5, '#FF7A45'); setTimeout(() => { drawer.classList.remove('open', 'pruned'); }, 520); }
  else drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true'); fileId = null; lenis && lenis.start();
}
function syncAdd() { const b = drawer.querySelector('[data-f=add]'); const on = path.has(fileId); b.textContent = on ? 'In your watch path ✓' : '+ Add to watch path'; b.classList.toggle('done', on); }
function stampFile() { if (!fileId) return; if (!path.has(fileId)) { path.add(fileId); savePath(); } syncAdd(); const s = $('.stamp', drawer); s.classList.remove('go'); void s.offsetWidth; s.classList.add('go'); }
drawer.querySelector('[data-f=add]').onclick = () => { if (path.has(fileId)) { path.delete(fileId); savePath(); syncAdd(); } else stampFile(); };
$('#dClose').onclick = () => closeFile(false);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFile(false); });

/* ---------------- watch path (exit) ---------------- */
function renderPath() {
  $('#pathCount').textContent = path.size;
  const ol = $('#pathList'); ol.innerHTML = '';
  const list = [...path].map((id) => byId[id]).sort((a, b) => a.y - b.y);
  if (!list.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'Nothing stamped yet. Open a star and add it, or add the essentials.'; ol.append(li); return; }
  list.forEach((t) => { const li = document.createElement('li'); li.style.setProperty('--c', uniById[t.u].color);
    li.innerHTML = '<i class="sw"></i><span class="tt"></span><span class="yy"></span><a target="_blank" rel="noopener">Watch</a>';
    li.querySelector('.tt').textContent = t.t; li.querySelector('.yy').textContent = t.y; li.querySelector('a').href = watchUrl(t); ol.append(li); });
}
$('#essentials').onclick = () => { TITLES.filter((t) => t.rel >= 4).forEach((t) => path.add(t.id)); savePath(); };
$('#copyLink').onclick = async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0]); toast('Link copied.'); } catch { toast('Copy did not work here. The address bar has the link.'); } };
$('#pathBtn').addEventListener('click', () => {});
renderPath();

/* ---------------- convergence: hold the timelines ---------------- */
let holding = false, holdAmt = 0, burst = 0, released = false;
const holdBtn = $('#holdBtn');
function setHold(on) {
  if (on === holding) return; holding = on; holdBtn.classList.toggle('held', on); document.body.classList.toggle('cine', on);
  if (!on && holdAmt > .6) { burst = 1; released = true; flash(1, DOOM.color); $('#convTitle').textContent = 'You let go. Everything collides.'; $('#convLede').textContent = 'Every universe lands in one film on December 18, 2026.'; }
}
holdBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); holdBtn.setPointerCapture(e.pointerId); setHold(true); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => holdBtn.addEventListener(ev, () => setHold(false)));
holdBtn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setHold(true); } });
holdBtn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') setHold(false); });

/* ---------------- flash + toast + incursion ---------------- */
const flashEl = $('#flash'); let flashExtra = 0;
function flash(a = 1) { flashExtra = Math.max(flashExtra, a); }
let toastT; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); }
let glitchKick = 0;
function incursion() {
  glitchKick = 1; flash(.45);
  const cross = ['dw', 'nwh', 'mom', 'tb'];
  stars.forEach((s) => { if (cross.includes(s.t.id)) { s.label.el.classList.remove('pulse'); void s.label.el.offsetWidth; s.label.el.classList.add('pulse'); } });
  if (chapter === 'starmap') toast('Incursion. The crossovers light up: Deadpool & Wolverine, No Way Home, Multiverse of Madness, Thunderbolts*.');
}

/* ---------------- camera choreography ---------------- */
const camPos = new THREE.Vector3(0, 2, 70), camLook = new THREE.Vector3(), tPos = new THREE.Vector3(), tLook = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
function tlPose(s, outPos, outLook) {
  s = clamp(s, 0, .99); const p = curve.getPointAt(s), tan = curve.getTangentAt(s), side = new THREE.Vector3().crossVectors(tan, up).normalize();
  outPos.copy(p).addScaledVector(tan, -11).addScaledVector(up, 2.6).addScaledVector(side, 3.2);
  outLook.copy(curve.getPointAt(Math.min(.999, s + .035)));
}
const pointer = { x: 0, y: 0, sx: 0, sy: 0 }; let twist = 0, zoom = 1;
addEventListener('pointermove', (e) => { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; });
let lastStage = 'A', state = { reveal: 0, branch: 0, glitch: 0, flash: 0, pull: 0, portalA: 0, labels: {} };
const A = new THREE.Vector3(), L = new THREE.Vector3();
function choreograph() {
  const p = S[chapter].p; let stage = 'A';
  state = { reveal: .02, branch: 0, glitch: 0, flash: 0, pull: 0, portalA: 0, flick: 0, swirl: 0, cine: false, vKey: null, vA: 0, vT: 0, tFrom: 'sacred', tTo: 'sacred', tAmt: 0, tProg: 0, tSpeed: 0, theme: 'sacred', tour: -1, tourU: 0 };
  let activeNode = -1;
  if (chapter === 'intro') {
    tlPose(0, A, L); const k = easeIO(p);
    tPos.set(0, 1.5, 78).lerp(A, k); tLook.copy(nodes[0].p).lerp(L, k);
    state.reveal = .03 + .05 * k;
  } else if (chapter === 'timeline') {
    const s = p * .9; tlPose(s, tPos, tLook); state.reveal = Math.min(1, s + .14);
    let best = -1, bd = 1; NODE_T.forEach((t, i) => { const d = Math.abs(t - (s + .07)); if (d < .09 && d < bd) { bd = d; best = i; } }); activeNode = best;
    let yr = 2008; for (let i = 0; i < 4; i++) if (s + .07 >= NODE_T[i]) yr = lerp(byId[TIMELINE[i]].y, byId[TIMELINE[i + 1]].y, clamp((s + .07 - NODE_T[i]) / (NODE_T[i + 1] - NODE_T[i])));
    yearsEl.textContent = Math.round(yr);
    // a portal between every pair of films: leave one theme, arrive in the next
    const pos = s + .07; state.theme = pos < NODE_T[0] ? 'im' : TIMELINE[4];
    for (let i = 0; i < 4; i++) { const u = (pos - NODE_T[i]) / (NODE_T[i + 1] - NODE_T[i]); if (u < 0 || u >= 1) continue;
      state.tFrom = TIMELINE[i]; state.tTo = TIMELINE[i + 1];
      state.tAmt = sstep(.26, .44, u) * (1 - sstep(.6, .78, u)); state.tProg = sstep(.36, .62, u); state.tSpeed = state.tAmt;
      state.theme = u < .5 ? TIMELINE[i] : TIMELINE[i + 1];
      state.vKey = TIMELINE[i] + '>' + TIMELINE[i + 1]; state.vA = sstep(.28, .36, u) * (1 - sstep(.9, .985, u)); state.vT = sstep(.3, .93, u); state.vU = u; }
    if (state.tAmt > .12 || (CLIPS[state.vKey] && state.vA > .12)) activeNode = -1;
    state.cine = state.tAmt > .5;
  } else if (chapter === 'branches') {
    // inside the portal: every branch universe in turn, morphing from one theme into the next
    stage = 'T'; tPos.copy(PORTAL).add(new THREE.Vector3(0, 0, -20)); tLook.copy(PORTAL).add(new THREE.Vector3(0, 0, -400));
    const f = p * TOUR.length, j = Math.min(TOUR.length - 1, Math.floor(f)), u = f - j;
    state.tFrom = j === 0 ? 'lk1' : TOUR[j - 1]; state.tTo = TOUR[j];
    state.vKey = (j === 0 ? 'eg' : TOUR[j - 1]) + '>' + TOUR[j]; state.vA = 1 - sstep(.5, .62, u); state.vT = sstep(0, .5, u);
    state.tAmt = 1; state.tProg = j === 0 ? 1 : sstep(.02, .4, u);
    state.tSpeed = j === 0 ? .25 : .25 + .9 * (1 - sstep(.3, .5, u)) * sstep(0, .06, u);
    if (j === 0) state.tSpeed = .25 + .9 * (1 - sstep(.05, .25, u));
    state.theme = state.tProg > .5 ? TOUR[j] : state.tFrom; state.tour = j; state.tourU = u;
    state.flash = Math.max(1 - sstep(0, .03, p), sstep(.975, 1, p));
    state.cine = true;
  } else if (chapter === 'nexus') {
    tlPose(.9, A, L); state.reveal = 1;
    const a = E.clone().add(new THREE.Vector3(0, 6, 34)), b = E.clone().add(new THREE.Vector3(10, 80, 70)), c = PORTAL.clone().add(new THREE.Vector3(0, 0, 40)), d = PORTAL.clone().add(new THREE.Vector3(0, 0, -6));
    if (p < .25) { const k = easeIO(p / .25); tPos.copy(A).lerp(a, k); tLook.copy(L).lerp(E, k); }
    else if (p < .7) { const k = easeIO((p - .25) / .45); tPos.copy(a).lerp(b, k); tLook.copy(E).lerp(E.clone().add(new THREE.Vector3(0, 0, -150)), k); }
    else { const k = easeIO((p - .7) / .3); tPos.copy(b).lerp(c, Math.min(1, k * 1.25)).lerp(d, clamp((k - .8) / .2)); tLook.copy(E.clone().add(new THREE.Vector3(0, 0, -150))).lerp(PORTAL.clone().add(new THREE.Vector3(0, 0, -200)), k); }
    state.glitch = sstep(.08, .16, p) * (1 - sstep(.3, .42, p));
    state.flick = sstep(.02, .12, p) * (1 - sstep(.3, .4, p));
    state.branch = ease((p - .22) / .45);
    state.portalA = sstep(.55, .75, p);
    state.flash = sstep(.9, .99, p);
    state.cine = p > .6;
  } else {
    stage = 'B';
    const cp = chapter === 'starmap' ? p : 1;
    const vp = chapter === 'convergence' ? p : 0;
    const ang = .5 + cp * 1.3 + vp * 1.1 + twist;
    const rad = lerp(lerp(500, 400, ease(cp)) * (chapter === 'starmap' ? zoom : 1), 170, ease(vp));
    const hgt = lerp(lerp(170, 90, ease(cp)), 26, ease(vp));
    tPos.set(B.x + Math.cos(ang) * rad, B.y + hgt, B.z + Math.sin(ang) * rad);
    tLook.copy(B);
    if (chapter === 'starmap') state.flash = 1 - sstep(0, .07, p);
    state.theme = 'doom';
    state.pull = chapter === 'convergence' ? sstep(.08, .9, p) : chapter === 'exit' ? 1 : 0;
    if (released) state.pull = Math.max(state.pull, .85);
    state.cine = chapter === 'convergence' && p > .2 && p < .95;
  }
  if (stage !== lastStage) { camPos.copy(tPos); camLook.copy(tLook); lastStage = stage; }
  return { stage, activeNode };
}

/* ---------------- main loop ---------------- */
const clock = new THREE.Clock(); let pullNow = 0, viewOff = 0;
/* generated portal clips (Emergent): scrubbed by scroll over the WebGL tunnel. Add a file to media/ and a line here. */
const CLIPS = { 'im>av': 'media/T01.mp4', 'av>cw': 'media/T02.mp4', 'cw>iw': 'media/T03.mp4', 'iw>eg': 'media/T04.mp4', 'eg>lk1': 'media/T05.mp4', 'lk1>wi': 'media/T06.mp4', 'wi>nwh': 'media/T07.mp4', 'nwh>mom': 'media/T08.mp4', 'mom>dw': 'media/T09.mp4', 'dw>ff': 'media/T10.mp4' };
// planned: av>cw T02 · cw>iw T03 · iw>eg T04 · eg>lk1 T05 · lk1>wi T06 · wi>nwh T07 · nwh>mom T08 · mom>dw T09 · dw>ff T10 · ff>doom T11
const clipEls = {}; const clipLayer = document.createElement('div'); clipLayer.className = 'clips'; document.body.insertBefore(clipLayer, $('.grain'));
function clip(key, warm) {
  if (!CLIPS[key]) return null;
  if (!clipEls[key]) { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('aria-hidden', 'true'); const c = { v, ready: false }; v.addEventListener('loadeddata', () => { c.ready = true; });
    // load the whole clip into memory so scrubbing works on any host, even one without byte-range support
    fetch(CLIPS[key]).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((bl) => { v.src = URL.createObjectURL(bl); })
      .catch(() => { v.src = CLIPS[key]; });
    v.addEventListener('error', () => { if (v.src.startsWith('blob:')) v.src = CLIPS[key]; else c.broken = true; });
    clipLayer.append(v); clipEls[key] = c; }
  return clipEls[key].broken ? null : clipEls[key];
}
let clipOn = null;
function warmClips() { const keys = chapter === 'intro' || chapter === 'timeline' ? ['im>av', 'av>cw', 'cw>iw', 'iw>eg'] : ['nexus', 'branches'].includes(chapter) ? ['eg>lk1', 'lk1>wi', 'wi>nwh', 'nwh>mom', 'mom>dw', 'dw>ff'] : []; keys.forEach((k) => clip(k)); }
setInterval(() => { if (document.body.classList.contains('entered')) warmClips(); }, 1500);
function showClip(key, t, a) {
  const c = key && a > .001 ? clip(key) : null;
  if (clipOn && clipOn !== c) clipOn.v.style.opacity = '0';
  clipOn = c; if (!c) return false;
  c.v.style.opacity = c.ready ? a.toFixed(3) : '0';
  if (c.ready && c.v.duration) { const want = t * (c.v.duration - .05); if (!c.v.seeking && Math.abs(c.v.currentTime - want) > 1 / 48) c.v.currentTime = want; }
  return c.ready;
}
let dive = null, themeNow = 'sacred'; const thNameEl = $('#thName');
function setTheme(id) { if (id === themeNow) return; themeNow = id; const T = THEMES[id] || THEMES.sacred;
  document.body.style.setProperty('--accent', T.accent); thNameEl.textContent = id === 'sacred' || id === 'doom' ? '' : T.name; }
/* the portal run: one card per branch universe */
const uniCard = $('#uniCard'), uniSteps = $('#uniSteps'); let uniNow = -2;
const FACE = { lk1: 'black', wi: 'cinzel', mom: 'cinzel', nwh: 'serif', dw: 'wide', ff: 'wide' };
function splitTitle(t) {
  for (const s of [': ', ' · ', ' in the ', ' & ']) { const i = t.indexOf(s); if (i > 0) return [t.slice(0, i), (s.length > 3 ? s.trim() + ' ' : '') + t.slice(i + s.length)]; }
  return [t, ''];
}
TOUR.forEach((id, j) => { const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button';
  const T = THEMES[id], [h1, l1] = splitTitle(byId[id].t);
  b.style.setProperty('--c', T.accent); b.style.setProperty('--ta', T.a); b.style.setProperty('--tb', T.b); b.dataset.m = T.m;
  b.innerHTML = '<em></em><span><b></b> <small></small></span>';
  b.querySelector('em').textContent = String(j + 1).padStart(2, '0'); b.querySelector('b').textContent = h1; b.querySelector('small').textContent = l1 || byId[id].y;
  b.setAttribute('aria-label', 'Portal ' + (j + 1) + ': ' + byId[id].t);
  b.onclick = () => goTo('branches', (j + .55) / TOUR.length); li.append(b); uniSteps.append(li); });
const uniTabs = $('#uniTabs'), uniFlag = $('#uniFlag');
function setUni(j) {
  if (j === uniNow) return; uniNow = j; uniCard.classList.toggle('on', j >= 0); uniTabs.classList.toggle('on', j >= 0); uniSteps.classList.toggle('on', j >= 0);
  $$('button', uniSteps).forEach((b, k) => b.classList.toggle('on', k === Math.max(j, state.tour)));
  if (j < 0) return; const id = TOUR[j], t = byId[id], u = uniById[t.u], f = (k) => uniCard.querySelector(`[data-f=${k}]`);
  const [h1, l1] = splitTitle(t.t);
  f('idx').textContent = 'Portal ' + String(j + 1).padStart(2, '0') + ' / ' + String(TOUR.length).padStart(2, '0');
  f('theme').textContent = THEMES[id].name; f('uni').textContent = u.code; f('year').textContent = t.y;
  f('rel').innerHTML = '<i>' + '◆'.repeat(t.rel) + '</i>' + '◇'.repeat(5 - t.rel);
  f('t1').textContent = h1; f('t2').textContent = l1; uniCard.dataset.face = FACE[id] || 'serif';
  uniCard.classList.remove('swap'); void uniCard.offsetWidth; uniCard.classList.add('swap');
  f('why').textContent = t.why; f('watch').href = watchUrl(t);
  f('open').onclick = (e) => openFile(id, e.clientX, e.clientY);
  uniFlag.textContent = u.name; $('[data-tab=watch]', uniTabs).href = watchUrl(t);
  $$('button', uniTabs).forEach((b) => (b.onclick = (e) => openFile(id, e.clientX, e.clientY)));
}
const tcEl = $('#tc'), reelEl = $('#reel'), chNameEl = $('#chName'); let tcLast = '', reelLast = -1;
function frame() {
  const dt = Math.min(.05, clock.getDelta()); const t = clock.elapsedTime;
  if (lenis) lenis.raf(performance.now());
  readScroll();
  const { stage, activeNode } = choreograph();
  // camera: damped follow + pointer parallax
  pointer.sx = lerp(pointer.sx, pointer.x, .05); pointer.sy = lerp(pointer.sy, pointer.y, .05);
  const damp = 1 - Math.pow(.0009, dt);
  camPos.lerp(tPos, damp); camLook.lerp(tLook, damp);
  camera.position.copy(camPos);
  const right = new THREE.Vector3().subVectors(camLook, camPos).cross(up).normalize();
  camera.position.addScaledVector(right, pointer.sx * (stage === 'B' ? 10 : 2.2)).addScaledVector(up, -pointer.sy * (stage === 'B' ? 6 : 1.4));
  camera.lookAt(camLook);
  viewOff = lerp(viewOff, stage === 'B' && chapter === 'starmap' && innerWidth > 820 ? .13 : 0, .06);
  if (Math.abs(viewOff) > .001) camera.setViewOffset(innerWidth, innerHeight, -viewOff * innerWidth, 0, innerWidth, innerHeight); else camera.clearViewOffset();
  sky.position.copy(camera.position);

  // stage A
  const showA = stage === 'A';
  [tlCore, tlHalo, tlDust, portal].forEach((o) => (o.visible = showA));
  tlCore.material.uniforms.uReveal.value = tlHalo.material.uniforms.uReveal.value = state.reveal;
  tlDust.material.uniforms.uReveal.value = state.reveal;
  [tlCore, tlHalo].forEach((m) => { m.material.uniforms.uTime.value = t; m.material.uniforms.uFlicker.value = state.flick; });
  nodes.forEach((n, i) => { const on = showA && n.t < state.reveal; n.halo.visible = n.core.visible = on;
    const act = i === activeNode ? 1 : 0; n.halo.material.opacity = lerp(n.halo.material.opacity, .45 + act * .4, .1);
    n.halo.scale.setScalar((3.5 + byId[n.id].rel * 1.1) * (1 + act * .3 + Math.sin(t * 2 + i) * .04));
    n.label.vis = on && (chapter === 'timeline' || chapter === 'intro') ? (act ? 1 : .55) : 0; });
  branches.forEach((b, k) => { const r = clamp(state.branch * 1.15 - k * .03); b.tube.visible = b.halo.visible = b.tip.visible = showA && r > 0;
    b.tube.material.uniforms.uReveal.value = b.halo.material.uniforms.uReveal.value = r; b.tube.material.uniforms.uTime.value = t;
    b.tip.material.opacity = sstep(.9, 1, r); b.label.vis = chapter === 'nexus' && r > .98 && S.nexus.p < .8 ? 1 : 0; });
  ringMat.uniforms.uTime.value = t; ringMat.uniforms.uA.value = state.portalA; portal.lookAt(camera.position);

  // portal tunnel (scroll-driven) + the case-file dive (time-driven)
  let tf = state.tFrom, tt = state.tTo, ta = state.tAmt, tp = state.tProg, ts = state.tSpeed;
  if (dive) { const k = (performance.now() - dive.t0) / 950; if (k >= 1) dive = null; else {
    const da = sstep(0, .28, k) * (1 - sstep(.62, 1, k)); if (da > ta) { tf = dive.from; tt = dive.to; ta = da; tp = sstep(.12, .5, k); ts = da; } } }
  if (REDUCED) { ta = stage === 'T' ? 1 : 0; ts = 0; }
  const clipShown = !dive && showClip(state.vKey, state.vT, state.vA);
  if (clipShown && chapter === 'timeline') ta = Math.min(ta, (1 - state.vA) * ta);
  tunnel.set(tf, tt, ta, tp, ts); tunnel.tick(dt, t);
  const fov = 55 + ta * ts * 16; if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  setTheme(state.theme);

  // stage B
  const showB = stage === 'B';
  [dust, disc, doomHalo, doomCore, doomOuter, shock].forEach((o) => (o.visible = showB));
  pullNow = lerp(pullNow, holding ? Math.min(state.pull, .55) : state.pull, holding ? .04 : .06);
  holdAmt = clamp(holdAmt + (holding ? dt / 1.4 : -dt / .8)); holdBtn.style.setProperty('--p', holdAmt.toFixed(3));
  const U = dust.material.uniforms; U.uTime.value = t; U.uPull.value = pullNow; U.uSwirl.value = lerp(U.uSwirl.value, holding ? 2.5 : .15, .05);
  UNIVERSES.forEach((u, k) => { U.uDim.value[k] = lerp(U.uDim.value[k], enabled.has(u.id) ? 1 : .08, .1); });
  const k2 = pullNow * pullNow;
  stars.forEach((s) => {
    const ang = pullNow * 3 * (.4 + s.seed * .25); const rel = vTmp.subVectors(s.home, B); const cs = Math.cos(ang), sn = Math.sin(ang);
    s.pos.set(rel.x * cs - rel.z * sn, rel.y, rel.x * sn + rel.z * cs).multiplyScalar(1 - k2 * .985).add(B);
    s.halo.position.copy(s.pos); s.core.position.copy(s.pos);
    const on = enabled.has(s.t.u); s.halo.visible = s.core.visible = showB; s.line.visible = showB && pullNow < .5;
    s.halo.material.opacity = lerp(s.halo.material.opacity, on ? .95 : .08, .1); s.core.material.opacity = s.halo.material.opacity;
    s.line.material.opacity = (on ? .32 : .03) * (1 - pullNow * 2);
    s.label.vis = showB && chapter === 'starmap' && S.starmap.p > .05 ? 1 : (chapter === 'convergence' && pullNow < .3 ? 1 - pullNow / .3 : 0);
    s.label.dim = !on; });
  const hot = 1 + pullNow * .55 + holdAmt * .25 + burst * 1.2;
  doomHalo.scale.setScalar(46 * hot * (1 + Math.sin(t * 1.4) * .04)); doomOuter.scale.setScalar(180 * (1 + pullNow * .3)); doomCore.scale.setScalar(9 * hot);
  doomOuter.material.opacity = .07 * (chapter === 'exit' ? .4 : 1); doomHalo.material.opacity = .75 * (chapter === 'exit' ? .5 : 1);
  doomHalo.material.color.set(holding ? '#FFC257' : DOOM.color);
  discMat.uniforms.uTime.value = t; disc.rotation.z = t * .05; discMat.uniforms.uA.value = 1 - burst;
  const sh = chapter === 'convergence' ? sstep(.86, 1, S.convergence.p) : chapter === 'exit' ? 1 : 0;
  const shockK = Math.max(sh, burst > 0 ? 1 - burst : 0);
  shock.scale.setScalar(20 + shockK * 520); shock.material.opacity = (sh > 0 && sh < 1) || burst > 0 ? (1 - shockK) * .9 : 0; shock.lookAt(camera.position);
  burst = Math.max(0, burst - dt * .6);
  doomLabel.vis = showB && pullNow < .2 && chapter === 'starmap' ? 1 : 0;

  // post
  glitchKick = Math.max(0, glitchKick - dt * 1.6);
  fx.uniforms.uTime.value = t; fx.uniforms.uGlitch.value = REDUCED ? 0 : Math.max(state.glitch, glitchKick);
  fx.uniforms.uWarm.value = lerp(fx.uniforms.uWarm.value, holding ? .5 : 0, .05);
  [tlDust, sky].forEach((m) => (m.material.uniforms.uTime.value = t));
  flashExtra = Math.max(0, flashExtra - dt * 1.5);
  flashEl.style.opacity = Math.min(1, state.flash + flashExtra).toFixed(3);
  document.body.classList.toggle('cine', state.cine || holding);

  // DOM
  setCard(chapter === 'timeline' && activeNode >= 0 ? TIMELINE[activeNode] : null, activeNode);
  setUni(chapter === 'branches' && state.tourU > .4 && state.tourU < .97 ? state.tour : -1);
  yearsEl.style.opacity = chapter === 'timeline' ? '1' : '0';
  heads.forEach((h) => h.el.classList.toggle('off', !(h.ch === chapter && S[h.ch].p >= h.a && S[h.ch].p <= h.b)));
  $('.glitchable').classList.toggle('on', chapter === 'nexus' && state.glitch > .2);
  $$('button', progress).forEach((b) => b.classList.toggle('on', b.dataset.go === (S.exit.p > .5 ? 'exit' : chapter)));
  placeLabels();
  // film frame: reel + running timecode (the whole scroll plays as one 2h 28m reel)
  const maxY = Math.max(1, document.documentElement.scrollHeight - innerHeight); const secs = clamp(scrollY() / maxY) * 8880;
  const tcNow = 'TC ' + [secs / 3600, (secs / 60) % 60, secs % 60, (secs * 24) % 24].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  if (tcNow !== tcLast) { tcEl.textContent = tcLast = tcNow; }
  const rIdx = S.exit.p > .5 ? 5 : ORDER.indexOf(chapter); if (rIdx !== reelLast) { reelLast = rIdx; reelEl.textContent = 'Reel ' + String(rIdx + 1).padStart(2, '0'); chNameEl.textContent = S[ORDER[rIdx]].el.dataset.name; }
  composer.render(dt);
  requestAnimationFrame(frame);
}

/* ---------------- resize + boot ---------------- */
function resize() { tunnel.resize(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); measure(); }
addEventListener('resize', resize);
(function countdown() {
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((new Date(2026, 11, 18) - today) / 864e5);
  $('#countdown').textContent = days > 1 ? 'Avengers: Doomsday · in cinemas Dec 18, 2026' : days === 1 ? 'Avengers: Doomsday is tomorrow' : 'Avengers: Doomsday, now in cinemas';
})();
measure();
document.fonts?.ready.then(measure);
document.body.classList.remove('is-loading');
requestAnimationFrame(() => document.body.classList.add('ready'));
requestAnimationFrame(frame);

/* ---------------- intro: dial, ticker, live countdown ---------------- */
(function intro() {
  const NS = 'http://www.w3.org/2000/svg', el = (n, at) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const spin = $('#dialSpin'), fixed = $('#dialFixed'); const Y0 = 2008, YN = 19, per = 360 / YN;
  const ang = (y) => (y - Y0) * per; // degrees, 2008 at 12 o'clock
  const pt = (deg, r) => [Math.sin(deg * Math.PI / 180) * r, -Math.cos(deg * Math.PI / 180) * r];
  spin.append(el('circle', { r: 470, class: 'ring dash' }), el('circle', { r: 440, class: 'ring' }), el('circle', { r: 300, class: 'ring dash' }));
  for (let i = 0; i < YN * 12; i++) { const d = i * per / 12, maj = i % 12 === 0; const [x1, y1] = pt(d, 440), [x2, y2] = pt(d, maj ? 458 : 448); spin.append(el('line', { x1, y1, x2, y2, class: 'tk' + (maj ? ' maj' : '') })); }
  for (let y = Y0; y < Y0 + YN; y++) { const t = el('text', { 'text-anchor': 'middle', transform: `rotate(${ang(y)}) translate(0,-478)`, class: y === 2026 ? 'doom' : '' }); t.textContent = y; spin.append(t); }
  const [ax, ay] = pt(ang(2026) - 3, 440), [bx, by] = pt(ang(2026) + per * .9, 440);
  spin.append(el('path', { d: `M${ax} ${ay} A440 440 0 0 1 ${bx} ${by}`, class: 'arc' }));
  TITLES.forEach((t, i) => { const [x, y] = pt(ang(t.y) + (i % 3 - 1) * 2.2, 410 - (i % 2) * 14); spin.append(el('circle', { cx: x, cy: y, r: 3.2 + t.rel * .5, fill: uniById[t.u].color, opacity: .9 })); });
  fixed.append(el('line', { x1: 0, y1: -300, x2: 0, y2: -430, class: 'hand' }));
  // ticker: every title in release order, twice for a seamless loop
  const tk = $('#ticker'); const list = [...TITLES].sort((a, b) => a.y - b.y);
  for (let k = 0; k < 2; k++) list.forEach((t) => { const sp = document.createElement('span'); sp.style.setProperty('--c', uniById[t.u].color); sp.innerHTML = '<i></i><span></span><b></b>'; sp.querySelector('span').textContent = t.t; sp.querySelector('b').textContent = t.y; sp.querySelector('span').style.padding = '0'; tk.append(sp); });
  // live countdown to the premiere (local midnight, Dec 18 2026)
  const target = new Date(2026, 11, 18).getTime(), cells = ['#cdD', '#cdH', '#cdM', '#cdS'].map((q) => $(q));
  const tickCd = () => { let d = Math.max(0, target - Date.now()) / 1000; const v = [Math.floor(d / 86400), Math.floor(d / 3600) % 24, Math.floor(d / 60) % 60, Math.floor(d) % 60];
    v.forEach((n, i) => { const tx = String(n).padStart(2, '0'); if (cells[i].textContent !== tx) cells[i].textContent = tx; }); };
  tickCd(); setInterval(tickCd, 1000);
  // scroll zooms the dial past you; the cursor tilts the headline
  const pin = $('#introPin'); let mx = 0, my = 0, smx = 0, smy = 0;
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
  (function loop() { smx += (mx - smx) * .06; smy += (my - smy) * .06; const ip = S.intro ? ease(S.intro.p) : 0;
    pin.style.setProperty('--ip', ip.toFixed(4)); pin.style.setProperty('--mx', smx.toFixed(4)); pin.style.setProperty('--my', smy.toFixed(4));
    $('#dial').style.rotate = (smx * 4).toFixed(3) + 'deg'; requestAnimationFrame(loop); })();
})();

/* ---------------- preloader gate ---------------- */
(function gate() {
  const bar = $('#gateBar'), pct = $('#gatePct'), go = $('#gateGo'); let shown = 0, target = 0, done = false;
  lenis && lenis.stop(); document.documentElement.style.overflow = 'hidden';
  const fontsReady = (document.fonts?.ready || Promise.resolve()).then(() => { target = Math.max(target, .7); });
  const t0 = performance.now();
  (function tick() {
    target = Math.max(target, Math.min(.65, (performance.now() - t0) / 1800));
    if (target >= .7 && performance.now() - t0 > 1400) target = 1;
    shown += (target - shown) * .12; if (target === 1 && shown > .995) shown = 1;
    bar.style.width = (shown * 100).toFixed(1) + '%'; pct.textContent = String(Math.round(shown * 100)).padStart(3, '0') + '%';
    if (shown === 1 && !done) { done = true; go.disabled = false; go.focus({ preventScroll: true }); measure(); }
    if (shown < 1) requestAnimationFrame(tick);
  })();
  const enter = () => { if (go.disabled || document.body.classList.contains('entered')) return; document.body.classList.add('entered'); document.documentElement.style.overflow = ''; lenis && lenis.start(); flash(.35); setTimeout(() => $('#gate').remove(), 1500); };
  go.addEventListener('click', enter);
  addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !document.body.classList.contains('entered')) { e.preventDefault(); enter(); } });
  fontsReady;
})();

/* ---------------- hand control ---------------- */
function enterPortal(x, y) {
  portalBurst(x, y, getComputedStyle(document.body).getPropertyValue('--accent').trim() || DOOM.color); flash(.5);
  const lab = document.elementFromPoint(x, y)?.closest('.lab');
  if (lab) { lab.click(); return; }                                   // a star: dive into its case file
  if (drawer.classList.contains('open')) { const i = TITLES.findIndex((t) => t.id === fileId); openFile(TITLES[(i + 1) % TITLES.length].id, x, y); return; }
  if (chapter === 'timeline') { const cur = S.timeline.p * .9 + .07; const k = NODE_T.findIndex((t) => t > cur + .01); if (k >= 0) { goTo('timeline', clamp((NODE_T[k] - .07) / .9)); return; } }
  if (chapter === 'branches') { const j = Math.floor(S.branches.p * TOUR.length) + 1; if (j < TOUR.length) { goTo('branches', (j + .55) / TOUR.length); return; } }
  if (chapter === 'nexus') { goTo('branches', .02); return; }
  const i = ORDER.indexOf(chapter); if (i < ORDER.length - 1) goTo(ORDER[i + 1], ORDER[i + 1] === 'starmap' ? .12 : 0);
}
// What your hands can do right now: one panel that follows you through the story.
const COACH = {
  intro: [['palm', '✋', 'Raise an open hand', 'step onto the timeline'], ['palm', '↕', 'Open palm up / down', 'move through time'], ['pinch', '🤏', 'Pinch', 'go through the portal'], ['fist', '✊', 'Close your open hand', 'click what you point at']],
  timeline: [['pinch', '🤏', 'Pinch', 'through the portal to the next film'], ['fist', '✊', 'Close your hand on a star', 'open its case file'], ['fist', '✊✊', 'Pull two fists apart', 'break the timeline']],
  nexus: [['pinch', '🤏', 'Pinch', 'fall into the portal'], ['fist', '✊✊', 'Pull two fists apart', 'tear it open'], ['palm', '↕', 'Open palm', 'move through time']],
  branches: [['pinch', '🤏', 'Pinch', 'through to the next universe'], ['fist', '✊', 'Close your hand on a button', 'click it: Watch, case file'], ['thumbs', '👍', 'Thumbs up', 'stamp it to your path']],
  starmap: [['pinch', '🤏', 'Pinch a star', 'dive into it'], ['point', '↻', 'Twist your hand', 'turn the multiverse'], ['pinch', '🤏🤏', 'Pinch with both hands', 'spread to zoom'], ['clap', '👏', 'Clap', 'trigger an incursion']],
  convergence: [['wide', '🙌', 'Both hands wide, hold', 'hold every timeline'], ['fist', '✊', 'Close your hand on Hold', 'hold for a moment'], ['pinch', '🤏', 'Pinch', 'on to the exit']],
  exit: [['fist', '✊', 'Close your hand on Watch', 'open it'], ['thumbs', '👍', 'Thumbs up', 'copy your watch path'], ['palm', '↕', 'Open palm', 'scroll']],
  file: [['fist', '✊', 'Close your hand on Watch now', 'click it'], ['pinch', '🤏', 'Pinch', 'through to the next file'], ['thumbs', '👍', 'Thumbs up', 'stamp it · hold a fist to close']],
};
const coachEl = $('#coach'); let coachKey = '';
function coachSync() {
  if (!hands) return; const k = drawer.classList.contains('open') ? 'file' : chapter; if (k === coachKey) return; coachKey = k;
  coachEl.innerHTML = ''; const h = document.createElement('p'); h.className = 'coach-h'; h.textContent = k === 'file' ? 'Case file' : (S[k]?.el.dataset.name || ''); coachEl.append(h);
  COACH[k].forEach(([pose, ico, what, does]) => { const r = document.createElement('div'); r.className = 'coach-r'; r.dataset.pose = pose;
    r.innerHTML = '<i></i><span><b></b><small></small></span>'; r.querySelector('i').textContent = ico; r.querySelector('b').textContent = what; r.querySelector('small').textContent = does; coachEl.append(r); });
}
function coachPose(pose) { $$('.coach-r', coachEl).forEach((r) => r.classList.toggle('live', r.dataset.pose === pose)); }
setInterval(coachSync, 300);

const handsBtn = $('#handsBtn'); const cursor = $('#handCursor'); let hands = null; let scrollTarget = null;
handsBtn.addEventListener('click', async () => {
  if (hands) { hands.stop(); hands = null; handsBtn.setAttribute('aria-pressed', 'false'); cursor.classList.remove('on'); $('#cam').classList.remove('on'); coachEl.classList.remove('on'); coachKey = ''; return; }
  handsBtn.querySelector('.lbl').textContent = 'Starting camera…';
  try {
    const mod = await import('./hands.js');
    hands = await mod.startHands({
      video: $('#video'), canvas: $('#camCanvas'), label: $('#gestureName'),
      onCursor(x, y, prog, pinching, pose) { coachPose(pose); cursor.classList.add('on'); cursor.style.transform = `translate3d(${x}px,${y}px,0)`; cursor.style.setProperty('--p', prog.toFixed(3)); cursor.classList.toggle('pinch', pinching);
        $$('.lab.hot').forEach((l) => l.classList.remove('hot')); const el = document.elementFromPoint(x, y); el?.closest('.lab')?.classList.add('hot'); },
      onPinch(x, y) { enterPortal(x, y); },
      onGrab(x, y) { const el = document.elementFromPoint(x, y); const target = el?.closest('button, a, .lab, [role=button]'); portalBurst(x, y, '#EFE9DC');
        if (target === holdBtn) { setHold(true); setTimeout(() => setHold(false), 1800); } else if (target) target.click(); },
      onPalmScroll(dy) { if (drawer.classList.contains('open')) { $('.drawer-in', drawer).scrollBy({ top: dy * 1.4 }); return; } scrollTarget = (scrollTarget ?? scrollY()) + dy; lenis ? lenis.scrollTo(scrollTarget, { duration: .6 }) : window.scrollTo({ top: scrollTarget }); },
      onPalmRest() { scrollTarget = null; },
      onSwipe(dir) {
        if (drawer.classList.contains('open')) { const i = TITLES.findIndex((t) => t.id === fileId); const n = TITLES[(i + dir + TITLES.length) % TITLES.length]; openFile(n.id, innerWidth * .7, innerHeight * .5); return; }
        if (chapter === 'timeline') { const cur = S.timeline.p * .9 + .07; let k = NODE_T.findIndex((t) => t > cur + .01); if (k < 0) k = NODE_T.length; const tgt = dir > 0 ? k : k - 2;
          if (tgt >= 0 && tgt < NODE_T.length) { goTo('timeline', clamp((NODE_T[tgt] - .07) / .9)); return; } }
        if (chapter === 'branches') { const j = clamp(Math.floor(S.branches.p * TOUR.length) + dir, -1, TOUR.length); if (j >= 0 && j < TOUR.length) { goTo('branches', (j + .55) / TOUR.length); return; } }
        const i = ORDER.indexOf(chapter); goTo(ORDER[clamp(i + dir, 0, ORDER.length - 1)], ORDER[i + dir] === 'starmap' ? .12 : 0); },
      onFist() { if (drawer.classList.contains('open')) closeFile(true); else { flash(.4); const i = ORDER.indexOf(chapter); goTo(ORDER[Math.max(0, i - 1)]); } },
      onThumbsUp() { if (drawer.classList.contains('open')) stampFile(); else if (chapter === 'branches' && uniNow >= 0) { path.add(TOUR[uniNow]); savePath(); toast('Stamped into your watch path: ' + byId[TOUR[uniNow]].t); } else if (chapter === 'exit') $('#copyLink').click(); },
      onRaise() { if (chapter === 'intro') { flash(.6); goTo('timeline'); } },
      onBreak() { if ((chapter === 'timeline' && S.timeline.p > .6) || chapter === 'nexus') { flash(.8); goTo('nexus', .35); } },
      onClap() { incursion(); },
      onTwist(d) { if (chapter === 'starmap') twist = clamp(twist + d * 1.5, -1.2, 1.2); },
      onZoom(d) { if (chapter === 'starmap') zoom = clamp(zoom - d * 2.2, .45, 1.6); },
      onArmsWide(on) { if (chapter === 'convergence') setHold(on); },
    });
    handsBtn.setAttribute('aria-pressed', 'true'); handsBtn.querySelector('.lbl').textContent = 'Hands on'; $('#cam').classList.add('on'); coachEl.classList.add('on'); coachSync();
    toast('Hand control is on. Point to aim, pinch to go through the portal, close your open hand to click, open palm up or down to move through time.');
  } catch (err) {
    hands = null; handsBtn.querySelector('.lbl').textContent = 'Hand control';
    toast('The camera is not available here' + (err && err.name ? ` (${err.name})` : '') + '. Hand control needs camera access on the live site; mouse, touch and keys work everywhere.');
  }
});
