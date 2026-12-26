import type { Sphere } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import type { Patch } from "./floor-placement.ts";
import type { PlantKind } from "./plant-placement.ts";

// Which clumps of undergrowth a vehicle has driven over, and how flat each one lies: all the way
// under a tyre, partly where only the belly brushed over it. Kept for the visit, not in the
// change log.

type Clump = Pick<Patch, "id" | "x" | "z"> & { kind: Patch["kind"] | PlantKind };
const firm: readonly Clump["kind"][] = ["twig", "stone"];
// The wheels are given in the vehicle's own frame.
type Track = Pick<DrivingFrame, "x" | "z" | "yaw" | "dimensions"> & { wheels: readonly { centre: { x: number; z: number }; surface: string }[] };

const tyre = { across: 0.24, along: 0.32 };
const belly = 0.4;
// Closer stamps than a tyre's footprint is long, so a slow frame leaves no gap.
const spacing = 0.3;
// A longer jump is a recovery or a seek, not a drive.
const farthest = 4;

/** Keeps the clumps one vehicle has flattened. */
export function createFlattening()
{
    let pressed = new Map<string, number>();
    let last: { x: number; z: number; yaw: number } | undefined;
    return {
        /** How flat each clump lies, up to one. A new map after a reset. */
        get pressed(): ReadonlyMap<string, number> { return pressed; },
        /** Flattens what lies between the vehicle's last place and this one. True if anything gave way. */
        drive: ({ x, z, yaw, wheels, dimensions: { width, length } }: Track, batches: Iterable<{ mesh: { boundingSphere: Sphere | null }; spots: readonly Clump[] }>): boolean =>
        {
            const from = last;
            const moved = from ? Math.hypot(x - from.x, z - from.z) : 0;
            // A parked vehicle leaves what it stands on alone until it moves off.
            if (from && moved < 0.05) {return false;}
            last = { x, z, yaw };
            if (!from || moved > farthest) {return false;}
            const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
            const stamps = Array.from({ length: Math.ceil(moved / spacing) }, (_, i) => i * spacing / moved);
            const size = Math.hypot(width, length) / 2 + moved;
            let gave = false;
            for (const { mesh: { boundingSphere: sphere }, spots } of batches)
            {
                if (sphere && Math.hypot(sphere.center.x - x, sphere.center.z - z) > sphere.radius + size) {continue;}
                for (const { id, x: px, z: pz, kind } of spots)
                {
                    if (firm.includes(kind) || Math.abs(px - x) > size || Math.abs(pz - z) > size) {continue;}
                    let amount = pressed.get(id) ?? 0;
                    const before = amount;
                    for (const back of stamps)
                    {
                        const dx = px - x + (x - from.x) * back;
                        const dz = pz - z + (z - from.z) * back;
                        const right = dx * c - dz * s;
                        const along = dx * s + dz * c;
                        if (Math.abs(right) < width / 2 && Math.abs(along) < length / 2) {amount = Math.max(amount, belly);}
                        for (const { centre, surface } of wheels)
                        {
                            if (surface === "air") {continue;}
                            if (Math.abs(right - centre.x) < tyre.across && Math.abs(along - centre.z) < tyre.along) {amount = 1;}
                        }
                    }
                    if (amount === before) {continue;}
                    pressed.set(id, amount);
                    gave = true;
                }
            }
            return gave;
        },
        clear: () => { pressed = new Map(); },
    };
}
