# Architecture

One page, one scene. `main.ts` builds every layer from one seeded terrain and
runs the frame loop; each layer can be left out with `?off=`.

## Start-up

- `src/main.ts` - wires the layers, the camera modes and the check handle.
- `src/renderer.ts` - the WebGPU renderer with WebGL 2 fallback, camera and resize.
- `src/backend.ts` - which backend to ask for and the start failure message.
- `src/settings.ts` - seed, view, route, time and layers from the address.

## World

- `src/noise.ts` - seeded PRNG and 2D gradient noise.
- `src/terrain.ts` - the shared sampler: road centreline, height, normal, road and shore distance.
- `src/ground.ts` - the height-field mesh and its blockout colours.
- `src/tree-placement.ts` - seeded tree footprints, kept off the road, clearing and sightlines.
- `src/trees.ts` - instanced stand-in trunks and crowns.
- `src/lake.ts` - the flat stand-in water surface.
- `src/light.ts` - sky colour, fog, fill and a sun whose shadows follow the walker.

## Walking

- `src/walker.ts` - poses, walking over the terrain and eye height.
- `src/controls.ts` - keyboard, pointer-locked mouse look and reset.
- `src/route.ts` - start pose, named views and the scripted walk.
