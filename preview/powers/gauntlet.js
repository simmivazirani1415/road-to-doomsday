// Road to Doomsday v5 · power: The Snap (Avengers: Infinity War · the Infinity Gauntlet).
//
// Idle: the six stones glint in turn and the hum builds; a hand in view, or the pointer near the Gauntlet, loads it more.
// Snap (hand snap, the Snap button, or a tap on the Gauntlet):
//   1. a beat of silence: the hum cuts, the light dips, the page behind the viewer is revealed, the stones charge
//   2. a golden-white flash at the knuckles, an anamorphic streak, a double shockwave, sparks, a shake
//   3. half the page (rail stations, words, logos, buttons, header items) burns away from one edge into ash on the
//      wind (dust.js), "Perfectly balanced."; the page stays half-gone and host.shared.snap records it
// Snap again: the dust streams back in and everything rebuilds behind a golden front. Snapping mid-dissolve plays it
// backwards. Closing the viewer rebuilds the page in ~1 s (the record stays, so the Nano Gauntlet can bring them back).

import { createDust, createTracker, glowSprite, starSprite, ring, SEED, hash } from './dust.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const r01 = (s) => (hash(s, 0x2b1d) & 0xffffff) / 16777216;
// stone centres on media/artifacts/iw.webp (uv), colour, hue (for finding them in the rendered stage)
const STONES = [
  { n: 'power', u: 0.490, v: 0.302, rgb: [178, 86, 255], hue: 278 },
  { n: 'space', u: 0.425, v: 0.309, rgb: [72, 142, 255], hue: 218 },
  { n: 'reality', u: 0.363, v: 0.325, rgb: [255, 42, 66], hue: 352 },
  { n: 'soul', u: 0.328, v: 0.340, rgb: [255, 142, 38], hue: 28 },
  { n: 'mind', u: 0.403, v: 0.408, rgb: [255, 216, 64], hue: 50, k: 1.45 },
  { n: 'time', u: 0.626, v: 0.408, rgb: [52, 255, 128], hue: 140, z: 0.18 },
];
const SNAP_UV = [0.44, 0.33];      // the knuckles: where the snap flashes
const BEAT = 0.52;                 // the beat of silence (s)
const MAXS = 180;                  // sparks
const HINT = { hand: 'Snap your fingers', pointer: 'Press Snap, or click the Gauntlet', touch: 'Tap Snap, or tap the Gauntlet' };
const HINT_BACK = { hand: 'Snap your fingers to bring them back', pointer: 'Press Snap to bring them back', touch: 'Tap Snap to bring them back' };

export default {
  name: 'The Snap',
  label: 'Snap',
  hint: HINT,
  sfx: ['snap', 'stones-hum', 'dust', 'restore'],
  vfx: [],
  create(host) {
    const red = host.reduced;
    const cv = host.layer({ z: 'over' });
    const ctx = cv.getContext('2d');
    const dust = createDust(host);
    const track = createTracker(host, STONES.filter((s) => s.n === 'power' || s.n === 'space' || s.n === 'reality'));
    const spr = STONES.map((s) => ({ glow: glowSprite(s.rgb, 96), star: starSprite(s.rgb, 192) }));
    const gold = { glow: glowSprite([255, 190, 105], 256, 1), star: starSprite([255, 206, 130], 512), white: glowSprite([255, 236, 205], 256, 1) };
    const sp = new Float32Array(MAXS * 7);   // x y vx vy life age heat
    let nsp = 0;
    let state = 'idle', t = 0, st = 0, level = 0, levelT = 1, near = 0, dim = 0, drew = false, lastSrc = null;
    let hum = null, humT = 0, flags = {}, released = false, dead = false, fx = null;

    function hintFor(H) { const touch = matchMedia('(hover: none)').matches; return lastSrc === 'hand' ? H.hand : touch ? H.touch : H.pointer; }
    function startHum(v) { if (hum) return; hum = host.sfx('stones-hum', { loop: true, vol: 0.0001 }); levelT = v; }
    function stopHum(ms) { if (hum) { hum.stop(ms); hum = null; } }
    function snapPoint() { const p = track.at(SNAP_UV[0], SNAP_UV[1], 0.14); return { x: p[0], y: p[1] }; }

    // a returning visitor: the page is still half-gone
    if (host.shared.snap && host.shared.snap.done) {
      dust.select(SEED); dust.setDom('hidden'); host.unveil(1);
      state = 'gone'; level = 0.4; levelT = 0.5; host.hint(hintFor(HINT_BACK));
    }
    startHum(state === 'gone' ? 0.5 : 1);

    /* ---------------- the moves ---------------- */
    function timingOut(W, H, p0) {
      const diag = Math.hypot(W, H);
      return (pc, r) => {
        const a = r01(pc.key + ':a' + pc.kind), b = r01(pc.key + ':b');
        const d = Math.hypot(r.cx - p0.x, r.cy - p0.y) / diag;
        const inCap = pc.el.closest && pc.el.closest('.art-cap');
        const ts = inCap ? 0.08 + a * 0.35 : 0.18 + d * 0.95 + a * 1.25 + (pc.kind === 'st' ? 0.2 : 0);
        const td = clamp(0.55 + r.w / (Math.min(W, 1600) * 0.2), 0.55, 2.2) * (0.85 + 0.3 * b);
        return { ts, td };
      };
    }
    function timingIn(W, H, p0, fast) {
      const diag = Math.hypot(W, H);
      return (pc, r) => {
        const a = r01(pc.key + ':c' + pc.kind), b = r01(pc.key + ':d');
        if (fast) return { ts: a * 0.3, td: 0.28 + b * 0.25 };
        const d = Math.hypot(r.cx - p0.x, r.cy - p0.y) / diag;
        return { ts: 0.55 + d * 0.9 + a * 0.7, td: clamp(0.45 + r.w / (Math.min(W, 1600) * 0.3), 0.45, 1.6) * (0.85 + 0.3 * b) };
      };
    }
    function beat() {
      state = 'beat'; st = 0; flags = {};
      stopHum(70);                                       // the hum cuts
      host.unveil(1);                                    // the page shows through as the light dips
      dust.select(SEED);
      dust.capture({ timing: timingOut(innerWidth, innerHeight, snapPoint()) });
    }
    function snap() {
      state = 'out'; st = 0; flags = {};
      const p = snapPoint(), h = host.hero();
      host.sfx('snap', { vol: 1 });
      host.flash('#fff2d4', red ? 0.3 : 0.55, 460);
      host.shake(red ? 0 : 11, 650);
      host.heroPulse();
      host.cinematic(true);
      fx = { kind: 'snap', x: p.x, y: p.y, s: h.s, t: 0 };
      sparks(p.x, p.y, h.s, red ? 30 : host.mobile ? 90 : MAXS);
      host.shared.snap = { done: true, seed: SEED, by: 'iw', at: Date.now() };
      dust.play({ dir: 1, onEnd: (r) => { if (r === 'gone' && !dead) { state = 'gone'; st = 0; levelT = 0.5; startHum(0.5); host.hint(hintFor(HINT_BACK)); } } });
    }
    function rebuild(fast) {
      state = 'restore'; st = 0; flags = {};
      const p = snapPoint(), h = host.hero();
      dust.capture({ timing: timingIn(innerWidth, innerHeight, p, fast) });
      if (!fast) {
        host.sfx('restore', { vol: 0.95 });
        host.flash('#ffe6b0', red ? 0.18 : 0.3, 700);
        host.cinematic(true);
        fx = { kind: 'in', x: p.x, y: p.y, s: h.s, t: 0 };
        host.shared.snap = { done: false, seed: SEED, by: 'iw', at: Date.now() };
      }
      dust.play({ dir: -1, edge: [1, 0.76, 0.4], onEnd: () => whole(fast) });
    }
    function whole(quiet) {
      if (dead) return;
      state = 'idle'; st = 0; levelT = 1;
      dust.restoreDom();
      if (!quiet) { host.cinematic(false); host.hint(null); startHum(1); flags.unveilOff = t + 1.6; }
    }
    function trigger() {
      if (released || dead) return;
      if (state === 'idle') beat();
      else if (state === 'gone') rebuild(false);
      else if (state === 'out' && dust.running && dust.reverse(1.9, () => whole(false))) {
        state = 'rev'; st = 0; host.sfx('restore', { vol: 0.8 });
        const p = snapPoint(); fx = { kind: 'in', x: p.x, y: p.y, s: host.hero().s, t: 0.25 };
        host.shared.snap = { done: false, seed: SEED, by: 'iw', at: Date.now() };
      }
    }

    /* ---------------- sparks ---------------- */
    function sparks(x, y, s, n) {
      const k = s / 600;
      for (let i = 0; i < n && nsp < MAXS; i++, nsp++) {
        const a = Math.random() * TAU, v = (260 + 1100 * Math.random() ** 2) * k, o = nsp * 7;
        sp[o] = x + Math.cos(a) * 6 * k; sp[o + 1] = y + Math.sin(a) * 6 * k; sp[o + 2] = Math.cos(a) * v; sp[o + 3] = Math.sin(a) * v - 120 * k;
        sp[o + 4] = 0.35 + Math.random() * 0.9; sp[o + 5] = 0; sp[o + 6] = Math.random();
      }
    }
    function stepSparks(dt, k) {
      const drag = Math.exp(-dt * 2.4);
      for (let i = 0; i < nsp; i++) {
        const o = i * 7; sp[o + 5] += dt;
        if (sp[o + 5] >= sp[o + 4]) { nsp--; const e = nsp * 7; for (let j = 0; j < 7; j++) sp[o + j] = sp[e + j]; i--; continue; }
        sp[o + 2] *= drag; sp[o + 3] = sp[o + 3] * drag + 420 * k * dt; sp[o] += sp[o + 2] * dt; sp[o + 1] += sp[o + 3] * dt;
      }
    }

    /* ---------------- drawing (2D, additive) ---------------- */
    function stamp(img, x, y, w, h, a, rot = 0) {
      if (a <= 0.003 || w < 0.5) return;
      ctx.globalAlpha = Math.min(1, a);
      if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore(); }
      else ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
    }
    function draw() {
      const W = innerWidth, H = innerHeight, k = cv.width / W;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (drew) ctx.clearRect(0, 0, cv.width, cv.height);
      drew = false;
      const h = host.hero();
      if (!(h.s > 0)) return;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      if (dim > 0.004) { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = `rgba(1,2,2,${dim.toFixed(3)})`; ctx.fillRect(0, 0, W, H); drew = true; }
      ctx.globalCompositeOperation = 'lighter';
      // the stones: a living glow each, and a glint passing from stone to stone
      const charge = state === 'beat' ? ss(0, BEAT, st) : 0;
      const after = fx && fx.kind === 'snap' ? Math.exp(-fx.t * 3.5) : 0;
      const CYC = 4.4, slot = CYC / 6, gt = t % CYC;
      const dimStones = state === 'gone' ? 0.55 : 1;
      for (let i = 0; i < 6; i++) {
        const S = STONES[i], p = track.at(S.u, S.v, S.z ?? 0.12, h), kk = S.k || 1;
        let lg = (gt - i * slot + CYC) % CYC; const g = lg < 0.95 ? Math.sin(Math.PI * lg / 0.95) ** 2 : 0;
        const breathe = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 1.3);
        const base = level * dimStones * (0.26 + 0.22 * near + 0.08 * breathe) + charge * 0.9 + after * 1.2;
        const R = h.s * 0.075 * kk * (1 + 0.45 * charge + 0.8 * after);
        stamp(spr[i].glow, p[0], p[1], R * 2, R * 2, base);
        const ga = level * dimStones * g * (0.75 + 0.35 * near) + charge * charge * 0.9 + after;
        const L = h.s * 0.17 * kk * (0.55 + 0.45 * g + 0.9 * charge + 1.6 * after);
        stamp(spr[i].star, p[0], p[1], L * 2, L * 2, ga, 0.18 + 0.12 * Math.sin(t * 0.7 + i));
      }
      drew = true;
      // the snap / the rebuild
      if (fx) {
        const f = fx.t, s = fx.s, x = fx.x, y = fx.y, diag = Math.hypot(W, H);
        if (fx.kind === 'snap') {
          const pop = ss(0, 0.07, f) * Math.exp(-Math.max(0, f - 0.05) * 3.4);
          stamp(gold.white, x, y, s * 0.9 * (0.6 + 1.2 * ss(0, 0.25, f)), s * 0.9 * (0.6 + 1.2 * ss(0, 0.25, f)), pop * 1.2);
          stamp(gold.glow, x, y, s * 2.6, s * 2.6, Math.exp(-f * 1.6) * 0.55 * ss(0, 0.05, f));                      // golden haze
          stamp(gold.star, x, y, W * (0.9 + 1.4 * ss(0, 0.5, f)), s * 0.09 * (1 + f), Math.exp(-f * 3.8) * 1.1);    // anamorphic streak
          stamp(gold.star, x, y, s * 1.3, s * 1.3, Math.exp(-f * 5) * 1.2, 0.25);
          if (!red) {
            const RMAX = diag * 0.95;
            for (const [delay, dur, wid, amp] of [[0, 1.05, 1, 1], [0.11, 0.85, 0.45, 0.7]]) {
              const tt = (f - delay) / dur; if (tt <= 0 || tt >= 1) continue;
              const R = RMAX * (1 - Math.pow(1 - tt, 2.4)), w = (16 + 110 * tt) * wid * (s / 600 + 0.4), a = Math.pow(1 - tt, 1.5) * amp;
              ring(ctx, x, y, R - w, R + 3, [[0, 'rgba(255,150,50,0)'], [0.45, `rgba(255,150,60,${0.16 * a})`], [0.86, `rgba(255,214,150,${0.55 * a})`], [0.95, `rgba(255,250,235,${0.85 * a})`], [1, 'rgba(255,255,255,0)']]);
            }
          } else {
            const tt = f / 0.9; if (tt < 1) ring(ctx, x, y, 0, s * (0.3 + 0.8 * tt), [[0, `rgba(255,220,160,${0.3 * (1 - tt)})`], [1, 'rgba(255,200,120,0)']]);
          }
          if (f > 2.2) fx = null;
        } else {
          // the rebuild: a golden ring falls in onto the Gauntlet, then a warm bloom
          const tt = clamp(f / 0.75, 0, 1), R = diag * 0.9 * (1 - ss(0, 1, tt)) + s * 0.08, a = ss(0, 0.2, tt) * (1 - ss(0.75, 1, tt));
          if (!red) ring(ctx, x, y, Math.max(0, R - 60 - 50 * (1 - tt)), R + 2, [[0, 'rgba(255,190,90,0)'], [0.7, `rgba(255,200,110,${0.32 * a})`], [0.95, `rgba(255,244,214,${0.7 * a})`], [1, 'rgba(255,255,255,0)']]);
          const bloom = ss(0.55, 0.8, f) * Math.exp(-Math.max(0, f - 0.8) * 2.2);
          stamp(gold.glow, x, y, s * 1.8, s * 1.8, bloom * 0.7);
          stamp(gold.star, x, y, W * 0.9, s * 0.07, bloom * 0.8);
          if (f > 2.4) fx = null;
        }
      }
      if (nsp) {
        const kk = h.s / 600;
        ctx.globalAlpha = 1; ctx.lineCap = 'round';
        for (let i = 0; i < nsp; i++) {
          const o = i * 7, lt = sp[o + 5] / sp[o + 4], heat = 1 - lt;
          ctx.strokeStyle = heat > 0.6 ? 'rgba(255,246,220,0.95)' : heat > 0.3 ? `rgba(255,196,96,${0.9 * heat + 0.2})` : `rgba(255,120,40,${heat * 1.6})`;
          ctx.lineWidth = (0.6 + 1.6 * heat) * Math.max(0.7, kk);
          ctx.beginPath(); ctx.moveTo(sp[o], sp[o + 1]); ctx.lineTo(sp[o] - sp[o + 2] * 0.03, sp[o + 1] - sp[o + 3] * 0.03); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    /* ---------------- per frame ---------------- */
    return {
      frame(dt, input) {
        if (dead) return;
        dt = Math.min(Math.max(dt, 0), 0.05);
        t += dt; st += dt;
        if (state === 'gone' && st > 2.5 && !released && !dead) rebuild(false); // never leave the page half-erased: everyone comes back
        if (input && input.src) lastSrc = input.src;
        track.frame(dt, input);
        dust.frame(dt);
        const h = host.hero();
        let nearT = 0;
        if (input && input.src && h.s > 0) { const d = Math.hypot(input.x - h.x, input.y - h.y) / h.s; nearT = clamp(1.25 - d * 1.7, 0, 1); if (input.src === 'hand') nearT = Math.max(nearT, 0.55); }
        if (released) { nearT = 0; levelT = 0; }
        near += (nearT - near) * (1 - Math.exp(-dt * 4));
        level += (levelT - level) * (1 - Math.exp(-dt * (levelT > level ? 0.9 : 6)));
        if (hum && (humT += dt) > 0.1) { humT = 0; hum.vol((0.05 + 0.26 * level + 0.14 * near) * (state === 'gone' ? 0.7 : 1)); }
        // the beat, then the snap
        const dimT = state === 'beat' ? (red ? 0.3 : 0.62) * ss(0, 0.14, st) : 0;
        dim += (dimT - dim) * (1 - Math.exp(-dt * (dimT > dim ? 30 : 16)));
        if (state === 'beat' && st >= BEAT) snap();
        if (state === 'out') {
          if (!flags.dust && st > 0.3) { flags.dust = 1; host.sfx('dust', { vol: 0.9 }); }
          if (!flags.dust2 && st > 1.7) { flags.dust2 = 1; host.sfx('dust', { vol: 0.55, rate: 0.82 }); }
          if (!flags.say && st > 1.35) { flags.say = 1; host.say('Perfectly balanced.', 3300); }
          if (!flags.cine && st > 5.2) { flags.cine = 1; host.cinematic(false); host.hint(hintFor(HINT_BACK)); }
        }
        if (state === 'restore' && !flags.cine && st > 3.2) { flags.cine = 1; host.cinematic(false); }
        if (flags.unveilOff && t > flags.unveilOff && state === 'idle') { flags.unveilOff = 0; host.unveil(0); }
        if (fx) fx.t += dt;
        if (nsp) stepSparks(dt, h.s / 600);
        draw();
      },
      event(ev) {
        if (released || dead) return false;
        if (ev.type === 'snap') { lastSrc = 'hand'; trigger(); return true; }
        if (ev.type === 'tap') { const h = host.hero(); if (h.s > 0 && Math.hypot(ev.x - h.x, ev.y - h.y) < h.s * 0.42) { trigger(); return true; } }
        return false;
      },
      trigger,
      release() {
        released = true; stopHum(350);
        if (state === 'beat') { state = 'idle'; dust.restoreDom(); }
        else if (state === 'out' || state === 'rev') { if (dust.running) dust.reverse(Math.max(2.2, dust.T / 0.95), () => whole(true)); else dust.restoreDom(); state = 'rev'; }
        else if (state === 'gone') rebuild(true);
        else if (state === 'restore') { if (dust.running) dust.play({ dir: -1, from: dust.T, edge: [1, 0.76, 0.4], speed: Math.max(1, (dust.end - dust.T) / 0.95), onEnd: () => whole(true) }); }
        return 1200;
      },
      resize() {},
      destroy() {
        if (dead) return; dead = true;
        stopHum(60); dust.destroy();
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      },
    };
  },
};
