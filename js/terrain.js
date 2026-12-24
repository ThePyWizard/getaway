// 3D relief from the free AWS Terrain Tiles (open data, Terrarium PNG encoding:
// height = R·256 + G + B/256 − 32768 metres; SRTM, GMTED, ETOPO1 and others, compiled by Mapzen).
//
// Two consumers read the same tiles:
//  • Cesium draws the mountains through a CustomHeightmapTerrainProvider (its own level of detail);
//  • groundAt(lon, lat) gives the height the route, vehicle, labels and camera sit at. It reads only
//    tiles that prepare() loaded for the trip, at fixed levels, so a frame looks the same in the
//    preview and in the export whatever Cesium happens to have loaded.
// Seas are flattened to 0 (the tiles carry the sea floor too).

const SRC = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
export const TERRAIN_HOST = 's3.amazonaws.com:443';
export const TERRAIN_CREDIT = 'Terrain: AWS Terrain Tiles (Mapzen; SRTM, GMTED2010, ETOPO1, NRCan, EU-DEM)';
const MAXZ = 13;          // the finest level the mountains are drawn from (≈ 19 m per pixel at the equator)
const PATH_Z = 12;        // routes, vehicles and places
const CAM_Z = 9;          // the camera's target (smooth: ≈ 300 m per pixel)
const CACHE_MAX = 700;    // tiles kept for drawing (pinned trip tiles come on top)

const tiles = new Map();  // key → { h: Uint16Array(65536) } | Promise | null (failed)
const pinned = new Set();
const key = (z, x, y) => `${z}/${x}/${y}`;

const clampLat = (lat) => Math.max(-85.05, Math.min(85.05, lat));
function merc(lon, lat, z) {
  const n = 2 ** z, r = (clampLat(lat) * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

async function fetchTile(z, x, y) {
  const res = await fetch(SRC(z, x, y), { mode: 'cors' });
  if (!res.ok) throw new Error(res.status);
  const bmp = await createImageBitmap(await res.blob());
  const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data, h = new Uint16Array(65536);
  for (let i = 0, j = 0; i < 65536; i++, j += 4) {
    const m = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
    h[i] = m > 0 ? Math.min(9000, Math.round(m)) : 0;
  }
  return { h };
}

function loadTile(z, x, y) {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve(null);
  const k = key(z, x, y);
  const got = tiles.get(k);
  if (got !== undefined) {
    if (got && !(got instanceof Promise)) { tiles.delete(k); tiles.set(k, got); } // recently used
    return Promise.resolve(got);
  }
  const p = fetchTile(z, x, y).then((t) => { tiles.set(k, t); trim(); return t; }, () => { tiles.set(k, null); return null; });
  tiles.set(k, p);
  return p;
}
function trim() {
  if (tiles.size <= CACHE_MAX + pinned.size) return;
  for (const k of tiles.keys()) {
    if (tiles.size <= CACHE_MAX + pinned.size) break;
    const v = tiles.get(k);
    if (!pinned.has(k) && !(v instanceof Promise)) tiles.delete(k);
  }
}

// height of one pixel in the whole level-z mosaic (undefined if its tile isn't loaded)
function pixel(z, gx, gy) {
  const n = 2 ** z, N = n * 256;
  gx = ((gx % N) + N) % N; gy = Math.max(0, Math.min(N - 1, gy));
  const t = tiles.get(key(z, gx >> 8, gy >> 8));
  if (!t || t instanceof Promise) return undefined;
  return t.h[(gy & 255) * 256 + (gx & 255)];
}
// bilinear height at lon/lat at level z, read across tile borders so neighbouring tiles agree
// exactly along their seams (undefined if a needed tile isn't loaded)
function sample(lon, lat, z) {
  const [fx, fy] = merc(lon, lat, z);
  const px = fx * 256 - 0.5, py = fy * 256 - 0.5;
  const x0 = Math.floor(px), y0 = Math.floor(py), ax = px - x0, ay = py - y0;
  const a = pixel(z, x0, y0), b = pixel(z, x0 + 1, y0), c = pixel(z, x0, y0 + 1), d = pixel(z, x0 + 1, y0 + 1);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined;
  return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
}

// ---------- for the trip: fixed-level heights ----------
export const terrain = { on: false, scale: 1 };

// height (m) of the ground under lon/lat, 0 when relief is off
export function groundAt(lon, lat) {
  if (!terrain.on) return 0;
  const h = sample(lon, lat, PATH_Z) ?? sample(lon, lat, CAM_Z) ?? 0;
  return h * terrain.scale;
}
// the same, smoother, for the camera's target
export function cameraGroundAt(lon, lat) {
  if (!terrain.on) return 0;
  return (sample(lon, lat, CAM_Z) ?? 0) * terrain.scale;
}

// Load the tiles the trip reads: the fine level along ground routes and at every place, the coarse
// one along every leg (the camera's path). Resolves when they're in (failures count as flat).
export async function prepareTerrain(points, camPoints) {
  const want = new Map();
  const add = (lon, lat, z) => {
    // the tiles under the point and its neighbouring pixels
    const [fx, fy] = merc(lon, lat, z), n = 2 ** z;
    for (const gx of [Math.floor(fx * 256 - 1), Math.floor(fx * 256 + 1)]) for (const gy of [Math.floor(fy * 256 - 1), Math.floor(fy * 256 + 1)]) {
      const x = (((gx >> 8) % n) + n) % n, y = Math.min(n - 1, Math.max(0, gy >> 8));
      want.set(key(z, x, y), [z, x, y]);
    }
  };
  for (const [lon, lat] of points) add(lon, lat, PATH_Z);
  for (const [lon, lat] of camPoints) add(lon, lat, CAM_Z);
  pinned.clear();
  for (const k of want.keys()) pinned.add(k);
  const list = [...want.values()];
  let fresh = 0;
  // a few at a time, so drawing the globe isn't starved
  for (let i = 0; i < list.length; i += 24) {
    await Promise.all(list.slice(i, i + 24).map(([z, x, y]) => {
      const had = tiles.get(key(z, x, y));
      return loadTile(z, x, y).then(() => { if (had === undefined || had instanceof Promise) fresh++; });
    }));
  }
  return fresh;
}

// ---------- for Cesium: the mountains ----------
// Geographic tiles (Cesium's default, so the poles stay closed), each filled from the Terrarium
// tiles that overlap it at about the same resolution.
// scale: height multiplier baked into the mesh (Cesium's own exaggeration would also lift models)
export function makeTerrainProvider(Cesium, scale = 1) {
  const W = 65;
  const scheme = new Cesium.GeographicTilingScheme();
  return new Cesium.CustomHeightmapTerrainProvider({
    width: W, height: W, tilingScheme: scheme,
    credit: new Cesium.Credit(TERRAIN_CREDIT),
    callback: async (x, y, level) => {
      const r = scheme.tileXYToRectangle(x, y, level);
      const west = Cesium.Math.toDegrees(r.west), east = Cesium.Math.toDegrees(r.east);
      const north = Cesium.Math.toDegrees(r.north), south = Cesium.Math.toDegrees(r.south);
      const z = Math.min(MAXZ, level + 1);
      // the source tiles this one needs
      const [x0, y0] = merc(west, north, z), [x1, y1] = merc(east, south, z);
      const need = [];
      const tx0 = Math.floor(x0 * 256 - 1) >> 8, tx1 = Math.floor(x1 * 256 + 1) >> 8;
      const ty0 = Math.max(0, Math.floor(y0 * 256 - 1) >> 8), ty1 = Math.min(2 ** z - 1, Math.floor(y1 * 256 + 1) >> 8);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) need.push(loadTile(z, tx, ty));
      await Promise.all(need);
      const out = new Float32Array(W * W);
      for (let j = 0; j < W; j++) {
        const lat = j === W - 1 ? south : north + ((south - north) * j) / (W - 1);
        // (the last column at exactly the east edge, the same longitude the next tile starts from)
        for (let i = 0; i < W; i++) out[j * W + i] = (sample(i === W - 1 ? east : west + ((east - west) * i) / (W - 1), lat, z) ?? 0) * scale;
      }
      return out;
    },
  });
}
