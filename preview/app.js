// ROAD TO DOOMSDAY v5: one line through the multiverse, in 3D.
// The page scroll is only a position on the line: f = 0 is the first stop, f = N-1 is Doomsday, f < 0 is the intro.
// Layers, back to front: space (fx.js) · portal clips · the 3D timeline (world.js) · the hero artifact (artifact.js) · the UI.
import Lenis from 'lenis';
import { TITLES, UNIVERSES, DOOM, RELEASE_ORDER, STORY_ORDER, byId, uniById, watchUrl } from './data.js';
import { SYMBOLS, SYMBOL_NAMES } from './symbols.js';
import { createPowers } from './powers.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const SHORT = { im: 'Iron Man', av: 'The Avengers', cw: 'Civil War', iw: 'Infinity War', eg: 'Endgame', lk1: 'Loki S1', lk2: 'Loki S2', wi: 'What If…?', nwh: 'No Way Home', mom: 'Multiverse of Madness', tb: 'Thunderbolts*', xm: 'X-Men', dofp: 'Days of Future Past', lo: 'Logan', dw: 'Deadpool & Wolverine', ff: 'First Steps', sm: 'Spider-Man', asm: 'Amazing Spider-Man', doom: 'Doomsday' };
const sym = (id) => SYMBOLS[id] || '';
const colorOf = (id) => (id === 'doom' ? DOOM.color : (uniById[byId[id].u] || {}).color || DOOM.color);
const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const ART_DIR = './media/artifacts/';
// a round artifact thumbnail; the line symbol underneath shows until (or unless) the render loads
const thumb = (id) => `<span class="th" style="--sc:${colorOf(id)}">${sym(id)}<img src="${ART_DIR}${id}-thumb.webp" alt="" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="this.remove()"></span>`;
let META = {}; // artifact names + captions from media/artifacts/manifest.json
const artName = (id) => (META[id] && META[id].name) || SYMBOL_NAMES[id] || '';

/* ---------------- the three render layers (each optional: the guide works without them) ---------------- */
const opt = (p) => import(p).catch((e) => { console.warn(p + ' unavailable', e); return null; });
const [fxM, worldM, artM] = await Promise.all([opt('./fx.js'), opt('./world.js'), opt('./artifact.js')]);
const make = (fn) => { try { return fn(); } catch (e) { console.warn('layer failed', e); return null; } };
const fx = fxM && make(() => fxM.createFX($('#fx'), { reducedMotion: REDUCED }));
const world = worldM && make(() => worldM.createWorld($('#world'), { TITLES, UNIVERSES, DOOM, byId, uniById, reducedMotion: REDUCED }));
const stage = artM && make(() => artM.createArtifactStage($('#art3d'), { reducedMotion: REDUCED }));
if (stage) document.body.classList.add('has-stage'); // the 3D artifact is the stop's artifact: no second copy beside the text
document.body.classList.toggle('has-world', !!world);
document.body.classList.toggle('has-stage', !!stage);

/* ---------------- order ---------------- */
let order = RELEASE_ORDER.slice(), orderName = 'release';
let N = order.length, INTRO = 0, STEP = 0, VW = innerWidth, VH = innerHeight;

/* ---------------- the rail: every stop in order, always on screen ---------------- */
const railTrack = $('#railTrack'), railFill = $('#railFill'), railEls = {};
TITLES.forEach((t) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'st' + (t.essential ? ' ess' : '') + (t.id === 'doom' ? ' term' : '');
  b.style.setProperty('--sc', colorOf(t.id)); b.dataset.id = t.id;
  b.setAttribute('aria-label', `${t.t} (${t.y})`);
  b.innerHTML = thumb(t.id) + `<span class="lbl">${SHORT[t.id] || t.t}<small>${t.y}</small></span>`;
  b.addEventListener('click', () => go(order.indexOf(t.id)));
  railTrack.append(b); railEls[t.id] = b;
});
$('#railKey').innerHTML = UNIVERSES.slice().sort((a, b) => a.lane - b.lane).map((u) => `<span data-u="${u.id}" style="--lc:${u.color}"><i></i>${u.name}</span>`).join('');
function layoutRail() { order.forEach((id, k) => { railEls[id].style.setProperty('--x', (k / (N - 1)).toFixed(4)); railEls[id].dataset.k = k; }); lastIdx = -1; }

let SLOT = null; // phones: where the artifact stage sits (centre x, centre y, size in px)
let DESK = null, DESKH = null, deskC = null; // desktop: the hero artifact floats just right of the current station, clear of its glow
function fitDesk() {
  if (VW < 860) { DESK = DESKH = null; return; }
  const sx = VW * .62, x0 = sx + Math.max(64, VW * .045), sc0 = Math.min(VH * .46, VW * .34);
  const s = Math.max(180, Math.min(sc0, (VW - 32 - x0) / .92)); // the object fills about 92% of its size box
  DESK = { x: x0 + s * .46, y: VH * .55 - Math.min(VH * .07, 56), s };
  // hand control on: the panel holds the bottom right, so the artifact sits above it or left of it, whichever keeps it bigger
  const hp = $('#hud'), top = $('#guide').getBoundingClientRect().bottom + 10, pTop = hp.offsetTop, pLeft = hp.offsetLeft;
  const sB = Math.min(sc0, (VW - 32 - x0) / .92, (pTop - 14 - top) / .92), sA = Math.min(sc0, (pLeft - 18 - x0) / .92);
  DESKH = sB >= sA ? { x: x0 + sB * .46, y: Math.max(top + sB * .46, Math.min(DESK.y, pTop - 14 - sB * .46)), s: sB } : { x: x0 + sA * .46, y: DESK.y, s: sA };
}
const onHero = (x, y) => !!deskC && f >= -.45 && Math.hypot(x - deskC.x, y - deskC.y) < deskC.s * .42; // the pointer is on the desktop hero artifact
function measure() {
  VW = innerWidth; VH = innerHeight;
  const sr = VW < 860 ? $('#artSlot').getBoundingClientRect() : null;
  fitDesk();
  SLOT = sr && sr.height > 0 ? { x: sr.left + sr.width / 2, y: sr.top + sr.height / 2 - 8, s: Math.min(sr.height * .84, sr.width * .66) } : null;
  INTRO = VH * .9; STEP = VH * (VW < 860 ? .7 : .8);
  $('#scroller').style.height = (INTRO + (N - 1) * STEP + VH) + 'px';
  layoutRail();
}

/* ---------------- smooth scroll ---------------- */
const lenis = new Lenis({ lerp: REDUCED ? 1 : .085, wheelMultiplier: .85, smoothWheel: !REDUCED });
let lastScrollAt = 0, snapping = false, touching = false;
lenis.on('scroll', () => { if (!snapping) lastScrollAt = performance.now(); });
addEventListener('touchstart', () => { touching = true; }, { passive: true });
addEventListener('touchend', () => { touching = false; lastScrollAt = performance.now(); }, { passive: true });
const yOf = (k) => INTRO + k * STEP;
let snapT = 0; // when the last go()/toIntro() started (watchdog: lenis.stop() cancels a scroll without calling onComplete)
let goK = -1; // where the last go() is heading, so repeated gestures stack up instead of re-aiming at the same stop
const here = () => (snapping ? goK : f < -.5 ? -1 : Math.round(f));
function go(k, opts = {}) {
  k = clamp(Math.round(k), 0, N - 1); const dist = Math.abs(k - f); goK = k;
  snapping = true; snapT = performance.now(); closeArt();
  lenis.scrollTo(yOf(k), { duration: REDUCED ? 0 : Math.min(2.8, 1 + dist * .2), easing: (t) => 1 - Math.pow(1 - t, 3.2), immediate: !!opts.immediate || REDUCED, force: true, onComplete: () => { snapping = false; } });
  if (opts.immediate || REDUCED) snapping = false;
}
function toIntro() { goK = -1; snapping = true; snapT = performance.now(); closeArt(); lenis.scrollTo(0, { duration: 1.6, force: true, onComplete: () => { snapping = false; } }); }

/* ---------------- the current stop ---------------- */
const body = document.body, stopEl = $('#stop'), sBody = $('#sBody');
const S = { sym: $('#sSym'), idx: $('#sIdx'), date: $('#sDate'), uni: $('#sUni'), phase: $('#sPhase'), title: $('#sTitle'), symName: $('#sSymName'), happens: $('#sHappens'), why: $('#sWhy'), cast: $('#sCast'), watch: $('#watchBtn'), add: $('#addBtn') };
const G = { stop: $('#gStop'), now: $('#gNow'), next: $('#gNext'), ev: $('#gEvent') };
let curId = order[0], LOGOS = {};
fetch('./media/logos/manifest.json').then((r) => (r.ok ? r.json() : {})).then((m) => { LOGOS = m || {}; renderStop(curId); finLogo(); }).catch(() => {});
function finLogo() {
  const L = LOGOS.doom; if (!L || $('#finale .fin-logo')) return;
  $('#finale > .kicker').insertAdjacentHTML('beforebegin', `<img class="fin-logo" src="./media/logos/${L.file}" alt="Avengers: Doomsday" width="${L.w}" height="${L.h}" decoding="async">`);
}
function titleHTML(id) {
  const t = byId[id], L = LOGOS[id];
  if (!L) return `<span class="s-tt">${t.t}</span>`;
  const ar = L.w / L.h; // size by area, not height: very wide marks (Thunderbolts*, Spider-Man) would otherwise read as slivers
  return `<img class="s-logo${L.tone ? ' ' + L.tone : ''}" src="./media/logos/${L.file}" alt="${t.t}" width="${L.w}" height="${L.h}" decoding="async" style="--ar:${ar.toFixed(3)};--sq:${Math.sqrt(ar).toFixed(3)}"><span class="s-tt">${t.t}</span>`;
}
function renderStop(id) {
  const t = byId[id], k = order.indexOf(id), u = uniById[t.u];
  curId = id; body.style.setProperty('--c', colorOf(id));
  S.sym.innerHTML = thumb(id) + '<i class="wave"></i>';
  S.idx.textContent = `${String(k + 1).padStart(2, '0')} / ${N}`;
  S.date.textContent = fmtDate(t.released);
  S.uni.textContent = u ? u.name : '';
  S.phase.textContent = [t.phase, t.kind === 'series' ? 'Series' : null, orderName === 'story' ? t.storyWhen : null].filter(Boolean).join(' · ');
  S.title.innerHTML = titleHTML(id); S.title.classList.toggle('has-logo', !!LOGOS[id]);
  if (LOGOS[id]) S.title.style.setProperty('--logo', `url(./media/logos/${LOGOS[id].file})`);
  S.symName.textContent = artName(id); $('#slotName').textContent = artName(id) || t.t; $('#heroName').textContent = artName(id) || t.t;
  S.happens.textContent = t.happens;
  S.why.textContent = t.why;
  const back = (t.cast || []).filter((c) => c[2]).slice(0, 4);
  S.cast.innerHTML = back.length ? '<em>Back in Doomsday</em>' + back.map(([role, actor, , as]) => `<span>${actor} <i>${as && as.length <= 18 ? as : role}</i></span>`).join('') : '';
  S.watch.href = watchUrl(t); S.watch.hidden = id === 'doom';
  syncAdd();
  fit();
  stopEl.classList.remove('swap'); void stopEl.offsetWidth; stopEl.classList.add('swap');
  G.stop.textContent = `Stop ${String(k + 1).padStart(2, '0')} / ${N}`;
  G.now.innerHTML = `<b>${t.t}</b>${orderName === 'story' && t.storyWhen ? ' · set ' + t.storyWhen : ''}`;
  const nx = order[k + 1];
  G.next.innerHTML = nx ? `Next → <b>${SHORT[nx] || byId[nx].t}</b> (${byId[nx].y})` : 'Every line ends here';
  $$('#railKey span').forEach((l) => l.classList.toggle('on', l.dataset.u === t.u));
}
function fit() { // shrink the stop's type a little when its text would not fit between the guide and the rail
  let s = 1; stopEl.style.setProperty('--fit', 1);
  // phones: the text column is stretched, so measure where its last row ends (offsets ignore the swap animation)
  const over = VW < 860 ? () => { const l = sBody.lastElementChild; return sBody.offsetTop + l.offsetTop + l.offsetHeight > stopEl.clientHeight - 4; } : () => sBody.offsetHeight > stopEl.clientHeight - 4;
  for (let i = 0; i < 9 && over(); i++) { s -= .05; stopEl.style.setProperty('--fit', s.toFixed(3)); }
}
const GLYPHS = 'ΔΣΨΩ#%&/\\<>[]{}=+*01ABDEFGHKMNRSTVXZ';
function scramble(el, text) { // the title decodes in like a Doombot readout
  cancelAnimationFrame(el._scr || 0); el.setAttribute('aria-label', text); el.textContent = text;
  if (REDUCED) return;
  const t0 = performance.now(), dur = 520;
  const tick = (now) => {
    const p = clamp((now - t0) / dur); const n = Math.floor(p * text.length * 1.15);
    el.textContent = [...text].map((ch, i) => (i < n || ch === ' ' ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
    if (p < 1) el._scr = requestAnimationFrame(tick); else el.textContent = text;
  };
  el._scr = requestAnimationFrame(tick);
}
let lastIdx = -1;
function setIndex(k) {
  if (k === lastIdx) return; lastIdx = k;
  order.forEach((id, j) => { const el = railEls[id]; el.classList.toggle('on', j === k); el.classList.toggle('past', j < k); el.classList.toggle('future', j > k); el.classList.toggle('near', Math.abs(j - k) === 1); });
  renderStop(order[k]);
  body.classList.toggle('at-end', order[k] === 'doom');
  if (order[k] === 'doom') renderPath();
  preload(k);
}

/* ---------------- what the 3D line is doing, said in words ---------------- */
let evT = 0;
function say(text) { G.ev.textContent = text; G.ev.classList.remove('on'); void G.ev.offsetWidth; G.ev.classList.add('on'); clearTimeout(evT); evT = setTimeout(() => G.ev.classList.remove('on'), 2600); }
if (world) world.onEvent = (e) => {
  if (!e) return;
  const u = uniById[e.uni] || (e.id && byId[e.id] && uniById[byId[e.id].u]);
  if (e.type === 'split') { say(`New line · ${u ? u.name : 'a universe'} branches off`); fx?.glitch(380); flash(); }
  else if (e.type === 'cross') { const t = byId[e.id], to = e.to || (t && (t.joins || [])[0] || {}).to; say(t && to && byId[to] ? `Crossover · ${SHORT[e.id] || t.t} → ${SHORT[to] || byId[to].t}` : 'Crossover'); fx?.glitch(260); }
  else if (e.type === 'merge') { say('Every line converges on Doomsday'); fx?.glitch(650); flash(); }
};

/* ---------------- clip backdrops: the portal clips play as you pass through their stop ---------------- */
const CLIP_FOR = { av: 'T01', cw: 'T02', iw: 'T03', eg: 'T04', lk1: 'T05', wi: 'T06', nwh: 'T07', mom: 'T08', dw: 'T09', ff: 'T10' };
const clipsEl = $('#clips'), clipEls = {}, HALF_F = 1 / 96; let clipOn = null;
function clip(id) {
  if (!CLIP_FOR[id]) return null;
  if (!clipEls[id]) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disableRemotePlayback = true; v.setAttribute('aria-hidden', 'true');
    const c = { v, ready: false, url: '', want: -1, sm: -1, dead: false, ac: new AbortController() }; const src = `./media/${CLIP_FOR[id]}.mp4`;
    v.addEventListener('loadeddata', () => { c.ready = true; });
    v.addEventListener('seeked', () => { if (!c.dead && c.want >= 0 && Math.abs(v.currentTime - c.want) > HALF_F) v.currentTime = c.want; });
    fetch(src, { priority: 'low', signal: c.ac.signal }).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((bl) => { if (c.dead) return; c.url = URL.createObjectURL(bl); v.src = c.url; }).catch(() => { if (!c.dead) { v.preload = 'metadata'; v.src = src; } });
    v.addEventListener('error', () => { if (c.dead) return; if (v.src.startsWith('blob:')) v.src = src; else c.broken = true; });
    clipsEl.append(v); clipEls[id] = c;
  }
  return clipEls[id].broken ? null : clipEls[id];
}
function retire(id) { const c = clipEls[id]; if (!c || c === clipOn) return; c.dead = true; c.ac.abort(); c.v.removeAttribute('src'); c.v.load(); c.v.remove(); if (c.url) URL.revokeObjectURL(c.url); delete clipEls[id]; }
function warm() { // at most 2 decoders: here and next; only while no clip is on screen, and only once this stop's artifact is in
  if (clipOn) return; const k = clamp(Math.round(f), 0, N - 1); const keep = new Set();
  if (stage && order[k] && stage.info && !stage.info.loaded.includes(order[k]) && performance.now() - artWaitT < 8000) return;
  for (let j = k; j <= k + 1; j++) if (order[j] && CLIP_FOR[order[j]]) keep.add(order[j]);
  Object.keys(clipEls).forEach((id) => { if (!keep.has(id)) retire(id); }); keep.forEach((id) => clip(id));
}
setInterval(warm, 700);
function showClip(id, t, a, dt) {
  const c = id && a > .01 ? clip(id) : null; const was = clipOn;
  if (clipOn && clipOn !== c) { clipOn.v.style.opacity = '0'; clipOn.want = clipOn.sm = -1; }
  clipOn = c; if (!c) { if (was) warm(); return false; }
  c.v.style.opacity = c.ready ? a.toFixed(3) : '0';
  if (c.ready && c.v.duration) {
    const want = t * (c.v.duration - .05);
    c.sm = c.sm < 0 || REDUCED || Math.abs(want - c.sm) > 1.2 ? want : c.sm + (want - c.sm) * (1 - Math.pow(.0025, dt));
    c.want = c.sm; if (!c.v.seeking && Math.abs(c.v.currentTime - c.sm) > HALF_F) c.v.currentTime = c.sm;
  }
  return c.ready;
}

/* ---------------- artifacts: renders load around where you are, then everything else ---------------- */
const loaded = new Set(); let artWaitT = 0;
function loadArt(id) { if (!stage || loaded.has(id)) return; loaded.add(id); Promise.resolve(stage.load(id, { img: `${ART_DIR}${id}.webp`, depth: `${ART_DIR}${id}-depth.webp` })).catch(() => {}); }
function preload(k) { artWaitT = performance.now(); loadArt(order[k]); for (let j = k - 1; j <= k + 2; j++) if (order[j]) loadArt(order[j]); }
if (innerWidth >= 860) setTimeout(() => { let i = 0; const t = setInterval(() => { if (i >= order.length) { clearInterval(t); return; } loadArt(order[i++]); }, 600); }, 5000);
fetch(ART_DIR + 'manifest.json').then((r) => (r.ok ? r.json() : {})).then((m) => { META = m || {}; if (lastIdx >= 0) S.symName.textContent = artName(curId); }).catch(() => {});

/* ---------------- my path ---------------- */
const KEY = 'rtd5-path'; const path = new Set(JSON.parse(localStorage.getItem(KEY) || '[]').filter((id) => byId[id]));
const savePath = () => { localStorage.setItem(KEY, JSON.stringify([...path])); $('#pathCount').textContent = path.size; };
function syncAdd() { const on = path.has(curId); S.add.setAttribute('aria-pressed', on); S.add.textContent = on ? '✓ In my path' : '+ Add to my path'; S.add.hidden = curId === 'doom'; }
function toggleAdd(id = curId) { if (id === 'doom') return; if (path.has(id)) path.delete(id); else { path.add(id); toast(`Added ${byId[id].t} to your path.`); } savePath(); syncAdd(); }
S.add.addEventListener('click', () => toggleAdd());
function renderPath() {
  const ids = order.filter((id) => path.has(id));
  $('#pathList').innerHTML = ids.length ? ids.map((id) => `<li>${thumb(id)}<span>${SHORT[id] || byId[id].t}</span><small>${byId[id].y}</small></li>`).join('') : '<li class="empty">Empty for now. Add the essentials, or ride back and add stops as you go.</li>';
  $('#pathN').textContent = ids.length ? `· ${ids.length} stop${ids.length > 1 ? 's' : ''} · ${orderName} order` : '';
  const d = byId.doom; $('#finLede').textContent = [d.happens, d.why].filter(Boolean).join(' ');
}
$('#essBtn').addEventListener('click', () => { TITLES.forEach((t) => { if (t.essential && t.id !== 'doom') path.add(t.id); }); savePath(); renderPath(); toast('The essentials are in your path.'); });
$('#copyBtn').addEventListener('click', async () => { const ids = order.filter((id) => path.has(id)); const txt = 'My Road to Doomsday (' + orderName + ' order):\n' + ids.map((id, i) => `${i + 1}. ${byId[id].t} (${byId[id].y})`).join('\n') + '\n→ Avengers: Doomsday, December 18, 2026'; try { await navigator.clipboard.writeText(txt); toast('Copied your path.'); } catch { toast('Copy is blocked here; select the list instead.'); } });
$('#againBtn').addEventListener('click', () => go(0));
$('#pathBtn').addEventListener('click', () => go(N - 1));
savePath();

/* ---------------- artifact viewer: the 3D artifact comes forward; you turn it with the mouse or your hand ---------------- */
const art = $('#art'); let artOpen = 0, artWant = 0;
// artifact powers: the open artifact's power runs while the viewer is open (powers.js + powers/*.js)
let unveilNow = 0, unveilWant = 0, powAte = null;
const POW = createPowers({
  art, cap: $('.art-cap'), reduced: REDUCED, stage, stageEl: $('#art3d'),
  mobile: () => VW < 720 || VW < VH * .8,
  hero: () => (stage?.hero ? { ...stage.hero } : { x: VW / 2, y: VH / 2, s: Math.min(VW, VH) * .5 }),
  unveil: (v) => { unveilWant = v; body.classList.toggle('pow-unveil', v > .5); },
  handsOn: () => !!hands,
  notify: (i, t) => gpop(i, t),
  color: () => colorOf(stopId()),
  stations: () => order.map((id) => { const el = railEls[id], r = el.getBoundingClientRect(); return { id, el, x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2, color: colorOf(id), universe: byId[id].u }; }),
  textBlocks: () => $$('.hd .brand, .hd .order, .stop .s-meta, #sTitle, .stop .s-happens, .stop .s-why, .stop .s-cast, .stop .s-acts, .finale > *, .art-cap .kicker, #artName, #artNote').filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }),
});
function openArt(id = curId) {
  // opening mid-glide: land on the stop now. lenis.stop() below would cancel the glide without its onComplete,
  // leaving `snapping` stuck on and every later tap re-opening this same artifact
  if (snapping) { const k = order.indexOf(id); if (k >= 0) { goK = k; lenis.scrollTo(yOf(k), { immediate: true, force: true }); } snapping = false; }
  const t = byId[id]; art.style.setProperty('--c', colorOf(id));
  $('#artKick').textContent = `Legacy artifact · ${t.t} (${t.y})`;
  $('#artName').textContent = artName(id) || t.t;
  $('#artNote').textContent = (META[id] && META[id].caption) || t.happens;
  $('#artSym').innerHTML = stage ? '' : sym(id);
  art.hidden = false; art.classList.remove('in'); void art.offsetWidth; art.classList.add('in'); $('#artClose').focus({ preventScroll: true });
  if (SLOT) { const top = $('.art-cap').getBoundingClientRect().top; SLOT.open = [VW / 2, Math.max(VH * .2, top / 2 + 18)]; } // phones: float above the caption
  artWant = 1; body.classList.add('art-open'); stage?.burst(); fx?.burst(colorOf(id)); lenis.stop();
  POW.open(id);
}
function closeArt() { if (art.hidden) return; POW.close(); art.hidden = true; artWant = 0; body.classList.remove('art-open'); lenis.start(); }
$('#artBtn').addEventListener('click', () => openArt());
$('#slotHit').addEventListener('click', () => openArt());
const heroCap = $('#heroCap'); heroCap.addEventListener('click', () => openArt());
$('#artClose').addEventListener('click', closeArt);
art.addEventListener('click', (e) => { if (e.target === art && !POW.active) closeArt(); }); // with a power, the backdrop is its canvas

/* ---------------- order toggle ---------------- */
$$('.order button').forEach((b) => b.addEventListener('click', () => setOrder(b.dataset.order)));
function setOrder(name) {
  if (name === orderName) return; const keepId = curId; orderName = name;
  order = (name === 'story' ? STORY_ORDER : RELEASE_ORDER).slice();
  $$('.order button').forEach((b) => b.setAttribute('aria-checked', b.dataset.order === name));
  fx?.glitch(650); flash();
  world?.setOrder(order, { animate: true });
  layoutRail(); const k = order.indexOf(keepId);
  if (f >= -.5) { go(k, { immediate: true }); f = k; }
  say(name === 'story' ? 'Re-routing · the line now follows when each story happens' : 'Re-routing · the line follows release dates');
}
world?.setOrder(order, { animate: false });

/* ---------------- pointer: tilt the artifact, pick stations in the 3D world ---------------- */
const pointer = [0, 0]; let pickXY = null, hoverId = null;
addEventListener('pointermove', (e) => { pointer[0] = e.clientX / VW * 2 - 1; pointer[1] = -(e.clientY / VH * 2 - 1); pickXY = [e.clientX, e.clientY]; }, { passive: true });
const UI = 'button,a,input,.stop,.hd,.guide,.rail,.finale,.intro,.art,.hud,.toast';
addEventListener('click', (e) => {
  if (!world || e.target.closest(UI)) return;
  if (art.hidden && onHero(e.clientX, e.clientY)) { openArt(stopId()); return; } // click the artifact to inspect it
  const id = world.pick(e.clientX, e.clientY); if (id && order.includes(id)) go(order.indexOf(id));
});

/* ---------------- keys, intro, brand ---------------- */
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input,textarea')) return;
  if (e.key === 'Escape') { if (!ask.hidden) askClose(); else closeArt(); return; }
  if (!art.hidden || !ask.hidden) return;
  const k = Math.round(f);
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(f < -.5 ? 0 : k + 1); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); if (k <= 0) toIntro(); else go(k - 1); }
  else if (e.key === 'Home') { e.preventDefault(); toIntro(); }
  else if (e.key === 'End') { e.preventDefault(); go(N - 1); }
});
$('#startBtn').addEventListener('click', () => go(0));
$('#brand').addEventListener('click', (e) => { e.preventDefault(); toIntro(); });

/* ---------------- toast, flash, countdown ---------------- */
const toastEl = $('#toast'); let toastT;
function toast(m) { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 3200); }
const flashEl = $('#flash'); function flash() { if (REDUCED) return; flashEl.classList.remove('go'); void flashEl.offsetWidth; flashEl.classList.add('go'); }
const RELEASE = new Date(DOOM.date + 'T00:00:00');
function tickCd() { let s = Math.max(0, (RELEASE - Date.now()) / 1000); const d = Math.floor(s / 86400); s -= d * 86400; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s = Math.floor(s - m * 60);
  [['#cdD', d], ['#cdH', h], ['#cdM', m], ['#cdS', s]].forEach(([q, v]) => { $(q).textContent = String(v).padStart(2, '0'); }); }
tickCd(); setInterval(tickCd, 1000);
if (!REDUCED) setInterval(() => { const c = $('#cd'); if (!body.classList.contains('is-intro') || document.hidden) return; c.classList.add('flip'); setTimeout(() => c.classList.remove('flip'), 900); }, 15000);
setTimeout(() => $('.intro .how')?.classList.add('on'), 3000); // the how-to hints arrive once the page has settled

/* ---------------- hand control: swipe, fist, thumbs up, point and pinch ---------------- */
const handsBtn = $('#handsBtn'), cursor = $('#handCursor'), hud = $('#hud'), legend = $('#legend'); let hands = null, swT;
let seenOnce = false; const aura = $('#aura');
const legendRows = $$('.legend [data-g]'), swL = $('#swL'), swR = $('#swR'), gpopEl = $('#gpop'), hudTip = $('#hudTip'), hudLive = $('#hudLive');
function handsOff() {
  hands.stop(); hands = null; handsBtn.setAttribute('aria-pressed', 'false'); cursor.className = 'hand-cursor';
  $('#cam').classList.remove('on'); handsBtn.querySelector('.lbl').textContent = 'Hand control';
  body.classList.remove('hands-on', 'hand-seen'); coachEnd(); stroke(null); fit(); seenOnce = false;
  $$('.st.hot').forEach((x) => x.classList.remove('hot')); POW.hand(null); if (POW.active) POW.refreshUI();
}
const pressable = (x, y) => document.elementFromPoint(x, y)?.closest('button:not(#handsBtn),#brand');
const stopId = () => order[clamp(here(), 0, N - 1)];
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function gpop(icon, word) { // a short, big confirmation of the move it saw
  gpopEl.querySelector('i').textContent = icon; gpopEl.querySelector('b').textContent = word;
  gpopEl.classList.remove('go'); void gpopEl.offsetWidth; gpopEl.classList.add('go');
}
function stroke(s) { // live swipe meter: the screen edge your hand is heading for lights up as the swipe builds
  swL.style.setProperty('--p', (s && s.dir < 0 ? s.p : 0).toFixed(3)); swR.style.setProperty('--p', (s && s.dir > 0 ? s.p : 0).toFixed(3));
}
const done = (g) => !!legend.querySelector(`[data-g~="${g}"].done`);
function tipNow(size) {
  setText(hudTip, size > .5 ? 'Too close: move your hand back a little.'
    : size > 0 && size < .07 ? 'Too far: bring your hand closer.'
    : !art.hidden ? 'Move your hand to turn it. Make a fist to close.'
    : f < -.45 ? 'Swipe left to start the journey.'
    : !done('thumb') && f > .5 ? 'Like this one? Thumbs up saves it.'
    : !done('pinch') ? 'Point at the artifact, touch thumb and finger: it opens.'
    : 'Swipe to travel. Fist to go back.');
}
const HANDS = {
  // pinch: tap whatever the green dot is on (a button, the artifact, a station), else the next stop
  onPinch(x, y) {
    if (powAte === 'pinch') { powAte = null; return; }
    const el = pressable(x, y); if (el) { el.click(); return; }
    if (!art.hidden) return;
    if (onHero(x, y)) { openArt(stopId()); return; }
    const wid = world?.pick(x, y); if (wid && order.includes(wid)) { go(order.indexOf(wid)); return; }
    const k = here(); go(k < 0 ? 0 : k + 1);
  },
  // swipe: left = next, right = previous (the line moves the way your hand does). In the viewer the hand turns the artifact instead.
  onSwipe(dir) {
    if (powAte === 'swipe') { powAte = null; return; }
    if (!art.hidden) return;
    const k = here();
    if (dir < 0) go(k < 0 ? 0 : k + 1); else if (k <= 0) { if (f >= -.5) toIntro(); } else go(k - 1);
    const e = dir < 0 ? swL : swR; e.classList.remove('go'); void e.offsetWidth; e.classList.add('go');
    cursor.classList.remove('sw-l', 'sw-r'); void cursor.offsetWidth; cursor.classList.add(dir < 0 ? 'sw-l' : 'sw-r');
    clearTimeout(swT); swT = setTimeout(() => { cursor.classList.remove('sw-l', 'sw-r'); swL.classList.remove('go'); swR.classList.remove('go'); }, 650);
  },
  // fist: back. Returning false stops the hold from repeating (viewer closed, or nothing further back)
  onBack() {
    if (powAte === 'back') { powAte = null; return true; } // a power used the fist; holding it still closes the viewer
    if (!art.hidden) { closeArt(); return false; }
    const k = here(); if (k <= 0) { if (f >= -.5) toIntro(); return false; }
    go(k - 1); return true;
  },
  onThumb() {
    if (powAte === 'thumb') { powAte = null; return; }
    if (f < -.5) return; const id = stopId();
    if (id === 'doom') toast('Doomsday is where every path ends.');
    else if (path.has(id)) toast(`${byId[id].t} is already in your path.`);
    else toggleAdd(id);
  },
  onCursor(x, y, prog, pinching, close) {
    cursor.classList.add('on'); cursor.style.transform = `translate3d(${x}px,${y}px,0)`;
    cursor.style.setProperty('--p', prog.toFixed(3)); cursor.style.setProperty('--k', (close || 0).toFixed(3));
    cursor.classList.toggle('pinch', pinching);
    pointer[0] = x / VW * 2 - 1; pointer[1] = -(y / VH * 2 - 1); // the artifact turns with your hand, in the viewer too
    const el = document.elementFromPoint(x, y);
    cursor.classList.toggle('aim', (art.hidden && onHero(x, y)) || !!el?.closest('button:not(#handsBtn),#brand,.st'));
    $$('.st.hot').forEach((s) => s.classList.remove('hot')); el?.closest('.st')?.classList.add('hot');
  },
  onPose(p) {
    cursor.classList.toggle('idle', !p); cursor.classList.toggle('fist', p === 'fist');
    legendRows.forEach((r) => r.classList.toggle('live', !!p && r.dataset.g.split(' ').includes(p)));
    if (p && !body.classList.contains('hand-seen') && !seenOnce) { seenOnce = true; gpop('✋', 'Hand recognised'); }
    body.classList.toggle('hand-seen', !!p); setText(hudLive, p ? 'Tracking' : 'No hand'); if (!p) tipNow();
    if (p && coach && COACH[coach.i].g === 'hand') coachHit();
  },
  onStroke: stroke,
  onHand(h) { POW.hand(h); },          // the live hand, every camera frame (powers read it)
  onGesture(ev) { if (POW.active) POW.event(ev); }, // power moves: snap, wave, throw, push, clench, spread, thwip
  onSize(sz) { tipNow(sz); },
  onFire(type, ev) {
    powAte = null;
    if (POW.active && ['pinch', 'swipe', 'back', 'thumb', 'palm'].includes(type) && POW.event({ ...(ev || {}), type })) { powAte = type; return; }
    const g = { pinch: 'pinch', swipe: 'swipe', back: 'fist', thumb: 'thumb' }[type]; if (!g || (g === 'swipe' && !art.hidden)) return; // the viewer ignores swipes
    legend.querySelector(`[data-g~="${g}"]`)?.classList.add('done');
    if (type === 'swipe') { if (art.hidden) gpop('👋', ev?.dir < 0 ? 'Next' : 'Back'); }
    else gpop(...{ pinch: ['🤏', 'Select'], back: ['✊', art.hidden ? 'Back' : 'Close'], thumb: ['👍', 'Saved'] }[type]);
    aura.classList.remove('pulse'); void aura.offsetWidth; aura.classList.add('pulse');
    if (coach && COACH[coach.i].g === g) coachHit();
  },
};

// the coach: one move at a time, with a looping demo; it moves on by itself when it sees you do it
const COACH = [
  { g: 'hand', e: '✋', t: 'Raise your hand', s: 'Hold one hand up in front of the camera, about half an arm from the screen.', tour: 1 },
  { g: 'swipe', e: '👋', t: 'Swipe to travel', s: 'Sweep your open hand to the left, like turning a page. You go to the next film.', tour: 1 },
  { g: 'fist', e: '✊', t: 'Fist to go back', s: 'Close your hand to step back. Keep it closed to keep going back.', tour: 1 },
  { g: 'thumb', e: '👍', t: 'Thumbs up to save', s: 'Hold a thumbs up for a moment. This film goes into your watch path.' },
  { g: 'pinch', e: '🤏', t: 'Thumb + finger', s: 'Move the green dot onto the artifact, then touch your thumb and first finger together. It opens.' },
];
const TOUR = COACH.filter((c) => c.tour).length;
const coachEl = $('#coach'), COACHED = 'rtd-hands-coached'; let coach = null, coachT;
function coachShow() {
  const st = COACH[coach.i]; coachEl.dataset.g = st.g; coachEl.classList.remove('ok');
  $('#coEmoji').textContent = st.e; $('#coTitle').textContent = st.t; $('#coSub').textContent = st.s;
  $('#coStep').textContent = coach.one ? 'Try it now' : `Step ${coach.i + 1} of ${TOUR}`;
  $('#coDots').innerHTML = coach.one ? '' : COACH.slice(0, TOUR).map((_, j) => `<i class="${j < coach.i ? 'd' : j === coach.i ? 'c' : ''}"></i>`).join('');
  $('#coSkip').textContent = coach.one ? 'Done' : 'Skip';
}
function coachStart(g) { // g: practise one move; no g: the full walk-through
  clearTimeout(coachT);
  const i = g ? COACH.findIndex((s) => s.g === g) : 0; if (i < 0) return;
  coach = { i, one: !!g }; hud.classList.add('coaching'); coachShow();
}
function coachHit() {
  if (!coach || coachEl.classList.contains('ok')) return;
  coachEl.classList.add('ok'); clearTimeout(coachT);
  coachT = setTimeout(() => {
    if (!coach) return;
    if (coach.one || coach.i >= TOUR - 1) {
      if (!coach.one) { try { localStorage.setItem(COACHED, '1'); } catch {} toast('You’ve got it. Thumbs up saves a film; point at the artifact and touch thumb and finger to open it.'); }
      coachEnd(); return;
    }
    coach.i++; coachShow();
  }, 1100);
}
function coachEnd() { clearTimeout(coachT); coach = null; hud.classList.remove('coaching'); coachEl.classList.remove('ok'); }
$('#coSkip').addEventListener('click', () => { if (coach && !coach.one) { try { localStorage.setItem(COACHED, '1'); } catch {} } coachEnd(); });
$('#hudPractice').addEventListener('click', () => coachStart());
legendRows.forEach((r) => r.querySelector('button').addEventListener('click', () => coachStart(r.dataset.g.split(' ')[0])));
new ResizeObserver(() => fitDesk()).observe(hud);

const ask = $('#hcAsk'), ASKED = 'rtd-hands-ok';
function askClose() { ask.hidden = true; lenis.start(); }
$('#hcAskNo').addEventListener('click', askClose);
ask.addEventListener('click', (e) => { if (e.target === ask) askClose(); });
$('#hcAskGo').addEventListener('click', () => { askClose(); try { localStorage.setItem(ASKED, '1'); } catch {} handsOn(); });
handsBtn.addEventListener('click', () => {
  if (hands) { handsOff(); return; }
  let ok = false; try { ok = localStorage.getItem(ASKED) === '1'; } catch {}
  if (ok) handsOn(); else { ask.hidden = false; lenis.stop(); $('#hcAskGo').focus({ preventScroll: true }); }
});
async function handsOn() {
  if (hands || handsBtn.dataset.busy) return; handsBtn.dataset.busy = '1';
  handsBtn.querySelector('.lbl').textContent = 'Starting camera…'; body.classList.add('hands-starting');
  try {
    const mod = await import('./hands.js');
    hands = await mod.startHands({ video: $('#video'), canvas: $('#camCanvas'), label: $('#gestureName'), ...HANDS });
    if (POW.active) POW.refreshUI();
    handsBtn.setAttribute('aria-pressed', 'true'); handsBtn.querySelector('.lbl').textContent = 'Hands on';
    $('#cam').classList.add('on'); body.classList.add('hands-on'); legendRows.forEach((r) => r.classList.remove('done'));
    fitDesk(); fit(); tipNow();
    let coached = false; try { coached = localStorage.getItem(COACHED) === '1'; } catch {}
    if (!coached) coachStart(); else toast('Hand control is on. Swipe to travel, fist to go back, thumbs up to save, point and pinch to tap.');
  } catch (err) {
    hands = null; handsBtn.querySelector('.lbl').textContent = 'Hand control';
    toast('The camera is not available here' + (err && err.name ? ` (${err.name})` : '') + '. Mouse, touch and keys work everywhere.');
  } finally { delete handsBtn.dataset.busy; body.classList.remove('hands-starting'); }
}
$('#hcCard').addEventListener('click', () => { if (hands) coachStart(); else handsBtn.click(); });

/* ---------------- the frame loop ---------------- */
let f = -1, fPrev = -1, vel = 0, arrived = -1, parkT = 0, last = performance.now(), pickT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  lenis.raf(now);
  const y = lenis.scroll ?? scrollY;
  f = (y - INTRO) / STEP;
  const fc = clamp(f, 0, N - 1), k = Math.round(fc), lo = Math.floor(fc), frac = fc - lo;
  vel += ((dt > 0 ? (fc - fPrev) / dt : 0) - vel) * (1 - Math.pow(.002, dt)); fPrev = fc;
  const intro = f < -.45;
  body.classList.toggle('is-intro', intro);

  // snap to the nearest stop once the wheel or finger lets go
  if (snapping && now - snapT > 3400) snapping = false; // safety net: a glide never lasts this long
  if (!snapping && !touching && !intro && now - lastScrollAt > 170 && Math.abs(fc - k) > .004 && f > -.6) go(k);
  if (!snapping && !touching && f < 0 && f > -.6 && now - lastScrollAt > 170) go(0);
  else if (!snapping && !touching && f <= -.6 && y > 2 && now - lastScrollAt > 170) toIntro();

  railFill.style.transform = `scaleX(${(fc / (N - 1)).toFixed(4)})`;
  if (!intro) setIndex(k);
  stopEl.classList.toggle('travel', Math.abs(fc - k) > .28);
  if (!REDUCED) stopEl.style.setProperty('--v', clamp(vel / 3, -1, 1).toFixed(3));

  // arrival: a burst once per stop
  if (!intro && Math.abs(fc - k) < .03 && Math.abs(vel) < .4 && arrived !== k) { arrived = k; fx?.burst(colorOf(order[k])); stage?.burst(); stopEl.classList.remove('arrive'); void stopEl.offsetWidth; stopEl.classList.add('arrive'); }
  if (Math.abs(fc - k) > .3) arrived = -1;

  // portal clip behind the nearest stop
  const id = order[k], dist = Math.abs(fc - k);
  parkT = Math.abs(vel) < .05 ? parkT + dt : 0;
  const drift = REDUCED ? 0 : Math.sin(parkT * .45) * .16 * sstep(0, 1.5, parkT);
  const ca = intro ? 0 : 1 - sstep(.18, .46, dist);
  const shown = showClip(id, clamp(.5 + (fc - k) * .9 + drift, .02, .98), ca, dt);

  artOpen += (artWant - artOpen) * (1 - Math.pow(REDUCED ? 0 : .0008, dt));
  const dW = hands ? DESKH : DESK;
  if (!dW) deskC = null; else if (!deskC) deskC = { ...dW }; else { const a = 1 - Math.pow(REDUCED ? 0 : .02, dt); deskC.x += (dW.x - deskC.x) * a; deskC.y += (dW.y - deskC.y) * a; deskC.s += (dW.s - deskC.s) * a; }
  const speed = clamp(vel / 2.5, -1, 1), doom = Math.pow(sstep(N - 7, N - 1, fc), 1.2);
  const c1 = hexRgb(colorOf(order[lo])), c2 = hexRgb(colorOf(order[Math.min(N - 1, lo + 1)]));
  fx?.frame(dt, { f: fc, speed, color: c1, color2: c2, mix: frac, doom, active: !intro, clip: shown ? ca : 0 });
  unveilNow += (unveilWant - unveilNow) * (1 - Math.pow(REDUCED ? 0 : .02, dt));
  world?.frame(dt, { f, speed, active: !intro, pointer, clip: shown ? ca : 0, focus: artOpen * (1 - unveilNow), hideCur: stage ? 1 : 0 });
  stage?.frame(dt, { a: order[lo], b: order[Math.min(N - 1, lo + 1)], mix: frac, dir: vel < -.02 ? -1 : 1, pointer, open: artOpen, color: hexRgb(colorOf(order[k])), active: !intro,
    ...(SLOT && order[k] !== 'doom' ? { anchor: [SLOT.x, SLOT.y], scale: SLOT.s, openAnchor: SLOT.open } : deskC ? { anchor: [deskC.x, deskC.y], scale: deskC.s } : {}) });

  POW.frame(dt);
  if (deskC) { heroCap.style.transform = `translate3d(${deskC.x.toFixed(1)}px,${(deskC.y + deskC.s * .5).toFixed(1)}px,0) translateX(-50%)`; heroCap.classList.toggle('off', intro || artOpen > .05 || dist > .28 || !!hands); }
  // hover a station in the 3D world
  if (world && pickXY && now - pickT > 90) { pickT = now; const h = artOpen < .05 ? world.pick(pickXY[0], pickXY[1]) || (onHero(pickXY[0], pickXY[1]) ? 'hero' : null) : null; if (h !== hoverId) { hoverId = h; body.classList.toggle('pick', !!h); } }
}

/* ---------------- boot ---------------- */
body.classList.add('booting'); setTimeout(() => body.classList.remove('booting'), 4600);
measure();
addEventListener('resize', () => { measure(); fit(); fx?.resize(); world?.resize(); stage?.resize(); });
setIndex(0);
requestAnimationFrame(frame);
window.RTD5 = { go, setOrder, openArt, closeArt, get f() { return f; }, get order() { return order; }, get desk() { return deskC; }, hands: HANDS, world, stage,
  pow: POW.debug, powOpen(id) { closeArt(); go(order.indexOf(id), { immediate: true }); setTimeout(() => openArt(id), 60); } };
