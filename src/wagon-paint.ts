import { cameraPosition, color, float, mix, modelWorldMatrix, mx_noise_float, normalWorld, positionWorld, reflect, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, MeshPhysicalNodeMaterial, Vector3 } from "three/webgpu";

import type { Daylight, Rgb } from "./daylight.ts";

// Paint, left out by `?off=paint`: a worn clear coat that mirrors a procedural treeline. The scene has no
// environment map, and a treeline in the shader needs no texture, no extra pass and no second code path.
// In mist the mirrored trees fade and the side towards the sun glows. Without mist those terms are zero.

// Metres to the mirrored trees, and from the body down to the mirrored road.
export const treesAway = 30;
const roadBelow = 1.2;

const black: Rgb = [0, 0, 0];
const clearAir = { air: 0, ground: 0, airDepth: 1, groundDepth: 1, towards: black, away: black, glow: black, wide: 0, lit: 0 };

/** The light the paint and glass mirror. `set` changes it in place. */
export type ReflectedLight = ReturnType<typeof reflectedLight>;

/** Reads what the wagon mirrors out of a lighting condition. */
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
    return { horizon: horizon.rgb, zenith: zenith.rgb, highlight, openSky, veiled, set };
}

/** Sky above ragged crowns, dark forest under them and road below, along the mirrored view. */
function surroundings(ray: Node<"vec3">, soften: Node<"float">, light: ReflectedLight)
{
    const heading = ray.xz.div(ray.xz.length().max(0.001));
    const forward = modelWorldMatrix.mul(vec4(0, 0, -1, 0)).xz;
    // Trees stand back where the road opens the forest ahead and behind.
    const clearing = smoothstep(0.7, 1, heading.dot(forward).abs());
    // Sampling along the road as well lets the crowns drift past while driving.
    const trees = mx_noise_float(vec3(heading.mul(5), positionWorld.x.add(positionWorld.z).mul(0.09)));
    const crowns = mix(float(0.52), float(0.2), clearing).add(trees.mul(0.17));
    const sky = light.openSky(mix(light.horizon, light.zenith, smoothstep(0.1, 0.9, ray.y)), ray);
    const forest = mix(color(0.2, 0.19, 0.16), color(0.045, 0.058, 0.04), smoothstep(-0.3, 0.02, ray.y));
    const distance = float(roadBelow).div(ray.y.negate().max(roadBelow / treesAway));
    return mix(light.veiled(forest, ray, distance), sky, smoothstep(crowns.sub(soften), crowns.add(soften), ray.y));
}

/** Clear-coated material and the light it mirrors. `painted` masks the enamel, `dust` (0 to about 0.6) dulls and blurs its reflections and `light` is what they show. */
export function clearCoat(painted: Node<"float">, dust: Node<"float">, light: ReflectedLight)
{
    const material = new MeshPhysicalNodeMaterial();
    const worn = dust.mul(1.7).min(1);
    const coat = painted.mul(worn.mul(0.85).oneMinus());
    material.clearcoatNode = coat.mul(light.highlight);
    material.specularIntensityNode = painted.mul(light.highlight.oneMinus()).oneMinus();
    // Only the sun's highlight depends on this. A smoother coat burns the bonnet's fold to a white stripe.
    material.clearcoatRoughnessNode = mix(float(0.52), float(0.7), worn);
    const view = cameraPosition.sub(positionWorld).normalize();
    // A rough coat never reaches a mirror's full strength at the edge.
    const fresnel = normalWorld.dot(view).clamp(0, 1).oneMinus().pow(5).mul(0.36).add(0.045);
    const ray = reflect(view.negate(), normalWorld);
    const mirrored = surroundings(ray, mix(float(0.18), float(0.4), worn), light).mul(fresnel).mul(coat);
    // The even part of the plain paint's sky sheen, which keeps the same spruce in the shade.
    const sheen = light.zenith.mul(coat).mul(0.015);
    return { material, gleam: mirrored.add(sheen) };
}
