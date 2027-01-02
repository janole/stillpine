# Stillpine

<p align="center">
  <a href="https://github.com/janole/stillpine/actions/workflows/pages.yml"><img src="https://github.com/janole/stillpine/actions/workflows/pages.yml/badge.svg" alt="Pages"></a>
  <a href="https://github.com/janole/stillpine/actions/workflows/ci.yml"><img src="https://github.com/janole/stillpine/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

A first-person walk through a Finnish pine forest in a desktop browser.

<h3 align="center"><a href="https://janole.github.io/stillpine/">▶ Walk it in your browser</a></h3>

<p align="center">A desktop browser with WebGPU, or WebGL 2 with <code>?renderer=webgl</code>; a keyboard and mouse.</p>

The first 50 metres of gravel road bend towards a lake. Keep walking into
a two-kilometre square of forest, clear-cuts and bogs. Turn around at the
start for the long straight and take the first left to the shallow ford.
On foot you stop at the waterline.

It is drawn with Three.js on WebGPU, falling back to WebGL 2. For now the
scene is a blockout in simple shapes: the road, the bank, a clearing, stand-in
trees and a flat lake, all in metres, under a bright overcast sky with a soft
break in the cloud.

## Scenes

The plain address opens with five scenes to choose from: a drive in rain and sun,
a drive in the mountains and three walks. Pick one with the mouse, or with the arrow keys and **Enter**. **Settings**
in the corner is the menu's own, so a slower machine can lower the quality before
anything is drawn. The next visit starts on the scene you played last.

A scene brings its place, light and rain; everything else stays as you set
it. The menu's **Scenes** changes to another one. Each has a short address:
`?scene=rain-and-sun`, `mountains`, `forest`, `misty-morning` or `summer-lake`. Anything else in
the address wins over the scene, so `?scene=summer-lake&light=morning` is the lake in the mist.
Every other link, such as `?view=bend` or `?seed=2`, opens directly without the cards.

## Drive

The utility 4×4 is parked at the roadside a few steps ahead. Walk up to it and
press **E** to enter or exit. The main keys show for a few seconds as you get in.
**W** accelerates, **S** brakes, **A/D** steer (or use the arrows).
**Space** applies the handbrake and **V** switches chase and cockpit views.
Both views show revs, speed and gear at the lower right and a map that turns
with you at the lower left. The chase view adds the road ahead at the top with its next bend,
numbered from 1 (tight) to 6 (nearly straight). Point the 4×4 at a side road and
it follows that one. **H** cycles the full HUD, a minimal one and none
(`?hud=minimal`, `?hud=off`). The menu's **Settings → HUD** switches between the
looks Blend, Rally sign and Hologram (`?look=rally`, `?look=hologram`), hides the
map (`?hudmap=off`) and scales it all (`?hudsize=80`, 70 to 120 percent).
`?off=hud` leaves the HUD out, as do named views, the scripted walk and `?vehicle=`, where `&on=hud` adds it.
Press **N**, or **Zoom and pan** on the menu's map, to open a map of the whole world, drag and scroll to look around and press
**N** or **Escape** to drive on. The drive waits meanwhile. Add `&off=map` to
leave the maps out, the small one too.
`?off=vehicle` leaves the 4×4 out, as do the named views and the scripted walk.
`?vehicle=car` swaps it for the estate. `?vehicle=offroad` parks the same 4×4
with a telemetry readout, which `&off=telemetry` hides and `?on=telemetry` adds
to the plain page. `?vehicle=quad` parks a light quad bike there instead: its rear wheels
share one axle, a fast turn lifts the inside wheels while the rider leans against it, and a
steep side slope tips it over. `&on=outline` shows the chassis through the 4×4 and
`&off=model` draws lines alone. The estate, `quad`, `buggy` and `tracked` use
outlines.
Click to hear the 4×4 and press **M** to mute. Add `&off=vehicle-audio` to
keep only the walking and forest sounds.

In the 4×4 and on the quad, hold **S** or **↓** for 0.6 seconds at rest to reverse.
**W** or **↑** brakes before pulling forward. Tap **R** to recover at the last
clear spot or hold it for 0.75 seconds to return to the road. Press the pedals
again to move. In other vehicles **R** rights the vehicle in place. Try `?vehicle=car&drive` for a
14-second run around the bend. Driving input takes over.

## Menu

**Escape**, or **Menu** at the top left, pauses the walk or the drive with its
sound and opens the menu: the scenes, the map, the settings, the controls and the credits.
Arrow keys, Enter and Tab reach everything in it, and **Escape** or **Continue**
goes back to where you were. It wears the HUD's look. While you change something
you can see, the menu makes way for the picture.

**Settings** has five tabs. **Picture** has the quality (Low, Medium or High), the undergrowth
(Off, Simple or Full with ferns, heather and berries; Low draws none), the forest
floor (Needles or Mossy), the light,
rain or snow, the rain's puddles, which Low leaves out, the lake's wind and clarity,
the forest's colour, the resolution, which goes down by itself when frames are
slow (Auto) or stays fixed, and ways to draw less (60 fps, 30 fps standing still). **Walking** has the field of view, eye height, each part of the
head's motion and the feel switches. **Driving** has the fields of view in the
4×4, **Sound** the mute, footsteps and forest, and **HUD** its look, amount, map
and size. The address keeps in step, so a copied link opens the same view
(`?fov=50&eye=1.7&bob=0.5&walk=momentum:off,roll:off,spring:0.5`), and
**Defaults** puts everything back. On pages with a fixed view the **Menu** button
stays away until the mouse moves.

## Walk

The keys show for a few seconds at the start. Press **K** to list them again and
to put them away, on foot or at the wheel. The menu lists them all under **Controls**.
Named views, scripted runs, `?vehicle=` and `?hud=off` show them only then.

Click the view to look around with the mouse. Escape releases it and opens the
menu. The first
click starts sound. Press **M** to mute or unmute. Switch footsteps and forest
ambience independently under **Settings → Sound** or with `?walk=footsteps:off,ambience:off`.

While the mouse looks around, click to swing an axe, or hold the button to keep
chopping. Each blow deepens a notch in the trunk in front of you and throws
chips that pile up at its foot. Cut one side deep, then the opposite side: the
tree falls over the first notch and stays where it lands, with its stump.
`?fx=felling:off` leaves the axe at home.

W and S or
the up and down arrows walk, A and D step sideways, the left and right arrows
turn, Shift runs, R returns to the start. A body
takes a moment to get going, stop and turn, and the head moves like a walker's:
it rises and falls on a spring with each step, holds its gaze on a point ahead,
nods, rolls, leans into turns and surges a little within each stride.
The lake starts with every water technique on except foam: seeded wind waves on a moving
mesh, drifting gusts, shelter and shoaling, a mirror of the scene, see-through brown water that
bends the bed, a shelf of sand, granite stones and logs, reeds, underwater plants and fish. The
**Lake** group behind Tab switches each one and reloads the page; the address writes only what differs, so
`?view=shore&water=reflection:sky,reeds:off` compares the sky reflection without reeds, and
`?water=wind:0.6,clarity:1.2` sets lighter wind and stronger light absorption.
`?water=water:001` starts from the original overcast lake instead, and pairs after it switch
single techniques back on (`?water=water:001,waves:spectrum`). `disturbances:rings` and `wakes` add
scripted test drops in the shore view; foam (`foam:local` or `history`) is still under review.
Inspect the sand, stones and logs with `?view=shore&off=lake`.
**Settings → Picture → Light** changes between the overcast, a sunny day with
white summer clouds in a blue sky, a misty morning and a dark, rainy sky where you stand, on
foot or at the wheel; `?light=sunny`, `?light=morning` and `?light=rainy` open in them.
**Changing** (`?light=changing`) lets it vary from place to place: with rain chosen, the north
road leads out of a dark downpour into low sun on wet gravel and back into the grey, and both
roads from the junction beyond lead on under a blue sky. **Precipitation** below it lets it rain in any light, from
a sparse drizzle to a downpour (`?precipitation=rain`, or `rain:0.2` for less), or snow, from a few
flakes to a thick fall (`?precipitation=snow`). Snow whitens the road, forest floor, stones and boughs within a few
minutes, later under the crowns, on slopes and in a sparse fall. It stays when the snowfall stops, and
rain melts it. It lies on the 4×4 too, until you drive fast enough. `?snowcover=1` opens in settled snow under a still sky, and lower levels in patches.
The rain soaks the road, forest floor and bark within a minute, less so under the crowns, and
they dry over about five once it stops. With **Road puddles** on (`?fx=puddles:planar`),
water also stands in the wheel tracks and mirrors the trees.
Leave the road wherever
you like: you walk as a body over the ground, step onto stones, slide around
tree trunks and back down slopes too steep to climb, and the lake's edge stops
you. `?walker=simple` glides over the ground instead.

The address reproduces a frame: `?view=bend` (or `verge`, `grove`, `lake`, `shore`, `spruces`)
stands at a named view, `?route` plays the scripted walk down the road and back
(`?route=back` walks it from the lake to the start),
`?t=12` sets the scene time in seconds, `?pause` freezes it, `?seed=2` builds
another forest, `?world=highland` opens the drive through the mountains at the start of its road (see
[docs/CHECKS.md](docs/CHECKS.md)), `?off=trees,lake` leaves layers out and `?on=probes` adds a
stone, bark and soil calibration set in sun and shade ahead of the bend.
`?shadowmap=1024` changes the sun's shadow maps.

Tab opens the technique switchboard, also while the mouse looks around. It lists
each technique that can be drawn more than one way, with its distance band and
the GPU time per frame (WebGPU only). `[` and `]` pick a technique, and holding C
draws it the cheaper way for as long as the key is held. The address keeps up:
`?preset=low` (or `medium`, `high`, `ultra`) sets many at once,
`?fx=shadows:single,undergrowth:off` overrides single ones, and
`?band=trunks:near30` moves a band's edge in metres. `?shadows=single` still works.
`?fx=palette:001` is the mossy, greener forest, which **Settings → Picture → Forest
floor** also offers. Pick Forest palette and hold C to compare it with the default
needle soil at the same pose.
Under **Settings → Picture → Forest colour**, keep **Current** or pick spring, summer,
autumn or winter. Adjust warmth and green intensity on top of any season
(`?season=autumn&warmth=60&greens=65`). **Compare** shows the unchanged palette,
**Restore** brings back your edits and **Reset** clears the season and both sliders.
Changes to the forest, such as a felled tree, travel in the address as `?edits=`;
a long list stays in the browser instead. The panel behind Tab counts them, hides
them for comparison and has **Reset the forest**. So far the 4×4 makes them: it presses
brush flat and snaps young trees when it hits them hard enough, while grown trees stop it.
`?fx=impacts:off` makes the young ones solid too. See [docs/CHECKS.md](docs/CHECKS.md)
for making other changes from the console.
`?dpr=1.5` fixes the drawing buffer's pixels per CSS pixel, for timing at one
resolution.

## Run it

Needs Node 22.18 or newer and pnpm 10 (`corepack enable` picks the pinned
version).

```bash
pnpm install --frozen-lockfile
pnpm run dev                          # live-reloading dev server
pnpm run build && pnpm run preview    # the production build in dist/
```

Open the printed address in a desktop browser with WebGPU (current Chrome or
Edge, Safari 26). Add `?renderer=webgl` to force the WebGL 2 fallback. The
backend in use shows in the top right corner and in the console.

`dist/` is a static site with relative paths; it can be served from any folder.

[`pages.yml`](.github/workflows/pages.yml) builds and publishes every push to
`main` to [janole.github.io/stillpine](https://janole.github.io/stillpine/).

## Checks

`pnpm run ok` builds, type-checks, lints and runs the Node tests.
`pnpm run smoke:check` opens the built site in headless Chromium, which draws
the forest on the CPU. It runs only on GitHub, when the CI workflow is started
by hand, and refuses to start on your own machine. There the built page runs the same
check itself, on the real GPU: `pnpm run preview:check`, then
`stillpine.check.start()` in the console. See
[docs/CHECKS.md](docs/CHECKS.md) for what each check covers and how to repeat them.

To see how fast it runs on a phone or any other device, open
[`?benchmark`](https://janole.github.io/stillpine/?benchmark) there, press **Quick** and
copy the results.

## License

Stillpine is licensed under the [Functional Source License, Version 1.1, ALv2
Future License](LICENSE) (FSL-1.1-ALv2). Each release becomes available under
Apache 2.0 two years after it is published.

Third-party software: [three.js](https://github.com/mrdoob/three.js)
([MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE)) and
[JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) /
[Jolt Physics](https://github.com/jrouwe/JoltPhysics)
([MIT](https://github.com/jrouwe/JoltPhysics.js/blob/main/LICENSE)) are bundled
into the built page; their copyright and licence notices ship at the top of
`dist/index.html`. The HUD's typefaces, Barlow Semi Condensed, Overpass and
Saira, ship as subsets under the
[SIL Open Font License 1.1](public/barlow-license.txt).
