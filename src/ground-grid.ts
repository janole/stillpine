import type { Terrain } from "./terrain.ts";

// Only the road corridor needs decimetre spacing. Coarse cells touching it fan out to the same
// edge vertices, keeping the surface watertight and the normals shared across the transition.
const divisions = 10;

/** Indexed terrain with packed road attributes, in world metres. */
export function groundGrid(terrain: Terrain)
{
    const { bounds } = terrain;
    const size = bounds.radius * 2;
    const stride = size * divisions + 1;
    const positions: number[] = [];
    const surface: number[] = [];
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
        vertices.set(key, index);
        return index;
    };

    const fine = new Set<number>();
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const corner = vertex(i * divisions, j * divisions);
            if ((surface[corner * 4] ?? Infinity) < 3) {fine.add(j * size + i);}
        }
    }

    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const x = i * divisions;
            const z = j * divisions;
            const key = j * size + i;
            const step = fine.has(key) ? 1 : divisions;
            const neighbours = [key - 1, key + size, key + 1, key - size];
            if (step === divisions && neighbours.some(k => fine.has(k)))
            {
                const mid = vertex(x + divisions / 2, z + divisions / 2);
                const corners = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]] as const;
                neighbours.forEach((k, edge) =>
                {
                    const [u, v] = corners[edge] ?? corners[0];
                    const [endU, endV] = corners[edge + 1] ?? corners[0];
                    const delta = fine.has(k) ? 1 : divisions;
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
    // Match the triangle diagonal above so even millimetre-high fragments intersect the mesh.
    const roadHeight = (x: number, z: number): number =>
    {
        const col = (x - bounds.x + bounds.radius) * divisions;
        const row = (z - bounds.z + bounds.radius) * divisions;
        const i = Math.floor(col);
        const j = Math.floor(row);
        const u = col - i;
        const v = row - j;
        const height = (a: number, b: number): number =>
        {
            const index = vertices.get(i + a + (j + b) * stride);
            if (index === undefined) {throw new Error("Outside the refined road grid.");}
            return positions[3 * index + 1] ?? 0;
        };
        return u + v < 1
            ? height(0, 0) * (1 - u - v) + height(1, 0) * u + height(0, 1) * v
            : height(1, 1) * (u + v - 1) + height(1, 0) * (1 - v) + height(0, 1) * (1 - u);
    };
    return { positions, surface, indices, roadHeight };
}
