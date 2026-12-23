// Little round globe thumbnails of each map theme, for the theme dock.
// The theme's own whole-world imagery (zoom-1 web-mercator tiles), with its colour grade and tint,
// projected onto an orthographic globe and shaded so it reads as a sphere.
import { forStyle } from './themes.js';

const cache = new Map();
const tileImg = (url) => new Promise((res, rej) => {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => res(im); im.onerror = rej;
  im.src = url;
});

function tileUrl(src, z, x, y) {
  const sub = src.sub || ['server'];
  return src.url.replace('{s}', sub[(x + y) % sub.length]).replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

// the 512×512 world (zoom 1, four tiles) with the theme's grade applied
async function worldMap(theme, style) {
  const src = forStyle(theme.far, style) || theme.near;
  const grade = (forStyle(theme.far, style) && forStyle(theme.far, style).grade) || forStyle(theme.grade, style) || {};
  const tiles = await Promise.all([0, 1].flatMap((y) => [0, 1].map((x) => tileImg(tileUrl(src, 1, x, y)).then((im) => ({ im, x, y })))));
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = theme.base || '#0b1626'; g.fillRect(0, 0, 512, 512);
  // night lights are faint at whole-world scale: lift them so the thumbnail reads
  const lift = theme.id === 'night' ? 2.4 : 1;
  g.filter = `saturate(${grade.saturation ?? 1}) contrast(${grade.contrast ?? 1}) brightness(${(grade.brightness ?? 1) * lift})`;
  for (const { im, x, y } of tiles) g.drawImage(im, x * 256, y * 256, 256, 256);
  g.filter = 'none';
  const tint = theme.tint;
  if (tint) { g.globalAlpha = tint.alpha; g.fillStyle = tint.color; g.fillRect(0, 0, 512, 512); g.globalAlpha = 1; }
  return g.getImageData(0, 0, 512, 512);
}

// → data URL of a `size`px globe centred on lon0/lat0 (Europe & Africa by default)
export function globeThumb(theme, { size = 120, lon0 = 12, lat0 = 22, style = 'recap' } = {}) {
  const key = `${theme.id}|${style}|${size}`;
  if (cache.has(key)) return cache.get(key);
  const job = worldMap(theme, style).then((map) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    const out = g.createImageData(size, size), o = out.data, m = map.data;
    const R = size / 2 - 1, cx = size / 2, cy = size / 2;
    const la0 = (lat0 * Math.PI) / 180, lo0 = (lon0 * Math.PI) / 180;
    const sl0 = Math.sin(la0), cl0 = Math.cos(la0);
    // light from the upper left
    const L = [-0.45, 0.55, 0.7], Ln = Math.hypot(...L);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const x = (px + 0.5 - cx) / R, y = (cy - py - 0.5) / R, r2 = x * x + y * y;
        if (r2 > 1) continue;
        const z = Math.sqrt(1 - r2);
        // inverse orthographic projection
        const lat = Math.asin(y * cl0 + z * sl0);
        const lon = lo0 + Math.atan2(x, z * cl0 - y * sl0);
        const latC = Math.max(-1.484, Math.min(1.484, lat)); // mercator limit ±85°
        let u = ((lon / (2 * Math.PI)) + 0.5) % 1; if (u < 0) u += 1;
        const v = 0.5 - Math.log(Math.tan(Math.PI / 4 + latC / 2)) / (2 * Math.PI);
        const sx = Math.min(511, (u * 512) | 0), sy = Math.min(511, Math.max(0, (v * 512) | 0));
        const si = (sy * 512 + sx) * 4, di = (py * size + px) * 4;
        // soft diffuse shading + limb darkening, so it reads as a sphere
        const lam = Math.max(0, (x * L[0] + y * L[1] + z * L[2]) / Ln);
        const shade = 0.55 + 0.5 * lam;
        const edge = Math.min(1, (1 - Math.sqrt(r2)) * R); // anti-aliased rim
        o[di] = Math.min(255, m[si] * shade); o[di + 1] = Math.min(255, m[si + 1] * shade); o[di + 2] = Math.min(255, m[si + 2] * shade);
        o[di + 3] = 255 * edge;
      }
    }
    g.putImageData(out, 0, 0);
    // a faint specular glint and a thin atmosphere rim
    const hl = g.createRadialGradient(cx - R * 0.38, cy - R * 0.42, 0, cx - R * 0.38, cy - R * 0.42, R * 0.9);
    hl.addColorStop(0, 'rgba(255,255,255,.16)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = hl; g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'source-over';
    g.beginPath(); g.arc(cx, cy, R - 0.5, 0, Math.PI * 2); g.strokeStyle = 'rgba(160,200,255,.28)'; g.lineWidth = 1; g.stroke();
    return c.toDataURL('image/png');
  });
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  return job;
}

// A flat close-up of the map as it looks near a city (the theme's zoomed-in imagery, its grade and
// tint), for the label and line style cards: zoom-4 tile over Iberia, where the "Lisbon" sample sits.
const swatches = new Map();
export function mapSwatch(theme, { style = 'recap' } = {}) {
  const key = `${theme.id}|${style}`;
  if (swatches.has(key)) return swatches.get(key);
  const src = theme.near;
  const grade = forStyle(theme.grade, style) || {};
  const job = tileImg(tileUrl(src, 4, 7, 6)).then((im) => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.filter = `saturate(${grade.saturation ?? 1}) contrast(${grade.contrast ?? 1}) brightness(${grade.brightness ?? 1})`;
    g.drawImage(im, 0, 0, 256, 256);
    g.filter = 'none';
    if (theme.tint) { g.globalAlpha = theme.tint.alpha; g.fillStyle = theme.tint.color; g.fillRect(0, 0, 256, 256); g.globalAlpha = 1; }
    return c.toDataURL('image/jpeg', 0.85);
  });
  job.catch(() => swatches.delete(key));
  swatches.set(key, job);
  return job;
}
