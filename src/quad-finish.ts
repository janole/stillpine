import { attribute, color, float, mix, normalLocal, normalWorld, normalWorldGeometry, positionLocal, positionWorld, select, smoothstep, texture, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, MeshPhysicalNodeMaterial } from "three/webgpu";

import type { ReflectedLight } from "./reflected-light.ts";
import { isSurface } from "./shell-parts.ts";
import { mirrored, mirroredShare, wearMap } from "./wagon-materials.ts";
import { keepDarkTones, thrownLight } from "./wagon-surroundings.ts";

// What the quad is made of. It shares the 4×4's light and mirrored country, but its plastic is coloured
// right through, and every part knows from openness.ts how much sky it sees.

/** The warm yellow of its bodywork. */
export const sunflower = 0xe39d04;

/** One material for the whole quad: satin plastic, powder coat, rubber and weathered metal, with the dust and dried mud of everyday use. A `rolling` part wears the same dirt all round. */
export function quadMaterial(paint: number, light: ReflectedLight, rolling = false)
{
    const p = positionLocal;
    const [painted, lamp, rubber, metal, trim, chrome, seam] = (["paint", "lamp", "rubber", "metal", "trim", "chrome", "seam"] as const).map(isSurface) as [Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">];
    const open = attribute("open", "float").toVar();
    // Read along whichever way a face lies, so that nothing smears.
    const n = normalLocal.abs();
    const flat = select(n.y.greaterThan(n.x.max(n.z)), p.xz, select(n.x.greaterThan(n.z), p.zy, p.xy)).toVar();
    const worn = (scale: number, shift = 0) => texture(wearMap, flat.mul(scale / 7).add(shift)).r.sub(0.5).mul(2).toVar();
    const [fine, middle, broad] = [worn(95), worn(21, 0.3), worn(4.3, 0.7)];
    const streak = rolling ? middle : texture(wearMap, flat.mul(vec2(1.3, 4.9))).r.sub(0.5).mul(2).toVar();

    const pixel = positionWorld.fwidth().length();
    const bend = normalWorldGeometry.fwidth().length().div(pixel.max(1e-5));
    const edge = smoothstep(14, 60, bend).mul(smoothstep(0.005, 0.0015, pixel));
    const rubbed = edge.mul(smoothstep(-0.2, 0.5, middle.mul(0.5).add(broad.mul(0.5)))).toVar();

    const tint = attribute("color", "vec3");
    const own = tint.mul(uniform(new Color(paint)));
    // Sun bleaches the plastic in broad patches, and scuffs stay pale.
    const faded = mix(own, own.mul(0.82).add(vec3(0.07, 0.065, 0.045)), smoothstep(-0.5, 0.8, broad).mul(0.5)).mul(middle.mul(0.05).add(1)).add(rubbed.mul(0.05));
    const corroded = smoothstep(0.05, 0.7, broad.mul(0.6).add(middle.mul(0.7)));
    const weathered = mix(tint.mul(1.1), tint.mul(vec3(0.72, 0.6, 0.48)), corroded.mul(0.7)).mul(fine.mul(0.14).add(1)).add(rubbed.mul(0.16));
    const dull = tint.mul(fine.mul(0.2).add(1.15)).add(rubbed.mul(0.03));
    let surface: Node<"vec3"> = tint;
    for (const [share, look] of [[chrome, tint.mul(0.3)], [painted, faded], [metal, weathered], [rubber, dull], [trim, dull]] as const) {surface = mix(surface, look, share);}

    // Dust settles on what faces up and low down. Mud dries where a wheel throws it and no boot or rain reaches.
    const low = rolling ? float(0.72) : smoothstep(0.12, -0.28, p.y);
    const hidden = open.oneMinus();
    const holds = lamp.add(chrome).add(seam).min(1).oneMinus();
    const powder = normalLocal.y.max(0).mul(0.2).add(low.mul(0.34)).add(hidden.mul(0.2)).add(smoothstep(0.38, 0.55, p.x.abs()).mul(0.16)).mul(streak.mul(0.35).add(middle.mul(0.3)).add(0.75)).mul(holds).mul(painted.mul(0.2).oneMinus()).clamp(0, 0.6).toVar();
    const caking = low.mul(0.5).add(hidden.mul(0.42)).add(smoothstep(-0.2, -0.7, normalLocal.y).mul(rolling ? 0 : 0.2)).add(metal.mul(0.08)).sub(0.05);
    const mud = smoothstep(0.02, 0.2, caking.add(broad.mul(0.22)).add(middle.mul(0.2)).add(fine.mul(0.1)).sub(0.3)).mul(holds).mul(0.85).toVar();
    // Flung drops lie thickest beside the wheels and seldom reach the saddle.
    const thrown = smoothstep(0.12, 0.5, p.x.abs()).mul(0.1).add(caking.mul(0.16)).add(broad.mul(0.11)).add(middle.mul(0.04));
    const specks = ([[5.3, 0.1, 0.93], [10.7, 0.45, 0.9], [19, 0.8, 0.9]] as const).map(([scale, shift, least]) =>
        smoothstep(-0.02, 0.03, texture(wearMap, flat.mul(scale).add(shift)).r.add(thrown).sub(least))).reduce((most, each) => most.max(each)).mul(holds).mul(0.72);
    const dirt = mud.max(specks).toVar();
    const earth = color(0x6c5e4a).rgb.mul(fine.mul(0.2).add(0.85));
    const seen = mix(mix(surface, color(0x857762).rgb, powder), earth, dirt).toVar();

    const clean = dirt.oneMinus().mul(powder.mul(0.8).oneMinus()).toVar();
    const material = new MeshPhysicalNodeMaterial();
    material.colorNode = seen;
    const roughness = attribute("finish", "float").add(painted.mul(0.08)).add(fine.mul(0.06)).add(metal.mul(corroded.mul(0.2)));
    material.roughnessNode = mix(float(0.95), roughness, clean).clamp(0.08, 1);
    material.metalnessNode = metal.mul(0.5).mul(clean);
    const shade = open.mul(1.15).min(1).pow(1.25).toVar();
    material.aoNode = shade;
    // The sheets are thinner than the shadow map can tell, so a lit one would be speckled with its own shadow.
    material.receivedShadowPositionNode = positionWorld.add(normalWorldGeometry.mul(0.03));

    const normal = normalWorld.add(vec3(broad, broad.mul(-0.6), broad.negate()).mul(painted).mul(0.03)).normalize();
    const soften = mix(float(0.16), float(0.36), metal.add(rubber).add(trim).min(1));
    const { ray, view } = mirrored(normal, soften, light);
    const share = mirroredShare(normal, 0.05, 0.42).mul(painted)
        .add(mirroredShare(normal, 0.05, 0.5).mul(lamp))
        .add(mirroredShare(normal, 0.02, 0.1).mul(rubber))
        .add(mirroredShare(normal, 0.03, 0.2).mul(trim))
        .add(mirroredShare(normal, 0.17, 0.5).mul(metal).mul(tint.g.mul(4).clamp(0.3, 1)).mul(corroded.mul(0.6).oneMinus()))
        .mul(clean);
    const steady = smoothstep(0.25, 0.9, normalWorldGeometry.fwidth().length()).mul(0.8).oneMinus();
    const gleam = view(float(0.3)).mul(share.add(chrome.mul(0.72))).mul(mix(vec3(1), tint, chrome)).mul(steady).mul(smoothstep(-0.9, -0.2, ray.y).mul(0.7).add(0.3));
    material.emissiveNode = gleam.add(seen.mul(thrownLight(light))).mul(shade);
    keepDarkTones(material, light);
    return material;
}
