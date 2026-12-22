// Project store shared by the home page and the editor. Everything lives in this browser's
// localStorage: a small index of project summaries plus one entry per project.
const INDEX = 'getaway.projects';
const PREFIX = 'getaway.project.';
const RENDERS = 'getaway.renders';
const LEGACY = ['getaway.v2', 'getaway.v1', 'mapAnimator'];

const read = (k, fallback) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? fallback; } catch (_) { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn('Getaway: could not save', k, e); return false; } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function summary(p) {
  const stops = p.trip?.stops || [];
  return {
    id: p.id, name: p.name || 'Untitled trip', created: p.created, updated: p.updated,
    style: p.settings?.style || 'recap', format: p.settings?.format || '1080x1920',
    places: stops.length, route: stops.slice(0, 8).map((s) => s.name),
    km: p.stats?.km || 0, duration: p.stats?.duration || 0,
    pinned: !!p.pinned, renders: p.renders || 0, lastRender: p.lastRender || null,
  };
}

// one-time: the editor used to keep a single trip; turn it into the first project
function migrate() {
  if (localStorage.getItem(INDEX)) return;
  write(INDEX, []);
  for (const key of LEGACY) {
    const s = read(key, null);
    if (s && s.trip && s.trip.stops?.length) {
      createProject({ name: s.name || s.trip.title || 'My trip', trip: s.trip, settings: s.settings });
      break;
    }
  }
}

export function listProjects() {
  migrate();
  return read(INDEX, []).slice().sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
}

export function getProject(id) {
  migrate();
  return read(PREFIX + id, null);
}

export function saveProject(p) {
  p.updated = Date.now();
  if (!write(PREFIX + p.id, p)) return false;
  const idx = read(INDEX, []).filter((x) => x.id !== p.id);
  idx.push(summary(p));
  return write(INDEX, idx);
}

export function createProject({ name, trip, settings, pending } = {}) {
  migrate();
  const now = Date.now();
  const p = {
    id: uid(), name: name || 'Untitled trip', created: now, updated: now,
    trip: trip || { title: '', stops: [] }, settings: settings || {}, pending: pending || null,
    stats: null, pinned: false, renders: 0,
  };
  saveProject(p);
  return p.id;
}

export function deleteProject(id) {
  localStorage.removeItem(PREFIX + id);
  write(INDEX, read(INDEX, []).filter((x) => x.id !== id));
}

export function duplicateProject(id) {
  const p = getProject(id); if (!p) return null;
  return createProject({ name: `${p.name} (copy)`, trip: structuredClone(p.trip), settings: structuredClone(p.settings) });
}

export function updateProject(id, patch) {
  const p = getProject(id); if (!p) return;
  Object.assign(p, patch);
  saveProject(p);
}

export function listRenders() { return read(RENDERS, []).slice().sort((a, b) => b.date - a.date); }
export function addRender(r) {
  const list = read(RENDERS, []);
  list.push({ ...r, date: Date.now() });
  write(RENDERS, list.slice(-200));
  const p = getProject(r.projectId);
  if (p) { p.renders = (p.renders || 0) + 1; p.lastRender = Date.now(); saveProject(p); }
}

// "Manila to Tokyo, then Seoul" → ['Manila', 'Tokyo', 'Seoul']; also guesses the style
export function parseTrip(text) {
  const t = String(text || '').trim();
  const journey = /\b(drive|drove|driving|road ?trip|car|bus|van|motorbike|scooter|bike|ferry|boat|hike|hiking|trek|walk)\b/i.test(t);
  const cleaned = t
    .replace(/\b(by|via)\s+(car|bus|van|plane|air|ferry|boat|train|motorbike|scooter|bike|foot)\b/gi, ',')
    .replace(/\b(road ?trip|trip|journey|vacation|holiday|tour)\b(\s+(across|around|through|in|of))?/gi, ',')
    .replace(/\b(i|we)\s+(flew|drove|went|travel(l)?ed|visited|hiked)\b/gi, ',')
    .replace(/\b(from|then|and then|after that|finally|back)\b/gi, ',')
    .replace(/\s+(to|and|&)\s+/gi, ',')
    .replace(/\s*(→|->|—>|–|—|>|\+|;|\||\n|\.)\s*/g, ',');
  const places = cleaned.split(',').map((s) => s.trim().replace(/^(to|in|at)\s+/i, '')).filter((s) => s.length > 1 && !/^(the|a|an)$/i.test(s));
  return { places: places.slice(0, 60), style: journey ? 'journey' : 'recap' };
}
