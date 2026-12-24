import { Group, Matrix4, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

import type { AxeFrame } from "./axe.ts";
import { swingTimes } from "./axe.ts";
import { axeShape, edgeReach } from "./axe-shape.ts";
import type { Layer } from "./layer.ts";

// The axe in view (`axe.ts` swings it). It is posed from the camera, except that at the end of a
// blow its edge sits in the thing it met. A camera layer of its own keeps it out of the lake's
// mirror, where it would float without anyone holding it, and it casts no shadow for the same reason.

/** The head's middle, the way from the hands to it and the way the edge looks, seen from the camera. */
export interface Hold
{
    head: Vector3;
    shaft: Vector3;
    edge: Vector3;
}

const hold = (head: readonly [number, number, number], shaft: readonly [number, number, number], edge: readonly [number, number, number]): Hold =>
    ({ head: new Vector3(...head), shaft: new Vector3(...shaft).normalize(), edge: new Vector3(...edge).normalize() });

const ready = hold([0.3, -0.2, -0.66], [-0.12, 0.85, -0.45], [-0.45, -0.3, -0.8]);
const lowered = hold([0.42, -0.95, -0.5], [0.1, 0.9, -0.2], [-0.45, -0.3, -0.8]);
const lifted = hold([0.4, 0.2, -0.5], [0.42, 0.85, 0.3], [-0.45, 0.15, -0.85]);
const through = hold([-0.4, -0.62, -0.75], [-0.7, 0.1, -0.7], [-0.6, -0.75, 0.2]);
const missed = hold([-0.02, -0.3, -0.95], [-0.3, 0.8, -0.5], [-0.55, -0.5, -0.65]);
// The edge stays in the wood for a moment, and springs off what it cannot cut.
const held = 0.13;

const smooth = (t: number): number =>
{
    const u = Math.min(1, Math.max(0, t));
    return u * u * (3 - 2 * u);
};

function between(a: Hold, b: Hold, t: number): Hold
{
    return { head: a.head.clone().lerp(b.head, t), shaft: a.shaft.clone().lerp(b.shaft, t).normalize(), edge: a.edge.clone().lerp(b.edge, t).normalize() };
}

/** How the axe is held `swing` seconds into a blow that ends at `contact`, or goes past if it met nothing. */
export function swingHold(swing: number, contact: Hold | undefined, met: AxeFrame["met"]): Hold
{
    const { up, strike, over } = swingTimes;
    const end = contact ?? missed;
    if (swing < up) {return between(ready, lifted, smooth(swing / up));}
    if (swing < strike) {return between(lifted, end, ((swing - up) / (strike - up)) ** 1.7);}
    if (!contact)
    {
        const past = strike + 0.13;
        return swing < past ? between(end, through, (swing - strike) / (past - strike)) : between(through, ready, smooth((swing - past) / (over - past)));
    }
    const sticks = met === "notch" || met === "ground" ? held : 0.02;
    return between(end, ready, smooth((swing - strike - sticks) / (over - strike - sticks)));
}

/** The axe held by the walker. */
export const axeLayer: Layer = {
    name: "axe",
    add: ({ scene, camera, fx }) =>
    {
        const shape = axeShape();
        const steel = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35 });
        const ash = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62 });
        const axe = new Group();
        for (const [geometry, material] of [[shape.head, steel], [shape.handle, ash]] as const)
        {
            const mesh = new Mesh(geometry, material);
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            mesh.layers.set(1);
            axe.add(mesh);
        }
        camera.layers.enable(1);
        axe.matrixAutoUpdate = false;
        axe.visible = false;
        scene.add(axe);

        const seen = new Matrix4();
        // The hands at the end of a blow, below the view.
        const hands = new Vector3(0.3, -0.85, -0.45);
        /** The end of the blow: the edge in the thing, the handle coming up from the hands. */
        const contactAt = ({ aim }: AxeFrame): Hold | undefined =>
        {
            if (!aim) {return undefined;}
            const into = new Vector3(-aim.out[0], 0, -aim.out[1]);
            const right = new Vector3(-into.z, 0, into.x);
            const up = new Vector3(0, 1, 0);
            const edge = into.clone().multiplyScalar(0.7).addScaledVector(right, -0.45).addScaledVector(up, -0.5).normalize();
            const head = new Vector3(...aim.at).addScaledVector(edge, 0.03 - edgeReach);
            const inverse = seen.compose(camera.position, camera.quaternion, new Vector3(1, 1, 1)).invert();
            head.applyMatrix4(inverse);
            return { head, shaft: head.clone().sub(hands).normalize(), edge: edge.transformDirection(inverse) };
        };
        const place = ({ head, shaft, edge }: Hold) =>
        {
            const x = edge.clone().addScaledVector(shaft, -edge.dot(shaft)).normalize();
            seen.compose(camera.position, camera.quaternion, new Vector3(1, 1, 1));
            axe.matrix.makeBasis(x, shaft, x.clone().cross(shaft)).setPosition(head).premultiply(seen);
            axe.matrixWorldNeedsUpdate = true;
        };
        // Drawn too small to see for its first frames, so the first swing does not wait for a shader.
        let warming = 3;
        return ({ axe: frame }) =>
        {
            const warms = !frame && warming > 0 && fx.option("felling") === "on";
            if (warms)
            {
                warming--;
                axe.matrix.makeScale(0, 0, 0);
                axe.matrixWorldNeedsUpdate = true;
            }
            axe.visible = warms || !!frame;
            if (!frame) {return;}
            const pose = frame.swing === undefined ? ready : swingHold(frame.swing, contactAt(frame), frame.met);
            place(between(lowered, pose, smooth(frame.raised)));
        };
    },
};
