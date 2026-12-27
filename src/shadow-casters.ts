import { vec4 } from "three/tsl";
import type { Material, MeshPhysicalNodeMaterial, Node, Scene, WebGPURenderer } from "three/webgpu";
import { BackSide, DepthTexture, DoubleSide, FrontSide, LessEqualCompare, Lighting, NoBlending, NodeMaterial, OrthographicCamera, RenderTarget } from "three/webgpu";

import { firstOfEachKind } from "./shader-kinds.ts";

// The shaders that draw trees and plants into the shadow maps. three.js leaves them out when it
// compiles a scene ahead of time, because it draws a shadow map with one material that borrows from
// each caster in turn. Here every caster gets such a material of its own for the moment in which
// three.js gathers what to compile. It ends up as the same shader, which the maps then find ready.

// Nothing else is on this layer, no light either.
const layer = 31;

/** What a material leaves in a shadow map, as three.js works it out for itself. */
interface ShadowNodes
{
    colorNode: Node<"vec4"> | null;
    depthNode: Node<"float"> | null;
    positionNode: Node<"vec3"> | null;
}

/** Returns a call that compiles what casts shadows at that moment, and resolves once it can be drawn without a wait. */
export function shadowCasters(renderer: WebGPURenderer, scene: Scene): () => Promise<void>
{
    const target = new RenderTarget(1, 1);
    target.depthTexture = new DepthTexture(1, 1);
    target.depthTexture.compareFunction = LessEqualCompare;
    const sun = new OrthographicCamera();
    sun.layers.set(layer);
    const lighting = new Lighting();
    const made = new WeakMap<Material, { version: number; shade: NodeMaterial }>();
    const shadeOf = (material: Material): NodeMaterial =>
    {
        const known = made.get(material);
        if (known?.version === material.version) {return known.shade;}
        known?.shade.dispose();
        const shade = shadowMaterial(renderer, material);
        if (!known) {material.addEventListener("dispose", () => made.get(material)?.shade.dispose());}
        made.set(material, { version: material.version, shade });
        return shade;
    };
    return async () =>
    {
        const casters = firstOfEachKind(scene, ({ castShadow }) => castShadow);
        const worn = casters.map(({ material, frustumCulled }) => ({ material, frustumCulled }));
        const { backgroundNode } = scene;
        const usual = renderer.lighting;
        for (const mesh of casters)
        {
            mesh.material = Array.isArray(mesh.material) ? mesh.material.map(shadeOf) : shadeOf(mesh.material);
            mesh.frustumCulled = false;
            mesh.layers.enable(layer);
        }
        scene.backgroundNode = null;
        renderer.lighting = lighting;
        renderer.setRenderTarget(target);
        const ready = renderer.compileAsync(scene, sun);
        renderer.setRenderTarget(null);
        renderer.lighting = usual;
        scene.backgroundNode = backgroundNode;
        for (const [index, mesh] of casters.entries())
        {
            Object.assign(mesh, worn[index]);
            mesh.layers.disable(layer);
        }
        await ready;
    };
}

function shadowMaterial(renderer: WebGPURenderer, material: Material): NodeMaterial
{
    const { colorNode, depthNode, positionNode } = (renderer as unknown as { _getShadowNodes: (from: Material) => ShadowNodes })._getShadowNodes(material);
    const shade = new NodeMaterial();
    shade.name = "ShadowMaterial";
    shade.blending = NoBlending;
    shade.fog = false;
    shade.colorNode = colorNode ?? vec4(0, 0, 0, 1);
    shade.depthNode = depthNode;
    shade.positionNode = positionNode;
    shade.alphaTest = material.alphaTest;
    // Word for word, since the result can be undefined, and three.js tells that from false.
    const { transmission = 0, transmissionNode, backdropNode } = material as Partial<MeshPhysicalNodeMaterial>;
    shade.transparent = (material.transparent || transmission > 0 || transmissionNode?.isNode || backdropNode?.isNode) as boolean;
    shade.side = material.shadowSide ?? (material.side === DoubleSide ? DoubleSide : material.side === FrontSide ? BackSide : FrontSide);
    return shade;
}
