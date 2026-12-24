import { hash, uint, vec2, vec3 } from "three/tsl";
import type { CompressedTexture, Node } from "three/webgpu";

// Where a scan is read for a point of the ground: once when it simply repeats, or from three
// shifted copies on a hex grid, whose blend hides the repetition.

/** Metres a scan covers before it repeats. */
export const scanSpan = 1.8;

/** One place to read a scan at, and its share of the result. */
export interface Tap
{
    uv: Node<"vec2">;
    weight?: Node<"float">;
}

/** The scans under one point of the ground, before the local colours and patches. */
export interface Reading
{
    /** Litter and gravel colour relative to their means. */
    detail: Node<"vec3">;
    /** Occlusion, roughness and height. */
    packed: Node<"vec3">;
    /** How the relief leans the normal, in world space. */
    tilt: Node<"vec3">;
    moss: Node<"vec3">;
    /** How far the soil has depth and shows its own litter instead of the painted needles. */
    bare?: Node<"float">;
}

/** The scans' linear means, which a reading is relative to and distant ground settles at. */
export const means = {
    litter: { colour: [0.48, 0.20, 0.065], packed: [0.785, 0.542, 0.317] },
    gravel: { colour: [0.37, 0.37, 0.37], packed: [0.909, 0.523, 0.616] },
    moss: { colour: [0.257, 0.252, 0.135] },
} as const;

/** The places to read at; without a seed the scan repeats plainly. */
export function scanTaps(uv: Node<"vec2">, seed?: number): Tap[]
{
    return seed === undefined ? [{ uv }] : hexTaps(uv, seed);
}

/** Reads a map at every tap with `sample` and blends the results. */
export function blendTaps(map: CompressedTexture, taps: readonly Tap[], sample: (map: CompressedTexture, uv: Node<"vec2">) => Node<"vec3">): Node<"vec3">
{
    return taps.map(({ uv, weight }) => weight ? sample(map, uv).mul(weight) : sample(map, uv)).reduce((sum, value) => sum.add(value));
}

// An equilateral triangle's corners are the three nearest hex centres. Across an edge
// the third weight vanishes and both triangles use the same two offsets.
function hexTaps(uv: Node<"vec2">, seed: number): Tap[]
{
    const y = uv.y.mul(2 / Math.sqrt(3));
    const grid = vec2(uv.x.sub(y.mul(0.5)), y).mul(1.7);
    const cell = grid.floor();
    const f = grid.fract();
    const diagonal = f.x.add(f.y);
    const upper = diagonal.greaterThan(1);
    const weights = vec3(diagonal.sub(1).abs(), upper.select(f.y.oneMinus(), f.x), upper.select(f.x.oneMinus(), f.y));
    // Sharpen the blend to keep leaf and stone edges distinct.
    const sharp = weights.mul(weights).mul(weights);
    const w = sharp.div(sharp.x.add(sharp.y).add(sharp.z));
    function offset(vertex: Node<"vec2">)
    {
        const key = vertex.x.add(vertex.y.mul(2048)).toInt().toUint().bitXor(uint(seed >>> 0));
        return uv.add(vec2(hash(key), hash(key.add(uint(0x9e3779b9)))));
    }
    return [
        { uv: offset(cell.add(upper.select(1, 0))), weight: w.x },
        { uv: offset(cell.add(vec2(1, 0))), weight: w.y },
        { uv: offset(cell.add(vec2(0, 1))), weight: w.z },
    ];
}
