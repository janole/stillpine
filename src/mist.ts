import { cameraPosition, dot, float, Fn, max, mix, mx_fractal_noise_float, positionWorld, pow, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Camera, Node, NodeFrame, Texture } from "three/webgpu";
import { DataTexture, LinearFilter, RepeatWrapping } from "three/webgpu";

import type { Daylight, MistConditions } from "./daylight.ts";
import { tiledNoise } from "./noise.ts";
import type { Air } from "./sky.ts";
import { horizon } from "./world-tile.ts";

// Morning air: a clear sky seen through mist that thins with height. Its layers, a thin haze, the
// ground mist and a shallow bank on the lake, fall off exponentially, so the amount along any line
// of sight has a closed form and every surface works out its own without a pass or a march. The sky
// takes the same mist out to the world's edge, which is where the forest dissolves into it.
//
// Patches of a tiling noise drift through the ground mist, fixed to the world: each surface reads
// them at a few points along its line of sight, so they pass by with the trees rather than swim
// with the camera. The sunlit share of the glow comes from the shafts (shafts.ts), or is one
// constant without them.

/** Where the shaft pass leaves the sunlit share of the mist up to each distance in metres, one per channel. */
export const shaftSlices = [8, 20, 45, 95] as const;

/** What the shaft pass needs to know of the mist, and where to put its result. */
export interface ShaftMist
{
    /** Relative density of the mist at a world position. */
    density: (point: Node<"vec3">) => Node<"float">;
    show: (map: Texture) => void;
}

/** The air of a condition with mist, thickest at `level`, the lake's surface. `camera` is the walker's; any other view is the lake's mirror. */
export function mistyAir({ mist, sky, sun }: Daylight & { mist: MistConditions }, level: number, camera: Camera, beams: boolean): Air & { shafts: ShaftMist }
{
    const clock = uniform(0);
    const towardsSun = vec3(...sun.direction);
    const patchMap = noiseMap();
    // The mirror's eye is under the lake, so its mist begins at the surface. The water adds the
    // mist in front of itself, shafts included.
    const mirrored = uniform(0).onRenderUpdate((frame: NodeFrame) => frame.camera === camera ? 0 : 1);

    // Two scales sliding over each other, so the patches change shape as they drift.
    const patches = (xz: Node<"vec2">) =>
    {
        const slow = texture(patchMap, xz.div(130).sub(vec2(0.0042, 0.002).mul(clock))).level(float(0)).r;
        const quick = texture(patchMap, xz.yx.div(47).sub(vec2(0.004, 0.0125).mul(clock))).level(float(0)).r;
        return slow.mul(0.65).add(quick.mul(0.35)).sub(0.5).mul(2.6 * mist.patches).add(1).max(0.08);
    };

    // The mean of e^(−(y − level) / depth) between two heights, from its integral. Below the lake's
    // surface the density stays level, for the hollows; the bank on the lake falls off there again.
    const column = (y: Node<"float">, depth: number, hollows: boolean) =>
    {
        const h = y.sub(level);
        const above = h.abs().div(depth).negate().exp().oneMinus().mul(depth);
        return h.greaterThan(0).select(above, hollows ? h : above.negate());
    };
    const mean = (from: Node<"float">, to: Node<"float">, depth: number, hollows = true) =>
    {
        const rise = to.sub(from);
        const flat = rise.abs().lessThan(0.05);
        const middle = from.add(to).mul(0.5).sub(level);
        const falling = (hollows ? middle.max(0) : middle.abs()).div(depth).negate().exp();
        return flat.select(falling, column(to, depth, hollows).sub(column(from, depth, hollows)).div(flat.select(1, rise)));
    };

    /** Share of the light lost on the way from the eye, or from the water in the mirror, to a point `distance` from the eye. */
    const amount = (ray: Node<"vec3">, distance: Node<"float">) =>
    {
        const skipped = mirrored.mul(float(level).sub(cameraPosition.y).div(ray.y.max(1e-4))).min(distance);
        const from = cameraPosition.add(ray.mul(skipped));
        const path = distance.sub(skipped);
        const to = from.y.add(ray.y.mul(path));
        const reach = path.min(110);
        const at = (share: number) => patches(from.xz.add(ray.xz.mul(reach.mul(share))));
        const drifting = at(0.18).add(at(0.5)).add(at(0.85)).div(3);
        const low = mean(from.y, to, mist.groundDepth).mul(mist.ground).add(mean(from.y, to, mist.lakeDepth, false).mul(mist.lake));
        const thickness = mean(from.y, to, mist.airDepth).mul(mist.air).add(low.mul(drifting));
        return thickness.mul(path).mul(path.div(path.add(mist.clear))).negate().exp().oneMinus();
    };

    /** The mist's own light along a ray, with `lit` of the sun reaching it. */
    const scattered = (ray: Node<"vec3">, lit: Node<"float">) =>
    {
        const facing = dot(ray, towardsSun);
        const ambient = mix(vec3(...mist.away), vec3(...mist.towards), smoothstep(-0.7, 0.9, facing));
        const near = max(facing, 0);
        const glow = pow(near, 4).mul(mist.wide).add(pow(near, 40).mul(mist.tight)).add(0.06);
        return ambient.add(vec3(...mist.glow).mul(glow.mul(lit)));
    };

    const clear = (ray: Node<"vec3">) =>
    {
        const up = ray.y;
        const above = mix(vec3(...sky.horizon), vec3(...sky.zenith), pow(smoothstep(0, 0.9, up), 0.6));
        const dome = mix(vec3(...sky.ground), above, smoothstep(-0.06, 0.02, up));
        // Thin high streaks, long across the wind.
        const deck = ray.xz.div(max(up, 0.08)).mul(vec2(0.35, 1.1));
        const streaks = mx_fractal_noise_float(deck, 3, 2, 0.5).mul(smoothstep(0.04, 0.35, up)).mul(sky.texture).add(1);
        const near = max(dot(ray, towardsSun), 0);
        const glow = pow(near, 5).mul(0.35).add(pow(near, 60).mul(0.9)).add(pow(near, 1800).mul(6));
        return dome.mul(streaks).add(vec3(...sky.glow).mul(glow));
    };

    const map = texture(emptyMap());
    const lit = (distance: Node<"float">): Node<"float"> =>
    {
        if (!beams) {return float(mist.lit);}
        const share = map.sample(screenUV).level(float(0));
        const [a, b, c, d] = shaftSlices;
        const nearer = mix(share.x, share.y, smoothstep(a, b, distance));
        const farther = mix(share.z, share.w, smoothstep(c, d, distance));
        const seen = mix(nearer, farther, smoothstep(b, c, distance));
        return mix(seen, mist.lit, mirrored);
    };

    const skyColour = Fn(([direction]: [Node<"vec3">]) =>
    {
        const distance = float(horizon);
        return mix(clear(direction), scattered(direction, lit(distance)), amount(direction, distance));
    });

    const surfaceHaze = () =>
    {
        const seen = Fn(() =>
        {
            const toSurface = positionWorld.sub(cameraPosition).toVar();
            const distance = toSurface.length().toVar();
            const ray = toSurface.div(distance).toVar();
            const share = amount(ray, distance);
            return vec4(scattered(ray, lit(distance)), share);
        })().toVar();
        const toSurface = positionWorld.sub(cameraPosition);
        const fade = smoothstep(horizon - 35, horizon, toSurface.length());
        // Only the far rim needs the sky's own colour behind the mist.
        return { colour: mix(seen.rgb, skyColour(toSurface.normalize()), fade), amount: mix(seen.a, 1, fade) };
    };

    return {
        beyondWater: true,
        skyColour,
        surfaceHaze,
        update: time => { clock.value = time; },
        shafts: {
            density: point =>
            {
                const h = point.y.sub(level).max(0);
                const layer = (depth: number, strength: number) => h.div(depth).negate().exp().mul(strength);
                const drifting = layer(mist.groundDepth, mist.ground).add(layer(mist.lakeDepth, mist.lake));
                return layer(mist.airDepth, mist.air).add(drifting.mul(patches(point.xz)));
            },
            show: result => { map.value = result; },
        },
    };
}

function noiseMap(): DataTexture
{
    const size = 128;
    const map = new DataTexture(tiledNoise(7, size), size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

// Shown until the first shaft pass, which needs the shadow maps of a drawn frame.
function emptyMap(): DataTexture
{
    const map = new DataTexture(new Uint8Array(4).fill(128), 1, 1);
    map.needsUpdate = true;
    return map;
}
