import type { MeshStandardNodeMaterial } from "three/webgpu";
import { Group, Vector3 } from "three/webgpu";

import { quad } from "./car.ts";
import type { Daylight } from "./daylight.ts";
import { daylights } from "./daylight.ts";
import type { DrivingFrame } from "./driving.ts";
import { bakeOpenness } from "./openness.ts";
import { quadBody } from "./quad-body.ts";
import { quadMaterial, sunflower } from "./quad-finish.ts";
import { quadFrame } from "./quad-frame.ts";
import { carrier, frontArm, handlebars, hangs, quadWheel, rearAxle, strut, swingarm } from "./quad-gear.ts";
import { reflectedLight } from "./reflected-light.ts";
import { contactShade } from "./running-gear.ts";
import type { ShellParts } from "./shell-parts.ts";
import { shellParts } from "./shell-parts.ts";

// The sporty yellow quad bike, drawn on demand. `?off=model` shows its outline instead.

/** Where a hub stands over the body's origin when parked. */
const resting = -0.189;
const axle = quad.wheelbase / 2;
const head = new Vector3(0, 0.475, -0.39);
/** The steering column leans back. */
const column = new Vector3(0, 1, 0.43).normalize();
const swing = new Vector3(0, -0.12, 0.3);
const struts = {
    front: { foot: [0.15, 0.012, 0], top: [0.13, 0.27, -0.6], length: 0.36 },
    rear: { foot: [0, 0.03, 0.19], top: [0, 0.25, 0.44], length: 0.32 },
} as const;

const down = new Vector3();
const up = new Vector3(0, 1, 0);

/** Stretches a strut from `foot` to `top`. */
function stretch(strut: Group, foot: Vector3, top: readonly [number, number, number], side: number, length: number): void
{
    down.set(top[0] * side, top[1], top[2]).sub(foot);
    strut.position.copy(foot);
    strut.scale.y = down.length() / length;
    strut.quaternion.setFromUnitVectors(up, down.normalize());
}

/** Swings an arm up or down until its outer end stands at `height`, and stretches it to stay under the wheel's carrier. Gives the angle. */
function reach(arm: Group, side: number, height: number, length: number): number
{
    const rise = height - arm.position.y;
    const lift = Math.atan2(rise, length);
    arm.rotation.z = side * lift;
    arm.scale.x = Math.hypot(rise, length) / length;
    return lift;
}

/** Build the quad the player rides, with one of its wheels for each hub. Its plastic mirrors `daylight` until `reflect` changes it. */
export function createQuad(paint = sunflower, daylight: Daylight = daylights.overcast)
{
    const light = reflectedLight(daylight);
    const material = quadMaterial(paint, light);
    const turning = quadMaterial(paint, light, true);
    const made = (build: (parts: ShellParts) => void, finish = material) =>
    {
        const parts = shellParts();
        build(parts);
        return parts.mesh(finish);
    };
    const shell = made(parts => { quadBody(parts); quadFrame(parts); });
    shell.name = "Quad";
    const bars = made(handlebars);
    bars.position.copy(head);
    bakeOpenness([shell, bars]);
    bars.position.set(0, 0, 0);
    const wheel = made(quadWheel, turning);
    const length = hangs.carrier - hangs.lower[0];
    const upperLength = hangs.carrier - hangs.upper[0];
    const [lower, upper, knuckle, spring, arm, axleBar, rearSpring] = [
        made(parts => { frontArm(parts, length, true); }), made(parts => { frontArm(parts, upperLength, false); }), made(carrier),
        made(parts => { strut(parts, struts.front.length); }), made(parts => { swingarm(parts, axle - swing.z); }), made(rearAxle, turning),
        made(parts => { strut(parts, struts.rear.length); }),
    ];
    for (const mesh of [wheel, lower, upper, knuckle, spring, arm, axleBar, rearSpring]) {bakeOpenness([mesh]);}

    lower.name = "Lower arm";
    const body = new Group();
    const steered = new Group();
    steered.position.copy(head);
    steered.add(bars);
    const fronts = [-1, 1].map(side =>
    {
        const [arms, above, holder, sprung] = [lower, upper, knuckle, spring].map(mesh => new Group().add(mesh.clone())) as [Group, Group, Group, Group];
        arms.position.set(side * hangs.lower[0], hangs.lower[1], -axle);
        above.position.set(side * hangs.upper[0], hangs.upper[1], -axle);
        // Built for the right. Half a turn puts an arm on the left without mirroring it.
        for (const each of [arms, above]) {each.children[0]?.rotateY(side < 0 ? Math.PI : 0);}
        if (side < 0) {holder.children[0]?.rotateY(Math.PI);}
        return { side, arms, above, holder, sprung };
    });
    const swingGroup = new Group().add(arm);
    swingGroup.position.copy(swing);
    const axleGroup = new Group().add(axleBar);
    const rearStrut = new Group().add(rearSpring);
    body.add(shell, steered, swingGroup, axleGroup, rearStrut, ...fronts.flatMap(({ arms, above, holder, sprung }) => [arms, above, holder, sprung]));

    const foot = new Vector3();
    /** Puts arms, springs, axle and bars where the wheels are. */
    const follow = (wheels: readonly { centre: { x: number; y: number; z: number }; steer: number; spin: number }[]): void =>
    {
        for (const [i, { side, arms, above, holder, sprung }] of fronts.entries())
        {
            const hub = wheels[i];
            if (!hub) {continue;}
            holder.position.copy(hub.centre);
            holder.rotation.y = hub.steer;
            const lift = reach(arms, side, hub.centre.y + hangs.lowerBall, length);
            reach(above, side, hub.centre.y + hangs.upperBall, upperLength);
            foot.set(side * struts.front.foot[0], struts.front.foot[1], struts.front.foot[2]).applyAxisAngle(new Vector3(0, 0, 1), side * lift).add(arms.position);
            stretch(sprung, foot, struts.front.top, side, struts.front.length);
        }
        const [, , left, right] = wheels;
        if (left && right)
        {
            axleGroup.position.copy(left.centre).add(right.centre).divideScalar(2);
            const roll = Math.atan2(right.centre.y - left.centre.y, right.centre.x - left.centre.x);
            axleGroup.rotation.set(-left.spin, 0, roll, "ZYX");
            const drop = Math.asin(Math.max(-0.9, Math.min(0.9, (swing.y - axleGroup.position.y) / (axle - swing.z))));
            swingGroup.rotation.x = drop;
            foot.set(...struts.rear.foot).applyAxisAngle(new Vector3(1, 0, 0), drop).add(swing);
            stretch(rearStrut, foot, struts.rear.top, 1, struts.rear.length);
        }
        steered.quaternion.setFromAxisAngle(column, ((wheels[0]?.steer ?? 0) + (wheels[1]?.steer ?? 0)) / 2);
    };
    follow([-1, 1].flatMap(end => [-1, 1].map(side => ({ centre: new Vector3(side * quad.track / 2, resting, end * axle), steer: 0, spin: 0 }))));
    return {
        body,
        /** Changes what it mirrors. `open` is open country instead of forest. */
        reflect: (next: Daylight, open = false): void =>
        {
            light.set(next);
            light.open.value = open ? 1 : 0;
        },
        whiten: light.whiten,
        wheel: () => wheel.clone(),
        update: ({ wheels }: DrivingFrame): void => { follow(wheels); },
        contacts: (ground: MeshStandardNodeMaterial) => contactShade(ground, quad.radius, quad.width, quad.length, 0.7),
    };
}
