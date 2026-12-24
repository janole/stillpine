import { BufferGeometry, Color, Float32BufferAttribute } from "three/webgpu";

import type { Random } from "./noise.ts";
import type { Mark } from "./notch.ts";
import { notchDepth } from "./notch.ts";
import { stemGrid } from "./tree-shape.ts";

// A tree of its own size with notches in its stem. The stem's surface is divided finely around the
// notches without moving it, so nothing shifts when a tree leaves the shared mesh. What lies in
// front of a notch's hewn faces is cut out of the bark along their edge and pushed in onto them.

/** A notch in the tree's own frame: the angle it was struck from, in radians. */
export type LocalMark = Pick<Mark, "height" | "hits"> & { angle: number };

/** One vertex: position, normal, texture coordinates and colour. */
export type Vertex = number[];

const columns = 5;
const rowHeight = 0.011;
// The upper face slopes more steeply than the lower one, in metres of height per metre of depth.
const slope = { up: 0.95, down: 0.55 };
// Bare wood from the heart to the bark, as shares of the radius.
const tones = [[0, 0xa87343], [0.35, 0xc08c57], [0.5, 0xd8b27b], [0.955, 0xe8cd9e], [0.97, 0x9c6a44], [1, 0x6d4830]].map(([share = 0, tone = 0]) => ({ share, tone: new Color(tone) }));

/** The vertex a share of the way from one to another. */
export function mix(a: Vertex, b: Vertex, t: number): Vertex
{
    return a.map((value, i) => value + ((b[i] ?? 0) - value) * t);
}

/** The faces of one notch: how far a point stands out in front of them, along the direction it was struck from. */
function faces({ height, angle, hits }: LocalMark, radius: number, stem: readonly Vertex[], random: Random)
{
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const depth = notchDepth(hits, radius);
    // The stem's surface where the axe met it.
    let surface = 0;
    for (const [x = 0, , z = 0] of stem)
    {
        if (Math.abs(x * s - z * c) < 0.3 * radius) {surface = Math.max(surface, x * c + z * s);}
    }
    const tilt = 0.24 * (random() - 0.5);
    const [up, down] = [slope.up * depth, slope.down * depth];
    // Each blow leaves a shallow hollow, with ridges between them.
    const hollows = Array.from({ length: 5 + hits }, () => [(2 * random() - 1) * radius, height - down + (up + down) * random()] as const);
    return {
        c,
        s,
        low: height - down - 0.25 * radius,
        high: height + up + 0.25 * radius,
        front: (x: number, y: number, z: number): number =>
        {
            const across = x * s - z * c;
            const above = y - height - tilt * across;
            const rough = Math.min(0.013, 1.7 * Math.min(...hollows.map(([u, v]) => (across - u) ** 2 + (y - v) ** 2)));
            return x * c + z * s - surface + depth * (1 - (above > 0 ? above / up : -above / down)) - rough;
        },
    };
}

/** A notched tree in metres. */
export interface NotchedShape
{
    bark: BufferGeometry;
    /** The wood the notches bare, without an index. */
    cut: BufferGeometry;
    /** The bark's first vertex that belongs to a branch rather than the stem. */
    limbs: number;
}

/** The tree `wood` was grown as, scaled to its place, as what is left of its bark and the wood the notches bare. */
export function notchedShape(wood: BufferGeometry, scale: { width: number; rise: number }, marks: readonly LocalMark[], radius: number, random: Random): NotchedShape
{
    const read = (name: string): ArrayLike<number> => wood.getAttribute(name).array;
    const [position, normal, uv, colour] = [read("position"), read("normal"), read("uv"), read("color")];
    const { width, rise } = scale;
    const vertex = (i: number): Vertex =>
    {
        const [nx, ny, nz] = [(normal[3 * i] ?? 0) / width, (normal[3 * i + 1] ?? 0) / rise, (normal[3 * i + 2] ?? 0) / width];
        const length = Math.hypot(nx, ny, nz) || 1;
        return [(position[3 * i] ?? 0) * width, (position[3 * i + 1] ?? 0) * rise, (position[3 * i + 2] ?? 0) * width, nx / length, ny / length, nz / length,
            uv[2 * i] ?? 0, uv[2 * i + 1] ?? 0, colour[3 * i] ?? 0, colour[3 * i + 1] ?? 0, colour[3 * i + 2] ?? 0];
    };
    const wide = stemGrid.sides + 1;
    const rings = Array.from({ length: stemGrid.rings }, (_, ring) => Array.from({ length: wide }, (_, i) => vertex(ring * wide + i))
        .flatMap((at, i, all) => i ? Array.from({ length: columns }, (_, k) => mix(all[i - 1] ?? at, at, (k + 1) / columns)) : [at]));
    const heightOf = (ring: readonly Vertex[]) => ring[0]?.[1] ?? 0;
    /** The ring at a height between two of the seeded ones. */
    const ringAt = (y: number): Vertex[] =>
    {
        const above = Math.max(1, rings.findIndex(ring => heightOf(ring) >= y));
        const [from = [], to = []] = [rings[above - 1], rings[above]];
        const t = (y - heightOf(from)) / (heightOf(to) - heightOf(from));
        return from.map((at, i) => mix(at, to[i] ?? at, t));
    };
    const notches = marks.map(mark => faces(mark, radius, ringAt(mark.height), random));
    const [low, high] = [Math.min(...notches.map(notch => notch.low)), Math.max(...notches.map(notch => notch.high))];
    const front = ([x = 0, y = 0, z = 0]: Vertex) => y < low || y > high ? -1 : Math.max(...notches.map(notch => notch.front(x, y, z)));

    const rows = rings.flatMap((ring, i) =>
    {
        const next = rings[i + 1];
        if (!next) {return [ring];}
        const [from, to] = [Math.max(low, heightOf(ring)), Math.min(high, heightOf(next))];
        const extra = to > from ? Math.ceil((to - from) / rowHeight) : 0;
        return [ring, ...Array.from({ length: Math.max(0, extra - 1) }, (_, k) => ringAt(from + (to - from) * (k + 1) / extra))];
    });

    const bark: Vertex[] = rows.flat();
    const indices: number[] = [];
    const bared: Vertex[][] = [];
    const fronts = bark.map(front);
    const across = rows[0]?.length ?? 0;
    const cutTriangle = (corners: readonly [number, number, number]) =>
    {
        if (corners.every(i => (fronts[i] ?? 0) <= 0))
        {
            indices.push(...corners);
            return;
        }
        // Split along the notch's edge into what stays and what goes.
        const parts: { stays: Vertex[]; goes: Vertex[] } = { stays: [], goes: [] };
        for (const [k, i] of corners.entries())
        {
            const j = corners[(k + 1) % 3] ?? 0;
            const [a, b] = [bark[i] ?? [], bark[j] ?? []];
            const [fa, fb] = [fronts[i] ?? 0, fronts[j] ?? 0];
            (fa > 0 ? parts.goes : parts.stays).push(a);
            if (fa > 0 !== fb > 0)
            {
                const edge = mix(a, b, fa / (fa - fb));
                parts.stays.push(edge);
                parts.goes.push(edge);
            }
        }
        for (let k = 2; k < parts.stays.length; k++)
        {
            indices.push(bark.length, bark.length + 1, bark.length + 2);
            bark.push(...[0, k - 1, k].map(i => parts.stays[i] ?? []));
        }
        for (let k = 2; k < parts.goes.length; k++) {bared.push([0, k - 1, k].map(i => parts.goes[i] ?? []));}
    };
    for (let row = 1; row < rows.length; row++)
    {
        for (let i = 0; i + 1 < across; i++)
        {
            const k = (row - 1) * across + i;
            const j = k + across;
            cutTriangle([k, j, k + 1]);
            cutTriangle([k + 1, j, j + 1]);
        }
    }

    // The branches as they are.
    const stem = stemGrid.rings * wide;
    const limbs = bark.length - stem;
    for (let i = stem; i < position.length / 3; i++) {bark.push(vertex(i));}
    const index = wood.getIndex()?.array ?? [];
    for (let i = 6 * stemGrid.sides * (stemGrid.rings - 1); i < index.length; i++) {indices.push((index[i] ?? 0) + limbs);}

    const pushed = ([x = 0, y = 0, z = 0]: Vertex): [number, number, number] =>
    {
        // Where two notches meet, stepping back from each in turn ends behind both.
        for (let round = 0; round < 12; round++)
        {
            let most = 1e-5;
            let by: typeof notches[number] | undefined;
            for (const notch of notches)
            {
                const out = notch.front(x, y, z);
                if (out > most) {[most, by] = [out, notch];}
            }
            if (!by) {break;}
            x -= by.c * most;
            z -= by.s * most;
        }
        return [x, y, z];
    };
    const middles = new Map<number, [number, number]>();
    const middle = (y: number): [number, number] =>
    {
        const key = Math.round(y * 50);
        let known = middles.get(key);
        if (!known)
        {
            const ring = ringAt(key / 50);
            known = [ring.reduce((sum, [x = 0]) => sum + x, 0) / ring.length, ring.reduce((sum, [, , z = 0]) => sum + z, 0) / ring.length];
            middles.set(key, known);
        }
        return known;
    };
    const woodTone = new Color();
    const cut: Vertex[] = [];
    for (const triangle of bared)
    {
        const points = triangle.map(corner => pushed(corner));
        const [a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]] = points;
        const [e, f] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as const;
        const facing = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]] as const;
        const area = Math.hypot(...facing);
        // Pushing in may flatten a sliver at the edge to nothing.
        if (area < 1e-9) {continue;}
        for (const [i, [x, y, z]] of points.entries())
        {
            const [mx, mz] = middle(y);
            const [ox = 0, , oz = 0] = triangle[i] ?? [];
            // How near the bark, seen along the way it was pushed.
            const share = Math.min(1, Math.hypot(x - mx, z - mz) / Math.max(0.01, Math.hypot(ox - mx, oz - mz)));
            const above = Math.max(1, tones.findIndex(tone => tone.share >= share));
            const [from, to] = [tones[above - 1], tones[above]];
            if (from && to) {woodTone.copy(from.tone).lerp(to.tone, (share - from.share) / (to.share - from.share));}
            // Long fibres run up the stem, and less light reaches the bottom of the notch.
            const dim = 1 / (1 + 5 * Math.hypot(x - ox, z - oz));
            woodTone.multiplyScalar(dim * (0.9 + 0.1 * Math.sin(170 * x + 9 * y) * Math.sin(190 * z - 7 * y)));
            cut.push([x, y, z, facing[0] / area, facing[1] / area, facing[2] / area, 0, 0, woodTone.r, woodTone.g, woodTone.b]);
        }
    }
    return { bark: vertexGeometry(bark, indices), cut: vertexGeometry(cut), limbs: stem + limbs };
}

/** Packs vertices the way every shape of a tree has them. */
export function vertexGeometry(vertices: readonly Vertex[], indices?: number[]): BufferGeometry
{
    const made = new BufferGeometry();
    for (const [name, from, size] of [["position", 0, 3], ["normal", 3, 3], ["uv", 6, 2], ["color", 8, 3]] as const)
    {
        const array = new Float32Array(size * vertices.length);
        for (const [i, vertex] of vertices.entries()) {for (let k = 0; k < size; k++) {array[size * i + k] = vertex[from + k] ?? 0;}}
        made.setAttribute(name, new Float32BufferAttribute(array, size));
    }
    // Three.js picks the index's size from its largest entry.
    if (indices) {made.setIndex(indices);}
    return made;
}
