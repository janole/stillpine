import { color, float, mix, smoothstep, uniform } from "three/tsl";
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
    // Extinction per metre and the metres of height it thins over, for the haze and the ground mist.
    const [air, airDepth, ground, groundDepth] = [uniform(0), uniform(1), uniform(0), uniform(1)];
    const set = ({ sky, mist, sun: { direction }, paintHighlight = 1 }: Daylight): void =>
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
        air.value = haze.air;
        ground.value = haze.ground;
        airDepth.value = haze.airDepth;
        groundDepth.value = haze.groundDepth;
    };
    set(initial);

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
    return { horizon: horizon.rgb, zenith: zenith.rgb, sun, highlight, openSky, veiled, set };
}

/** Sky above dark forest, along a mirrored view. `crowns` is how high the trees reach there, `soften` blurs their tops and `below` is how many metres down the ground lies. */
export function treeline(ray: Node<"vec3">, crowns: Node<"float">, soften: Node<"float">, below: number, light: ReflectedLight): Node<"vec3">
{
    const sky = light.openSky(mix(light.horizon, light.zenith, smoothstep(0.1, 0.9, ray.y)), ray);
    const forest = mix(color(0.2, 0.19, 0.16), color(0.045, 0.058, 0.04), smoothstep(-0.3, 0.02, ray.y));
    const distance = float(below).div(ray.y.negate().max(below / treesAway));
    return mix(light.veiled(forest, ray, distance), sky, smoothstep(crowns.sub(soften), crowns.add(soften), ray.y));
}
