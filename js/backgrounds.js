// Space backgrounds behind the globe. The Cesium canvas is transparent where there's no Earth,
// so each frame is: background (this) → globe → 2D overlay.
// Static scenery (stars, nebula, moon, planet, galaxy) is painted once into a canvas a bit
// larger than the frame and panned slightly with the camera for parallax. Effects tied to the
// globe (eclipse corona, orbital sunrise) are drawn every frame around Earth's on-screen disc.
import { smooth } from './geo.js';

export const BACKGROUNDS = [
  { id: 'auto', name: 'Auto', blurb: 'Starry space (Recap) or dark (Journey)' },
  { id: 'eclipse', name: 'Eclipse', blurb: 'Sun hidden behind Earth' },
  { id: 'sunrise', name: 'Sunrise', blurb: 'Dawn breaking over the edge' },
  { id: 'nebula', name: 'Nebula', blurb: 'Glowing clouds of gas' },
  { id: 'milkyway', name: 'Milky Way', blurb: 'Our galaxy across the sky' },
  { id: 'moon', name: 'Moon', blurb: 'The Moon hanging nearby' },
  { id: 'planet', name: 'Ringed planet', blurb: 'A distant ringed giant' },
  { id: 'galaxy', name: 'Galaxy', blurb: 'A spiral galaxy far away' },
  { id: 'stars', name: 'Starfield', blurb: 'Classic stars' },
  { id: 'studio', name: 'Brand blue', blurb: 'Clean navy-to-blue' },
  { id: 'black', name: 'Black', blurb: 'Pure black' },
];
// backgrounds whose stars come from the overlay's 3D star field
export const OVERLAY_STARS = new Set(['auto', 'stars']);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TAU = Math.PI * 2;

function glow(g, x, y, r, stops) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

function starField(g, W, H, R, n, k, { tint = true, bright = 0.012 } = {}) {
  for (let i = 0; i < n; i++) {
    const x = R() * W, y = R() * H;
    const m = Math.pow(R(), 3.2);
    const s = (0.45 + m * 1.6) * k;
    const hue = R();
    const col = !tint ? '255,255,255' : hue < 0.15 ? '190,210,255' : hue < 0.24 ? '255,226,190' : '255,255,255';
    g.fillStyle = `rgba(${col},${0.25 + m * 0.75})`;
    g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
    if (R() < bright) {
      glow(g, x, y, s * 9, [[0, `rgba(${col},0.55)`], [0.25, `rgba(${col},0.12)`], [1, `rgba(${col},0)`]]);
      g.globalAlpha = 0.35; g.fillStyle = `rgb(${col})`;
      g.fillRect(x - s * 10, y - 0.35 * k, s * 20, 0.7 * k);
      g.fillRect(x - 0.35 * k, y - s * 10, 0.7 * k, s * 20);
      g.globalAlpha = 1;
    }
  }
}

// ---------- static painters (canvas W×H, k = px per 1080-frame px) ----------
const PAINT = {
  eclipse(g, W, H, R, k) {
    g.fillStyle = '#010104'; g.fillRect(0, 0, W, H);
    starField(g, W, H, R, (W * H) / 5200, k);
  },
  sunrise(g, W, H, R, k) {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#01020a'); gr.addColorStop(1, '#070b1c');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    starField(g, W, H, R, (W * H) / 4200, k);
  },
  nebula(g, W, H, R, k) {
    g.fillStyle = '#04030b'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const cols = ['120,48,200', '200,54,130', '40,170,190', '70,80,220', '230,110,80'];
    // a few broad clouds, then many small puffs along a winding band
    for (let i = 0; i < 7; i++) {
      const c = cols[i % cols.length];
      glow(g, R() * W, R() * H, (0.35 + R() * 0.4) * Math.max(W, H), [[0, `rgba(${c},0.16)`], [0.5, `rgba(${c},0.06)`], [1, `rgba(${c},0)`]]);
    }
    const x0 = W * 0.05, y0 = H * (0.2 + R() * 0.2), x1 = W * 0.95, y1 = H * (0.6 + R() * 0.25);
    for (let i = 0; i < 900; i++) {
      const u = R(), w = Math.sin(u * 7 + R()) * H * 0.12;
      const x = x0 + (x1 - x0) * u + (R() - 0.5) * W * 0.25, y = y0 + (y1 - y0) * u + w + (R() - 0.5) * H * 0.18;
      const c = cols[(R() * cols.length) | 0];
      const r = (20 + R() * 140) * k;
      glow(g, x, y, r, [[0, `rgba(${c},${0.03 + R() * 0.05})`], [1, `rgba(${c},0)`]]);
    }
    g.globalCompositeOperation = 'source-over';
    // dark dust lanes
    for (let i = 0; i < 160; i++) {
      const u = R();
      const x = x0 + (x1 - x0) * u + (R() - 0.5) * W * 0.18, y = y0 + (y1 - y0) * u + (R() - 0.5) * H * 0.1;
      glow(g, x, y, (30 + R() * 90) * k, [[0, 'rgba(3,2,8,0.22)'], [1, 'rgba(3,2,8,0)']]);
    }
    starField(g, W, H, R, (W * H) / 2600, k, { bright: 0.02 });
  },
  milkyway(g, W, H, R, k) {
    g.fillStyle = '#020309'; g.fillRect(0, 0, W, H);
    // band from lower-left to upper-right
    const ang = -1.05, cx = W * 0.42, cy = H * 0.5, ca = Math.cos(ang), sa = Math.sin(ang), L = Math.hypot(W, H);
    const at = (u, v) => [cx + ca * u - sa * v, cy + sa * u + ca * v];
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 520; i++) {
      const u = (R() - 0.5) * L, v = (R() + R() + R() - 1.5) * H * 0.07;
      const [x, y] = at(u, v);
      const warm = Math.abs(u) < L * 0.18;
      const c = warm ? '255,222,180' : '170,190,255';
      glow(g, x, y, (40 + R() * 120) * k, [[0, `rgba(${c},${0.05 + R() * 0.05})`], [1, `rgba(${c},0)`]]);
    }
    for (let i = 0; i < (W * H) / 90; i++) {
      const u = (R() - 0.5) * L, v = (R() + R() + R() + R() - 2) * H * 0.06;
      const [x, y] = at(u, v);
      g.fillStyle = `rgba(255,255,255,${0.15 + R() * 0.5})`;
      g.fillRect(x, y, 0.8 * k, 0.8 * k);
    }
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 220; i++) {
      const u = (R() - 0.5) * L, v = (R() - 0.5) * H * 0.04 + Math.sin(u / (120 * k)) * 10 * k;
      const [x, y] = at(u, v);
      glow(g, x, y, (15 + R() * 50) * k, [[0, 'rgba(2,2,6,0.35)'], [1, 'rgba(2,2,6,0)']]);
    }
    starField(g, W, H, R, (W * H) / 3500, k, { bright: 0.02 });
  },
  moon(g, W, H, R, k) {
    g.fillStyle = '#020309'; g.fillRect(0, 0, W, H);
    starField(g, W, H, R, (W * H) / 4500, k);
    const x = W * 0.72, y = H * 0.2, r = Math.min(W, H) * 0.11;
    glow(g, x, y, r * 2.4, [[0.4, 'rgba(200,210,230,0.12)'], [1, 'rgba(200,210,230,0)']]);
    g.save();
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
    const base = g.createRadialGradient(x - r * 0.4, y - r * 0.35, r * 0.1, x, y, r * 1.05);
    base.addColorStop(0, '#f2f1ec'); base.addColorStop(0.7, '#c9c8c2'); base.addColorStop(1, '#8e8d89');
    g.fillStyle = base; g.fillRect(x - r, y - r, r * 2, r * 2);
    // maria
    for (let i = 0; i < 9; i++) {
      const a = R() * TAU, d = R() * r * 0.6;
      glow(g, x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.18 + R() * 0.25), [[0, 'rgba(110,110,112,0.45)'], [0.7, 'rgba(110,110,112,0.25)'], [1, 'rgba(110,110,112,0)']]);
    }
    // craters: dark bowl + bright rim towards the light
    for (let i = 0; i < 70; i++) {
      const a = R() * TAU, d = Math.sqrt(R()) * r, cr = r * (0.015 + Math.pow(R(), 3) * 0.09);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      g.fillStyle = 'rgba(90,90,92,0.35)'; g.beginPath(); g.arc(px, py, cr, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = cr * 0.25;
      g.beginPath(); g.arc(px, py, cr, Math.PI * 0.9, Math.PI * 1.7); g.stroke();
    }
    // terminator: night side to the right
    const sh = g.createLinearGradient(x - r * 0.2, y, x + r, y);
    sh.addColorStop(0, 'rgba(2,3,9,0)'); sh.addColorStop(0.55, 'rgba(2,3,9,0.75)'); sh.addColorStop(1, 'rgba(2,3,9,0.96)');
    g.fillStyle = sh; g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
  },
  planet(g, W, H, R, k) {
    g.fillStyle = '#03030a'; g.fillRect(0, 0, W, H);
    starField(g, W, H, R, (W * H) / 4200, k);
    const x = W * 0.24, y = H * 0.2, r = Math.min(W, H) * 0.085, tilt = -0.38;
    glow(g, x, y, r * 3, [[0.3, 'rgba(240,200,150,0.08)'], [1, 'rgba(240,200,150,0)']]);
    const ring = (front) => {
      g.save(); g.translate(x, y); g.rotate(tilt); g.scale(1, 0.26);
      g.beginPath();
      if (front) g.rect(-r * 3, 0, r * 6, r * 3); else g.rect(-r * 3, -r * 3, r * 6, r * 3);
      g.clip();
      for (let i = 0; i < 26; i++) {
        const rr = r * (1.35 + i * 0.035);
        const gap = i === 14 || i === 15;
        g.strokeStyle = gap ? 'rgba(0,0,0,0)' : `rgba(${220 - i * 2},${190 - i * 3},${150 - i * 2},${0.18 + 0.4 * Math.sin((i / 26) * Math.PI)})`;
        g.lineWidth = r * 0.04;
        g.beginPath(); g.arc(0, 0, rr, 0, TAU); g.stroke();
      }
      g.restore();
    };
    ring(false);
    g.save();
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
    g.translate(x, y); g.rotate(tilt);
    const bands = ['#e8c79a', '#d6ae7c', '#f0d5a8', '#c99766', '#e2bf8d', '#b98656', '#ecd2a6', '#d4a874'];
    for (let i = 0; i < 16; i++) { g.fillStyle = bands[i % bands.length]; g.fillRect(-r, -r + (i * r) / 8, r * 2, r / 8 + 1); }
    g.rotate(-tilt); g.translate(-x, -y);
    const sh = g.createRadialGradient(x - r * 0.45, y - r * 0.4, r * 0.2, x, y, r * 1.1);
    sh.addColorStop(0, 'rgba(255,240,220,0.15)'); sh.addColorStop(0.6, 'rgba(10,8,12,0.1)'); sh.addColorStop(1, 'rgba(5,4,8,0.85)');
    g.fillStyle = sh; g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
    ring(true);
  },
  galaxy(g, W, H, R, k) {
    g.fillStyle = '#020208'; g.fillRect(0, 0, W, H);
    starField(g, W, H, R, (W * H) / 4200, k);
    const x = W * 0.74, y = H * 0.8, s = Math.min(W, H) * 0.24;
    g.save(); g.translate(x, y); g.rotate(-0.5); g.scale(1, 0.42);
    g.globalCompositeOperation = 'lighter';
    glow(g, 0, 0, s * 1.1, [[0, 'rgba(150,170,255,0.16)'], [1, 'rgba(150,170,255,0)']]);
    for (let arm = 0; arm < 2; arm++) {
      for (let i = 0; i < 1600; i++) {
        const u = Math.pow(R(), 0.8), th = u * 3.4 * Math.PI + arm * Math.PI;
        const rr = s * u, sp = s * 0.07 * (0.3 + u);
        const px = Math.cos(th) * rr + (R() - 0.5) * sp * 2, py = Math.sin(th) * rr + (R() - 0.5) * sp * 2;
        const c = R() < 0.25 ? '255,150,200' : '170,195,255';
        if (R() < 0.08) glow(g, px, py, (6 + R() * 14) * k, [[0, `rgba(${c},0.08)`], [1, `rgba(${c},0)`]]);
        g.fillStyle = `rgba(${c},${0.2 + R() * 0.5})`;
        g.fillRect(px, py, 1.1 * k, 1.1 * k);
      }
    }
    glow(g, 0, 0, s * 0.28, [[0, 'rgba(255,240,215,0.9)'], [0.3, 'rgba(255,225,190,0.35)'], [1, 'rgba(255,215,170,0)']]);
    g.restore();
  },
  stars(g, W, H) { g.fillStyle = '#060a13'; g.fillRect(0, 0, W, H); },
  studio(g, W, H, R, k) {
    const gr = g.createLinearGradient(0, 0, W * 0.3, H);
    gr.addColorStop(0, '#0A1F5C'); gr.addColorStop(0.65, '#123fbf'); gr.addColorStop(1, '#1557FF');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    glow(g, W * 0.5, H * 0.42, Math.max(W, H) * 0.55, [[0, 'rgba(160,190,255,0.25)'], [1, 'rgba(160,190,255,0)']]);
  },
  black(g, W, H) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); },
};

export class SpaceBackground {
  constructor() { this.cache = new Map(); }

  _layer(id, W, H) {
    const key = `${id}:${W}x${H}`;
    let c = this.cache.get(key);
    if (c) return c;
    if (this.cache.size > 6) this.cache.clear();
    const PAD = 1.18;
    c = document.createElement('canvas');
    c.width = Math.ceil(W * PAD); c.height = Math.ceil(H * PAD);
    const k = Math.max(0.4, Math.min(W, H) / 1080); // small previews still need visible stars
    (PAINT[id] || PAINT.stars)(c.getContext('2d'), c.width, c.height, rng(0x9e3779b1 ^ id.length * 7919), k);
    this.cache.set(key, c);
    return c;
  }

  // Earth's on-screen disc (centre, radius) and how far away the camera is
  _disc(scene, W, H) {
    const { pos, dir, up, right } = scene.cameraVectors();
    const d = Math.hypot(pos.x, pos.y, pos.z);
    const f = H / 2 / Math.tan(scene.fovy / 2);
    const v = [-pos.x / d, -pos.y / d, -pos.z / d];
    const z = v[0] * dir.x + v[1] * dir.y + v[2] * dir.z;
    if (z <= 0.05) return null;
    const x = v[0] * right.x + v[1] * right.y + v[2] * right.z;
    const y = v[0] * up.x + v[1] * up.y + v[2] * up.z;
    const r = f * Math.tan(Math.asin(Math.min(1, 6378137 / d)));
    return { cx: W / 2 + (f * x) / z, cy: H / 2 - (f * y) / z, r, far: smooth((d / 6378137 - 1.6) / 1.4), dir };
  }

  // id: background id; fill: colour for 'auto'
  draw(ctx, t, scene, W, H, id, fill) {
    const k = Math.min(W, H) / 1080;
    if (id === 'auto') { ctx.fillStyle = fill || '#060a13'; ctx.fillRect(0, 0, W, H); return; }
    const L = this._layer(id, W, H);
    // parallax: drift the scenery a little as the camera turns
    const { dir } = scene.cameraVectors();
    const yaw = Math.atan2(dir.y, dir.x), pitch = Math.asin(Math.max(-1, Math.min(1, dir.z)));
    const mx = (L.width - W) / 2, my = (L.height - H) / 2;
    ctx.drawImage(L, -mx - Math.sin(yaw) * mx * 0.9, -my + Math.sin(pitch) * my * 0.9);
    if (id === 'eclipse') this._eclipse(ctx, t, scene, W, H, k);
    if (id === 'sunrise') this._sunrise(ctx, t, scene, W, H, k);
  }

  _eclipse(ctx, t, scene, W, H, k) {
    const D = this._disc(scene, W, H);
    if (!D || D.far <= 0.01 || D.r > Math.max(W, H) * 1.5) return;
    const { cx, cy, r } = D, a = D.far;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // corona: bright at the limb, fading out
    const pulse = 1 + 0.04 * Math.sin(t * 1.3);
    glow(ctx, cx, cy, r * 2.2 * pulse, [[0, 'rgba(0,0,0,0)'], [0.43, `rgba(255,246,232,${0.85 * a})`], [0.48, `rgba(255,238,212,${0.45 * a})`], [0.6, `rgba(255,218,180,${0.13 * a})`], [1, 'rgba(255,200,150,0)']]);
    // streamers
    const n = 16;
    for (let i = 0; i < n; i++) {
      const th = (i / n) * TAU + t * 0.03 + Math.sin(i * 12.9) * 0.15;
      const len = r * (1.25 + 0.75 * Math.abs(Math.sin(i * 7.3)) + 0.08 * Math.sin(t * 0.7 + i));
      const wdt = r * (0.08 + 0.1 * Math.abs(Math.sin(i * 3.1)));
      const x0 = cx + Math.cos(th) * r * 0.98, y0 = cy + Math.sin(th) * r * 0.98;
      const x1 = cx + Math.cos(th) * len, y1 = cy + Math.sin(th) * len;
      const gr = ctx.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, `rgba(255,240,220,${0.075 * a})`); gr.addColorStop(1, 'rgba(255,240,220,0)');
      ctx.fillStyle = gr;
      const nx = -Math.sin(th) * wdt, ny = Math.cos(th) * wdt;
      ctx.beginPath(); ctx.moveTo(x0 + nx, y0 + ny); ctx.lineTo(x1, y1); ctx.lineTo(x0 - nx, y0 - ny); ctx.closePath(); ctx.fill();
    }
    // diamond ring: the last sliver of sun peeking past the limb
    const da = -0.75 + 0.05 * Math.sin(t * 0.2);
    const px = cx + Math.cos(da) * r * 1.005, py = cy + Math.sin(da) * r * 1.005;
    const fl = 0.85 + 0.15 * Math.sin(t * 2.1);
    glow(ctx, px, py, r * 0.55, [[0, `rgba(255,255,255,${a * fl})`], [0.08, `rgba(255,250,235,${0.7 * a * fl})`], [0.35, `rgba(255,225,180,${0.18 * a})`], [1, 'rgba(255,210,160,0)']]);
    for (const [ang, L] of [[0, 1.3], [Math.PI / 2, 0.8], [Math.PI / 4, 0.35], [-Math.PI / 4, 0.35]]) {
      ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
      const gr = ctx.createLinearGradient(-r * L, 0, r * L, 0);
      gr.addColorStop(0, 'rgba(255,245,230,0)'); gr.addColorStop(0.5, `rgba(255,250,240,${0.55 * a * fl})`); gr.addColorStop(1, 'rgba(255,245,230,0)');
      ctx.fillStyle = gr; ctx.fillRect(-r * L, -1.6 * k, r * L * 2, 3.2 * k);
      ctx.restore();
    }
    ctx.restore();
  }

  _sunrise(ctx, t, scene, W, H, k) {
    const D = this._disc(scene, W, H);
    if (!D || D.far <= 0.01 || D.r > Math.max(W, H) * 1.5) return;
    const { cx, cy, r } = D, a = D.far;
    const sa = 2.35; // lower-left limb
    const px = cx + Math.cos(sa) * r * 1.01, py = cy + Math.sin(sa) * r * 1.01;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // sky glow along the limb near the sun: warm at the sun, blue further round
    for (let i = -18; i <= 18; i++) {
      const th = sa + (i / 18) * 1.1;
      const w = 1 - Math.abs(i) / 19;
      const warm = Math.max(0, 1 - Math.abs(i) / 7);
      const c = warm > 0 ? `255,${Math.round(150 + 60 * (1 - warm))},${Math.round(80 + 120 * (1 - warm))}` : '110,170,255';
      glow(ctx, cx + Math.cos(th) * r, cy + Math.sin(th) * r, r * (0.1 + 0.12 * w), [[0, `rgba(${c},${0.16 * w * a})`], [1, `rgba(${c},0)`]]);
    }
    glow(ctx, px, py, r * 1.6, [[0, `rgba(255,240,210,${a})`], [0.06, `rgba(255,214,150,${0.75 * a})`], [0.25, `rgba(255,150,80,${0.3 * a})`], [1, 'rgba(255,120,60,0)']]);
    // anamorphic streak
    const gr = ctx.createLinearGradient(px - W, py, px + W, py);
    gr.addColorStop(0, 'rgba(255,190,140,0)'); gr.addColorStop(0.5, `rgba(255,225,190,${0.45 * a})`); gr.addColorStop(1, 'rgba(255,190,140,0)');
    ctx.fillStyle = gr; ctx.fillRect(px - W, py - 2 * k, W * 2, 4 * k);
    ctx.restore();
  }

  // small picture for the picker (no globe effects; a dark disc stands in for Earth)
  preview(canvas, id, fill, globe) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    if (id === 'auto') { g.fillStyle = fill || '#060a13'; g.fillRect(0, 0, W, H); starField(g, W, H, rng(7), W * H / 700, W / 300); }
    else {
      const L = this._layer(id, W, H);
      g.drawImage(L, -(L.width - W) / 2, -(L.height - H) / 2);
    }
    const fake = { cameraVectors: () => ({ pos: { x: 0, y: 0, z: 6.5 * 6378137 }, dir: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } }), fovy: 0.8 };
    if (id === 'eclipse') this._eclipse(g, 0, fake, W, H, W / 1080);
    if (id === 'sunrise') this._sunrise(g, 0, fake, W, H, W / 1080);
    const D = this._disc(fake, W, H);
    if (globe) {
      // the current map theme's own globe (same thumbnail as the map picker), with a soft halo
      const halo = g.createRadialGradient(D.cx, D.cy, D.r * 0.92, D.cx, D.cy, D.r * 1.18);
      halo.addColorStop(0, 'rgba(140,190,255,.28)'); halo.addColorStop(1, 'rgba(140,190,255,0)');
      g.fillStyle = halo; g.beginPath(); g.arc(D.cx, D.cy, D.r * 1.18, 0, TAU); g.fill();
      g.drawImage(globe, D.cx - D.r, D.cy - D.r, D.r * 2, D.r * 2);
      return;
    }
    const eg = g.createRadialGradient(D.cx - D.r * 0.3, D.cy - D.r * 0.3, D.r * 0.1, D.cx, D.cy, D.r);
    eg.addColorStop(0, '#2b5c8f'); eg.addColorStop(1, '#0b1f3a');
    g.fillStyle = eg; g.beginPath(); g.arc(D.cx, D.cy, D.r, 0, TAU); g.fill();
  }
}
