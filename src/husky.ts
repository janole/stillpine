import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { Object3D } from "three/webgpu";
import { AnimationMixer, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, RepeatWrapping, SkinnedMesh, Vector3 } from "three/webgpu";

import { createPaw } from "./husky-gait.ts";
import type { DogMotion } from "./race-dog.ts";
import type { TeamPose } from "./team-clock.ts";

// Original Stillpine mesh, vertex paint, rig and clips made by tools/husky.py
// (FSL-1.1-ALv2). The actions supply the spine and glance. The feet must also
// know the actual travel, turn and trail height, so solve those after mixing.

type Place = TeamPose["dogs"][number];

/** One instance owns its joints and foot contacts. Geometry and coat maps are shared. */
export interface Husky
{
    group: Object3D;
    move: (motion: DogMotion, place: Place, countdown: number, tufts: boolean) => void;
    tug: Vector3;
}

/** Fine guard hairs run along the second UV axis. Mip both the grain and its sheen. */
function grain(): DataTexture
{
    const size = 128;
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++)
    {
        const x = i % size;
        const y = 2 * Math.PI * Math.floor(i / size) / size;
        const ridge = Math.sin(73 * x + 1.7 * Math.sin(y + x)) * Math.cos(3 * y + x * 21);
        pixels.set([128 + 42 * ridge, 224 + 25 * ridge, 248, 255], i * 4);
    }
    const map = new DataTexture(pixels, size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.generateMipmaps = true;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

function joint(root: Object3D, name: string): Object3D
{
    const found = root.getObjectByName(name);
    if (!found) {throw new Error(`Missing husky joint ${name}`);}
    return found;
}

/** Turn a bone from its bind direction to the new segment and fit its length. */
function segment(bone: Object3D, end: Object3D)
{
    const axis = end.position.clone().sub(bone.position);
    const length = axis.length();
    axis.normalize();
    const delta = new Vector3();
    return (start: Vector3, finish: Vector3): void =>
    {
        bone.position.copy(start);
        delta.subVectors(finish, start);
        bone.scale.setScalar(delta.length() / length);
        bone.quaternion.setFromUnitVectors(axis, delta.normalize());
    };
}

function leg(root: Object3D, index: number, height: (x: number, z: number) => number)
{
    const rear = index >= 2;
    const body = joint(root, rear ? "Hip" : "Ribs");
    const upper = joint(root, "Upper" + index);
    const shin = joint(root, "Shin" + index);
    const hock = joint(root, "Hock" + index);
    const foot = joint(root, "Foot" + index);
    const socket = upper.position.clone().sub(body.position);
    const thigh = segment(upper, shin);
    const calf = segment(shin, hock);
    const pastern = segment(hock, foot);
    const high = upper.position.distanceTo(shin.position);
    const low = shin.position.distanceTo(hock.position);
    const heel = hock.position.clone().sub(foot.position);
    const paw = createPaw(index, height);
    const start = new Vector3();
    const ankle = new Vector3();
    const knee = new Vector3();
    const along = new Vector3();
    return (place: Place, stride: number, length: number, running: number, fast: number): void =>
    {
        const target = paw(place, stride, length, running, fast);
        foot.position.set(target.x, target.y, target.z);
        foot.rotation.x = -target.curl;
        start.copy(socket).applyQuaternion(body.quaternion).add(body.position);
        // Shoulder blade moves with the reach. The hock folds up on recovery.
        const reach = foot.position.z - start.z;
        start.z += reach * (rear ? 0.13 : 0.28);
        start.y -= running * (rear ? 0.005 : 0.021) + Math.abs(reach) * 0.09;
        ankle.copy(heel).applyAxisAngle(across, -1.6 * reach + target.curl * (rear ? 0.37 : -0.5)).add(foot.position);
        along.subVectors(ankle, start);
        const span = Math.max(0.001, along.length());
        along.normalize();
        // Circle intersection in the sagittal plane. Elbows bend back, stifles forward.
        const projection = (high * high - low * low + span * span) / (2 * span);
        const bend = Math.sqrt(Math.max(0, high * high - projection * projection));
        knee.crossVectors(along, across).normalize().multiplyScalar(rear ? -bend : bend).addScaledVector(along, projection).add(start);
        thigh(start, knee);
        calf(knee, ankle);
        pastern(ankle, foot.position);
    };
}
const across = new Vector3(1, 0, 0);

/** Loaded only with the race. A failed fetch leaves the articulated stand-ins in place. */
export async function loadHusky()
{
    return huskyFactory(await new GLTFLoader().loadAsync("./husky.glb"));
}

/** Prepare the shared materials once and clone a skeleton for each wheel dog. */
export function huskyFactory({ scene, animations }: GLTF)
{
    const map = grain();
    const fur = new MeshStandardNodeMaterial({ vertexColors: true, normalMap: map, roughnessMap: map, roughness: 1 });
    fur.normalScale.set(0.52, 0.035);
    const locks = fur.clone();
    locks.side = DoubleSide;
    const webbing = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.84, side: DoubleSide });
    scene.traverse(part =>
    {
        if (!(part instanceof SkinnedMesh)) {return;}
        part.frustumCulled = false;
        part.castShadow = part.name !== "Tufts";
        part.receiveShadow = true;
        part.material = part.name === "Tufts" ? locks : part.name === "Harness" ? webbing : fur;
    });
    return (height: (x: number, z: number) => number): Husky =>
    {
        const group = clone(scene);
        const mixer = new AnimationMixer(group);
        const action = (name: string) =>
        {
            const clip = animations.find(a => a.name === name);
            if (!clip) {throw new Error(`Missing husky action ${name}`);}
            return mixer.clipAction(clip).play();
        };
        const glance = action("Glance");
        const gait = action("Stride");
        const legs = Array.from({ length: 4 }, (_, i) => leg(group, i, height));
        const hip = joint(group, "Hip");
        const ribs = joint(group, "Ribs");
        const neck = joint(group, "Ruff");
        const head = joint(group, "Head");
        const brush = joint(group, "Brush");
        const tufts = joint(group, "Tufts");
        // Restore the sampled transforms before each update. The mixer skips writes
        // for unchanged tracks, including during a pause.
        const adjusted = [hip, ribs, neck, head, brush].map(bone => ({ bone, q: bone.quaternion.clone(), p: bone.position.clone() }));
        const tug = new Vector3();
        let stride = 0;
        let last = 0;
        return {
            group, tug,
            move: ({ speed, travelled, effort, time, alert, glance: turn }, place, countdown, showTufts) =>
            {
                const running = Math.min(1, speed / 1.2);
                const fast = Math.max(0, Math.min(1, (speed - 3.8) / 2.8));
                const length = 0.82 + 0.185 * Math.min(10, speed);
                stride = travelled < last ? 0 : stride + (travelled - last) / length;
                last = travelled;
                for (const { bone, q, p } of adjusted) {bone.quaternion.copy(q); bone.position.copy(p);}
                glance.time = Math.max(0, Math.min(glance.getClip().duration, 2.78 - countdown));
                gait.time = stride % 1;
                gait.weight = running * (0.32 + 0.68 * fast);
                mixer.update(0);
                for (const { bone, q, p } of adjusted) {q.copy(bone.quaternion); p.copy(bone.position);}
                hip.position.x += 0.011 * Math.sin(2.1 * time) * (1 - running);
                ribs.position.y -= 0.035 * effort;
                ribs.position.z -= 0.023 * effort;
                neck.rotateX(-0.32 * effort - 0.14 * running + 0.45 * alert);
                neck.rotateY(turn);
                head.rotateX(0.23 * effort);
                brush.rotateX(-0.65 * (1 - running));
                brush.rotateY(0.21 * Math.sin(time * 5) * (1 - running));
                tufts.visible = showTufts;
                for (const solve of legs) {solve(place, stride, length, running, fast);}
                tug.set(0, 0.049, 0.152).applyQuaternion(hip.quaternion).add(hip.position).applyQuaternion(group.quaternion).add(group.position);
            },
        };
    };
}
