import type { InstancedMesh, Material, MeshStandardNodeMaterial, Scene } from "three/webgpu";
import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three/webgpu";

import type { Break, Edits } from "./edits.ts";
import type { ImpactFrame } from "./impacts.ts";
import { discard, instanced } from "./instances.ts";
import { bendStem, breakHeight, laidLean, pushFrom, restingStem } from "./stem.ts";
import type { Stock, TreeSpot } from "./tree-placement.ts";
import type { treeShape } from "./tree-shape.ts";
import { brokenShape, dimensions } from "./tree-shape.ts";
import { horizon } from "./world-tile.ts";

// The young trees of one stand that gave way to a vehicle. Broken ones share five instanced
// meshes: stump, torn wood, fallen stem, its end and its needles or leaves. Saplings pressed flat
// are bent one by one and merged into one mesh. A stem that is leaning right now has a mesh of
// its own whose vertices follow it. Everything uses the stand's materials, so a break while
// driving compiles no shader.

/** A tree of the stand, with its instance transform and colour. */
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
    wood: MeshStandardNodeMaterial;
    foliage: { current: () => Material; dress: (crown: InstancedMesh) => void; undress: (crown: InstancedMesh) => void };
    cutWood: Material;
}

type Shape = ReturnType<typeof treeShape>;
type Lean = { lean: number; dx: number; dz: number };

// Joined stems have no origin of their own on the ground. This far up, the moss that grows by height keeps off them.
const afloat = 1000;
const lowered = { matrices: Float32Array.from(new Matrix4().makeTranslation(0, -afloat, 0).elements), colours: new Float32Array([1, 1, 1]) };

/** A geometry's vertices bent over, in the tree's own frame. */
function bend(rest: BufferGeometry, bent: BufferGeometry, tall: number, turn: number, { lean, dx, dz }: Lean): void
{
    // The push as the turned tree sees it.
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const direction = [dx * c - dz * s, dx * s + dz * c] as const;
    const heights = rest.getAttribute("position").array;
    for (const name of ["position", "normal"] as const)
    {
        const attribute = bent.getAttribute(name) as BufferAttribute;
        bendStem(rest.getAttribute(name).array, heights, attribute.array as Float32Array, tall, lean, direction, name === "normal");
        attribute.needsUpdate = true;
    }
}

function pliable(rest: BufferGeometry): BufferGeometry
{
    const copy = new BufferGeometry();
    for (const name of ["position", "normal"]) {copy.setAttribute(name, new Float32BufferAttribute(Float32Array.from(rest.getAttribute(name).array), 3));}
    for (const name of ["color", "uv"]) {copy.setAttribute(name, rest.getAttribute(name));}
    copy.setIndex(rest.getIndex());
    return copy;
}

/** Joins bent copies of one shape in world space, raised by `afloat`, their tints worked into the vertex colours. */
function merged(rest: BufferGeometry, trees: readonly { tree: Tree; lean: Lean; tint: Color }[], tall: number): BufferGeometry
{
    const count = rest.getAttribute("position").count;
    const index = rest.getIndex()?.array ?? [];
    const colour = rest.getAttribute("color");
    const uv = rest.getAttribute("uv").array;
    const arrays = { position: new Float32Array(3 * count * trees.length), normal: new Float32Array(3 * count * trees.length), color: new Float32Array(3 * count * trees.length) };
    const coords = new Float32Array(2 * count * trees.length);
    const indices = new Uint32Array(index.length * trees.length);
    const bent = pliable(rest);
    for (const [i, { tree, lean, tint }] of trees.entries())
    {
        bend(rest, bent, tall, tree.turn, lean);
        const placed = bent.clone().applyMatrix4(tree.matrix);
        placed.translate(0, afloat, 0);
        for (const name of ["position", "normal"] as const) {arrays[name].set(placed.getAttribute(name).array, 3 * count * i);}
        for (let j = 0; j < count; j++) {arrays.color.set([colour.getX(j) * tint.r, colour.getY(j) * tint.g, colour.getZ(j) * tint.b], 3 * (count * i + j));}
        coords.set(uv, 2 * count * i);
        for (let j = 0; j < index.length; j++) {indices[index.length * i + j] = (index[j] ?? 0) + count * i;}
    }
    const joined = new BufferGeometry();
    for (const [name, array] of Object.entries(arrays)) {joined.setAttribute(name, new BufferAttribute(array, 3));}
    joined.setAttribute("uv", new BufferAttribute(coords, 2));
    joined.setIndex(new BufferAttribute(indices, 1));
    return joined;
}

/** What the change log and the running impacts make of a stand's young trees. `leafTint` gives a crown its seasonal colour. */
export function createWreckage({ scene, edits, height }: { scene: Scene; edits: Edits; height: (x: number, z: number) => number },
    { stock, seed, full }: { stock: Stock; seed: number; full: Shape }, trees: readonly Tree[], { wood, foliage, cutWood }: Dress, leafTint: (tree: Tree, colour: Color) => Color)
{
    const tall = dimensions(stock).height;
    const cut = breakHeight * tall;
    const known = new Map(trees.map(tree => [tree.id, tree]));
    let shape: ReturnType<typeof brokenShape> | undefined;
    let broken: { tree: Tree; edit: Break }[] = [];
    // The stumps first, then what fell off them.
    let fallen: InstancedMesh[] = [];
    let rest: InstancedMesh[] = [];
    const leaning = new Map<string, { wood: InstancedMesh; leaves: InstancedMesh }>();
    let falling: ImpactFrame["falling"] = new Map();

    const add = (mesh: InstancedMesh): InstancedMesh =>
    {
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    };
    const drop = (meshes: readonly InstancedMesh[]) =>
    {
        for (const mesh of meshes)
        {
            foliage.undress(mesh);
            scene.remove(mesh);
            // The broken shapes are shared by every rebuild.
            if (fallen.includes(mesh) || mesh.userData.shared) {mesh.dispose();}
            else {discard(mesh);}
        }
    };
    const crown = (mesh: InstancedMesh) =>
    {
        foliage.dress(mesh);
        return add(mesh);
    };

    const poseFallen = () =>
    {
        const matrix = new Matrix4();
        const down = new Matrix4().makeTranslation(0, -cut, 0);
        for (const [i, { tree, edit }] of broken.entries())
        {
            const moving = falling.get(tree.id);
            const { base, rotation } = restingStem(edit, tree, tree.size, height);
            matrix.compose(moving?.position ?? new Vector3(...base), moving?.rotation ?? new Quaternion().copy(rotation), new Vector3().setScalar(tree.rise)).multiply(down);
            for (const mesh of fallen) {mesh.setMatrixAt(i, matrix);}
        }
        for (const mesh of fallen)
        {
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
        }
    };

    const rebuild = () =>
    {
        drop([...rest, ...fallen]);
        rest = [];
        fallen = [];
        broken = [];
        const laid: { tree: Tree; lean: Lean }[] = [];
        for (const tree of trees)
        {
            const edit = edits.of(tree.id);
            if (edit?.kind === "break") {broken.push({ tree, edit });}
            if (edit?.kind === "bend" && !leaning.has(tree.id))
            {
                const [dx, dz] = pushFrom(edit.side);
                laid.push({ tree, lean: { lean: laidLean(edit), dx, dz } });
            }
        }
        if (broken.length)
        {
            shape ??= brokenShape(stock, seed, cut);
            const tints = broken.flatMap(({ tree }) => tree.tint.toArray());
            const leaves = broken.flatMap(({ tree }) => leafTint(tree, new Color()).toArray());
            const batch = (geometry: BufferGeometry, material: Material, colours: number[]) =>
            {
                const mesh = instanced(geometry, material, { matrices: Float32Array.from(broken.flatMap(({ tree }) => tree.matrix.elements)), colours: Float32Array.from(colours) });
                mesh.userData.shared = true;
                return mesh;
            };
            rest.push(add(batch(shape.foot.wood, wood, tints)), add(batch(shape.foot.face, cutWood, tints)));
            fallen.push(add(batch(shape.top.wood, wood, tints)), add(batch(shape.top.face, cutWood, tints)), crown(batch(full.foliage, foliage.current(), leaves)));
            poseFallen();
        }
        if (laid.length)
        {
            rest.push(
                add(instanced(merged(full.wood, laid.map(entry => ({ ...entry, tint: entry.tree.tint })), tall), wood, lowered)),
                crown(instanced(merged(full.foliage, laid.map(entry => ({ ...entry, tint: leafTint(entry.tree, new Color()) })), tall), foliage.current(), lowered)));
        }
    };
    rebuild();

    return {
        rebuild,
        /** Whether a tree is drawn here because it is leaning now. */
        leans: (id: string) => leaning.has(id),
        /** Follows the stems that move. True if one began or stopped leaning, so the stand must repack. */
        move: (frame: ImpactFrame): boolean =>
        {
            const fell = broken.some(({ tree }) => falling.has(tree.id) || frame.falling.has(tree.id));
            ({ falling } = frame);
            if (fell) {poseFallen();}
            let changed = false;
            let relaid = false;
            for (const [id, pose] of frame.leaning)
            {
                const tree = known.get(id);
                if (!tree) {continue;}
                let meshes = leaning.get(id);
                if (!meshes)
                {
                    const place = (colour: Color) => ({ matrices: Float32Array.from(tree.matrix.elements), colours: Float32Array.from(colour.toArray()) });
                    meshes = {
                        wood: add(instanced(pliable(full.wood), wood, place(tree.tint))),
                        leaves: crown(instanced(pliable(full.foliage), foliage.current(), place(leafTint(tree, new Color())))),
                    };
                    // Its bounds are those of the upright tree.
                    meshes.wood.frustumCulled = meshes.leaves.frustumCulled = false;
                    leaning.set(id, meshes);
                    changed = true;
                }
                bend(full.wood, meshes.wood.geometry, tall, tree.turn, pose);
                bend(full.foliage, meshes.leaves.geometry, tall, tree.turn, pose);
            }
            for (const [id, meshes] of leaning)
            {
                if (frame.leaning.has(id)) {continue;}
                drop([meshes.wood, meshes.leaves]);
                leaning.delete(id);
                changed = true;
                relaid ||= edits.of(id)?.kind === "bend";
            }
            if (relaid) {rebuild();}
            return changed;
        },
        /** Hides what the haze hides anyway. */
        show: (x: number, z: number) =>
        {
            for (const mesh of [...rest, ...fallen])
            {
                const sphere = mesh.boundingSphere;
                mesh.visible = !sphere || (sphere.center.x - x) ** 2 + (sphere.center.z - z) ** 2 < (sphere.radius + horizon) ** 2;
            }
        },
        dispose: () =>
        {
            drop([...rest, ...fallen, ...[...leaning.values()].flatMap(({ wood: stem, leaves }) => [stem, leaves])]);
            if (shape) {for (const part of [shape.foot, shape.top]) {for (const geometry of [part.wood, part.face]) {geometry.dispose();}}}
        },
    };
}
