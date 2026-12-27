import { diffuseColor, normalViewGeometry, normalWorld, normalWorldGeometry, positionViewDirection, sign, transformNormalToView, vec3 } from "three/tsl";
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
    readonly passing: number;

    constructor(passing: number)
    {
        super(false);
        this.passing = passing;
    }

    override direct(...[light, builder]: Parameters<PhongLightingModel["direct"]>): void
    {
        // The light's colour comes already dimmed by the shadow maps.
        const [direction, colour] = [light.lightDirection as Node<"vec3">, light.lightColor as Node<"vec3">];
        const facing = normalViewGeometry.dot(direction).mul(sign(normalViewGeometry.dot(positionViewDirection)));
        const through = facing.negate().max(0).mul(this.passing / Math.PI);
        (light.reflectedLight.directDiffuse as Node<"vec3">).addAssign(colour.mul(diffuseColor.rgb).mul(vec3(...passed)).mul(through));
        super.direct(light, builder);
    }
}

class LeafMaterial extends MeshLambertNodeMaterial
{
    // Not `transmission`: three.js takes any material with that for glass and draws its front and back
    // separately, after everything opaque and in every shadow map too, which doubles each crown's draws.
    readonly passing: number;

    // Part of the shader's cache key, which can't see the lighting model.
    static override get type(): string { return "LeafMaterial"; }

    constructor(look: MeshLambertNodeMaterialParameters, passing: number)
    {
        super(look);
        this.passing = passing;
    }

    override setupLightingModel(): PhongLightingModel { return new LeafLighting(this.passing); }
}

/**
 * Leaves and needles. Under a low sun their shading leans towards it and part of its light passes
 * through them, and they drop the sheen: seen against the sun it would turn whole crowns white.
 * `grown` foliage keeps the shape's own normals on both of its sides.
 */
export function leafMaterial(look: MeshLambertNodeMaterialParameters, sun: Daylight["sun"], leaves?: Omit<LeafConditions, "lean"> & { lean: number | Node<"float"> }, grown = false): MeshLambertNodeMaterial | MeshStandardNodeMaterial
{
    if (!leaves)
    {
        const matte = new MeshStandardNodeMaterial({ ...look, roughness: 0.95 });
        if (grown) {matte.normalNode = normalViewGeometry;}
        return matte;
    }
    const material = new LeafMaterial(look, leaves.transmission);
    material.normalNode = transformNormalToView((grown ? normalWorldGeometry : normalWorld).add(vec3(...sun.direction).mul(leaves.lean)).normalize());
    return material;
}
