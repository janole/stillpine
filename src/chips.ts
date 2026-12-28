import type { Scene } from "three/webgpu";
import { Color, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3 } from "three/webgpu";

import type { Chip, Heap } from "./chip-burst.ts";
import { chipAt, chipBurst } from "./chip-burst.ts";
import { barkFlake, woodChip } from "./chip-shape.ts";
import type { Edits } from "./edits.ts";
import type { Layer } from "./layer.ts";
import { mostHits, mostMarks } from "./notch.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { drawnHeight } from "./world-tile.ts";

// Wood chips and bark flakes from the axe. A blow that has just gone into the change log throws its
// chips; the blows of a replayed log have theirs on the ground already. They lie there as instances
// near the eye, and above a number the oldest shrink away. The `chips` technique can keep to a few
// that vanish after landing, or none.

/** How the chips are drawn: none, a few that do not stay, or all. */
export type ChipsOption = "off" | "simple" | "full";

/** The most that lie around at once. */
export const mostChips = 3000;
// Room for those that are shrinking away while newer ones already lie.
const capacity = mostChips + 400;
/** Metres from the eye to the tree, over which its chips shrink to nothing: they are under a pixel by then. */
const reach = { full: 28, none: 36 };
const shrinking = 2;
/** Seconds a chip that does not stay lies there, and takes to shrink. */
const passing = { lies: 1.2, shrinks: 0.6 };
// How the replayed blows rank by age. Those struck now are newer than all of them.
const live = 1e12;

const tones = {
    pine: { wood: [new Color(0xb98a56), new Color(0xe9c994)], bark: [new Color(0x4a3529), new Color(0x8a5a40)] },
    birch: { wood: [new Color(0xcdaa78), new Color(0xf0dcb4)], bark: [new Color(0x8b8175), new Color(0xe4dfd3)] },
    spruce: { wood: [new Color(0xc6a676), new Color(0xeed9b0)], bark: [new Color(0x4b4038), new Color(0x7b685a)] },
} as const;

/** One blow's chips. */
interface Blow
{
    x: number;
    z: number;
    chips: readonly { chip: Chip; matrix: Matrix4; tint: Color }[];
    rank: number;
    seconds: number;
    /** When it was struck, while its chips have something left to do; `next` until the coming frame. */
    struck?: number | "next";
    /** How much of its chips is left. */
    size: number;
}

interface Pile
{
    marks: { heap: Heap; blows: Blow[] }[];
}

/** Throws and draws the chips of the trees that `add` names. */
export function createChips(scene: Scene, edits: Edits, height: (x: number, z: number) => number, option: () => ChipsOption)
{
    const trees = new Map<string, TreeSpot>();
    const piles = new Map<string, Pile>();
    const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88 });
    const nothing = new Matrix4().makeScale(0, 0, 0);
    const meshes = [woodChip(), barkFlake()].map(geometry =>
    {
        const mesh = new InstancedMesh(geometry, material, capacity);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        // One chip of no size from the start, so the first blow does not wait for a shader.
        mesh.setMatrixAt(0, nothing);
        mesh.setColorAt(0, new Color());
        mesh.count = 1;
        scene.add(mesh);
        return mesh;
    });
    let strikes = 0;
    let dirty = true;
    let clock = NaN;
    let last = { x: Infinity, z: Infinity };
    let counts = { lying: 0, flying: 0 };

    const burst = (tree: TreeSpot, index: number, m: number, mark: { height: number; side: number }, hit: number, heap: Heap): Blow =>
    {
        const seed = 40009 + 7919 * (index * mostMarks * (mostHits + 1) + m * (mostHits + 1) + hit);
        const chips = chipBurst(tree, height(tree.x, tree.z), mark, hit, seed, heap, height).map(chip =>
        {
            const [dark, light] = tones[tree.kind][chip.bark ? "bark" : "wood"];
            return {
                chip,
                matrix: new Matrix4().compose(new Vector3(...chip.position), chip.rest, new Vector3(...chip.size)),
                tint: dark.clone().lerp(light, chip.bark ? chip.shade : Math.sqrt(chip.shade)),
            };
        });
        return { x: tree.x, z: tree.z, chips, rank: (index * mostMarks + m) * (mostHits + 1) + hit, seconds: Math.max(...chips.map(({ chip }) => chip.seconds)), size: 0 };
    };

    /** Follows the change log. The trees in `changed` have just been struck, so their new chips fly. */
    const sync = (changed?: ReadonlySet<string>) =>
    {
        dirty = true;
        if (option() === "off") {return;}
        const known = new Set<string>();
        for (const edit of edits.list())
        {
            const tree = trees.get(edit.target);
            if (edit.kind !== "notch" || !tree) {continue;}
            known.add(edit.target);
            const pile = piles.get(edit.target) ?? { marks: [] };
            piles.set(edit.target, pile);
            for (const [m, mark] of edit.marks.entries())
            {
                const { heap, blows } = pile.marks[m] ??= { heap: new Map(), blows: [] };
                while (blows.length < mark.hits)
                {
                    const blow = burst(tree, edit.index, m, mark, blows.length + 1, heap);
                    if (changed?.has(edit.target)) {Object.assign(blow, { struck: "next", rank: live + strikes++ });}
                    blows.push(blow);
                }
            }
        }
        for (const id of [...piles.keys()]) {if (!known.has(id)) {piles.delete(id);}}
    };
    edits.watch(sync);

    const nearness = ({ x, z }: Blow, eye: { x: number; z: number }) =>
        Math.min(1, Math.max(0, (reach.none - Math.hypot(x - eye.x, z - eye.z)) / (reach.none - reach.full)));

    /** Writes the chips to be drawn, and says whether any still move. */
    const pack = (blows: readonly { blow: Blow; near: number }[], time: number, passes: boolean): boolean =>
    {
        const used = [0, 0];
        const moved = { position: new Vector3(), quaternion: new Quaternion() };
        const matrix = new Matrix4();
        const scale = new Vector3();
        let moving = false;
        counts = { lying: 0, flying: 0 };
        for (const { blow, near } of blows)
        {
            const age = typeof blow.struck === "number" ? time - blow.struck : Infinity;
            const left = passes ? Math.min(1, Math.max(0, (blow.seconds + passing.lies + passing.shrinks - age) / passing.shrinks)) : blow.size;
            const size = near * left;
            if (size <= 0) {continue;}
            moving ||= age < Infinity;
            for (const [i, { chip, matrix: laid, tint }] of blow.chips.entries())
            {
                if (passes && i % 3) {continue;}
                const kind = chip.bark ? 1 : 0;
                const mesh = meshes[kind];
                const slot = used[kind] ?? 0;
                if (!mesh || slot >= capacity) {continue;}
                if (age < chip.seconds)
                {
                    chipAt(chip, age, moved);
                    matrix.compose(moved.position, moved.quaternion, scale.set(...chip.size).multiplyScalar(size));
                    counts.flying++;
                }
                else
                {
                    matrix.copy(laid);
                    if (size < 1) {matrix.scale(scale.setScalar(size));}
                    counts.lying++;
                }
                mesh.setMatrixAt(slot, matrix);
                mesh.setColorAt(slot, tint);
                used[kind] = slot + 1;
            }
        }
        for (const [kind, mesh] of meshes.entries())
        {
            const count = used[kind] ?? 0;
            if (!count) {mesh.setMatrixAt(0, nothing);}
            mesh.count = Math.max(1, count);
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) {mesh.instanceColor.needsUpdate = true;}
        }
        return moving;
    };

    return {
        /** Takes in trees that are in the scene now, and returns what forgets them. */
        add: (spots: readonly TreeSpot[]) =>
        {
            for (const spot of spots) {trees.set(spot.id, spot);}
            sync();
            return () =>
            {
                for (const { id } of spots) {trees.delete(id);}
                sync();
            };
        },
        /** After the technique changed. */
        sync: () => { sync(); },
        update: (time: number, x: number, z: number) =>
        {
            // While the clock stands still or jumps, nothing can shrink bit by bit.
            const step = time > clock && time < clock + 1 ? (time - clock) / shrinking : 1;
            clock = time;
            const drawn = option();
            for (const mesh of meshes) {mesh.visible = drawn !== "off";}
            if (drawn === "off") {return;}
            if (!dirty && Math.hypot(x - last.x, z - last.z) < 0.5) {return;}
            last = { x, z };
            const passes = drawn === "simple";
            const near = [...piles].filter(([id]) => edits.of(id)).flatMap(([, { marks }]) => marks.flatMap(({ blows }) => blows))
                .map(blow => ({ blow, near: nearness(blow, last) })).sort((a, b) => b.blow.rank - a.blow.rank);
            let room = mostChips;
            let shrinks = false;
            for (const { blow, near: share } of near)
            {
                if (blow.struck === "next") {Object.assign(blow, { struck: time, size: 1 });}
                // Down for good, also when the clock was set back.
                const done = blow.seconds + (passes ? passing.lies + passing.shrinks : 0);
                if (typeof blow.struck === "number" && (time < blow.struck || time > blow.struck + done)) {blow.struck = undefined;}
                if (share > 0) {room -= blow.chips.length;}
                const stays = share > 0 && room >= 0;
                const before = blow.size;
                blow.size = stays ? 1 : Math.max(0, blow.size - (share > 0 ? step : 1));
                shrinks ||= blow.size > 0 && blow.size < 1 || blow.size !== before && !stays;
            }
            dirty = pack(near, time, passes) || shrinks;
        },
        /** For the checks: the chips drawn now. */
        state: () => ({ ...option() === "off" ? { lying: 0, flying: 0 } : counts }),
    };
}

/** Chips around the trees an axe has worked on. */
export const chipsLayer: Layer = {
    name: "chips",
    needsTrees: true,
    add: context =>
    {
        const { scene, edits, terrain, ground, trees, tiles, settings, fx } = context;
        // Without the trees there is nothing to chop.
        if (settings.off.includes("trees")) {return undefined;}
        const chips = createChips(scene, edits, ground ? drawnHeight(terrain, ground.meshHeight) : terrain.height, () => fx.option("chips") as ChipsOption);
        chips.add(trees);
        tiles.push(({ grid, trees: spots }) => grid ? chips.add(spots) : undefined);
        fx.watch("chips", chips.sync);
        context.chips = chips.state;
        return ({ eye: [x, , z], time }) => { chips.update(time, x, z); };
    },
};
