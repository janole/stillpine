import { createRandom } from "./noise.ts";
import type { LogSolid, Solid, StumpSolid } from "./solids.ts";
import type { Circle, Terrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";

// Old stumps and fallen logs of `?fx=plants:mixed`, on a lattice of their own like the plants, with
// the colliders for them. Anything else that wants to lie on the floor can ask here what is taken.
// Pure, for the Node tests.

/** A stump or log. Its shape is in metres at scale one. */
export interface Deadwood
{
    /** Names its collider. The change log knows no `w`, so nothing can remove it yet. */
    id: string;
    kind: "stump" | "log";
    variant: number;
    x: number;
    /** Ground height at a stump, and the middle of a log's axis. */
    y: number;
    z: number;
    turn: number;
    /** How steeply a log's axis climbs along its length, in radians. */
    pitch: number;
    scale: number;
    tone: number;
}

/** How many shapes of each there are. */
export const deadwoodVariants = { stump: 2, log: 3 } as const;

/** Radius above the flare and height of each stump. */
export const stumpSizes = [{ radius: 0.17, height: 0.36 }, { radius: 0.22, height: 0.27 }] as const;
/** Length and the radii of the butt and the tip of each log. */
export const logSizes = [{ length: 3.4, butt: 0.16, tip: 0.11 }, { length: 2.4, butt: 0.13, tip: 0.1 }, { length: 4.6, butt: 0.18, tip: 0.1 }] as const;

/** The share of a log's radius that has sunk into the moss. */
const sunk = 0.45;
const cells = 8;

/** The stumps and logs of a tile among its `trees` and whatever else stands there. Keeps them off the road, the banks and the places in `clear`. None in a world without woods. */
export function placeDeadwood(terrain: Terrain, tile: Tile, side: number, trees: readonly Circle[], height: (x: number, z: number) => number, clear: readonly { x: number; z: number }[] = []): Deadwood[]
{
    if (!terrain.wooded) {return [];}
    const pitch = side / cells;
    const left = Math.round((tile.x - terrain.core.x) / side) * cells;
    const top = Math.round((tile.z - terrain.core.z) / side) * cells;
    const found: Deadwood[] = [];
    const inside = (x: number, z: number) => x > tile.x + 0.5 && z > tile.z + 0.5 && x < tile.x + side - 0.5 && z < tile.z + side - 0.5;
    const free = (x: number, z: number, radius: number) => inside(x, z) && terrain.roadAt(x, z).edge > 1.3 + radius && terrain.shore(x, z) > 2.5 &&
        trees.every(tree => Math.hypot(tree.x - x, tree.z - z) > tree.radius * 1.3 + radius + 0.12) &&
        clear.every(spot => Math.hypot(spot.x - x, spot.z - z) > 2 + radius);
    for (let i = 0; i < cells * cells; i++)
    {
        const column = i % cells;
        const row = Math.floor(i / cells);
        const random = createRandom(terrain.seed * 6151 ^ Math.imul(left + column, 73856093) ^ Math.imul(top + row, 19349663));
        const roll = random();
        const x = tile.x + (column + random()) * pitch;
        const z = tile.z + (row + random()) * pitch;
        const turn = random() * 2 * Math.PI;
        const scale = 0.8 + 0.45 * random();
        const pick = random();
        const tone = random();
        // Whoever cleared the stand left its stumps.
        const cleared = terrain.clearCut(x, z) && terrain.bog(x, z) < 0.05;
        const stumps = cleared ? 0.42 : 0.1;
        const id = "w" + (left + column) + "_" + (top + row);
        if (roll < stumps)
        {
            const variant = Math.floor(pick * stumpSizes.length);
            if (free(x, z, (stumpSizes[variant]?.radius ?? 0) * 1.5 * scale)) {found.push({ id, kind: "stump", variant, x, y: height(x, z), z, turn, pitch: 0, scale, tone });}
        }
        else if (roll < stumps + (cleared ? 0.03 : 0.085))
        {
            const variant = Math.floor(pick * logSizes.length);
            const log = lie(height, { id, kind: "log", variant, x, y: 0, z, turn, pitch: 0, scale, tone }, free);
            if (log) {found.push(log);}
        }
    }
    return found;
}

// Along the ground from end to end, where that neither bridges a dip nor cuts through a rise.
function lie(height: (x: number, z: number) => number, log: Deadwood, free: (x: number, z: number, radius: number) => boolean): Deadwood | undefined
{
    const { length, butt, tip } = scaled(log);
    const along = [Math.cos(log.turn), -Math.sin(log.turn)] as const;
    const at = (share: number) => [log.x + along[0] * share * length, log.z + along[1] * share * length] as const;
    const shares = [-0.5, -0.25, 0, 0.25, 0.5];
    if (!shares.every(share => free(...at(share), butt + 0.1))) {return undefined;}
    const ground = shares.map(share => height(...at(share)));
    const [from = 0, , , , to = 0] = ground;
    const line = (share: number) => from + (to - from) * (share + 0.5);
    if (Math.abs(to - from) > 0.45 * length || shares.some((share, i) => Math.abs((ground[i] ?? 0) - line(share)) > 0.09)) {return undefined;}
    const rise = (butt + tip) / 2 * (1 - sunk);
    return { ...log, y: line(0) + rise, pitch: Math.atan2(to - from, length) };
}

function scaled({ variant, scale }: Deadwood)
{
    const { length, butt, tip } = logSizes[variant] ?? logSizes[0];
    return { length: length * scale, butt: butt * scale, tip: tip * scale };
}

/** What feet, wheels and falling trees meet of them. */
export function deadwoodSolids(wood: readonly Deadwood[]): (StumpSolid | LogSolid)[]
{
    return wood.map(piece =>
    {
        const { id, kind, variant, x, y, z, turn, pitch, scale } = piece;
        if (kind === "stump")
        {
            const { radius, height } = stumpSizes[variant] ?? stumpSizes[0];
            return { kind, id, x, y, z, radius: radius * 1.08 * scale, length: height * scale };
        }
        const { length, butt, tip } = scaled(piece);
        const end = (sign: number, radius: number) =>
        {
            // The capsule's round ends stay within the log's flat ones.
            const reach = sign * (length / 2 - radius);
            return [x + Math.cos(turn) * Math.cos(pitch) * reach, y + Math.sin(pitch) * reach, z - Math.sin(turn) * Math.cos(pitch) * reach] as const;
        };
        return { kind, id, x, z, from: end(-1, butt), to: end(1, tip), radii: [butt, tip] };
    });
}

/** Whether a collider belongs to a stump or log from here, and not to a felled tree. */
export function isDeadwood(solid: Pick<Solid, "id">): boolean
{
    return solid.id?.startsWith("w") ?? false;
}
