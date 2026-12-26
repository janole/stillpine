import type { Terrain } from "./terrain.ts";

// Only the road corridor needs decimetre spacing. Coarse cells touching it fan out to the same
// edge vertices, keeping the surface watertight and the normals shared across the transition.
const divisions = 10;

/** A point on a drawn triangle: its corners' vertex indices and their shares. */
export interface GroundPoint
{
    corners: [number, number, number];
    weights: [number, number, number];
}

/** Indexed terrain with packed road attributes, in world metres. */
export function groundGrid(terrain: Terrain)
{
    const bounds = terrain.core;
    const size = bounds.radius * 2;
    const stride = size * divisions + 1;
    const positions: number[] = [];
    const surface: number[] = [];
    const lanes: number[] = [];
    const indices: number[] = [];
    const vertices = new Map<number, number>();
    const vertex = (i: number, j: number): number =>
    {
        const key = i + j * stride;
        const existing = vertices.get(key);
        if (existing !== undefined) {return existing;}
        const x = bounds.x - bounds.radius + i / divisions;
        const z = bounds.z - bounds.radius + j / divisions;
        const { height, road, shore } = terrain.surface(x, z);
        const index = positions.length / 3;
        positions.push(x, height, z);
        surface.push(road.edge, road.track, road.damp, shore);
        lanes.push(road.lane, road.along);
        vertices.set(key, index);
        return index;
    };

    const fine = new Set<number>();
    const starts = new Uint32Array(size * size + 1);
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const corner = vertex(i * divisions, j * divisions);
            if (Math.min(i, j, size - 1 - i, size - 1 - j) > 0 && (surface[corner * 4] ?? Infinity) < 3) {fine.add(j * size + i);}
        }
    }

    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const x = i * divisions;
            const z = j * divisions;
            const key = j * size + i;
            starts[key] = indices.length;
            const step = fine.has(key) ? 1 : divisions;
            const neighbours = [key - 1, key + size, key + 1, key - size];
            // Match the half-metre perimeter of the adjoining streamed grids.
            const boundary = [i === 0, j === size - 1, i === size - 1, j === 0];
            if (step === divisions && (boundary.includes(true) || neighbours.some(k => fine.has(k))))
            {
                const mid = vertex(x + divisions / 2, z + divisions / 2);
                const corners = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]] as const;
                neighbours.forEach((k, edge) =>
                {
                    const [u, v] = corners[edge] ?? corners[0];
                    const [endU, endV] = corners[edge + 1] ?? corners[0];
                    const delta = boundary[edge] ? divisions / 2 : fine.has(k) ? 1 : divisions;
                    const at = (t: number): number => vertex(x + u * divisions + (endU - u) * t, z + v * divisions + (endV - v) * t);
                    for (let t = 0; t < divisions; t += delta) {indices.push(mid, at(t), at(t + delta));}
                });
                continue;
            }

            for (let row = z; row < z + divisions; row += step)
            {
                for (let col = x; col < x + divisions; col += step)
                {
                    const a = vertex(col, row);
                    const b = vertex(col + step, row);
                    const c = vertex(col, row + step);
                    const d = vertex(col + step, row + step);
                    indices.push(a, c, b, b, c, d);
                }
            }
        }
    }
    starts[size * size] = indices.length;

    const coordinate = (index: number) => positions[index] ?? 0;

    // Find the actual triangle, including the fans between the two grid resolutions.
    const locate = (x: number, z: number): GroundPoint | undefined =>
    {
        const col = x - bounds.x + bounds.radius;
        const row = z - bounds.z + bounds.radius;
        const key = Math.floor(col) + Math.floor(row) * size;
        let start = starts[key] ?? 0;
        const end = starts[key + 1] ?? 0;
        if (fine.has(key))
        {
            const i = Math.floor((col % 1) * divisions);
            const j = Math.floor((row % 1) * divisions);
            start += 6 * (j * divisions + i);
        }
        for (let k = start; k < end; k += 3)
        {
            const a = 3 * (indices[k] ?? 0);
            const b = 3 * (indices[k + 1] ?? 0);
            const c = 3 * (indices[k + 2] ?? 0);
            const ax = coordinate(a);
            const az = coordinate(a + 2);
            const bx = coordinate(b) - ax;
            const bz = coordinate(b + 2) - az;
            const cx = coordinate(c) - ax;
            const cz = coordinate(c + 2) - az;
            const det = bx * cz - bz * cx;
            const u = ((x - ax) * cz - (z - az) * cx) / det;
            const v = ((z - az) * bx - (x - ax) * bz) / det;
            if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8)
            {
                return { corners: [a / 3, b / 3, c / 3], weights: [1 - u - v, u, v] };
            }
        }
        return undefined;
    };
    const meshHeight = (x: number, z: number): number =>
    {
        const point = locate(x, z);
        if (!point) {throw new Error("Outside the ground mesh.");}
        const { corners: [a, b, c], weights: [u, v, w] } = point;
        return coordinate(a * 3 + 1) * u + coordinate(b * 3 + 1) * v + coordinate(c * 3 + 1) * w;
    };
    return { positions, surface, lanes, indices, locate, meshHeight };
}
