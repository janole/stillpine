import type { BufferGeometry } from "three/webgpu";
import { Color } from "three/webgpu";

import type { Random } from "./noise.ts";
import type { NotchedShape, Vertex } from "./notch-shape.ts";
import { mix, vertexGeometry } from "./notch-shape.ts";

// Parts a notched tree into its stump and what falls. Both ends come from the same surface through
// the last wood, so they fit each other: hewn faces where the axe went in, torn fibres between.
// The branches all go with the upper part.

/** One side of the parting: the bark with its texture, and the bare wood, hewn and torn. */
export interface FelledPart
{
    bark: BufferGeometry;
    wood: BufferGeometry;
}

// Torn wood, darker in the depths between the fibres.
const torn = { pale: new Color(0xdcb47c), deep: new Color(0x9c6f42) };
// How far out from the middle the torn face is divided.
const rings = [0.25, 0.5, 0.7, 0.86, 1];

/** Splits at the height `parting` gives for a place, roughened by torn fibres. */
export function felledShape({ bark, cut, limbs }: NotchedShape, radius: number, parting: (x: number, z: number) => number, random: Random): { foot: FelledPart; top: FelledPart; limbs: number }
{
    const long = 0.045 * Math.min(1, radius / 0.15);
    const waves = Array.from({ length: 5 }, (_, i) =>
    {
        const turn = 2 * Math.PI * random();
        const pitch = 34 * 1.55 ** i;
        return { x: Math.cos(turn) * pitch, z: Math.sin(turn) * pitch, from: 2 * Math.PI * random() };
    });
    /** Tufts of long fibres in a rougher ground, from zero to one. */
    const fibre = (x: number, z: number) =>
    {
        const wave = waves.reduce((sum, { x: wx, z: wz, from }) => sum + Math.sin(x * wx + z * wz + from), 0) / waves.length;
        return Math.min(1, Math.max(0, 0.5 + wave)) ** 2;
    };
    const height = (x: number, z: number) => parting(x, z) + long * (fibre(x, z) - 0.35);

    const vertices = read(bark);
    const above = ([x = 0, y = 0, z = 0]: Vertex) => y - height(x, z);
    const heights = vertices.slice(0, limbs).map(above);
    const index = bark.getIndex()?.array ?? [];
    const edge: [Vertex, Vertex][] = [];
    /** Shares a triangle out, noting where the parting crosses it. */
    const split = (corners: readonly Vertex[], over: readonly number[]) =>
    {
        const parts: { foot: Vertex[]; top: Vertex[] } = { foot: [], top: [] };
        const crossing: Vertex[] = [];
        for (const [i, corner] of corners.entries())
        {
            const j = (i + 1) % 3;
            const [from, to] = [over[i] ?? 0, over[j] ?? 0];
            (from > 0 ? parts.top : parts.foot).push(corner);
            if (from > 0 === to > 0) {continue;}
            const between = mix(corner, corners[j] ?? corner, from / (from - to));
            parts.top.push(between);
            parts.foot.push(between);
            crossing.push(between);
        }
        const [a, b] = crossing;
        if (a && b) {edge.push([a, b]);}
        return parts;
    };
    const fan = (polygon: readonly Vertex[]) => polygon.slice(2).flatMap((corner, i) => [polygon[0] ?? corner, polygon[i + 1] ?? corner, corner]);

    const barks: Record<"foot" | "top", { vertices: Vertex[]; indices: number[]; known: Map<number, number> }> = {
        foot: { vertices: [], indices: [], known: new Map() },
        top: { vertices: [], indices: [], known: new Map() },
    };
    const keep = (part: typeof barks.top, i: number) =>
    {
        let at = part.known.get(i);
        if (at === undefined)
        {
            at = part.vertices.push(vertices[i] ?? []) - 1;
            part.known.set(i, at);
        }
        part.indices.push(at);
    };
    let firstLimb: number | undefined;
    for (let i = 0; i < index.length; i += 3)
    {
        const corners = [index[i] ?? 0, index[i + 1] ?? 0, index[i + 2] ?? 0];
        if ((corners[0] ?? 0) >= limbs)
        {
            firstLimb ??= barks.top.vertices.length;
            for (const corner of corners) {keep(barks.top, corner);}
            continue;
        }
        const over = corners.map(corner => heights[corner] ?? 0);
        const whole = over.every(value => value > 0) ? barks.top : over.every(value => value <= 0) ? barks.foot : undefined;
        if (whole)
        {
            for (const corner of corners) {keep(whole, corner);}
            continue;
        }
        const parts = split(corners.map(corner => vertices[corner] ?? []), over);
        for (const side of ["foot", "top"] as const)
        {
            for (const corner of fan(parts[side])) {barks[side].indices.push(barks[side].vertices.push(corner) - 1);}
        }
    }
    const woods: Record<"foot" | "top", Vertex[]> = { foot: [], top: [] };
    const hewn = read(cut);
    for (let i = 0; i < hewn.length; i += 3)
    {
        const corners = hewn.slice(i, i + 3);
        const parts = split(corners, corners.map(above));
        for (const side of ["foot", "top"] as const) {woods[side].push(...fan(parts[side]));}
    }

    // The edge runs round the last wood, so triangles from its middle close it whatever their order.
    const middle = [0, 2].map(axis => edge.reduce((sum, [a]) => sum + (a[axis] ?? 0), 0) / Math.max(1, edge.length)) as [number, number];
    const tone = new Color();
    const point = (corner: Vertex, share: number): Vertex =>
    {
        const [x, z] = [middle[0] + ((corner[0] ?? 0) - middle[0]) * share, middle[1] + ((corner[2] ?? 0) - middle[1]) * share];
        const y = share === 1 ? corner[1] ?? 0 : height(x, z);
        tone.copy(torn.deep).lerp(torn.pale, Math.min(1, 0.25 + 1.2 * fibre(x, z)));
        return [x, y, z, 0, 0, 0, 0, 0, tone.r, tone.g, tone.b];
    };
    const face = (a: Vertex, b: Vertex, c: Vertex) =>
    {
        const [e, f] = [b, c].map(corner => [0, 1, 2].map(axis => (corner[axis] ?? 0) - (a[axis] ?? 0))) as [number[], number[]];
        const [ex = 0, ey = 0, ez = 0] = e;
        const [fx = 0, fy = 0, fz = 0] = f;
        const normal = [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
        const area = Math.hypot(...normal);
        if (area < 1e-10) {return;}
        const rises = (normal[1] ?? 0) > 0;
        const lit = (sign: number) => [a, b, c].map(corner => [...corner.slice(0, 3), ...normal.map(value => sign * value / area), ...corner.slice(6)]);
        // Seen from above on the stump and from below on the trunk.
        const [upward, downward] = [lit(rises ? 1 : -1), lit(rises ? -1 : 1)];
        woods.foot.push(...rises ? upward : upward.reverse());
        woods.top.push(...rises ? downward.reverse() : downward);
    };
    for (const [a, b] of edge)
    {
        let inner: [Vertex, Vertex] | undefined;
        for (const share of rings)
        {
            const outer: [Vertex, Vertex] = [point(a, share), point(b, share)];
            if (inner)
            {
                face(inner[0], outer[0], outer[1]);
                face(inner[0], outer[1], inner[1]);
            }
            else {face(point(a, 0), outer[0], outer[1]);}
            inner = outer;
        }
    }
    const part = (side: "foot" | "top"): FelledPart => ({ bark: vertexGeometry(barks[side].vertices, barks[side].indices), wood: vertexGeometry(woods[side]) });
    return { foot: part("foot"), top: part("top"), limbs: firstLimb ?? barks.top.vertices.length };
}

function read(geometry: BufferGeometry): Vertex[]
{
    const [position, normal, uv, colour] = (["position", "normal", "uv", "color"] as const).map(name => geometry.getAttribute(name).array);
    return Array.from({ length: geometry.getAttribute("position").count }, (_, i) => [
        position?.[3 * i] ?? 0, position?.[3 * i + 1] ?? 0, position?.[3 * i + 2] ?? 0,
        normal?.[3 * i] ?? 0, normal?.[3 * i + 1] ?? 0, normal?.[3 * i + 2] ?? 0,
        uv?.[2 * i] ?? 0, uv?.[2 * i + 1] ?? 0,
        colour?.[3 * i] ?? 0, colour?.[3 * i + 1] ?? 0, colour?.[3 * i + 2] ?? 0,
    ]);
}
