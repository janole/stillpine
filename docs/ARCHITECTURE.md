# Architecture

One page, one scene. `main.ts` builds every layer from one seeded terrain and
runs the frame loop. Each feature is a `Layer` (`src/layer.ts`) listed once in
`main.ts`: replacing a feature means pointing its entry at another module with
the same contract. `?off=` leaves a layer out, `?on=` adds an opt-in one.

## Start-up

- `src/start.ts` - the page's entry: shows the opening at once, loads `main.ts` meanwhile and explains a failed start. With `?benchmark` it opens `benchmark.ts` instead.
- `src/opening.ts` - decides between the cards, the picture of the scene the address names, and going straight on. `main.ts` waits for its `opened`.
- `src/main.ts` - lists the layers, runs the camera modes and the check handle.
- `src/page-check.ts` - any game: starts, reads and stops a check inside the page, one at a time and with a time limit.
- `src/smoke-check.ts` - the steps of the page's own smoke check, loaded only when it starts.
- `src/benchmark.ts` - the `?benchmark` page: chooses a run, takes it from one page load to the next, and shows and copies the results.
- `src/benchmark-suite.ts` - the benchmark's cases and runs, and its journal: progress, retries, interruptions and finished rows. Runs in Node.
- `src/benchmark-run.ts` - runs one case in the loaded game and refuses numbers from a spoiled one. Runs in Node.
- `src/benchmark-report.ts` - the results as text. Runs in Node.
- `src/frame-stats.ts` - average, median, p95, worst and slow shares of frame intervals, for `measure()` and the benchmark. Runs in Node.
- `src/layer.ts` - the layer contract and the `?on=` / `?off=` switches.
- `src/renderer.ts` - the WebGPU renderer with WebGL 2 fallback, camera, resize, pixel ratio, optional horizontal mirror, scene colour and depth copies, and small screen passes before the frame. `views` prepares the shaders of what the scene shows at that moment while frames go on.
- `src/shader-kinds.ts` - one mesh of every kind that may need its own shader, and drawing one where nobody sees it.
- `src/shadow-casters.ts` - prepares the shaders that draw into the shadow maps, which three.js leaves out.
- `src/scans.ts` - optional [CC0 scan library](SCANS.md), map packing and transcoded texture sizes.
- `src/auto-resolution.ts` - finds the resolution the machine keeps up with from the time between frames; the same file as Farfall's. Runs in Node.
- `src/idle.ts` - frame pacing: 30 fps while the window is unfocused or hidden (and, if asked, while standing still), stopping after a few seconds away, and the 60 fps limit.
- `src/backend.ts` - which backend to ask for, the backends' names and the start failure message.
- `src/settings.ts` - world and start, seed, view, route, time, layers, lighting condition, HUD look and mode, shadow-map size and pixel ratio from the address.
- `src/query.ts` - writes address parameters readably, for every module that changes the address.
- `src/fx.ts` - the technique switchboard: options, presets, distance bands, WebGL 2 fallbacks, hold to compare, and the `?preset=` / `?fx=` / `?band=` address.
- `src/palette.ts` - the needle soil and mossy colours (`?fx=palette:`), live seasonal colours and slider gains shared by the terrain, ground cover, crowns and lake plants.
- `src/techniques.ts` - every technique on the switchboard, listed once.
- `src/fx-panel.ts` - the switchboard's panel behind Tab, with live GPU time and the hold-to-compare key.
- `src/edits.ts` - the changes made to the seeded forest: an ordered log of cuts, clears, breaks, bends and felled trees by placement id, a break and a felled tree with the resting pose of the stem, its code for the address, and `placementVersion`. A tree's notches are one record that a later cut, break or the tree's fall joins rather than replaces. Placement never reads it, so a change can't move its neighbours. Layers ask `edits.of(id)` when they build and redraw what `edits.watch` names. Lake stones have no ids, because their places depend on `?water=`.
- `src/edits-address.ts` - keeps the log in `?edits=`, or in this browser once its code passes 1500 characters. In a world without trees it neither reads nor changes either.
- `src/edits-panel.ts` - the panel's line on the changes and its reset button.
- `src/lake-switches.ts` - the lake's techniques in that panel, which reload the page.

## Driving

- `src/vehicle.ts` - Jolt chassis, wheel and track controllers, contact surfaces and signed longitudinal slip (wheel speed minus ground speed, divided by ground speed magnitude with a 1 m/s floor).
- `src/impacts.ts` - the 4×4 against young trees: finds the stems inside its outline, leans them away, pushes back on the chassis, and records a break or a bend. A broken stem falls as a Jolt body on a short-lived hinge, yields to the chassis and never pushes it, and its resting pose goes into the change log. `?fx=impacts:off` makes young trunks as solid as the others.
- `src/stem.ts` - how a young stem gives way, as pure numbers and shapes: lean and speed at which it snaps, the momentum it takes, the bend of its vertices and where a broken one lies.
- `src/flattening.ts` - which grass and bilberry the 4×4 pressed down, kept until the page is left or the changes are reset.
- `src/car.ts` - front-wheel-drive estate and [utility 4×4](UTILITY-4X4.md) and quad bike dimensions, the quad's solid rear axle, automatic shift points, springs, speed-sensitive steering and per-contact grip.
- `src/recovery.ts` - grounded 4×4 and quad positions and clearance checks for local recovery and for the road, which is the walk in the forest and the nearest stretch in the highlands, and the roadside spot where it is first parked.
- `src/driving.ts` - which vehicle the address gets (the 4×4 unless it names another, a view or the scripted walk), entry, parking, directional pedals, upright reset, cameras and the fixed-step bend run. With a vehicle in the scene, `stillpine.vehicle()` reports speed in m/s and suspension compression in metres, plus shift state, each tyre’s sliding speed `scrub` in m/s, longitudinal impulse in N·s and rotation `spin` in radians. `stillpine.drive(seconds)` restarts and steps to a time, as in `?vehicle=car&drive&t=8&pause`.
- `src/vehicle-layer.ts` - shared chassis and hub transforms for the model and outline. `?off=vehicle` disables the rig and display together. If the model fails to load, a named vehicle keeps its outline and the plain page goes without the 4×4.
- `src/vehicle-parts.ts` - batches the rigid parts of a body or wheel into one coloured mesh.
- `src/panel-mesh.ts` - trims body panels out of one implicit surface, with normals from that surface and rolled edges.
- `src/wagon-body.ts` - curved bonnet and the panels around all four wheels of the 4×4, drawn unless `?off=bodywork` is set. They are built for the right side and mirrored.
- `src/wagon-shape.ts` - the 4×4's curved doors, rounded windows with seals, recessed grille and lamps, and folded bumpers, cut with `src/pressed-plate.ts`. `?off=shape` draws the plainer parts in `src/wagon.ts`, and so does `?off=bodywork`.
- `src/wagon-fittings.ts` - the 4×4's small parts: lamps, handles, hinges, mirrors, seats and what is bolted on. `src/tyre-marks.ts` moulds its sidewalls. `?off=parts` draws plain boxes, and so does `?off=shape`.
- `src/wagon-trim.ts` - black plastic round the 4×4's wheel openings and along its doors, for cars whose look asks for it. `?off=trim` leaves it off, and so does `?off=shape`.
- `src/wagon-gear.ts` - what a 4×4 carries, piece by piece as its look asks: roof rack, recovery boards, canvas bag and spare wheel. `?off=gear` leaves it all off, `?off=spare` and the like one piece.
- `src/wagon-materials.ts` - the 4×4's paint, rubber, metal, plastic and glass, each with its own finish, and what they mirror of forest or open country. `?off=materials` draws the simpler `src/plain-finish.ts`.
- `src/wagon-surroundings.ts` - light the ground throws at the 4×4, shade between its close parts, panels lit as if bowed, faded paint, and dark tones kept through the tone curve. `?off=lifelike` leaves them out.
- `src/vehicle-dirt.ts` - how much mud and dust one vehicle carries and how wet it is, from what its wheels throw and the weather. `src/wagon-dirt.ts` draws it on the 4×4. `?off=mud` leaves an even dust instead.
- `src/ground-moisture.ts` - what the weather has made of the ground, as the wheels read it for spray and dirt.
- `src/wagon-paint.ts` - the plain finish's clear coat, mirroring forest and sky. `?off=paint` leaves the coat out of either finish.
- `src/reflected-light.ts` - the procedural forest and sky that paint, glass and the axe's steel mirror, misty in the morning, and the light that bare or snowy ground throws back.
- `src/running-gear.ts` - tread, steel wheels and moving contact shade on the terrain.
- `src/instruments.ts` - printed dial textures, pivoting needles and a gear display updated on shifts.
- `src/wagon-cockpit.ts` - the 4×4's cabin from the seat: dash, tunnel, roof, pillars, doors and the steering wheel, which follows the front wheels.
- `src/cabin-parts.ts` - the cabin's finishes and the helpers its parts are built with: padded boxes, tubes, bent sheets, screws and stitching.
- `src/cabin-light.ts` - pure: how much light each point in the cabin gets through each window, by rays past a few simplified shapes.
- `src/cabin-material.ts` - the cabin's one material, with grain, weave, wear and gloss per vertex, lit by those shares, and the glass over the dials.
- `src/world-map.ts` - the 4×4's full map, loaded only with it: starts the survey when someone comes near, and the dialog behind **N** with pan, zoom and road key. `?off=map` leaves it out, and the HUD's map too.
- `src/map-paint.ts` - the drawing the maps share: base, lakes, roads by condition, names of the world it draws, arrow, scale and north, and the lakes and roads as bright lines for the HUD.
- `src/map-survey.ts` - samples the terrain into a 2048² shaded base map, coloured by height where no trees grow, and each lake's outlines, in `src/map-worker.ts`.
- `src/map-view.ts` - canvas to world positions, label spacing and the scale bar.
- `src/wagon-sound.ts` - seeded diesel pulses, gear whine, tyre noise, suspension thumps, a trunk strike inferred from sudden speed loss near the chassis and, from the seat, rain on the car and the wipers. Loaded on the first click in a 4×4 scene unless `&off=vehicle-audio` is set.
- `src/wipers.ts` - pure: when the 4×4's wipers sweep, how far, and what a blade passes. It takes any load from 0 to 1 and knows nothing of rain, so snow can drive it too.
- `src/glass-drops.ts` - pure: the seeded drops on one pane, which land, stick, merge, run with gravity and the air stream, leave a trail, dry and are wiped.
- `src/wagon-glass.ts` - draws those drops as small lenses on the windscreen and front side windows, with the wiper arms and the film they leave. The glass is worked out from the seat only; the wipers move in every view. `?fx=windscreen:off` brings back the dry glass and its fixed wipers.
- `src/vehicle-snow.ts` - pure: how much of the 4×4's snow the wind of driving has taken from bonnet and roof, and how fresh snow brings it back.
- `src/wagon-snow.ts` - lays that snow on the upward faces of the body, its gear and a spare wheel, read in the body's own space so it stays put while driving, and none in the cabin, on the lamps or the glass. `?fx=snowCover:off` keeps the bare paint.
- `src/wagon-look.ts` - what sets one 4×4 apart from another: its paint, seed, trim, gear and snow, read by the shared material one car at a time.
- `src/shell-parts.ts` - the surfaces of the 4×4's shell, such as paint, rubber and lamps, and the builder that marks each vertex with its own.
- `src/wagon.ts` - on-demand utility 4×4 body, cabin and glass. See [the fit and reference](UTILITY-4X4.md).
- `src/quad.ts` - the on-demand yellow quad bike: puts its parts together and moves bars, front arms, swingarm, axle and springs with the wheels. `?off=model` shows its outline.
- `src/quad-body.ts` - the quad's creased bodywork with black flares, saddle, nose, lamps and rear rack.
- `src/quad-frame.ts` - its tubular frame, engine, exhaust, footrests and front bumper.
- `src/quad-gear.ts` - its wheels, arms, springs, axle and handlebars, each round its own pivot.
- `src/quad-finish.ts` - one material for all of it, with a fixed coat of dust and dried mud. Its paint is one value.
- `src/sheet-shapes.ts` - bent tubes and creased sheets with a rim and a back.
- `src/openness.ts` - how much sky each corner of a model sees past the parts around it, worked out while building.

## Axe

- `src/axe.ts` - the swing on the left button while the mouse looks: its timing, the Jolt ray from the eye that says what it met, how far to the right of the aim the cut opens, the blow into the change log and the kick of the view. `?fx=felling:off` leaves the click without an axe.
- `src/axe-pose.ts` - how the axe is held through a swing: a rigid turn about the lower hand that brings the edge into the notch at the blow's slant, and where the two hands hold it.
- `src/axe-layer.ts` - the axe and the arms holding it in view. On a camera layer of their own, so the lake does not mirror them. `?off=axe` leaves both out.
- `src/axe-shape.ts` - the head and handle, lofted from cross-sections.
- `src/axe-wear.ts` - its worn steel and ash, and the shade head and handle throw on each other where they meet.
- `src/arms.ts` - the walker's sleeves and gloves as meshes, for anything held in the hands.
- `src/arm-pose.ts` - bends an arm of fixed length from a shoulder below the view to a fist round a bar, as pure numbers.
- `src/glove-shape.ts` - a work glove closed round a bar, as one implicit surface, and where it is leather, cloth or seam.
- `src/glove-wear.ts` - its worn leather, soiled cloth and stitches.
- `src/iso-surface.ts` - turns a signed distance into a closed mesh.
- `src/sleeve-shape.ts` - the jacket's sleeves and the gloves' cuffs over them, laid along the bent arms every frame.
- `src/fell-sound.ts` - the creak of the last wood giving way and the thud of the trunk.
- `src/axe-sound.ts` - the head through the air, and wood, stone and soil under it.
- `src/notch.ts` - where a blow lands, how deep a notch gets, when too little wood is left to hold the tree, where that hinge is and how it tears, as pure numbers.
- `src/notch-shape.ts` - cuts notches out of a tree's bark and builds the bare wood inside them.
- `src/notched.ts` - a stand's notched trees, each with a mesh of its own.
- `src/felling.ts` - a felled tree on its way down: a Jolt body for the trunk on a hinge that lets go late in the fall, and springs and drag for the branches. It pushes past trees it would hang in, waits on a vehicle until that drives away, and writes where it came to rest into the change log.
- `src/felled-shape.ts` - parts a notched tree into stump and trunk, with the same torn wood on both ends.
- `src/felled.ts` - a stand's felled trees: stump, trunk and crown, falling or at rest, with the branches that would be in the ground pressed flat on it.
- `src/fallen.ts` - a felled trunk as round pieces along its curve, for the falling body and for the colliders where it lies.
- `src/bow.ts` - the gentle curve of every stem, shared by its mesh, its falling body and its colliders.
- `src/chips.ts` - wood chips and bark flakes from each blow, thrown when it is struck and lying there when a log is replayed: up to 3,000 within 36 m of the eye, the oldest shrinking away beyond that. `?fx=chips:simple` throws a few that vanish, `chips:off` none.
- `src/chip-burst.ts` - the chips of one blow, following from the tree, the notch and the number of the blow, and how they heap up.
- `src/chip-shape.ts` - the shapes of a chip and a flake.
- `src/flight.ts` - the closed curve of a thrown piece down to the ground, with drag and one hop, shared with the splinters of a break.

## HUD

One 2D canvas (`#hud`) over the picture and under the page's controls. Each thing
on it is a `HudPart` (`src/hud-part.ts`) in its own module, listed once in `parts`
in `src/hud.ts`. To add one, export a part and add it to that list:

- `create` builds it from the terrain and returns its `origin` in the window, the
  `box` it stays inside, `read` and `draw`. Lengths are HUD units: one CSS pixel
  in a 1600 × 900 window, scaling with the window and `?hudsize=`.
- `read` runs every frame and returns what to show as text, or undefined to hide.
  `hud.ts` redraws the part only when that text, its place or the look changes,
  wiping only its box, so parts must not overlap. It also fades and sways them.
- `draw` uses the pen and its colour roles, so all three looks work without
  naming one. What a part needs beyond `HudFrame` is added there and passed in
  from `main.ts`.
- `?off=<name>` leaves a part out, `?off=hud` everything.

The pen, canvas, modes and motion know nothing about Stillpine and can be copied
to another game.

- `src/hud.ts` - lists the parts, decides which pages have a HUD, and redraws what changed.
- `src/hud-part.ts` - the contract for a part.
- `src/hud-instruments.ts` - revs, speed, gear and the handbrake, reverse and slip marks while driving.
- `src/hud-map.ts` - the round map while driving: roads and lakes on a sheet that is repainted seldom and turned under the vehicle each frame.
- `src/hud-road-ahead.ts` - the shape of the next 210 m of road, its side roads and the next bend's number, direction and distance at the top centre of the chase view.
- `src/road-ahead.ts` - follows the road under the vehicle in the direction it points: through links that join, straight on at junctions unless it turns towards another road, held against flicker.
- `src/road-graph.ts` - the links split where they meet, as ways between junctions.
- `src/bends.ts` - rounds the links' corners and numbers the bends, 1 tight to 6 nearly straight.
- `src/looks.ts` - the looks as data (colours, typeface, glow, map, tilt, lean) and loading a look's typeface from `src/fonts/`. `wearLook` hands them to the page's HTML as CSS properties.
- `src/hud-pen.ts` - bright lines, text and figures with a dark edge and a glow made of extra strokes.
- `src/hud-canvas.ts` - canvas size and HUD units.
- `src/hud-modes.ts` - full, minimal and off.
- `src/key-prompts.ts` - the controls as key caps at the bottom centre: when each prompt shows, and the lists behind **K**, which the menu shows too. HTML in the HUD's look, not a part, so screen readers get them and pages without a HUD can ask for them.
- `src/hud-motion.ts` - the sweep at engine start, sway and fades, still under `prefers-reduced-motion` and while paused.

## Menu

A modal `<dialog>` with real buttons, radios and sliders, in the HUD's look
(`menu.css`). While it is open, `main.ts` steps nothing, holds the sound and draws
only for a moment after a change. A row that changes the picture dispatches
`picture`, and the menu fades to that row alone until the change has been seen.

- `src/menu.ts` - the shell: entries, panels, keys, focus, opening and closing, and the button that keeps out of posed pictures. It knows nothing about Stillpine and can be copied to another game.
- `src/menu-rows.ts` - slider, choice, switch and action rows.
- `src/menu-settings.ts` - the settings in five tabs, applied live and written back to the address. A player's setting goes here; a technique to compare goes on the switchboard.
- `src/quality.ts` - the player's Quality (`?preset=`), Undergrowth (`?fx=undergrowth:,plants:,verge:`), Forest floor (`?fx=palette:`) and Puddles (`?puddles=`) between the menu and the switchboard. They decide how things are drawn and leave alone what describes the scene (light, rain, roads); a change of scene sets those and calls `follow`.
- `src/quality-change.ts` - changes either of them without a stall: it shows the scene the new way for a moment between two frames, has every view prepared, and switches once all are ready. What a level decides must therefore keep the old way's materials until then (`mode-materials.ts`).
- `src/menu-map.ts` - the world's roads and lakes as bright lines, and the way to the full map.
- `src/menu-pages.ts` - the controls and the credits.
- `src/mute.ts` - whether the sound is off, kept for the tab across scenes.

## Scenes

A scene is an entry in `src/scenes.ts`: name, picture, group and the parameters a link
would use for its place, light and rain. The cards, the short address and the
menu follow from that list; a new group is a new row. `main.ts` reads the address through
`fullSearch`, which spells the scene out, and writes it through `shortSearch`, so no other
module needs to know about scenes. A scene picked on the first screen starts in the page
already loaded; from the menu it is a new page load under the scene's picture, because the
dense north road is part of the trees and their colliders.

- `src/scenes.ts` - the scenes, those without a card whose links still work, their groups, and the short and full address.
- `src/scene-cards.ts` - the cards in rows, with arrow keys, pointer and wheel. Knows nothing about what a scene is made of.
- `src/first-screen.ts` - the cards on opening the page, with the menu's Settings, Controls and Credits.
- `src/scene-panel.ts` - the same cards in the pause menu.
- `src/scene-cover.ts` - the picture that grows from a card and covers the page until the scene is drawn and its shaders are ready. Nothing steps under it.
- `src/scenes/` - the pictures, 960 × 540 WebP, at most 80 KB each, taken from the game without its HUD.

## World

- `src/noise.ts` - seeded PRNG, 2D gradient noise and a tiling noise image.
- `src/noise-map.ts` - that image as a texture with mipmaps, the tilt it gives a surface, and a cheap stand-in for shader noise on solid things.
- `src/world.ts` - which world this page shows, as plain data (seed, lakebed, stretch), and the one factory that builds its terrain on the page and in the workers. A worker refuses a second world. Runs in Node.
- `src/terrain.ts` - the shared sampler: centreline, height, normal, road wear, plant density and shore distance, answered for the nearest lake. Its `wooded` says whether trees, deadwood, felling and the change log belong to the world.
- `src/lakes.ts` - the list of lakes: place, size, outline, water level, lakebed, islands and name, the basin each one shapes, the openings in the trees towards it, how many reeds and stones its banks get, how much peat and how many beaches, and the level the mist takes between them.
- `src/beaches.ts` - where a lake's sandy beaches lie: the flattest open stretches of its bank near a road, the same for a seed. Plants, reeds and the ground's colour ask it for the sand at a place; heights and trees don't change.
- `src/outer-ring.ts` - the country beyond the inner two kilometres: its roads as smooth curves, hills, bogs and clear-cuts.
- `src/roads.ts` - the gravel network, per-link width and condition, the links as laid out, and the nearest segment index, which takes any set of links.
- `src/highland-road.ts` - the road through the highlands, the second world, which `?scene=mountains` and `?world=highland` open: five links end to end, the six places where a drive starts, and the room kept for water and a camp.
- `src/highland-terrain.ts` - the grade of the highland road, the slopes between its bends and the open bank of its first lake. Gravel spills unevenly over the road's graded edge. It has no trees.
- `src/tundra.ts` - what covers open country, as one number from the lie of the land: scoured ridge, heath or grassy hollow. The ground's colour, the plants and the rocks all follow it.
- `src/tundra-rocks.ts` - the highlands' granite: ledges and broken blocks on the ridges, single boulders elsewhere, in the shapes of the dense stretch. Each rock belongs to the tile its middle lies in, and none lies near the gravel, a start, or the room kept for the ford, the basin and the camp.
- `src/highland-ridges.ts` - the mountains around the first highland lake as one seeded landscape in two fronts: foothills, seven near and nine far massifs of a few summits each, open valleys between them and a fixed saddle. Carries normals, shelter for the snow and the way down from each summit; Low takes every other spoke and row.
- `src/distance-grid.ts` - the coarse landscape out to 2 km around the eye: nested squares of 4 to 32 m on a fixed world lattice, with normals, gravel cover, and lakes flat at their level up to the interpolated shoreline. Its layout and buffer sizes never change, and a step resamples only what came into a ring. The land beyond it, out to the foot of the mountains, is one fixed 64 m grid.
- `src/vista.ts` - the highlands beyond the detailed ground: coarse land, its water and the mountains, none of it solid or in the shadows. The detailed ground takes on the coarse colours from 70 m and the two swap by height at about 168 m, so neither ends in view. The coarse water turns into the bed of the drawn lake as that fades in, 900 m from its bank. `?off=vista` goes back to a ground that ends in haze.
- `src/vista-feed.ts` - keeps the coarse land's samples around the eye, in `src/vista-worker.ts` while it moves and on the page after a jump. `stillpine.vista()` counts both.
- `src/country-paint.ts` - the colours both grounds share at the distance where they swap.
- `src/mountains.ts` - draws the two mountain fronts at their real places, from the crest down and before everything else, since the depth buffer is too coarse to sort them. Its material adds gullies, broken rock and layers down to the size of a pixel, and goes from heath through scree and rock to snow. `?fx=mountains:simple` halves their slopes, as Low does.
- `src/world-tile.ts` - seeded 34 m grids, shared half-metre edges, tree footprints and packed plant roots.
- `src/dense-stretch.ts` - `?fx=stretch:dense`: what closes in 185 m of the north road, spruces down to the ground with boulders and ledges between them. It only adds to the seeded forest, whose trees, ids and plants stay as they are. The world is built with it, so the switch reloads.
- `src/boulder-shape.ts` - near and far boulders and ledges with their moss, and the hulls they collide with.
- `src/boulders.ts` - draws those rocks and the highlands': granite, in the forest under moss that thickens towards the sky. In open country the small ones sink out of sight first and the largest at 160 m. Toggle with `?off=boulders`, which takes their collisions too.
- `src/world-worker.ts` - transfers the next tiles from a background sampler.
- `src/stream.ts` - keeps the bend and lake resident, loads ahead of the 170 m haze and retires meshes and Jolt bodies together. `stillpine.stream()` reports tile counts, latest build and attach times in ms, and estimated current and peak streamed buffer bytes at live instance counts, excluding spare capacity, shared assets, objects, WASM and GPU copies.
- `src/lake-stream.ts` - draws at most one lake, the nearest: asked of the worker 330 m from its bank, attached in steps of about 2 ms and 600 kB a frame, shown from 198 m and released beyond 380 m. The open highlands show it from 900 m, and its stones and plants from 450 m. A jump builds it on the page at once. Lakes share materials. Haukitie Sprint prepares its first lake and draws a sample of each shader and the reflection behind the opening picture. A layer adds its part to `context.lakes`.
- `src/lake-worker.ts` - prepares a lake, or lays its water out again around a walker on its bank, off the page.
- `src/lake-data.ts` - all a lake consists of as typed arrays: placement, water surface, wind shelter and depth map.
- `src/footprints.ts` - finds the stones near a point, so plants keep off them.
- `src/lake-instances.ts` - packs a lake's stones, logs, reeds and plants into instance buffers.
- `src/instances.ts` - instance buffers without a copy on the page, square cells, and freeing a mesh completely.
- `src/lake-map.ts` - a texture that follows the drawn lake without touching the shaders that read it.
- `src/ground.ts` - the shared ground mesh and base material for surface layers.
- `src/ground-grid.ts` - refines the road corridor and samples the triangles for stones and plant roots.
- `src/breeze.ts` - shared direction and timing for gusts over grass and water, and the air that carries whatever falls, in closed form.
- `src/floor-placement.ts` - seeded clumps and litter shaped by the stand, road, slope and moisture, and the moisture and spruce shade that ground and plants share.
- `src/floor-shape.ts` - curved grass blades, leafy shoots, forked twigs and stones in metres.
- `src/floor.ts` - moss, needles, contact shading and instanced cover in a shared breeze. Toggle with `?off=floor`.
- `src/ground-cover.ts` - what the forest ground looks like: needle litter with moss, lingonberry, heather and bracken in patches, and relief at three sizes, from two drawn tiles. The patches follow the noise that places the plants, so the ground keeps their colour where they are too far off to be drawn. On needle soil moss keeps to damp places and the shade of spruces; `?fx=palette:001` has it nearly everywhere. `?fx=ground:001` is the plain ground before it. The highlands have their own.
- `src/feet.ts` - settles trunks and shore stones into the ground, on the walk and the streamed tiles: shade, a mound of needle litter and moss around a trunk, a damp margin with grit around a stone. `?fx=feet:off` is the plain ground. Pages with the scanned ground have only the bark's part.
- `src/feet-map.ts` - which trunks and stones stand near a place, as a small texture around the eye that the ground's shader looks up. Runs in Node.
- `src/mounds.ts` - the raised litter around the trunks within 40 m of the eye, only drawn: nothing collides with it.
- `src/bark-foot.ts` - soil and moss creeping up the lowest part of the bark, stumps included.
- `src/plants.ts` - `?fx=plants:mixed`, the default: ferns, bracken, heather, lingonberry, moss cushions, shrubs, sedge, stumps and logs over the floor, each kind with its seasons, wind and wet look. Nothing is made until it is first chosen; `001` is the floor alone. Toggle with `?off=plants`.
- `src/plant-placement.ts` - the plants' lattices and `naturalPlanting`. Another planting is another `PlantRule`: the density and size of each kind at a place, from its road, shore, moisture, light and nearest trunk and spruce. Ferns keep to spruces, shores and ditches.
- `src/roadside-planting.ts` - `?fx=verge:bands`, the default: shoulder, foot and bank of every road planted in communities a few metres wide, whose odds change from stretch to stretch with the seed, moisture, light, spruces and lakes. `001` keeps `naturalPlanting` up to the gravel. The highlands have a planting of their own under either.
- `src/tundra-planting.ts` - that planting: heather, berries and lichen on the slopes, amber grass and dwarf birch in the hollows, next to nothing on the ridges.
- `src/plant-shape.ts` - near and far shapes of every plant, stump and log, growing by rules ported from rallybench-film.
- `src/plant-textures.ts` - drawn sheets of a fern's frond, a bracken blade and a heather sprig.
- `src/plant-beds.ts` - keeps the plants of the tiles around the eye, placed in `src/plants-worker.ts`.
- `src/plant-pool.ts` - one draw for all copies of a shape near the eye, refilled as it moves.
- `src/deadwood.ts` - seeds stumps and fallen logs with their colliders, which are solid only while they are drawn.
- `src/gravel.ts` - seeded gravel pixels and loose stone placement on the resident part of the road.
- `src/tiling.ts` - plain or stochastic ground scans with seeded damp and moss patches.
- `src/scan-taps.ts` - one or three shifted reads of the ground scans and how they blend.
- `src/soil.ts` - the scanned ground's distance bands: displaced near, parallax between, flat far, and the triplanar banks.
- `src/soil-patch.ts` - the dense mesh around the walker that the near band displaces, cut from the drawn triangles.
- `src/road.ts` - gravel shading, damp wheel tracks and instanced stones. `?off=road` leaves the terrain profile intact.
- `src/hollows.ts` - fills connected wheel-track depressions to their lowest outlet on the resident ground mesh.
- `src/puddles.ts` - muddy gravel, breeze ripples and live sky, screen-space or nearest-pool planar reflections.
- `src/wetness.ts` - pure: how wet the open ground is, apart from the rain that soaks it. `?wetness=` holds a level.
- `src/shelter.ts` - pure: how much rain the crowns keep off any point, the same on both sides of a tile seam.
- `src/wet-surfaces.ts` - `surfaceLevel`, a level of the weather that other layers read as `context.wetness` and `context.snowCover`, and `wetMaterial`, which darkens and smooths a material. Dry nodes stay in place until the ground first gets wet. `?fx=wetness:off` keeps them.
- `src/wet-ground.ts` - the ground's own wet look, for the walk and streamed tiles.
- `src/standing-water.ts` - where water stands in the wheel tracks at a wetness, and the rings of drops in it.
- `src/standing-spots.ts` - the same water and wetness for one point off the GPU, so tyres splash in the strips that are drawn. Keep its numbers in step with `standing-water.ts` and `wet-ground.ts`.
- `src/mode-materials.ts` - one material for each way to draw a surface, so that one can be prepared while another is on show.
- `src/wet-road.ts` - the reflecting film over the road's standing water, in pieces that follow the ground's triangles. It is a mesh of its own because the ground is itself seen in the mirror.
- `src/road-reflections.ts` - screen-space and mirror lookups shared by puddles and the wet road.
- `src/tree-placement.ts` - seeded tree footprints, kept off the road, clearing and sightlines.
- `src/trees.ts` - instanced pine and birch batches with camera-dependent wood detail, and the dense stretch's spruces with simpler boughs from 25 m. Streamed stands keep up to four spare meshes per geometry for reuse between tiles.
- `src/wreckage.ts` - a stand's young trees that gave way: broken ones in five instanced meshes, flattened ones merged, and a mesh of its own for each stem leaning right now.
- `src/splinters.ts` - bark flakes and splinters from a break, on closed curves seeded by the change.
- `src/tree-shape.ts` - seeded tapered stems, flared roots, branches and fixed foliage sprays.
- `src/spruce-shape.ts` - a spruce's drooping boughs and hanging twigs, near and far, and the bare lower stem of one that stands in shade.
- `src/surface.ts` - collects the vertices of a grown shape.
- `src/tree-textures.ts` - procedural bark relief, pine and spruce needles and birch leaves.
- `src/lakebed-placement.ts` - shared shoreline rocks, seeded shelf stones and sunken wood from bank trees.
- `src/reed-placement.ts` - sheltered stands of reed, sedge, horsetail and clubrush with gaps at rocks and the shore approach.
- `src/reed-textures.ts` - seeded stem, leaf and flower silhouettes on a shared atlas.
- `src/aquatic-placement.ts` - seeded rosette lawns on sand, tall stems beyond the shelf and lily pads where fetch is short.
- `src/aquatic.ts` - `?water=aquatic:sparse` or `aquatic:full` adds submerged plants and floating lilies. Both select the shelf and alpha water unless explicitly overridden. Defaults to `aquatic:off`.
- `src/lilies.ts` - a local pad texture on the water mesh masks fine ripples and takes the lake reflection. Flowers track sampled surface height.
- `src/cut-out.ts` - colours a card cut out by its alpha and stops the shader where the card is empty.
- `src/reeds.ts` - `?water=reeds:cards` keeps crossed cards within 20 m, `reeds:dense` within 48 m. Distant clumps use one silhouette. Both darken the sky reflection around beds. Defaults to `reeds:off`.
- `src/lake-stones.ts` - shared shore and shelf batches in six worn shapes of granite, the default. `?water=stones:001` is the plain dark ellipsoid, with `stones:normals` and `stones:worn` between the two.
- `src/granite-texture.ts` - the granite's drawn tile of crystals, relief and weathering, read from three sides at two scales, with lichen on what faces the sky.
- `src/shore-gravel.ts` - the banks. The default, `?water=gravel:shores`, blends gravel, peat and sand by the shares each ground vertex carries, in the forest only. Also height-blended grit, sand and pine litter with `?water=gravel:material` or embedded stones with `gravel:pebbles`.
- `src/lakebed.ts` - exposure and depth colour the sediment under the instanced rocks and logs with `?water=bed:shelf`.
- `src/water.ts` - overcast water conditions and the wind and clarity controls in `?water=`.
- `src/water-optics.ts` - `?water=shallows:alpha` samples the bed under the moving surface, filters skylight and blends Fresnel reflection over wet terrain. Add `,tint:clear` for clear water. Defaults are humic for alpha and opaque for the original lake.
- `src/refraction.ts` - `?water=refraction:screen` traces refracted rays against visible depth and filters the returning light per channel. Compare with `?water=shallows:alpha,refraction:off`. Explicit opaque water wins, and unsupported targets use alpha.
- `src/shoals.ts` - seeded schools beside the lily beds, fixed-step steering, a flight response at the bank and occasional surface rings.
- `src/fish.ts` - instanced fish with a travelling tail wave. Try `?view=shore&water=fish:on,aquatic:sparse,refraction:screen` and walk forward. Fish default off and select the shelf and alpha water unless overridden. Opaque water hides them and `disturbances:off` suppresses their rings.
- `src/disturbances.ts` - bounded water events, drift and repeatable shore probes for `?water=disturbances:off|rings|wakes`. The probes run once from scene time zero and settle by 4.55 s.
- `src/foam.ts` - local spray and a two-second history of up to 64 spreading patches, carried by the current at release. Strong wind drives wash at exposed rocks.
- `src/foam-cover.ts` - filtered bubbles and breaking spectrum crests under floating leaves. Compare `?view=shore&water=disturbances:wakes,foam:history,wind:0&t=1.5&pause` with `foam:local` or `foam:off` (default).
- `src/disturbance-slopes.ts` - filtered rings and trailing wakes for the lake normal, clipped at the bank.
- `src/water-sampler.ts` - mean level, bed, depth, bank distance, fetch and flow for one lake, plus contact height and normal at scene time.
- `src/shoaling.ts` - `shore:fade` keeps the distance fade, `shore:fetch` adds upwind shelter and `shore:shoal` also bends long waves and damps them by depth on the shared grid.
- `src/spectrum.ts` - seeded Gerstner modes weighted by a JONSWAP spectrum with the lake radius as fetch. Wind 0–1.5 maps to 0–6 m/s towards the shared breeze (+x towards +z).
- `src/wave-noise.ts` - CPU equivalent of three.js MaterialX 2D noise (MIT) for crest bending and gusts.
- `src/water-shape.ts` - lays out the water surface, finest at the approach to a lake, and the regions where its mirror matters.
- `src/water-grid.ts` - shared moving triangles with 5 cm spacing near the shore view, graded to 1 m, and vertical contact rays.
- `src/ripples.ts` - short gravity and capillary slopes, passing unresolved variance to the reflected bank edge.
- `src/lake.ts` - filtered wind ripples over a sky approximation or a slope-distorted scene mirror. `?off=lake` leaves the basin and ridge intact.

## Daylight

- `src/daylight.ts` - the lighting conditions as numbers, the overcast by default, `?light=sunny`, `?light=morning` and `?light=rainy`, the blend behind `?light=changing`, and texel snapping for shadow boxes. Add a condition to `daylights`; every reader takes the chosen one. In the blend the sun never crosses the sky: the shadows turn from the cloud to the low sun or the sunny day's while neither gives any light.
- `src/conditions.ts` - the condition in force and its air. Layers build what depends on it in `watch`, so it can change without a reload. What only sets numbers goes in `follow`, which also runs on every move of the changing light and must not compile a shader.
- `src/weather-state.ts` - the one state behind `?light=changing`: how far the sky has cleared, to golden mist or to blue, and how much of the chosen rain falls. A `WeatherSource` gives it for a place and time; seeded noise, the clearing on the north road and the blue sky beyond it do so now. Pass `driveWeather` another source, or `hold` a state, to let the time of day or an event decide.
- `src/precipitation.ts` - what falls and how hard, whatever the light: `?precipitation=`, the menu's selector and `weather` in the layer context. A layer that reacts to rain reads `weather.rain()` (0–1) inside `weather.watch`, one that reacts to snow `weather.snow()`. `vary` lets only a share of it fall, and `soaking()` is the rain that keeps the ground wet between showers.
- `src/rain-motion.ts` - pure: where the drops sit in their repeating box, how fast each falls and how fast the eye moves.
- `src/rain.ts` - the rain layer: one streak per drop, as a short exposure from the moving camera would show it, and none inside or under the 4×4. `?off=rain` leaves it out.
- `src/snow-motion.ts` - pure: where the flakes sit in their repeating box, their sizes, how fast each falls, how closely it follows the breeze and how often it flutters.
- `src/snow.ts` - the snow layer: one soft tuft per flake, carried by the breeze and its eddies, drawn out at speed and lit as a white thing under the sky. `?off=snow` leaves it out.
- `src/snow-depth.ts` - pure: how much snow lies on open ground, from what falls. It builds up, stays and melts in rain. `?snowcover=` holds a level.
- `src/snow-cover.ts` - how lying snow changes a surface: `snowLies` turns level, slope and patches into coverage and `snowMaterial` lays it over a material's finished colour. It has no thickness. Every surface that snow can lie on uses these. `?fx=snowCover:off` keeps the bare materials.
- `src/snow-ground.ts` - lying snow on the shared ground, the last of its treatments, thinner under crowns and bare at the water's edge, and on the stones of a shore. `?off=snowcover` leaves the ground out.
- `src/traces.ts` - pure: what passed over soft ground, as a bounded list of marks: stretches of tyre and single prints. It knows no surface. Add a shape to `traceShapes` for a paw or a runner.
- `src/trace-map.ts` - draws such a list from above into a texture around the eye, sharp nearby and coarse out to about 90 m, and reads it back as depth, edges, ridges and slope.
- `src/snow-tracks.ts` - what lying snow does with the two: when it takes a mark, how fast snowfall fills it and how it looks. Soil or moss would be another module like it, with its own list. `?fx=tracks:off` leaves the snow untouched; the scanned ground has no texture to spare for marks.
- `src/dry-cabin.ts` - the room in and under the 4×4 that rain and snow keep out of.
- `src/wheel-spray.ts` - what the tyres throw up, at each physics step: the one lookup from ground to dust, grit and water, the rates, and two rings of at most 8,192 flecks and 512 clouds. Pure, for the tests.
- `src/spray-ring.ts` - pure: the ring that holds what is thrown up, by the tyres or on the race's snow, each piece written once.
- `src/spray-draw.ts` - the batch of quads fed from a ring, and the noise that tears clouds.
- `src/spray.ts` - draws those rings in two batches, each piece placed on the GPU by its age, lit by the sky and kept out of the cabin and the mirrors. `?fx=spray:on` shows it, `?off=spray` leaves it out.
- `src/light.ts` - the light layer: sky, haze, fill, sun, shadows and fixed exposure, replaced together when the condition changes and only adjusted while the changing light moves. Each kind of shadow has a sun and a set of lights of its own.
- `src/sky.ts` - the overcast sky colour in any direction and the haze that fades into it, as an `Air` that a condition with mist replaces. In open country the haze thins with height and never closes. `blendedAir` lets the grey air give way to the misty or the blue one for the changing light.
- `src/clouds.ts` - the sunny day's cumulus: marched through once into a panorama of the sky, which the dome, the haze, the puddles and the lake's mirror sample. The clouds follow from the seed and stand still.
- `src/far-forest.ts` - the sunny day's forest on the horizon: four seeded ridges drawn as part of the sky, behind the last trees. The highlands have none.
- `src/mist.ts` - the morning's `Air`: a clear sky behind height mist with drifting patches, worked out per surface in closed form.
- `src/shafts.ts` - beams in the mist: a 216-line march through the sun's shadow maps before the frame, off with `?shafts=off`.
- `src/foliage.ts` - leaf material that lets sunlight through to its far side when a condition asks for it.
- `src/shadows.ts` - cascaded, single or no sun shadows, chosen on the switchboard (`?fx=shadows:`).
- `src/probes.ts` - opt-in stone, bark and soil calibration set in sun and shade.
- `src/race-course.ts` - the Haukitie sled dog course: directed ways joined into one rounded line with its distance, curvature, grade, clear width and pace, and the junctions, signs and splits measured on it.
- `src/course-signs.ts` - opt-in signs along that course: red disc, blue square, yellow triangle, distance board and the board at the start that explains them.
- `src/sled-team.ts` - pure: four dogs in two pairs, a towline that only pulls and a sled on two runners, one 60 Hz step at a time. Calls, kicks, mat and brake go in; all its numbers are in `teamTable`.
- `src/team-clock.ts` - runs that team on the caller's clock: timed inputs take effect at the same step whatever the frame rate, and poses are interpolated between steps.
- `src/race.ts` - pure: one timed run from the start board to the results, with the countdown, the gates passed in order, the interpolated finish and the run-out. `raceCaption` is what the panel says.
- `src/race-ground.ts` - pure: the ground with the ripples of washboard roads filled along the course, which the team, the strip and the paws share, and the smooth line the chase and front views fly on. The roads themselves stay as they are.
- `src/race-camera.ts` - pure: views from the runners, behind the sled and in front of the leaders, plus a side camera for inspecting the left wheel dog.
- `src/race-trail.ts` - opt-in strip of packed snow over the groomed course, with the start posts and the finish banner. It stands in until snow falls and changes nothing under it.
- `src/race-team-layer.ts` - opt-in team, posed from the race each frame: four huskies, lines from `src/race-lines.ts`, the sled and, seen from behind, the driver.
- `src/race-husky.ts` - loaded only with the race: leads the four dogs where the simulation has them, thins their fur by distance and places the tug lines.
- `src/snow-spray.ts` - pure: the snow the team throws up. Each footfall of the drawn dogs gives puffs and grains; the outer runner, the mat and the brake throw at the team's fixed steps. At most 4,096 grains and 512 puffs.
- `src/race-powder.ts` - loaded only with the race: draws that snow, lit like level snow at its place. `?off=powder` leaves it out, and Low draws fewer grains.
- `src/husky-team.ts` - who is in the team: coats, eyes and what each dog does while it waits.
- `husky.html`, `src/husky-studio.ts` - a page of its own with one husky of the team on a plain floor, to be turned and looked at. Nothing links to it and the forest does not load.
- `src/husky-shape.ts` - pure distance fields of body, head and jaw, meshed by `src/iso-surface.ts`, and which bones each vertex follows.
- `src/husky-coat.ts` - pure, seeded coats: patterns, skin colours and one ribbon per strand with its length and lie by body part. Several coats share their strands, sown in rounds so that the first few make a thinner coat.
- `src/husky-harness.ts` - pure racing harness: straps traced over the body, and how flat they press the fur.
- `src/husky-dog.ts` - the huskies' meshes and materials, each dog on its own skeleton, with eyes, lids, nose and tongue. The vertex shader turns the strands to the eye.
- `src/husky-rig.ts` - pure joints, and bones from a posture and four paws: trunk outwards from the pelvis, legs solved back from the paws.
- `src/husky-moves.ts`, `src/husky-motion.ts` - pure postures and gaits, and the 120 Hz steps that join them, hold standing paws to the ground and let tail, ears and fur lag. In the race the dog is led: place, speed and slope come from outside, and it picks the gait.
- `src/race-panel.ts` - the race's words on the page: start board, countdown, clock, calls and results.

## Physics

The modules marked "any game" import only each other and Jolt. Farfall, a sister game, carries identical copies, so what only this game needs stays outside them and is passed in.

- `src/physics.ts` - any game: the Jolt world. Height-field ground, there from the start or streamed in tiles, tiled static solids, a fixed 60 Hz step with interpolation, rays, any gravity and room for a game's own object layers.
- `src/solids.ts` - any game: the shapes of static colliders.
- `src/jolt.ts` - any game: loads Jolt's WASM build from the site's own files.
- `src/forest-physics.ts` - that world over the terrain, with object layers for young trees, broken wood and falling trees: young trees stop the walker but not the 4×4, broken wood carries feet and wheels but not its chassis, and a falling tree lands on everything but young trees and never throws the 4×4.
- `src/forest-solids.ts` - trunk and stone colliders in the same transforms as their meshes, added by the layers that draw them, and what a change leaves of each.
- `src/ground-samples.ts` - the terrain sampler's heights on the half-metre grid the height field uses.
- `src/ground-worker.ts` - samples that grid off the main thread while the scene builds.
- `src/sample-ground.ts` - starts that worker.

## Walking

- `src/walker.ts` - any game: poses, the walker and ground contracts, and the `simple` walker gliding over the ground and sliding around trunks.
- `src/walk-ground.ts` - the terrain as ground for a walker: short of the world's edge and of the water.
- `src/trunk-list.ts` - the trunks that still stand, as circles for the `simple` walker, getting out of a vehicle, its recovery and the sound of a strike.
- `src/gait.ts` - any game: the walking body: speeds per direction, start, stop and turn ramps, and the eye's step bob, in one table.
- `src/head.ts` - any game: the head on the walking body: a spring over footfalls and drops, the gaze held on a point ahead, nod, roll, lean into turns and the speed change within a step.
- `src/character.ts` - any game: the `physics` walker: a Jolt virtual character with slope limit, step-up and trunk sliding.
- `src/footsteps.ts` - sample the landing foot’s surface and synthesise a fresh impact and scuff.
- `src/sound.ts` - unlock Web Audio on the first click, mix steps, wind, a stem snapping, a tree falling and optional driving sounds, and muffle the forest inside the cabin.
- `src/controls.ts` - keyboard, pointer-locked mouse look, reset, mute and the keys for the HUD, the list of controls and the menu.
- `src/pointer-lock.ts` - captures the mouse, and again after the menu, where browsers refuse for about a second.
- `src/route.ts` - start pose, the places on the highland road where a drive starts, named views and the scripted walk in both directions.
