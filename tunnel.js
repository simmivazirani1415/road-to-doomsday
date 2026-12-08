// The portal tunnel: a full-screen pass drawn over the scene while you travel between universes.
// Two themes are drawn at once: the one you are leaving at the rim, the one you are entering at the far
// end. uProg pushes the destination outward from the centre until it fills the screen.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { THEMES } from './data.js';

const frag = /* glsl */`
uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uAmt, uProg, uPhase, uSpeed;
uniform int uMA, uMB; uniform vec3 uA1, uA2, uB1, uB2;
varying vec2 vUv;
#define TAU 6.2831853
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
float line(float x, float w){ return smoothstep(w, 0.0, abs(x)); }
float hexd(vec2 p){ p = abs(p); return max(dot(p, normalize(vec2(1.0, 1.732))), p.x); }

// p: screen point, a: angle 0..1, z: depth along the tunnel, r: radius
vec3 motif(int m, vec2 p, float a, float z, float r, vec3 c1, vec3 c2){
  vec3 col = c1 * 0.55;
  float t = uTime;
  if (m == 0) {            // hex HUD rings
    vec2 g = vec2(a * 36.0, z * 5.0); vec2 hg = vec2(g.x, g.y * 1.15);
    vec2 cell = vec2(1.0, 1.732); vec2 ga = mod(hg, cell) - cell * 0.5, gb = mod(hg - cell * 0.5, cell) - cell * 0.5;
    vec2 gg = dot(ga, ga) < dot(gb, gb) ? ga : gb;
    float hx = line(hexd(gg) - 0.45, 0.04);
    float ring = line(fract(z * 1.2) - 0.5, 0.012) + 0.6 * line(fract(z * 1.2 + 0.08) - 0.5, 0.004);
    float tick = step(0.92, fract(a * 72.0)) * line(fract(z * 1.2) - 0.47, 0.03);
    col += c2 * (hx * 0.35 + ring * 0.9 + tick * 0.8);
  } else if (m == 1) {     // swirling portal
    float s = sin(a * TAU * 5.0 + z * 2.6 - t * 1.5) * 0.5 + 0.5;
    float s2 = sin(a * TAU * 9.0 - z * 4.0 + t) * 0.5 + 0.5;
    col = mix(c1, c2, pow(s, 3.0) * 0.8 + pow(s2, 8.0) * 0.6);
  } else if (m == 2) {     // split: two sides of one fight
    float side = smoothstep(-0.01, 0.01, p.x + sin(p.y * 9.0 + t) * 0.02);
    vec3 cl = mix(c1 * 1.6, vec3(0.2, 0.35, 0.9), 0.5), cr = c2;
    col = mix(cl, cr, side) * (0.35 + 0.65 * line(fract(z * 1.4) - 0.5, 0.06));
    col += vec3(1.0) * line(p.x + sin(p.y * 9.0 + t) * 0.02, 0.004) * 2.0;
  } else if (m == 3) {     // six stones
    float band = floor(fract(a + z * 0.05 + t * 0.03) * 6.0);
    vec3 st = band < 1.0 ? vec3(1.0, 0.85, 0.2) : band < 2.0 ? vec3(1.0, 0.25, 0.2) : band < 3.0 ? vec3(0.3, 0.5, 1.0)
            : band < 4.0 ? vec3(0.65, 0.3, 1.0) : band < 5.0 ? vec3(1.0, 0.55, 0.15) : vec3(0.25, 0.95, 0.45);
    float glow = line(fract(z * 0.9) - 0.5, 0.18);
    col = mix(c1, st, 0.25 + 0.55 * glow) + c2 * 0.15 * step(0.985, h21(floor(vec2(a * 200.0, z * 20.0))));
  } else if (m == 4) {     // quantum fractal
    vec2 q = vec2(a * 8.0, z * 1.5); float f = fbm(q + fbm(q + t * 0.15) * 2.5);
    float fil = pow(line(fract(f * 6.0) - 0.5, 0.12), 2.0);
    col = mix(c1, c2, f) + c2 * fil * 0.8 + vec3(0.5, 0.7, 1.0) * fil * 0.25;
  } else if (m == 5) {     // clock rings, retro scanlines
    float ring = fract(z * 0.8);
    float face = line(ring - 0.5, 0.2);
    float ticks = step(0.86, fract(a * 60.0)) * line(ring - 0.32, 0.05) + step(0.7, fract(a * 12.0)) * line(ring - 0.32, 0.09);
    float hand = line(fract(a - t * 0.08 - floor(z * 0.8) * 0.13) - 0.5, 0.006) * step(0.35, ring) * step(ring, 0.7);
    col = mix(c1, c1 * 1.8, face) + c2 * (ticks + hand * 1.3);
    col *= 0.82 + 0.18 * sin(gl_FragCoord.y * 1.6);
  } else if (m == 6) {     // ink clouds
    vec2 q = vec2(cos(a * TAU), sin(a * TAU)) * 1.4 + vec2(0.0, z * 0.6);
    float f = fbm(q * 1.6 + fbm(q * 2.0 - t * 0.1));
    col = mix(c1, c2, smoothstep(0.35, 0.8, f)) + c2 * 0.35 * line(f - 0.6, 0.012);
  } else if (m == 7) {     // web strands
    float sp = line(fract(a * 18.0) - 0.5, 0.012 / max(r, 0.08) * 0.3);
    float k = fract(a * 18.0); float sag = (k - 0.5) * (k - 0.5) * 0.6;
    float rings = line(fract(z * 1.6 + sag) - 0.5, 0.025);
    col = mix(c1, c1 * 1.6, line(fract(z * 0.5) - 0.5, 0.3)) + c2 * (sp * 0.9 + rings * 0.9);
  } else if (m == 8) {     // mystic mandala, mirrored
    float k = abs(fract(a * 12.0 + t * 0.02) - 0.5);
    float rz = fract(z * 0.9);
    float circ = line(rz - 0.5, 0.012) + line(rz - 0.62, 0.006);
    float petal = line(k * 2.0 - rz * 1.4, 0.03) * step(0.2, rz);
    float rune = step(0.8, h21(floor(vec2(a * 96.0, z * 0.9 * 4.0)))) * line(rz - 0.56, 0.02);
    float spark = step(0.993, h21(floor(vec2(a * 400.0, z * 30.0 - t * 40.0))));
    col = c1 + c2 * (circ * 1.2 + petal * 0.7 + rune * 0.9) + vec3(1.0, 0.8, 0.4) * spark * 2.0;
  } else if (m == 9) {     // claw slashes + halftone
    vec2 hp = p * 70.0; float dots = smoothstep(0.32, 0.28, length(fract(hp) - 0.5) / (0.4 + 0.6 * fract(z * 0.4)));
    float d = p.x * 0.8 + p.y; float slash = 0.0;
    for (int i = 0; i < 3; i++) { float o = float(i) * 0.09 - 0.09; slash += line(d - o - sin(floor(z * 0.5)) * 0.2, 0.012 * (1.0 + float(i == 1))); }
    col = mix(c1, c1 * 1.6, dots) + c2 * slash * 1.6;
  } else {                 // orbital rings + halftone, retro future
    vec2 hp = p * 60.0; float dots = smoothstep(0.3, 0.25, length(fract(hp) - 0.5));
    float orb = 0.0;
    for (int i = 0; i < 3; i++) { float an = float(i) * 1.047 + t * 0.15; vec2 rp = mat2(cos(an), -sin(an), sin(an), cos(an)) * p;
      orb += line(length(rp * vec2(1.0, 2.6)) - fract(z * 0.25 + float(i) * 0.33) * 1.2, 0.006); }
    col = mix(c1, c1 * 1.5, dots * 0.6) + c2 * orb * 1.4 + c2 * 0.15 * line(fract(z) - 0.5, 0.2);
  }
  return col;
}
void main(){
  vec3 scene = texture2D(tDiffuse, vUv).rgb;
  if (uAmt < 0.002) { gl_FragColor = vec4(scene, 1.0); return; }
  vec2 p = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float r = length(p); float a = atan(p.y, p.x) / TAU + 0.5;
  float z = 0.32 / max(r, 0.02) + uPhase;
  vec3 A = motif(uMA, p, a, z, r, uA1, uA2);
  vec3 B = motif(uMB, p, a, z, r, uB1, uB2);
  float edge = uProg * 1.25;
  float k = 1.0 - smoothstep(edge - 0.12, edge + 0.02, r);
  vec3 col = mix(A, B, k);
  col += mix(uA2, uB2, k) * line(r - edge, 0.012) * 2.5 * step(0.02, uProg) * step(uProg, 0.98);   // the portal rim
  // speed streaks and depth: far end glows, near rim darkens
  float streak = pow(h21(vec2(floor(a * 240.0), 1.0)), 18.0) * smoothstep(0.1, 0.6, r) * uSpeed;
  col += mix(uA2, uB2, k) * streak * 1.5;
  col = mix(col, mix(uA2, uB2, k) * 1.25, exp(-r * 10.0) * 0.75);
  col = col / (1.0 + col * 0.45); // soft roll-off so bright themes stay readable
  col *= smoothstep(1.15, 0.35, r) * 0.85 + 0.15;
  gl_FragColor = vec4(mix(scene, col, uAmt), 1.0);
}`;

const lin = (hex) => new THREE.Color(hex);
export function createTunnel() {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) },
      uTime: { value: 0 }, uAmt: { value: 0 }, uProg: { value: 0 }, uPhase: { value: 0 }, uSpeed: { value: 0 },
      uMA: { value: 5 }, uMB: { value: 5 }, uA1: { value: new THREE.Color() }, uA2: { value: new THREE.Color() }, uB1: { value: new THREE.Color() }, uB2: { value: new THREE.Color() },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: frag,
  });
  const U = pass.uniforms; let from = null, to = null;
  return {
    pass,
    // amt: how much tunnel covers the scene, prog: how far the destination has grown, speed: streaks
    set(fromId, toId, amt, prog, speed) {
      if (fromId !== from) { from = fromId; const T = THEMES[fromId] || THEMES.sacred; U.uMA.value = T.m; U.uA1.value.copy(lin(T.a)); U.uA2.value.copy(lin(T.b)); }
      if (toId !== to) { to = toId; const T = THEMES[toId] || THEMES.sacred; U.uMB.value = T.m; U.uB1.value.copy(lin(T.a)); U.uB2.value.copy(lin(T.b)); }
      U.uAmt.value = amt; U.uProg.value = prog; U.uSpeed.value = speed;
    },
    tick(dt, t) { U.uTime.value = t; U.uPhase.value += dt * (0.18 + U.uSpeed.value * 2.4); },
    resize() { U.uRes.value.set(innerWidth, innerHeight); },
  };
}
