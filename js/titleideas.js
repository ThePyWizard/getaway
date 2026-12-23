// Opening-title ideas made from the trip itself: its cities, countries, distance and shape
// (round trip, island hopping, road trip). Pure and offline. Returns many; the picker shows a few.
const MAX = 40; // the title box's maxlength

export function titleIdeas(trip, tl, { year = new Date().getFullYear(), style = 'recap' } = {}) {
  const stops = (trip?.stops || []).filter((s) => s && s.name);
  if (!stops.length) return [];
  const places = tl?.places?.length ? tl.places : stops;
  const cities = uniq(places.map((p) => p.name));
  const countries = uniq(places.map((p) => p.country).filter(Boolean));
  const first = stops[0].name, last = stops[stops.length - 1].name;
  const roundTrip = stops.length > 2 && first === last;
  const far = roundTrip ? farthest(stops) : last;
  const km = tl?.stats?.km || 0;
  const kmTxt = `${Math.round(km).toLocaleString('en-US')} km`;
  const kmRound = km >= 1000 ? `${(Math.round(km / 1000)).toLocaleString('en-US')}k km` : `${Math.round(km)} km`;
  const modes = new Set(stops.slice(1).map((s) => s.mode).filter(Boolean));
  const C = countries.length, N = cities.length;
  const c1 = countries[0], c2 = countries[1], c3 = countries[2];
  const top = mostVisited(places) || c1;

  // ideas are grouped by kind; the list deals one from each group in turn, so every page mixes them
  const groups = [];
  let cur = null;
  const group = () => { cur = []; groups.push(cur); };
  const add = (...t) => t.forEach((x) => x && cur.push(x));

  // the route itself
  group();
  if (!roundTrip && N >= 2) add(`${first} to ${last}`, `From ${first} to ${last}`, `${first} → ${last}`);
  if (roundTrip) add(`${first} and Back`, `There and Back Again`, `Round Trip from ${first}`, far && `${first} → ${far} → ${first}`);
  if (N >= 3 && N <= 4) add(cities.join(' → '));
  if (N === 3) add(`${cities[0]}, ${cities[1]} & ${cities[2]}`);

  // countries
  group();
  if (C === 1) add(`${c1} Diaries`, `Postcards from ${c1}`, `My ${c1} Adventure`, `${c1} Bound`, `Exploring ${c1}`, `${c1} ${year}`, `Lost in ${c1}`, `Made in ${c1}`);
  if (C === 2) add(`${c1} & ${c2}`, `${c1} Meets ${c2}`, `Two Countries, One Trip`, `${c1} to ${c2}`);
  if (C === 3) add(`${c1}, ${c2} & ${c3}`, `Three Countries, One Story`);
  if (C >= 3) add(`${C} Countries, One Trip`, `${C} Countries Later`, `${N} Stops, ${C} Countries`, `Passport Full of Stamps`);
  if (C >= 2 && top) add(`Postcards from ${top}`);
  if (C >= 5) add(`Around the World`, `Around the World in ${N} Stops`, `Globetrotting ${year}`);

  // cities
  group();
  if (N === 1) add(`Hello, ${first}`, `Lost in ${first}`);
  if (N >= 2) add(`Lost in ${first}`, `Next Stop: ${last}`, `Wish You Were in ${last}`);
  if (N >= 3) add(`${N} Cities, One Adventure`, `${N} Stops to Remember`);

  // distance
  group();
  if (km > 50) add(`${kmTxt} of Memories`, `${kmRound} Later`, `Miles & Memories`);
  if (km > 20000) add(`Halfway Round the Planet`);

  // the way you travelled (Journey style)
  group();
  if (style === 'journey') {
    if (modes.has('ferry')) add(`Island Hopping ${year}`, C === 1 ? `Island Hopping in ${c1}` : null, `Sea, Sand & Ferries`);
    if (modes.has('car') || modes.has('bus') || modes.has('motorbike')) add(`The Great ${c1 || first} Road Trip`, `Road Trip ${year}`, `On the Road`);
    if (modes.has('walk')) add(`Trails & Tales`, `Boots on the Ground`);
  } else {
    add(`Flight Log ${year}`, `Window Seat Stories`);
  }

  // timeless
  group();
  add(`Travel Recap ${year}`, `My ${year} in Motion`, `Wanderlust ${year}`, `Chasing Horizons`, `Where I've Been`, `Wish You Were Here`, `The Long Way Round`, `Off We Go`, `Adventure Awaits`, `Summer ${year}`);

  const out = [];
  for (let i = 0; groups.some((g) => i < g.length); i++) for (const g of groups) if (i < g.length) out.push(g[i]);
  return uniq(out.filter((t) => t.length <= MAX));
}

function uniq(a) {
  const seen = new Set(), out = [];
  for (const x of a) { const k = x.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}
function mostVisited(places) {
  const n = new Map();
  for (const p of places) if (p.country) n.set(p.country, (n.get(p.country) || 0) + 1);
  let best = null, bn = 1;
  for (const [c, v] of n) if (v > bn) { best = c; bn = v; }
  return best;
}
// the stop farthest from the start (the turnaround of a round trip)
function farthest(stops) {
  const a = stops[0], R = Math.PI / 180;
  let best = null, bd = -1;
  for (const s of stops) {
    const d = Math.acos(Math.min(1, Math.sin(a.lat * R) * Math.sin(s.lat * R) + Math.cos(a.lat * R) * Math.cos(s.lat * R) * Math.cos((s.lon - a.lon) * R)));
    if (d > bd) { bd = d; best = s.name; }
  }
  return best;
}
