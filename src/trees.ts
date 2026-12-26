import type { BufferGeometry, Material } from "three/webgpu";
import { Color, DoubleSide, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

import { bowAt } from "./bow.ts";
import type { Condition } from "./conditions.ts";
import { createFelled } from "./felled.ts";
import type { FellingFrame } from "./felling.ts";
import { leafMaterial } from "./foliage.ts";
import { trunkSolids } from "./forest-solids.ts";
import type { ImpactFrame } from "./impacts.ts";
import { discard, instanced } from "./instances.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { createRandom } from "./noise.ts";
import { createNotched } from "./notched.ts";
import { createSplinters } from "./splinters.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { dimensions, stemBow, stumpShape, treeShape } from "./tree-shape.ts";
import { barkTexture, sprayTexture } from "./tree-textures.ts";
import { soakedTints, trunkExposure, wetMaterial } from "./wet-surfaces.ts";
import { horizon, span, tileHeight } from "./world-tile.ts";
import { createWreckage } from "./wreckage.ts";

// The foliage stays fixed above two batches of wood. Only repack them when a tree crosses its own detail
// threshold. Keep the decision independent of the direction the walker is looking. The `trunks`
// technique sets the threshold (its near band edge) or draws every trunk simple.

/** The mixed stand at the shared trunk footprints. */
export const treesLayer: Layer = {
    name: "trees",
    add: context =>
    {
        context.solids.push(...trunkSolids(context.trees, context.terrain.height));
        const stands = new Set<ReturnType<typeof stand>>();
        const cutWood = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88 });
        const splinters = createSplinters(context.scene, cutWood, context.terrain.height);
        for (const birch of [false, true])
        {
            const map = barkTexture(birch);
            const wood = new MeshStandardNodeMaterial({ map, bumpMap: map, bumpScale: birch ? 0.002 : 0.012, vertexColors: true, roughness: 0.94 });
            wetMaterial(context.wetness, wood, soakedTints[birch ? "birch" : "pine"], 0.5, trunkExposure());
            const foliage = crownLeaves(context, birch);
            for (const young of [false, true])
            {
                const spots = context.trees.filter(tree => (tree.kind === "birch") === birch && tree.young === young);
                const variants = young ? 2 : 4;
                for (let i = 0; i < variants; i++)
                {
                    const group = spots.filter((_, index) => index % variants === i);
                    const seed = context.terrain.seed + 31 * i;
                    const full = treeShape(birch, young, seed, true);
                    const simple = treeShape(birch, young, seed, false);
                    const build = (trees: TreeSpot[], height: LayerContext["terrain"]["height"]) =>
                        stand(context, trees, { birch, young, seed, full, simple }, { wood, foliage, cutWood }, height);
                    stands.add(build(group, context.terrain.height));
                    context.tiles.push(({ tile, grid, trees }) =>
                    {
                        if (!grid || Math.abs(Math.floor(tile.x / span) + 3 * Math.floor(tile.z / span)) % variants !== i) {return undefined;}
                        const batch = trees.filter(t => (t.kind === "birch") === birch && t.young === young);
                        if (!batch.length) {return undefined;}
                        const { positions } = grid;
                        const added = build(batch, (x, z) => tileHeight(tile, positions, x, z));
                        stands.add(added);
                        return () =>
                        {
                            stands.delete(added);
                            added.dispose();
                        };
                    });
                }
            }
        }
        const { fx, edits } = context;
        edits.offer(function* () { for (const { spots } of stands) {yield* spots;} });
        edits.watch(changed => { for (const batch of stands) {batch.edit(changed);} });
        let moving = false;
        let eye: readonly [number, number, number] | undefined;
        const refresh = (): void =>
        {
            if (!eye) {return;}
            const reach = fx.option("trunks") === "detailed" ? fx.band("trunks").near ?? 0 : -Infinity;
            for (const batch of stands) { batch.update(eye[0], eye[2], reach); }
        };
        fx.watch("trunks", refresh);
        return frame =>
        {
            eye = frame.eye;
            const { impacts, felling, time } = frame;
            // Once more after the last stem has come to rest.
            const moves = !!impacts && impacts.leaning.size + impacts.falling.size > 0;
            if (impacts && (moves || moving)) {for (const batch of stands) {batch.move(impacts);}}
            moving = moves;
            if (felling?.falling.size) {for (const batch of stands) {batch.fall(felling);}}
            for (const snap of impacts?.snaps ?? []) {splinters.burst(snap, time);}
            splinters.update(time);
            refresh();
        };
    },
};

type Leaves = ReturnType<typeof leafMaterial>;

/** Keeps the crowns in the leaves of the lighting condition. Undress a crown before disposing it. */
function crownLeaves({ conditions, palette }: LayerContext, birch: boolean)
{
    const look = { map: sprayTexture(birch), vertexColors: true, side: DoubleSide, alphaTest: 0.32 };
    // Linear multipliers on the seeded sprays. Retain the lighter birch tips.
    const tint = birch ? new Color(0.58, 0.62, 1.65) : new Color(0.52, 0.61, 1.39);
    const made = new Map<string, Leaves>();
    const leavesFor = ({ name, daylight }: Condition): Leaves =>
    {
        const known = made.get(name);
        if (known) {return known;}
        const leaves = leafMaterial(look, daylight.sun, daylight.leaves);
        palette.tint(leaves.color, birch ? "birch" : "pine", new Color(), tint);
        made.set(name, leaves);
        return leaves;
    };
    const crowns = new Set<InstancedMesh>();
    conditions.watch(condition =>
    {
        const leaves = leavesFor(condition);
        for (const crown of crowns) {crown.material = leaves;}
    });
    return {
        current: () => leavesFor(conditions.current()),
        dress: (crown: InstancedMesh) => { crowns.add(crown); },
        undress: (crown: InstancedMesh) => { crowns.delete(crown); },
    };
}

interface Prototype
{
    birch: boolean;
    young: boolean;
    seed: number;
    full: ReturnType<typeof treeShape>;
    simple: ReturnType<typeof treeShape>;
}

interface Dress
{
    wood: MeshStandardNodeMaterial;
    foliage: ReturnType<typeof crownLeaves>;
    cutWood: Material;
}

function stand({ scene, palette, edits, terrain, curves }: LayerContext, spots: TreeSpot[], { birch, young, seed, full, simple }: Prototype,
    { wood, foliage, cutWood }: Dress, ground: LayerContext["terrain"]["height"])
{
    const { height, radius } = dimensions(birch, young);
    const trees = spots.map(spot =>
    {
        const { id, x, z, turn } = spot;
        const width = spot.radius / radius;
        const matrix = new Matrix4().makeRotationY(turn);
        matrix.scale(new Vector3(width, spot.height / height, width));
        matrix.setPosition(x, ground(x, z), z);
        const tint = new Color().setScalar(0.82 + 0.36 * ((turn * 7) % 1));
        return { id, x, y: ground(x, z), z, turn, size: spot, rise: spot.height / height, matrix, tint, phase: turn / (2 * Math.PI), jitter: 8 * Math.sin(turn), near: undefined as boolean | undefined };
    });

    const bow = stemBow(seed);
    for (const { id, size, rise } of trees)
    {
        curves.set(id, y =>
        {
            const [x, z] = bowAt(bow, y / rise, height);
            return [x * size.radius / radius, z * size.radius / radius];
        });
    }

    const leafTint = (tree: { tint: Color; phase: number }, colour: Color) =>
    {
        const { tint, phase } = tree;
        colour.copy(tint);
        if (!birch) {return colour;}
        if (season === "autumn")
        {
            colour.r *= 0.26 + 1.04 * phase;
            colour.g *= 1.25 - 0.55 * phase;
        }
        if (season === "spring") {colour.r *= 0.72 + 0.56 * phase;}
        return colour;
    };
    let season: string | undefined;
    const wreckage = young ? createWreckage({ scene, edits, height: terrain.height }, { birch, seed, full }, trees, { wood, foliage, cutWood }, leafTint) : undefined;
    const stands = ({ id }: { id: string }) => !edits.of(id) && !wreckage?.leans(id);
    let standing = trees.filter(stands);
    const notched = createNotched({ scene, edits }, full, radius, trees, { wood, foliage, cutWood }, leafTint, id => !!wreckage?.leans(id));
    const felled = createFelled({ scene, edits, height: terrain.height }, full, radius, trees, { wood, foliage, cutWood }, leafTint);

    function batch(geometry: BufferGeometry, material: MeshStandardNodeMaterial | Leaves)
    {
        const mesh = new InstancedMesh(geometry, material, spots.length);
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        const pack = (detailed?: boolean) =>
        {
            let count = 0;
            for (const tree of standing)
            {
                if (detailed !== undefined && tree.near !== detailed) {continue;}
                mesh.setMatrixAt(count, tree.matrix);
                mesh.setColorAt(count, tree.tint);
                count++;
            }
            mesh.count = count;
            mesh.visible = count > 0;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) {mesh.instanceColor.needsUpdate = true;}
            mesh.computeBoundingSphere();
        };
        return { mesh, pack };
    }

    let unwatch: (() => void) | undefined;
    const canopy = batch(full.foliage, foliage.current());
    foliage.dress(canopy.mesh);
    canopy.pack();
    if (birch)
    {
        unwatch = palette.watch((_, next) =>
        {
            if (season === next) {return;}
            season = next;
            recolour();
            notched.recolour();
            felled.recolour();
            wreckage?.rebuild();
        });
    }
    // The seeded turn stays with each crown as its trunk changes detail.
    function recolour()
    {
        const colour = new Color();
        standing.forEach((tree, index) => { canopy.mesh.setColorAt(index, leafTint(tree, colour)); });
        if (canopy.mesh.instanceColor) {canopy.mesh.instanceColor.needsUpdate = true;}
    }
    const near = batch(full.wood, wood);
    const far = batch(simple.wood, wood);

    // Few enough to be meshes of their own, each splintered by its change's own random numbers.
    let stumps: { mesh: InstancedMesh; x: number; z: number }[] = [];
    const uproot = () =>
    {
        for (const { mesh } of stumps)
        {
            scene.remove(mesh);
            discard(mesh);
        }
    };
    const raiseStumps = () =>
    {
        uproot();
        stumps = trees.flatMap(({ id, x, z, turn, rise, matrix, tint }) =>
        {
            const edit = edits.of(id);
            if (edit?.kind !== "cut") {return [];}
            const shape = stumpShape(birch, young, seed, edit.height / rise, edit.side * Math.PI / 180 + turn, createRandom(terrain.seed + 1701 + 7919 * edit.index));
            const place = { matrices: Float32Array.from(matrix.elements), colours: Float32Array.from(tint.toArray()) };
            return [instanced(shape.wood, wood, place), instanced(shape.face, cutWood, place)].map(mesh =>
            {
                mesh.castShadow = mesh.receiveShadow = true;
                scene.add(mesh);
                return { mesh, x, z };
            });
        });
    };
    raiseStumps();
    const repack = () =>
    {
        standing = trees.filter(stands);
        canopy.pack();
        recolour();
        near.pack(true);
        far.pack(false);
        notched.sync();
        felled.sync();
    };
    const edit = (changed: ReadonlySet<string>) =>
    {
        if (!trees.some(({ id }) => changed.has(id))) {return;}
        repack();
        if (stumps.length || trees.some(({ id }) => changed.has(id) && edits.of(id)?.kind === "cut")) {raiseStumps();}
        wreckage?.rebuild();
    };
    const move = (impacts: ImpactFrame) => { if (wreckage?.move(impacts)) {repack();} };
    const update = (x: number, z: number, reach: number) =>
    {
        for (const { mesh, x: atX, z: atZ } of stumps) {mesh.visible = (atX - x) ** 2 + (atZ - z) ** 2 < horizon ** 2;}
        wreckage?.show(x, z);
        notched.show(x, z);
        felled.show(x, z);
        const sphere = canopy.mesh.boundingSphere;
        canopy.mesh.visible = !sphere || (sphere.center.x - x) ** 2 + (sphere.center.z - z) ** 2 < (sphere.radius + horizon) ** 2;
        canopy.mesh.visible &&= canopy.mesh.count > 0;
        near.mesh.visible = canopy.mesh.visible && near.mesh.count > 0;
        far.mesh.visible = canopy.mesh.visible && far.mesh.count > 0;
        if (!canopy.mesh.visible) {return;}
        let changed = false;
        for (const tree of standing)
        {
            const detailed = (tree.x - x) ** 2 + (tree.z - z) ** 2 < Math.max(0, reach + tree.jitter) ** 2 && reach > 0;
            if (tree.near !== detailed)
            {
                tree.near = detailed;
                changed = true;
            }
        }
        if (changed) { near.pack(true); far.pack(false); }
    };
    const fall = (felling: FellingFrame) => { felled.move(felling); };
    return { spots, update, edit, move, fall, dispose: () =>
    {
        uproot();
        wreckage?.dispose();
        notched.dispose();
        felled.dispose();
        for (const { id } of trees) {curves.delete(id);}
        unwatch?.();
        foliage.undress(canopy.mesh);
        for (const { mesh } of [near, far, canopy])
        {
            scene.remove(mesh);
            mesh.dispose();
        }
    } };
}
