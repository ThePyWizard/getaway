// Ground / sea paths for the "Journey" style: road + trail routing, ferry curves,
// and an even-arc-length resampled path representation the engine can animate.
import { toVec, toLonLat, slerp, distanceKm, clamp01 } from './geo.js';

export const MODES = {
  plane: { label: 'Flight', emoji: '✈️', ground: false },
  car: { label: 'Car', emoji: '🚗', ground: true, profile: 'car' },
  bus: { label: 'Bus / van', emoji: '🚐', ground: true, profile: 'car' },
  motorbike: { label: 'Motorbike', emoji: '🛵', ground: true, profile: 'car' },
  train: { label: 'Train', emoji: '🚆', ground: true },
  ferry: { label: 'Ferry', emoji: '⛴️', ground: true },
  walk: { label: 'Hike / walk', emoji: '🥾', ground: true, profile: 'foot' },
};
export const MODE_ORDER = ['plane', 'car', 'bus', 'motorbike', 'train', 'ferry', 'walk'];
export const defaultMode = (km) => (km > 300 ? 'plane' : 'car');

const R_KM = 6371.0088;

// Douglas–Peucker in local equirectangular metres; keeps routes small enough to store.
export function simplify(coords, tolM) {
  if (coords.length < 3) return coords;
  const lat0 = (coords[0][1] * Math.PI) / 180, kx = Math.cos(lat0) * 111320, ky = 110540;
  const P = coords.map(([x, y]) => [x * kx, y * ky]);
  const keep = new Uint8Array(coords.length); keep[0] = keep[coords.length - 1] = 1;
  const stack = [[0, coords.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bi = -1;
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / L2));
      const d = Math.hypot(P[i][0] - (ax + t * dx), P[i][1] - (ay + t * dy));
      if (d > best) { best = d; bi = i; }
    }
    if (best > tolM) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return coords.filter((_, i) => keep[i]);
}

// A recorded track (GPX import) for the leg a → b, kept on stop b: it is used for every ground
// mode instead of fetching a road, and only while both ends stay where they were.
export const trackKey = (a, b) => `${a.lat.toFixed(4)},${a.lon.toFixed(4)}>${b.lat.toFixed(4)},${b.lon.toFixed(4)}:track`;
export const trackFor = (a, b) => (b.route?.track && b.route.key === trackKey(a, b) && b.route.coords?.length > 1 ? b.route : null);

// Voyage: a leg drawn by hand (draw.js), stored on the arriving stop; it counts only while
// the two stops are where they were when it was drawn
export function drawnKey(a, b) {
  return `${a.lat.toFixed(4)},${a.lon.toFixed(4)}>${b.lat.toFixed(4)},${b.lon.toFixed(4)}:drawn`;
}
export function drawnFor(a, b) {
  const d = b && b.drawn;
  if (!(d && d.key === drawnKey(a, b) && d.coords?.length > 1)) return null;
  // continuous across the date line (a line saved with a jump from 179° to -179° is joined up)
  const out = [d.coords[0]];
  for (let k = 1; k < d.coords.length; k++) {
    let x = d.coords[k][0]; const prev = out[k - 1][0];
    while (x - prev > 180) x -= 360;
    while (x - prev < -180) x += 360;
    out.push([x, d.coords[k][1]]);
  }
  return out;
}
export function routeKey(a, b, mode) {
  const p = MODES[mode]?.profile || mode;
  return `${a.lat.toFixed(4)},${a.lon.toFixed(4)}>${b.lat.toFixed(4)},${b.lon.toFixed(4)}:${p}`;
}

// Voyage: a leg sails only where the sea makes sense: drawn by hand, or a charted sea route
// between two places that are actually by the sea (each within ~30 km of open water; an inland
// city's "route" starts with a long straight run over land). Any other leg keeps its usual
// transport (a flight, or the road).
export const SEA_REACH_KM = 30;
// Voyage's own sea chart for leg a → b (stop.sea; Journey's ferries keep theirs in stop.route)
export const seaChart = (a, b) => (b.sea && b.sea.key === routeKey(a, b, 'ferry') ? b.sea : null);
export function seaWorthy(r, gc) {
  if (!r || !r.sea || !r.reach) return false;
  // a long leg's chart is coarse: the distance to open water is only known to about a cell
  return Math.max(...r.reach) <= SEA_REACH_KM + 0.75 * (r.cellKm || 0); // (a long way round, Cape Horn say, is still a voyage)
}
export function voyageMode(a, b, gc) {
  if (drawnFor(a, b)) return 'ferry';
  if (seaChart(a, b) && seaWorthy(b.sea, gc)) return 'ferry';
  const m = MODES[b.mode] && b.mode !== 'ferry' ? b.mode : defaultMode(gc);
  return m === 'ferry' ? 'plane' : m;
}

// Fetch a road / trail route from the public OSM routing service (CORS enabled).
// Errors marked .permanent mean "there is no road" (keep the straight line for good);
// anything else (timeout, rate limit, server or network trouble) is worth retrying.
const noRoad = (msg) => Object.assign(new Error(msg), { permanent: true });
export async function fetchRoute(a, b, mode, signal) {
  const profile = MODES[mode].profile;
  const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  signal?.addEventListener('abort', () => ctl.abort());
  let r, j;
  try {
    r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('routing HTTP ' + r.status); // 429 / 5xx: transient
    j = await r.json();
  } catch (e) {
    throw ctl.signal.aborted && !signal?.aborted ? new Error('routing timeout') : e;
  } finally { clearTimeout(timer); }
  if (j.code === 'NoRoute' || j.code === 'NoSegment') throw noRoad('NoRoute');
  if (j.code !== 'Ok' || !j.routes?.length) throw new Error(j.code || 'no route');
  const route = j.routes[0];
  let coords = route.geometry.coordinates;
  const straight = distanceKm(a.lon, a.lat, b.lon, b.lat);
  // the router snaps to the nearest road; reject wild detours (e.g. no road across the sea)
  if (route.distance / 1000 > Math.max(straight * 4, straight + 60)) throw noRoad('NoRoute');
  // join the snapped road to the actual points so the line starts/ends on the dots
  coords = [[a.lon, a.lat], ...coords, [b.lon, b.lat]];
  const tol = Math.max(8, Math.min(120, (route.distance / 1000) * 0.6));
  coords = simplify(coords, tol).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
  return { coords, km: route.distance / 1000 };
}

// Smooth curved sea crossing (ferries) — bulges sideways like the reference's ferry lines.
export function ferryCoords(a, b) {
  const aV = toVec(a.lon, a.lat), bV = toVec(b.lon, b.lat);
  const n = [aV[1] * bV[2] - aV[2] * bV[1], aV[2] * bV[0] - aV[0] * bV[2], aV[0] * bV[1] - aV[1] * bV[0]];
  const nl = Math.hypot(...n) || 1;
  const d = distanceKm(a.lon, a.lat, b.lon, b.lat) / R_KM;
  const out = [];
  for (let i = 0; i <= 48; i++) {
    const u = i / 48, g = slerp(aV, bV, u), off = 0.16 * d * Math.sin(Math.PI * u);
    const v = [g[0] + (n[0] / nl) * off, g[1] + (n[1] / nl) * off, g[2] + (n[2] / nl) * off];
    out.push(toLonLat(v));
  }
  return out;
}

export function straightCoords(a, b) {
  const aV = toVec(a.lon, a.lat), bV = toVec(b.lon, b.lat), out = [];
  for (let i = 0; i <= 32; i++) out.push(toLonLat(slerp(aV, bV, i / 32)));
  return out;
}

// Even arc-length representation: pathPoint(path, L) is O(1).
export function makePath(coords) {
  const n = coords.length, cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + distanceKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  const total = cum[n - 1] || 1e-9;
  const M = Math.max(32, Math.min(900, Math.round(n * 1.5)));
  const lon = new Float64Array(M + 1), lat = new Float64Array(M + 1);
  let s = 0;
  for (let j = 0; j <= M; j++) {
    const target = (j / M) * total;
    while (s < n - 2 && cum[s + 1] < target) s++;
    const seg = cum[s + 1] - cum[s], f = seg > 0 ? clamp01((target - cum[s]) / seg) : 0;
    let x0 = coords[s][0], x1 = coords[Math.min(s + 1, n - 1)][0];
    if (x1 - x0 > 180) x1 -= 360; else if (x0 - x1 > 180) x1 += 360;
    lon[j] = x0 + (x1 - x0) * f; lat[j] = coords[s][1] + (coords[Math.min(s + 1, n - 1)][1] - coords[s][1]) * f;
  }
  let w = 999, e = -999, so = 999, no = -999;
  for (const [x, y] of coords) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); no = Math.max(no, y); }
  return { M, lon, lat, km: total, bbox: [w, so, e, no] };
}

export function pathPoint(path, L) {
  const x = clamp01(L) * path.M, i = Math.min(Math.floor(x), path.M - 1), f = x - i;
  return { lon: path.lon[i] + (path.lon[i + 1] - path.lon[i]) * f, lat: path.lat[i] + (path.lat[i + 1] - path.lat[i]) * f, h: 0, u: clamp01(L) };
}
