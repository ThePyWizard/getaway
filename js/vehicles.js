// Vehicle catalogue for the transport picker. Each vehicle travels like its `mode` (flight arc,
// roads, rails, sea, trails); `size` is its on-screen length in px at 1080p and `len` its real
// length in metres (the model's X extent), so the scene can scale every model to its size.
// Models: assets/vehicles3d/<id>.glb, built in Blender by tools/blender/vehicles.py + fleet.py
// (Y-up glTF, +X forward, origin on the ground in the middle). `built` names the code-built model
// in js/models.js used if the file fails to load. Picker tiles: assets/vehicles/<id>.png, rendered
// by tools/blender/thumbs.py.
export const VEHICLE_CATS = [
  { id: 'air', name: 'Air' },
  { id: 'road', name: 'Road' },
  { id: 'rail', name: 'Rail' },
  { id: 'sea', name: 'Sea' },
  { id: 'foot', name: 'Bike & walk' },
];
export const VEHICLES_LIST = [
  { id: 'airliner', name: 'Airliner', cat: 'air', mode: 'plane', size: 150, len: 37.6, built: 'plane' },
  { id: 'privatejet', name: 'Private jet', cat: 'air', mode: 'plane', size: 140, len: 21.5 },
  { id: 'propplane', name: 'Light aircraft', cat: 'air', mode: 'plane', size: 118, len: 9.15 },
  { id: 'helicopter', name: 'Helicopter', cat: 'air', mode: 'plane', size: 128, len: 13.2 },
  { id: 'sedan', name: 'Saloon', cat: 'road', mode: 'car', size: 92, len: 4.83, built: 'car' },
  { id: 'hatchback', name: 'Hatchback', cat: 'road', mode: 'car', size: 88, len: 4.31 },
  { id: 'suv', name: 'SUV', cat: 'road', mode: 'car', size: 96, len: 4.69 },
  { id: 'sportscar', name: 'Sports car', cat: 'road', mode: 'car', size: 94, len: 4.63 },
  { id: 'pickup', name: 'Pickup', cat: 'road', mode: 'car', size: 100, len: 5.45 },
  { id: 'van', name: 'Minibus', cat: 'road', mode: 'bus', size: 100, len: 5.97, built: 'bus' },
  { id: 'motorhome', name: 'Motorhome', cat: 'road', mode: 'bus', size: 108, len: 7.04 },
  { id: 'citybus', name: 'City bus', cat: 'road', mode: 'bus', size: 124, len: 12.23 },
  { id: 'doubledecker', name: 'Double-decker', cat: 'road', mode: 'bus', size: 118, len: 10.81 },
  { id: 'deliverytruck', name: 'Box truck', cat: 'road', mode: 'bus', size: 112, len: 7.56 },
  { id: 'scooter', name: 'Scooter', cat: 'road', mode: 'motorbike', size: 104, len: 2.25, built: 'motorbike' },
  { id: 'train', name: 'Intercity train', cat: 'rail', mode: 'train', size: 160, len: 26.72 },
  { id: 'tram', name: 'Tram', cat: 'rail', mode: 'train', size: 140, len: 17.99 },
  { id: 'ferry', name: 'Ferry', cat: 'sea', mode: 'ferry', size: 132, len: 60.4, built: 'ferry' },
  { id: 'yacht', name: 'Motor yacht', cat: 'sea', mode: 'ferry', size: 126, len: 22.19 },
  { id: 'sailboat', name: 'Sailboat', cat: 'sea', mode: 'ferry', size: 112, len: 10.99 },
  { id: 'hiker', name: 'Hiker', cat: 'foot', mode: 'walk', size: 92, len: 1.7, built: 'walk' },
  { id: 'bicycle', name: 'Bicycle', cat: 'foot', mode: 'motorbike', size: 88, len: 1.76 },
];
// width and height in metres (wingspan for aircraft), measured from the models, for the night lights
const DIMS = {
  airliner: [34.50, 8.40], bicycle: [0.6, 1.1], citybus: [2.80, 3.39], deliverytruck: [2.76, 3.55], doubledecker: [2.80, 4.39], ferry: [15.80, 19.90], hatchback: [1.94, 1.46], helicopter: [11.00, 3.95],
  hiker: [0.56, 1.81], motorhome: [2.60, 3.36], pickup: [2.06, 1.80], privatejet: [19.20, 3.75], propplane: [11.00, 2.70], sailboat: [3.58, 16.00], scooter: [0.72, 1.71], sedan: [1.98, 1.46],
  sportscar: [2.02, 1.24], suv: [2.02, 1.75], train: [2.95, 4.86], tram: [2.45, 4.30], van: [2.40, 2.62], yacht: [5.47, 6.75],
};
for (const v of VEHICLES_LIST) [v.w, v.h] = DIMS[v.id] || [v.len * 0.4, v.len * 0.3];
export const VEHICLE = Object.fromEntries(VEHICLES_LIST.map((v) => [v.id, v]));
// the vehicle a mode uses unless one is picked
export const DEFAULT_VEHICLE = { plane: 'airliner', car: 'sedan', bus: 'van', motorbike: 'scooter', train: 'train', ferry: 'ferry', walk: 'hiker' };
export const vehicleFor = (mode, id) => (VEHICLE[id] && VEHICLE[id].mode === mode ? VEHICLE[id] : VEHICLE[DEFAULT_VEHICLE[mode]] || VEHICLE.sedan);
export const glbUrl = (id) => `assets/vehicles3d/${id}.glb`;
export const thumbUrl = (id) => `assets/vehicles/${id}.png`;
