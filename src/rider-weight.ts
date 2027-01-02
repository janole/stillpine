import { Quaternion, Vector3 } from "three/webgpu";

import type { Jolt } from "./physics.ts";

// A quad's rider leans against whatever pushes them: into a turn, uphill on a slope, forwards on a
// climb or under power, backwards downhill and under the brakes. One direction says it all: the
// push they feel through the saddle.

/** The rider, and how far their weight moves at most, in kilograms and metres. */
export const rider = { mass: 80, side: 0.15, fore: 0.26, seconds: 0.18 };
/** How far a full lean carries the rider's eye, which moves more than their weight. */
export const eyeLean = { side: 0.24, fore: 0.2 };

/** The push, as a share of the rider's own weight, that makes them lean all the way. */
const fullLean = 0.55;
/** The share pushing forwards or back that the rider sits out: leaning early would take the driven rear wheels' grip on every climb. */
const satOut = 0.3;

/** How far the rider leans to the right and forwards, each from −1 to 1. */
export interface Lean
{
    side: number;
    fore: number;
}

/** Moves the rider's weight about and turns the body by what that weighs. Call `step` once before each physics step. */
export function riderWeight(jolt: Jolt, body: InstanceType<Jolt["Body"]>, stepSeconds: number)
{
    const follow = 1 - Math.exp(-stepSeconds / rider.seconds);
    const velocity = new Vector3();
    const before = new Vector3();
    const push = new Vector3();
    const turn = new Quaternion();
    const torque = new jolt.Vec3(0, 0, 0);
    let lean: Lean = { side: 0, fore: 0 };
    let moving = false;
    const limit = (value: number): number => Math.max(-1, Math.min(1, value));
    return {
        lean: () => lean,
        sitUp: (): void =>
        {
            lean = { side: 0, fore: 0 };
            moving = false;
        },
        step: (grounded: boolean): void =>
        {
            const v = body.GetLinearVelocity();
            velocity.set(v.GetX(), v.GetY(), v.GetZ());
            if (!moving) {before.copy(velocity);}
            moving = true;
            push.subVectors(velocity, before).divideScalar(stepSeconds);
            before.copy(velocity);
            push.y += 9.81;
            const q = body.GetRotation();
            turn.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
            push.applyQuaternion(turn.clone().invert());
            // Nobody leans against a fall, or while lying underneath.
            const felt = grounded && push.y > 3 ? 1 / (9.81 * fullLean) : 0;
            lean = {
                side: lean.side + (limit(push.x * felt) - lean.side) * follow,
                fore: lean.fore + (limit(-Math.sign(push.z) * Math.max(0, Math.abs(push.z) - satOut * 9.81) * felt) - lean.fore) * follow,
            };
            if (!grounded) {return;}
            // The turning force of the shifted weight, which pulls straight down.
            const arm = push.set(lean.side * rider.side, 0, -lean.fore * rider.fore).applyQuaternion(turn);
            const weight = rider.mass * 9.81;
            torque.Set(arm.z * weight, 0, -arm.x * weight);
            body.AddTorque(torque);
        },
        dispose: (): void => { jolt.destroy(torque); },
    };
}
