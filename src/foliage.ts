import { normalWorld, transformNormalToView, vec3 } from "three/tsl";
import type { MeshLambertNodeMaterialParameters } from "three/webgpu";
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";

import type { Daylight } from "./daylight.ts";

/**
 * Leaves and needles. Under a low sun their shading turns towards it, so sunlit sprays glow from
 * behind as well while still taking its shadows, and they drop the sheen: seen against the sun it
 * would turn whole crowns white.
 */
export function leafMaterial(look: MeshLambertNodeMaterialParameters, { sun, translucency }: Daylight): MeshLambertNodeMaterial | MeshStandardNodeMaterial
{
    if (!translucency) {return new MeshStandardNodeMaterial({ ...look, roughness: 0.95 });}
    const material = new MeshLambertNodeMaterial(look);
    const towardsSun = vec3(...sun.direction).mul(translucency);
    material.normalNode = transformNormalToView(normalWorld.add(towardsSun).normalize());
    return material;
}
