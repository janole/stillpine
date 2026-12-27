import { vec4 } from "three/tsl";
import type { Material, Mesh, MeshPhysicalNodeMaterial, Node, Scene, WebGPURenderer } from "three/webgpu";
import { BackSide, DepthTexture, DoubleSide, FrontSide, LessEqualCompare, Lighting, NoBlending, NodeMaterial, OrthographicCamera, RenderTarget } from "three/webgpu";

import { drawAlone, firstOfEachKind, kindLayer } from "./shader-kinds.ts";

// The shaders that draw trees and plants into the shadow maps. three.js leaves them out when it
// compiles a scene ahead of time, because it draws a shadow map with one material that borrows from
// each caster in turn. Here every caster gets such a material of its own for the moment in which
// three.js gathers what to compile. It ends up as the same shader, which the maps then find ready.

/** What a material leaves in a shadow map, as three.js works it out for itself. */
interface ShadowNodes
{
    colorNode: Node<"vec4"> | null;
    depthNode: Node<"float"> | null;
    positionNode: Node<"vec3"> | null;
}

/** Prepares what casts shadows at the moment of a call. `compile` resolves once the shaders are ready; `draw` draws one caster of a kind not yet in `drawn`, and tells whether there was one. */
export function shadowCasters(renderer: WebGPURenderer, scene: Scene): { compile: () => Promise<void>; draw: (drawn: Set<string>) => boolean }
{
    const target = new RenderTarget(1, 1);
    target.depthTexture = new DepthTexture(1, 1);
    target.depthTexture.compareFunction = LessEqualCompare;
    const sun = new OrthographicCamera();
    sun.layers.set(kindLayer);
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
    /** Dresses the casters for the maps while `run` works. */
    const dressed = <T>(casters: readonly Mesh[], run: () => T): T =>
    {
        const worn = casters.map(mesh => ({ mesh, material: mesh.material }));
        const { backgroundNode } = scene;
        const usual = renderer.lighting;
        try
        {
            for (const mesh of casters) {mesh.material = Array.isArray(mesh.material) ? mesh.material.map(shadeOf) : shadeOf(mesh.material);}
            scene.backgroundNode = null;
            renderer.lighting = lighting;
            return run();
        }
        finally
        {
            renderer.lighting = usual;
            scene.backgroundNode = backgroundNode;
            for (const { mesh, material } of worn) {mesh.material = material;}
        }
    };
    const kinds = () => firstOfEachKind(scene, ({ castShadow }) => castShadow);
    return {
        compile: () =>
        {
            const casters = [...kinds().values()];
            const culled = casters.filter(({ frustumCulled }) => frustumCulled);
            return dressed(casters, () =>
            {
                for (const mesh of casters)
                {
                    mesh.frustumCulled = false;
                    mesh.layers.enable(kindLayer);
                }
                renderer.setRenderTarget(target);
                const ready = renderer.compileAsync(scene, sun);
                renderer.setRenderTarget(null);
                for (const mesh of casters) {mesh.layers.disable(kindLayer);}
                for (const mesh of culled) {mesh.frustumCulled = true;}
                return ready;
            });
        },
        draw: drawn =>
        {
            const next = [...kinds()].find(([kind]) => !drawn.has(kind));
            if (!next) {return false;}
            const [kind, mesh] = next;
            drawn.add(kind);
            dressed([mesh], () => { drawAlone(renderer, scene, [mesh], sun, target); });
            return true;
        },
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
