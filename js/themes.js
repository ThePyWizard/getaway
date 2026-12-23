// Map themes and route-colour presets.
// A theme = the imagery the globe is drawn with (near: level-locked tiles used when zoomed in;
// far: optional whole-globe layer that fades in when zoomed out), its colour grade, an optional
// colour tint over everything, and the colours around it (space background, highlight).
// Values given as { recap, journey } differ per animation style.
import { PALETTE } from './timeline.js';

const GIBS = (layer, ext, date = '') =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${date ? date + '/' : ''}GoogleMapsCompatible_Level8/{z}/{y}/{x}.${ext}`;
const ESRI = (svc) => `https://{s}.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`;
const ESRI_SUB = ['server', 'services'];
const SAT = { url: ESRI('World_Imagery'), sub: ESRI_SUB, max: 17, esriSat: true };
const SAT_CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics';

export const MAP_THEMES = [
  {
    id: 'satellite', name: 'Satellite', blurb: 'Real photos of Earth',
    near: SAT,
    far: {
      recap: { url: GIBS('BlueMarble_NextGeneration', 'jpeg'), max: 8, grade: { contrast: 1.0, saturation: 1.08, brightness: 1.12, gamma: 1.08 } },
      journey: { url: GIBS('BlueMarble_ShadedRelief_Bathymetry', 'jpeg'), max: 8, grade: { contrast: 1.05, saturation: 1.15, brightness: 1.08 } },
    },
    fade: { recap: [600e3, 1800e3], journey: [450e3, 1300e3] },
    grade: {
      recap: { contrast: 1.12, saturation: 0.98, brightness: 0.88, gamma: 0.9 },
      journey: { contrast: 1.08, saturation: 1.22, brightness: 1.0, gamma: 0.92 },
    },
    bg: { recap: '#060a13', journey: '#1a1a1c' }, base: '#0b1626', highlight: '#84BDFF',
    credit: 'Imagery: NASA, Esri, Maxar, Earthstar Geographics',
  },
  {
    id: 'night', name: 'Night lights', blurb: 'City lights from space',
    near: SAT,
    far: { url: GIBS('VIIRS_Black_Marble', 'png', '2016-01-01'), max: 8, grade: { brightness: 1.25, contrast: 1.12, saturation: 1.1 } },
    fade: [350e3, 1400e3],
    grade: { saturation: 0.0, brightness: 0.42, contrast: 1.25, gamma: 0.85 },
    tint: { color: '#1a2350', alpha: 0.28 },
    bg: '#020308', base: '#04060b', highlight: '#FFC86B',
    credit: 'Imagery: NASA Black Marble, Esri, Maxar, Earthstar Geographics',
  },
  {
    id: 'dark', name: 'Midnight', blurb: 'Moody black & white',
    near: SAT,
    grade: { saturation: 0.0, brightness: 0.62, contrast: 1.3, gamma: 0.9 },
    bg: '#05070b', base: '#121418', highlight: '#E8ECF5', credit: SAT_CREDIT,
  },
  {
    id: 'blueprint', name: 'Blueprint', blurb: 'Deep blue, brand look',
    near: SAT,
    grade: { saturation: 0.0, brightness: 0.75, contrast: 1.35 },
    tint: { color: '#1557FF', alpha: 0.5 },
    bg: '#030b24', base: '#0A1F5C', highlight: '#BFD3FF', credit: SAT_CREDIT,
  },
  {
    id: 'light', ink: 'dark', name: 'Paper', blurb: 'Soft grey relief',
    near: { url: ESRI('World_Shaded_Relief'), sub: ESRI_SUB, max: 13 },
    grade: { saturation: 0.0, brightness: 1.12, contrast: 0.92, gamma: 1.1 },
    bg: '#0d1017', base: '#e8e8e4', highlight: '#1557FF', credit: 'Map: Esri, USGS, NOAA',
  },
  {
    id: 'atlas', ink: 'dark', name: 'Atlas', blurb: 'Classic physical map',
    near: { url: ESRI('World_Terrain_Base'), sub: ESRI_SUB, max: 9 },
    far: { url: ESRI('World_Physical_Map'), sub: ESRI_SUB, max: 8, grade: { saturation: 1.2, contrast: 1.05 } },
    fade: [500e3, 1600e3],
    grade: { saturation: 1.35, contrast: 1.1 },
    bg: '#0b1220', base: '#a9cbe0', highlight: '#E5484D', credit: 'Map: Esri, USGS, NOAA, NASA',
  },
  {
    id: 'vintage', ink: 'dark', name: 'Vintage', blurb: 'Old explorer’s chart',
    near: { url: ESRI('World_Shaded_Relief'), sub: ESRI_SUB, max: 13 },
    grade: { saturation: 0.0, contrast: 1.05, brightness: 1.0, gamma: 1.05 },
    tint: { color: '#B07A3A', alpha: 0.4 },
    bg: '#120d08', base: '#cdb48f', highlight: '#7A3A12', credit: 'Map: Esri, USGS, NOAA',
  },
  {
    id: 'terrain', ink: 'dark', name: 'Terrain', blurb: 'Mountains and valleys',
    near: { url: ESRI('World_Terrain_Base'), sub: ESRI_SUB, max: 9 },
    grade: { contrast: 1.12, saturation: 0.95, brightness: 0.96 },
    bg: '#0a0f16', base: '#e4e0d4', highlight: '#1557FF', credit: 'Map: Esri, USGS, NOAA',
  },
  {
    id: 'ocean', ink: 'dark', name: 'Ocean', blurb: 'Seafloor in deep blues',
    near: { url: ESRI('Ocean/World_Ocean_Base'), sub: ESRI_SUB, max: 10 },
    grade: { contrast: 1.08, saturation: 1.15 },
    bg: '#04101c', base: '#9cc3dc', highlight: '#FF8A3D', credit: 'Map: Esri, GEBCO, NOAA, Garmin',
  },
];
export const THEME_BY_ID = Object.fromEntries(MAP_THEMES.map((t) => [t.id, t]));
export const themeOf = (id) => THEME_BY_ID[id] || THEME_BY_ID.satellite;

// values written as { recap, journey } → the one for this style
export const forStyle = (v, style) => (v && typeof v === 'object' && !Array.isArray(v) && ('recap' in v || 'journey' in v) ? v[style === 'journey' ? 'journey' : 'recap'] : v);

// a small real tile from the theme's source, for the picker
export function themeThumb(theme) {
  const src = forStyle(theme.far, 'recap') || theme.near;
  const sub = src.sub || theme.near.sub;
  return src.url.replace('{s}', sub ? sub[0] : '').replace('{z}', 2).replace('{x}', 2).replace('{y}', 1);
}

export const ROUTE_PALETTES = {
  rainbow: { name: 'Rainbow', colors: PALETTE },
  sunset: { name: 'Sunset', colors: ['#FF5E62', '#FF9966', '#FFC94D', '#F76B9C', '#FF7B54'] },
  ocean: { name: 'Lagoon', colors: ['#3FA9F5', '#2EC4B6', '#5EEAD4', '#7DD3FC', '#38BDF8'] },
};
export const ROUTE_SOLIDS = ['#FFFFFF', '#1557FF', '#3D8BF7', '#FF4D4D', '#FFB020', '#22C55E', '#A855F7', '#FF5FA2', '#111827'];

// settings.routeColor: 'auto' | palette id | '#rrggbb'  →  colours the legs cycle through (null = style default)
export function routePalette(routeColor) {
  if (!routeColor || routeColor === 'auto') return null;
  if (ROUTE_PALETTES[routeColor]) return ROUTE_PALETTES[routeColor].colors;
  if (/^#[0-9a-f]{6}$/i.test(routeColor)) return [routeColor];
  return null;
}

// ---- route line styles (rendered by the trail shader in scene.js) ----
export const LINE_STYLES = [
  { id: 'line', name: 'Line' },
  { id: 'neon', name: 'Neon' },
  { id: 'progress', name: 'Progress' },
  { id: 'contrail', name: 'Contrail' },
  { id: 'dashed', name: 'Dashed' },
];
export const LINE_STYLE_IDS = { line: 0, neon: 1, progress: 2, contrail: 3, dashed: 4 };

// ---- city label styles (drawn by overlay.js) ----
// 'auto' = the animation style's own look (recap: text with shadow, journey: dark pill)
export const LABEL_STYLES = [
  { id: 'auto', name: 'Auto' },
  { id: 'shadow', name: 'Shadow' },
  { id: 'outline', name: 'Outline' },
  { id: 'pill', name: 'Dark pill' },
  { id: 'light', name: 'Light pill' },
  { id: 'glass', name: 'Glass' },
  { id: 'accent', name: 'Colour' },
  { id: 'tag', name: 'Pin tag' },
];
export const LABEL_FONTS = {
  inter: { name: 'Modern', family: '"Inter", sans-serif', weight: 700, scale: 1 },
  figtree: { name: 'Friendly', family: '"Figtree", sans-serif', weight: 800, scale: 1.02 },
  serif: { name: 'Elegant', family: '"Playfair Display", Georgia, serif', weight: 700, scale: 1.02 },
  poster: { name: 'Poster', family: '"Bebas Neue", Impact, sans-serif', weight: 400, scale: 1.22, spacing: 0.04 },
  mono: { name: 'Typewriter', family: '"Space Mono", monospace', weight: 700, scale: 0.88 },
  hand: { name: 'Handwritten', family: '"Caveat", cursive', weight: 700, scale: 1.3 },
};
export const LABEL_DEFAULTS = { style: 'auto', font: 'inter', size: 1, flag: true, caps: false };

// Landing pulse: what happens on the map when a plane / vehicle arrives (overlay.js drawLanding).
export const LANDING_PULSES = [
  { id: 'shockwave', name: 'Shockwave', blurb: 'Flash, two ground waves and sparks' },
  { id: 'wave', name: 'Single wave', blurb: 'One clean shockwave rolling out' },
  { id: 'ripple', name: 'Ripple', blurb: 'Soft rings like a drop in water' },
  { id: 'beacon', name: 'Beacon', blurb: 'A beam of light shoots skyward' },
  { id: 'burst', name: 'Firework', blurb: 'Rays and confetti burst outward' },
  { id: 'minimal', name: 'Minimal', blurb: 'Just the ring popping in' },
];
