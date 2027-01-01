# Checks

How to check Stillpine in a browser: the smoke check, in the page and on GitHub, the hooks the page
exposes on `window.stillpine`, and how to time and compare builds. `AGENTS.md`
says which check a change needs; this is the reference behind it.

## Smoke check in the page

The built page checks itself on the real GPU:

1. `pnpm run build && pnpm run preview:check`, then open that server's page with
   `?seed=1` in a normal, visible browser window. Over http the check runs only
   on this script's port, which one server at a time can hold, so checks of
   several sessions never overlap. On the live site it runs as it is.
2. `stillpine.check.start()` returns at once.
3. `stillpine.check.status()` gives the `state` (`running`, then `passed`,
   `failed`, `stopped` or `refused`), the `step` it is at, the steps `passed`,
   the `seconds` so far, `results` with the graphics card and, per backend, its
   name, start time and colours, and the `error`. `refused` means it never ran.
4. `stillpine.check.stop()` ends it early. Close the tab and stop the server
   when it is done.

It opens the site in frames over the page, one at a time: on the default
backend, at the cards, and with `?renderer=webgl`. It asks what the headless
check below asks, except for the start failure without WebGL, and it clicks the
chosen card where the headless one presses Enter. It also fails on a missing
file, a request to another site, and WebGPU that is available but not used. It
gives up after 60 seconds and refuses to draw without a graphics card. The
scene it was started from stands still until the page is reloaded.

## Smoke check on GitHub

`pnpm run smoke:check` serves `dist/` locally with every other request blocked
and opens it on the default backend and with `?renderer=webgl`. It fails on
page or console errors, a frame counter that doesn't advance, a canvas that
doesn't follow a resize from 960 × 540 to 640 × 400, a frame with too few
colours to be the scene, W that doesn't walk, R that doesn't return to the
start pose, or views and a route that differ between the backends. The plain page must show
the scenes, and Enter must start the chosen one. Then, in a
browser with WebGL turned off, the page must show its start failure.

Headless Chromium has no WebGPU, so it covers the WebGL 2 fallback. It draws
the forest on the CPU, so it runs only in the CI workflow's hand-started
`browser` job, after `pnpm run build`, and refuses to start anywhere else; see
`AGENTS.md`.

## Drawing rate

The page draws every frame while its window has focus. Unfocused or hidden, it
drops to 30 fps and stops drawing after 5 s (`stillpine.drawing()` says which);
focus, a click or a key wakes it. Add `?idle=off` to keep it drawing at full
rate for timings.

- `?fps=60` ("Limit to 60 fps" in the menu) caps the frame rate, which
  otherwise follows the display.
- `?rest` ("30 fps while standing still") draws at 30 fps after a second
  without walking or looking.
- `?pixels=1.5` caps the resolution below two device pixels per CSS pixel and
  `?pixels=full` keeps it there. Without it the resolution is automatic: slow
  frames lower it, except behind the menu, while away or standing still, while
  shaders are made and under a `?fps=` below 50. `?dpr=` fixes it.

For timings leave the first two off and fix the resolution with `?dpr=`.

## Benchmark on a phone

`?benchmark` ([live](https://janole.github.io/stillpine/?benchmark)) times the scripted walk on the device
itself, without a console. It starts nothing until a button is pressed. Every case has the plain
planting, ground and bank (`plants:001,verge:001,ground:001,feet:off` and `water=gravel:off`), so results compare
with older ones.

1. Turn the phone the way you want to test it, switch Low Power Mode off and close other
   game tabs. Name the device, its system and the browser under **For the report**: Safari's user
   agent no longer tells the real iOS version.
2. Press **Quick** (C and F), **Resolution** (A and B), **Full** (A to F) or a single case, if
   you like in reverse order. Leave the phone alone until the results show.
3. **Copy results** puts the report on the clipboard. Where the browser refuses, the
   text below is selected to copy by hand. Further runs add to it until **Clear results**.

| Case | Settings |
| --- | --- |
| A | Medium, DPR 2 |
| B | Medium, DPR 1 |
| C | Low, DPR 1 |
| D | Low, DPR 1, 512 shadow map |
| E | Low, DPR 1, shadows off |
| F | Low, DPR 1, forced WebGL 2 |

Every case is a fresh page load with seed 1. Once its shaders are ready it walks for 5 s, then
starts over and times 30 s with `stillpine.measure()`. The report gives:

- **Backend and drawing buffer** as they were, not as asked for. A case that fell back to
  WebGL 2 is kept and says so, and **Comparing** names pairs that can't be compared.
- **Intervals** between delivered frames, which the refresh rate limits; they are not GPU times.
  "Refresh before loading" is what the browser gave the empty page: 30 per second means Low
  Power Mode. At a steady 30 fps the intervals lie around 33.3 ms, so there the share over
  33.3 ms says little; read the median and p95.
- **First frame** and **shaders ready** apart from the walk.

Leaving the page, sending it to the background, or turning or resizing it interrupts the run,
and **Resume** repeats that case. A case without frames, with the wrong backend or drawing
buffer, or whose page the browser closed is tried once more and then listed as failed. The
progress lives in the tab's session storage, so closing the tab ends it.

## Native WebGPU by hand

Headless checks can't reach WebGPU, so confirm it in a real browser:

1. `pnpm run build && pnpm run preview` and open it with `?seed=1` in a browser
   with WebGPU; the plain address waits at the cards.
2. In the console, `stillpine.backend` must be `"webgpu"`, and
   `stillpine.frames` must grow between two reads.
3. Repeat with `?renderer=webgl`; `stillpine.backend` must be `"webgl"`.
   Compare both views for the same picture, and check the console for
   warnings.

## Views and timings

- **Named views.** `?view=<name>&pause` opens one of `bend`, `verge`, `grove`,
  `lake`, `shore` and `spruces`. Compare at one window size and note
  `stillpine.canvas.width` and `height`.
- **Frame times.** `await stillpine.measure(30)` plays the scripted walk from
  its start for 30 seconds and returns the backend, drawing-buffer size,
  average rate, median, p95 and worst frame times, and the shares over 33.3 and 50 ms (`measure(30, "back")` walks it from the
  lake). `stillpine.loadMs` is the time to the first frame. Open `?route` or
  `?off=vehicle` first: otherwise the 4×4 is parked beside the walk.
- **Fixed drawing buffer.** Add `?dpr=`: a 1280 × 720 window with `?dpr=1.5`
  draws 1920 × 1080.
- **GPU time.** Frame times are capped by the display's refresh rate. For GPU
  cost below that cap, add `?gputime` and run `await stillpine.gpuTime(200)` at
  a paused pose: it draws that many frames and returns the median and p95 GPU
  time from timestamp queries. Most of these frames reuse the shadow maps,
  since three.js redraws those once per animation frame, so the cost of
  shadows is largely missing. It is reliable on WebGPU; on WebGL 2 in Chrome
  on macOS the timer reads the same with and without the work, so don't trust
  it there.

## Feature hooks

- **Scenes.** `?scene=rain-and-sun` (`mountains`, `forest`, `misty-morning`,
  `summer-lake`) opens a scene directly; other parameters win over it. `rain-drive` and
  `lake` have no card any more, but their links still work. Only the plain
  address, `?scene` without a known name and links with nothing but `utm_*`,
  `fbclid` or `gclid` open the cards, where `stillpine` is undefined until one
  is picked. Any other parameter skips them. The scene's picture covers the page
  until its plants are in, 3 s after the first frame's shaders are ready at the
  latest, and the shaders drawn by then are ready too: wait for `.scene-cover`
  to go before a screenshot. Nothing steps until then.
- **Lighting.** `?on=probes` adds a light stone, bark and dark soil in sun and
  in shade ahead of the `bend` view.
- **Race course.** `?on=course` puts up the signs of the Haukitie sled dog course
  and draws it on every map. `stillpine.course` has its `length`, `junctions`,
  `signs` and `splits` in metres from the start, and `at(distance)` gives the line
  anywhere from `from` to `to`, with the clear width, grade and pace there. To
  stand 50 m before the first sign for a turn:
  `const { signs, at } = stillpine.course; const { x, z, yaw } = at(signs.find(({ kind }) => kind === "turn").distance - 50); stillpine.place({ x, z, yaw, pitch: 0 })`.
- **Sled dog race.** `?scene=haukitie-sprint&seed=1` opens the race, which no card
  lists yet. Enter starts the countdown; it steps in real time, and a clean run takes
  about 4:55. `stillpine.race.state()` gives the phase, clock, gates passed, the
  team, the view and the caption; `begin()` and `restart()` do what Enter and R do,
  and `view("runners")`, `view("chase")` or `view("front")` sets the view. `?off=trail` or `?off=team`
  leaves one of them out.
- **Race dogs.** `stillpine.race.huskies()` gives the strands of fur drawn: fewer for dogs
  further away and on Low, and `&fur=0.5` halves them. While paused, `step(seconds)` advances
  the race with no input and cuts to the new camera pose. For matching frames open the race with
  `&pause&dpr=1&hud=off`, then run `const r = stillpine.race; r.begin(); r.step(7)` for the trot
  or `r.step(12)` for the gallop. Inspect a stride with `r.view("side")` and repeated
  `r.step(1/120)`. Use the same steps for both renderers, since the dogs' motion follows them.
- **Thrown snow.** `stillpine.powder()` counts the grains and puffs in the air and all `thrown` in
  this run. The counts hold in a pause and are 0 after a restart. `?off=powder` leaves the snow out.
  For a gallop use `r.step(16)` and any view; for the brake call `stillpine.play()`, hold Space and
  `stillpine.pause()` within a second.
- **Husky study.** `husky.html` shows one furry husky alone: drag to turn, wheel to come closer,
  buttons or the number keys for its movements, Space to pause. To repeat a frame:
  `husky.html?move=sit&t=2&orbit=40,8,2.4&aim=0.4&ahead=0&pause&bare&dpr=1`, where `orbit` is degrees
  round (0 faces the dog), degrees up and metres away. `fur=0.3` grows fewer, wider strands,
  `coat=` takes `grey`, `black`, `red` or `silver`, and `harness` dresses the dog for the race. In the
  page `husky.begin("trot")`, `husky.step(seconds)`, `husky.orbit` and `husky.state()` do the same;
  `state().reach` near 1 is a straight leg. With `&time`, on WebGPU, `husky.gpuTime()` gives GPU
  milliseconds since the last call.
- **Condition.** `?light=sunny` swaps the overcast for a blue sky with cumulus,
  `?light=morning` for a low sun with mist,
  `?light=rainy` for a dark forest under heavy cloud (the light only; rain is separate).
  `stillpine.setLight("sunny")`, `("morning")`, `("rainy")` or `("overcast")` changes it in
  place, as the menu does, and `stillpine.light()` names it. The next
  frame compiles the new shaders. Add `&shafts=off` to leave out the beams, for
  comparing the picture and the GPU time.
- **Changing light.** `?view=spruces&vehicle=offroad&light=changing&precipitation=rain:0.8&fx=puddles:planar,stretch:dense`,
  then drive north: the sun breaks through from about z −530, is full at −640 and
  gone again by −800. Either way from the junction there, the sky is blue between 370
  and 540 m out. `stillpine.weather()` gives `clearing`, `blue` and `rain` where you
  are; `stillpine.setWeather({ clearing: 0.5, blue: true, rain: 0.5 })` holds them everywhere,
  also while paused, and without a state the place decides again. The state
  depends on the place alone, so nothing may move or flicker while parked. The shadows
  turn at a clearing of 0.16, where no directional light is left to show it.
- **Rain.** `stillpine.setPrecipitation("rain", 0.3)` lets it rain at an
  intensity from 0.05 to 1, as the menu does, `("off")` stops it and
  `stillpine.precipitation()` reports it. Switching rain on also brings puddles. The drops follow from the seed, the
  scene time and the place, so `?precipitation=rain:1&view=bend&t=8&pause`
  always shows the same ones. A frame paused at the wheel keeps the streaks of
  its speed; `?vehicle=offroad&drive&t=6&pause` opens with them.
- **Snow.** `stillpine.setPrecipitation("snow", 0.3)` or `?precipitation=snow:0.3` lets it snow
  instead, repeatable in the same way. It wets nothing and brings no puddles. Look at
  `?precipitation=snow&view=bend&t=8&pause`: flakes stand out against the trunks and nearly vanish
  before the sky. Going through rain, snow and `off` gives each picture back, pixel for pixel, once
  the ground is dry again and `setFx("snowCover:off")` hides the snow that stays.
- **Lying snow.** `stillpine.snowCover()` says how much lies on open ground, from 0 to 1, and
  `stillpine.setSnowCover(0.5)` (or `?snowcover=0.5`) holds it there, also while paused; without a
  level it follows the weather again. An address with snow opens covered, `setPrecipitation` builds it
  up in 80 seconds to six minutes, `off` leaves it, rain melts it, and R skips to what the
  chosen weather leads to. `stillpine.setFx("snowCover:off")` gives the bare picture, pixel for pixel.
  Look at `?snowcover=1&pause`, `0.6` and `0.35` at `bend`, `grove` and `shore`, in every light, and at
  `?world=highland&start=highland-road&t=8&pause&snowcover=0.6`, where near and far ground meet.
  Trunks and open water stay clear, and the far shore's reflection turns white with it.
- **Snow on the 4×4.** It follows the level on the ground. Above about 20 km/h the wind sweeps the
  bonnet, then the roof, from the front edge back; `stillpine.vehicleSnow()` gives what is left of both, from
  0 to 1. Only fresh snow or R brings it back. Drive
  `?world=highland&start=highland-road&snowcover=1` for half a minute and look from both cameras.
- **Tracks in the snow.** Tyres and boots mark snow above a level of 0.05. `stillpine.tracks()` counts the
  `marks` and says how much of their depth has filled since the first; `setFx("tracks:off")` hides them, pixel for
  pixel. Look at `?vehicle=offroad&drive&t=8&pause&snowcover=1` and `0.5`, then walk beside the tracks and
  drive, turn, reverse and brake at `?world=highland&start=highland-road&snowcover=1`. They hold still in a pause and
  when the eye leaves and returns. Heavy snow fills them in two and a half minutes, rain melts them with the
  rest, and R clears them. Check `?fx=tiling:stochastic&snowcover=1` after adding a texture to the ground.
- **Wet surfaces.** `stillpine.wetness()` says how wet the open ground is, from
  0 to 1, and `stillpine.setWetness(0.5)` (or `?wetness=0.5`) holds it there;
  without a level it follows the rain again. An address with rain opens soaked,
  `setPrecipitation` soaks or dries gradually and R skips to the end. The levels
  need the scene clock, so nothing changes while paused.
  `stillpine.setFx("wetness:off")` gives the dry picture, pixel for pixel. Look at
  `?light=rainy&precipitation=rain:0.8&fx=puddles:planar` at the `bend`, from the
  4×4's seat past the opening walk, and under the trees in `grove`.
  Standing water needs puddles: without them the ground is dark and smooth.
- **Wheel spray.** `?fx=spray:on` or `stillpine.setFx("spray:on")` lets the
  tyres throw dust on dry gravel, grit and drops on a wet road, and fans of
  water from the puddles and the ford. `stillpine.spray()` counts the flecks and
  clouds in the air and all pieces `thrown` since the last reset. Look at
  `?view=spruces&vehicle=offroad&light=rainy&precipitation=rain:0.8&fx=puddles:planar,stretch:dense,spray:on`
  from 30 to 60 km/h in both cameras; the ford lies on the lake's southern
  causeway. The counts fall to 0 within five seconds of stopping and at R.
- **Mixed plants.** The default, `plants:mixed`, has ferns, bracken, heather,
  lingonberry, moss cushions, stumps and logs; `?fx=plants:001` or
  `stillpine.setFx("plants:001")` is the floor without them. Ferns are lush near
  spruces, in ditches and within about 15 m of a lake, with only single ones and small groups
  under the pines; the highlands have none.
  `stillpine.plants()` counts what is drawn near and farther off, the tiles held
  and `waiting`, and the worker's `buildMs` for the last tile. Wait for `waiting`
  to be 0 after a jump. `&band=plants:far24` brings every plant's limit in.
- **Forest ground.** The default, `ground:patches`, colours the ground in patches of moss,
  lingonberry, heather, bracken and needles, with relief; `?fx=ground:001` is the soft noise
  before it and reloads the page. On seed 1 look across the lake with
  `stillpine.place({ x: 53.7, z: -37.08, yaw: -1.5, pitch: 0.06 })` in every light, and at the
  bare ground with `?off=plants&fx=undergrowth:off` from
  `{ x: -14, z: -9, yaw: 1.2, pitch: -0.5 }`. The highlands and pages with
  the scanned ground don't change.
- **Forest floor.** Settings → Picture has Needles, the default, and Mossy (`?fx=palette:001`),
  live: `stillpine.setFx("palette:001")`. Needle soil keeps moss to damp hollows, shores, the feet
  of trees and the shade of spruces; the plants stay the same. On seed 1 compare them on a pine and
  birch slope from `{ x: -37, z: -13.5, yaw: 1.4, pitch: -0.45 }` and by Siikajärvi from
  `{ x: 30, z: -1318, yaw: -1.45, pitch: -0.35 }`. The highlands have no such choice.
- **Feet of trees and stones.** The default, `feet:settled`, shades and dresses the ground
  around trunks and shore stones; `?fx=feet:off` leaves it out and reloads the page. On seed 1
  look at the far bank from the pose above, at a pine from
  `{ x: -12.2, z: -9.5, yaw: -0.927, pitch: -0.4 }` and at shore stones from
  `{ x: 153.5, z: -31, yaw: 1.57, pitch: -0.5 }`. The highlands don't change.
- **Shores.** The default, `?water=gravel:shores`, lays gravel and cobbles on the forest's banks, dark peat in
  sheltered and boggy bays and a few sandy beaches, which reeds and forest plants keep off; `gravel:off` is the
  plain bank. `gravel` reloads the page. The highlands and the scanned ground keep the bank they have. On seed 1
  look at the shore stones above, at the beaches from `{ x: 144, z: -2, yaw: 1.6, pitch: -0.35 }` at Hopealampi and
  `{ x: -436.3, z: 416.4, yaw: -2.44, pitch: -0.3 }` at Kuikkajärvi, at the peat of Haukijärvi from
  `{ x: -1431.6, z: 362, yaw: -1.2, pitch: -0.3 }` and at Suurselkä from
  `{ x: 1269.9, z: 125.5, yaw: -0.47, pitch: -0.3 }` (beach) and
  `{ x: 1278.1, z: 92.3, yaw: -2.4, pitch: -0.3 }` (peat among boulders).
- **Roadside.** The default, `verge:bands`, plants the roadsides in clumps of
  ferns, shrubs, bracken, sedge, heather and moss, drawn up to 56 m off;
  `verge:001` is the forest's own planting up to the gravel, and `verge` does
  nothing without `plants:mixed`. On seed 1 the `bend` is full of ferns,
  `stillpine.place({ x: 0.5, z: 440, yaw: 0.1, pitch: -0.12 })` shows heather,
  `{ x: 300, z: 361, yaw: 1.4, pitch: -0.12 }` sedge and bracken on the bog and
  `{ x: 64.5, z: -288, yaw: 0.15, pitch: -0.12 }` a junction.
- **Dense stretch.** `?view=spruces&fx=stretch:dense` stands on the north road
  between close spruces, boulders and ledges; without the switch the same view
  shows the plain forest, with every tree and edit id the same. The switch reloads
  the page. `&vehicle=offroad` parks the 4×4 behind the walker, facing the
  stretch. A log that cuts one of its spruces needs the switch on.
- **World.** `stillpine.world` is the description that the page and its six
  workers (ground, tiles, lakes, plants, map, vista) build their terrain from: seed,
  lakebed and dense stretch. It is fixed until the page reloads.
- **Highlands.** `?world=highland` opens a drive at the wheel of the 4×4, on
  9.6 km of gravel road. `&start=` picks the place: `highland-road` (the default),
  `golden-peaks`, `river-gorge`, `mountain-pass`, `mirror-lake` or `midnight-camp`;
  `stillpine.start` names it. The card is `?scene=mountains`: `golden-peaks` in sunny light. A fixed frame is
  `?world=highland&start=highland-road&seed=1&t=8&pause&dpr=1`. What doesn't fit falls back:
  - An unknown world is the forest, and an unknown start `highland-road`. The forest ignores `start`.
  - `?view=lake` and `shore` show the first lake, without the 4×4. The other views, `?route` and
    `?fx=stretch:dense` belong to the forest: such a link opens the drive at its start.
  - Without a 4×4 (`?off=vehicle`, an unknown `?vehicle=`, or physics that failed) you stand at
    the start on foot, and R returns there. `?vehicle=car` and the others start on the road too.
  - Holding R at the wheel puts the 4×4 on the nearest clear stretch of road, facing
    the way it was driving, rather than back at the start.

  The land goes on to a ring of mountains, with a saddle 40° east of north. Look at it and at its
  reflection from `stillpine.place({ x: 75, z: 850, yaw: -0.7, pitch: 0 })` on the shore and from
  `{ x: -293, z: 1448, yaw: -0.7, pitch: 0 }` on the crest. A high
  massif of seed 1 stands west of there, at `yaw: -4.4`; `&fov=30` brings its rock closer.
  `stillpine.vista()` counts the steps
  the coarse land took with the eye and the jumps that were sampled on the page. `?off=vista`
  leaves the far landscape out, with the same number of detailed tiles.

  Heather, amber grass and granite cover the ground by default. `?fx=plants:001` leaves only the
  short grass, `?off=plants` turns the planting off for good and `?off=boulders` removes the rocks
  with their collisions. On seed 1 look at a grassy hollow from
  `{ x: -1000, z: -764, yaw: -2, pitch: -0.12 }`, at bare granite from
  `{ x: 1603, z: -1289, yaw: -2.5, pitch: -0.1 }` and at the scoured ridge by the lake from
  `{ x: -8, z: 801, yaw: -0.4, pitch: -0.12 }`, each once `stillpine.plants().waiting` is 0.
- **Lakes.** `stillpine.lake()` names the loaded lake and says how far off its
  bank is, whether it is `ready` and `visible`, and what loading it cost: the
  worker's `buildMs`, then `attachMs` over `attachFrames` with the worst step.
  `stillpine.memory()` counts three.js's geometries, textures and programs and
  their bytes. Move with `stillpine.place({ x, z, yaw, pitch })`: small steps
  load in the background, a jump builds the lake at once. To test one that
  doesn't ship, add it to `furtherLakes` in `src/lakes.ts` locally. Compare
  frame times with the same path without it, and the memory at one far place
  before and after ten visits, once `stillpine.stream().waiting` is 0.
- **Physics.** `stillpine.physics` reports Jolt's `loadMs`, the `waitMs` the
  page spent waiting for it, the world's `buildMs`, and `stepTime()` (CPU time
  per 60 Hz step over the last 600 steps). `physics.drop(x, z)` drops a 20 cm
  box and `physics.probe(i)` reports where it came to rest against the
  sampler's height.
- **Walker.** `stillpine.walker` says which walker free walking uses:
  `physics` (a Jolt character, the default) or `simple` (`?walker=simple`, or
  when physics failed to start).
- **Gait and head.** `?walk=momentum:off,bob:off,ease:off` switches the gait's
  feel (`bob:0.5` or `?bob=0.5` scales the step bob), and `anchor`, `nod`,
  `roll`, `spring` and `surge` scale the head's motion the same way. The
  scripted walk never bobs, so its frames stay comparable.
- **Camera.** `stillpine.camera()` reports the camera's position and its
  pitch, yaw and roll in radians with the head's motion included, and `fov`
  in vertical degrees. The 4×4 cockpit defaults to 55°, all other views to
  75°. An explicit `?fov=` sets all views (30–90). Override the 4×4 with
  `&cockpitFov=` and `&chaseFov=`. The slider changes the active view and
  keeps each choice in the address. `?eye=` sets walking eye height in
  metres (1–2, default 1.75).
- **Techniques.** `stillpine.fx()` reports the technique switchboard (preset,
  each technique's option, band edges and any WebGL 2 fallback) and
  `stillpine.setFx("trunks:simple")` switches techniques, live where it can
  and by reloading the address otherwise. Time a technique with `gpuTime()`
  before and after `setFx` at a paused view.
- **Quality and puddles.** Settings → Picture chooses `?preset=low` or `medium`;
  High is the default and leaves the parameter out. All levels switch live, as
  does `await stillpine.setQuality("low")`. The old picture goes on until the
  shaders are ready, a few seconds the first time, and then the promise resolves;
  so does that of `setPuddles`. `setFx` switches at once and may hold the page.
  `stillpine.quality()` names the level drawn,
  or nothing when single `?fx=` options make it another picture. Puddles come with
  rain chosen in the menu or by `setPrecipitation`: none at Low, `probe` at
  Medium, `planar` at High. The address then says `puddles=on`, and
  `puddles=off` or `await stillpine.setPuddles(false)` keeps them away. A link with
  rain and no `puddles` has none, and `?fx=puddles:` wins over both until the
  menu changes one of them. A level replaces single options only of the
  techniques the levels decide, so `stretch`, `plants` and the like stay.
- **Lake stones.** Granite by default; `?water=stones:001` has the plain ones. On seed 1 a group
  of large boulders lies before `stillpine.place({ x: 61.2, z: 3.4, yaw: -0.9, pitch: -0.3 })`.
- **Undergrowth.** Settings → Picture has Off (`?fx=undergrowth:off`), Simple
  (`plants:001`) and Full, which leaves both out. The choice holds through scenes
  and levels; Low draws no undergrowth and greys the row out.
- **Road puddles.** Try `?view=bend&pause&fx=puddles:planar` or switch live
  with `stillpine.setFx("puddles:ssr")`. Choices are `off` (default), `probe`
  (sky), `ssr` (visible hits, sky on misses) and `planar` (nearest visible
  pool, sky elsewhere). The near band ends at 12 m and water fades by 30 m.
  WebGL 2 without float targets uses the probe. On seed 1, look down with
  `stillpine.place({ x: 0.22, z: -4.6, yaw: -0.51, pitch: -1.02 })` or across
  from `{ x: -3.3, z: -5.5, yaw: -1.55, pitch: -0.5 }` for reflected trees.
  The high-resolution road uses up to 24 mm of visual relief at dry rut lips.
  Contacts and streamed roads stay unchanged.
- **Changes to the forest.** `stillpine.editTargets(x, z, 5)` lists what can be
  changed within 5 m, with ids. `stillpine.applyEdit({ kind: "cut", target:
  "t2207", height: 0.5, side: 330 })` leaves a stump (height in metres, side in
  degrees) and `{ kind: "clear", target: "f25509" }` removes a plant, twig or
  stone. On a young tree, `{ kind: "break", target: "t3147", side: 80 }` snaps
  the stem and lays it away from that side, and `kind: "bend"` presses it flat.
  `stillpine.edits()` returns the log, its code and where it is kept, or
  why it was `refused`; `stillpine.resetEdits()` empties it. The address follows
  as `?edits=`, and `?fx=edits:off` draws the forest as grown for comparison.
  Wait half a second after a change before comparing pixels, so the shadow maps
  have caught up.
- **4×4 against young trees.** `stillpine.impacts()` counts the stems leaning
  against the 4×4 and those still falling; a break is in the change log at once,
  its resting pose up to ten seconds later. `?fx=impacts:off` makes young trunks
  solid again. `test/impacts.test.mjs` drives slow and fast, square and glancing.
- **Axe.** `stillpine.swing()` swings it once from where you stand (the scene
  must be running) and `stillpine.axe()` says how far it is raised, how many
  swings there were and what the last one met: `notch`, `fell` (the blow that
  brings the tree down), `hinge` (nothing more
  to cut from that side), `wood`, `stone`, `ground`, `body` or `miss`. `stillpine.applyEdit({ kind:
  "notch", target: "t2366", height: 0.8, side: 180 })` is one blow without the
  swing, on the side at that angle; repeat it to deepen the notch.
  `?fx=felling:off` leaves the axe out, and notches stay.
- **Felling.** Repeat that `applyEdit` until it throws, which is as deep as one
  side gets, then repeat it with `side` turned by 180 until it returns
  `kind: "fell"`: the tree goes over its first notch. `stillpine.felling()`
  counts the trees on their way down. Physics must be running; once it is back
  to zero, the resting pose is in the log and the address. An address copied
  mid-fall lays the tree out straight. `test/felling.test.mjs` fells trees on
  the ground, against another tree and onto the 4×4.
- **Windscreen.** `stillpine.glass()` counts the drops on the windscreen, the
  left and the right window and how many of them run, and gives the wipers'
  angle, speed and sweeps. Look from the seat with `?precipitation=rain:1` and
  switch with `?fx=windscreen:off`, `treeline` or `scene`. The drops copy the
  picture in the middle of a frame, and `gpuTime()` then reads too low: time
  batches of `stillpine.draw()` until the GPU has finished instead.
- **Chips.** `stillpine.chips()` counts the wood chips lying and flying in the
  last frame drawn. A blow by `swing()` or `applyEdit` throws them on the scene
  clock, so they hang in the air on a paused page; those of a replayed log lie
  there from the start. `setFx("chips:off")`, `chips:simple` and `chips:full`
  switch live.
- **Placement version.** Ids hold only while a seed grows the same forest. When
  a change moves or renumbers trees, plants or stones, `test/edits.test.mjs`
  fails: raise `placementVersion` in `src/edits.ts` and pin the new hash. Logs
  made before are then refused with a message instead of replayed wrongly.
- **Map.** With the 4×4 in the scene, `stillpine.map()` reports whether the full
  map is open, the base map's `buildMs` in its worker (built once someone comes
  within reach of the 4×4) and the view it last drew. No frames are drawn while the full map is open.
- **HUD.** `stillpine.hud.state()` reports the look, the mode, what each part
  shows, how often it was drawn, and `meanMs`, the mean main-thread time per
  frame since `resetCounts()`, with `p95Ms`, `p99Ms` and `worstMs` over the last
  3600 frames, in the browser's 0.1 ms clock steps. All of them grow with other
  work on the machine, as the whole frame does. To compare looks and modes, open
  `?vehicle=offroad&on=hud&off=telemetry&idle=off` and start the same drive with
  `stillpine.drive()` each time. Named views, the scripted walk and drive and
  `?vehicle=` go without the HUD, and `stillpine.hud` is then missing on such a
  page, unless `?on=hud` is set. `?look=rally` or `hologram` and
  `?hud=minimal` or `off` choose what it draws, `?hudmap=off` hides its map and
  `?hudsize=` (70–120) scales it. A paused page draws it at rest,
  without sweep or sway.
- **Key prompts.** `stillpine.keyPrompts()` reports what shows at the bottom
  centre: `list`, `entry` (the main keys after getting in), `enter` (E beside
  the vehicle) or undefined. Without the HUD only a list asked for with K shows.
- **Menu.** `stillpine.menu()` reports whether it is open, at which entry, and
  whether it has made way for the picture. Its settings (`src/menu-settings.ts`)
  apply live and go back to the address. Nothing steps while it is open, and
  frames are drawn only for 0.3 s after a change, so close it before timing or
  waiting for frames. Named views, scripted runs and `?vehicle=` hide its button
  until the mouse moves.
