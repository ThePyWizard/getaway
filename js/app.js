// Getaway: editor shell (rail · route panel · preview stage · chapter timeline) around the globe engine.
import { GlobeScene, HL_DEFAULTS } from './scene.js';
import { SpaceBackground, BACKGROUNDS, OVERLAY_STARS } from './backgrounds.js';
import { Overlay, loadFlag } from './overlay.js';
import { buildTimeline, PALETTE, FOVY_DEG, INTROS, OUTROS, legCamera } from './timeline.js';
import { findCountry, distanceKm, prepareFeature } from './geo.js';
import { exportMp4 } from './exporter.js';
import { MODES, MODE_ORDER, defaultMode, routeKey, fetchRoute, trackFor, trackKey, drawnKey, voyageMode } from './paths.js';
import { VoyageMap } from './draw.js';
import { loadPorts, searchPorts, nearestPort } from './ports.js';
import { globeThumb, mapSwatch } from './globethumb.js';
import { journeySample } from './sample-journey.js';
import { getProject, saveProject, addRender } from './projects.js';

import { SAMPLE_TRIP } from './sample-recap.js';
import { MAP_THEMES, themeOf, themeThumb, forStyle, ROUTE_PALETTES, ROUTE_SOLIDS, routePalette, LINE_STYLES, LABEL_STYLES, LABEL_FONTS, LABEL_DEFAULTS, LANDING_PULSES } from './themes.js';
import { drawLanding } from './overlay.js';
import { TITLE_ANIMS, drawTitleAnim, titleAnimFor } from './titles.js';
import { titleIdeas } from './titleideas.js';
import { parseGpx } from './gpx.js';
import { seaRoute, setWaterways } from './searoute.js';
import { parseMapsLink, looksLikeMapsLink, isShortMapsLink, MODE_VEHICLE } from './gmaps.js';
import { END_STATS, endStatsFor, endStatsSettle, drawEndStats } from './endstats.js';
import { VEHICLE_CATS, VEHICLES_LIST, VEHICLE, vehicleFor, thumbUrl } from './vehicles.js';
const DEFAULT_SETTINGS = {
  speed: 1, fps: 30, format: '1080x1920',
  showTitle: true, showDistance: true, showCountry: true, showStats: true, models3d: true,
  attribution: true, madeWith: true, watermark: '', style: 'recap', intro: 'classic', outro: 'classic', titleAnim: 'auto', endStats: 'auto',
  mapTheme: 'satellite', routeColor: 'auto', lineWidth: 1, highlight: true, lineStyle: 'line', labels: null, background: 'auto', pulse: 'shockwave',
};
const FORMATS = { '1080x1920': 'Story', '1080x1350': 'Feed', '1080x1080': 'Square', '1920x1080': 'Wide' };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const flagUrl = (cc, w = 40) => (cc ? `https://flagcdn.com/w${w}/${cc.toLowerCase()}.png` : '');
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const fmtKm = (km) => (km >= 1000 ? `${(km / 1000).toFixed(1).replace(/\.0$/, '')}k` : km >= 100 ? String(Math.round(km)) : km.toFixed(1));
const fmtInt = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, ' ');

// The editor opens one project (editor.html?p=<id>); projects are listed on home.html.
const PROJECT_ID = new URLSearchParams(location.search).get('p');
const project = PROJECT_ID ? getProject(PROJECT_ID) : null;
if (!project) location.replace('home.html');
const store = {
  load() {
    const trip = project?.trip?.stops ? project.trip : { title: '', stops: [] };
    if (trip.title === undefined) trip.title = '';
    return { trip, settings: { ...DEFAULT_SETTINGS, ...(project?.settings || {}) } };
  },
  save() {
    if (!project) return;
    project.trip = state.trip; project.settings = state.settings;
    project.name = $('tripName').value.trim() || 'Untitled trip';
    if (state.tl) project.stats = { km: state.tl.stats.km, duration: state.tl.duration, legs: state.tl.legs.length };
    if (!saveProject(project)) toast('Browser storage is full: delete old projects on the Home page');
  },
};

const state = { ...store.load(), tl: null, t: 0, playing: false, exporting: false, countries: null, countryByIso: new Map(), zoom: 1, chapters: [], chIdx: -1 };
let scene, overlay, octx, bctx;
const spaceBg = new SpaceBackground();
const ready = () => state.trip.stops.length >= 2;

function dims() { const [w, h] = state.settings.format.split('x').map(Number); return { W: w, H: h }; }
function fovy() { const { W, H } = dims(); return H >= W ? FOVY_DEG : 34; }
function overlayOpts() {
  const s = state.settings;
  return { vehicleLights: !!s.vehicleLights, showTitle: s.showTitle, showDistance: s.showDistance, showCountry: s.showCountry, showStats: s.showStats, attribution: s.attribution, watermark: (s.watermark || '').trim(), credit: themeOf(s.mapTheme).credit, ink: themeOf(s.mapTheme).ink, labels: labelOpts(), accent: accentColor(), overlayStars: OVERLAY_STARS.has(s.background || 'auto'), pulse: LANDING_PULSES.some((p) => p.id === s.pulse) ? s.pulse : 'shockwave' };
}
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 1900);
}

// ================= PANELS =================
function showPane(name) {
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === name));
  document.querySelectorAll('.rail-btn[data-panel]').forEach((b) => b.classList.toggle('active', b.dataset.panel === name));
  $('side').dataset.pane = name;
  if (name === 'camera') paintCamera();
  const wasCollapsed = $('app').classList.contains('collapsed');
  $('app').classList.remove('collapsed'); $('expandBtn').hidden = true;
  if (wasCollapsed) setTimeout(layout, 360);
  updateCoach();
}
function focusAdd() {
  showPane('route');
  const a = $('addbar'); a.classList.remove('pulse'); void a.offsetWidth; a.classList.add('pulse');
  $('search').focus();
}

// ================= LAYOUT =================
const isPhone = () => matchMedia('(max-width: 820px)').matches;
const PREVIEW_RES = () => (isPhone() ? 0.4 : 0.5); // lighter preview rendering on phones
// editor chrome is drawn at --ui zoom; popovers placed from viewport coordinates divide by it (--ui-scale)
const uiScale = () => (isPhone() ? 1 : +getComputedStyle(document.documentElement).getPropertyValue('--ui-scale') || 1);
const isFs = () => $('stageWrap').classList.contains('fs');
function layout() {
  const { W, H } = dims();
  const st = $('stage');
  const phone = isPhone(), fs = isFs();
  const fr = $('frame');
  fr.style.width = W + 'px'; fr.style.height = H + 'px';
  if (fs) {
    // full screen: the whole video, centred, as large as the screen allows
    const s = Math.max(0.05, Math.min(st.clientWidth / W, st.clientHeight / H));
    fr.style.transform = `translate(${(-W * s) / 2}px, ${(-H * s) / 2}px) scale(${s})`;
    fr.style.borderRadius = '0';
    fsResolution(s);
    updateCoach();
    return;
  }
  const availW = st.clientWidth - (phone ? 16 : 220), availH = st.clientHeight - 8;
  const s = Math.max(0.05, Math.min(availW / W, availH / H)) * (phone ? 1 : state.zoom);
  // pinned to the top edge like an editor canvas; zooming grows it downward/centred
  const y = !phone && state.zoom > 1 ? (-H * s) / 2 : -st.clientHeight / 2;
  fr.style.transform = `translate(${(-W * s) / 2}px, ${y}px) scale(${s})`;
  fr.style.borderRadius = `0 0 ${22 / s}px ${22 / s}px`;
  updateCoach();
}

// ================= FULL SCREEN PREVIEW =================
// render sharper when the frame is shown big, but never above full video resolution
function fsResolution(shown) {
  if (state.exporting || !scene) return;
  const want = isFs() ? Math.min(isPhone() ? 0.6 : 0.8, Math.max(PREVIEW_RES(), shown * devicePixelRatio)) : PREVIEW_RES();
  scene.setResolutionScale(+want.toFixed(2));
  if (!state.playing && state.tl) drawFrame(state.t, 0);
}
let fsIdleTimer = null;
function fsPoke() {
  const w = $('stageWrap');
  w.classList.remove('idle'); clearTimeout(fsIdleTimer);
  if (isFs()) fsIdleTimer = setTimeout(() => state.playing && w.classList.add('idle'), 2200);
}
function setFullscreen(on) {
  const w = $('stageWrap');
  if (on === isFs()) return;
  w.classList.toggle('fs', on);
  document.querySelector('#modeMenu')?.remove();
  if (on) {
    // real full screen where the browser allows it; otherwise the page-filling layout alone (iPhone)
    w.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    $('fsBtn').title = 'Exit full screen (F / Esc)';
  } else {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    $('fsBtn').title = 'Full screen (F)';
  }
  fsPoke();
  requestAnimationFrame(layout);
}
function bindFullscreen() {
  const w = $('stageWrap');
  $('fsBtn').addEventListener('click', (e) => { e.stopPropagation(); setFullscreen(!isFs()); });
  $('stage').addEventListener('dblclick', () => setFullscreen(!isFs()));
  // in full screen, a tap on the picture plays / pauses
  $('stage').addEventListener('click', () => { if (isFs()) { setPlaying(!state.playing); fsPoke(); } });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isFs()) setFullscreen(false); });
  ['pointermove', 'pointerdown'].forEach((ev) => w.addEventListener(ev, () => isFs() && fsPoke()));
}
function applyFormat() {
  const { W, H } = dims();
  const o = $('overlay');
  o.width = W; o.height = H; o.style.width = W + 'px'; o.style.height = H + 'px';
  const b = $('bgcanvas'); b.width = W; b.height = H; b.style.width = W + 'px'; b.style.height = H + 'px';
  scene.setSize(W, H, fovy());
  $('formatName').textContent = FORMATS[state.settings.format];
  layout();
}

// ================= BUILD =================
let rebuildTimer = null;
function scheduleRebuild() { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 180); }
function rebuild() {
  ensureRoutes();
  const { W, H } = dims();
  const settings = { ...state.settings, width: W, height: H, fovy: fovy(), routePalette: routePalette(state.settings.routeColor) };
  applyLook();
  state.tl = buildTimeline(state.trip, settings, state.countryByIso);
  scene.buildTrip(state.tl, state.countryByIso, Math.min(W, H) / 1080);
  overlay.reset();
  for (const p of state.tl.places) loadFlag(p.cc);
  if (!ready()) { state.t = 1.7; setPlaying(false); }
  state.t = Math.min(state.t, state.tl.duration);
  $('previewEmpty').hidden = ready();
  const pending = state.tl.stats.pending;
  $('renderBtn').disabled = !ready() || pending > 0;
  $('renderBtn').title = pending ? `Waiting for ${pending} road route${pending > 1 ? 's' : ''}…` : '';
  $('renderBtn').classList.toggle('ready', ready() && !localStorage.getItem('getaway.rendered'));
  const badge = $('routeBadge');
  if (badge.textContent !== String(state.trip.stops.length)) { badge.textContent = state.trip.stops.length; badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump'); }
  store.save();
  buildChapters();
  renderRoute();
  updateRouteStatus();
  renderScrub();
  paintTitleIdeas();
  drawFrame(state.t, 0);
  updateTime();
  updateCoach();
}

// ================= RENDER LOOP =================
function drawFrame(t, dt, ctx = octx, clear = true) {
  const tl = state.tl; if (!tl) return;
  scene.vehicles3d = state.settings.models3d !== false;
  scene.applyCamera(t); scene.applyAnimation(t); scene.render();
  if (ctx === octx) drawBackground(bctx, t);
  if (clear) ctx.clearRect(0, 0, tl.W, tl.H);
  overlay.draw(ctx, t, dt, tl, scene, overlayOpts());
}
let lastNow = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
  lastNow = now;
  if (state.exporting) return;
  if (state.playing) {
    state.t += dt;
    if (state.t >= state.tl.duration) { state.t = state.tl.duration; setPlaying(false); }
    drawFrame(state.t, dt); updateTime();
  } else if (scene && state.tl && !scene.isSettled()) drawFrame(state.t, 0);
}
function setPlaying(p) {
  if (p && !ready()) { focusAdd(); toast('Add at least two places first'); return; }
  if (p && state.t >= state.tl.duration - 0.01) { state.t = 0; overlay.reset(); }
  state.playing = p;
  $('playBtn').classList.toggle('playing', p);
  if (isFs()) fsPoke();
}
function seek(t) { if (!state.tl) return; state.t = Math.max(0, Math.min(state.tl.duration, t)); drawFrame(state.t, 0); updateTime(); }
function updateTime() {
  const d = state.tl ? state.tl.duration : 0;
  $('time').textContent = `${mmss(state.t)} / ${mmss(d)}`;
  const p = d ? (state.t / d) * 100 : 0;
  $('scrubFill').style.width = p + '%';
  $('scrubKnob').style.left = p + '%';
  syncChapter();
}

// ================= CHAPTERS =================
// Intro → one chapter per arrival (the flight into that city + its dwell) → Outro.
const CH_W = 180;
function buildChapters() {
  const tl = state.tl, ch = [];
  if (!tl) return;
  const legs = tl.legs;
  if (!legs.length) ch.push({ name: 'Intro', t0: 0, t1: tl.duration, kind: 'intro' });
  else {
    ch.push({ name: 'Intro', t0: 0, t1: legs[0].t0, kind: 'intro', stop: 0 });
    legs.forEach((l, i) => ch.push({ name: tl.places[l.b].name, t0: l.t0, t1: legs[i + 1] ? legs[i + 1].t0 : tl.outroStart, kind: 'leg', color: l.color, leg: i, stop: i + 1 }));
    ch.push({ name: 'Outro · stats', t0: tl.outroStart, t1: tl.duration, kind: 'outro' });
  }
  state.chapters = ch; state.chIdx = -1;
  const track = $('chTrack');
  track.innerHTML = ch.map((c, i) => `<div class="ch ${c.kind}" data-i="${i}" style="--c:${c.color || '#7d828b'}"><span class="lbl">${esc(c.name)}</span><span class="bar"></span>${c.kind !== 'outro' ? '<span class="dot"></span>' : ''}</div>`).join('');
  track.querySelectorAll('.ch').forEach((el) => el.addEventListener('click', () => { setPlaying(false); seekChapter(+el.dataset.i); }));
  syncChapter(true);
}
function chapterAt(t) { const c = state.chapters; for (let i = c.length - 1; i >= 0; i--) if (t >= c[i].t0 - 1e-6) return i; return 0; }
function seekChapter(i) {
  const c = state.chapters[Math.max(0, Math.min(state.chapters.length - 1, i))]; if (!c) return;
  const tl = state.tl; // land on the arrival moment: the frame people recognise
  seek(c.kind === 'leg' ? tl.legs[c.leg].t1 + 0.05 : c.kind === 'outro' ? tl.statsStart + 0.9 : Math.min(1.6, tl.introLen * 0.6));
}
function syncChapter(force) {
  const i = chapterAt(state.t);
  if (i === state.chIdx && !force) return;
  state.chIdx = i;
  const c = state.chapters[i]; if (!c) return;
  $('chName').textContent = c.kind === 'leg' ? `To ${c.name}` : c.name;
  $('chLen').textContent = (c.t1 - c.t0).toFixed(1) + ' s';
  $('chTrack').querySelectorAll('.ch').forEach((el, k) => el.classList.toggle('current', k === i));
  $('chTrack').style.transform = `translateX(${-(i + 0.5) * CH_W}px)`;
  document.querySelectorAll('.stop.current, .hop.current').forEach((e) => e.classList.remove('current'));
  if (c.stop !== undefined) document.querySelector(`.stop[data-i="${c.stop}"]`)?.classList.add('current');
  if (c.kind === 'leg') document.querySelector(`.hop[data-leg="${c.leg}"]`)?.classList.add('current');
  if (state.playing) document.querySelector('.stop.current')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function renderScrub() {
  const tl = state.tl, d = tl.duration;
  $('scrubDots').innerHTML = tl.legs.map((l) => `<i style="left:${(l.t1 / d) * 100}%"></i>`).join('');
}
function bindScrub() {
  const el = $('scrub');
  const tAt = (e) => { const r = el.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * state.tl.duration; };
  let drag = false;
  el.addEventListener('pointerdown', (e) => { if (state.exporting) return; drag = true; el.setPointerCapture(e.pointerId); setPlaying(false); seek(tAt(e)); });
  el.addEventListener('pointermove', (e) => drag && seek(tAt(e)));
  el.addEventListener('pointerup', () => (drag = false));
  $('prevCh').addEventListener('click', () => { setPlaying(false); seekChapter(state.chIdx - 1); });
  $('nextCh').addEventListener('click', () => { setPlaying(false); seekChapter(state.chIdx + 1); });
  $('focusBtn').addEventListener('click', () => { setPlaying(false); seekChapter(state.chIdx); });
  let wheelT = 0;
  $('chStrip').addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = performance.now(); if (now - wheelT < 220) return; wheelT = now;
    setPlaying(false); seekChapter(state.chIdx + Math.sign(e.deltaY || e.deltaX));
  }, { passive: false });
}

// ================= ROUTE LIST =================
let dragIdx = null;
const TOD_SUN = '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>', TOD_MOON = '<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"/>';
function arrivalTime(i) {
  const tl = state.tl; if (!tl) return 0;
  if (i === 0) return tl.legs[0] ? tl.legs[0].t0 : 0;
  return tl.legs[i - 1] ? tl.legs[i - 1].t1 : 0;
}
function renderRoute() {
  const list = $('route'), stops = state.trip.stops;
  $('routeEmpty').hidden = stops.length > 0;
  const html = [];
  stops.forEach((s, i) => {
    if (i > 0) {
      const p = stops[i - 1], km = distanceKm(p.lon, p.lat, s.lon, s.lat);
      const leg = state.tl?.legs[i - 1];
      const color = leg?.color || PALETTE[(i - 1) % PALETTE.length];
      const J = state.settings.style === 'journey', V = isVoyage();
      const mode = legModeOf(p, s);
      const shownKm = leg ? leg.km : km;
      const veh = vehicleFor(mode, V && mode === 'ferry' ? s.boat : s.vehicle);
      const icon = J ? `<img class="veh" src="${thumbUrl(veh.id)}" alt="">` : '<svg viewBox="0 0 100 100"><use href="#i-plane"/></svg>';
      const rt = s.route && s.route.key === routeKey(p, s, mode) ? s.route : null;
      const status = leg?.pending ? '<span class="routing">finding road…</span>'
        : J && MODES[mode].profile && rt?.failed
          ? (rt.noRoad ? '<span class="routing warn" title="No road between these places">no road · straight</span>'
            : `<button class="routing retry" data-stop="${i}" title="The road service didn't answer. Try again">straight · retry ↻</button>`)
          : '';
      html.push(`<li class="hop" data-leg="${i - 1}" data-stop="${i}" style="--c:${color}" title="Play this leg"><button class="hop-plane ${J ? 'pick' : ''}" data-stop="${i}" title="${J ? 'Change transport: ' + veh.name : 'Flight'}">${icon}</button><span class="km">${fmtKm(shownKm)}<small> km</small></span>${status}${V ? `<button class="hop-draw ${leg?.drawn ? 'on' : ''}" data-draw="${i - 1}" title="${leg?.drawn ? 'Drawn by hand: click to redraw' : 'Draw this leg by hand'}"><svg viewBox="0 0 24 24"><path d="M4 20l4.2-1 10.4-10.4a2.1 2.1 0 0 0-3-3L5.2 16 4 20z"/></svg>${leg?.drawn ? 'Drawn' : 'Draw'}</button>` : ''}${leg ? `<span class="dur">▶ ${leg.dur.toFixed(1)} s</span>` : ''}</li>`);
    }
    html.push(`<li class="stop" data-i="${i}" style="animation-delay:${Math.min(i * 22, 260)}ms">
      <div class="stop-chip" draggable="true" title="Drag to reorder · click to preview">
        <span class="stop-num">${i + 1}</span>
        ${s.cc ? `<img class="stop-flag" alt="" src="${flagUrl(s.cc)}">` : '<span class="stop-flag none"></span>'}
        <input class="stop-name" value="${esc(s.name)}" aria-label="Place name" spellcheck="false" />
      </div>
      <button class="stop-tod ${s.night ? 'night' : ''}" title="${s.night ? 'Night here. Click for day' : 'Day here. Click for night: the map turns to night on the way'}" aria-label="${s.night ? 'Night' : 'Day'}"><svg viewBox="0 0 24 24">${s.night ? TOD_MOON : TOD_SUN}</svg></button>
      <span class="stop-time">${ready() ? mmss(arrivalTime(i)) : ''}</span>
      <span class="stop-tools">
        <button data-a="swap" title="Change place"><svg viewBox="0 0 24 24"><use href="#i-swap"/></svg></button>
        <button data-a="up" title="Move up"><svg viewBox="0 0 24 24" style="transform:rotate(90deg)"><use href="#i-chev"/></svg></button>
        <button data-a="down" title="Move down"><svg viewBox="0 0 24 24" style="transform:rotate(-90deg)"><use href="#i-chev"/></svg></button>
        <button data-a="del" class="del" title="Remove"><svg viewBox="0 0 24 24"><use href="#i-trash"/></svg></button>
      </span>
    </li>`);
  });
  if (stops.length === 1) html.push(`<li class="route-next">✈️ <span>Nice. Now add <b>where you went next</b>.</span></li>`);
  list.innerHTML = html.join('');

  list.querySelectorAll('.hop-plane.pick').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openModeMenu(b, +b.dataset.stop); }));
  list.querySelectorAll('.hop-draw').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openVoyageMap(+b.dataset.draw); }));
  list.querySelectorAll('.routing.retry').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const st = state.trip.stops[+b.dataset.stop], key = st.route?.key;
    if (key) { routeGaveUp.delete(key); routeTries.delete(key); routeRetryAt.delete(key); }
    delete st.route; store.save(); rebuild(); ensureRoutes();
  }));
  list.querySelectorAll('.hop').forEach((h) => h.addEventListener('click', () => {
    const l = state.tl.legs[+h.dataset.leg]; if (!l) return;
    seek(l.t0 - 0.15); setPlaying(true);
  }));
  list.querySelectorAll('.stop').forEach((li) => {
    const i = +li.dataset.i, s = stops[i];
    const input = li.querySelector('.stop-name');
    // day / night at this stop: show the change by playing the leg that arrives here
    li.querySelector('.stop-tod').addEventListener('click', (e) => {
      e.stopPropagation();
      if (s.night) delete s.night; else s.night = true;
      store.save(); rebuild();
      if (!ready()) return;
      const l = state.tl.legs[i - 1];
      if (l) { seek(Math.max(0, l.t0 - 0.15)); setPlaying(true); } else { setPlaying(false); seek(1.6); }
      toast(s.night ? `Night at ${s.name}` : `Day at ${s.name}`);
    });
    input.addEventListener('change', () => { s.name = input.value.trim() || s.name; scheduleRebuild(); });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    li.querySelector('.stop-chip').addEventListener('click', (e) => {
      if (e.target === input) return;
      if (ready()) { setPlaying(false); seek(i === 0 ? 1.6 : arrivalTime(i) + 0.05); }
      openPlaceMenu(li, i);
    });
    li.querySelectorAll('.stop-tools button').forEach((b) => b.addEventListener('click', (e) => {
      const a = b.dataset.a;
      if (a === 'swap') { e.stopPropagation(); openPlaceMenu(li, i, true); return; }
      if (a === 'del') { stops.splice(i, 1); toast(`Removed ${s.name}`); }
      if (a === 'up' && i > 0) [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
      if (a === 'down' && i < stops.length - 1) [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
      rebuild();
    }));
    const chip = li.querySelector('.stop-chip');
    chip.addEventListener('dragstart', (e) => { dragIdx = i; li.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.name); });
    chip.addEventListener('dragend', () => { dragIdx = null; list.querySelectorAll('.stop').forEach((t) => t.classList.remove('dragging', 'drop-before', 'drop-after')); });
    li.addEventListener('dragover', (e) => {
      if (dragIdx === null) return;
      e.preventDefault();
      const r = li.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      li.classList.toggle('drop-after', after); li.classList.toggle('drop-before', !after);
    });
    li.addEventListener('dragleave', () => li.classList.remove('drop-before', 'drop-after'));
    li.addEventListener('drop', (e) => {
      e.preventDefault(); if (dragIdx === null) return;
      const r = li.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      const [moved] = stops.splice(dragIdx, 1);
      let to = i + (after ? 1 : 0); if (dragIdx < to) to--;
      stops.splice(to, 0, moved);
      rebuild();
    });
  });
  placeMenuSync();
  state.chIdx = -1; syncChapter(true);
  if ($('side').dataset.pane === 'camera') paintCamera();
}

// ================= CAMERA =================
// Zoom, tilt and motion for the whole video, or for one leg (stored on the stop it arrives at).
const CAM_MOTIONS = [
  { id: 'auto', name: 'Auto', blurb: 'Frames each leg for you', icon: '<path d="M12 3.5l1.8 4.6 4.7 1.4-4.7 1.6L12 15.5l-1.8-4.4L5.5 9.5l4.7-1.4z"/><path d="M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>' },
  { id: 'follow', name: 'Follow', blurb: 'Chases the vehicle, turning with the road', icon: '<path d="M12 3.5l5 9H7z"/><path d="M7.5 16.5 12 20l4.5-3.5"/>' },
  { id: 'swing', name: 'Swing', blurb: 'Sways to one side and back', icon: '<path d="M5 14a8 8 0 0 1 14 0"/><path d="M5 14l-.8-3.4M5 14l3.4-.7M19 14l.8-3.4M19 14l-3.4-.7"/><circle cx="12" cy="17" r="2"/>' },
  { id: 'orbit', name: 'Orbit', blurb: 'Circles once around the route', icon: '<ellipse cx="12" cy="13" rx="9" ry="4.5"/><path d="M18.3 9.4l2.6-.3-.7 2.5"/><circle cx="12" cy="13" r="2.2"/>' },
  { id: 'overview', name: 'Overview', blurb: 'Holds the whole leg in frame', icon: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 15l3-4 2 2.5 3-4"/>' },
];
let camScope = -1; // -1: whole video; else the stop whose incoming leg is being set
let paintCamera = () => {};
function bindCamera() {
  const stops = () => state.trip.stops;
  const target = () => (camScope < 0 ? (state.settings.camera ||= {}) : (stops()[camScope].cam ||= {}));
  const eff = () => legCamera(state.settings, camScope < 0 ? null : stops()[camScope]);
  const scopeLeg = () => state.tl?.legs.find((l) => l.stopIdx === camScope) || null;
  const zoomLabel = (z) => (Math.abs(z - 1) < 0.03 ? 'Default' : z < 1 ? `${(1 / z).toFixed(1)}× closer` : `${z.toFixed(1)}× farther`);
  // replay what changed: the chosen leg, or the first one
  const preview = () => {
    if (!ready()) return;
    const l = camScope < 0 ? state.tl.legs[0] : scopeLeg();
    if (l) { seek(Math.max(0, l.t0 - 0.3)); setPlaying(true); }
  };
  const tidy = () => { if (camScope >= 0) { const c = stops()[camScope].cam; if (c && !Object.keys(c).length) delete stops()[camScope].cam; } };
  const change = (patch, { now = true } = {}) => {
    Object.assign(target(), patch); tidy(); store.save();
    if (now) { rebuild(); paintCamera(); preview(); }
  };
  paintCamera = () => {
    const st = stops();
    if (camScope === 0 || camScope >= st.length) camScope = -1;
    const legName = (i) => `${esc(st[i - 1].name)} → ${esc(st[i].name)}`;
    const has = (i) => st[i].cam && Object.keys(st[i].cam).length;
    $('camScope').innerHTML = `<button data-s="-1" class="${camScope < 0 ? 'on' : ''}"><span>Whole video</span></button>`
      + st.slice(1).map((_, k) => { const i = k + 1; return `<button data-s="${i}" class="${camScope === i ? 'on' : ''}" title="Only the leg ${legName(i)}">${has(i) ? '<i></i>' : ''}<span>${legName(i)}</span></button>`; }).join('');
    $('camScopeName').textContent = camScope < 0 ? 'every leg' : 'only this leg';
    const o = eff();
    $('camMotions').innerHTML = CAM_MOTIONS.map((m) => `<button data-m="${m.id}" class="${o.motion === m.id ? 'on' : ''}"><svg viewBox="0 0 24 24">${m.icon}</svg><b>${m.name}</b><small>${m.blurb}</small></button>`).join('');
    $('camMotionName').textContent = CAM_MOTIONS.find((m) => m.id === o.motion)?.name || 'Auto';
    $('camZoom').value = Math.log2(o.zoom || 1); setRangeFill($('camZoom'));
    $('camZoomVal').textContent = zoomLabel(o.zoom || 1);
    const auto = o.tilt === null || o.tilt === undefined;
    const shown = auto ? Math.round(scopeLeg()?.tilt ?? state.tl?.legs[0]?.tilt ?? 30) : o.tilt;
    $('camTilt').value = shown; setRangeFill($('camTilt'));
    $('camTilt').classList.toggle('dim', auto);
    $('camTiltVal').textContent = auto ? '' : `${Math.round(o.tilt)}°`;
    $('camTiltAuto').classList.toggle('on', auto);
    const custom = camScope < 0 ? Object.keys(state.settings.camera || {}).length > 0 : has(camScope);
    $('camReset').textContent = camScope < 0 ? 'Reset camera' : 'Use the whole video’s camera for this leg';
    $('camReset').hidden = !custom;
  };
  $('camScope').addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    camScope = +b.dataset.s; paintCamera(); preview();
    b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  });
  $('camMotions').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) change({ motion: b.dataset.m }); });
  let zt;
  $('camZoom').addEventListener('input', (e) => {
    const z = +(2 ** +e.target.value).toFixed(3);
    $('camZoomVal').textContent = zoomLabel(z); setRangeFill(e.target);
    change({ zoom: z }, { now: false });
    clearTimeout(zt); zt = setTimeout(() => { rebuild(); paintCamera(); preview(); }, 180);
  });
  let tt;
  $('camTilt').addEventListener('input', (e) => {
    const v = +e.target.value;
    $('camTiltVal').textContent = `${v}°`; $('camTiltAuto').classList.remove('on'); e.target.classList.remove('dim'); setRangeFill(e.target);
    change({ tilt: v }, { now: false });
    clearTimeout(tt); tt = setTimeout(() => { rebuild(); paintCamera(); preview(); }, 180);
  });
  $('camTiltAuto').addEventListener('click', () => change({ tilt: null }));
  $('camReset').addEventListener('click', () => {
    if (camScope < 0) delete state.settings.camera; else delete stops()[camScope].cam;
    store.save(); rebuild(); paintCamera(); preview();
    toast(camScope < 0 ? 'Camera reset' : 'This leg uses the whole video’s camera again');
  });
}

// ================= TRANSPORT MODES & ROUTING =================
// Transport picker: vehicles in categories, each a rendered 3D tile. A vehicle travels the way
// its mode does (flight arc, roads, rails, sea, trails).
const MODE_HINT = { plane: 'Flies in an arc', car: 'Follows the roads', bus: 'Follows the roads', motorbike: 'Follows the roads', train: 'Runs straight between stations', ferry: 'Sails across the water', walk: 'Follows walking trails' };
function openModeMenu(anchor, stopIdx) {
  document.getElementById('modeMenu')?.remove();
  const s = state.trip.stops[stopIdx];
  const p = state.trip.stops[stopIdx - 1];
  const km = distanceKm(p.lon, p.lat, s.lon, s.lat);
  const V = isVoyage() && legModeOf(p, s) === 'ferry'; // a sailing leg of a voyage: pick its boat
  const cur = V ? vehicleFor('ferry', s.boat) : vehicleFor(isVoyage() ? legModeOf(p, s) : MODES[s.mode] ? s.mode : defaultMode(km), s.vehicle);
  let cat = cur.cat;
  const m = document.createElement('div');
  m.id = 'modeMenu'; m.className = 'mode-menu veh-menu';
  m.innerHTML = `<div class="vm-head"><div class="mm-title">${esc(p.name)} <span>→</span> ${esc(s.name)}</div><small>${fmtKm(km)} km</small></div>
    <div class="vm-tabs" role="tablist"${V ? ' hidden' : ''}>${VEHICLE_CATS.map((c) => `<button role="tab" data-cat="${c.id}">${c.name}</button>`).join('')}</div>
    <div class="vm-grid"></div>`;
  const paint = () => {
    m.querySelectorAll('.vm-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
    const g = m.querySelector('.vm-grid');
    g.innerHTML = VEHICLES_LIST.filter((v) => v.cat === cat).map((v, i) =>
      `<button class="vm-tile ${v.id === cur.id ? 'on' : ''}" data-v="${v.id}" style="animation-delay:${i * 18}ms" title="${esc(v.name)} · ${MODE_HINT[v.mode]}"><img src="${thumbUrl(v.id)}" alt="" loading="lazy" draggable="false"><span>${esc(v.name)}</span></button>`).join('');
    g.scrollTop = 0;
  };
  paint();
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), z = uiScale();
  m.style.left = Math.max(10, Math.min((r.right + 10) / z, window.innerWidth / z - m.offsetWidth - 10)) + 'px';
  m.style.top = Math.max(10, Math.min(window.innerHeight / z - m.offsetHeight - 10, (r.top - 14) / z)) + 'px';
  const close = (e) => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    if (e.type === 'click' && m.contains(e.target)) return;
    m.remove(); document.removeEventListener('click', close); document.removeEventListener('keydown', close);
  };
  m.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-cat]');
    if (tab) { cat = tab.dataset.cat; paint(); return; }
    const b = e.target.closest('[data-v]'); if (!b) return;
    const v = VEHICLE[b.dataset.v];
    if (V) s.boat = v.id; // Voyage keeps its own boat, so the leg's journey transport is untouched
    else { s.mode = v.mode; s.vehicle = v.id; s.modeSet = true; }
    close({ type: 'keydown', key: 'Escape' });
    scene.ensureVehicle(v.id);
    store.save(); rebuild(); ensureRoutes();
    const l = state.tl.legs[stopIdx - 1]; if (l) { seek(l.t0 - 0.15); setPlaying(true); }
  });
  setTimeout(() => { document.addEventListener('click', close); document.addEventListener('keydown', close); }, 0);
}

// Fetch road / trail geometry for ground legs in the background (one request at a time,
// gentle on the free routing service). Results are stored on the stop, so exports never wait.
let routing = false, waitFor = null;
const routeTries = new Map(), routeRetryAt = new Map(), routeGaveUp = new Set();
// Ferry legs follow the sea (searoute.js: worked out here, no server), charted once per leg.
const SEA_V = 4; // sea chart version: v2 checks ports' distance to the sea and repairs clipped stretches; v3 sails from the harbour; v4 lakes and rivers
function ensureSeaRoutes() {
  if (state.settings.style !== 'journey' || !state.countries) return false;
  let changed = false;
  const stops = state.trip.stops;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    const km = distanceKm(a.lon, a.lat, b.lon, b.lat);
    const V = isVoyage();
    if (km < 0.5 || (!V && (legModeOf(a, b) !== 'ferry' || trackFor(a, b)))) continue;
    const key = routeKey(a, b, 'ferry');
    // Voyage charts every leg into stop.sea (whether it sails depends on the chart); Journey's
    // ferry legs keep theirs in stop.route
    const have = V ? b.sea : b.route;
    if (have && have.key === key && (!have.sea || have.v === SEA_V)) continue; // (an older chart is redone)
    // a voyage sails from each place's harbour: the stop itself if it is a port, else the
    // nearest listed port within 40 km (Athens → Piraeus), else the place
    const berth = (s) => { if (!V || s.port) return s; const p = nearestPort(s.lon, s.lat, 40); return p ? { lon: p.lon, lat: p.lat } : s; };
    const ha = berth(a), hb = berth(b);
    let r = seaRoute(ha, hb, state.countries);
    if (r && (ha !== a || hb !== b)) {
      const c = r.coords.slice();
      if (ha !== a) c.unshift([a.lon, a.lat]);
      if (hb !== b) c.push([b.lon, b.lat]);
      r = { ...r, coords: c };
    }
    b[V ? 'sea' : 'route'] = r ? { key, coords: r.coords.map((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]), km: +r.km.toFixed(1), sea: true, reach: r.reach, cellKm: r.cellKm, v: SEA_V } : { key, failed: true, noRoad: true };
    if (!r && !V) toast(`No way by sea to ${b.name}: drawn as an arc`);
    changed = true;
  }
  return changed;
}
async function ensureRoutes() {
  if (ensureSeaRoutes()) { store.save(); clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 30); }
  if (routing || state.settings.style !== 'journey') return;
  routing = true; waitFor = null;
  try {
    for (;;) {
      const stops = state.trip.stops;
      let job = null;
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i];
        const km = distanceKm(a.lon, a.lat, b.lon, b.lat);
        const mode = legModeOf(a, b);
        if (!MODES[mode].profile || km < 0.5 || trackFor(a, b)) continue; // recorded track: nothing to fetch
        const key = routeKey(a, b, mode);
        const r = b.route && b.route.key === key ? b.route : null;
        // done: a real road, or a confirmed "no road". An old/transient failure is retried
        // (once per session, plus whenever the user taps retry), so stuck projects heal themselves.
        if (r && (!r.failed || r.noRoad || routeGaveUp.has(key))) continue;
        if ((routeRetryAt.get(key) || 0) > Date.now()) { waitFor = Math.min(waitFor ?? Infinity, routeRetryAt.get(key)); continue; }
        job = { a, b, mode, key }; break;
      }
      if (!job) break;
      updateRouteStatus();
      try {
        const r = await fetchRoute(job.a, job.b, job.mode);
        job.b.route = { key: job.key, coords: r.coords, km: +r.km.toFixed(2) };
        routeTries.delete(job.key); routeRetryAt.delete(job.key);
      } catch (err) {
        if (err.permanent) {
          // no road (open sea etc.): straight line for good
          job.b.route = { key: job.key, failed: true, noRoad: true };
          toast(`No road to ${job.b.name}: drawn as a straight line (try Ferry)`);
        } else {
          // the free routing server is busy or unreachable: back off and try again
          const n = (routeTries.get(job.key) || 0) + 1;
          routeTries.set(job.key, n);
          console.warn('routing', job.b.name, err.message, 'attempt', n);
          if (n < 4) routeRetryAt.set(job.key, Date.now() + [0, 2000, 6000, 15000][n]);
          else {
            routeGaveUp.add(job.key);
            job.b.route = { key: job.key, failed: true }; // straight for now; retried next time
            toast(`Couldn't reach the road service for ${job.b.name}: drawn straight for now. Tap “retry” in the route list.`);
          }
        }
      }
      clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 700);
      await new Promise((r) => setTimeout(r, 250)); // be gentle with the shared server
    }
  } finally {
    routing = false; updateRouteStatus();
    // legs waiting out a back-off: come back for them
    if (waitFor != null && waitFor !== Infinity) setTimeout(ensureRoutes, Math.max(200, waitFor - Date.now()));
  }
}
// resolves once no ground leg is still waiting for its road (or after `maxMs`)
async function waitForRoutes(maxMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs && (routing || (state.tl?.stats.pending || 0) > 0)) {
    if (!routing) ensureRoutes();
    await new Promise((r) => setTimeout(r, 300));
  }
}
function updateRouteStatus() {
  const n = state.tl?.stats.pending || 0;
  const el = $('routeStatus');
  if (el) { el.hidden = !(routing && n); el.textContent = `Finding roads… ${n} left`; }
}

function addStop(s) {
  const f = state.countries ? findCountry(state.countries, s.lon, s.lat) : null;
  if (f && f.properties.iso && f.properties.iso !== '-99') { s.cc = f.properties.iso; s.country = s.country || f.properties.name; }
  s.cc = (s.cc || '').toUpperCase();
  const prev = state.trip.stops[state.trip.stops.length - 1];
  if (prev && Math.abs(prev.lat - s.lat) < 1e-4 && Math.abs(prev.lon - s.lon) < 1e-4) { toast(`You're already in ${s.name}`); return; }
  if (prev && state.settings.style === 'journey') s.mode = defaultMode(distanceKm(prev.lon, prev.lat, s.lon, s.lat));
  state.trip.stops.push(s);
  const n = state.trip.stops.length;
  rebuild();
  toast(n === 1 ? `Starting in ${s.name}` : `✈  Flight to ${s.name} added`);
  if (n >= 2) { const l = state.tl.legs[n - 2]; seek(l.t0 - 0.2); setPlaying(true); } // show the new flight right away
  requestAnimationFrame(() => { const p = $('route').closest('.pane'); p.scrollTop = p.scrollHeight; });
}

async function geocode(q) {
  const get = async (t) => (await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(t)}&count=6&language=en&format=json`)).json()).results || [];
  let res = await get(q);
  // the place search knows towns, not "Port of Piraeus" or "Southampton Cruise Terminal":
  // without the port words, the town (whose harbour the sea route starts from) comes up
  const bare = portless(q);
  if (!res.length && bare && bare !== q.trim()) res = await get(bare);
  return res;
}
const PORT_WORDS = /^(the\s+)?(port\s+of|harbou?r\s+of|port)\s+|\s+(international\s+)?(cruise\s+port|cruise\s+terminal|cruise\s+cent(re|er)|ferry\s+terminal|ferry\s+port|passenger\s+terminal|container\s+terminal|terminal|seaport|sea\s+port|port|harbou?r|marina|pier|docks?|quay|wharf)$/i;
const portless = (q) => { let t = q.trim(), prev; do { prev = t; t = t.replace(PORT_WORDS, '').trim(); } while (t && t !== prev); return t; };
// places, then ports from the World Port Index (ports first while planning a voyage)
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-'(])\p{L}/gu, (m) => m.toUpperCase());
const portResult = (p) => ({ name: titleCase(p.name), latitude: p.lat, longitude: p.lon, country_code: p.cc, country: state.countryByIso.get(p.cc)?.properties.name || '', admin1: p.alt ? `Port · also ${p.alt.split(';')[0].trim()}` : 'Port', port: true });
async function placeSearch(q) {
  const ports = searchPorts(q, isVoyage() ? 4 : 2).map(portResult);
  let geo = [];
  try { geo = await geocode(q); } catch (e) { if (!ports.length) throw e; }
  return isVoyage() ? [...ports, ...geo] : [...geo.slice(0, 5), ...ports];
}
const resultRow = (res, k, tag) => `<div class="res ${res.port ? 'is-port' : ''}" data-k="${k}"><img alt="" src="${flagUrl(res.country_code)}"><div><b>${res.port ? '⚓ ' : ''}${esc(res.name)}</b><small>${esc([res.admin1, res.country].filter(Boolean).join(', '))}</small></div><span class="add">${k === 0 ? '↵ ' + tag : tag}</span></div>`;

// ================= CHANGE A STOP'S PLACE =================
// Click a stop (or its ⇄ button): a card opens beside it with a search. Picking a result moves the
// stop there; its position in the trip, transport and label edits of other stops are kept.
function replaceStop(i, res) {
  const stops = state.trip.stops, st = stops[i]; if (!st) return;
  const old = st.name;
  const nb = { name: res.name, lat: res.latitude, lon: res.longitude, cc: (res.country_code || '').toUpperCase(), country: res.country, port: !!res.port };
  const f = state.countries ? findCountry(state.countries, nb.lon, nb.lat) : null;
  if (f && f.properties.iso && f.properties.iso !== '-99') { nb.cc = f.properties.iso.toUpperCase(); nb.country = nb.country || f.properties.name; }
  const same = (a) => a && Math.abs(a.lat - nb.lat) < 1e-4 && Math.abs(a.lon - nb.lon) < 1e-4;
  if (same(stops[i - 1]) || same(stops[i + 1])) { toast(`${nb.name} is already the stop next to this one`); return false; }
  Object.assign(st, nb);
  delete st.route; // the road to it, and from it, must be found again
  if (stops[i + 1]) delete stops[i + 1].route;
  // a transport the user never chose follows the new distance
  if (state.settings.style === 'journey' && i > 0 && !st.modeSet) st.mode = defaultMode(distanceKm(stops[i - 1].lon, stops[i - 1].lat, st.lon, st.lat));
  store.save(); rebuild(); ensureRoutes();
  toast(`${old} → ${nb.name}`);
  // show the new arrival
  if (ready()) { setPlaying(false); seek(i === 0 ? 1.6 : arrivalTime(i) + 0.05); }
  return true;
}
let placeMenuSync = () => {};
function openPlaceMenu(li, i, focus = false) {
  const prev = document.getElementById('placeMenu');
  if (prev && +prev.dataset.i === i && !focus) { prev.remove(); return; }
  prev?.remove();
  const st = state.trip.stops[i]; if (!st) return;
  const m = document.createElement('div');
  m.id = 'placeMenu'; m.className = 'mode-menu place-menu'; m.dataset.i = i;
  m.innerHTML = `
    <div class="pm-head">
      ${st.cc ? `<img alt="" src="${flagUrl(st.cc)}">` : '<span class="pm-flag"></span>'}
      <div><small>Stop ${i + 1}</small><b>${esc(st.name)}</b>${st.country ? `<span>${esc(st.country)}</span>` : ''}</div>
    </div>
    <label class="pm-search"><svg viewBox="0 0 24 24"><use href="#i-swap"/></svg><input placeholder="Change to another place…" spellcheck="false" autocomplete="off" /></label>
    <div class="pm-results"><div class="pm-hint">Type a city, town or landmark</div></div>`;
  document.body.appendChild(m);
  li.classList.add('editing');
  // the route list re-renders (roads arriving, timings): follow this stop to its new row
  placeMenuSync = () => {
    if (!m.isConnected) return;
    const k = state.trip.stops.indexOf(st);
    const row = k < 0 ? null : $('route').querySelector(`.stop[data-i="${k}"]`);
    if (!row) { close(); return; }
    li = row; i = k; m.dataset.i = k; li.classList.add('editing'); place();
  };
  const place = () => {
    const r = li.querySelector('.stop-chip').getBoundingClientRect(), z = uiScale();
    m.style.left = (r.right + 10) / z + 'px';
    m.style.top = Math.max(10, Math.min(window.innerHeight / z - m.offsetHeight - 10, (r.top - 8) / z)) + 'px';
  };
  place();
  const input = m.querySelector('input'), box = m.querySelector('.pm-results');
  let results = [], act = 0, timer = 0, seq = 0;
  const hi = () => box.querySelectorAll('.res').forEach((r, k) => r.classList.toggle('active', k === act));
  const close = () => { m.remove(); placeMenuSync = () => {}; li.classList.remove('editing'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc_, true); };
  const pick = (k) => { const res = results[k]; if (!res) return; close(); if (replaceStop(i, res) === false) openPlaceMenu(li, i, true); };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { box.innerHTML = '<div class="pm-hint">Type a city, town or landmark</div>'; results = []; place(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const list = await placeSearch(q); if (my !== seq || !m.isConnected) return;
        results = list; act = 0;
        box.innerHTML = list.length ? list.map((res, k) => resultRow(res, k, 'USE')).join('') : `<div class="res-empty">No places found for “${esc(q)}”</div>`;
        box.querySelectorAll('.res').forEach((el) => {
          el.addEventListener('mousedown', (e) => { e.preventDefault(); pick(+el.dataset.k); });
          el.addEventListener('mouseenter', () => { act = +el.dataset.k; hi(); });
        });
        hi(); place();
      } catch (_) { box.innerHTML = '<div class="res-empty">Search is offline. Check your connection.</div>'; }
    }, 170);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { act = Math.min(act + 1, results.length - 1); hi(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { act = Math.max(act - 1, 0); hi(); e.preventDefault(); }
    if (e.key === 'Enter' && results.length) pick(act);
  });
  const outside = (e) => { if (!m.contains(e.target) && !li.querySelector('.stop-chip').contains(e.target) && !e.target.closest('[data-a=swap]')) close(); };
  const esc_ = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc_, true);
  li.closest('.pane')?.addEventListener('scroll', () => m.isConnected && place(), { passive: true });
  if (focus || matchMedia('(hover: hover)').matches) input.focus();
}

let searchTimer = null, searchSeq = 0, activeRes = 0, lastResults = [];
function setupSearch() {
  const input = $('search'), box = $('results'), bar = $('addbar');
  const close = () => box.classList.remove('open');
  const highlight = () => box.querySelectorAll('.res').forEach((r, k) => r.classList.toggle('active', k === activeRes));
  const pick = (k) => {
    const res = lastResults[k]; if (!res) return;
    addStop({ name: res.name, lat: res.latitude, lon: res.longitude, cc: res.country_code, country: res.country, ...(res.port ? { port: true } : {}) });
    input.value = ''; bar.classList.remove('has-q'); close(); input.focus();
  };
  input.addEventListener('focus', () => { bar.classList.add('focus'); if (document.querySelector('.pane.active')?.dataset.pane !== 'route') showPane('route'); });
  input.addEventListener('blur', () => { bar.classList.remove('focus'); setTimeout(close, 140); });
  const takeLink = () => { const q = input.value.trim(); input.value = ''; bar.classList.remove('has-q'); close(); importMapsLink(q); };
  input.addEventListener('paste', () => setTimeout(() => { if (looksLikeMapsLink(input.value)) takeLink(); }, 0));
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = input.value.trim();
    bar.classList.toggle('has-q', q.length > 0);
    if (looksLikeMapsLink(q)) { box.innerHTML = '<div class="res-empty">Press Enter to add the places from this Google Maps link</div>'; box.classList.add('open'); return; }
    if (q.length < 2) { close(); return; }
    searchTimer = setTimeout(async () => {
      const seq = ++searchSeq;
      try {
        const found = await placeSearch(q);
        if (seq !== searchSeq) return;
        lastResults = found; activeRes = 0;
        box.innerHTML = lastResults.length
          ? lastResults.map((res, k) => resultRow(res, k, 'ADD')).join('')
          : `<div class="res-empty">No places found for “${esc(q)}”</div>`;
        box.querySelectorAll('.res').forEach((el) => {
          el.addEventListener('mousedown', (e) => { e.preventDefault(); pick(+el.dataset.k); });
          el.addEventListener('mouseenter', () => { activeRes = +el.dataset.k; highlight(); });
        });
        highlight(); box.classList.add('open');
      } catch (_) { box.innerHTML = '<div class="res-empty">Search is offline. Check your connection.</div>'; box.classList.add('open'); }
    }, 170);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && looksLikeMapsLink(input.value)) { e.preventDefault(); takeLink(); return; }
    if (e.key === 'ArrowDown') { activeRes = Math.min(activeRes + 1, lastResults.length - 1); highlight(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { activeRes = Math.max(activeRes - 1, 0); highlight(); e.preventDefault(); }
    if (e.key === 'Enter' && box.classList.contains('open')) pick(activeRes);
    if (e.key === 'Escape') { close(); input.blur(); }
  });
  $('addGo').addEventListener('click', () => (box.classList.contains('open') ? pick(activeRes) : focusAdd()));
}

// ================= COACH MARK =================
// One hint at a time, always pointing at the next thing to do.
function updateCoach() {
  let el = document.getElementById('coach');
  const n = state.trip.stops.length;
  let msg = null, target = null, dir = 'down';
  const modalOpen = !$('helpModal').hidden || !$('renderModal').hidden;
  const collapsed = $('app').classList.contains('collapsed');
  if (!modalOpen && !state.exporting) {
    if (n === 0 && !collapsed) { msg = '① Start here: type the first place you visited'; target = $('addbar'); }
    else if (n === 1 && !collapsed) { msg = '② Now add your next stop'; target = $('addbar'); }
    else if (n >= 2 && !localStorage.getItem('getaway.rendered')) { msg = '③ Happy with it? Render your video'; target = $('renderBtn'); dir = 'up'; }
  }
  if (!msg) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'coach'; document.body.appendChild(el); }
  el.className = 'coach ' + dir;
  el.textContent = msg;
  const r = target.getBoundingClientRect();
  if (dir === 'down') { el.style.left = r.left + 14 + 'px'; el.style.right = 'auto'; el.style.top = r.top - 54 + 'px'; }
  else { el.style.left = 'auto'; el.style.right = window.innerWidth - r.right + 'px'; el.style.top = r.bottom + 14 + 'px'; }
}

// ================= OPTIONS =================
function setRangeFill(el) { el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%'); }
// ================= LOOK: map theme, route colour, line thickness =================
const isLightTheme = (id) => MAP_THEMES.find((t) => t.id === id)?.ink === 'dark';
const isNightTheme = (id) => id === 'dark' || id === 'night';
function applyLook() {
  const s = state.settings;
  scene.setMapTheme(s.mapTheme);
  scene.setWater(s.water || 'auto');
  scene.lineScale = s.lineWidth || 1;
  scene.lineStyle = s.lineStyle || 'line';
  const hl = hlOpts();
  scene.hlOpts = hl;
  // highlight colour: picked, else a single route colour (one accent for the video), else the theme's
  const solid = /^#/.test(s.routeColor || '') ? s.routeColor : null;
  scene.setHighlight(hl.color === 'route' ? 'route' : ROUTE_PALETTES[hl.color] ? ROUTE_PALETTES[hl.color].colors : hl.color && hl.color !== 'auto' ? hl.color : solid);
  $('themePillName').textContent = themeOf(s.mapTheme).name;
  syncWater();
}
const LOOK_DEFAULTS = { water: 'auto', mapTheme: 'satellite', routeColor: 'auto', lineWidth: 1, highlight: true, hl: null, lineStyle: 'line', labels: null, background: 'auto', pulse: 'shockwave' };
const labelOpts = () => ({ ...LABEL_DEFAULTS, ...(state.settings.labels || {}) });
// the video's accent: a single route colour if chosen, else brand blue (used by the "Colour" label style)
function accentColor() {
  const pal = routePalette(state.settings.routeColor);
  return pal && pal.length === 1 ? pal[0] : '#1557FF';
}
// label fonts are web fonts: make sure the chosen one is loaded before drawing (and exporting)
function ensureLabelFont() {
  const f = LABEL_FONTS[labelOpts().font] || LABEL_FONTS.inter;
  const css = `${f.weight} 40px ${f.family}`;
  if (document.fonts.check(css)) return Promise.resolve();
  return document.fonts.load(css).then(() => drawFrame(state.t, 0)).catch(() => {});
}
// country highlight options; older projects only had an on/off switch
function hlOpts() {
  const s = state.settings;
  const hl = { ...HL_DEFAULTS, color: 'auto', ...(s.hl || {}) };
  if (!s.hl && s.highlight === false) hl.mode = 'off';
  return hl;
}
function routeColorLabel(rc) {
  if (!rc || rc === 'auto') return state.settings.style === 'journey' ? 'Auto · blue' : 'Auto · rainbow';
  if (ROUTE_PALETTES[rc]) return ROUTE_PALETTES[rc].name;
  return rc.toUpperCase();
}
// ================= MAP THEME CAROUSEL =================
// Opened from the map pill (top left), it floats as a band across the middle of the preview, which
// keeps its size. Scroll / swipe / drag sideways: whichever globe snaps into the centre ring becomes
// the map, and the preview behind it switches as you go.
let chooseTheme = () => {};
let repaintThemeDock = () => {};
let paintThemeCards = () => {};
function paintPillGlobe() {
  const img = $('themePillGlobe'), th = themeOf(state.settings.mapTheme);
  globeThumb(th, { style: state.settings.style }).then((url) => { if (themeOf(state.settings.mapTheme) === th) { img.src = url; img.classList.add('ok'); } }).catch(() => {});
}
let centreThemeDock = () => {};
function toggleThemeDock(open = $('themeDock').hidden) {
  $('themeDock').hidden = !open;
  $('themePill').classList.toggle('open', open);
  if (open) setPlaying(false);
  if (open) centreThemeDock(true);
}
function bindThemeDock() {
  const list = $('tdList'), s = state.settings;
  list.innerHTML = '<i class="td-pad"></i>' + MAP_THEMES.map((th) => `<button class="td" data-theme="${th.id}" title="${esc(th.blurb)}"><span class="tg" style="background:radial-gradient(circle at 35% 30%, ${th.base}, #000 120%)"><img alt="" /></span><span>${esc(th.name)}</span></button>`).join('') + '<i class="td-pad"></i>';
  const items = [...list.querySelectorAll('.td')];
  const paint = () => items.forEach((b) => {
    const th = MAP_THEMES.find((t) => t.id === b.dataset.theme), img = b.querySelector('img');
    globeThumb(th, { style: s.style }).then((url) => { img.src = url; img.classList.add('ok'); }).catch(() => {});
  });
  paint();
  repaintThemeDock = paint;

  // globes swell as they near the ring
  const centreX = () => list.scrollLeft + list.clientWidth / 2;
  const magnify = () => {
    const c = centreX();
    for (const b of items) {
      const d = Math.min(1, Math.abs(b.offsetLeft + b.offsetWidth / 2 - c) / (b.offsetWidth * 1.6));
      b.style.setProperty('--s', (1 - 0.3 * d).toFixed(3));
      b.style.setProperty('--o', (1 - 0.5 * d).toFixed(3));
    }
  };
  const nearest = () => {
    const c = centreX();
    return items.reduce((best, b) => (Math.abs(b.offsetLeft + b.offsetWidth / 2 - c) < Math.abs(best.offsetLeft + best.offsetWidth / 2 - c) ? b : best), items[0]);
  };
  const scrollTo = (b, instant) => list.scrollTo({ left: b.offsetLeft + b.offsetWidth / 2 - list.clientWidth / 2, behavior: instant ? 'instant' : 'smooth' });
  centreThemeDock = (instant) => {
    const b = items.find((x) => x.dataset.theme === s.mapTheme) || items[0];
    requestAnimationFrame(() => { scrollTo(b, instant); magnify(); });
  };
  // the preview switches as each globe reaches the ring (a short pause so a fast flick doesn't load
  // every map on the way)
  let settleTimer = null, raf = 0;
  const settle = () => {
    const b = nearest();
    if (b.dataset.theme !== s.mapTheme) chooseTheme(b.dataset.theme);
  };
  list.addEventListener('scroll', () => {
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; magnify(); });
    clearTimeout(settleTimer); settleTimer = setTimeout(settle, 110);
  }, { passive: true });
  // a mouse wheel scrolls it sideways, one map per notch
  let wheelLock = 0;
  list.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpad sideways swipe: native
    e.preventDefault();
    if (Date.now() < wheelLock) return;
    wheelLock = Date.now() + 160;
    const i = items.indexOf(nearest()) + Math.sign(e.deltaY);
    if (items[i]) scrollTo(items[i]);
  }, { passive: false });
  // drag with the mouse like a phone swipe
  let drag = null;
  list.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, left: list.scrollLeft, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 4) { drag.moved = true; list.classList.add('drag'); }
    if (drag.moved) list.scrollLeft = drag.left - dx / uiScale();
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const moved = drag.moved; drag = null;
    if (moved) { list.classList.remove('drag'); scrollTo(nearest()); list.dataset.justDragged = '1'; setTimeout(() => delete list.dataset.justDragged, 0); }
  });
  list.addEventListener('click', (e) => {
    if (list.dataset.justDragged) return;
    const b = e.target.closest('.td'); if (b) scrollTo(b);
  });
  // a click on the preview around the band closes it; nothing inside reaches the stage
  const dock = $('themeDock');
  dock.addEventListener('click', (e) => { e.stopPropagation(); if (!e.target.closest('.td-band')) toggleThemeDock(false); });
  dock.addEventListener('dblclick', (e) => e.stopPropagation());

  $('tdMore').addEventListener('click', () => { toggleThemeDock(false); showPane('look'); });
  $('tdClose').addEventListener('click', () => toggleThemeDock(false));
  document.addEventListener('keydown', (e) => {
    if ($('themeDock').hidden || ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.key === 'Escape') toggleThemeDock(false);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); e.stopImmediatePropagation();
      const b = items[items.indexOf(nearest()) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (b) scrollTo(b);
    }
  }, true);
  window.addEventListener('resize', () => { if (!$('themeDock').hidden) centreThemeDock(true); });
}


// ================= SIDEWAYS CARD STRIPS (Look / Options sections) =================
// Each style section is one row that scrolls sideways, so the panel stays short however many styles
// exist. Arrow buttons appear while there's more to see; the chosen card is brought into view.
function bindStrips() {
  document.querySelectorAll('.hscroll').forEach((strip) => {
    if (strip.parentElement.classList.contains('hs-wrap')) return;
    const wrap = document.createElement('div'); wrap.className = 'hs-wrap';
    strip.before(wrap); wrap.append(strip);
    const mk = (dir) => {
      const b = document.createElement('button');
      b.className = `hs-arrow ${dir}`; b.type = 'button'; b.title = dir === 'prev' ? 'Previous' : 'More';
      b.innerHTML = '<svg><use href="#i-chev"/></svg>';
      b.addEventListener('click', (e) => { e.stopPropagation(); strip.scrollBy({ left: (dir === 'prev' ? -1 : 1) * strip.clientWidth * 0.8, behavior: 'smooth' }); });
      wrap.append(b);
    };
    mk('prev'); mk('next');
    const edges = () => {
      const max = strip.scrollWidth - strip.clientWidth;
      wrap.classList.toggle('more-left', strip.scrollLeft > 4);
      wrap.classList.toggle('more-right', strip.scrollLeft < max - 4);
    };
    strip.addEventListener('scroll', edges, { passive: true });
    new ResizeObserver(edges).observe(strip);
    // keep the selected card visible (on load, and when a change elsewhere selects another)
    const reveal = () => {
      const on = strip.querySelector('.on'); if (!on) return;
      const l = on.offsetLeft - strip.offsetLeft, r = l + on.offsetWidth;
      if (l < strip.scrollLeft || r > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: Math.max(0, l - 24), behavior: 'smooth' });
    };
    new MutationObserver(() => requestAnimationFrame(reveal)).observe(strip, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(() => { if (strip.clientWidth) reveal(); }).observe(strip);
    edges();
  });
}

// Moving water (water.js): ripples and glints on the sea
const WATER_NAMES = { off: 'Off', subtle: 'Subtle', strong: 'Strong' };
let syncWater = () => {};
function bindWater() {
  const sync = () => {
    const v = state.settings.water || 'auto';
    document.querySelectorAll('#waterMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $('waterName').textContent = v === 'auto' ? `Auto · ${scene.waterStrength() > 0 ? 'on' : 'off'} for ${themeOf(state.settings.mapTheme).name}` : WATER_NAMES[v];
  };
  document.querySelectorAll('#waterMode button').forEach((b) => b.addEventListener('click', () => {
    state.settings.water = b.dataset.v; store.save(); scene.setWater(b.dataset.v); sync();
    if (!state.playing && state.tl) drawFrame(state.t, 0);
  }));
  syncWater = sync; sync();
}
function bindLook() {
  bindWater();
  const s = state.settings;
  const grid = $('themes') || document.createElement('div'); // map styles now live in the preview's map picker
  grid.innerHTML = MAP_THEMES.map((th) => {
    const bg = forStyle(th.bg, s.style) || '#060a13';
    return `<button class="theme" data-theme="${th.id}" title="${esc(th.blurb)}"><div class="tt globe" style="--bg:${bg}"><img alt="" /></div><b>${esc(th.name)}</b><small>${esc(th.blurb)}</small></button>`;
  }).join('');
  // same round globes as the map picker
  paintThemeCards = () => grid.querySelectorAll('.theme').forEach((b) => {
    const th = MAP_THEMES.find((t) => t.id === b.dataset.theme), img = b.querySelector('img');
    b.querySelector('.tt').style.setProperty('--bg', forStyle(th.bg, s.style) || '#060a13');
    globeThumb(th, { size: 160, style: s.style }).then((url) => { img.src = url; img.classList.add('ok'); }).catch(() => {});
  });
  paintThemeCards();
  const markTheme = () => {
    grid.querySelectorAll('.theme').forEach((b) => b.classList.toggle('on', b.dataset.theme === s.mapTheme));
    $('tdList').querySelectorAll('.td').forEach((b) => b.classList.toggle('on', b.dataset.theme === s.mapTheme));
    if (!$('themeDock').hidden) centreThemeDock();
    if ($('themeName')) $('themeName').textContent = themeOf(s.mapTheme).name;
    paintPillGlobe();
  };
  chooseTheme = (id) => {
    if (!MAP_THEMES.some((t) => t.id === id)) return;
    s.mapTheme = id;
    // a light map gets the vehicle outline (the white plane disappears on it); dark maps don't need it
    s.vehicleOutline = isLightTheme(s.mapTheme); $('vehicleOutline').checked = s.vehicleOutline; scene.setVehicleOutline(s.vehicleOutline);
    // night maps turn the vehicle lights on (and the day maps off)
    s.vehicleLights = isNightTheme(s.mapTheme); $('vehicleLights').checked = s.vehicleLights; scene.setNightLights(s.vehicleLights);
    markTheme(); applyLook(); store.save(); paintLineStyles(); paintLabels(); paintBackgrounds(); paintPulses(); paintTitleCards(); paintEndCards();
    if (ready()) { setPlaying(false); seek(state.t); } else drawFrame(state.t, 0);
  };
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.theme'); if (!b) return;
    chooseTheme(b.dataset.theme);
  });
  bindThemeDock();
  markTheme();
  const sw = $('routeColors');
  const pal = (c) => `linear-gradient(135deg, ${c.map((x, i) => `${x} ${(i / c.length) * 100}% ${((i + 1) / c.length) * 100}%`).join(', ')})`;
  sw.innerHTML = '<button class="swatch auto" data-rc="auto">Auto</button>'
    + Object.entries(ROUTE_PALETTES).map(([id, p]) => `<button class="swatch" data-rc="${id}" title="${p.name}" style="background:${pal(p.colors)}"></button>`).join('')
    + '<hr/>' + ROUTE_SOLIDS.map((c) => `<button class="swatch" data-rc="${c}" title="${c}" style="background:${c}"></button>`).join('')
    + '<label class="swatch custom" title="Pick any colour"><input type="color" id="routeCustom" /></label>';
  const markColor = () => {
    let hit = false;
    sw.querySelectorAll('[data-rc]').forEach((b) => { const on = b.dataset.rc.toLowerCase() === (s.routeColor || 'auto').toLowerCase(); b.classList.toggle('on', on); hit ||= on; });
    sw.querySelector('.custom').classList.toggle('on', !hit);
    if (!hit) sw.querySelector('.custom').style.background = s.routeColor;
    $('routeColorName').textContent = routeColorLabel(s.routeColor);
  };
  const setColor = (rc) => {
    s.routeColor = rc; markColor(); applyLook(); paintLineStyles(); paintLabels(); paintPulses();
    const t = state.t; rebuild(); if (ready()) { setPlaying(false); seek(Math.max(t, state.tl.legs[0]?.t1 ?? t)); }
  };
  sw.addEventListener('click', (e) => { const b = e.target.closest('[data-rc]'); if (b) setColor(b.dataset.rc); });
  $('routeCustom').addEventListener('input', (e) => setColor(e.target.value));
  const lw = $('lineWidth');
  const lwText = (v) => (v < 0.75 ? 'Thin' : v < 1.25 ? 'Regular' : v < 1.8 ? 'Bold' : 'Extra bold') + ` · ${Math.round(v * 100)}%`;
  lw.value = s.lineWidth || 1; $('lineWidthVal').textContent = lwText(+lw.value);
  lw.addEventListener('input', () => {
    s.lineWidth = +lw.value; $('lineWidthVal').textContent = lwText(s.lineWidth);
    if (ready() && state.t < (state.tl.legs[0]?.t1 ?? 0)) state.t = state.tl.legs[Math.min(1, state.tl.legs.length - 1)].t1;
    setPlaying(false); scheduleRebuild();
  });
  bindHighlight();
  bindBackgrounds();
  bindLineStyles();
  bindPulses();
  bindLabels();
  $('lookReset').addEventListener('click', () => {
    Object.assign(s, LOOK_DEFAULTS);
    lw.value = 1; $('lineWidthVal').textContent = lwText(1);
    markTheme(); syncHighlight(); setColor('auto'); paintBackgrounds(); paintPulses();
    toast('Look reset to Satellite, auto colours');
  });
  $('themePill').addEventListener('click', (e) => { e.stopPropagation(); toggleThemeDock(); });
  markTheme(); markColor();
  // every slider paints its blue fill up to the knob
  const fillAll = () => document.querySelectorAll('.pane input[type=range]').forEach(setRangeFill);
  document.addEventListener('input', (e) => { if (e.target.matches?.('input[type=range]')) setRangeFill(e.target); });
  $('lookReset').addEventListener('click', () => setTimeout(fillAll));
  fillAll();
}

// ---- space background (drawn under the transparent globe canvas) ----
function drawBackground(ctx, t) {
  const tl = state.tl; if (!tl) return;
  spaceBg.draw(ctx, t, scene, tl.W, tl.H, state.settings.background || 'auto', scene.bgFill);
}
let paintBackgrounds = () => {};
function bindBackgrounds() {
  const s = state.settings, box = $('bgs');
  box.innerHTML = BACKGROUNDS.map((b) => `<button class="lcard" data-bg="${b.id}" title="${esc(b.blurb)}"><div class="lt"><canvas width="180" height="240"></canvas></div><b>${esc(b.name)}</b></button>`).join('');
  let painted = '';
  paintBackgrounds = () => {
    const cur = s.background || 'auto';
    box.querySelectorAll('.lcard').forEach((b) => b.classList.toggle('on', b.dataset.bg === cur));
    $('bgName').textContent = (BACKGROUNDS.find((b) => b.id === cur) || BACKGROUNDS[0]).name;
    const th = themeOf(s.mapTheme);
    const key = `${scene.bgFill}|${th.id}|${s.style}`;
    if (painted === key) return;
    painted = key;
    const paintAll = (globe) => box.querySelectorAll('.lcard').forEach((b) => spaceBg.preview(b.querySelector('canvas'), b.dataset.bg, scene.bgFill, globe));
    paintAll(null); // placeholder globe straight away, the real one when it's ready
    globeThumb(th, { size: 160, style: s.style }).then((url) => {
      const im = new Image();
      im.onload = () => { if (painted === key) paintAll(im); };
      im.src = url;
    }).catch(() => {});
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.lcard'); if (!b) return;
    s.background = b.dataset.bg; paintBackgrounds(); store.save();
    // show it on a moment where the globe is small: the opening shot
    if (ready()) { setPlaying(false); seek(Math.min(state.t, 1.4)); } else drawFrame(state.t, 0);
  });
  paintBackgrounds();
}

// ---- landing pulse ----
// cards show each effect on a small tilted map; hover (or tap) plays it, the video uses the same drawLanding()
let paintPulses = () => {};
// Each card is a tiny scene: the current map tilted into perspective, a plane gliding in with its
// shadow, touch-down, then the real drawLanding() effect the video uses.
const PULSE_LOOP = 3.0, TOUCH = 1.05; // seconds per loop, touch-down moment within it
const pulseGrounds = new Map();
function pulseGround(W, H, th, style, swatch) {
  const key = `${W}x${H}|${th.id}|${style}|${swatch ? 1 : 0}`;
  if (pulseGrounds.has(key)) return pulseGrounds.get(key);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), hz = H * 0.2, sky = forStyle(th.bg, style) || '#060a13';
  // sky with a faint glow on the horizon
  const sk = g.createLinearGradient(0, 0, 0, hz + 6);
  sk.addColorStop(0, sky); sk.addColorStop(1, '#1b2a44');
  g.fillStyle = sk; g.fillRect(0, 0, W, hz + 6);
  // ground: rows of the map swatch, squeezed towards the horizon (cheap perspective)
  if (swatch) {
    for (let yy = Math.floor(hz); yy < H; yy++) {
      const t = (yy - hz) / (H - hz), v = Math.pow(t, 0.62), w = W * (0.9 + 1.5 * t);
      g.drawImage(swatch, 0, Math.min(255, v * 255), 256, 1, (W - w) / 2, yy, w, 1.4);
    }
  } else {
    const gr = g.createLinearGradient(0, hz, 0, H);
    gr.addColorStop(0, th.base); gr.addColorStop(1, '#0b1626');
    g.fillStyle = gr; g.fillRect(0, hz, W, H - hz);
  }
  // atmosphere: haze into the distance, vignette at the edges
  const fog = g.createLinearGradient(0, hz - 2, 0, hz + (H - hz) * 0.55);
  fog.addColorStop(0, sky); fog.addColorStop(0.08, hexToRgba(sky, 0.85)); fog.addColorStop(1, hexToRgba(sky, 0));
  g.fillStyle = fog; g.fillRect(0, hz - 2, W, H);
  const vg = g.createRadialGradient(W / 2, H * 0.62, H * 0.25, W / 2, H * 0.62, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  pulseGrounds.set(key, c);
  return c;
}
function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
const PLANE_PATH = new Path2D('M14 0 L4 -1.6 L-1 -11 L-3.4 -11 L-0.6 -1.6 L-8 -1.4 L-10.4 -5 L-12 -5 L-10.6 0 L-12 5 L-10.4 5 L-8 1.4 L-0.6 1.6 L-3.4 11 L-1 11 L4 1.6 Z');
function drawPulseCard(cv, id, t, swatch) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, k = W / 240; // effects sized to read on a small card
  const th = themeOf(state.settings.mapTheme), style = state.settings.style;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(pulseGround(W, H, th, style, swatch), 0, 0);
  const x = W * 0.54, y = H * 0.64, B = [1, 0, 0, 0.42];
  const col = firstRouteColor();
  // whole-scene fade at the loop seam
  const seam = Math.min(1, t / 0.18, (PULSE_LOOP - t) / 0.3);
  g.globalAlpha = Math.max(0, seam);
  // approach: ground track from the upper left, altitude easing to zero at touch-down
  const u = Math.min(1, t / TOUCH), e = 1 - Math.pow(1 - u, 2.2);
  const sx = x - W * 0.62, sy = y - H * 0.3;
  const gx = sx + (x - sx) * e, gy = sy + (y - sy) * e;
  const alt = H * 0.34 * Math.pow(1 - e, 1.25);
  const head = Math.atan2((y - sy) * 0.42, x - sx);
  // route trail behind the plane
  if (t > 0.02) {
    g.save(); g.lineCap = 'round';
    const tr = g.createLinearGradient(sx, sy, gx, gy);
    tr.addColorStop(0, hexToRgba(col, 0)); tr.addColorStop(1, hexToRgba(col, 0.95));
    g.strokeStyle = tr; g.lineWidth = 3.2 * k;
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const q = (i / 24) * e, qx = sx + (x - sx) * q, qy = sy + (y - sy) * q, qa = H * 0.34 * Math.pow(1 - q, 1.25);
      i ? g.lineTo(qx, qy - qa) : g.moveTo(qx, qy - qa);
    }
    g.stroke(); g.restore();
  }
  // the landing effect itself (same code as the video), from touch-down on
  const dt = t - TOUCH;
  if (dt > -0.06) {
    g.save();
    drawLanding(g, id, { x, y, B, dt, k, S: 1, col, seed: 0, ink: th.ink === 'dark' ? '#111' : '#fff', halo: (a) => `rgba(0,0,0,${a})` });
    g.restore();
  }
  // city dot
  g.fillStyle = th.ink === 'dark' ? '#111' : '#fff';
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4 * k;
  g.beginPath(); g.arc(x, y, 4.2 * k, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  // plane + shadow: glides in, flares, settles and fades into the pulse
  const pa = t < TOUCH ? 1 : Math.max(0, 1 - (t - TOUCH) / 0.28);
  if (pa > 0) {
    const sc = k * (1.25 + 0.3 * e) * (t < TOUCH ? 1 : 1 - 0.35 * (1 - pa));
    g.save(); g.translate(gx + alt * 0.18, gy + 2 * k); g.scale(1, 0.42); g.rotate(head);
    g.globalAlpha *= pa * (0.18 + 0.32 * e); g.fillStyle = '#000'; g.filter = `blur(${(1.5 + 4 * (1 - e)) * k}px)`;
    g.scale(sc, sc); g.fill(PLANE_PATH); g.restore();
    g.save(); g.translate(gx, gy - alt); g.rotate(head - 0.12 * (1 - e)); g.scale(sc, sc * (0.82 + 0.18 * e));
    g.globalAlpha *= pa;
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
    g.fillStyle = '#fff'; g.fill(PLANE_PATH);
    g.shadowColor = 'transparent'; g.lineWidth = 1 / sc; g.strokeStyle = 'rgba(0,0,0,.35)'; g.stroke(PLANE_PATH);
    g.fillStyle = col; g.beginPath(); g.ellipse(-10.5, 0, 1.4, 4.2, 0, 0, Math.PI * 2); g.fill(); // tail fin in the route colour
    g.restore();
  }
  g.globalAlpha = 1;
  // soft glass sheen across the top
  const sh = g.createLinearGradient(0, 0, 0, H * 0.45);
  sh.addColorStop(0, 'rgba(255,255,255,.07)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H * 0.45);
}
function bindPulses() {
  const s = state.settings, box = $('pulses');
  box.innerHTML = LANDING_PULSES.map((p) => `<button class="lcard pcard" data-pulse="${p.id}"><div class="lt"><canvas></canvas></div><b>${esc(p.name)}</b><small>${esc(p.blurb)}</small></button>`).join('');
  // the frame each card rests on: the effect at its most telling moment
  const still = (id) => TOUCH + (id === 'minimal' ? 1.1 : id === 'beacon' ? 0.45 : id === 'burst' ? 0.42 : id === 'wave' ? 0.4 : 0.34);
  const cards = [...box.querySelectorAll('.lcard')];
  let swatch = null, swatchKey = '';
  const fit = (cv) => { // crisp on retina: canvas pixels follow the card's size
    const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    const w = Math.round((r.width || 120) * d), h = Math.round(w * (r.height && r.width ? r.height / r.width : 0.91));
    if (cv.width !== w || cv.height !== h) { cv.width = Math.max(120, w); cv.height = Math.max(110, h); }
  };
  const anims = new Map(); // card → { raf, start }
  const visible = new Set();
  const frame = (b, now) => {
    const a = anims.get(b); if (!a) return;
    const t = ((now - a.start) / 1000) % PULSE_LOOP;
    drawPulseCard(b.querySelector('canvas'), b.dataset.pulse, t, swatch);
    a.raf = requestAnimationFrame((n) => frame(b, n));
  };
  const play = (b, from = 0) => {
    if (anims.has(b) || !visible.has(b)) return;
    const a = { raf: 0, start: performance.now() - from * 1000 };
    anims.set(b, a); a.raf = requestAnimationFrame((n) => frame(b, n));
  };
  const rest = (b) => {
    const a = anims.get(b); if (a) { cancelAnimationFrame(a.raf); anims.delete(b); }
    drawPulseCard(b.querySelector('canvas'), b.dataset.pulse, still(b.dataset.pulse), swatch);
  };
  const current = () => (LANDING_PULSES.some((p) => p.id === s.pulse) ? s.pulse : 'shockwave');
  // only the chosen card loops on its own (and only while on screen); others play on hover
  const sync = () => cards.forEach((b) => {
    const live = b.matches(':hover') || (b.dataset.pulse === current() && !document.hidden);
    if (live && visible.has(b)) play(b); else rest(b);
  });
  const io = new IntersectionObserver((ents) => { ents.forEach((en) => (en.isIntersecting ? visible.add(en.target) : visible.delete(en.target))); sync(); });
  cards.forEach((b) => io.observe(b));
  document.addEventListener('visibilitychange', sync);
  cards.forEach((b) => {
    const id = b.dataset.pulse;
    b.addEventListener('mouseenter', () => { rest(b); play(b); });
    b.addEventListener('mouseleave', () => (id === current() ? null : rest(b)));
    b.addEventListener('click', () => {
      s.pulse = id; paintPulses(); store.save();
      // show it for real on the first landing
      if (ready() && state.tl.legs.length) {
        const leg = state.tl.legs[0];
        setPlaying(false); overlay.reset(); seek(Math.max(0, leg.t1 - 0.35)); setPlaying(true);
        const until = leg.t1 + 1.5;
        const halt = () => { if (!state.playing) return; if (state.t >= until) setPlaying(false); else requestAnimationFrame(halt); };
        requestAnimationFrame(halt);
      } else drawFrame(state.t, 0);
    });
  });
  paintPulses = () => {
    const cur = current(), th = themeOf(s.mapTheme), key = `${th.id}|${s.style}`;
    cards.forEach((b) => { b.classList.toggle('on', b.dataset.pulse === cur); fit(b.querySelector('canvas')); });
    $('pulseName').textContent = (LANDING_PULSES.find((p) => p.id === cur) || LANDING_PULSES[0]).name;
    cards.forEach((b) => { const a = anims.get(b); if (a) { cancelAnimationFrame(a.raf); anims.delete(b); } });
    sync();
    if (swatchKey !== key) {
      swatchKey = key; swatch = null;
      mapSwatch(th, { style: s.style }).then((url) => {
        const im = new Image();
        im.onload = () => { if (swatchKey === key) { swatch = im; cards.forEach((b) => { if (!anims.has(b)) rest(b); }); } };
        im.src = url;
      }).catch(() => {});
    }
  };
  // the panel may be hidden at start (0-size cards): size the canvases once it's shown
  new ResizeObserver(() => paintPulses()).observe(box);
  paintPulses();
}

// ---- line styles ----
function firstRouteColor() {
  const pal = routePalette(state.settings.routeColor);
  return pal ? pal[0] : state.settings.style === 'journey' ? '#3D8BF7' : PALETTE[0];
}
function drawLinePreview(cv, style, color) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const a = [W * 0.1, H * 0.78], c = [W * 0.48, H * 0.02], b = [W * 0.84, H * 0.5];
  const path = () => { g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...c, ...b); };
  g.lineCap = 'round';
  if (style === 'line') { g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.25)'; path(); g.stroke(); g.lineWidth = 5; g.strokeStyle = color; path(); g.stroke(); }
  if (style === 'neon') { g.shadowColor = color; g.shadowBlur = 14; g.lineWidth = 7; g.strokeStyle = color; path(); g.stroke(); g.shadowBlur = 6; g.shadowColor = '#fff'; g.lineWidth = 2.5; g.strokeStyle = '#fff'; path(); g.stroke(); g.shadowBlur = 0; }
  if (style === 'progress') { g.lineWidth = 6; g.strokeStyle = color; path(); g.stroke(); g.setLineDash([7, 7]); g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; path(); g.stroke(); g.setLineDash([]); }
  if (style === 'contrail') { const gr = g.createLinearGradient(a[0], 0, b[0], 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.45, 'rgba(255,255,255,.15)'); gr.addColorStop(1, 'rgba(255,255,255,.95)'); g.shadowColor = 'rgba(255,255,255,.8)'; g.shadowBlur = 8; g.lineWidth = 6; g.strokeStyle = gr; path(); g.stroke(); g.shadowBlur = 0; }
  if (style === 'dashed') { g.setLineDash([11, 8]); g.lineWidth = 4.5; g.strokeStyle = color; path(); g.stroke(); g.setLineDash([]); }
  // little plane at the head
  g.save(); g.translate(...b); g.rotate(Math.atan2(b[1] - c[1], b[0] - c[0]));
  g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 3;
  g.beginPath(); g.moveTo(9, 0); g.lineTo(-7, -2); g.lineTo(-7, 2); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(1, 0); g.lineTo(-4, -9); g.lineTo(-6, -9); g.lineTo(-3, 0); g.lineTo(-6, 9); g.lineTo(-4, 9); g.closePath(); g.fill();
  g.restore();
  // origin dot
  g.fillStyle = '#fff'; g.beginPath(); g.arc(...a, 4, 0, Math.PI * 2); g.fill();
}
// card backgrounds: the selected map as it looks up close (graded + tinted), base colour until it loads
function setCardMap(box, th) {
  const style = state.settings.style, want = `${th.id}|${style}`;
  box.dataset.map = want;
  box.querySelectorAll('.lt').forEach((el) => { el.style.backgroundColor = th.base; });
  mapSwatch(th, { style }).then((url) => {
    if (box.dataset.map !== want) return; // a newer map was picked meanwhile
    box.querySelectorAll('.lt').forEach((el) => { el.style.backgroundImage = `url(${url})`; });
  }).catch(() => {});
}
let paintLineStyles = () => {};
function bindLineStyles() {
  const s = state.settings, box = $('lineStyles');
  box.innerHTML = LINE_STYLES.map((ls) => `<button class="lcard" data-ls="${ls.id}"><div class="lt"><canvas width="220" height="105"></canvas></div><b>${ls.name}</b></button>`).join('');
  paintLineStyles = () => {
    const col = firstRouteColor();
    setCardMap(box, themeOf(s.mapTheme));
    box.querySelectorAll('.lcard').forEach((b) => {
      b.classList.toggle('on', b.dataset.ls === (s.lineStyle || 'line'));
      drawLinePreview(b.querySelector('canvas'), b.dataset.ls, col);
    });
    $('lineStyleName').textContent = (LINE_STYLES.find((x) => x.id === (s.lineStyle || 'line')) || LINE_STYLES[0]).name;
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.lcard'); if (!b) return;
    s.lineStyle = b.dataset.ls; paintLineStyles(); applyLook();
    rebuild();
    if (ready()) { const L = state.tl.legs[Math.min(2, state.tl.legs.length - 1)]; setPlaying(false); seek(L.t0 + (L.t1 - L.t0) * 0.7); }
  });
  paintLineStyles();
}

// ---- city labels ----
let paintLabels = () => {};
function bindLabels() {
  const s = state.settings, box = $('labelStyles'), fonts = $('labelFonts');
  const set = (patch) => {
    s.labels = { ...labelOpts(), ...patch };
    paintLabels(); store.save();
    ensureLabelFont().then(() => paintLabels());
    if (ready()) { setPlaying(false); const L = state.tl.legs[0]; seek(Math.max(state.t, L ? L.t1 + 0.3 : state.t)); } else drawFrame(state.t, 0);
  };
  box.innerHTML = LABEL_STYLES.map((ls) => `<button class="lcard" data-lb="${ls.id}"><div class="lt"><canvas width="200" height="138"></canvas></div><b>${ls.name}</b></button>`).join('');
  fonts.innerHTML = Object.entries(LABEL_FONTS).map(([id, f]) => `<button data-font="${id}" style="font-family:${f.family.replace(/"/g, "'")};font-weight:${f.weight}">${f.name}</button>`).join('');
  box.addEventListener('click', (e) => { const b = e.target.closest('.lcard'); if (b) set({ style: b.dataset.lb }); });
  fonts.addEventListener('click', (e) => { const b = e.target.closest('[data-font]'); if (b) set({ font: b.dataset.font }); });
  const pct = (v) => `${Math.round(v * 100)}%`;
  $('labelSize').addEventListener('input', (e) => { $('labelSizeVal').textContent = pct(+e.target.value); set({ size: +e.target.value }); });
  $('labelFlag').addEventListener('change', (e) => set({ flag: e.target.checked }));
  $('labelCaps').addEventListener('change', (e) => set({ caps: e.target.checked }));
  paintLabels = () => {
    const L = labelOpts(), th = themeOf(s.mapTheme);
    setCardMap(box, th);
    box.querySelectorAll('.lcard').forEach((b) => {
      b.classList.toggle('on', b.dataset.lb === L.style);
      overlay.previewLabel(b.querySelector('canvas'), { ...L, style: b.dataset.lb === 'auto' ? (s.style === 'journey' ? 'pill' : 'shadow') : b.dataset.lb }, 'Lisbon', 'PT', th.ink);
    });
    fonts.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.font === L.font));
    $('labelSize').value = L.size; $('labelSizeVal').textContent = pct(L.size); setRangeFill($('labelSize'));
    $('labelFlag').checked = L.flag !== false; $('labelCaps').checked = !!L.caps;
    $('labelSummary').textContent = `${(LABEL_STYLES.find((x) => x.id === L.style) || LABEL_STYLES[0]).name}, ${(LABEL_FONTS[L.font] || LABEL_FONTS.inter).name}`;
  };
  paintLabels();
  // fonts for the font buttons themselves (and the previews) arrive asynchronously
  document.fonts.ready.then(() => paintLabels());
  Promise.all(Object.values(LABEL_FONTS).map((f) => document.fonts.load(`${f.weight} 30px ${f.family}`).catch(() => {}))).then(() => paintLabels());
  ensureLabelFont();
}

// ---- country highlight controls ----
const HL_MODE_NAMES = { both: 'Fill + outline', outline: 'Outline', fill: 'Fill', off: 'Off' };
const HL_PERSIST_NAMES = { flash: 'on entry', current: 'while there', visited: 'all visited' };
let syncHighlight = () => {};
function bindHighlight() {
  const s = state.settings;
  const set = (patch, { geometry = false } = {}) => {
    s.hl = { ...hlOpts(), ...patch };
    syncHighlight(); applyLook();
    if (geometry) rebuild(); else store.save();
    previewHighlight();
  };
  const sw = $('hlColors');
  sw.innerHTML = '<button class="swatch auto" data-hc="auto" title="Theme colour, or the route colour when it is a single colour">Auto</button>'
    + '<button class="swatch auto" data-hc="route" title="Each country takes the colour of the route leg that arrives there">Match route</button>'
    + Object.entries(ROUTE_PALETTES).map(([id, p]) => `<button class="swatch" data-hc="${id}" title="${esc(p.name)}: a different colour for each country" style="background:linear-gradient(135deg, ${p.colors.map((x, i) => `${x} ${(i / p.colors.length) * 100}% ${((i + 1) / p.colors.length) * 100}%`).join(', ')})"></button>`).join('') + '<hr/>'
    + ['#FFFFFF', '#84BDFF', '#1557FF', '#FFC86B', '#FF4D4D', '#22C55E', '#A855F7', '#FF5FA2', '#111827'].map((c) => `<button class="swatch" data-hc="${c}" title="${c}" style="background:${c}"></button>`).join('')
    + '<label class="swatch custom" title="Pick any colour"><input type="color" id="hlCustom" /></label>';
  sw.addEventListener('click', (e) => { const b = e.target.closest('[data-hc]'); if (b) set({ color: b.dataset.hc }); });
  $('hlCustom').addEventListener('input', (e) => set({ color: e.target.value }));
  document.querySelectorAll('#hlMode button').forEach((b) => b.addEventListener('click', () => set({ mode: b.dataset.v })));
  document.querySelectorAll('#hlPersist button').forEach((b) => b.addEventListener('click', () => set({ persist: b.dataset.v })));
  const pct = (v) => `${Math.round(v * 100)}%`;
  $('hlFill').addEventListener('input', (e) => { $('hlFillVal').textContent = pct(+e.target.value); set({ fill: +e.target.value }); });
  let wt;
  $('hlWidth').addEventListener('input', (e) => {
    $('hlWidthVal').textContent = pct(+e.target.value);
    s.hl = { ...hlOpts(), width: +e.target.value }; applyLook();
    clearTimeout(wt); wt = setTimeout(() => { rebuild(); previewHighlight(); }, 150);
  });
  $('hlTrace').addEventListener('change', (e) => set({ trace: e.target.checked }));
  $('hlGlow').addEventListener('change', (e) => set({ glow: e.target.checked }, { geometry: true }));
  syncHighlight = () => {
    const hl = hlOpts();
    document.querySelectorAll('#hlMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === hl.mode));
    document.querySelectorAll('#hlPersist button').forEach((b) => b.classList.toggle('on', b.dataset.v === hl.persist));
    let hit = false;
    sw.querySelectorAll('[data-hc]').forEach((b) => { const on = b.dataset.hc.toLowerCase() === String(hl.color).toLowerCase(); b.classList.toggle('on', on); hit ||= on; });
    sw.querySelector('.custom').classList.toggle('on', !hit);
    sw.querySelector('.custom').style.background = hit ? '' : hl.color;
    $('hlFill').value = hl.fill; $('hlFillVal').textContent = pct(hl.fill);
    $('hlWidth').value = hl.width; $('hlWidthVal').textContent = pct(hl.width);
    setRangeFill($('hlFill')); setRangeFill($('hlWidth'));
    $('hlTrace').checked = hl.trace !== false; $('hlGlow').checked = !!hl.glow;
    $('hlGroup').classList.toggle('off', hl.mode === 'off');
    $('hlFillRow').classList.toggle('hide', hl.mode === 'outline');
    $('hlWidthRow').classList.toggle('hide', hl.mode === 'fill');
    $('hlSwitches').classList.toggle('hide', hl.mode === 'fill');
    $('hlSummary').textContent = hl.mode === 'off' ? 'Off' : `${HL_MODE_NAMES[hl.mode]}, ${HL_PERSIST_NAMES[hl.persist]}`;
  };
  syncHighlight();
}
// jump the preview to a moment that shows the highlight
function previewHighlight() {
  if (!ready()) { drawFrame(state.t, 0); return; }
  const tl = state.tl, hl = hlOpts();
  const seg = tl.segs.find((g, i) => i > 0 && g.cc) || tl.segs[0];
  let t = seg ? seg.tIn + (hl.trace === false ? 0.3 : 0.55) : state.t;
  if (hl.persist === 'visited') t = Math.max(t, tl.statsStart - 0.6);
  else if (hl.persist === 'current' && seg) t = Math.min(seg.tOut - 0.2, seg.tIn + 1.4);
  setPlaying(false); seek(t);
}

// ---- intro & outro ----
// tiny looping sketches of each camera move for the picker (p = 0..1)
function drawMotion(cv, kind, id, p) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
  g.fillStyle = '#05070d'; g.fillRect(0, 0, W, H);
  const R = rngStars(cv);
  for (const [x, y, a] of R) { g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x * W, y * H, 1.2, 1.2); }
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const globe = (r, rot = 0, y = cy, tilt = 1) => {
    if (r <= 0.5) return;
    g.save();
    const gr = g.createRadialGradient(cx - r * 0.3, y - r * 0.3, r * 0.1, cx, y, r);
    gr.addColorStop(0, '#3b7bd6'); gr.addColorStop(1, '#0b2350');
    g.fillStyle = gr; g.beginPath(); g.ellipse(cx, y, r, r * tilt, 0, 0, Math.PI * 2); g.fill();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const ph = ((i / 6) * Math.PI + rot) % Math.PI;
      const w = Math.abs(Math.cos(ph)) * r;
      g.beginPath(); g.ellipse(cx, y, w, r * tilt, 0, 0, Math.PI * 2); g.stroke();
    }
    for (let j = -2; j <= 2; j++) { g.beginPath(); g.ellipse(cx, y + (j * r * tilt) / 3, r * Math.sqrt(1 - (j / 3) ** 2), 2, 0, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#5AA9FF'; g.beginPath(); g.arc(cx + r * 0.12, y - r * 0.08 * tilt, Math.max(2, r * 0.05), 0, Math.PI * 2); g.fill();
    g.restore();
    g.strokeStyle = 'rgba(170,200,255,.5)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(cx, y, r, r * tilt, 0, 0, Math.PI * 2); g.stroke();
  };
  const bars = (a, y = H * 0.82) => { g.globalAlpha = a; g.fillStyle = '#fff'; for (let i = 0; i < 4; i++) g.fillRect(W * (0.14 + i * 0.2), y, W * 0.12, 5); g.globalAlpha = 1; };
  const titleBar = (a, y = cy, w = 0.5) => { g.globalAlpha = a; g.fillStyle = '#fff'; g.fillRect(cx - (W * w) / 2, y - 4, W * w, 8); g.globalAlpha = 1; };
  const M = Math.min(W, H);
  if (kind === 'intro') {
    if (id === 'classic') { const r = p < 0.45 ? M * (0.6 - 0.25 * ease(p / 0.45)) : M * (0.35 + 0.9 * ease((p - 0.45) / 0.55)); globe(r); titleBar(Math.sin(Math.min(1, p / 0.5) * Math.PI) * 0.9); }
    if (id === 'spin') { globe(M * (p < 0.65 ? 0.34 : 0.34 + 1.0 * ease((p - 0.65) / 0.35)), ease(Math.min(1, p / 0.7)) * Math.PI * 2.2); titleBar(Math.sin(Math.min(1, p / 0.6) * Math.PI) * 0.9, cy - M * 0.05, 0.45 * Math.min(1, p * 3)); }
    if (id === 'dive') globe(M * 0.06 * Math.pow(25, ease(p)), p * 1.2);
    if (id === 'drone') {
      const y = cy + M * 0.25, rr = M * (0.9 - 0.45 * ease(p));
      g.save(); g.translate(cx, y); g.rotate(-1.4 * (1 - ease(p))); g.translate(-cx, -y);
      g.strokeStyle = 'rgba(120,170,255,.35)';
      for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(cx - rr, y + i * rr * 0.12 * (0.3 + 0.7 * ease(p))); g.lineTo(cx + rr, y + i * rr * 0.12 * (0.3 + 0.7 * ease(p))); g.stroke(); g.beginPath(); g.moveTo(cx + i * rr * 0.22, y - rr * 0.5); g.lineTo(cx + i * rr * 0.22, y + rr * 0.5); g.stroke(); }
      g.restore();
      g.fillStyle = '#5AA9FF'; g.beginPath(); g.arc(cx, y, 4, 0, Math.PI * 2); g.fill();
      g.globalAlpha = Math.min(1, p * 3) * (1 - Math.max(0, (p - 0.8) * 5)); g.fillStyle = '#1557FF'; g.fillRect(W * 0.1, H * 0.72, 3, 18); g.fillStyle = '#fff'; g.fillRect(W * 0.1 + 7, H * 0.72 + 3, W * 0.4, 6); g.fillRect(W * 0.1 + 7, H * 0.72 + 12, W * 0.25, 3); g.globalAlpha = 1;
    }
    if (id === 'fade') { globe(M * 1.1); g.fillStyle = `rgba(0,0,0,${1 - Math.min(1, p * 1.6)})`; g.fillRect(0, 0, W, H); titleBar(Math.sin(Math.min(1, p / 0.8) * Math.PI), cy, 0.35); g.fillStyle = 'rgba(255,255,255,.7)'; const l = W * 0.12 * Math.min(1, p * 2); g.fillRect(cx - W * 0.2 - l, cy, l, 1.5); g.fillRect(cx + W * 0.2, cy, l, 1.5); }
    if (id === 'quick') { globe(M * 1.4); g.strokeStyle = '#F28A2E'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + W * 0.2, cy - H * 0.3, cx + W * 0.4 * p, cy - H * 0.15 * p); g.stroke(); }
  } else {
    if (id === 'classic') { globe(M * (1.3 - 0.9 * ease(Math.min(1, p / 0.6)))); bars(Math.max(0, (p - 0.55) / 0.3)); }
    if (id === 'orbit') { globe(M * (1.3 - 0.9 * ease(Math.min(1, p / 0.5))), p * 3); bars(Math.max(0, (p - 0.45) / 0.3)); }
    if (id === 'space') { globe(M * 1.3 * Math.pow(0.1, ease(p))); bars(Math.max(0, (p - 0.5) / 0.3)); }
    if (id === 'tilt') { g.save(); g.translate(cx, cy); g.rotate(-0.12 + p * 0.2); g.translate(-cx, -cy); globe(M * 0.9, p * 0.8, H * 1.0, 0.45); g.restore(); bars(Math.max(0, (p - 0.4) / 0.3), H * 0.2); }
    if (id === 'fade') { globe(M * (1.2 + 0.2 * p)); g.fillStyle = `rgba(0,0,0,${Math.min(1, p * 2)})`; g.fillRect(0, 0, W, H); titleBar(Math.max(0, (p - 0.5) / 0.25), cy - 10, 0.5); g.fillStyle = '#1557FF'; g.globalAlpha = Math.max(0, (p - 0.6) / 0.2); g.fillRect(cx - 10, cy + 6, 20, 3); g.globalAlpha = 1; bars(Math.max(0, (p - 0.7) / 0.2), cy + 22); }
  }
}
function rngStars(cv) {
  if (!cv._stars) { let a = 99; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647); cv._stars = Array.from({ length: 40 }, () => [r(), r(), 0.2 + r() * 0.6]); }
  return cv._stars;
}
function bindMotions() {
  const s = state.settings;
  for (const [kind, list, box, label] of [['intro', INTROS, $('intros'), $('introName')], ['outro', OUTROS, $('outros'), $('outroName')]]) {
    box.innerHTML = list.map((m) => `<button class="lcard" data-m="${m.id}"><div class="lt"><canvas width="150" height="136"></canvas></div><b>${esc(m.name)}</b><small>${esc(m.blurb)}</small></button>`).join('');
    const mark = () => {
      box.querySelectorAll('.lcard').forEach((b) => b.classList.toggle('on', b.dataset.m === (s[kind] || 'classic')));
      label.textContent = (list.find((m) => m.id === (s[kind] || 'classic')) || list[0]).name;
    };
    box.querySelectorAll('.lcard').forEach((b) => {
      const cv = b.querySelector('canvas');
      const still = kind === 'intro' ? 0.55 : 0.85;
      drawMotion(cv, kind, b.dataset.m, still);
      let raf = 0, t0 = 0;
      const loop = (now) => { if (!t0) t0 = now; drawMotion(cv, kind, b.dataset.m, ((now - t0) / 2600) % 1); raf = requestAnimationFrame(loop); };
      b.addEventListener('mouseenter', () => { t0 = 0; raf = requestAnimationFrame(loop); });
      b.addEventListener('mouseleave', () => { cancelAnimationFrame(raf); drawMotion(cv, kind, b.dataset.m, still); });
      b.addEventListener('click', () => {
        s[kind] = b.dataset.m; mark(); if (kind === 'intro') paintTitleCards(); else paintEndCards();
        if (b.dataset.m === 'fade') document.fonts.load('700 58px "Playfair Display"').catch(() => {});
        rebuild();
        if (!ready()) return;
        // play the part that changed
        overlay.reset();
        if (kind === 'intro') { seek(0); setPlaying(true); }
        else { seek(Math.max(0, state.tl.outroStart - 0.6)); setPlaying(true); }
      });
    });
    mark();
  }
}

// ================= END SCREEN CARDS =================
// Each card plays the real end screen with the trip's own totals over the current map.
let paintEndCards = () => {};
function bindEndStats() {
  const s = state.settings, box = $('endStats');
  box.innerHTML = END_STATS.map((a) => `<button class="lcard tcard" data-es="${a.id}"><div class="lt"><canvas></canvas></div><b>${esc(a.name)}</b><small>${esc(a.blurb)}</small></button>`).join('');
  const cards = [...box.querySelectorAll('.lcard')];
  let bg = null, bgKey = '';
  const current = () => (END_STATS.some((a) => a.id === s.endStats) ? s.endStats : 'auto');
  const sample = () => {
    const st = state.tl?.stats;
    return st?.places ? st : { places: 9, flights: 8, countries: 4, km: 12480, from: 'Lisbon', to: 'Kyoto', countryNames: ['Portugal', 'Spain', 'Thailand', 'Japan'] };
  };
  const J = () => s.style === 'journey';
  const loopOf = (id) => 0.9 + endStatsSettle(id, J(), sample()) + 1.4;
  const draw = (b, u) => {
    const cv = b.querySelector('canvas'), r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(120, Math.round((r.width || 118) * d)), h = Math.max(110, Math.round((r.height || 107) * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (bg) { const sc = Math.max(w / bg.width, h / bg.height); g.drawImage(bg, (w - bg.width * sc) / 2, (h - bg.height * sc) / 2, bg.width * sc, bg.height * sc); }
    else { g.fillStyle = themeOf(s.mapTheme).base; g.fillRect(0, 0, w, h); }
    const vg = g.createLinearGradient(0, 0, 0, h); vg.addColorStop(0, 'rgba(0,0,0,.25)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    const VW = 640, VH = VW * h / w, z = w / VW;
    g.save(); g.scale(z, z);
    drawEndStats(g, b.dataset.es, u, { W: VW, H: VH, k: 0.6, stats: sample(), title: (state.trip.title || '').trim() || 'Summer Trip', accent: accentColor(), top: s.outro === 'tilt', journey: J() });
    g.restore();
  };
  const rest = (b) => draw(b, endStatsSettle(b.dataset.es, J(), sample()) + 0.6);
  const anims = new Map();
  const play = (b) => {
    if (anims.has(b)) return;
    const a = { raf: 0, start: performance.now() }, L = loopOf(b.dataset.es);
    const frame = (now) => { draw(b, ((now - a.start) / 1000) % L - 0.9); a.raf = requestAnimationFrame(frame); };
    anims.set(b, a); a.raf = requestAnimationFrame(frame);
  };
  const stop = (b) => { const a = anims.get(b); if (a) { cancelAnimationFrame(a.raf); anims.delete(b); } rest(b); };
  cards.forEach((b) => {
    b.addEventListener('mouseenter', () => { stop(b); play(b); });
    b.addEventListener('mouseleave', () => stop(b));
    b.addEventListener('click', () => {
      s.endStats = b.dataset.es; paintEndCards(); store.save();
      if (!s.showStats) { s.showStats = true; $('showStats').checked = true; toast('End stats turned on'); }
      rebuild();
      if (!ready()) return;
      overlay.reset(); setPlaying(false); seek(Math.max(0, state.tl.statsStart - 1.0)); setPlaying(true);
    });
  });
  paintEndCards = () => {
    const cur = current();
    cards.forEach((b) => b.classList.toggle('on', b.dataset.es === cur));
    const a = END_STATS.find((x) => x.id === cur);
    $('endStatsName').textContent = cur === 'auto' ? `Match style · ${END_STATS.find((x) => x.id === endStatsFor('auto', J())).name}` : a.name;
    const th = themeOf(s.mapTheme), key = `${th.id}|${s.style}`;
    if (key !== bgKey) {
      bgKey = key; bg = null;
      mapSwatch(th, { style: s.style }).then((url) => { const im = new Image(); im.onload = () => { if (bgKey === key) { bg = im; cards.forEach((b) => anims.has(b) || rest(b)); } }; im.src = url; }).catch(() => {});
    }
    cards.forEach((b) => anims.has(b) || rest(b));
  };
  new ResizeObserver(() => paintEndCards()).observe(box);
  paintEndCards();
}

// ================= TITLE ANIMATION CARDS =================
// Each card plays the real title animation with the trip's own title, over the current map.
let paintTitleCards = () => {};
function bindTitles() {
  const s = state.settings, box = $('titleAnims');
  box.innerHTML = TITLE_ANIMS.map((a) => `<button class="lcard tcard" data-ta="${a.id}"><div class="lt"><canvas></canvas></div><b>${esc(a.name)}</b><small>${esc(a.blurb)}</small></button>`).join('');
  const cards = [...box.querySelectorAll('.lcard')];
  const LOOP = 3.2, TIN = 0.25, TOUT = 2.1;
  let bg = null, bgKey = '';
  const current = () => (TITLE_ANIMS.some((a) => a.id === s.titleAnim) ? s.titleAnim : 'auto');
  const draw = (b, t) => {
    const cv = b.querySelector('canvas'), r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(120, Math.round((r.width || 118) * d)), h = Math.max(110, Math.round((r.height || 107) * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    // backdrop: the current map, dimmed like a video frame
    if (bg) { const sc = Math.max(w / bg.width, h / bg.height); g.drawImage(bg, (w - bg.width * sc) / 2, (h - bg.height * sc) / 2, bg.width * sc, bg.height * sc); }
    else { g.fillStyle = themeOf(s.mapTheme).base; g.fillRect(0, 0, w, h); }
    const vg = g.createLinearGradient(0, 0, 0, h); vg.addColorStop(0, 'rgba(0,0,0,.35)'); vg.addColorStop(0.5, 'rgba(0,0,0,.15)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    // draw at video scale on a virtual 1080-wide frame, scaled down, so type sits as in the video
    const VW = 640, VH = VW * h / w, z = w / VW;
    g.save(); g.scale(z, z);
    const tl = state.tl, id = titleAnimFor(b.dataset.ta, s.intro);
    const title = (state.trip.title || '').trim() || 'Summer Trip';
    const stats = tl?.stats?.places ? tl.stats : { places: 8, countries: 4, km: 12480 };
    drawTitleAnim(g, id, t, { W: VW, H: VH, k: 1.25, title, stats, accent: accentColor(), tin: TIN, tout: TOUT });
    g.restore();
  };
  const rest = (b) => draw(b, TIN + 1.2);
  const anims = new Map();
  const play = (b) => {
    if (anims.has(b)) return;
    const a = { raf: 0, start: performance.now() };
    const frame = (now) => { draw(b, ((now - a.start) / 1000) % LOOP); a.raf = requestAnimationFrame(frame); };
    anims.set(b, a); a.raf = requestAnimationFrame(frame);
  };
  const stop = (b) => { const a = anims.get(b); if (a) { cancelAnimationFrame(a.raf); anims.delete(b); } rest(b); };
  cards.forEach((b) => {
    b.addEventListener('mouseenter', () => { stop(b); play(b); });
    b.addEventListener('mouseleave', () => stop(b));
    b.addEventListener('click', () => {
      s.titleAnim = b.dataset.ta; paintTitleCards(); store.save();
      if (titleAnimFor(s.titleAnim, s.intro) === 'elegant') document.fonts.load('700 58px "Playfair Display"').catch(() => {});
      if (!s.showTitle) { s.showTitle = true; $('showTitle').checked = true; toast('Opening title turned on'); }
      rebuild();
      if (!ready()) return;
      overlay.reset(); setPlaying(false); seek(Math.max(0, state.tl.titleIn - 0.15)); setPlaying(true);
      const until = state.tl.titleOut + 0.9;
      const halt = () => { if (!state.playing) return; if (state.t >= until) setPlaying(false); else requestAnimationFrame(halt); };
      requestAnimationFrame(halt);
    });
  });
  paintTitleCards = () => {
    const cur = current();
    cards.forEach((b) => b.classList.toggle('on', b.dataset.ta === cur));
    const a = TITLE_ANIMS.find((x) => x.id === cur);
    $('titleAnimName').textContent = cur === 'auto' ? `Match intro · ${TITLE_ANIMS.find((x) => x.id === titleAnimFor('auto', s.intro)).name}` : a.name;
    const th = themeOf(s.mapTheme), key = `${th.id}|${s.style}`;
    if (key !== bgKey) {
      bgKey = key; bg = null;
      mapSwatch(th, { style: s.style }).then((url) => { const im = new Image(); im.onload = () => { if (bgKey === key) { bg = im; cards.forEach((b) => anims.has(b) || rest(b)); } }; im.src = url; }).catch(() => {});
    }
    cards.forEach((b) => anims.has(b) || rest(b));
  };
  new ResizeObserver(() => paintTitleCards()).observe(box);
  paintTitleCards();
}

// ================= OPENING TITLE IDEAS =================
// Chips under the title box, made from the trip (titleideas.js). Click one to use it, ↻ for others;
// typing your own still works.
let paintTitleIdeas = () => {};
function bindTitleIdeas() {
  const box = $('titleIdeas'), list = box.querySelector('.ti-list'), more = $('titleMore');
  const SHOW = 6;
  let ideas = [], page = 0, sig = '';
  const apply = (t) => {
    $('title').value = t; state.trip.title = t;
    if (!state.settings.showTitle) { state.settings.showTitle = true; $('showTitle').checked = true; }
    rebuild(); paintTitleCards(); paint();
    if (ready()) { // play the title
      overlay.reset(); setPlaying(false); seek(Math.max(0, state.tl.titleIn - 0.15)); setPlaying(true);
      const until = state.tl.titleOut + 0.9;
      const halt = () => { if (!state.playing) return; if (state.t >= until) setPlaying(false); else requestAnimationFrame(halt); };
      requestAnimationFrame(halt);
    }
  };
  const paint = () => {
    const cur = (state.trip.title || '').trim().toLowerCase();
    const n = ideas.length, start = n ? (page * SHOW) % n : 0;
    const shown = [];
    for (let i = 0; i < Math.min(SHOW, n); i++) shown.push(ideas[(start + i) % n]);
    list.innerHTML = shown.map((t) => `<button class="ti-chip ${t.toLowerCase() === cur ? 'on' : ''}" title="Use this title">${esc(t)}</button>`).join('');
    list.querySelectorAll('.ti-chip').forEach((b) => b.addEventListener('click', () => apply(b.textContent)));
    box.hidden = !n;
    more.hidden = n <= SHOW;
  };
  more.addEventListener('click', () => {
    page++;
    list.classList.remove('flip'); void list.offsetWidth; list.classList.add('flip');
    paint();
  });
  paintTitleIdeas = () => {
    // regenerate when the trip changes; keep the current page while just typing
    const key = JSON.stringify([state.trip.stops.map((x) => [x.name, x.country, x.mode]), state.settings.style, Math.round(state.tl?.stats?.km || 0)]);
    if (key !== sig) { sig = key; ideas = titleIdeas(state.trip, state.tl, { style: state.settings.style }); page = 0; }
    paint();
  };
  paintTitleIdeas();
}

function bindOptions() {
  const s = state.settings;
  bindMotions();
  bindTitles();
  bindEndStats();
  $('title').value = state.trip.title || '';
  $('title').addEventListener('input', (e) => { state.trip.title = e.target.value; setPlaying(false); state.t = 1.6; scheduleRebuild(); paintTitleCards(); paintTitleIdeas(); });
  bindTitleIdeas();
  const speed = $('speed');
  speed.value = s.speed; setRangeFill(speed);
  const lbl = () => ($('speedVal').textContent = (s.speed < 0.8 ? 'Scenic' : s.speed > 1.3 ? 'Express' : 'Cruise') + ` · ${(+s.speed).toFixed(2)}×`);
  lbl();
  speed.addEventListener('input', () => { s.speed = +speed.value; setRangeFill(speed); lbl(); scheduleRebuild(); });
  if (s.models3d === undefined) s.models3d = true;
  if (s.madeWith === undefined) s.madeWith = true;
  if (s.vehicleOutline === undefined) s.vehicleOutline = isLightTheme(s.mapTheme);
  scene.setVehicleOutline(s.vehicleOutline);
  if (s.vehicleLights === undefined) s.vehicleLights = isNightTheme(s.mapTheme);
  scene.setNightLights(s.vehicleLights);
  for (const id of ['showTitle', 'showDistance', 'showCountry', 'showStats', 'attribution', 'models3d', 'madeWith', 'vehicleOutline', 'vehicleLights']) {
    $(id).checked = !!s[id];
    $(id).addEventListener('change', (e) => {
      s[id] = e.target.checked; store.save();
      if (id === 'madeWith') { rebuild(); if (ready()) { setPlaying(false); seek(s.madeWith ? state.tl.stingStart + 2.4 : state.tl.duration); } return; }
      if (id === 'vehicleOutline') scene.setVehicleOutline(s.vehicleOutline);
      if (id === 'vehicleLights') scene.setNightLights(s.vehicleLights);
      scene.vehicles3d = s.models3d !== false;
      const tl = state.tl, l0 = tl.legs[0];
      const jump = { showTitle: tl.titleIn >= 0 ? (tl.titleIn + tl.titleOut) / 2 : 0.3, showStats: tl.statsStart + 1, showDistance: l0 ? (l0.t0 + l0.t1) / 2 : 0, showCountry: l0 ? l0.t1 + 0.1 : 3, attribution: tl.statsStart + 1, models3d: l0 ? l0.t0 + (l0.t1 - l0.t0) * 0.45 : 0, vehicleOutline: l0 ? l0.t0 + (l0.t1 - l0.t0) * 0.45 : 0, vehicleLights: l0 ? l0.t0 + (l0.t1 - l0.t0) * 0.45 : 0 }[id];
      if (ready()) { setPlaying(false); seek(jump); } else drawFrame(state.t, 0);
    });
  }
  $('watermark').value = s.watermark;
  $('watermark').addEventListener('input', (e) => { s.watermark = e.target.value; store.save(); if (ready()) { setPlaying(false); seek(state.tl.statsStart + 1); } else drawFrame(state.t, 0); });
  document.querySelectorAll('#formats button').forEach((b) => {
    b.classList.toggle('on', b.dataset.format === s.format);
    b.addEventListener('click', () => setFormat(b.dataset.format));
  });
}
// Route tab: Flights (Recap) · Journey · Voyage. Voyage is Journey with every leg at sea, on a
// line drawn by hand (draw.js) or the charted sea route.
const STYLE_NOTES = { recap: 'Every hop is a colourful flight arc', journey: 'Roads, ferries & hikes between stops', voyage: 'Every leg sails · draw the route by hand' };
const isVoyage = () => state.settings.style === 'journey' && !!state.settings.voyage;
const tripStyle = () => (state.settings.style !== 'journey' ? 'recap' : state.settings.voyage ? 'voyage' : 'journey');
function legModeOf(p, s) {
  if (state.settings.style !== 'journey') return 'plane';
  if (state.settings.voyage) return voyageMode(p, s, distanceKm(p.lon, p.lat, s.lon, s.lat));
  return MODES[s.mode] ? s.mode : defaultMode(distanceKm(p.lon, p.lat, s.lon, s.lat));
}
// Voyage map (draw.js): a pop-up flat map of the whole trip where legs are redrawn by hand;
// a drawing is stored on the arriving stop as `drawn`
const voyageMap = new VoyageMap({
  stops: () => state.trip.stops,
  tiles: themeOf('satellite').near,
  legPath: (i) => {
    const l = state.tl?.legs.find((x) => x.stopIdx === i + 1);
    if (!l?.path) { const a = state.trip.stops[i], b = state.trip.stops[i + 1]; return [[a.lon, a.lat], [b.lon, b.lat]]; }
    const out = []; for (let k = 0; k <= l.path.M; k++) out.push([l.path.lon[k], l.path.lat[k]]);
    return out;
  },
  legInfo: (i) => {
    const l = state.tl?.legs.find((x) => x.stopIdx === i + 1), a = state.trip.stops[i], b = state.trip.stops[i + 1];
    const mode = legModeOf(a, b);
    return { km: l ? l.km : distanceKm(a.lon, a.lat, b.lon, b.lat), drawn: !!l?.drawn, sea: mode === 'ferry', mode: MODES[mode] ? `${MODES[mode].emoji} ${MODES[mode].label}` : mode };
  },
  commit: (i, coords) => {
    const a = state.trip.stops[i], b = state.trip.stops[i + 1];
    if (coords) b.drawn = { key: drawnKey(a, b), coords }; else delete b.drawn;
    store.save(); rebuild();
  },
  close: () => { if (ready()) { setPlaying(false); seek(state.tl.legs[0] ? state.tl.legs[0].t0 - 0.15 : 0); setPlaying(true); } },
  toast: (m) => toast(m),
});
function openVoyageMap(i = null) {
  if (!ready()) { toast('Add at least two places first'); return; }
  setPlaying(false);
  voyageMap.show(i);
}
function bindJourneyMode() {
  document.querySelectorAll('#tripStyle button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.v !== tripStyle()) setStyle(b.dataset.v); }));
  $('drawRoute').addEventListener('click', () => openVoyageMap());
  markStyle();
}
function markStyle() {
  const v = tripStyle();
  document.querySelectorAll('#tripStyle button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  const n = $('journeyNote'); if (n) n.textContent = STYLE_NOTES[v];
  $('drawRoute').hidden = v !== 'voyage';
}
function setStyle(st) {
  state.settings.voyage = st === 'voyage';
  if (st === 'voyage') st = 'journey';
  state.settings.style = st;
  markStyle();
  $('routeColorName').textContent = routeColorLabel(state.settings.routeColor);
  paintLineStyles(); paintLabels(); paintPulses(); repaintThemeDock(); paintPillGlobe(); paintThemeCards(); paintBackgrounds(); paintTitleCards(); paintEndCards();
  overlay.reset(); rebuild(); setPlaying(false); seek(ready() ? state.tl.legs[0]?.t1 ?? 1.6 : 1.6);
  if (isVoyage()) { openVoyageMap(); return; }
  toast(st === 'journey' ? 'Journey style: roads, ferries & vehicles' : 'Recap style: colourful flight arcs');
}
function setFormat(f) {
  state.settings.format = f;
  document.querySelectorAll('#formats button').forEach((x) => x.classList.toggle('on', x.dataset.format === f));
  applyFormat(); rebuild();
  toast(`${FORMATS[f]} · ${f.replace('x', ' × ')}`);
}

// ================= CHROME =================
function bindChrome() {
  document.querySelectorAll('.rail-btn[data-panel]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.panel)));
  $('railAdd').addEventListener('click', focusAdd);
  $('railPreview').addEventListener('click', () => { if (!ready()) return focusAdd(); seek(0); overlay.reset(); setPlaying(true); });
  $('railHelp').addEventListener('click', () => { $('helpModal').hidden = false; updateCoach(); });
  $('collapseBtn').addEventListener('click', () => { $('app').classList.add('collapsed'); $('expandBtn').hidden = false; setTimeout(layout, 360); updateCoach(); });
  $('expandBtn').addEventListener('click', () => showPane(document.querySelector('.pane.active').dataset.pane));
  $('playBtn').addEventListener('click', () => setPlaying(!state.playing));
  $('formatPill').addEventListener('click', () => {
    const keys = Object.keys(FORMATS);
    setFormat(keys[(keys.indexOf(state.settings.format) + 1) % keys.length]);
  });
  $('tripName').addEventListener('change', () => store.save());
  $('emptySample').addEventListener('click', loadSample);
  $('emptySample2').addEventListener('click', loadJourneySample);

  $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; });
  document.addEventListener('click', () => ($('menu').hidden = true));
  $('menu').addEventListener('click', async (e) => {
    const act = e.target.dataset.act; if (!act) return;
    if (act === 'sample') loadSample();
    if (act === 'sampleJourney') loadJourneySample();
    if (act === 'import') $('fileInput').click();
    if (act === 'copy') { await navigator.clipboard.writeText(JSON.stringify(state.trip, null, 2)); toast('Trip copied as JSON'); }
    if (act === 'clear' && state.trip.stops.length && confirm(`Remove all ${state.trip.stops.length} places?`)) { state.trip.stops = []; rebuild(); toast('Route cleared'); }
  });
  $('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    e.target.value = '';
    if (/\.gpx$/i.test(file.name) || /<gpx[\s>]/.test((await file.slice(0, 2000).text()))) { importGpx(await file.text(), file.name); return; }
    try {
      const j = JSON.parse(await file.text());
      if (!Array.isArray(j.stops)) throw new Error('expected { title, stops: [...] }');
      state.trip = { title: j.title || '', stops: j.stops.map((s) => ({ name: String(s.name), lat: +s.lat, lon: +s.lon, cc: (s.cc || '').toUpperCase(), country: s.country || '' })) };
      $('title').value = state.trip.title;
      rebuild(); toast(`Imported ${state.trip.stops.length} places`);
    } catch (err) { toast('Could not import: ' + err.message); }
    e.target.value = '';
  });

  // drop a GPX file anywhere on the editor
  addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', async (e) => {
    document.body.classList.remove('dropping');
    const file = e.dataTransfer?.files?.[0]; if (!file) return;
    e.preventDefault();
    if (/\.gpx$/i.test(file.name)) importGpx(await file.text(), file.name);
    else toast('Drop a .gpx file to import its route');
  });

  const z = $('zoom'); setRangeFill(z);
  z.addEventListener('input', () => { state.zoom = +z.value; setRangeFill(z); layout(); });
  $('zoomIn').addEventListener('click', () => { z.value = Math.min(2, +z.value + 0.25); z.dispatchEvent(new Event('input')); });
  $('zoomFit').addEventListener('click', () => { z.value = 1; z.dispatchEvent(new Event('input')); });

  const closeHelp = () => { $('helpModal').hidden = true; localStorage.setItem('getaway.seenHelp', '1'); updateCoach(); if (!state.trip.stops.length) $('search').focus(); };
  $('helpClose').addEventListener('click', closeHelp);
  $('helpGo').addEventListener('click', closeHelp);
  $('helpModal').addEventListener('click', (e) => e.target.id === 'helpModal' && closeHelp());

  $('renderBtn').addEventListener('click', openRender);
  $('renderClose').addEventListener('click', closeRender);
  $('renderModal').addEventListener('click', (e) => e.target.id === 'renderModal' && !state.exporting && closeRender());
  $('startRender').addEventListener('click', () => (state.exporting ? abortCtl?.abort() : runExport()));
  document.querySelectorAll('#fpsSeg button').forEach((b) => b.addEventListener('click', () => { if (state.exporting) return; state.settings.fps = +b.dataset.fps; store.save(); fillRender(); }));

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!state.playing); fsPoke(); }
    else if (e.key === 'f' || e.key === 'F') { if (!e.metaKey && !e.ctrlKey) setFullscreen(!isFs()); }
    else if (e.key === 'Escape' && isFs()) setFullscreen(false);
    else if (e.key === 'ArrowRight') { setPlaying(false); e.shiftKey ? seek(state.t + 1 / 30) : seekChapter(state.chIdx + 1); }
    else if (e.key === 'ArrowLeft') { setPlaying(false); e.shiftKey ? seek(state.t - 1 / 30) : seekChapter(state.chIdx - 1); }
    else if (e.key === 'Escape') { $('helpModal').hidden = true; if (!state.exporting) $('renderModal').hidden = true; updateCoach(); }
    else if (e.key === '/') { e.preventDefault(); focusAdd(); }
  });
  window.addEventListener('resize', layout);
  bindFullscreen();
}
function loadJourneySample() {
  state.trip = journeySample();
  state.settings.style = 'journey'; state.settings.showTitle = false;
  $('showTitle').checked = false;
  markStyle();
  $('title').value = ''; $('tripName').value = 'Philippines & beyond';
  showPane('route'); rebuild(); seek(0); overlay.reset(); setPlaying(true);
  toast(`Journey sample loaded: ${state.trip.stops.length} stops. Roads load in the background`);
}
function loadSample() {
  state.settings.style = 'recap';
  markStyle();
  state.trip = structuredClone(SAMPLE_TRIP);
  $('title').value = state.trip.title; $('tripName').value = state.trip.title;
  showPane('route'); rebuild(); seek(0); overlay.reset(); setPlaying(true);
  toast('Sample trip loaded: 15 places, 14 flights');
}

// ================= RENDER =================
let abortCtl = null;
function fillRender() {
  const tl = state.tl, { W, H } = dims(), fps = state.settings.fps;
  $('sPlaces').textContent = tl.stats.places;
  $('sFlights').textContent = tl.stats.flights;
  $('sFlightsLbl').textContent = state.settings.style === 'journey' ? 'Legs' : 'Flights';
  $('sCountries').textContent = tl.stats.countries;
  $('sKm').textContent = fmtInt(tl.stats.km);
  $('sRes').textContent = `${W} × ${H} · ${FORMATS[state.settings.format]}`;
  $('sDur').textContent = `${tl.duration.toFixed(1)} s · ${Math.round(tl.duration * fps)} frames`;
  const a = state.trip.stops[0], b = state.trip.stops[state.trip.stops.length - 1];
  $('renderSummary').textContent = `${a.name} → ${b.name} · “${state.trip.title || 'Untitled'}”`;
  document.querySelectorAll('#fpsSeg button').forEach((x) => x.classList.toggle('on', +x.dataset.fps === fps));
}
function openRender() {
  if (!ready()) { focusAdd(); return; }
  setPlaying(false); fillRender();
  $('renderModal').hidden = false; updateCoach();
}
function closeRender() {
  if (state.exporting && !confirm('Stop rendering?')) return;
  abortCtl?.abort(); $('renderModal').hidden = true; updateCoach();
}
const GOING = { ferry: 'Sailing', car: 'Driving', bus: 'Riding', motorbike: 'Riding', train: 'Riding', walk: 'Walking' }; // render progress: "Sailing to Mykonos"
async function runExport(opts = {}) {
  if (state.exporting) { abortCtl?.abort(); return; }
  if (!ready()) return;
  const { W, H } = dims(), fps = state.settings.fps;
  setPlaying(false);
  state.exporting = true;
  abortCtl = new AbortController();
  $('prog').hidden = false; $('done').hidden = true;
  $('startRender').textContent = 'Cancel';
  $('startRender').classList.replace('blue', 'dark');
  if (state.settings.style === 'journey' && (routing || state.tl.stats.pending)) {
    // don't bake straight placeholder lines into the video: wait for the roads first
    $('startRender').textContent = 'Finding roads…';
    await waitForRoutes();
    clearTimeout(rebuildTimer); rebuild();
    $('startRender').textContent = 'Cancel';
  }
  await scene.vehiclesForTrip({ settle: true }); // every picked vehicle is drawable before frame 1
  scene.setResolutionScale(1);
  scene.setExportQuality(true);
  overlay.reset();
  const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
  const cctx = comp.getContext('2d');
  const total = Math.round(state.tl.duration * fps);
  const setProg = (f, eta) => {
    const p = f / total;
    $('progFill').style.width = p * 100 + '%';
    $('progPlane').style.left = p * 100 + '%';
    $('progPct').textContent = Math.floor(p * 100) + '%';
    $('progFrames').textContent = `Frame ${f} / ${total}`;
    $('progEta').textContent = eta !== undefined && f > 10 ? `about ${Math.ceil(eta)} s left` : 'Loading imagery…';
    const c = state.chapters[chapterAt(state.t)];
    $('progStage').textContent = f === 0 ? 'Preparing…' : c.kind === 'leg' ? `${GOING[state.tl.legs[c.leg]?.mode] || 'Flying'} to ${c.name}` : c.name;
  };
  setProg(0);
  try {
    await document.fonts.ready;
    await Promise.all(state.tl.places.map((p) => loadFlag(p.cc)));
    const blob = await exportMp4({
      width: W, height: H, fps, duration: state.tl.duration,
      bitrate: W * H >= 1920 * 1080 ? 18e6 : 10e6,
      signal: abortCtl.signal,
      renderFrame: async (i, t) => {
        if (i % 4 === 0) scene.prefetch([t + 0.35, t + 0.7]);
        scene.applyCamera(t); scene.applyAnimation(t);
        await scene.renderSettled();
        drawBackground(cctx, t);
        cctx.drawImage(scene.canvas, 0, 0, W, H);
        overlay.draw(cctx, t, 1 / fps, state.tl, scene, overlayOpts());
        if (i % 3 === 0) { octx.clearRect(0, 0, W, H); octx.drawImage(comp, 0, 0); }
        state.t = t; updateTime();
        return comp;
      },
      onProgress: ({ frame, eta }) => setProg(frame, eta),
    });
    window.__lastExport = blob;
    const base = ($('tripName').value || state.trip.title || 'getaway').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'getaway';
    const fileName = `${base}-${W}x${H}-${fps}fps.mp4`;
    const url = URL.createObjectURL(blob);
    $('downloadLink').href = url; $('downloadLink').download = fileName;
    $('doneName').textContent = fileName;
    $('doneInfo').textContent = `${(blob.size / 1e6).toFixed(1)} MB · ${state.tl.duration.toFixed(1)} s`;
    $('done').hidden = false;
    localStorage.setItem('getaway.rendered', '1');
    addRender({ projectId: project.id, name: $('tripName').value, file: fileName, width: W, height: H, fps, duration: state.tl.duration, size: blob.size, style: state.settings.style });
    $('renderBtn').classList.remove('ready');
    if (!opts.noDownload) { const a = document.createElement('a'); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (err) {
    toast(err.name === 'AbortError' ? 'Render cancelled' : 'Render failed: ' + err.message);
    console.error(err);
  } finally {
    state.exporting = false;
    $('prog').hidden = true;
    $('startRender').innerHTML = ($('done').hidden ? 'Start render' : 'Render again') + ' <svg><use href="#i-arrow"/></svg>';
    $('startRender').classList.replace('dark', 'blue');
    scene.setResolutionScale(PREVIEW_RES());
    scene.setExportQuality(false);
    drawFrame(state.t, 0);
    updateCoach();
  }
}

// ================= BOOT =================
async function boot() {
  scene = new GlobeScene($('cesium'), $('credits'));
  await scene.init();
  scene.onVehicleLoaded = () => { if (state.tl && !state.playing && !state.exporting) drawFrame(state.t, 0); };
  overlay = new Overlay();
  octx = $('overlay').getContext('2d');
  bctx = $('bgcanvas').getContext('2d');
  const fc = await (await fetch('data/countries.json')).json();
  state.countries = fc.features.map(prepareFeature);
  scene.setLand(fc.features);
  await loadPorts(); // the world's ports (ports.js): search, and where a voyage berths
  try { setWaterways(await (await fetch('data/waterways.json')).json()); } catch (_) {} // lakes and rivers ships use (searoute.js)
  for (const f of state.countries) {
    const iso = f.properties.iso;
    if (iso && iso !== '-99' && !state.countryByIso.has(iso)) state.countryByIso.set(iso, f);
  }
  for (const s of state.trip.stops) if (!s.country && state.countryByIso.get(s.cc)) s.country = state.countryByIso.get(s.cc).properties.name;
  // a transport not picked by hand is always the default for the distance: put back any that
  // aren't (a test build's Voyage / Hike trip types saved ferries and walks on every leg)
  let healed = 0;
  state.trip.stops.forEach((s, i) => {
    if (i === 0 || s.modeSet || !s.mode) return;
    const p = state.trip.stops[i - 1], m = defaultMode(distanceKm(p.lon, p.lat, s.lon, s.lat));
    if (s.mode !== m) { s.mode = m; delete s.vehicle; healed++; }
  });
  if (state.settings.tripType) { delete state.settings.tripType; healed++; }
  if (state.settings.timing) { delete state.settings.timing; healed++; }
  for (const s of state.trip.stops) if ('dur' in s) { delete s.dur; healed++; }
  if (healed) store.save();
  $('tripName').value = project.name || 'Untitled trip';
  document.title = `${$('tripName').value} · Getaway`;
  $('tripName').addEventListener('input', () => (document.title = `${$('tripName').value || 'Untitled trip'} · Getaway`));
  scene.setResolutionScale(PREVIEW_RES());
  applyFormat();
  bindOptions(); bindLook(); bindCamera(); bindChrome(); bindScrub(); setupSearch();
  bindStrips();
  bindJourneyMode();
  await document.fonts.load('700 40px Inter');
  rebuild();
  if (ready()) seek(1.6);
  $('loading').style.display = 'none';
  requestAnimationFrame(loop);
  if (!localStorage.getItem('getaway.seenHelp') && !state.trip.stops.length && !project.pending?.length) $('helpModal').hidden = false;
  else if (!state.trip.stops.length) $('search').focus();
  updateCoach();
  if (project.pending?.length) addPendingPlaces(project.pending);

  window.__ma = {
    state, scene, overlay, runExport, showPane, openRender, voyageMap,
    grid: async (times, cols = 6, cw = 220) => {
      const { W, H } = dims();
      const ch = Math.round((cw * H) / W), rows = Math.ceil(times.length / cols);
      let cv = document.getElementById('__grid');
      if (!cv) { cv = document.createElement('canvas'); cv.id = '__grid'; cv.style.cssText = 'position:fixed;left:0;top:0;z-index:999;background:#000'; cv.onclick = () => cv.remove(); document.body.appendChild(cv); }
      cv.width = cols * cw; cv.height = rows * ch;
      const g = cv.getContext('2d');
      const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
      const cc = comp.getContext('2d');
      overlay.reset(); state.exporting = true;
      for (let i = 0; i < times.length; i++) {
        const t = times[i];
        scene.applyCamera(t); scene.applyAnimation(t); await scene.renderSettled(8000);
        drawBackground(cc, t);
        cc.drawImage(scene.canvas, 0, 0, W, H);
        overlay.draw(cc, t, 1 / 30, state.tl, scene, overlayOpts());
        g.drawImage(comp, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
      }
      state.exporting = false;
      return [cv.width, cv.height];
    },
    seek: async (t, settle = true) => { setPlaying(false); state.t = t; scene.applyCamera(t); scene.applyAnimation(t); if (settle) await scene.renderSettled(); drawFrame(t, 0); updateTime(); return true; },
  };
}

// ================= GPX IMPORT =================
// Name for an unnamed point (a track's start/end/pause): the town it is in. Only these few stop
// coordinates are looked up (BigDataCloud's free browser lookup); the track itself stays local.
async function placeName(lat, lon) {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const j = await r.json();
    return j.city || j.locality || j.principalSubdivision || '';
  } catch (_) { return ''; }
}
async function importGpx(xml, fileName = 'route.gpx') {
  let g;
  try { g = parseGpx(xml); } catch (err) { toast('Could not read this GPX: ' + err.message); return; }
  if (!g.stops.length) { toast('No places found in this GPX'); return; }
  const n = state.trip.stops.length;
  const replace = !n || confirm(`Replace your ${n} place${n > 1 ? 's' : ''} with the route from ${fileName}?\n\nCancel adds it after them instead.`);
  $('routeStatus').hidden = false;
  const stops = [];
  for (let i = 0; i < g.stops.length; i++) {
    const p = g.stops[i];
    $('routeStatus').textContent = `Reading ${fileName}… ${i + 1} / ${g.stops.length}`;
    const s = { name: p.name, lat: p.lat, lon: p.lon, cc: '', country: '' };
    const f = state.countries ? findCountry(state.countries, s.lon, s.lat) : null;
    if (f && f.properties.iso && f.properties.iso !== '-99') { s.cc = f.properties.iso.toUpperCase(); s.country = f.properties.name; }
    if (!s.name) s.name = (await placeName(s.lat, s.lon)) || (i === 0 ? 'Start' : i === g.stops.length - 1 ? 'Finish' : `Stop ${i + 1}`);
    stops.push(s);
  }
  $('routeStatus').hidden = true;
  if (replace) state.trip.stops = [];
  const before = state.trip.stops.length;
  state.trip.stops.push(...stops);
  // each leg follows its recorded track, travelled the way the file suggests
  g.legs.forEach((leg, k) => {
    const a = stops[k], b = stops[k + 1];
    if (!leg) return;
    b.mode = leg.mode; b.vehicle = leg.vehicle; b.modeSet = true;
    b.route = { key: trackKey(a, b), coords: leg.coords, km: leg.km, track: true };
  });
  if (replace && !state.trip.title && g.title) { state.trip.title = g.title; $('title').value = g.title; }
  const tracked = g.legs.filter(Boolean).length;
  if (tracked && state.settings.style !== 'journey') setStyle('journey'); // tracks are drawn in Journey style
  store.save(); rebuild(); ensureRoutes();
  const km = g.legs.reduce((s, l) => s + (l ? l.km : 0), 0);
  toast(`Imported ${stops.length} places${tracked ? ` · ${Math.round(km).toLocaleString('en-US')} km of track` : ''}`);
  const l = state.tl?.legs[Math.max(0, before - 1)];
  if (l) { seek(Math.max(0, l.t0 - 0.2)); setPlaying(true); }
}

// Places typed on the home page ("Manila to Tokyo to Seoul"): look each one up and add it.
// Places to add in order: typed names from the home page, or places read from a Google Maps link
// ({ name, q, lat?, lon?, mode? }: exact coordinates when the link has them, else looked up).
async function addPendingPlaces(items, { replace = false } = {}) {
  const missed = [];
  if (replace) state.trip.stops = [];
  const before = state.trip.stops.length;
  $('routeStatus').hidden = false;
  for (let i = 0; i < items.length; i++) {
    const it = typeof items[i] === 'string' ? { name: items[i], q: items[i] } : items[i];
    const label = it.name || it.q;
    $('routeStatus').textContent = `Finding places… ${i + 1} / ${items.length}: ${label}`;
    try {
      let s;
      if (Number.isFinite(it.lat) && Number.isFinite(it.lon)) {
        s = { name: it.name || '', lat: it.lat, lon: it.lon, cc: '', country: '' };
        if (!s.name) s.name = (await placeName(s.lat, s.lon)) || `Stop ${i + 1}`;
      } else {
        // the whole text first ("Porto, Portugal"), then just the place name
        let res = null;
        for (const q of [...new Set([it.q, it.name].filter(Boolean))]) {
          const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`);
          res = (await r.json()).results?.[0];
          if (res) break;
        }
        if (!res) { missed.push(label); continue; }
        s = { name: res.name, lat: res.latitude, lon: res.longitude, cc: res.country_code, country: res.country };
      }
      const f = findCountry(state.countries, s.lon, s.lat);
      if (f && f.properties.iso && f.properties.iso !== '-99') { s.cc = f.properties.iso; s.country = f.properties.name; }
      s.cc = (s.cc || '').toUpperCase();
      const prev = state.trip.stops[state.trip.stops.length - 1];
      if (prev && distanceKm(prev.lon, prev.lat, s.lon, s.lat) < 1.5) continue; // already there
      if (prev && state.settings.style === 'journey') {
        const mv = MODE_VEHICLE[it.mode];
        if (mv) Object.assign(s, mv, { modeSet: true });
        else s.mode = defaultMode(distanceKm(prev.lon, prev.lat, s.lon, s.lat));
      }
      state.trip.stops.push(s);
    } catch (_) { missed.push(label); }
  }
  project.pending = null;
  $('routeStatus').hidden = true;
  store.save(); rebuild(); ensureRoutes();
  if (ready()) {
    const l = before ? state.tl.legs[before - 1] : null;
    if (l) seek(Math.max(0, l.t0 - 0.2)); else { seek(0); overlay.reset(); }
    setPlaying(true);
  }
  const added = state.trip.stops.length - before;
  toast(missed.length ? `Couldn't find: ${missed.join(', ')}. Add them with the bar below` : `${added} place${added === 1 ? '' : 's'} added`);
}

// A Google Maps link pasted into the search bar: add its places (a route replaces nothing,
// it goes after the current stops).
function importMapsLink(text) {
  if (isShortMapsLink(text)) { toast('Short share links can’t be read. Open it, then copy the full link from the address bar'); return true; }
  const g = parseMapsLink(text);
  if (!g) { toast('No places found in this Google Maps link'); return true; }
  if (g.kind === 'dir' && state.settings.style !== 'journey' && g.mode !== 'plane') setStyle('journey');
  addPendingPlaces(g.stops.map((p) => ({ ...p, mode: g.mode })));
  return true;
}

if (project) boot().catch((e) => {
  console.error(e);
  $('loading').innerHTML = `<div style="color:#fff;font:600 40px var(--ui);padding:40px;text-align:center">Failed to start: ${esc(e.message)}</div>`;
});
