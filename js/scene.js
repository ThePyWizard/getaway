/* global Cesium */
// Cesium globe: satellite imagery, atmosphere, 3D route arcs with ground shadows,
// country fills and animated outlines. All animation is uniform-driven (no geometry
// rebuilds per frame), which keeps every frame perfectly smooth.
import { cameraAt, legState, arcPoint, activeLeg, nightAt } from './timeline.js';
import { vehicleGlbUrl, shadowGlbUrl } from './models.js';
import { VEHICLE, DEFAULT_VEHICLE, glbUrl } from './vehicles.js';
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBackS = (x) => { const c1 = 1.7, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const easeInCubicS = (x) => x * x * x;
const SHADOW_ALPHA = 0.5;
const AMBIENT = 1.6;
import { clamp01, smooth, toVec, toLonLat, slerp } from './geo.js';
import { themeOf, forStyle, LINE_STYLE_IDS } from './themes.js';
import { terrain, groundAt, cameraGroundAt, prepareTerrain, makeTerrainProvider, TERRAIN_HOST } from './terrain.js';


// Route line. lstyle: 0 line, 1 neon, 2 progress (light/colour bands), 3 contrail, 4 dashed.
// Cesium's stock polyline shaders don't hand the fragment's eye-space position to the material
// (materialInput.positionToEyeEC stays zero), so the route arcs use copies patched to pass it through.
let _arcShaders = null;
function arcShaders() {
  if (_arcShaders) return _arcShaders;
  const patch = (src, pairs) => pairs.reduce((acc, [a, b]) => { if (!acc.includes(a)) throw new Error('Cesium shader changed: ' + a); return acc.replace(a, b); }, src);
  _arcShaders = {
    // the stock appearance prepends PolylineCommon (getPolylineWindowCoordinates) itself only for its default shader
    vertexShaderSource: Cesium._shadersPolylineCommon + '\n' + patch(Cesium._shadersPolylineMaterialAppearanceVS, [
      ['out float v_polylineAngle;', 'out float v_polylineAngle;\nout vec3 v_positionEC;'],
      ['vec4 p = czm_computePosition();', 'vec4 p = czm_computePosition();\n    v_positionEC = (czm_modelViewRelativeToEye * p).xyz;'],
    ]),
    fragmentShaderSource: patch(Cesium._shadersPolylineFS, [
      ['in vec2 v_st;', 'in vec2 v_st;\nin vec3 v_positionEC;'],
      ['materialInput.str = vec3(st, 0.0);', 'materialInput.str = vec3(st, 0.0);\n    materialInput.positionToEyeEC = -v_positionEC;'],
    ]),
  };
  return _arcShaders;
}

const TRAIL_SRC = `
// Cesium clears depth after drawing the globe (depthTestAgainstTerrain is off so low road paths don't
// z-fight), so the trail hides itself wherever the Earth stands between the camera and the fragment:
// ray from the eye to the fragment, tested against the WGS84 ellipsoid scaled to a unit sphere.
bool behindEarth(vec3 positionToEyeEC) {
  vec3 P = (czm_inverseView * vec4(-positionToEyeEC, 1.0)).xyz * czm_ellipsoidInverseRadii;
  vec3 C = czm_viewerPositionWC * czm_ellipsoidInverseRadii;
  vec3 d = P - C;
  float L = length(d);
  if (L < 1e-9) return false; // no position available (e.g. ground shadow volumes)
  d /= L;
  float b = dot(C, d);
  float disc = b * b - (dot(C, C) - 1.0);
  if (disc <= 0.0) return false;
  float t1 = -b - sqrt(disc);
  return t1 > 0.0 && t1 < L - 4e-6; // ~25 m of slack so paths hugging the ground never flicker
}
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  if (behindEarth(materialInput.positionToEyeEC)) discard;
  vec2 st = materialInput.st;
  float vis = 1.0 - smoothstep(progress - 0.0015, progress, st.s);
  if (progress >= 0.9999) vis = 1.0;
  float e = abs(st.t - 0.5) * 2.0;
  vec3 edgeC = edgeLight > 0.0 ? mix(color.rgb, vec3(0.86, 0.93, 1.0), edgeLight) : color.rgb * edgeDark;
  vec3 c = mix(color.rgb, edgeC, smoothstep(edgeLight > 0.0 ? 0.62 : 0.5, 0.95, e));
  float a = color.a * vis * (1.0 - smoothstep(0.86, 1.0, e) * softEdge);
  vec3 em = c * 0.25;
  if (lstyle > 0.5 && lstyle < 1.5) {
    // neon: white-hot core with a coloured glow falling off to the sides
    float core = 1.0 - smoothstep(0.0, 0.3, e);
    float glow = pow(max(0.0, 1.0 - e), 2.4);
    c = mix(color.rgb * 1.2, vec3(1.0), core * 0.85);
    a = color.a * vis * clamp(core + glow * 0.8, 0.0, 1.0);
    em = c * 0.9;
  } else if (lstyle > 1.5 && lstyle < 2.5) {
    // progress: bands of light running along the line
    float band = smoothstep(0.42, 0.5, fract(st.s * dashes)) * (1.0 - smoothstep(0.92, 1.0, fract(st.s * dashes)));
    c = mix(c, mix(vec3(1.0), color.rgb, 0.15), band * (1.0 - smoothstep(0.75, 1.0, e)));
    em = c * 0.3;
  } else if (lstyle > 2.5 && lstyle < 3.5) {
    // contrail: soft white trail fading out behind the plane, a faint trace once landed
    float tail = smoothstep(min(progress, 1.0) - 0.42, min(progress, 1.0), st.s);
    float body = pow(max(0.0, 1.0 - e), 1.3);
    c = mix(vec3(1.0), color.rgb, 0.22);
    a = color.a * vis * body * mix(tail * 0.9, 0.14, done);
    em = c * 0.5;
  } else if (lstyle > 3.5) {
    // dashed
    a *= 1.0 - step(0.55, fract(st.s * dashes));
  }
  m.diffuse = c;
  m.emission = em;
  m.alpha = a;
  return m;
}`;

const OUTLINE_SRC = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  float s = materialInput.st.s;
  float drawn = 1.0 - smoothstep(trace - 0.004, trace, s);
  float head = smoothstep(trace - 0.22, trace, s) * (1.0 - smoothstep(1.0, 1.25, trace));
  vec3 c = mix(color.rgb, vec3(1.0), head);
  m.diffuse = c;
  m.emission = c * 0.3;
  m.alpha = alpha * drawn * color.a;
  return m;
}`;

// soft halo behind the country outline (same trace as the outline)
const GLOW_SRC = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  float s = materialInput.st.s;
  float drawn = 1.0 - smoothstep(trace - 0.004, trace, s);
  float e = abs(materialInput.st.t - 0.5) * 2.0;
  m.diffuse = color.rgb;
  m.emission = color.rgb * 0.6;
  m.alpha = alpha * drawn * color.a * pow(max(0.0, 1.0 - e), 1.7) * 0.6;
  return m;
}`;

// country highlight options (set from the Look panel)
export const HL_DEFAULTS = { mode: 'both', fill: 1, width: 1, persist: 'flash', trace: true, glow: false };

let uid = 0;

export class GlobeScene {
  constructor(container, creditContainer) {
    this.container = container;
    this.creditContainer = creditContainer;
    this.tripPrims = [];
    this.legPrims = [];
    this.countryPrims = new Map();
  }

  async init() {
    Cesium.Ion.defaultAccessToken = '';
    // tile servers are HTTP/2: allow many parallel requests so export isn't network-bound
    Cesium.RequestScheduler.maximumRequests = 200;
    Cesium.RequestScheduler.maximumRequestsPerServer = 64;
    for (const host of ['server.arcgisonline.com:443', 'services.arcgisonline.com:443', 'gibs.earthdata.nasa.gov:443', TERRAIN_HOST]) {
      Cesium.RequestScheduler.requestsByServer[host] = 64;
    }
    // Imagery comes from the map theme (js/themes.js); each theme's layers are built on first use.
    this.themeSets = new Map();
    this.theme = themeOf('satellite');
    this.viewer = new Cesium.Viewer(this.container, {
      baseLayer: false,
      baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false,
      infoBox: false, selectionIndicator: false, vrButton: false,
      skyBox: false, useDefaultRenderLoop: false, requestRenderMode: false, scene3DOnly: true,
      msaaSamples: 4, useBrowserRecommendedResolution: true,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(),
      creditContainer: this.creditContainer,
      contextOptions: { webgl: { preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: true, antialias: true } },
    });
    const scene = (this.scene = this.viewer.scene);
    // transparent: the space background is drawn on its own layer underneath (backgrounds.js)
    scene.backgroundColor = new Cesium.Color(0, 0, 0, 0);
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b1626');
    scene.globe.enableLighting = false;
    scene.globe.showGroundAtmosphere = false; // reference has dark navy oceans, no blue ground haze
    scene.globe.maximumScreenSpaceError = 1.8;
    scene.globe.tileCacheSize = 4000;
    // no preloading: with level-locked imagery every ancestor tile would fetch a full set of tiles
    scene.globe.preloadSiblings = false;
    scene.globe.preloadAncestors = false;
    scene.fog.enabled = true;
    scene.fog.density = 1.2e-4;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.skyAtmosphere.show = true;
    scene.skyAtmosphere.hueShift = -0.02;
    scene.skyAtmosphere.saturationShift = -0.55;
    scene.skyAtmosphere.brightnessShift = -0.15;
    scene.highDynamicRange = false;
    if (scene.atmosphere) {
      scene.atmosphere.brightnessShift = -0.22;
      scene.atmosphere.saturationShift = -0.1;
    }
    scene.postProcessStages.fxaa.enabled = true;
    scene.screenSpaceCameraController.enableInputs = false;
    scene.camera.frustum.near = 1.0;
    this.viewer.cesiumWidget.creditContainer && (this.viewer.cesiumWidget.creditContainer.style.display = '');
    this.occluder = new Cesium.EllipsoidalOccluder(Cesium.Ellipsoid.WGS84, scene.camera.positionWC);
    this._c3 = new Cesium.Cartesian3();
    this._c2 = new Cesium.Cartesian2();
    this.fixedTime = Cesium.JulianDate.fromIso8601('2026-06-21T04:00:00Z');
    await this._loadVehicles();
    await Cesium.GroundPrimitive.initializeTerrainHeights();
    await Cesium.GroundPolylinePrimitive.initializeTerrainHeights();
    // country fills and outlines are volumes sized from Cesium's table of real mountain heights:
    // make room for Bold relief (heights × 1.6)
    const A = Cesium.ApproximateTerrainHeights;
    if (A?._terrainHeights) for (const v of Object.values(A._terrainHeights)) if (v[1] > 0) v[1] *= 1.65;
  }

  get canvas() { return this.scene.canvas; }

  // -------- imagery --------
  // Level-locked imagery. Cesium normally picks a tile level per tile, so a tilted frame mixes
  // 2–3 levels, and some sources' levels look different (Esri's ocean shading and photo sources),
  // which shows as straight seams and square patches that pop while zooming. Instead, one layer per
  // zoom level (each serves only that level) and the camera picks a continuous level: the whole
  // frame uses the same level and a zoom crossfades between neighbouring levels.
  // Layer stack per theme (bottom → top): normal-LOD fallback, level layers (coarse → fine),
  // whole-globe "far" layer that fades by altitude, optional colour tint.
  _themeSet(theme, style) {
    const key = theme.id + ':' + style;
    let set = this.themeSets.get(key);
    if (set) return set;
    const near = theme.near, far = forStyle(theme.far, style), grade = forStyle(theme.grade, style) || {};
    const credit = new Cesium.Credit(theme.credit);
    const mk = (o, extra = {}) => new Cesium.UrlTemplateImageryProvider({ url: o.url, subdomains: o.sub, minimumLevel: extra.min ?? 0, maximumLevel: extra.max ?? o.max, tileDiscardPolicy: extra.discard, credit });
    const L = this.viewer.imageryLayers;
    const layer = (prov, opts, g) => { const ly = Object.assign(new Cesium.ImageryLayer(prov, opts), g); ly.show = false; L.add(ly); return ly; };
    set = { theme, near, far: null, tint: null, levels: [], fade: forStyle(theme.fade, style) || [400e3, 1500e3] };
    set.fallback = layer(mk(near, { max: Math.min(near.max, 11) }), {}, grade);
    for (let z = 0; z <= near.max; z++) {
      const discard = near.esriSat && z >= 13 ? this._esriDiscard() : undefined;
      // terrain tiles much coarser than z would need dozens of z tiles each: those use the fallback
      set.levels.push(layer(mk(near, { min: z, max: z, discard }), { minimumTerrainLevel: Math.max(0, z - 3) }, grade));
    }
    if (far) set.far = layer(mk(far), {}, far.grade || {});
    if (theme.tint) {
      const c = document.createElement('canvas'); c.width = c.height = 4;
      const g = c.getContext('2d'); g.fillStyle = theme.tint.color; g.fillRect(0, 0, 4, 4);
      set.tint = layer(new Cesium.SingleTileImageryProvider({ url: c.toDataURL(), tileWidth: 4, tileHeight: 4 }), {}, { alpha: theme.tint.alpha });
    }
    this.themeSets.set(key, set);
    return set;
  }

  _esriDiscard() {
    // Esri serves a grey "Map data not yet available" tile where it has no deep-zoom imagery: discard it.
    return (this._discard ||= new Cesium.DiscardMissingTileImagePolicy({
      missingImageUrl: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/120000/10000',
      pixelsToCheck: [new Cesium.Cartesian2(0, 0), new Cesium.Cartesian2(200, 20), new Cesium.Cartesian2(20, 220), new Cesium.Cartesian2(240, 240), new Cesium.Cartesian2(128, 30)],
      disableCheckIfAllPixelsAreTransparent: true,
    }));
  }

  _hideSet(set) {
    set.fallback.show = false;
    for (const ly of set.levels) ly.show = false;
    if (set.far) set.far.show = false;
    if (set.tint) set.tint.show = false;
  }

  _blendImagery() {
    const set = this._themeSet(this.theme, this.style === 'journey' ? 'journey' : 'recap');
    if (this.activeSet && this.activeSet !== set) this._hideSet(this.activeSet);
    this.activeSet = set;
    const cam = this.scene.camera;
    const h = cam.positionCartographic?.height ?? 2e7;
    let a = 0;
    if (set.far) {
      const [h0, h1] = set.fade;
      a = smooth((h - h0) / (h1 - h0));
      set.far.alpha = a; set.far.show = a > 0.002;
    }
    // continuous zoom level: ~1 imagery texel per screen pixel at the camera target
    const c = this.cam;
    const range = c ? c.range : h;
    const lat = c ? (c.lat * Math.PI) / 180 : 0;
    const bufH = this.scene.drawingBufferHeight || this.H || 1080;
    const mpp = (2 * range * Math.tan((this.fovy || 0.87) / 2)) / bufH;
    let lv = Math.log2((2 * Math.PI * 6378137 * Math.max(0.05, Math.cos(lat))) / (256 * mpp)) + 0.35;
    // Esri mixes photo sources from level 12 down; regional views stay at ≤ 11, close-ups go deeper
    if (set.near.esriSat) lv = Math.min(lv, 11 + 5 * smooth((60e3 - range) / 35e3));
    const top = set.levels.length - 1;
    lv = Math.max(0, Math.min(top, lv));
    const z0 = Math.floor(lv), f = lv - z0, z1 = Math.min(top, z0 + 1);
    const need = a < 0.998;
    set.levels.forEach((ly, z) => {
      if (z === z0) { ly.show = need; ly.alpha = 1; }
      else if (z === z1) { ly.show = need && f > 0.004; ly.alpha = f; }
      else ly.show = false;
    });
    set.fallback.show = need;
    if (set.tint) set.tint.show = true;
    this.level = lv;
    this._blendNight(set, h, lv);
  }

  // Stops set to night: the Midnight map laid over the chosen map,
  // as strong as the night amount, so day turns to night (or back) while travelling.
  _blendNight(day, h, lv) {
    const n = this.night || 0;
    const nightTheme = themeOf('dark'); // Midnight
    const prev = this.nightSet;
    if (n <= 0.002 || this.theme.id === 'dark') { if (prev) this._hideSet(prev); this._nightK = 0; return; }
    const set = this._themeSet(nightTheme, this.style === 'journey' ? 'journey' : 'recap');
    this.nightSet = set;
    // keep it above the day map (a map chosen later is added on top of the stack)
    if (set.onTop !== day) {
      const L = this.viewer.imageryLayers;
      for (const ly of [set.fallback, ...set.levels, set.far, set.tint]) if (ly) L.raiseToTop(ly);
      set.onTop = day;
    }
    let a = 0;
    if (set.far) { const [h0, h1] = set.fade; a = smooth((h - h0) / (h1 - h0)); set.far.alpha = a * n; set.far.show = a > 0.002; }
    const top = set.levels.length - 1, l = Math.max(0, Math.min(top, lv));
    const z0 = Math.floor(l), f = l - z0, z1 = Math.min(top, z0 + 1), need = a < 0.998;
    set.levels.forEach((ly, z) => {
      if (z === z0) { ly.show = need; ly.alpha = n; }
      else if (z === z1) { ly.show = need && f > 0.004; ly.alpha = f * n; }
      else ly.show = false;
    });
    set.fallback.show = need; set.fallback.alpha = n;
    if (set.tint) { set.tint.show = true; set.tint.alpha = nightTheme.tint.alpha * n; }
  }

  setMapTheme(id) {
    const th = themeOf(id);
    if (th === this.theme && this.themeApplied) return;
    this.theme = th; this.themeApplied = true;
    this._applyLook();
    if (this.style) this._blendImagery();
  }

  _applyLook() {
    const th = this.theme, j = this.style === 'journey';
    this.bgFill = forStyle(th.bg, this.style);
    this.scene.globe.baseColor = Cesium.Color.fromCssColorString(th.base);
    this.scene.skyAtmosphere.saturationShift = j ? -0.25 : -0.55;
    this.scene.skyAtmosphere.brightnessShift = j ? -0.05 : -0.15;
  }

  // colour of the country highlight (fill pulse + traced outline): one colour ('#rrggbb', or
  // null for the theme's), a list of colours given to the countries in the order they are
  // visited, or 'route' (each country takes the colour of the leg that brings the trip there)
  setHighlight(spec) {
    this.hlSpec = spec;
    this.hl = typeof spec === 'string' && spec[0] === '#' ? Cesium.Color.fromCssColorString(spec) : null;
    this._hlMap();
    for (const [cc, cp] of this.countryPrims) { const c = this._hlColorFor(cc); cp.lineMat.uniforms.color = c; if (cp.glowMat) cp.glowMat.uniforms.color = c; }
  }
  _hlColor() { return this.hl || Cesium.Color.fromCssColorString(this.theme.highlight || '#84BDFF'); }
  _hlColorFor(cc) { return this.hlByCC?.get(cc) || this._hlColor(); }
  _hlMap() {
    const sp = this.hlSpec, tl = this.tl;
    this.hlByCC = null;
    if (!tl || !(sp === 'route' || Array.isArray(sp))) return;
    const m = new Map();
    if (sp === 'route') {
      const set = (cc, css) => { if (cc && css && !m.has(cc)) m.set(cc, Cesium.Color.fromCssColorString(css)); };
      set(tl.places[tl.stopPlace[0]]?.cc, tl.legs[0]?.color); // the first country: the first leg's colour
      for (const l of tl.legs) set(tl.places[l.b]?.cc, l.color);
    } else {
      for (const sg of tl.segs) if (sg.cc && !m.has(sg.cc)) m.set(sg.cc, Cesium.Color.fromCssColorString(sp[m.size % sp.length]));
    }
    this.hlByCC = m;
  }

  setExportQuality(on) {
    // imagery is level-locked (see _blendImagery), so terrain LOD only needs to be fine enough
    // that tiles aren't coarser than the imagery level; fog must not coarsen distant tiles
    this.scene.globe.maximumScreenSpaceError = on ? 1.8 : 2.0;
    this.scene.fog.screenSpaceErrorFactor = on ? 0.0 : 2.0;
  }

  // -------- 3D vehicles --------
  async _loadVehicles() {
    this.vehicles3d = true;
    this.models = {};
    const opts = { upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X, show: false, minimumPixelSize: 0, backFaceCulling: false };
    this._vehJobs = new Map();
    // each mode's default vehicle loads now; the others load when a trip picks them
    const jobs = [...new Set(Object.values(DEFAULT_VEHICLE))].map((id) => this.ensureVehicle(id));
    jobs.push((async () => {
      try {
        this.shadowModel = await Cesium.Model.fromGltfAsync({ url: shadowGlbUrl(), ...opts });
        this._steadyModel(this.shadowModel, new Cesium.Color(1, 1, 1, SHADOW_ALPHA));
        this.scene.primitives.add(this.shadowModel);
      } catch (e) { console.warn('shadow model failed', e); }
    })());
    await Promise.all(jobs);
    this.scene.light = new Cesium.DirectionalLight({ direction: new Cesium.Cartesian3(0, 0, -1), intensity: 2.4 });
  }

  // Load one vehicle (catalogue id) once; resolves when it is added. Blender-made files are Y-up
  // glTF, +X forward, in metres (scaled by their length); if one fails, the mode's code-built model.
  ensureVehicle(id) {
    const v = VEHICLE[id];
    if (!v || !this._vehJobs) return Promise.resolve();
    if (this._vehJobs.has(id)) return this._vehJobs.get(id);
    const opts = { show: false, minimumPixelSize: 0, backFaceCulling: false };
    const job = (async () => {
      let m;
      try { m = await Cesium.Model.fromGltfAsync({ ...opts, url: glbUrl(id), upAxis: Cesium.Axis.Y, forwardAxis: Cesium.Axis.X }); m.unitLen = v.len; }
      catch (e) { console.warn('vehicle file failed', id, e); }
      if (!m && v.built) {
        try { m = await Cesium.Model.fromGltfAsync({ ...opts, url: vehicleGlbUrl(v.built), upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X }); m.unitLen = 1; }
        catch (e) { console.warn('built-in vehicle failed', id, e); }
      }
      if (!m) return;
      this._steadyModel(m, Cesium.Color.WHITE);
      if (this.nightLights) this._lightModel(m);
      this.scene.primitives.add(m); this.models[id] = m;
      this.onVehicleLoaded?.(id);
    })();
    this._vehJobs.set(id, job);
    return job;
  }
  // every vehicle the current trip shows; an export waits (settle) until each one can be drawn
  async vehiclesForTrip({ settle = false } = {}) {
    if (!this.tl || !this.vehicles3d) return;
    const ids = [...new Set(this.tl.legs.map((l) => l.vehicle).filter(Boolean))];
    await Promise.all(ids.map((id) => this.ensureVehicle(id)));
    for (let i = 0; settle && i < 200 && !ids.every((id) => !this.models[id] || this.models[id].ready); i++) {
      this.render(); await new Promise((r) => setTimeout(r, 25));
    }
  }

  // Smooth playback: a Cesium Model rebuilds its draw commands (and, because of a Cesium quirk that
  // re-appends ATMOSPHERE_COLOR_CORRECT each time, recompiles its shaders) whenever its colour flips
  // between opaque and translucent, and its dynamic environment map re-renders the sky and reads it
  // back from the GPU (readPixels) as the model travels. Both caused 50–400 ms hitches, so models get
  // one fixed colour (fades are done with scale) and a fixed ambient light instead of the environment map.
  _steadyModel(m, color) {
    m.color = color;
    if (m !== this.shadowModel && color === Cesium.Color.WHITE) this._outline(m);
    if (m.environmentMapManager) m.environmentMapManager.enabled = false;
    // a fixed, even sky light instead (spherical-harmonic L00 term only) so models stay as bright
    const ibl = m.imageBasedLighting;
    if (ibl) ibl.sphericalHarmonicCoefficients = [new Cesium.Cartesian3(AMBIENT, AMBIENT, AMBIENT), ...Array.from({ length: 8 }, () => new Cesium.Cartesian3())];
  }

  // Black silhouette around the vehicles so a white plane still reads on light maps.
  // Set once (not per frame); size is in output pixels at 1080p, scaled with the video.
  setVehicleOutline(on, scaleK = this._outlineK || 1) {
    this.outlineOn = !!on; this._outlineK = scaleK;
    for (const m of Object.values(this.models || {})) this._outline(m);
  }
  _outline(m) {
    const size = this.outlineOn ? Math.max(1, 1.6 * (this._outlineK || 1)) : 0;
    if (m.silhouetteSize === size) return;
    m.silhouetteColor = Cesium.Color.BLACK;
    m.silhouetteSize = size;
  }

  get vehiclesReady() {
    return this.vehicles3d && Object.values(DEFAULT_VEHICLE).every((k) => this.models?.[k]);
  }

  _place(model, P, f, l, u, sx, sy, sz) {
    model.modelMatrix = new Cesium.Matrix4(
      f.x * sx, l.x * sy, u.x * sz, P.x,
      f.y * sx, l.y * sy, u.y * sz, P.y,
      f.z * sx, l.z * sy, u.z * sz, P.z,
      0, 0, 0, 1);
  }

  // Direction of travel along a leg at fraction L (world space), optionally flattened onto the ground.
  _legDir(leg, L, flat) {
    const C = Cesium.Cartesian3, dL = leg.path ? 0.025 : 0.004;
    const q0 = arcPoint(leg, Math.max(0, L - dL)), q1 = arcPoint(leg, Math.min(1, L + dL));
    const f = C.subtract(C.fromDegrees(q1.lon, q1.lat, q1.h), C.fromDegrees(q0.lon, q0.lat, q0.h), new C());
    if (flat) {
      const p = arcPoint(leg, L);
      const n = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(C.fromDegrees(p.lon, p.lat, 0), new C());
      C.subtract(f, C.multiplyByScalar(n, C.dot(f, n), new C()), f);
    }
    return C.magnitude(f) < 1e-9 ? null : C.normalize(f, f);
  }

  // Where the vehicle is and how it looks at time t. Consecutive flights share one plane:
  // it lands, stays parked on the city turning toward the next destination, then takes off
  // from standstill, pitching up gradually, instead of vanishing and re-appearing.
  _vehiclePose(tl, t) {
    const C = Cesium.Cartesian3, legs = tl.legs;
    const isPlane = (lg) => lg && !lg.path;
    const PRE = 0.45, POST = 0.5; // appear before the first takeoff / settle after the final landing
    let i = legs.findIndex((lg) => t >= lg.t0 && t <= lg.t1);
    if (i >= 0) {
      const leg = legs[i], ground = !!leg.path, mode = ground ? leg.mode : 'plane';
      const { x, L } = legState(leg, t);
      const p = arcPoint(leg, L);
      let f = this._legDir(leg, L, ground);
      if (!f) return null;
      let grow, alpha;
      if (ground) {
        const back = (s) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(s - 1, 3) + c1 * Math.pow(s - 1, 2); };
        grow = back(clamp01(x / 0.14)) * smooth((1 - x) / 0.07);
        alpha = smooth(x / 0.04) * smooth((1 - x) / 0.04);
      } else {
        // level at both ends, pitching into the climb / out of the descent
        const fh = this._legDir(leg, L, true);
        const w = smooth(x / 0.16) * smooth((1 - x) / 0.16);
        if (fh) { C.lerp(fh, f, w, f); C.normalize(f, f); }
        grow = 0.3 + 0.7 * smooth(x / 0.28) * smooth((1 - x) / 0.3);
        alpha = 1;
      }
      return { leg, ground, mode, p, f, grow, alpha };
    }
    // between flights: parked at the city, turning on the spot
    for (let j = 0; j < legs.length; j++) {
      const a = legs[j], b = legs[j + 1];
      if (isPlane(a) && isPlane(b) && t > a.t1 && t < b.t0) {
        const p = arcPoint(b, 0);
        const fa = this._legDir(a, 1, true), fb = this._legDir(b, 0, true);
        if (!fa || !fb) return null;
        const n = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(C.fromDegrees(p.lon, p.lat, 0), new C());
        const ang = Math.atan2(C.dot(C.cross(fa, fb, new C()), n), C.dot(fa, fb));
        const w = easeInOutCubic(clamp01((t - a.t1 - 0.06) / Math.max(0.05, b.t0 - a.t1 - 0.12)));
        const fr = C.add(C.multiplyByScalar(fa, Math.cos(ang * w), new C()), C.multiplyByScalar(C.cross(n, fa, new C()), Math.sin(ang * w), new C()), new C());
        return { leg: b, ground: false, mode: 'plane', p: { ...p, h: 0 }, f: C.normalize(fr, fr), grow: 0.3, alpha: 1 };
      }
    }
    // before the first flight of a run: the plane pops up on the runway
    for (let j = 0; j < legs.length; j++) {
      const b = legs[j];
      if (isPlane(b) && !isPlane(legs[j - 1]) && t >= b.t0 - PRE && t < b.t0) {
        const u = clamp01((t - (b.t0 - PRE)) / PRE);
        const f = this._legDir(b, 0, true); if (!f) return null;
        return { leg: b, ground: false, mode: 'plane', p: { ...arcPoint(b, 0), h: 0 }, f, grow: 0.3 * easeOutBackS(u), alpha: smooth(u / 0.35) };
      }
      // after the last flight of a run: it settles and shrinks away
      const a = b;
      if (isPlane(a) && !isPlane(legs[j + 1]) && t > a.t1 && t <= a.t1 + POST) {
        const u = clamp01((t - a.t1) / POST);
        const f = this._legDir(a, 1, true); if (!f) return null;
        return { leg: a, ground: false, mode: 'plane', p: { ...arcPoint(a, 1), h: 0 }, f, grow: 0.3 * (1 - easeInCubicS(u)), alpha: 1 - smooth((u - 0.5) / 0.5) };
      }
    }
    return null;
  }

  updateVehicle(t) {
    if (!this.models) return;
    for (const m of Object.values(this.models)) m.show = false;
    if (this.shadowModel) this.shadowModel.show = false;
    this.vehPose = null;
    const tl = this.tl;
    if (!this.vehicles3d || !tl) return;
    const pose = this._vehiclePose(tl, t);
    if (!pose) return;
    const { leg, ground, mode, p, grow, alpha } = pose;
    let { f } = pose;
    // the picked vehicle, or the mode's default while it loads
    let veh = VEHICLE[leg.vehicle]?.mode === mode ? VEHICLE[leg.vehicle] : VEHICLE[DEFAULT_VEHICLE[mode]];
    if (!this.models[veh.id]?.ready) veh = VEHICLE[DEFAULT_VEHICLE[mode]];
    const model = this.models[veh.id];
    if (!model) return;
    const C = Cesium.Cartesian3;
    const Pg = C.fromDegrees(p.lon, p.lat, 0);
    const n = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(Pg, new C());
    const l = C.normalize(C.cross(n, f, new C()), new C());
    const u = C.normalize(C.cross(f, l, new C()), new C());
    // constant on-screen size: metres per pixel at the model's distance
    const cam = this.scene.camera.positionWC;
    const k = Math.min(this.W, this.H) / 1080;
    const mpp = (d) => (2 * d * Math.tan(this.fovy / 2)) / this.H;
    const baseH = (ground ? 8 : p.h + 30) + groundAt(p.lon, p.lat);
    let P = C.fromDegrees(p.lon, p.lat, baseH);
    const toCam = C.normalize(C.subtract(cam, P, new C()), new C());
    if (C.dot(toCam, n) < -0.02 && !this.occluder.isPointVisible(P)) return;
    const s = veh.size * k * mpp(C.distance(cam, P)) * Math.max(grow, 0.001);
    let lift = 0.02 * s;
    if (mode === 'walk') lift += 0.05 * s * Math.abs(Math.sin(t * 9));
    else if (ground && mode !== 'ferry' && mode !== 'train') lift += 0.008 * s * Math.abs(Math.sin(t * 23));
    P = C.add(P, C.multiplyByScalar(n, lift, new C()), P);
    const sa = s * clamp01(alpha) / (model.unitLen || 1); // fade = shrink (colour stays fixed, see _steadyModel)
    this._place(model, P, f, l, u, sa, sa, sa);
    model.show = alpha > 0.01;
    // where the vehicle is, for the night lights drawn over the frame (q: world metres per real metre)
    if (alpha > 0.01) this.vehPose = { P: C.clone(P), f: C.clone(f), l: C.clone(l), u: C.clone(u), veh, mode, ground, h: ground ? 0 : p.h, q: model.unitLen === 1 ? sa / veh.len : sa, px: veh.size * k * Math.max(grow, 0.001) * clamp01(alpha), alpha: clamp01(alpha) };
    // soft shadow on the ground
    const sh = this.shadowModel;
    if (sh && alpha > 0.01) {
      let shA, sx, sy;
      const G = C.fromDegrees(p.lon, p.lat, 8 + groundAt(p.lon, p.lat));
      if (ground) {
        shA = 0.75 * alpha; sx = mode === 'walk' ? 0.22 * s : 0.58 * s; sy = mode === 'walk' ? 0.16 * s : 0.3 * s;
      } else {
        if (leg.H < 2000) shA = 0; else shA = 0.45 * alpha * smooth(p.h / (leg.H * 0.3 + 1));
        sx = sy = 0.42 * s;
      }
      const sG = s; // keep shadow just above the ground (no z-fighting with the globe)
      C.add(G, C.multiplyByScalar(n, 0.012 * sG, new C()), G);
      const fade = Math.min(1, shA / SHADOW_ALPHA); // fade = shrink (fixed colour)
      this._place(sh, G, f, l, n, sx * fade, sy * fade, 1);
      sh.show = shA > 0.01;
    }
    // key light from the upper left of the view, so models are lit the same way everywhere
    const cv = this.scene.camera;
    const dir = new C();
    C.add(C.multiplyByScalar(n, -1, new C()), C.multiplyByScalar(cv.rightWC, 0.55, new C()), dir);
    C.add(dir, C.multiplyByScalar(cv.directionWC, 0.3, new C()), dir);
    this.scene.light.direction = C.normalize(dir, dir);
  }

  setSize(W, H, fovyDeg) {
    this.container.style.width = W + 'px';
    this.container.style.height = H + 'px';
    this.viewer.resize();
    const fovy = (fovyDeg * Math.PI) / 180;
    // Cesium's fov is applied to the larger dimension
    const fov = H >= W ? fovy : 2 * Math.atan(Math.tan(fovy / 2) * (W / H));
    this.scene.camera.frustum.fov = fov;
    this.W = W; this.H = H; this.fovy = fovy;
  }

  setResolutionScale(s) { this.viewer.resolutionScale = s; }

  setStyle(style) {
    if (this.style === style) return;
    this.style = style;
    this._applyLook();
    this._blendImagery();
  }

  // -------- trip geometry --------
  clearTrip() {
    for (const p of this.tripPrims) this.scene.primitives.remove(p);
    this.tripPrims = []; this.legPrims = []; this.countryPrims.clear();
  }

  _add(p) { this.scene.primitives.add(p); this.tripPrims.push(p); return p; }

  _trailMaterial(css, alpha, edgeDark = 0.62, softEdge = 1.0, edgeLight = 0.0, lstyle = 0, dashes = 20) {
    return new Cesium.Material({
      fabric: {
        type: 'Trail' + uid++,
        uniforms: { color: Cesium.Color.fromCssColorString(css).withAlpha(alpha), progress: 0.0, edgeDark, softEdge, edgeLight, lstyle, dashes, done: 0.0 },
        source: TRAIL_SRC,
      },
      translucent: () => true,
    });
  }

  // 3D relief: 'off', 'on' or 'bold' (heights × 1.6). The trip is rebuilt once its tiles are in.
  setTerrain(mode, { rebuild = true } = {}) {
    const on = mode === 'on' || mode === 'bold', scale = mode === 'bold' ? 1.6 : 1;
    if (on === terrain.on && scale === terrain.scale && this._terrainSet) return;
    this._terrainSet = true;
    terrain.on = on; terrain.scale = scale;
    this._terrainProvs ||= {};
    this.scene.globe.terrainProvider = on ? (this._terrainProvs[scale] ||= makeTerrainProvider(Cesium, scale)) : new Cesium.EllipsoidTerrainProvider();
    if (rebuild && this._tripArgs) this.buildTrip(...this._tripArgs);
  }

  // load the relief the trip sits on, then rebuild its geometry at those heights (once)
  _prepareTerrain(tl) {
    if (!terrain.on) { this.terrainReady = Promise.resolve(); return; }
    const pts = [], cam = [];
    for (const p of tl.places) { pts.push([p.lon, p.lat]); cam.push([p.lon, p.lat]); }
    for (const leg of tl.legs) {
      const M = leg.arc.M, step = Math.max(1, Math.floor(M / 400));
      for (let j = 0; j <= M; j += step) {
        const p = arcPoint(leg, j / M);
        if (leg.path) pts.push([p.lon, p.lat]);
        if (j % (step * 4) === 0) cam.push([p.lon, p.lat]);
      }
    }
    const myTl = tl;
    this.terrainReady = prepareTerrain(pts, cam).then((fresh) => {
      if (fresh && this.tl === myTl && this._tripArgs) { this._terrainRebuild = true; this.buildTrip(...this._tripArgs); this._terrainRebuild = false; this.onTerrain?.(); }
    });
  }

  buildTrip(tl, countryByIso, scaleK) {
    this.clearTrip();
    this.tl = tl;
    this._tripArgs = [tl, countryByIso, scaleK];
    if (!this._terrainRebuild) this._prepareTerrain(tl);
    this.vehiclesForTrip();
    if (scaleK && scaleK !== this._outlineK) this.setVehicleOutline(this.outlineOn, scaleK);
    const journey = tl.style === 'journey';
    this.setStyle(tl.style);
    const ls = LINE_STYLE_IDS[this.lineStyle] ?? 0;
    // neon and contrail need room for their soft glow on either side of the core
    const styleW = ls === 1 ? 2.1 : ls === 3 ? 1.7 : 1;
    const lineW = Math.max(1.5, (journey ? 7.5 : 6.5) * scaleK * (this.lineScale || 1) * styleW);
    // routes
    for (const leg of tl.legs) {
      const M = leg.arc.M;
      const positions = [];
      for (let j = 0; j <= M; j++) {
        const p = arcPoint(leg, j / M);
        positions.push(Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.h + (leg.path ? 8 : 30) + groundAt(p.lon, p.lat)));
      }
      // dash / band count: more for longer legs (the camera frames each leg, so on-screen length is similar)
      const deg = (Math.acos(Math.max(-1, Math.min(1, leg.aV[0] * leg.bV[0] + leg.aV[1] * leg.bV[1] + leg.aV[2] * leg.bV[2]))) * 180) / Math.PI;
      const dashes = Math.round(Math.max(10, Math.min(70, 14 + 7 * Math.log2(1 + deg * 3))) / (this.lineScale || 1));
      const mat = journey ? this._trailMaterial(leg.color, 1.0, 1.0, 0.6, 0.55, ls, dashes) : this._trailMaterial(leg.color, 1.0, 0.62, 1.0, 0.0, ls, dashes);
      const arcPrim = this._add(new Cesium.Primitive({
        geometryInstances: new Cesium.GeometryInstance({
          geometry: new Cesium.PolylineGeometry({
            positions, width: lineW, arcType: Cesium.ArcType.NONE,
            vertexFormat: Cesium.PolylineMaterialAppearance.VERTEX_FORMAT,
          }),
        }),
        appearance: new Cesium.PolylineMaterialAppearance({ material: mat, translucent: true, ...arcShaders() }),
        asynchronous: false,
      }));
      // ground shadow (even geodesic spacing so st.s == geodesic fraction)
      const gpos = [];
      const G = 160;
      for (let j = 0; j <= G; j++) {
        const [lon, lat] = toLonLat(slerp(leg.aV, leg.bV, j / G));
        gpos.push(Cesium.Cartesian3.fromDegrees(lon, lat, 0));
      }
      const smat = this._trailMaterial('#000000', 0.28, 1.0, 1.0);
      let shadowPrim = null;
      if (leg.H > 2000 && !leg.path && ls !== 3) { // flights cast a ground shadow in both styles
        shadowPrim = this._add(new Cesium.GroundPolylinePrimitive({
          geometryInstances: new Cesium.GeometryInstance({
            geometry: new Cesium.GroundPolylineGeometry({ positions: gpos, width: lineW * 0.9 }),
          }),
          appearance: new Cesium.PolylineMaterialAppearance({ material: smat }),
          asynchronous: false,
        }));
      }
      this.legPrims.push({ leg, mat, smat, arcPrim, shadowPrim });
    }
    // countries
    this._hlMap();
    const used = new Set(tl.segs.map((s) => s.cc));
    for (const cc of used) {
      const f = countryByIso.get(cc);
      if (!f) continue;
      this._buildCountry(cc, f, scaleK);
    }
  }

  _buildCountry(cc, f, scaleK) {
    const fillInstances = [], lineInstances = [];
    for (const poly of f.geometry.coordinates) {
      const outer = poly[0];
      if (outer.length < 4) continue;
      let a = 999, b = 999, c = -999, d = -999;
      for (const p of outer) { a = Math.min(a, p[0]); c = Math.max(c, p[0]); b = Math.min(b, p[1]); d = Math.max(d, p[1]); }
      const span = Math.max(c - a, d - b);
      if (span < 0.04) continue;
      const toPos = (ring) => Cesium.Cartesian3.fromDegreesArray(ring.flat());
      const holes = poly.slice(1).filter((h) => h.length >= 4).map((h) => new Cesium.PolygonHierarchy(toPos(h)));
      fillInstances.push(new Cesium.GeometryInstance({
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(toPos(outer), holes),
          vertexFormat: Cesium.MaterialAppearance.MaterialSupport.BASIC.vertexFormat,
        }),
      }));
      if (span >= 0.12) {
        lineInstances.push(toPos(outer));
      }
    }
    if (!fillInstances.length) return;
    const fillMat = Cesium.Material.fromType('Color', { color: new Cesium.Color(0.68, 0.81, 1.0, 0.0) });
    const fill = this._add(new Cesium.GroundPrimitive({
      geometryInstances: fillInstances,
      appearance: new Cesium.MaterialAppearance({ material: fillMat, flat: true, translucent: true, faceForward: false }),
      asynchronous: false,
      classificationType: Cesium.ClassificationType.TERRAIN,
    }));
    const lineMat = new Cesium.Material({
      fabric: {
        type: 'Outline' + uid++,
        uniforms: { color: this._hlColorFor(cc), alpha: 0.0, trace: 0.0 },
        source: OUTLINE_SRC,
      },
      translucent: () => true,
    });
    const hl = this.hlOpts || HL_DEFAULTS;
    const lineW = Math.max(1.5, 4.6 * scaleK * (hl.width || 1));
    const lines = (w) => lineInstances.map((positions) => new Cesium.GeometryInstance({ geometry: new Cesium.GroundPolylineGeometry({ positions, width: w, loop: false }) }));
    let glow = null, glowMat = null;
    if (hl.glow && lineInstances.length) {
      glowMat = new Cesium.Material({
        fabric: { type: 'Glow' + uid++, uniforms: { color: this._hlColorFor(cc), alpha: 0.0, trace: 0.0 }, source: GLOW_SRC },
        translucent: () => true,
      });
      glow = this._add(new Cesium.GroundPolylinePrimitive({
        geometryInstances: lines(lineW * 3.2 + 8 * scaleK),
        appearance: new Cesium.PolylineMaterialAppearance({ material: glowMat }),
        asynchronous: false,
      }));
      glow.show = false;
    }
    const line = lineInstances.length ? this._add(new Cesium.GroundPolylinePrimitive({
      geometryInstances: lines(lineW),
      appearance: new Cesium.PolylineMaterialAppearance({ material: lineMat }),
      asynchronous: false,
    })) : null;
    fill.show = false; if (line) line.show = false;
    this.countryPrims.set(cc, { fill, fillMat, line, lineMat, glow, glowMat });
  }

  // -------- per-frame --------
  applyCamera(t) {
    this.night = this.tl ? nightAt(this.tl, t) : 0;
    const c = cameraAt(this.tl, t);
    this.cam = c;
    // over mountains the camera aims at the ground, not sea level (matters only up close)
    const gw = terrain.on ? smooth((90e3 - c.range) / 60e3) : 0;
    const target = Cesium.Cartesian3.fromDegrees(c.lon, c.lat, gw ? cameraGroundAt(c.lon, c.lat) * gw : 0);
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(target);
    const E = Cesium.Matrix4.getColumn(enu, 0, new Cesium.Cartesian4());
    const N = Cesium.Matrix4.getColumn(enu, 1, new Cesium.Cartesian4());
    const U = Cesium.Matrix4.getColumn(enu, 2, new Cesium.Cartesian4());
    const h = (c.heading * Math.PI) / 180;
    let tau = (c.tilt * Math.PI) / 180;
    const hv = [E.x * Math.sin(h) + N.x * Math.cos(h), E.y * Math.sin(h) + N.y * Math.cos(h), E.z * Math.sin(h) + N.z * Math.cos(h)];
    if (gw && tau > 0.05) {
      // a ridge between the camera and its target: lean back towards overhead just enough to see
      // over it (the steepest tilt whose sight line clears the ground at 10 points along the way)
      const hT = Cesium.Cartographic.fromCartesian(target).height, xMax = c.range * Math.sin(tau);
      let allowed = tau;
      for (let k = 1; k <= 10; k++) {
        const x = (xMax * k) / 10;
        const q = Cesium.Cartographic.fromCartesian(new Cesium.Cartesian3(target.x - hv[0] * x, target.y - hv[1] * x, target.z - hv[2] * x));
        const rise = groundAt(Cesium.Math.toDegrees(q.longitude), Cesium.Math.toDegrees(q.latitude)) + 150 - hT;
        if (rise > 0) allowed = Math.min(allowed, Math.atan2(x, rise));
      }
      tau = tau + (allowed - tau) * gw;
    }
    const st = Math.sin(tau), ct = Math.cos(tau);
    const off = [(-hv[0] * st + U.x * ct) * c.range, (-hv[1] * st + U.y * ct) * c.range, (-hv[2] * st + U.z * ct) * c.range];
    let pos = new Cesium.Cartesian3(target.x + off[0], target.y + off[1], target.z + off[2]);
    let dir = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(-off[0], -off[1], -off[2]), new Cesium.Cartesian3());
    if (gw) {
      // never inside a mountain: keep 300 m over the ground below the camera, still aimed at the target
      const cg = Cesium.Cartographic.fromCartesian(pos), lon = Cesium.Math.toDegrees(cg.longitude), lat = Cesium.Math.toDegrees(cg.latitude);
      const floor = cameraGroundAt(lon, lat) + 300;
      if (cg.height < floor) {
        pos = Cesium.Cartesian3.fromDegrees(lon, lat, floor);
        dir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(target, pos, new Cesium.Cartesian3()), dir);
      }
    }
    let up = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(hv[0] * ct + U.x * st, hv[1] * ct + U.y * st, hv[2] * ct + U.z * st), new Cesium.Cartesian3());
    // (square to the view direction again if the camera was lifted)
    up = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(up, Cesium.Cartesian3.multiplyByScalar(dir, Cesium.Cartesian3.dot(up, dir), new Cesium.Cartesian3()), up), up);
    this.scene.camera.setView({ destination: pos, orientation: { direction: dir, up } });
    this.occluder.cameraPosition = this.scene.camera.positionWC;
    this._blendImagery();
  }

  applyAnimation(t) {
    const tl = this.tl;
    // moonlit vehicles as the night rolls in (steps of 5% so models aren't relit every frame)
    const nk = Math.round((this.night || 0) * 20) / 20;
    if (nk !== (this._nightK || 0) && !this.nightLights) { this._nightK = nk; for (const m of Object.values(this.models || {})) this._lightModel(m); }
    this.updateVehicle(t);
    for (const lp of this.legPrims) {
      const { leg } = lp;
      let L = 0;
      if (t >= leg.t1) L = 1; else if (t > leg.t0) L = legState(leg, t).L;
      lp.mat.uniforms.progress = L;
      lp.mat.uniforms.done = clamp01((t - leg.t1) / 1.2);
      lp.arcPrim.show = L > 0.0005;
      if (lp.shadowPrim) {
        const u = L >= 1 ? 1 : arcPoint(leg, L).u;
        lp.smat.uniforms.progress = u;
        lp.shadowPrim.show = u > 0.0005;
      }
    }
    // countries. persist: 'flash' = fill pulses on entry (outline held while there in recap,
    // flashed in journey); 'current' = fill and outline held while in the country;
    // 'visited' = every visited country stays lit to the end.
    const hl = this.hlOpts || HL_DEFAULTS;
    const J = tl.style === 'journey';
    const persist = hl.persist || 'flash';
    const state = new Map();
    for (const [si, s] of tl.segs.entries()) {
      const skip = J && si === 0; // journey: the home country isn't highlighted
      const pulse = smooth((t - s.tIn) / 0.25) * (1 - smooth((t - (s.tIn + 0.6)) / 0.4));
      const inside = smooth((t - s.tIn) / 0.12) * (1 - smooth((t - s.tOut) / 0.45));
      const visited = smooth((t - s.tIn) / 0.25);
      let fillA = pulse, strokeA;
      if (persist === 'flash') strokeA = J ? smooth((t - s.tIn) / 0.12) * (1 - smooth((t - s.tIn - 1.1) / 0.5)) : inside;
      else if (persist === 'current') { strokeA = inside; fillA = Math.max(pulse, inside * 0.55); }
      else { strokeA = Math.max(inside, visited * 0.6); fillA = Math.max(pulse, visited * 0.5); }
      if (skip) fillA = strokeA = 0;
      const trace = hl.trace === false ? 2 : Math.max(0, (t - s.tIn) / 0.75) * 1.3;
      const prev = state.get(s.cc);
      if (!prev || strokeA > prev.strokeA || fillA > prev.fillA) {
        state.set(s.cc, {
          fillA: Math.max(fillA, prev?.fillA || 0),
          strokeA: Math.max(strokeA, prev?.strokeA || 0),
          trace: strokeA >= (prev?.strokeA || 0) ? trace : prev.trace,
        });
      }
    }
    const showFill = hl.mode === 'both' || hl.mode === 'fill', showLine = hl.mode === 'both' || hl.mode === 'outline';
    for (const [cc, cp] of this.countryPrims) {
      const st = state.get(cc) || { fillA: 0, strokeA: 0, trace: 0 };
      if (!showFill) st.fillA = 0;
      if (!showLine) st.strokeA = 0;
      const fa = Math.min(0.9, (J ? 0.24 : 0.34) * (hl.fill ?? 1) * st.fillA);
      const hc = this._hlColorFor(cc);
      cp.fillMat.uniforms.color = new Cesium.Color(hc.red, hc.green, hc.blue, fa);
      cp.fill.show = fa > 0.002;
      if (cp.line) {
        cp.lineMat.uniforms.alpha = st.strokeA;
        cp.lineMat.uniforms.trace = Math.min(st.trace, 2.0);
        cp.line.show = st.strokeA > 0.002;
      }
      if (cp.glow) {
        cp.glowMat.uniforms.alpha = st.strokeA;
        cp.glowMat.uniforms.trace = Math.min(st.trace, 2.0);
        cp.glow.show = st.strokeA > 0.002;
      }
    }
  }

  render() { this.scene.render(this.fixedTime); }

  // Export helper: render future camera poses once so their imagery requests are
  // already in flight (and cached) by the time those frames are rendered.
  prefetch(times) {
    for (const t of times) {
      if (t > this.tl.duration + 0.5) continue;
      this.applyCamera(t);
      this.render();
    }
  }

  isSettled() {
    if (!this.scene.globe.tilesLoaded) return false;
    for (const p of this.tripPrims) if (p.show && p.ready === false) return false;
    if (this.models) for (const m of Object.values(this.models)) if (m.show && !m.ready) return false;
    return true;
  }

  async renderSettled(maxMs = 20000) {
    const t0 = performance.now();
    this.render();
    let stable = 0;
    while (performance.now() - t0 < maxMs) {
      if (this.isSettled()) { if (++stable >= 2) break; } else stable = 0;
      await new Promise((r) => setTimeout(r, 4));
      this.render();
    }
    this.render();
  }

  // -------- projection helpers for the 2D overlay --------
  // A point on the current vehicle, in its own frame (real metres: forward, left, up), on screen.
  // facing: how much the direction (dx, dy, dz) points at the camera (-1..1), for lamps that face away.
  vehPoint(x, y, z, dir) {
    const v = this.vehPose; if (!v) return null;
    const C = Cesium.Cartesian3, q = v.q;
    const W = C.clone(v.P);
    C.add(W, C.multiplyByScalar(v.f, x * q, new C()), W);
    C.add(W, C.multiplyByScalar(v.l, y * q, new C()), W);
    C.add(W, C.multiplyByScalar(v.u, z * q, new C()), W);
    const fn = Cesium.SceneTransforms.worldToWindowCoordinates || Cesium.SceneTransforms.wgs84ToWindowCoordinates;
    const w = fn(this.scene, W, new Cesium.Cartesian2());
    if (!w) return null;
    let facing = 1;
    if (dir) {
      const D = C.multiplyByScalar(v.f, dir[0], new C());
      C.add(D, C.multiplyByScalar(v.l, dir[1], new C()), D);
      C.add(D, C.multiplyByScalar(v.u, dir[2], new C()), D);
      const toCam = C.normalize(C.subtract(this.scene.camera.positionWC, W, new C()), new C());
      facing = C.dot(C.normalize(D, D), toCam);
    }
    return { x: w.x, y: w.y, facing };
  }
  // the ground straight below a point of the flying vehicle (for a helicopter's searchlight)
  vehGround(x, y) {
    const v = this.vehPose; if (!v) return null;
    const p = this.vehPoint(x, y, 0); if (!p) return null;
    const C = Cesium.Cartesian3, W = C.clone(v.P);
    C.add(W, C.multiplyByScalar(v.f, x * v.q, new C()), W);
    const c = Cesium.Cartographic.fromCartesian(W);
    return this.project(Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude), 8);
  }

  // Night look: vehicles lit by a dim blue moonlight so their own lamps stand out.
  setNightLights(on) {
    this.nightLights = !!on;
    for (const m of Object.values(this.models || {})) this._lightModel(m);
  }
  _lightModel(m) {
    const k = this.nightLights ? 1 : this._nightK || 0; // 0 day … 1 moonlight
    const mix = (a, b) => a + (b - a) * k;
    m.lightColor = k > 0 ? new Cesium.Cartesian3(mix(2.4, 1.15), mix(2.4, 1.25), mix(2.4, 1.6)) : undefined;
    const A = [mix(AMBIENT, 0.55), mix(AMBIENT, 0.62), mix(AMBIENT, 0.85)];
    const ibl = m.imageBasedLighting;
    if (ibl) ibl.sphericalHarmonicCoefficients = [new Cesium.Cartesian3(...A), ...Array.from({ length: 8 }, () => new Cesium.Cartesian3())];
  }

  project(lon, lat, h = 0) {
    const c = Cesium.Cartesian3.fromDegrees(lon, lat, h + groundAt(lon, lat), Cesium.Ellipsoid.WGS84, this._c3);
    const fn = Cesium.SceneTransforms.worldToWindowCoordinates || Cesium.SceneTransforms.wgs84ToWindowCoordinates;
    const w = fn(this.scene, c, this._c2);
    if (!w) return null;
    // horizon factor: how much the surface normal faces the camera
    const cam = this.scene.camera.positionWC;
    const n = Cesium.Cartesian3.normalize(c, new Cesium.Cartesian3());
    const v = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(cam, c, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const facing = Cesium.Cartesian3.dot(n, v);
    const visible = h > 0 ? this.occluder.isPointVisible(c) : facing > 0;
    return { x: w.x, y: w.y, visible, facing };
  }

  cameraVectors() {
    const c = this.scene.camera;
    return { pos: c.positionWC, dir: c.directionWC, up: c.upWC, right: c.rightWC };
  }
}
