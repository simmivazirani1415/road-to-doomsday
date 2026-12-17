// Road to Doomsday v5 · power: The Blip (Avengers: Endgame · the Nano Gauntlet).
//
// On open the page is "five years later": if the visitor snapped with the Infinity Gauntlet and never brought them
// back (host.shared.snap.done), the same half of the page is gone; otherwise that half stands as faint ghosts.
// Idle: red-gold nanotech crawls over the Gauntlet's silhouette, cells flicker, a forming band scans up it, the stones glow.
// Snap (hand snap, the Snap button, or a tap on the Gauntlet): the nanotech swarm pulls in (a short charge), then an
// energy wave rolls out from the Gauntlet, red-gold with a nanotech lattice and then white, and as it passes, every
// dusted or ghosted element rebuilds from dust streaming back into place (dust.js). "Whatever it takes." The snap
// record is cleared. Closing the viewer rebuilds or un-ghosts the page in ~1 s.

import { createDust, createTracker, glowSprite, starSprite, ring, SEED, hash } from './dust.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const r01 = (s) => (hash(s, 0x6e61) & 0xffffff) / 16777216;
// stones on media/artifacts/eg.webp (uv), colour, hue
const STONES = [
  { n: 'power', u: 0.495, v: 0.345, rgb: [190, 90, 255], hue: 285 },
  { n: 'space', u: 0.567, v: 0.338, rgb: [70, 160, 255], hue: 205 },
  { n: 'reality', u: 0.632, v: 0.345, rgb: [255, 44, 60], hue: 355 },
  { n: 'soul', u: 0.683, v: 0.371, rgb: [255, 150, 40], hue: 32 },
  { n: 'mind', u: 0.596, v: 0.462, rgb: [255, 214, 64], hue: 50, k: 1.35 },
  { n: 'time', u: 0.393, v: 0.483, rgb: [52, 255, 128], hue: 140 },
];
const CHARGE = 0.45;
const NB = 220;                     // nanotech bits on the silhouette
const NW = 260;                     // bits riding the wave
const GHOST = 0.14;
const HINT = { hand: 'Snap your fingers to bring them back', pointer: 'Press Snap, or click the Gauntlet', touch: 'Tap Snap, or tap the Gauntlet' };
const RED = [255, 58, 40], GOLD = [255, 192, 72];

export default {
  name: 'The Blip',
  label: 'Snap',
  hint: HINT,
  sfx: ['nano-form', 'energy-wave', 'restore', 'dust'],
  vfx: [],
  create(host) {
    const red = host.reduced, mobile = host.mobile;
    const cv = host.layer({ z: 'over' });
    const ctx = cv.getContext('2d');
    const dust = createDust(host);
    const track = createTracker(host, STONES.filter((s) => s.n === 'power' || s.n === 'space' || s.n === 'reality'));
    const spr = STONES.map((s) => ({ glow: glowSprite(s.rgb, 96), star: starSprite(s.rgb, 192) }));
    const gRed = glowSprite(RED, 64), gGold = glowSprite(GOLD, 64), gWhite = glowSprite([255, 240, 220], 256, 1), sGold = starSprite([255, 200, 120], 512);
    // a hexagonal lattice tile (white), used as a pattern inside the wave band
    const hexTile = (() => {
      const r = 9, w = Math.round(r * Math.sqrt(3)), h = r * 3, c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 1;
      const hex = (cx, cy) => { x.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath(); x.stroke(); };
      hex(w / 2, r); hex(0, r * 2.5); hex(w, r * 2.5); hex(0, -r * 0.5); hex(w, -r * 0.5); return c;
    })();
    let hexPat = null; try { hexPat = ctx.createPattern(hexTile, 'repeat'); } catch {}

    // the silhouette: edge points (uv + outward normal) and surface points, from the artifact image
    const edge = [], surf = [];
    const img = new Image(); img.decoding = 'async';
    img.onload = () => {
      try {
        const N = 112, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, N, N); const d = x.getImageData(0, 0, N, N).data, m = new Uint8Array(N * N);
        for (let i = 0; i < N * N; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b); m[i] = mx > 46 && !(g > r * 1.3 && g > b && r < 110) ? 1 : 0; }
        const at = (xx, yy) => (xx < 0 || yy < 0 || xx >= N || yy >= N ? 0 : m[yy * N + xx]);
        for (let yy = 1; yy < N - 1; yy++) for (let xx = 1; xx < N - 1; xx++) {
          if (!m[yy * N + xx]) continue;
          const nx = at(xx - 1, yy) - at(xx + 1, yy), ny = at(xx, yy - 1) - at(xx, yy + 1);
          if (nx || ny) { const l = Math.hypot(nx, ny) || 1; edge.push([(xx + 0.5) / N, (yy + 0.5) / N, nx / l, ny / l]); }
          else if ((xx + yy) % 3 === 0) surf.push([(xx + 0.5) / N, (yy + 0.5) / N]);
        }
      } catch {}
    };
    img.src = './media/artifacts/eg.webp';

    const bits = new Float32Array(NB * 6);     // edge idx, age, life, out, drift, gold
    const wave = new Float32Array(NW * 5);     // angle, speed k, life, gold, width
    const cells = [];                          // hex flickers: [u, v, age, life]
    const n = mobile ? Math.round(NB * 0.55) : NB;
    for (let i = 0; i < NB; i++) { bits[i * 6 + 1] = Math.random() * 2; bits[i * 6 + 2] = 0; }
    let mode = host.shared.snap && host.shared.snap.done ? 'gone' : 'ghost';
    let state = 'wait', t = 0, st = 0, near = 0, drew = false, flags = {}, fx = null, dead = false, released = false, lastSrc = null;

    // five years later: the picked half is gone (after a snap) or stands as faint ghosts
    dust.select(SEED);
    dust.setDom(mode === 'gone' ? 'hidden' : 'ghost', GHOST);
    host.unveil(1);

    function wavePoint() { const p = track.at(0.56, 0.40, 0.1); return { x: p[0], y: p[1] }; }
    function timingIn(W, H, p0, v, fast) {
      return (pc, r) => {
        const a = r01(pc.key + ':a' + pc.kind), b = r01(pc.key + ':b');
        if (fast) return { ts: a * 0.3, td: 0.28 + b * 0.25 };
        const d = Math.hypot(r.cx - p0.x, r.cy - p0.y);
        return { ts: 0.2 + d / v + a * 0.35, td: clamp(0.45 + r.w / (Math.min(W, 1600) * 0.3), 0.45, 1.5) * (0.85 + 0.3 * b) };
      };
    }
    function charge() {
      if (state !== 'idle') return;
      state = 'charge'; st = 0; flags = {};
      host.sfx('nano-form', { vol: 0.9 });
      const p = wavePoint(), W = innerWidth, H = innerHeight;
      fx = { x: p.x, y: p.y, s: host.hero().s, t: -CHARGE, v: Math.hypot(W, H) / 1.25, dust: mode !== 'whole' };
      if (fx.dust) dust.capture({ timing: timingIn(W, H, p, fx.v, false) });
    }
    function blip() {
      state = 'wave'; st = 0;
      host.sfx('energy-wave', { vol: 1 });
      host.flash('#ffd7a8', red ? 0.25 : 0.45, 520);
      host.shake(red ? 0 : 7, 600);
      host.heroPulse();
      host.cinematic(true);
      for (let i = 0; i < NW; i++) { const o = i * 5; wave[o] = Math.random() * TAU; wave[o + 1] = 0.72 + 0.34 * Math.random(); wave[o + 2] = 0.5 + 0.7 * Math.random(); wave[o + 3] = Math.random() < 0.55 ? 1 : 0; wave[o + 4] = 0.6 + Math.random(); }
      if (fx.dust) {
        host.shared.snap = null;
        dust.play({ dir: -1, ghost: mode === 'ghost' ? GHOST : 0, edge: [1, 0.72, 0.38], onEnd: () => { if (!dead) { mode = 'whole'; state = 'idle'; dust.restoreDom(); host.hint(null); } } });
      }
    }
    function trigger() {
      if (released || dead) return;
      if (state === 'idle') charge();
    }

    /* ---------------- drawing ---------------- */
    function stamp(im, x, y, w, h, a, rot = 0) {
      if (a <= 0.003 || w < 0.5) return;
      ctx.globalAlpha = Math.min(1, a);
      if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(im, -w / 2, -h / 2, w, h); ctx.restore(); }
      else ctx.drawImage(im, x - w / 2, y - h / 2, w, h);
    }
    function draw(dt) {
      const W = innerWidth, H = innerHeight, k = cv.width / W;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (drew) ctx.clearRect(0, 0, cv.width, cv.height);
      drew = false;
      const h = host.hero(); if (!(h.s > 0)) return;
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.globalCompositeOperation = 'lighter'; drew = true;
      const live = released ? Math.max(0, 1 - st * 3) : 1;
      const ch = state === 'charge' ? ss(-CHARGE, 0, fx.t) : 0;
      const pop = fx && fx.t > 0 ? Math.exp(-fx.t * 3) : 0;
      const ctr = track.at(0.56, 0.40, 0.1, h);
      // stones
      for (let i = 0; i < 6; i++) {
        const S = STONES[i], p = track.at(S.u, S.v, 0.12, h), kk = S.k || 1;
        const b = live * (0.3 + 0.18 * near + 0.08 * Math.sin(t * 1.9 + i * 1.7)) + ch * 0.9 + pop;
        stamp(spr[i].glow, p[0], p[1], h.s * 0.13 * kk * (1 + ch * 0.5), h.s * 0.13 * kk * (1 + ch * 0.5), b);
        const g = Math.max(0, Math.sin(t * 1.3 - i * 1.05)) ** 12;
        stamp(spr[i].star, p[0], p[1], h.s * 0.3 * kk * (0.6 + g + ch + pop), h.s * 0.3 * kk * (0.6 + g + ch + pop), (g * 0.8 * live + ch * ch + pop), 0.2);
      }
      // nanotech crawling on the silhouette, brightest in the forming band that scans up the Gauntlet
      if (edge.length) {
        const band = 0.95 - ((t * 0.27) % 1.25), sz = Math.max(1.2, h.s / 380);
        for (let i = 0; i < n; i++) {
          const o = i * 6;
          bits[o + 1] += dt;
          if (bits[o + 1] >= bits[o + 2]) { bits[o] = Math.floor(Math.random() * edge.length); bits[o + 1] = 0; bits[o + 2] = 0.35 + Math.random() * 0.9; bits[o + 3] = Math.random(); bits[o + 4] = (Math.random() - 0.5) * 2; bits[o + 5] = Math.random() < 0.45 ? 1 : 0; }
          const e = edge[bits[o] | 0]; if (!e) continue;
          const lt = bits[o + 1] / bits[o + 2], fl = Math.sin(Math.PI * lt);
          const lift = h.s * (0.004 + 0.022 * bits[o + 3] * lt) * (1 + 1.5 * pop);
          let x = 0, y = 0; const p = track.at(e[0], e[1], 0.05, h); x = p[0] + e[2] * lift - e[3] * bits[o + 4] * lt * h.s * 0.012; y = p[1] + e[3] * lift + e[2] * bits[o + 4] * lt * h.s * 0.012;
          if (ch > 0) { x += (ctr[0] - x) * ch * 0.55; y += (ctr[1] - y) * ch * 0.55; }
          const bb = Math.exp(-(((e[1] - band) / 0.06) ** 2));
          const a = fl * (0.3 + 0.9 * bb + 0.4 * near + ch) * live * (0.6 + 0.4 * Math.sin(t * 9 + o));
          if (a < 0.02) continue;
          ctx.globalAlpha = Math.min(1, a);
          ctx.fillStyle = bits[o + 5] ? 'rgb(255,200,90)' : 'rgb(255,70,45)';
          ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
          if (bb > 0.5 && (o % 5) === 0) stamp(bits[o + 5] ? gGold : gRed, x, y, sz * 9, sz * 9, a * 0.5);
        }
        // nanotech cells flickering into place along the band
        if (!red && surf.length && cells.length < (mobile ? 4 : 8) && Math.random() < dt * 9) {
          const q = surf[Math.floor(Math.random() * surf.length)]; if (Math.abs(q[1] - band) < 0.08) cells.push([q[0], q[1], 0, 0.5 + Math.random() * 0.5]);
        }
        ctx.lineWidth = Math.max(0.8, h.s / 700);
        for (let i = cells.length - 1; i >= 0; i--) {
          const c = cells[i]; c[2] += dt; if (c[2] >= c[3]) { cells.splice(i, 1); continue; }
          const p = track.at(c[0], c[1], 0.1, h), r = h.s * 0.016, a = Math.sin(Math.PI * c[2] / c[3]) * 0.55 * live;
          ctx.globalAlpha = a; ctx.strokeStyle = 'rgb(255,190,90)'; ctx.beginPath();
          for (let j = 0; j < 6; j++) { const an = Math.PI / 6 + j * Math.PI / 3; ctx[j ? 'lineTo' : 'moveTo'](p[0] + Math.cos(an) * r, p[1] + Math.sin(an) * r); }
          ctx.closePath(); ctx.stroke();
        }
      }
      // the wave: red-gold with a nanotech lattice, then white; bits ride it out
      if (fx && fx.t > 0) {
        const f = fx.t, x = fx.x, y = fx.y, s = fx.s, diag = Math.hypot(W, H);
        stamp(gWhite, x, y, s * 1.4 * (0.6 + ss(0, 0.3, f)), s * 1.4 * (0.6 + ss(0, 0.3, f)), Math.exp(-f * 4) * 1.1);
        stamp(sGold, x, y, W * (0.8 + f), s * 0.08, Math.exp(-f * 3.5));
        const R1 = fx.v * f, w1 = 40 + 70 * ss(0, 1, f), a1 = 1 - ss(0.6, 1, R1 / diag);
        if (R1 - w1 < diag && !red) {
          ring(ctx, x, y, R1 - w1 * 2.2, R1 + 4, [[0, 'rgba(255,40,20,0)'], [0.45, `rgba(255,50,30,${0.22 * a1})`], [0.82, `rgba(255,170,60,${0.5 * a1})`], [0.95, `rgba(255,236,180,${0.75 * a1})`], [1, 'rgba(255,255,255,0)']]);
          if (hexPat) { ctx.save(); ctx.beginPath(); ctx.arc(x, y, R1, 0, TAU); ctx.arc(x, y, Math.max(0, R1 - w1 * 1.6), 0, TAU, true); ctx.clip('evenodd'); ctx.globalAlpha = 0.22 * a1; ctx.fillStyle = hexPat; ctx.fillRect(x - R1, y - R1, R1 * 2, R1 * 2); ctx.restore(); }
          const R2 = fx.v * Math.max(0, f - 0.16), a2 = (1 - ss(0.5, 1, R2 / diag)) * ss(0.16, 0.25, f);
          ring(ctx, x, y, R2 - 26, R2 + 2, [[0, 'rgba(255,255,255,0)'], [0.8, `rgba(255,250,240,${0.35 * a2})`], [0.96, `rgba(255,255,255,${0.9 * a2})`], [1, 'rgba(255,255,255,0)']]);
        } else if (red && f < 1.2) ring(ctx, x, y, 0, s * (0.3 + 0.7 * f), [[0, `rgba(255,200,140,${0.3 * (1 - f / 1.2)})`], [1, 'rgba(255,160,90,0)']]);
        const sz = Math.max(1, s / 420);
        ctx.lineCap = 'round';
        for (let i = 0; i < (red ? 60 : mobile ? 140 : NW); i++) {
          const o = i * 5, lt = f / wave[o + 2]; if (lt >= 1) continue;
          const R = fx.v * f * wave[o + 1], c = Math.cos(wave[o]), sn = Math.sin(wave[o]), L = 14 + 30 * wave[o + 4];
          ctx.globalAlpha = (1 - lt) * (1 - lt) * 0.9;
          ctx.strokeStyle = wave[o + 3] ? 'rgb(255,205,110)' : 'rgb(255,80,50)'; ctx.lineWidth = sz * wave[o + 4];
          ctx.beginPath(); ctx.moveTo(x + c * R, y + sn * R); ctx.lineTo(x + c * (R - L), y + sn * (R - L)); ctx.stroke();
        }
        if (f > 4 && flags.cine) fx = null;
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    return {
      frame(dt, input) {
        if (dead) return;
        dt = Math.min(Math.max(dt, 0), 0.05);
        t += dt; st += dt;
        if (input && input.src) lastSrc = input.src;
        track.frame(dt, input);
        dust.frame(dt);
        const h = host.hero();
        let nearT = 0;
        if (!released && input && input.src && h.s > 0) { const d = Math.hypot(input.x - h.x, input.y - h.y) / h.s; nearT = clamp(1.25 - d * 1.7, 0, 1); if (input.src === 'hand') nearT = Math.max(nearT, 0.55); }
        near += (nearT - near) * (1 - Math.exp(-dt * 4));
        if (state === 'wait' && t > 0.9) { state = 'idle'; if (mode !== 'whole') host.say('Five years later', 2400); }
        if (fx) fx.t += dt;
        if (state === 'charge' && fx.t >= 0) blip();
        if (state === 'wave') {
          if (!flags.say && st > 0.25) { flags.say = 1; host.say('Whatever it takes.', 3200); }
          if (!flags.snd && st > 0.6 && fx.dust) { flags.snd = 1; host.sfx('restore', { vol: 0.9 }); }
          if (st > 3.6 && !dust.running) { state = 'idle'; mode = 'whole'; }
        }
        if (fx && fx.t > 3.6 && !flags.cine) { flags.cine = 1; host.cinematic(false); }
        draw(dt);
      },
      event(ev) {
        if (released || dead) return false;
        if (ev.type === 'snap') { lastSrc = 'hand'; trigger(); return true; }
        if (ev.type === 'tap') { const h = host.hero(); if (h.s > 0 && Math.hypot(ev.x - h.x, ev.y - h.y) < h.s * 0.42) { trigger(); return true; } }
        return false;
      },
      trigger,
      release() {
        released = true; st = 0;
        if (dust.running) dust.play({ dir: -1, from: dust.T, ghost: mode === 'ghost' ? GHOST : 0, edge: [1, 0.72, 0.38], speed: Math.max(1, (dust.end - dust.T) / 0.95), onEnd: () => dust.restoreDom() });
        else if (mode === 'ghost') dust.fadeBack(900);
        else if (mode === 'gone') { const p = wavePoint(); dust.capture({ timing: timingIn(innerWidth, innerHeight, p, 1, true) }); dust.play({ dir: -1, edge: [1, 0.72, 0.38], onEnd: () => dust.restoreDom() }); }
        return 1200;
      },
      resize() {},
      destroy() {
        if (dead) return; dead = true;
        dust.destroy(); img.onload = null;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      },
    };
  },
};
