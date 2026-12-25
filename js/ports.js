// The world's ports, from the World Port Index (NGA Pub. 150, public domain): data/ports.json,
// one entry per port: [name, alternate names, ISO country, lat, lon, size 0–3, harbour type].
// Harbour types: c coastal, b breakwater, g tide gates, r river, k canal or lake, o open roadstead.
// Positions are at the harbour, on the water, so a voyage sails from where ships berth.

import { distanceKm } from './geo.js';

let ports = null, loading = null;
export function loadPorts(base = '') {
  loading ||= fetch(base + 'data/ports.json').then((r) => r.json()).then((rows) => {
    ports = rows.map(([name, alt, cc, lat, lon, size, type]) => ({ name, alt, cc, lat, lon, size, type, key: norm(`${name} ${alt}`) }));
    return ports;
  }).catch(() => (ports = []));
  return loading;
}
export const portsReady = () => !!ports;

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9;]+/g, ' ').trim();
// edit distance, stopping early once it exceeds max
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

// ports matching typed text: whole name, word start, then near spellings ("Piraeus" → Piraievs)
export function searchPorts(q, n = 4) {
  if (!ports) return [];
  const t = norm(q).replace(/^(port of|harbou?r of|the port of) /, '').replace(/ (port|harbou?r|cruise port|ferry port)$/, '');
  if (t.length < 3) return [];
  const scored = [];
  for (const p of ports) {
    const names = p.key.split(';').map((s) => s.trim()).filter(Boolean);
    let s = 0;
    for (const nm of names) {
      if (nm === t) s = Math.max(s, 100);
      else if (nm.startsWith(t)) s = Math.max(s, 80);
      else if ((' ' + nm).includes(' ' + t)) s = Math.max(s, 60); // from any word: "Jebel Ali" → Mina Jebel Ali
      else if (t.length >= 5) {
        // a near spelling, from any word ("Piraeus" → Piraievs, "Jebel Ali" → Mina Jabal Ali)
        const max = t.length >= 7 ? 2 : 1;
        let w = 0;
        for (;;) {
          if (near(t, nm.slice(w, w + t.length), max) || near(t, nm.slice(w, w + t.length + 1), max)) {
            let k = 0; while (k < t.length && t[k] === nm[w + k]) k++; // same start ranks higher: Piraievs over Siracusa
            s = Math.max(s, 40 + Math.min(k, 15)); break;
          }
          w = nm.indexOf(' ', w) + 1; if (!w) break;
        }
      }
    }
    if (s) scored.push([s + p.size * 3, p, s]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  // near spellings only when nothing matches properly ("Piraeus" must not also offer Siracusa)
  const best = Math.max(0, ...scored.map((x) => x[2]));
  return scored.filter((x) => x[2] === best || x[2] >= 60).slice(0, n).map(([, p]) => p);
}

// the nearest port to a place (a city's harbour), within maxKm
export function nearestPort(lon, lat, maxKm = 40) {
  if (!ports) return null;
  let best = null, bd = maxKm;
  const dLat = maxKm / 111, dLon = maxKm / (111 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
  for (const p of ports) {
    if (Math.abs(p.lat - lat) > dLat || Math.abs(p.lon - lon) > dLon) continue;
    const d = distanceKm(lon, lat, p.lon, p.lat);
    // a bigger port wins over a tiny one nearby (its harbour is the one ferries and cruises use)
    const score = d - p.size * 4;
    if (score < bd) { bd = score; best = { ...p, km: d }; }
  }
  return best;
}
