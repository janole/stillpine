// Turns a signed distance into triangles: one vertex in every cube of a grid that the surface passes,
// a face across every edge it cuts. A surface that stays inside the grid comes out closed.

/** Signed distance to a surface in metres, negative inside. */
export type Field = (x: number, y: number, z: number) => number;

/** Where the cubes lie: the lowest corner, how many corners along each axis and how far apart. */
export interface Grid
{
    low: readonly [number, number, number];
    count: readonly [number, number, number];
    cell: number;
}

/** Vertices as x, y, z in turn, and three of them for each triangle. */
export interface Surface
{
    positions: number[];
    indices: number[];
}

/** Distances on the grid's corners, worked out in full only near the surface. */
function sample(at: Field, { low, count, cell }: Grid): Float32Array
{
    const [nx, ny, nz] = count;
    const field = new Float32Array(nx * ny * nz);
    const block = 4;
    const place = (i: number, axis: 0 | 1 | 2) => low[axis] + i * cell;
    for (let k = 0; k < nz; k += block)
    {
        for (let j = 0; j < ny; j += block)
        {
            for (let i = 0; i < nx; i += block)
            {
                const middle = at(place(i + 1.5, 0), place(j + 1.5, 1), place(k + 1.5, 2));
                const near = Math.abs(middle) < 1.5 * Math.sqrt(3) * cell + 0.003;
                for (let c = k; c < Math.min(nz, k + block); c++)
                {
                    for (let b = j; b < Math.min(ny, j + block); b++)
                    {
                        for (let a = i; a < Math.min(nx, i + block); a++)
                        {
                            field[a + nx * (b + ny * c)] = near ? at(place(a, 0), place(b, 1), place(c, 2)) : middle;
                        }
                    }
                }
            }
        }
    }
    return field;
}

/** One vertex in every cube the surface passes, a face across every edge it cuts. */
function triangles(field: Float32Array, { low, count, cell }: Grid): Surface
{
    const [nx, ny, nz] = count;
    const steps = [1, nx, nx * ny] as const;
    const at = (i: number) => field[i] ?? 1;
    const vertex = new Map<number, number>();
    const positions: number[] = [];
    const indices: number[] = [];
    for (let k = 0; k < nz - 1; k++)
    {
        for (let j = 0; j < ny - 1; j++)
        {
            for (let i = 0; i < nx - 1; i++)
            {
                const corner = i + nx * (j + ny * k);
                const sum = [0, 0, 0];
                let cuts = 0;
                for (const [axis, step] of steps.entries())
                {
                    const [one, two] = [(axis + 1) % 3, (axis + 2) % 3] as const;
                    for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const)
                    {
                        const from = corner + p * (steps[one] ?? 0) + q * (steps[two] ?? 0);
                        const [a, b] = [at(from), at(from + step)];
                        if (a < 0 === b < 0) {continue;}
                        cuts++;
                        sum[axis] = (sum[axis] ?? 0) + a / (a - b);
                        sum[one] = (sum[one] ?? 0) + p;
                        sum[two] = (sum[two] ?? 0) + q;
                    }
                }
                if (!cuts) {continue;}
                vertex.set(corner, positions.length / 3);
                for (const [axis, n] of [i, j, k].entries()) {positions.push((low[axis] ?? 0) + (n + (sum[axis] ?? 0) / cuts) * cell);}
            }
        }
    }
    for (const corner of vertex.keys())
    {
        for (const [axis, step] of steps.entries())
        {
            const inside = at(corner) < 0;
            if (inside === at(corner + step) < 0) {continue;}
            const [one, two] = [steps[(axis + 1) % 3] ?? 0, steps[(axis + 2) % 3] ?? 0];
            const quad = [corner, corner - one, corner - one - two, corner - two].map(i => vertex.get(i));
            const [a, b, c, d] = inside ? quad : [...quad].reverse();
            if (a === undefined || b === undefined || c === undefined || d === undefined) {continue;}
            indices.push(a, b, c, a, c, d);
        }
    }
    return { positions, indices };
}

/** The closed surface where `at` is zero. It must not fall or rise by more than about a metre per metre. */
export function isoSurface(at: Field, grid: Grid): Surface
{
    return triangles(sample(at, grid), grid);
}
