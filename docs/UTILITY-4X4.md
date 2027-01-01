# Utility 4×4 reference

Build a four-door forestry wagon with room for tools behind the rear seats.
Use the broad stance and short overhangs of a Humvee, with a continuous
windscreen, one slatted grille, rectangular inset lamps and a folded
steel bumper. Keep what it carries low, plain and useful. Use muted spruce paint, charcoal
rubber and a warm grey cloth cabin. Leave off badges and military fittings.

## What to look for

Photo numbers count from one in **All Photos** on Cars & Bids. Use the
[2000 H1 wagon on gravel](https://carsandbids.com/auctions/9XMXjPdx/2000-hummer-h1-wagon)
for overcast light and the
[1999 H1 wagon](https://carsandbids.com/auctions/3gqBnBXE/1999-hummer-h1-wagon)
for cabin layout. Both have aftermarket parts.

| View | Reference | What should read in the scene |
| --- | --- | --- |
| Head on | 2000, photos 1–2 | The bonnet spans nearly the full track. Keep the wheels out at the corners, show daylight under the bumper and put a small contact shadow at each tyre. |
| Walking alongside | 2000, photos 3 and 10 | A straight roof and shallow window band sit above deep doors. Recess the glass behind thick seals, tint the cargo panes more than the front pair and keep the seat backs visible. Cut the arch returns deep enough to see the liners. |
| Chase | 2000, photos 4–5 | Keep a clear vertical join between two rear doors, a low step and red lenses at the outer edges. Leave the lower tread visible so suspension travel reads against the body. |
| Driver | 1999, photos 102, 120–121 | The seat sits close to the door. Use the oblique view for the broad centre tunnel and the straight view for the rim around the gauges. Keep the pillars upright and the bonnet corners visible over a low dash. |

Use the soft sky reflection across the green body in the first gallery for
the cabin lighting too. The interior photos show the layout from different
angles and exposures. Check the actual sightline in the seated camera.
At arm’s length, break up the reflection with hinge plates, door gaps and
a rolled sill edge. Put pale grit in the tread grooves, behind each arch
and along the lower doors. Leave the swept rubber faces dark. Let a thinner
film settle below the rear windows and around the step.

## Starting dimensions

The [H1 wagon specification sheet, page 2](https://www.motorologist.com/wp-content/uploads/2003-AMG-hummer-H1-brochure.pdf#page=2)
gives a 3.30 m wheelbase, 1.82 m track and 0.41 m clearance rounded to
centimetres. The [AM General M1165A1 sheet, page 2](https://amgeneral.com/wp-content/uploads/2019/12/M1165-Special-Ops-INT.pdf#page=2)
gives the same axle spacing and a higher clearance of 0.46 m.
Use the following original targets for the first physics pass. Heights are
above level gravel at rest.

| Feature | Target in metres |
| --- | --- |
| Body, excluding mirrors | 4.70 long × 2.18 wide × 1.94 high |
| Wheelbase and overhangs | 3.30 between axles, 0.65 ahead and 0.75 behind |
| Wheel centres | 1.82 across, 0.91 either side of centre |
| Tyres | 0.46 rolling radius, 0.32 wide |
| Underbody clearance | 0.40 |
| Seat cushion and eye | 0.90 and 1.60 high, driver 0.65 left of centre |

With the origin midway between the axles, front is −Z. Put the axles at
−1.65 and +1.65 and the bumper ends at −2.30 and +2.40. Each straight tyre
has just 0.02 m inside the body edge. Check the swept corners at full lock
and compression before fixing the arch openings.

## Fitting the shell to the Jolt chassis

Open `?vehicle=offroad&drive&t=8&pause` for the chase view.
Add `&on=outline` for alignment or `&off=model` for just the outline.
Use `&off=model,telemetry` to hide the readout as well. Use **V**
for the seated view. The transform reported by `stillpine.vehicle()` is the
**box centre**, 0.05 m aft of the axle midpoint used above. Attach the
shell and wheel pivots in this frame, with +Y up and −Z forward.

| Part | Body-local coordinates in metres |
| --- | --- |
| Collision box | X ±1.09, Y ±0.77, Z ±2.35 |
| Centre of mass | (0, −0.340, −0.050) |
| Front hubs at rest | (±0.910, −0.707, −1.700) |
| Rear hubs at rest | (±0.910, −0.713, +1.600) |
| Eye | (−0.650, +0.430, −0.250) |

After two seconds on level gravel the box centre sits at 1.170 m, giving
0.400 m belly clearance, a 1.940 m roof and a 1.599 m eye. The 0.46 m
radius tyres are 0.32 m wide. Hub Y ranges from −0.827 at full extension
to −0.500 at full compression. The top of the tyre then reaches Y −0.040.
Use live hub positions and steering angles. The front pair turns through
±0.52 rad (29.8°) at rest. At full lock the outside corner reaches
|X| 1.277 m. Allow 0.487 m fore and aft of the hub through the sweep,
including intermediate angles. Leave the sides of the arches open.

The 3,400 kg wagon splits torque evenly between two limited-slip axles
before slip correction. On seed 1 it stops from 60 km/h in 17.2 m on the
dry straight, averaged over 12 starts because a stop takes about 16.5 or
19 m depending on where the brakes go on. The wet link takes 22.80 m. The
washboard climb from Z −155 to −65 takes 13.70 s with steering corrections. See the Node tests for
the level setup, braking runs, hill, side slope and ford.

With the default shelf lakebed, the production replay reaches 6.56 m/s
at 8 s. At 14 s the box centre is (34.371, −0.842, −50.620) with yaw
−0.8109 rad. Compare at the same seed and lakebed. The Node replay uses
road stones alone and allows 2 cm around its measured endpoint.

## Curved bodywork

The 4×4 has a curved bonnet and curved panels around all four wheels, built in
`src/wagon-body.ts`. Use `&off=bodywork` for the plain boxes. The bonnet and
front wings are cut from one smooth surface, so highlights run across the gaps
between them. The panels over the rear wheels sit between the rear doors and the
tail lamps. The wheel openings
have a flat top and tight corners, and keep clear of the tyres through full lock
and travel. Dark or painted backing closes every joint. The panels add about
9,200 triangles to the body's 16,100, with no extra draw calls. From the seat
they hide at most 0.18° more than the plain body, in a strip less than 1° wide
beside the driver's pillar, and at most 0.02° in every other direction.

`src/wagon-shape.ts` shapes the rest of the shell. The doors bulge a little,
fold at a soft crease and carry a pressed groove near the foot, and meet their
neighbours flush. Every window has rounded corners and a rubber seal. The grille
and lamps sit in openings in the nose, and both bumpers are folded sheet with
swept ends. The flat parts come from `src/pressed-plate.ts`, which cuts rounded
openings and rolls their edges. This adds about 10,400 triangles and no draw
calls, and leaves the car's outer size and the view from the seat as they were.
`&off=shape` goes back to flat doors, square windows and a plain nose.

`src/wagon-fittings.ts` adds the small parts. Headlamps, indicators and rear
lamps are mirrored bowls with a bulb behind glass, coloured by the bowl. Doors
have a grip in a dished frame, a lock and bolted hinges. The mirrors stand on two
thin arms, and the seats are sewn from panels.
Rivets, a fuel cap, flaps, bonnet straps and tow eyes finish the shell, and
`src/tyre-marks.ts` moulds an invented name and ribs into the sidewalls. Together
they add about 25,900 triangles to the car and 3,700 to each wheel, with no draw
calls. Weave, flutes and scratches fade before they get narrower than a pixel.
The car's outer size stays as it was, and from the seat the parts hide next to no
more of the road. `&off=parts` goes back to plain boxes, and so does `&off=shape`.

`src/wagon-trim.ts` bolts black plastic round the wheel openings and along the
foot of the doors. A rounded lip covers the sheet metal's edge and returns into
the arch, short of the tyres through full lock and travel. Towards the bumpers
the trim gets narrower and flatter. It is greyed where it faces the sky, and
takes mud and snow like the rest of the shell. The trim is part of a car's look:
`trim` in `WagonLook` says whether it wears one, and this car does. It stands
about 3 cm further out than the panels around the wheels, in looks only: what the
car collides with stays the same. It is a mesh of its own with the shell's material,
about 14,200 triangles. `&off=trim` leaves it off, and so does `&off=shape`.

## What it carries

`src/wagon-gear.ts` builds a low black roof rack, two recovery boards and a canvas
bag strapped onto it, and a spare wheel on the right rear door. Each is an entry in
`gear` in `WagonLook`, so another car can carry other things; boards and bag need
the rack. The rack starts behind the roof's front edge, out of the driver's view.
The rail stands 12 cm above the roof and the bag 28 cm. The spare clears the
bumper and both lamps and covers the lowest 12 cm of one rear window. Snow and
dust settle on all of it. The spare is one of the car's road wheels in the tail's
dirt, with no soil at its foot. All of this is for the eye: what the car collides
with still ends at its roof and bumper. It adds about 26,200 triangles in five
meshes. `&off=gear` leaves all of it off; `&off=rack`, `boards`, `bag` or `spare`
leaves off one piece, and without the rack what lies on it goes too.

## Paint, rubber, metal and glass

`src/wagon-materials.ts` gives each part of the car its own finish. The spruce
carries a worn clear coat, uneven by a few percent, and is rubbed lighter along
folds and edges. Bumpers and steps are scuffed steel with fine scratches, lamp
surrounds and mirror housings grained plastic. Tyres are grey at the sidewall,
darker in the tread, on satin rims. Panes are clear with a light tint. Mirrors and lamp bowls are silvered. Less sky
reaches the belly and the insides of the arches.

Everything that shines mirrors a procedural country under the current sky: a
treeline in the forest, lower ahead and behind where the road opens it, and
heath, slopes and cloud in open country. It works in the shader, with no
reflection pass and one code path for WebGPU and WebGL 2. Dust dulls and blurs
it. That country is invented, so individual trees beside the car do not appear
in it.

`src/wagon-surroundings.ts` sets the car into its surroundings. The ground throws
light at its sides and belly: warm off gravel in the sun, white off snow, little
among trees or on the side in the car's own shadow. Roof edge, window ledge, door
joints and arches shade what is close to them. Doors, roof and tail are built
flat but take the light as if bowed like pressed sheet, so they run from light to
dark. The paint is deep, mirrors more of the sky and has faded a little in broad
patches. Rain on the whole car makes it darker and glossy until it dries; a puddle
on one side does not. The roof shines most; doors and tail keep a softer sheen. The page's tone curve turns dark grey-green into a near-black teal, so
the car makes up for most of that. `&off=lifelike` leaves all of this out.

`&off=materials` goes back to `src/plain-finish.ts`, where only paint and glass
differ from the rest. `&off=paint` leaves out the clear coat with either.

## Mud and dust

Dirt builds up with driving. Every physics step reads what one of the wheels
throws (`src/wheel-spray.ts`, whether or not the spray is drawn), and
`src/vehicle-dirt.ts` keeps mud, dust and wetness for each wheel and the back,
with a thin film above. Dry gravel leaves dust, most of it at the back. Wet gravel
and puddles leave mud on the side that ran through them. Rain soaks the dirt and
washes it off from the top down, a ford rinses wheels and sills, and a parked car
dries in some minutes. The same drive leaves the same dirt at any frame rate, and
a reset brings back the start: lightly used (`lightlyUsed` in `src/wagon-look.ts`).

`src/wagon-dirt.ts` places it by position on the body: a fan behind each wheel,
the sills, the arch lips and the tail, with fine spatter flung from the tyres, thickest behind them. Puddles and wet ground taken at speed also send round drops down on the bonnet, most at the front edge and over the wheels, and a few on the windscreen. Rain clears the bonnet first, in lanes down its slope. Only dust settles on the roof. Flaps, bumpers and the underside keep little mud: as brown as the road, they left the car hovering over it. The drawn tyres sink 25 mm into gravel and 60 mm into soft soil, which the physics does not know, with soil pushed up around them and a dark crease in the ground that holds in full sun (`contactShade` in `src/running-gear.ts`). Wet mud is dark and shiny, dry mud pale and
dull. Dust on the windows leaves the wiper sweep clear and is only seen from
outside. Snow lies on top. `&off=mud` leaves the plain, even dust instead. In the
console, `stillpine.vehicleDirt.start(1)` shows the car after a day on wet gravel
and `pass(600, 0.5)` lets ten minutes of rain at it.

## Ride

The springs run at 1.35 Hz with a damping ratio of 0.70. A Jolt anti-roll
bar on each axle resists side-to-side sway. In the level gravel tests at
about 46 km/h, the wagon clears a 12 cm bump with all four tyres in contact.
Within 0.4 s of the rear wheels clearing it, the body stays within 5 mm
and 0.1° of its settled height and pitch. Alternating turns still lean the
body about 3°. Run `node --test test/offroad.test.mjs` to repeat these checks.

On gravel the tyres hold less sideways (`sideways` in `src/car.ts`) than they
do braking or climbing. At full grip the cornering force came close to the
wagon's tipping point, so washboard that unloaded the inside wheels could roll
it at 45–60 km/h. Now it slides wide first. Of 138 full steering reversals
between 45 and 62 km/h on the western washboard, 18 tipped before and none do
now. Moss, mud and wet gravel already gave less grip than the limit, so steep
banks still roll the wagon. A softer or firmer damper only moves which speeds
tip, so the ride is unchanged.

## From the seat

Press **V** at the paused eight-second bend. The cockpit uses a 55° vertical
field of view. The road appears larger and less of the door is visible. The
wheel stripe at neutral steering marks straight ahead. The driver sits
0.65 m left of centre, so the middle of the bonnet lies to the right.
At the opening stop the wagon also sits on the verge, parallel
to the road, with the bend ahead to the right.

Speed, gear, revs and the map are on the HUD, as in the chase view
(add `&on=hud` to this link). The two dials behind the wheel dress the
cabin: marks and live needles without figures, revs left and speed right. The steering wheel
follows the interpolated front hub, 150° each way at full lock. A real one turns
further, but would spin at the speed the keys steer.
The closer view crops the lower dials. Set
**Field of view** to 75° in the seat or add `&cockpitFov=75` to see all of
them. Zooming in to 30° frames the
road above the dash. The glass reflects the sky from outside only.

In rain, drops gather on the windscreen and the front side windows. The
wipers start by themselves: now and then in drizzle, steadily in rain, fast in a
downpour. They park when the rain stops, and the rest dries off. Parked, the
drops run down; with speed the air pushes them up and outwards. **R** clears the
glass. Compare with `&precipitation=rain:0.2` and `rain:1`.

The cabin is lit through its windows. When it is built, rays from each part
find how much of the windscreen and the side windows it sees past the seats,
dash and visors, so recesses and the footwell come out dark. The light from each window
wavers a little as the wagon moves, like trees passing.

The eye moves with the seat. The driver takes half of a sudden change
in pitch or roll immediately and follows the rest over time, with at most
2° of correction per axis. Sustained slopes and the direction of travel
remain visible. Use `&off=stabilization` for a rigid view of the same drive.

Use `&off=cockpit` for the basic cabin with the same eye and exterior.
Use `&off=telemetry` to check the instruments alone. Compare two seconds
at the crest with the stop at twelve seconds.

## Asset choice

Generate the shell, wheels and trim locally from original geometry and
seeded materials. No suitable vehicle mesh turned up in the local asset
inventory. An imported mesh would need verified source and texture rights,
separate wheel pivots and a cabin that fits the tuned eye point.

The linked photos and sheets are for observation only. No redistribution
rights are assumed. Keep images, meshes, textures and recordings from
third parties out of the source tree and build. Use the [project licence](../LICENSE)
for original work and synthesise future driving sounds locally. No new
third-party credits are needed for this choice. If that changes, check source
and build redistribution separately and record credits in the consuming
module and the page notices.

The 4×4 builds its body and wheels from a JavaScript chunk requested only
for that model. A failed import leaves the outline and physics available.
Compare `stillpine.drawCalls()` at the same paused time for the total calls
in the last frame, including shadow passes and any lake reflection.
