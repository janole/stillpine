import { highlandPlaces, landmarkBearing } from "./highland-road.ts";
import type { Noise2, Random } from "./noise.ts";
import { createNoise2, createRandom, fbm, smoothstep } from "./noise.ts";
import type { Quality } from "./quality.ts";

// The mountains around the first lake: one landscape on a polar grid, split into a near and a far
// front that share the row between them. Separate massifs stand on foothills, with valleys between
// them that open onto the far front. Bearings follow the road convention, clockwise from north.
// Low takes every other spoke and row.

/** The foot of the near front: metres from the first lake, and below its level. */
export const ridgeFoot = { radius: 3800, depth: 150 } as const;

/** Where the near front hands over to the far one, and where that ends, in metres from the lake. */
const reach = { between: 9000, end: 16_000 } as const;

/** How many of the rows on High belong to each front. */
const rowsOnHigh = { near: 24, far: 16 } as const;
const columnsOnHigh = 720;

/** Rows from foot to crest in world metres. Each row wraps back to its first vertex at the landmark. */
export interface Ridge
{
    columns: number;
    positions: Float32Array;
    normals: Float32Array;
    /** How sheltered the ground is and how readily it keeps snow: 0 on spurs, 1 in gullies. */
    shelter: Float32Array;
    /** Where water runs down: the direction from the summit above, shorter than 1 between two of them, and the metres from there. */
    fall: Float32Array;
    indices: Uint16Array;
}

/** One summit from the middle of the lake, its height, and how far its flanks reach. */
export interface Summit
{
    x: number;
    z: number;
    height: number;
    reach: number;
}

/** The two fronts, independent of the eye and the light. */
export function highlandRidges(seed: number, quality: Quality): { near: Ridge; far: Ridge }
{
    const coarser = quality === "low" ? 2 : 1;
    const columns = columnsOnHigh / coarser;
    const turn = 2 * Math.PI / columns;
    const { heightAt, fallAt } = relief(seed);
    const rows = [rowsOnHigh.near, rowsOnHigh.far].map(count => count / coarser) as [number, number];
    const last = rows[0] + rows[1];
    const positions = new Float32Array(3 * columns * (last + 1));
    const fall = new Float32Array(positions.length);
    for (let i = 0; i < columns; i++)
    {
        const angle = landmarkBearing + i * turn;
        const [x, z] = [Math.sin(angle), -Math.cos(angle)];
        const spoke = profile(radius => heightAt(radius * x, radius * z));
        for (let j = 0; j <= last; j++)
        {
            const { radius, height } = spoke(j * coarser);
            positions.set([highlandPlaces.lake.x + radius * x, height, highlandPlaces.lake.z + radius * z], 3 * (j * columns + i));
            fall.set(fallAt(radius * x, radius * z), 3 * (j * columns + i));
        }
    }
    const normals = slopes(positions, strips(positions, columns));
    const shelter = shelterOf(positions, columns, last, coarser);
    const part = (from: number, count: number): Ridge =>
    {
        const [start, end] = [from * columns, (from + count + 1) * columns];
        const own = positions.slice(3 * start, 3 * end);
        return {
            columns,
            positions: own,
            normals: normals.slice(3 * start, 3 * end),
            shelter: shelter.slice(start, end),
            fall: fall.slice(3 * start, 3 * end),
            indices: strips(own, columns),
        };
    };
    return { near: part(0, rows[0]), far: part(rows[0], rows[1]) };
}

/** The massifs of both fronts, highest summit first in each. They keep clear of the landmark's opening. */
export function highlandMassifs(seed: number): { near: Summit[][]; far: Summit[][] }
{
    const random = createRandom(seed + 91);
    const between = (from: number, to: number) => from + (to - from) * random();
    const ring = (count: number, opening: number, shape: (dominant: boolean) => { away: number; height: number; reach: number }) =>
        chosen(random, count).map((dominant, k) =>
        {
            const share = (360 - 2 * opening) / count;
            // On a whole degree, where Low has a spoke too.
            const angle = landmarkBearing + Math.round(opening + share * (k + between(0.38, 0.62))) * Math.PI / 180;
            const { away, height, reach: flank } = shape(dominant);
            const at = (side: number, out: number) => ({
                x: (away + out) * Math.sin(angle) + side * Math.cos(angle),
                z: side * Math.sin(angle) - (away + out) * Math.cos(angle),
            });
            const summits: Summit[] = [{ ...at(0, 0), height, reach: flank }];
            // Lower ones on both sides, on a crest that bends towards the lake or away from it.
            const bend = between(-0.35, 0.35);
            for (const [side, along] of [[-1, between(0.36, 0.5)], [1, between(0.4, 0.58)], [between(-0.2, 0.2) > 0 ? 1 : -1, between(0.8, 0.95)]] as const)
            {
                const lower = between(0.62, 0.86) - 0.25 * Math.max(0, along - 0.6);
                summits.push({ ...at(side * along * flank, (bend * along + between(-0.14, 0.14)) * flank), height: height * lower, reach: flank * (0.3 + 0.5 * lower) });
            }
            return summits;
        });
    return {
        near: ring(7, 21, dominant => dominant
            ? { away: between(6300, 6900), height: between(1400, 1750), reach: between(2100, 2400) }
            : { away: between(5700, 7600), height: between(720, 1050), reach: between(1350, 1700) }),
        far: ring(9, 12, dominant => dominant
            ? { away: between(13_000, 13_800), height: between(2400, 2900), reach: between(3700, 4300) }
            : { away: between(12_300, 14_000), height: between(1500, 2000), reach: between(2600, 3200) }),
    };
}

/** Three dominant places out of `count`, none next to another. */
function chosen(random: Random, count: number): boolean[]
{
    const first = Math.floor(random() * (count - 4));
    const second = first + 2 + Math.floor(random() * (count - 4 - first));
    const third = second + 2 + Math.floor(random() * (count - 2 - second));
    return Array.from({ length: count }, (_, k) => k === first || k === second || k === third);
}

/** The high shoulder to the west and a longer climb to the lower eastern peak. */
function saddle(degrees: number): number
{
    const climb = degrees < 0 ? 5 : 7;
    const rise = degrees < 0 ? 1250 : 930;
    const distance = Math.abs(degrees);
    return distance < climb ? 1500 + rise * (distance / climb) ** 1.4 : 1500 + rise - 65 * (distance - climb);
}

/** The height of the mountains above the lake and where water runs down them, by the way from its middle in metres. */
function relief(seed: number)
{
    const noise = createNoise2(seed);
    const [near, far] = [highlandMassifs(seed).near.flat(), highlandMassifs(seed).far.flat()];
    const heightAt = (x: number, z: number): number =>
    {
        const radius = Math.hypot(x, z);
        const degrees = (Math.atan2(x, -z) - landmarkBearing) * 180 / Math.PI;
        const off = degrees < -180 ? degrees + 360 : degrees;
        const outward = smoothstep(reach.between - 800, reach.between + 800, radius);
        // Crests that wander, with lesser ones branching off them.
        const px = x + 420 * noise(x / 2600, z / 2600);
        const pz = z + 420 * noise(x / 2600 + 40, z / 2600);
        const ridged = crests(noise, px, pz, 2600 + 1700 * outward);
        const hills = -ridgeFoot.depth + smoothstep(ridgeFoot.radius, ridgeFoot.radius + 1500, radius) * (230 + 190 * fbm(noise, x / 1300 + 7, z / 1300, 3));
        const land = Math.max(rise(noise, near, x, z), rise(noise, far, x, z));
        const rim = smoothstep(reach.between + 1500, reach.end, radius) * (900 + 500 * fbm(noise, x / 3000, z / 3000 + 11, 2));
        const raised = Math.max(land, rim) * (0.3 + 0.95 * ridged);
        // Walls above benches, in some of the massifs.
        const stepped = 38 * smoothstep(-0.15, 0.3, noise(x / 3100 + 21, z / 3100)) * smoothstep(200, 500, raised);
        const open = hills + raised + stepped * Math.sin(raised / 110 + 3 * noise(x / 2300, z / 2300 + 31));

        // Hold the pass and break up its shoulders. The land in front of it stays low.
        const pass = smoothstep(17, 8, Math.abs(off)) * smoothstep(reach.between - 1000, reach.between + 2500, radius);
        if (pass === 0) {return open;}
        const climb = Math.max(0, (radius - reach.between) / (reach.end - reach.between));
        const broken = smoothstep(0.6, 4, Math.abs(off));
        const before = 1 - smoothstep(0.75, 1, climb);
        const slope = climb ** (1.5 + 0.9 * (1 - ridged));
        const landmark = (saddle(off) + 400 * (ridged - 0.6) * broken) * slope + 700 * (ridged - 0.5) * before * climb;
        return (landmark + hills * (1 - climb)) * pass + open * (1 - pass);
    };
    const shoulders = [-5, 7].map((degrees): Summit =>
    {
        const angle = landmarkBearing + degrees * Math.PI / 180;
        return { x: reach.end * Math.sin(angle), z: -reach.end * Math.cos(angle), height: saddle(degrees), reach: 6000 };
    });
    const summits = [...near, ...far, ...shoulders];
    const fallAt = (x: number, z: number): [number, number, number] =>
    {
        // Land that no summit rises over falls towards the lake.
        const radius = Math.hypot(x, z);
        const sum = [-x / radius, -z / radius, 2500];
        let weights = 1;
        for (const { x: sx, z: sz, height, reach: flank } of summits)
        {
            const away = Math.hypot(x - sx, z - sz);
            if (away >= flank) {continue;}
            const weight = Math.exp(height * (1 - away / flank) ** 1.35 / 45) - 1;
            weights += weight;
            for (const [i, part] of [(x - sx) / Math.max(away, 1), (z - sz) / Math.max(away, 1), away].entries()) {sum[i] = (sum[i] ?? 0) + weight * part;}
        }
        const [dx = 0, dz = 0, away = 0] = sum;
        return [dx / weights, dz / weights, away / weights];
    };
    return { heightAt, fallAt };
}

/** Sharp crests between 0 and 1, the finer ones only on the flanks of the broader. */
function crests(noise: Noise2, x: number, z: number, length: number): number
{
    let sum = 0;
    let weight = 1;
    let scale = 1 / length;
    let share = 0.54;
    for (let octave = 0; octave < 4; octave++)
    {
        const crest = 1 - Math.min(1, 1.5 * Math.abs(noise(x * scale + 13 * octave, z * scale)));
        sum += share * weight * crest;
        weight = Math.min(1, 0.25 + crest);
        scale *= 2.1;
        share *= 0.5;
    }
    return sum;
}

/** How high the summits lift the land. Arms run down from each, with hollows between them. */
function rise(noise: Noise2, summits: readonly Summit[], x: number, z: number): number
{
    let highest = 0;
    for (const { x: sx, z: sz, height, reach: flank } of summits)
    {
        const away = Math.hypot(x - sx, z - sz);
        const off = away / flank;
        if (off >= 1.1) {continue;}
        const [ax, az] = away > 0 ? [(x - sx) / away, (z - sz) / away] : [0, 0];
        const arm = 1 - Math.min(1, 1.7 * Math.abs(noise(1.2 * ax + sx, 1.2 * az + sz)));
        const rib = 1 - Math.min(1, 1.7 * Math.abs(noise(2.9 * ax + sz, 2.9 * az + sx)));
        const inside = 1 - off * (1.4 - 0.42 * arm - 0.2 * rib);
        if (inside > 0) {highest = Math.max(highest, height * inside ** 1.3);}
    }
    return highest;
}

/**
 * The rows of one spoke by their number on High. Even rows move onto the crests between them, so a
 * skyline that crosses the rows has no steps. Odd ones lie halfway.
 */
function profile(heightAt: (radius: number) => number): (row: number) => { radius: number; height: number }
{
    const { near, far } = rowsOnHigh;
    const even = (k: number) => 2 * k <= near
        ? ridgeFoot.radius + (reach.between - ridgeFoot.radius) * 2 * k / near
        : reach.between + (reach.end - reach.between) * (2 * k - near) / far;
    const last = (near + far) / 2;
    const plain = Array.from({ length: last + 1 }, (_, k) => heightAt(even(k)));
    const rows = plain.map((height, k) =>
    {
        const radius = even(k);
        const before = plain[k - 1] ?? Infinity;
        const after = plain[k + 1] ?? Infinity;
        if (2 * k === near || height <= before || height <= after) {return { radius, height };}
        const shift = 0.5 * (before - after) / (before - 2 * height + after);
        const moved = radius + shift * (even(k + 1) - radius);
        const there = heightAt(moved);
        return there > height ? { radius: moved, height: there } : { radius, height };
    });
    return row =>
    {
        const lower = rows[Math.floor(row / 2)];
        const upper = rows[Math.ceil(row / 2)];
        if (!lower || !upper) {throw new RangeError("No such row");}
        if (lower === upper) {return lower;}
        const radius = (lower.radius + upper.radius) / 2;
        return { radius, height: heightAt(radius) };
    };
}

/** Two triangles between each four neighbours, split along the higher diagonal, so an arm across the grid keeps an even edge. */
function strips(positions: Float32Array, columns: number): Uint16Array
{
    const count = positions.length / 3 - columns;
    const indices = new Uint16Array(6 * count);
    const height = (v: number) => positions[3 * v + 1] ?? 0;
    for (let v = 0; v < count; v++)
    {
        const next = v % columns === columns - 1 ? v + 1 - columns : v + 1;
        const [above, beyond] = [v + columns, next + columns];
        indices.set(height(v) + height(beyond) > height(next) + height(above) ? [v, next, beyond, v, beyond, above] : [v, next, above, next, beyond, above], 6 * v);
    }
    return indices;
}

/** Normals from all triangles around a vertex, also across the seam and between the fronts. */
function slopes(positions: Float32Array, indices: Uint16Array): Float32Array
{
    const normals = new Float32Array(positions.length);
    const at = (v: number, axis: number) => positions[3 * v + axis] ?? 0;
    for (let i = 0; i < indices.length; i += 3)
    {
        const [a = 0, b = 0, c = 0] = indices.subarray(i, i + 3);
        const [ux, uy, uz] = [at(b, 0) - at(a, 0), at(b, 1) - at(a, 1), at(b, 2) - at(a, 2)];
        const [vx, vy, vz] = [at(c, 0) - at(a, 0), at(c, 1) - at(a, 1), at(c, 2) - at(a, 2)];
        const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
        for (const v of [a, b, c])
        {
            for (const axis of [0, 1, 2] as const) {normals[3 * v + axis] = (normals[3 * v + axis] ?? 0) + face[axis];}
        }
    }
    for (let v = 0; v < normals.length; v += 3)
    {
        const [x = 0, y = 0, z = 0] = normals.subarray(v, v + 3);
        const length = Math.hypot(x, y, z);
        normals.set([x / length, y / length, z / length], v);
    }
    return normals;
}

/** How far each vertex lies below the ground beside it, a few hundred metres to either side. */
function shelterOf(positions: Float32Array, columns: number, rows: number, coarser: number): Float32Array
{
    const step = 4 / coarser;
    return Float32Array.from({ length: columns * (rows + 1) }, (_, v) =>
    {
        const row = Math.floor(v / columns);
        const i = v % columns;
        const height = (column: number) => positions[3 * (row * columns + (column + columns) % columns) + 1] ?? 0;
        return smoothstep(-130, 130, (height(i - step) + height(i + step)) / 2 - height(i));
    });
}
