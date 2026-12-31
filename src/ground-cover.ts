import { attribute, cameraPosition, mix, normalWorld, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three/webgpu";

import type { LayerContext } from "./layer.ts";
import type { Random } from "./noise.ts";
import { createNoise2, createRandom } from "./noise.ts";
import { patchNoise } from "./plant-placement.ts";

// What covers the forest floor: needle litter with moss, lingonberry, heather and bracken in patches.
// Two drawn tiles carry it, so mipmaps settle colour and relief before they could shimmer. One holds
// the noise that places the plants, which makes the ground turn green or brown where they grow and
// keeps it so where they are too far off to be drawn. The other holds cushions and needles, read at
// three sizes: sprigs at one's feet, hummocks among the trunks and swells that show across a lake.

/** Texels along a side of the relief tile. */
export const reliefSize = 512;
/** Texels along a side of the patch tile. */
export const patchSize = 768;
// The seeded noise repeats after this many features, and so does the tile without a seam.
const period = 256;

/** Draws fallen needles into the alpha of RGBA pixels, wrapped at the tile's edges. */
export function drawNeedles(pixels: Uint8Array, size: number, random: Random): void
{
    for (let i = 0; i < 1450; i++)
    {
        const x = random() * size;
        const y = random() * size;
        const angle = random() * Math.PI * 2;
        const length = 7 + random() * 15;
        const tone = 105 + random() * 145;
        for (let j = 0; j < length; j += 0.5)
        {
            const u = Math.floor(x + j * Math.cos(angle) + size) % size;
            const v = Math.floor(y + j * Math.sin(angle) + size) % size;
            pixels[4 * (u + v * size) + 3] = tone;
        }
    }
}

/** Cushions of sprigs crowded together: how high and light they are, the slope along both axes, and needles. All but the needles average one half. */
export function reliefPixels(seed: number): Uint8Array
{
    const size = reliefSize;
    const random = createRandom(seed + 317);
    const stamp = (heights: Float32Array, count: number, least: number, most: number, lift: number) =>
    {
        for (let i = 0; i < count; i++)
        {
            const [x, y] = [random() * size, random() * size];
            const radius = least + (most - least) * random() ** 2;
            const top = lift * radius * (0.6 + 0.8 * random());
            for (let b = Math.ceil(y - radius); b <= y + radius; b++)
            {
                for (let a = Math.ceil(x - radius); a <= x + radius; a++)
                {
                    const d = ((a - x) ** 2 + (b - y) ** 2) / radius ** 2;
                    if (d >= 1) {continue;}
                    const k = (a + size) % size + (b + size) % size * size;
                    heights[k] = Math.max(heights[k] ?? 0, top * (1 - d));
                }
            }
        }
    };
    const heights = new Float32Array(size * size);
    stamp(heights, 1500, 7, 42, 0.52);
    // Sprigs roughen the cushions.
    const sprigs = new Float32Array(size * size);
    stamp(sprigs, 22_000, 1.6, 5, 0.75);
    const tones = heights.map((height, k) => 0.7 * height / 5 + (sprigs[k] ?? 0) + 0.8 * random());
    const mean = tones.reduce((sum, tone) => sum + tone, 0) / tones.length;
    const spread = Math.sqrt(tones.reduce((sum, tone) => sum + (tone - mean) ** 2, 0) / tones.length);
    for (let k = 0; k < heights.length; k++) {heights[k] = (heights[k] ?? 0) + 0.6 * (sprigs[k] ?? 0);}
    const pixels = new Uint8ClampedArray(4 * size * size);
    for (let k = 0; k < heights.length; k++)
    {
        const [i, j] = [k % size, Math.floor(k / size)];
        const height = (a: number, b: number) => heights[(a + size) % size + (b + size) % size * size] ?? 0;
        pixels[4 * k] = 127.5 + ((tones[k] ?? mean) - mean) / spread * 50;
        pixels[4 * k + 1] = 127.5 + (height(i + 1, j) - height(i - 1, j)) * 50;
        pixels[4 * k + 2] = 127.5 + (height(i, j + 1) - height(i, j - 1)) * 50;
    }
    const drawn = new Uint8Array(pixels.buffer);
    drawNeedles(drawn, size, random);
    return drawn;
}

const kinds = ["heather", "lingonberry", "bracken"] as const;

/** The plants' patch noise, one kind a channel, where one half is zero. */
export function patchPixels(seed: number): Uint8Array
{
    const size = patchSize;
    const pixels = new Uint8Array(4 * size * size);
    for (const [channel, salt] of kinds.map(kind => patchNoise[kind].salt).entries())
    {
        const noise = createNoise2(seed + salt);
        for (let k = 0; k < size * size; k++)
        {
            const at = (texel: number) => (texel + 0.5) / size * period;
            pixels[4 * k + channel] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, noise(at(k % size), at(Math.floor(k / size))))));
        }
    }
    return pixels;
}

function tile(pixels: Uint8Array, size: number): DataTexture
{
    const map = new DataTexture(pixels, size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.anisotropy = 4;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

/** The forest floor by its moisture and the spruces' shade: its colour, the world normal, which flattens where `land` ends, the needles, and the light and dark of single sprigs. */
export function forestCover(seed: number, { x: moisture, y: spruce }: Node<"vec2">, land: Node<"float">, { swatch, watch }: LayerContext["palette"]): { colour: Node<"vec3">; normal: Node<"vec3">; needles: Node<"float">; grain: Node<"float"> }
{
    const relief = tile(reliefPixels(seed), reliefSize);
    const noise = tile(patchPixels(seed), patchSize);
    const xz = positionWorld.xz;
    const away = positionWorld.sub(cameraPosition).length();

    // Straight, transposed and turned, so the repeats of the three sizes never line up.
    const [cos, sin] = [Math.cos(0.6), Math.sin(0.6)];
    const fine = texture(relief, xz.mul(0.56));
    const mid = texture(relief, xz.yx.mul(0.093));
    const broad = texture(relief, vec2(xz.x.mul(cos).sub(xz.y.mul(sin)), xz.x.mul(sin).add(xz.y.mul(cos))).mul(0.0149));
    const swell = broad.gb.sub(0.5);
    const swellSlope = vec2(swell.x.mul(cos).add(swell.y.mul(sin)), swell.y.mul(cos).sub(swell.x.mul(sin)));
    const [low, middle, high] = [fine.r.sub(0.5), mid.r.sub(0.5), broad.r.sub(0.5)];
    const ragged = low.mul(0.3).add(middle.mul(0.8)).add(high.mul(0.7));

    const field = (kind: typeof kinds[number]) => texture(noise, xz.div(period * patchNoise[kind].size)).toVec4();
    const heathers = field("heather").r.mul(2).sub(1);
    const berries = field("lingonberry").g.mul(2).sub(1);
    const brackens = field("bracken").b.mul(2).sub(1);
    // Which way a whole slope leans, tens of metres wide.
    const lean = texture(noise, xz.yx.div(period * 38)).r.mul(2).sub(1);
    // Like the plants, the patches keep off the gravel.
    const verge = smoothstep(0.1, 1.5, attribute<"vec4">("surface", "vec4").x);
    const damp = moisture.min(1);
    // One on needle soil, zero on the mossy floor.
    const soil = uniform(0);
    watch(active => { soil.value = active ? 1 : 0; });
    // Near by, the plants themselves bring most of their colour, and needle soil shows between them.
    const grown = mix(mix(0.5, 0.15, soil), mix(0.95, 0.8, soil), smoothstep(5, 30, away)).mul(verge);
    // Needle soil leaves moss the damp hollows, the shore and the spruces' shade. The mossy floor has it nearly everywhere.
    const everywhere = damp.mul(0.62).add(lean.mul(0.45)).add(0.12);
    const pockets = damp.mul(1.35).add(lean.mul(0.15)).add(spruce.mul(0.45)).sub(0.6);
    const mossy = smoothstep(0.44, 0.78, mix(everywhere, pockets, soil).add(ragged));
    const berried = smoothstep(-0.02, 0.2, berries.add(ragged.mul(0.7)).sub(lean.mul(0.35))).mul(smoothstep(1.05, 0.6, damp)).mul(grown);
    const heathery = smoothstep(0.06, 0.28, heathers.add(ragged.mul(0.6)).sub(lean.mul(0.55))).mul(smoothstep(0.9, 0.45, damp)).mul(grown);
    const ferny = smoothstep(0.14, 0.36, brackens.add(ragged.mul(0.6))).mul(grown).mul(0.7);

    const humus = mix(swatch("litter", 0x453526, 0x423326), swatch("litter", 0x665136, 0x7a5d3e), mid.r);
    const needles = fine.a;
    const strewn = mix(humus, swatch("litter", 0xaa7441), needles.mul(mid.r.add(mix(0.35, 0.55, soil))));
    const tuft = low.add(0.5);
    const moss = mix(swatch("moss", 0x33421f, 0x2c3320), swatch("moss", 0x6c7238, 0x4f5534), tuft);
    const berry = mix(swatch("lingonberry", 0x20301d, 0x292c1e), swatch("lingonberry", 0x4c643a, 0x505539), tuft);
    const heather = mix(swatch("heather", 0x332c22, 0x342a26), swatch("heather", 0x705d4f, 0x6e5a4f), tuft);
    // On needle soil last year's fronds lie rusty under the bracken.
    const fern = mix(swatch("bracken", 0x3e4a20, 0x40331f), swatch("bracken", 0x7d8440, 0x7d6841), tuft);
    const plants = mix(mix(mix(mix(strewn, moss, mossy.mul(mix(0.85, 0.72, soil))), fern, ferny), berry, berried), heather, heathery);
    // Hollows between the cushions lie in their own shade, which shows even under a grey sky.
    const hollow = low.mul(1.15).add(middle.mul(1.1)).add(high.mul(1.6)).add(0.98).max(0.3);
    const peat = swatch("litter", 0x33261a).mul(mid.r.add(0.65));
    const colour = mix(plants.mul(hollow), peat, smoothstep(1, 2, moisture));

    // Needles lie flat; what grows stands up.
    const stand = mossy.max(berried).max(heathery).mul(0.5).add(0.5);
    const slope = fine.gb.sub(0.5).mul(0.9).add(mid.bg.sub(0.5).mul(1.1)).mul(stand).add(swellSlope.mul(1.4)).mul(land);
    return { colour, normal: normalWorld.sub(vec3(slope.x, 0, slope.y)).normalize(), needles, grain: fine.r };
}
