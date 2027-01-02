import { float, mix, normalLocal, normalWorld, output, positionLocal, select, smoothstep, vec2, vec3, vec4 } from "three/tsl";
import type { DataTexture, Node, NodeMaterial } from "three/webgpu";

import { wagon } from "./car.ts";
import { drawnNoise } from "./noise-map.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { doorSpans } from "./wagon-shape.ts";

// How the 4×4 sits in its surroundings: light thrown up by the road, shade where its own parts stand
// close together, panels bowed like pressed sheet, and paint that years outdoors have faded.
// `?off=lifelike` leaves them all out.

/**
 * The shell's normal, in its own space, bowed like pressed sheet. Doors, roof and tail are built flat,
 * and a flat panel takes the same light all over.
 */
export function bowedNormal(): Node<"vec3">
{
    const p = positionLocal;
    const n = normalLocal;
    const across = n.x.abs().max(n.z.abs().mul(smoothstep(2.1, 2.2, p.z)));
    const upright = smoothstep(0.9, 0.99, across);
    // Below the windows a door swells towards its middle; above them the sides lean in to the roof.
    const rise = p.y.add(0.16).div(0.34).clamp(-1.3, 1);
    const swell = rise.mul(0.24).add(rise.pow(3).mul(0.2));
    const lean = mix(swell.mul(mix(1, 0.75, n.z.abs())), smoothstep(0.17, 0.64, p.y).mul(0.14).add(0.06), smoothstep(0.155, 0.17, p.y));
    const roof = smoothstep(0.95, 0.995, n.y).mul(smoothstep(0.6, 0.64, p.y));
    return n.add(vec3(roof.mul(p.x).mul(0.3), upright.mul(lean), roof.mul(p.z.sub(0.5)).mul(0.07))).normalize();
}

/** Light on the shell beyond the scene's own fill, before the surface's colour: what the ground throws back and the clouds add to a blue sky. */
export function thrownLight({ sunlitGround, shadedGround, cloudLight, sun, open }: ReflectedLight): Node<"vec3">
{
    const up = normalWorld.y.mul(0.5).add(0.5);
    // Beside the car's dark side the ground lies in the car's own shadow.
    const sunward = smoothstep(-0.6, 0.5, normalWorld.xz.dot(sun.xz.normalize()));
    // Among trees little of the road lies in the sun.
    const ground = sunlitGround.mul(mix(0.3, 1, open)).mul(mix(sun.y.clamp(0, 1).mul(0.55).add(0.2), float(1), sunward)).add(shadedGround);
    return ground.mul(up.oneMinus()).add(cloudLight.mul(up)).mul(1 / Math.PI);
}

/**
 * Makes dark tones come out of the Neutral tone curve as they went in. The curve takes away the 4% of
 * sky it expects every surface to mirror, by lowering all channels by the darkest. Our surfaces
 * mirror less, so dark grey-green would turn black and teal. `kept` is how much of that loss is made
 * good; the rest keeps the car in step with the darks around it.
 */
export function keepDarkTones(material: NodeMaterial, { exposure }: ReflectedLight, kept = 0.5): void
{
    const seen = output.rgb.mul(exposure);
    const least = seen.r.min(seen.g).min(seen.b).max(0);
    const taken = select(least.lessThan(0.04), least.sqrt().mul(0.4).sub(least), float(0.04));
    material.outputNode = vec4(output.rgb.add(taken.mul(kept).div(exposure)), output.a);
}

/** The share of the surrounding light that reaches the shell's sides past the roof edge, the window ledge, the arches, the joints and the ground. */
export function closeness(): Node<"float">
{
    const p = positionLocal;
    const band = (from: number, to: number, open: number) => smoothstep(from, to, p.y).mul(smoothstep(open, to, p.y));
    const roof = band(0.44, 0.645, 0.66).mul(0.55);
    const ledge = smoothstep(0.25, 0.17, p.y).mul(smoothstep(0.158, 0.166, p.y)).mul(0.5);
    const foot = smoothstep(0.17, -0.62, p.y).mul(0.66);
    const near = (distance: Node<"float">, reach: number): Node<"float"> => distance.max(0).div(reach).negate().exp().mul(0.35);
    const [[start, middle], [, end]] = doorSpans;
    const joints = [start, middle, end].map(z => near(p.z.sub(z).abs(), 0.045)).reduce((most, each) => most.max(each));
    const arches = [-1, 1].map(side => near(p.zy.sub(vec2(wagon.axleMidpoint + side * wagon.wheelbase / 2, -0.5)).length().sub(0.55), 0.09)).reduce((most, each) => most.max(each));
    const open = [roof, ledge, foot, joints, arches].reduce<Node<"float">>((light, shade) => light.mul(shade.oneMinus()), float(1));
    return mix(float(1), open, normalLocal.y.abs().oneMinus().clamp(0, 1));
}

/** Paint bleached in broad patches, whatever its colour. */
export function fadedPaint(paint: Node<"vec3">, map: DataTexture, grain: Node<"float">): Node<"vec3">
{
    const p = positionLocal;
    const patches = drawnNoise(map, p.mul(vec3(1.1, 2.6, 1.1)).add(grain)).add(drawnNoise(map, p.mul(5.5)).mul(0.5)).toVar();
    const chalk = vec3(0.94, 0.97, 0.6).mul(paint.dot(vec3(0.3, 0.59, 0.11)));
    // Deeper than it looks, as the sky it mirrors comes on top, and warmer, as that sky is blue.
    return mix(paint.mul(vec3(0.66, 0.74, 0.5)), chalk, smoothstep(-0.7, 0.7, patches).mul(0.42)).mul(patches.mul(0.18).add(1));
}
