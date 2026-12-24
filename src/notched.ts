import type { BufferGeometry, InstancedMesh, Material, Scene } from "three/webgpu";
import { Color, Matrix4 } from "three/webgpu";

import type { Edits, Notch } from "./edits.ts";
import { discard, instanced } from "./instances.ts";
import { createRandom } from "./noise.ts";
import { notchedShape } from "./notch-shape.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { horizon } from "./world-tile.ts";

// The trees of one stand that an axe has notched. Each has a mesh of its own instead of its place
// in the shared ones, rebuilt with every blow. The crown keeps the shared shape. Everything uses the
// stand's materials.

interface Tree
{
    id: string;
    x: number;
    y: number;
    z: number;
    turn: number;
    size: TreeSpot;
    rise: number;
    matrix: Matrix4;
    tint: Color;
    phase: number;
}

interface Dress
{
    wood: Material;
    foliage: { current: () => Material; dress: (crown: InstancedMesh) => void; undress: (crown: InstancedMesh) => void };
    cutWood: Material;
}

/** Draws a stand's notched trees. `leans` names those drawn elsewhere because they are leaning now. */
export function createNotched({ scene, edits }: { scene: Scene; edits: Edits }, full: { wood: BufferGeometry; foliage: BufferGeometry }, radius: number, trees: readonly Tree[],
    { wood, foliage, cutWood }: Dress, leafTint: (tree: Tree, colour: Color) => Color, leans: (id: string) => boolean)
{
    const drawn = new Map<string, { tree: Tree; notch: Notch; stem: InstancedMesh[]; crown: InstancedMesh }>();
    const add = (mesh: InstancedMesh): InstancedMesh =>
    {
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    };
    const fell = (stem: readonly InstancedMesh[]) =>
    {
        for (const mesh of stem)
        {
            scene.remove(mesh);
            discard(mesh);
        }
    };
    const carve = (tree: Tree, notch: Notch): InstancedMesh[] =>
    {
        const { turn, size, rise, x, y, z, tint } = tree;
        const marks = notch.marks.map(({ height, side, hits }) => ({ height, hits, angle: side * Math.PI / 180 + turn }));
        const { bark, cut } = notchedShape(full.wood, { width: size.radius / radius, rise }, marks, size.radius, createRandom(6007 + 7919 * notch.index));
        const place = { matrices: Float32Array.from(new Matrix4().makeRotationY(turn).setPosition(x, y, z).elements), colours: Float32Array.from(tint.toArray()) };
        return [add(instanced(bark, wood, place)), add(instanced(cut, cutWood, { ...place, matrices: place.matrices.slice(), colours: place.colours.slice() }))];
    };
    const remove = (id: string) =>
    {
        const entry = drawn.get(id);
        if (!entry) {return;}
        fell(entry.stem);
        foliage.undress(entry.crown);
        scene.remove(entry.crown);
        entry.crown.dispose();
        drawn.delete(id);
    };
    /** Follows the change log, rebuilding only what was struck. */
    const sync = () =>
    {
        for (const tree of trees)
        {
            const notch = edits.of(tree.id);
            const entry = drawn.get(tree.id);
            if (notch?.kind !== "notch" || leans(tree.id))
            {
                remove(tree.id);
                continue;
            }
            if (entry?.notch === notch) {continue;}
            const stem = carve(tree, notch);
            if (entry)
            {
                fell(entry.stem);
                Object.assign(entry, { notch, stem });
                continue;
            }
            const crown = instanced(full.foliage, foliage.current(), { matrices: Float32Array.from(tree.matrix.elements), colours: Float32Array.from(leafTint(tree, new Color()).toArray()) });
            foliage.dress(crown);
            drawn.set(tree.id, { tree, notch, stem, crown: add(crown) });
        }
    };
    sync();
    return {
        sync,
        /** Gives the crowns their colour again after the season changed. */
        recolour: () =>
        {
            for (const { tree, crown } of drawn.values())
            {
                crown.setColorAt(0, leafTint(tree, new Color()));
                if (crown.instanceColor) {crown.instanceColor.needsUpdate = true;}
            }
        },
        /** Hides what the haze hides anyway. */
        show: (x: number, z: number) =>
        {
            for (const { tree, stem, crown } of drawn.values())
            {
                crown.visible = (tree.x - x) ** 2 + (tree.z - z) ** 2 < (horizon + 5) ** 2;
                for (const mesh of stem) {mesh.visible = crown.visible;}
            }
        },
        dispose: () => { for (const id of [...drawn.keys()]) {remove(id);} },
    };
}
