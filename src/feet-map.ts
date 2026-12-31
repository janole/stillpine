// Which trunks and shore stones stand near a place, for the ground's shader. The square around the eye
// is divided into cells, and each cell lists the feet that reach into it, so a pixel reads one short
// list however many trees there are. The cells wrap around the texture's edges: moving on rewrites
// numbers but never shifts what a pixel sees. Pure, for the Node tests.

/** What stands on the ground: a trunk's radius above its root flare, or a stone's half width. */
export interface Foot
{
    x: number;
    z: number;
    radius: number;
    stone: boolean;
}

/** Metres along a side of a cell. */
export const cellSize = 2;
/** Cells along a side of the square. */
export const cellCount = 192;
/** Feet a cell can list. More only meet among crowded boulders, where the smallest are left out. */
export const slots = 6;
/** Metres a foot's offset from the middle of a cell can span. */
export const offsetSpan = 7;
/** The widest radius that can be written. */
export const widest = 2;

// The square reaches this much past the 170 m view, so it only moves now and then.
const step = 14;

/** How far a foot changes the ground around it, in metres from its middle. The shader has the same numbers. */
export function footReach({ radius, stone }: Pick<Foot, "radius" | "stone">): number
{
    return stone ? radius + 0.18 + Math.min(0.42, 0.55 * radius) : 2.3 * radius + 0.3 + Math.min(0.9, 5 * radius);
}

/** The feet around the eye as RGBA bytes: the offset from the cell's middle, the root of the radius, and the kind. */
export function createFeetMap()
{
    const pixels = new Uint8Array(4 * slots * cellCount * cellCount);
    const cells = new Map<string, { i: number; j: number; feet: Foot[] }>();
    let changed = true;
    let middle = { x: Infinity, z: Infinity };

    const each = (feet: readonly Foot[], visit: (i: number, j: number, foot: Foot) => void) =>
    {
        for (const foot of feet)
        {
            const reach = footReach(foot);
            for (let i = Math.floor((foot.x - reach) / cellSize); i <= (foot.x + reach) / cellSize; i++)
            {
                for (let j = Math.floor((foot.z - reach) / cellSize); j <= (foot.z + reach) / cellSize; j++) {visit(i, j, foot);}
            }
        }
        changed = true;
    };
    const wrap = (i: number) => (i % cellCount + cellCount) % cellCount;
    const byte = (value: number) => Math.round(255 * Math.min(1, Math.max(0, value)));

    return {
        pixels,
        /** Adds feet and returns what takes them away again. */
        add: (feet: readonly Foot[]) =>
        {
            each(feet, (i, j, foot) =>
            {
                const key = i + "," + j;
                const cell = cells.get(key) ?? { i, j, feet: [] };
                cell.feet.push(foot);
                cell.feet.sort((a, b) => b.radius - a.radius);
                cells.set(key, cell);
            });
            return () =>
            {
                each(feet, (i, j, foot) =>
                {
                    const cell = cells.get(i + "," + j);
                    if (!cell) {return;}
                    cell.feet.splice(cell.feet.indexOf(foot), 1);
                    if (!cell.feet.length) {cells.delete(i + "," + j);}
                });
            };
        },
        /** Writes the square around the eye if that is due, and says whether it did. */
        update: (x: number, z: number): boolean =>
        {
            if (Math.max(Math.abs(x - middle.x), Math.abs(z - middle.z)) > step)
            {
                middle = { x, z };
                changed = true;
            }
            if (!changed) {return false;}
            changed = false;
            pixels.fill(0);
            const [left, top] = [middle.x, middle.z].map(at => Math.round(at / cellSize) - cellCount / 2) as [number, number];
            for (const { i, j, feet } of cells.values())
            {
                if (i < left || j < top || i >= left + cellCount || j >= top + cellCount) {continue;}
                const start = 4 * slots * (wrap(i) + wrap(j) * cellCount);
                for (const [slot, { x: footX, z: footZ, radius, stone }] of feet.slice(0, slots).entries())
                {
                    pixels.set([
                        byte((footX - (i + 0.5) * cellSize) / offsetSpan + 0.5),
                        byte((footZ - (j + 0.5) * cellSize) / offsetSpan + 0.5),
                        byte(Math.sqrt(radius / widest)),
                        stone ? 255 : 0,
                    ], start + 4 * slot);
                }
            }
            return true;
        },
    };
}
