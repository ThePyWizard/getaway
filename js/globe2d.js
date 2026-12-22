// Lightweight 2D orthographic globe (canvas), used for project thumbnails and the landing hero.
// No tiles or WebGL: land outlines from data/world-lite.json, routes drawn as arcs or road paths.
let worldPromise = null;
export function loadWorld(base = '') {
  worldPromise ||= fetch(base + 'data/world-lite.json').then((r) => r.json());
  return worldPromise;
}

const D = Math.PI / 180;
export const ROUTE_PALETTE = ['#F28A2E', '#5AA9FF', '#B57BFF', '#3FD3A8', '#FF6B8B', '#F5C542', '#4FD1E8', '#FF8F5A'];

function vec(lon, lat) { const c = Math.cos(lat * D); return [c * Math.cos(lon * D), c * Math.sin(lon * D), Math.sin(lat * D)]; }
function toLL(v) { return [Math.atan2(v[1], v[0]) / D, Math.asin(Math.max(-1, Math.min(1, v[2]))) / D]; }
function slerp(a, b, t) {
  const d = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), w = Math.acos(d);
  if (w < 1e-6) return a;
  const s = Math.sin(w), k0 = Math.sin((1 - t) * w) / s, k1 = Math.sin(t * w) / s;
  return [a[0] * k0 + b[0] * k1, a[1] * k0 + b[1] * k1, a[2] * k0 + b[2] * k1];
}

export class Globe2D {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); }

  // centre the view on a set of stops, zooming in so the route fills the frame
  frame(stops) {
    if (!stops.length) { this.lon0 = 100; this.lat0 = 15; this.zoom = 1; return; }
    let c = [0, 0, 0];
    for (const s of stops) { const v = vec(s.lon, s.lat); c = [c[0] + v[0], c[1] + v[1], c[2] + v[2]]; }
    const n = Math.hypot(...c) || 1; c = c.map((x) => x / n);
    [this.lon0, this.lat0] = toLL(c);
    let maxAng = 0;
    for (const s of stops) { const v = vec(s.lon, s.lat); maxAng = Math.max(maxAng, Math.acos(Math.max(-1, Math.min(1, v[0] * c[0] + v[1] * c[1] + v[2] * c[2])))); }
    // projected radius of the farthest stop should be ~38% of the frame
    const r = Math.sin(Math.min(maxAng, Math.PI / 2)) || 0.02;
    this.zoom = Math.max(1, Math.min(30, 0.83 / Math.max(r, 0.02)));
  }

  project(lon, lat) {
    const l0 = this.lon0 * D, p0 = this.lat0 * D, l = lon * D, p = lat * D;
    const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l - l0);
    let x = Math.cos(p) * Math.sin(l - l0);
    let y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l - l0);
    const vis = cosc > 0;
    if (!vis) { const m = Math.hypot(x, y) || 1; x /= m; y /= m; } // pin hidden points to the rim
    return [this.cx + x * this.R, this.cy - y * this.R, vis];
  }

  draw(world, { stops = [], legs = [], spin = 0, glow = true, scale = 1, lift = 0, land = '#2f4f3d', landEdge = 'rgba(160,220,190,.18)', ocean = ['#12306b', '#06132f'], bg = null, dotColor = '#fff' } = {}) {
    const { cv, g } = this, W = cv.width, H = cv.height;
    const base = Math.min(W, H) * 0.46 * scale;
    this.R = base * (this.zoom || 1);
    this.cx = W / 2; this.cy = H / 2 + this.R * lift;
    const lon0 = this.lon0; this.lon0 = lon0 + spin;
    g.clearRect(0, 0, W, H);
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    // atmosphere
    if (glow) {
      const a = g.createRadialGradient(this.cx, this.cy, this.R * 0.96, this.cx, this.cy, this.R * 1.12);
      a.addColorStop(0, 'rgba(90,150,255,.35)'); a.addColorStop(1, 'rgba(90,150,255,0)');
      g.fillStyle = a; g.beginPath(); g.arc(this.cx, this.cy, this.R * 1.12, 0, Math.PI * 2); g.fill();
    }
    // ocean
    const o = g.createRadialGradient(this.cx - this.R * 0.35, this.cy - this.R * 0.4, this.R * 0.1, this.cx, this.cy, this.R);
    o.addColorStop(0, ocean[0]); o.addColorStop(1, ocean[1]);
    g.save();
    g.beginPath(); g.arc(this.cx, this.cy, this.R, 0, Math.PI * 2); g.fillStyle = o; g.fill(); g.clip();
    // land
    g.fillStyle = land; g.strokeStyle = landEdge; g.lineWidth = Math.max(0.6, this.R / 400);
    g.beginPath();
    for (const ring of world) {
      let any = false;
      const pts = ring.map(([lo, la]) => { const p = this.project(lo, la); if (p[2]) any = true; return p; });
      if (!any) continue;
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
    }
    g.fill(); g.stroke();
    // terminator-style shading for depth
    const sh = g.createRadialGradient(this.cx - this.R * 0.3, this.cy - this.R * 0.35, this.R * 0.2, this.cx, this.cy, this.R * 1.02);
    sh.addColorStop(0, 'rgba(255,255,255,0.06)'); sh.addColorStop(0.7, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,10,0.45)');
    g.fillStyle = sh; g.fillRect(0, 0, W, H);
    // routes
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const leg of legs) {
      const pts = [];
      if (leg.path) for (const [lo, la] of leg.path) pts.push(this.project(lo, la));
      else {
        const a = vec(leg.a.lon, leg.a.lat), b = vec(leg.b.lon, leg.b.lat);
        const ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
        const lift = Math.min(0.22, ang * 0.16);
        for (let i = 0; i <= 48; i++) {
          const t = i / 48, v = slerp(a, b, t), h = 1 + lift * Math.sin(Math.PI * t * (leg.progress ?? 1));
          if (t > (leg.progress ?? 1)) break;
          const [lo, la] = toLL(v), p = this.project(lo, la);
          pts.push([this.cx + (p[0] - this.cx) * h, this.cy + (p[1] - this.cy) * h, p[2]]);
        }
      }
      if (pts.length < 2) continue;
      g.strokeStyle = leg.color; g.lineWidth = Math.max(1.6, Math.min(W, H) / 110);
      g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 4;
      g.beginPath();
      let pen = false;
      for (const p of pts) { if (!p[2]) { pen = false; continue; } if (pen) g.lineTo(p[0], p[1]); else { g.moveTo(p[0], p[1]); pen = true; } }
      g.stroke(); g.shadowBlur = 0;
    }
    for (const s of stops) {
      const p = this.project(s.lon, s.lat); if (!p[2]) continue;
      g.fillStyle = dotColor; g.beginPath(); g.arc(p[0], p[1], Math.max(1.8, Math.min(W, H) / 130), 0, Math.PI * 2); g.fill();
    }
    g.restore();
    this.lon0 = lon0;
  }
}

// legs for a saved trip: road/ferry geometry when the project has it, otherwise flight arcs
export function tripLegs(trip, style) {
  const stops = trip?.stops || [];
  const legs = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    const coords = style === 'journey' && b.route?.coords;
    legs.push({ a, b, path: coords && coords.length > 1 ? coords : null, color: style === 'journey' ? '#3D8BF7' : ROUTE_PALETTE[(i - 1) % ROUTE_PALETTE.length] });
  }
  return legs;
}
