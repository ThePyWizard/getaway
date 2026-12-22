// Home: the list of the user's map projects (and past renders), plus quick ways to start a new one.
import { listProjects, getProject, createProject, deleteProject, duplicateProject, updateProject, listRenders, parseTrip } from './projects.js';
import { Globe2D, loadWorld, tripLegs } from './globe2d.js';
import { recapSample } from './sample-recap.js';
import { journeySample } from './sample-journey.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const fmtKm = (km) => (km >= 1000 ? `${(km / 1000).toFixed(km >= 10000 ? 0 : 1).replace(/\.0$/, '')}k km` : `${Math.round(km)} km`);
const FORMAT_NAMES = { '1080x1920': 'Story 9:16', '1080x1350': 'Feed 4:5', '1080x1080': 'Square 1:1', '1920x1080': 'Wide 16:9' };
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2200);
}
const open = (id) => (location.href = `editor.html?p=${encodeURIComponent(id)}`);

const ui = {
  view: localStorage.getItem('getaway.home.view') || 'grid',
  tab: 'maps',
  pinnedOnly: false,
};
let world = null;

// ---------- project cards ----------
function render() {
  const projects = listProjects().filter((p) => !ui.pinnedOnly || p.pinned);
  const box = $('maps');
  box.classList.toggle('list', ui.view === 'list');
  const cards = [];
  if (!ui.pinnedOnly) cards.push(`<div class="card new" tabindex="0" id="newCard"><div><div class="plus"><svg><use href="#h-plus"/></svg></div><b>New project</b><small>Start with an empty map</small></div></div>`);
  for (const p of projects) {
    const route = p.route.length ? esc(p.route.join(' → ')) + (p.places > p.route.length ? ' → …' : '') : 'No places yet';
    const meta = [`${p.places} place${p.places === 1 ? '' : 's'}`];
    if (p.km) meta.push(fmtKm(p.km));
    if (p.duration) meta.push(mmss(p.duration));
    meta.push(ago(p.updated));
    cards.push(`
      <article class="card" tabindex="0" data-id="${p.id}">
        <div class="thumb"><canvas width="640" height="360"></canvas>
          <div class="badges">${p.renders ? '<span class="badge ok">Rendered</span>' : '<span class="badge draft">Draft</span>'}<span class="badge style">${p.style === 'journey' ? 'Journey' : 'Recap'}</span></div>
          ${p.pinned ? '<span class="pin-mark" title="Pinned"><svg><use href="#h-pin"/></svg></span>' : ''}
        </div>
        <div class="card-body">
          <div class="card-title"><span>${esc(p.name)}</span><button class="card-dots" title="More" data-id="${p.id}"><svg><use href="#h-dots"/></svg></button></div>
          <div class="card-route">${route}</div>
          <div class="card-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>
        </div>
      </article>`);
  }
  if (!projects.length && ui.pinnedOnly) cards.push('<div class="empty"><b>Nothing pinned yet</b>Use ··· on a project and choose “Pin to top”.</div>');
  box.innerHTML = cards.join('');
  $('newCard')?.addEventListener('click', newBlank);
  $('newCard')?.addEventListener('keydown', (e) => e.key === 'Enter' && newBlank());
  box.querySelectorAll('.card[data-id]').forEach((el) => {
    el.addEventListener('click', (e) => { if (e.target.closest('.card-dots') || e.target.isContentEditable) return; open(el.dataset.id); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.isContentEditable) open(el.dataset.id); });
    el.querySelector('.card-dots').addEventListener('click', (e) => { e.stopPropagation(); cardMenu(e.currentTarget, el.dataset.id); });
  });
  drawThumbs();
}

async function drawThumbs() {
  world ||= await loadWorld();
  for (const el of document.querySelectorAll('.card[data-id]')) {
    const p = getProject(el.dataset.id); if (!p) continue;
    const cv = el.querySelector('canvas');
    const stops = p.trip?.stops || [];
    const gl = new Globe2D(cv);
    gl.frame(stops);
    // like a satellite card: globe sits low and large, cropped by the frame
    const wide = gl.zoom < 1.6; // whole-world trips: big globe sitting low in the frame, like a hero shot
    gl.draw(world, { stops, legs: tripLegs(p.trip, p.settings?.style), land: '#3b5d43', landEdge: 'rgba(200,240,210,.16)', scale: wide ? 1.55 : 1, lift: wide ? 0.22 : 0 });
  }
}

// ---------- renders tab ----------
function renderRenders() {
  const list = listRenders();
  const box = $('renders');
  if (!list.length) { box.innerHTML = '<div class="empty"><b>No renders yet</b>Open a project and press Render: each finished video shows up here.</div>'; return; }
  box.innerHTML = list.map((r) => `
    <div class="rrow" data-id="${esc(r.projectId)}">
      <span class="ic"><svg><use href="#h-film"/></svg></span>
      <div><b>${esc(r.file)}</b><small>${esc(r.name || '')}</small></div>
      <div><b>${esc(FORMAT_NAMES[`${r.width}x${r.height}`] || `${r.width}×${r.height}`)} · ${r.fps} fps</b><small>${mmss(r.duration)} · ${(r.size / 1e6).toFixed(1)} MB</small></div>
      <div><b>${esc(ago(r.date))}</b><small>Saved to your Downloads</small></div>
      <span class="go">${getProject(r.projectId) ? 'Open project →' : 'Project deleted'}</span>
    </div>`).join('');
  box.querySelectorAll('.rrow').forEach((el) => el.addEventListener('click', () => { if (getProject(el.dataset.id)) open(el.dataset.id); }));
}

// ---------- card menu ----------
let menuFor = null;
function cardMenu(anchor, id) {
  const m = $('cmenu');
  if (menuFor === id && !m.hidden) { m.hidden = true; menuFor = null; return; }
  menuFor = id;
  const p = listProjects().find((x) => x.id === id);
  m.querySelector('[data-act=pin]').textContent = p?.pinned ? 'Unpin' : 'Pin to top';
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.min(window.innerWidth - m.offsetWidth - 12, r.right - m.offsetWidth) + 'px';
  m.style.top = (r.bottom + 6 + m.offsetHeight > window.innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6) + 'px';
}
function bindCardMenu() {
  const m = $('cmenu');
  document.addEventListener('click', (e) => { if (!e.target.closest('#cmenu') && !e.target.closest('.card-dots')) { m.hidden = true; menuFor = null; } });
  m.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act; if (!act || !menuFor) return;
    const id = menuFor; m.hidden = true; menuFor = null;
    const p = getProject(id); if (!p) return;
    if (act === 'open') open(id);
    if (act === 'pin') { updateProject(id, { pinned: !p.pinned }); render(); toast(p.pinned ? 'Unpinned' : 'Pinned to top'); }
    if (act === 'duplicate') { duplicateProject(id); render(); toast(`Duplicated “${p.name}”`); }
    if (act === 'rename') rename(id);
    if (act === 'delete') confirmDelete(p);
  });
}
function rename(id) {
  const span = document.querySelector(`.card[data-id="${id}"] .card-title span`); if (!span) return;
  const before = span.textContent;
  span.contentEditable = 'true'; span.focus();
  document.getSelection().selectAllChildren(span);
  const done = (save) => {
    span.contentEditable = 'false';
    const name = span.textContent.trim();
    if (save && name && name !== before) { updateProject(id, { name }); toast('Renamed'); } else span.textContent = before;
    render();
  };
  span.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); });
  span.addEventListener('blur', () => done(true), { once: true });
}
function confirmDelete(p) {
  $('cTitle').textContent = `Delete “${p.name}”?`;
  $('cText').textContent = `Its ${p.trip?.stops?.length || 0} places and settings are removed from this browser. Videos you already downloaded aren't affected. This can't be undone.`;
  $('confirm').hidden = false; $('cNo').focus();
  const close = () => { $('confirm').hidden = true; $('cYes').onclick = null; };
  $('cNo').onclick = close;
  $('cYes').onclick = () => { deleteProject(p.id); close(); render(); toast('Project deleted'); };
}

// ---------- creating projects ----------
function newBlank() { open(createProject({ name: 'Untitled trip' })); }
function newSample(kind) {
  if (kind === 'journey') {
    const t = journeySample();
    open(createProject({ name: 'Philippines & beyond', trip: t, settings: { style: 'journey', showTitle: false } }));
  } else {
    const t = recapSample();
    open(createProject({ name: t.title, trip: t, settings: { style: 'recap' } }));
  }
}
function bindTripBar() {
  const input = $('tripText'), bar = $('tripbar'), out = $('parse');
  const update = () => {
    const q = input.value.trim();
    bar.classList.toggle('has-q', q.length > 0);
    if (!q) { out.hidden = true; return; }
    const { places, style } = parseTrip(q);
    out.hidden = false;
    out.innerHTML = places.length
      ? places.map((p) => `<span class="pl">${esc(p)}</span>`).join('<span class="ar">→</span>') + `<span class="st">${style === 'journey' ? '🚐 Journey style' : '✈️ Recap style'}</span>`
      : 'Type the places you went, e.g. “Lisbon, Porto, Madrid”';
  };
  input.addEventListener('input', update);
  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) { newBlank(); return; }
    const { places, style } = parseTrip(q);
    if (!places.length) { toast('Add at least one place'); return; }
    const name = places.length > 1 ? `${places[0]} → ${places[places.length - 1]}` : `Trip to ${places[0]}`;
    open(createProject({ name, pending: places, settings: { style } }));
  });
  $('newBlank').addEventListener('click', newBlank);
}

// ---------- chrome ----------
function bindChrome() {
  document.querySelectorAll('#viewSeg button').forEach((b) => {
    b.classList.toggle('on', b.dataset.view === ui.view);
    b.addEventListener('click', () => {
      ui.view = b.dataset.view; localStorage.setItem('getaway.home.view', ui.view);
      document.querySelectorAll('#viewSeg button').forEach((x) => x.classList.toggle('on', x === b));
      render();
    });
  });
  document.querySelectorAll('#tabSeg button').forEach((b) => b.addEventListener('click', () => {
    ui.tab = b.dataset.tab;
    document.querySelectorAll('#tabSeg button').forEach((x) => x.classList.toggle('on', x === b));
    $('maps').hidden = ui.tab !== 'maps'; $('renders').hidden = ui.tab !== 'renders';
    $('viewSeg').style.visibility = $('pinFilter').style.visibility = ui.tab === 'maps' ? '' : 'hidden';
    if (ui.tab === 'renders') renderRenders(); else render();
  }));
  $('pinFilter').addEventListener('click', () => { ui.pinnedOnly = !ui.pinnedOnly; $('pinFilter').classList.toggle('on', ui.pinnedOnly); render(); });
  document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => newSample(b.dataset.sample)));
  $('newsTry').addEventListener('click', () => newSample('journey'));
  if (localStorage.getItem('getaway.home.newsHidden') === '3d') $('news').hidden = true;
  $('newsClose').addEventListener('click', () => { $('news').hidden = true; localStorage.setItem('getaway.home.newsHidden', '3d'); });
  const menu = $('menu');
  $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) menu.hidden = true; });
  menu.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act; if (!act) return;
    menu.hidden = true;
    if (act === 'new') newBlank();
    if (act === 'import') $('fileInput').click();
    if (act === 'backup') {
      const all = listProjects().map((p) => getProject(p.id)).filter(Boolean);
      const blob = new Blob([JSON.stringify({ app: 'getaway', version: 1, projects: all }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `getaway-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    }
  });
  $('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (Array.isArray(j.projects)) { for (const p of j.projects) createProject({ name: p.name, trip: p.trip, settings: p.settings }); toast(`Imported ${j.projects.length} projects`); render(); }
      else if (j.stops || j.trip) { const trip = j.trip || j; open(createProject({ name: trip.title || file.name.replace(/\.json$/, ''), trip, settings: j.settings })); }
      else toast('That file has no trip in it');
    } catch (_) { toast('Could not read that file'); }
    e.target.value = '';
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== $('tripText')) { e.preventDefault(); $('tripText').focus(); }
    if (e.key === 'Escape') { $('confirm').hidden = true; $('cmenu').hidden = true; $('menu').hidden = true; }
  });
}

async function sampleGlobe() {
  world ||= await loadWorld();
  const gl = new Globe2D($('sampleGlobe'));
  const t = recapSample();
  gl.lon0 = 60; gl.lat0 = 30; gl.zoom = 1;
  gl.draw(world, { stops: t.stops, legs: tripLegs(t, 'recap'), land: '#3b5d43', glow: true });
}

bindChrome();
bindTripBar();
bindCardMenu();
render();
sampleGlobe();
const qs = new URLSearchParams(location.search);
if (qs.get('trip')) { $('tripText').value = qs.get('trip'); $('tripText').dispatchEvent(new Event('input')); $('tripText').focus(); history.replaceState(null, '', 'home.html'); }
else if (qs.has('new')) { $('tripText').focus(); history.replaceState(null, '', 'home.html'); }
