import type { TeamPose } from "./team-clock.ts";

// A stance holds one spot on the trail, even when the dog's heading changes.
// Through recovery the paw first folds back, then reaches ahead of the chest.

type Place = TeamPose["dogs"][number];

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** One leg, numbered from the front left across, then back. */
export function createPaw(index: number, height: (x: number, z: number) => number)
{
    const rear = index >= 2;
    const left = index % 2 === 0;
    const side = left ? -0.074 : 0.074;
    const under = rear ? 0.215 : -0.225;
    const diagonal = rear === left ? 0.5 : 0;
    const gallop = (rear ? 0 : 0.5) + (left ? 0 : 0.12);
    let plant: { x: number; z: number; cycle: number } | undefined;

    return (place: Place, stride: number, length: number, running: number, fast: number) =>
    {
        const cycle = stride - diagonal - (gallop - diagonal) * fast;
        const phase = cycle - Math.floor(cycle);
        const stance = 0.41 - 0.205 * fast;
        const swing = Math.max(0, (phase - stance) / (1 - stance));
        const fold = Math.sin(Math.PI * swing);
        const reach = length * stance / 2;
        const back = swing > 0
            ? reach * (1 - 2 * smooth(swing)) + 0.065 * Math.sin(2 * Math.PI * swing)
            : phase * length - reach;
        const c = Math.cos(place.yaw);
        const s = Math.sin(place.yaw);
        const z = under + running * back;
        const x = place.x + side * c + z * s;
        const worldZ = place.z - side * s + z * c;
        if (swing > 0 || running === 0) {plant = undefined;}
        else if (plant?.cycle !== Math.floor(cycle)) {plant = { x, z: worldZ, cycle: Math.floor(cycle) };}
        const px = plant?.x ?? x;
        const pz = plant?.z ?? worldZ;
        const dx = px - place.x;
        const dz = pz - place.z;
        return {
            x: dx * c - dz * s,
            z: dx * s + dz * c,
            y: height(px, pz) - place.y + 0.037 + running * fold * (0.087 + 0.046 * fast + 0.037 * Math.cos(Math.PI * swing)),
            curl: running * fold * (0.65 + 0.85 * Math.cos(Math.PI * swing)),
            planted: !!plant,
        };
    };
}
