// ROAD TO DOOMSDAY v5: one line through the multiverse.
// The page scroll is only a position on the line: f = 0 is the first stop, f = N-1 is Doomsday.
// Everything on screen is fixed and redrawn from f, so the whole site moves as one smooth camera.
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
const sym = (id) => SYMBOLS[id] || '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="32" cy="32" r="20"/></svg>';
const colorOf = (id) => (id === 'doom' ? DOOM.color : (uniById[byId[id].u] || {}).color || DOOM.color);
const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/* ---------------- effects layer (optional: the site works without it) ---------------- */
let fx = null;
try { const m = await import('./fx.js'); fx = m.createFX($('#fx'), { reducedMotion: REDUCED }); } catch (e) { console.warn('fx unavailable', e); }

/* ---------------- order + layout ---------------- */
let order = RELEASE_ORDER.slice(), orderName = 'release';
let N = order.length;
const lanesSorted = UNIVERSES.slice().sort((a, b) => a.lane - b.lane);
const rowOf = Object.fromEntries(lanesSorted.map((u, i) => [u.id, i]));
let GAP = 132, LANE = 30, PAD = 220, INTRO = 0, STEP = 0, VW = innerWidth, VH = innerHeight;
const pos = {}; // id -> {x, y, k}

const lanesEl = $('#lanes'), track = $('#track'), linesSvg = $('#lines'), stationsEl = $('#stations');
lanesEl.innerHTML = lanesSorted.map((u) => `<div class="lane" data-u="${u.id}" style="--lc:${u.color}"><i></i><span>${u.name}</span></div>`).join('');
const train = document.createElement('div'); train.className = 'train'; stationsEl.append(train);
const stEls = {};
TITLES.forEach((t) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'st' + (t.essential ? ' ess' : '') + (t.id === 'doom' ? ' term' : '');
  b.style.setProperty('--sc', colorOf(t.id)); b.dataset.id = t.id;
  b.setAttribute('aria-label', `${t.t} (${t.y})`);
  b.innerHTML = sym(t.id) + `<span class="lbl">${SHORT[t.id] || t.t}<small>${t.y}</small></span>`;
  b.addEventListener('click', () => go(order.indexOf(t.id)));
  stationsEl.append(b); stEls[t.id] = b;
});

function measure() {
  VW = innerWidth; VH = innerHeight;
  const small = VW < 860;
  LANE = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lane')) || (small ? 24 : 30); GAP = small ? 92 : Math.max(118, Math.min(150, VW / 11)); PAD = small ? 60 : 230;
  INTRO = VH * .9; STEP = VH * (small ? .7 : .8);
  $('#scroller').style.height = (INTRO + (N - 1) * STEP + VH) + 'px';
  layout();
}
function layout() {
  N = order.length;
  order.forEach((id, k) => { pos[id] = { k, x: PAD + k * GAP, y: (rowOf[id === 'doom' ? 'u616' : byId[id].u] + .5) * LANE }; });
  const W = PAD + (N - 1) * GAP + 160, H = LANE * lanesSorted.length;
  linesSvg.setAttribute('width', W); linesSvg.setAttribute('height', H); linesSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  // one line per universe, through its stops in the current order, ending at Doomsday
  const end = pos.doom; let dim = '', lit = '';
  // the main MCU line is drawn last, so lines that merge into it on the way to Doomsday run underneath
  lanesSorted.slice().sort((a, b) => (a.id === 'u616') - (b.id === 'u616')).forEach((u) => {
    const ids = order.filter((id) => id !== 'doom' && byId[id].u === u.id); if (!ids.length) return;
    let d = `M${pos[ids[0]].x - 26},${pos[ids[0]].y}`; ids.forEach((id) => { d += ` L${pos[id].x},${pos[id].y}`; });
    const last = pos[ids[ids.length - 1]];
    if (last.y === end.y) d += ` L${end.x},${end.y}`;
    else { const mx = last.x + Math.max(60, (end.x - last.x) * .5); d += ` L${mx - 40},${last.y} C${mx},${last.y} ${mx},${end.y} ${mx + 40},${end.y} L${end.x},${end.y}`; }
    dim += `<path class="ln" stroke="${u.color}" style="color:${u.color}" d="${d}"/>`;
  });
  // crossovers: dashed bridges between lines
  TITLES.forEach((t) => (t.joins || []).forEach((j) => {
    const a = pos[t.id], b = pos[j.to]; if (!a || !b) return;
    const dx = (b.x - a.x) * .5;
    dim += `<path class="jn" stroke="${colorOf(j.to)}" d="M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}"><title>${t.t} → ${byId[j.to].t}: ${j.note}</title></path>`;
  }));
  lit = dim.replace(/class="ln"/g, 'class="ln lit"').replace(/class="jn"/g, 'class="jn lit"');
  linesSvg.innerHTML = `<defs><clipPath id="litClip"><rect id="litRect" x="0" y="-20" width="0" height="${H + 40}"/></clipPath></defs><g>${dim}</g><g clip-path="url(#litClip)">${lit}</g>`;
  const lastRow = lanesSorted.length - 1;
  order.forEach((id) => { const p = pos[id]; stEls[id].style.transform = `translate3d(${p.x}px,${p.y}px,0)`; stEls[id].dataset.k = p.k; stEls[id].style.setProperty('--k', p.k); stEls[id].classList.toggle('up', id !== 'doom' && rowOf[byId[id].u] === lastRow); });
  litRect = $('#litRect');
  lastIdx = -1;
}
let litRect = null;

/* ---------------- smooth scroll ---------------- */
const lenis = new Lenis({ lerp: REDUCED ? 1 : .085, wheelMultiplier: .85, smoothWheel: !REDUCED });
let lastScrollAt = 0, snapping = false, touching = false;
lenis.on('scroll', () => { if (!snapping) lastScrollAt = performance.now(); });
addEventListener('touchstart', () => { touching = true; }, { passive: true });
addEventListener('touchend', () => { touching = false; lastScrollAt = performance.now(); }, { passive: true });
const yOf = (k) => INTRO + k * STEP;
function go(k, opts = {}) {
  k = clamp(Math.round(k), 0, N - 1); const dist = Math.abs(k - f);
  snapping = true; closeArt();
  lenis.scrollTo(yOf(k), { duration: REDUCED ? 0 : Math.min(2.6, .9 + dist * .18), easing: (t) => 1 - Math.pow(1 - t, 3.2), immediate: !!opts.immediate || REDUCED, force: true, onComplete: () => { snapping = false; } });
  if (opts.immediate || REDUCED) snapping = false;
}
function toIntro() { snapping = true; lenis.scrollTo(0, { duration: 1.4, force: true, onComplete: () => { snapping = false; } }); }

/* ---------------- the current stop ---------------- */
const body = document.body, stopEl = $('#stop');
const S = { sym: $('#sSym'), idx: $('#sIdx'), date: $('#sDate'), uni: $('#sUni'), phase: $('#sPhase'), title: $('#sTitle'), symName: $('#sSymName'), happens: $('#sHappens'), why: $('#sWhy'), cast: $('#sCast'), watch: $('#watchBtn'), add: $('#addBtn') };
const G = { stop: $('#gStop'), now: $('#gNow'), next: $('#gNext') };
let curId = order[0];
function renderStop(id) {
  const t = byId[id], k = order.indexOf(id), u = uniById[t.u];
  curId = id; body.style.setProperty('--c', colorOf(id));
  S.sym.innerHTML = sym(id) + '<i class="wave"></i>';
  S.idx.textContent = `${String(k + 1).padStart(2, '0')} / ${N}`;
  S.date.textContent = fmtDate(t.released);
  S.uni.textContent = u ? u.name : '';
  S.phase.textContent = [t.phase, t.kind === 'series' ? 'Series' : null, orderName === 'story' ? t.storyWhen : null].filter(Boolean).join(' · ');
  scramble(S.title, t.t);
  S.symName.textContent = SYMBOL_NAMES[id] || '';
  S.happens.textContent = t.happens;
  S.why.textContent = t.why;
  const cast = (t.cast || []).slice().sort((a, b) => (b[2] ? 1 : 0) - (a[2] ? 1 : 0)).slice(0, 4);
  S.cast.innerHTML = cast.map(([role, actor, d, as]) => `<span class="${d ? 'd' : ''}" title="${d ? 'Returns in Avengers: Doomsday' + (as ? ' as ' + as : '') : ''}">${actor}<i>${role}</i>${d && as && as !== role ? `<b>→ ${as}</b>` : ''}</span>`).join('') + (cast.some((c) => c[2]) ? '<em>Back in Doomsday</em>' : '');
  S.watch.href = watchUrl(t); S.watch.hidden = id === 'doom';
  syncAdd();
  fit();
  stopEl.classList.remove('swap'); void stopEl.offsetWidth; stopEl.classList.add('swap');
  // guide line: where you are, what comes next
  G.stop.textContent = `Stop ${String(k + 1).padStart(2, '0')} / ${N}`;
  G.now.innerHTML = `<b>${t.t}</b> · ${t.y} · ${orderName === 'release' ? 'Release order' : 'Story order: ' + (t.storyWhen || '')}`;
  const nx = order[k + 1];
  G.next.innerHTML = nx ? `Next → <b>${SHORT[nx] || byId[nx].t}</b> (${byId[nx].y})` : 'Every line ends here';
  $$('.lane').forEach((l) => l.classList.toggle('on', l.dataset.u === t.u));
  mark.innerHTML = sym(id);
}
const mark = $('#mark'), sBody = $('#sBody');
// shrink the stop's type a little when its text would not fit between the guide and the map
function fit() {
  let s = 1; stopEl.style.setProperty('--fit', 1);
  if (VW < 860) return;
  for (let i = 0; i < 6 && sBody.offsetHeight > stopEl.clientHeight - 4; i++) { s -= .055; stopEl.style.setProperty('--fit', s.toFixed(3)); }
}
const GLYPHS = 'ΔΣΨΩ#%&/\\<>[]{}=+*01ABDEFGHKMNRSTVXZ';
function scramble(el, text) {
  cancelAnimationFrame(el._scr || 0); el.setAttribute('aria-label', text); el.textContent = text; // final text first, so fit() measures it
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
  order.forEach((id, j) => { const el = stEls[id]; el.classList.toggle('on', j === k); el.classList.toggle('past', j < k); el.classList.toggle('future', j > k); el.classList.toggle('near', Math.abs(j - k) === 1); });
  renderStop(order[k]);
  body.classList.toggle('at-end', order[k] === 'doom');
  if (order[k] === 'doom') renderPath();
}

/* ---------------- clip backdrops: the portal clips play as you pass through their stop ---------------- */
const CLIP_FOR = { av: 'T01', cw: 'T02', iw: 'T03', eg: 'T04', lk1: 'T05', wi: 'T06', nwh: 'T07', mom: 'T08', dw: 'T09', ff: 'T10' };
const clipsEl = $('#clips'), clipEls = {}, HALF_F = 1 / 96; let clipOn = null;
function clip(id) {
  if (!CLIP_FOR[id]) return null;
  if (!clipEls[id]) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disableRemotePlayback = true; v.setAttribute('aria-hidden', 'true');
    const c = { v, ready: false, url: '', want: -1, sm: -1, dead: false }; const src = `./media/${CLIP_FOR[id]}.mp4`;
    v.addEventListener('loadeddata', () => { c.ready = true; });
    v.addEventListener('seeked', () => { if (!c.dead && c.want >= 0 && Math.abs(v.currentTime - c.want) > HALF_F) v.currentTime = c.want; });
    fetch(src).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((bl) => { if (c.dead) return; c.url = URL.createObjectURL(bl); v.src = c.url; }).catch(() => { if (!c.dead) v.src = src; });
    v.addEventListener('error', () => { if (c.dead) return; if (v.src.startsWith('blob:')) v.src = src; else c.broken = true; });
    clipsEl.append(v); clipEls[id] = c;
  }
  return clipEls[id].broken ? null : clipEls[id];
}
function retire(id) { const c = clipEls[id]; if (!c || c === clipOn) return; c.dead = true; c.v.removeAttribute('src'); c.v.load(); c.v.remove(); if (c.url) URL.revokeObjectURL(c.url); delete clipEls[id]; }
function warm() { // at most 4 decoders: one behind, here, two ahead; only while no clip is on screen
  if (clipOn) return; const k = clamp(Math.round(f), 0, N - 1); const keep = new Set();
  for (let j = k - 1; j <= k + 2; j++) if (order[j] && CLIP_FOR[order[j]]) keep.add(order[j]);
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

/* ---------------- my path ---------------- */
const KEY = 'rtd5-path'; const path = new Set(JSON.parse(localStorage.getItem(KEY) || '[]').filter((id) => byId[id]));
const savePath = () => { localStorage.setItem(KEY, JSON.stringify([...path])); $('#pathCount').textContent = path.size; };
function syncAdd() { const on = path.has(curId); S.add.setAttribute('aria-pressed', on); S.add.textContent = on ? '✓ In my path' : '+ Add to my path'; S.add.hidden = curId === 'doom'; }
function toggleAdd(id = curId) { if (id === 'doom') return; if (path.has(id)) path.delete(id); else { path.add(id); toast(`Added ${byId[id].t} to your path.`); } savePath(); syncAdd(); }
S.add.addEventListener('click', () => toggleAdd());
function renderPath() {
  const ids = order.filter((id) => path.has(id));
  $('#pathList').innerHTML = ids.length ? ids.map((id) => `<li>${sym(id)}<span>${SHORT[id] || byId[id].t}</span><small>${byId[id].y}</small></li>`).join('') : '<li class="empty">Empty for now. Add the essentials, or ride back and add stops as you go.</li>';
  $('#pathN').textContent = ids.length ? `· ${ids.length} stop${ids.length > 1 ? 's' : ''} · ${orderName} order` : '';
  const d = byId.doom; $('#finLede').textContent = [d.happens, d.why].filter(Boolean).join(' ');
}
$('#essBtn').addEventListener('click', () => { TITLES.forEach((t) => { if (t.essential && t.id !== 'doom') path.add(t.id); }); savePath(); renderPath(); toast('The essentials are in your path.'); });
$('#copyBtn').addEventListener('click', async () => { const ids = order.filter((id) => path.has(id)); const txt = 'My Road to Doomsday (' + (orderName === 'release' ? 'release' : 'story') + ' order):\n' + ids.map((id, i) => `${i + 1}. ${byId[id].t} (${byId[id].y})`).join('\n') + '\n→ Avengers: Doomsday, December 18, 2026'; try { await navigator.clipboard.writeText(txt); toast('Copied your path.'); } catch { toast('Copy is blocked here; select the list instead.'); } });
$('#againBtn').addEventListener('click', () => go(0));
$('#pathBtn').addEventListener('click', () => go(N - 1));
savePath();

/* ---------------- artifact viewer ---------------- */
const ART = { im: 'a-ironman', av: 'a-avengers', cw: 'a-civilwar', iw: 'a-infinitywar', eg: 'a-endgame', lk1: 'a-loki1', lk2: 'a-loki2', wi: 'a-whatif', nwh: 'a-nowayhome', mom: 'a-multiverse', tb: 'a-thunderbolts', xm: 'a-xmen', dofp: 'a-dofp', lo: 'a-logan', dw: 'a-deadpool', ff: 'a-fantastic4', sm: 'a-spiderman', asm: 'a-amazing', doom: 'a-doom' };
const ART_READY = new Set([]); // renders that exist in media/artifacts (filled in as they arrive from the video agent)
const art = $('#art'), artVideo = $('#artVideo');
function openArt(id = curId) {
  const t = byId[id]; art.style.setProperty('--c', colorOf(id));
  $('#artKick').textContent = `Legacy symbol · ${t.t} (${t.y})`;
  $('#artName').textContent = SYMBOL_NAMES[id] || t.t;
  $('#artNote').textContent = t.happens;
  $('#artSym').innerHTML = sym(id);
  artVideo.classList.remove('ok'); artVideo.removeAttribute('src');
  if (ART_READY.has(id)) { artVideo.src = `./media/artifacts/${ART[id]}.mp4`; artVideo.oncanplay = () => { artVideo.classList.add('ok'); artVideo.play().catch(() => {}); }; }
  art.hidden = false; art.classList.remove('in'); void art.offsetWidth; art.classList.add('in'); $('#artClose').focus({ preventScroll: true });
  fx?.burst(colorOf(id)); lenis.stop();
}
function closeArt() { if (art.hidden) return; art.hidden = true; artVideo.pause(); artVideo.removeAttribute('src'); lenis.start(); }
$('#artBtn').addEventListener('click', () => openArt());
$('#artClose').addEventListener('click', closeArt);
art.addEventListener('click', (e) => { if (e.target === art) closeArt(); });

/* ---------------- order toggle ---------------- */
$$('.order button').forEach((b) => b.addEventListener('click', () => setOrder(b.dataset.order)));
function setOrder(name) {
  if (name === orderName) return; const keepId = curId; orderName = name;
  order = (name === 'story' ? STORY_ORDER : RELEASE_ORDER).slice();
  $$('.order button').forEach((b) => b.setAttribute('aria-checked', b.dataset.order === name));
  fx?.glitch(650); flash();
  layout(); const k = order.indexOf(keepId);
  if (f >= -.5) { go(k, { immediate: true }); f = k; }
  toast(name === 'story' ? 'Story order: the line now follows when each story happens.' : 'Release order: the line follows when each title came out.');
}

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

/* ---------------- hand control (the live site's gestures) ---------------- */
const handsBtn = $('#handsBtn'), cursor = $('#handCursor'), legend = $('#legend'); let hands = null;
function handsOff() { hands.stop(); hands = null; handsBtn.setAttribute('aria-pressed', 'false'); cursor.classList.remove('on'); $('#cam').classList.remove('on'); legend.classList.remove('on'); handsBtn.querySelector('.lbl').textContent = 'Hand control'; }
handsBtn.addEventListener('click', async () => {
  if (hands) { handsOff(); return; }
  handsBtn.querySelector('.lbl').textContent = 'Starting camera…';
  try {
    const mod = await import('./hands.js');
    hands = await mod.startHands({
      video: $('#video'), canvas: $('#camCanvas'), label: $('#gestureName'),
      onPinch(x, y) { const st = document.elementFromPoint(x, y)?.closest('.st'); if (st) go(order.indexOf(st.dataset.id)); else if (f < -.5) go(0); else go(Math.round(f) + 1); },
      onWave() { if (f >= -.5) openArt(); },
      onPlay() { if (f >= -.5) toggleAdd(); },
      onBack() { if (!art.hidden) closeArt(); else if (Math.round(f) <= 0) toIntro(); else go(Math.round(f) - 1); },
      onCursor(x, y, prog, pinching) { cursor.classList.add('on'); cursor.style.transform = `translate3d(${x}px,${y}px,0)`; cursor.style.setProperty('--p', prog.toFixed(3)); cursor.classList.toggle('pinch', pinching);
        $$('.st.hot').forEach((s) => s.classList.remove('hot')); document.elementFromPoint(x, y)?.closest('.st')?.classList.add('hot'); },
      onPose(p) { $$('.legend div').forEach((r, i) => r.classList.toggle('live', (p === 'pinch' && i === 0) || (p === 'palm' && (i === 1 || i === 2)) || (p === 'vee' && i === 3))); },
    });
    handsBtn.setAttribute('aria-pressed', 'true'); handsBtn.querySelector('.lbl').textContent = 'Hands on'; $('#cam').classList.add('on'); legend.classList.add('on');
    toast('Hand control is on. Pinch for the next stop (or point at one first), hold an open palm to go back, wave to see the artifact, two fingers to add it to your path.');
  } catch (err) {
    hands = null; handsBtn.querySelector('.lbl').textContent = 'Hand control';
    toast('The camera is not available here' + (err && err.name ? ` (${err.name})` : '') + '. Mouse, touch and keys work everywhere.');
  }
});

/* ---------------- the frame loop ---------------- */
let f = -1, fPrev = -1, vel = 0, arrived = -1, parkT = 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  lenis.raf(now);
  const y = lenis.scroll ?? scrollY;
  f = (y - INTRO) / STEP;
  const fc = clamp(f, 0, N - 1), k = Math.round(fc), frac = fc - Math.floor(fc);
  vel += ((dt > 0 ? (fc - fPrev) / dt : 0) - vel) * (1 - Math.pow(.002, dt)); fPrev = fc;
  const intro = f < -.45;
  body.classList.toggle('is-intro', intro);

  // snap to the nearest stop once the wheel or finger lets go
  if (!snapping && !touching && !intro && now - lastScrollAt > 170 && Math.abs(fc - k) > .004 && f > -.6) go(k);
  if (!snapping && !touching && f < 0 && f > -.6 && now - lastScrollAt > 170) go(0);
  else if (!snapping && !touching && f <= -.6 && y > 2 && now - lastScrollAt > 170) toIntro(); // a half-scrolled intro settles back

  // map pans so the train sits at ~38% of the screen
  const a = order[Math.floor(fc)], b = order[Math.min(N - 1, Math.floor(fc) + 1)];
  const pa = pos[a], pb = pos[b] || pa; const tx = pa.x + (pb.x - pa.x) * frac, ty = pa.y + (pb.y - pa.y) * frac;
  const anchor = VW * (VW < 860 ? .5 : .42);
  track.style.transform = `translate3d(${(anchor - tx).toFixed(1)}px,0,0)`;
  train.style.transform = `translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0)`;
  if (litRect) litRect.setAttribute('width', (tx + 1).toFixed(1));

  if (!intro) setIndex(k);
  stopEl.classList.toggle('travel', Math.abs(fc - k) > .28);
  if (!REDUCED) stopEl.style.setProperty('--v', clamp(vel / 3, -1, 1).toFixed(3));

  // arrival: a portal burst once per stop
  if (!intro && Math.abs(fc - k) < .03 && Math.abs(vel) < .4 && arrived !== k) { arrived = k; fx?.burst(colorOf(order[k])); stopEl.classList.remove('arrive'); void stopEl.offsetWidth; stopEl.classList.add('arrive'); }
  if (Math.abs(fc - k) > .3) arrived = -1;

  // backdrop clip for the nearest stop
  const id = order[k], dist = Math.abs(fc - k);
  parkT = Math.abs(vel) < .05 ? parkT + dt : 0;
  const drift = REDUCED ? 0 : Math.sin(parkT * .45) * .16 * sstep(0, 1.5, parkT);
  const ca = intro ? 0 : 1 - sstep(.18, .46, dist);
  const shown = showClip(id, clamp(.5 + (fc - k) * .9 + drift, .02, .98), ca, dt);
  body.classList.toggle('no-clip', !intro && !CLIP_FOR[id]);

  // effects layer
  if (fx) {
    const c1 = hexRgb(colorOf(order[Math.floor(fc)])), c2 = hexRgb(colorOf(order[Math.min(N - 1, Math.floor(fc) + 1)]));
    const doom = Math.pow(sstep(N - 7, N - 1, fc), 1.2);
    fx.frame(dt, { f: fc, speed: clamp(vel / 2.5, -1, 1), color: c1, color2: c2, mix: frac, doom, active: !intro, clip: shown ? ca : 0 });
  }
}

/* ---------------- boot ---------------- */
body.classList.add('booting'); setTimeout(() => body.classList.remove('booting'), 4600);
scramble($('.intro .title span'), $('.intro .title span').textContent);
measure();
addEventListener('resize', () => { measure(); fit(); fx?.resize(); });
setIndex(0);
requestAnimationFrame(frame);
window.RTD5 = { go, setOrder, openArt, get f() { return f; }, get order() { return order; } };
