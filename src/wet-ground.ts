import { attribute, float, mix, mx_noise_float, positionLocal, positionWorld, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";

import type { GroundFinish, Layer } from "./layer.ts";
import { smoothed, soaked, soakedTints } from "./wet-surfaces.ts";

// Damp and wet soil and gravel: darker first, then smoother, with their relief kept. Water that
// stands on the road belongs to the puddles.

/** The share of the open ground's wetness that arrives here. The drip line under a crown is ragged. */
export function groundWetness(level: Node<"float">): Node<"float">
{
    const shelter = attribute("lane", "vec3").z;
    const ragged = mx_noise_float(positionWorld.xz.mul(1.3)).mul(0.5);
    return level.mul(smoothstep(0.1, 1, shelter.add(ragged.mul(shelter))).mul(-0.62).add(1));
}

/** Soaks the shared ground, on the walk and on the streamed tiles. */
export const wetGroundLayer: Layer = {
    name: "wetness",
    add: ({ ground, wetness }) =>
    {
        if (!ground) {return undefined;}
        const finish: GroundFinish = (base, position = positionLocal) =>
        {
            // The lake wets its own bank and bed.
            const land = smoothstep(0, 1.2, attribute("surface", "vec4").w);
            const wet = groundWetness(wetness.node).mul(land);
            const road = ground.roadCover ?? float(0);
            return {
                ...base,
                positionNode: position,
                colorNode: base.colorNode.mul(mix(soaked(wet, soakedTints.ground), soaked(wet, soakedTints.gravel), road)),
                roughnessNode: smoothed(wet, base.roughnessNode ?? float(0.95), 0.42),
            };
        };
        wetness.watch(wet =>
        {
            const added = wet && ground.addLanes();
            ground.treat("wetness", wet ? finish : undefined, added);
        });
        return undefined;
    },
};
