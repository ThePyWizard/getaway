// 2D overlay: stars, globe halo, vignette, city dots/rings/labels, plane,
// distance counter, country caption, title, end stats.
import { arcPoint, legState, activeLeg } from './timeline.js';
import { MODES } from './paths.js';
import { drawSting } from './sting.js';
import { clamp, clamp01, lerp, smooth, easeOutCubic, easeInCubic, easeOutBack, R_M } from './geo.js';

import { LABEL_FONTS, LABEL_DEFAULTS } from './themes.js';
const FONT = '"Inter", "SF Pro Display", -apple-system, "Helvetica Neue", Arial, sans-serif';
// '#RRGGBB' + alpha -> rgba()
const hexA = (hex, a) => {
  const h = hex.replace('#', ''), n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
};
// springy settle: overshoots to ~1.18, wobbles, rests at 1
const elastic = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(2, -9 * x) * Math.cos(x * Math.PI * 3.2));

function groundPath(ctx, B, x, y, r) {
  ctx.save();
  if (B) ctx.transform(B[0], B[1], B[2], B[3], x, y); else ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, Math.max(0.01, r), 0, Math.PI * 2);
  ctx.restore(); // path survives; strokes use untransformed widths
}
const onGround = (B, x, y) => (B ? [B[0] * x + B[2] * y, B[1] * x + B[3] * y] : [x, y]);
const CONFETTI = ['#FF6B6B', '#FFD166', '#06D6A0', '#4CC9F0', '#B794F6', '#FF8FD1'];

// One landing effect, shared by the video overlay and the Look-panel previews.
// o: x, y (screen point), B (ground-plane basis or null), dt (s since touchdown), k (scale), S (size),
//    col (route colour), seed, ink/halo (label ink), vis, ringFade / ringShrink (end of the stop).
export function drawLanding(ctx, kind, o) {
  const { x, y, B, dt, k, col } = o, S = o.S ?? 1, vis = o.vis ?? 1;
  const ink = o.ink || '#fff', halo = o.halo || ((a) => `rgba(0,0,0,${a})`);
  const base = ctx.globalAlpha;
  const A = (a) => (ctx.globalAlpha = base * a);

  if (kind === 'shockwave') {
    if (dt > -0.05 && dt < 0.55) { // impact flash
      const f = clamp01((dt + 0.05) / 0.6), a = Math.sin(Math.min(1, f * 2.2) * Math.PI) * (1 - f) * 1.6;
      const rr = (26 + 70 * easeOutCubic(f)) * k * S;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, `rgba(255,255,255,${clamp01(0.9 * a)})`); g.addColorStop(0.25, hexA(col, 0.55 * a)); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
    }
    for (const [delay, reach, width, dur] of [[0, 150, 4.2, 1.05], [0.14, 95, 2.6, 0.9]]) {
      const u = (dt - delay) / dur; if (u <= 0 || u >= 1) continue;
      const a = Math.pow(1 - u, 1.6);
      groundPath(ctx, B, x, y, (14 + reach * (1 - Math.pow(1 - u, 3.2))) * k * S);
      ctx.lineWidth = Math.max(0.6, width * (1 - u * 0.75)) * k;
      ctx.strokeStyle = hexA(col, 0.95 * a); ctx.shadowColor = hexA(col, 0.8 * a); ctx.shadowBlur = 12 * k;
      ctx.stroke(); ctx.shadowBlur = 0;
      if (delay === 0) { ctx.fillStyle = hexA(col, 0.1 * a); ctx.fill(); }
    }
    if (dt > 0 && dt < 0.75) { // sparks
      const u = dt / 0.75, e = easeOutCubic(u);
      ctx.fillStyle = '#fff';
      for (let j = 0; j < 12; j++) {
        const ang = (j / 12) * Math.PI * 2 + o.seed * 0.7 + (j % 2) * 0.21;
        const d = (22 + (58 + 26 * ((j * 7) % 5) / 4) * e) * k * S;
        const [px, py] = onGround(B, Math.cos(ang) * d, Math.sin(ang) * d);
        A((1 - u) * (j % 3 === 0 ? 1 : 0.7));
        ctx.beginPath(); ctx.arc(x + px, y + py, (j % 3 === 0 ? 2.6 : 1.8) * k * (1 - u * 0.6), 0, Math.PI * 2); ctx.fill();
      }
      A(1);
    }
  }

  if (kind === 'ripple') { // gentle rings in the ink colour, like a drop in still water
    for (let j = 0; j < 4; j++) {
      const u = (dt - j * 0.2) / 1.25; if (u <= 0 || u >= 1) continue;
      const a = Math.pow(1 - u, 1.3) * (1 - j * 0.16);
      groundPath(ctx, B, x, y, (10 + 105 * easeOutCubic(u)) * k * S);
      ctx.lineWidth = (2.6 - j * 0.35) * k * (1 - u * 0.5);
      ctx.strokeStyle = ink === '#fff' ? `rgba(255,255,255,${0.85 * a})` : `rgba(18,23,34,${0.7 * a})`;
      ctx.stroke();
      if (j === 0) { ctx.fillStyle = hexA(col, 0.12 * a); ctx.fill(); }
    }
  }

  if (kind === 'radar') { // sweep beam turns once and a lock-on ring snaps closed
    const u = dt / 1.35;
    if (u > 0 && u < 1) {
      const fade = 1 - smooth((u - 0.7) / 0.3), R = 92 * k * S;
      A(fade);
      for (const rr of [0.45, 0.75, 1]) { // range rings
        groundPath(ctx, B, x, y, R * rr * easeOutCubic(clamp01(u / 0.25)));
        ctx.setLineDash([4 * k, 6 * k]); ctx.lineWidth = 1.4 * k; ctx.strokeStyle = hexA(col, 0.6); ctx.stroke(); ctx.setLineDash([]);
      }
      const head = -Math.PI / 2 + u * Math.PI * 2.2; // sweep with a fading tail
      ctx.save();
      if (B) ctx.transform(B[0], B[1], B[2], B[3], x, y); else ctx.translate(x, y);
      for (let j = 0; j < 22; j++) {
        const a0 = head - (j + 1) * 0.06, a1 = head - j * 0.06;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * easeOutCubic(clamp01(u / 0.25)), a0, a1); ctx.closePath();
        ctx.fillStyle = hexA(col, 0.42 * Math.pow(1 - j / 22, 2)); ctx.fill();
      }
      ctx.restore();
      const [hx, hy] = onGround(B, Math.cos(head) * R, Math.sin(head) * R);
      ctx.strokeStyle = `rgba(255,255,255,${0.9 * fade})`; ctx.lineWidth = 2 * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + hx * easeOutCubic(clamp01(u / 0.25)), y + hy * easeOutCubic(clamp01(u / 0.25))); ctx.stroke();
      A(1);
    }
    // lock-on brackets closing in on the point
    const v = (dt - 0.15) / 0.55;
    if (v > 0 && dt < 1.5) {
      const e = easeOutCubic(clamp01(v)), a = 1 - smooth((dt - 1.1) / 0.4), r = (48 - 22 * e) * k * S, L = 10 * k;
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 2.6 * k; ctx.lineCap = 'round';
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath(); ctx.moveTo(x + sx * r, y + sy * (r - L)); ctx.lineTo(x + sx * r, y + sy * r); ctx.lineTo(x + sx * (r - L), y + sy * r); ctx.stroke();
      }
    }
  }

  if (kind === 'beacon') { // a column of light rises from the city, with a glowing footprint
    const up = clamp01(dt / 0.32), a = (1 - smooth((dt - 0.75) / 0.6)) * smooth((dt + 0.05) / 0.12);
    if (a > 0.003) {
      const h = 210 * k * S * easeOutCubic(up), w = 9 * k * S;
      const g = ctx.createLinearGradient(x, y, x, y - h);
      g.addColorStop(0, `rgba(255,255,255,${0.95 * a})`); g.addColorStop(0.3, hexA(col, 0.75 * a)); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(x - w, y); ctx.lineTo(x - w * 0.35, y - h); ctx.lineTo(x + w * 0.35, y - h); ctx.lineTo(x + w, y); ctx.closePath(); ctx.fill();
      if (h > 1) { // soft outer glow: a radial gradient stretched along the beam, no hard edges
        ctx.save(); ctx.translate(x, y - h * 0.42); ctx.scale(1, (h * 0.6) / (w * 3.4));
        const g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 3.4);
        g2.addColorStop(0, hexA(col, 0.32 * a)); g2.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, w * 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      groundPath(ctx, B, x, y, (18 + 26 * easeOutCubic(up)) * k * S);
      const fg = ctx.createRadialGradient(x, y, 0, x, y, 50 * k * S);
      fg.addColorStop(0, `rgba(255,255,255,${0.55 * a})`); fg.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = fg; ctx.fill();
    }
    const u = (dt - 0.05) / 0.9; // one ground wave
    if (u > 0 && u < 1) {
      groundPath(ctx, B, x, y, (16 + 85 * easeOutCubic(u)) * k * S);
      ctx.lineWidth = 2.4 * k * (1 - u * 0.6); ctx.strokeStyle = hexA(col, 0.9 * Math.pow(1 - u, 1.5)); ctx.stroke();
    }
  }

  if (kind === 'burst') { // radial rays + falling confetti
    const u = dt / 0.7;
    if (u > 0 && u < 1) {
      const e = easeOutCubic(u);
      ctx.lineCap = 'round';
      for (let j = 0; j < 14; j++) {
        const ang = (j / 14) * Math.PI * 2 + o.seed * 0.4;
        const r0 = (16 + 70 * e) * k * S, r1 = (16 + 70 * e + 26 * (1 - u)) * k * S * (j % 2 ? 0.8 : 1);
        ctx.strokeStyle = j % 2 ? hexA(col, 1 - u) : `rgba(255,255,255,${1 - u})`;
        ctx.lineWidth = (j % 2 ? 2.4 : 3.4) * k * (1 - u * 0.5);
        ctx.beginPath(); ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0); ctx.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1); ctx.stroke();
      }
    }
    const v = dt / 1.3;
    if (v > 0 && v < 1) {
      for (let j = 0; j < 18; j++) {
        const ang = ((j * 137.5) % 360) * Math.PI / 180, sp = (55 + ((j * 29) % 40)) * k * S;
        const px = x + Math.cos(ang) * sp * easeOutCubic(v), py = y + Math.sin(ang) * sp * easeOutCubic(v) * 0.8 + 60 * k * S * v * v;
        A(1 - smooth((v - 0.55) / 0.45));
        ctx.save(); ctx.translate(px, py); ctx.rotate(v * 9 + j);
        ctx.fillStyle = CONFETTI[j % CONFETTI.length]; ctx.fillRect(-3 * k, -1.6 * k, 6 * k, 3.2 * k);
        ctx.restore();
      }
      A(1);
    }
  }

  // the marker ring: elastic pop on touchdown, a gentle breath while the camera stays
  const fadeR = o.ringFade ?? 1;
  if (fadeR > 0.003) {
    const pop = elastic(clamp01((dt + 0.08) / 0.7));
    const breathe = 1 + 0.06 * Math.sin(Math.max(0, dt - 0.7) * 5.2) * smooth((dt - 0.7) / 0.4);
    const r = 21 * k * pop * breathe * (1 - 0.35 * (o.ringShrink ?? 0));
    A(fadeR);
    ctx.fillStyle = ink === '#fff' ? 'rgba(255,255,255,0.2)' : 'rgba(18,23,34,0.14)';
    ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 3.6 * k; ctx.strokeStyle = ink;
    ctx.shadowColor = halo(0.3); ctx.shadowBlur = 5 * k;
    ctx.stroke(); ctx.shadowBlur = 0;
    A(1);
  }
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const flagCache = new Map();
export function loadFlag(cc) {
  cc = (cc || '').toLowerCase();
  if (!cc || cc.length !== 2) return Promise.resolve(null);
  if (flagCache.has(cc)) return flagCache.get(cc).promise;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  const entry = { img, ok: false };
  entry.promise = new Promise((res) => {
    img.onload = () => { entry.ok = true; res(img); };
    img.onerror = () => res(null);
  });
  img.src = `https://flagcdn.com/w160/${cc}.png`;
  flagCache.set(cc, entry);
  return entry.promise;
}
function flagImg(cc) {
  const e = flagCache.get((cc || '').toLowerCase());
  return e && e.ok ? e.img : null;
}
function ccToEmoji(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// airliner, top view, nose pointing to -y, ~ 100 units wingspan
const PLANE = (() => {
  const body = new Path2D('M0,-50 C4,-50 6,-44 6,-36 L6,-12 L48,10 L48,17 L6,6 L6,30 L18,40 L18,46 L0,41 L-18,46 L-18,40 L-6,30 L-6,6 L-48,17 L-48,10 L-6,-12 L-6,-36 C-6,-44 -4,-50 0,-50 Z');
  const engines = new Path2D('M20,-1 h6 a2,2 0 0 1 2,2 v9 a2,2 0 0 1 -2,2 h-6 a2,2 0 0 1 -2,-2 v-9 a2,2 0 0 1 2,-2 Z M-26,-1 h6 a2,2 0 0 1 2,2 v9 a2,2 0 0 1 -2,2 h-6 a2,2 0 0 1 -2,-2 v-9 a2,2 0 0 1 2,-2 Z');
  const windshield = new Path2D('M-3.2,-41 Q0,-43.5 3.2,-41 L2.6,-38.5 Q0,-39.6 -2.6,-38.5 Z');
  return { body, engines, windshield };
})();

// Vehicle sprites for ground legs: colour emoji rendered once to a canvas (crisp at any size).
// Emoji vehicles face left; they're mirrored when travelling right, like the reference's sprites.
const vehicleCache = new Map();
function vehicleSprite(mode) {
  if (vehicleCache.has(mode)) return vehicleCache.get(mode);
  const c = document.createElement('canvas');
  c.width = c.height = 200;
  const g = c.getContext('2d');
  g.font = '150px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(MODES[mode]?.emoji || '🚗', 100, 108);
  vehicleCache.set(mode, c);
  return c;
}

export class Overlay {
  constructor() {
    this.labelAlpha = new Map();
    const rnd = mulberry32(20260101);
    this.stars = [];
    for (let i = 0; i < 520; i++) {
      const z = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      const big = rnd() < 0.08;
      this.stars.push({
        v: [r * Math.cos(th), r * Math.sin(th), z],
        size: big ? 2.6 + rnd() * 4.5 : 0.8 + Math.pow(rnd(), 4) * 2.6,
        a: big ? 0.25 + rnd() * 0.35 : 0.45 + rnd() * 0.55,
        soft: big,
        tw: rnd() * Math.PI * 2,
      });
    }
    this.sprite = document.createElement('canvas');
    this.sprite.width = this.sprite.height = 64;
    const g = this.sprite.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(235,240,255,0.55)');
    grd.addColorStop(1, 'rgba(220,230,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  }

  reset() { this.labelAlpha.clear(); }

  draw(ctx, t, dt, tl, scene, opts) {
    const W = tl.W, H = tl.H, k = Math.min(W, H) / 1080;
    this.k = k; this.W = W; this.H = H;
    const J = tl.style === 'journey';
    // label ink: white on dark maps, near-black with a light halo on light maps
    const dark = opts.ink === 'dark';
    this.ink = dark ? '#121722' : '#fff';
    this.halo = (a) => (dark ? `rgba(255,255,255,${Math.min(0.95, a * 2)})` : `rgba(0,0,0,${a})`);
    this.inkSoft = dark ? 'rgba(18,23,34,0.22)' : 'rgba(255,255,255,0.32)';
    this.lab = { ...LABEL_DEFAULTS, ...(opts.labels || {}) };
    this.labStyle = this.lab.style === 'auto' ? (J ? 'pill' : 'shadow') : this.lab.style;
    this.accent = opts.accent || '#1557FF';
    if (!J) { if (opts.overlayStars !== false) this.drawStars(ctx, t, scene, k); this.drawGlow(ctx, scene, k); }
    this.drawVignette(ctx, W, H, J ? 0.22 : 0.38);
    this.scene = scene;
    this.pulse = opts.pulse || 'shockwave';
    const P = this.computePlaces(t, tl, scene);
    if (J) this.drawDotsJourney(ctx, t, tl, P, k); else this.drawDots(ctx, t, tl, P, k);
    this.drawRings(ctx, t, tl, P, k);
    const leg = activeLeg(tl, t);
    if (!scene.vehiclesReady) { // 3D models off or unavailable: flat sprites
      if (leg && leg.path) this.drawVehicle(ctx, t, tl, scene, k, leg);
      else this.drawPlane(ctx, t, tl, scene, k);
    }
    if (J) this.drawLabelsJourney(ctx, t, dt, tl, scene, P, k);
    else this.drawLabels(ctx, t, dt, tl, scene, P, k);
    if (opts.showDistance) this.drawCounter(ctx, t, tl, k);
    if (opts.showCountry) this.drawCountryCaption(ctx, t, tl, k);
    this.drawFades(ctx, t, tl);
    if (opts.showTitle && tl.title) this.drawTitle(ctx, t, tl, k);
    if (tl.outro === 'fade') this.drawEndCard(ctx, t, tl, k, opts);
    else if (opts.showStats) (J ? this.drawTotal(ctx, t, tl, k) : this.drawStats(ctx, t, tl, k));
    this.drawBranding(ctx, t, tl, k, opts);
    if (tl.stingStart != null && t >= tl.stingStart) drawSting(ctx, t - tl.stingStart, this.W, this.H);
  }

  // ---------- background ----------
  drawStars(ctx, t, scene, k) {
    const { pos, dir, up, right } = scene.cameraVectors();
    const W = this.W, H = this.H;
    const f = H / 2 / Math.tan(scene.fovy / 2);
    const R = 6378137, R2 = R * R;
    const C = [pos.x, pos.y, pos.z], C2 = C[0] * C[0] + C[1] * C[1] + C[2] * C[2];
    const D = [dir.x, dir.y, dir.z], U = [up.x, up.y, up.z], Rt = [right.x, right.y, right.z];
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (const s of this.stars) {
      const v = s.v;
      const z = v[0] * D[0] + v[1] * D[1] + v[2] * D[2];
      if (z <= 0.05) continue;
      const x = v[0] * Rt[0] + v[1] * Rt[1] + v[2] * Rt[2];
      const y = v[0] * U[0] + v[1] * U[1] + v[2] * U[2];
      const sx = W / 2 + (f * x) / z, sy = H / 2 - (f * y) / z;
      if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;
      // occlusion by the earth + dimming through the atmosphere
      const b = C[0] * v[0] + C[1] * v[1] + C[2] * v[2];
      let dim = 1;
      if (b < 0) {
        const closest2 = C2 - b * b;
        if (closest2 < R2) continue;
        const alt = Math.sqrt(closest2) - R;
        dim = smooth((alt - 60e3) / 700e3);
        if (dim <= 0.01) continue;
      }
      const a = s.a * dim * (0.85 + 0.15 * Math.sin(t * 2.3 + s.tw));
      const sz = s.size * k * 2;
      ctx.globalAlpha = a;
      if (s.soft) ctx.drawImage(this.sprite, sx - sz * 2, sy - sz * 2, sz * 4, sz * 4);
      else ctx.drawImage(this.sprite, sx - sz * 1.6, sy - sz * 1.6, sz * 3.2, sz * 3.2);
    }
    ctx.restore();
  }

  drawGlow(ctx, scene, k) {
    const { pos, dir, up, right } = scene.cameraVectors();
    const d = Math.hypot(pos.x, pos.y, pos.z);
    const strength = smooth((d / R_M - 1.9) / 1.2);
    if (strength <= 0.01) return;
    const W = this.W, H = this.H;
    const f = H / 2 / Math.tan(scene.fovy / 2);
    const v = [-pos.x / d, -pos.y / d, -pos.z / d];
    const z = v[0] * dir.x + v[1] * dir.y + v[2] * dir.z;
    if (z <= 0) return;
    const x = v[0] * right.x + v[1] * right.y + v[2] * right.z;
    const y = v[0] * up.x + v[1] * up.y + v[2] * up.z;
    const cx = W / 2 + (f * x) / z, cy = H / 2 - (f * y) / z;
    const alpha = Math.asin(Math.min(1, 6378137 / d));
    const r = f * Math.tan(alpha);
    ctx.save();
    // limb darkening inside the disc (reference globe is darker towards the edge)
    const ld = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, r * 1.0);
    ld.addColorStop(0, 'rgba(2,6,16,0)');
    ld.addColorStop(0.7, `rgba(2,6,16,${0.18 * strength})`);
    ld.addColorStop(0.96, `rgba(2,6,16,${0.5 * strength})`);
    ld.addColorStop(1, 'rgba(2,6,16,0)');
    ctx.fillStyle = ld;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    // soft halo outside the disc
    const g = ctx.createRadialGradient(cx, cy, r * 0.985, cx, cy, r * 1.5);
    g.addColorStop(0, 'rgba(210,228,255,0)');
    g.addColorStop(0.05, `rgba(215,230,255,${0.13 * strength})`);
    g.addColorStop(0.16, `rgba(180,205,255,${0.1 * strength})`);
    g.addColorStop(0.4, `rgba(120,150,220,${0.05 * strength})`);
    g.addColorStop(1, 'rgba(100,130,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  drawVignette(ctx, W, H, strength = 0.38) {
    const g = ctx.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.hypot(W, H) * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,8,${strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------- places ----------
  computePlaces(t, tl, scene) {
    return tl.places.map((p) => {
      const pr = scene.project(p.lon, p.lat, 0);
      const vis = pr && pr.visible ? smooth((pr.facing - 0.02) / 0.12) : 0;
      return { p, pr, vis };
    });
  }

  drawDots(ctx, t, tl, P, k) {
    for (const { p, pr, vis } of P) {
      if (!pr || vis <= 0) continue;
      const appear = easeOutBack((t - p.firstSeen) / 0.3);
      if (appear <= 0) continue;
      const a = clamp01((t - p.firstSeen) / 0.15) * vis;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = this.inkSoft;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 10.5 * k * appear, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = this.ink;
      ctx.shadowColor = this.halo(0.35); ctx.shadowBlur = 4 * k;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 5.6 * k * appear, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  // screen-space basis of the ground plane at a place: lets rings lie flat on the map and tilt with the camera
  groundBasis(scene, p, pr) {
    const d = 0.02, dl = d / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180));
    const e = scene.project(p.lon + dl, p.lat, 0), n = scene.project(p.lon, p.lat + d, 0);
    if (!e || !n) return null;
    const ex = { x: e.x - pr.x, y: e.y - pr.y }, ny = { x: n.x - pr.x, y: n.y - pr.y };
    const m = Math.max(Math.hypot(ex.x, ex.y), Math.hypot(ny.x, ny.y));
    if (!(m > 1e-6)) return null;
    // keep it from collapsing to a line at grazing angles
    const sx = 1 / m;
    const B = [ex.x * sx, ex.y * sx, ny.x * sx, ny.y * sx];
    const det = Math.abs(B[0] * B[3] - B[1] * B[2]);
    if (det < 0.28) { const f = Math.sqrt(0.28 / Math.max(det, 1e-3)); B[2] *= f; B[3] *= f; }
    return B;
  }

  drawRings(ctx, t, tl, P, k) {
    const legs = tl.legs, J = tl.style === 'journey';
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const land = leg.t1; // touchdown
      const end = i + 1 < legs.length ? legs[i + 1].t0 + 0.12 : tl.outroStart + 0.5;
      if (t < land - 0.08 || t > Math.max(end + 0.3, land + 1.6)) continue;
      const { p, pr, vis } = P[leg.b];
      if (!pr || vis <= 0) continue;
      ctx.save();
      ctx.globalAlpha = vis;
      drawLanding(ctx, this.pulse || 'shockwave', {
        x: pr.x, y: pr.y, B: this.scene ? this.groundBasis(this.scene, p, pr) : null,
        dt: t - land, k, S: J ? 0.8 : 1, col: leg.color || '#ffffff', seed: i,
        ink: this.ink, halo: this.halo, vis,
        ringFade: 1 - smooth((t - end) / 0.25), ringShrink: smooth((t - end) / 0.25),
      });
      ctx.restore();
    }
  }

  drawPlane(ctx, t, tl, scene, k) {
    const leg = activeLeg(tl, t);
    if (!leg) return;
    const { x, L } = legState(leg, t);
    const p = arcPoint(leg, L);
    const pr = scene.project(p.lon, p.lat, p.h + 30);
    if (!pr || !pr.visible) return;
    const dL = 0.004;
    const q = arcPoint(leg, L < 1 - dL ? L + dL : L - dL);
    const qr = scene.project(q.lon, q.lat, q.h + 30);
    if (!qr) return;
    let ang = Math.atan2(qr.y - pr.y, qr.x - pr.x);
    if (L >= 1 - dL) ang += Math.PI;
    const scale = (0.24 + 0.76 * smooth(x / 0.24) * smooth((1 - x) / 0.26)) * 1.3 * k;
    const alpha = smooth(x / 0.04) * smooth((1 - x) / 0.035);
    // shadow on the ground directly below the plane
    const g = scene.project(p.lon, p.lat, 0);
    ctx.save();
    if (g && g.visible && leg.H > 2000) {
      ctx.globalAlpha = 0.22 * alpha * smooth(p.h / (leg.H * 0.3 + 1));
      ctx.translate(g.x, g.y);
      ctx.rotate(ang + Math.PI / 2);
      ctx.scale(scale * 0.9, scale * 0.9);
      ctx.filter = `blur(${2.5 * k}px)`;
      ctx.fillStyle = '#000';
      ctx.fill(PLANE.body);
      ctx.filter = 'none';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(pr.x, pr.y);
    ctx.rotate(ang + Math.PI / 2);
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10 * k;
    ctx.shadowOffsetY = 3 * k;
    ctx.fillStyle = '#ffffff';
    ctx.fill(PLANE.body);
    ctx.shadowColor = 'transparent';
    const sh = ctx.createLinearGradient(-48, 0, 48, 0);
    sh.addColorStop(0, 'rgba(160,170,185,0.55)');
    sh.addColorStop(0.45, 'rgba(255,255,255,0)');
    sh.addColorStop(0.55, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(160,170,185,0.45)');
    ctx.fillStyle = sh;
    ctx.fill(PLANE.body);
    ctx.fillStyle = '#c9ced8';
    ctx.fill(PLANE.engines);
    ctx.fillStyle = 'rgba(40,50,70,0.75)';
    ctx.fill(PLANE.windshield);
    ctx.restore();
  }

  // ---------- journey style ----------
  drawDotsJourney(ctx, t, tl, P, k) {
    for (const { p, pr, vis } of P) {
      if (!pr || vis <= 0 || t < p.firstSeen) continue;
      const a = clamp01((t - p.firstSeen) / 0.2) * vis;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#3D8BF7';
      ctx.lineWidth = 2.4 * k;
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 3 * k;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 5.2 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  drawVehicle(ctx, t, tl, scene, k, leg) {
    const { x, L } = legState(leg, t);
    const p = arcPoint(leg, L);
    const pr = scene.project(p.lon, p.lat, 8);
    if (!pr || !pr.visible) return;
    // direction from a short look-ahead window (smooths road zig-zags)
    const q0 = arcPoint(leg, Math.max(0, L - 0.03)), q1 = arcPoint(leg, Math.min(1, L + 0.03));
    const a0 = scene.project(q0.lon, q0.lat, 8), a1 = scene.project(q1.lon, q1.lat, 8);
    let dx = 1, dy = 0;
    if (a0 && a1) { dx = a1.x - a0.x; dy = a1.y - a0.y; }
    const faceRight = dx > 0;
    const alpha = smooth(x / 0.05) * smooth((1 - x) / 0.05);
    const pop = 0.6 + 0.4 * smooth(x / 0.12) * smooth((1 - x) / 0.12);
    const size = (leg.mode === 'walk' ? 84 : 100) * k * pop;
    // slight tilt toward the travel direction, like the reference's angled sprites
    let tilt = Math.atan2(dy, Math.abs(dx) + 1e-6) * 0.35;
    tilt = clamp(tilt, -0.45, 0.45);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(pr.x, pr.y - size * 0.32);
    if (faceRight) ctx.scale(-1, 1);
    ctx.rotate(faceRight ? -tilt : tilt);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 4 * k;
    ctx.drawImage(vehicleSprite(leg.mode), -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  drawLabelsJourney(ctx, t, dt, tl, scene, P, k) {
    // every visited place stays labelled; the current origin/destination are large
    const legs = tl.legs;
    const big = new Map();
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i], next = legs[i + 1];
      if (t >= leg.t0 && t <= leg.t1) {
        const { x } = legState(leg, t);
        big.set(leg.a, Math.max(big.get(leg.a) || 0, 1 - smooth((x - 0.55) / 0.4)));
        big.set(leg.b, Math.max(big.get(leg.b) || 0, smooth((x - 0.3) / 0.4)));
      }
      const dwellEnd = next ? next.t0 : tl.outroStart;
      if (t > leg.t1 && t <= dwellEnd) big.set(leg.b, 1);
    }
    if (tl.places.length && (!legs.length || t < legs[0].t0)) big.set(tl.stopPlace[0], 1);
    const outro = smooth((t - tl.outroStart) / 0.8);
    const items = [];
    for (const { p, pr, vis } of P) {
      if (!pr || vis <= 0) continue;
      const seen = smooth((t - p.firstSeen) / 0.25);
      if (seen <= 0) continue;
      const b = (big.get(p.idx) || 0) * (1 - outro);
      const size = lerp(24, 44, b) * k * (this.lab.size || 1);
      items.push({ idx: p.idx, p, pr, a: seen * vis, b, size });
    }
    items.sort((A, B) => B.b - A.b || B.p.firstSeen - A.p.firstSeen);
    const placed = [];
    ctx.save();
    for (const it of items) {
      const lm = this.labelMetrics(ctx, it.p.name, it.size);
      const w = lm.w, h = lm.h;
      const x0 = it.pr.x - w / 2, y0 = this.labelBottom(it.pr.y, it.size, k) - h;
      const m = 6 * k, rect = [x0 - m, y0 - m, w + 2 * m, h + 2 * m];
      let hit = false;
      for (const r of placed) if (x0 < r[0] + r[2] && x0 + w > r[0] && y0 < r[1] + r[3] && y0 + h > r[1]) { hit = true; break; }
      const target = hit ? 0 : 1;
      const cur = this.labelAlpha.has(it.idx) ? this.labelAlpha.get(it.idx) : target;
      const nv = cur + (target - cur) * (dt > 0 ? Math.min(1, dt / 0.15) : 1);
      this.labelAlpha.set(it.idx, nv);
      const a = it.a * nv;
      if (a > 0.3) placed.push(rect);
      if (a <= 0.003) continue;
      ctx.globalAlpha = a;
      this.drawCityLabel(ctx, it.p, x0, y0, it.size, k, lm, it.pr.y);
    }
    ctx.restore();
  }

  drawTotal(ctx, t, tl, k) {
    const s0 = tl.statsStart - 0.9;
    if (t < s0) return;
    const p = clamp01((t - s0) / 1.3), a = smooth((t - s0) / 0.45), e = easeOutCubic(p);
    const W = this.W, H = this.H;
    const val = String(Math.round(tl.stats.km * e)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.fillStyle = this.ink;
    ctx.shadowColor = this.halo(0.45); ctx.shadowBlur = 10 * k;
    const blur = (1 - a) * 6 * k;
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    ctx.font = `600 ${64 * k}px ${FONT}`;
    const yT = tl.outro === 'tilt' ? H * 0.14 : H * 0.865;
    ctx.fillText(val, W / 2, yT);
    ctx.font = `600 ${15 * k}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${1.5 * k}px`;
    ctx.globalAlpha = a * 0.8;
    ctx.fillText('KM', W / 2, yT + 26 * k);
    ctx.restore();
  }

  labelSize(tl, scene, k) {
    const r = scene.cam ? scene.cam.range : 1e6;
    const s = clamp(1 - (Math.log10(r) - 5.75) / (7.3 - 5.75), 0, 1);
    return lerp(22, 43, s) * k;
  }

  labelTargets(t, tl) {
    const out = new Map();
    const set = (i, a) => out.set(i, Math.max(out.get(i) || 0, a));
    const legs = tl.legs;
    if (tl.places.length && (!legs.length || t < legs[0].t0)) {
      const p0 = tl.places[tl.stopPlace[0]];
      set(p0.idx, smooth((t - p0.firstSeen) / 0.3));
    }
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i], next = legs[i + 1];
      if (t >= leg.t0 && t <= leg.t1) {
        const { x } = legState(leg, t);
        set(leg.a, 1 - smooth((x - 0.72) / 0.26));
        set(leg.b, smooth((x - 0.55) / 0.3));
      }
      const dwellEnd = next ? next.t0 : tl.outroStart + 10;
      if (t > leg.t1 && t <= dwellEnd) set(leg.b, 1);
    }
    const ov = smooth((t - tl.outroStart - 0.7) / 0.45);
    if (ov > 0) for (const p of tl.places) if (p.firstSeen <= t) set(p.idx, ov);
    return out;
  }

  drawLabels(ctx, t, dt, tl, scene, P, k) {
    const size = this.labelSize(tl, scene, k) * (this.lab.size || 1);
    const targets = this.labelTargets(t, tl);
    ctx.save();
    // priority: most recently relevant first
    const items = [];
    for (const [idx, a] of targets) {
      if (a <= 0.003) continue;
      const { p, pr, vis } = P[idx];
      if (!pr || vis <= 0) continue;
      const lm = this.labelMetrics(ctx, p.name, size);
      const x0 = pr.x - lm.w / 2, y0 = this.labelBottom(pr.y, size, k) - lm.h;
      items.push({ idx, p, a: a * vis, x0, y0, lm, py: pr.y, total: lm.w, rect: [x0 - 4 * k, y0 - 2 * k, lm.w + 8 * k, lm.h + 4 * k], recency: p.firstSeen });
    }
    items.sort((A, B) => B.a - A.a || B.recency - A.recency);
    const placed = [];
    for (const it of items) {
      const [x, y, w, h] = it.rect;
      let hit = false;
      for (const r of placed) if (x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]) { hit = true; break; }
      const target = hit ? 0 : 1;
      const cur = this.labelAlpha.has(it.idx) ? this.labelAlpha.get(it.idx) : target;
      const rate = dt > 0 ? Math.min(1, dt / 0.18) : 1;
      const nv = cur + (target - cur) * rate;
      this.labelAlpha.set(it.idx, nv);
      it.a *= nv;
      if (it.a > 0.25) placed.push(it.rect);
    }
    for (const it of items) {
      if (it.a <= 0.003) continue;
      const pop = 0.92 + 0.08 * smooth(it.a);
      ctx.save();
      ctx.globalAlpha = it.a;
      const cx = it.x0 + it.total / 2, cy = it.y0 + it.lm.h / 2;
      ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.translate(-cx, -cy);
      this.drawCityLabel(ctx, tl.places[it.idx], it.x0, it.y0, size, k, it.lm, it.py);
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------- city labels (style, font, size, flag, caps from the Look panel) ----------
  labelFont(size) {
    const f = LABEL_FONTS[this.lab.font] || LABEL_FONTS.inter;
    return { css: `${f.weight} ${size * f.scale}px ${f.family}`, spacing: (f.spacing || 0) + (this.lab.caps ? 0.06 : 0) };
  }

  labelMetrics(ctx, name, size) {
    const st = this.labStyle;
    const boxed = st !== 'shadow' && st !== 'outline';
    const text = this.lab.caps ? name.toLocaleUpperCase() : name;
    const f = this.labelFont(size);
    ctx.font = f.css;
    ctx.letterSpacing = `${f.spacing * size}px`;
    const tw = ctx.measureText(text).width - f.spacing * size; // no trailing letter space
    ctx.letterSpacing = '0px';
    const flag = this.lab.flag !== false;
    const fh = size * 0.7, fw = flag ? fh * 1.42 : 0, gap = flag ? size * 0.32 : 0;
    const padX = boxed ? size * (flag ? 0.32 : 0.46) : 0, padY = boxed ? size * 0.26 : size * 0.1;
    return { text, tw, fh, fw, gap, padX, padY, boxed, font: f, w: padX * 2 + fw + gap + tw, h: size + padY * 2 };
  }

  // bottom edge of a label anchored above a place's dot
  labelBottom(py, size, k) {
    const st = this.labStyle;
    if (st === 'tag') return py - 15 * k;
    if (st === 'shadow' || st === 'outline') return py - size * 0.42;
    return py - 8 * k;
  }

  drawCityLabel(ctx, p, x0, y0, size, k, m, py) {
    const st = this.labStyle, w = m.w, h = m.h, r = h * (st === 'tag' ? 0.3 : 0.24);
    let text = '#fff', shadow = 'rgba(0,0,0,0.35)', blur = 4 * k;
    ctx.save();
    const box = (fill, stroke) => {
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x0, y0, w, h, r) : ctx.rect(x0, y0, w, h);
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.shadowColor = 'transparent'; ctx.lineWidth = Math.max(1, 1.5 * k); ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    if (st === 'pill') box('rgba(24,26,31,0.55)');
    else if (st === 'light') {
      ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 2 * k;
      box('rgba(255,255,255,0.95)');
      text = '#141821'; shadow = 'transparent';
    } else if (st === 'glass') {
      box('rgba(255,255,255,0.16)', 'rgba(255,255,255,0.45)');
      shadow = 'rgba(0,0,0,0.4)';
    } else if (st === 'accent') {
      ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 8 * k; ctx.shadowOffsetY = 2 * k;
      box(this.accent);
      shadow = 'transparent';
    } else if (st === 'tag') {
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 8 * k; ctx.shadowOffsetY = 2 * k;
      const cx = x0 + w / 2, tip = Math.min(py - 4 * k, y0 + h + 10 * k);
      ctx.beginPath();
      ctx.moveTo(cx - 7 * k, y0 + h - 1); ctx.lineTo(cx, tip); ctx.lineTo(cx + 7 * k, y0 + h - 1); ctx.closePath();
      ctx.fillStyle = 'rgba(18,20,26,0.88)'; ctx.fill();
      box('rgba(18,20,26,0.88)');
      shadow = 'transparent';
    }
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (m.fw) this.drawFlag(ctx, p.cc, x0 + m.padX, y0 + (h - m.fh) / 2, m.fw, m.fh, k);
    const tx = x0 + m.padX + m.fw + m.gap, ty = y0 + h / 2 + size * 0.04;
    ctx.font = m.font.css;
    ctx.letterSpacing = `${m.font.spacing * size}px`;
    ctx.textBaseline = 'middle';
    if (st === 'shadow') {
      ctx.fillStyle = this.ink; ctx.shadowColor = this.halo(0.45); ctx.shadowBlur = 7 * k; ctx.shadowOffsetY = 1 * k;
      ctx.fillText(m.text, tx, ty);
    } else if (st === 'outline') {
      const dark = this.ink !== '#fff';
      ctx.lineJoin = 'round'; ctx.miterLimit = 2;
      ctx.lineWidth = Math.max(2, size * 0.17);
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.95)' : 'rgba(12,14,20,0.9)';
      ctx.strokeText(m.text, tx, ty);
      ctx.fillStyle = dark ? '#121722' : '#fff';
      ctx.fillText(m.text, tx, ty);
    } else {
      ctx.fillStyle = text; ctx.shadowColor = shadow; ctx.shadowBlur = blur;
      ctx.fillText(m.text, tx, ty);
    }
    ctx.restore();
  }

  // small sample of a label style for the Look panel
  previewLabel(canvas, labels, name = 'Lisbon', cc = 'PT', ink) {
    const g = canvas.getContext('2d');
    const k = canvas.height / 120;
    this.lab = { ...LABEL_DEFAULTS, ...labels, size: 1 };
    this.labStyle = this.lab.style === 'auto' ? 'shadow' : this.lab.style;
    this.ink = ink === 'dark' ? '#121722' : '#fff';
    this.halo = (a) => (ink === 'dark' ? `rgba(255,255,255,${Math.min(0.95, a * 2)})` : `rgba(0,0,0,${a})`);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const size = 30 * k, py = canvas.height * 0.72;
    let m = this.labelMetrics(g, name, size);
    const s = Math.min(1, (canvas.width * 0.9) / m.w);
    g.save();
    g.translate(canvas.width / 2, py); g.scale(s, s); g.translate(-canvas.width / 2, -py);
    const x0 = canvas.width / 2 - m.w / 2, y0 = this.labelBottom(py, size, k) - m.h;
    this.drawCityLabel(g, { cc, name }, x0, y0, size, k, m, py);
    g.restore();
    g.fillStyle = this.ink; g.beginPath(); g.arc(canvas.width / 2, py, 5 * k, 0, Math.PI * 2); g.fill();
  }

  drawFlag(ctx, cc, x, y, w, h, k) {
    const img = flagImg(cc);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 4 * k;
    const r = Math.min(h * 0.14, 5 * k);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
    if (img) {
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();
      ctx.drawImage(img, x, y, w, h);
    } else {
      ctx.shadowColor = 'transparent';
      ctx.font = `${h * 1.2}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(ccToEmoji(cc), x, y + h / 2);
    }
    ctx.restore();
  }

  // ---------- captions ----------
  drawCounter(ctx, t, tl, k) {
    const legs = tl.legs;
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const s = leg.t1 - 0.24;
      const e = i + 1 < legs.length ? legs[i + 1].t0 + 0.28 : tl.outroStart + 0.3;
      if (t < s || t > e + 0.25) continue;
      const a = smooth((t - s) / 0.2) * (1 - smooth((t - e) / 0.2));
      if (a <= 0.003) continue;
      const W = this.W, H = this.H;
      const num = `+${tl.style === 'journey' ? leg.kmLabel : leg.kmRounded}`;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `600 ${40 * k}px ${FONT}`;
      const nw = ctx.measureText(num).width;
      ctx.font = `500 ${17 * k}px ${FONT}`;
      const kw = ctx.measureText('km').width;
      const gap = 7 * k, total = nw + gap + kw;
      const x0 = W / 2 - total / 2, y = H * 0.646 + 14 * k;
      const blur = (1 - a) * 6 * k;
      if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
      ctx.shadowColor = this.halo(0.45); ctx.shadowBlur = 8 * k;
      ctx.fillStyle = this.ink;
      ctx.font = `600 ${40 * k}px ${FONT}`;
      ctx.fillText(num, x0, y);
      ctx.globalAlpha = a * 0.85;
      ctx.font = `500 ${17 * k}px ${FONT}`;
      ctx.fillText('km', x0 + nw + gap, y);
      ctx.restore();
    }
  }

  drawGlyphLine(ctx, seg, cx, y, size, k, glyphAlpha) {
    const text = seg.name;
    ctx.font = `600 ${size}px ${FONT}`;
    const fh = size * 0.66, fw = fh * 1.42, gap = size * 0.28;
    const tw = ctx.measureText(text).width;
    const total = fw + gap + tw;
    const x0 = cx - total / 2;
    const chars = [...text];
    const n = chars.length + 1;
    // flag = glyph 0
    let a0 = glyphAlpha(0, n);
    if (a0 > 0.003) {
      ctx.save(); ctx.globalAlpha = a0;
      this.drawFlag(ctx, seg.cc, x0 + (1 - a0) * 8 * k, y - size * 0.36 - fh / 2, fw, fh, k);
      ctx.restore();
    }
    let acc = '';
    for (let j = 0; j < chars.length; j++) {
      const a = glyphAlpha(j + 1, n);
      const px = x0 + fw + gap + ctx.measureText(acc).width;
      acc += chars[j];
      if (a <= 0.003) continue;
      ctx.save();
      ctx.globalAlpha = a;
      if (a < 0.98) ctx.filter = `blur(${(1 - a) * 5 * k}px)`;
      ctx.shadowColor = this.halo(0.45); ctx.shadowBlur = 8 * k;
      ctx.fillStyle = this.ink;
      ctx.fillText(chars[j], px + (1 - a) * 10 * k, y);
      ctx.restore();
    }
  }

  drawCountryCaption(ctx, t, tl, k) {
    const segs = tl.segs;
    const size = 60 * k, cx = this.W / 2, y = this.H * 0.913 + size * 0.36;
    const stagger = 0.032, gd = 0.13;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const tIn = s.tIn + (i === 0 ? 0.08 : 0.16);
      const tOut = i + 1 < segs.length ? segs[i + 1].tIn : tl.outroStart + 0.5;
      if (t < tIn || t > tOut + 1.2) continue;
      this.drawGlyphLine(ctx, s, cx, y, size, k, (j) => {
        const ain = smooth((t - tIn - j * stagger) / gd);
        const aout = 1 - smooth((t - tOut - j * stagger) / gd);
        return ain * aout;
      });
    }
  }

  // ---------- intro / outro ----------
  drawFades(ctx, t, tl) {
    let a = 0;
    if (tl.intro === 'fade') a = 1 - smooth((t - 0.15) / 1.3);
    if (tl.outro === 'fade') a = Math.max(a, smooth((t - tl.outroStart - 0.2) / 1.4));
    if (a <= 0.002) return;
    ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.W, this.H); ctx.restore();
  }

  drawTitle(ctx, t, tl, k) {
    const tin = tl.titleIn ?? 0.95, tout = tl.titleOut ?? 2.15;
    if (tin < 0 || t < tin || t > tout + 0.8) return;
    const style = tl.intro || 'classic';
    if (style === 'spin') return this.titleTypeOn(ctx, t, tl, k, tin, tout);
    if (style === 'dive') return this.titleZoom(ctx, t, tl, k, tin, tout);
    if (style === 'drone') return this.titleLowerThird(ctx, t, tl, k, tin, tout);
    if (style === 'fade') return this.titleElegant(ctx, t, tl, k, tin, tout);
    const W = this.W, H = this.H;
    const size = 50 * k;
    const p = easeOutCubic((t - tin) / 0.52);
    const q = easeInCubic((t - tout) / 0.42);
    const x = W / 2 + (1 - p) * W * 0.78 - q * W * 0.85;
    const y = H * 0.477;
    const blur = (1 - p) * 16 * k + q * 18 * k;
    const alpha = smooth(p * 1.8) * (1 - smooth((q - 0.3) / 0.7));
    const sx = (0.55 + 0.45 * p) * (1 + q * 0.55);
    const skew = -(1 - p) * 0.22 + q * 0.12;
    if (alpha <= 0.003) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.transform(sx, skew, 0, 1 + q * 0.35, 0, 0);
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 14 * k;
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fillText(tl.title, 0, 0);
    ctx.restore();
  }

  // letters rise in one after another, then the whole line drifts up and fades
  titleTypeOn(ctx, t, tl, k, tin, tout) {
    const W = this.W, H = this.H, size = 54 * k, text = tl.title;
    const out = smooth((t - tout) / 0.5);
    if (out >= 1) return;
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textBaseline = 'middle';
    const chars = [...text];
    const total = ctx.measureText(text).width;
    let x = W / 2 - total / 2, acc = '';
    const y = H * 0.46 - out * 30 * k;
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14 * k;
    for (let i = 0; i < chars.length; i++) {
      const a = easeOutCubic((t - tin - i * 0.045) / 0.35);
      const px = W / 2 - total / 2 + ctx.measureText(acc).width;
      acc += chars[i];
      if (a <= 0) continue;
      ctx.globalAlpha = a * (1 - out);
      ctx.fillStyle = '#fff';
      ctx.fillText(chars[i], px, y + (1 - a) * 22 * k);
    }
    // a short accent bar grows under the title
    const bar = easeOutCubic((t - tin - 0.3) / 0.6);
    ctx.globalAlpha = (1 - out) * bar; ctx.shadowBlur = 0;
    ctx.fillStyle = this.accent || '#1557FF';
    ctx.fillRect(W / 2 - 40 * k * bar, y + size * 0.72, 80 * k * bar, 5 * k);
    ctx.restore();
  }

  // giant, widely-spaced title that tightens as it lands, then flies past the camera
  titleZoom(ctx, t, tl, k, tin, tout) {
    const W = this.W, H = this.H;
    const p = easeOutCubic((t - tin) / 0.9), q = easeInCubic((t - tout) / 0.5);
    const a = smooth(p * 1.6) * (1 - q);
    if (a <= 0.003) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(W / 2, H * 0.47);
    const sc = (1.9 - 0.9 * p) * (1 + q * 2.2);
    ctx.scale(sc, sc);
    if (q > 0.02) ctx.filter = `blur(${q * 10 * k}px)`;
    ctx.font = `900 ${46 * k}px ${FONT}`;
    ctx.letterSpacing = `${(0.5 - 0.38 * p) * 46 * k}px`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 18 * k;
    ctx.fillStyle = '#fff';
    ctx.fillText(tl.title.toLocaleUpperCase(), 0, 0);
    ctx.restore();
  }

  // broadcast-style lower third: accent bar, title, and a line of trip facts
  titleLowerThird(ctx, t, tl, k, tin, tout) {
    const W = this.W, H = this.H;
    const p = easeOutCubic((t - tin) / 0.6), q = easeInCubic((t - tout) / 0.45);
    if (p <= 0 || q >= 1) return;
    const x0 = 64 * k, y = H * 0.8;
    ctx.save();
    ctx.globalAlpha = 1 - q;
    const facts = `${tl.stats.places} places · ${tl.stats.countries} ${tl.stats.countries === 1 ? 'country' : 'countries'} · ${Math.round(tl.stats.km).toLocaleString('en-US')} km`;
    ctx.fillStyle = this.accent || '#1557FF';
    const barH = 96 * k * p;
    ctx.fillRect(x0 - q * 40 * k, y - barH / 2, 7 * k, barH);
    ctx.beginPath(); ctx.rect(x0 + 14 * k, y - 70 * k, W, 140 * k); ctx.clip();
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 12 * k;
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
    ctx.font = `800 ${52 * k}px ${FONT}`;
    ctx.fillText(tl.title, x0 + 26 * k - (1 - p) * 260 * k - q * 60 * k, y + 6 * k);
    const p2 = easeOutCubic((t - tin - 0.25) / 0.6);
    ctx.globalAlpha = (1 - q) * p2 * 0.9;
    ctx.font = `600 ${22 * k}px ${FONT}`;
    ctx.fillText(facts, x0 + 28 * k - (1 - p2) * 200 * k - q * 60 * k, y + 42 * k);
    ctx.restore();
  }

  // serif title between two thin rules, fading gently
  titleElegant(ctx, t, tl, k, tin, tout) {
    const W = this.W, H = this.H;
    const a = smooth((t - tin) / 0.7) * (1 - smooth((t - tout) / 0.7));
    if (a <= 0.003) return;
    ctx.save();
    ctx.globalAlpha = a;
    const y = H * 0.465;
    ctx.font = `700 ${58 * k}px "Playfair Display", Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 16 * k;
    ctx.fillStyle = '#fff';
    ctx.fillText(tl.title, W / 2, y);
    const tw = ctx.measureText(tl.title).width;
    const grow = easeOutCubic((t - tin - 0.2) / 0.9);
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const L = 70 * k * grow, gap = 26 * k;
    ctx.fillRect(W / 2 - tw / 2 - gap - L, y, L, 1.6 * k);
    ctx.fillRect(W / 2 + tw / 2 + gap, y, L, 1.6 * k);
    ctx.font = `600 ${17 * k}px ${FONT}`;
    ctx.letterSpacing = `${5 * k}px`;
    ctx.globalAlpha = a * 0.8 * grow;
    const sub = `${tl.stats.countries} ${tl.stats.countries === 1 ? 'COUNTRY' : 'COUNTRIES'} · ${tl.stats.places} PLACES`;
    ctx.fillText(sub, W / 2 + 2.5 * k, y + 58 * k);
    ctx.restore();
  }

  // outro "fade": end card on black
  drawEndCard(ctx, t, tl, k, opts) {
    const s0 = tl.statsStart;
    if (t < s0 - 0.1) return;
    const W = this.W, H = this.H;
    const a = smooth((t - s0) / 0.8);
    const fmt = (n) => Math.round(n).toLocaleString('en-US');
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    ctx.globalAlpha = a;
    const title = tl.title || 'The journey';
    ctx.font = `800 ${62 * k}px ${FONT}`;
    ctx.fillText(title, W / 2, H * 0.42 + (1 - a) * 16 * k);
    const b = smooth((t - s0 - 0.35) / 0.8), e = easeOutCubic(clamp01((t - s0 - 0.35) / 1.4));
    ctx.fillStyle = this.accent || '#1557FF';
    ctx.globalAlpha = b;
    ctx.fillRect(W / 2 - 34 * k * b, H * 0.42 + 54 * k, 68 * k * b, 4 * k);
    ctx.fillStyle = '#fff';
    if (opts.showStats) {
      const items = [[tl.stats.places, 'PLACES'], [tl.stats.countries, 'COUNTRIES'], [tl.stats.km, 'KM']];
      items.forEach(([v, l], i) => {
        const x = W * (0.27 + i * 0.23), y = H * 0.42 + 140 * k + (1 - b) * 14 * k;
        ctx.globalAlpha = b;
        ctx.font = `700 ${48 * k}px ${FONT}`;
        ctx.fillText(fmt(v * e), x, y);
        ctx.globalAlpha = b * 0.7;
        ctx.font = `600 ${14 * k}px ${FONT}`;
        ctx.letterSpacing = `${2 * k}px`;
        ctx.fillText(l, x, y + 40 * k);
        ctx.letterSpacing = '0px';
      });
    }
    ctx.restore();
  }

  drawStats(ctx, t, tl, k) {
    const s0 = tl.statsStart;
    if (t < s0) return;
    const p = clamp01((t - s0) / 0.85);
    const a = smooth((t - s0) / 0.4);
    const e = easeOutCubic(p);
    const W = this.W, H = this.H;
    const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
    const cols = [
      { v: tl.stats.places, l: 'PLACES', x: 0.158 },
      { v: tl.stats.flights, l: 'FLIGHTS', x: 0.372 },
      { v: tl.stats.countries, l: 'COUNTRIES', x: 0.585 },
      { v: tl.stats.km, l: 'KM', x: 0.8 },
    ];
    ctx.save();
    ctx.globalAlpha = a;
    const blur = (1 - a) * 7 * k;
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 10 * k;
    const top = tl.outro === 'tilt' ? H * 0.135 - H * 0.868 : 0; // cinematic: the globe fills the bottom
    const yN = H * 0.868 + top + (1 - a) * 18 * k, yL = H * 0.884 + top + (1 - a) * 18 * k;
    for (const c of cols) {
      const val = Math.round(c.v * e);
      ctx.font = `700 ${68 * k}px ${FONT}`;
      if (c.l === 'KM') ctx.font = `700 ${54 * k}px ${FONT}`;
      ctx.fillText(fmt(val), W * c.x, yN);
      ctx.font = `600 ${16 * k}px ${FONT}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${1.6 * k}px`;
      ctx.globalAlpha = a * 0.85;
      ctx.fillText(c.l, W * c.x, yL + 14 * k);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.globalAlpha = a;
    }
    ctx.restore();
  }

  drawBranding(ctx, t, tl, k, opts) {
    const W = this.W, H = this.H;
    if (opts.watermark) {
      const outro = smooth((t - tl.statsStart) / 0.4);
      ctx.save();
      ctx.font = `800 ${30 * k}px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8 * k;
      ctx.textBaseline = 'middle';
      // bottom-right during the trip, centred at the bottom on the stats screen
      ctx.globalAlpha = 1 - outro;
      ctx.textAlign = 'right';
      ctx.fillText(opts.watermark, W - 38 * k, H * 0.94);
      ctx.globalAlpha = outro;
      ctx.textAlign = 'center';
      ctx.fillText(opts.watermark, W / 2, H * 0.94);
      ctx.restore();
    }
    if (opts.attribution) {
      ctx.save();
      ctx.font = `500 ${13 * k}px ${FONT}`;
      ctx.fillStyle = this.ink; ctx.globalAlpha = 0.5;
      ctx.textBaseline = 'bottom';
      ctx.fillText(opts.credit || 'Imagery: NASA, Esri, Maxar, Earthstar Geographics', 22 * k, H - 16 * k);
      ctx.restore();
    }
  }
}
