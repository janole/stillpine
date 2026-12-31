import { mix, normalWorld, positionWorld, smoothstep, texture, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three/webgpu";

import { createRandom, tiledNoise } from "./noise.ts";

// Coarse granite as a drawn tile: interlocked crystals of feldspar, quartz and mica with their
// relief. Mipmaps settle it at its mean in the distance, where noise in the shader would have to
// fade into blur. It is read from three sides, so it needs no UVs and crosses every face unbroken.

/** Texels along one side of the tile. */
export const graniteSize = 512;
/** Metres the tile covers, which makes a crystal just under a centimetre wide. */
const span = 0.9;
const crystals = 104;

/** The tile's pixels: brightness, the slope along both axes, and broad weathering. */
export function granitePixels(seed: number): Uint8Array
{
    const size = graniteSize;
    const random = createRandom(seed + 947);
    const seeds = Array.from({ length: crystals * crystals }, () =>
    {
        const kind = random();
        // Shares and brightness of black mica, grey quartz and pale feldspar.
        const tone = kind < 0.17 ? 0.08 + 0.12 * random() : kind < 0.5 ? 0.38 + 0.14 * random() : 0.58 + 0.26 * random();
        return { x: random(), y: random(), tone, rise: random() };
    });
    const broad = smoothTile(tiledNoise(seed + 948, 128), 128);
    const pixels = new Uint8ClampedArray(size * size * 4);
    const tones = new Float32Array(size * size);
    const heights = new Float32Array(size * size);
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const [u, v] = [i / size * crystals, j / size * crystals];
            let [first, second] = [9, 9];
            let crystal = seeds[0];
            for (let b = Math.floor(v) - 1; b <= Math.floor(v) + 1; b++)
            {
                for (let a = Math.floor(u) - 1; a <= Math.floor(u) + 1; a++)
                {
                    const other = seeds[(a + crystals) % crystals + (b + crystals) % crystals * crystals];
                    if (!other) {continue;}
                    const distance = (a + other.x - u) ** 2 + (b + other.y - v) ** 2;
                    if (distance < first) {[first, second, crystal] = [distance, first, other];}
                    else if (distance < second) {second = distance;}
                }
            }
            const seam = 1 - Math.min(1, (Math.sqrt(second) - Math.sqrt(first)) / 0.16);
            const k = i + j * size;
            const swell = broad(i / size, j / size);
            pixels[4 * k + 3] = swell;
            tones[k] = (crystal?.tone ?? 0.5) * (1 - 0.22 * seam);
            heights[k] = (crystal?.rise ?? 0) * 0.8 - 0.5 * seam + swell / 255 * 5;
        }
    }
    const mean = tones.reduce((sum, tone) => sum + tone, 0) / tones.length;
    for (let k = 0; k < tones.length; k++)
    {
        const [i, j] = [k % size, Math.floor(k / size)];
        const height = (a: number, b: number) => heights[(a + size) % size + (b + size) % size * size] ?? 0;
        pixels[4 * k] = 127.5 + ((tones[k] ?? mean) - mean) * 255;
        pixels[4 * k + 1] = 127.5 + (height(i + 1, j) - height(i - 1, j)) * 90;
        pixels[4 * k + 2] = 127.5 + (height(i, j + 1) - height(i, j - 1)) * 90;
    }
    return new Uint8Array(pixels.buffer);
}

/** Reads grey RGBA pixels that repeat, between their texels, at a share of the tile. */
function smoothTile(pixels: Uint8Array, size: number): (u: number, v: number) => number
{
    const at = (i: number, j: number) => pixels[4 * (i % size + j % size * size)] ?? 0;
    return (u, v) =>
    {
        const [i, j] = [Math.floor(u * size), Math.floor(v * size)];
        const [a, b] = [u * size - i, v * size - j];
        return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
}

// The shore and the shelf draw their stones from one tile.
const tiles = new Map<number, DataTexture>();

function graniteTile(seed: number): DataTexture
{
    const known = tiles.get(seed);
    if (known) {return known;}
    const tile = new DataTexture(granitePixels(seed), graniteSize, graniteSize);
    tile.wrapS = tile.wrapT = RepeatWrapping;
    tile.magFilter = LinearFilter;
    tile.minFilter = LinearMipmapLinearFilter;
    tile.anisotropy = 4;
    tile.generateMipmaps = true;
    tile.needsUpdate = true;
    tiles.set(seed, tile);
    return tile;
}

/** Granite at the shaded point: its colour relative to a mean of about one, where lichen grows, and the world normal. */
export function graniteSurface(seed: number): { colour: Node<"vec3">; lichen: Node<"float">; normal: Node<"vec3"> }
{
    const tile = graniteTile(seed);
    const share = normalWorld.abs().pow(vec3(4));
    const weights = share.div(share.x.add(share.y).add(share.z)).toVar();
    const read = (metres: number) =>
    {
        const at = positionWorld.div(metres);
        const [x, y, z] = [texture(tile, at.zy).toVar(), texture(tile, at.xz).toVar(), texture(tile, at.xy).toVar()];
        const lean = (map: Node<"vec4">) => map.yz.sub(0.5);
        return {
            tone: x.r.mul(weights.x).add(y.r.mul(weights.y)).add(z.r.mul(weights.z)).sub(0.5),
            broad: x.a.mul(weights.x).add(y.a.mul(weights.y)).add(z.a.mul(weights.z)),
            slope: vec3(0, lean(x).yx).mul(weights.x).add(vec3(lean(y).x, 0, lean(y).y).mul(weights.y)).add(vec3(lean(z), 0).mul(weights.z)),
        };
    };
    const near = read(span);
    // The same tile much larger: weathered hollows and stains that still show across the bay.
    const far = read(span * 5.3);
    const lichen = smoothstep(0.56, 0.7, far.broad.add(near.broad.sub(0.5).mul(0.35))).mul(smoothstep(-0.1, 0.5, normalWorld.y));
    const stain = far.broad.sub(0.5).mul(vec3(1.2, 1.1, 0.95));
    return {
        colour: near.tone.mul(vec3(1.15, 1.08, 1.02)).add(far.tone.mul(0.3)).add(stain).add(vec3(1.05, 1, 0.92)).max(0.12),
        lichen,
        normal: normalWorld.sub(near.slope.mul(0.9)).sub(far.slope.mul(0.65)).normalize(),
    };
}

/** Lays pale crusts of lichen over a rock's colour. */
export function withLichen(rock: Node<"vec3">, lichen: Node<"float">): Node<"vec3">
{
    return mix(rock, vec3(0.3, 0.315, 0.25), lichen.mul(0.65));
}
