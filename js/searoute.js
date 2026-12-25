// Sea routes for boats, worked out in the browser from the app's own country outlines.
//
// The area around the two ports is drawn as a land/sea grid (a canvas, equirectangular), with the
// canals and narrow straits a ship can use carved open; A* finds the cheapest path through sea
// cells (cells right next to land cost more, so the route keeps off the coast), each port is
// joined to its nearest open water, and the path is pulled straight where the sea allows and
// smoothed so it reads like a voyage. Longitudes stay unwrapped along the route (no jump at ±180).

import { distanceKm, featureContains } from './geo.js';

// channels the outlines close (canals) or that a coarse grid would close (narrow straits)
const CHANNELS = [
  [[32.56, 29.93], [32.34, 30.6], [32.31, 31.27]],     // Suez Canal
  [[-79.92, 9.38], [-79.68, 9.1], [-79.53, 8.88]],     // Panama Canal
  [[-5.0, 35.98], [-5.6, 35.95], [-6.3, 35.92]],       // Strait of Gibraltar
  [[28.95, 40.93], [29.0, 41.03], [29.06, 41.13], [29.13, 41.28]], // Bosporus
  [[26.05, 39.97], [26.38, 40.13], [26.6, 40.33], [26.85, 40.5]], // Dardanelles
  [[103.55, 1.2], [103.85, 1.2], [104.35, 1.28]],      // Singapore Strait
  [[12.62, 55.55], [12.68, 55.85], [12.62, 56.1]],     // Øresund
  [[9.15, 53.9], [9.7, 54.2], [10.15, 54.37]],         // Kiel Canal
  [[15.6, 38.16], [15.64, 38.27]],                     // Strait of Messina
  [[1.4, 50.9], [1.6, 51.05], [1.8, 51.15]],           // Strait of Dover
  [[43.4, 12.55], [43.3, 12.75]],                      // Bab-el-Mandeb
  [[-70.9, -53.0], [-71.5, -53.6]],                    // Strait of Magellan (entry)
  [[-82.9, 42.35], [-83.1, 42.2], [-83.13, 42.03]],    // Detroit River (Lake St Clair to Erie)
  [[-84.6, 46.5], [-84.35, 46.5], [-84.15, 46.3], [-83.95, 46.05]], // St Marys River (Superior to Huron)
  [[-85.0, 45.8], [-84.4, 45.85]],                     // Straits of Mackinac
  [[-79.25, 43.25], [-79.22, 42.88]],                  // Welland Canal (Ontario to Erie)
  // ship channels on rivers too small for the river data (waterways below)
  [[8.8, 53.08], [8.6, 53.2], [8.48, 53.33], [8.48, 53.48], [8.57, 53.58]],          // Weser (Bremen)
  [[-6.0, 37.37], [-6.05, 37.2], [-6.15, 37.0], [-6.3, 36.85], [-6.42, 36.78]],      // Guadalquivir (Seville)
  [[88.33, 22.55], [88.17, 22.3], [88.07, 22.03], [88.05, 21.7]],                    // Hooghly (Kolkata)
  [[-2.3, 53.47], [-2.55, 53.4], [-2.75, 53.32], [-2.98, 53.32]],                    // Manchester Ship Canal
  [[3.73, 51.08], [3.81, 51.33], [3.83, 51.36]],                                     // Ghent–Terneuzen Canal
  [[4.92, 52.38], [4.78, 52.42], [4.68, 52.44], [4.55, 52.465]],                     // North Sea Canal (Amsterdam)
  [[104.77, -2.98], [104.9, -2.75], [104.92, -2.45], [104.95, -2.25]],               // Musi (Palembang)
  [[-73.52, 45.55], [-73.3, 45.8], [-73.12, 46.04], [-72.85, 46.2], [-72.53, 46.34], [-72.2, 46.52], [-71.95, 46.62], [-71.6, 46.7], [-71.2, 46.81]], // St Lawrence, Montreal to Quebec
];

// Lakes and rivers that ships use (data/waterways.json, from Natural Earth, kept where the World
// Port Index has ports along them): the country outlines count them as land, so they are carved
// open like the canals above. Set once at start by the app.
let waterways = { lakes: [], rivers: [] };
export function setWaterways(w) {
  const box = (pts) => { let a = 999, b = 999, c = -999, d = -999; for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
  waterways = { lakes: (w.lakes || []).map((poly) => ({ poly, bb: box(poly[0]) })), rivers: (w.rivers || []).map((line) => ({ line, bb: box(line) })) };
  cache.clear();
}
// is (lon, lat) on a carved lake or river (within ~3 km of a river line)?
export function onWaterway(lon, lat) {
  for (const { poly, bb } of waterways.lakes) {
    if (lon < bb[0] || lon > bb[2] || lat < bb[1] || lat > bb[3]) continue;
    let c = false; const r = poly[0];
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < ((r[j][0] - r[i][0]) * (lat - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    if (c) return true;
  }
  const m = 0.04;
  for (const line of CHANNELS) {
    const k = Math.cos((lat * Math.PI) / 180);
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      if (lon < Math.min(ax, bx) - m || lon > Math.max(ax, bx) + m || lat < Math.min(ay, by) - m || lat > Math.max(ay, by) + m) continue;
      const dx = (bx - ax) * k, dy = by - ay, px = (lon - ax) * k, py = lat - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(px - t * dx, py - t * dy) < 0.027) return true;
    }
  }
  for (const { line, bb } of waterways.rivers) {
    if (lon < bb[0] - m || lon > bb[2] + m || lat < bb[1] - m || lat > bb[3] + m) continue;
    const k = Math.cos((lat * Math.PI) / 180);
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      const dx = (bx - ax) * k, dy = by - ay, px = (lon - ax) * k, py = lat - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(px - t * dx, py - t * dy) < 0.027) return true; // ~3 km
    }
  }
  return false;
}

const cache = new Map();
let reachKm = null, cellKm = 0; // set by solve(): each port's distance to the route's open water

// lonA/lonB in one frame: b within ±180° of a
const unwrap = (lon, ref) => { while (lon - ref > 180) lon -= 360; while (lon - ref < -180) lon += 360; return lon; };

function landMask(features, lon0, lat1, cell, W, H) {
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const lon1 = lon0 + W * cell, lat0 = lat1 - H * cell;
  const X = (lon) => (lon - lon0) / cell, Y = (lat) => (lat1 - lat) / cell;
  g.fillStyle = '#fff';
  for (const f of features) {
    const geom = f.geometry;
    const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
    for (const poly of polys) {
      const outer = poly[0];
      let a = 999, b = 999, cMax = -999, d = -999;
      for (const p of outer) { if (p[0] < a) a = p[0]; if (p[0] > cMax) cMax = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; }
      if (d < lat0 || b > lat1) continue;
      // the polygon, and its copies one turn east and west when the area crosses ±180°
      for (const shift of [0, 360, -360]) {
        if (cMax + shift < lon0 || a + shift > lon1) continue;
        g.beginPath();
        for (const ring of poly) {
          ring.forEach((p, i) => (i ? g.lineTo(X(p[0] + shift), Y(p[1])) : g.moveTo(X(p[0] + shift), Y(p[1]))));
          g.closePath();
        }
        g.fill('evenodd');
      }
    }
  }
  // carve the channels open (at least two cells wide)
  g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = Math.max(3.4, 0.05 / cell); // wide enough to stay connected on a diagonal
  for (const ch of CHANNELS) for (const shift of [0, 360, -360]) {
    g.beginPath();
    ch.forEach((p, i) => (i ? g.lineTo(X(p[0] + shift), Y(p[1])) : g.moveTo(X(p[0] + shift), Y(p[1]))));
    g.stroke();
  }
  for (const shift of [0, 360, -360]) {
    for (const { poly, bb } of waterways.lakes) {
      if (bb[3] < lat0 || bb[1] > lat1 || bb[2] + shift < lon0 || bb[0] + shift > lon1) continue;
      g.beginPath();
      poly[0].forEach((p, i) => (i ? g.lineTo(X(p[0] + shift), Y(p[1])) : g.moveTo(X(p[0] + shift), Y(p[1]))));
      g.closePath(); g.fillStyle = '#000'; g.fill(); // no outline: it would widen the lake over its headlands
    }
    g.lineWidth = Math.max(3.4, 0.03 / cell);
    for (const { line, bb } of waterways.rivers) {
      if (bb[3] < lat0 || bb[1] > lat1 || bb[2] + shift < lon0 || bb[0] + shift > lon1) continue;
      g.beginPath();
      line.forEach((p, i) => (i ? g.lineTo(X(p[0] + shift), Y(p[1])) : g.moveTo(X(p[0] + shift), Y(p[1]))));
      g.stroke();
    }
  }
  const px = g.getImageData(0, 0, W, H).data, land = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) land[i] = px[i * 4] > 127 ? 1 : 0;
  return land;
}

// Bodies of water: open[] marks sea cells in a big connected body, so a port in a lagoon or an
// estuary whose mouth the grid closes (Lisbon's Tagus) starts from the open sea outside instead.
function openWater(land, W, H) {
  const comp = new Int32Array(W * H).fill(-1), sizes = [], q = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (land[s] || comp[s] >= 0) continue;
    const id = sizes.length; let n = 0, h = 0, t = 0;
    q[t++] = s; comp[s] = id;
    while (h < t) {
      const u = q[h++], x = u % W; n++;
      if (x > 0 && !land[u - 1] && comp[u - 1] < 0) { comp[u - 1] = id; q[t++] = u - 1; }
      if (x < W - 1 && !land[u + 1] && comp[u + 1] < 0) { comp[u + 1] = id; q[t++] = u + 1; }
      if (u >= W && !land[u - W] && comp[u - W] < 0) { comp[u - W] = id; q[t++] = u - W; }
      if (u < W * (H - 1) && !land[u + W] && comp[u + W] < 0) { comp[u + W] = id; q[t++] = u + W; }
    }
    sizes.push(n);
  }
  const big = Math.min(3000, 0.2 * Math.max(0, ...sizes));
  const open = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (comp[i] >= 0 && sizes[comp[i]] >= big) open[i] = 1;
  return { open, comp };
}

// nearest open-water cell to (x, y), searching outwards in rings
function nearestSea(land, W, H, x, y, maxR) {
  if (x >= 0 && y >= 0 && x < W && y < H && !land[y * W + x]) return [x, y];
  for (let r = 1; r <= maxR; r++) {
    let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H || land[yy * W + xx]) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = [xx, yy]; }
    }
    if (best) return best;
  }
  return null;
}

// binary heap of node ids keyed by f
class Heap {
  constructor() { this.ids = []; this.f = []; }
  get size() { return this.ids.length; }
  push(id, f) {
    const I = this.ids, F = this.f; let i = I.length; I.push(id); F.push(f);
    while (i > 0) { const p = (i - 1) >> 1; if (F[p] <= f) break; I[i] = I[p]; F[i] = F[p]; i = p; }
    I[i] = id; F[i] = f;
  }
  pop() {
    const I = this.ids, F = this.f, top = I[0], lastI = I.pop(), lastF = F.pop();
    if (I.length) {
      let i = 0; const n = I.length;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && F[c + 1] < F[c]) c++;
        if (F[c] >= lastF) break;
        I[i] = I[c]; F[i] = F[c]; i = c;
      }
      I[i] = lastI; F[i] = lastF;
    }
    return top;
  }
}

function astar(land, near, W, H, lat1, cell, s, t) {
  const N = W * H, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const kx = new Float32Array(H); // east-west cell width shrinks with latitude
  for (let y = 0; y < H; y++) kx[y] = Math.max(0.05, Math.cos(((lat1 - (y + 0.5) * cell) * Math.PI) / 180));
  const tx = t % W, ty = (t / W) | 0;
  const h = (x, y) => { const dx = (x - tx) * Math.min(kx[y], kx[ty]), dy = y - ty; return Math.sqrt(dx * dx + dy * dy); };
  const heap = new Heap();
  g[s] = 0; heap.push(s, h(s % W, (s / W) | 0));
  const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.size) {
    const u = heap.pop();
    if (done[u]) continue;
    if (u === t) break;
    done[u] = 1;
    const ux = u % W, uy = (u / W) | 0;
    for (const [dx, dy] of D) {
      const x = ux + dx, y = uy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const v = y * W + x;
      if (land[v] || done[v]) continue;
      if (dx && dy && (land[uy * W + x] || land[y * W + ux])) continue; // no slipping between diagonal land cells
      const ex = dx * kx[uy], step = Math.sqrt(ex * ex + dy * dy) * (near[v] ? 2.2 : 1);
      const ng = g[u] + step;
      if (ng < g[v]) { g[v] = ng; from[v] = u; heap.push(v, ng + h(x, y)); }
    }
  }
  if (from[t] < 0 && s !== t) return null;
  const path = [];
  for (let v = t; v >= 0; v = from[v]) { path.push(v); if (v === s) break; }
  return path.reverse();
}

// open water all along the straight line between two cells?
function clear(land, W, a, b) {
  let x0 = a % W, y0 = (a / W) | 0;
  const x1 = b % W, y1 = (b / W) | 0, dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (land[y0 * W + x0]) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

// Chaikin corner cutting, keeping the ends
function chaikin(pts, n) {
  for (let k = 0; k < n; k++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function solve(a, b, features, padFactor) {
  const bl = unwrap(b.lon, a.lon);
  const span = Math.max(Math.abs(bl - a.lon), Math.abs(b.lat - a.lat), 0.2);
  const pad = Math.max(1.5, span * padFactor);
  let lon0 = Math.min(a.lon, bl) - pad, lon1 = Math.max(a.lon, bl) + pad;
  let lat0 = Math.max(-80, Math.min(a.lat, b.lat) - pad), lat1 = Math.min(84, Math.max(a.lat, b.lat) + pad);
  // about 1600 cells across the area, never finer than ~1.3 km
  const cell = Math.max(0.012, Math.max(lon1 - lon0, lat1 - lat0) / 1600);
  const W = Math.ceil((lon1 - lon0) / cell), H = Math.ceil((lat1 - lat0) / cell);
  const land = landMask(features, lon0, lat1, cell, W, H);
  // cells beside the coast (cost more: the route keeps a little offshore)
  const near = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (land[y * W + x]) continue;
    for (let d = 0; d < 8 && !near[y * W + x]; d++) {
      const xx = x + [1, -1, 0, 0, 1, 1, -1, -1][d], yy = y + [0, 0, 1, -1, 1, -1, 1, -1][d];
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && land[yy * W + xx]) near[y * W + x] = 1;
    }
  }
  const cellOf = (lon, lat) => [Math.floor((lon - lon0) / cell), Math.floor((lat1 - lat) / cell)];
  const reach = Math.ceil(0.9 / cell) + 2; // a port may be up to ~100 km from open water on the grid
  const { open, comp } = openWater(land, W, H);
  const closed = new Uint8Array(W * H); // only open water counts when a port looks for the sea
  for (let i = 0; i < W * H; i++) closed[i] = open[i] ? 0 : 1;
  const sa = nearestSea(closed, W, H, ...cellOf(a.lon, a.lat), reach), sb = nearestSea(closed, W, H, ...cellOf(bl, b.lat), reach);
  if (!sa || !sb || comp[sa[1] * W + sa[0]] !== comp[sb[1] * W + sb[0]]) return null;
  const s = sa[1] * W + sa[0], t = sb[1] * W + sb[0];
  const path = astar(land, near, W, H, lat1, cell, s, t);
  if (!path) return null;
  // pull the path straight wherever open water allows, keeping a cell clear of the coast
  // (near[] marks the coast cells), so the smoothing below has room to round the corners
  const wide = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) wide[i] = land[i] | near[i];
  const keep = [path[0]];
  for (let i = 0; i < path.length - 1;) {
    let j = Math.min(path.length - 1, i + 600);
    while (j > i + 1 && !clear(wide, W, path[i], path[j])) j--;
    keep.push(path[j]); i = j;
  }
  const toLL = (id) => [lon0 + ((id % W) + 0.5) * cell, lat1 - (((id / W) | 0) + 0.5) * cell];
  const raw = [[a.lon, a.lat], ...keep.map(toLL), [bl, b.lat]];
  // how far each port is from the open water the route starts from (an inland city is far)
  const pa = toLL(s), pb = toLL(t);
  reachKm = [distanceKm(a.lon, a.lat, pa[0], pa[1]), distanceKm(bl, b.lat, pb[0], pb[1])];
  cellKm = cell * 111 * Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
  // smooth it; a corner whose rounding would cut over land is kept sharp (a point repeated three
  // times survives the corner cutting), the rest of the voyage is smooth
  const landAt = (x, y) => {
    const cx = Math.floor((x - lon0) / cell), cy = Math.floor((lat1 - y) / cell);
    if (cx < 0 || cy < 0 || cx >= W || cy >= H || !land[cy * W + cx]) return false;
    return Math.min(Math.hypot(x - a.lon, y - a.lat), Math.hypot(x - bl, y - b.lat)) > cell * 4 + 0.02; // a port's quay
  };
  const firstClip = (pts) => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (cell * 0.5));
      for (let k = 0; k <= steps; k++) if (landAt(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps)) return pts[i];
    }
    return null;
  };
  const pinned = new Set();
  for (let tries = 0; tries < 24; tries++) {
    const ctrl = [];
    raw.forEach((p, i) => { ctrl.push(p); if (pinned.has(i)) ctrl.push(p, p); });
    const sm = chaikin(ctrl, 3), hit = firstClip(sm);
    if (!hit) return sm;
    // pin the raw corner nearest the clipped spot (or give up if it's pinned already)
    let best = -1, bd = Infinity;
    raw.forEach((p, i) => { const d = Math.hypot(p[0] - hit[0], p[1] - hit[1]); if (d < bd && !pinned.has(i)) { bd = d; best = i; } });
    if (best < 0) break;
    pinned.add(best);
  }
  return raw;
}

// lon/lat coords from a to b by sea, or null if there's no way through
// A long leg's grid is coarse (cells of 10–20 km), so its line can clip a narrow island or a cape.
// Check the finished line against the real outlines and re-route each clipped stretch on a fine
// local grid; a stretch that can't be improved (a canal is land in the outlines) is kept.
function repair(pts, a, b, features, reach) {
  const ends = [[a.lon, a.lat, reach[0] + 8], [pts[pts.length - 1][0], b.lat, reach[1] + 8]];
  const landAt = (lon, lat) => {
    if (ends.some(([x, y, r]) => distanceKm(lon, lat, x, y) < r)) return false;
    const L = ((lon + 540) % 360) - 180;
    return features.some((f) => featureContains(f, L, lat)) && !onWaterway(L, lat);
  };
  const segLand = (p, q) => {
    const d = distanceKm(p[0], p[1], q[0], q[1]), n = Math.max(1, Math.ceil(d / 2));
    for (let k = 1; k < n; k++) if (landAt(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n)) return true;
    return landAt(q[0], q[1]);
  };
  const landKm = (path) => { let km = 0; for (let i = 1; i < path.length; i++) if (segLand(path[i - 1], path[i])) km += distanceKm(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]); return km; };
  for (let fixes = 0; fixes < 16; fixes++) {
    let i = 1;
    while (i < pts.length && !segLand(pts[i - 1], pts[i])) i++;
    if (i >= pts.length) break;
    let j = i;
    while (j < pts.length - 1 && segLand(pts[j], pts[j + 1])) j++;
    // from a little before the clip to a little after, in open water
    let s0 = Math.max(0, i - 3), s1 = Math.min(pts.length - 1, j + 3);
    const P = pts[s0], Q = pts[s1];
    const local = solve({ lon: P[0], lat: P[1] }, { lon: Q[0], lat: Q[1] }, features, 0.6);
    const old = pts.slice(s0, s1 + 1);
    if (!local || landKm(local) >= landKm(old) - 1) { ends.push([pts[i][0], pts[i][1], distanceKm(pts[i - 1][0], pts[i - 1][1], pts[j][0], pts[j][1]) + 5]); continue; } // can't do better here: leave it
    const shift = Math.round((P[0] - local[0][0]) / 360) * 360; // keep the route's unwrapped longitudes
    pts = [...pts.slice(0, s0), ...local.map(([x, y]) => [x + shift, y]), ...pts.slice(s1 + 1)];
  }
  return pts;
}

export function seaRoute(a, b, features) {
  const k = `${a.lat.toFixed(3)},${a.lon.toFixed(3)}>${b.lat.toFixed(3)},${b.lon.toFixed(3)}`;
  if (cache.has(k)) return cache.get(k);
  let pts = null;
  reachKm = null;
  try {
    pts = solve(a, b, features, 0.35);
    if (!pts) pts = solve(a, b, features, 1.2); // round a continent: look wider
    if (!pts) pts = solve(a, b, features, 3.5); // round a cape far off the direct line (Cape Horn, the Cape of Good Hope)
    const reach = reachKm, cKm = cellKm;
    if (pts) pts = repair(pts, a, b, features, reach);
    reachKm = reach; cellKm = cKm;
  } catch (_) { pts = null; }
  const res = pts && pts.length > 1 ? { coords: pts, km: pts.reduce((s, p, i) => (i ? s + distanceKm(pts[i - 1][0], pts[i - 1][1], p[0], p[1]) : 0), 0), reach: reachKm.map((v) => +v.toFixed(1)), cellKm: +cellKm.toFixed(2) } : null;
  cache.set(k, res);
  return res;
}

// How far a place is from open sea (km), on the finest grid a leg uses: the check a voyage leg
// makes of its two ports (see paths.js seaWorthy), for one place on its own. Infinity: none near.
export function seaReach(lon, lat, features, box = 1.5) {
  const cell = 0.012, W = Math.ceil((2 * box) / cell), H = W;
  const lon0 = lon - box, lat1 = Math.min(84, lat + box);
  const land = landMask(features, lon0, lat1, cell, W, H);
  const { open, comp } = openWater(land, W, H);
  // water running off the edge of this window carries on beyond it: count it as open (the Thames
  // estuary is cut off from the North Sea by the window's east edge, not by land)
  const edge = new Set();
  for (let x = 0; x < W; x++) edge.add(comp[x]).add(comp[(H - 1) * W + x]);
  for (let y = 0; y < H; y++) edge.add(comp[y * W]).add(comp[y * W + W - 1]);
  const closed = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) closed[i] = open[i] || (comp[i] >= 0 && edge.has(comp[i])) ? 0 : 1;
  const x = Math.floor((lon - lon0) / cell), y = Math.floor((lat1 - lat) / cell);
  const s = nearestSea(closed, W, H, x, y, Math.ceil(1.2 / cell));
  if (!s) return Infinity;
  return distanceKm(lon, lat, lon0 + (s[0] + 0.5) * cell, lat1 - (s[1] + 0.5) * cell);
}
