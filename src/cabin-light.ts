import type { BufferGeometry } from "three/webgpu";
import { Float32BufferAttribute } from "three/webgpu";

// How much of the outside each point in the 4×4's cabin sees, worked out once when the cabin is
// built: rays leave the vertices and either pass a window or end on the cabin. Recesses, the
// footwell and the underside of the roof come out dark by themselves. Lengths are in metres in the
// frame of the wagon's body, whose windows these numbers repeat from `cabin` in wagon.ts.

type Triple = readonly [x: number, y: number, z: number];

/** Something that keeps light away, as a box leaning about the cabin's width. */
export interface Blocker
{
    centre: Triple;
    size: Triple;
    tilt?: number;
}

/** Shares of the light a surface could get, through the windscreen, the left windows and the right ones. */
export type WindowShares = [front: number, left: number, right: number];

const side = 0.955;
const roof = 0.63;
const floor = -0.56;
const tailgate = 2.17;
const windscreen = { y: 0.405, z: -0.851, lean: Math.tan(0.35), half: 0.91, bottom: 0.186, top: 0.625 };
const sill = 0.194;
const lintel = 0.607;
const panes = [[-0.86, -0.031], [0.09, 1], [1.12, 2.105]] as const;
// Off the surface, so a ray doesn't start inside its own box.
const clear = 0.006;

// Directions about +Z that a matt surface weighs equally.
const rays = Array.from({ length: 24 }, (_, i): Triple =>
{
    const across = Math.sqrt((i + 0.5) / 24);
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    return [across * Math.cos(turn), across * Math.sin(turn), Math.sqrt(1 - across * across)];
});

/** The window a ray leaves by: 0 the windscreen, 1 left, 2 right, 3 the rear doors. */
function windowOf([x, y, z]: Triple, [dx, dy, dz]: Triple): number | undefined
{
    const { lean, half, bottom, top } = windscreen;
    const ahead = z - windscreen.z - (y - windscreen.y) * lean;
    const closing = lean * dy - dz;
    const exits = [
        closing > 0 ? Math.max(0, ahead) / closing : Infinity,
        dx < 0 ? (-side - x) / dx : Infinity,
        dx > 0 ? (side - x) / dx : Infinity,
        dz > 0 ? (tailgate - z) / dz : Infinity,
        dy > 0 ? (roof - y) / dy : dy < 0 ? (floor - y) / dy : Infinity,
    ];
    const reach = Math.min(...exits);
    const way = exits.indexOf(reach);
    const [atX, atY, atZ] = [x + dx * reach, y + dy * reach, z + dz * reach];
    if (way === 0) {return Math.abs(atX) < half && atY > bottom && atY < top ? way : undefined;}
    if (way === 3) {return Math.abs(atX) < 0.82 && atY > sill && atY < lintel ? way : undefined;}
    if (way > 3 || atY < sill || atY > lintel) {return undefined;}
    return panes.some(([from, to]) => atZ > from && atZ < to) ? way : undefined;
}

/** Whether a ray from (x, y, z) meets the box. Plain numbers, as this runs a few hundred thousand times. */
function blocks({ centre, size, tilt = 0 }: Blocker)
{
    const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
    const [atX, atY, atZ] = centre;
    const [halfX, halfY, halfZ] = size.map(value => value / 2) as [number, number, number];
    return ([x, y, z]: Triple, [dx, dy, dz]: Triple): boolean =>
    {
        const [py, pz] = [y - atY, z - atZ];
        // Slabs across each of the box's own axes, from the ray's start on.
        const stepX = 1 / (dx || 1e-9);
        const middleX = (atX - x) * stepX;
        const reachX = Math.abs(halfX * stepX);
        const stepY = 1 / (dy * c + dz * s || 1e-9);
        const middleY = -(py * c + pz * s) * stepY;
        const reachY = Math.abs(halfY * stepY);
        const stepZ = 1 / (dz * c - dy * s || 1e-9);
        const middleZ = -(pz * c - py * s) * stepZ;
        const reachZ = Math.abs(halfZ * stepZ);
        const near = Math.max(0, middleX - reachX, middleY - reachY, middleZ - reachZ);
        return near < Math.min(middleX + reachX, middleY + reachY, middleZ + reachZ);
    };
}

/** Prepares `blockers` and returns what a point facing `normal` gets through each window. */
export function windowLight(blockers: readonly Blocker[])
{
    const tests = blockers.map(blocks);
    return ([x, y, z]: Triple, [nx, ny, nz]: Triple): WindowShares =>
    {
        const shares: WindowShares = [0, 0, 0];
        const origin: Triple = [x + nx * clear, y + ny * clear, z + nz * clear];
        // Any two directions square to the normal.
        const flat = Math.hypot(nx, nz);
        const u: Triple = flat > 0.01 ? [nz / flat, 0, -nx / flat] : [1, 0, 0];
        const v: Triple = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
        for (const [a, b, c] of rays)
        {
            const ray: Triple = [a * u[0] + b * v[0] + c * nx, a * u[1] + b * v[1] + c * ny, a * u[2] + b * v[2] + c * nz];
            const way = windowOf(origin, ray);
            if (way === undefined || tests.some(test => test(origin, ray))) {continue;}
            if (way === 3)
            {
                shares[1] += 0.5 / rays.length;
                shares[2] += 0.5 / rays.length;
            }
            else {shares[way as 0 | 1 | 2] += 1 / rays.length;}
        }
        return shares;
    };
}

/** Stores the light through the windows with a geometry's vertices, as `windows`. Vertices within a centimetre or two that face the same way share their rays. */
export function windowBaker(blockers: readonly Blocker[])
{
    const light = windowLight(blockers);
    const known = new Map<number, WindowShares>();
    return (geometry: BufferGeometry): void =>
    {
        const position = geometry.getAttribute("position");
        const normal = geometry.getAttribute("normal");
        const windows = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++)
        {
            const at: Triple = [position.getX(i), position.getY(i), position.getZ(i)];
            const facing: Triple = [normal.getX(i), normal.getY(i), normal.getZ(i)];
            let key = 0;
            for (const value of at) {key = key * 1024 + Math.round(value * 64) + 400;}
            for (const value of facing) {key = key * 16 + Math.round(value * 4) + 4;}
            const shares = known.get(key) ?? light(at, facing);
            known.set(key, shares);
            windows.set(shares, i * 3);
        }
        geometry.setAttribute("windows", new Float32BufferAttribute(windows, 3));
    };
}
