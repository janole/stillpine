import type { Scene } from "three/webgpu";
import { Color, CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3 } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { Terrain } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";

// Stand-in trees for scale and sightlines: tapered trunks with a high, rounded crown for Scots
// pines and a narrower, lighter one for birches, drawn as four instanced meshes. The trees layer
// replaces the shapes; the placement in tree-placement.ts stays.

/** The stand-in trees at the shared footprints. */
export const treesLayer: Layer = {
    name: "trees",
    add: ({ scene, terrain, trees }) =>
    {
        addTrees(scene, terrain, trees);
        return undefined;
    },
};

/** Adds instanced trunk and crown proxies for the given spots. */
function addTrees(scene: Scene, terrain: Terrain, spots: readonly TreeSpot[]): void
{
    const pines = spots.filter(spot => spot.kind === "pine");
    const birches = spots.filter(spot => spot.kind === "birch");

    // Unit trunk from y = 0 to 1, tapering to a third of its base.
    const trunk = new CylinderGeometry(0.35, 1, 1, 8, 1);
    trunk.translate(0, 0.5, 0);
    const crown = new IcosahedronGeometry(1, 1);

    const pineBark = new MeshStandardNodeMaterial({ color: 0x5b4535, roughness: 0.95 });
    const birchBark = new MeshStandardNodeMaterial({ color: 0xcfcbc0, roughness: 0.9 });
    const pineNeedles = new MeshStandardNodeMaterial({ color: 0x2e3b26, roughness: 0.9 });
    const birchLeaves = new MeshStandardNodeMaterial({ color: 0x5d6d3a, roughness: 0.85 });

    // Trunks sink a little so they stand in the ground on a slope.
    const base = (spot: TreeSpot): number => terrain.height(spot.x, spot.z) - 0.3;
    // Trunks stop inside the crown rather than poking out of its top.
    scene.add(instances(trunk, pineBark, pines, spot => [spot.x, base(spot), spot.z, spot.radius, spot.height * 0.85, spot.radius]));
    scene.add(instances(trunk, birchBark, birches, spot => [spot.x, base(spot), spot.z, spot.radius, spot.height * 0.8, spot.radius]));
    scene.add(instances(crown, pineNeedles, pines, spot => [spot.x, base(spot) + spot.height * 0.8, spot.z, spot.height * 0.13, spot.height * 0.14, spot.height * 0.12]));
    scene.add(instances(crown, birchLeaves, birches, spot => [spot.x, base(spot) + spot.height * 0.68, spot.z, spot.height * 0.16, spot.height * 0.3, spot.height * 0.15]));
}

/** One instanced mesh with a position and scale per spot, turned by the spot's rotation. */
function instances(geometry: CylinderGeometry | IcosahedronGeometry, material: MeshStandardNodeMaterial, spots: TreeSpot[], place: (spot: TreeSpot) => [number, number, number, number, number, number]): InstancedMesh
{
    const mesh = new InstancedMesh(geometry, material, spots.length);
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    const up = new Vector3(0, 1, 0);
    const tint = new Color();
    spots.forEach((spot, i) =>
    {
        const [x, y, z, sx, sy, sz] = place(spot);
        rotation.setFromAxisAngle(up, spot.turn);
        mesh.setMatrixAt(i, matrix.compose(position.set(x, y, z), rotation, scale.set(sx, sy, sz)));
        // A small brightness spread per tree, so the stand doesn't read as one colour.
        const shade = 0.85 + 0.3 * ((spot.turn / (2 * Math.PI) * 7) % 1);
        mesh.setColorAt(i, tint.setScalar(shade));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
}
