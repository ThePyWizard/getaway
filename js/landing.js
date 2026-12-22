// Landing page: rotating route globe behind the hero, place ticker, typing demo, lazy videos, reveals.
import { Globe2D, loadWorld, ROUTE_PALETTE } from './globe2d.js';
import { recapSample } from './sample-recap.js';

const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// nav background once scrolled
const nav = $('nav');
const onScroll = () => nav.classList.toggle('scrolled', scrollY > 20);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// hero globe: slowly turning, flight arcs drawing one after another
(async () => {
  const cv = $('heroGlobe');
  const world = await loadWorld();
  const dpr = Math.min(2, devicePixelRatio || 1);
  const size = () => { const r = cv.getBoundingClientRect(); cv.width = r.width * dpr; cv.height = r.height * dpr; };
  size(); addEventListener('resize', size);
  const gl = new Globe2D(cv);
  gl.lat0 = 22; gl.zoom = 1;
  const stops = recapSample().stops;
  const legs = stops.slice(1).map((b, i) => ({ a: stops[i], b, color: ROUTE_PALETTE[i % ROUTE_PALETTE.length] }));
  const per = 1.1, cycle = legs.length * per + 3;
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(cv);
  const t0 = performance.now();
  const frame = (now) => {
    const t = reduce ? cycle - 1 : (now - t0) / 1000;
    if (visible) {
      const k = t % cycle;
      gl.lon0 = 70 - t * 4;
      const shown = legs.map((l, i) => ({ ...l, progress: Math.max(0, Math.min(1, (k - i * per) / per)) })).filter((l) => l.progress > 0);
      gl.draw(world, { stops: stops.filter((_, i) => i === 0 || k > (i - 1) * per + per), legs: shown, land: '#22324a', landEdge: 'rgba(160,190,255,.14)', ocean: ['#0f2552', '#070f22'] });
    }
    if (!reduce) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();

// ticker of example routes
const ROUTES = [
  ['Lisbon', 'Porto', 'Madrid'], ['Manila', 'Cebu', 'Siargao'], ['Tokyo', 'Kyoto', 'Osaka'], ['Cape Town', 'Garden Route', 'Durban'],
  ['Reykjavík', 'Vík', 'Höfn'], ['Bangkok', 'Chiang Mai', 'Phuket'], ['Denver', 'Moab', 'Las Vegas'], ['Bali', 'Lombok', 'Flores'],
];
const html = ROUTES.map((r) => `<span>${r.map((p) => `<b>${p}</b>`).join('<i>→</i>')}</span>`).join('');
$('ticker').innerHTML = html + html;

// typing demo in step 1
(() => {
  const el = $('typed'); const lines = ['Lisbon to Porto to Madrid', 'Manila → Cebu → Siargao', 'Road trip Denver, Moab, Las Vegas'];
  let li = 0, ci = 0, dir = 1;
  const tick = () => {
    const s = lines[li];
    ci += dir; el.textContent = s.slice(0, ci);
    if (ci >= s.length) { dir = -1; return setTimeout(tick, 1600); }
    if (ci <= 0) { dir = 1; li = (li + 1) % lines.length; return setTimeout(tick, 400); }
    setTimeout(tick, dir > 0 ? 55 : 22);
  };
  if (reduce) el.textContent = lines[0]; else tick();
})();

// reveal on scroll + play videos only while visible
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
const vio = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const v = e.target;
    if (e.isIntersecting) { if (v.dataset.src && !v.src) v.src = v.dataset.src; if (!reduce) v.play().catch(() => {}); }
    else v.pause();
  }
}, { rootMargin: '200px' });
document.querySelectorAll('video').forEach((v) => vio.observe(v));

// final CTA: hand the typed trip to the projects page
$('finalForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('finalInput').value.trim();
  location.href = q ? `home.html?trip=${encodeURIComponent(q)}` : 'home.html?new';
});
