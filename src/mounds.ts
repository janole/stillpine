import type { BufferGeometry, Material } from "three/webgpu";
import { Color, InstancedMesh, Object3D, Vector3 } from "three/webgpu";

import { createNoise2, smoothstep } from "./noise.ts";
import { radial, Surface } from "./surface.ts";
import type { TreeSpot } from "./tree-placement.ts";

// The litter heaped about the trunks near the eye, which covers the line where the roots enter the
// ground. The mounds are only drawn; feet, wheels and plants keep to the ground beneath them.

/** The trunk radius the shape is made for. */
const nominal = 0.24;
/** A sapling raises nothing. */
const thinnest = 0.08;
/** Metres from the eye between which a mound sinks into the ground. */
const reach = [30, 40] as const;
/** Metres the eye moves before the mounds are chosen again. */
const stride = 2;
/** Far more than stand within reach, also where the north road closes in. */
const most = 1024;
const sides = 32;
// Distance from the middle of the trunk and height, in metres. The rim goes into the ground.
const profile = [[0.16, 0.13], [0.36, 0.125], [0.5, 0.095], [0.64, 0.05], [0.8, 0], [0.98, -0.09]] as const;

/** One uneven ring of litter around a trunk of the nominal radius. */
export function moundShape(seed: number): BufferGeometry
{
    const noise = createNoise2(seed + 733);
    const surface = new Surface();
    const white = new Color(1, 1, 1);
    for (const [ring, [out, height]] of profile.entries())
    {
        for (let i = 0; i <= sides; i++)
        {
            const angle = i % sides / sides * 2 * Math.PI;
            const [x, z] = [Math.cos(angle), Math.sin(angle)];
            const wide = out * (1 + (ring ? 0.17 : 0) * noise(1.4 * x, 1.4 * z));
            const lift = ring && ring < profile.length - 1 ? 0.025 * noise(7 * wide * x + 40, 7 * wide * z) : 0;
            const j = surface.positions.length / 3;
            surface.vertex(radial(angle, wide, height + lift), white, 0, 0);
            if (i === sides) {surface.seams.push([j - sides, j]);}
            if (ring && i < sides)
            {
                const k = j - sides - 1;
                surface.indices.push(k, k + 1, j, k + 1, j + 1, j);
            }
        }
    }
    return surface.geometry();
}

type Height = (x: number, z: number) => number;

/** Draws the mounds within reach of the eye in one batch. */
export function createMounds<M extends Material>(seed: number, material: M)
{
    const mesh = new InstancedMesh(moundShape(seed), material, most);
    mesh.receiveShadow = true;
    // Always about the eye.
    mesh.frustumCulled = false;
    mesh.count = 0;
    const stands = new Set<{ spots: readonly TreeSpot[]; height: Height }>();
    let last: { x: number; z: number } | undefined;

    const transform = new Object3D();
    const up = new Vector3(0, 1, 0);
    const lean = new Vector3();
    const place = ({ x, z, radius, turn }: TreeSpot, height: Height, sunk: number): void =>
    {
        const size = radius / nominal;
        const wide = 0.7 * size;
        lean.set(height(x - wide, z) - height(x + wide, z), 2 * wide, height(x, z - wide) - height(x, z + wide)).normalize();
        transform.quaternion.setFromUnitVectors(up, lean);
        transform.rotateY(turn);
        transform.position.set(x, height(x, z) - 0.25 * size * sunk, z);
        transform.scale.setScalar(size);
        transform.updateMatrix();
    };
    return {
        mesh,
        /** Adds a stand on the ground it is drawn on and returns what takes it away again. */
        add: (trees: readonly TreeSpot[], height: Height) =>
        {
            const stand = { spots: trees.filter(({ radius }) => radius > thinnest), height };
            stands.add(stand);
            last = undefined;
            return () =>
            {
                stands.delete(stand);
                last = undefined;
            };
        },
        /** Follows the eye. */
        update: (x: number, z: number): void =>
        {
            if (last && Math.max(Math.abs(x - last.x), Math.abs(z - last.z)) < stride) {return;}
            last = { x, z };
            let count = 0;
            for (const { spots, height } of stands)
            {
                for (const spot of spots)
                {
                    const away = Math.hypot(spot.x - x, spot.z - z);
                    if (away >= reach[1] || count >= most) {continue;}
                    place(spot, height, smoothstep(reach[0], reach[1], away));
                    mesh.setMatrixAt(count, transform.matrix);
                    count++;
                }
            }
            mesh.count = count;
            mesh.visible = count > 0;
            mesh.instanceMatrix.needsUpdate = true;
        },
    };
}
