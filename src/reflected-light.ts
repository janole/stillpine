import { color, float, mix, smoothstep, uniform, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, Vector3 } from "three/webgpu";

import type { Daylight, Rgb } from "./daylight.ts";

// What shiny things mirror. The scene has no environment map, and a treeline in the shader needs no
// texture, no extra pass and no second code path. In mist the mirrored trees fade and the side towards
// the sun glows. Without mist those terms are zero.

/** Metres to the mirrored trees. */
export const treesAway = 30;

const black: Rgb = [0, 0, 0];
const clearAir = { air: 0, ground: 0, airDepth: 1, groundDepth: 1, towards: black, away: black, glow: black, wide: 0, lit: 0 };

/** The light that paint, glass and steel mirror. `set` changes it in place. */
export type ReflectedLight = ReturnType<typeof reflectedLight>;

/** Reads what is mirrored out of a lighting condition. */
export function reflectedLight(initial: Daylight)
{
    const colour = () => uniform(new Color());
    const [horizon, zenith, glow, towards, away, scattered] = [colour(), colour(), colour(), colour(), colour(), colour()];
    const sun = uniform(new Vector3());
    const highlight = uniform(1);
    /** The share of the sky that heaped clouds cover. */
    const clouds = uniform(0);
    // Extinction per metre and the metres of height it thins over, for the haze and the ground mist.
    const [air, airDepth, ground, groundDepth] = [uniform(0), uniform(1), uniform(0), uniform(1)];
    const set = ({ sky, mist, cumulus, sun: { direction }, paintHighlight = 1 }: Daylight): void =>
    {
        const haze = mist ?? clearAir;
        horizon.value.setRGB(...sky.horizon);
        zenith.value.setRGB(...sky.zenith);
        // The overcast's bright break is too soft to show in worn paint.
        glow.value.setRGB(...mist ? sky.glow : black);
        towards.value.setRGB(...haze.towards);
        away.value.setRGB(...haze.away);
        scattered.value.setRGB(...haze.glow).multiplyScalar(haze.wide * haze.lit);
        sun.value.set(...direction);
        highlight.value = paintHighlight;
        clouds.value = cumulus ? 0.45 : 0;
        air.value = haze.air;
        ground.value = haze.ground;
        airDepth.value = haze.airDepth;
        groundDepth.value = haze.groundDepth;
    };
    set(initial);
    /** 0 among trees, 1 in open country. */
    const open = uniform(0);

    /** Light mirrored from `distance` metres away along a ray, or from the open sky, behind the mist before it. */
    const veiled = (light: Node<"vec3">, ray: Node<"vec3">, distance?: Node<"float">): Node<"vec3"> =>
    {
        const climb = ray.y.max(0.02);
        const lost = ([[air, airDepth], [ground, groundDepth]] as const).map(([strength, depth]) =>
        {
            const passed = distance ? distance.mul(climb).div(depth).negate().exp().oneMinus() : float(1);
            return strength.mul(depth).mul(passed).div(climb);
        }).reduce<Node<"float">>((sum, part) => sum.add(part), float(0));
        const facing = ray.dot(sun);
        const mist = mix(away.rgb, towards.rgb, smoothstep(-0.7, 0.9, facing)).add(scattered.rgb.mul(facing.max(0).pow(4)));
        return mix(light, mist, lost.negate().exp().oneMinus());
    };
    const openSky = (light: Node<"vec3">, ray: Node<"vec3">): Node<"vec3"> =>
        veiled(light.add(glow.rgb.mul(ray.dot(sun).max(0).pow(5).mul(0.35))), ray);
    return { horizon: horizon.rgb, zenith: zenith.rgb, sun, highlight, clouds, open, openSky, veiled, set };
}

/** Sky above dark forest, along a mirrored view. `crowns` is how high the trees reach there, `soften` blurs their tops and `below` is how many metres down the ground lies. */
export function treeline(ray: Node<"vec3">, crowns: Node<"float">, soften: Node<"float">, below: number, light: ReflectedLight): Node<"vec3">
{
    const sky = light.openSky(mix(light.horizon, light.zenith, smoothstep(0.1, 0.9, ray.y)), ray);
    const forest = mix(color(0.2, 0.19, 0.16), color(0.045, 0.058, 0.04), smoothstep(-0.3, 0.02, ray.y));
    const distance = float(below).div(ray.y.negate().max(below / treesAway));
    return mix(light.veiled(forest, ray, distance), sky, smoothstep(crowns.sub(soften), crowns.add(soften), ray.y));
}

// Open country as paint and glass mirror it: dry heath, and far slopes paling into the sky.
const heath = color(0.13, 0.112, 0.082);
const slopes = color(0.2, 0.22, 0.24);
const cloud = vec3(0.72, 0.74, 0.77);

/** What stands around a car along a mirrored view: the treeline, or low country under an open sky, as `light.open` says. */
export function horizonLine(ray: Node<"vec3">, crowns: Node<"float">, soften: Node<"float">, below: number, light: ReflectedLight): Node<"vec3">
{
    const clear = mix(light.horizon, light.zenith, smoothstep(0.02, 0.8, ray.y));
    const sky = light.openSky(mix(clear, cloud, light.clouds), ray);
    const country = mix(heath, slopes, smoothstep(-0.12, 0.02, ray.y));
    const open = mix(light.veiled(country, ray, float(below).div(ray.y.negate().max(0.01))), sky, smoothstep(float(0.1).sub(soften), float(0.1).add(soften), ray.y));
    return mix(treeline(ray, crowns, soften, below, light), open, light.open);
}
