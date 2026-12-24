// End screens: the trip totals shown over the final map (km travelled, countries, places...).
// Each style draws itself from u = seconds since the stats start (some begin a little before).
// `settle(stats)` is when it is fully shown: the timeline holds the screen until then plus a short
// read, and the "Made with Getaway" sting follows straight after.
const FONT = '"Inter", "SF Pro Display", -apple-system, "Helvetica Neue", Arial, sans-serif';

export const END_STATS = [
  { id: 'auto', name: 'Match style', blurb: 'Row for Recap, distance for Journey', settle: () => 1.3 },
  { id: 'row', name: 'Stat row', blurb: 'Places, trips, countries, km', settle: () => 0.9 },
  { id: 'total', name: 'Distance', blurb: 'One big kilometre total', settle: () => 0.5 },
  { id: 'odometer', name: 'Odometer', blurb: 'Rolling digits count the km', settle: () => 2.0 },
  { id: 'card', name: 'Glass card', blurb: 'Title and totals on a card', settle: () => 1.7 },
  { id: 'ticket', name: 'Boarding pass', blurb: 'From → to on a ticket', settle: () => 1.8 },
  { id: 'stack', name: 'Big numbers', blurb: 'Bold stacked totals slide in', settle: () => 1.6 },
  { id: 'stamp', name: 'Passport stamp', blurb: 'Stamped on with a thud', settle: () => 1.5 },
  { id: 'minimal', name: 'One line', blurb: 'Quiet sentence, accent underline', settle: () => 1.3 },
  { id: 'countries', name: 'Country list', blurb: 'Every country ticked off', settle: (st) => 0.5 + Math.min(6, Math.max(1, (st.countryNames || []).length)) * 0.2 + 0.9 },
];
export const endStatsFor = (id, journey) => (id && id !== 'auto' && END_STATS.some((e) => e.id === id) ? id : journey ? 'total' : 'row');
export const endStatsSettle = (id, journey, stats) => END_STATS.find((e) => e.id === endStatsFor(id, journey)).settle(stats);

const c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (u, a, b) => c01((u - a) / (b - a));
const smooth = (x) => { x = c01(x); return x * x * (3 - 2 * x); };
const outCubic = (x) => 1 - Math.pow(1 - c01(x), 3);
const outBack = (x, s = 1.7) => { x = c01(x); return 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const plural = (n, one, many) => `${n === 1 ? one : many}`;
const spacing = (ctx, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`; };
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fitFont(ctx, text, weight, size, maxW) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) { size *= maxW / w; ctx.font = `${weight} ${size}px ${FONT}`; }
  return size;
}
// text along a circle, centred on angle a0 (top: reads clockwise; bottom: reads counter-clockwise)
function arcText(ctx, text, cx, cy, r, a0, bottom) {
  const ws = [...text].map((ch) => ctx.measureText(ch).width);
  const total = ws.reduce((s, w) => s + w, 0) / r;
  let a = bottom ? a0 + total / 2 : a0 - total / 2;
  [...text].forEach((ch, i) => {
    const da = ws[i] / r;
    a += bottom ? -da / 2 : da / 2;
    ctx.save();
    ctx.translate(cx + r * Math.cos(a), cy + r * Math.sin(a));
    ctx.rotate(bottom ? a - Math.PI / 2 : a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    a += bottom ? -da / 2 : da / 2;
  });
}

// o: { W, H, k, stats, title, accent, ink, halo, top (keep to the top of the frame), journey }
export function drawEndStats(ctx, id, u, o) {
  const fn = STYLES[endStatsFor(id, o.journey)];
  if (!fn) return;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  fn(ctx, u, { ink: '#fff', halo: (a) => `rgba(0,0,0,${a})`, accent: '#1557FF', ...o });
  ctx.restore();
}

const STYLES = {
  // four columns along the bottom (the original Recap end screen)
  row(ctx, u, { W, H, k, stats, top, journey }) {
    if (u < 0) return;
    const a = smooth(u / 0.4), e = outCubic(u / 0.85);
    const cols = [[stats.places, 'PLACES', 0.158], [stats.flights, journey ? 'LEGS' : 'FLIGHTS', 0.372], [stats.countries, 'COUNTRIES', 0.585], [stats.km, 'KM', 0.8]];
    ctx.globalAlpha = a;
    const blur = (1 - a) * 7 * k;
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 10 * k;
    const off = top ? H * 0.135 - H * 0.868 : 0;
    const yN = H * 0.868 + off + (1 - a) * 18 * k, yL = H * 0.884 + off + (1 - a) * 18 * k;
    for (const [v, l, x] of cols) {
      ctx.font = `700 ${(l === 'KM' ? 54 : 68) * k}px ${FONT}`;
      ctx.fillText(fmt(v * e).replace(/,/g, '\u2009'), W * x, yN);
      ctx.font = `600 ${16 * k}px ${FONT}`; spacing(ctx, 1.6 * k);
      ctx.globalAlpha = a * 0.85;
      ctx.fillText(l, W * x, yL + 14 * k);
      spacing(ctx, 0); ctx.globalAlpha = a;
    }
  },

  // one big km total (the original Journey end screen); starts just before the stats time
  total(ctx, u, { W, H, k, stats, top, ink, halo }) {
    const s = u + 0.9;
    if (s < 0) return;
    const a = smooth(s / 0.45), e = outCubic(s / 1.3);
    ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.fillStyle = ink;
    ctx.shadowColor = halo(0.45); ctx.shadowBlur = 10 * k;
    const blur = (1 - a) * 6 * k;
    if (blur > 0.3) ctx.filter = `blur(${blur}px)`;
    const y = top ? H * 0.14 : H * 0.865;
    ctx.font = `600 ${64 * k}px ${FONT}`;
    ctx.fillText(fmt(stats.km * e).replace(/,/g, '\u2009'), W / 2, y);
    ctx.font = `600 ${15 * k}px ${FONT}`; spacing(ctx, 1.5 * k);
    ctx.globalAlpha = a * 0.8;
    ctx.fillText('KM', W / 2, y + 26 * k);
  },

  // rolling odometer wheels for the km, a line of the other totals under it
  odometer(ctx, u, { W, H, k, stats, top, accent, ink, halo }) {
    if (u < 0) return;
    const val = stats.km * outCubic(seg(u, 0.15, 1.8));
    const digits = Math.max(3, String(Math.round(stats.km)).length);
    const bw = 62 * k, bh = 92 * k, gap = 8 * k, tw = digits * bw + (digits - 1) * gap;
    const cy = top ? H * 0.17 : H * 0.79;
    const x0 = W / 2 - tw / 2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < digits; i++) {
      const p = digits - 1 - i; // place value
      const pop = outBack(seg(u, i * 0.05, i * 0.05 + 0.4));
      if (pop <= 0) continue;
      const x = x0 + i * (bw + gap), yb = cy - bh / 2;
      ctx.save();
      ctx.globalAlpha = c01(pop);
      ctx.translate(x + bw / 2, cy); ctx.scale(1, pop); ctx.translate(-(x + bw / 2), -cy);
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 16 * k; ctx.shadowOffsetY = 5 * k;
      const g = ctx.createLinearGradient(0, yb, 0, yb + bh);
      g.addColorStop(0, '#1a1f29'); g.addColorStop(0.5, '#2a303c'); g.addColorStop(1, '#141820');
      ctx.fillStyle = g; rrect(ctx, x, yb, bw, bh, 10 * k); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.save(); rrect(ctx, x, yb, bw, bh, 10 * k); ctx.clip();
      // the units wheel rolls continuously; a higher wheel turns only while the one below carries
      const P10 = Math.pow(10, p), low = val % P10;
      const d = Math.floor(val / P10) % 10, f = p === 0 ? val - Math.floor(val) : Math.max(0, low - (P10 - 1));
      ctx.font = `700 ${58 * k}px ${FONT}`;
      const lead = p > 0 && val < Math.pow(10, p) - 0.5; // leading zeros stay dim
      ctx.fillStyle = lead ? 'rgba(255,255,255,0.18)' : '#fff';
      ctx.fillText(String(d), x + bw / 2, cy - f * bh + 3 * k);
      ctx.fillText(String((d + 1) % 10), x + bw / 2, cy + (1 - f) * bh + 3 * k);
      const sh = ctx.createLinearGradient(0, yb, 0, yb + bh);
      sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.28, 'rgba(0,0,0,0)'); sh.addColorStop(0.72, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = sh; ctx.fillRect(x, yb, bw, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, cy - 0.6 * k, bw, 1.2 * k);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.2 * k; rrect(ctx, x, yb, bw, bh, 10 * k); ctx.stroke();
      ctx.restore();
    }
    // unit tab on the right in the accent colour
    const ua = smooth(seg(u, 0.35, 0.7));
    ctx.globalAlpha = ua;
    ctx.fillStyle = accent; rrect(ctx, x0 + tw + 10 * k, cy - 22 * k, 58 * k, 44 * k, 9 * k); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${20 * k}px ${FONT}`;
    ctx.fillText('KM', x0 + tw + 39 * k, cy + 1 * k);
    const la = smooth(seg(u, 1.2, 1.7));
    ctx.globalAlpha = la; ctx.fillStyle = ink; ctx.shadowColor = halo(0.5); ctx.shadowBlur = 8 * k;
    ctx.font = `600 ${24 * k}px ${FONT}`; spacing(ctx, 0.4 * k);
    ctx.fillText(`${stats.countries} ${plural(stats.countries, 'country', 'countries')}  ·  ${stats.places} places`, W / 2, cy + bh / 2 + 36 * k + (1 - la) * 10 * k);
  },

  // frosted card: title, accent rule, three totals
  card(ctx, u, { W, H, k, stats, title, top, accent }) {
    if (u < 0) return;
    const rise = outBack(seg(u, 0, 0.6), 1.2), a = smooth(seg(u, 0, 0.35));
    const cw = Math.min(W * 0.84, 720 * k), ch = 292 * k;
    const cx = W / 2, cy = (top ? H * 0.2 : H * 0.76) + (1 - rise) * 50 * k;
    const x = cx - cw / 2, y = cy - ch / 2;
    ctx.globalAlpha = a;
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 34 * k; ctx.shadowOffsetY = 12 * k;
    ctx.fillStyle = 'rgba(16,20,28,0.72)'; rrect(ctx, x, y, cw, ch, 26 * k); ctx.fill();
    ctx.shadowColor = 'transparent';
    const sheen = ctx.createLinearGradient(x, y, x, y + ch);
    sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(0.4, 'rgba(255,255,255,0.02)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen; rrect(ctx, x, y, cw, ch, 26 * k); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.4 * k; rrect(ctx, x, y, cw, ch, 26 * k); ctx.stroke();
    ctx.textAlign = 'center';
    const b = smooth(seg(u, 0.2, 0.6));
    ctx.globalAlpha = a * b;
    ctx.fillStyle = accent; ctx.font = `800 ${14 * k}px ${FONT}`; spacing(ctx, 3 * k);
    ctx.fillText('TRIP COMPLETE', cx, y + 48 * k);
    spacing(ctx, 0);
    ctx.fillStyle = '#fff';
    fitFont(ctx, title || 'The journey', 800, 40 * k, cw - 70 * k);
    ctx.fillText(title || 'The journey', cx, y + 98 * k);
    const ln = outCubic(seg(u, 0.35, 0.9));
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 36 * k, y + 126 * k, cw - 72 * k, 1.2 * k);
    ctx.fillStyle = accent; ctx.fillRect(cx - (cw / 2 - 36 * k) * ln, y + 125.4 * k, (cw - 72 * k) * ln, 2.4 * k);
    const e = outCubic(seg(u, 0.45, 1.6));
    const items = [[stats.km, 'KM'], [stats.countries, plural(stats.countries, 'COUNTRY', 'COUNTRIES')], [stats.places, 'PLACES']];
    items.forEach(([v, l], i) => {
      const c = smooth(seg(u, 0.45 + i * 0.1, 0.85 + i * 0.1));
      const ix = x + cw * (i + 0.5) / 3;
      ctx.globalAlpha = a * c;
      ctx.fillStyle = '#fff'; ctx.font = `800 ${52 * k}px ${FONT}`;
      ctx.fillText(fmt(v * e), ix, y + 206 * k + (1 - c) * 10 * k);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `700 ${13 * k}px ${FONT}`; spacing(ctx, 2 * k);
      ctx.fillText(l, ix, y + 238 * k);
      spacing(ctx, 0);
      if (i) { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x + cw * i / 3, y + 160 * k, 1.2 * k, 92 * k); }
    });
  },

  // boarding pass: FROM → TO codes, the flight line drawn across, totals on a torn-off strip
  ticket(ctx, u, { W, H, k, stats, top, accent }) {
    if (u < 0) return;
    const tw = Math.min(W * 0.88, 780 * k), th = 272 * k;
    const enter = outBack(seg(u, 0, 0.7), 1.1), a = smooth(seg(u, 0, 0.3));
    const cx = W / 2, cy = (top ? H * 0.2 : H * 0.765) + (1 - enter) * H * 0.25;
    ctx.globalAlpha = a;
    ctx.translate(cx, cy); ctx.rotate((1 - enter) * -0.08 - 0.012); ctx.translate(-cx, -cy);
    const x = cx - tw / 2, y = cy - th / 2, split = y + th * 0.64, nr = 13 * k;
    // paper with two notches where it tears
    ctx.shadowColor = 'rgba(0,0,0,0.42)'; ctx.shadowBlur = 30 * k; ctx.shadowOffsetY = 12 * k;
    ctx.beginPath();
    ctx.moveTo(x + 18 * k, y); ctx.arcTo(x + tw, y, x + tw, split, 18 * k);
    ctx.lineTo(x + tw, split - nr); ctx.arc(x + tw, split, nr, -Math.PI / 2, Math.PI / 2, true);
    ctx.arcTo(x + tw, y + th, x, y + th, 18 * k); ctx.arcTo(x, y + th, x, split, 18 * k);
    ctx.lineTo(x, split + nr); ctx.arc(x, split, nr, Math.PI / 2, -Math.PI / 2, true);
    ctx.arcTo(x, y, x + tw, y, 18 * k); ctx.closePath();
    ctx.fillStyle = '#f7f8fa'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save(); ctx.clip();
    ctx.fillStyle = accent; ctx.fillRect(x, y, tw, 10 * k);
    ctx.restore();
    ctx.strokeStyle = 'rgba(20,24,34,0.25)'; ctx.lineWidth = 2 * k; ctx.setLineDash([7 * k, 7 * k]);
    ctx.beginPath(); ctx.moveTo(x + nr + 8 * k, split); ctx.lineTo(x + tw - nr - 8 * k, split); ctx.stroke(); ctx.setLineDash([]);
    const code = (s) => (s || '').normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || '---';
    const from = stats.from || 'Start', to = stats.to || 'Finish';
    const side = (label, name, xx, align) => {
      ctx.textAlign = align;
      ctx.fillStyle = 'rgba(20,24,34,0.5)'; ctx.font = `700 ${13 * k}px ${FONT}`; spacing(ctx, 2 * k);
      ctx.fillText(label, xx, y + 52 * k);
      spacing(ctx, 0);
      ctx.fillStyle = '#121722'; ctx.font = `800 ${66 * k}px ${FONT}`;
      ctx.fillText(code(name), xx, y + 120 * k);
      ctx.fillStyle = 'rgba(20,24,34,0.65)';
      fitFont(ctx, name, 600, 17 * k, tw * 0.3);
      ctx.fillText(name, xx, y + 150 * k);
    };
    side('FROM', from, x + 40 * k, 'left');
    side('TO', to, x + tw - 40 * k, 'right');
    // the route between the codes, drawn with a plane at its head
    const lx0 = x + tw * 0.34, lx1 = x + tw * 0.66, ly = y + 98 * k;
    const dr = outCubic(seg(u, 0.35, 1.2));
    ctx.strokeStyle = accent; ctx.lineWidth = 3 * k; ctx.lineCap = 'round'; ctx.setLineDash([2 * k, 9 * k]);
    ctx.beginPath(); ctx.moveTo(lx0, ly);
    const N = 24;
    for (let i = 1; i <= N * dr; i++) { const s = i / N; ctx.lineTo(lx0 + (lx1 - lx0) * s, ly - Math.sin(s * Math.PI) * 26 * k); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(lx0, ly, 5 * k, 0, Math.PI * 2); ctx.fill();
    if (dr >= 1) { ctx.beginPath(); ctx.arc(lx1, ly, 5 * k, 0, Math.PI * 2); ctx.fill(); }
    const px = lx0 + (lx1 - lx0) * dr, py = ly - Math.sin(dr * Math.PI) * 26 * k, ang = Math.atan2(-Math.cos(dr * Math.PI) * 26 * k * Math.PI, lx1 - lx0);
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.fillStyle = accent; ctx.font = `${24 * k}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // plane silhouette
    ctx.beginPath();
    ctx.moveTo(13 * k, 0); ctx.lineTo(4 * k, -2.4 * k); ctx.lineTo(-3 * k, -11 * k); ctx.lineTo(-7 * k, -11 * k); ctx.lineTo(-3 * k, -2.4 * k);
    ctx.lineTo(-9 * k, -2 * k); ctx.lineTo(-12 * k, -6 * k); ctx.lineTo(-14 * k, -6 * k); ctx.lineTo(-12 * k, 0);
    ctx.lineTo(-14 * k, 6 * k); ctx.lineTo(-12 * k, 6 * k); ctx.lineTo(-9 * k, 2 * k); ctx.lineTo(-3 * k, 2.4 * k);
    ctx.lineTo(-7 * k, 11 * k); ctx.lineTo(-3 * k, 11 * k); ctx.lineTo(4 * k, 2.4 * k); ctx.closePath(); ctx.fill();
    ctx.restore();
    // stub: totals
    const e = outCubic(seg(u, 0.6, 1.7));
    const items = [['DISTANCE', `${fmt(stats.km * e)} km`], ['COUNTRIES', fmt(stats.countries * e)], ['STOPS', fmt(stats.places * e)]];
    items.forEach(([l, v], i) => {
      const ix = x + 40 * k + i * (tw - 80 * k) / 3;
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(20,24,34,0.5)'; ctx.font = `700 ${12 * k}px ${FONT}`; spacing(ctx, 2 * k);
      ctx.fillText(l, ix, split + 36 * k);
      spacing(ctx, 0);
      ctx.fillStyle = '#121722'; ctx.font = `800 ${30 * k}px ${FONT}`;
      ctx.fillText(v, ix, split + 72 * k);
    });
  },

  // big bold numbers stacked on the left, each sliding in after the last
  stack(ctx, u, { W, H, k, stats, top, accent, ink, halo }) {
    if (u < 0) return;
    const lines = [[stats.km, 'km travelled'], [stats.countries, plural(stats.countries, 'country', 'countries')], [stats.places, 'places']];
    const lh = 104 * k, x = W * 0.08;
    let y = top ? H * 0.1 + 86 * k : H * 0.93 - (lines.length - 1) * lh;
    ctx.textAlign = 'left';
    lines.forEach(([v, l], i) => {
      const s = seg(u, i * 0.22, i * 0.22 + 0.55), a = smooth(s), e = outCubic(seg(u, i * 0.22, i * 0.22 + 1.1));
      if (a <= 0) { y += lh; return; }
      const dx = (1 - outCubic(s)) * -60 * k;
      ctx.globalAlpha = a;
      ctx.fillStyle = accent; ctx.fillRect(x + dx, y - 74 * k, 7 * k, 80 * k);
      ctx.fillStyle = ink; ctx.shadowColor = halo(0.5); ctx.shadowBlur = 12 * k;
      ctx.font = `900 ${96 * k}px ${FONT}`;
      const num = fmt(v * e);
      ctx.fillText(num, x + 26 * k + dx, y);
      const nw = ctx.measureText(fmt(v)).width;
      ctx.font = `600 ${30 * k}px ${FONT}`;
      ctx.globalAlpha = a * 0.88;
      ctx.fillText(l, x + 26 * k + nw + 18 * k + dx, y);
      ctx.shadowColor = 'transparent';
      y += lh;
    });
  },

  // round passport stamp, slammed on, km in the middle, countries around the rim
  stamp(ctx, u, { W, H, k, stats, top, accent }) {
    if (u < 0) return;
    const hit = 0.32;
    const sc = u < hit ? 2.4 - 1.4 * Math.pow(u / hit, 2) : 1 + 0.05 * Math.exp(-(u - hit) * 9) * Math.cos((u - hit) * 30);
    const a = smooth(u / 0.18);
    const r = Math.min(170 * k, W * 0.34);
    const cx = W / 2, cy = top ? H * 0.06 + r + 20 * k : H * 0.93 - r - 10 * k;
    const shake = u > hit && u < hit + 0.25 ? Math.sin(u * 90) * 3 * k * (1 - (u - hit) / 0.25) : 0;
    ctx.globalAlpha = a;
    ctx.translate(cx + shake, cy); ctx.rotate(-0.12 + 0.04 * smooth((u - hit) / 0.5)); ctx.scale(sc, sc);
    // paper disc so it reads on any map, ink rings
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k;
    ctx.fillStyle = 'rgba(250,248,242,0.94)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = accent; ctx.fillStyle = accent;
    ctx.lineWidth = 6 * k; ctx.beginPath(); ctx.arc(0, 0, r - 10 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.arc(0, 0, r - 54 * k, 0, Math.PI * 2); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const names = (stats.countryNames || []).map((n) => n.toUpperCase());
    let rim = names.length ? names.join(' · ') : 'AROUND THE WORLD';
    ctx.font = `800 ${17 * k}px ${FONT}`;
    const maxRim = Math.PI * (r - 32 * k) * 0.92;
    while (ctx.measureText(rim).width > maxRim && rim.includes(' · ')) rim = rim.slice(0, rim.lastIndexOf(' · ')) + ' +';
    arcText(ctx, rim, 0, 0, r - 32 * k, -Math.PI / 2, false);
    arcText(ctx, `${stats.places} PLACES  ★  ${stats.countries} ${plural(stats.countries, 'COUNTRY', 'COUNTRIES')}`, 0, 0, r - 32 * k, Math.PI / 2, true);
    const e = outCubic(seg(u, hit, hit + 1.1));
    fitFont(ctx, fmt(stats.km), 900, 64 * k, (r - 64 * k) * 1.8);
    ctx.fillText(fmt(stats.km * e), 0, -6 * k);
    ctx.font = `800 ${18 * k}px ${FONT}`; spacing(ctx, 4 * k);
    ctx.fillText('KM TRAVELLED', 0, 40 * k);
    spacing(ctx, 0);
    // worn ink: a few paper-coloured specks knocked out of the print
    ctx.fillStyle = 'rgba(250,248,242,0.9)';
    for (let i = 0; i < 26; i++) {
      const t = i * 2.399, rr = (r - 8 * k) * Math.sqrt(((i * 37) % 26) / 26);
      ctx.beginPath(); ctx.arc(Math.cos(t) * rr, Math.sin(t) * rr, (1 + (i % 3)) * k, 0, Math.PI * 2); ctx.fill();
    }
  },

  // a single quiet sentence with an accent underline sweeping in
  minimal(ctx, u, { W, H, k, stats, top, accent, ink, halo }) {
    if (u < 0) return;
    const a = smooth(seg(u, 0, 0.45)), e = outCubic(seg(u, 0, 1.1));
    const parts = [[stats.km, ' km'], [stats.countries, ` ${plural(stats.countries, 'country', 'countries')}`], [stats.places, ' places']];
    const y = top ? H * 0.12 : H * 0.88;
    ctx.font = `600 ${40 * k}px ${FONT}`;
    const full = parts.map(([v, l]) => fmt(v) + l).join('   ·   ');
    let size = 40 * k;
    const fw = ctx.measureText(full).width;
    if (fw > W * 0.9) { size *= (W * 0.9) / fw; ctx.font = `600 ${size}px ${FONT}`; }
    const totalW = ctx.measureText(full).width;
    let x = W / 2 - totalW / 2;
    ctx.textAlign = 'left'; ctx.fillStyle = ink; ctx.shadowColor = halo(0.5); ctx.shadowBlur = 10 * k;
    parts.forEach(([v, l], i) => {
      const pa = smooth(seg(u, i * 0.12, i * 0.12 + 0.45));
      ctx.globalAlpha = pa;
      ctx.font = `800 ${size}px ${FONT}`;
      const nw = ctx.measureText(fmt(v)).width;
      ctx.fillText(fmt(v * e), x + (nw - ctx.measureText(fmt(v * e)).width), y + (1 - pa) * 12 * k);
      ctx.font = `500 ${size}px ${FONT}`;
      ctx.fillText(l, x + nw, y + (1 - pa) * 12 * k);
      x += ctx.measureText(l).width + nw;
      if (i < parts.length - 1) { ctx.globalAlpha = pa * 0.5; ctx.font = `500 ${size}px ${FONT}`; ctx.fillText('   ·   ', x, y); x += ctx.measureText('   ·   ').width; }
    });
    ctx.shadowColor = 'transparent';
    const sw = outCubic(seg(u, 0.25, 1.0));
    ctx.globalAlpha = a;
    ctx.fillStyle = accent; ctx.fillRect(W / 2 - totalW / 2, y + 18 * k, totalW * sw, 4 * k);
  },

  // the countries visited, ticked off one by one, total km beneath
  countries(ctx, u, { W, H, k, stats, top, accent, ink, halo }) {
    if (u < 0) return;
    const all = stats.countryNames && stats.countryNames.length ? stats.countryNames : ['Your trip'];
    const shown = all.slice(0, all.length > 6 ? 5 : 6);
    const more = all.length - shown.length;
    const rows = shown.length + (more > 0 ? 1 : 0);
    const lh = 50 * k, blockH = rows * lh + 92 * k;
    let y = top ? H * 0.08 + 40 * k : H * 0.94 - blockH + 30 * k;
    const head = smooth(seg(u, 0, 0.35));
    ctx.textAlign = 'center'; ctx.fillStyle = ink; ctx.shadowColor = halo(0.5); ctx.shadowBlur = 10 * k;
    ctx.globalAlpha = head * 0.8; ctx.font = `800 ${15 * k}px ${FONT}`; spacing(ctx, 3 * k);
    ctx.fillText(`${stats.countries} ${plural(stats.countries, 'COUNTRY', 'COUNTRIES')} VISITED`, W / 2, y);
    spacing(ctx, 0);
    y += 46 * k;
    const items = shown.map((n) => [n, true]);
    if (more > 0) items.push([`+ ${more} more`, false]);
    items.forEach(([name, tick], i) => {
      const s = seg(u, 0.3 + i * 0.2, 0.3 + i * 0.2 + 0.4), a = smooth(s);
      if (a > 0) {
        ctx.font = `700 ${34 * k}px ${FONT}`;
        const tw = ctx.measureText(name).width, bx = W / 2 - (tw + 46 * k) / 2;
        ctx.globalAlpha = a;
        ctx.shadowColor = halo(0.5); ctx.fillStyle = ink; ctx.textAlign = 'left';
        ctx.fillText(name, bx + 46 * k + (1 - a) * 14 * k, y);
        ctx.shadowColor = 'transparent';
        if (tick) {
          const pop = outBack(seg(u, 0.4 + i * 0.2, 0.4 + i * 0.2 + 0.35), 2.2);
          ctx.save(); ctx.translate(bx + 15 * k, y - 11 * k); ctx.scale(pop, pop);
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 15 * k, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.2 * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(-6 * k, 0.5 * k); ctx.lineTo(-1.5 * k, 5 * k); ctx.lineTo(7 * k, -5 * k); ctx.stroke();
          ctx.restore();
        }
      }
      y += lh;
    });
    const t0 = 0.4 + items.length * 0.2, ta = smooth(seg(u, t0, t0 + 0.4)), e = outCubic(seg(u, t0, t0 + 0.9));
    ctx.globalAlpha = ta; ctx.textAlign = 'center'; ctx.fillStyle = ink; ctx.shadowColor = halo(0.5);
    ctx.fillStyle = accent; ctx.fillRect(W / 2 - 30 * k, y - 26 * k, 60 * k, 3 * k);
    ctx.fillStyle = ink; ctx.font = `600 ${24 * k}px ${FONT}`;
    ctx.fillText(`${fmt(stats.km * e)} km  ·  ${stats.places} places`, W / 2, y + 12 * k);
  },
};
