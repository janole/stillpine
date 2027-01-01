import { cameraViewMatrix, diffuseColor, float, Fn, mix, normalFlat, normalWorldGeometry, positionWorld, smoothstep, texture, vec2, vec3 } from "three/tsl";
import type { Node, NodeMaterial } from "three/webgpu";

import { bumps, noiseMap } from "./noise-map.ts";
import type { SurfaceLevel } from "./wet-surfaces.ts";

// How lying snow changes a surface. Every surface has a threshold, lowest where snow catches first;
// where the level rises above it, the surface turns white. So snow comes in patches that grow and
// join, and stays thin under crowns and on slopes. It has no thickness: feet, wheels and stones keep
// their ground. Like the wet materials, the snowy ones replace the bare ones at the first snow only.

/** Light that fresh snow gives back, a little less than in nature so that the overcast does not burn it out. */
export const snowColour: Node<"vec3"> = vec3(0.74, 0.785, 0.84);

/** Where snow lies, from 0 to 1. `hold` is the share a place can keep, `threshold` from 0 to 1 how late it is covered. */
export function snowLies(level: Node<"float">, hold: Node<"float">, threshold: Node<"float">): Node<"float">
{
    return smoothstep(0, 0.18, level.mul(1.25).mul(hold).sub(threshold.clamp().mul(0.85)).sub(0.06));
}

// Drawn noise costs a fraction of noise in the shader, and its mipmaps fade it out in the distance.
const noise = noiseMap(23, 128);

/** Uneven patches, about a half, with details of `size` metres, or by a surface's own `grain`. `place` is where the surface is, in its own space if it moves. */
export function snowPatches(size: number, grain?: Node<"vec2">, place: Node<"vec3"> = positionWorld): Node<"float">
{
    // Slanted, so the patches stretch only on faces too steep for snow. The second reading is turned to hide the repetition.
    const at = place.xz.add(place.yy.mul(vec2(0.25, 0.19)));
    const broad = vec2(at.x.mul(0.8).add(at.y.mul(0.6)), at.y.mul(0.8).sub(at.x.mul(0.6)));
    return texture(noise, grain ?? at.div(size * 6)).r.mul(0.7).add(texture(noise, broad.div(size * 30)).r.mul(0.6)).sub(0.2);
}

/** The share of snow that a solid surface holds by how level it is: none on walls and trunks. */
export function snowHold(): Node<"float">
{
    return smoothstep(0.38, 0.8, normalWorldGeometry.y);
}

/** From -1 to 1, how much of a leaf's upper side shows, whichever way its card was drawn. */
export function upperSide(): Node<"float">
{
    return normalFlat.transformNormalByInverseViewMatrix(cameraViewMatrix).y;
}

/** The tilt of the light on drifts, over open ground in world space unless told otherwise. */
export function snowDrifts(normal: Node<"vec3"> = normalWorldGeometry, at: Node<"vec2"> = positionWorld.xz.div(5)): Node<"vec3">
{
    return normal.add(bumps(noise, at).mul(0.22)).normalize();
}

/** Whitens an opaque material where snow `lies` on it. */
export function snowMaterial({ watch }: Pick<SurfaceLevel, "watch">, material: NodeMaterial, lies: Node<"float">, colour: Node<"vec3"> = snowColour): void
{
    // The material multiplies its vertex and instance tints into the colour, which would dye the snow.
    // It works out its opacity right after them, the one place to lay something over the result.
    const covered = Fn(() =>
    {
        diffuseColor.rgb.assign(mix(diffuseColor.rgb, colour, lies));
        return float(1);
    })();
    watch(on =>
    {
        material.opacityNode = on ? covered : null;
        material.needsUpdate = true;
    });
}
