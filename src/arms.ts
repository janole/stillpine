import { mx_noise_float, uv, vec3, vertexColor } from "three/tsl";
import type { Matrix4 } from "three/webgpu";
import { Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

import type { Arm } from "./arm-pose.ts";
import { gloveShapes } from "./glove-shape.ts";
import { sleeves } from "./sleeve-shape.ts";

// The walker's arms in a work jacket and gloves, for whatever is held. The caller says where they
// are (`reachArm` in `arm-pose.ts`), in the camera's space, and which camera layer draws them.

/** Two arms to add to a scene. Hand `pose` the left and the right arm and where the camera is. */
export function createArms(): { meshes: readonly Mesh[]; pose: (arms: readonly [Arm, Arm], seen: Matrix4) => void }
{
    const leather = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 });
    const canvas = new MeshStandardNodeMaterial({ roughness: 0.95 });
    canvas.colorNode = vertexColor().mul(mx_noise_float(vec3(uv().mul(420), 0)).mul(0.16).add(1));
    const gloves = gloveShapes();
    const jacket = sleeves();
    const [left, right, cloth] = [new Mesh(gloves[-1], leather), new Mesh(gloves[1], leather), new Mesh(jacket.geometry, canvas)] as const;
    const one = new Vector3(1, 1, 1);
    const meshes = [left, right, cloth];
    for (const mesh of meshes)
    {
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
    }
    return {
        meshes,
        pose: (arms, seen) =>
        {
            for (const [i, mesh] of [left, right].entries())
            {
                const arm = arms[i];
                if (arm) {mesh.matrix.compose(arm.grip, arm.hand, one).premultiply(seen);}
            }
            jacket.lay(arms);
            cloth.matrix.copy(seen);
            for (const mesh of meshes) {mesh.matrixWorldNeedsUpdate = true;}
        },
    };
}
