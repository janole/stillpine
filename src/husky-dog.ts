import { attribute, cameraPosition, color, cross, mix, modelWorldMatrixInverse, normalize, positionGeometry, positionLocal, smoothstep, tangentLocal, uniform, vec4 } from "three/tsl";
import type { Object3D } from "three/webgpu";
import { Bone, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Skeleton, SkinnedMesh, SphereGeometry, Vector3 } from "three/webgpu";

import type { Coat, Growth, Strands } from "./husky-coat.ts";
import { growCoat, skinColours } from "./husky-coat.ts";
import { huskyHarness } from "./husky-harness.ts";
import type { BonePlace, JointName } from "./husky-rig.ts";
import { boneNumber, bones, joints } from "./husky-rig.ts";
import type { Skin } from "./husky-shape.ts";
import { huskySkins } from "./husky-shape.ts";
import { isoSurface } from "./iso-surface.ts";

// The husky as three.js objects: skins and strands on one skeleton, with eyes, lids, nose,
// tongue and whiskers riding on its bones. Several dogs share all shapes and differ in their colours. Everything is made here from numbers; nothing is loaded.

/** What tells one dog from another: its coat, the colour of its left and right eye, and its nose. */
export interface Look { coat: Coat; eyes: readonly [string, string]; nose?: string }

/** How much of it is made: strands, and how coarse the skins are. The race dogs wear a harness and leave out the whiskers. */
export interface Build extends Omit<Growth, "pressed"> { coarse?: number; racing?: boolean }

/** One dog. Its group stands on the ground, nose towards -z. */
export interface HuskyModel
{
    group: Group;
    /** Draws at least this share of the strands grown, each that much wider, and returns how many. */
    thin: (share: number) => number;
    /** Puts every bone in place. `lids` is 0 for open eyes; `sway` is where loose fur swings, in metres, `tongue` how far that hangs out. */
    pose: (places: readonly BonePlace[], lids: number, sway: Vector3, tongue: number) => void;
}

/** A surface with bones, but no colours yet. */
function boned({ positions, normals, bones: own, weights, indices }: Pick<Skin, "positions" | "normals" | "bones" | "weights" | "indices">): BufferGeometry
{
    const made = new BufferGeometry();
    made.setAttribute("position", new BufferAttribute(positions, 3));
    made.setAttribute("normal", new BufferAttribute(normals, 3));
    made.setAttribute("skinIndex", new BufferAttribute(own, 4));
    made.setAttribute("skinWeight", new BufferAttribute(weights, 4));
    made.setIndex(indices);
    return made;
}

function furGeometry(strands: Strands): BufferGeometry
{
    const made = new BufferGeometry();
    made.setAttribute("position", new BufferAttribute(strands.positions, 3));
    made.setAttribute("normal", new BufferAttribute(strands.normals, 4, true));
    made.setAttribute("tangent", new BufferAttribute(strands.tangents, 4, true));
    made.setAttribute("ribbon", new BufferAttribute(strands.ribbon, 4));
    made.setAttribute("skinIndex", new BufferAttribute(strands.bones, 4));
    made.setAttribute("skinWeight", new BufferAttribute(strands.weights, 4, true));
    made.setIndex(new BufferAttribute(strands.indices, 1));
    return made;
}

/** The same surface in another dog's colours. The buffers are shared. */
function painted(shape: BufferGeometry, name: string, colours: BufferAttribute): BufferGeometry
{
    const made = new BufferGeometry();
    for (const [key, attribute] of Object.entries(shape.attributes)) {made.setAttribute(key, attribute);}
    made.setAttribute(name, colours);
    made.setIndex(shape.index);
    return made;
}

/** Fur turned to the eye, so that every strand shows its width. */
function furMaterial(sway: ReturnType<typeof uniform<"vec3", Vector3>>, wider: ReturnType<typeof uniform<"float", number>>): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0 });
    const ribbon = attribute<"vec4">("ribbon", "vec4");
    const shade = attribute<"vec4">("shade", "vec4");
    const along = ribbon.y;
    const centre = positionLocal.add(sway.mul(ribbon.z.mul(along).mul(along)));
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const across = normalize(cross(tangentLocal, eye.sub(centre)));
    material.positionNode = centre.add(across.mul(ribbon.x.mul(ribbon.w).mul(wider).mul(0.001)));
    material.colorNode = shade.xyz.mul(shade.xyz);
    return material;
}

/** Iris, pupil and the dark rim, painted by angle from the middle of the eye. */
function eyeMaterial(iris: string): MeshPhysicalNodeMaterial
{
    const material = new MeshPhysicalNodeMaterial({ roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 });
    const p = normalize(positionGeometry);
    const off = p.xy.length();
    const rays = p.x.div(off.add(0.001)).mul(23).sin().mul(p.y.div(off.add(0.001)).mul(19).sin()).mul(0.12);
    const inner = mix(color(iris).mul(1.25), color(iris).mul(0.7), smoothstep(0.42, 0.8, off.add(rays)));
    const ring = mix(inner, color("#0c1420"), smoothstep(0.7, 0.86, off));
    const white = mix(ring, color("#8d8780"), smoothstep(0.9, 0.95, off));
    material.colorNode = mix(color("#030304"), white, smoothstep(0.42, 0.47, off));
    return material;
}

/** Makes one dog for each look. */
export function createHuskies(looks: readonly Look[], { coarse = 1, racing = false, ...growth }: Build): HuskyModel[]
{
    const skins = Object.values(huskySkins(coarse));
    const harness = racing ? huskyHarness() : undefined;
    const strands = growCoat(skins, looks.map(({ coat }) => coat), { ...growth, pressed: harness?.pressed });
    const fur = furGeometry(strands);
    const bare = skins.map(skin => ({ skin, shape: boned(skin) }));
    const webbing = harness && painted(boned(harness.webbing), "color", new BufferAttribute(harness.webbing.colours, 3));
    return looks.map((look, i) => assemble(look, {
        skins: bare.map(({ skin, shape }) => painted(shape, "color", new BufferAttribute(skinColours(skin, look.coat), 3))),
        fur: painted(fur, "shade", new BufferAttribute(strands.colours[i] ?? new Uint8Array(), 4, true)),
        sown: strands.sown, webbing, whiskers: !racing,
    }));
}

/** Hangs the surfaces of one dog on its own skeleton and gives it a face. */
function assemble({ eyes, nose: noseColour = "#121114" }: Look, { skins, fur, sown, webbing, whiskers }: { skins: BufferGeometry[]; fur: BufferGeometry; sown: readonly number[]; webbing?: BufferGeometry; whiskers: boolean }): HuskyModel
{
    const group = new Group();
    const list = bones.map(({ name, at }) =>
    {
        const bone = new Bone();
        bone.name = name;
        bone.position.copy(at);
        group.add(bone);
        return bone;
    });
    const skeleton = new Skeleton(list, bones.map(({ at }) => new Matrix4().makeTranslation(-at.x, -at.y, -at.z)));
    const hang = (joint: JointName, side: number, mesh: Object3D): void => { list[boneNumber(joint, side)]?.add(mesh); };
    const dress = (geometry: BufferGeometry, material: MeshStandardNodeMaterial, shadow: boolean): void =>
    {
        const mesh = new SkinnedMesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        group.add(mesh);
        mesh.bind(skeleton, new Matrix4());
    };

    const hide = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7 });
    for (const skin of skins) {dress(skin, hide, true);}
    if (webbing) {dress(webbing, new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 }), false);}

    const sway = uniform(new Vector3());
    const wider = uniform(1);
    dress(fur, furMaterial(sway, wider), false);

    const wet = new MeshPhysicalNodeMaterial({ color: noseColour, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    const lidsOf: Object3D[] = [];
    const [ex, ey, ez] = joints.eye;
    const [hx, hy, hz] = joints.head;
    for (const side of [-1, 1])
    {
        const ball = new Mesh(new SphereGeometry(0.0158, 32, 24), eyeMaterial(eyes[side < 0 ? 0 : 1]));
        // The iris is painted round z; the eyes look ahead and a little out.
        ball.rotation.y = -side * 0.12;
        hang("eye", side, ball);
        // The same small light in both eyes brings them to life.
        const glint = new Mesh(new SphereGeometry(0.0026, 10, 8), new MeshBasicNodeMaterial({ color: "#ffffff" }));
        glint.position.set(-0.0052, 0.0066, -0.0133);
        hang("eye", side, glint);
        // Two shells close over the ball like lids. They belong to the head, not to the gaze.
        for (const upper of [true, false])
        {
            const shell = new Mesh(new SphereGeometry(0.017, 28, 12, 0, 2 * Math.PI, 0, Math.PI / 2), new MeshStandardNodeMaterial({ color: "#1b1a1e", roughness: 0.55 }));
            shell.position.set(side * ex - hx, ey - hy, ez - hz);
            shell.rotation.set(0, -side * 0.3, side * (upper ? -0.1 : 0.12), "YXZ");
            shell.userData = { upper };
            shell.castShadow = false;
            hang("head", 0, shell);
            lidsOf.push(shell);
        }
    }

    const noseField = (x: number, y: number, z: number): number =>
    {
        const side = Math.abs(x);
        const ball = (cx: number, cy: number, cz: number, r: number, sy = 1): number => Math.hypot(side - cx, (y - cy) / sy, z - cz) - r;
        const soft = (a: number, b: number, k: number): number => Math.min(a, b) - Math.max(0, k - Math.abs(a - b)) ** 2 / (4 * k);
        const d = soft(ball(0.0065, 0.691, -0.4785, 0.0135, 0.82), ball(0, 0.68, -0.4805, 0.0075, 1.1), 0.01);
        return -soft(-d, ball(0.0105, 0.6875, -0.4925, 0.0042, 0.8), 0.004);
    };
    const nose = isoSurface(noseField, { low: [-0.03, 0.66, -0.52], count: [51, 41, 44], cell: 0.0012 });
    const noseShape = new BufferGeometry();
    noseShape.setAttribute("position", new Float32BufferAttribute(nose.positions, 3));
    noseShape.setIndex(nose.indices);
    noseShape.computeVertexNormals();
    noseShape.translate(-hx, -hy, -hz);
    hang("head", 0, new Mesh(noseShape, wet));

    const flesh = new MeshPhysicalNodeMaterial({ color: "#d0626a", roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const tongue: Mesh[] = [];
    const slab = (joint: "tongue" | "lick", long: number, wide: number): void =>
    {
        const mesh = new Mesh(new SphereGeometry(1, 20, 14).scale(wide, 0.0032, long).translate(0, 0, joint === "lick" ? -long * 0.62 : -long * 0.5), flesh);
        mesh.castShadow = true;
        hang(joint, 0, mesh);
        tongue.push(mesh);
    };
    slab("tongue", 0.036, 0.0125);
    slab("lick", 0.028, 0.0138);

    const whisker = new MeshStandardNodeMaterial({ color: "#e9e6df", roughness: 0.5 });
    for (const side of whiskers ? [-1, 1] : [])
    {
        for (let i = 0; i < 9; i++)
        {
            const row = i % 3;
            const spike = new Mesh(new SphereGeometry(1, 4, 3).scale(0.0003, 0.0003, 0.024).translate(0, 0, 0.022), whisker);
            spike.position.set(side * 0.029 - hx, 0.669 + 0.005 * row - hy, -0.445 + 0.009 * Math.floor(i / 3) - hz);
            spike.rotation.set(0.12 - 0.16 * row, side * (0.95 + 0.12 * Math.floor(i / 3)), 0, "YXZ");
            hang("head", 0, spike);
        }
    }

    return {
        group,
        thin: share =>
        {
            const all = sown.at(-1) ?? 0;
            const count = sown.find(some => some >= share * all - 1) ?? all;
            fur.setDrawRange(0, 9 * count);
            wider.value = Math.sqrt(all / Math.max(1, count));
            return count;
        },
        pose: (places, lids, swing, out) =>
        {
            for (const [i, { p, q, size }] of places.entries())
            {
                list[i]?.position.copy(p);
                list[i]?.quaternion.copy(q);
                list[i]?.scale.setScalar(size);
            }
            sway.value.copy(swing);
            for (const part of tongue) {part.visible = out > 0.05;}
            for (const shell of lidsOf)
            {
                const upper = (shell.userData as { upper: boolean }).upper;
                // A dome sits on top at 0 and swings forward over the eye; the lower one hardly moves.
                shell.rotation.x = upper ? 0.43 - 0.81 * lids : Math.PI - 0.6 + 0.24 * lids;
            }
        },
    };
}
