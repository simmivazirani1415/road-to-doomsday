// Road to Doomsday v5: artifact powers (the host).
//
// Open an artifact in the viewer and it comes alive: each artifact has a power (powers/<name>.js) that the visitor
// triggers with their hand (camera) or with the mouse / touch. This host loads the power(s) for the open artifact,
// feeds them one normalised input stream plus gesture events every frame, and lends them shared tools: layers to
// draw on, sound, video effects, screen shake, flashes, captions, the artifact's position, the page's stations.
// The module API is documented in powers/CONTRACT.md. Nothing here runs until a viewer with a power opens.

export const REG = { sm: ['spider'], av: ['tesseract', 'mjolnir'], doom: ['doom'], dw: ['claws'], xm: ['cerebro'], wi: ['watcher'] };
const VER = '1797481641';
const HAND_FRESH = 300;        // ms a hand frame stays "current"
const POINTER_IDLE = 4000;     // ms after the last pointer move that the pointer still counts as the input
const FLASH_MAX = 3;           // flashes per second, at most (photosensitive safety)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createPowers(app) {
  // app: { art, cap, reduced, mobile(), hero(), stage, unveil(v), handsOn(), notify(icon, text), stations(), color() }
  const root = document.createElement('div'); root.className = 'pow-layer'; root.setAttribute('aria-hidden', 'true');
  const under = document.createElement('div'); under.className = 'pow-layer pow-under'; under.setAttribute('aria-hidden', 'true');
  document.body.append(under, root);
  const flashEl = document.createElement('div'); flashEl.className = 'pow-flash'; root.append(flashEl);
  const sayEl = document.createElement('p'); sayEl.className = 'pow-say'; sayEl.setAttribute('aria-live', 'polite'); root.append(sayEl);
  const ui = buildUI(app.cap);

  let active = null, token = 0, shared = {}, layers = [], doms = [];
  const lingering = []; // powers that asked for a moment to finish after the viewer closed
  const NOINPUT = { src: null, x: 0, y: 0, tip: { x: 0, y: 0 }, down: false, pose: null, lm: null, palm: 0, vx: 0, vy: 0, ext: null, spread: 0, t: 0 };
  let hand = null, handT = -1e9, ptr = { x: innerWidth / 2, y: innerHeight / 2, down: false, t: -1e9, vx: 0, vy: 0, hist: [] };
  let inject = null, injectEvents = [];
  const input = { src: null, x: 0, y: 0, tip: { x: 0, y: 0 }, down: false, pose: null, lm: null, palm: 0, vx: 0, vy: 0, ext: null, spread: 0, t: 0 };
  let shake = { a: 0, t: 0, d: 1 }, flashes = [], heroHideV = 0, unveilV = 0, unveilT = 0, lastBack = -1e9;

  /* ---------- sound (Web Audio; files in media/sfx/<name>.mp3; silent if missing) ---------- */
  const SOUND_ON = true;
  let ac = null, master = null, muted = localStorage.getItem('rtd-sfx') === '0';
  const buffers = new Map();
  function audio() {
    if (ac) return ac;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = muted ? 0 : .9; master.connect(ac.destination); } catch { ac = null; }
    return ac;
  }
  /* names listed in SFX_FILES load from media/sfx/<name>.mp3; everything else is designed in code (powers/sfx-synth.js) */
  // recorded sounds (CC0, OpenGameArt "100 CC0 SFX" packs) or your own licensed files: name -> file in media/sfx/.
  // Anything not listed, or a file the browser can't decode, falls back to the synthesized version.
  const SFX_FILES = new Map([['thunder', 'thunder.ogg'], ['whoosh', 'whoosh.ogg'], ['slash', 'slash.ogg'], ['katana-swish', 'katana-swish.ogg'], ['snikt', 'snikt.ogg'], ['impact', 'impact.mp3'], ['doom-surge', 'doom-surge.mp3'], ['portal-open', 'portal-open.mp3'], ['cerebro-swell', 'cerebro-swell.mp3'], ['shimmer', 'shimmer.mp3'], ['cube-hum', 'cube-hum.mp3'], ['crackle', 'crackle.mp3'], ['watcher-drone', 'watcher-drone.mp3']]);
  // only real recordings play, except Spider-Man's designed web sounds; other names without a file stay silent
  const SYNTH_NAMES = new Set(['thwip', 'web-splat', 'web-tear', 'spider-sense']);
  let synthMod = null;
  const synthLib = () => (synthMod ||= import(`./powers/sfx-synth.js?v=${VER}`).catch(() => null));
  // recorded files: bring peaks to -1 dBFS so hot recordings never clip
  function norm(buf) { if (!buf) return buf; let pk = 0; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = d[i] < 0 ? -d[i] : d[i]; if (v > pk) pk = v; } }
    if (pk > .02) { const g = .89 / pk; // up or down: every recording lands at the same punchy peak
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; } } return buf; }
  function loadSfx(name) {
    if (buffers.has(name)) return buffers.get(name);
    const viaSynth = () => !SYNTH_NAMES.has(name) ? Promise.resolve(null) : synthLib().then((m) => (m && audio() ? m.synth(name, ac.sampleRate) : null)).catch(() => null);
    const p = SFX_FILES.has(name)
      ? fetch(`./media/sfx/${SFX_FILES.get(name)}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b && audio() ? ac.decodeAudioData(b) : null)).then(norm).catch(() => null).then((buf) => buf || viaSynth())
      : viaSynth();
    buffers.set(name, p); return p;
  }
  const NOSOUND = { stop() {}, vol() {}, rate() {} };
  function sfx(name, o = {}) {
    if (!SOUND_ON || !audio()) return NOSOUND;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const h = { src: null, g: null, dead: false, stop(ms = 120) { this.dead = true; if (!this.g) return; const t = ac.currentTime; this.g.gain.cancelScheduledValues(t); this.g.gain.setValueAtTime(this.g.gain.value, t); this.g.gain.linearRampToValueAtTime(0, t + ms / 1000); try { this.src.stop(t + ms / 1000 + .05); } catch {} },
      vol(v) { if (this.g) this.g.gain.setTargetAtTime(v, ac.currentTime, .05); }, rate(r) { if (this.src) this.src.playbackRate.setTargetAtTime(r, ac.currentTime, .05); } };
    loadSfx(name).then((buf) => {
      if (!buf || h.dead) return;
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = !!o.loop; src.playbackRate.value = o.rate || 1;
      const g = ac.createGain(); g.gain.value = o.vol ?? 1;
      let node = g; if (o.pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); g.connect(p); node = p; }
      src.connect(g); node.connect(master); src.start(0, o.offset || 0); h.src = src; h.g = g;
    });
    return h;
  }
  function setMuted(m) { muted = m; localStorage.setItem('rtd-sfx', m ? '0' : '1'); if (master) master.gain.setTargetAtTime(m ? 0 : .9, ac.currentTime, .05); ui.snd.setAttribute('aria-pressed', String(!m)); ui.snd.classList.toggle('off', m); }
  ui.snd.addEventListener('click', () => { audio(); setMuted(!muted); });
  setMuted(muted); ui.snd.hidden = !SOUND_ON;

  /* ---------- video effects (media/vfx/<name>.mp4, pure black backgrounds: blend with 'screen' or 'lighter') ---------- */
  const videos = new Map();
  const VFX_FILES = new Set([]); /* clips that actually ship; the rest resolve to null (powers are fully procedural without them) */
  function vfx(name) {
    if (videos.has(name)) return videos.get(name);
    const p = !VFX_FILES.has(name) ? Promise.resolve(null) : new Promise((res) => {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
      let done = false; const ok = () => { if (!done) { done = true; res(v); } }, bad = () => { if (!done) { done = true; res(null); } };
      v.addEventListener('canplaythrough', ok, { once: true }); v.addEventListener('loadeddata', () => setTimeout(ok, 400), { once: true }); v.addEventListener('error', bad, { once: true });
      setTimeout(bad, 15000); v.src = `./media/vfx/${name}.mp4`; v.load();
    });
    videos.set(name, p); return p;
  }

  /* ---------- layers ---------- */
  const DPR = () => Math.min(devicePixelRatio || 1, app.mobile() ? 1.75 : 1.5);
  function size(c) { const d = c._dpr || DPR(), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  function layer({ z = 'over', dpr = 0 } = {}) {
    const c = document.createElement('canvas'); c.className = 'pow-cv'; c._dpr = dpr || 0; size(c);
    (z === 'under' ? under : root).append(c); layers.push(c); return c;
  }
  function dom(z = 'over') { const d = document.createElement('div'); d.className = 'pow-dom'; (z === 'under' ? under : root).append(d); doms.push(d); return d; }
  addEventListener('resize', () => { layers.forEach(size); active?.list.forEach((p) => p.inst?.resize?.(innerWidth, innerHeight)); });

  /* ---------- screen feedback ---------- */
  const ROOT = document.documentElement;
  function doShake(px, ms = 450) { if (app.reduced) return; if (px >= shake.a * Math.max(0, 1 - (performance.now() - shake.t) / shake.d)) shake = { a: px, t: performance.now(), d: ms }; }
  function flash(color = '#fff', alpha = .6, ms = 260) {
    const now = performance.now(); flashes = flashes.filter((t) => now - t < 1000); if (flashes.length >= FLASH_MAX) return; flashes.push(now);
    const a = app.reduced ? alpha * .35 : alpha;
    flashEl.style.transition = 'none'; flashEl.style.background = color; flashEl.style.opacity = String(a); void flashEl.offsetWidth;
    flashEl.style.transition = `opacity ${ms}ms cubic-bezier(.2,.7,.3,1)`; flashEl.style.opacity = '0';
  }
  let sayT = 0;
  // effects are visual only: no captions or typography over the page
  const SAY_ON = false;
  function say(text, ms = 2400) { if (!SAY_ON) return; sayEl.textContent = text; sayEl.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => sayEl.classList.remove('on'), ms); }

  /* ---------- the host handed to each power ---------- */
  const host = {
    get id() { return active?.id || null; },
    get W() { return innerWidth; }, get H() { return innerHeight; }, get dpr() { return DPR(); },
    get mobile() { return app.mobile(); }, reduced: app.reduced, now: () => performance.now(),
    get color() { return app.color(); },
    layer, dom, sfx, vfx, flash, say, shake: doShake,
    preload(names = []) { names.forEach(loadSfx); },
    hero() { return app.hero(); },
    heroHide(v) { heroHideV = clamp(v, 0, 1); },
    heroPulse() { app.stage?.burst?.(); },
    unveil(v, ms = 600) { unveilV = clamp(v, 0, 1); unveilT = ms; app.unveil(unveilV, ms); },
    cinematic(on) { document.body.classList.toggle('pow-cine', !!on); }, // hide the viewer caption for a big moment
    stations() { return app.stations(); },
    textBlocks() { return app.textBlocks(); },
    hint(text) { ui.hint.textContent = text == null ? (ui.hintDefault || '') : text; }, // hint(null) restores the default line
    shared,
  };

  /* ---------- UI: name, hint, fallback buttons ---------- */
  function renderUI() {
    if (!active) { ui.box.hidden = true; return; }
    const mods = active.list.filter((p) => p.mod);
    if (!mods.length) { ui.box.hidden = true; return; }
    const handsOn = app.handsOn(), touch = matchMedia('(hover: none)').matches;
    ui.box.hidden = false;
    ui.name.textContent = mods.map((p) => p.mod.name).join(' · ');
    ui.hint.textContent = ui.hintDefault = mods.map((p) => (handsOn ? p.mod.hint?.hand : (touch && p.mod.hint?.touch) || p.mod.hint?.pointer) || '').filter(Boolean).join(' · ');
    ui.acts.replaceChildren(...mods.map((p) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn-steel pow-go'; b.textContent = p.mod.label || 'Use power';
      b.addEventListener('click', (e) => { e.stopPropagation(); audio(); p.inst?.trigger?.(); }); return b;
    }));
    if (handsOn) app.notify?.('✨', mods.map((p) => p.mod.hint?.hand).filter(Boolean)[0] || 'Try its power');
  }

  /* ---------- lifecycle ---------- */
  async function open(id) {
    close(true);
    const files = REG[id]; if (!files) return;
    const my = ++token; active = { id, list: files.map((f) => ({ file: f, mod: null, inst: null })) };
    document.body.classList.add('pow-on');
    await Promise.all(active.list.map(async (p) => {
      try { const m = await import(`./powers/${p.file}.js?v=${VER}`); if (my !== token) return; p.mod = m.default; if (SOUND_ON) (p.mod.sfx || []).forEach(loadSfx); (p.mod.vfx || []).forEach(vfx); p.inst = p.mod.create(host) || null; }
      catch (e) { console.warn('power failed to load', p.file, e); }
    }));
    if (my !== token) return;
    renderUI();
  }
  function close(immediate = false) {
    token++; if (!active) return; const was = active; active = null;
    document.body.classList.remove('pow-on'); ui.box.hidden = true; sayEl.classList.remove('on');
    let wait = 0; was.list.forEach((p) => { try { wait = Math.max(wait, +(p.inst?.release?.() || 0)); } catch {} });
    const kill = () => { was.list.forEach((p) => { try { p.inst?.destroy?.(); } catch (e) { console.warn(e); } }); };
    const myLayers = layers, myDoms = doms; layers = []; doms = [];
    const end = () => { kill(); myLayers.forEach((c) => c.remove()); myDoms.forEach((d) => d.remove()); };
    if (immediate || !wait) end(); else { const t0 = performance.now(), keep = was; lingering.push({ keep, until: t0 + Math.min(wait, 2500), end }); }
    heroHideV = 0; app.unveil(0, 500); unveilV = 0; document.body.classList.remove('pow-cine');
  }

  /* ---------- input ---------- */
  function onHand(h) { if (h) { hand = h; handT = performance.now(); } else { hand = null; } }
  function pointerOk(e) { return active && !e.target.closest?.('.art-cap,.hd,.hud,button,a'); }
  app.art.addEventListener('pointerdown', (e) => {
    if (!pointerOk(e)) return; audio(); document.documentElement.classList.add('pow-drag'); getSelection()?.removeAllRanges?.();
    Object.assign(ptr, { x: e.clientX, y: e.clientY, down: true, t: performance.now(), t0: performance.now(), x0: e.clientX, y0: e.clientY, held: false, hist: [[e.clientX, e.clientY, performance.now()]] });
  });
  addEventListener('pointermove', (e) => {
    if (!active) return; const now = performance.now();
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = now; ptr.hist.push([e.clientX, e.clientY, now]); while (ptr.hist.length > 8 || (ptr.hist.length > 2 && now - ptr.hist[0][2] > 120)) ptr.hist.shift();
  }, { passive: true });
  addEventListener('pointerup', (e) => {
    document.documentElement.classList.remove('pow-drag');
    if (!active || !ptr.down) return; const now = performance.now(); ptr.down = false;
    const dt = now - ptr.t0, dist = Math.hypot(e.clientX - ptr.x0, e.clientY - ptr.y0);
    const h0 = ptr.hist[0] || [e.clientX, e.clientY, now], hs = Math.max(16, now - h0[2]);
    const vx = (e.clientX - h0[0]) / hs * 1000, vy = (e.clientY - h0[1]) / hs * 1000;
    if (ptr.held) send({ type: 'holdend', x: e.clientX, y: e.clientY });
    if (Math.hypot(vx, vy) > 900 && dist > 40) send({ type: 'throw', x: e.clientX, y: e.clientY, vx, vy, src: 'pointer' });
    else if (dt < 320 && dist < 12) send({ type: 'tap', x: e.clientX, y: e.clientY, src: 'pointer' });
  });

  function send(ev) {
    if (!active) return false;
    if (ev.type === 'back') { const now = performance.now(); ev.repeat = now - lastBack < 1300; lastBack = now; }
    let used = false;
    for (const p of active.list) { try { if (p.inst?.event?.(ev)) used = true; } catch (e) { console.warn(e); } }
    // a held fist closes the viewer, unless a power is mid-move and asks to stay open (e.g. Thor holding a charge)
    if (ev.type === 'back' && ev.repeat) return active.list.some((p) => { try { return !!p.inst?.keepOpen?.(); } catch { return false; } });
    return used;
  }

  function buildInput(now) {
    const hs = inject || (hand && now - handT < HAND_FRESH ? hand : null);
    if (hs) {
      const h = { ...hs };
      if (!h.c) h.c = { x: h.x ?? innerWidth / 2, y: h.y ?? innerHeight / 2 };
      Object.assign(input, { src: 'hand', x: h.c.x, y: h.c.y, tip: h.tip || h.c, down: h.pose === 'pinch', pose: h.pose || 'open', lm: h.lm || null, palm: h.palm || 90, vx: h.v?.x || 0, vy: h.v?.y || 0, ext: h.ext || null, spread: h.spread || 0, t: now });
    } else if (now - ptr.t < POINTER_IDLE || ptr.down) {
      if (ptr.down && !ptr.held && now - ptr.t0 > 450 && Math.hypot(ptr.x - ptr.x0, ptr.y - ptr.y0) < 24) { ptr.held = true; send({ type: 'hold', x: ptr.x, y: ptr.y, src: 'pointer' }); }
      const h0 = ptr.hist[0], dt = h0 ? Math.max(16, now - h0[2]) : 16;
      const vx = h0 ? (ptr.x - h0[0]) / dt * 1000 : 0, vy = h0 ? (ptr.y - h0[1]) / dt * 1000 : 0;
      ptr.vx += (vx - ptr.vx) * .4; ptr.vy += (vy - ptr.vy) * .4;
      Object.assign(input, { src: 'pointer', x: ptr.x, y: ptr.y, tip: { x: ptr.x, y: ptr.y }, down: ptr.down, pose: null, lm: null, palm: 0, vx: ptr.vx, vy: ptr.vy, ext: null, spread: 0, t: now });
    } else Object.assign(input, { src: null, down: false, pose: null, lm: null, vx: 0, vy: 0, t: now });
    return input;
  }

  /* ---------- per frame (called by the app's frame loop) ---------- */
  function frame(dt) {
    const now = performance.now();
    // shake: decaying random offset applied to the page (not to the power layers)
    const sk = shake.a * Math.max(0, 1 - (now - shake.t) / shake.d);
    if (sk > .05) { ROOT.style.setProperty('--sx', ((Math.random() * 2 - 1) * sk).toFixed(1) + 'px'); ROOT.style.setProperty('--sy', ((Math.random() * 2 - 1) * sk).toFixed(1) + 'px'); }
    else if (shake.a) { shake.a = 0; ROOT.style.setProperty('--sx', '0px'); ROOT.style.setProperty('--sy', '0px'); }
    if (app.stage) app.stageEl.style.opacity = heroHideV ? String(1 - heroHideV) : '';
    for (let i = lingering.length - 1; i >= 0; i--) { const L = lingering[i]; if (now > L.until) { L.end(); lingering.splice(i, 1); } else L.keep.list.forEach((p) => { try { p.inst?.frame?.(dt, NOINPUT); } catch {} }); }
    if (!active) return;
    if (injectEvents.length) { const evs = injectEvents; injectEvents = []; evs.forEach(send); }
    const inp = buildInput(now);
    for (const p of active.list) { if (!p.inst) continue; try { p.inst.frame(dt, inp); } catch (e) { console.warn('power frame', p.file, e); p.inst = null; } }
  }

  // debug / test hooks (used by the headless test harness)
  const debug = {
    inject(h) { inject = h ? { pose: 'open', palm: 90, ...h } : null; if (h) handT = performance.now(); },
    emit(ev) { injectEvents.push(ev); },
    trigger(i = 0) { active?.list[i]?.inst?.trigger?.(); },
    get active() { return active ? { id: active.id, powers: active.list.map((p) => ({ file: p.file, loaded: !!p.mod, live: !!p.inst })) } : null; },
    get input() { return { ...input }; },
    host,
  };

  return {
    open, close, frame, event: send, hand: onHand, debug, has: (id) => !!REG[id],
    get active() { return !!active; }, get id() { return active?.id || null; }, refreshUI: renderUI,
  };
}

function buildUI(cap) {
  const box = document.createElement('div'); box.className = 'pow'; box.hidden = true;
  box.innerHTML = '<div class="pow-hd"><span class="pow-k">Power</span><b class="pow-name"></b></div><p class="pow-hint"></p><div class="pow-row"><div class="pow-acts"></div><button class="pow-snd" type="button" aria-pressed="true" aria-label="Power sounds"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.6L12 18V6L7.6 9.5H4z" fill="currentColor"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.6a7.5 7.5 0 0 1 0 10.8" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/><path class="x" d="M15.5 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button></div>';
  const close = cap.querySelector('#artClose'); cap.insertBefore(box, close);
  return { box, name: box.querySelector('.pow-name'), hint: box.querySelector('.pow-hint'), acts: box.querySelector('.pow-acts'), snd: box.querySelector('.pow-snd') };
}
