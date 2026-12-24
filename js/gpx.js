// GPX import: turns a GPX file (Strava, Garmin, Komoot, AllTrails, Wikiloc...) into stops and the
// real tracks between them. Everything is read here in the browser; nothing is uploaded.
//   stops: named waypoints if the file has them (ordered along the track), otherwise the start and
//          end of each track and the places where the recording paused for a while
//   legs:  the recorded track between consecutive stops, plus a guess at how it was travelled
import { distanceKm } from './geo.js';
import { simplify } from './paths.js';

const PAUSE_MIN = 30;     // a gap in the recording this long (minutes) becomes a stop
const MERGE_KM = 0.3;     // stops closer than this along the track are merged
const MAX_STOPS = 40;

const num = (v) => (v == null || v === '' ? NaN : +v);
const text = (el, tag) => el.querySelector(`:scope > ${tag}`)?.textContent?.trim() || '';
const pt = (el) => {
  const lat = num(el.getAttribute('lat')), lon = num(el.getAttribute('lon'));
  const t = Date.parse(text(el, 'time'));
  return { lat, lon, t: Number.isFinite(t) ? t : null };
};
const ok = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// how a track was travelled: the file's activity type, else the average moving speed, else its length
function travelMode(type, km, movingH) {
  const t = (type || '').toLowerCase();
  if (/hik|walk|run|trek|trail|foot/.test(t)) return { mode: 'walk', vehicle: 'hiker' };
  if (/cycl|bik|ride|mtb|gravel/.test(t)) return { mode: 'motorbike', vehicle: 'bicycle' };
  if (/motorcycl|scooter/.test(t)) return { mode: 'motorbike', vehicle: 'scooter' };
  if (/driv|car|road ?trip|motor/.test(t)) return { mode: 'car', vehicle: 'sedan' };
  if (/boat|sail|kayak|ferry|row|paddl|canoe/.test(t)) return { mode: 'ferry', vehicle: /sail/.test(t) ? 'sailboat' : 'ferry' };
  if (/train|rail/.test(t)) return { mode: 'train', vehicle: 'train' };
  if (movingH > 0.05) {
    const v = km / movingH;
    if (v < 7) return { mode: 'walk', vehicle: 'hiker' };
    if (v < 25) return { mode: 'motorbike', vehicle: 'bicycle' };
    if (v > 180) return { mode: 'plane', vehicle: 'airliner' };
    return { mode: 'car', vehicle: 'sedan' };
  }
  return km < 60 ? { mode: 'walk', vehicle: 'hiker' } : { mode: 'car', vehicle: 'sedan' };
}

export function parseGpx(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('gpx')) throw new Error('not a GPX file');
  const gpx = doc.querySelector('gpx');
  const title = gpx.querySelector(':scope > metadata > name')?.textContent?.trim() || text(gpx.querySelector('trk') || gpx, 'name');
  const type = gpx.querySelector('trk > type')?.textContent?.trim() || gpx.querySelector('rte > type')?.textContent?.trim() || '';

  // the path: every track (segments joined), or the planned routes if there is no track
  const path = [], trackStarts = [];
  const lines = [...gpx.querySelectorAll('trk')].map((trk) => [...trk.querySelectorAll('trkpt')].map(pt).filter(ok));
  const routes = [...gpx.querySelectorAll('rte')].map((r) => [...r.querySelectorAll('rtept')].map(pt).filter(ok));
  for (const line of (lines.some((l) => l.length > 1) ? lines : routes)) {
    if (line.length < 2) continue;
    trackStarts.push(path.length);
    path.push(...line);
  }
  // cumulative km along the path
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distanceKm(path[i - 1].lon, path[i - 1].lat, path[i].lon, path[i].lat));

  const wpts = [...gpx.querySelectorAll('wpt')].map((w) => ({ ...pt(w), name: text(w, 'name') })).filter(ok);
  if (!path.length && !wpts.length) throw new Error('no track or waypoints in this file');

  // candidate stops, each tied to an index on the path (or none when there is no path)
  let cands = [];
  if (path.length) {
    const nearest = (p) => {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < path.length; i++) { const d = (path[i].lat - p.lat) ** 2 + ((path[i].lon - p.lon) * Math.cos(p.lat * Math.PI / 180)) ** 2; if (d < bd) { bd = d; bi = i; } }
      return { i: bi, km: Math.sqrt(bd) * 111.2 };
    };
    // named waypoints near the track, in the order the track passes them
    for (const w of wpts) { const n = nearest(w); if (n.km < 5) cands.push({ i: n.i, lat: w.lat, lon: w.lon, name: w.name }); }
    // start and end of every track, and long pauses in the recording
    for (const s of trackStarts) cands.push({ i: s, lat: path[s].lat, lon: path[s].lon });
    for (let i = 1; i < path.length; i++) {
      if (trackStarts.includes(i)) { cands.push({ i: i - 1, lat: path[i - 1].lat, lon: path[i - 1].lon }); continue; }
      const a = path[i - 1].t, b = path[i].t;
      if (a != null && b != null && b - a > PAUSE_MIN * 60e3) cands.push({ i: i - 1, lat: path[i - 1].lat, lon: path[i - 1].lon });
    }
    const last = path.length - 1;
    cands.push({ i: last, lat: path[last].lat, lon: path[last].lon });
    cands.sort((x, y) => x.i - y.i || (y.name ? 1 : 0) - (x.name ? 1 : 0));
    // merge stops that are close along the track (a named waypoint wins over an unnamed point)
    const kept = [];
    for (const c of cands) {
      const prev = kept[kept.length - 1];
      if (prev && cum[c.i] - cum[prev.i] < MERGE_KM) { if (!prev.name && c.name) kept[kept.length - 1] = { ...c, i: prev.i }; continue; }
      kept.push(c);
    }
    // a single point means the track barely moved: keep both ends anyway
    if (kept.length === 1 && path.length > 1) kept.push({ i: last, lat: path[last].lat, lon: path[last].lon });
    cands = kept;
  } else {
    cands = wpts.map((w) => ({ i: -1, lat: w.lat, lon: w.lon, name: w.name }));
  }
  if (cands.length > MAX_STOPS) {
    const step = (cands.length - 1) / (MAX_STOPS - 1);
    cands = Array.from({ length: MAX_STOPS }, (_, k) => cands[Math.round(k * step)]);
  }

  const stops = cands.map((c) => ({ name: c.name || '', lat: +c.lat.toFixed(6), lon: +c.lon.toFixed(6) }));
  const legs = [];
  for (let k = 1; k < cands.length; k++) {
    const a = cands[k - 1], b = cands[k];
    if (a.i < 0 || b.i <= a.i) { legs.push(null); continue; }
    const seg = path.slice(a.i, b.i + 1);
    const km = cum[b.i] - cum[a.i];
    let movingMs = 0;
    for (let i = 1; i < seg.length; i++) {
      const dt = seg[i].t != null && seg[i - 1].t != null ? seg[i].t - seg[i - 1].t : null;
      if (dt != null && dt > 0 && dt < 10 * 60e3) movingMs += dt;
    }
    // start and end exactly on the stop dots; thin the points (a few metres per km travelled)
    const coords = [[stops[k - 1].lon, stops[k - 1].lat], ...seg.map((p) => [p.lon, p.lat]), [stops[k].lon, stops[k].lat]];
    const tol = Math.max(5, Math.min(80, km * 0.4));
    legs.push({
      coords: simplify(coords, tol).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]),
      km: +km.toFixed(2),
      ...travelMode(type, km, movingMs / 3.6e6),
    });
  }
  return { title, stops, legs, points: path.length };
}
