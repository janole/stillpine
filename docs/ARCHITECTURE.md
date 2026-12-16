# Architecture

One page, one scene. `main.ts` builds every layer from one seeded terrain and
runs the frame loop. Each feature is a `Layer` (`src/layer.ts`) listed once in
`main.ts`: replacing a feature means pointing its entry at another module with
the same contract. `?off=` leaves a layer out, `?on=` adds an opt-in one.

## Start-up

- `src/main.ts` - lists the layers, runs the camera modes and the check handle.
- `src/layer.ts` - the layer contract and the `?on=` / `?off=` switches.
- `src/renderer.ts` - the WebGPU renderer with WebGL 2 fallback, camera and resize.
- `src/backend.ts` - which backend to ask for and the start failure message.
- `src/settings.ts` - seed, view, route, time, layers and shadow setup from the address.

## World

- `src/noise.ts` - seeded PRNG and 2D gradient noise.
- `src/terrain.ts` - the shared sampler: road centreline, height, normal, road and shore distance.
- `src/ground.ts` - the height-field mesh and its blockout colours.
- `src/tree-placement.ts` - seeded tree footprints, kept off the road, clearing and sightlines.
- `src/trees.ts` - instanced stand-in trunks and crowns.
- `src/lake.ts` - the flat stand-in water surface.

## Daylight

- `src/daylight.ts` - the lighting condition as numbers, and texel snapping for shadow boxes.
- `src/light.ts` - the light layer: sky, haze, fill, sun, shadows and fixed exposure.
- `src/sky.ts` - the overcast sky colour in any direction and the haze that fades into it.
- `src/shadows.ts` - cascaded, single or no sun shadows, chosen with `?shadows=`.
- `src/probes.ts` - opt-in stone, bark and soil calibration set in sun and shade.

## Walking

- `src/walker.ts` - poses, walking over the terrain and eye height.
- `src/controls.ts` - keyboard, pointer-locked mouse look and reset.
- `src/route.ts` - start pose, named views and the scripted walk.
