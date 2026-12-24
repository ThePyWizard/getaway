// Moving water on the sea: ripples, sparkle and a sun glint, drawn by a material on the globe
// itself (so it sits exactly on the map, under the routes, vehicles and labels).
//
//  • Where the sea is: a land mask drawn from the app's own country outlines, a world mask
//    (≈ 10 km a pixel) plus a sharp local one around the camera, redrawn as the camera moves.
//  • The waves: a ripple texture (Cesium's water normals) at the scale the camera distance calls for,
//    two neighbouring scales blended, so they read the same from a harbour or from space. They are
//    laid out in world space around a fixed anchor (snapped to a grid the pattern repeats on), so
//    they don't slide or shimmer as the camera moves, and float precision holds up close.
//  • The light: a glint placed in the upper part of the frame, where it reads at any tilt.
//  • Time is the video's own clock (set from applyAnimation), so an export matches the preview.

const WORLD_W = 4096, WORLD_H = 2048, LOCAL = 2048;
const SAMPLERS = 5; // texture units held back: the water's 3 (normalMap, worldMask, localMask) + 2 the globe shader takes with a material (3 alone still failed to link)

const SHADER = `
uniform sampler2D normalMap;
uniform sampler2D worldMask;
uniform sampler2D localMask;
uniform vec4 localBox;      // west, south, east, north (degrees); west > east: none
uniform vec3 eyeMinusAnchor; // camera − anchor, metres (world axes)
uniform float time;
uniform float strength;
uniform float maxPeriodLog2;
uniform vec3 glintEC;        // direction to the "sun", eye coordinates
uniform vec4 shade;          // rgb of the dark ripple sides, a: night dimming

vec2 ripple(vec2 p, float period) {
  // two layers of the normal map drifting different ways; scale factors 1 and 2 keep the
  // pattern periodic in the period, which the anchor snapping relies on
  vec2 uv = p / period;
  vec3 a = texture(normalMap, fract(uv + time * vec2(0.013, 0.009))).xyz;
  vec3 b = texture(normalMap, fract(uv * 2.0 + vec2(0.37, 0.61) - time * vec2(0.011, -0.016))).xyz;
  return ((a + b) - 1.0).xy;
}
vec2 waves3(vec3 p, vec3 w, float period) {
  // triplanar: the three world planes, weighted by how the surface faces them
  return ripple(p.yz, period) * w.x + ripple(p.xz, period) * w.y + ripple(p.xy, period) * w.z;
}

czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  m.alpha = 0.0;
  if (strength <= 0.0) return m;
  vec3 posEC = -materialInput.positionToEyeEC;
  float dist = length(posEC);
  vec3 posWC = (czm_inverseView * vec4(posEC, 1.0)).xyz;
  vec3 up = normalize(posWC * czm_ellipsoidInverseRadii * czm_ellipsoidInverseRadii); // geodetic normal
  float lat = degrees(asin(clamp(up.z, -1.0, 1.0)));
  float lon = degrees(atan(up.y, up.x));

  // land or sea (the local mask, where there is one, is sharper)
  float land = texture(worldMask, vec2((lon + 180.0) / 360.0, (lat + 90.0) / 180.0)).r;
  if (localBox.x < localBox.z && lon > localBox.x && lon < localBox.z && lat > localBox.y && lat < localBox.w) {
    land = texture(localMask, (vec2(lon, lat) - localBox.xy) / (localBox.zw - localBox.xy)).r;
  }
  float sea = 1.0 - smoothstep(0.3, 0.7, land);
  if (sea < 0.003) return m;

  // ripples at the scale the distance calls for (a texture repeat of ~1/13 of the distance)
  vec3 p = czm_inverseViewRotation * posEC + eyeMinusAnchor;
  vec3 w = pow(abs(up), vec3(4.0)); w /= (w.x + w.y + w.z);
  float k = clamp(log2(max(dist, 60.0) / 13.0), 2.0, maxPeriodLog2);
  float k0 = floor(k), f = k - k0;
  vec2 n = mix(waves3(p, w, exp2(k0)), waves3(p, w, exp2(min(k0 + 1.0, maxPeriodLog2))), f);
  float amp = 0.55 * (1.0 - 0.75 * smoothstep(3.0e5, 3.0e6, dist)); // calmer from space
  vec3 east = normalize(vec3(-up.y, up.x, 0.0)), north = cross(up, east);
  vec3 nWC = normalize(up + (east * n.x + north * n.y) * amp);
  vec3 nEC = normalize(czm_viewRotation * nWC), upEC = normalize(czm_viewRotation * up);
  vec3 v = normalize(materialInput.positionToEyeEC);

  // light: the ripples' lit and shaded sides, sparkle, and a broad glint around the "sun" reflection
  float lit = dot(nEC, glintEC) - dot(upEC, glintEC);
  vec3 r = reflect(-v, nEC);
  float rl = max(dot(r, glintEC), 0.0);
  float sparkle = pow(rl, 220.0) * 1.6;
  float broad = pow(max(dot(reflect(-v, upEC), glintEC), 0.0), 26.0) * 0.12;
  float fres = pow(1.0 - max(dot(v, nEC), 0.0), 5.0) * 0.25; // grazing angles mirror the sky
  float hi = max(lit, 0.0) * 0.9 + sparkle * (0.4 + 0.6 * broad / 0.12) + broad + fres;
  float lo = max(-lit, 0.0) * 1.0;
  float night = shade.a;
  vec3 col = hi >= lo ? mix(vec3(1.0), vec3(0.75, 0.82, 1.0), night) : shade.rgb;
  float a = (hi >= lo ? hi * (1.0 - 0.6 * night) : lo) * strength * sea;
  m.diffuse = col;
  m.alpha = clamp(a, 0.0, 0.6);
  return m;
}`;

function polygonsOf(f) {
  const g = f.geometry;
  return g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
}

export class Water {
  constructor(Cesium, scene) {
    this.C = Cesium;
    this.scene = scene;
    this.polys = [];
    this.box = null;
    this.strength = 0;
    this.material = null;
  }

  // the land, from the country outlines: [{ rings, w, s, e, n }]
  setLand(features) {
    this.polys = [];
    for (const f of features) for (const poly of polygonsOf(f)) {
      let w = 999, s = 999, e = -999, n = -999;
      for (const [x, y] of poly[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
      this.polys.push({ rings: poly, w, s, e, n });
    }
    this.worldCanvas = this._draw(-180, -90, 180, 90, WORLD_W, WORLD_H);
    if (this.material) this.material.uniforms.worldMask = this.worldCanvas;
    this.box = null;
  }

  _draw(w, s, e, n, W, H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const X = (lon) => ((lon - w) / (e - w)) * W, Y = (lat) => ((n - lat) / (n - s)) * H;
    g.fillStyle = '#fff';
    for (const p of this.polys) {
      if (p.e < w || p.w > e || p.n < s || p.s > n) continue;
      g.beginPath();
      for (const ring of p.rings) { ring.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); }
      g.fill('evenodd');
    }
    return c;
  }

  setStrength(s) {
    this.strength = s;
    const globe = this.scene.globe;
    if (s <= 0) { if (globe.material === this.material && this.material) globe.material = undefined; this._reserve(false); return; }
    if (!this.worldCanvas) return; // no land yet
    if (!this.material) {
      const C = this.C;
      this.material = new C.Material({
        translucent: true,
        fabric: {
          type: 'GetawayWater',
          uniforms: {
            normalMap: C.buildModuleUrl('Assets/Textures/waterNormals.jpg'),
            worldMask: this.worldCanvas,
            localMask: this._draw(0, 0, 1, 1, 4, 4),
            localBox: new C.Cartesian4(1, 0, 0, 0),
            eyeMinusAnchor: new C.Cartesian3(),
            time: 0, strength: s, maxPeriodLog2: 12,
            glintEC: new C.Cartesian3(0, 0.5, 0.8),
            shade: new C.Cartesian4(0.02, 0.06, 0.12, 0),
          },
          source: SHADER,
        },
      });
    }
    this.material.uniforms.strength = s;
    this._reserve(true);
    if (globe.material !== this.material) globe.material = this.material;
  }

  // Cesium fits as many imagery textures into each globe tile's shader as the GPU allows, without
  // counting a globe material's own textures: hold back the water's three, or the shader won't link
  _reserve(on) {
    const L = this.C.ContextLimits;
    if (!L || on === !!this._reserved) return;
    L._maximumTextureImageUnits += on ? -SAMPLERS : SAMPLERS;
    this._reserved = on;
  }

  // every frame: the video time, the camera ({lon, lat, range} target) and how dark the map is
  update(t, cam, night = 0) {
    if (!this.material || this.strength <= 0) return;
    const C = this.C, u = this.material.uniforms, camera = this.scene.camera;
    u.time = t;
    u.shade = new C.Cartesian4(0.02, 0.06, 0.12, night);
    // the anchor: a grid point near the eye, on a grid every pattern in view repeats on
    const h = camera.positionCartographic.height;
    const far = Math.max(h * 14, (cam?.range || h) * 6);
    const top = Math.max(8, Math.min(22, Math.ceil(Math.log2(far / 13))));
    u.maxPeriodLog2 = top;
    const G = 2 ** (top + 1), P = camera.positionWC;
    const A = new C.Cartesian3(Math.round(P.x / G) * G, Math.round(P.y / G) * G, Math.round(P.z / G) * G);
    u.eyeMinusAnchor = C.Cartesian3.subtract(P, A, new C.Cartesian3());
    // the glint: the mirror direction of a point a third of the way down the frame
    const cv = this.scene.canvas;
    const ray = camera.getPickRay(new C.Cartesian2(cv.clientWidth / 2, cv.clientHeight * 0.3));
    const hit = ray && this.scene.globe.ellipsoid && C.IntersectionTests.rayEllipsoid(ray, this.scene.globe.ellipsoid);
    let dir = ray ? ray.direction : camera.directionWC;
    let upW = C.Cartesian3.normalize(P, new C.Cartesian3());
    if (hit) {
      const q = C.Ray.getPoint(ray, hit.start, new C.Cartesian3());
      upW = this.scene.globe.ellipsoid.geodeticSurfaceNormal(q, new C.Cartesian3());
    }
    const d = C.Cartesian3.dot(dir, upW);
    const refl = C.Cartesian3.subtract(dir, C.Cartesian3.multiplyByScalar(upW, 2 * d, new C.Cartesian3()), new C.Cartesian3());
    const ec = C.Matrix4.multiplyByPointAsVector(camera.viewMatrix, refl, new C.Cartesian3());
    u.glintEC = C.Cartesian3.normalize(ec, ec);
    // the sharp local mask around the camera target, redrawn when the view moves on or zooms
    if (cam && cam.range < 1.2e6) this._local(cam);
    else if (this.box) { this.box = null; u.localBox = new C.Cartesian4(1, 0, 0, 0); }
  }

  // The box is snapped to a grid (size in powers of two, centre in half-box steps), so the mask
  // depends only on where the camera is, never on how it got there: preview and export match.
  _local(cam) {
    const raw = Math.min(25, Math.max(0.25, (cam.range * 5) / 111e3));
    const latH = 2 ** Math.round(Math.log2(raw)), step = latH / 2;
    const cy = Math.round(cam.lat / step) * step;
    const lonH = Math.min(64, 2 ** Math.ceil(Math.log2(latH / Math.max(0.2, Math.cos((cy * Math.PI) / 180)))));
    const cx = Math.round(cam.lon / (lonH / 2)) * (lonH / 2);
    const key = `${latH}|${lonH}|${cx}|${cy}`;
    if (this.box && this.box.key === key) return;
    const w = cx - lonH, e = cx + lonH, s = Math.max(-89.9, cy - latH), n = Math.min(89.9, cy + latH);
    if (w < -180 || e > 180) { this.box = { key }; this.material.uniforms.localBox = new this.C.Cartesian4(1, 0, 0, 0); return; } // across ±180°: world mask only
    this.box = { key };
    this.material.uniforms.localMask = this._draw(w, s, e, n, LOCAL, LOCAL);
    this.material.uniforms.localBox = new this.C.Cartesian4(w, s, e, n);
  }
}
