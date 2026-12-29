import type { Object3D } from "three/webgpu";
import { BoxGeometry, CapsuleGeometry, ConeGeometry, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, TorusGeometry } from "three/webgpu";

// A stand-in for one sled dog, built from capsules, cones and boxes with joints where a dog has
// them: enough to read its gait, its effort and where it looks. The simulation moves it; this turns
// the distance it ran into strides, a trot that becomes a gallop. To be replaced by a real model.

/** What a dog wears and does, for one frame. */
export interface DogMotion
{
    /** Metres run and the speed, for its stride. */
    travelled: number;
    speed: number;
    /** From 0 to 1, how hard it leans into the harness. */
    effort: number;
    /** Radians its head turns to the left, and how far it lifts it, from 0 to 1. */
    glance: number;
    alert: number;
    /** The scene clock, for standing dogs. */
    time: number;
}

/** The phases of the legs in one stride: front left and right, back left and right. */
const trot = [0, 0.5, 0.5, 0] as const;
const gallop = [0.5, 0.62, 0, 0.1] as const;
const hipHeight = 0.42;
const upperLeg = 0.22;
const lowerLeg = 0.21;

/** Metres in one stride at a speed: more reach as well as a quicker beat. */
export function strideAt(speed: number): number
{
    return 0.75 + 0.17 * Math.min(9, speed);
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Builds a dog facing -z with its paws on y = 0. `phase` keeps it out of step with the others. */
export function createDog(coat: { back: string; belly: string }, phase: number): { group: Group; move: (motion: DogMotion) => void }
{
    const paint = (color: string): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ color, roughness: 0.95 });
    const [back, belly, dark, strap] = [paint(coat.back), paint(coat.belly), paint("#16181a"), paint("#b3261e")];
    const group = new Group();
    const body = new Group();
    group.add(body);
    const part = (parent: Object3D, mesh: Mesh, x: number, y: number, z: number, tilt = 0): Mesh =>
    {
        mesh.position.set(x, y, z);
        mesh.rotation.x = tilt;
        mesh.castShadow = true;
        parent.add(mesh);
        return mesh;
    };
    const joint = (parent: Object3D, x: number, y: number, z: number): Group =>
    {
        const made = new Group();
        made.position.set(x, y, z);
        parent.add(made);
        return made;
    };
    const lying = Math.PI / 2;
    part(body, new Mesh(new CapsuleGeometry(0.115, 0.4, 4, 12), back), 0, 0.5, 0.02, lying);
    part(body, new Mesh(new SphereGeometry(0.135, 14, 10).scale(0.92, 1.1, 1.25), belly), 0, 0.46, -0.17);
    part(body, new Mesh(new TorusGeometry(0.135, 0.018, 6, 18).scale(0.95, 1.12, 1), strap), 0, 0.48, -0.1);
    for (const side of [-1, 1]) {part(body, new Mesh(new BoxGeometry(0.014, 0.03, 0.42), strap), side * 0.112, 0.52, 0.12);}

    const neck = joint(body, 0, 0.56, -0.27);
    part(neck, new Mesh(new CapsuleGeometry(0.075, 0.12, 4, 10), back), 0, 0.05, -0.06, -0.8);
    const head = joint(neck, 0, 0.13, -0.14);
    part(head, new Mesh(new SphereGeometry(0.085, 12, 10), back), 0, 0, 0);
    part(head, new Mesh(new BoxGeometry(0.065, 0.055, 0.12), belly), 0, -0.02, -0.11);
    part(head, new Mesh(new SphereGeometry(0.017, 8, 6), dark), 0, -0.002, -0.172);
    for (const side of [-1, 1]) {part(head, new Mesh(new ConeGeometry(0.034, 0.09, 4), back), side * 0.05, 0.1, 0.015);}

    const tail = joint(body, 0, 0.56, 0.31);
    part(tail, new Mesh(new CapsuleGeometry(0.042, 0.2, 4, 8), back), 0, 0.06, 0.12, 1.1);
    part(tail, new Mesh(new SphereGeometry(0.045, 8, 6), belly), 0, 0.12, 0.24);

    const legs = ([[-0.075, -0.2], [0.075, -0.2], [-0.075, 0.23], [0.075, 0.23]] as const).map(([x, z]) =>
    {
        const hip = joint(body, x, hipHeight, z);
        part(hip, new Mesh(new CapsuleGeometry(z > 0 ? 0.052 : 0.04, upperLeg - 0.05, 3, 8), back), 0, -upperLeg / 2, 0);
        const knee = joint(hip, 0, -upperLeg, 0);
        part(knee, new Mesh(new CapsuleGeometry(0.024, lowerLeg - 0.05, 3, 8), belly), 0, -lowerLeg / 2 + 0.01, 0);
        part(knee, new Mesh(new BoxGeometry(0.052, 0.03, 0.08), belly), 0, -lowerLeg + 0.015, -0.015);
        return { hip, knee, rear: z > 0 };
    });

    let stride = phase;
    let last: number | undefined;
    return {
        group,
        move: ({ travelled, speed, effort, glance, alert, time }) =>
        {
            // A new run starts from 0 again.
            stride += Math.max(0, travelled - (last ?? travelled)) / strideAt(speed);
            last = travelled;
            const going = Math.min(1, speed / 1.2);
            const fast = Math.max(0, Math.min(1, (speed - 4) / 2.5));
            const reach = going * mix(0.42, 0.78, Math.min(1, speed / 8.5));
            for (const [i, { hip, knee, rear }] of legs.entries())
            {
                const turn = 2 * Math.PI * (stride + mix(trot[i] ?? 0, gallop[i] ?? 0, fast));
                // Forward through the air with a bent leg, back along the ground with a straight one.
                hip.rotation.x = Math.sin(turn) * reach - effort * 0.1;
                knee.rotation.x = (rear ? 0.12 : -0.12) * (1 - going) - Math.max(0, Math.cos(turn)) * reach * 1.7;
            }
            const beat = 2 * Math.PI * stride;
            body.position.y = going * mix(0.012 * Math.cos(2 * beat), 0.035 * Math.sin(beat), fast) - 0.03 * effort;
            body.rotation.x = going * fast * 0.07 * Math.cos(beat) - 0.05 * effort;
            // Waiting, it shifts its weight from side to side.
            body.rotation.z = (1 - going) * 0.03 * Math.sin(1.7 * time + 9 * phase);
            neck.rotation.set(-0.45 * effort - 0.15 * going + 0.55 * alert, glance * 0.6, 0);
            head.rotation.set(0.25 * effort - 0.3 * alert, glance * 0.6, 0);
            tail.rotation.set(-0.5 * (1 - going) + 0.35 * going, (1 - 0.8 * going) * 0.45 * Math.sin(7 * time + 5 * phase), 0);
        },
    };
}
