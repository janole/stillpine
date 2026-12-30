import { cameraPosition, dot, float, Fn, If, max, mix, mx_fractal_noise_float, positionWorld, pow, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Camera, Node, NodeFrame, Texture } from "three/webgpu";
import { DataTexture, LinearFilter, RepeatWrapping, Vector2 } from "three/webgpu";

import type { Daylight, MistConditions } from "./daylight.ts";
import type { Lake } from "./lakes.ts";
import { mistLevel } from "./lakes.ts";
import { tiledNoise } from "./noise.ts";
import type { Air } from "./sky.ts";
import { openHaze } from "./sky.ts";
import type { Terrain } from "./terrain.ts";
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

// Metres along a line of sight that share one reading of the patches, and where it is taken.
const stretches: readonly { end?: number; at: number }[] = [
    { end: 22, at: 11 },
    { end: 60, at: 40 },
    { at: 90 },
];

// Metres of mist in front of the sky where no forest ends it.
const openReach = 20_000;

/** Where the shaft pass leaves the sunlit share of the mist up to each distance in metres, one per channel. */
export const shaftSlices = [8, 20, 45, 95] as const;

/** What the shaft pass needs to know of the mist, and where to put its result. */
export interface ShaftMist
{
    /** Extinction per metre at a world position, `distance` from the eye. */
    density: (point: Node<"vec3">, distance: Node<"float">) => Node<"float">;
    /** Without a map, the even light from before the first pass. */
    show: (map?: Texture) => void;
}

/** The air of a condition with mist, thickest at the surface of the lake near the walker. `camera` is the walker's; any other view is the lake's mirror. In `open` country the mist goes on to the mountains, whose peaks stand above it. */
export function mistyAir(conditions: Daylight & { mist: MistConditions }, { lakes, home, lakeAt }: Terrain, camera: Camera, beams: boolean, open = false): Air & { shafts: ShaftMist }
{
    const { mist, sky, sun } = conditions;
    const clock = uniform(0);
    // The nearest lake changes only where both are lost in the haze. The mist's level glides instead.
    const level = uniform(home.level);
    const surface = uniform(home.level);
    const middle = uniform(new Vector2(home.x, home.z));
    const radius = uniform(home.radius);
    let near: Lake = home;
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

    const ground = (xz: Node<"vec2">) =>
        mix(mist.overLake, 1, smoothstep(0.75, 1.15, xz.sub(middle).length().div(radius))).mul(mist.ground);

    // The integral of e^(−(y − level) / depth) over height, from the lake's surface up. Below it the
    // density stays level, for the hollows; the bank on the lake falls off there again.
    const column = (y: Node<"float">, depth: number, hollows = true) =>
    {
        const h = y.sub(level);
        const above = h.abs().div(depth).negate().exp().oneMinus().mul(depth);
        return h.greaterThan(0).select(above, hollows ? h : above.negate());
    };

    /** Share of the light lost on the way from the eye, or from the water in the mirror, to a point `distance` from the eye. */
    const amount = (ray: Node<"vec3">, distance: Node<"float">) =>
    {
        const skipped = mirrored.mul(surface.sub(cameraPosition.y).div(ray.y.max(1e-4))).min(distance);
        const from = cameraPosition.add(ray.mul(skipped)).toVar();
        const path = distance.sub(skipped).toVar();
        // Never quite level, so that a difference in height always tells the length of the way.
        const climb = ray.y.lessThan(0).select(ray.y.min(-3e-4), ray.y.max(3e-4)).toVar();
        // The mist up to each end of a stretch, before the patches: the ground mist and the lake's bank.
        const upTo = (length: Node<"float"> | number) =>
        {
            const y = from.y.add(climb.mul(length)).toVar();
            return vec2(column(y, mist.groundDepth), column(y, mist.lakeDepth, false)).div(climb).toVar();
        };
        const ends = [upTo(0), ...stretches.map(({ end }) => upTo(end === undefined ? path : path.min(end)))];
        // The ground mist adds up over stretches with one patch reading each. Neither moves with
        // the surface, so a farther one always lies behind more mist.
        const low = stretches.map(({ at }, i) =>
        {
            const here = from.xz.add(ray.xz.mul(at)).toVar();
            const passed = (ends[i + 1] as Node<"vec2">).sub(ends[i] as Node<"vec2">);
            return passed.x.mul(ground(here)).add(passed.y.mul(mist.lake)).mul(patches(here));
        }).reduce((sum, part) => sum.add(part));
        const high = column(from.y.add(climb.mul(path)), mist.airDepth).sub(column(from.y, mist.airDepth)).div(climb);
        const thickness = high.mul(mist.air).add(low);
        return thickness.mul(path.div(path.add(mist.clear))).negate().exp().oneMinus();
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

    const empty = emptyMap();
    const map = texture(empty);
    const lit = (distance: Node<"float">): Node<"float"> =>
    {
        if (!beams) {return float(mist.lit);}
        const share = map.sample(screenUV).level(float(0));
        const [a, b, c, d] = shaftSlices;
        const nearer = mix(share.x, share.y, smoothstep(a, b, distance));
        const farther = mix(share.z, share.w, smoothstep(c, d, distance));
        const seen = mix(nearer, farther, smoothstep(b, c, distance));
        return mix(mix(mist.lit, seen, mist.shafts), mist.lit, mirrored);
    };

    const skyColour = Fn(([direction]: [Node<"vec3">]) =>
    {
        const distance = float(open ? openReach : horizon);
        return mix(clear(direction), scattered(direction, lit(distance)), amount(direction, distance));
    });

    const surfaceHaze = () =>
    {
        const seen = Fn(() =>
        {
            const toSurface = positionWorld.sub(cameraPosition).toVar();
            const distance = toSurface.length().toVar();
            const ray = toSurface.div(distance).toVar();
            const mistShare = amount(ray, distance);
            const share = open ? mistShare.oneMinus().mul(openHaze(conditions).oneMinus()).oneMinus() : mistShare;
            const haze = vec4(scattered(ray, lit(distance)), share).toVar();
            if (open) {return haze;}
            // Only the far rim needs the sky's own colour behind the mist.
            If(distance.greaterThan(horizon - 35), () =>
            {
                haze.assign(mix(haze, vec4(skyColour(ray), 1), smoothstep(horizon - 35, horizon, distance)));
            });
            return haze;
        })().toVar();
        return { colour: seen.rgb, amount: seen.a };
    };

    return {
        skyColour,
        surfaceHaze,
        beforeWater: surfaceHaze,
        update: (time, [x, , z]) =>
        {
            clock.value = time;
            level.value = mistLevel(lakes, x, z);
            const lake = lakeAt(x, z);
            if (lake === near) {return;}
            near = lake;
            surface.value = lake.level;
            middle.value.set(lake.x, lake.z);
            radius.value = lake.radius;
        },
        shafts: {
            density: (point, distance) =>
            {
                const h = point.y.sub(level);
                const layer = (depth: number, strength: Node<"float"> | number, height = h.max(0)) => height.div(depth).negate().exp().mul(strength);
                const drifting = layer(mist.groundDepth, ground(point.xz)).add(layer(mist.lakeDepth, mist.lake, h.abs()));
                // The stretch before the eye that stays nearly clear, as in `amount`.
                const past = distance.div(distance.add(mist.clear));
                return layer(mist.airDepth, mist.air).add(drifting.mul(patches(point.xz))).mul(past.mul(past.oneMinus().add(1)));
            },
            show: (result = empty) => { map.value = result; },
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
