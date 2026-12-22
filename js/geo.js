// Spherical math helpers (no Cesium dependency).
export const R_M = 6371008.8;
const D2R = Math.PI / 180;

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const smoother = (x) => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };
export const easeInOutSine = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));
export const easeInOutCubic = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInCubic = (x) => Math.pow(clamp01(x), 3);
export const easeOutBack = (x) => { x = clamp01(x); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

export function toVec(lon, lat) {
  const l = lon * D2R, p = lat * D2R, c = Math.cos(p);
  return [c * Math.cos(l), c * Math.sin(l), Math.sin(p)];
}
export function toLonLat(v) {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [Math.atan2(v[1], v[0]) / D2R, Math.asin(clamp(v[2] / n, -1, 1)) / D2R];
}
export function angleBetween(a, b) {
  const d = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
  return Math.acos(d);
}
export function slerp(a, b, t) {
  const w = angleBetween(a, b);
  if (w < 1e-9) return [a[0], a[1], a[2]];
  const s = Math.sin(w), k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
  return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
}
export function distanceKm(lonA, latA, lonB, latB) {
  return (angleBetween(toVec(lonA, latA), toVec(lonB, latB)) * R_M) / 1000;
}

// Spherical mean of points; returns [lon, lat] and max angular spread (rad).
export function sphericalMean(points) {
  let x = 0, y = 0, z = 0;
  for (const p of points) { const v = toVec(p.lon, p.lat); x += v[0]; y += v[1]; z += v[2]; }
  const c = [x, y, z];
  const [lon, lat] = toLonLat(c);
  const cv = toVec(lon, lat);
  let spread = 0;
  for (const p of points) spread = Math.max(spread, angleBetween(cv, toVec(p.lon, p.lat)));
  return { lon, lat, spread };
}

// ---------- point in polygon on country features ----------
function ringContains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function prepareFeature(f) {
  if (f._bbox) return f;
  let a = 180, b = 90, c = -180, d = -90;
  for (const poly of f.geometry.coordinates) for (const pt of poly[0]) {
    if (pt[0] < a) a = pt[0]; if (pt[0] > c) c = pt[0];
    if (pt[1] < b) b = pt[1]; if (pt[1] > d) d = pt[1];
  }
  f._bbox = [a, b, c, d];
  return f;
}
export function featureContains(f, lon, lat) {
  prepareFeature(f);
  const bb = f._bbox;
  if (lon < bb[0] || lon > bb[2] || lat < bb[1] || lat > bb[3]) return false;
  for (const poly of f.geometry.coordinates) {
    if (ringContains(poly[0], lon, lat)) {
      let hole = false;
      for (let h = 1; h < poly.length; h++) if (ringContains(poly[h], lon, lat)) { hole = true; break; }
      if (!hole) return true;
    }
  }
  return false;
}
export function findCountry(features, lon, lat) {
  for (const f of features) if (featureContains(f, lon, lat)) return f;
  // nearest-vertex fallback for coastal points (within ~25 km)
  let best = null, bestD = 0.25;
  for (const f of features) {
    prepareFeature(f);
    const bb = f._bbox;
    if (lon < bb[0] - 1 || lon > bb[2] + 1 || lat < bb[1] - 1 || lat > bb[3] + 1) continue;
    for (const poly of f.geometry.coordinates) for (const pt of poly[0]) {
      const d = Math.hypot((pt[0] - lon) * Math.cos(lat * D2R), pt[1] - lat);
      if (d < bestD) { bestD = d; best = f; }
    }
  }
  return best;
}
