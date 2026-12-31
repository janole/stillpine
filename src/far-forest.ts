import { atan, cameraPosition, float, If, mix, mx_noise_float, smoothstep, texture, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RepeatWrapping } from "three/webgpu";

import type { Rgb } from "./daylight.ts";
import { createRandom } from "./noise.ts";

// The forest beyond the last trees that are drawn: four wooded ridges, each paler than the one
// before it. They belong to the sky, so whatever shows or mirrors it has them too, and they stand
// still like its clouds. Only the height of their crowns is kept, for every heading.

/** Headings around the compass, about 40 cm apart on the nearest ridge. */
export const headings = 4096;

/** Distance in metres, the height of the ridge above the sea and how far it rises and falls, and its trees' height and spacing. The forest's own ground lies at about 6 m. */
const ridges = [
    { away: 240, base: 7, swell: 6, waves: [5, 8, 13, 21], tree: 15, spacing: 2.2 },
    { away: 420, base: 18, swell: 11, waves: [3, 7, 11, 17], tree: 16, spacing: 3 },
    { away: 900, base: 48, swell: 20, waves: [2, 5, 8, 13], tree: 16, spacing: 6 },
    { away: 2400, base: 130, swell: 45, waves: [2, 3, 5, 9], tree: 16, spacing: 14 },
] as const;

/** How steeply an eye at height 0 looks up to each ridge's crowns, nearest first, for each heading in turn. */
export function ridgeTops(seed: number): Float32Array
{
    const random = createRandom(seed * 31 + 5);
    const tops = new Float32Array(headings * ridges.length);
    ridges.forEach(({ away, base, swell, waves, tree, spacing }, r) =>
    {
        // Whole waves around the compass, so that it closes without a step.
        const swells = waves.map((count, i) => ({ count, phase: random() * 2 * Math.PI, share: 0.5 / (1 + i * 0.6) }));
        const crowns = new Float32Array(headings);
        const count = Math.round(2 * Math.PI * away / spacing);
        for (let t = 0; t < count; t++)
        {
            const middle = (t + random()) / count * headings;
            const height = tree * (0.5 + 0.5 * random() ** 1.5);
            // Spruces are narrow and pointed, pines and birches round.
            const pointed = random() < 0.6;
            const width = (pointed ? 0.13 : 0.17) * height / (2 * Math.PI * away) * headings;
            for (let i = Math.ceil(middle - width); i <= middle + width; i++)
            {
                const off = Math.abs(i - middle) / width;
                const at = (i + headings) % headings;
                crowns[at] = Math.max(crowns[at] ?? 0, height * (pointed ? 1 - off * 0.8 : 0.6 + 0.3 * Math.sqrt(1 - off * off)));
            }
        }
        for (let i = 0; i < headings; i++)
        {
            const turn = i / headings * 2 * Math.PI;
            const hill = swells.reduce((sum, wave) => sum + wave.share * Math.sin(wave.count * turn + wave.phase), 0);
            const height = base + swell * hill + Math.max(crowns[i] ?? 0, tree * 0.45);
            tops[i * ridges.length + r] = height / away;
        }
    });
    return tops;
}

/** The colour of distant forest with snow on its crowns, whose shaded sides still show. */
export function frosted(colour: Rgb, snow: Node<"float">): Node<"vec3">
{
    return mix(vec3(...colour), vec3(0.4, 0.48, 0.56), snow.mul(0.45));
}

/** Puts the ridges in front of a sky's `light` along a unit direction. `near` and `far` are the colours of the nearest and the farthest, `snow` how much lies on them. */
export function farForest(seed: number, near: Rgb, far: Rgb, snow: Node<"float">): (direction: Node<"vec3">, light: Node<"vec3">) => Node<"vec3">
{
    const map = new DataTexture(Uint16Array.from(ridgeTops(seed), top => DataUtils.toHalfFloat(top)), headings, 1);
    map.type = HalfFloatType;
    map.wrapS = RepeatWrapping;
    map.magFilter = map.minFilter = LinearFilter;
    map.needsUpdate = true;
    const nearest = frosted(near, snow);
    const farthest = frosted(far, snow);
    return (direction, light) =>
    {
        const across = atan(direction.z, direction.x).div(2 * Math.PI).add(0.5).toVar();
        const rise = direction.y.div(direction.xz.length().max(1e-4)).toVar();
        // Seen from higher up the ridges sink, the nearest one most. The lake's mirror looks from below the water.
        const tops = texture(map, vec2(across, 0.5)).level(float(0));
        // A pixel's width of softness. Derivatives are not allowed everywhere the sky is read.
        const above = tops.sub(vec4(...ridges.map(({ away }) => 1 / away) as [number, number, number, number]).mul(cameraPosition.y)).sub(rise);
        const covered = smoothstep(-0.0006, 0.0006, above).toVar();
        const colour = light.toVar();
        If(covered.x.add(covered.y).add(covered.z).add(covered.w).greaterThan(0), () =>
        {
            // Single crowns catch some sun near the top of a stand. Lower down, haze lies over it.
            const crowns = mx_noise_float(vec2(across.mul(1500), rise.mul(130))).add(mx_noise_float(vec2(across.mul(420), rise.mul(60).add(9))));
            const hazy = smoothstep(0.07, 0, rise).mul(0.3).toVar();
            for (const [share, nearness] of [[covered.w, 0], [covered.z, 0.28], [covered.y, 0.6], [covered.x, 1]] as const)
            {
                const stand = mix(farthest, nearest, nearness).mul(crowns.mul(0.16 * nearness).add(1));
                colour.assign(mix(colour, mix(stand, farthest, hazy), share));
            }
        });
        return colour;
    };
}
