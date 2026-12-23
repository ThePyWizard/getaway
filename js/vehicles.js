// Vehicle catalogue for the transport picker. Each vehicle travels like its `mode` (flight arc,
// roads, rails, sea, trails); `size` is its on-screen length in px at 1080p. Kit models carry
// their bounds (`len` along the model's Z axis, centre `cz`, height `h`) so the scene can scale
// them to the same on-screen length and centre them on the route.
// Models: CC0 Kenney kits (Car Kit, Watercraft Kit, Train Kit; www.kenney.nl) in assets/models/,
// plus the ones built in code in js/models.js (`built`). Picker tiles: assets/vehicles/<id>.webp,
// rendered with tools/vehicle-thumbs.html.
export const VEHICLE_CATS = [
  { id: 'air', name: 'Air' },
  { id: 'road', name: 'Road' },
  { id: 'rail', name: 'Rail' },
  { id: 'sea', name: 'Sea' },
  { id: 'foot', name: 'On foot' },
];
export const VEHICLES_LIST = [
  {"id": "airliner", "name": "Airliner", "cat": "air", "mode": "plane", "size": 150, "built": "plane"},
  {"id": "paperplane", "name": "Paper plane", "cat": "air", "mode": "plane", "size": 120, "built": "paperplane"},
  {"id": "balloon", "name": "Hot-air balloon", "cat": "air", "mode": "plane", "size": 110, "upright": true, "built": "balloon"},
  {"id": "sedan", "name": "Sedan", "cat": "road", "mode": "car", "size": 96, "url": "assets/models/cars/sedan.glb", "len": 2.55, "cz": -0.025, "cx": 0.0, "h": 1.3},
  {"id": "sports", "name": "Sports car", "cat": "road", "mode": "car", "size": 96, "url": "assets/models/cars/sedan-sports.glb", "len": 2.55, "cz": -0.025, "cx": 0.0, "h": 1.1},
  {"id": "hatch", "name": "Hot hatch", "cat": "road", "mode": "car", "size": 92, "url": "assets/models/cars/hatchback-sports.glb", "len": 2.85, "cz": -0.025, "cx": 0.0, "h": 1.1},
  {"id": "suv", "name": "SUV", "cat": "road", "mode": "car", "size": 98, "url": "assets/models/cars/suv.glb", "len": 2.7, "cz": 0.0, "cx": 0.0, "h": 1.3},
  {"id": "suvlux", "name": "Luxury SUV", "cat": "road", "mode": "car", "size": 100, "url": "assets/models/cars/suv-luxury.glb", "len": 2.85, "cz": 0.025, "cx": 0.0, "h": 1.3},
  {"id": "taxi", "name": "Taxi", "cat": "road", "mode": "car", "size": 96, "url": "assets/models/cars/taxi.glb", "len": 2.75, "cz": -0.025, "cx": 0.0, "h": 1.5},
  {"id": "police", "name": "Police", "cat": "road", "mode": "car", "size": 96, "url": "assets/models/cars/police.glb", "len": 3.1, "cz": 0.0, "cx": 0.0, "h": 1.3},
  {"id": "racer", "name": "Race car", "cat": "road", "mode": "car", "size": 100, "url": "assets/models/cars/race.glb", "len": 2.5598, "cz": 0.0, "cx": 0.0, "h": 0.7325},
  {"id": "van", "name": "Van", "cat": "road", "mode": "bus", "size": 104, "url": "assets/models/cars/van.glb", "len": 2.75, "cz": -0.025, "cx": 0.0, "h": 1.35},
  {"id": "delivery", "name": "Delivery truck", "cat": "road", "mode": "bus", "size": 110, "url": "assets/models/cars/delivery.glb", "len": 3.25, "cz": -0.025, "cx": 0.0, "h": 1.65},
  {"id": "truck", "name": "Pickup truck", "cat": "road", "mode": "bus", "size": 108, "url": "assets/models/cars/truck.glb", "len": 2.95, "cz": -0.025, "cx": 0.0, "h": 1.3},
  {"id": "ambulance", "name": "Ambulance", "cat": "road", "mode": "bus", "size": 110, "url": "assets/models/cars/ambulance.glb", "len": 3.25, "cz": -0.025, "cx": 0.0, "h": 1.8},
  {"id": "firetruck", "name": "Fire truck", "cat": "road", "mode": "bus", "size": 118, "url": "assets/models/cars/firetruck.glb", "len": 3.4, "cz": 0.0, "cx": 0.0, "h": 1.7},
  {"id": "tractor", "name": "Tractor", "cat": "road", "mode": "car", "size": 92, "url": "assets/models/cars/tractor.glb", "len": 2.2016, "cz": 0.0, "cx": 0.0, "h": 1.6021},
  {"id": "campervan", "name": "Camper van", "cat": "road", "mode": "bus", "size": 100, "built": "bus"},
  {"id": "scooter", "name": "Scooter", "cat": "road", "mode": "motorbike", "size": 104, "built": "motorbike"},
  {"id": "bullet", "name": "Bullet train", "cat": "rail", "mode": "train", "size": 130, "url": "assets/models/trains/train-electric-bullet-a.glb", "len": 2.799, "cz": 0.0, "cx": 0.0, "h": 1.6374},
  {"id": "commuter", "name": "Commuter train", "cat": "rail", "mode": "train", "size": 124, "url": "assets/models/trains/train-electric-city-a.glb", "len": 2.4, "cz": 0.0, "cx": 0.0, "h": 1.6828},
  {"id": "doubledeck", "name": "Double-decker train", "cat": "rail", "mode": "train", "size": 124, "url": "assets/models/trains/train-electric-double-a.glb", "len": 2.5, "cz": 0.0, "cx": 0.0, "h": 1.924},
  {"id": "subway", "name": "Metro", "cat": "rail", "mode": "train", "size": 120, "url": "assets/models/trains/train-electric-subway-a.glb", "len": 2.6, "cz": 0.0, "cx": -0.0875, "h": 1.5712},
  {"id": "diesel", "name": "Diesel train", "cat": "rail", "mode": "train", "size": 120, "url": "assets/models/trains/train-diesel-a.glb", "len": 2.4, "cz": 0.0, "cx": 0.0, "h": 1.597},
  {"id": "steam", "name": "Steam train", "cat": "rail", "mode": "train", "size": 118, "url": "assets/models/trains/train-locomotive-a.glb", "len": 2.6, "cz": 0.0, "cx": 0.0, "h": 1.6595},
  {"id": "tram", "name": "Classic tram", "cat": "rail", "mode": "train", "size": 112, "url": "assets/models/trains/train-tram-classic.glb", "len": 2.6125, "cz": 0.0563, "cx": 0.025, "h": 2.5192},
  {"id": "trammodern", "name": "Modern tram", "cat": "rail", "mode": "train", "size": 112, "url": "assets/models/trains/train-tram-modern.glb", "len": 2.6866, "cz": 0.0, "cx": 0.0, "h": 2.3009},
  {"id": "ferry", "name": "Ferry", "cat": "sea", "mode": "ferry", "size": 132, "built": "ferry"},
  {"id": "liner", "name": "Ocean liner", "cat": "sea", "mode": "ferry", "size": 160, "url": "assets/models/boats/ship-ocean-liner.glb", "len": 21.28, "cz": 0.0, "cx": 0.0, "h": 8.9338},
  {"id": "cargo", "name": "Cargo ship", "cat": "sea", "mode": "ferry", "size": 150, "url": "assets/models/boats/ship-cargo-a.glb", "len": 10.5488, "cz": 0.0, "cx": 0.0, "h": 3.3803},
  {"id": "speedboat", "name": "Speedboat", "cat": "sea", "mode": "ferry", "size": 104, "url": "assets/models/boats/boat-speed-a.glb", "len": 3.37, "cz": 0.0, "cx": 0.0, "h": 1.5},
  {"id": "jetboat", "name": "Jet boat", "cat": "sea", "mode": "ferry", "size": 100, "url": "assets/models/boats/boat-speed-e.glb", "len": 2.87, "cz": 0.0, "cx": 0.0, "h": 1.4589},
  {"id": "sailboat", "name": "Sailboat", "cat": "sea", "mode": "ferry", "size": 116, "url": "assets/models/boats/boat-sail-a.glb", "len": 3.77, "cz": 0.1, "cx": 0.0, "h": 4.7391},
  {"id": "yacht", "name": "Yacht", "cat": "sea", "mode": "ferry", "size": 120, "url": "assets/models/boats/boat-sail-b.glb", "len": 4.07, "cz": 0.25, "cx": 0.0, "h": 4.4809},
  {"id": "fishing", "name": "Fishing boat", "cat": "sea", "mode": "ferry", "size": 104, "url": "assets/models/boats/boat-fishing-small.glb", "len": 3.87, "cz": 0.0, "cx": 0.0, "h": 2.6},
  {"id": "tug", "name": "Tugboat", "cat": "sea", "mode": "ferry", "size": 108, "url": "assets/models/boats/boat-tug-a.glb", "len": 3.47, "cz": 0.0, "cx": 0.0, "h": 2.237},
  {"id": "houseboat", "name": "Houseboat", "cat": "sea", "mode": "ferry", "size": 112, "url": "assets/models/boats/boat-house-a.glb", "len": 4.644, "cz": 0.0, "cx": 0.0, "h": 2.1725},
  {"id": "rowboat", "name": "Rowing boat", "cat": "sea", "mode": "ferry", "size": 92, "url": "assets/models/boats/boat-row-small.glb", "len": 2.3722, "cz": 0.0, "cx": 0.0, "h": 0.8477},
  {"id": "galleon", "name": "Pirate ship", "cat": "sea", "mode": "ferry", "size": 150, "url": "assets/models/boats/ship-large.glb", "len": 13.1, "cz": 0.0, "cx": 0.0, "h": 9.9635},
  {"id": "hiker", "name": "Hiker", "cat": "foot", "mode": "walk", "size": 92, "built": "walk"},
];
export const VEHICLE = Object.fromEntries(VEHICLES_LIST.map((v) => [v.id, v]));
// the vehicle a mode uses unless one is picked
export const DEFAULT_VEHICLE = { plane: 'airliner', car: 'sedan', bus: 'campervan', motorbike: 'scooter', train: 'commuter', ferry: 'ferry', walk: 'hiker' };
export const vehicleFor = (mode, id) => (VEHICLE[id] && VEHICLE[id].mode === mode ? VEHICLE[id] : VEHICLE[DEFAULT_VEHICLE[mode]] || VEHICLE.sedan);
export const thumbUrl = (id) => `assets/vehicles/${id}.webp`;
