import { smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";

// The country between the detailed tiles and the mountains, as one coarse mesh around the eye.
//
// Four nested squares double their spacing and their reach, from 4 m around the eye to
// 32 m at two kilometres. The middle moves in steps of the widest spacing, so every vertex
// stays on a fixed world lattice and a step resamples only what came into a ring. The layout never
// changes: indices are built once, and every step refills buffers of the same size.
//
// Water is part of the same surface, flat at the lake's level. The bank runs where the interpolated
// `shore` changes sign, which follows the outline far more closely than the triangles' edges do.

const spacings = [4, 8, 16, 32] as const;
const finest = 4;
/** Cells from the middle of each square to its edge. */
const cells = 64;
/** The middle keeps to multiples of this, at most half of it from the eye on each axis. */
export const gridStep = 32;
/** Metres from the middle to the outer edge. */
export const gridReach = cells * gridStep;
/** The most vertices the layout may take, so that 16-bit indices reach them all. */
export const vertexLimit = 65_536;
// Slopes are measured this far to either side at every spacing. That smooths over the hummocks,
// which would flicker from one coarse vertex to the next, and keeps a point's shade from ring to ring.
const slopeSpan = 8;

/** Where a grid's middle lies, in world metres. */
export interface GridMiddle
{
    x: number;
    z: number;
}

/** What one step of the grid holds for each vertex, in world metres. */
export interface GridSamples
{
    middle: GridMiddle;
    positions: Float32Array;
    normals: Float32Array;
    /** Share of the ground around the vertex that is gravel, signed distance to the shoreline (negative in the water), and the nearest lake's level. */
    surface: Float32Array;
}

/** The middle of the grid for an eye at (x, z). */
export function gridMiddle(x: number, z: number): GridMiddle
{
    // Adding zero turns the negative zero west and north of the origin into a plain one.
    return { x: Math.round(x / gridStep) * gridStep + 0, z: Math.round(z / gridStep) * gridStep + 0 };
}

const key = (x: number, z: number) => x * 65_536 + z;

/** Vertices as offsets from the middle, the spacing each is sampled for, and the triangles facing up. */
function layOut()
{
    const known = new Map<number, number>();
    const offsets: number[] = [];
    const steps: number[] = [];
    const indices: number[] = [];
    for (const step of spacings)
    {
        const reach = cells * step;
        const vertex = (x: number, z: number): number =>
        {
            const found = known.get(key(x, z));
            if (found !== undefined) {return found;}
            const index = steps.length;
            known.set(key(x, z), index);
            offsets.push(x, z);
            steps.push(step);
            return index;
        };
        for (let z = -reach; z < reach; z += step)
        {
            for (let x = -reach; x < reach; x += step)
            {
                const farX = Math.max(-x, x + step);
                const farZ = Math.max(-z, z + step);
                if (step > finest && Math.max(farX, farZ) <= reach / 2) {continue;}
                const corners = [[x, z], [x, z + step], [x + step, z + step], [x + step, z]] as const;
                const at = (n: number): number => vertex(...corners[n % 4] ?? corners[0]);
                // Beside a finer square one edge has a vertex halfway. Fan out from it, so no edge is left open.
                const split = corners.findIndex(([cornerX, cornerZ], n) =>
                {
                    const [nextX, nextZ] = corners[(n + 1) % 4] ?? corners[0];
                    return known.has(key((cornerX + nextX) / 2, (cornerZ + nextZ) / 2));
                });
                if (split < 0)
                {
                    // The tiles split their cells along the same diagonal.
                    indices.push(at(0), at(1), at(2), at(0), at(2), at(3));
                    continue;
                }
                const [fromX, fromZ] = corners[split] ?? corners[0];
                const [toX, toZ] = corners[(split + 1) % 4] ?? corners[0];
                const middle = vertex((fromX + toX) / 2, (fromZ + toZ) / 2);
                for (let n = split + 1; n < split + 4; n++) {indices.push(middle, at(n), at(n + 1));}
            }
        }
    }
    if (steps.length > vertexLimit) {throw new Error("The distance grid has too many vertices.");}
    return { known, offsets: Float32Array.from(offsets), steps: Uint8Array.from(steps), indices: Uint16Array.from(indices) };
}

/** Ground as the grid draws it: the land, and still water over any lakebed. */
function drawn(terrain: Terrain, x: number, z: number)
{
    const { height, shore, road } = terrain.surface(x, z);
    const { level } = terrain.lakeAt(x, z);
    return { height: shore < 0 ? level : height, shore, level, road };
}

/** The land that the grid leaves open before the foot of the mountains, once and for all: a disc of `spacing` metres around the first lake, sinking to `depth` metres below the sea at `foot`. */
export function outerCountry(terrain: Terrain, foot: number, depth: number)
{
    const spacing = 64;
    const { home } = terrain;
    const middle = { x: Math.round(home.x / spacing) * spacing, z: Math.round(home.z / spacing) * spacing };
    const half = Math.ceil(foot / spacing) + 1;
    const side = 2 * half + 1;
    const positions = new Float32Array(side * side * 3);
    const normals = new Float32Array(positions.length);
    const surface = new Float32Array(positions.length);
    const away = (i: number, j: number) => Math.hypot(i - half, j - half) * spacing;
    const heightAt = (i: number, j: number) => positions[3 * (j * side + i) + 1] ?? 0;
    for (let j = 0; j < side; j++)
    {
        for (let i = 0; i < side; i++)
        {
            const x = middle.x + (i - half) * spacing;
            const z = middle.z + (j - half) * spacing;
            const { height, shore, level } = drawn(terrain, x, z);
            const down = smoothstep(0.68 * foot, foot, away(i, j));
            const v = 3 * (j * side + i);
            positions.set([x, height + (-depth - height) * down, z], v);
            // At this spacing the road is too narrow to show.
            surface.set([0, shore, level], v);
        }
    }
    const indices: number[] = [];
    for (let j = 0; j < side; j++)
    {
        for (let i = 0; i < side; i++)
        {
            const v = j * side + i;
            const slope = (di: number, dj: number) => (heightAt(Math.max(i - di, 0), Math.max(j - dj, 0)) - heightAt(Math.min(i + di, side - 1), Math.min(j + dj, side - 1))) / (2 * spacing);
            const dx = slope(1, 0);
            const dz = slope(0, 1);
            const length = Math.hypot(dx, 1, dz);
            normals.set([dx / length, 1 / length, dz / length], 3 * v);
            if (i === side - 1 || j === side - 1 || away(i + 0.5, j + 0.5) > foot + spacing) {continue;}
            indices.push(v, v + side, v + side + 1, v, v + side + 1, v + 1);
        }
    }
    return { positions, normals, surface, indices: Uint16Array.from(indices) };
}

/** The coarse landscape of a terrain. `sample` fills it for one middle and takes over what an earlier step already holds. */
export function distanceGrid(terrain: Terrain)
{
    const { known, offsets, steps, indices } = layOut();
    const count = steps.length;

    const sample = (middle: GridMiddle, earlier?: GridSamples): GridSamples =>
    {
        const positions = new Float32Array(count * 3);
        const normals = new Float32Array(count * 3);
        const surface = new Float32Array(count * 3);
        const height = (x: number, z: number) => drawn(terrain, x, z).height;
        for (let i = 0; i < count; i++)
        {
            const x = middle.x + (offsets[2 * i] ?? 0);
            const z = middle.z + (offsets[2 * i + 1] ?? 0);
            const step = steps[i] ?? finest;
            const j = earlier && known.get(key(x - earlier.middle.x, z - earlier.middle.z));
            // The gravel is spread over the spacing, so it only carries over within a ring.
            if (earlier && j !== undefined && steps[j] === step)
            {
                positions.set(earlier.positions.subarray(3 * j, 3 * j + 3), 3 * i);
                normals.set(earlier.normals.subarray(3 * j, 3 * j + 3), 3 * i);
                surface.set(earlier.surface.subarray(3 * j, 3 * j + 3), 3 * i);
                continue;
            }

            const here = drawn(terrain, x, z);
            positions.set([x, here.height, z], 3 * i);
            const { distance, halfWidth } = here.road;
            const gravel = Math.max(0, Math.min(distance + halfWidth, step / 2) - Math.max(distance - halfWidth, -step / 2)) / step;
            surface.set([here.shore < 0 ? 0 : gravel, here.shore, here.level], 3 * i);
            if (here.shore < 0)
            {
                normals[3 * i + 1] = 1;
                continue;
            }
            const dx = (height(x - slopeSpan, z) - height(x + slopeSpan, z)) / (2 * slopeSpan);
            const dz = (height(x, z - slopeSpan) - height(x, z + slopeSpan)) / (2 * slopeSpan);
            const length = Math.hypot(dx, 1, dz);
            normals.set([dx / length, 1 / length, dz / length], 3 * i);
        }
        return { middle, positions, normals, surface };
    };

    return { count, indices, sample };
}
