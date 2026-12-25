// Voyage map: a pop-up flat (web-mercator) map of the whole trip, where every leg's line can be
// redrawn by hand. Satellite tiles are drawn on a canvas (no map library); each leg shows the line
// the animation will sail (charted sea route, or a drawing). Draw from one stop to the next and the
// stroke becomes that leg's route: pinned to the two stops, simplified, rounded off, and stored on
// the arriving stop as `drawn` (see paths.js drawnFor), which the timeline follows.

const TILE = 256;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mx = (lon) => (lon + 180) / 360;
const my = (lat) => { const s = Math.sin((clamp(lat, -85, 85) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const lonOf = (x) => x * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let idx = 0, dm = 0;
  for (let k = 1; k < pts.length - 1; k++) {
    const d = L > 0 ? Math.abs(dy * (pts[k][0] - a[0]) - dx * (pts[k][1] - a[1])) / L : Math.hypot(pts[k][0] - a[0], pts[k][1] - a[1]);
    if (d > dm) { idx = k; dm = d; }
  }
  if (dm <= eps) return [a, b];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}
function chaikin(pts, n) {
  for (let it = 0; it < n; it++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]], [0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}
const short = (s) => s.name.split(',')[0];

export class VoyageMap {
  // host: { stops(), legPath(i) → [[lon,lat]…], legInfo(i) → {km, drawn}, tiles {url, sub, max},
  //         commit(i, coords|null), close(), toast(msg) }
  constructor(host) { this.h = host; this.open = false; this.tiles = new Map(); }

  show(sel = null) {
    if (this.open) return;
    this.open = true;
    this.sel = sel; this.picked = sel != null; this.tool = 'draw'; this.undo = []; this.hover = null;
    const m = (this.el = document.createElement('div'));
    m.className = 'modal vmap-modal';
    m.innerHTML = `<div class="vmap">
      <div class="vmap-head">
        <div><h2>Draw your voyage</h2><p>Every leg sails the line shown. Draw from one stop to the next to redraw a leg.</p></div>
        <button class="icon-btn dlg-x" data-a="done" title="Done (Esc)"><svg><use href="#i-x"/></svg></button>
      </div>
      <div class="vmap-body">
        <div class="vmap-map"><canvas></canvas>
          <div class="vmap-tools">
            <div class="seg"><button data-tool="draw" title="Draw a leg (D)">✏️ Draw</button><button data-tool="move" title="Move the map (M, or hold Space)">✋ Move</button></div>
            <button class="vt" data-a="undo" title="Undo (⌘Z)">↶ Undo</button>
          </div>
          <div class="vmap-zoom"><button data-a="in" title="Zoom in">+</button><button data-a="out" title="Zoom out">−</button><button data-a="fit" title="Fit the whole trip">⤢</button></div>
          <div class="vmap-hint">${matchMedia('(pointer: coarse)').matches ? 'Draw with one finger · pinch to zoom, two fingers to move' : 'Scroll to move the map · pinch or ⌘-scroll to zoom'}</div>
        </div>
        <div class="vmap-side"><div class="vmap-legs"></div>
          <button class="pill-btn blue vmap-done" data-a="done">Done</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(m);
    this.cv = m.querySelector('canvas'); this.g = this.cv.getContext('2d');
    this.box = m.querySelector('.vmap-map');
    m.addEventListener('click', (e) => this._click(e));
    this._key = (e) => this._keydown(e);
    this._keyup = (e) => { if (e.code === 'Space') { this.space = false; this._cursor(); } };
    document.addEventListener('keydown', this._key, true);
    document.addEventListener('keyup', this._keyup, true);
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this._down(e));
    cv.addEventListener('pointermove', (e) => this._move(e));
    cv.addEventListener('pointerup', (e) => this._up(e));
    this.ptrs = new Map(); this.pinch = null; this.afterPinch = false;
    cv.addEventListener('pointercancel', (e) => { this.ptrs.delete(e.pointerId); if (this.ptrs.size < 2) this.pinch = null; this.stroke = null; this.drag = null; this.dirty = true; });
    cv.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.ro = new ResizeObserver(() => this._resize());
    this.ro.observe(this.box);
    this._resize();
    this.fit(sel);
    this._legs(); this._toolUI();
    const tick = () => { if (!this.open) return; if (this.dirty) { this.dirty = false; this.paint(); } this.raf = requestAnimationFrame(tick); };
    this.raf = requestAnimationFrame(tick);
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    cancelAnimationFrame(this.raf); this.ro.disconnect();
    document.removeEventListener('keydown', this._key, true);
    document.removeEventListener('keyup', this._keyup, true);
    this.el.remove();
    this.h.close();
  }

  // ---- view: centre (cx, cy in 0..1 mercator units) and zoom z (world = 256·2^z css px)
  _resize() {
    const r = this.box.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    this.w = r.width; this.hgt = r.height; this.dpr = d;
    this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d);
    this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px';
    this.dirty = true;
  }
  _ws() { return TILE * 2 ** this.z; }
  _toScreen(x, y) { const ws = this._ws(); return [(x - this.cx) * ws + this.w / 2, (y - this.cy) * ws + this.hgt / 2]; }
  _toWorld(px, py) { const ws = this._ws(); return [this.cx + (px - this.w / 2) / ws, this.cy + (py - this.hgt / 2) / ws]; }
  // a path in mercator units, unwrapped across ±180° and shifted to the copy nearest the view
  _merc(coords) {
    const out = []; let prev = null;
    for (const [lon, lat] of coords) {
      let x = mx(lon);
      if (prev !== null) { while (x - prev > 0.5) x -= 1; while (prev - x > 0.5) x += 1; }
      out.push([x, my(lat)]); prev = x;
    }
    if (out.length && this.cx != null) { const k = Math.round(this.cx - out[0][0]); if (k) for (const p of out) p[0] += k; }
    return out;
  }
  fit(sel = null) {
    const stops = this.h.stops();
    const idx = sel != null ? [sel] : stops.slice(0, -1).map((_, i) => i);
    let pts = [];
    for (const i of idx) pts = pts.concat([[stops[i].lon, stops[i].lat]], this.h.legPath(i), [[stops[i + 1].lon, stops[i + 1].lat]]);
    this.cx = null;
    const m = this._merc(pts.length ? pts : [[0, 0]]);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const [x, y] of m) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
    const span = Math.max((x1 - x0) / (this.w * 0.8), (y1 - y0) / (this.hgt * 0.78), 1e-7);
    this.z = clamp(Math.log2(1 / (span * TILE)), 1.5, 15);
    this.dirty = true;
  }
  zoomAt(f, px = this.w / 2, py = this.hgt / 2) {
    const [wx, wy] = this._toWorld(px, py);
    this.z = clamp(this.z + Math.log2(f), 1.5, 16);
    const ws = this._ws();
    this.cx = wx - (px - this.w / 2) / ws; this.cy = clamp(wy - (py - this.hgt / 2) / ws, 0, 1);
    this.dirty = true;
  }

  // ---- input
  _pt(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  _panning(e) { return this.tool === 'move' || this.space || e.button === 1 || e.button === 2; }
  // two fingers on a touch screen: pinch to zoom and drag to move the map (a line begun by the
  // first finger is dropped); the map ignores touches until every finger has lifted
  _pinchState() {
    const [a, b] = [...this.ptrs.values()];
    return { d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  }
  _down(e) {
    e.preventDefault();
    this.cv.setPointerCapture(e.pointerId);
    const p = this._pt(e);
    (this.ptrs ||= new Map()).set(e.pointerId, p);
    if (this.ptrs.size >= 2) {
      this.stroke = null; this.drag = null;
      const { d, m } = this._pinchState();
      this.pinch = { d0: d, z0: this.z, w: this._toWorld(...m) };
      this.dirty = true; return;
    }
    if (this.pinch || this.afterPinch) return;
    if (this._panning(e)) { this.drag = { p, cx: this.cx, cy: this.cy }; this.cv.style.cursor = 'grabbing'; return; }
    if (e.button !== 0) return;
    this.stroke = [p]; this.dirty = true;
  }
  _move(e) {
    const p = this._pt(e);
    if (this.ptrs?.has(e.pointerId)) this.ptrs.set(e.pointerId, p);
    if (this.pinch) {
      if (this.ptrs.size < 2) return;
      const { d, m } = this._pinchState();
      this.z = clamp(this.pinch.z0 + Math.log2(d / this.pinch.d0), 1.5, 16);
      const ws = this._ws(); // keep the point first under the fingers under them
      this.cx = this.pinch.w[0] - (m[0] - this.w / 2) / ws; this.cy = clamp(this.pinch.w[1] - (m[1] - this.hgt / 2) / ws, 0, 1);
      this.dirty = true; return;
    }
    if (this.drag) {
      const ws = this._ws();
      this.cx = this.drag.cx - (p[0] - this.drag.p[0]) / ws; this.cy = clamp(this.drag.cy - (p[1] - this.drag.p[1]) / ws, 0, 1);
      this.dirty = true; return;
    }
    if (this.stroke) {
      const q = this.stroke[this.stroke.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.5) { this.stroke.push(p); this.dirty = true; }
      return;
    }
    const hov = this._nearLeg(p);
    if (hov !== this.hover) { this.hover = hov; this.dirty = true; }
  }
  _up(e) {
    this.ptrs?.delete(e.pointerId);
    if (this.pinch || this.afterPinch) { // wait for the last finger to lift before drawing again
      this.pinch = null; this.afterPinch = this.ptrs.size > 0; this.stroke = null; return;
    }
    if (this.drag) { this.drag = null; this._cursor(); return; }
    const st = this.stroke; this.stroke = null; this.dirty = true;
    if (!st) return;
    if (st.length < 4) { // a click: pick the leg under the pointer
      const l = this._nearLeg(st[0]);
      if (l != null) { this.sel = l; this.picked = true; this._legs(); }
      return;
    }
    this._commitStroke(st);
  }
  _wheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { this.zoomAt(Math.exp(-e.deltaY * 0.01), ...this._pt(e)); return; }
    const ws = this._ws();
    this.cx += e.deltaX / ws; this.cy = clamp(this.cy + e.deltaY / ws, 0, 1);
    this.dirty = true;
  }
  _keydown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); this.hide(); return; }
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    e.stopPropagation();
    if (e.code === 'Space') { e.preventDefault(); this.space = true; this._cursor(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this._undo(); }
    else if (e.key === 'd') this._setTool('draw');
    else if (e.key === 'm') this._setTool('move');
    else if (e.key === '+' || e.key === '=') this.zoomAt(1.5);
    else if (e.key === '-') this.zoomAt(1 / 1.5);
  }
  _click(e) {
    const t = e.target.closest('[data-tool]');
    if (t) return this._setTool(t.dataset.tool);
    const a = e.target.closest('[data-a]')?.dataset.a;
    const leg = e.target.closest('[data-leg]');
    if (a === 'done') this.hide();
    else if (a === 'undo') this._undo();
    else if (a === 'in') this.zoomAt(1.6);
    else if (a === 'out') this.zoomAt(1 / 1.6);
    else if (a === 'fit') this.fit();
    else if (a === 'sea' && leg) this._apply(+leg.dataset.leg, null);
    else if (leg) { const i = +leg.dataset.leg; this.sel = this.sel === i && this.picked ? null : i; this.picked = this.sel != null; this._legs(); if (this.sel != null) this.fit(i); }
  }
  _setTool(t) { this.tool = t; this._toolUI(); }
  _toolUI() { this.el.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === this.tool)); this._cursor(); }
  _cursor() { this.cv.style.cursor = this.tool === 'move' || this.space ? 'grab' : 'crosshair'; }

  // the leg whose line passes nearest a screen point (within 12 px)
  _nearLeg(p) {
    const n = this.h.stops().length - 1;
    let best = null, bd = 12;
    for (let i = 0; i < n; i++) {
      const s = this._merc(this.h.legPath(i)).map(([x, y]) => this._toScreen(x, y));
      for (let k = 1; k < s.length; k++) {
        const [a, b] = [s[k - 1], s[k]], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2, 0, 1);
        const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  // ---- a finished stroke → the leg it belongs to → its new route
  _commitStroke(st) {
    const stops = this.h.stops(), n = stops.length;
    const S = stops.map((s) => { const [x, y] = this._merc([[s.lon, s.lat]])[0]; return this._toScreen(x, y); });
    const near = (p) => { let k = -1, bd = 34; S.forEach((q, i) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; k = i; } }); return k; };
    const a = near(st[0]), b = near(st[st.length - 1]);
    let leg = null, rev = false;
    if (a >= 0 && b >= 0 && Math.abs(a - b) === 1) { leg = Math.min(a, b); rev = a > b; }
    else if (this.picked && this.sel != null) { leg = this.sel; rev = a === leg + 1 || b === leg; } // a leg picked by hand takes any line
    else if (a >= 0 && b < 0) { leg = a < n - 1 ? a : a - 1; rev = leg !== a; }
    else if (b >= 0 && a < 0) { leg = b > 0 ? b - 1 : 0; rev = leg === b; }
    if (leg == null || leg < 0 || leg > n - 2) { this.h.toast('Start your line at one stop and end it at the next'); return; }
    let pts = rev ? st.slice().reverse() : st;
    const A = S[leg], B = S[leg + 1];
    pts = pts.filter((p) => Math.hypot(p[0] - A[0], p[1] - A[1]) > 8 && Math.hypot(p[0] - B[0], p[1] - B[1]) > 8);
    pts = chaikin([A, ...rdp(pts, 1.4), B], 2);
    const coords = pts.map(([px, py]) => { const [x, y] = this._toWorld(px, py); return [+lonOf(((x % 1) + 1) % 1).toFixed(4), +latOf(clamp(y, 0, 1)).toFixed(4)]; });
    coords[0] = [stops[leg].lon, stops[leg].lat]; coords[coords.length - 1] = [stops[leg + 1].lon, stops[leg + 1].lat];
    // one continuous line across the date line: each longitude within 180° of the one before
    // (Suva 178.4 → Apia becomes 188.2, not -171.8), as the sea routes store theirs
    for (let k = 1; k < coords.length; k++) {
      let x = coords[k][0];
      while (x - coords[k - 1][0] > 180) x -= 360;
      while (x - coords[k - 1][0] < -180) x += 360;
      coords[k] = [+x.toFixed(4), coords[k][1]];
    }
    this._apply(leg, coords);
  }
  _apply(i, coords) {
    const b = this.h.stops()[i + 1];
    this.undo.push({ i, prev: b.drawn ? b.drawn.coords.slice() : null });
    this.h.commit(i, coords);
    this.sel = i; this.picked = false; this._legs(); this.dirty = true;
  }
  _undo() {
    const u = this.undo.pop(); if (!u) return;
    this.h.commit(u.i, u.prev);
    this._legs(); this.dirty = true;
  }

  _legs() {
    const stops = this.h.stops();
    this.el.querySelector('.vmap-legs').innerHTML = stops.slice(1).map((b, k) => {
      const a = stops[k], info = this.h.legInfo(k);
      return `<div class="vleg ${this.sel === k ? 'on' : ''} ${info.drawn ? 'drawn' : info.sea ? '' : 'land'}" data-leg="${k}" title="Select: zoom to this leg; a line you draw then goes to it">
        <span class="vl-n">${k + 1}</span>
        <span class="vl-t"><b>${short(a)} → ${short(b)}</b><small>${info.drawn ? '✏️ Drawn by hand' : info.sea ? 'Sea route' : `${info.mode} · no sea route here: draw one to sail it`} · ${Math.round(info.km).toLocaleString()} km</small></span>
        ${info.drawn ? '<button class="vl-sea" data-a="sea" title="Forget the drawing: sail the charted sea route">Sea route</button>' : ''}
      </div>`;
    }).join('');
  }

  // ---- drawing
  _tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      const src = this.h.tiles, sub = src.sub || ['server'];
      t = new Image();
      t.onload = () => { this.dirty = true; };
      t.src = src.url.replace('{s}', sub[(x + y) % sub.length]).replace('{z}', z).replace('{x}', x).replace('{y}', y);
      this.tiles.set(key, t);
      if (this.tiles.size > 600) this.tiles.delete(this.tiles.keys().next().value);
    }
    return t.complete && t.naturalWidth ? t : null;
  }
  paint() {
    const g = this.g, d = this.dpr, W = this.w, H = this.hgt;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#0b1626'; g.fillRect(0, 0, W, H);
    // tiles: the level nearest the zoom, scaled to fit; a coarser parent while one loads
    const zi = clamp(Math.round(this.z), 1, this.h.tiles.max || 17), n = 2 ** zi, ts = TILE * 2 ** (this.z - zi);
    const [x0, y0] = this._toWorld(0, 0), [x1, y1] = this._toWorld(W, H);
    for (let ty = Math.max(0, Math.floor(y0 * n)); ty <= Math.min(n - 1, Math.floor(y1 * n)); ty++) {
      for (let tx = Math.floor(x0 * n); tx <= Math.floor(x1 * n); tx++) {
        const [sx, sy] = this._toScreen(tx / n, ty / n), wx = ((tx % n) + n) % n;
        const img = this._tile(zi, wx, ty);
        if (img) { g.drawImage(img, sx, sy, ts + 0.5, ts + 0.5); continue; }
        for (let up = 1; up <= 4 && zi - up >= 1; up++) {
          const k = 2 ** up, pimg = this._tile(zi - up, Math.floor(wx / k), Math.floor(ty / k));
          if (!pimg) continue;
          const sw = TILE / k;
          g.drawImage(pimg, (wx % k) * sw, (ty % k) * sw, sw, sw, sx, sy, ts + 0.5, ts + 0.5);
          break;
        }
      }
    }
    g.fillStyle = 'rgba(5,10,20,.18)'; g.fillRect(0, 0, W, H);
    // the legs
    const stops = this.h.stops();
    const stroke = (s, w, c, dash) => { g.beginPath(); s.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineWidth = w; g.strokeStyle = c; g.setLineDash(dash || []); g.lineCap = g.lineJoin = 'round'; g.stroke(); g.setLineDash([]); };
    for (let i = 0; i < stops.length - 1; i++) {
      const s = this._merc(this.h.legPath(i)).map(([x, y]) => this._toScreen(x, y));
      const on = i === this.sel || i === this.hover, info = this.h.legInfo(i), drawn = info.drawn;
      stroke(s, on ? 7 : 5, 'rgba(0,0,0,.45)');
      // sea route: dashed white; drawn: yellow; no sea route (flight / road): thin grey dots
      if (!drawn && !info.sea) { stroke(s, on ? 3 : 2, on ? '#8fb4ff' : 'rgba(200,210,225,.6)', [2, 6]); continue; }
      stroke(s, on ? 4 : 2.5, drawn ? '#FFD24A' : on ? '#8fb4ff' : 'rgba(255,255,255,.9)', drawn ? null : [7, 6]);
    }
    // the stops. A place visited more than once (a round trip) gets one marker with all its numbers
    // ("1 · 5"); labels that would overlap one placed already move to the left, above or below, and a
    // label with no free spot is left out (its numbered marker still shows)
    g.textBaseline = 'middle';
    const groups = [];
    stops.forEach((s, i) => {
      const [x, y] = this._merc([[s.lon, s.lat]])[0], [px, py] = this._toScreen(x, y);
      const gr = groups.find((q) => Math.hypot(q.px - px, q.py - py) < 6 && short(q.s) === short(s));
      if (gr) gr.n.push(i + 1); else groups.push({ s, px, py, n: [i + 1] });
    });
    const boxes = [];
    const hit = (b) => boxes.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
    g.font = '700 10.5px Inter, system-ui, sans-serif';
    for (const q of groups) { // markers first, so every label avoids every marker
      const num = q.n.join(' · '), w = Math.max(18, g.measureText(num).width + 10);
      q.num = num; q.w = w;
      boxes.push({ x: q.px - w / 2, y: q.py - 9, w, h: 18 });
    }
    for (const q of groups) {
      const { px, py, w } = q;
      g.beginPath(); g.roundRect(px - w / 2, py - 9, w, 18, 9); g.fillStyle = '#1557FF'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 10.5px Inter, system-ui, sans-serif'; g.fillText(q.num, px, py + 0.5);
    }
    g.font = '600 12.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
    for (const q of groups) {
      const { px, py, w } = q, t = short(q.s), tw = g.measureText(t).width + 12, h = 20;
      const spots = [
        { x: px + w / 2 + 4, y: py - h / 2 },            // right
        { x: px - w / 2 - 4 - tw, y: py - h / 2 },       // left
        { x: px - tw / 2, y: py - 12 - h },              // above
        { x: px - tw / 2, y: py + 12 },                  // below
      ];
      const inside = (o) => o.x >= 4 && o.y >= 4 && o.x + o.w <= this.w - 4 && o.y + o.h <= this.hgt - 4;
      const b = spots.map((o) => ({ ...o, w: tw, h })).find((o) => inside(o) && !hit(o));
      if (!b) continue;
      boxes.push(b);
      g.fillStyle = 'rgba(10,14,22,.75)'; g.beginPath(); g.roundRect(b.x, b.y, tw, h, 6); g.fill();
      g.fillStyle = '#fff'; g.fillText(t, b.x + 6, b.y + h / 2);
    }
    // the pen
    if (this.stroke && this.stroke.length > 1) stroke(this.stroke, 4, '#FFD24A');
  }
}
