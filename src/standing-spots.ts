import { smoothstep } from "./noise.ts";

// The same water as standing-water.ts and wet-ground.ts draw, answered for one point off the GPU, so
// that a tyre throws up the strip it is seen to enter. Keep the numbers in step with those shaders.
// Only the grain of single stones and the pixel's own filtering are left out. The noise is
// MaterialX's 2D gradient noise (https://github.com/AcademySoftwareFoundation/MaterialX,
// Apache-2.0) with Bob Jenkins' final hash, written to agree with three.js's `mx_noise_float`.

/** The road under a point, as the ground's vertex attributes carry it. */
export interface RoadSpot
{
    x: number;
    z: number;
    /** Metres across the road from between the wheel tracks, and along it. */
    lane: number;
    along: number;
    /** Metres beyond the gravel's edge, and from the shoreline. */
    edge: number;
    shore: number;
    /** The share of the rain that the crowns keep off. */
    shelter: number;
    /** How full a hollow of the resident road is, from 0 to 1. */
    hollow: number;
}

const rotate = (value: number, by: number): number => value << by | value >>> 32 - by;

function hash(x: number, y: number): number
{
    const start = 0xdeadbeef + 21 | 0;
    let [a, b, c] = [start + x | 0, start + y | 0, start];
    c = (c ^ b) - rotate(b, 14) | 0;
    a = (a ^ c) - rotate(c, 11) | 0;
    b = (b ^ a) - rotate(a, 25) | 0;
    c = (c ^ b) - rotate(b, 16) | 0;
    a = (a ^ c) - rotate(c, 4) | 0;
    b = (b ^ a) - rotate(a, 14) | 0;
    return (c ^ b) - rotate(b, 24) | 0;
}

function gradient(corner: number, x: number, y: number): number
{
    const [u, v] = (corner & 7) < 4 ? [x, 2 * y] : [y, 2 * x];
    return (corner & 1 ? -u : u) + (corner & 2 ? -v : v);
}

/** The value of `mx_noise_float(vec2(x, y))`. */
export function shaderNoise(x: number, y: number): number
{
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - i, y - j];
    const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
    const [u, v] = [fade(fx), fade(fy)];
    const near = gradient(hash(i, j), fx, fy) * (1 - u) + gradient(hash(i + 1, j), fx - 1, fy) * u;
    const far = gradient(hash(i, j + 1), fx, fy - 1) * (1 - u) + gradient(hash(i + 1, j + 1), fx - 1, fy - 1) * u;
    return 0.6616 * (near * (1 - v) + far * v);
}

/** The share of the open ground's wetness that arrives at a point. */
export function wetnessAt({ x, z, shelter }: Pick<RoadSpot, "x" | "z" | "shelter">, level: number): number
{
    const ragged = shaderNoise(x * 1.3, z * 1.3) * 0.5;
    return level * (1 - 0.62 * smoothstep(0.1, 1, shelter + ragged * shelter));
}

/** How far a point of the road stands under water, from 0 to 1. */
export function standingAt(spot: RoadSpot, level: number): number
{
    const { x, z, lane, along, edge, shore, hollow } = spot;
    const rut = 1 - smoothstep(0, 0.46, Math.abs(Math.abs(lane) - 0.82));
    const swell = shaderNoise(lane * 0.8, along * 0.17);
    const breaks = shaderNoise(lane * 2.1 + 31, along * 0.75);
    const bed = 1.02 - rut * 0.78 - swell * 0.62 - breaks * 0.3 - shaderNoise(x * 5.5, z * 5.5) * 0.12 - hollow * 0.28;
    const depth = wetnessAt(spot, level) * 1.02 - 0.22 - bed;
    return smoothstep(0, 0.07, depth) * (1 - smoothstep(-0.55, -0.15, edge)) * smoothstep(0.3, 1, shore);
}
