import type { Edits } from "./edits.ts";
import type { Trunk } from "./walker.ts";

// The trunks as circles on the ground, for what looks at them without Jolt: the simple walker,
// getting out of a vehicle, its recovery and the sound of a strike. All of them hold on to the one
// array, so it is refilled in place when a young tree is broken or pressed flat, or comes back.

/** The trunks that stand, and adding a tile's. */
export interface TrunkList
{
    standing: readonly Trunk[];
    /** Adds trunks until the returned release is called. */
    add: (trunks: readonly Trunk[]) => () => void;
}

/** Starts an empty list that follows the change log. */
export function createTrunkList(edits: Pick<Edits, "of" | "watch">): TrunkList
{
    const groups = new Map<readonly Trunk[], number>();
    const standing: Trunk[] = [];
    const stands = ({ id }: Trunk) =>
    {
        const kind = id === undefined ? undefined : edits.of(id)?.kind;
        return kind !== "break" && kind !== "bend";
    };
    // Append just the incoming tile. Remember its visible length so a departure
    // can splice out one range without checking every trunk in the forest.
    const append = (trunks: readonly Trunk[]) =>
    {
        const start = standing.length;
        for (const trunk of trunks) {if (stands(trunk)) {standing.push(trunk);}}
        groups.set(trunks, standing.length - start);
    };
    const refill = () =>
    {
        standing.length = 0;
        for (const group of groups.keys()) {append(group);}
    };
    edits.watch(refill);
    return {
        standing,
        add: trunks =>
        {
            if (!groups.has(trunks)) {append(trunks);}
            return () =>
            {
                let offset = 0;
                for (const [group, count] of groups)
                {
                    if (group === trunks)
                    {
                        standing.splice(offset, count);
                        groups.delete(group);
                        break;
                    }
                    offset += count;
                }
            };
        },
    };
}
