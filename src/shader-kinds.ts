import type { InstancedMesh, Light, Mesh, Object3D, OrthographicCamera, PerspectiveCamera, RenderTarget, Scene, WebGPURenderer } from "three/webgpu";

// Which meshes to look at to have every shader of a scene ready before it is needed.

/** Nothing else is on this layer. */
export const kindLayer = 31;

/** One visible mesh of every kind that may need a shader of its own, of those that are `wanted`. */
export function firstOfEachKind(scene: Scene, wanted: (mesh: Mesh) => boolean): Map<string, Mesh>
{
    const found = new Map<string, Mesh>();
    scene.traverseVisible(object =>
    {
        if (!isMesh(object) || !wanted(object)) {return;}
        const { material, geometry, receiveShadow, isInstancedMesh } = object;
        const kind = [[material].flat().map(({ id }) => id), isInstancedMesh, receiveShadow, Object.keys(geometry.attributes)].join();
        if (!found.has(kind)) {found.set(kind, object);}
    });
    return found;
}

/** The lights shining in a scene. */
export function lightsOf(scene: Scene): Light[]
{
    const lights: Light[] = [];
    scene.traverseVisible(object => { if (isLight(object)) {lights.push(object);} });
    return lights;
}

/** Draws one mesh, with the background and any lights given after it, into a target nobody sees. */
export function drawAlone(renderer: WebGPURenderer, scene: Scene, shown: readonly [Mesh & { count?: number }, ...Light[]], eye: PerspectiveCamera | OrthographicCamera, target: RenderTarget): void
{
    const [mesh] = shown;
    const { frustumCulled, count } = mesh;
    const { mask } = eye.layers;
    eye.layers.set(kindLayer);
    for (const object of shown) {object.layers.enable(kindLayer);}
    mesh.frustumCulled = false;
    // Drawing no copies at all would not use the shader.
    if (count === 0) {mesh.count = 1;}
    renderer.setRenderTarget(target);
    try {renderer.render(scene, eye);}
    finally
    {
        renderer.setRenderTarget(null);
        if (count === 0) {mesh.count = 0;}
        mesh.frustumCulled = frustumCulled;
        for (const object of shown) {object.layers.disable(kindLayer);}
        eye.layers.mask = mask;
    }
}

function isMesh(object: Object3D): object is Mesh & Partial<Pick<InstancedMesh, "isInstancedMesh">>
{
    return "material" in object && "geometry" in object;
}

function isLight(object: Object3D): object is Light
{
    return "isLight" in object;
}
