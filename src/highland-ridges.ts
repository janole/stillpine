import { highlandPlaces, landmarkBearing } from "./highland-road.ts";
import type { Noise2 } from "./noise.ts";
import { createNoise2, fbm, smoothstep } from "./noise.ts";
import type { Quality } from "./quality.ts";

// Two mountain fronts around the first lake. The far one starts below the near crest, so
// neither the view from the road nor its reflection needs a camera-relative skirt. Bearings
// follow the road convention, clockwise from north. Low skips alternate spokes and rows.

/** The foot of the near front: metres from the first lake, and below its level. */
export const ridgeFoot = { radius: 3800, depth: 150 } as const;

/** Rows from foot to crest in world metres. Each row wraps back to its first vertex at the landmark. */
export interface Ridge
{
    columns: number;
    positions: Float32Array;
    normals: Float32Array;
    snow: Float32Array;
    indices: Uint16Array;
}

/** The two inward-facing slopes, independent of the eye and the light. */
export function highlandRidges(seed: number, quality: Quality): { near: Ridge; far: Ridge }
{
    const columns = quality === "low" ? 360 : 720;
    const rows = quality === "low" ? 10 : 20;
    return {
        near: ridge(createNoise2(seed), columns, rows, false),
        far: ridge(createNoise2(seed + 317), columns, rows, true),
    };
}

/** The high shoulder to the west and a longer climb to the lower eastern peak. */
function saddle(degrees: number): number
{
    const climb = degrees < 0 ? 5 : 7;
    const rise = degrees < 0 ? 1250 : 930;
    const distance = Math.abs(degrees);
    return distance < climb ? 1500 + rise * (distance / climb) ** 1.4 : 1500 + rise - 65 * (distance - climb);
}

function ridge(noise: Noise2, columns: number, rows: number, far: boolean): Ridge
{
    const foot = far ? 6500 : ridgeFoot.radius;
    const crest = far ? 16_000 : 7200;
    const count = columns * (rows + 1);
    const positions = new Float32Array(count * 3);
    const snow = new Float32Array(count);
    const indices = new Uint16Array(columns * rows * 6);
    const { lake } = highlandPlaces;
    const turn = 2 * Math.PI / columns;

    for (let i = 0; i < columns; i++)
    {
        const angle = landmarkBearing + i * turn;
        const x = Math.sin(angle);
        const z = -Math.cos(angle);
        // Sample on circles so the last valley continues through the wrap. Narrow channels
        // cut deeper halfway down a face, leaving spurs between their snow beds.
        const valley = smoothstep(0.38, 0.04, Math.abs(noise(3 * x, 3 * z)));
        const upperChannel = smoothstep(0.38, 0, Math.abs(noise(17 * x, 17 * z)));
        const lowerChannel = smoothstep(0.38, 0, Math.abs(noise(12 * x + 1, 12 * z - 1)));
        const rock = fbm(noise, 23 * x, 23 * z, 3);
        const relief = 1 + 0.48 * fbm(noise, 6 * x, 6 * z, 3) + 0.21 * rock - 0.37 * valley;
        const degrees = 360 * (i > columns / 2 ? i - columns : i) / columns;
        const blend = smoothstep(7, 16, Math.abs(degrees));
        // Hold the pass and break up the shoulders. Leave a low opening in front of it.
        const landmark = far ? saddle(degrees) + 165 * rock * smoothstep(1, 5, Math.abs(degrees)) : 410 + 100 * rock;
        const summit = landmark * (1 - blend) + Math.max(0.3, relief) * (far ? 2050 : 880) * blend;

        for (let j = 0; j <= rows; j++)
        {
            const t = j / rows;
            const radius = foot + (crest - foot) * t;
            const gully = lowerChannel + (upperChannel - lowerChannel) * smoothstep(0.25, 0.9, t);
            const height = -ridgeFoot.depth + (summit + ridgeFoot.depth) * t ** (1.6 + 0.65 * gully + 0.3 * valley);
            const v = j * columns + i;
            positions.set([lake.x + radius * x, height, lake.z + radius * z], 3 * v);
            // Sheltered channels keep snow below the regional snow line. Steep walls
            // expose darker rock once the surface normal is known.
            const drift = noise(32 * x + 5 * t, 32 * z - 7 * t);
            snow[v] = smoothstep(1150, 1650, height + 620 * gully + 180 * drift);
            if (j === rows) {continue;}
            const next = j * columns + (i + 1) % columns;
            indices.set([v, next, v + columns, next, next + columns, v + columns], 6 * v);
        }
    }

    const normals = new Float32Array(count * 3);
    const mesh = { columns, positions, normals, snow, indices };
    finishSlopes(mesh, rows, foot, crest);
    return mesh;
}

/** Resolve slopes across the seam before thinning snow on steep rock. */
function finishSlopes({ columns, positions, normals, snow }: Ridge, rows: number, foot: number, crest: number): void
{
    const turn = 2 * Math.PI / columns;
    const height = (row: number, i: number) => positions[3 * (row * columns + (i + columns) % columns) + 1] ?? 0;
    for (let j = 0; j <= rows; j++)
    {
        const radius = foot + (crest - foot) * j / rows;
        const lower = Math.max(0, j - 1);
        const upper = Math.min(rows, j + 1);
        for (let i = 0; i < columns; i++)
        {
            const angle = landmarkBearing + i * turn;
            const slope = (height(upper, i) - height(lower, i)) / ((upper - lower) * (crest - foot) / rows);
            // Bisect the two inclinations so a cliff cannot tip the normal through the
            // gentler face on the other side of a spur.
            const left = Math.atan2(height(j, i) - height(j, i - 1), radius * turn);
            const right = Math.atan2(height(j, i + 1) - height(j, i), radius * turn);
            const across = Math.tan((left + right) / 2);
            const up = 1 / Math.hypot(slope, across, 1);
            const x = -slope * Math.sin(angle) - across * Math.cos(angle);
            const z = slope * Math.cos(angle) - across * Math.sin(angle);
            const v = j * columns + i;
            normals.set([x * up, up, z * up], 3 * v);
            snow[v] = (snow[v] ?? 0) * smoothstep(0.57, 0.89, up);
        }
    }
}
