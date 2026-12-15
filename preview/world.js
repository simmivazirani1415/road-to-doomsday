// Road to Doomsday v5 · world.js: the 3D timeline world.
//
// Time runs into the screen: stop k of the current order sits at z = -k * D. One bright trunk (the Sacred Timeline:
// steel core, emerald energy) runs from the start to Doomsday. Every other universe branches off the trunk shortly
// before its first stop, Nexus-style (the branch shoots out with a hot tip), runs around the trunk on its own lane,
// and finally spirals into the Doomsday well with every other line. Earth-616 titles sit on the trunk, wrapped by a
// gold strand. Crossovers (joins) are arcs of light that fire when you reach their first stop.
//
// The canvas is transparent (alpha, premultiplied) and sits above the space layer and the clip backdrop; all glow
// comes from the shaders (gaussian ribbons, sprites), no bloom and no full-screen post.
// Seven draw calls: thumbs, well disc, dust, speed streaks, lines (every line and arc in one mesh), nodes, sprites.
//
// API
//   const world = createWorld(canvas, { TITLES, UNIVERSES, DOOM, byId, uniById, reducedMotion })
//   world.setOrder(ids, { animate = true })    ids = the current order incl. 'doom' last
//   world.frame(dt, { f, speed, active, pointer: [x, y], clip, focus })
//   world.pick(clientX, clientY) -> id | null
//   world.screenOf(id) -> { x, y, visible }    CSS pixels, relative to the viewport
//   world.onEvent = (e) => {}                   e = { type: 'split' | 'cross' | 'merge' | 'arrive', id, uni, to? }
//   world.resize()   world.destroy()
import * as THREE from 'three';

const NL = 24;            // line slots: 0 trunk, 1 gold strand, 2..6 universes, 7..22 crossovers, 23 ambient dust
const AMB = NL - 1;
const ARC0 = 7;
const D = 32;             // world units between stops
const LOOK = 2.6;         // stops revealed ahead of the camera
const SPLIT_LEAD = 0.95;  // a branch splits when the camera is this many stops before its split point
const K0 = -1.9;          // the trunk starts here (behind stop 0)
const FXN = 44;           // sprite slots
const ATLAS_COLS = 5, ATLAS_ROWS = 4, CELL = 256;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeIO = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeIn = (t) => { t = clamp(t); return t * t * t; };
const hex3 = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const gauss = (r) => (r() + r() + r() - 1.5) / 1.5;

/* ------------------------------------------------------------------------------------------------ */
/* Shaders                                                                                          */
/* ------------------------------------------------------------------------------------------------ */
const COMMON = /* glsl */`
#define NL ${NL}
uniform float uTime, uPR, uDim, uGlitch, uFar;
uniform vec2 uRes, uFog;
uniform vec4 uCalm;
float hash1(float n){ return fract(sin(n) * 43758.5453); }
vec4 glitchClip(vec4 c){
  if (uGlitch < 0.002) return c;
  float band = floor((c.y / max(c.w, 1e-3) * 0.5 + 0.5) * 22.0) + floor(uTime * 18.0) * 13.0;
  c.x += step(0.6, hash1(band)) * (hash1(band + 5.3) - 0.5) * 0.26 * uGlitch * c.w;
  return c;
}
float fogF(float d){ return (1.0 - smoothstep(uFog.x, uFog.y, d)) * mix(1.0, 1.0 - 0.88 * smoothstep(30.0, 85.0, d), uFar); }
`;
const FCOMMON = COMMON + /* glsl */`
float calm(){ vec2 q = gl_FragCoord.xy / uRes; float c = uCalm.x < 0.5 ? q.x : q.y; return mix(uCalm.w, 1.0, smoothstep(uCalm.y, uCalm.z, c)); }
vec4 premul(vec3 c){ return vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0)); }
`;

// every line (trunk, gold strand, universes, crossovers) is one camera-facing ribbon with a gaussian core + halo
const RIBBON_VS = /* glsl */`${COMMON}
attribute vec3 aTan;
attribute vec4 aA;   // slot, reveal coordinate (k for lines, t for arcs), side -1|1, half-width (world)
attribute vec3 aCol;
attribute vec2 aC;   // fade, core whiteness
uniform float uR[NL]; uniform float uA[NL]; uniform float uHot[NL]; uniform float uTip[NL]; uniform float uCK[NL];
uniform float uMinPx;
varying vec3 vCol; varying vec4 vP; varying vec2 vQ;
void main(){
  int li = int(aA.x + 0.5);
  float R = uR[li], hot = uHot[li];
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = -mv.z;
  vec3 T = (modelViewMatrix * vec4(aTan, 0.0)).xyz; T /= max(length(T), 1e-5);
  vec4 c = projectionMatrix * mv;
  vec4 c2 = projectionMatrix * vec4(mv.xyz + T * max(0.05, abs(depth) * 0.02), 1.0);
  float asp = uRes.x / uRes.y;
  vec2 d = depth > 0.3 ? (c2.xy / c2.w - c.xy / c.w) * vec2(asp, 1.0) : T.xy;
  d = normalize(d + vec2(1e-7, 0.0));
  float w = aA.w * (1.0 + hot * 0.28);
  float ww = w * projectionMatrix[1][1];
  float hw = max(ww, uMinPx * uPR * 2.0 / uRes.y * max(c.w, 0.0));
  c.xy += vec2(-d.y, d.x) * vec2(1.0 / asp, 1.0) * hw * aA.z;
  gl_Position = glitchClip(c);
  float k = aA.y;
  float rev = 1.0 - smoothstep(R - 0.012, R + 0.012, k);
  float tip = smoothstep(R - uTip[li], R, k) * rev;
  float thin = clamp(ww / max(hw, 1e-6), 0.0, 1.0);
  vP = vec4(aA.z, uA[li] * aC.x * rev * fogF(depth) * uDim * (0.4 + 0.6 * sqrt(thin)) * mix(0.25, 1.0, smoothstep(5.0, 20.0, depth)), tip * tip * tip, k);
  vQ = vec2(uCK[li], aC.y);
  vCol = aCol * (1.0 + hot * 0.3);
}`;
const RIBBON_FS = /* glsl */`${FCOMMON}
uniform float uFlow;
varying vec3 vCol; varying vec4 vP; varying vec2 vQ;
void main(){
  float a = vP.y;
  if (a < 0.003) discard;
  float v2 = vP.x * vP.x;
  float core = exp(-v2 * vQ.x);
  float halo = exp(-v2 * 3.0) * (1.0 - v2);
  float pulse = smoothstep(0.955, 1.0, fract(vP.w * 0.5 - uTime * uFlow));
  vec3 coreCol = mix(vCol, vec3(0.93, 0.98, 0.95), vQ.y);
  vec3 c = vCol * halo * (0.34 + vP.z * 1.5) + coreCol * core * (0.85 + pulse * 1.4) + vec3(1.0) * core * vP.z * 2.6;
  gl_FragColor = premul(c * a * calm());
}`;

const DUST_VS = /* glsl */`${COMMON}
attribute vec4 aD;   // slot, k, size (world), phase
attribute vec3 aCol;
uniform float uR[NL]; uniform float uMove;
varying vec3 vCol; varying float vA;
void main(){
  int li = int(aD.x + 0.5);
  float R = uR[li];
  float rev = 1.0 - smoothstep(R - 0.1, R + 0.1, aD.y);
  vec3 p = position + vec3(sin(uTime * 0.3 + aD.w * 6.28), cos(uTime * 0.23 + aD.w * 4.0), sin(uTime * 0.2 + aD.w * 9.0)) * 0.45 * uMove;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  float tw = 0.6 + 0.4 * sin(uTime * (0.8 + aD.w * 2.0) + aD.w * 40.0);
  float px = aD.z * projectionMatrix[1][1] * uRes.y * 0.5 / max(depth, 0.1);
  gl_PointSize = clamp(px, 1.5 * uPR, 16.0 * uPR);
  gl_Position = glitchClip(projectionMatrix * mv);
  vA = rev * tw * fogF(depth) * uDim * step(0.5, depth) * clamp(px / (1.5 * uPR), 0.25, 1.0);
  vCol = aCol;
}`;
const DUST_FS = /* glsl */`${FCOMMON}
varying vec3 vCol; varying float vA;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float d2 = dot(q, q);
  if (d2 > 1.0 || vA < 0.003) discard;
  gl_FragColor = premul(vCol * exp(-d2 * 3.5) * (1.0 - d2) * vA * calm());
}`;

const STREAK_VS = /* glsl */`${COMMON}
attribute vec2 aS;   // 0 head | 1 tail, phase
uniform float uStreak, uStreakA;
varying float vA; varying float vPh;
void main(){
  vec3 p = position; p.z += uStreak * aS.x * (0.5 + aS.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vA = uStreakA * (1.0 - aS.x * 0.92) * fogF(-mv.z) * uDim * step(0.5, -mv.z);
  vPh = aS.y;
}`;
const STREAK_FS = /* glsl */`${FCOMMON}
varying float vA; varying float vPh;
void main(){ gl_FragColor = premul(mix(vec3(0.55, 1.0, 0.75), vec3(0.85, 0.9, 0.95), vPh) * vA * calm()); }`;

const NODE_VS = /* glsl */`${COMMON}
attribute vec3 iPos; attribute vec3 iCol; attribute vec4 iSt;   // alpha, size, current, essential
varying vec2 vUv; varying vec3 vCol; varying vec4 vSt;
void main(){
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float depth = max(-mv.z, 0.1);
  float sz = iSt.y;
  float px = sz * projectionMatrix[1][1] * uRes.y * 0.5 / depth;
  sz *= max(1.0, 16.0 * uPR / max(px, 1e-3));
  mv.xy += position.xy * sz;
  gl_Position = glitchClip(projectionMatrix * mv);
  vUv = uv; vCol = iCol; vSt = iSt;
  vSt.x *= fogF(depth) * uDim * step(0.5, -mv.z) * smoothstep(10.0, 20.0, -mv.z);
}`;
const NODE_FS = /* glsl */`${FCOMMON}
uniform vec3 uBrass;
varying vec2 vUv; varying vec3 vCol; varying vec4 vSt;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float d2 = dot(p, p);
  if (d2 > 1.0 || vSt.x < 0.003) discard;
  float d = sqrt(d2), cur = vSt.z;
  float core = exp(-d2 * (48.0 - cur * 24.0));
  float halo = exp(-d2 * 5.0) * (1.0 - d2);
  float ring = smoothstep(0.05, 0.0, abs(d - 0.34));
  float ess = smoothstep(0.035, 0.0, abs(d - 0.47)) * vSt.w;
  vec3 c = vCol * (halo * (0.5 + cur * 0.6) + ring * 0.95) + vec3(1.0) * core * (1.15 + cur * 1.4) + uBrass * ess * 0.9;
  gl_FragColor = premul(c * vSt.x * calm());
}`;

const THUMB_VS = /* glsl */`${COMMON}
attribute vec3 iPos; attribute vec4 iTh; attribute vec3 iCol;   // alpha, size, cell u, cell v
varying vec2 vQ; varying vec4 vTh; varying vec3 vCol;
void main(){
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float depth = max(-mv.z, 0.1);
  float S = iTh.y;
  float px = S * projectionMatrix[1][1] * uRes.y * 0.5 / depth;
  vec2 q = vec2(position.x, (position.y + 0.5) * 1.6);   // x -0.5..0.5, y 0..1.6 above the node
  mv.xy += q * S;
  gl_Position = glitchClip(projectionMatrix * mv);
  vQ = q; vTh = iTh; vCol = iCol;
  vTh.x *= fogF(depth) * uDim * smoothstep(20.0 * uPR, 44.0 * uPR, px) * (1.0 - smoothstep(170.0 * uPR, 240.0 * uPR, px)) * smoothstep(9.0, 17.0, depth);
}`;
const THUMB_FS = /* glsl */`${FCOMMON}
uniform sampler2D uAtlas; uniform vec2 uCell;
varying vec2 vQ; varying vec4 vTh; varying vec3 vCol;
void main(){
  if (vTh.x < 0.003) discard;
  vec2 cq = vQ - vec2(0.0, 1.08); float d = length(cq) * 2.0;
  float stem = smoothstep(0.02, 0.0, abs(vQ.x)) * smoothstep(0.1, 0.24, vQ.y) * (1.0 - smoothstep(0.54, 0.6, vQ.y));
  if (d > 1.06 && stem < 0.01) discard;
  vec4 tx = texture2D(uAtlas, vTh.zw + (cq + 0.5) * uCell);
  float mask = smoothstep(1.0, 0.7, d);
  float rim = smoothstep(0.05, 0.0, abs(d - 0.97));
  float cl = calm() * vTh.x;
  float lum = max(tx.r, max(tx.g, tx.b));   // renders are objects on black: black reads as glass, not a dark disc
  vec3 c = tx.rgb * mask * 1.08 + vCol * (rim * 0.75 + stem * 0.7) + vCol * mask * 0.05;
  float a = max(mask * clamp(0.22 + lum * 1.6, 0.0, 0.92), max(rim, stem) * 0.8);
  gl_FragColor = vec4(c * cl, a * cl);
}`;

const FX_VS = /* glsl */`${COMMON}
attribute vec3 iPos; attribute vec3 iCol; attribute vec4 iP;   // w, h, alpha, type
varying vec2 vUv; varying vec3 vCol; varying vec2 vT;
void main(){
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float vis = step(0.5, -mv.z);
  float bottom = step(3.5, iP.w);   // the beam grows up from its anchor
  mv.xy += vec2(position.x * iP.x, (position.y + 0.5 * bottom) * iP.y);
  gl_Position = projectionMatrix * mv;
  vUv = uv; vCol = iCol; vT = vec2(iP.z * vis * uDim, iP.w);
}`;
const FX_FS = /* glsl */`${FCOMMON}
varying vec2 vUv; varying vec3 vCol; varying vec2 vT;
void main(){
  float a = vT.x; if (a < 0.003) discard;
  vec2 p = vUv * 2.0 - 1.0; float d2 = dot(p, p), d = sqrt(d2);
  int ty = int(vT.y + 0.5);
  vec3 c;
  if (ty == 0) {          // soft glow
    if (d2 > 1.0) discard;
    c = vCol * exp(-d2 * 4.5) * (1.0 - d2) + vec3(1.0) * exp(-d2 * 50.0) * 0.7;
  } else if (ty == 1) {   // shock ring
    c = vCol * (smoothstep(0.07, 0.0, abs(d - 0.9)) * 1.3 + smoothstep(0.95, 0.2, d) * 0.07);
  } else if (ty == 2) {   // flare: hot core + anamorphic streaks
    float core = exp(-d2 * 70.0), glow = exp(-d2 * 9.0) * max(0.0, 1.0 - d2);
    float sx = exp(-abs(p.y) * 90.0) * max(0.0, 1.0 - abs(p.x)), sy = exp(-abs(p.x) * 90.0) * max(0.0, 1.0 - abs(p.y)) * 0.45;
    c = vCol * (glow * 0.75 + (sx + sy) * 0.8) + vec3(1.0) * (core * 1.7 + (sx + sy) * 0.4);
  } else if (ty == 3) {   // the current stop: pulse rings
    float r = 0.0;
    for (int i = 0; i < 3; i++) { float ph = fract(uTime * 0.42 + float(i) / 3.0); r += smoothstep(0.03, 0.0, abs(d - (0.3 + ph * 0.66))) * (1.0 - ph) * (1.0 - ph); }
    float base = smoothstep(0.028, 0.0, abs(d - 0.3)) * 1.2 + smoothstep(0.012, 0.0, abs(d - 0.355)) * 0.6;
    float tick = smoothstep(0.02, 0.0, abs(d - 0.255)) * step(0.82, fract(atan(p.y, p.x) / 6.2832 * 24.0 + uTime * 0.05));
    c = vCol * (r * 0.9 + base + tick * 0.7) + vec3(1.0) * base * 0.3;
  } else {                // the current stop: a quiet beam
    float y = vUv.y;
    c = vCol * exp(-p.x * p.x * 26.0) * (1.0 - y) * (1.0 - y) * 0.5 + vec3(1.0) * exp(-p.x * p.x * 400.0) * pow(1.0 - y, 3.0) * 0.45;
  }
  gl_FragColor = premul(c * a * calm());
}`;

const DISC_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DISC_FS = /* glsl */`${FCOMMON}
uniform float uA; uniform vec3 uDoom;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
  float band = smoothstep(0.08, 0.34, r) * smoothstep(1.0, 0.48, r);
  float sw = a + log(max(r, 0.01)) * 2.6 - uTime * 0.42;
  float str = 0.3 + 0.35 * (0.5 + 0.5 * sin(sw * 3.0)) + 0.45 * pow(0.5 + 0.5 * sin(sw * 9.0 + r * 4.0), 6.0);
  vec3 c = mix(uDoom, vec3(0.88, 1.0, 0.93), smoothstep(0.55, 0.15, r)) * band * str * 0.62;
  c += vec3(0.8, 1.0, 0.9) * exp(-r * r * 30.0) * 0.8;
  gl_FragColor = premul(c * uA * uDim * calm());
}`;

/* ------------------------------------------------------------------------------------------------ */
export function createWorld(canvas, opts = {}) {
  const { TITLES, UNIVERSES, DOOM = {}, byId, uniById } = opts;
  const reduced = !!opts.reducedMotion;
  const isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // every colour here is already a display colour
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 6000);

  const EMER = hex3(DOOM.color || '#3DFF8A');
  const BRASS = hex3(DOOM.brass || '#D4AF55');
  const GOLD = hex3((uniById.u616 && uniById.u616.color) || '#FFC257');
  const WHITE = [1, 1, 1];
  const UNI = UNIVERSES.slice().sort((a, b) => a.lane - b.lane);
  const uniSlot = {}; { let s = 2; UNI.forEach((u) => { if (u.id !== 'u616' && s < ARC0) uniSlot[u.id] = s++; }); }

  /* ---------- shared uniforms ---------- */
  const U = {
    uTime: { value: 0 }, uPR: { value: 1 }, uDim: { value: 1 }, uGlitch: { value: 0 }, uFar: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) }, uFog: { value: new THREE.Vector2(160, 340) }, uCalm: { value: new THREE.Vector4(0, 0.27, 0.47, 0.62) },
  };
  const LU = {
    uR: { value: new Float32Array(NL) }, uA: { value: new Float32Array(NL) }, uHot: { value: new Float32Array(NL) },
    uTip: { value: new Float32Array(NL) }, uCK: { value: new Float32Array(NL) },
  };
  const blend = (over) => ({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
  });
  const ribbonMat = new THREE.ShaderMaterial({ vertexShader: RIBBON_VS, fragmentShader: RIBBON_FS, uniforms: { ...U, ...LU, uMinPx: { value: 1.6 }, uFlow: { value: 0.22 } }, side: THREE.DoubleSide, ...blend(false) });
  const dustMat = new THREE.ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, uniforms: { ...U, uR: LU.uR, uMove: { value: reduced ? 0 : 1 } }, ...blend(false) });
  const streakMat = new THREE.ShaderMaterial({ vertexShader: STREAK_VS, fragmentShader: STREAK_FS, uniforms: { ...U, uStreak: { value: 0 }, uStreakA: { value: 0 } }, ...blend(false) });
  const nodeMat = new THREE.ShaderMaterial({ vertexShader: NODE_VS, fragmentShader: NODE_FS, uniforms: { ...U, uBrass: { value: new THREE.Vector3(...BRASS) } }, ...blend(false) });
  const fxMat = new THREE.ShaderMaterial({ vertexShader: FX_VS, fragmentShader: FX_FS, uniforms: { ...U }, ...blend(false) });
  const discMat = new THREE.ShaderMaterial({ vertexShader: DISC_VS, fragmentShader: DISC_FS, uniforms: { ...U, uA: { value: 0.5 }, uDoom: { value: new THREE.Vector3(...EMER) } }, side: THREE.DoubleSide, ...blend(false) });

  /* ---------- artifact thumbnails: one atlas, filled lazily ---------- */
  const atlasCv = document.createElement('canvas'); atlasCv.width = ATLAS_COLS * CELL; atlasCv.height = ATLAS_ROWS * CELL;
  const atlasCx = atlasCv.getContext('2d');
  const atlas = new THREE.CanvasTexture(atlasCv);
  atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.anisotropy = 2;
  const thumbMat = new THREE.ShaderMaterial({ vertexShader: THUMB_VS, fragmentShader: THUMB_FS, uniforms: { ...U, uAtlas: { value: atlas }, uCell: { value: new THREE.Vector2(1 / ATLAS_COLS, 1 / ATLAS_ROWS) } }, ...blend(true) });

  /* ---------- stations (instanced, one per title, stable order) ---------- */
  const NS = TITLES.length;
  const stations = TITLES.map((t, i) => {
    const isDoom = t.id === 'doom';
    const u = uniById[t.u];
    const col = isDoom ? EMER : t.u === 'u616' ? GOLD : hex3((u && u.color) || '#FFFFFF');
    return {
      id: t.id, i, uni: t.u, isDoom, col, rel: t.rel || 0, ess: t.essential ? 1 : 0,
      pos: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      alpha: 0, thumbA: 0, img: 0, imgEl: null, cell: [(i % ATLAS_COLS) / ATLAS_COLS, 1 - (Math.floor(i / ATLAS_COLS) + 1) / ATLAS_ROWS],
      vis: 0, cur: 0, ghost: 0,
    };
  });
  const stById = Object.fromEntries(stations.map((s) => [s.id, s]));
  function quadInstanced(attrs, count) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index; g.setAttribute('position', plane.attributes.position); g.setAttribute('uv', plane.attributes.uv);
    const out = {};
    for (const [name, size] of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); out[name] = a; }
    g.instanceCount = count;
    return { g, a: out };
  }
  const nodeQ = quadInstanced([['iPos', 3], ['iCol', 3], ['iSt', 4]], NS);
  const thumbQ = quadInstanced([['iPos', 3], ['iTh', 4], ['iCol', 3]], NS);
  stations.forEach((s, i) => { nodeQ.a.iCol.array.set(s.col, i * 3); thumbQ.a.iCol.array.set(mix3(s.col, WHITE, 0.25), i * 3); });
  const fxQ = quadInstanced([['iPos', 3], ['iCol', 3], ['iP', 4]], FXN);
  const nodes = new THREE.Mesh(nodeQ.g, nodeMat);
  const thumbs = new THREE.Mesh(thumbQ.g, thumbMat);
  const sprites = new THREE.Mesh(fxQ.g, fxMat);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), discMat);
  [thumbs, disc, nodes, sprites].forEach((m) => { m.frustumCulled = false; });
  thumbs.renderOrder = 1; disc.renderOrder = 2; nodes.renderOrder = 6; sprites.renderOrder = 7;
  scene.add(thumbs, disc, nodes, sprites);
  let lines = null, dust = null, streaks = null;

  /* ------------------------------------------------------------------------------------------------ */
  /* layout: where every line, station and arc sits for a given order                                 */
  /* ------------------------------------------------------------------------------------------------ */
  function trunkPos(L, k, out) {
    const s = 1 - sstep(L.N1 - 2.6, L.N1, k);   // straightens into the well
    out.x = (7 * Math.sin(k * 0.37 + 0.6) + 2.6 * Math.sin(k * 0.83 + 2.1)) * s;
    out.y = 3.4 * Math.sin(k * 0.29 + 1.7) * s;
    out.z = -k * D;
    return out;
  }
  function linePos(L, ln, k, out) {
    trunkPos(L, k, out);
    if (!ln || ln.kind === 'trunk') return out;
    if (ln.kind === 'helix') {
      const rr = 1.5 * (1 - sstep(L.N1 - 1.4, L.N1, k)), a = k * Math.PI + 0.4;
      out.x += Math.cos(a) * rr; out.y += Math.sin(a) * rr; return out;
    }
    if (k <= ln.kb) return out;
    const grow = easeIO((k - ln.kb) / (ln.k1 - 0.1 - ln.kb));
    const cv = easeIO((k - ln.kc) / (L.N1 - ln.kc));
    const phi = ln.theta + 0.2 * Math.sin(k * 0.47 + ln.theta * 3) + cv * 2.3;
    const r = ln.R * (1 + 0.08 * Math.sin(k * 0.9 + ln.theta * 5)) * grow * (1 - cv);
    out.x += Math.cos(phi) * r; out.y += Math.sin(phi) * r * 0.8;
    return out;
  }
  const _b = [new THREE.Vector3(), new THREE.Vector3()];
  function bezier(a, out, t) {
    const u = 1 - t;
    return out.set(
      u * u * u * a.p0.x + 3 * u * u * t * a.p1.x + 3 * u * t * t * a.p2.x + t * t * t * a.p3.x,
      u * u * u * a.p0.y + 3 * u * u * t * a.p1.y + 3 * u * t * t * a.p2.y + t * t * t * a.p3.y,
      u * u * u * a.p0.z + 3 * u * u * t * a.p1.z + 3 * u * t * t * a.p2.z + t * t * t * a.p3.z);
  }
  function makeLayout(ids) {
    const N = ids.length, N1 = N - 1, kOf = {};
    ids.forEach((id, k) => { kOf[id] = k; });
    const L = { ids: ids.slice(), N, N1, kOf, lines: [], arcs: [], lineOf: {} };
    L.lines[0] = { slot: 0, kind: 'trunk', uni: 'u616', kb: K0 };
    L.lines[1] = { slot: 1, kind: 'helix', uni: 'u616', kb: K0 };
    UNI.forEach((u) => {
      const slot = uniSlot[u.id]; if (!slot) return;
      const ks = ids.filter((id) => id !== 'doom' && byId[id] && byId[id].u === u.id).map((id) => kOf[id]).sort((a, b) => a - b);
      if (!ks.length) return;
      const k1 = ks[0], kl = ks[ks.length - 1];
      L.lines[slot] = {
        slot, kind: 'uni', uni: u.id, col: hex3(u.color), theta: (90 - u.lane * 58) * Math.PI / 180, R: 16.5 + (Math.abs(u.lane) % 2) * 2.5,
        k1, kl, kb: k1 - 0.85, kc: Math.max(kl + 0.4, N1 - 2.5), firstId: ids[k1],
      };
    });
    ids.forEach((id) => { L.lineOf[id] = (id === 'doom' || !byId[id] || byId[id].u === 'u616' || !uniSlot[byId[id].u]) ? L.lines[0] : L.lines[uniSlot[byId[id].u]]; });
    // crossovers
    let slot = ARC0;
    ids.forEach((id) => (byId[id] && byId[id].joins || []).forEach((j) => {
      if (kOf[j.to] === undefined || slot >= AMB) return;
      const kA = kOf[id], kB = kOf[j.to];
      const p0 = linePos(L, L.lineOf[id], kA, new THREE.Vector3()), p3 = linePos(L, L.lineOf[j.to], kB, new THREE.Vector3());
      const mk = (kA + kB) / 2, tm = trunkPos(L, mk, new THREE.Vector3());
      const mid = p0.clone().add(p3).multiplyScalar(0.5);
      const out = new THREE.Vector3(mid.x - tm.x, mid.y - tm.y, 0);
      if (out.lengthSq() < 4) out.set(0, 1, 0); out.normalize();
      const lift = 7 + p0.distanceTo(p3) * 0.11;
      const off = out.multiplyScalar(lift).add(new THREE.Vector3(0, lift * 0.55, 0));
      const p1 = p0.clone().lerp(p3, 0.22).add(off), p2 = p0.clone().lerp(p3, 0.78).add(off);
      const colOf = (x) => (x === 'doom' ? EMER : byId[x].u === 'u616' ? GOLD : hex3(uniById[byId[x].u].color));
      L.arcs.push({ slot: slot++, from: id, to: j.to, kA, kB, p0, p1, p2, p3, cA: colOf(id), cB: colOf(j.to), uni: byId[id].u });
    }));
    return L;
  }

  /* ---------- geometry ---------- */
  function buildRibbons(L) {
    const strips = [];
    const tmp = new THREE.Vector3();
    const strip = (slot, n, fill, white) => {
      const P = new Float32Array(n * 3), K = new Float32Array(n), C = new Float32Array(n * 3), F = new Float32Array(n), W = new Float32Array(n);
      for (let i = 0; i < n; i++) { const o = fill(i, tmp); P[i * 3] = tmp.x; P[i * 3 + 1] = tmp.y; P[i * 3 + 2] = tmp.z; K[i] = o.k; C.set(o.c, i * 3); F[i] = o.f; W[i] = o.w; }
      strips.push({ slot, n, P, K, C, F, W, white });
    };
    const { N1 } = L;
    const nT = Math.ceil((N1 - K0) / 0.05) + 1;
    strip(0, nT, (i, out) => { const k = Math.min(N1, K0 + i * 0.05); trunkPos(L, k, out);
      return { k, c: mix3(EMER, [0.55, 1, 0.75], sstep(N1 - 3, N1, k)), f: sstep(K0, K0 + 1.4, k), w: 2.3 }; }, 1);
    const nH = Math.ceil((N1 - K0) / 0.04) + 1;
    strip(1, nH, (i, out) => { const k = Math.min(N1, K0 + i * 0.04); linePos(L, L.lines[1], k, out);
      return { k, c: GOLD, f: sstep(K0 + 0.4, K0 + 1.8, k) * 0.9, w: 0.42 }; }, 0.3);
    for (let s = 2; s < ARC0; s++) {
      const ln = L.lines[s]; if (!ln) continue;
      const n = Math.ceil((N1 - ln.kb) / 0.05) + 1;
      strip(s, n, (i, out) => { const k = Math.min(N1, ln.kb + i * 0.05); linePos(L, ln, k, out);
        const grow = easeIO((k - ln.kb) / (ln.k1 - 0.1 - ln.kb)), cv = easeIO((k - ln.kc) / (N1 - ln.kc));
        return { k, c: mix3(ln.col, EMER, cv * cv), f: sstep(ln.kb, ln.kb + 0.1, k), w: 1.45 * (0.3 + 0.7 * grow) * (1 - 0.35 * cv) }; }, 0.5);
    }
    L.arcs.forEach((a) => {
      const n = 90;
      strip(a.slot, n, (i, out) => { const t = i / (n - 1); bezier(a, out, t);
        return { k: t, c: mix3(a.cA, a.cB, t), f: sstep(0, 0.03, t), w: 0.75 }; }, 0.55);
    });
    let nS = 0; strips.forEach((s) => { nS += s.n; });
    const nv = nS * 2;
    const pos = new Float32Array(nv * 3), tan = new Float32Array(nv * 3), A = new Float32Array(nv * 4), col = new Float32Array(nv * 3), C2 = new Float32Array(nv * 2);
    const idx = new Uint32Array((nS - strips.length) * 6);
    let v = 0, ii = 0;
    for (const s of strips) {
      for (let i = 0; i < s.n; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(s.n - 1, i + 1);
        const tx = s.P[i1 * 3] - s.P[i0 * 3], ty = s.P[i1 * 3 + 1] - s.P[i0 * 3 + 1], tz = s.P[i1 * 3 + 2] - s.P[i0 * 3 + 2];
        for (let side = -1; side <= 1; side += 2) {
          pos[v * 3] = s.P[i * 3]; pos[v * 3 + 1] = s.P[i * 3 + 1]; pos[v * 3 + 2] = s.P[i * 3 + 2];
          tan[v * 3] = tx; tan[v * 3 + 1] = ty; tan[v * 3 + 2] = tz;
          A[v * 4] = s.slot; A[v * 4 + 1] = s.K[i]; A[v * 4 + 2] = side; A[v * 4 + 3] = s.W[i];
          col[v * 3] = s.C[i * 3]; col[v * 3 + 1] = s.C[i * 3 + 1]; col[v * 3 + 2] = s.C[i * 3 + 2];
          C2[v * 2] = s.F[i]; C2[v * 2 + 1] = s.white;
          v++;
        }
        if (i < s.n - 1) { const b = v - 2; idx[ii++] = b; idx[ii++] = b + 1; idx[ii++] = b + 2; idx[ii++] = b + 1; idx[ii++] = b + 3; idx[ii++] = b + 2; }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aTan', new THREE.BufferAttribute(tan, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(A, 4));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aC', new THREE.BufferAttribute(C2, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
  function buildDust(L) {
    const r = rng(L.N1 * 977 + L.ids.join('').length * 31 + L.ids.indexOf('lk1') * 7);
    const items = []; const p = new THREE.Vector3();
    const add = (slot, k, x, y, z, c, s) => items.push(x, y, z, slot, k, s, r(), c[0], c[1], c[2]);
    const { N1 } = L;
    for (let i = 0; i < 1500; i++) {
      const k = K0 + r() * (N1 - K0); trunkPos(L, k, p);
      const rad = 0.8 + Math.abs(gauss(r)) * 7, a = r() * Math.PI * 2;
      const c = mix3(EMER, WHITE, r() * 0.6).map((x) => x * (0.3 + r() * 0.7));
      add(0, k, p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad * 0.8, p.z + gauss(r) * 2, c, 0.16 + r() * r() * 0.5);
    }
    for (let s = 2; s < ARC0; s++) {
      const ln = L.lines[s]; if (!ln) continue;
      for (let i = 0; i < 340; i++) {
        const k = ln.kb + Math.pow(r(), 0.8) * (N1 - ln.kb); linePos(L, ln, k, p);
        const rad = 0.4 + Math.abs(gauss(r)) * 4.5, a = r() * Math.PI * 2;
        const c = mix3(ln.col, WHITE, r() * 0.4).map((x) => x * (0.3 + r() * 0.7));
        add(s, k, p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad, p.z + gauss(r) * 1.5, c, 0.14 + r() * r() * 0.45);
      }
    }
    for (let i = 0; i < 1100; i++) {   // ambient depth dust, always visible
      const z = 80 - r() * (N1 * D + 260), a = r() * Math.PI * 2, rad = 34 + r() * 150;
      const c = (r() > 0.85 ? mix3(EMER, WHITE, 0.5) : [0.8, 0.85, 0.88]).map((x) => x * (0.15 + r() * 0.35));
      add(AMB, 0, Math.cos(a) * rad, Math.sin(a) * rad * 0.7, z, c, 0.4 + r() * r() * 1.4);
    }
    const n = items.length / 10;
    const pos = new Float32Array(n * 3), aD = new Float32Array(n * 4), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 10;
      pos[i * 3] = items[o]; pos[i * 3 + 1] = items[o + 1]; pos[i * 3 + 2] = items[o + 2];
      aD[i * 4] = items[o + 3]; aD[i * 4 + 1] = items[o + 4]; aD[i * 4 + 2] = items[o + 5]; aD[i * 4 + 3] = items[o + 6];
      col[i * 3] = items[o + 7]; col[i * 3 + 1] = items[o + 8]; col[i * 3 + 2] = items[o + 9];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aD', new THREE.BufferAttribute(aD, 4));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    return g;
  }
  function buildStreaks(L) {
    const r = rng(4242 + L.N1); const n = 460;
    const pos = new Float32Array(n * 6), aS = new Float32Array(n * 4); const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const k = K0 + r() * (L.N1 - K0 + 1); trunkPos(L, k, p);
      const a = r() * Math.PI * 2, rad = 7 + r() * 48, ph = r();
      const x = p.x + Math.cos(a) * rad, y = p.y + Math.sin(a) * rad * 0.75, z = p.z;
      pos.set([x, y, z, x, y, z], i * 6); aS.set([0, ph, 1, ph], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aS', new THREE.BufferAttribute(aS, 2));
    return g;
  }

  /* ---------- state ---------- */
  let lay = null;           // the layout the geometry shows
  let morph = null;         // order change in progress
  const splitP = new Float32Array(NL), splitT = new Float32Array(NL);   // per-slot reveal progress for branches + arcs
  const Rt = new Float32Array(NL);    // target reveal per slot (before the order-change retract)
  const ghost = new Float32Array(NS);
  let fNow = -1.2, prevF = -1.2, arrived = -1, mergeArmed = true;
  let time = 0, shaderTime = 0, first = true, destroyed = false;
  let vw = 1, vh = 1, dpr = 1, mobile = false;
  const bursts = Array.from({ length: 8 }, () => ({ t0: -99, dur: 1, x: 0, y: 0, z: 0, col: EMER, size: 10, type: 0 }));
  let burstI = 0;
  function burst(p, col, size, type = 0, dur = 0.9) {
    if (reduced && type === 1) return;
    const b = bursts[burstI++ % bursts.length]; b.t0 = time; b.dur = dur; b.x = p.x; b.y = p.y; b.z = p.z; b.col = col; b.size = size; b.type = type;
  }
  const emit = (e) => { if (typeof api.onEvent === 'function') { try { api.onEvent(e); } catch (err) { console.warn(err); } } };

  function applyLayout(L) {
    if (lines) { scene.remove(lines, dust, streaks); lines.geometry.dispose(); dust.geometry.dispose(); streaks.geometry.dispose(); }
    lay = L;
    lines = new THREE.Mesh(buildRibbons(L), ribbonMat); lines.frustumCulled = false; lines.renderOrder = 5;
    dust = new THREE.Points(buildDust(L), dustMat); dust.frustumCulled = false; dust.renderOrder = 3;
    streaks = new THREE.LineSegments(buildStreaks(L), streakMat); streaks.frustumCulled = false; streaks.renderOrder = 4;
    scene.add(lines, dust, streaks);
    const CK = LU.uCK.value, TIP = LU.uTip.value;
    CK.fill(20); TIP.fill(0.5);
    CK[0] = 34; CK[1] = 7; TIP[0] = 0.6;
    for (let s = 2; s < ARC0; s++) { CK[s] = 26; TIP[s] = 0.55; }
    for (let s = ARC0; s < AMB; s++) { CK[s] = 18; TIP[s] = 0.16; }
    // branches and arcs jump straight to the state that fits the current position
    splitP.fill(0); splitT.fill(0);
    for (let s = 2; s < ARC0; s++) if (L.lines[s]) splitP[s] = splitT[s] = fNow + SPLIT_LEAD >= L.lines[s].kb ? 1 : 0;
    L.arcs.forEach((a) => { splitP[a.slot] = splitT[a.slot] = fNow >= a.kA - 0.35 ? 1 : 0; });
    const W = trunkPos(L, L.N1, _b[0]);
    disc.position.copy(W); disc.scale.setScalar(96); disc.rotation.set(-0.36, 0, 0);
    stations.forEach((s) => { const k = L.kOf[s.id]; if (k === undefined) return; linePos(L, L.lineOf[s.id], k, s.to); });
  }
  const sameOrder = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
  function cleanIds(ids) { const out = (ids || []).filter((id) => byId[id] && id !== 'doom'); if (byId.doom) out.push('doom'); return out; }
  function setOrder(ids, { animate = true } = {}) {
    if (destroyed) return;
    ids = cleanIds(ids);
    const newest = morph ? morph.L : lay;
    if (newest && sameOrder(newest.ids, ids)) return;
    const L = makeLayout(ids);
    if (!lay || !animate || reduced || first) {
      morph = null; applyLayout(L);
      stations.forEach((s) => { s.pos.copy(s.to); s.from.copy(s.to); });
      prevF = fNow; arrived = Math.round(fNow);
      return;
    }
    if (morph && !morph.swapped) { morph.L = L; }
    else morph = { t: 0, swapped: false, L, fOld: fNow, from: anchor.clone() };
    stations.forEach((s) => { s.from.copy(s.pos); const k = L.kOf[s.id]; if (k !== undefined) linePos(L, L.lineOf[s.id], k, s.to); });
  }

  /* ---------- reveal targets ---------- */
  function computeTargets(L, f, introMix, out) {
    const Rg = f + LOOK, ALL = L.N1 + 2;
    out.fill(-10);
    out[0] = out[1] = lerp(ALL, Rg, introMix);
    for (let s = 2; s < ARC0; s++) {
      const ln = L.lines[s]; if (!ln) continue;
      out[s] = lerp(ALL, lerp(ln.kb - 0.06, Math.max(Rg, ln.kb - 0.06), easeOut(splitP[s])), introMix);
    }
    for (let i = 0; i < L.arcs.length; i++) { const a = L.arcs[i]; out[a.slot] = lerp(1.03, lerp(-0.03, 1.03, easeOut(splitP[a.slot])), introMix); }
    out[AMB] = 1e4;
  }

  /* ---------- camera ---------- */
  const anchor = new THREE.Vector3(), anchorPrev = new THREE.Vector3();
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const tPos = new THREE.Vector3(), tLook = new THREE.Vector3(), oPos = new THREE.Vector3(), oLook = new THREE.Vector3();
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const par = { x: 0, y: 0 };
  let roll = 0, fovNow = 50, offX = 0, offY = 0;
  const rA = new THREE.Vector3(), rB = new THREE.Vector3();
  function railPos(L, f, out) {
    const fc = clamp(f, 0, L.N1), k0 = Math.floor(fc), k1 = Math.min(L.N1, k0 + 1);
    const w = sstep(0, 1, fc - k0);
    linePos(L, L.lineOf[L.ids[k0]], fc, rA);
    if (w <= 0 || k1 === k0) return out.copy(rA);
    linePos(L, L.lineOf[L.ids[k1]], fc, rB);
    return out.copy(rA).lerp(rB, w);
  }
  function overviewPose(L, outPos, outLook) {
    const zA = -K0 * D, zB = -L.N1 * D, len = zA - zB, cz = (zA + zB) / 2;
    const asp = vw / vh, portrait = asp < 0.9;
    const az = (portrait ? 1.2 : 0.42) + (reduced ? 0 : Math.sin(time * 0.045) * 0.22);
    const el = portrait ? 0.62 : 0.46;
    const dist = len * (portrait ? 1.05 : Math.max(0.55, 0.78 - (asp - 1.4) * 0.2));
    outPos.set(Math.cos(az) * Math.cos(el) * dist, Math.sin(el) * dist, cz + Math.sin(az) * Math.cos(el) * dist);
    outLook.set(0, -4, cz - len * (portrait ? 0.12 : 0.02));
  }

  /* ---------- sprites ---------- */
  const FA = fxQ.a;
  function setFx(i, p, col, w, h, alpha, type) {
    FA.iPos.array[i * 3] = p.x; FA.iPos.array[i * 3 + 1] = p.y; FA.iPos.array[i * 3 + 2] = p.z;
    FA.iCol.array[i * 3] = col[0]; FA.iCol.array[i * 3 + 1] = col[1]; FA.iCol.array[i * 3 + 2] = col[2];
    FA.iP.array[i * 4] = w; FA.iP.array[i * 4 + 1] = h; FA.iP.array[i * 4 + 2] = alpha; FA.iP.array[i * 4 + 3] = type;
  }
  const FX_DOOM = 0, FX_CUR = 3, FX_TIP = 5, FX_BURST = FX_TIP + NL;
  const TRUNK_TIP = [0.75, 1, 0.85], tipScratch = [0, 0, 0];
  const tipPrevR = new Float32Array(NL), tipHeat = new Float32Array(NL);

  /* ---------- thumbnails ---------- */
  function loadThumb(s) {
    s.img = 1;
    const img = new Image(); img.decoding = 'async'; s.imgEl = img;
    img.onload = () => {
      if (destroyed) return;
      const cx = (s.i % ATLAS_COLS) * CELL, cy = Math.floor(s.i / ATLAS_COLS) * CELL;
      const w = img.naturalWidth || CELL, h = img.naturalHeight || CELL, m = Math.min(w, h);
      try { atlasCx.clearRect(cx, cy, CELL, CELL); atlasCx.drawImage(img, (w - m) / 2, (h - m) / 2, m, m, cx, cy, CELL, CELL); atlas.needsUpdate = true; s.img = 2; }
      catch { s.img = 3; }
    };
    img.onerror = () => { s.img = 3; };
    img.src = `./media/artifacts/${s.id}-thumb.webp`;
  }

  /* ------------------------------------------------------------------------------------------------ */
  /* frame                                                                                             */
  /* ------------------------------------------------------------------------------------------------ */
  const proj = new THREE.Vector3();
  function frame(dt, s = {}) {
    if (destroyed || !lay) return;
    dt = clamp(Number(dt) || 0, 0, 0.1);
    time += dt; if (!reduced) shaderTime += dt;
    const f = Number.isFinite(s.f) ? s.f : -1.2;
    const speed = reduced ? 0 : clamp(Number(s.speed) || 0, -1, 1);
    const active = s.active !== undefined ? !!s.active : f > -0.45;
    const clipA = clamp(Number(s.clip) || 0), focus = clamp(Number(s.focus) || 0);
    const pointer = s.pointer || null;
    const hideCur = clamp(Number(s.hideCur) || 0); // the hero artifact already shows the current stop's artifact
    fNow = f;

    /* order change: retract, swap, regrow, stations glide */
    let glitch = 0, retract = 0, regrow = 1;
    if (morph) {
      morph.t += dt;
      const t = morph.t;
      if (!morph.swapped && t >= 0.3) { applyLayout(morph.L); morph.swapped = true; }
      retract = morph.swapped ? 0 : easeIn(t / 0.3);
      regrow = morph.swapped ? easeOut((t - 0.4) / 0.75) : 0;
      glitch = sstep(0, 0.1, t) * (1 - sstep(0.4, 0.85, t));
      if (t >= 1.2) { morph = null; prevF = f; arrived = Math.round(f); stations.forEach((st) => st.pos.copy(st.to)); }
    }
    const L = lay, N1 = L.N1;
    const kL = morph && !morph.swapped ? morph.L : L;   // the newest layout (what the camera follows)
    const fGeo = morph && !morph.swapped ? morph.fOld : f;   // the f that fits the geometry on screen
    const introMix = sstep(-0.8, -0.08, f);
    const swoop = easeIO(sstep(-1.0, -0.02, f));

    /* branch + crossover progress (eased in time; scroll back and they run backwards) */
    const rate = reduced ? 1e3 : dt / 0.85;
    for (let s2 = 2; s2 < ARC0; s2++) {
      const ln = L.lines[s2]; if (!ln) continue;
      const want = fGeo + SPLIT_LEAD >= ln.kb ? 1 : 0;
      if (want && !splitT[s2] && !morph && introMix > 0.5) { burst(trunkPos(L, ln.kb, vC), ln.col, 18, 0, 0.8); burst(vC, ln.col, 11, 1, 0.9); }
      splitT[s2] = want;
      splitP[s2] = clamp(splitP[s2] + (want ? rate : -rate * 1.3));
    }
    for (let i = 0; i < L.arcs.length; i++) {
      const a = L.arcs[i], want = fGeo >= a.kA - 0.35 ? 1 : 0;
      if (want && !splitT[a.slot] && !morph && introMix > 0.5) burst(a.p0, a.cA, 16, 1, 0.8);
      splitT[a.slot] = want;
      const r2 = reduced ? 1e3 : dt / (0.7 + 0.035 * Math.abs(a.kB - a.kA));
      splitP[a.slot] = clamp(splitP[a.slot] + (want ? r2 : -r2 * 1.4));
    }
    computeTargets(L, fGeo, introMix, Rt);

    /* per-line uniforms */
    const uR = LU.uR.value, uA = LU.uA.value, uHot = LU.uHot.value;
    uHot.fill(0);
    const fcN = clamp(f, 0, kL.N1), kk0 = Math.floor(fcN), kk1 = Math.min(kL.N1, kk0 + 1), wk = sstep(0, 1, fcN - kk0);
    if (!morph) { uHot[L.lineOf[L.ids[kk0]].slot] += (1 - wk) * introMix; uHot[L.lineOf[L.ids[kk1]].slot] += wk * introMix; uHot[1] = uHot[0]; }
    for (let i = 0; i < NL; i++) {
      let R = Rt[i];
      if (morph && i !== AMB) {
        const lo = i < ARC0 ? fGeo - 1.4 : -0.03;
        if (!morph.swapped) R = lerp(R, Math.min(R, lo), retract);
        else R = lerp(Math.min(R, (i < ARC0 ? f - 1.4 : -0.03)), R, regrow);
      }
      uR[i] = R;
      uA[i] = i === 0 ? 1 : i === 1 ? 0.8 : i < ARC0 ? lerp(0.85, 0.5 + 0.5 * Math.min(1, uHot[i] * 1.4), introMix) : 0.95;
    }
    uA[AMB] = 1;
    for (let i = 0; i < L.arcs.length; i++) { const a = L.arcs[i]; uHot[a.slot] = (1 - clamp(Math.abs(f - a.kA) * 1.5)) * introMix; }

    /* events */
    if (active && !morph && !first) {
      for (let s2 = 2; s2 < ARC0; s2++) {
        const ln = L.lines[s2]; if (!ln) continue; const thr = ln.kb - SPLIT_LEAD;
        if (prevF < thr && f >= thr) emit({ type: 'split', id: ln.firstId, uni: ln.uni });
      }
      for (let i = 0; i < L.arcs.length; i++) { const a = L.arcs[i], thr = a.kA - 0.35; if (prevF < thr && f >= thr) emit({ type: 'cross', id: a.from, uni: a.uni, to: a.to }); }
      const mthr = N1 - 1.35;
      if (prevF < mthr && f >= mthr) { emit({ type: 'merge', id: 'doom', uni: null }); burst(trunkPos(L, N1, vC), EMER, 80, 1, 1.6); }
      const kr = Math.round(f);
      if (kr >= 0 && kr <= N1 && Math.abs(f - kr) < 0.035 && Math.abs(speed) < 0.15 && arrived !== kr) {
        arrived = kr; const id = L.ids[kr]; const st = stById[id];
        emit({ type: 'arrive', id, uni: id === 'doom' ? null : byId[id].u });
        if (st) burst(st.pos, id === 'doom' ? EMER : st.col, id === 'doom' ? 80 : 9, 1, id === 'doom' ? 1.8 : 0.9);
      }
      if (arrived >= 0 && Math.abs(f - arrived) > 0.3) arrived = -1;
    }
    prevF = f;

    /* stations */
    const mt = morph ? easeIO(morph.t / 1.05) : 1;
    ghost.fill(0);
    for (let i = 0; i < L.arcs.length; i++) { const a = L.arcs[i]; if (splitP[a.slot] > 0.97) { const st = stById[a.to]; if (st) ghost[st.i] = 0.8; } }
    const curK = Math.round(fcN), curId = kL.ids[curK];
    const NA = nodeQ.a, TA = thumbQ.a;
    const aRate = reduced ? 1 : 1 - Math.exp(-dt * 9);
    for (let i = 0; i < NS; i++) {
      const st = stations[i];
      if (morph) st.pos.copy(st.from).lerp(st.to, mt); else st.pos.copy(st.to);
      const kN = kL.kOf[st.id];
      const kG = L.kOf[st.id];
      let vis = 0;
      if (kG !== undefined) { const ln = L.lineOf[st.id]; vis = sstep(kG - 0.03, kG + 0.12, Rt[ln.slot]); }
      vis = Math.max(vis, ghost[i] * (kG !== undefined && kG > fGeo ? 1 : 0));
      if (kN === undefined) vis = 0;
      st.alpha += (vis - st.alpha) * aRate;
      const cur = kN === undefined ? 0 : (1 - clamp(Math.abs(f - kN) * 2.4)) * introMix;
      st.cur = cur;
      const past = kN !== undefined && kN < f - 0.55 ? 1 : 0;
      const a = st.alpha * (past ? 0.62 : 1) * (st.isDoom ? 0 : 1);
      NA.iPos.array[i * 3] = st.pos.x; NA.iPos.array[i * 3 + 1] = st.pos.y; NA.iPos.array[i * 3 + 2] = st.pos.z;
      NA.iSt.array[i * 4] = a; NA.iSt.array[i * 4 + 1] = 2.3 + st.rel * 0.22 + cur * 2.2; NA.iSt.array[i * 4 + 2] = cur; NA.iSt.array[i * 4 + 3] = st.ess;
      // artifact thumbnail: lazy, only near the camera
      if (!st.isDoom && st.img === 0 && kN !== undefined && f > -1.3 && Math.abs(kN - f) < 4.5) loadThumb(st);
      const tw = st.img === 2 ? st.alpha * (past ? 0.5 : 1) * introMix * (1 - cur * hideCur) : 0;
      st.thumbA += (tw - st.thumbA) * aRate;
      TA.iPos.array[i * 3] = st.pos.x; TA.iPos.array[i * 3 + 1] = st.pos.y; TA.iPos.array[i * 3 + 2] = st.pos.z;
      TA.iTh.array[i * 4] = st.thumbA; TA.iTh.array[i * 4 + 1] = 2.7 + cur * 1.3; TA.iTh.array[i * 4 + 2] = st.cell[0]; TA.iTh.array[i * 4 + 3] = st.cell[1];
    }
    NA.iPos.needsUpdate = NA.iSt.needsUpdate = TA.iPos.needsUpdate = TA.iTh.needsUpdate = true;

    /* camera: fly along the current stop's line, swoop between lines */
    anchorPrev.copy(anchor);
    railPos(kL, f, tPos);
    if (morph) anchor.copy(morph.from).lerp(tPos, mt); else anchor.copy(tPos);
    railPos(kL, f + 0.08, vA); railPos(kL, f - 0.08, vB);
    fwd.copy(vA).sub(vB); if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1); fwd.normalize();
    fwd.lerp(vC.set(0, 0, -1), 0.55).normalize();   // keep the heading calm while swooping between lines
    right.crossVectors(fwd, UP).normalize(); upv.crossVectors(right, fwd).normalize();
    const endE = sstep(N1 - 1, N1, f);
    const back = mobile ? lerp(30, 95, endE) : lerp(22, 82, endE);
    const up = mobile ? lerp(8, 30, endE) : lerp(7.5, 26, endE);
    const side = mobile ? lerp(2.5, 1, endE) : lerp(7, 3.5, endE);
    tPos.copy(anchor).addScaledVector(fwd, -back).addScaledVector(upv, up).addScaledVector(right, side);
    tLook.copy(anchor);
    let ox = mobile ? 0 : -0.12, oy = mobile ? 0.2 : -0.05;
    let fov = (mobile ? 58 : 50) + (reduced ? 0 : Math.abs(speed) * 7);
    if (swoop < 1) {
      overviewPose(kL, oPos, oLook);
      // quadratic swoop: from the map overview, over the start, down onto stop 0
      vC.copy(tPos).add(vB.set(10, 90, 140));
      const u = 1 - swoop;
      vA.copy(oPos).multiplyScalar(u * u).addScaledVector(vC, 2 * u * swoop).addScaledVector(tPos, swoop * swoop);
      tPos.copy(vA);
      tLook.copy(oLook).lerp(anchor, easeIO(sstep(0.0, 0.8, swoop)));
      ox = lerp(mobile ? 0 : -0.03, ox, swoop); oy = lerp(mobile ? 0.06 : 0.0, oy, swoop);
      fov = lerp(mobile ? 50 : 40, fov, swoop);
    }
    const kc = first || reduced ? 1 : 1 - Math.exp(-dt * 11);
    camPos.lerp(tPos, kc); camLook.lerp(tLook, kc);
    if (first) { camPos.copy(tPos); camLook.copy(tLook); }
    // pointer parallax + banking into the swoops
    const px = !reduced && pointer ? clamp(pointer[0], -1, 1) : 0, py = !reduced && pointer ? clamp(pointer[1], -1, 1) : 0;
    const pk = 1 - Math.exp(-dt * 3);
    par.x += (px - par.x) * pk; par.y += (py - par.y) * pk;
    const parS = lerp(14, 2.4, swoop);
    camera.position.copy(camPos).addScaledVector(right, par.x * parS).addScaledVector(upv, -par.y * parS * 0.6);
    camera.lookAt(camLook);
    if (!reduced && dt > 0) {
      vA.copy(anchor).sub(anchorPrev);
      const lat = vA.dot(right) / Math.max(dt, 1e-3);
      const want = first || morph ? 0 : clamp(-lat * 0.0016, -0.07, 0.07) * swoop;
      roll += (want - roll) * (1 - Math.exp(-dt * 4));
      camera.rotateZ(roll);
    }
    fovNow += (fov - fovNow) * (first ? 1 : 1 - Math.exp(-dt * 6));
    offX += (ox - offX) * (first ? 1 : 1 - Math.exp(-dt * 8)); offY += (oy - offY) * (first ? 1 : 1 - Math.exp(-dt * 8));
    camera.fov = fovNow;
    camera.setViewOffset(vw, vh, offX * vw, offY * vh, vw, vh);   // also updates the projection
    camera.updateMatrixWorld();

    /* sprites: Doomsday well, current stop, tips, bursts */
    const W = trunkPos(L, N1, vC);
    const nearEnd = sstep(N1 - 3.5, N1, f);
    const beat = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 2.1);
    setFx(FX_DOOM, W, EMER, 80 + nearEnd * 20, 80 + nearEnd * 20, lerp(0.5, 0.3 + 0.18 * nearEnd, introMix) * (0.85 + 0.15 * beat), 0);
    setFx(FX_DOOM + 1, W, EMER, 30 + nearEnd * 8, 30 + nearEnd * 8, 0.75 - 0.25 * nearEnd, 2);
    const shockPh = reduced ? 0.5 : (time * 0.38) % 1;
    setFx(FX_DOOM + 2, W, EMER, 40 + shockPh * 150, 40 + shockPh * 150, (1 - shockPh) * (1 - shockPh) * (0.25 + 0.3 * nearEnd), 1);
    discMat.uniforms.uA.value = lerp(0.85, 0.35 + 0.3 * nearEnd, introMix);
    const cs = stById[curId];
    const cw = cs ? cs.cur : 0;
    if (cs) {
      const big = cs.isDoom ? 2.4 : 1;
      setFx(FX_CUR, cs.pos, EMER, 9 * big, 9 * big, cw * (0.6 + 0.4 * cs.alpha), 3);
      setFx(FX_CUR + 1, cs.pos, EMER, 2.6, 70, cs.isDoom ? 0 : cw * 0.55, 4);
    } else { setFx(FX_CUR, W, EMER, 1, 1, 0, 3); setFx(FX_CUR + 1, W, EMER, 1, 1, 0, 4); }
    // the head of every growing line
    for (let i = 0; i < NL; i++) {
      const slot = FX_TIP + i; let a = 0;
      const R = uR[i];
      const dR = Math.abs(R - tipPrevR[i]) / Math.max(dt, 1e-3); tipPrevR[i] = R;
      tipHeat[i] += ((clamp(dR * (i >= ARC0 ? 1.4 : 0.6)) ) - tipHeat[i]) * (1 - Math.exp(-dt * 6));
      if (i === 1 || i === AMB) { setFx(slot, W, EMER, 1, 1, 0, 2); continue; }
      if (i < ARC0) {
        const ln = L.lines[i];
        if (ln && R > ln.kb + 0.02 && R < N1 - 0.05) { linePos(L, ln, R, vA); a = (0.35 + 0.65 * tipHeat[i]) * introMix * (i === 0 ? 0.8 : 1); }
        setFx(slot, vA, i === 0 ? TRUNK_TIP : ln ? ln.col : EMER, 7 + tipHeat[i] * 7, 7 + tipHeat[i] * 7, a, 2);
      } else {
        const arc = L.arcs[i - ARC0];
        if (arc && R > 0.01 && R < 1.0) {
          bezier(arc, vA, clamp(R)); a = 0.9 * introMix; const t = clamp(R);
          tipScratch[0] = lerp(arc.cA[0], arc.cB[0], t); tipScratch[1] = lerp(arc.cA[1], arc.cB[1], t); tipScratch[2] = lerp(arc.cA[2], arc.cB[2], t);
          setFx(slot, vA, tipScratch, 9, 9, a, 2);
        }
        else setFx(slot, W, EMER, 1, 1, 0, 2);
      }
    }
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i], life = (time - b.t0) / b.dur;
      if (life < 0 || life >= 1) { FA.iP.array[(FX_BURST + i) * 4 + 2] = 0; continue; }
      const sz = b.type === 1 ? b.size * (0.15 + easeOut(life) * 1.6) : b.size * (0.5 + life * 0.9);
      vA.set(b.x, b.y, b.z);
      setFx(FX_BURST + i, vA, b.col, sz, sz, Math.pow(1 - life, b.type === 1 ? 1.6 : 2.2) * (b.type === 1 ? 1 : 1.2), b.type);
    }
    FA.iPos.needsUpdate = FA.iCol.needsUpdate = FA.iP.needsUpdate = true;

    /* global uniforms */
    U.uTime.value = shaderTime;
    U.uGlitch.value = reduced ? 0 : glitch;
    U.uFar.value = clipA;
    U.uDim.value = 1 - 0.6 * focus;
    U.uFog.value.set(lerp(5000, mobile ? 190 : 170, introMix), lerp(9000, mobile ? 380 : 360, introMix));
    ribbonMat.uniforms.uFlow.value = 0.2 + Math.abs(speed) * 0.5;
    streakMat.uniforms.uStreak.value = speed * 30;
    streakMat.uniforms.uStreakA.value = sstep(0.04, 0.6, Math.abs(speed)) * 0.55 * introMix;
    streaks.visible = Math.abs(speed) > 0.04 && introMix > 0;
    // dim + blur the world behind the artifact viewer
    const fq = Math.round(focus * 20) / 20;
    if (fq !== lastFocus) { lastFocus = fq; canvas.style.filter = fq > 0 ? `blur(${(fq * 5).toFixed(2)}px)` : ''; }

    renderer.render(scene, camera);
    first = false;
  }
  let lastFocus = 0;

  /* ---------- picking + projection ---------- */
  function project(st, out) {
    proj.copy(st.pos).project(camera);
    const r = canvas.getBoundingClientRect();
    out.x = r.left + (proj.x * 0.5 + 0.5) * r.width;
    out.y = r.top + (-proj.y * 0.5 + 0.5) * r.height;
    out.z = proj.z;
    return out;
  }
  const pj = { x: 0, y: 0, z: 0 };
  function pick(clientX, clientY) {
    if (!lay) return null;
    let best = null, bd = Infinity;
    for (const st of stations) {
      if (st.alpha < 0.25 || lay.kOf[st.id] === undefined) continue;
      project(st, pj); if (pj.z > 1 || pj.z < -1) continue;
      const dist = camera.position.distanceTo(st.pos);
      const rPx = Math.max(18, (st.isDoom ? 50 : 2.7 + st.cur * 1.3) * camera.projectionMatrix.elements[5] * vh * 0.5 / Math.max(dist, 1) * 0.55);
      // the node, or the thumbnail disc above it
      let d = Math.hypot(clientX - pj.x, clientY - pj.y);
      if (st.thumbA > 0.2) { const ty = pj.y - rPx * 1.9; d = Math.min(d, Math.hypot(clientX - pj.x, clientY - ty) * 0.9); }
      if (d < rPx && d / rPx < bd) { bd = d / rPx; best = st.id; }
    }
    return best;
  }
  function screenOf(id) {
    const st = stById[id]; if (!st || !lay) return { x: 0, y: 0, visible: false };
    project(st, pj);
    const r = canvas.getBoundingClientRect();
    const onScreen = pj.z > -1 && pj.z < 1 && pj.x >= r.left && pj.x <= r.right && pj.y >= r.top && pj.y <= r.bottom;
    return { x: pj.x, y: pj.y, visible: onScreen && (st.alpha > 0.25 || st.isDoom) };
  }

  /* ---------- resize / destroy ---------- */
  function resize() {
    if (destroyed) return;
    vw = Math.max(1, canvas.clientWidth || innerWidth); vh = Math.max(1, canvas.clientHeight || innerHeight);
    dpr = Math.min(devicePixelRatio || 1, isTouch ? 1.25 : 1.5);
    renderer.setPixelRatio(dpr); renderer.setSize(vw, vh, false);
    renderer.getDrawingBufferSize(U.uRes.value);
    U.uPR.value = dpr;
    camera.aspect = vw / vh;
    mobile = vw < 860;
    if (mobile) U.uCalm.value.set(1, 0.3, 0.58, 0.62); else U.uCalm.value.set(0, 0.26, 0.47, 0.64);
    camera.updateProjectionMatrix();
  }
  function destroy() {
    if (destroyed) return; destroyed = true;
    stations.forEach((s) => { if (s.imgEl) { s.imgEl.onload = s.imgEl.onerror = null; s.imgEl.src = ''; } });
    [lines, dust, streaks].forEach((m) => m && m.geometry.dispose());
    nodeQ.g.dispose(); thumbQ.g.dispose(); fxQ.g.dispose(); disc.geometry.dispose();
    [ribbonMat, dustMat, streakMat, nodeMat, fxMat, discMat, thumbMat].forEach((m) => m.dispose());
    atlas.dispose(); renderer.dispose();
    canvas.style.filter = '';
  }

  // a sensible default until the app calls setOrder (release order)
  const def = TITLES.filter((t) => t.id !== 'doom').slice().sort((a, b) => String(a.released).localeCompare(String(b.released))).map((t) => t.id);
  resize();
  setOrder(def, { animate: false });

  const api = {
    setOrder, frame, pick, screenOf, resize, destroy, onEvent: null,
    get info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points, order: lay ? lay.ids.slice() : [] }; },
  };
  return api;
}
