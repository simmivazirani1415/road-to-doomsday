// ROAD TO DOOMSDAY v5: one line through the multiverse, in 3D.
// The page scroll is only a position on the line: f = 0 is the first stop, f = N-1 is Doomsday, f < 0 is the intro.
// Layers, back to front: space (fx.js) · portal clips · the 3D timeline (world.js) · the hero artifact (artifact.js) · the UI.
import Lenis from 'lenis';
import { TITLES, UNIVERSES, DOOM, RELEASE_ORDER, STORY_ORDER, byId, uniById, watchUrl } from './data.js';
import { SYMBOLS, SYMBOL_NAMES } from './symbols.js';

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
let DESK = null; // desktop: the hero artifact floats just right of the current station, clear of its glow
function measure() {
  VW = innerWidth; VH = innerHeight;
  const sr = VW < 860 ? $('#artSlot').getBoundingClientRect() : null;
  if (VW >= 860) {
    const sx = VW * .62, gap = Math.max(64, VW * .045), sc0 = Math.min(VH * .46, VW * .34);
    const s = Math.max(180, Math.min(sc0, (VW - 32 - sx - gap) / .92)); // the object fills about 92% of its size box
    DESK = { x: sx + gap + s * .46, y: VH * .55 - Math.min(VH * .07, 56), s };
  } else DESK = null;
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
let goK = -1; // where the last go() is heading, so repeated gestures stack up instead of re-aiming at the same stop
const here = () => (snapping ? goK : f < -.5 ? -1 : Math.round(f));
function go(k, opts = {}) {
  k = clamp(Math.round(k), 0, N - 1); const dist = Math.abs(k - f); goK = k;
  snapping = true; closeArt();
  lenis.scrollTo(yOf(k), { duration: REDUCED ? 0 : Math.min(2.8, 1 + dist * .2), easing: (t) => 1 - Math.pow(1 - t, 3.2), immediate: !!opts.immediate || REDUCED, force: true, onComplete: () => { snapping = false; } });
  if (opts.immediate || REDUCED) snapping = false;
}
function toIntro() { goK = -1; snapping = true; closeArt(); lenis.scrollTo(0, { duration: 1.6, force: true, onComplete: () => { snapping = false; } }); }

/* ---------------- the current stop ---------------- */
const body = document.body, stopEl = $('#stop'), sBody = $('#sBody');
const S = { sym: $('#sSym'), idx: $('#sIdx'), date: $('#sDate'), uni: $('#sUni'), phase: $('#sPhase'), title: $('#sTitle'), symName: $('#sSymName'), happens: $('#sHappens'), why: $('#sWhy'), cast: $('#sCast'), watch: $('#watchBtn'), add: $('#addBtn') };
const G = { stop: $('#gStop'), now: $('#gNow'), next: $('#gNext'), ev: $('#gEvent') };
let curId = order[0];
function renderStop(id) {
  const t = byId[id], k = order.indexOf(id), u = uniById[t.u];
  curId = id; body.style.setProperty('--c', colorOf(id));
  S.sym.innerHTML = thumb(id) + '<i class="wave"></i>';
  S.idx.textContent = `${String(k + 1).padStart(2, '0')} / ${N}`;
  S.date.textContent = fmtDate(t.released);
  S.uni.textContent = u ? u.name : '';
  S.phase.textContent = [t.phase, t.kind === 'series' ? 'Series' : null, orderName === 'story' ? t.storyWhen : null].filter(Boolean).join(' · ');
  scramble(S.title, t.t);
  S.symName.textContent = artName(id); $('#slotName').textContent = artName(id) || t.t;
  S.happens.textContent = t.happens;
  S.why.textContent = t.why;
  const cast = (t.cast || []).slice().sort((a, b) => (b[2] ? 1 : 0) - (a[2] ? 1 : 0)).slice(0, 4);
  S.cast.innerHTML = cast.map(([role, actor, d, as]) => `<span class="${d ? 'd' : ''}" title="${d ? 'Returns in Avengers: Doomsday' + (as ? ' as ' + as : '') : ''}">${actor}<i>${role}</i>${d && as && as !== role && as.length <= 18 ? `<b>→ ${as}</b>` : ''}</span>`).join('') + (cast.some((c) => c[2]) ? '<em>Back in Doomsday</em>' : '');
  S.watch.href = watchUrl(t); S.watch.hidden = id === 'doom';
  syncAdd();
  fit();
  stopEl.classList.remove('swap'); void stopEl.offsetWidth; stopEl.classList.add('swap');
  G.stop.textContent = `Stop ${String(k + 1).padStart(2, '0')} / ${N}`;
  G.now.innerHTML = `<b>${t.t}</b> · ${t.y} · ${orderName === 'release' ? 'Release order' : 'Story order: ' + (t.storyWhen || '')}`;
  const nx = order[k + 1];
  G.next.innerHTML = nx ? `Next → <b>${SHORT[nx] || byId[nx].t}</b> (${byId[nx].y})` : 'Every line ends here';
  $$('#railKey span').forEach((l) => l.classList.toggle('on', l.dataset.u === t.u));
}
function fit() { // shrink the stop's type a little when its text would not fit between the guide and the rail
  let s = 1; stopEl.style.setProperty('--fit', 1);
  // phones: the text column is stretched, so measure where its last row ends (offsets ignore the swap animation)
  const over = VW < 860 ? () => { const l = sBody.lastElementChild; return sBody.offsetTop + l.offsetTop + l.offsetHeight > stopEl.clientHeight - 4; } : () => sBody.offsetHeight > stopEl.clientHeight - 4;
  for (let i = 0; i < 6 && over(); i++) { s -= .055; stopEl.style.setProperty('--fit', s.toFixed(3)); }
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
function openArt(id = curId) {
  const t = byId[id]; art.style.setProperty('--c', colorOf(id));
  $('#artKick').textContent = `Legacy artifact · ${t.t} (${t.y})`;
  $('#artName').textContent = artName(id) || t.t;
  $('#artNote').textContent = (META[id] && META[id].caption) || t.happens;
  $('#artSym').innerHTML = stage ? '' : sym(id);
  art.hidden = false; art.classList.remove('in'); void art.offsetWidth; art.classList.add('in'); $('#artClose').focus({ preventScroll: true });
  if (SLOT) { const top = $('.art-cap').getBoundingClientRect().top; SLOT.open = [VW / 2, Math.max(VH * .2, top / 2 + 18)]; } // phones: float above the caption
  artWant = 1; body.classList.add('art-open'); stage?.burst(); fx?.burst(colorOf(id)); lenis.stop();
}
function closeArt() { if (art.hidden) return; art.hidden = true; artWant = 0; body.classList.remove('art-open'); lenis.start(); }
$('#artBtn').addEventListener('click', () => openArt());
$('#slotHit').addEventListener('click', () => openArt());
$('#artClose').addEventListener('click', closeArt);
art.addEventListener('click', (e) => { if (e.target === art) closeArt(); });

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
const UI = 'button,a,input,.stop,.hd,.guide,.rail,.finale,.intro,.art,.legend,.toast';
addEventListener('click', (e) => {
  if (!world || e.target.closest(UI)) return;
  const id = world.pick(e.clientX, e.clientY); if (id && order.includes(id)) go(order.indexOf(id));
});

/* ---------------- keys, intro, brand ---------------- */
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input,textarea')) return;
  if (e.key === 'Escape') { closeArt(); return; }
  if (!art.hidden) return;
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

/* ---------------- hand control: point, pinch, grab, swipe, fist, palm, thumbs up ---------------- */
const handsBtn = $('#handsBtn'), cursor = $('#handCursor'), legend = $('#legend'); let hands = null, grab = null, swT;
const legendRows = $$('.legend [data-g]');
function handsOff() {
  hands.stop(); hands = null; grab = null; touching = false; handsBtn.setAttribute('aria-pressed', 'false'); cursor.className = 'hand-cursor';
  $('#cam').classList.remove('on'); legend.classList.remove('on'); handsBtn.querySelector('.lbl').textContent = 'Hand control';
  body.classList.remove('hands-on'); fit();
  $$('.st.hot').forEach((x) => x.classList.remove('hot'));
}
const pressable = (x, y) => document.elementFromPoint(x, y)?.closest('button:not(#handsBtn),#brand');
const stopId = () => order[clamp(here(), 0, N - 1)];
const HANDS = {
  // pinch and release: press the button under the cursor, else fly to the station you aim at, else the next stop
  onPinch(x, y) {
    const el = pressable(x, y); if (el) { el.click(); return; }
    if (!art.hidden) return;
    const wid = world?.pick(x, y); if (wid && order.includes(wid)) { go(order.indexOf(wid)); return; }
    const k = here(); go(k < 0 ? 0 : k + 1);
  },
  // pinch and drag: in the viewer it turns the artifact, otherwise it scrubs the line (pull left = forward in time)
  onGrabStart() {
    if (!art.hidden) grab = { kind: 'turn', p0: [pointer[0], pointer[1]] };
    else { grab = { kind: 'scrub', f0: snapping ? goK : f, t: f }; touching = true; snapping = false; }
    cursor.classList.add('grab');
  },
  onGrab(dx, dy) {
    if (!grab) return;
    if (grab.kind === 'turn') { pointer[0] = clamp(grab.p0[0] + dx / (VW * .25), -1, 1); pointer[1] = clamp(grab.p0[1] - dy / (VH * .25), -1, 1); return; }
    grab.t = clamp(grab.f0 - dx / (VW * .12), -1.15, N - 1);
    lenis.scrollTo(Math.max(0, yOf(grab.t)), { lerp: .2, force: true }); lastScrollAt = performance.now();
  },
  onGrabEnd() {
    const g = grab; grab = null; cursor.classList.remove('grab'); if (!g || g.kind !== 'scrub') return;
    touching = false; if (g.t < -.5) toIntro(); else go(Math.round(g.t));
  },
  // swipe: left = next, right = previous (the line moves the way your hand does)
  onSwipe(dir) {
    const k = here();
    if (dir < 0) go(k < 0 ? 0 : k + 1); else if (k <= 0) { if (f >= -.5) toIntro(); } else go(k - 1);
    cursor.classList.remove('sw-l', 'sw-r'); void cursor.offsetWidth; cursor.classList.add(dir < 0 ? 'sw-l' : 'sw-r');
    clearTimeout(swT); swT = setTimeout(() => cursor.classList.remove('sw-l', 'sw-r'), 500);
  },
  // fist: back. Returning false stops the hold from repeating (viewer closed, or nothing further back)
  onBack() {
    if (!art.hidden) { closeArt(); return false; }
    const k = here(); if (k <= 0) { if (f >= -.5) toIntro(); return false; }
    go(k - 1); return true;
  },
  onPalm() { if (f >= -.5 && art.hidden) openArt(stopId()); },
  onThumb() {
    if (f < -.5) return; const id = stopId();
    if (id === 'doom') toast('Doomsday is where every path ends.');
    else if (path.has(id)) toast(`${byId[id].t} is already in your path.`);
    else toggleAdd(id);
  },
  onCursor(x, y, prog, pinching, close, dragging) {
    cursor.classList.add('on'); cursor.style.transform = `translate3d(${x}px,${y}px,0)`;
    cursor.style.setProperty('--p', prog.toFixed(3)); cursor.style.setProperty('--k', (close || 0).toFixed(3));
    cursor.classList.toggle('pinch', pinching && !dragging);
    if (art.hidden) { pointer[0] = x / VW * 2 - 1; pointer[1] = -(y / VH * 2 - 1); } // in the viewer only a grab turns the artifact
    $$('.st.hot').forEach((s) => s.classList.remove('hot')); document.elementFromPoint(x, y)?.closest('.st')?.classList.add('hot');
  },
  onPose(p) {
    cursor.classList.toggle('idle', !p); cursor.classList.toggle('fist', p === 'fist');
    legendRows.forEach((r) => r.classList.toggle('live', !!p && r.dataset.g.split(' ').includes(p)));
  },
  onFire(type) {
    const g = { pinch: 'pinch', grabstart: 'drag', swipe: 'swipe', back: 'fist', palm: 'palm', thumb: 'thumb' }[type];
    if (g) legend.querySelector(`[data-g~="${g}"]`)?.classList.add('done');
  },
};
handsBtn.addEventListener('click', async () => {
  if (hands) { handsOff(); return; }
  if (handsBtn.dataset.busy) return; handsBtn.dataset.busy = '1';
  handsBtn.querySelector('.lbl').textContent = 'Starting camera…';
  try {
    const mod = await import('./hands.js');
    hands = await mod.startHands({ video: $('#video'), canvas: $('#camCanvas'), label: $('#gestureName'), ...HANDS });
    handsBtn.setAttribute('aria-pressed', 'true'); handsBtn.querySelector('.lbl').textContent = 'Hands on'; $('#cam').classList.add('on'); legend.classList.add('on');
    body.classList.add('hands-on'); fit();
    legendRows.forEach((r) => r.classList.remove('done'));
    toast('Hand control is on. Point to aim, pinch to go, pinch and drag to scrub, swipe to step, hold a fist to go back, hold a flat palm to inspect, thumbs up to save.');
  } catch (err) {
    hands = null; handsBtn.querySelector('.lbl').textContent = 'Hand control';
    toast('The camera is not available here' + (err && err.name ? ` (${err.name})` : '') + '. Mouse, touch and keys work everywhere.');
  } finally { delete handsBtn.dataset.busy; }
});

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
  const speed = clamp(vel / 2.5, -1, 1), doom = Math.pow(sstep(N - 7, N - 1, fc), 1.2);
  const c1 = hexRgb(colorOf(order[lo])), c2 = hexRgb(colorOf(order[Math.min(N - 1, lo + 1)]));
  fx?.frame(dt, { f: fc, speed, color: c1, color2: c2, mix: frac, doom, active: !intro, clip: shown ? ca : 0 });
  world?.frame(dt, { f, speed, active: !intro, pointer, clip: shown ? ca : 0, focus: artOpen, hideCur: stage ? 1 : 0 });
  stage?.frame(dt, { a: order[lo], b: order[Math.min(N - 1, lo + 1)], mix: frac, dir: vel < -.02 ? -1 : 1, pointer, open: artOpen, color: hexRgb(colorOf(order[k])), active: !intro,
    ...(SLOT && order[k] !== 'doom' ? { anchor: [SLOT.x, SLOT.y], scale: SLOT.s, openAnchor: SLOT.open } : DESK ? { anchor: [DESK.x, DESK.y], scale: DESK.s } : {}) });

  // hover a station in the 3D world
  if (world && pickXY && now - pickT > 90) { pickT = now; const h = artOpen < .05 ? world.pick(pickXY[0], pickXY[1]) : null; if (h !== hoverId) { hoverId = h; body.classList.toggle('pick', !!h); } }
}

/* ---------------- boot ---------------- */
body.classList.add('booting'); setTimeout(() => body.classList.remove('booting'), 4600);
scramble($('.intro .title span'), $('.intro .title span').textContent);
measure();
addEventListener('resize', () => { measure(); fit(); fx?.resize(); world?.resize(); stage?.resize(); });
setIndex(0);
requestAnimationFrame(frame);
window.RTD5 = { go, setOrder, openArt, closeArt, get f() { return f; }, get order() { return order; }, world, stage };
