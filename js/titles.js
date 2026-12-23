// Opening-title animations. Each draws the trip title over the video between tin (entrance)
// and tout (exit), and works over any map and in both Recap and Journey: white type with a
// soft shadow and the video's accent colour. Shared by the video overlay and the picker cards.
import { clamp01, smooth, easeOutCubic, easeInCubic } from './geo.js';

const FONT = '"Inter", "SF Pro Display", -apple-system, "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Playfair Display", Georgia, serif';
const MONO = '"JetBrains Mono", "SF Mono", Menlo, monospace';

export const TITLE_ANIMS = [
  { id: 'auto', name: 'Match intro', blurb: 'Each intro brings its own title' },
  { id: 'orbit', name: 'Around the globe', blurb: 'Swings round the Earth in 3D' },
  { id: 'swipe', name: 'Swipe', blurb: 'Rushes in from the side' },
  { id: 'rise', name: 'Letters rise', blurb: 'Letter by letter, accent bar' },
  { id: 'reveal', name: 'Reveal', blurb: 'Slides up from behind a line' },
  { id: 'flap', name: 'Departures', blurb: 'Airport split-flap board' },
  { id: 'stamp', name: 'Passport stamp', blurb: 'Stamped on with a thud' },
  { id: 'route', name: 'Flight path', blurb: 'A plane draws the title in' },
  { id: 'cinema', name: 'Cinematic', blurb: 'Wide, blurred, then sharp' },
  { id: 'glow', name: 'Glow', blurb: 'Soft light blooms in' },
  { id: 'zoom', name: 'Zoom through', blurb: 'Huge type flies past you' },
  { id: 'lower', name: 'Lower third', blurb: 'TV-style name and trip facts' },
  { id: 'elegant', name: 'Elegant', blurb: 'Serif between two thin rules' },
];
// what "Match intro" plays for each intro (the titles those intros always had)
const BY_INTRO = { classic: 'orbit', spin: 'rise', dive: 'zoom', drone: 'lower', fade: 'elegant' };
export const titleAnimFor = (anim, intro) => (anim && anim !== 'auto' && TITLE_ANIMS.some((a) => a.id === anim) ? anim : BY_INTRO[intro] || 'swipe');

const facts = (st) => `${st.places} places · ${st.countries} ${st.countries === 1 ? 'country' : 'countries'} · ${Math.round(st.km).toLocaleString('en-US')} km`;
const shadow = (ctx, k, a = 0.55, b = 14) => { ctx.shadowColor = `rgba(0,0,0,${a})`; ctx.shadowBlur = b * k; };
// shrink the type until the title fits the frame
function fit(ctx, text, font, size, maxW) {
  ctx.font = font(size);
  const w = ctx.measureText(text).width;
  if (w > maxW) { size *= maxW / w; ctx.font = font(size); }
  return size;
}

// o: { W, H, k, title, stats, accent, tin, tout, y? }
export function drawTitleAnim(ctx, id, t, o) {
  const { tin, tout } = o;
  if (tin < 0 || t < tin || t > tout + 0.9) return;
  ctx.save();
  // Y: the title's vertical anchor (the video passes one that keeps clear of the first city)
  const oo = { ...o, Y: o.y ?? o.H * 0.47 };
  try { (DRAW[id] || DRAW.swipe)(ctx, t, oo); } finally { ctx.restore(); }
}

const DRAW = {
  // 3D: the letters sit on a ring around the globe. They swing in from the far side (small, squashed,
  // blurred), settle flat facing the camera, then keep turning and sweep past the camera on the left,
  // growing as they go. As in the reference's opening.
  orbit(ctx, t, { W, H, Y, k, title, tin, tout }) {
    const uIn = clamp01((t - tin) / 0.7), uOut = clamp01((t - tout) / 0.55);
    const a = smooth((t - tin) / 0.12) * (1 - smooth((t - tout - 0.3) / 0.25));
    if (a <= 0.003) return;
    const R = 0.62 * W, F = 1.5 * W; // ring radius, camera distance
    // ring angle (+ = round to the right / far side), with a slow drift while it holds
    const hold = clamp01((t - tin - 0.7) / Math.max(0.2, tout - tin - 0.7));
    const theta = 1.15 * Math.pow(1 - uIn, 2.2) + 0.05 * (0.5 - hold) * uIn - 1.0 * Math.pow(uOut, 1.8);
    // leaving, it also comes toward the camera: everything grows round the centre
    const grow = 1 + 1.5 * Math.pow(uOut, 2);
    // curvature: wrapped round the globe while arriving, almost flat while it holds, bending toward
    // the camera as it leaves (so the exit grows, the way it flies past the viewer)
    const kappa = uOut > 0 ? 0.2 - 0.9 * smooth(uOut * 1.2) : 0.2 + 1.0 * Math.pow(1 - uIn, 1.5);
    ctx.font = `700 ${50 * k}px ${FONT}`;
    let size = 50 * k;
    const tw0 = ctx.measureText(title).width;
    if (tw0 > W * 0.86) { size *= (W * 0.86) / tw0; ctx.font = `700 ${size}px ${FONT}`; }
    const chars = [...title], widths = chars.map((c) => ctx.measureText(c).width);
    const total = widths.reduce((x, y) => x + y, 0);
    const speed = (uIn < 1 ? 1.15 * 2.2 * Math.pow(1 - uIn, 1.2) / 0.7 : 0) + 1.0 * 1.8 * Math.pow(uOut, 0.8) / 0.55;
    const blur = Math.min(14, speed * 3.2) * k;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    if (blur > 0.4) ctx.filter = `blur(${blur.toFixed(1)}px)`;
    shadow(ctx, k, 0.55, 14);
    let acc = 0;
    for (let i = 0; i < chars.length; i++) {
      const off = acc + widths[i] / 2 - total / 2; acc += widths[i];
      if (chars[i] === ' ') continue;
      const phi = theta + off / R;
      const c = Math.cos(phi);
      if (c <= 0.05) continue; // turned away round the back
      const z = kappa * R * (1 - c);
      const sp = F / Math.max(F * 0.25, F + z);
      const x = W / 2 + R * Math.sin(phi) * sp * grow;
      ctx.save();
      ctx.globalAlpha = a * clamp01((c - 0.05) / 0.35);
      ctx.translate(x, Y);
      ctx.scale(Math.max(0.05, c) * sp * grow, sp * grow);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }
  },

  // rushes in from the right with motion blur, leaves to the left
  swipe(ctx, t, { W, H, Y, k, title, tin, tout }) {
    const p = easeOutCubic((t - tin) / 0.52), q = easeInCubic((t - tout) / 0.42);
    const x = W / 2 + (1 - p) * W * 0.78 - q * W * 0.85, y = Y;
    const blur = (1 - p) * 16 * k + q * 18 * k;
    const alpha = smooth(p * 1.8) * (1 - smooth((q - 0.3) / 0.7));
    if (alpha <= 0.003) return;
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.transform((0.55 + 0.45 * p) * (1 + q * 0.55), -(1 - p) * 0.22 + q * 0.12, 0, 1 + q * 0.35, 0, 0);
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    fit(ctx, title, (s) => `700 ${s}px ${FONT}`, 50 * k, W * 0.86);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    shadow(ctx, k);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fillText(title, 0, 0);
  },

  // letters rise in one after another, then the whole line drifts up and fades
  rise(ctx, t, { W, H, Y, k, title, accent, tin, tout }) {
    const out = smooth((t - tout) / 0.5);
    if (out >= 1) return;
    const size = fit(ctx, title, (s) => `800 ${s}px ${FONT}`, 54 * k, W * 0.86);
    ctx.textBaseline = 'middle';
    const chars = [...title], total = ctx.measureText(title).width;
    const y = Y - out * 30 * k;
    shadow(ctx, k, 0.5);
    let acc = '';
    for (let i = 0; i < chars.length; i++) {
      const a = easeOutCubic((t - tin - i * 0.045) / 0.35);
      const px = W / 2 - total / 2 + ctx.measureText(acc).width;
      acc += chars[i];
      if (a <= 0) continue;
      ctx.globalAlpha = a * (1 - out);
      ctx.fillStyle = '#fff';
      ctx.fillText(chars[i], px, y + (1 - a) * 22 * k);
    }
    const bar = easeOutCubic((t - tin - 0.3) / 0.6);
    ctx.globalAlpha = (1 - out) * bar; ctx.shadowBlur = 0;
    ctx.fillStyle = accent;
    ctx.fillRect(W / 2 - 40 * k * bar, y + size * 0.72, 80 * k * bar, 5 * k);
  },

  // the title slides up out of an accent line, the trip facts follow; exits back down into it
  reveal(ctx, t, { W, H, Y, k, title, stats, accent, tin, tout }) {
    const line = easeOutCubic((t - tin) / 0.45);
    const p = easeOutCubic((t - tin - 0.18) / 0.55), q = easeInCubic((t - tout) / 0.45);
    const lineOut = easeInCubic((t - tout - 0.3) / 0.4);
    const y = Y;
    const size = fit(ctx, title, (s) => `800 ${s}px ${FONT}`, 56 * k, W * 0.84);
    const tw = Math.max(ctx.measureText(title).width, 160 * k);
    // the line
    const lw = (tw + 40 * k) * line * (1 - lineOut);
    shadow(ctx, k, 0.35, 8);
    ctx.fillStyle = accent;
    ctx.fillRect(W / 2 - lw / 2, y + 6 * k, lw, 4 * k);
    // title above it, masked by the line
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y - size * 1.6, W, size * 1.6 + 6 * k); ctx.clip();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    shadow(ctx, k);
    ctx.fillStyle = '#fff';
    ctx.fillText(title, W / 2, y - 10 * k + (1 - p) * size * 1.3 + q * size * 1.3);
    ctx.restore();
    // facts below it, dropping out of the line
    const p2 = easeOutCubic((t - tin - 0.4) / 0.5);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y + 10 * k, W, 60 * k); ctx.clip();
    ctx.font = `600 ${20 * k}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.globalAlpha = 0.9;
    shadow(ctx, k, 0.5, 8);
    ctx.fillStyle = '#fff';
    ctx.fillText(facts(stats), W / 2, y + 22 * k - (1 - p2) * 40 * k - q * 40 * k);
    ctx.restore();
  },

  // airport departures board: each letter flips through the alphabet and settles
  flap(ctx, t, { W, H, Y, k, title, accent, tin, tout }) {
    const q = smooth((t - tout) / 0.45);
    if (q >= 1) return;
    const text = title.toLocaleUpperCase(), chars = [...text];
    const n = chars.length;
    const cell = Math.min(46 * k, (W * 0.9) / Math.max(1, n) / 1.08), gap = cell * 0.08;
    const ch = cell * 1.42, x0 = W / 2 - (n * (cell + gap) - gap) / 2, y = Y - ch / 2;
    const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    ctx.globalAlpha = 1 - q;
    ctx.font = `700 ${cell * 0.82}px ${MONO}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const start = tin + i * 0.028, settle = start + 0.34 + (i % 3) * 0.05;
      const shown = t >= start ? smooth((t - start) / 0.12) : 0;
      if (shown <= 0) continue;
      const x = x0 + i * (cell + gap);
      const yy = y + q * 20 * k;
      // tile
      ctx.globalAlpha = (1 - q) * shown;
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 3 * k;
      ctx.fillStyle = '#12161d';
      roundRect(ctx, x, yy, cell, ch, 5 * k); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0;
      // letter: random while flipping, then the real one
      const done = t >= settle, c = chars[i];
      const glyph = c === ' ' ? '' : done ? c : ABC[Math.floor((t * 30 + i * 7) % ABC.length)];
      const flip = done ? 1 : 0.55 + 0.45 * Math.abs(Math.cos((t * 30 + i) * Math.PI));
      ctx.save();
      ctx.translate(x + cell / 2, yy + ch / 2); ctx.scale(1, flip);
      ctx.fillStyle = done ? '#fff' : '#cfd6e2';
      ctx.fillText(glyph, 0, 1 * k);
      ctx.restore();
      // split line and an accent flash as each tile settles
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(x, yy + ch / 2 - 0.8 * k, cell, 1.6 * k);
      const fl = 1 - clamp01((t - settle) / 0.25);
      if (done && fl > 0) { ctx.globalAlpha = (1 - q) * fl * 0.6; ctx.fillStyle = accent; roundRect(ctx, x, yy, cell, ch, 5 * k); ctx.fill(); }
    }
  },

  // a passport stamp thuds down, slightly rotated, with a ring of ink
  stamp(ctx, t, { W, H, Y, k, title, stats, accent, tin, tout }) {
    const u = clamp01((t - tin) / 0.32);
    const s = u < 1 ? 2.4 - 1.4 * easeInCubic(u) : 1 + 0.06 * Math.sin(clamp01((t - tin - 0.32) / 0.25) * Math.PI) * (1 - clamp01((t - tin - 0.32) / 0.25));
    const a = smooth(u * 2) * (1 - smooth((t - tout) / 0.5));
    if (a <= 0.003) return;
    ctx.globalAlpha = a;
    ctx.translate(W / 2, Y);
    ctx.rotate(-0.07);
    ctx.scale(s, s);
    const size = fit(ctx, title.toLocaleUpperCase(), (z) => `900 ${z}px ${FONT}`, 44 * k, W * 0.66);
    const tw = ctx.measureText(title.toLocaleUpperCase()).width;
    const bw = tw + 56 * k, bh = size * 2.3;
    shadow(ctx, k, 0.5, 12);
    // double border
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4.5 * k;
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 12 * k); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.6 * k;
    roundRect(ctx, -bw / 2 + 7 * k, -bh / 2 + 7 * k, bw - 14 * k, bh - 14 * k, 7 * k); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(title.toLocaleUpperCase(), 0, -size * 0.12);
    // small caps line inside the stamp
    ctx.font = `700 ${13 * k}px ${FONT}`; ctx.letterSpacing = `${3 * k}px`;
    ctx.fillStyle = accent === '#1557FF' ? '#8fb4ff' : accent;
    ctx.fillText(`${stats.countries} ${stats.countries === 1 ? 'COUNTRY' : 'COUNTRIES'} · ${stats.places} PLACES`, 1.5 * k, size * 0.68);
    // ink splash ring on impact
    const r = clamp01((t - tin - 0.3) / 0.45);
    if (r > 0 && r < 1) {
      ctx.globalAlpha = a * (1 - r) * 0.7; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * k * (1 - r);
      roundRect(ctx, -bw / 2 - r * 30 * k, -bh / 2 - r * 30 * k, bw + r * 60 * k, bh + r * 60 * k, 16 * k); ctx.stroke();
    }
  },

  // a little plane flies across on a dashed path; the title is revealed in its wake
  route(ctx, t, { W, H, Y, k, title, accent, tin, tout }) {
    const u = clamp01((t - tin) / 0.9), e = 0.5 - 0.5 * Math.cos(u * Math.PI);
    const q = easeInCubic((t - tout) / 0.45);
    const y = Y;
    const size = fit(ctx, title, (s) => `800 ${s}px ${FONT}`, 52 * k, W * 0.8);
    const tw = ctx.measureText(title).width;
    const x0 = W / 2 - tw / 2 - 40 * k, x1 = W / 2 + tw / 2 + 40 * k;
    const px = x0 + (x1 - x0) * e;
    const arc = (x) => y + size * 0.85 - Math.sin(clamp01((x - x0) / (x1 - x0)) * Math.PI) * 18 * k;
    ctx.globalAlpha = 1 - q;
    // dashed trail
    ctx.setLineDash([7 * k, 7 * k]); ctx.lineWidth = 3 * k; ctx.lineCap = 'round';
    ctx.strokeStyle = accent; shadow(ctx, k, 0.4, 6);
    ctx.beginPath();
    for (let x = x0; x <= px; x += 4 * k) x === x0 ? ctx.moveTo(x, arc(x)) : ctx.lineTo(x, arc(x));
    ctx.stroke(); ctx.setLineDash([]);
    // title, revealed up to the plane with a soft edge
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, Math.max(0, px - 30 * k), H); ctx.clip();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    shadow(ctx, k);
    ctx.fillStyle = '#fff';
    ctx.fillText(title, W / 2, y + q * -20 * k);
    ctx.restore();
    // the plane
    if (u < 1 || q > 0) {
      const pa = u < 1 ? 1 : 1 - smooth((t - tin - 0.9) / 0.2);
      if (pa > 0) {
        const dy = arc(px + 1) - arc(px);
        ctx.save(); ctx.globalAlpha = (1 - q) * pa;
        ctx.translate(px, arc(px)); ctx.rotate(Math.atan2(dy, 1)); ctx.scale(k * 1.3, k * 1.3);
        shadow(ctx, 1, 0.45, 6);
        ctx.fillStyle = '#fff'; ctx.fill(PLANE);
        ctx.restore();
      }
    }
  },

  // very wide, soft and blurred, tightening into sharp type; a thin line of facts below
  cinema(ctx, t, { W, H, Y, k, title, stats, tin, tout }) {
    const p = easeOutCubic((t - tin) / 1.1), q = smooth((t - tout) / 0.7);
    const a = smooth(p * 1.4) * (1 - q);
    if (a <= 0.003) return;
    const text = title.toLocaleUpperCase();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const ls = (0.9 - 0.6 * p + 0.25 * q) * 20 * k;
    ctx.letterSpacing = `${ls}px`;
    fit(ctx, text, (s) => `300 ${s}px ${FONT}`, 50 * k, W * 0.88);
    const blur = (1 - p) * 12 * k + q * 8 * k;
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    shadow(ctx, k, 0.6, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, W / 2 + ls / 2, Y);
    ctx.filter = 'none';
    const p2 = smooth((t - tin - 0.55) / 0.6);
    ctx.globalAlpha = a * p2 * 0.85;
    ctx.letterSpacing = `${6 * k}px`;
    ctx.font = `600 ${14 * k}px ${FONT}`;
    ctx.fillText(facts(stats).toLocaleUpperCase(), W / 2 + 3 * k, Y + 46 * k);
  },

  // light blooms behind the title, which brightens in; the glow lingers, then everything dims
  glow(ctx, t, { W, H, Y, k, title, accent, tin, tout }) {
    const p = smooth((t - tin) / 0.75), q = smooth((t - tout) / 0.6);
    const a = p * (1 - q);
    if (a <= 0.003) return;
    const y = Y;
    fit(ctx, title, (s) => `800 ${s}px ${FONT}`, 56 * k, W * 0.84);
    const tw = ctx.measureText(title).width;
    // bloom
    const bl = easeOutCubic((t - tin) / 0.9);
    ctx.save(); ctx.translate(W / 2, y); ctx.scale(1, 0.32);
    const R = (tw * 0.55 + 60 * k) * (0.6 + 0.4 * bl);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, hexA(accent, 0.55 * a)); g.addColorStop(1, hexA(accent, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = a;
    ctx.shadowColor = hexA(accent, 0.9); ctx.shadowBlur = (26 - 12 * p) * k;
    ctx.fillStyle = '#fff';
    ctx.fillText(title, W / 2, y + (1 - p) * 8 * k);
    ctx.shadowColor = 'rgba(255,255,255,.7)'; ctx.shadowBlur = 6 * k;
    ctx.fillText(title, W / 2, y + (1 - p) * 8 * k);
  },

  // giant, widely-spaced title that tightens as it lands, then flies past the camera
  zoom(ctx, t, { W, H, Y, k, title, tin, tout }) {
    const p = easeOutCubic((t - tin) / 0.9), q = easeInCubic((t - tout) / 0.5);
    const a = smooth(p * 1.6) * (1 - q);
    if (a <= 0.003) return;
    ctx.globalAlpha = a;
    ctx.translate(W / 2, Y);
    const sc = (1.9 - 0.9 * p) * (1 + q * 2.2);
    ctx.scale(sc, sc);
    if (q > 0.02) ctx.filter = `blur(${q * 10 * k}px)`;
    const text = title.toLocaleUpperCase();
    ctx.letterSpacing = `${(0.5 - 0.38 * p) * 46 * k}px`;
    fit(ctx, text, (s) => `900 ${s}px ${FONT}`, 46 * k, (W * 0.8) / 1.0);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    shadow(ctx, k, 0.6, 18);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, 0, 0);
  },

  // broadcast-style lower third: accent bar, title, and a line of trip facts
  lower(ctx, t, { W, H, Y, k, title, stats, accent, tin, tout }) {
    const p = easeOutCubic((t - tin) / 0.6), q = easeInCubic((t - tout) / 0.45);
    if (p <= 0 || q >= 1) return;
    const x0 = 64 * k, y = H * 0.8;
    ctx.globalAlpha = 1 - q;
    ctx.fillStyle = accent;
    const barH = 96 * k * p;
    ctx.fillRect(x0 - q * 40 * k, y - barH / 2, 7 * k, barH);
    ctx.beginPath(); ctx.rect(x0 + 14 * k, y - 70 * k, W, 140 * k); ctx.clip();
    shadow(ctx, k, 0.55, 12);
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
    fit(ctx, title, (s) => `800 ${s}px ${FONT}`, 52 * k, W - x0 - 60 * k);
    ctx.fillText(title, x0 + 26 * k - (1 - p) * 260 * k - q * 60 * k, y + 6 * k);
    const p2 = easeOutCubic((t - tin - 0.25) / 0.6);
    ctx.globalAlpha = (1 - q) * p2 * 0.9;
    ctx.font = `600 ${22 * k}px ${FONT}`;
    ctx.fillText(facts(stats), x0 + 28 * k - (1 - p2) * 200 * k - q * 60 * k, y + 42 * k);
  },

  // serif title between two thin rules, fading gently
  elegant(ctx, t, { W, H, Y, k, title, stats, tin, tout }) {
    const a = smooth((t - tin) / 0.7) * (1 - smooth((t - tout) / 0.7));
    if (a <= 0.003) return;
    ctx.globalAlpha = a;
    const y = Y;
    fit(ctx, title, (s) => `700 ${s}px ${SERIF}`, 58 * k, W * 0.62);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    shadow(ctx, k, 0.6, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(title, W / 2, y);
    const tw = ctx.measureText(title).width;
    const grow = easeOutCubic((t - tin - 0.2) / 0.9);
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const L = 70 * k * grow, gap = 26 * k;
    ctx.fillRect(W / 2 - tw / 2 - gap - L, y, L, 1.6 * k);
    ctx.fillRect(W / 2 + tw / 2 + gap, y, L, 1.6 * k);
    ctx.font = `600 ${17 * k}px ${FONT}`;
    ctx.letterSpacing = `${5 * k}px`;
    ctx.globalAlpha = a * 0.8 * grow;
    ctx.fillText(`${stats.countries} ${stats.countries === 1 ? 'COUNTRY' : 'COUNTRIES'} · ${stats.places} PLACES`, W / 2 + 2.5 * k, y + 58 * k);
  },
};

const PLANE = new Path2D('M14 0 L4 -1.6 L-1 -11 L-3.4 -11 L-0.6 -1.6 L-8 -1.4 L-10.4 -5 L-12 -5 L-10.6 0 L-12 5 L-10.4 5 L-8 1.4 L-0.6 1.6 L-3.4 11 L-1 11 L4 1.6 Z');
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function hexA(hex, a) {
  const n = parseInt((hex || '#1557FF').slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
