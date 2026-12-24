// Night lights for the 3D vehicles, drawn over the frame on night maps: headlight beams on the
// road, tail lights, lit windows, aircraft navigation lights and strobes, boat lights with their
// reflection on the water, a hiker's headlamp. Lamp positions are in each vehicle's own frame
// (real metres: x forward, y left, z up) and projected through the scene every frame, so they
// stay on the model from any camera angle. Blinking is driven by t, so exports are exact.
const WARM = '255,236,196', WHITE = '235,244,255', RED = '255,48,48', GREEN = '60,255,140', AMBER = '255,190,90';

const c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { x = c01(x); return x * x * (3 - 2 * x); };

function glow(ctx, p, r, rgb, a) {
  if (!p || a <= 0.003 || r <= 0.2) return;
  const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
  g.addColorStop(0, `rgba(255,255,255,${Math.min(1, a)})`);
  g.addColorStop(0.18, `rgba(${rgb},${a * 0.9})`);
  g.addColorStop(0.5, `rgba(${rgb},${a * 0.28})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
}
// a lamp that only shows while it faces the camera at all (seen from behind it fades out)
const facingA = (p, lo = -0.45) => (p ? smooth((p.facing - lo) / 0.5) : 0);

// soft light cone on the ground from x0 ahead to x0 + len, widening from w0 to w1
function beam(ctx, sc, x0, len, w0, w1, z, rgb, a, blurPx) {
  const pts = [sc.vehPoint(x0, w0 / 2, z), sc.vehPoint(x0 + len, w1 / 2, 0), sc.vehPoint(x0 + len, -w1 / 2, 0), sc.vehPoint(x0, -w0 / 2, z)];
  if (pts.some((p) => !p)) return;
  const a0 = { x: (pts[0].x + pts[3].x) / 2, y: (pts[0].y + pts[3].y) / 2 }, a1 = { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 };
  const g = ctx.createLinearGradient(a0.x, a0.y, a1.x, a1.y);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.45})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.save();
  if (blurPx > 0.5) ctx.filter = `blur(${blurPx}px)`;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  // rounded far end
  const mid = sc.vehPoint(x0 + len * 1.08, 0, 0);
  ctx.lineTo(pts[1].x, pts[1].y);
  if (mid) ctx.quadraticCurveTo(mid.x * 2 - (pts[1].x + pts[2].x) / 2, mid.y * 2 - (pts[1].y + pts[2].y) / 2, pts[2].x, pts[2].y); else ctx.lineTo(pts[2].x, pts[2].y);
  ctx.lineTo(pts[3].x, pts[3].y); ctx.closePath(); ctx.fill();
  ctx.restore();
}
// a warm band along the body: lit cabin windows (buses, trams, trains, ferries)
function cabin(ctx, sc, x0, x1, z, width, rgb, a, blurPx) {
  const p0 = sc.vehPoint(x0, 0, z), p1 = sc.vehPoint(x1, 0, z);
  if (!p0 || !p1) return;
  ctx.save();
  ctx.filter = `blur(${Math.max(1, blurPx)}px)`;
  ctx.strokeStyle = `rgba(${rgb},${a})`; ctx.lineWidth = Math.max(1, width); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  ctx.restore();
}
// shimmering reflection of a light on water: a soft vertical streak under it
function reflection(ctx, p, len, wid, rgb, a, t, seed) {
  if (!p || a <= 0.01) return;
  const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + len);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const y = p.y + (len * i) / n, w = wid * (1 - i / n * 0.6) * (0.7 + 0.3 * Math.sin(t * 5 + i * 1.7 + seed));
    ctx.fillRect(p.x - w / 2 + Math.sin(t * 3 + i + seed) * wid * 0.25, y, w, len / n * 0.6);
  }
}

export function drawVehicleLights(ctx, t, scene, strength = 1) {
  const v = scene.vehPose;
  if (!v) return;
  const { veh, mode } = v, L = veh.len, W = veh.w, H = veh.h;
  const px = v.px;                      // the vehicle's on-screen length in pixels
  const r = (f) => px * f;              // sizes relative to the vehicle on screen
  const A = v.alpha * strength;
  const pt = (x, y, z, d) => scene.vehPoint(x, y, z, d);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  if (mode === 'plane') {
    const heli = veh.id === 'helicopter', span = W / 2;
    // wingtips, measured from the models
    const [tipX, tipZ] = { airliner: [-8.07, 1.64], privatejet: [-2.95, 0.54], propplane: [0.85, 2.1] }[veh.id] || [-0.15 * L, 0.2 * H];
    if (heli) {
      // searchlight: a cone from the nose down to a pool of light on the ground
      const src = pt(0.35 * L, 0, 0.6), pool = scene.vehGround(0.6 * L, 0);
      if (src && pool) {
        const R = r(0.7);
        ctx.save(); ctx.filter = `blur(${r(0.05)}px)`;
        const g = ctx.createLinearGradient(src.x, src.y, pool.x, pool.y);
        g.addColorStop(0, `rgba(${WHITE},${0.32 * A})`); g.addColorStop(1, `rgba(${WHITE},${0.08 * A})`);
        ctx.fillStyle = g;
        const ang = Math.atan2(pool.y - src.y, pool.x - src.x) + Math.PI / 2;
        ctx.beginPath(); ctx.moveTo(src.x, src.y);
        ctx.lineTo(pool.x + Math.cos(ang) * R, pool.y + Math.sin(ang) * R * 0.45);
        ctx.lineTo(pool.x - Math.cos(ang) * R, pool.y - Math.sin(ang) * R * 0.45);
        ctx.closePath(); ctx.fill(); ctx.restore();
        ctx.save(); ctx.translate(pool.x, pool.y); ctx.scale(1, 0.45); glow(ctx, { x: 0, y: 0 }, R * 1.2, WHITE, 0.4 * A); ctx.restore();
      }
      glow(ctx, pt(0.1 * L, 0, H * 0.78), r(0.12), RED, (0.4 + 0.6 * Math.pow(Math.max(0, Math.sin(t * 6.5)), 6)) * A);
      glow(ctx, pt(-0.48 * L, 0, H * 0.75), r(0.06), WHITE, 0.8 * A);
    } else {
      // navigation lights: red on the left wingtip, green on the right, white on the tail
      glow(ctx, pt(tipX, span, tipZ), r(0.07), RED, 0.95 * A);
      glow(ctx, pt(tipX, -span, tipZ), r(0.07), GREEN, 0.95 * A);
      glow(ctx, pt(-0.5 * L, 0, H * 0.45), r(0.05), WHITE, 0.7 * A);
      // white strobes on the wingtips: a quick double flash every 1.3 s
      const ph = t % 1.3, flash = ph < 0.05 || (ph > 0.14 && ph < 0.19) ? 1 : 0;
      if (flash) { glow(ctx, pt(tipX - 0.6, span * 0.97, tipZ), r(0.15), WHITE, A); glow(ctx, pt(tipX - 0.6, -span * 0.97, tipZ), r(0.15), WHITE, A); }
      // red beacon on the top, pulsing
      glow(ctx, pt(0.05 * L, 0, H * 0.33), r(0.09), RED, (0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(t * 5.2)), 8)) * A);
      // landing light in the nose
      glow(ctx, pt(0.48 * L, 0, H * 0.2, [1, 0, -0.1]), r(0.12), WHITE, 0.55 * A * facingA(pt(0.48 * L, 0, H * 0.2, [1, 0, -0.1]), -0.7));
      // a few lit cabin windows on airliners and jets
      if (veh.id !== 'propplane') cabin(ctx, scene, 0.35 * L, -0.3 * L, H * 0.3, r(0.025), WARM, 0.35 * A, r(0.01));
    }
  } else if (mode === 'ferry') {
    // lit decks, navigation lights (red left, green right), white masthead and stern lights, all
    // with their shimmer on the water
    const decks = veh.id === 'ferry' ? 0.32 : veh.id === 'yacht' ? 0.5 : 0.1;
    if (veh.id !== 'sailboat') cabin(ctx, scene, 0.22 * L, -0.42 * L, H * decks, r(0.12), AMBER, 0.32 * A, r(0.05));
    const bowX = 0.3 * L;
    const lights = [
      [pt(bowX, W * 0.45, H * 0.22), RED, 0.09], [pt(bowX, -W * 0.45, H * 0.22), GREEN, 0.09],
      [pt(veh.id === 'sailboat' ? 0.1 * L : 0.12 * L, 0, H * 0.95), WHITE, 0.08], [pt(-0.5 * L, 0, H * 0.15), WHITE, 0.06],
    ];
    lights.forEach(([p, c, s], i) => {
      glow(ctx, p, r(s), c, 0.95 * A);
      reflection(ctx, p && { x: p.x, y: p.y + r(0.04) }, r(0.45), r(0.035), c, 0.35 * A, t, i * 2.1);
    });
    if (veh.id === 'ferry') beam(ctx, scene, 0.5 * L, 0.55 * L, W * 0.2, W * 1.4, H * 0.3, WARM, 0.16 * A, r(0.04));
  } else if (mode === 'walk') {
    // headlamp: a narrow beam on the trail ahead and a bright point on the forehead
    beam(ctx, scene, 0.1, L * 1.6, 0.12, L * 0.8, H * 0.94, WARM, 0.32 * A, r(0.05));
    glow(ctx, pt(0.12, 0, H * 0.93), r(0.14), WARM, 0.9 * A * facingA(pt(0.12, 0, H * 0.93, [1, 0, 0])));
  } else {
    // road and rail: headlight beams, glowing lamps, tail lights; lit windows on big vehicles
    const rail = mode === 'train', single = veh.id === 'scooter' || veh.id === 'bicycle';
    const bigCab = rail || ['citybus', 'doubledecker', 'motorhome', 'van'].includes(veh.id);
    const lampZ = rail ? 1.1 : single ? 1.0 : bigCab ? 0.9 : 0.7;
    const front = L / 2, back = -L / 2;
    const reach = rail ? L * 0.9 : single ? L * 1.5 : bigCab ? L * 1.3 : L * 1.9;
    const spread = rail ? W * 1.6 : single ? L * 0.8 : W * 2.2;
    if (bigCab) {
      const z = rail ? H * 0.55 : veh.id === 'doubledecker' ? H * 0.42 : H * 0.6;
      cabin(ctx, scene, front * 0.88, back * 0.88, z, r(rail ? 0.05 : 0.1), WARM, 0.3 * A, r(0.025));
      if (veh.id === 'doubledecker') cabin(ctx, scene, front * 0.85, back * 0.85, H * 0.78, r(0.1), WARM, 0.28 * A, r(0.025));
    }
    beam(ctx, scene, front, reach, single ? 0.2 : W * 0.75, spread, lampZ, WARM, (single ? 0.3 : 0.34) * A, r(0.04));
    const ys = single ? [0] : [W * 0.33, -W * 0.33];
    for (const y of ys) {
      const p = pt(front, y, lampZ, [1, 0, 0]);
      glow(ctx, p, r(single ? 0.14 : 0.11), WARM, 0.95 * A * facingA(p, -0.8));
    }
    for (const y of (single ? [0] : [W * 0.38, -W * 0.38])) {
      const p = pt(back, y, rail ? 1.1 : single ? 0.9 : 0.85, [-1, 0, 0]);
      glow(ctx, p, r(single ? 0.08 : 0.075), RED, 0.85 * A * facingA(p, -0.8));
    }
    // red glow on the road behind
    if (!rail) beam(ctx, scene, back, -L * 0.45, W * 0.6, W * 1.1, 0.3, RED, 0.16 * A, r(0.05));
  }
  ctx.restore();
}
