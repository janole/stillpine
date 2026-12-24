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
    const groups = new Set<readonly Trunk[]>();
    const standing: Trunk[] = [];
    const stands = ({ id }: Trunk) =>
    {
        const kind = id === undefined ? undefined : edits.of(id)?.kind;
        return kind !== "break" && kind !== "bend";
    };
    const refill = () =>
    {
        standing.length = 0;
        for (const group of groups) {for (const trunk of group) {if (stands(trunk)) {standing.push(trunk);}}}
    };
    edits.watch(refill);
    return {
        standing,
        add: trunks =>
        {
            groups.add(trunks);
            refill();
            return () =>
            {
                groups.delete(trunks);
                refill();
            };
        },
    };
}
