import { Group, Matrix4, Mesh, Vector3 } from "three/webgpu";

import { createArms } from "./arms.ts";
import { axeArms, axeHold, upperHand } from "./axe-pose.ts";
import { axeShape, gripBelow } from "./axe-shape.ts";
import { wornAsh, wornSteel } from "./axe-wear.ts";
import type { Layer } from "./layer.ts";
import { reflectedLight } from "./reflected-light.ts";

// The axe in view and the arms that hold it (`axe.ts` swings it, `axe-pose.ts` holds it). A camera
// layer of their own keeps them out of the lake's mirror, where they would float without a body, and
// they cast no shadow for the same reason.

/** The axe held by the walker. */
export const axeLayer: Layer = {
    name: "axe",
    needsTrees: true,
    add: ({ scene, camera, conditions, fx }) =>
    {
        const shape = axeShape();
        const light = reflectedLight(conditions.current().daylight);
        conditions.follow(({ daylight }) => { light.set(daylight); });
        const axe = new Group();
        for (const [geometry, material] of [[shape.head, wornSteel(light)], [shape.handle, wornAsh(light)]] as const)
        {
            const mesh = new Mesh(geometry, material);
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            mesh.layers.set(1);
            axe.add(mesh);
        }
        const arms = createArms();
        for (const mesh of arms.meshes) {mesh.layers.set(1);}
        const held = new Group().add(axe, ...arms.meshes);
        camera.layers.enable(1);
        axe.matrixAutoUpdate = false;
        held.visible = false;
        scene.add(held);

        const seen = new Matrix4();
        const one = new Vector3(1, 1, 1);
        const head = new Matrix4().makeTranslation(0, gripBelow, 0);
        // Drawn too small to see for its first frames, so the first swing does not wait for a shader.
        let warming = 3;
        return ({ axe: frame }) =>
        {
            const warms = !frame && warming > 0 && fx.option("felling") === "on";
            if (warms)
            {
                warming--;
                for (const part of held.children)
                {
                    part.matrix.makeScale(0, 0, 0);
                    part.matrixWorldNeedsUpdate = true;
                }
            }
            held.visible = warms || !!frame;
            if (!frame) {return;}
            seen.compose(camera.position, camera.quaternion, one);
            const hold = axeHold(frame, seen);
            arms.pose(axeArms(hold, upperHand(frame.swing)), seen);
            axe.matrix.compose(hold.grip, hold.turn, one).multiply(head).premultiply(seen);
            axe.matrixWorldNeedsUpdate = true;
        };
    },
};
