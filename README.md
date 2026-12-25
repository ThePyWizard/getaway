<p><img src="assets/brand/getaway-horizontal-blue.svg" alt="Getaway" height="56" /></p>

# Getaway

A browser tool that renders travel-recap globe animations: satellite globe, flight arcs, country highlights, city labels, distance counters and end stats. It exports frame-exact MP4 at 1080×1920 / 30 or 60 fps.

## Run

```bash
python3 serve.py          # then open http://localhost:8765 in Chrome or Edge
```

You need an internet connection, because imagery, CesiumJS, fonts and flags come from CDNs. Export uses WebCodecs, so use Chrome or Edge.

## Pages

The app has three pages:

1. **Landing** (`index.html`, at http://localhost:8765/). This page explains what Getaway does, with example clips, the two styles, features and FAQ. Every **Create video** button goes to Home. The trip box at the bottom passes what you typed on to Home.
2. **Home** (`home.html`) lists your projects as cards. Each card shows:
   - a globe thumbnail drawn from the route
   - Draft or Rendered status and the style
   - the route
   - places, km, length and when it was last edited

   From here you can:
   - **Start a project.** Type a trip in plain words ("Manila to Tokyo to Seoul", "road trip from Denver to Moab") and press →. The + button starts an empty project. You can also start from one of the two samples.
   - **Manage projects.** Each card's ··· menu opens, renames, duplicates, pins or deletes it.
   - **Change the view.** Switch between grid and list, show only pinned projects, or open the **Renders** tab, which lists every video you've exported.
   - **Back up and import.** The ☰ menu downloads a backup of every project and imports a trip or backup JSON.
3. **Editor** (`editor.html?p=<project id>`) is the editing screen. Places typed on Home are looked up and added automatically. The logo (top-left) and the ··· menu lead back to Home. Every change saves to the project.

Projects are stored in this browser's localStorage (`getaway.projects`, `getaway.project.<id>`, `getaway.renders`). Trips saved by older versions are moved into a first project automatically.

## Use the editor

1. **Add places.** Type each city into the *Add places to your route* bar at the bottom-left and press Enter, in the order you visited. Each hop between two places becomes a flight; drag places to reorder them and click a name to rename it.
2. **Preview and tweak.** Press ▶ (or Space). Click a place or a flight in the list, or a chapter under the player, to jump there. **Options** in the left rail sets the title, pace, what appears on screen and the watermark. The format pill (top right) switches between Story, Feed, Square and Wide.
3. **Render.** Click the blue **Render** button, choose 30 or 60 fps and click *Start render*.

A blue hint always points at the next step. Shortcuts: Space plays and pauses, ← → move between places, Shift+← → move one frame, and / jumps to the add bar.

Every frame is rendered only after all imagery tiles for that frame have loaded, so the video is perfectly smooth however slow the machine or network is. A 24 s video takes a few minutes.

You can save and load a trip as JSON (`{ "title": "...", "stops": [{ "name", "lat", "lon", "cc" }] }`).

## Look: map styles, route colour, line thickness

The **Look** panel (palette icon in the left rail, or the map pill above the preview) changes how the video looks without touching the trip:

| Map style | Source | Sharp down to |
|---|---|---|
| Satellite | NASA Blue Marble → Esri World Imagery | street level (z17) |
| Night lights | NASA Black Marble city lights → darkened satellite | z17 |
| Midnight | black-and-white satellite | z17 |
| Blueprint | satellite with the brand-blue tint | z17 |
| Paper | grey shaded relief | z13 |
| Atlas | Esri physical map → terrain | z9 |
| Vintage | shaded relief with a sepia tint | z13 |
| Terrain | Esri terrain base | z9 |
| Ocean | Esri ocean basemap with seafloor | z10 |

- All sources are free and label-free, so they don't clash with Getaway's own labels. Each style keeps the level-locked, crossfading imagery, so zooms stay smooth. Past a style's deepest level, close-ups get softer instead of showing placeholder tiles.
- On light styles, labels, dots and counters switch to dark ink with a light halo.
- The imagery credit in the video follows the style.
- **Intro** (Options → Intro). Each intro has its own camera move and title animation. They all end exactly on the first flight's framing, so the rest of the trip is unchanged.
  - *Classic:* the original pull-back and swoop, with a sliding title.
  - *Globe spin:* Earth turns about 300° and settles on the start city. The title types on letter by letter.
  - *Space dive:* plunges from a tiny Earth in deep space. A big spaced-out title tightens, then flies past the camera.
  - *Drone orbit:* a low, tilted circle around the first city, with a broadcast-style lower third (title plus places · countries · km).
  - *Fade in:* rises out of black, with a serif title between thin rules.
  - *Straight in:* no intro; the trip starts flying after a second.
- **Outro** (Options → Outro). The ending after the last arrival.
  - *Classic:* pull back with the stats counting up.
  - *Orbit:* the globe keeps turning under the stats.
  - *Into space:* the camera keeps drifting away until Earth is small.
  - *Cinematic:* a tilted horizon with a slow pan; the stats move to the top.
  - *Fade out:* fades to black, with an end card (title, accent bar, counted-up stats).

  Clicking a card plays that part in the preview. Hovering a card animates its thumbnail.
- **Landing pulse:** what happens on the map when a flight or drive arrives. All are drawn in the route's colour, and ground waves lie flat on the map, tilting with the camera.
  - *Shockwave:* a flash, two ground waves and sparks.
  - *Single wave:* the shockwave pared down: the impact flash and one clean wave, no sparks.
  - *Ripple:* soft rings, like a drop in water.
  - *Beacon:* a beam of light shoots skyward.
  - *Firework:* rays and confetti.
  - *Minimal:* just the ring.

  Every style ends with the marker ring springing in, then gently breathing while the camera stays on the city.

  **The cards** are little scenes on your current map, tilted into perspective: a plane glides in along its route with its shadow, touches down, and the effect plays, using the same drawing code as the video.
  - **Playing them:** the selected card (green live dot) loops by itself while it's on screen. The others play on hover. Clicking a card selects it and plays it on the first landing of your trip.
  - **Sharpness:** the cards render at your screen's pixel density.
- **Takeoff and landing:** consecutive flights share one plane. It touches down, stays parked on the city turning toward the next destination, then accelerates from standstill and pitches up gradually into the climb. The first plane of a trip pops up on the runway; the last one settles and shrinks away.
- **Background:** the space behind the globe.
  - *Auto:* the original look (stars for Recap, dark for Journey).
  - *Eclipse:* the Sun hidden behind Earth: a corona around the globe, soft streamers, and a "diamond ring" flare at the edge.
  - *Sunrise:* dawn breaking over Earth's edge, with a warm glow and a lens streak.
  - *Nebula*, *Milky Way*, *Moon*, *Ringed planet* and *Galaxy*.
  - *Starfield*, *Brand blue* and *Black*.

  The globe canvas is transparent, and `js/backgrounds.js` draws the backdrop underneath, procedurally with no image downloads. Static scenery is painted once and drifts a little as the camera turns, for depth. The eclipse and sunrise follow Earth's on-screen position every frame. Backdrops show wherever space is in view: the opening and closing shots and long flights.
- **Route colour:** *Auto* (rainbow for Recap, blue for Journey), three multi-colour palettes (Rainbow, Sunset, Lagoon), nine solid colours or any custom colour. A solid colour also colours the country highlight.
- **Line thickness:** 40–250 %.
- **Line style:** *Line* (solid), *Neon* (white-hot core with a coloured glow), *Progress* (bands of light along the route), *Contrail* (a soft white trail fading behind the plane, leaving a faint trace once it lands) or *Dashed*. One shader in `scene.js` draws all five, switched by a uniform, so playback stays smooth.
- **City labels:**
  - **Style:** *Auto* (text with shadow for Recap, dark pill for Journey), *Shadow*, *Outline*, *Dark pill*, *Light pill*, *Glass*, *Colour* (a pill in the route's single colour, or brand blue) or *Pin tag* (a callout pointing at the dot).
  - **Font:** Modern (Inter), Friendly (Figtree), Elegant (Playfair Display), Poster (Bebas Neue), Typewriter (Space Mono) or Handwritten (Caveat).
  - **Size:** 60–180 %. **Show flags** and **ALL CAPS** are switches.
  - The picker previews are drawn by the same code as the video.
- **Country highlight** (how a country lights up when the route enters it):
  - **Style:** Fill + outline, Outline only, Fill only, or Off.
  - **Colour:** Auto (the theme's colour, or the route colour when that is a single colour); *Match route* (each country takes the colour of the route leg that arrives there); the Rainbow, Sunset and Lagoon palettes (a different colour for each country, in the order they're visited); nine presets, or any custom colour.
  - **Stays lit:** *On entry* is the original behaviour: the fill pulses as you arrive, and the outline holds while you're there in Recap and flashes in Journey. *While there* keeps fill and outline on until you leave. *All visited* keeps every visited country lit to the end, so the outro shows them all.
  - **Fill strength:** 20–250 %. **Outline thickness:** 40–300 %.
  - **Draw outline around the border:** off makes the outline fade in instead of tracing.
  - **Glow:** adds a soft halo behind the outline.
- *Reset look* returns to Satellite with auto colours. All of it is saved per project.

Themes are defined in `js/themes.js`; adding one is a single entry (tile URL, max zoom, colour grade, optional tint).

## Three trip styles

Pick one at the top of the Route tab: **✈️ Flights** (Recap), **🚐 Journey** or **⛵ Voyage**.

- **Recap**: every hop is a flight on a colourful arc, with a stats screen at the end. Matches `around-the-world-…mp4`.
- **Journey**: each leg has its own transport (✈️ flight, 🚗 car, 🚐 bus/van, 🛵 motorbike, ⛴️ ferry, 🥾 hike). Click the icon between two places to change it. Car, bus, motorbike and hike legs follow real roads and trails from the free OpenStreetMap routing service (routing.openstreetmap.de); routes are fetched in the background and saved with the trip. Ferries draw a smooth curve over the water. Flights move exactly as in Recap: the same arc, pacing, camera, ground shadow and short-hop push-in. Matches `Video-33813.mp4`; the ··· menu has *Load sample: Philippines journey*, a 99-stop recreation of that video.
- **Voyage**: Journey's animation for trips by sea. A leg sails the charted sea route (or your own drawn line, below) when both places are by the sea: each within about 30 km of open water (a little more on very long legs, whose chart is coarser). Any other leg (an inland city, or two places with no sea between them) keeps its usual transport, a flight or the road, instead of a sea line drawn over land; draw one by hand to sail it anyway. Voyage keeps its sea charts in `stop.sea`, apart from Journey's routes. The boat icon between two places picks the ferry, yacht or sailboat; it is kept apart from the leg's Journey transport, so switching styles loses nothing.

### Drawing a voyage by hand

Choosing **⛵ Voyage** opens the voyage map: a pop-up flat map of the whole trip (satellite tiles drawn on a canvas by `js/draw.js`, no map library), with every leg's line and a list of legs. Dashed white lines are charted sea routes; yellow ones are drawn by hand. **✏️ Edit voyage map** (or **Draw** on a leg) opens it again.
- Draw a line from one stop to the next to redraw that leg; it can be drawn in either direction. Pick a leg in the list (or click its line) and any line you draw goes to it.
- Scroll to move the map, pinch or ⌘-scroll to zoom, or use the ✋ Move tool (or hold Space). Undo with ↶ or ⌘Z; **Sea route** on a leg forgets its drawing.
- The line is pinned to the two stops, simplified, rounded off and stored on the arriving stop (`stop.drawn`, keyed to both stops' positions, so moving a stop drops its drawing). The timeline follows it like any other path.

### Journey style, measured from Video-33813.mp4 (720×1280, 30 fps, 145.6 s)

| Element | Behaviour |
|---|---|
| Intro 0–2.5 s | Small globe on flat dark grey (no stars) → zoom into the first country while its name types in at the bottom (0.5 s) → first place |
| Legs | Road legs ≈ 0.7–1.0 s, flights ≈ 1.5–2.5 s, hikes longer and closer with a steep tilt; ≈ 0.3 s stop between legs |
| Routes | One blue (#3D8BF7) with a light edge; road legs follow the actual road; all earlier routes stay visible |
| Vehicle | 3D model for the leg's transport (airliner, car, van, scooter with rider, ferry, hiker), turned along the route, with a soft ground shadow. **Options → 3D vehicles** switches back to flat sprites |
| Labels | Flag + name on a translucent dark pill; current origin/destination large, every visited place stays labelled small |
| Arrival | White ring, then "+94.5 km" (road distance; one decimal under 100 km) below the centre |
| Country change | Country name with flag at the bottom; the new country fills briefly |
| Outro | Pull back to a globe wider than the frame with the visited places labelled; total distance counts up ("43 038 KM") |

### Smooth imagery while zooming

Map tiles from one zoom level look different from the next (Esri switches photo sources and ocean shading between levels). Cesium normally picks a level per tile, so a tilted frame mixes 2–3 levels and shows square seams that pop while zooming. Getaway instead locks the whole frame to one continuous zoom level (one imagery layer per level) and crossfades between neighbouring levels as the camera moves. NASA imagery fades in by altitude for the globe views. Regional views stay at level 11 or below, where Esri's mosaic is consistent; only close-ups (hikes) use deeper levels.


## How the animation is built (measured from the reference video)

| Element | Behaviour |
|---|---|
| Intro 0–1.0 s | Starts on a close, tilted view near the first city, then eases out to a full globe (~80 % of the frame width) |
| Title 0.95–2.55 s | Flies in from the right with motion blur and skew, holds, then exits left, scaling up as it blurs |
| 2.35 s | First country: blue fill pulse, white tracer drawing the border, first city label pops in |
| Flights | Duration ≈ 0.0726·km^0.34 s (292 km ≈ 0.5 s, 4 350 km ≈ 1.25 s); 0.44 s dwell at each stop |
| Plane | Top-down airliner on a 3D arc (height ≈ 8.5 % of distance, max 950 km) with a ground shadow; it grows on take-off and shrinks on landing |
| Route | Each leg gets its own colour, drawn behind the plane and kept for the rest of the video |
| Camera | Follows the plane. Pull-back and tilt scale with leg length, with a mid-flight zoom-out bump. A zero-phase Gaussian filter makes the camera path C²-smooth |
| Country | When the plane crosses into the destination polygon: the fill pulses (~1 s), the outline is traced then held while you stay in that country, and the bottom caption swaps letter by letter |
| Labels | Flag + bold name above a white dot. Only the current origin and destination are shown; arriving cities get a ring. Overlapping labels fade out |
| Distance | `+N km` fades in just before landing and stays until the next take-off |
| Outro | Pulls back to a whole-globe overview with every route and label, and stats (places, flights, countries, km) count up |

## Files

- `index.html`, `css/landing.css`, `js/landing.js`: landing page
- `home.html`, `css/home.css`, `js/home.js`: projects dashboard
- `editor.html`, `css/app.css`, `js/app.js`: editor
- `js/themes.js`: map styles and route-colour presets
- `js/projects.js`: project and render storage, and the plain-words trip parser
- `js/globe2d.js` + `data/world-lite.json`: lightweight canvas globe for project thumbnails and the landing hero
- `js/sample-recap.js`: the 15-stop recap sample
- `assets/media/`: short web clips and posters cut from Getaway's own renders, for the landing page and Home banner
- `js/timeline.js`: timing, camera track, arc geometry (deterministic; no rendering)
- `js/scene.js`: CesiumJS globe, imagery, 3D arcs, shadows, country fills and outlines (uniform-driven, no per-frame geometry rebuilds)
- `js/overlay.js`: 2D layer with stars, halo, labels, plane, captions, title and stats
- `js/paths.js`: transport modes, road/trail routing, ferry curves, even-spaced ground paths
- `assets/brand/`: logo (horizontal, stacked, symbol), favicons, app icons (180/192/512 from the 1024 px master) and the web manifest. Brand colours: blue `#1557FF`, navy `#0A1F5C`, white `#FFFFFF`
- `assets/vehicles3d/`: the 22 3D vehicles, about 70–220 KB each; `assets/vehicles/`: their picker tiles
- `tools/blender/vehicles.py`: builds those vehicles in Blender from code, renders review images and exports the GLB files. Run it headless: `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/vehicles.py -- <outdir> airliner,sedan,ferry,van,scooter,hiker`, then copy the `.glb` files into `assets/vehicles3d/`. Models are in real metres, +X forward, Z up, origin on the ground; each is slimmed to about 6,500 triangles, then joined into one mesh (one draw call per material). Glass is built as separate panels lying on the body, so window edges stay clean
- `tools/blender/fleet.py`: the wider fleet for the transport picker (cars, buses, trucks, tram, train, aircraft, helicopter, boats, bicycle), loaded by `vehicles.py`
- `tools/blender/thumbs.py`: picker tiles, transparent 3/4 renders; resize them to 240 px into `assets/vehicles/<id>.png`
- `js/vehicles.js`: the transport catalogue: categories, each vehicle's mode, on-screen size and real length. Vehicles load when a trip uses them; exports wait for them
- `tools/blender/qa.py`: QA pass on the exported files: size, triangles, materials and mesh defects, plus hero, side, top and front renders (`Blender -b --factory-startup -P tools/blender/qa.py -- assets/vehicles3d <outdir>`)
- `tools/vehicle-viewer.html`: rotate and zoom all six models in the browser (open it on the local server)
- `js/models.js`: simpler vehicles built in code, used if a vehicle file fails to load
- `js/sample-journey.js`: the itinerary read off Video-33813.mp4
- `js/exporter.js`: WebCodecs H.264 + mp4-muxer
- `data/countries.json`: Natural Earth admin-0 boundaries (50 m, plus 10 m for small countries)

## Credits

Imagery: NASA Blue Marble (via GIBS) at low zoom, and Esri World Imagery (Esri, Maxar, Earthstar Geographics) up close. The **Imagery credit in video** option is on by default; check the providers' terms before you publish. Boundaries: Natural Earth (public domain). Flags: flagcdn.com. Road and trail routes: © OpenStreetMap contributors, via the FOSSGIS routing service (routing.openstreetmap.de), which is a free demo service, so please don't hammer it.

## "Made with Getaway" end sting

Exported videos end with a 3.2 s branded sting:
1. A brand-blue disc opens over the last frame.
2. The Getaway pin flies in on a dashed flight arc and lands with a ripple.
3. It shrinks into the logo lockup as the wordmark wipes out.
4. "MADE WITH" fades in above, over a faint turning globe grid.

- Toggle it in **Options → "Made with Getaway" ending** (on by default). This is the natural free-tier watermark if exports become paid.
- The logo uses the exact vector paths from `assets/brand/getaway-horizontal-white.svg`; it is never redrawn or recoloured. The code is in `js/sting.js`.
- Ready-made clips for other uses are in `assets/brand/sting/` (9:16, 16:9 and 1:1, 3.8 s, 30 fps). `sting.html` previews the sting and re-exports these clips.

## Phones

Under 820 px wide, the editor switches to a phone layout:
- The preview is on top and the panel below it.
- The rail becomes a bottom tab bar.
- The map style and format buttons show icons only.
- The zoom slider and chapter strip are hidden.
- The add bar only shows on the Route tab.

On touch screens, each stop's move up, move down and delete buttons are always visible, instead of only on hover. The phone preview renders at 0.4× resolution to save the GPU; exports are always full resolution. Exporting needs WebCodecs: Chrome on Android, and Safari on iOS 16.4 or later.

## Short hops after long flights

Matched to how the reference films Johor Bahru → Singapore (18 km), in Recap style:
- **Closer, tilted camera, higher arc:** hops under ~250 km get a closer camera. At 18 km it's about 74 km away and tilted about 33°, so Singapore fills the frame. Under 150 km the path also arcs higher, so it reads as a curve instead of a flat line.
- **One continuous push-in:** when a hop is much shorter than the flight before it, the camera starts pushing in on the departure city the moment the plane lands there. There's no hold first. The push-in takes 0.3–0.75 s and only lengthens the stop when it needs more time than a normal stop.
- **The flight stays quick:** at least 0.45 s.

## Vehicle outline

Options → **Vehicle outline** draws a black edge around the 3D plane, car, bus and other vehicles (Cesium's model silhouette), so the white plane stays visible on light maps. Picking a map turns it on for light maps (Paper, Atlas, Vintage, Terrain, Ocean) and off for dark ones. You can switch it either way afterwards. The edge is about 1.6 px at 1080p and keeps the same proportion in previews and exports.

## Opening title ideas

Under the **Opening title** box in the Options tab, *Ideas from your trip* shows six title suggestions made from the trip itself (`js/titleideas.js`; offline, no AI service).
- **What they use:** the first and last city, the countries, the number of stops, the total distance, whether it's a round trip, and in Journey the ways you travelled (ferries → "Island Hopping 2026", roads → "Road Trip 2026").
- **Some examples:** "Johor Bahru to Milan", "8 Countries, One Trip", "25,977 km of Memories", "Postcards from Malaysia".
- **Choosing:** click an idea to use it; the title plays on the video and the chip stays highlighted. **More** deals the next six; each page mixes route, country, city, distance and general ideas.
- **Your own title:** you can still type anything in the box.
- **Updates:** the ideas refresh whenever the stops change.

## Title animations

**Options → Title animation** picks how the opening title appears, separately from the intro. Each one works in both Recap and Journey and over any map: white type, a soft shadow and the video's accent colour.
- **Match intro** (default): each intro plays its own title, as before.
- **Around the globe** (the Classic intro's title, as in the reference video): a 3D title. The letters sit on a ring around the globe. They swing in from the right, squashed and blurred as if coming round the far side, then settle flat at the centre with a slow drift. On the way out they sweep left and grow as they pass the camera.
- **The others:** Swipe, Letters rise, Reveal, Departures (an airport split-flap board), Passport stamp, Flight path (a small plane draws the title in), Cinematic, Glow, Zoom through, Lower third and Elegant.
- **The cards** play the real animation with your own title over the current map: hover to play, click to choose and watch it on the video.
- **Position:** titles sit in the centre of the frame, where every intro also keeps the first city. The first city's dot and label wait until the title is on its way out (as in the reference), but never past the first take-off. Lower third stays at the bottom.
- **Timing:** a title picked on its own stays at least 1.5 s, and also plays with the "Straight in" intro.
- **Code:** `js/titles.js` (`TITLE_ANIMS`, `drawTitleAnim()`), shared by the video and the cards.

**Options → End screen** picks how the trip totals (km, countries, places) appear at the end:
- **Match style** (default): the stat row for Recap, the big distance for Journey. With the Fade outro it keeps the title end card.
- **The others:** Stat row, Distance, Odometer (rolling digit wheels), Glass card (title and totals on a card), Boarding pass (first → last place on a ticket), Big numbers, Passport stamp (countries round the rim), One line and Country list (each country ticked off).
- **Timing:** the end screen holds until it has fully played in plus about 1 s to read, then the "Made with Getaway" sting opens straight over it. Without the sting the screen holds as before.
- **Code:** `js/endstats.js` (`END_STATS`, `drawEndStats()`), shared by the video and the cards.

## Sea routes

In Journey style, ferry legs follow the sea instead of a curved line. `js/searoute.js` works the route out in the browser from the app's own country outlines, with no server:
- The area around the two ports becomes a land/sea grid (about 1,600 cells across). Canals and narrow straits are cut open: Suez, Panama, Gibraltar, the Bosporus and Dardanelles, Singapore, Øresund, Kiel, Messina, Dover, Bab-el-Mandeb and Magellan.
- A* finds the shortest way by sea. Cells beside a coast cost more, so the route keeps offshore.
- Each port starts from the nearest open water, so a harbour in an estuary or lagoon still works.
- The path is pulled straight where the sea allows and smoothed. Any corner whose rounding would cross land stays sharp.
- If nothing is found, the search looks wider, then wider still (round Cape Horn or the Cape of Good Hope).
- A long leg's grid is coarse, so the finished line is checked against the real outlines; any stretch that clips a narrow island or cape is re-routed on a fine local grid. Canals are land in the outlines, so the Suez and Panama legs keep their canal.
- The result is stored on the stop (`stop.route`, `sea: true`, or `stop.sea` in Voyage) with each port's distance to open water and a chart version, so it is worked out once (and redone when the method improves). A port with no way by sea falls back to the arc.
- **Ports** come from the World Port Index (NGA Pub. 150, public domain), trimmed to `data/ports.json` (3,809 ports: name, other names, country, harbour position, size, harbour type) and read by `js/ports.js`. The place search lists matching ports with ⚓ (first while planning a voyage), so harbour names the town search doesn't know (Europoort, Tilbury, Mina Jebel Ali, "Port of Piraeus") come up. In Voyage, a stop that is a city, not a port, sails from the nearest listed port within 40 km (Athens from Piraeus).
- **Lakes and rivers.** The country outlines count lakes and rivers as land, so the ones ships use are carved open: `data/waterways.json` holds the Great Lakes and other lakes with ports on them, and the river stretches that World Port Index ports line (the Thames, Elbe, Seine, Rhine branches, Mississippi, Paraná, Yangtze and others), from Natural Earth (public domain). The whole St Lawrence and the Niagara and St Clair rivers are kept, and `CHANNELS` in `searoute.js` adds the links and ship channels the river data lacks (Welland Canal, Detroit and St Marys rivers, Mackinac, St Lawrence to Quebec, Weser, Guadalquivir, Hooghly, Manchester Ship Canal, Ghent–Terneuzen, North Sea Canal, Musi).
- Every port in the index has been checked for a way to open sea: 3,778 of 3,809 (99%) are within the 30 km reach, including every large and medium port. The 31 left are small river terminals far upstream; their legs are flights or roads unless drawn by hand.
- Checked on 65 routes between 78 ports worldwide, including the Great Lakes, the St Lawrence and river ports (London, Seville, Bremen, Kolkata, Manchester) (Europe, the Mediterranean and Baltic, the Middle East, Asia, Oceania, the Americas, Africa, and the Suez, Panama, Bosporus, Gibraltar, Øresund and Magellan passages): all are found, and none cross land outside the canals.

## Camera

The **Camera** tab sets how the video is filmed, for the whole video or for a single leg:
- **Applies to:** *Whole video*, or one leg (e.g. *Chamonix → Courmayeur*). A leg's own settings override the video's; legs with their own camera are marked with a dot, and *Use the whole video's camera for this leg* clears them.
- **Motion:** *Auto* (the built-in framing), *Follow* (a chase cam behind the vehicle that turns with the road), *Swing* (sways to one side and back), *Orbit* (one full turn around the moving route), *Overview* (holds the whole leg in frame while it draws). Each eases in after leaving a stop and back out before arriving.
- **Zoom:** up to 3× closer or farther. **Tilt:** *Auto*, or from overhead (0°) to a low angle (75°).
- Any change replays the leg it affects. It's all part of the camera path the video is rendered from (`legMotion` and `applyCameraSettings` in `js/timeline.js`), so exports match the preview.

## Vehicle lights at night

On the **Midnight** and **Night lights** maps the vehicles light up (Options → **Vehicle lights**, on by itself for those maps; it can be switched on for any map):
- cars, vans, buses, trams and trains: headlight beams on the road, tail lights, lit windows on the big ones;
- planes: red and green wingtip lights, a white tail light, double-flash strobes, a pulsing red beacon and a landing light; a helicopter has a searchlight on the ground below;
- boats: lit decks and navigation lights shimmering on the water; a hiker wears a headlamp; bikes and scooters have one lamp.

The models themselves dim to a blue moonlight so the lamps stand out. Lamps are placed from each model's measured size (`DIMS` in `js/vehicles.js`) and drawn over the frame in `js/nightlights.js`; blinking follows the video's clock, so exports match the preview.

## Day and night along the route

Each stop in the Route tab has a sun / moon button. A stop set to night is reached at night: during the leg that arrives there, the map blends into the **Midnight** look and the vehicle lights fade in; a leg back to a day stop brings the daylight back. The first stop sets how the video opens. The blend runs over the middle of the leg (`nightAt` in `js/timeline.js`; the night map is layered over the chosen one in `_blendNight` in `js/scene.js`).

## Importing routes

**GPX files** (Strava, Garmin, Komoot, AllTrails, Wikiloc…): drop a `.gpx` file on the editor, or use the route menu → **Import GPX or JSON…**.
- **Stops:** named waypoints in the order the track passes them; otherwise the start and end of each track and every place the recording paused for 30 min or more. Stops closer than 300 m along the track are merged (40 at most).
- **Route:** each leg follows the recorded track, not a road route, framed to its own size. A loop (ending where it began) works too. If a stop is moved, that leg goes back to normal routing.
- **How it was travelled:** the file's activity type (hiking, cycling, driving, sailing…), else the average moving speed (walk under 7 km/h, bicycle under 25 km/h, otherwise car), else its length.
- **Names:** waypoint names, else the nearest town. Only those few stop coordinates are looked up (BigDataCloud's free browser lookup); the track itself never leaves the browser.
- Imported tracks switch the video to Journey style, where routes are drawn on the ground.

**Google Maps links:**
- Paste a Google Maps directions or place link into the place search bar and press Enter: its places are added after the current ones.
- Or replace `google.com` in the link with this site's address, e.g. `<site>/maps/dir/Manila/Tokyo/Seoul`. It opens a new project with those places (`go.html`, via the rewrites in `vercel.json`; `serve.py` does the same locally).
- Links copied from Google's address bar carry exact coordinates and the travel mode (driving, cycling, walking, transit), which are kept. Typed links are looked up by name.
- Short share links (`maps.app.goo.gl/…`) only redirect on Google's side and can't be read: open the link, then copy the full address.
- **Code:** `js/gpx.js`, `js/gmaps.js`.

## Changing a stop's place

Click a stop in the Route tab (or its ⇄ button on hover) to open a card beside it with a search.
- **Picking a result** moves that stop to the new place. Its position in the trip stays the same, and the preview jumps to the new arrival.
- **Roads** to and from the stop are fetched again.
- **Transport:** in Journey, a transport you chose yourself is kept; an automatic one follows the new distance.
- **Closing:** Esc or a click outside closes the card. It stays open while the list refreshes in the background.

## Sideways style strips

In the Look and Options tabs, each style section is a single row that scrolls sideways: Background, Line style, Landing pulse, City labels, Title animation, Intro and Outro. The panel stays short however many styles are added.
- **Scrolling:** swipe or trackpad, or the ‹ › arrow buttons that appear while there's more to see. The edge fades where more cards wait.
- **The selected card** is scrolled into view automatically.
- **To add a style**, add it to its list in `themes.js` / `backgrounds.js` / `timeline.js`, and the strip grows.

## Map style picker

- **The button:** top left of the preview. It shows a small globe of the current map and the map's name; on phones, just the globe.
- **The carousel:** clicking the button opens a band of round globes across the middle of the preview. The preview keeps its size and playback pauses.
- **Choosing:** drag with the mouse, swipe, scroll (the mouse wheel moves one map per notch) or use the ← → keys. Whichever globe snaps into the blue centre ring becomes the map, and the preview behind the band switches as each globe arrives. Clicking a globe brings it to the centre.
- **Closing:** **Done**, Esc, or a click on the preview outside the band. **More looks** opens the Look panel (background, route colour, line style, landing pulse, labels, highlight). Map styles are chosen only here; the Look panel no longer repeats them.
- **The globes:** drawn in the browser by `js/globethumb.js` from each theme's own whole-world imagery (zoom-1 tiles), with its colour grade and tint. The same globes appear on the map button and on every Background card, which shows the *current* map's globe on that backdrop. The City labels and Route line cards sit on a close-up of the current map (`mapSwatch()`), with its colour grade and tint, so they change with every map style.

## Full-screen preview and UI size

- **Full screen:** the ⛶ button at the bottom-right of the preview, the **F** key, or a double-click on the preview. In full screen, click the picture or press Space to play/pause. The controls and cursor hide after about 2 s of playback; move the mouse to bring them back. Esc or F exits. On iPhone, where browsers can't full-screen a page, the preview fills the page instead.
- **UI size:** the panels, rail, player and dialogs are drawn at `--ui-scale` (top of `css/app.css`): 0.85 by default, 0.78 on short screens, 0.92 on large monitors, 1 on phones. The preview always fits the space left over.

## How Journey picks vehicles and roads

- **Transport mode per leg:** each stop stores how you travelled *into* it (`stop.mode`). If you never picked one, the distance decides: over 300 km is a flight, otherwise a car. Change it from the vehicle icon between two stops in the route list.
- **Roads:**
  - Car, bus and motorbike legs ask the OpenStreetMap routing service for a real road; hikes ask for a footpath.
  - Ferries are drawn as a curved sea crossing.
  - The road is saved on the stop, so it's only fetched once.
- **While waiting** the leg is drawn as a straight line, shown as "finding road…".
- **No road exists** (open sea, or a detour more than 4× the straight distance): the leg stays straight, marked "no road · straight". Try Ferry instead.
- **Service busy or unreachable:** it retries after 2, 6 and 15 s. If it still fails, the leg shows "straight · retry ↻". Failed legs are fetched again automatically the next time the project opens.
- **Export** waits for any roads still loading, so placeholder straight lines never end up in a video.
- Recap style always flies. Switching a Recap trip to Journey is what triggers the road lookups.

## Deploy

Getaway is a static site: every page, the 3D rendering and the MP4 export all run in the visitor's browser, so there's no build step and no server code.

- **Vercel:** import the GitHub repo, set Framework Preset to **Other**, leave the build command and output directory empty, and deploy. `index.html` is the landing page.
- **Locally:** `python3 serve.py`, then open http://localhost:8765.
