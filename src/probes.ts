import { bumpMap, color, mx_noise_float, positionLocal, positionWorld, vec3 } from "three/tsl";
import type { Material, Object3D, Scene } from "three/webgpu";
import { BoxGeometry, CircleGeometry, CylinderGeometry, IcosahedronGeometry, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { Terrain } from "./terrain.ts";

// A calibration rig for the daylight, shown with `?on=probes`: a light stone, a rough bark proxy
// and a patch of dark soil, once in open sun on the right shoulder and once on the left under a
// shade board that blocks the sun but not the sky, as a canopy gap does. Both sets sit ahead of
// the bend view, so one frame shows how far the darkest and brightest surfaces stay apart in sun
// and shade at the fixed exposure. The albedos bracket the forest's range.

const along = 23.5;
const boardHeight = 4;

/** Stone, bark and soil in sun and in shade, just ahead of the bend view. */
export const probesLayer: Layer = {
    name: "probes",
    optIn: true,
    add: ({ scene, terrain, conditions }) =>
    {
        const { x, z, yaw } = terrain.roadPoint(along);
        const right = [Math.cos(yaw), -Math.sin(yaw)] as const;
        const forward = [-Math.sin(yaw), -Math.cos(yaw)] as const;
        const at = (across: number, ahead: number): [number, number] => [x + right[0] * across + forward[0] * ahead, z + right[1] * across + forward[1] * ahead];

        addSet(scene, terrain, (across, ahead) => at(across, ahead));
        addSet(scene, terrain, (across, ahead) => at(-across, ahead));

        // The board floats towards the sun from the shaded set, so its shadow falls right on it.
        const [sx, sz] = at(-1, 0);
        const board = new Mesh(new BoxGeometry(3, 0.05, 3), new MeshStandardNodeMaterial({ color: 0x202020, roughness: 1 }));
        conditions.watch(({ daylight: { sun: { direction } } }) =>
        {
            const lift = boardHeight / direction[1];
            board.position.set(sx + direction[0] * lift, terrain.height(sx, sz) + boardHeight, sz + direction[2] * lift);
        });
        board.castShadow = true;
        scene.add(board);
        return undefined;
    },
};

/** One stone, bark proxy and soil patch in a row across the road, outwards from its middle. */
function addSet(scene: Scene, terrain: Terrain, at: (across: number, ahead: number) => [number, number]): void
{
    const place = (object: Object3D, across: number, ahead: number, lift: number): void =>
    {
        const [px, pz] = at(across, ahead);
        object.position.set(px, terrain.height(px, pz) + lift, pz);
        object.castShadow = true;
        object.receiveShadow = true;
        scene.add(object);
    };

    const stone = new IcosahedronGeometry(0.2, 3);
    stone.scale(1.2, 0.8, 1);
    place(new Mesh(stone, stoneMaterial()), 0.45, 0, 0.1);
    place(new Mesh(new CylinderGeometry(0.14, 0.17, 0.9, 24), barkMaterial()), 1, 0.15, 0.42);
    const soil = new Mesh(new CircleGeometry(0.32, 32), soilMaterial());
    soil.rotation.x = -Math.PI / 2;
    place(soil, 1.6, 0, 0.03);
}

// Light granite, about half the light reflected, with a faint grain.
function stoneMaterial(): Material
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.85 });
    material.colorNode = color(0.5, 0.49, 0.46).mul(mx_noise_float(positionWorld.mul(9)).mul(0.08).add(0.96));
    return material;
}

// Dark pine bark in deep vertical furrows: a tenth of the light, ridges standing out from cracks.
function barkMaterial(): Material
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const furrows = mx_noise_float(positionLocal.mul(vec3(14, 2.5, 14))).abs();
    material.colorNode = color(0.13, 0.095, 0.07).mul(furrows.mul(0.7).add(0.55));
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- three's nodes are typed apart from their classes.
    material.normalNode = bumpMap(furrows.mul(0.6));
    return material;
}

// Damp humus, the darkest surface on the floor.
function soilMaterial(): Material
{
    const material = new MeshStandardNodeMaterial({ roughness: 1 });
    material.colorNode = color(0.035, 0.028, 0.02).mul(mx_noise_float(positionWorld.mul(6)).mul(0.25).add(1));
    return material;
}
