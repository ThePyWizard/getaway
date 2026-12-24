// Google Maps links → stops. Reads the places straight out of the link:
//   google.com/maps/dir/Manila/Tokyo/Seoul               (typed or copied from the address bar)
//   google.com/maps/dir/A,+City/B/@14.5,121,8z/data=!…   (exact coordinates are in the data part)
//   google.com/maps/dir/?api=1&origin=A&destination=B&waypoints=C|D&travelmode=driving
//   google.com/maps/place/Name/@lat,lon,15z              (a single place)
// The same paths work on this site (swap google.com for the site's address): see go.html.
// Short share links (maps.app.goo.gl) only redirect on Google's side, so they can't be read here.

export const isShortMapsLink = (s) => /(^|\/\/)(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s.trim());
export const looksLikeMapsLink = (s) => /(^|\/\/|\s|^)(www\.)?google\.[a-z.]+\/maps\b|maps\.google\.[a-z.]+|(^|\/)maps\/(dir|place)\//i.test(s.trim()) || isShortMapsLink(s);

// Google's travel modes (the !3e flag, or travelmode=) → our modes
const MODE_BY_FLAG = { 0: 'car', 1: 'bicycle', 2: 'walk', 3: 'train', 4: 'plane' };
const MODE_BY_NAME = { driving: 'car', bicycling: 'bicycle', walking: 'walk', transit: 'train' };
export const MODE_VEHICLE = {
  car: { mode: 'car', vehicle: 'sedan' }, bicycle: { mode: 'motorbike', vehicle: 'bicycle' }, walk: { mode: 'walk', vehicle: 'hiker' },
  train: { mode: 'train', vehicle: 'train' }, plane: { mode: 'plane', vehicle: 'airliner' },
};

const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')).trim(); } catch (_) { return s.replace(/\+/g, ' ').trim(); } };
const COORD = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
// one place from a path segment or query value: "Manila, Metro Manila, Philippines" or "14.6,120.98"
function place(raw) {
  const q = dec(raw);
  if (!q) return null;
  const c = q.match(COORD);
  if (c && Math.abs(+c[1]) <= 90 && Math.abs(+c[2]) <= 180) return { name: '', q, lat: +c[1], lon: +c[2] };
  return { name: q.split(',')[0].trim(), q };
}

// Returns { kind: 'dir' | 'place', stops: [{ name, q, lat?, lon? }], mode? } or null.
export function parseMapsLink(input) {
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch (_) { return null; }
  const path = u.pathname;
  const at = path.indexOf('/maps/');
  if (at < 0) return null;
  const rest = path.slice(at + '/maps/'.length);
  const parts = rest.split('/');
  const kind = parts[0];
  const data = (parts.find((p) => p.startsWith('data=')) || '') + u.hash;

  // ?api=1 form
  if (kind === 'dir' && u.searchParams.get('api') === '1') {
    const list = [u.searchParams.get('origin'), ...(u.searchParams.get('waypoints') || '').split('|'), u.searchParams.get('destination')]
      .filter(Boolean).map(place).filter(Boolean);
    const m = MODE_BY_NAME[(u.searchParams.get('travelmode') || '').toLowerCase()];
    return list.length ? { kind: 'dir', stops: list, mode: m } : null;
  }

  if (kind === 'dir') {
    const segs = parts.slice(1).filter((p) => p && !p.startsWith('@') && !p.startsWith('data=') && !p.startsWith('am='));
    const stops = segs.map(place).filter(Boolean);
    // exact coordinates of the named places, in order, from the data part (!1d<lon>!2d<lat>)
    const coords = [...data.matchAll(/!1d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/g)].map((m) => ({ lon: +m[1], lat: +m[2] }));
    const named = stops.filter((p) => p.lat == null);
    if (coords.length === named.length) named.forEach((p, i) => Object.assign(p, coords[i]));
    const flag = data.match(/!3e(\d)/);
    return stops.length ? { kind: 'dir', stops, mode: flag ? MODE_BY_FLAG[flag[1]] : undefined } : null;
  }

  if (kind === 'place' || kind === 'search') {
    const p = parts[1] ? place(parts[1]) : null;
    if (!p) return null;
    const exact = data.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const view = parts.find((x) => x.startsWith('@'))?.slice(1).split(',');
    if (p.lat == null && exact) Object.assign(p, { lat: +exact[1], lon: +exact[2] });
    else if (p.lat == null && view && view.length >= 2 && kind === 'place') Object.assign(p, { lat: +view[0], lon: +view[1] });
    return { kind: 'place', stops: [p] };
  }
  return null;
}
