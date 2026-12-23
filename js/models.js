// Low-poly 3D vehicle models, generated in code and packed as binary glTF (GLB).
// Model space: +x forward, +y left, +z up, roughly 1 unit long. Cesium loads them with
// upAxis Z / forwardAxis X, so the scene places them with a plain forward/left/up matrix.

// ---------------- mesh builder ----------------
const srgb = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function hexColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [srgb(((n >> 16) & 255) / 255), srgb(((n >> 8) & 255) / 255), srgb((n & 255) / 255), 1];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

class Mesh {
  constructor() { this.parts = new Map(); }
  part(color, opts = {}) {
    const key = color + (opts.rough ?? '') + (opts.metal ?? '');
    if (!this.parts.has(key)) this.parts.set(key, { color, rough: opts.rough ?? 0.55, metal: opts.metal ?? 0, pos: [], nrm: [] });
    return this.parts.get(key);
  }
  // flat-shaded triangle (materials are double-sided, so winding never matters)
  tri(color, a, b, c, opts) {
    const p = this.part(color, opts);
    const n = norm(cross(sub(b, a), sub(c, a)));
    p.pos.push(...a, ...b, ...c); p.nrm.push(...n, ...n, ...n);
  }
  triN(color, a, b, c, na, nb, nc, opts) {
    const p = this.part(color, opts);
    p.pos.push(...a, ...b, ...c); p.nrm.push(...na, ...nb, ...nc);
  }
  quad(color, a, b, c, d, opts) { this.tri(color, a, b, c, opts); this.tri(color, a, c, d, opts); }
  box(color, cx, cy, cz, sx, sy, sz, opts) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const v = (x, y, z) => [x, y, z];
    this.quad(color, v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1), opts); // top
    this.quad(color, v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0), v(x1, y0, z0), opts); // bottom
    this.quad(color, v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), v(x1, y0, z1), opts); // front
    this.quad(color, v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0), opts); // back
    this.quad(color, v(x0, y1, z0), v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0), opts); // left
    this.quad(color, v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1), opts); // right
  }
  // loft along x through cross-sections [{x, pts:[[y,z],...]}] (same point count); smooth = radial normals
  loft(color, secs, { smooth = false, caps = true, opts } = {}) {
    const n = secs[0].pts.length;
    const P = secs.map((s) => s.pts.map(([y, z]) => [s.x, y, z]));
    const C = secs.map((s) => { let y = 0, z = 0; for (const [py, pz] of s.pts) { y += py; z += pz; } return [y / n, z / n]; });
    const rn = (si, j) => norm([0, P[si][j][1] - C[si][0], P[si][j][2] - C[si][1]]);
    for (let s = 0; s < secs.length - 1; s++) {
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        const a = P[s][j], b = P[s][k], c = P[s + 1][k], d = P[s + 1][j];
        if (smooth) {
          this.triN(color, a, b, c, rn(s, j), rn(s, k), rn(s + 1, k), opts);
          this.triN(color, a, c, d, rn(s, j), rn(s + 1, k), rn(s + 1, j), opts);
        } else this.quad(color, a, b, c, d, opts);
      }
    }
    if (caps) for (const si of [0, secs.length - 1]) {
      const c = [secs[si].x, C[si][0], C[si][1]];
      for (let j = 0; j < n; j++) this.tri(color, c, P[si][j], P[si][(j + 1) % n], opts);
    }
  }
  // flat polygon [[x,y]...] extruded along z (wings, tailplanes)
  slabXY(color, poly, z, th, opts) {
    const n = poly.length, top = poly.map(([x, y]) => [x, y, z + th / 2]), bot = poly.map(([x, y]) => [x, y, z - th / 2]);
    for (let j = 1; j < n - 1; j++) { this.tri(color, top[0], top[j], top[j + 1], opts); this.tri(color, bot[0], bot[j + 1], bot[j], opts); }
    for (let j = 0; j < n; j++) { const k = (j + 1) % n; this.quad(color, bot[j], bot[k], top[k], top[j], opts); }
  }
  // flat polygon [[x,z]...] extruded along y (fins, side panels)
  slabXZ(color, poly, y, th, opts) {
    const n = poly.length, l = poly.map(([x, z]) => [x, y + th / 2, z]), r = poly.map(([x, z]) => [x, y - th / 2, z]);
    for (let j = 1; j < n - 1; j++) { this.tri(color, l[0], l[j], l[j + 1], opts); this.tri(color, r[0], r[j + 1], r[j], opts); }
    for (let j = 0; j < n; j++) { const k = (j + 1) % n; this.quad(color, r[j], r[k], l[k], l[j], opts); }
  }
  // cylinder along y (wheels)
  wheel(color, cx, cy, cz, r, w, seg = 14, hub) {
    const ring = (y) => Array.from({ length: seg }, (_, i) => { const a = (i / seg) * Math.PI * 2; return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]; });
    const A = ring(cy - w / 2), B = ring(cy + w / 2);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const n0 = norm([A[i][0] - cx, 0, A[i][2] - cz]), n1 = norm([A[j][0] - cx, 0, A[j][2] - cz]);
      this.triN(color, A[i], A[j], B[j], n0, n1, n1); this.triN(color, A[i], B[j], B[i], n0, n1, n0);
      this.tri(hub || color, [cx, cy - w / 2, cz], A[j], A[i]); this.tri(hub || color, [cx, cy + w / 2, cz], B[i], B[j]);
    }
  }
  sphere(color, cx, cy, cz, r, seg = 10, ring = 7, sz = 1, opts) {
    const pt = (i, j) => { const th = (j / ring) * Math.PI, ph = (i / seg) * Math.PI * 2; return [cx + r * Math.sin(th) * Math.cos(ph), cy + r * Math.sin(th) * Math.sin(ph), cz + r * sz * Math.cos(th)]; };
    const nn = (p) => norm([p[0] - cx, p[1] - cy, (p[2] - cz) / sz]);
    for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      if (j > 0) this.triN(color, a, b, c, nn(a), nn(b), nn(c), opts);
      if (j < ring - 1) this.triN(color, a, c, d, nn(a), nn(c), nn(d), opts);
    }
  }
}

const ellipse = (ry, rz, cz = 0, n = 12, cy = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cy + Math.cos(a) * ry, cz + Math.sin(a) * rz]; });
// rounded box cross-section (half width w, z from z0 to z1, bevel b)
const rbox = (w, z0, z1, b) => [[w, z0 + b], [w, z1 - b], [w - b, z1], [-w + b, z1], [-w, z1 - b], [-w, z0 + b], [-w + b, z0], [w - b, z0]];

// ---------------- the vehicles ----------------
const WHITE = '#f4f6fa', GLASS = '#1f2a3a', TYRE = '#1b1c1f', HUB = '#9aa3ad';

function airliner() {
  const m = new Mesh();
  const f = (x, r, cz = 0, ry = r) => ({ x, pts: ellipse(ry, r, cz) });
  m.loft(WHITE, [f(0.5, 0.004, -0.004), f(0.485, 0.026, -0.006), f(0.45, 0.046, -0.003), f(0.39, 0.058), f(0.25, 0.062), f(-0.2, 0.062), f(-0.34, 0.05, 0.008), f(-0.44, 0.03, 0.022, 0.024), f(-0.5, 0.01, 0.034, 0.008)], { smooth: true });
  // cockpit windows
  m.slabXY(GLASS, [[0.47, 0.02], [0.47, -0.02], [0.445, -0.034], [0.445, 0.034]], 0.024, 0.012);
  // wings (swept), grey underside look from a slightly darker tone
  const wing = [[0.1, 0.0], [-0.07, 0.0], [-0.21, 0.5], [-0.15, 0.5]];
  m.slabXY('#e4e8ee', wing.map(([x, y]) => [x, y]), -0.025, 0.014);
  m.slabXY('#e4e8ee', wing.map(([x, y]) => [x, -y]), -0.025, 0.014);
  // winglets
  m.slabXZ('#2f6fd6', [[-0.15, -0.02], [-0.21, -0.02], [-0.23, 0.05], [-0.2, 0.05]], 0.5, 0.008);
  m.slabXZ('#2f6fd6', [[-0.15, -0.02], [-0.21, -0.02], [-0.23, 0.05], [-0.2, 0.05]], -0.5, 0.008);
  // engines
  for (const y of [0.19, -0.19]) {
    m.loft('#d3d8e0', [{ x: 0.14, pts: ellipse(0.034, 0.034, -0.06, 12, y) }, { x: 0.13, pts: ellipse(0.038, 0.038, -0.06, 12, y) }, { x: -0.02, pts: ellipse(0.032, 0.032, -0.06, 12, y) }], { smooth: true });
  }
  // tailplane
  const tp = [[-0.36, 0.0], [-0.44, 0.0], [-0.5, 0.19], [-0.465, 0.19]];
  m.slabXY('#e4e8ee', tp, 0.03, 0.01);
  m.slabXY('#e4e8ee', tp.map(([x, y]) => [x, -y]), 0.03, 0.01);
  // fin with accent colour
  m.slabXZ('#2f6fd6', [[-0.33, 0.04], [-0.47, 0.04], [-0.53, 0.25], [-0.465, 0.25]], 0, 0.012);
  // cheat-line along the fuselage
  m.loft('#2f6fd6', [{ x: 0.36, pts: ellipse(0.0605, 0.0605, 0, 12).map(([y, z]) => [y, z * 0.18 - 0.012]) }, { x: -0.3, pts: ellipse(0.0565, 0.0565, 0, 12).map(([y, z]) => [y, z * 0.18 - 0.008]) }], { caps: false });
  return m;
}

function wheels(m, xs, y, r, w, z = r) { for (const x of xs) for (const s of [1, -1]) m.wheel(TYRE, x, s * y, z, r, w, 14, HUB); }

function car() {
  const m = new Mesh(), RED = '#e0362c';
  m.loft(RED, [{ x: 0.5, pts: rbox(0.2, 0.08, 0.23, 0.05) }, { x: 0.47, pts: rbox(0.225, 0.06, 0.27, 0.05) }, { x: -0.46, pts: rbox(0.23, 0.06, 0.29, 0.05) }, { x: -0.5, pts: rbox(0.21, 0.08, 0.27, 0.05) }]);
  // cabin: glass sides with a red roof
  m.loft(GLASS, [{ x: 0.2, pts: rbox(0.2, 0.27, 0.29, 0.01) }, { x: 0.04, pts: rbox(0.18, 0.27, 0.45, 0.03) }, { x: -0.3, pts: rbox(0.18, 0.27, 0.45, 0.03) }, { x: -0.43, pts: rbox(0.2, 0.27, 0.31, 0.02) }]);
  m.loft(RED, [{ x: 0.06, pts: rbox(0.17, 0.44, 0.465, 0.01) }, { x: -0.31, pts: rbox(0.17, 0.44, 0.465, 0.01) }]);
  for (const s of [1, -1]) {
    m.box('#ffe9a8', 0.495, s * 0.15, 0.22, 0.02, 0.08, 0.04);
    m.box('#ff3b30', -0.5, s * 0.16, 0.24, 0.02, 0.07, 0.04);
  }
  m.box('#2a2c31', 0.51, 0, 0.11, 0.02, 0.36, 0.05);
  wheels(m, [0.3, -0.3], 0.205, 0.1, 0.08);
  return m;
}

function van() {
  const m = new Mesh(), STRIPE = '#2f7be0';
  m.loft(WHITE, [{ x: 0.5, pts: rbox(0.2, 0.09, 0.36, 0.05) }, { x: 0.46, pts: rbox(0.22, 0.07, 0.42, 0.05) }, { x: 0.3, pts: rbox(0.225, 0.07, 0.64, 0.06) }, { x: -0.48, pts: rbox(0.225, 0.07, 0.66, 0.06) }, { x: -0.5, pts: rbox(0.21, 0.09, 0.64, 0.06) }]);
  // window band and windscreen
  m.box(GLASS, -0.07, 0, 0.53, 0.68, 0.456, 0.13);
  m.loft(GLASS, [{ x: 0.445, pts: [[0.19, 0.43], [-0.19, 0.43], [-0.19, 0.44], [0.19, 0.44]] }, { x: 0.31, pts: [[0.2, 0.6], [-0.2, 0.6], [-0.2, 0.61], [0.2, 0.61]] }], { caps: true });
  m.box(STRIPE, -0.02, 0, 0.3, 0.92, 0.454, 0.045);
  for (const s of [1, -1]) {
    m.box('#ffe9a8', 0.5, s * 0.15, 0.3, 0.02, 0.08, 0.05);
    m.box('#ff3b30', -0.505, s * 0.17, 0.33, 0.02, 0.05, 0.1);
  }
  m.box('#2a2c31', 0.51, 0, 0.13, 0.02, 0.38, 0.06);
  m.box('#e6e9ee', -0.08, 0, 0.675, 0.5, 0.34, 0.03); // roof rack
  wheels(m, [0.3, -0.3], 0.2, 0.1, 0.08);
  return m;
}

function scooter() {
  const m = new Mesh(), BODY = '#f0b429', SHIRT = '#2f7be0', SKIN = '#c98d63';
  m.wheel(TYRE, 0.3, 0, 0.12, 0.12, 0.07, 14, HUB);
  m.wheel(TYRE, -0.3, 0, 0.12, 0.12, 0.08, 14, HUB);
  // floorboard + rear body + front shield
  m.loft(BODY, [{ x: 0.18, pts: rbox(0.08, 0.1, 0.17, 0.02) }, { x: -0.12, pts: rbox(0.08, 0.1, 0.17, 0.02) }]);
  m.loft(BODY, [{ x: -0.08, pts: rbox(0.08, 0.14, 0.34, 0.04) }, { x: -0.38, pts: rbox(0.1, 0.18, 0.38, 0.05) }, { x: -0.46, pts: rbox(0.07, 0.22, 0.34, 0.04) }]);
  m.loft(BODY, [{ x: 0.32, pts: rbox(0.06, 0.2, 0.6, 0.03) }, { x: 0.2, pts: rbox(0.09, 0.14, 0.52, 0.03) }]);
  m.box('#2a2c31', -0.22, 0, 0.38, 0.3, 0.17, 0.04); // seat
  m.box('#2a2c31', 0.3, 0, 0.62, 0.04, 0.42, 0.025); // handlebar
  m.box('#ffe9a8', 0.335, 0, 0.5, 0.02, 0.08, 0.05);
  // rider
  m.box('#3b3f48', -0.08, 0, 0.42, 0.26, 0.2, 0.1); // thighs
  for (const s of [1, -1]) m.box('#3b3f48', 0.06, s * 0.07, 0.29, 0.07, 0.07, 0.24); // shins
  m.loft(SHIRT, [{ x: -0.16, pts: rbox(0.12, 0.42, 0.72, 0.04) }, { x: -0.02, pts: rbox(0.11, 0.42, 0.72, 0.04) }]);
  for (const s of [1, -1]) m.loft(SHIRT, [{ x: -0.05, pts: ellipse(0.035, 0.035, 0.66, 8, s * 0.13) }, { x: 0.28, pts: ellipse(0.03, 0.03, 0.6, 8, s * 0.17) }]);
  m.sphere(SKIN, -0.07, 0, 0.8, 0.07, 10, 7);
  m.sphere('#e0362c', -0.075, 0, 0.82, 0.085, 10, 7, 0.95); // helmet
  m.box(GLASS, 0.0, 0, 0.8, 0.03, 0.12, 0.05);
  return m;
}

function ferry() {
  const m = new Mesh(), HULL = '#1f4f9a';
  const hull = (x, w, bowZ = 0) => ({ x, pts: [[w, 0.2], [-w, 0.2], [-w * 0.92, 0.07 + bowZ], [-w * 0.45, 0.0 + bowZ], [w * 0.45, 0.0 + bowZ], [w * 0.92, 0.07 + bowZ]] });
  m.loft(HULL, [hull(0.52, 0.01, 0.08), hull(0.42, 0.12, 0.03), hull(0.25, 0.19), hull(-0.44, 0.19), hull(-0.5, 0.17)]);
  m.loft(WHITE, [{ x: 0.42, pts: rbox(0.122, 0.2, 0.24, 0.0) }, { x: 0.25, pts: rbox(0.192, 0.2, 0.24, 0.0) }, { x: -0.44, pts: rbox(0.192, 0.2, 0.24, 0.0) }, { x: -0.5, pts: rbox(0.172, 0.2, 0.24, 0.0) }]);
  m.box(WHITE, -0.1, 0, 0.31, 0.62, 0.32, 0.14);
  m.box(GLASS, -0.1, 0, 0.32, 0.6, 0.325, 0.05);
  m.box(WHITE, -0.04, 0, 0.42, 0.4, 0.26, 0.1);
  m.box(GLASS, 0.13, 0, 0.43, 0.05, 0.24, 0.05);
  m.box('#e8eef5', -0.05, 0, 0.48, 0.3, 0.3, 0.015);
  m.loft('#e0362c', [{ x: -0.2, pts: ellipse(0.05, 0.035, 0.5, 10) }, { x: -0.24, pts: ellipse(0.05, 0.035, 0.64, 10) }]);
  m.loft('#1b1c1f', [{ x: -0.24, pts: ellipse(0.05, 0.035, 0.64, 10) }, { x: -0.245, pts: ellipse(0.05, 0.035, 0.67, 10) }]);
  return m;
}

function hiker() {
  const m = new Mesh(), PANTS = '#3b4250', JACKET = '#ef7d22', PACK = '#2e7d4f', SKIN = '#c98d63';
  for (const s of [1, -1]) {
    m.box(PANTS, 0, s * 0.07, 0.24, 0.1, 0.09, 0.44);
    m.box('#5a3d2b', 0.03, s * 0.07, 0.03, 0.16, 0.1, 0.06); // boots
  }
  m.loft(JACKET, [{ x: -0.07, pts: rbox(0.15, 0.44, 0.8, 0.05) }, { x: 0.07, pts: rbox(0.14, 0.44, 0.8, 0.05) }]);
  for (const s of [1, -1]) m.box(JACKET, 0.03, s * 0.19, 0.62, 0.08, 0.07, 0.3); // arms
  m.loft(PACK, [{ x: -0.08, pts: rbox(0.12, 0.42, 0.86, 0.05) }, { x: -0.24, pts: rbox(0.11, 0.45, 0.82, 0.06) }]);
  m.box('#c94f3a', -0.2, 0, 0.9, 0.08, 0.22, 0.06); // bedroll
  m.sphere(SKIN, 0.01, 0, 0.92, 0.085, 10, 7);
  m.sphere('#f2c14e', 0.0, 0, 0.97, 0.09, 10, 7, 0.55); // cap
  m.box('#f2c14e', 0.08, 0, 0.96, 0.08, 0.14, 0.015); // brim
  m.loft('#6b4a2f', [{ x: 0.14, pts: ellipse(0.012, 0.012, 0.0, 6, -0.2) }, { x: 0.12, pts: ellipse(0.012, 0.012, 0.62, 6, -0.2) }]); // pole
  return m;
}

// soft round shadow: dark centre fading to transparent (vertex colours, unlit, blended)
// folded paper dart: two wing panels with a slight dihedral and a centre keel
function paperplane() {
  const m = new Mesh(), P = '#fbfcfe', S = '#dfe5ee';
  const nose = [0.5, 0, 0.02], tail = [-0.5, 0, 0.02], keel = [-0.42, 0, -0.07];
  for (const s of [1, -1]) {
    const tip = [-0.5, s * 0.36, 0.07], root = [-0.5, s * 0.03, 0.02];
    m.tri(P, nose, tip, root);       // wing
    m.tri(S, nose, root, tail);      // fold strip
    m.tri(S, nose, tail, keel);      // keel half
  }
  // crease lines (thin darker slivers) to read the folds
  m.tri('#c9d2de', [0.5, 0, 0.022], [-0.5, 0.03, 0.023], [-0.5, 0.012, 0.023]);
  m.tri('#c9d2de', [0.5, 0, 0.022], [-0.5, -0.03, 0.023], [-0.5, -0.012, 0.023]);
  return m;
}

// hot-air balloon: striped envelope (lathe), basket on ropes. About 1 unit across.
function balloon() {
  const m = new Mesh();
  const cols = ['#e9483f', '#f6c445', '#2f6fd6', '#f4f6fa'];
  const prof = [[0.0, 1.62], [0.22, 1.58], [0.38, 1.45], [0.48, 1.25], [0.5, 1.05], [0.46, 0.84], [0.36, 0.64], [0.22, 0.46], [0.1, 0.34]];
  const seg = 16, zOff = -0.2;
  const at = (r, z, a) => [r * Math.cos(a), r * Math.sin(a), z + zOff];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, col = cols[i % cols.length];
    for (let j = 0; j < prof.length - 1; j++) {
      const [r0, z0] = prof[j], [r1, z1] = prof[j + 1];
      const nn = (r, z, a) => norm([Math.cos(a) * (r + 0.001), Math.sin(a) * (r + 0.001), (z - 1.0) * 0.6]);
      const A = at(r0, z0, a0), B = at(r0, z0, a1), Cc = at(r1, z1, a1), D = at(r1, z1, a0);
      m.triN(col, A, B, Cc, nn(r0, z0, a0), nn(r0, z0, a1), nn(r1, z1, a1));
      m.triN(col, A, Cc, D, nn(r0, z0, a0), nn(r1, z1, a1), nn(r1, z1, a0));
    }
  }
  // ropes and basket
  for (const [x, y] of [[0.07, 0.07], [-0.07, 0.07], [0.07, -0.07], [-0.07, -0.07]]) m.box('#5b4632', x * 1.15, y * 1.15, 0.04 + zOff + 0.12, 0.008, 0.008, 0.2);
  m.box('#8a6236', 0, 0, zOff + 0.0, 0.17, 0.17, 0.12);
  m.box('#6b4a28', 0, 0, zOff + 0.065, 0.18, 0.18, 0.02);
  return m;
}

function shadowDisc(seg = 28) {
  const pos = [], col = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    pos.push(0, 0, 0, Math.cos(a0), Math.sin(a0), 0, Math.cos(a1), Math.sin(a1), 0);
    col.push(0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0, 0);
  }
  return { pos, col };
}

// ---------------- GLB writer ----------------
function toGlb(mesh, shadow) {
  const chunks = [], bufferViews = [], accessors = [], materials = [], primitives = [];
  let offset = 0;
  const pushView = (f32, target) => {
    const bytes = new Uint8Array(f32.buffer.slice(0));
    chunks.push(bytes);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    offset += bytes.byteLength;
    return bufferViews.length - 1;
  };
  const addPrim = (pos, nrm, col, material) => {
    const P = new Float32Array(pos);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i + k]); max[k] = Math.max(max[k], P[i + k]); }
    const attributes = {};
    accessors.push({ bufferView: pushView(P, 34962), componentType: 5126, count: P.length / 3, type: 'VEC3', min, max });
    attributes.POSITION = accessors.length - 1;
    if (nrm) { accessors.push({ bufferView: pushView(new Float32Array(nrm), 34962), componentType: 5126, count: P.length / 3, type: 'VEC3' }); attributes.NORMAL = accessors.length - 1; }
    if (col) { accessors.push({ bufferView: pushView(new Float32Array(col), 34962), componentType: 5126, count: P.length / 3, type: 'VEC4' }); attributes.COLOR_0 = accessors.length - 1; }
    materials.push(material);
    primitives.push({ attributes, material: materials.length - 1, mode: 4 });
  };
  if (mesh) for (const p of mesh.parts.values()) {
    addPrim(p.pos, p.nrm, null, { pbrMetallicRoughness: { baseColorFactor: hexColor(p.color), metallicFactor: p.metal, roughnessFactor: p.rough }, doubleSided: true });
  }
  if (shadow) addPrim(shadow.pos, null, shadow.col, { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 }, alphaMode: 'BLEND', doubleSided: true, extensions: { KHR_materials_unlit: {} } });
  const binLen = offset;
  const gltf = {
    asset: { version: '2.0', generator: 'getaway-models' },
    extensionsUsed: shadow ? ['KHR_materials_unlit'] : undefined,
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives }],
    materials, accessors, bufferViews, buffers: [{ byteLength: binLen }],
  };
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (json.length % 4)) % 4;
  const jsonChunk = new Uint8Array(json.length + jsonPad).fill(0x20); jsonChunk.set(json);
  const binPad = (4 - (binLen % 4)) % 4;
  const total = 12 + 8 + jsonChunk.length + 8 + binLen + binPad;
  const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonChunk.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jsonChunk, 20);
  let o = 20 + jsonChunk.length;
  dv.setUint32(o, binLen + binPad, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { u8.set(c, o); o += c.length; }
  return out;
}

// mode -> builder; `size` is the on-screen length in px at 1080p, `lift` raises flying models
export const VEHICLES = {
  plane: { build: airliner, size: 150 },
  car: { build: car, size: 92 },
  bus: { build: van, size: 100 },
  motorbike: { build: scooter, size: 104 },
  ferry: { build: ferry, size: 132 },
  walk: { build: hiker, size: 92 },
  paperplane: { build: paperplane, size: 120 },
  balloon: { build: balloon, size: 110 },
};

export function vehicleGlbUrl(mode) {
  const v = VEHICLES[mode] || VEHICLES.car;
  return URL.createObjectURL(new Blob([toGlb(v.build())], { type: 'model/gltf-binary' }));
}
export function shadowGlbUrl() {
  return URL.createObjectURL(new Blob([toGlb(null, shadowDisc())], { type: 'model/gltf-binary' }));
}
