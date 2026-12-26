import type { Terrain } from "./terrain.ts";
import type { Ground } from "./walker.ts";

// Where the forest can be walked: its terrain, short of the world's edge and of the water. Pure.

const edgeMargin = 12;
const shoreMargin = 0.3;

/** The terrain as ground for a walker. */
export function walkGround(terrain: Pick<Terrain, "height" | "bounds" | "shore">): Ground
{
    const { bounds } = terrain;
    const limit = bounds.radius - edgeMargin;
    return {
        height: (x, z) => terrain.height(x, z),
        canStand: (x, z) => Math.abs(x - bounds.x) <= limit && Math.abs(z - bounds.z) <= limit && terrain.shore(x, z) >= shoreMargin,
    };
}
