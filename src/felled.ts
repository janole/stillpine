import type { BufferAttribute, BufferGeometry, InstancedMesh, Material, Scene } from "three/webgpu";
import { Color, Matrix4, Quaternion, Vector3 } from "three/webgpu";

import type { Edits, Fell } from "./edits.ts";
import { felledShape } from "./felled-shape.ts";
import type { FellingFrame } from "./felling.ts";
import { discard, instanced } from "./instances.ts";
import { createRandom } from "./noise.ts";
import { partingHeight } from "./notch.ts";
import { notchedShape } from "./notch-shape.ts";
import { restingStem } from "./stem.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { horizon } from "./world-tile.ts";

// The trees of one stand that the axe brought down. Each has meshes of its own: the stump with its
// hewn and torn wood, and the trunk and crown that fall and lie. Branches and leaves that would
// reach into the ground are pressed flat on it, again in every frame while the tree moves.
// Everything uses the stand's materials.

interface Tree
{
    id: string;
    x: number;
    y: number;
    z: number;
    turn: number;
    size: TreeSpot;
    rise: number;
    tint: Color;
    phase: number;
}

interface Dress
{
    wood: Material;
    foliage: { current: () => Material; dress: (crown: InstancedMesh) => void; undress: (crown: InstancedMesh) => void };
    cutWood: Material;
}

/** Vertices that give way to the ground, and where they are without it. */
interface Boughs
{
    geometry: BufferGeometry;
    grown: Float32Array;
    from: number;
}

interface Lying
{
    tree: Tree;
    index: number;
    height: number;
    edit: Fell;
    stump: InstancedMesh[];
    trunk: InstancedMesh[];
    crown: InstancedMesh;
    boughs: Boughs[];
    moving: boolean;
    ground: (x: number, z: number) => number;
}

// The ground under a crown, sampled once per metre.
function groundAround(height: (x: number, z: number) => number)
{
    const known = new Map<number, number>();
    const corner = (i: number, j: number) =>
    {
        const key = i * 65536 + j;
        let y = known.get(key);
        if (y === undefined)
        {
            y = height(i, j);
            known.set(key, y);
        }
        return y;
    };
    return (x: number, z: number) =>
    {
        const [i, j] = [Math.floor(x), Math.floor(z)];
        const [u, v] = [x - i, z - j];
        return (corner(i, j) * (1 - u) + corner(i + 1, j) * u) * (1 - v) + (corner(i, j + 1) * (1 - u) + corner(i + 1, j + 1) * u) * v;
    };
}

/** Draws a stand's felled trees. `leafTint` gives a crown its seasonal colour. */
export function createFelled({ scene, edits, height }: { scene: Scene; edits: Edits; height: (x: number, z: number) => number }, full: { wood: BufferGeometry; foliage: BufferGeometry }, radius: number,
    trees: readonly Tree[], { wood, foliage, cutWood }: Dress, leafTint: (tree: Tree, colour: Color) => Color)
{
    const drawn = new Map<string, Lying>();
    const add = (mesh: InstancedMesh): InstancedMesh =>
    {
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    };

    const pose = (entry: Lying, position: Vector3, rotation: Quaternion) =>
    {
        const { height: stump, trunk, crown, boughs, index, ground } = entry;
        const matrix = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(position).multiply(new Matrix4().makeTranslation(0, -stump, 0));
        const e = matrix.elements;
        for (const { geometry, grown, from } of boughs)
        {
            const attribute = geometry.getAttribute("position") as BufferAttribute;
            const array = attribute.array as Float32Array;
            for (let i = 3 * from; i < grown.length; i += 3)
            {
                const [x, y, z] = [grown[i] ?? 0, grown[i + 1] ?? 0, grown[i + 2] ?? 0];
                const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
                const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
                const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
                // Pressed boughs lie in layers rather than in one plane.
                const lift = Math.max(0, ground(wx, wz) + 0.03 + 0.012 * ((i * 7 + index) % 13) - wy);
                // Straight up in the tree's own frame.
                array[i] = x + e[1] * lift;
                array[i + 1] = y + e[5] * lift;
                array[i + 2] = z + e[9] * lift;
            }
            attribute.needsUpdate = true;
        }
        for (const mesh of [...trunk, crown])
        {
            mesh.setMatrixAt(0, matrix);
            mesh.instanceMatrix.needsUpdate = true;
        }
    };
    const rest = (entry: Lying) =>
    {
        const { tree, edit, trunk, crown } = entry;
        const { base, rotation } = restingStem(edit, tree, tree.size, height, edit.height);
        pose(entry, new Vector3(...base), rotation);
        entry.moving = false;
        for (const mesh of [...trunk, crown])
        {
            mesh.geometry.computeBoundingSphere();
            mesh.computeBoundingSphere();
            mesh.frustumCulled = true;
        }
    };

    const build = (tree: Tree, edit: Fell): Lying =>
    {
        const { turn, size, rise, x, y, z, tint } = tree;
        const cuts = edits.marks(tree.id);
        const { index } = edits.list().find(({ kind, target }) => kind === "notch" && target === tree.id) ?? edit;
        const marks = cuts.map(({ height: at, side, hits }) => ({ height: at, hits, angle: side * Math.PI / 180 + turn }));
        const scale = { width: size.radius / radius, rise };
        // The same random numbers as while it stood, so nothing about its notches changes.
        const notched = notchedShape(full.wood, scale, marks, size.radius, createRandom(6007 + 7919 * index));
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        // From the turned tree back to the sides the log names.
        const parting = (px: number, pz: number) => partingHeight(cuts, size.radius, px * c + pz * s, pz * c - px * s);
        const { foot, top, limbs } = felledShape(notched, size.radius, parting, createRandom(7013 + 7919 * index));
        notched.bark.dispose();
        notched.cut.dispose();
        const place = (colour: Color) => ({ matrices: Float32Array.from(new Matrix4().makeRotationY(turn).setPosition(x, y, z).elements), colours: Float32Array.from(colour.toArray()) });
        const leaves = full.foliage.clone().scale(scale.width, rise, scale.width);
        const crown = instanced(leaves, foliage.current(), place(leafTint(tree, new Color())));
        foliage.dress(crown);
        return {
            tree, edit, index, height: edit.height,
            stump: [add(instanced(foot.bark, wood, place(tint))), add(instanced(foot.wood, cutWood, place(tint)))],
            trunk: [add(instanced(top.bark, wood, place(tint))), add(instanced(top.wood, cutWood, place(tint)))],
            crown: add(crown),
            boughs: [[top.bark, limbs], [leaves, 0]].map(([geometry, from]) =>
            {
                const shape = geometry as BufferGeometry;
                return { geometry: shape, grown: Float32Array.from(shape.getAttribute("position").array), from: from as number };
            }),
            moving: false,
            ground: groundAround(height),
        };
    };
    const remove = (id: string) =>
    {
        const entry = drawn.get(id);
        if (!entry) {return;}
        foliage.undress(entry.crown);
        for (const mesh of [...entry.stump, ...entry.trunk, entry.crown])
        {
            scene.remove(mesh);
            discard(mesh);
        }
        drawn.delete(id);
    };
    /** Follows the change log. */
    const sync = () =>
    {
        for (const tree of trees)
        {
            const edit = edits.of(tree.id);
            const entry = drawn.get(tree.id);
            if (edit?.kind !== "fell")
            {
                remove(tree.id);
                continue;
            }
            if (entry?.edit === edit) {continue;}
            const next = entry ?? build(tree, edit);
            next.edit = edit;
            drawn.set(tree.id, next);
            if (!edit.falling)
            {
                rest(next);
                continue;
            }
            // Upright on its stump until the body moves it.
            next.moving = true;
            pose(next, new Vector3(tree.x, tree.y + edit.height, tree.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), tree.turn));
            for (const mesh of [...next.trunk, next.crown]) {mesh.frustumCulled = false;}
        }
    };
    sync();
    return {
        sync,
        /** Follows the trees on their way down. */
        move: ({ falling }: FellingFrame) =>
        {
            for (const [id, entry] of drawn)
            {
                const now = entry.moving ? falling.get(id) : undefined;
                if (now) {pose(entry, now.position, now.rotation);}
            }
        },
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
            for (const { tree, stump, trunk, crown } of drawn.values())
            {
                const far = Math.hypot(tree.x - x, tree.z - z);
                for (const mesh of stump) {mesh.visible = far < horizon;}
                for (const mesh of [...trunk, crown]) {mesh.visible = far < horizon + tree.size.height;}
            }
        },
        dispose: () => { for (const id of [...drawn.keys()]) {remove(id);} },
    };
}
