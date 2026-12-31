import { attribute, cameraPosition, float, mix, modelWorldMatrix, mx_noise_float, mx_noise_vec3, normalLocal, normalView, normalWorld, positionLocal, positionView, positionWorld, reflect, smoothstep, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";

import type { ReflectedLight } from "./reflected-light.ts";
import { treeline } from "./reflected-light.ts";

// How the inside of the 4×4 looks: one material whose grain, weave, wear and gloss come from each
// vertex (cabin-parts.ts), lit through the windows by the shares cabin-light.ts worked out.

// Metres from the driver's eye level down to the mirrored road.
const roadBelow = 1.6;
const axis = (x: number, y: number, z: number): Node<"vec3"> => modelWorldMatrix.mul(vec4(x, y, z, 0)).xyz;

/** Trees passing outside: slow changes of brightness, different for each window. */
function passing(): Node<"vec3">
{
    const at = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xz.mul(0.13);
    const shade = (offset: number) => mx_noise_float(vec3(at, offset)).mul(0.3).add(1);
    return vec3(shade(0), shade(7), shade(13));
}

/** What a shiny surface mirrors: the treeline, where the mirrored view leaves by a window. */
function mirrored(facing: Node<"vec3">, light: ReflectedLight): Node<"vec3">
{
    const ray = reflect(positionWorld.sub(cameraPosition).normalize(), facing);
    const height = ray.dot(axis(0, 1, 0));
    const opening = smoothstep(-0.22, -0.02, height).mul(smoothstep(0.32, 0.6, height).oneMinus());
    return treeline(ray, float(0.24), float(0.3), roadBelow, light).mul(opening);
}

/** The light on a surface through the windows, given its share from each. More of it comes off the ground and trees than from the sky, so it is less blue. */
function arriving(windows: Node<"vec3">, light: ReflectedLight): Node<"vec3">
{
    const sky = mix(light.horizon, light.zenith, 0.3);
    const ground = vec3(1.06, 1, 0.86).mul(sky.dot(vec3(0.2126, 0.7152, 0.0722)));
    return mix(sky, ground, 0.65).mul(windows.mul(passing()).dot(vec3(1)));
}

/** Trim, controls and lining. Parts that turn have no baked shares and pass `turning`. */
export function cabinMaterial(light: ReflectedLight, turning = false)
{
    const material = new MeshStandardNodeMaterial();
    const p = positionLocal;
    const finish = attribute<"float">("finish", "float");
    const grain = attribute<"float">("grain", "float");
    const weave = attribute<"float">("weave", "float");
    const patches = mx_noise_float(p.mul(46)).mul(0.5).add(0.5);
    const wear = attribute<"float">("wear", "float").mul(smoothstep(0.2, 0.75, patches));
    const pores = mx_noise_float(p.mul(330));
    // Threads crossing in the plane the cloth mostly lies in.
    const across = normalLocal.abs().y.greaterThan(0.6).select(p.z, p.y);
    // Threads finer than a pixel would shimmer.
    const near = smoothstep(0.4, 0.75, positionView.length()).oneMinus();
    const threads = p.x.mul(1250).sin().mul(across.mul(1250).sin()).mul(weave).mul(near);
    const albedo = attribute<"vec3">("color", "vec3")
        .mul(pores.mul(grain).mul(0.2).add(threads.mul(0.22)).add(patches.mul(0.07)).add(0.96));
    const worn = mix(albedo, albedo.mul(1.35).add(0.035), wear);
    const roughness = finish.sub(wear.mul(0.2)).add(pores.mul(grain).mul(0.08)).clamp(0.2, 1);
    // Turning parts see the windscreen along their axle and the side windows across it.
    const windows = turning
        ? vec3(normalWorld.dot(axis(0, 0, -1)).max(0).mul(0.2).add(normalWorld.y.max(0).mul(0.16)).add(0.05), vec3(0.09).mul(normalWorld.y.mul(0.4).add(0.6)).xy)
        : attribute<"vec3">("windows", "vec3");
    const open = windows.dot(vec3(1));
    material.colorNode = worn;
    material.roughnessNode = roughness;
    material.normalNode = normalView.add(mx_noise_vec3(p.mul(330)).mul(grain.mul(0.16))).normalize();
    // The scene's sky light knows no roof. What is left of it stands for light bounced about the cabin.
    material.aoNode = open.mul(0.55).add(0.07).min(1);
    const grazing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1).oneMinus().pow(4);
    const gloss = roughness.oneMinus().pow(2).mul(grazing.mul(0.5).add(0.12)).mul(open.mul(3).min(1));
    material.emissiveNode = worn.mul(arriving(windows, light)).mul(1.2).add(mirrored(normalWorld, light).mul(gloss));
    return material;
}

/** Domed glass over the dials: clear, but for the side windows along its edge. */
export function dialGlass(light: ReflectedLight)
{
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const grazing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1).oneMinus().pow(3);
    material.colorNode = mirrored(normalWorld, light);
    material.opacityNode = grazing.mul(0.6).add(0.03);
    return material;
}
