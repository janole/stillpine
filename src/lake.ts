import type { Scene } from "three/webgpu";
import { CircleGeometry, Mesh, MeshBasicNodeMaterial } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { Terrain } from "./terrain.ts";

// A flat stand-in for the lake: one disc at the water level, a pale sky tone, so the bend's
// sightline and the bank that hides it can be judged. The lake layer replaces it with ripples,
// reflection and a far shore.

/** The stand-in lake. */
export const lakeLayer: Layer = {
    name: "lake",
    add: ({ scene, terrain }) =>
    {
        addLake(scene, terrain);
        return undefined;
    },
};

/** Adds the water surface. */
function addLake(scene: Scene, terrain: Terrain): void
{
    const { lake } = terrain;
    const water = new Mesh(new CircleGeometry(lake.radius + 25, 96), new MeshBasicNodeMaterial({ color: 0x9fadb3 }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(lake.x, terrain.waterLevel, lake.z);
    scene.add(water);
}
