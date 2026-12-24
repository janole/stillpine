import type { Material, Scene } from "three/webgpu";
import { BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, Object3D } from "three/webgpu";

import type { Snap } from "./impacts.ts";
import { createRandom } from "./noise.ts";

// Bark flakes and wood splinters from a stem that snaps. Each piece follows a closed curve from
// the break to the ground, so its place depends only on its age; it lies there for a while and then
// shrinks away. Not Jolt bodies: they touch nothing but the ground.

const gravity = 9.81;
const perBreak = 16;
const most = 160;
const lifetime = 25;
const fading = 3;

/** One piece's flight, with its landing worked out at the start. */
export interface Splinter
{
    start: number;
    from: readonly [number, number, number];
    velocity: readonly [number, number, number];
    /** Seconds until it lands. */
    lands: number;
    spin: readonly [number, number, number];
    size: readonly [number, number, number];
    bark: boolean;
}

/** The pieces one break throws, seeded by its change. */
export function splinterBurst(snap: Snap, time: number, height: (x: number, z: number) => number): Splinter[]
{
    const random = createRandom(9203 + 7919 * snap.index);
    const thrown = 0.8 + 0.22 * Math.min(12, snap.speed);
    return Array.from({ length: perBreak }, (_, i) =>
    {
        const bark = i % 5 < 2;
        const turn = random() * 2 * Math.PI;
        const out = thrown * (0.2 + 0.8 * random());
        const velocity = [
            snap.dx * thrown * 0.7 + Math.cos(turn) * out,
            1 + 2.2 * random(),
            snap.dz * thrown * 0.7 + Math.sin(turn) * out,
        ] as const;
        const from = [snap.x + Math.cos(turn) * snap.radius, snap.y + 0.1 * random(), snap.z + Math.sin(turn) * snap.radius] as const;
        let lands = 0;
        // Air drag is left out: they are down within a second.
        while (lands < 3)
        {
            lands += 1 / 60;
            const y = from[1] + velocity[1] * lands - gravity / 2 * lands ** 2;
            if (y <= height(from[0] + velocity[0] * lands, from[2] + velocity[2] * lands) + 0.008) {break;}
        }
        const length = 0.02 + 0.05 * random();
        const size = bark ? [length * 0.7, 0.004, length * 0.6] as const : [length * 1.5, 0.006, 0.005 + 0.007 * random()] as const;
        return { start: time, from, velocity, lands, spin: [9 * (random() - 0.5), 14 * (random() - 0.5), 9 * (random() - 0.5)] as const, size, bark };
    });
}

/** Where a piece is `age` seconds after the break, how it is turned and how much of it is left. */
export function splinterAt({ from, velocity, lands, spin }: Splinter, age: number)
{
    const t = Math.min(Math.max(age, 0), lands);
    const down = age >= lands;
    return {
        position: [from[0] + velocity[0] * t, from[1] + velocity[1] * t - gravity / 2 * t ** 2, from[2] + velocity[2] * t] as const,
        // It ends up lying flat.
        rotation: [down ? 0 : spin[0] * (lands - t), spin[1] * t, down ? 0 : spin[2] * (lands - t)] as const,
        scale: Math.min(1, Math.max(0, (lifetime - age) / fading)),
    };
}

/** A box with the attributes of the cut wood's other shapes, so it shares their shader. */
function chip(): BufferGeometry
{
    const corners = [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-0.7, 1, -0.6], [0.8, 1, -0.7], [0.6, 1, 0.8], [-0.8, 1, 0.5]].map(corner => corner.map(value => value / 2));
    const geometry = new BufferGeometry();
    const faces = [4, 6, 5, 4, 7, 6, 0, 1, 2, 0, 2, 3, 0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3, 3, 6, 7, 3, 7, 0, 0, 7, 4];
    geometry.setAttribute("position", new Float32BufferAttribute(faces.flatMap(i => corners[i] ?? []), 3));
    geometry.setAttribute("color", new Float32BufferAttribute(faces.flatMap(() => [1, 1, 1]), 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(faces.flatMap(() => [0, 0]), 2));
    geometry.computeVertexNormals();
    return geometry;
}

/** Throws and draws the pieces of the most recent breaks. */
export function createSplinters(scene: Scene, material: Material, height: (x: number, z: number) => number)
{
    let pieces: Splinter[] = [];
    let resting = false;
    const mesh = new InstancedMesh(chip(), material, most);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const transform = new Object3D();
    const tones = { bark: new Color(0x5d4433), wood: new Color(0xd3ab74) };
    // One piece of no size from the start, so the first break does not wait for a shader.
    transform.scale.setScalar(0);
    transform.updateMatrix();
    mesh.setMatrixAt(0, transform.matrix);
    mesh.setColorAt(0, tones.wood);
    mesh.count = 1;
    scene.add(mesh);
    return {
        burst: (snap: Snap, time: number) =>
        {
            pieces = [...pieces, ...splinterBurst(snap, time, height)].slice(-most);
            resting = false;
        },
        update: (time: number) =>
        {
            if (!pieces.length) {return;}
            const left = pieces.filter(({ start }) => time >= start && time - start < lifetime);
            // Nothing to do while all of them just lie there.
            const settled = left.every(({ start, lands }) => time - start > lands && time - start < lifetime - fading);
            if (settled && resting && left.length === pieces.length) {return;}
            resting = settled;
            pieces = left;
            for (const [i, piece] of pieces.entries())
            {
                const { position, rotation, scale } = splinterAt(piece, time - piece.start);
                transform.position.set(...position);
                transform.rotation.set(...rotation);
                transform.scale.set(...piece.size).multiplyScalar(scale);
                transform.updateMatrix();
                mesh.setMatrixAt(i, transform.matrix);
                mesh.setColorAt(i, piece.bark ? tones.bark : tones.wood);
            }
            if (!pieces.length)
            {
                transform.scale.setScalar(0);
                transform.updateMatrix();
                mesh.setMatrixAt(0, transform.matrix);
            }
            mesh.count = Math.max(1, pieces.length);
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) {mesh.instanceColor.needsUpdate = true;}
        },
    };
}
