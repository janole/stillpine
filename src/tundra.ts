import { createNoise2, fbm, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";

// What covers open country. Wind scours the ridges down to gravel and granite, heather holds the
// slopes, and grass gathers in the hollows where snow and water stay. One number says which it is at a
// place, so the ground's colour, the plants and the rocks agree. Pure, for the workers and the Node tests.

/** Metres between the points where the relief is measured, and how many of them away its surroundings are. */
const pitch = 8;
const around = 3;

const reliefs = new WeakMap<Terrain, (x: number, z: number) => number>();

/** How far a place stands above the ground about 24 m off, in metres; negative in a hollow. */
export function prominence(terrain: Terrain): (x: number, z: number) => number
{
    const known = reliefs.get(terrain);
    if (known) {return known;}
    const kept = <T>(make: (i: number, j: number) => T) =>
    {
        const values = new Map<number, T>();
        return (i: number, j: number): T =>
        {
            const key = i * 65_536 + j;
            const value = values.get(key) ?? make(i, j);
            values.set(key, value);
            return value;
        };
    };
    const height = kept((i, j) => terrain.height(i * pitch, j * pitch));
    const corner = kept((i, j) =>
    {
        let sum = 0;
        for (const [di, dj] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {sum += height(i + di * around, j + dj * around);}
        return height(i, j) - sum / 8;
    });
    const relief = (x: number, z: number): number =>
    {
        const i = Math.floor(x / pitch);
        const j = Math.floor(z / pitch);
        const u = smoothstep(0, 1, x / pitch - i);
        const v = smoothstep(0, 1, z / pitch - j);
        const row = (k: number) => corner(i, k) * (1 - u) + corner(i + 1, k) * u;
        return row(j) * (1 - v) + row(j + 1) * v;
    };
    reliefs.set(terrain, relief);
    return relief;
}

const covers = new WeakMap<Terrain, (x: number, z: number, shore: number) => number>();

/** The cover of open ground: 0 is scoured bare, one half is heath and 1 a grassy hollow. */
export function tundraCover(terrain: Terrain): (x: number, z: number, shore: number) => number
{
    const known = covers.get(terrain);
    if (known) {return known;}
    const relief = prominence(terrain);
    const broad = createNoise2(terrain.seed + 1801);
    const fine = createNoise2(terrain.seed + 1807);
    const cover = (x: number, z: number, shore: number): number =>
    {
        const patches = 0.34 * broad(x / 31, z / 31) + 0.2 * fbm(fine, x / 7, z / 7, 2);
        const damp = 0.25 * smoothstep(60, 3, shore);
        return smoothstep(-0.05, 1.05, 0.5 - 0.42 * Math.tanh(relief(x, z) / 1.5) + patches + damp);
    };
    covers.set(terrain, cover);
    return cover;
}
