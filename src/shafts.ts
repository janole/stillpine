import { float, Fn, int, Loop, max, mod, screenCoordinate, screenUV, step, texture, textureSize, uniform, vec2, vec4 } from "three/tsl";
import type { LightShadow, Node, PerspectiveCamera, Texture } from "three/webgpu";
import { Matrix4, Vector2, Vector3 } from "three/webgpu";

import type { ShaftMist } from "./mist.ts";
import { shaftSlices } from "./mist.ts";
import type { View } from "./renderer.ts";

// Beams of sunlight in the mist. A small pass marches each line of sight through the sun's shadow
// maps and keeps the sunlit share of the mist up to four distances. Every surface then reads the
// share up to itself, so the beams stop at trunks and leaves with crisp edges although the pass is
// coarse and never sees the scene's depth.
//
// The pass runs before the frame, on the shadow maps and matrices of the frame before. Those agree
// with each other, and the forest stands still, so nothing trails. A 4 × 4 ordered offset along the
// ray turns the gaps between steps into a pattern that the second pass averages away exactly.

const steps = 20;
const height = 216;

/** Adds the passes that light the mist, until disposed. `maps` lists the shadow maps, nearest first, once they exist; while `idle` there is no mist to light, and while `early` the maps have not been drawn. */
export function addShafts(mist: ShaftMist, camera: PerspectiveCamera, maps: () => readonly LightShadow[], addScreenPass: View["addScreenPass"], early: () => boolean, idle?: () => boolean): { dispose: () => void } | undefined
{
    const eye = uniform(new Vector3());
    const world = uniform(new Matrix4());
    const lens = uniform(new Vector2());
    const drawn = addScreenPass({
        height,
        early,
        idle,
        node: () =>
        {
            const shadows = maps();
            if (shadows.length === 0 || shadows.some(({ map }) => !map?.depthTexture)) {return undefined;}
            return march(mist, eye, world, lens, shadows);
        },
        update: () =>
        {
            eye.value.setFromMatrixPosition(camera.matrixWorld);
            world.value.copy(camera.matrixWorld);
            lens.value.set(1 / (camera.projectionMatrix.elements[0]), 1 / (camera.projectionMatrix.elements[5]));
        },
    });
    if (!drawn)
    {
        console.warn("Drawing the mist without sunbeams: this device has no float render targets.");
        return undefined;
    }
    let shown = false;
    const averaged = addScreenPass({
        height,
        early,
        idle,
        node: () =>
        {
            const raw = drawn.result();
            return raw && average(raw);
        },
        ready: result =>
        {
            shown = true;
            mist.show(result);
        },
    });
    return {
        dispose: () =>
        {
            // Unless these beams were only prepared, and others are on show.
            if (shown) {mist.show();}
            averaged?.dispose();
            drawn.dispose();
        },
    };
}

function march(mist: ShaftMist, eye: Node<"vec3">, world: Node<"mat4">, lens: Node<"vec2">, shadows: readonly LightShadow[])
{
    const sunlit = shadows.map(shadow => sunlight(shadow));
    return Fn(() =>
    {
        const across = screenUV.mul(vec2(2, -2)).add(vec2(-1, 1)).mul(lens);
        const ray = world.mul(vec4(across, -1, 0)).xyz.normalize().toVar();
        const far = shaftSlices[3];
        const slices = vec4(...shaftSlices);
        const offset = ordered().toVar();
        const lit = vec4(0).toVar();
        const total = vec4(0).toVar();
        const passed = float(0).toVar();
        const before = float(0).toVar();
        Loop(steps, ({ i }) =>
        {
            // Closer steps near the eye, where the beams are narrow on screen.
            const after = float(i).add(1).div(steps).pow(1.5).mul(far).toVar();
            const stride = after.sub(before);
            const distance = before.add(stride.mul(offset));
            const point = eye.add(ray.mul(distance)).toVar();
            const thickness = mist.density(point, distance).mul(stride).toVar();
            // What reaches the eye from here, dimmed by the mist in between.
            const weight = passed.negate().exp().mul(thickness);
            // Each map answers inside its own box, the nearest map first. The farthest lights the rest.
            const share = sunlit.reduceRight<Node<"float">>((rest, at) =>
            {
                const { inside, open } = at(point);
                return inside.select(open, rest);
            }, float(1)).toVar();
            const counted = step(before, slices);
            lit.addAssign(counted.mul(weight.mul(share)));
            total.addAssign(counted.mul(weight));
            passed.addAssign(thickness);
            before.assign(after);
        });
        return lit.div(max(total, 1e-5));
    })();
}

function sunlight({ matrix, map }: LightShadow)
{
    const depth = map?.depthTexture;
    if (!depth) {throw new Error("The shadow maps must be drawn before the shafts.");}
    const project = uniform(matrix);
    return (point: Node<"vec3">) =>
    {
        const at = project.mul(vec4(point, 1)).xyz;
        const uv = vec2(at.x, at.y.oneMinus());
        const edge = uv.sub(0.5).abs();
        return {
            inside: max(edge.x, edge.y).lessThan(0.49).and(at.z.lessThan(1)),
            open: texture(depth, uv).compare(at.z.sub(0.0005)).r,
        };
    };
}

// The 4 × 4 Bayer order as offsets between zero and one.
function ordered()
{
    const cell = mod(screenCoordinate.xy.floor(), 4);
    const bit = (v: Node<"vec2">) => mod(v.x.mul(2).add(v.y.mul(3)), 4);
    return bit(mod(cell, 2)).mul(4).add(bit(cell.div(2).floor())).add(0.5).div(16);
}

function average(raw: Texture)
{
    const size = vec2(textureSize(texture(raw), int(0)) as unknown as Node<"ivec2">);
    const sum = [-0.5, 1.5].flatMap(x => [-0.5, 1.5].map(y =>
        texture(raw, screenCoordinate.xy.add(vec2(x, y)).div(size)) as Node<"vec4">)).reduce((a, b) => a.add(b));
    return sum.div(4);
}
