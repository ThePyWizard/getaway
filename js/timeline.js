// Builds a fully deterministic timeline from trip data.
// Timing constants were measured frame-by-frame from the reference video (30 fps, 24.2 s).
import {
  R_M, toVec, toLonLat, slerp, angleBetween, distanceKm, sphericalMean, featureContains,
  clamp, clamp01, lerp, smooth, easeInOutSine, easeInOutCubic,
} from './geo.js';
import { MODES, makePath, pathPoint, ferryCoords, straightCoords, routeKey, defaultMode, trackFor, drawnFor, voyageMode, seaChart } from './paths.js';

export const PALETTE = [
  '#5AA9FF', // light blue
  '#F28A2E', // orange
  '#3EDC84', // green
  '#7F74FF', // indigo
  '#FF5FA2', // pink
  '#3FD8D2', // cyan
  '#FF5C5C', // red
  '#E6F06A', // lime
  '#A08CFF', // lavender
  '#F5C542', // yellow
  '#8FB8FF', // periwinkle
  '#FF9A7A', // salmon
  '#4CD964', // green 2
  '#D45CFF', // magenta
];

// Reference timings (seconds)
export const T = {
  introZoomOut: [0.05, 1.0],
  titleIn: 0.95,
  titleOut: 2.15,
  firstCountry: 2.35,
  legStart: 3.2,
  dwell: 0.44,
  outroDelay: 0.5,
  outroMove: 1.75,
  statsDelay: 1.4,
  statsHold: 2.6,
};

// "Journey" style (second reference video, 30 fps, 145.6 s): mixed transport,
// road-following routes, one route colour, close tilted camera.
export const TJ = {
  globeHold: 0.25,
  introCountry: 1.05,
  firstCountry: 0.4,
  legStart: 1.95,
  dwell: 0.3,
  outroDelay: 0.55,
  outroMove: 2.1,
  statsDelay: 1.5,
  statsHold: 2.8,
};
import { STING_SECONDS } from './sting.js';
import { titleAnimFor } from './titles.js';
import { vehicleFor } from './vehicles.js';
import { endStatsSettle } from './endstats.js';
export const JOURNEY_COLOR = '#3D8BF7';

// ---- intros & outros ----
// An intro owns the camera from t=0 until the first leg starts (it ends exactly on the first
// leg's framing); an outro owns it from the last arrival to the end. The trip itself is unchanged.
export const INTROS = [
  { id: 'classic', name: 'Classic', blurb: 'Pull back to the globe, swoop in' },
  { id: 'spin', name: 'Globe spin', blurb: 'Earth spins round to your start' },
  { id: 'dive', name: 'Space dive', blurb: 'Plunge from deep space' },
  { id: 'drone', name: 'Drone orbit', blurb: 'Circle low over the first city' },
  { id: 'fade', name: 'Fade in', blurb: 'Out of black, elegant title' },
  { id: 'quick', name: 'Straight in', blurb: 'No intro, start flying' },
];
export const OUTROS = [
  { id: 'classic', name: 'Classic', blurb: 'Pull back, stats count up' },
  { id: 'orbit', name: 'Orbit', blurb: 'Globe keeps turning under the stats' },
  { id: 'space', name: 'Into space', blurb: 'Drift far away from Earth' },
  { id: 'tilt', name: 'Cinematic', blurb: 'Tilted horizon, slow pan' },
  { id: 'fade', name: 'Fade out', blurb: 'Fade to black with an end card' },
];
// intro length (seconds until the first leg), title window, and when the first country appears
const INTRO_TIME = {
  spin: { len: 4.4, title: [0.9, 3.0] },
  dive: { len: 3.6, title: [0.35, 2.1] },
  drone: { len: 3.8, title: [0.7, 3.1] },
  fade: { len: 3.0, title: [0.5, 1.75] },
  quick: { len: 0.9, title: null },
};

// when the opening title is on screen. "Match intro" keeps each intro's own title; a title
// picked on its own gets at least 1.5 s, and also plays with "Straight in" (over the first take-off).
function titleWindow(intro, anim) {
  const own = intro === 'classic' ? [T.titleIn, T.titleOut] : INTRO_TIME[intro].title;
  const picked = anim && anim !== 'auto';
  const win = own || (picked ? [0.2, 1.7] : null);
  if (!win) return { titleIn: -1, titleOut: -1, titleAnim: titleAnimFor(anim, intro) };
  return { titleIn: win[0], titleOut: picked ? Math.max(win[1], win[0] + 1.5) : win[1], titleAnim: titleAnimFor(anim, intro) };
}

export const FOVY_DEG = 50; // vertical FOV in portrait

export function legDuration(km, speed) {
  // fitted to the reference: 292 km ≈ 0.5 s, 4350 km ≈ 1.25 s
  return Math.max(0.4, 0.0726 * Math.pow(km, 0.34)) / speed;
}
// 0 for long hops, rising to 1 for very short ones: the reference films short hops close and
// oblique (Johor Bahru → Singapore, 18 km: island fills the frame, ~33° tilt, visibly arched path)
const shortness = (km) => 1 - clamp01(km / 150);
export function legRange(km) { // camera distance to target (m)
  const close = clamp(Math.pow(Math.max(km, 1) / 250, 0.3), 0.5, 1);
  return clamp(22 * Math.pow(Math.max(km, 1), 0.66) * close, 35, 8500) * 1000;
}
export function legTilt(km) { // degrees from nadir
  return Math.max(clamp(16 + 9 * Math.log10(Math.max(km, 1) / 100), 14, 36), 14 + 22 * shortness(km));
}
export const legArcHeight = (km) => Math.min((0.085 + 0.12 * shortness(km)) * km, 950) * 1000; // m
export const planeEase = (x) => {
  // sine in/out blended with smoothstep: zero speed at takeoff and touchdown (no jolt when the
  // parked plane starts rolling), with a brisk enough cruise in the middle
  const s = easeInOutSine(x), c = clamp01(x);
  return 0.8 * s + 0.2 * c * c * (3 - 2 * c);
};

// camera distance (from surface point under the screen centre) so that the globe
// fills `frac` of the shorter screen side
export function globeRange(frac, W, H, fovyDeg) {
  const fovy = (fovyDeg * Math.PI) / 180;
  const f = H / 2 / Math.tan(fovy / 2);
  const r = (frac * Math.min(W, H)) / 2;
  const alpha = Math.atan(r / f);
  return R_M / Math.sin(alpha) - R_M;
}

function makeArc(aV, bV, H) {
  const N = 720, pts = new Array(N + 1), cum = new Float64Array(N + 1);
  let prev = null;
  for (let k = 0; k <= N; k++) {
    const u = k / N, g = slerp(aV, bV, u), h = H * Math.sin(Math.PI * u), r = R_M + h;
    const p = [g[0] * r, g[1] * r, g[2] * r];
    if (prev) cum[k] = cum[k - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p; pts[k] = u;
  }
  const total = cum[N] || 1;
  const M = 220, uAt = new Float64Array(M + 1);
  let s = 0;
  for (let j = 0; j <= M; j++) {
    const target = (j / M) * total;
    while (s < N - 1 && cum[s + 1] < target) s++;
    const seg = cum[s + 1] - cum[s];
    const f = seg > 0 ? (target - cum[s]) / seg : 0;
    uAt[j] = (s + clamp01(f)) / N;
  }
  return { uAt, M };
}

export function arcPoint(leg, L) {
  // L = arc-length fraction in [0,1]; returns {lon, lat, h, u}
  if (leg.path) return pathPoint(leg.path, L);
  const { uAt, M } = leg.arc;
  const x = clamp01(L) * M, i = Math.min(Math.floor(x), M - 1), f = x - i;
  const u = uAt[i] + (uAt[i + 1] - uAt[i]) * f;
  const g = slerp(leg.aV, leg.bV, u);
  const [lon, lat] = toLonLat(g);
  return { lon, lat, h: leg.H * Math.sin(Math.PI * u), u };
}

const groundEase = (x) => 0.65 * easeInOutSine(x) + 0.35 * clamp01(x);
export function legState(leg, t) {
  const x = clamp01((t - leg.t0) / (leg.t1 - leg.t0));
  return { x, L: leg.path ? groundEase(x) : planeEase(x) };
}

// Journey-style leg timing, fitted to the second reference video.
function journeyDuration(km, mode, speed) {
  let d;
  if (mode === 'plane') d = 0.5 * Math.pow(Math.max(km, 1), 0.18);
  else if (mode === 'walk') d = 1.15 * Math.pow(Math.max(km, 1), 0.26);
  else d = 0.31 * Math.pow(Math.max(km, 1), 0.2);
  return Math.max(0.5, d) / speed;
}
function journeyCam(km, spanKm, mode) {
  if (mode === 'plane') return { range: clamp(1.7 * km, 420, 7500) * 1000, tilt: 20 };
  if (mode === 'walk') return { range: clamp(1.3 * spanKm, 4, 30) * 1000, tilt: 55 };
  return { range: clamp(2.6 * spanKm, 110, 1200) * 1000, tilt: 24 };
}

function interpCam(a, b, s, sRange = s) {
  const c = slerp(toVec(a.lon, a.lat), toVec(b.lon, b.lat), s);
  const [lon, lat] = toLonLat(c);
  return {
    lon, lat,
    range: Math.exp(lerp(Math.log(a.range), Math.log(b.range), sRange)),
    tilt: lerp(a.tilt, b.tilt, s),
    heading: lerp(a.heading, b.heading, s),
  };
}

export function buildTimeline(trip, settings, countryByIso) {
  const speed = settings.speed || 1;
  const W = settings.width, H = settings.height;
  const fovy = settings.fovy || FOVY_DEG;
  const stops = trip.stops.filter((s) => isFinite(s.lat) && isFinite(s.lon));

  // unique places
  const places = [], keyToIdx = new Map();
  const stopPlace = stops.map((s) => {
    const key = s.name.trim().toLowerCase() + '|' + s.lat.toFixed(2) + '|' + s.lon.toFixed(2);
    if (!keyToIdx.has(key)) {
      keyToIdx.set(key, places.length);
      places.push({ name: s.name, lat: s.lat, lon: s.lon, cc: (s.cc || '').toUpperCase(), country: s.country || '', firstSeen: Infinity, idx: places.length });
    }
    return keyToIdx.get(key);
  });
  for (const p of places) {
    const f = countryByIso.get(p.cc);
    if (f && !p.country) p.country = f.properties.name;
  }

  const journey = settings.style === 'journey';
  const voyage = journey && !!settings.voyage; // Voyage: every leg sails, on the line drawn by hand (else the sea route)
  const TT = journey ? TJ : T;
  const legs = [];
  const intro = INTRO_TIME[settings.intro] ? settings.intro : 'classic';
  const outro = OUTROS.some((o) => o.id === settings.outro) ? settings.outro : 'classic';
  const introLen = intro === 'classic' ? TT.legStart : INTRO_TIME[intro].len / Math.min(1.25, Math.max(0.8, speed));
  // the first place/country appears this long before the first leg (as in the classic intros)
  const firstAppear = Math.max(0.15, introLen - (TT.legStart - TT.firstCountry));
  let t = introLen;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = places[stopPlace[i]], b = places[stopPlace[i + 1]];
    const gc = distanceKm(a.lon, a.lat, b.lon, b.lat);
    const stopB = stops[i + 1];
    const track = journey && !voyage ? trackFor(stops[i], stopB) : null;
    const drawn = voyage ? drawnFor(stops[i], stopB) : null; // recorded GPX track (a loop may end where it began)
    if (gc < 0.5 && !(track && track.km >= 0.5)) continue;
    const aV = toVec(a.lon, a.lat), bV = toVec(b.lon, b.lat);
    const mode = voyage ? voyageMode(stops[i], stopB, gc) : journey ? (MODES[stopB.mode] ? stopB.mode : defaultMode(gc)) : 'plane';
    let leg;
    if (mode === 'plane') {
      const km = gc;
      // flights move the same way in both styles (Recap's arc, pacing and camera)
      const Hm = legArcHeight(km);
      const dur = legDuration(km, speed);
      const cam = { range: legRange(km), tilt: legTilt(km) };
      leg = { mode, km, H: Hm, dur, ...cam };
      leg.arc = makeArc(aV, bV, Hm);
      // a much shorter hop after a long one (KL → Johor Bahru → Singapore): like the reference,
      // the camera pushes in on the departure city as soon as the plane lands there (one move, no
      // pause), so the short flight takes off already framed up close. Stretches the stop only
      // when the push-in needs longer than the normal stop.
      const prev = legs[legs.length - 1];
      if (prev && prev.range > leg.range * 1.8) {
        const zoom = clamp(0.25 * Math.log2(prev.range / leg.range), 0.3, 0.75) / speed;
        leg.zoomIn = Math.max(zoom, t - prev.t1); // runs from landing to take-off
        t += Math.max(0, zoom - (t - prev.t1));
        leg.dur = Math.max(leg.dur, 0.45 / speed);
      }
    } else {
      let coords = null, pending = false;
      const r = voyage && mode === 'ferry' ? seaChart(stops[i], stopB) : stopB.route; // a voyage sails its own sea chart
      if (track) coords = track.coords; // the recorded GPX track
      else if (drawn) coords = drawn; // drawn by hand (Voyage)
      else if (mode === 'ferry') coords = r && r.key === routeKey(a, b, mode) && r.coords?.length > 1 ? r.coords : ferryCoords(a, b); // charted sea route (searoute.js), else a gentle arc
      else if (r && r.key === routeKey(a, b, mode) && r.coords?.length > 1) coords = r.coords;
      // no road to fetch (a train runs straight between stations), or a road still loading
      else { coords = straightCoords(a, b); pending = !!MODES[mode].profile && !(r && r.key === routeKey(a, b, mode) && r.failed); }
      const path = makePath(coords);
      const km = track ? track.km : drawn ? path.km : mode !== 'ferry' && r && r.key === routeKey(a, b, mode) && r.km ? r.km : path.km;
      const [w, so, e, no] = path.bbox;
      const span = Math.max(gc, distanceKm(w, so, e, no) * 0.8);
      // a recorded track is framed to its own size (they are often short: a ride, a hike)
      const cam = track ? { range: clamp(1.9 * span, 5, 1200) * 1000, tilt: mode === 'walk' ? 55 : 40 } : journeyCam(km, span, mode);
      leg = { mode, km, H: 0, path, pending, dur: journeyDuration(km, mode, speed), ...cam };
      leg.arc = { M: path.M };
    }
    Object.assign(leg, {
      vehicle: vehicleFor(mode, voyage && mode === 'ferry' ? stopB.boat : stopB.vehicle).id, drawn: !!drawn, sea: voyage && mode === 'ferry',
      night0: !!stops[i].night, night1: !!stopB.night, // day or night at each end (the map blends on the way)
      stopIdx: i + 1,
      i: legs.length, a: a.idx, b: b.idx, aV, bV, t0: t, t1: t + leg.dur,
      kmRounded: Math.round(leg.km), kmLabel: leg.km < 100 ? +leg.km.toFixed(1) : Math.round(leg.km),
      color: settings.routePalette ? settings.routePalette[legs.length % settings.routePalette.length] : journey ? JOURNEY_COLOR : PALETTE[legs.length % PALETTE.length],
    });
    legs.push(leg);
    t = leg.t1 + TT.dwell / speed;
  }

  // first-seen times for places
  if (places.length) places[stopPlace[0]].firstSeen = intro === 'classic' ? (journey ? 0.85 : T.firstCountry) : firstAppear;
  // the opening title holds the centre of the frame, where every intro keeps the first city: its
  // label waits until the title is on its way out (as in the reference), but not past take-off
  const tw = titleWindow(intro, settings.titleAnim);
  if (places.length && settings.showTitle !== false && (trip.title || '').trim() && tw.titleIn >= 0) {
    const p0 = places[stopPlace[0]];
    p0.firstSeen = Math.max(p0.firstSeen, Math.min(tw.titleOut + 0.4, legs.length ? legs[0].t0 : Infinity));
  }
  for (const leg of legs) {
    const b = places[leg.b];
    b.firstSeen = Math.min(b.firstSeen, leg.t1 - 0.12);
    const a = places[leg.a];
    a.firstSeen = Math.min(a.firstSeen, leg.t0);
  }

  const lastArrival = legs.length ? legs[legs.length - 1].t1 : introLen;
  const outroStart = lastArrival + TT.outroDelay;
  const outroMove = TT.outroMove * (outro === 'space' ? 1.1 : 1);
  const statsStart = outroStart + (outro === 'fade' ? 1.6 : TT.statsDelay);

  // ---- country segments (which country is "current") ----
  const segs = [];
  if (places.length) segs.push({ cc: places[stopPlace[0]].cc, tIn: intro === 'classic' ? TT.firstCountry : firstAppear });
  for (const leg of legs) {
    const ca = places[leg.a].cc, cb = places[leg.b].cc;
    if (cb === segs[segs.length - 1]?.cc) continue;
    let tSwitch = leg.t0 + leg.dur * 0.62;
    const feat = countryByIso.get(cb);
    if (feat && ca !== cb) {
      for (let k = 1; k <= 160; k++) {
        const x = k / 160;
        const p = arcPoint(leg, planeEase(x));
        if (featureContains(feat, p.lon, p.lat)) { tSwitch = leg.t0 + x * leg.dur; break; }
      }
    }
    tSwitch = Math.min(tSwitch, leg.t1 - 0.05);
    segs.push({ cc: cb, tIn: tSwitch });
  }
  for (let i = 0; i < segs.length; i++) segs[i].tOut = i + 1 < segs.length ? segs[i + 1].tIn : outroStart + 0.5;
  for (const s of segs) {
    const f = countryByIso.get(s.cc);
    s.name = f ? f.properties.name : (places.find((p) => p.cc === s.cc)?.country || s.cc);
  }

  // ---- stats ----
  const uniqCountries = new Set(places.map((p) => p.cc).filter(Boolean));
  const stats = {
    places: places.length,
    flights: legs.length,
    countries: uniqCountries.size,
    km: legs.reduce((s, l) => s + l.kmRounded, 0),
    pending: legs.filter((l) => l.pending).length,
    from: places.length ? places[stopPlace[0]].name : '',
    to: places.length ? places[stopPlace[stopPlace.length - 1]].name : '',
    countryNames: [...new Map(places.filter((p) => p.cc).map((p) => [p.cc, countryByIso.get(p.cc)?.properties.name || p.country || p.cc])).values()],
  };

  // ---- end screen & sting timing ----
  // the end screen holds until it has fully played in, plus a moment to read it; the optional
  // "Made with Getaway" sting then opens straight over it (no dead hold before the logo)
  const endSettle = outro === 'fade' && (!settings.endStats || settings.endStats === 'auto') ? 1.75 : endStatsSettle(settings.endStats, journey, stats);
  const tripEnd = statsStart + Math.max(TT.statsHold, endSettle + 1.6) + (outro === 'space' || outro === 'orbit' ? 0.8 : outro === 'fade' ? 0.6 : 0);
  const stingStart = settings.madeWith === false ? null : statsStart + endSettle + 1.0;
  const duration = (stingStart == null ? tripEnd : stingStart + STING_SECONDS);

  // ---- overview camera ----
  // weight by visits (stops), like the reference which frames the busier region
  const mean = sphericalMean(stops.length ? stops : [{ lon: 0, lat: 0 }]);
  const fullGlobe = globeRange(0.74, W, H, fovy);
  let ovRange = fullGlobe;
  if (mean.spread < 0.45) {
    const hf = Math.atan(Math.tan((fovy * Math.PI) / 360) * Math.min(W, H) / H);
    ovRange = Math.min(fullGlobe, Math.max((mean.spread * R_M * 1.5) / Math.tan(hf), 300e3));
  }
  const lastStop = stops[stops.length - 1] || { lon: 0, lat: 0 };
  const [ovLon, ovLat] = toLonLat(slerp(toVec(mean.lon, mean.lat), toVec(lastStop.lon, lastStop.lat), 0.35));
  let overview = { lon: ovLon, lat: clamp(ovLat + 6, -60, 62), range: ovRange, tilt: 0, heading: 0 };
  if (journey) {
    // reference ends on the whole globe, centred on everywhere visited, slightly south-tilted
    overview = { lon: mean.lon, lat: clamp(mean.lat - 4, -60, 60), range: globeRange(1.16, W, H, fovy), tilt: 0, heading: 0 };
  }

  const tl = {
    W, H, fovy, speed, places, stopPlace, legs, segs, stats, overview, style: journey ? 'journey' : 'recap', T: TT,
    night0: !!stops[0]?.night, anyNight: stops.some((s) => s.night),
    lastArrival, outroStart, statsStart, duration, title: trip.title || '',
    intro, outro, introLen, outroMove, stingStart, endStats: settings.endStats || 'auto',
    ...titleWindow(intro, settings.titleAnim),
  };
  applyCameraSettings(tl, trip, settings);
  buildCameraTrack(tl);
  return tl;
}

// ---------------- camera ----------------
// Camera settings (Camera tab): for the whole video (settings.camera) and per leg (stop.cam, on the
// stop the leg arrives at, overriding the video's). zoom: distance × (>1 farther); tilt: degrees
// from overhead (null = automatic); motion: how the camera moves during the leg.
export const CAMERA_MOTIONS = ['auto', 'follow', 'swing', 'orbit', 'overview'];
export const CAMERA_DEFAULTS = { motion: 'auto', zoom: 1, tilt: null };
export function legCamera(settings, stop) {
  const o = { ...CAMERA_DEFAULTS, ...(settings.camera || {}) };
  for (const [k, v] of Object.entries(stop?.cam || {})) if (v !== undefined && v !== null) o[k] = v;
  if (stop?.cam && stop.cam.tilt === null) o.tilt = null; // a leg can ask for automatic tilt again
  return o;
}
function applyCameraSettings(tl, trip, settings) {
  for (const leg of tl.legs) {
    const o = legCamera(settings, trip.stops[leg.stopIdx]);
    leg.motion = CAMERA_MOTIONS.includes(o.motion) ? o.motion : 'auto';
    leg.camZoom = clamp(+o.zoom || 1, 0.25, 4);
    leg.range *= leg.camZoom;
    if (o.tilt !== null && o.tilt !== undefined) leg.tilt = clamp(+o.tilt, 0, 75);
  }
}

// compass bearing of travel at L (looking a few km ahead, so road wiggles don't shake the camera)
function travelBearing(leg, L) {
  const d = clamp(3 / Math.max(1, leg.km), 0.015, 0.08);
  const a = arcPoint(leg, Math.max(0, L - d * 0.5)), b = arcPoint(leg, Math.min(1, L + d));
  const R = Math.PI / 180, p1 = a.lat * R, p2 = b.lat * R, dl = (b.lon - a.lon) * R;
  return Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / R;
}
// a → b by e: position on the sphere, distance in log space, the short way round for heading
function blendCam(a, b, e) {
  if (e <= 0) return a;
  const [lon, lat] = toLonLat(slerp(toVec(a.lon, a.lat), toVec(b.lon, b.lat), e));
  let dh = b.heading - a.heading;
  dh = ((dh + 540) % 360) - 180;
  return { lon, lat, range: Math.exp(lerp(Math.log(a.range), Math.log(b.range), e)), tilt: lerp(a.tilt, b.tilt, e), heading: a.heading + dh * e };
}
// the leg's own camera move, laid over the automatic one; it eases in and out at the stops
function legMotion(tl, t, c) {
  const leg = activeLeg(tl, t);
  if (!leg || !leg.motion || leg.motion === 'auto') return c;
  const x = clamp01((t - leg.t0) / (leg.t1 - leg.t0));
  const e = smooth(x / 0.2) * smooth((1 - x) / 0.2);
  const { L } = legState(leg, t);
  if (leg.motion === 'follow') {
    // chase cam: behind the vehicle, low, turning with the road
    const p = arcPoint(leg, L);
    return blendCam(c, { lon: p.lon, lat: p.lat, range: Math.max(1200, c.range * 0.45), tilt: Math.max(c.tilt, 58), heading: travelBearing(leg, L) }, e);
  }
  if (leg.motion === 'swing') {
    // a slow pendulum to one side and back
    return { ...c, heading: c.heading + 50 * Math.sin(2 * Math.PI * x), tilt: lerp(c.tilt, Math.max(c.tilt, 50), e) };
  }
  if (leg.motion === 'orbit') {
    // one full turn around the moving target
    return { ...c, heading: c.heading + 360 * easeInOutSine(x), tilt: lerp(c.tilt, Math.max(c.tilt, 50), e) };
  }
  if (leg.motion === 'overview') {
    // the whole leg in frame, holding still while it draws
    if (!leg.fit) {
      const a = tl.places[leg.a], b = tl.places[leg.b];
      const [lon, lat] = toLonLat(slerp(toVec(a.lon, a.lat), toVec(b.lon, b.lat), 0.5));
      let span = distanceKm(a.lon, a.lat, b.lon, b.lat);
      if (leg.path) { const [w, so, ea, no] = leg.path.bbox; span = Math.max(span, distanceKm(w, so, ea, no) * 0.8); }
      const fy = (tl.fovy * Math.PI) / 180, fx = 2 * Math.atan(Math.tan(fy / 2) * (tl.W / tl.H));
      const range = clamp((span * 1000 * 1.3) / (2 * Math.tan(Math.min(fx, fy) / 2)), 3e3, 2.2e7) * leg.camZoom;
      leg.fit = { lon, lat, range };
    }
    return blendCam(c, { ...leg.fit, tilt: c.tilt, heading: 0 }, e);
  }
  return c;
}

function rawCamera(tl, t) {
  if (tl.intro !== 'classic' && t < tl.introLen) return introCamera(tl, t);
  if (tl.outro !== 'classic' && t >= tl.outroStart) return outroCamera(tl, t, baseCamera(tl, tl.outroStart - 1e-3));
  if (tl.intro !== 'classic' && !tl.legs.length && t < tl.outroStart) return introEnd(tl);
  return legMotion(tl, t, baseCamera(tl, t));
}

// the framing the first leg starts from
function introEnd(tl) {
  const first = tl.legs[0];
  const c0 = tl.places[tl.stopPlace[0]] || { lon: 0, lat: 0 };
  return { lon: c0.lon, lat: c0.lat, range: first ? first.range : 1.5e6, tilt: first ? first.tilt : 20, heading: 0 };
}

function introCamera(tl, t) {
  const end = introEnd(tl), u = clamp01(t / tl.introLen);
  const { W, H, fovy } = tl;
  if (tl.intro === 'spin') {
    // a full-globe turn (~300°) that settles on the start, then the dive in
    const spin = 1 - easeInOutCubic(clamp01(u / 0.68));
    const g = { lon: end.lon + 300 * spin, lat: end.lat - 6 - 10 * spin, range: globeRange(0.78, W, H, fovy), tilt: 0, heading: 0 };
    if (u < 0.6) return g;
    const s = (u - 0.6) / 0.4;
    return interpCam(g, end, easeInOutCubic(s), easeInOutSine(s));
  }
  if (tl.intro === 'dive') {
    // from a tiny Earth in deep space straight down, turning as it falls
    const start = { lon: end.lon + 35, lat: end.lat - 18, range: globeRange(0.2, W, H, fovy), tilt: 0, heading: -28 };
    const s = easeInOutCubic(u);
    return interpCam(start, end, s, Math.pow(easeInOutSine(u), 1.25));
  }
  if (tl.intro === 'drone') {
    // low, tilted, circling the first city, then rising into the trip's framing
    const start = { lon: end.lon, lat: end.lat, range: end.range * 0.22, tilt: Math.min(62, end.tilt + 42), heading: -95 };
    return interpCam(start, end, easeInOutSine(u));
  }
  if (tl.intro === 'fade') {
    const start = { ...end, range: end.range * 1.35, heading: -6 };
    return interpCam(start, end, easeInOutSine(u));
  }
  return end; // quick
}

function outroCamera(tl, t, from) {
  const { W, H, fovy } = tl, ov = tl.overview;
  const dt = t - tl.outroStart, s = clamp01(dt / tl.outroMove);
  const base = interpCam(from, ov, easeInOutCubic(s), easeInOutSine(s));
  if (tl.outro === 'orbit') {
    // keep turning eastwards, easing in as the pull-back finishes
    const spinT = Math.max(0, dt - tl.outroMove * 0.4);
    base.lon += 6 * spinT * smooth(spinT / 1.2);
    return base;
  }
  if (tl.outro === 'space') {
    const far = { ...ov, lat: ov.lat - 4, range: globeRange(0.34, W, H, fovy), heading: 8 };
    const s2 = clamp01((dt - tl.outroMove * 0.75) / 2.6);
    return s2 > 0 ? interpCam(base, far, easeInOutSine(s2)) : base;
  }
  if (tl.outro === 'tilt') {
    const tgt = { lon: ov.lon, lat: ov.lat - 22, range: ov.range * 0.72, tilt: 42, heading: 0 };
    const c = interpCam(from, tgt, easeInOutCubic(s), easeInOutSine(s));
    c.heading = 14 * smooth(dt / (tl.outroMove + 3)) - 4;
    return c;
  }
  if (tl.outro === 'fade') {
    // stay on the last place with a slow push in while the picture fades out
    return { ...from, range: from.range * (1 - 0.25 * easeInOutSine(clamp01(dt / 2.4))) };
  }
  return base;
}

function baseCamera(tl, t) {
  if (tl.style === 'journey') return rawCameraJourney(tl, t);
  const { legs, places, W, H, fovy } = tl;
  const c0 = places[tl.stopPlace[0]] || { lon: 0, lat: 0 };
  const firstLeg = legs[0];
  const pStart = { lon: c0.lon + 22, lat: c0.lat - 13, range: 5.6e6, tilt: 16, heading: -6 };
  const pGlobeA = { lon: c0.lon + 11, lat: c0.lat - 7, range: globeRange(0.8, W, H, fovy), tilt: 0, heading: 0 };
  const pGlobeB = { lon: c0.lon + 6, lat: c0.lat - 5, range: globeRange(0.73, W, H, fovy), tilt: 0, heading: 0 };
  const pFirst = { lon: c0.lon, lat: c0.lat, range: firstLeg ? firstLeg.range * 0.95 : 1.5e6, tilt: firstLeg ? firstLeg.tilt : 20, heading: 0 };

  const [z0, z1] = T.introZoomOut;
  if (t < z0) return pStart;
  if (t < z1) return interpCam(pStart, pGlobeA, easeInOutCubic((t - z0) / (z1 - z0)));
  if (t < 2.25) return interpCam(pGlobeA, pGlobeB, smooth((t - z1) / (2.25 - z1)));
  if (!legs.length) {
    if (t < tl.outroStart) return interpCam(pGlobeB, pFirst, easeInOutCubic((t - 2.25) / 0.95));
    return interpCam(pFirst, tl.overview, easeInOutCubic((t - tl.outroStart) / T.outroMove));
  }
  if (t < firstLeg.t0) {
    const s = (t - 2.25) / (firstLeg.t0 - 2.25);
    return interpCam(pGlobeB, pFirst, easeInOutCubic(s), 0.4 * easeInOutCubic(s) + 0.6 * (1 - Math.pow(1 - clamp01(s), 2.4)));
  }
  const camForLeg = (leg, tt) => {
    const { x, L } = legState(leg, tt);
    const p = arcPoint(leg, L);
    const prev = legs[leg.i - 1];
    const pre = prev && !leg.zoomIn ? prev : leg; // zoomed in before take-off: no zoom in flight
    const r0 = pre.range, t0 = pre.tilt;
    const k = smooth(x / 0.55);
    const bump = 1 + 0.3 * Math.sin(Math.PI * x);
    const range = Math.exp(lerp(Math.log(r0), Math.log(leg.range), k)) * bump;
    return { lon: p.lon, lat: p.lat, range, tilt: lerp(t0, leg.tilt, k), heading: 0 };
  };
  if (t >= tl.outroStart) {
    const last = legs[legs.length - 1];
    const b = places[last.b];
    const from = { lon: b.lon, lat: b.lat, range: last.range, tilt: last.tilt, heading: 0 };
    const s = (t - tl.outroStart) / T.outroMove;
    return interpCam(from, tl.overview, easeInOutCubic(s), easeInOutSine(s));
  }
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (t <= leg.t1) {
      if (t >= leg.t0) return camForLeg(leg, t);
      // dwell before this leg: hold the previous framing on the arrival city
      const prev = legs[i - 1];
      const a = places[leg.a];
      const hold = { lon: a.lon, lat: a.lat, range: prev.range, tilt: prev.tilt, heading: 0 };
      if (leg.zoomIn && t > leg.t0 - leg.zoomIn) {
        // then settle in close for the short hop (log-space zoom reads as a steady push in)
        const k = easeInOutCubic((t - (leg.t0 - leg.zoomIn)) / leg.zoomIn);
        return { ...hold, range: Math.exp(lerp(Math.log(prev.range), Math.log(leg.range), k)), tilt: lerp(prev.tilt, leg.tilt, k) };
      }
      return hold;
    }
  }
  const last = legs[legs.length - 1];
  const b = places[last.b];
  return { lon: b.lon, lat: b.lat, range: last.range, tilt: last.tilt, heading: 0 };
}

function rawCameraJourney(tl, t) {
  const { legs, places, W, H, fovy } = tl;
  const TT = tl.T;
  const c0 = places[tl.stopPlace[0]] || { lon: 0, lat: 0 };
  const first = legs[0];
  const pGlobe = { lon: c0.lon - 6, lat: c0.lat - 12, range: globeRange(0.82, W, H, fovy), tilt: 0, heading: 0 };
  const pCountry = { lon: c0.lon, lat: c0.lat - 0.5, range: 1.25e6, tilt: 10, heading: 0 };
  const pFirst = { lon: c0.lon, lat: c0.lat, range: first ? first.range : 6e5, tilt: first ? first.tilt : 20, heading: 0 };
  if (t < TT.globeHold) return pGlobe;
  if (t < TT.introCountry) return interpCam(pGlobe, pCountry, easeInOutCubic((t - TT.globeHold) / (TT.introCountry - TT.globeHold)));
  const outroFrom = () => {
    const last = legs[legs.length - 1];
    const b = places[last ? last.b : tl.stopPlace[0]];
    if (!b) return pFirst; // no places yet
    return { lon: b.lon, lat: b.lat, range: last ? last.range : pFirst.range, tilt: last ? last.tilt : pFirst.tilt, heading: 0 };
  };
  if (t >= tl.outroStart) {
    const s = (t - tl.outroStart) / TT.outroMove;
    return interpCam(outroFrom(), tl.overview, easeInOutCubic(s), easeInOutSine(s));
  }
  if (!first || t < first.t0) {
    const end = first ? first.t0 : tl.outroStart;
    return interpCam(pCountry, pFirst, easeInOutCubic((t - TT.introCountry) / (end - TT.introCountry)));
  }
  const camForLeg = (leg, tt) => {
    const { x, L } = legState(leg, tt);
    const prev = legs[leg.i - 1];
    const pre = prev && !leg.zoomIn ? prev : leg; // zoomed in before take-off: no zoom in flight
    const r0 = pre.range, t0 = pre.tilt;
    // ground legs: follow the straight a→b line (not every road wiggle); flights: follow the plane
    let lon, lat;
    if (leg.path) {
      const ga = toVec(places[leg.a].lon, places[leg.a].lat), gb = toVec(places[leg.b].lon, places[leg.b].lat);
      const pv = toVec(...(() => { const p = arcPoint(leg, L); return [p.lon, p.lat]; })());
      const sv = slerp(ga, gb, L);
      [lon, lat] = toLonLat(slerp(sv, pv, 0.35));
    } else ({ lon, lat } = arcPoint(leg, L));
    const zoomIn = leg.range < r0; // closing in: zoom early; widening: zoom over most of the leg
    const plane = leg.mode === 'plane'; // flights: the same camera move as Recap
    const k = smooth(x / (plane ? 0.55 : zoomIn ? 0.6 : 0.45));
    const bump = plane ? 1 + 0.3 * Math.sin(Math.PI * x) : 1;
    const range = Math.exp(lerp(Math.log(r0), Math.log(leg.range), k)) * bump;
    return { lon, lat, range, tilt: lerp(t0, leg.tilt, k), heading: 0 };
  };
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (t <= leg.t1) {
      if (t >= leg.t0) return camForLeg(leg, t);
      const prev = legs[i - 1], a = places[leg.a];
      const hold = { lon: a.lon, lat: a.lat, range: prev.range, tilt: prev.tilt, heading: 0 };
      if (leg.zoomIn && t > leg.t0 - leg.zoomIn) { // push in before a short hop, as in Recap
        const k = easeInOutCubic((t - (leg.t0 - leg.zoomIn)) / leg.zoomIn);
        return { ...hold, range: Math.exp(lerp(Math.log(prev.range), Math.log(leg.range), k)), tilt: lerp(prev.tilt, leg.tilt, k) };
      }
      return hold;
    }
  }
  return outroFrom();
}

function buildCameraTrack(tl) {
  const hz = 120;
  const n = Math.ceil((tl.duration + 0.6) * hz) + 1;
  const lon = new Float64Array(n), lat = new Float64Array(n), lr = new Float64Array(n), tilt = new Float64Array(n), head = new Float64Array(n);
  let prevLon = null, prevHead = null;
  for (let i = 0; i < n; i++) {
    const c = rawCamera(tl, i / hz);
    let L = c.lon, hd = c.heading;
    if (prevLon !== null) { while (L - prevLon > 180) L -= 360; while (L - prevLon < -180) L += 360; }
    if (prevHead !== null) { while (hd - prevHead > 180) hd -= 360; while (hd - prevHead < -180) hd += 360; } // no spin the long way round
    prevLon = L; prevHead = hd;
    lon[i] = L; lat[i] = c.lat; lr[i] = Math.log(c.range); tilt[i] = c.tilt; head[i] = hd;
  }
  // zero-phase gaussian smoothing => C2-continuous camera with no lag
  const sigma = 0.13 * hz, rad = Math.ceil(sigma * 3);
  const k = new Float64Array(2 * rad + 1);
  let ks = 0;
  for (let j = -rad; j <= rad; j++) { k[j + rad] = Math.exp(-(j * j) / (2 * sigma * sigma)); ks += k[j + rad]; }
  for (let j = 0; j < k.length; j++) k[j] /= ks;
  const blur = (arr) => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -rad; j <= rad; j++) s += arr[clamp(i + j, 0, n - 1)] * k[j + rad];
      out[i] = s;
    }
    return out;
  };
  // Keep the very first frames un-smoothed so the opening frame is exactly the start pose.
  tl.cam = { hz, n, lon: blur(lon), lat: blur(lat), lr: blur(lr), tilt: blur(tilt), head: blur(head) };
}

export function cameraAt(tl, t) {
  const c = tl.cam;
  const x = clamp(t * c.hz, 0, c.n - 1), i = Math.min(Math.floor(x), c.n - 2), f = x - i;
  const L = (a) => a[i] + (a[i + 1] - a[i]) * f;
  let lon = L(c.lon);
  lon = ((lon + 540) % 360) - 180;
  return { lon, lat: L(c.lat), range: Math.exp(L(c.lr)), tilt: L(c.tilt), heading: L(c.head) };
}

// How much of the night look shows at time t (0 day … 1 night). A leg to a stop with a different
// time of day blends over its middle, so the dusk (or dawn) rolls in while travelling.
export function nightAt(tl, t) {
  if (!tl.anyNight) return 0;
  let n = tl.night0 ? 1 : 0;
  for (const l of tl.legs) {
    if (t < l.t0) break;
    const from = l.night0 ? 1 : 0, to = l.night1 ? 1 : 0;
    if (from === to || t >= l.t1) { n = to; continue; }
    const d = l.t1 - l.t0, s = (t - l.t0 - 0.15 * d) / (0.6 * d);
    const e = s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s);
    n = from + (to - from) * e;
  }
  return n;
}

export function activeLeg(tl, t) {
  for (const leg of tl.legs) if (t >= leg.t0 && t <= leg.t1) return leg;
  return null;
}
