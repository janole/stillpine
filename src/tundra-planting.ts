import type { Noise2 } from "./noise.ts";
import { createNoise2, smoothstep } from "./noise.ts";
import type { PlantRule } from "./plant-placement.ts";
import { farReach } from "./plant-placement.ts";
import type { Terrain } from "./terrain.ts";

// The planting of open country, by the cover in tundra.ts, which a site carries as its moisture.
// It is the same beside the road and away from it, only lower and thinner towards the gravel.

/** Heather and berries on the slopes, amber grass in the hollows and next to nothing on the ridges. */
export function tundraPlanting(terrain: Terrain): PlantRule
{
    const noise = (salt: number): Noise2 => createNoise2(terrain.seed + salt);
    const [heathers, berries, birches, tussocks, ragged] = [noise(1811), noise(1823), noise(1831), noise(1847), noise(1861)];
    return (kind, { x, z, road, shore, moisture: cover, trunk }) =>
    {
        if (kind === "fern" || kind === "bracken") {return { density: 0, size: 1 };}
        const edge = ragged(x / 1.7, z / 1.7);
        const verge = smoothstep(0, 0.8, road.edge + 0.4 * edge);
        const clear = verge * smoothstep(0.8, 2.5, shore);
        const low = 0.7 + 0.3 * verge;
        const grass = smoothstep(0.54, 0.8, cover);
        const heath = smoothstep(0.14, 0.42, cover) * (1 - 0.85 * grass);
        // Plants find shelter in the lee of a rock.
        const lee = smoothstep(1.2, 0.2, trunk);
        const patch = (field: Noise2, size: number, from: number) => smoothstep(from, from + 0.36, field(x / size, z / size) + 0.3 * edge);
        const grown = (density: number, size: number) => ({ density: density * clear, size: size * low, reach: farReach });
        switch (kind)
        {
            case "sedge":
            {
                const tuft = patch(tussocks, 3.4, -0.4);
                return grown(4.8 * grass * (0.45 + 0.55 * tuft) + 0.5 * heath * tuft + 0.5 * lee, 0.58 + 0.4 * grass * (0.35 + 0.65 * tuft));
            }
            case "heather":
            {
                const mat = patch(heathers, 5.5, -0.24);
                return grown(4.3 * heath * mat + 0.8 * lee, 0.66 + 0.4 * mat * heath);
            }
            case "lingonberry": return grown((3.2 * heath + 0.5) * patch(berries, 4, -0.05), 0.85);
            case "shrub": return grown(1.5 * smoothstep(0.4, 0.6, cover) * patch(birches, 9, 0.12), 0.5 + 0.25 * grass);
            default: return grown(0.5 * heath + 0.9 * lee, 0.55);
        }
    };
}
