import type { Circle } from "./terrain.ts";

// Thousands of plants ask about thousands of stones along a large lake.
const cell = 2;
/** The widest root that can ask, in metres. */
const widest = 0.2;

/** The circles that may touch a root at a place, a handful of all of them. */
export function footprintsNear<T extends Circle>(circles: readonly T[]): (x: number, z: number) => readonly T[]
{
    const cells = new Map<string, T[]>();
    for (const circle of circles)
    {
        const reach = circle.radius + widest;
        for (let i = Math.floor((circle.x - reach) / cell); i <= (circle.x + reach) / cell; i++)
        {
            for (let j = Math.floor((circle.z - reach) / cell); j <= (circle.z + reach) / cell; j++)
            {
                const key = i + "," + j;
                const known = cells.get(key);
                if (known) {known.push(circle);}
                else {cells.set(key, [circle]);}
            }
        }
    }
    return (x, z) => cells.get(Math.floor(x / cell) + "," + Math.floor(z / cell)) ?? [];
}
