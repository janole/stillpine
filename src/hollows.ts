// Follow the actual triangle edges, including each cell's diagonal. A hollow can only fill
// to the lowest saddle on any path out to the dry edges of the wheel track.

interface Vertex
{
    height: number;
    lip: number;
    level: number;
    neighbours: Set<Vertex>;
    faces: number[];
}

function tracks(positions: ArrayLike<number>, surface: ArrayLike<number>)
{
    const vertices = new Map<number, Vertex>();
    for (let i = 0; i < positions.length / 3; i++)
    {
        const track = surface[4 * i + 1] ?? 0;
        if (track <= 0.01 || (surface[4 * i + 3] ?? 0) < 2) {continue;}
        // Accentuate the dry lips between softer pockets. Even on a grade these can dam a rut.
        const lip = 0.024 * Math.max(0, track - (surface[4 * i + 2] ?? 0));
        vertices.set(i, {
            height: (positions[3 * i + 1] ?? 0) + lip, lip, level: Infinity, neighbours: new Set(), faces: [],
        });
    }
    return vertices;
}

function drain(vertices: Map<number, Vertex>, positions: ArrayLike<number>, indices: ArrayLike<number>)
{
    const corner = (face: number, k: number) => indices[face + k % 3] ?? 0;
    for (let face = 0; face < indices.length; face += 3)
    {
        for (let k = 0; k < 3; k++)
        {
            const v = vertices.get(corner(face, k));
            if (!v) {continue;}
            v.faces.push(face);
            for (const step of [1, 2])
            {
                const index = corner(face, k + step);
                const next = vertices.get(index);
                if (next) {v.neighbours.add(next);}
                else {v.level = Math.min(v.level, Math.max(v.height, positions[index * 3 + 1] ?? 0));}
            }
        }
    }

    // Propagate lower escape routes inward from both sides of the narrow tracks.
    const queue = [...vertices.values()].filter(v => Number.isFinite(v.level));
    for (const v of queue)
    {
        for (const next of v.neighbours)
        {
            const level = Math.max(v.level, next.height);
            if (level >= next.level) {continue;}
            next.level = level;
            queue.push(next);
        }
    }
    return corner;
}

function* hollows(vertices: Map<number, Vertex>)
{
    const wet = new Set([...vertices.values()].filter(v => Number.isFinite(v.level) && v.level > v.height));
    for (const first of wet)
    {
        const { level } = first;
        const pool = [first];
        wet.delete(first);
        for (const v of pool)
        {
            for (const next of v.neighbours)
            {
                if (wet.delete(next)) {pool.push(next);}
            }
        }
        // Leave millimetre films and isolated dimples to the road's own damp shading.
        if (pool.length < 3 || !pool.some(v => level - v.height > 0.004)) {continue;}
        yield { level, faces: new Set(pool.flatMap(v => v.faces)) };
    }
}

/** Horizontal triangles with signed depth at each corner and matching ground rise and mud coverage. */
export function fillHollows(positions: ArrayLike<number>, surface: ArrayLike<number>, indices: ArrayLike<number>)
{
    const vertices = tracks(positions, surface);
    const corner = drain(vertices, positions, indices);
    const bed = new Float32Array(positions.length / 3 * 2);
    const water: number[] = [];
    const depths: number[] = [];
    const pools: { start: number; end: number; level: number }[] = [];
    for (const { level, faces } of hollows(vertices))
    {
        const start = depths.length;
        for (const face of faces)
        {
            for (let k = 0; k < 3; k++)
            {
                const index = corner(face, k);
                const v = vertices.get(index);
                const depth = level - (v?.height ?? positions[3 * index + 1] ?? 0);
                bed[2 * index] = v?.lip ?? 0;
                bed[2 * index + 1] = Math.max(bed[2 * index + 1] ?? 0, depth > 0 ? 1 : 0.35);
                water.push(positions[3 * index] ?? 0, level, positions[3 * index + 2] ?? 0);
                depths.push(depth);
            }
        }
        pools.push({ start, end: depths.length, level });
    }
    return { bed, water, depths, pools };
}
