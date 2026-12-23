import { diffuseColor, normalViewGeometry, normalWorld, positionViewDirection, sign, transformNormalToView, vec3 } from "three/tsl";
import type { MeshLambertNodeMaterialParameters, Node } from "three/webgpu";
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial, PhongLightingModel } from "three/webgpu";

import type { Daylight, LeafConditions } from "./daylight.ts";

// Light a leaf passes through to its far side is yellower than what it reflects.
const passed = [1.3, 1.15, 0.45] as const;

// Matte leaves that let part of the sun through. The more squarely it strikes the far side of a
// spray, the more comes through, in the spray's own colour. Being shadowed like any sunlight, it
// lights the crown's rim and gaps and leaves the inside dark.
class LeafLighting extends PhongLightingModel
{
    readonly transmission: number;

    constructor(transmission: number)
    {
        super(false);
        this.transmission = transmission;
    }

    override direct(...[light, builder]: Parameters<PhongLightingModel["direct"]>): void
    {
        // The light's colour comes already dimmed by the shadow maps.
        const [direction, colour] = [light.lightDirection as Node<"vec3">, light.lightColor as Node<"vec3">];
        const facing = normalViewGeometry.dot(direction).mul(sign(normalViewGeometry.dot(positionViewDirection)));
        const through = facing.negate().max(0).mul(this.transmission / Math.PI);
        (light.reflectedLight.directDiffuse as Node<"vec3">).addAssign(colour.mul(diffuseColor.rgb).mul(vec3(...passed)).mul(through));
        super.direct(light, builder);
    }
}

class LeafMaterial extends MeshLambertNodeMaterial
{
    readonly transmission: number;

    // Part of the shader's cache key, which can't see the lighting model.
    static override get type(): string { return "LeafMaterial"; }

    constructor(look: MeshLambertNodeMaterialParameters, transmission: number)
    {
        super(look);
        this.transmission = transmission;
    }

    override setupLightingModel(): PhongLightingModel { return new LeafLighting(this.transmission); }
}

/**
 * Leaves and needles. Under a low sun their shading leans towards it and part of its light passes
 * through them, and they drop the sheen: seen against the sun it would turn whole crowns white.
 */
export function leafMaterial(look: MeshLambertNodeMaterialParameters, sun: Daylight["sun"], leaves?: LeafConditions): MeshLambertNodeMaterial | MeshStandardNodeMaterial
{
    if (!leaves) {return new MeshStandardNodeMaterial({ ...look, roughness: 0.95 });}
    const material = new LeafMaterial(look, leaves.transmission);
    material.normalNode = transformNormalToView(normalWorld.add(vec3(...sun.direction).mul(leaves.lean)).normalize());
    return material;
}
