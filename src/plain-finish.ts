import { attribute, cameraPosition, color, float, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, reflect, smoothstep, vec3 } from "three/tsl";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";

import type { ReflectedLight } from "./reflected-light.ts";
import { treesAway } from "./reflected-light.ts";
import { isSurface } from "./shell-parts.ts";
import { wornValues } from "./wagon-look.ts";
import { clearCoat } from "./wagon-paint.ts";

// The 4×4's simpler materials, drawn with `?off=materials`. wagon-materials.ts has the full ones.

/** The shell with one finish for everything but paint and lamps, kept for `?off=materials`. */
export function plainShell(coated: boolean, light: ReflectedLight)
{
    const finish = attribute("finish", "float");
    const p = positionLocal;
    const worn = wornValues();
    const grain = mx_noise_float(p.mul(95).add(worn.grain));
    const streak = mx_noise_float(p.mul(vec3(6, 21, 6)));
    const low = smoothstep(-0.66, -0.15, p.y.add(streak.mul(0.09))).oneMinus();
    const film = smoothstep(2.16, 2.24, p.z).mul(smoothstep(-0.1, 0.24, p.y).oneMinus()).mul(0.23);
    const dust = low.add(film).mul(grain.mul(0.36).add(streak.mul(0.13)).add(0.24)).clamp(0, 0.57);
    // Lamps keep their plain sheen under the clear coat of the panels beside them.
    const painted = isSurface("paint");
    const enamel = painted.add(isSurface("lamp"));
    const coating = coated ? clearCoat(painted, dust, light) : undefined;
    const material = coating?.material ?? new MeshStandardNodeMaterial();
    const tint = attribute("color", "vec3");
    material.colorNode = mix(mix(tint, tint.mul(worn.paint), painted), color(0xa08c72), dust.mul(enamel));
    // Under the coat, the enamel itself scatters the sun more widely.
    material.roughnessNode = finish.add(dust.mul(enamel)).add(coating ? painted.mul(0.16) : 0).min(1);
    const view = cameraPosition.sub(positionWorld).normalize();
    const grazing = normalWorld.dot(view).clamp(0, 1).oneMinus().pow(4);
    const reflection = reflect(view.negate(), normalWorld);
    const sky = smoothstep(-0.4, 0.45, reflection.y).mul(0.045);
    const sheen = light.zenith.mul(grazing.mul(0.13).add(sky).add(0.012));
    material.emissiveNode = coating ? sheen.mul(enamel.sub(painted)).add(coating.gleam) : sheen.mul(enamel);
    return material;
}

// Single outward faces leave the view from the seat clear. The reflected horizon
// moves across each pane as the walker passes it.
/** Windows that mirror a soft horizon, kept for `?off=materials`. */
export function plainGlazing(light: ReflectedLight)
{
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const view = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(view, normalWorld);
    const treeLine = mx_noise_float(ray.xz.mul(24)).mul(0.14);
    const sky = smoothstep(-0.36, 0.31, ray.y.add(treeLine));
    const grazing = normalWorld.dot(view.negate()).clamp(0, 1).oneMinus().pow(3);
    const tint = attribute("finish", "float");
    material.colorNode = mix(light.veiled(color(0x243330).rgb, ray, float(treesAway)), light.openSky(light.zenith, ray), sky.mul(0.64).add(grazing.mul(0.24)));
    material.opacityNode = tint.add(grazing.mul(0.5)).min(0.92);
    return material;
}
