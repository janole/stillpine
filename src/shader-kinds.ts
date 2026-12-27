import type { InstancedMesh, Mesh, Object3D, Scene } from "three/webgpu";

/** One visible mesh of every kind that may need a shader of its own, of those that are `wanted`. */
export function firstOfEachKind(scene: Scene, wanted: (mesh: Mesh) => boolean): Mesh[]
{
    const found = new Map<string, Mesh>();
    scene.traverseVisible(object =>
    {
        if (!isMesh(object) || !wanted(object)) {return;}
        const { material, geometry, receiveShadow, isInstancedMesh } = object as typeof object & Partial<InstancedMesh>;
        const kind = [[material].flat().map(({ id }) => id), isInstancedMesh, receiveShadow, Object.keys(geometry.attributes)].join();
        if (!found.has(kind)) {found.set(kind, object);}
    });
    return [...found.values()];
}

function isMesh(object: Object3D): object is Mesh
{
    return "material" in object && "geometry" in object;
}
