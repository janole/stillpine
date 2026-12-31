import { max, step, uniform, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Euler, Matrix4 } from "three/webgpu";

import { wagon } from "./car.ts";
import type { LayerFrame } from "./layer.ts";

// The room in and under the 4×4 that whatever falls from the sky keeps out of.

/** That room in the 4×4's own frame: below the roof, from the raked windscreen's foot to the tailgate. */
const cabin = { side: wagon.width / 2 - 0.04, roof: wagon.height / 2 + 0.03, front: -0.99, sill: 0.15, rake: 0.365, back: wagon.length / 2 };

/** Follows the 4×4, and says in a shader whether a point of the world is inside: 1 there, otherwise 0. */
export function dryCabin()
{
    const toCabin = uniform(new Matrix4());
    const sheltered = uniform(0);
    const pose = new Matrix4();
    const turn = new Euler();
    return {
        inside: (point: Node<"vec3">): Node<"float"> =>
        {
            const local = toCabin.mul(vec4(point, 1)).xyz;
            return step(local.x.abs(), cabin.side).mul(step(local.y, cabin.roof)).mul(step(max(local.y.sub(cabin.sill), 0).mul(cabin.rake).add(cabin.front), local.z)).mul(step(local.z, cabin.back)).mul(sheltered);
        },
        follow: (vehicle: LayerFrame["vehicle"]): void =>
        {
            sheltered.value = vehicle?.kind === "offroad" ? 1 : 0;
            if (vehicle) {toCabin.value.copy(pose.makeRotationFromEuler(turn.set(vehicle.pitch, vehicle.yaw, vehicle.roll, "YXZ")).setPosition(vehicle.x, vehicle.y, vehicle.z)).invert();}
        },
    };
}
