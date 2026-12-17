// Road to Doomsday v5: every sound effect, designed in code. No audio files, no fetches, no imports.
//
//   synth(name, sampleRate) -> Promise<AudioBuffer|null>   (null for an unknown name; each sound renders once, then is cached)
//
// Each sound is a small patch rendered with an OfflineAudioContext: band-limited oscillators, decorrelated noise, biquads,
// waveshapers, FM, comb resonators, convolution reverb through procedurally generated impulse responses, plus
// sample-accurate JS layers (modal banks, granular clouds, N-wave cracks, sparks). The render is then mastered: DC
// blocked, edges ramped, loudness matched per category (K-weighted short-term level) and peak-limited to -1 dBFS.
// Loops are built only from periodic sources (oscillators on whole cycles of the loop, noise and control buffers that
// repeat on exactly the loop length) and rendered after a pre-roll, so the buffer is one steady-state period: seamless.
// All sounds are original designs; none imitates film audio.

const TAU = Math.PI * 2;
const CR = 8000;                               // control-signal sample rate (envelopes / modulators fed to AudioParams)
const CEIL = Math.pow(10, -1 / 20);            // -1 dBFS true ceiling
// category: [K-weighted short-term loudness target (dB), limiter allowance (dB)]
const CAT = { impact: [-10, 6], fx: [-14, 3], ui: [-18, 0], loop: [-19, 0], soft: [-22, 0] };
const S = {};                                  // name -> { d | loop, cat, lu?, lim?, fi?, fo?, pre?, b(k) }
const cache = new Map();
export const stats = {};                       // name -> render ms (for auditioning / QA)

export async function synth(name, sampleRate = 48000) {
  const def = S[name]; if (!def) return null;
  const sr = Math.max(22050, Math.min(48000, Math.round(sampleRate) || 48000)), key = name + '@' + sr;
  if (!cache.has(key)) cache.set(key, render(name, def, sr).catch((e) => { cache.delete(key); console.warn('[sfx-synth]', name, e); return null; }));
  return cache.get(key);
}
export const names = () => Object.keys(S);
export const isLoop = (name) => !!(S[name] && S[name].loop);

/* ---------------- rendering + mastering ---------------- */
async function render(name, def, sr) {
  const t0 = performance.now(), L = def.loop || 0, pre = L ? (def.pre ?? 2.5) : 0, T = pre + (L || def.d);
  const len = Math.round(T * sr), ctx = new OfflineAudioContext(2, len, sr);
  def.b(kit(ctx, name, sr, L, T));
  const buf = await ctx.startRendering();
  let out = buf, chs = [buf.getChannelData(0), buf.getChannelData(1)];
  if (L) { const n = Math.round(L * sr); chs = chs.map((c) => c.slice(len - n)); out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr }); }
  master(chs, def, sr);
  if (L) chs.forEach((c, i) => out.copyToChannel(c, i));
  stats[name] = Math.round(performance.now() - t0);
  return out;
}

function master(chs, def, sr) {
  const L = !!def.loop, n = chs[0].length, hp = coef('hp', 20, .707, sr);
  for (const x of chs) {
    biq(x, hp, L ? 2 : 1);                                   // DC / subsonic block (two passes = periodic steady state for loops)
    if (L) { let m = 0; for (let i = 0; i < n; i++) m += x[i]; m /= n; for (let i = 0; i < n; i++) x[i] -= m; }
  }
  if (!L) {                                                  // raised-cosine edge ramps: no clicks at start / end
    const fi = Math.max(1, Math.round((def.fi ?? .0015) * sr)), fo = Math.max(1, Math.round((def.fo ?? Math.min(.3, def.d * .15)) * sr));
    for (const x of chs) { for (let i = 0; i < fi; i++) x[i] *= .5 - .5 * Math.cos(Math.PI * i / fi); for (let i = 0; i < fo; i++) x[n - 1 - i] *= .5 - .5 * Math.cos(Math.PI * i / fo); }
  }
  let pk = 0; for (const x of chs) for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; }
  if (!(pk > 1e-9)) return;
  const [tgt, lim] = CAT[def.cat] || CAT.fx;
  let g = Math.pow(10, ((def.lu ?? tgt) - loudness(chs, sr)) / 20);
  g = Math.min(g, CEIL / pk * Math.pow(10, (L ? 0 : (def.lim ?? lim)) / 20));
  for (const x of chs) for (let i = 0; i < n; i++) x[i] *= g;
  if (pk * g > CEIL * 1.0001) limit(chs, sr);
}

// K-weighting-ish (HP 60 Hz + high shelf +4 dB) short-term loudness: loudest 400 ms window, dB
function loudness(chs, sr) {
  const n = chs[0].length, a = coef('hp', 60, .5, sr), b = coef('hs', 1500, .707, sr, 4), p = new Float64Array(n), cs = new Float64Array(n + 1);
  for (const x of chs) { const y = biq(biq(Float32Array.from(x), a), b); for (let i = 0; i < n; i++) p[i] += y[i] * y[i] / chs.length; }
  for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + p[i];
  const W = Math.round(.4 * sr), H = Math.round(.05 * sr); let best = 0;
  for (let i = 0; i === 0 || i + W <= n; i += H) best = Math.max(best, (cs[Math.min(n, i + W)] - cs[i]) / W);
  return 10 * Math.log10(best + 1e-12);
}

// lookahead peak limiter: 1.5 ms linear attack ahead of each overshoot, 60 ms release, ceiling -1 dBFS
function limit(chs, sr) {
  const n = chs[0].length, la = Math.max(1, Math.round(.0015 * sr)), rel = 1 - Math.exp(-1 / (.06 * sr)), g = new Float32Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (const x of chs) p = Math.max(p, Math.abs(x[i])); g[i] = p > CEIL ? CEIL / p : 1; }
  for (let i = n - 2; i >= 0; i--) g[i] = Math.min(g[i], g[i + 1] + 1 / la);
  for (let i = 1; i < n; i++) g[i] = Math.min(g[i], g[i - 1] + (1 - g[i - 1]) * rel);
  for (const x of chs) for (let i = 0; i < n; i++) x[i] *= g[i];
}

/* ---------------- DSP primitives ---------------- */
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// RBJ biquad coefficients: lp | hp | bp (0 dB peak) | hs (high shelf)
function coef(type, f, Q, sr, db = 0) {
  const w = TAU * Math.min(f, sr * .45) / sr, cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * Q), A = Math.pow(10, db / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else { const s = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s); a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s; }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
// in-place biquad; passes > 1 runs warm-up laps first so a periodic signal comes out in its periodic steady state
function biq(x, c, passes = 1) {
  const [b0, b1, b2, a1, a2] = c; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let p = 0; p < passes; p++) {
    const keep = p === passes - 1;
    for (let i = 0; i < x.length; i++) { const xi = x[i], y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = xi; y2 = y1; y1 = y; if (keep) x[i] = y; }
  }
  return x;
}

// decorrelated stereo noise: w(hite) | p(ink, Kellet) | b(rown-ish); len > 0 = exactly-periodic loop buffer
const NB = new Map();
function noiseBuf(sr, color, len) {
  const key = sr + color + len; let b = NB.get(key); if (b) return b;
  const n = len || sr * 6, R = mulberry(hash(key));
  b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr });
  for (let c = 0; c < 2; c++) {
    const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = R() * 2 - 1;
    const y = color === 'w' ? w : colorize(w, color, len ? 2 : 1);
    let e = 0; for (let i = 0; i < n; i++) e += y[i] * y[i]; const s = .3 / Math.sqrt(e / n);
    for (let i = 0; i < n; i++) y[i] *= s;
    b.copyToChannel(y, c);
  }
  NB.set(key, b); return b;
}
function colorize(w, color, passes) {
  const n = w.length, y = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let p = 0; p < passes; p++) for (let i = 0; i < n; i++) {
    const x = w[i];
    if (color === 'p') { b0 = .99886 * b0 + x * .0555179; b1 = .99332 * b1 + x * .0750759; b2 = .969 * b2 + x * .153852; b3 = .8665 * b3 + x * .3104856; b4 = .55 * b4 + x * .5329522; b5 = -.7616 * b5 - x * .016898; y[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * .5362; b6 = x * .115926; }
    else { b0 = .996 * b0 + x * .1; y[i] = b0; }
  }
  return y;
}

// procedural reverb impulse responses: [T60 s, start cutoff Hz, end cutoff Hz, pre-delay s, early reflections]
// exponentially decaying stereo-decorrelated noise through a one-pole low-pass that darkens over time (air absorption)
const IRP = { tiny: [.3, 9000, 3500, .002, 5], room: [.8, 8000, 2200, .005, 8], plate: [1.7, 11000, 3000, .003, 0], hall: [2.2, 7000, 900, .016, 10], big: [3.2, 6000, 500, .028, 12], dark: [2.8, 2600, 260, .022, 8], sky: [4, 4500, 300, .035, 6] };
const IRC = new Map();
function ir(sr, name) {
  const key = sr + name; let b = IRC.get(key); if (b) return b;
  const [T, hi, lo, pre, er] = IRP[name], p0 = Math.round(pre * sr), n = p0 + Math.round(T * sr), R = mulberry(hash(key));
  b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr });
  const chs = [new Float32Array(n), new Float32Array(n)]; let E = 0;
  for (const x of chs) {
    let y = 0, a = 0, env = 0;
    for (let i = p0; i < n; i++) {
      if (((i - p0) & 31) === 0) { const t = (i - p0) / sr; a = Math.exp(-TAU * hi * Math.pow(lo / hi, t / T) / sr); env = Math.exp(-6.9 * t / T) * Math.min(1, .25 + t / .012); }
      y = (1 - a) * (R() * 2 - 1) + a * y; x[i] = y * env;
    }
    for (let j = 0; j < er; j++) { const i = p0 + Math.round((.002 + R() * .06) * sr); x[i] += (R() < .5 ? -1 : 1) * (.15 + .35 * R()) * (1 - j / er); }
    const f = Math.round(n * .04); for (let i = 0; i < f; i++) x[n - 1 - i] *= i / f;
    for (let i = 0; i < n; i++) E += x[i] * x[i];
  }
  const s = 1 / Math.sqrt(E / 2); chs.forEach((x, c) => { for (let i = 0; i < n; i++) x[i] *= s; b.copyToChannel(x, c); });
  IRC.set(key, b); return b;
}

const WS = new Map();
function shaperCurve(drive, asym) {
  const key = drive + ':' + asym; let c = WS.get(key); if (c) return c;
  c = new Float32Array(2048); const o = Math.tanh(drive * asym), nrm = Math.tanh(drive * (1 + Math.abs(asym)));
  for (let i = 0; i < 2048; i++) { const x = i / 1023.5 - 1; c[i] = (Math.tanh(drive * (x + asym)) - o) / nrm; }
  WS.set(key, c); return c;
}

/* ---------------- the patch kit handed to each sound ---------------- */
function kit(ctx, name, sr, L, T) {
  const R = mulberry(hash(name)), out = ctx.createGain(), buses = {}, NL = L ? Math.round(L * sr) : 0;
  out.connect(ctx.destination);
  const pl = (p) => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];   // equal-power pan law
  const num = (v) => typeof v === 'number';
  const k = {
    ctx, sr, L, T, R, out,
    r: (a = 0, b = 1) => a + (b - a) * R(),
    q: (f) => (L ? Math.max(1, Math.round(f * L)) / L : f),            // snap a frequency to whole cycles of the loop
    g(v = 1) { const n = ctx.createGain(); n.gain.value = v; return n; },
    f(type, fr = 1000, Q = .707, gain = 0) { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = fr; n.Q.value = Q; n.gain.value = gain; return n; },
    p(v = 0) { const n = ctx.createStereoPanner(); n.pan.value = v; return n; },
    c(...ns) { for (let i = 0; i < ns.length - 1; i++) ns[i].connect(ns[i + 1]); return ns[ns.length - 1]; },
    // automation: [[t, v], [t, v, 'x' exponential | 's' step | number = setTarget time-constant], ...]; first point = set
    e(param, pts) {
      pts.forEach(([t, v, m], i) => {
        if (!i) { param.value = v; param.setValueAtTime(v, t); }
        else if (m === 'x') param.exponentialRampToValueAtTime(Math.max(1e-5, v), t);
        else if (m === 's') param.setValueAtTime(v, t);
        else if (num(m)) param.setTargetAtTime(v, t, m);
        else param.linearRampToValueAtTime(v, t);
      });
      return param;
    },
    o(type, fr, t0 = 0, t1 = T) {
      const n = ctx.createOscillator(); if (typeof type === 'string') n.type = type; else n.setPeriodicWave(type);
      n.frequency.value = L ? k.q(fr) : fr; n.start(L ? 0 : Math.max(0, t0)); if (!L) n.stop(Math.max(t0 + .01, Math.min(T, t1))); return n;
    },
    n(color = 'w', t0 = 0, t1 = T) {
      const s = ctx.createBufferSource(); s.buffer = noiseBuf(sr, color, NL); s.loop = true;
      const off = Math.floor(R() * s.buffer.length) / sr;
      if (L) s.start(0, off); else { s.start(Math.max(0, t0), off); s.stop(Math.max(t0 + .01, Math.min(T, t1))); }
      return s;
    },
    buf(X, t0 = 0, rate = 1) {
      if (!Array.isArray(X)) X = [X];
      const b = new AudioBuffer({ numberOfChannels: X.length, length: X[0].length, sampleRate: sr }); X.forEach((x, i) => b.copyToChannel(x, i));
      const s = ctx.createBufferSource(); s.buffer = b;
      if (L) { s.loop = true; s.start(0); } else { s.playbackRate.value = rate; s.start(Math.max(0, t0)); }
      return s;
    },
    // control signals (sampled at CR, looped on the loop length) -> connect to an AudioParam whose .value is the offset
    cv(arr) { const b = new AudioBuffer({ numberOfChannels: 1, length: arr.length, sampleRate: CR }); b.copyToChannel(arr, 0); const s = ctx.createBufferSource(); s.buffer = b; s.loop = !!L; s.start(0); return s; },
    curve(fn) { const n = Math.round((L || T) * CR), a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = fn(i / CR); return a; },
    rnd(rate, lo = 0, hi = 1, pw = 1) {                                 // smooth random function of t (circular in loops)
      const dur = L || T, m = Math.max(2, Math.round(dur * rate)), v = Array.from({ length: m + 1 }, () => lo + (hi - lo) * Math.pow(R(), pw)); if (L) v[m] = v[0];
      return (t) => { const u = Math.max(0, t / dur) * m, i = Math.min(m - 1, Math.floor(u)), f = Math.min(1, u - i), w = .5 - .5 * Math.cos(Math.PI * f); return v[i] + (v[i + 1] - v[i]) * w; };
    },
    ws(drive = 2, asym = 0) { const n = ctx.createWaveShaper(); n.curve = shaperCurve(drive, asym); n.oversample = '4x'; return n; },
    verb(nm) { if (!buses[nm]) { const c = ctx.createConvolver(); c.normalize = false; c.buffer = ir(sr, nm); const i = k.g(1); i.connect(c); c.connect(out); buses[nm] = i; } return buses[nm]; },
    to(node, dry = 1, rev = null, wet = 0) {
      if (dry) { const g = k.g(dry); node.connect(g); g.connect(out); }
      if (rev && wet) { const g = k.g(wet); node.connect(g); g.connect(k.verb(rev)); }
      return node;
    },
    lfo(param, fr, depth, type = 'sine', t0 = 0) { const o = k.o(type, fr, t0), g = k.g(depth); o.connect(g); g.connect(param); o.amp = g; return o; },
    fm(car, fr, ip, t0 = 0, t1 = T) { const m = k.o('sine', fr, t0, t1), g = k.g(0); k.e(g.gain, num(ip) ? [[0, ip]] : ip); m.connect(g); g.connect(car.frequency); return m; },
    comb(fr, fb) { const i = k.g(1), d = ctx.createDelay(1), g = k.g(fb); d.delayTime.value = 1 / fr; i.connect(d); d.connect(g); g.connect(d); return [i, d]; },
    wide(node, ms = 12, w = .7) { const a = k.p(-w), b = k.p(w), d = ctx.createDelay(.1), m = k.g(1); d.delayTime.value = ms / 1000; node.connect(a); node.connect(d); d.connect(b); a.connect(m); b.connect(m); return m; },
    pan(node, pp) { const p = k.p(num(pp) ? pp : pp[0][1]); if (!num(pp)) k.e(p.pan, pp); node.connect(p); return p; },
    ad: (t, a, pk, d) => [[t, 0], [t + a, pk], [t + a + d, 1e-4, 'x']],
    // oscillator -> gain envelope (fp: Hz or automation points)
    tone(type, fp, gp) {
      const o = k.o(type, num(fp) ? fp : fp[0][1], gp[0][0], gp[gp.length - 1][0] + .05); if (!num(fp)) k.e(o.frequency, fp);
      const g = k.g(0); k.e(g.gain, gp); o.connect(g); g.o = o; return g;
    },
    // noise -> filter (type ft, Hz or automation) -> gain envelope
    nz(color, ft, fp, Q, gp) {
      const s = k.n(color, gp[0][0], gp[gp.length - 1][0] + .05), f = k.f(ft, num(fp) ? fp : fp[0][1], Q); if (!num(fp)) k.e(f.frequency, fp);
      const g = k.g(0); k.e(g.gain, gp); s.connect(f); f.connect(g); g.f = f; g.s = s; return g;
    },
    // detuned oscillator stack (cents) with a shared gain envelope and optional pitch-ratio automation
    st(type, fr, cents, gp, rp) {
      const g = k.g(0); k.e(g.gain, gp); const t0 = gp[0][0], t1 = gp[gp.length - 1][0] + .05, os = [], m = k.g(1 / Math.sqrt(cents.length));
      for (const c of cents) { const o = k.o(type, fr, t0 + R() * .012, t1); o.detune.value = c; if (rp) k.e(o.frequency, rp.map(([t, r, x]) => [t, fr * r, x])); o.connect(m); os.push(o); }
      m.connect(g); g.os = os; return g;
    },
    /* sample-accurate JS layers on stereo pairs [L, R]; positions wrap around in loops */
    A2(sec) { const n = NL || Math.round(sec * sr); return [new Float32Array(n), new Float32Array(n)]; },
    ring(X, t, f, amp, tau, pan = 0, ph = 0) {                          // exponentially decaying sine (one mode)
      if (f >= sr * .46 || f <= 0) return;
      const [l, r] = pl(pan), n = X[0].length, w = TAU * f / sr, d = Math.exp(-1 / (tau * sr)), cw = Math.cos(w) * d, sw = Math.sin(w) * d;
      let i = Math.round(t * sr); if (L) i = ((i % n) + n) % n;
      const m = Math.min(Math.ceil(tau * sr * 9.2), L ? n : n - i); let re = Math.cos(ph) * amp, im = Math.sin(ph) * amp;
      for (let j = 0; j < m; j++, i++) { if (i >= n) i -= n; X[0][i] += im * l; X[1][i] += im * r; const t2 = re * cw - im * sw; im = re * sw + im * cw; re = t2; }
    },
    nb(X, t, dur, amp, pan = 0, tau = dur / 3) {                        // noise burst with exponential decay
      const [l, r] = pl(pan), n = X[0].length, m = Math.round(dur * sr), a = Math.max(1, Math.round(.00005 * sr)), dk = Math.exp(-1 / (tau * sr));
      let i = Math.round(t * sr), e = amp; if (L) i = ((i % n) + n) % n;
      for (let j = 0; j < m; j++, i++) { if (i >= n) { if (!L) break; i -= n; } const v = (R() * 2 - 1) * e * Math.min(1, j / a, (m - j) / a); e *= dk; X[0][i] += v * l; X[1][i] += v * r; }
    },
    nw(X, t, w, amp, pan = 0) {                                         // N-wave (one sine cycle of width 2w): a shock crack
      const [l, r] = pl(pan), n = X[0].length, m = Math.max(2, Math.round(w * sr)); let i = Math.round(t * sr); if (L) i = ((i % n) + n) % n;
      for (let j = 0; j < 2 * m; j++, i++) { if (i >= n) { if (!L) break; i -= n; } const v = amp * Math.sin(Math.PI * j / m); X[0][i] += v * l; X[1][i] += v * r; }
    },
    chirp(X, t, f0, f1, dur, amp, pan = 0) {                            // exponential sine sweep in a sine window (bubbles, blips)
      const [l, r] = pl(pan), n = X[0].length, m = Math.round(dur * sr); let i = Math.round(t * sr), ph = 0; if (L) i = ((i % n) + n) % n;
      for (let j = 0; j < m; j++, i++) { if (i >= n) { if (!L) break; i -= n; } const u = j / m; ph += TAU * f0 * Math.pow(f1 / f0, u) / sr; const v = amp * Math.sin(ph) * Math.sin(Math.PI * u); X[0][i] += v * l; X[1][i] += v * r; }
    },
    spark(X, t, amp, pan = 0, f = 2500 + R() * 6000) { k.nb(X, t, .0002 + R() * .0008, amp, pan, .00018); k.ring(X, t, f, amp * .35, .0005 + R() * .0016, pan); },
    jf(X, type, f, Q = .707, db = 0) { const c = coef(type, f, Q, sr, db); for (const x of X) biq(x, c, L ? 2 : 1); return X; },
  };
  return k;
}

/* ---------------- shared physical models ---------------- */
// a dished vibranium disc: inharmonic plate modes, each split into a beating doublet spread across the stereo field
const SHIELD = [1, 1.594, 2.136, 2.296, 2.653, 3.156, 3.501, 3.652, 4.06, 4.6, 5.12, 5.93, 6.72, 7.39, 8.2, 9.43, 10.6, 12.1, 13.9, 15.8, 18.4, 21.2, 24.7, 28.3];
function shieldModes(k, X, t, amp, tauMul, f0 = 232) {
  const R = mulberry(77);
  SHIELD.forEach((ratio, j) => {
    const f = f0 * ratio * (1 + (R() - .5) * .01), a = amp * (.6 + .8 * R()) / (1 + .22 * j), tau = tauMul * .62 / (1 + f / 2200), split = f * (.0012 + R() * .0025);
    k.ring(X, t, f - split / 2, a, tau, -.45 + R() * .2);
    k.ring(X, t, f + split / 2, a * (.7 + .3 * R()), tau * .9, .45 - R() * .2);
  });
}
// brittle glass: a primary N-wave crack, a propagating fracture of micro-cracks, the pane's ring, then falling shards
const GLASS = [1, 1.545, 2.113, 2.697, 3.338, 3.961];
function glass(k, X, t, amp, shards, spread, f0 = 2310) {
  const R = k.R;
  k.nw(X, t, .00012, amp, 0); k.nb(X, t, .002, amp * .6, 0, .0004);
  for (let j = 0; j < 40; j++) { const u = R(); k.nw(X, t + .056 * u * u, .00004 + R() * .0003, amp * (.15 + .55 * R()) * (1 - u * .7), R() * 1.2 - .6); }
  GLASS.forEach((r, j) => k.ring(X, t, f0 * r * (1 + (R() - .5) * .02), amp * .28 / (1 + j * .3), .13 / (1 + j * .35), j % 2 ? .3 : -.3));
  for (let j = 0; j < shards; j++) {
    const u = R(), tt = t + .04 + spread * Math.pow(u, 1.8), f = 3000 + 8000 * R(), a = amp * (.05 + .35 * R() * R()) * Math.exp(-(tt - t) / (spread * .45)), p = R() * 1.6 - .8, tau = .008 + .04 * R();
    k.ring(X, tt, f, a, tau, p); k.ring(X, tt, f * 1.53, a * .6, tau * .7, p); k.ring(X, tt, f * 2.37, a * .35, tau * .5, p);
  }
}

/* ================================================================================================================
   THE SOUNDS
   ================================================================================================================ */

/* ---------- Snap and Blip ---------- */
S.snap = { d: 3.4, cat: 'impact', lim: 2, fo: .5, b(k) {
  // the snap: dry and close, built sample-accurate: broadband click + palm-cavity resonances + a little flesh thump
  const X = k.A2(.14), t = .006;
  k.nb(X, t, .006, .9, 0, .0011); k.jf(X, 'hp', 500, .7);
  k.ring(X, t, 1850, .9, .018); k.ring(X, t, 2650, .55, .011); k.ring(X, t, 3900, .35, .006); k.ring(X, t, 1150, .3, .026); k.ring(X, t + .0004, 6200, .25, .002); k.ring(X, t, 210, .3, .012);
  k.to(k.c(k.buf(X), k.f('peaking', 2400, 1, 3)), 1, 'tiny', .18);
  // the consequence: a deep sub boom 90 ms later, saturated so laptop speakers still feel it
  const tb = .1, sub = k.tone('sine', [[tb, 95], [tb + .5, 34, 'x']], [[tb, 0], [tb + .012, 1], [tb + .3, .6], [tb + 2.8, 1e-4, 'x']]);
  k.to(k.c(sub, k.ws(2.2), k.f('lowpass', 900, .7)), .85, 'dark', .25);
  k.to(k.nz('b', 'lowpass', [[tb, 320], [tb + 1.6, 70, 'x']], .8, [[tb, 0], [tb + .03, .8], [tb + 2.6, 1e-4, 'x']]), .6, 'dark', .5);
  // the tail: a cosmic exhale and a faint detuned drone fading into the reverb
  k.to(k.nz('p', 'bandpass', [[tb, 1800], [3.3, 650, 'x']], .7, [[tb, 0], [tb + .4, .16], [3.35, 1e-4, 'x']]), .3, 'big', .9);
  k.to(k.tone('sine', 55, [[tb, 0], [tb + .6, .12], [3.3, 1e-4, 'x']]), .6, 'big', .3);
  k.to(k.tone('sine', 82.6, [[tb, 0], [tb + .7, .06], [3.2, 1e-4, 'x']]), .6, 'big', .3);
} };

S['stones-hum'] = { loop: 4, cat: 'loop', pre: 2.5, b(k) {
  const bus = k.g(.8); k.lfo(bus.gain, .25, .18);
  [[55, .5, -.2], [55.5, .45, .2], [110, .35, 0], [110.25, .3, .3], [164.75, .22, -.4], [165.25, .2, .4], [220.5, .12, -.1], [330.25, .08, .5], [412.5, .05, -.5], [495, .04, .2], [660.25, .03, -.3], [1320.5, .014, .6], [1321, .014, -.6], [1980.25, .008, 0]]
    .forEach(([f, a, p]) => k.c(k.o('sine', f), k.g(a), k.p(p), bus));
  k.to(k.c(bus, k.ws(1.3), k.f('lowpass', 1800, .7)), 1, 'hall', .3);
  const air = k.f('bandpass', 700, 1.5); k.lfo(air.frequency, .25, 300);
  k.to(k.c(k.n('p'), air, k.g(.07)), 1, 'hall', .4);
} };

S.dust = { d: 3.2, cat: 'fx', b(k) {
  // granular disintegration: thousands of tiny filtered-noise grains and grit clicks, crumbly first, then fine hiss
  const X = k.A2(3.2), R = k.R, sr = k.sr, tpl = [];
  for (let j = 0; j < 48; j++) {
    const n = Math.round((.0004 + .0036 * R()) * sr), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = (R() * 2 - 1) * Math.sin(Math.PI * i / n) ** 2;
    biq(x, coef('bp', 1200 * Math.pow(8, j / 47), 1.4, sr)); tpl.push(x);
  }
  const dens = (t) => (t < .15 ? t / .15 : t < .9 ? 1 : Math.exp(-(t - .9) / .55)) * 4200;
  for (let t = .01; t < 3.0;) {
    t += 1 / Math.max(80, dens(t)) * (.3 + 1.4 * R());
    const u = Math.min(1, t / 2.2), x = tpl[Math.min(47, Math.floor((u * .7 + R() * .3) * 48))];
    const a = (.25 + .75 * R() * R()) * (t < .1 ? t / .1 : 1) * Math.exp(-Math.max(0, t - .8) / 1.2), th = Math.PI / 4 + (R() - .5) * 1.4, l = Math.cos(th) * a, r = Math.sin(th) * a, i0 = Math.round(t * sr);
    for (let i = 0; i < x.length && i0 + i < X[0].length; i++) { X[0][i0 + i] += x[i] * l; X[1][i0 + i] += x[i] * r; }
    if (R() < .06 * (1 - u)) k.ring(X, t, 600 + 1800 * R(), a * .5, .0015 + .002 * R(), th / (Math.PI / 2) * 2 - 1);
  }
  k.to(k.c(k.buf(X), k.f('highpass', 300, .7)), .9, 'hall', .25);
  k.to(k.nz('w', 'bandpass', [[0, 5200], [3.1, 2400, 'x']], .6, [[0, 0], [.2, .1], [1.2, .07], [3.1, 1e-4, 'x']]), 1, 'hall', .2);
  // the wind tail: two resonant gusts wandering in pitch, one per side
  [-.55, .55].forEach((p) => {
    const w = k.rnd(3, 420, 950), f = k.f('bandpass', 0, 4), g = k.g(0);
    k.c(k.cv(k.curve(w)), f.frequency); k.e(g.gain, [[.7, 0], [1.6, .2], [2.4, .14], [3.15, 1e-4, 'x']]);
    k.to(k.c(k.n('p', .7), f, g, k.p(p)), 1, 'big', .35);
  });
  k.to(k.nz('b', 'lowpass', 220, .7, k.ad(0, .02, .25, .5)), 1);
} };

S.restore = { d: 2.6, cat: 'fx', b(k) {
  // reversed shimmer: chord tones high up, swelling on reversed (rising) exponential envelopes, cut at the bloom
  const T = 1.32;
  [[1174.66, .2], [1479.98, .16], [1760, .15], [1318.51, .12], [2349.32, .09], [880, .14], [3120, .05], [4410, .035]].forEach(([f, a], j) => {
    const end = T - .04 * (j % 3), g = k.tone('sine', f, [[0, a * 1e-3], [end, a, 'x'], [end + .025, 0]]); g.o.detune.value = (k.R() - .5) * 12;
    k.to(k.pan(g, (j % 2 ? .45 : -.45)), .8, 'plate', .3);
  });
  k.to(k.nz('w', 'highpass', 4000, .7, [[0, 2.5e-4], [T, .25, 'x'], [T + .03, 0]]), 1, 'plate', .2);
  k.to(k.nz('p', 'bandpass', 1500, .7, [[0, 1.5e-4], [T, .15, 'x'], [T + .03, 0]]), 1);
  // the warm chord it resolves into (D add9), filtered open then settling
  const lp = k.f('lowpass', 300, .8); k.e(lp.frequency, [[T, 300], [T + .25, 2200, 'x'], [2.6, 900, 'x']]);
  const bus = k.g(0); k.e(bus.gain, [[T, 0], [T + .06, .5], [T + .5, .35], [2.55, 1e-4, 'x']]);
  [146.83, 220, 293.66, 369.99, 440, 659.26].forEach((f, j) => k.c(k.st('sawtooth', f, [-7, 6], [[T - .01, 1], [2.6, 1]]), k.p(j % 2 ? .35 : -.35), lp));
  k.to(k.c(lp, bus), 1, 'hall', .35);
  k.to(k.tone('sine', 73.42, [[T, 0], [T + .1, .35], [2.5, 1e-4, 'x']]), 1, 'hall', .1);
  const X = k.A2(2.6); [2349, 2960, 3520, 4699].forEach((f, j) => k.ring(X, T + .02 * j, f, .12, .3, j % 2 ? .5 : -.5));
  k.to(k.buf(X), .8, 'plate', .4);
} };

S['nano-form'] = { d: 1.6, cat: 'fx', b(k) {
  // a metallic micro-click swarm: density and pitch accelerate while the clicks converge to the centre, then lock
  const X = k.A2(1.6), R = k.R;
  for (let j = 0; j < 900; j++) {
    const t = .02 + 1.22 * Math.sqrt(R()), u = t / 1.25, f = (2500 + 6000 * R()) * (1 + .45 * u), a = (.15 + .85 * R() * R()) * (.25 + .75 * u) * .35, p = (R() * 2 - 1) * (1 - .8 * u), tau = .0006 + .0019 * R();
    k.ring(X, t, f, a, tau, p); k.ring(X, t, f * 1.58, a * .6, tau * .7, p); if (R() < .5) k.ring(X, t, f * 2.31, a * .35, tau * .5, p);
  }
  const tl = 1.28;
  k.nb(X, tl, .002, .8, 0, .0005);
  [[2200, .6, .012], [3470, .45, .008], [5120, .35, .005], [7900, .2, .003]].forEach(([f, a, tau]) => k.ring(X, tl, f, a, tau));
  k.ring(X, tl + .04, 4400, .25, .004, .2); k.ring(X, tl, 1650, .12, .25, -.2); k.ring(X, tl, 2477, .08, .2, .2);
  k.to(k.buf(X), 1, 'room', .2);
  const servo = k.st('sawtooth', 90, [0, 9], [[0, 0], [.3, .06], [1.2, .1], [1.3, 1e-4, 'x']], [[0, 1], [1.25, 2.9, 'x']]);
  const bp = k.f('bandpass', 300, 6); k.e(bp.frequency, [[0, 300], [1.25, 1400, 'x']]);
  k.to(k.c(servo, bp), 1, 'room', .2);
} };

S['energy-wave'] = { d: 2.2, cat: 'impact', b(k) {
  const tb = .42;
  k.to(k.nz('p', 'bandpass', [[0, 250], [tb, 2600, 'x']], 1.4, [[0, 1e-4], [tb - .02, .6, 'x'], [tb + .02, .2]]), 1, 'room', .2);
  const rise = k.st('sawtooth', 110, [-7, 0, 7], [[0, 0], [tb - .02, .12], [tb + .02, 0]], [[0, 1], [tb, 4, 'x']]);
  const rl = k.f('lowpass', 400, 1); k.e(rl.frequency, [[0, 400], [tb, 3000, 'x']]); k.to(k.c(rise, rl), 1);
  k.to(k.c(k.tone('sine', [[tb, 80], [tb + .6, 30, 'x']], [[tb, 0], [tb + .01, 1], [tb + 1.7, 1e-4, 'x']]), k.ws(1.8)), .9, 'dark', .2);
  k.to(k.nz('w', 'highpass', 1200, .7, [[tb, 0], [tb + .002, .9], [tb + .15, 1e-4, 'x']]), 1, 'big', .3);
  k.to(k.nz('b', 'lowpass', [[tb, 1200], [tb + 1.5, 120, 'x']], .7, [[tb, 0], [tb + .01, .9], [tb + 1.7, 1e-4, 'x']]), 1, 'big', .3);
  k.to(k.pan(k.nz('p', 'bandpass', [[tb, 3000], [2.1, 300, 'x']], 1, [[tb, 0], [tb + .05, .45], [2.15, 1e-4, 'x']]), [[tb, -.7], [2.0, .7]]), 1, 'big', .3);
  const en = k.g(0); k.e(en.gain, [[tb, 0], [tb + .01, .35], [tb + 1.4, 1e-4, 'x']]);
  const el = k.f('lowpass', 4000, 4); k.e(el.frequency, [[tb, 4000], [tb + 1.2, 200, 'x']]);
  k.c(k.st('sawtooth', 55, [0, 8], [[tb, 1], [2.2, 1]]), el); k.c(k.st('sawtooth', 82.5, [-6, 5], [[tb, 1], [2.2, 1]]), el);
  k.to(k.c(el, en), 1, 'big', .25);
} };

/* ---------- Spider-Man ---------- */
S.thwip = { d: .32, cat: 'fx', fo: .05, b(k) {
  const X = k.A2(.05); k.nb(X, .004, .0008, .6, 0, .0002); k.ring(X, .004, 4200, .3, .0015);
  k.to(k.buf(X), 1);                                                    // the shooter's trigger click
  k.to(k.wide(k.nz('w', 'bandpass', [[.005, 900], [.06, 4200, 'x'], [.16, 2400, 'x']], 3, [[.005, 0], [.009, 1], [.05, .5], [.22, 1e-4, 'x']]), 9, .5), 1, 'tiny', .2);
  k.to(k.nz('w', 'highpass', 2500, .7, [[.005, 0], [.008, .5], [.13, 1e-4, 'x']]), 1);
  k.to(k.tone('sine', [[.01, 900], [.07, 2600, 'x'], [.12, 2000]], [[.01, 0], [.02, .18], [.14, 1e-4, 'x']]), 1);
  k.to(k.tone('sine', [[.06, 170], [.1, 90, 'x']], [[.06, 0], [.065, .35], [.14, 1e-4, 'x']]), 1);
} };

S['web-splat'] = { d: .5, cat: 'fx', fo: .08, b(k) {
  k.to(k.tone('sine', [[.004, 140], [.07, 55, 'x']], k.ad(.004, .002, .9, .12)), 1);
  k.to(k.nz('p', 'lowpass', [[.004, 4000], [.09, 450, 'x']], 5, [[.004, 0], [.007, .9], [.06, .4], [.26, 1e-4, 'x']]), 1, 'tiny', .15);
  const X = k.A2(.5), R = k.R;                                          // sticky bubbles popping off the glob
  for (let j = 0; j < 7; j++) { const t = .015 + .2 * Math.pow(R(), 1.3), f = 350 + 550 * R(); k.chirp(X, t, f, f * 2.2, .012 + .013 * R(), (.45 - .035 * j), R() - .5); }
  k.to(k.buf(X), .8, 'tiny', .15);
  k.to(k.nz('w', 'bandpass', [[.03, 2600], [.3, 1500, 'x']], 8, [[.03, 0], [.05, .12], [.3, 1e-4, 'x']]), 1);
} };

S['web-tear'] = { d: .75, cat: 'fx', b(k) {
  const tr = .34, X = k.A2(.75), R = k.R;
  k.to(k.nz('p', 'bandpass', [[0, 350], [tr, 1500, 'x']], 12, [[0, 0], [.25, .35], [tr - .01, .4], [tr + .02, 0]]), 1);
  for (let t = .03, dt = .025; t < tr; t += dt, dt = Math.max(.006, dt * .9)) { const a = .1 + .4 * t / tr; k.ring(X, t, 1800 + 1200 * R(), a, .0015, (R() - .5) * .4); k.nb(X, t, .0008, a * .5); }
  for (let t = tr; t < .62; t += .0015 + .0045 * R()) {                   // the rip: irregular micro-tears drifting across
    const u = (t - tr) / .28, a = (u < .2 ? 1 : 1 - (u - .2) / .8 * .95) * (.4 + .6 * R()); k.nb(X, t, .0005 + .002 * R(), a, -.6 + 1.2 * u);
  }
  k.to(k.c(k.buf(X), k.f('highpass', 500, .7), k.f('peaking', 2500, .6, 4)), 1, 'room', .15);
  k.to(k.tone('sine', [[tr, 320], [tr + .15, 160, 'x']], k.ad(tr, .003, .25, .2)), 1, 'room', .1);
} };

S['spider-sense'] = { d: 1.1, cat: 'fx', b(k) {
  [[2793.8, .25, 15], [2959.96, .2, 17], [3729.3, .15, 19], [4186, .1, 21]].forEach(([f, a, tr], j) => {
    const o = k.o('sine', f, 0, 1.1); k.lfo(o.frequency, 6.5 + j * .4, f * .012);
    const trem = k.g(.5); k.lfo(trem.gain, tr, .5); const env = k.g(0); k.e(env.gain, [[0, 0], [.18, a], [.7, a * .8], [1.05, 1e-4, 'x']]);
    k.to(k.c(o, trem, env, k.p(j % 2 ? .5 : -.5)), 1, 'plate', .35);
  });
  const tg = k.g(.5); k.lfo(tg.gain, 23, .5);
  k.to(k.c(k.nz('w', 'bandpass', 7000, 2, [[0, 0], [.12, .12], [.5, .06], [1.05, 1e-4, 'x']]), tg), 1, 'plate', .3);
  [220, 233.08].forEach((f) => k.to(k.tone('sine', f, [[0, 0], [.25, .06], [1.05, 1e-4, 'x']]), 1, 'plate', .2));
} };

/* ---------- Shield ---------- */
S['shield-throw'] = { d: .85, cat: 'fx', b(k) {
  const spin = k.g(.55), l = k.lfo(spin.gain, 16, .45); k.e(l.frequency, [[0, 16], [.85, 11]]);
  const env = k.g(0); k.e(env.gain, [[0, 0], [.3, .8], [.42, .7], [.85, 1e-4, 'x']]);
  const w = k.nz('p', 'bandpass', [[0, 500], [.35, 1300, 'x'], [.85, 450, 'x']], 1.8, [[0, 1], [.85, 1]]);
  const hum = k.g(0); k.e(hum.gain, [[0, 0], [.3, .06], [.85, 1e-4, 'x']]);
  [[1220, 1180, 1100], [1228, 1187, 1106]].forEach((fs) => k.c(k.tone('sine', [[0, fs[0]], [.38, fs[1]], [.85, fs[2]]], [[0, 1], [.85, 1]]), hum));
  hum.connect(spin); w.connect(spin);
  k.to(k.pan(k.c(spin, env), [[0, -.8], [.85, .8]]), 1, 'room', .2);
} };

S['shield-clang'] = { d: 1.7, cat: 'impact', lim: 4, fo: .35, b(k) {
  const X = k.A2(1.7), t = .002;
  shieldModes(k, X, t, .5, 1);
  const S2 = k.A2(.1); k.nb(S2, 0, .012, 1, 0, .0015); k.jf(S2, 'hp', 1500, .7);   // the strike
  for (let i = 0; i < S2[0].length; i++) { X[0][i + Math.round(t * k.sr)] += S2[0][i]; X[1][i + Math.round(t * k.sr)] += S2[1][i]; }
  k.ring(X, t, 90, .5, .05); k.ring(X, t, 55, .35, .09);               // weight behind the hit
  k.to(k.c(k.buf(X), k.g(.22), k.ws(1.4), k.f('peaking', 2500, 1, 3)), .9, 'room', .3);   // padded: the modal sum peaks well above 1
  k.to(k.buf(X), 0, 'hall', .12);
} };

S['shield-catch'] = { d: 1.0, cat: 'impact', fo: .25, b(k) {
  const X = k.A2(1), t = .003;
  k.ring(X, t, 95, .8, .05); k.ring(X, t, 61, .5, .08);
  const B = k.A2(.05); k.nb(B, 0, .03, .6, 0, .008); k.jf(B, 'lp', 900, .7);
  for (let i = 0; i < B[0].length; i++) { X[0][i + 150] += B[0][i]; X[1][i + 150] += B[1][i]; }
  shieldModes(k, X, t, .14, .45);
  k.to(k.c(k.buf(X), k.g(.5), k.ws(1.2)), 1, 'room', .25);
} };

/* ---------- Repulsor ---------- */
// The charge is also looped by the unibeam (whole buffer, rate 1.85) and its rate is raised live while charging:
// a ~1 s rising whine over a hum made of whole cycles of the buffer length, then a charged plateau so a long hold
// never runs out; the ramps at the two ends meet softly, so the loop pulses instead of clicking.
S['repulsor-charge'] = { d: 3.0, cat: 'fx', fi: .02, fo: .12, b(k) {
  const D = 3.0, hq = (f) => Math.round(f * D) / D;
  const hum = k.g(0); k.e(hum.gain, [[0, .2], [.6, .3]]);
  [[100, .3], [200, .15], [hq(300.5), .06]].forEach(([f, a]) => k.c(k.o('sine', hq(f)), k.g(a), hum));
  k.c(k.o('sawtooth', 60), k.f('lowpass', 500, 1), k.g(.1), hum);
  k.to(hum, 1, 'plate', .15);
  const wh = k.g(0); k.e(wh.gain, [[0, 0], [.15, .18], [1.0, .3], [D, .3]]);
  [[1, 'sine', .7], [1.5, 'triangle', .25], [1.503, 'sine', .15]].forEach(([m, ty, a]) => {
    const o = k.o(ty, 320 * m, 0, D); k.e(o.frequency, [[0, 320 * m], [1.0, 1900 * m, 'x'], [D, 1960 * m]]);
    const v = k.lfo(o.detune, 7, 6); k.e(v.amp.gain, [[0, 2], [1, 14]]); k.c(o, k.g(a), wh);
  });
  k.to(wh, 1, 'plate', .2);
  k.to(k.nz('w', 'bandpass', [[0, 2000], [1, 6000, 'x']], 2, [[0, 0], [1, .05], [D, .05]]), 1);
  const X = k.A2(D), R = k.R; for (let t = .1; t < D - .05; t += .004 + .06 * R() * (1.2 - Math.min(1, t))) k.spark(X, t, .05 + .15 * R() * Math.min(1, t), R() * 1.4 - .7);
  k.to(k.c(k.buf(X), k.f('highpass', 2000, .7)), .7, 'plate', .2);
} };

S['repulsor-blast'] = { d: 1.6, cat: 'impact', b(k) {
  const zl = k.f('bandpass', 3000, 2); k.e(zl.frequency, [[0, 3000], [.09, 400, 'x']]);
  k.to(k.c(k.st('sawtooth', 2400, [-10, 0, 10], k.ad(0, .002, .55, .18), [[0, 1], [.09, .075, 'x']]), zl), 1, 'room', .2);
  k.to(k.nz('w', 'highpass', 1500, .7, [[0, 0], [.001, 1], [.05, 1e-4, 'x']]), 1, 'big', .2);
  k.to(k.nz('b', 'lowpass', [[0, 2500], [.3, 150, 'x']], .7, [[0, 0], [.004, 1], [.5, 1e-4, 'x']]), 1, 'big', .25);
  k.to(k.c(k.tone('sine', [[0, 160], [.45, 38, 'x']], [[0, 0], [.008, 1], [.25, .6], [1.1, 1e-4, 'x']]), k.ws(2)), .9);
  const pl = k.tone('sine', [[0, 420], [.4, 180, 'x']], [[0, 0], [.005, .25], [.42, 1e-4, 'x']]); k.fm(pl.o, 610, [[0, 1800], [.35, 50, 'x']], 0, .45);
  k.to(pl, 1, 'room', .2);
  const X = k.A2(1.6), R = k.R;                                         // crackle tail: sparks thinning out
  for (let t = .05; t < 1.5; t += 1 / (5 + 200 * Math.exp(-t / .25)) * (.3 + 1.4 * R())) k.spark(X, t, (.15 + .5 * R() * R()) * Math.exp(-t / .6), R() * 1.6 - .8);
  k.to(k.buf(X), .7, 'hall', .3);
} };

/* ---------- Tesseract and Thor ---------- */
S['portal-open'] = { d: 2.2, cat: 'fx', b(k) {
  [.7, 1, 1.45].forEach((m, j) => {                                     // swirling tearing whoosh: three bands that orbit
    const g = k.nz('p', 'bandpass', [[0, 200 * m], [.9, 1600 * m, 'x'], [1.4, 900 * m, 'x']], 3, [[0, 0], [.6, .4], [.9, .5], [1.6, 1e-4, 'x']]);
    const sw = k.lfo(g.f.frequency, 3, 300 * m); k.e(sw.frequency, [[0, 3 + j], [1, 9 + j]]);
    const p = k.p(0); k.lfo(p.pan, 1.3 + j * .4, .8); g.connect(p); k.to(p, 1, 'hall', .3);
  });
  const X = k.A2(2.2), R = k.R; for (let t = .3; t < 1.0; t += .001 + .004 * R()) k.nb(X, t, .0005 + .0025 * R(), (.3 + .7 * R()) * Math.sin(Math.PI * (t - .3) / .7), R() - .5);
  k.to(k.c(k.buf(X), k.f('bandpass', 1200, .8)), .8, 'hall', .3);
  const [ci, co] = k.comb(110, .93); k.c(k.nz('w', 'lowpass', 3000, .7, [[.7, 0], [1.0, .05], [1.8, .04], [2.2, 1e-4, 'x']]), ci);
  k.to(k.c(co, k.f('lowpass', 2500, .7)), .6, 'hall', .3);
  [[110, .15], [165, .1], [220.5, .08], [330, .05]].forEach(([f, a]) => k.to(k.tone('sine', f, [[.8, 0], [1.1, a], [2.15, 1e-4, 'x']]), 1, 'hall', .3));
  k.to(k.tone('sine', 55, [[.6, 0], [1.0, .4], [2.15, 1e-4, 'x']]), 1);
} };

S['cube-hum'] = { loop: 4, cat: 'loop', pre: 2.5, b(k) {
  const bus = k.g(.65); k.lfo(bus.gain, 1, .3); k.lfo(bus.gain, 2, .06);  // the pulse: once a second
  [[43.75, .5], [87.5, .35], [87.75, .25], [131.25, .18], [175.25, .1], [262.5, .06], [350, .04]].forEach(([f, a]) => k.c(k.o('sine', f), k.g(a), bus));
  const lp = k.f('lowpass', 500, 2); k.lfo(lp.frequency, .25, 200); k.c(k.o('sawtooth', 87.5), lp, k.g(.12), bus);
  k.to(k.c(bus, k.ws(1.4)), 1, 'hall', .3);
  const sp = k.g(.012); k.lfo(sp.gain, .5, .01); [1750.25, 1751].forEach((f) => k.c(k.o('sine', f), sp));
  k.to(sp, 1, 'hall', .5);
  const ag = k.g(.035); k.lfo(ag.gain, .25, .02); k.to(k.c(k.n('p'), k.f('bandpass', 1200, 1), ag), 1, 'hall', .4);
} };

function thunderRoll(k, t0, crack, amp) {
  const T = k.T, R = k.R, rolls = [];
  for (let j = 0; j < 9; j++) rolls.push([t0 + .1 + Math.pow(R(), 1.4) * 3, (.35 + .65 * R()) * Math.exp(-j * .12), .15 + .5 * R()]);
  const flut = k.rnd(14, .55, 1);
  const env = (t) => { if (t < t0) return 0; let v = .5 * Math.exp(-(t - t0) / 1.1) * Math.min(1, (t - t0) / (crack ? .03 : .35)); for (const [c, a, w] of rolls) { const x = (t - c) / w; v += a * Math.exp(-x * x * 2); } return v * amp * (t < t0 + 1.4 ? flut(t) : 1) * Math.min(1, (T - t) / .4); };
  const g = k.g(0); k.c(k.cv(k.curve(env)), g.gain);
  k.to(k.c(k.n('b', t0), k.f('lowpass', 220, .7), k.f('lowpass', 400, .7), g), .9, 'sky', .5);
  const g2 = k.g(0), env2 = k.rnd(9, 0, 1, 2); k.c(k.cv(k.curve((t) => env(t) * env2(t) * (t < t0 + 1.4 ? 1 : Math.exp(-(t - t0 - 1.4) / .4)))), g2.gain);
  k.to(k.c(k.n('p', t0), k.f('bandpass', 600, .8), g2), .4, 'sky', .4);
  k.to(k.nz('b', 'lowpass', 70, .7, [[t0 + .05, 0], [t0 + .25, .8 * amp], [T - .1, 1e-4, 'x']]), 1);
}
S.thunder = { d: 4, cat: 'impact', lim: 6, fo: .5, b(k) {
  // the crack: a primary shock N-wave and hundreds of micro-cracks (dense first), broadband, spread across the sky
  const X = k.A2(.6), R = k.R;
  k.nw(X, .005, .0006, 1.2, 0); k.nb(X, .005, .12, .5, 0, .025);
  for (let j = 0; j < 260; j++) { const t = .005 + .32 * Math.pow(R(), 2.2); k.nw(X, t, .0001 + .0011 * R(), (.25 + .75 * R()) * Math.exp(-t / .12), R() * 1.6 - .8); }
  k.jf(X, 'hp', 120, .7);
  k.to(k.c(k.buf(X), k.g(.6), k.ws(1.3)), .85, 'big', .35);
  thunderRoll(k, .03, true, 1);                                          // then the long rolling rumble
} };
S['thunder-far'] = { d: 4, cat: 'fx', lu: -15, fo: .6, b(k) {
  const X = k.A2(.8), R = k.R;
  for (let j = 0; j < 80; j++) { const t = .02 + .45 * Math.pow(R(), 1.6); k.nw(X, t, .0008 + .002 * R(), (.2 + .6 * R()) * Math.exp(-t / .3), R() - .5); }
  k.jf(X, 'lp', 900, .7);
  k.to(k.buf(X), .4, 'sky', .6);
  thunderRoll(k, .05, false, .8);
} };

S.crackle = { loop: 2, cat: 'loop', lu: -17, pre: 1.2, b(k) {
  const R = k.R, X = k.A2(2);
  for (let b = 0; b < 14; b++) {                                         // arcs come in bursts of sparks
    const t0 = R() * 2, n = 5 + Math.floor(R() * 26), len = .01 + .07 * R(), a0 = .3 + .7 * R();
    for (let j = 0; j < n; j++) k.spark(X, t0 + R() * len, a0 * (.2 + .8 * R()), R() * 1.6 - .8);
  }
  k.to(k.buf(X), 1, 'room', .15);
  const fl = k.rnd(40, 0, 1, .6), buzz = k.g(0); k.c(k.cv(k.curve((t) => .1 + .9 * fl(t))), buzz.gain);
  k.to(k.c(k.o('sawtooth', 120), k.ws(4), k.f('bandpass', 1800, .7), k.g(.35), buzz), 1, 'room', .15);
  const sz = k.rnd(220, 0, 1, 2), siz = k.g(0); k.c(k.cv(k.curve((t) => .15 * sz(t))), siz.gain);
  k.to(k.c(k.n('w'), k.f('highpass', 5000, .7), siz), 1);
  k.to(k.c(k.o('sine', 60), k.g(.08)), 1);
} };

S['hammer-spin'] = { loop: 2, cat: 'loop', lu: -16, pre: 1.2, b(k) {
  const fr = 4.5, sh = (t) => Math.pow(.5 - .5 * Math.cos(TAU * fr * t), 2.5);
  const env = k.curve(sh), fq = k.curve((t) => 600 + 900 * sh(t + .03)), pn = k.curve((t) => .5 * Math.sin(TAU * fr * t));
  const bp = k.f('bandpass', 0, 1.6), g = k.g(0), p = k.p(0);
  k.c(k.cv(fq), bp.frequency); k.c(k.cv(env), g.gain); k.c(k.cv(pn), p.pan);
  k.to(k.c(k.n('p'), bp, g, p), 1, 'room', .2);
  const g2 = k.g(0); k.c(k.cv(k.curve((t) => .3 * sh(t - .015))), g2.gain);
  k.to(k.c(k.n('w'), k.f('bandpass', 2400, 2), g2, p), 1);
  const g3 = k.g(0); k.c(k.cv(k.curve((t) => .25 * (.3 + .7 * sh(t)))), g3.gain);
  k.to(k.c(k.o('sine', 90), g3), 1);
} };

/* ---------- Doom ---------- */
S['doom-surge'] = { d: 2.6, cat: 'fx', lim: 4, b(k) {
  const tb = 1.98, ch = k.g(0); k.e(ch.gain, [[0, 1e-3], [tb - .03, 1, 'x'], [tb + .07, .6], [2.6, 1e-4, 'x']]);
  const voices = k.g(1);
  [73.42, 110, 146.83, 174.61, 220].forEach((f) => {                     // a dark minor choir of detuned saws, rising a minor third
    const s = k.st('sawtooth', f, [-12, 0, 11], [[0, 1], [2.6, 1]]);
    s.os.forEach((o) => { k.e(o.detune, [[0, o.detune.value], [tb, o.detune.value + 300]]); k.lfo(o.detune, 4.6 + k.R() * 1.2, 12); });
    s.connect(voices);
  });
  [[[350, 700], 6, .8], [[700, 1150], 8, .5], [[2500, 2700], 10, .25]].forEach(([[a, b], Q, gn]) => {  // formants: "oo" opening to "ah"
    const f = k.f('bandpass', a, Q); k.e(f.frequency, [[0, a], [tb, b, 'x']]); k.c(voices, f, k.g(gn * 2), ch);
  });
  k.c(voices, k.f('lowpass', 300, .7), k.g(.4), ch);
  k.to(ch, 1, 'big', .35);
  k.to(k.nz('w', 'bandpass', [[0, 300], [tb, 5000, 'x']], 2, [[0, 1e-4], [tb - .02, .4, 'x'], [tb + .02, 0]]), 1, 'big', .2);
  k.to(k.c(k.tone('sine', 36.71, [[0, 0], [1, .4], [tb, .6], [2.6, 1e-4, 'x']]), k.ws(2)), 1);
  k.to(k.c(k.tone('sine', [[tb, 110], [tb + .4, 35, 'x']], k.ad(tb, .006, 1, .55)), k.ws(1.8)), 1, 'dark', .2);   // the burst
  k.to(k.nz('b', 'lowpass', [[tb, 3000], [tb + .6, 200, 'x']], .7, k.ad(tb, .003, .9, .55)), 1, 'big', .35);
  const X = k.A2(2.6); [2093, 2489, 3136, 3729].forEach((f, j) => k.ring(X, tb + .01 * j, f, .08, .25, j % 2 ? .5 : -.5)); k.to(k.buf(X), 1, 'big', .4);
} };

/* ---------- Claws ---------- */
S.snikt = { d: .45, cat: 'fx', fo: .08, b(k) {
  const X = k.A2(.45), R = k.R;
  for (let t = .004; t < .09; t += 1 / 2500 * (.5 + R())) { const a = Math.sin(Math.PI * (t - .004) / .086) * (.4 + .6 * R()), i = Math.round(t * k.sr); X[0][i] += a; X[1][i] += a; }
  const scrape = k.buf(X), sum = k.g(.6);
  [[3100, 4200], [5300, 6800], [7600, 9100]].forEach(([a, b]) => { const f = k.f('bandpass', a, 18); k.e(f.frequency, [[0, a], [.09, b, 'x']]); k.c(scrape, f, sum); });
  k.to(sum, 1, 'plate', .2);
  k.to(k.nz('w', 'bandpass', 6000, 1, [[.004, 0], [.06, .15], [.095, 1e-4, 'x']]), 1);
  const Y = k.A2(.45), tl = .095;
  k.nb(Y, tl, .0006, .6, 0, .0002); [[4100, .8, .003], [6900, .5, .002], [2600, .4, .004]].forEach(([f, a, tau]) => k.ring(Y, tl, f, a, tau));
  [[1, -.4], [1.037, 0], [.968, .4]].forEach(([m, p]) => [[1, .35, .18], [2.756, .2, .09], [5.404, .1, .05]].forEach(([r, a, tau]) => k.ring(Y, tl, 1870 * m * r, a * .6, tau, p)));
  k.to(k.buf(Y), 1, 'plate', .2);
} };

S.slash = { d: .5, cat: 'fx', fo: .08, b(k) {
  const pp = [[0, -.7], [.35, .7]];
  k.to(k.pan(k.nz('p', 'bandpass', [[0, 600], [.12, 2200, 'x'], [.35, 700, 'x']], 1.5, [[0, 0], [.1, .8], [.14, .6], [.42, 1e-4, 'x']]), pp), 1, 'room', .2);
  k.to(k.pan(k.nz('w', 'bandpass', [[0, 4200], [.14, 6200, 'x'], [.35, 4800]], 9, [[0, 0], [.11, .35], [.33, 1e-4, 'x']]), pp), 1, 'room', .2);
  const X = k.A2(.5); k.ring(X, .1, 3460, .1, .12, .2); k.ring(X, .1, 5310, .06, .08, .4); k.to(k.buf(X), 1, 'room', .2);
} };

S['katana-swish'] = { d: .38, cat: 'fx', fo: .06, b(k) {
  const pp = [[0, .6], [.3, -.6]];
  k.to(k.pan(k.nz('w', 'bandpass', [[0, 1800], [.1, 3200, 'x'], [.3, 1400, 'x']], 25, [[0, 0], [.08, .5], [.11, .45], [.31, 1e-4, 'x']]), pp), 1, 'tiny', .2);
  k.to(k.pan(k.nz('p', 'bandpass', [[0, 1500], [.1, 4000, 'x'], [.3, 1200, 'x']], 2, [[0, 0], [.09, .35], [.3, 1e-4, 'x']]), pp), 1, 'tiny', .2);
} };

/* ---------- X-Men ---------- */
S['cerebro-swell'] = { d: 3.2, cat: 'fx', b(k) {
  const tb = 1.8, lp = k.f('lowpass', 250, .7); k.e(lp.frequency, [[0, 250], [tb, 3200, 'x'], [3.2, 600, 'x']]);
  const pad = k.g(0); k.e(pad.gain, [[0, 1e-3], [tb, .7, 'x'], [tb + .2, .6], [3.1, 1e-4, 'x']]);
  [65.41, 98, 130.81, 196, 246.94, 293.66, 329.63].forEach((f, j) => k.c(k.st('sawtooth', f, [-8, 8], [[0, 1], [3.2, 1]]), k.p(j % 2 ? .4 : -.4), lp));
  k.to(k.c(lp, pad), 1, 'big', .45);
  k.to(k.nz('w', 'bandpass', [[0, 2000], [tb, 7000, 'x']], .7, [[0, 1e-4], [tb, .25, 'x'], [3.1, 1e-4, 'x']]), 1, 'big', .4);
  k.to(k.c(k.tone('sine', [[tb, 70], [tb + .6, 32, 'x']], [[tb, 0], [tb + .02, 1], [tb + 1.3, 1e-4, 'x']]), k.ws(1.8)), 1, 'dark', .2);
  k.to(k.nz('b', 'lowpass', 300, .7, k.ad(tb, .01, .6, .8)), 1, 'big', .3);
  [1046.5, 1568, 2093].forEach((f, j) => { const g = k.tone('sine', f, [[0, 1e-4], [tb, .06, 'x'], [3.1, 1e-4, 'x']]); k.lfo(g.o.frequency, 5 + j * .3, f * .006); k.to(k.pan(g, j - 1), 1, 'big', .5); });
} };

S['sentinel-scan'] = { d: 1.7, cat: 'fx', b(k) {
  const sv = k.tone('sawtooth', [[0, 70], [.15, 140, 'x'], [1.4, 150], [1.55, 60, 'x']], [[0, 0], [.08, .25], [1.45, .25], [1.62, 1e-4, 'x']]);
  const gear = k.g(.7); k.lfo(gear.gain, 45, .3);
  k.to(k.c(sv, k.f('bandpass', 900, 3), gear), 1, 'room', .15);
  k.to(k.tone('sine', [[0, 560], [.15, 1120, 'x'], [1.4, 1200], [1.55, 480, 'x']], [[0, 0], [.1, .05], [1.45, .05], [1.6, 1e-4, 'x']]), 1, 'room', .15);
  const X = k.A2(1.7); [.004, 1.55].forEach((t) => { k.ring(X, t, 180, .5, .03); k.ring(X, t, 1300, .2, .006); k.nb(X, t, .003, .3, 0, .0008); });
  k.to(k.buf(X), 1, 'room', .2);
  const sc = k.tone('sine', [[.15, 700], [.8, 2400, 'x'], [1.45, 700, 'x']], [[.15, 0], [.25, .15], [1.4, .15], [1.5, 0]]);
  const tr = k.g(.7); k.lfo(tr.gain, 12, .3);
  k.to(k.pan(k.c(sc, tr), [[.15, -.8], [1.45, .8]]), 1, 'room', .2);
} };

S['lock-on'] = { d: .45, cat: 'ui', fo: .05, b(k) {
  const lp = k.f('lowpass', 4000, .7);
  [[.01, .08, 1318.51, .35], [.12, .29, 1760, .4]].forEach(([t0, t1, f, a]) => {
    const env = [[t0, 0], [t0 + .003, a], [t1 - .02, a * .9], [t1, 0]];
    k.c(k.tone('square', f, env), k.g(.5), lp); k.c(k.tone('sine', f, env), lp);
  });
  k.to(k.wide(lp, 7, .3), 1, 'room', .15);
} };

/* ---------- Loki ---------- */
S['tempad-beep'] = { d: .45, cat: 'ui', fo: .05, b(k) {
  const lp = k.f('lowpass', 3000, 2);
  k.c(k.tone('square', [[.005, 620], [.065, 1480, 'x']], [[.005, 0], [.01, .4], [.06, .35], [.075, 0]]), lp);
  k.c(k.tone('square', 1100, [[.1, 0], [.104, .3], [.16, .25], [.17, 0]]), lp);
  const b3 = k.tone('square', 1650, [[.2, 0], [.204, .25], [.3, .2], [.32, 0]]); k.lfo(b3.o.frequency, 9, 12, 'sine', .2); b3.connect(lp);
  k.to(k.c(lp, k.ws(1.5)), 1, 'tiny', .2);
} };

S['door-open'] = { d: 2.3, cat: 'fx', b(k) {
  k.to(k.pan(k.nz('p', 'bandpass', [[0, 220], [.7, 1600, 'x'], [1.4, 500, 'x']], 1.2, [[0, 0], [.55, .6], [.8, .45], [1.8, 1e-4, 'x']]), [[0, -.4], [1.2, .4]]), 1, 'hall', .3);
  const lp = k.f('lowpass', 200, 4); k.e(lp.frequency, [[.3, 200], [.9, 1400, 'x'], [2.3, 500, 'x']]);
  const hum = k.g(0); k.e(hum.gain, [[.3, 0], [.8, .35], [1.6, .3], [2.25, 1e-4, 'x']]);
  [98, 147, 196.5].forEach((f) => { const s = k.st('sawtooth', f, [-5, 5], [[.3, 1], [2.3, 1]]); s.os.forEach((o) => k.lfo(o.detune, .7, 4)); s.connect(lp); });
  k.to(k.c(lp, hum), 1, 'hall', .3);
  k.to(k.tone('sine', 49, [[.4, 0], [.9, .4], [2.2, 1e-4, 'x']]), 1);
  k.to(k.nz('w', 'bandpass', 1960, 30, [[.3, 0], [.8, .9], [1.6, .8], [2.25, 1e-4, 'x']]), 1, 'hall', .3);
} };

S['branch-grow'] = { d: 2.4, cat: 'fx', b(k) {
  const notes = [587.33, 659.26, 739.99, 880, 987.77, 1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32, 2637.02];
  notes.forEach((f, i) => {                                             // rising FM-bell glints, accelerating as it grows
    const t = .05 + 1.6 * Math.pow(i / notes.length, .75) + k.R() * .02, g = k.tone('sine', f, k.ad(t, .003, .3 - i * .012, .7));
    k.fm(g.o, f * 3.5, [[t, f * 2], [t + .3, f * .1, 'x']], t, t + .8);
    k.to(k.pan(g, i % 2 ? .45 : -.45), 1, 'hall', .4);
  });
  const cr = k.g(.85); k.lfo(cr.gain, 7, .15);
  k.to(k.c(k.nz('p', 'bandpass', [[0, 300], [2, 1800, 'x']], 3, [[0, 0], [.6, .12], [2.0, .1], [2.4, 1e-4, 'x']]), cr), 1, 'hall', .3);
  const X = k.A2(2.4), R = k.R; for (let t = .2; t < 1.8; t += .02 + .12 * R() * (1.8 - t) / 1.6) k.ring(X, t, 700 + 900 * R(), .12 + .2 * R(), .003 + .005 * R(), R() - .5);
  k.to(k.buf(X), .8, 'hall', .2);
  [146.83, 220, 293.66].forEach((f) => k.to(k.tone('sine', f, [[0, 0], [1.4, .1], [2.35, 1e-4, 'x']]), 1, 'hall', .3));
} };

/* ---------- Watcher and No Way Home ---------- */
S['watcher-drone'] = { loop: 4, cat: 'loop', lu: -20, pre: 2.5, b(k) {
  const bus = k.g(.85); k.lfo(bus.gain, .25, .15);
  [[32.5, .5], [65, .4], [65.25, .3], [97.5, .2], [130, .12], [130.5, .08], [195, .05], [260.25, .03]].forEach(([f, a]) => k.c(k.o('sine', f), k.g(a), bus));
  k.to(k.c(bus, k.ws(1.3), k.f('lowpass', 900, .7)), 1, 'hall', .4);
  k.to(k.c(k.n('b'), k.f('bandpass', 180, .8), k.g(.25)), 1, 'hall', .3);
  const af = k.f('bandpass', 900, 2); k.lfo(af.frequency, .25, 300); k.to(k.c(k.n('p'), af, k.g(.03)), 1, 'hall', .5);
  const ch = k.g(.04); [65, 97.5].forEach((f) => k.c(k.o('sawtooth', f), ch));
  [[400, 5], [800, 7]].forEach(([f, Q]) => k.to(k.c(ch, k.f('bandpass', f, Q)), 1, 'hall', .5));
} };

S['glass-crack'] = { d: 1.5, cat: 'fx', b(k) {
  const X = k.A2(1.5); glass(k, X, .004, 1, 70, 1.25);
  k.to(k.c(k.buf(X), k.f('highpass', 700, .7)), 1, 'room', .25);
} };

S['spell-break'] = { d: 2.4, cat: 'fx', b(k) {
  const tc = .7;
  [1661, 2217, 2960, 3520, 4435].forEach((f, j) => k.to(k.pan(k.tone('sine', f, [[0, 1e-4], [tc, .12, 'x'], [tc + .02, 0]]), j % 2 ? .5 : -.5), 1, 'plate', .3));
  k.to(k.nz('w', 'highpass', 3000, .7, [[0, 3e-4], [tc, .3, 'x'], [tc + .02, 0]]), 1);
  k.to(k.tone('sine', 80, [[0, 1e-4], [tc, .3, 'x'], [tc + .02, 0]]), 1);
  const X = k.A2(2.4), R = k.R; glass(k, X, tc, 1, 40, .9);
  for (let j = 0; j < 50; j++) { const t = tc + .02 + 1.5 * Math.pow(R(), 1.6); k.ring(X, t, 2500 + 6500 * R(), (.05 + .2 * R()) * Math.exp(-(t - tc) / .7), .05 + .2 * R(), R() * 1.6 - .8); }
  k.to(k.c(k.buf(X), k.f('highpass', 500, .7)), 1, 'hall', .5);
  k.to(k.c(k.tone('sine', [[tc, 90], [tc + .4, 40, 'x']], k.ad(tc, .004, .8, .6)), k.ws(1.6)), 1, 'hall', .2);
  k.to(k.nz('b', 'lowpass', 500, .7, k.ad(tc, .003, .5, .4)), 1, 'hall', .3);
  [880, 1318.51, 2217.46].forEach((f, j) => k.to(k.pan(k.tone('sine', f, k.ad(tc + .03, .02, .1, 1.5)), j - 1), 1, 'hall', .5));
} };

/* ---------- Darkhold ---------- */
S['page-flip'] = { d: .8, cat: 'fx', fo: .1, b(k) {
  const X = k.A2(.8), R = k.R;
  const dens = (t) => (t < .15 ? 300 : t < .4 ? 1500 : t < .5 ? 800 : 60);
  for (let t = .02; t < .56; t += 1 / dens(t) * (.3 + 1.4 * R())) { const a = R() * R() * (t < .15 ? .4 : 1), p = .6 - 1.2 * (t / .56); k.nb(X, t, .0002 + .0013 * R(), a, p); if (R() < .08) k.ring(X, t, 2000 + 2000 * R(), a * .6, .001, p); }
  k.to(k.c(k.buf(X), k.f('bandpass', 3500, .5), k.f('highpass', 900, .7)), 1, 'tiny', .2);
  k.to(k.nz('p', 'bandpass', [[.05, 500], [.3, 1400, 'x'], [.5, 600, 'x']], 1, [[.05, 0], [.3, .35], [.56, 1e-4, 'x']]), 1, 'tiny', .2);
  k.to(k.nz('w', 'lowpass', 2500, .7, k.ad(.5, .002, .5, .06)), 1, 'tiny', .25);
  k.to(k.tone('sine', [[.5, 120], [.55, 70]], k.ad(.5, .003, .25, .08)), 1);
} };

S['chaos-whisper'] = { loop: 4, cat: 'loop', lu: -21, pre: 2.5, b(k) {
  const R = k.R, V = [[300, 870, 2240], [530, 1840, 2480], [730, 1090, 2440], [270, 2290, 3010], [570, 840, 2410]];
  [[-.6, .85], [.1, 1], [.6, 1.12]].forEach(([pan, sc]) => {
    const segs = []; for (let t = R() * .3; t < 4;) { const d = .12 + .23 * R(); segs.push([t, d, V[Math.floor(R() * 5)], R() < .72 ? .3 + .7 * R() : 0]); t += d + (R() < .4 ? .1 + .35 * R() : .02); }
    const at = (t) => { let s = segs[segs.length - 1]; for (const g of segs) if (g[0] <= t) s = g; return s; };
    const amp = (t) => { let v = 0; for (const s of segs) for (const off of [0, 4]) { const u = (t + off - s[0]) / s[1]; if (u >= 0 && u <= 1) v = Math.max(v, s[3] * Math.min(1, u / .25) * Math.pow(1 - u, 1.5)); } return v; };  // breathy syllables (wrap the loop)
    const fq = (i) => (t) => { const s = at(t), n = segs[(segs.indexOf(s) + 1) % segs.length], u = Math.min(1, Math.max(0, (t - s[0]) / s[1])); return sc * (s[2][i] + (n[2][i] - s[2][i]) * u * u); };
    const g = k.g(0); k.c(k.cv(k.curve(amp)), g.gain);
    const src = k.n('w'), bus = k.g(1);
    [[0, 9, .9], [1, 12, .6], [2, 15, .3]].forEach(([i, Q, gn]) => { const f = k.f('bandpass', 0, Q); k.c(k.cv(k.curve(fq(i))), f.frequency); k.c(src, f, k.g(gn * 3), bus); });
    k.to(k.c(bus, g, k.p(pan)), 1, 'hall', .45);
  });
  const sib = k.g(0), sc = k.rnd(3, 0, 1, 5); k.c(k.cv(k.curve((t) => .25 * sc(t))), sib.gain);
  k.to(k.c(k.n('w'), k.f('highpass', 4500, .7), sib), 1, 'hall', .4);
  [[55, .05], [55.25, .05], [82.5, .03]].forEach(([f, a]) => k.to(k.c(k.o('sine', f), k.g(a)), 1, 'hall', .2));
} };

/* ---------- Thunderbolts* ---------- */
S.stamp = { d: .7, cat: 'impact', fo: .12, b(k) {
  const ti = .07;
  k.to(k.nz('p', 'bandpass', 700, 1, [[0, 0], [.05, .08], [.07, 0]]), 1);
  k.to(k.tone('sine', [[ti, 110], [ti + .08, 48, 'x']], k.ad(ti, .002, 1, .22)), 1, 'room', .15);
  k.to(k.nz('w', 'bandpass', 380, 4, k.ad(ti, .001, .9, .07)), 1, 'room', .25);
  k.to(k.nz('b', 'lowpass', 600, .7, k.ad(ti, .001, .7, .15)), 1, 'room', .2);
  k.to(k.nz('w', 'highpass', 2000, .7, k.ad(ti, .0005, .7, .035)), 1, 'room', .25);
  const X = k.A2(.7); k.ring(X, ti, 220, .15, .06, -.3); k.ring(X, ti, 410, .1, .04, .3); k.to(k.buf(X), 1, 'room', .2);
} };

/* ---------- Fantastic Four ---------- */
function boing(k, t0, f0, wob, amp, dur) {
  const fn = (t) => f0 * (1 + .35 * Math.exp(-t / (dur * .25)) * Math.sin(TAU * wob * t));
  const pts = Array.from({ length: 120 }, (_, i) => { const t = dur * i / 119; return [t0 + t, fn(t)]; });
  const g = k.tone('triangle', pts, k.ad(t0, .004, amp, dur)), lp = k.f('lowpass', f0 * 4, 3); k.e(lp.frequency, pts.map(([t, f]) => [t, f * 4]));
  const sub = k.tone('sine', pts.map(([t, f]) => [t, f / 2]), k.ad(t0, .004, amp * .5, dur * .8));
  const m = k.g(1); k.c(g, lp, m); sub.connect(m); return m;
}
S.stretch = { d: 1.0, cat: 'fx', b(k) {
  const sq = k.tone('sawtooth', [[0, 140], [.45, 380, 'x']], [[0, 0], [.06, .25], [.42, .35], [.46, 0]]); k.lfo(sq.o.frequency, 23, 6);
  const bp = k.f('bandpass', 420, 8); k.e(bp.frequency, [[0, 420], [.45, 1140, 'x']]);
  k.to(k.c(sq, bp), 1, 'room', .15);
  const X = k.A2(1), R = k.R; for (let t = .02; t < .45; t += 1 / (30 + 60 * t / .45) * (.6 + .8 * R())) k.ring(X, t, 900 + 500 * R(), .2, .002, R() * .4 - .2);
  k.to(k.buf(X), 1, 'room', .1);
  k.to(boing(k, .45, 200, 11, .6, .5), 1, 'room', .15);
} };
S.boing = { d: .8, cat: 'fx', b(k) { k.to(boing(k, .005, 260, 14, .7, .7), 1, 'room', .15); } };

S['flame-whoosh'] = { d: 1.5, cat: 'fx', b(k) {
  const tb = k.rnd(12, .5, 1), turb = k.g(0); k.c(k.cv(k.curve(tb)), turb.gain);
  k.to(k.c(k.nz('b', 'lowpass', [[0, 300], [.35, 1200, 'x'], [1.4, 250, 'x']], 1.2, [[0, 0], [.3, .9], [.6, .7], [1.45, 1e-4, 'x']]), turb), 1, 'room', .2);
  k.to(k.pan(k.nz('p', 'bandpass', [[0, 500], [.3, 2400, 'x'], [1.2, 700, 'x']], 1.4, [[0, 0], [.28, .5], [1.25, 1e-4, 'x']]), [[0, -.5], [1.2, .5]]), 1, 'room', .2);
  const X = k.A2(1.5), R = k.R, env = (t) => (t < .3 ? t / .3 : Math.exp(-(t - .3) / .4));
  for (let t = .1; t < 1.4; t += 1 / (10 + 140 * env(t)) * (.3 + 1.4 * R())) k.spark(X, t, (.1 + .6 * R() * R()) * env(t), R() * 1.4 - .7, 1000 + 3000 * R());
  k.to(k.c(k.buf(X), k.f('highpass', 800, .7)), .8, 'room', .2);
  k.to(k.tone('sine', 45, [[0, 0], [.25, .25], [1.25, 1e-4, 'x']]), 1);
} };

S['flame-roar'] = { loop: 2, cat: 'loop', lu: -17, pre: 1.2, b(k) {
  const t1 = k.rnd(10, .45, 1), g1 = k.g(0); k.c(k.cv(k.curve(t1)), g1.gain);
  k.to(k.c(k.n('b'), k.f('lowpass', 700, 1), g1), 1, 'room', .2);
  const t2 = k.rnd(16, .2, 1, 1.5), g2 = k.g(0); k.c(k.cv(k.curve((t) => .5 * t2(t))), g2.gain);
  k.to(k.c(k.n('p'), k.f('bandpass', 900, .8), g2), 1, 'room', .2);
  const X = k.A2(2), R = k.R; for (let j = 0; j < 60; j++) k.spark(X, R() * 2, .1 + .4 * R() * R(), R() * 1.4 - .7, 1000 + 3000 * R());
  k.to(k.c(k.buf(X), k.f('highpass', 800, .7)), .6, 'room', .2);
} };

S.forcefield = { d: 1.7, cat: 'fx', b(k) {
  k.to(k.tone('sine', [[0, 180], [.18, 760, 'x']], [[0, 0], [.02, .35], [.2, 1e-4, 'x']]), 1, 'plate', .3);
  const src = k.g(1);
  [110, 110.6, 165.3].forEach((f) => { const o = k.o('sawtooth', f, 0, 1.7); k.e(o.detune, [[0, -300], [.5, 0]]); k.c(o, k.g(.3), src); });
  const mix = k.g(.5), lfo = k.o('sine', .9, 0, 1.7), dep = k.g(800); lfo.connect(dep); src.connect(mix);
  let n = src; for (let i = 0; i < 4; i++) { const a = k.f('allpass', 1200, .7); dep.connect(a.frequency); n.connect(a); n = a; } n.connect(mix);
  const lp = k.f('lowpass', 400, .7); k.e(lp.frequency, [[0, 400], [.5, 3000, 'x'], [1.7, 1500]]);
  const env = k.g(0); k.e(env.gain, [[0, 0], [.25, .35], [1.2, .3], [1.65, 1e-4, 'x']]);
  k.to(k.wide(k.c(mix, lp, env), 14, .6), 1, 'plate', .3);
  [1760, 2217.46, 2637.02, 3520].forEach((f, j) => { const g = k.tone('sine', f, [[0, 0], [.3, .06], [1.6, 1e-4, 'x']]), tr = k.g(.6); k.lfo(tr.gain, 9 + j * 1.3, .4); k.to(k.pan(k.c(g, tr), j % 2 ? .5 : -.5), 1, 'plate', .4); });
} };

S['rock-crunch'] = { d: 1.7, cat: 'impact', b(k) {
  const X = k.A2(1.7), R = k.R;
  for (let j = 0; j < 220; j++) { const t = .004 + .15 * R() * R(); k.nb(X, t, .0002 + .0018 * R(), (.2 + .8 * R()) * (1 - (t - .004) / .2), R() - .5); }
  for (let j = 0; j < 30; j++) k.ring(X, .004 + .05 * R(), 300 + 1200 * R(), .15 + .25 * R(), .004 + .008 * R(), R() - .5);
  for (let j = 0; j < 90; j++) { const t = .12 + 1.4 * Math.pow(R(), 1.7), a = (.05 + .3 * R()) * Math.exp(-t / .6), p = R() * 1.6 - .8; k.ring(X, t, 400 + 2100 * R(), a, .003 + .012 * R(), p); k.nb(X, t, .001, a * .6, p); }
  k.to(k.buf(X), .9, 'hall', .25);
  k.to(k.c(k.tone('sine', [[.004, 90], [.15, 38, 'x']], k.ad(.004, .003, 1, .5)), k.ws(2)), 1);
  k.to(k.nz('b', 'lowpass', [[.004, 1800], [.4, 200, 'x']], .7, k.ad(.004, .002, .9, .45)), 1, 'hall', .25);
  k.to(k.nz('w', 'highpass', 3000, .7, [[.1, 0], [.3, .06], [1.6, 1e-4, 'x']]), 1);
} };

/* ---------- Generic ---------- */
S.whoosh = { d: .8, cat: 'fx', b(k) {
  const pp = [[0, -.6], [.75, .6]];
  k.to(k.pan(k.nz('p', 'bandpass', [[0, 300], [.33, 1800, 'x'], [.78, 380, 'x']], 1.3, [[0, 0], [.3, .8], [.38, .7], [.78, 1e-4, 'x']]), pp), 1, 'room', .15);
  k.to(k.pan(k.nz('w', 'bandpass', [[0, 1200], [.33, 4500, 'x'], [.78, 1500, 'x']], 1.8, [[0, 0], [.32, .25], [.72, 1e-4, 'x']]), pp), 1, 'room', .15);
} };

S.impact = { d: 2.2, cat: 'impact', b(k) {
  const t = .003;
  k.to(k.nz('w', 'highpass', 3000, .7, k.ad(t, .0005, .7, .03)), 1, 'big', .2);
  k.to(k.tone('sine', [[t, 180], [t + .08, 60, 'x']], k.ad(t, .002, .8, .25)), 1);
  k.to(k.nz('w', 'bandpass', 250, 1.2, k.ad(t, .002, .9, .12)), 1, 'big', .2);
  k.to(k.c(k.tone('sine', [[t, 58], [t + .8, 30, 'x']], [[t, 0], [t + .015, 1], [t + .3, .7], [2.1, 1e-4, 'x']]), k.ws(2.2)), .9, 'dark', .2);
  k.to(k.nz('b', 'lowpass', [[t, 2400], [1, 120, 'x']], .7, k.ad(t, .002, .9, 1.2)), 1, 'big', .3);
  const X = k.A2(2.2); [[82, .2], [131, .14], [197, .1], [263, .07]].forEach(([f, a], j) => k.ring(X, t, f, a, .35, j % 2 ? .3 : -.3));
  k.to(k.buf(X), 1, 'big', .3);
} };

S.shimmer = { d: 1.4, cat: 'fx', b(k) {
  [2093, 2637.02, 3135.96, 4186.01, 5274.04, 6271.93].forEach((f, i) => {
    const t = .01 + i * .035, g = k.tone('sine', f, k.ad(t, .002, .25 - i * .025, .6 + .4 * k.R())), tr = k.g(.7); k.lfo(tr.gain, 11 + i * 1.2, .3);
    k.to(k.pan(k.c(g, tr), i % 2 ? .45 : -.45), 1, 'plate', .45); k.to(tr, 0, 'hall', .2);
  });
  k.to(k.nz('w', 'highpass', [[0, 4000], [.4, 9000, 'x']], .7, [[0, 0], [.15, .08], [1.1, 1e-4, 'x']]), 1, 'plate', .4);
} };

/* ---------- extras requested by power authors ---------- */
S['net-thwump'] = { d: .7, cat: 'fx', b(k) {
  k.to(k.tone('sine', [[.003, 160], [.08, 60, 'x']], k.ad(.003, .002, .9, .2)), 1, 'room', .15);
  k.to(k.nz('w', 'bandpass', [[.003, 600], [.08, 2000, 'x'], [.3, 800, 'x']], 2, k.ad(.003, .003, .7, .25)), 1, 'room', .2);
  const fl = k.g(.6); k.lfo(fl.gain, 28, .4, 'sine', .08);
  k.to(k.c(k.nz('p', 'bandpass', 1200, 1.5, [[.08, 0], [.15, .25], [.62, 1e-4, 'x']]), fl), 1, 'room', .2);
} };

S.rumble = { d: 3.0, cat: 'fx', fo: .5, b(k) {
  const am = k.rnd(6, .4, 1), g = k.g(0); k.c(k.cv(k.curve((t) => am(t) * Math.min(1, t / .4) * Math.exp(-Math.max(0, t - .8) / 1.0))), g.gain);
  k.to(k.c(k.n('b'), k.f('lowpass', 150, .7), g), 1, 'dark', .4);
  k.to(k.c(k.tone('sine', 38, [[0, 0], [.4, .5], [2.9, 1e-4, 'x']]), k.ws(2)), 1);
  const X = k.A2(3), R = k.R; for (let j = 0; j < 40; j++) { const t = .2 + 2 * R(); k.ring(X, t, 200 + 600 * R(), (.05 + .15 * R()) * Math.exp(-t / 1.2), .01 + .02 * R(), R() - .5); }
  k.to(k.buf(X), 1, 'dark', .3);
} };

S.zap = { d: .5, cat: 'fx', fo: .08, b(k) {
  const bz = k.tone('sawtooth', [[0, 90], [.25, 70]], [[0, 0], [.004, .5], [.08, .35], [.3, 1e-4, 'x']]);
  const bp = k.f('bandpass', 3000, 1.5); k.e(bp.frequency, [[0, 3000], [.2, 800, 'x']]);
  k.to(k.c(bz, k.ws(6), bp), 1, 'room', .2);
  k.to(k.nz('w', 'highpass', 3000, .7, k.ad(0, .001, .6, .1)), 1);
  const X = k.A2(.5), R = k.R; for (let t = .002; t < .18; t += .001 + .004 * R()) k.spark(X, t, (.3 + .7 * R()) * (1 - t / .2), R() * 1.2 - .6);
  k.to(k.buf(X), 1, 'room', .2);
} };

S['unibeam-loop'] = { loop: 2, cat: 'loop', lu: -16, pre: 1.9, b(k) {
  const hum = k.g(1); k.lfo(hum.gain, 8, .15);
  [[100, .3], [200, .15], [300, .08]].forEach(([f, a]) => k.c(k.o('sine', f), k.g(a), hum));
  k.c(k.o('sawtooth', 60), k.f('lowpass', 500, 1), k.g(.1), hum);
  k.to(hum, 1, 'plate', .15);
  [[1500, .12], [2250, .06], [2251, .05]].forEach(([f, a]) => { const o = k.o('sine', f); k.lfo(o.frequency, 6.5, f * .004); k.to(k.c(o, k.g(a)), 1, 'plate', .2); });
  const fl = k.rnd(30, .3, 1), hs = k.g(0); k.c(k.cv(k.curve((t) => .08 * fl(t))), hs.gain);
  k.to(k.c(k.n('w'), k.f('bandpass', 3000, 1.5), hs), 1, 'plate', .2);
} };
