import { attribute, cameraPosition, color, float, mix, modelWorldMatrix, normalLocal, normalWorld, normalWorldGeometry, positionLocal, positionWorld, reflect, screenSize, smoothstep, step, texture, transformNormalToView, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";

import { wagon } from "./car.ts";
import { drawnNoise, noiseMap } from "./noise-map.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { horizonLine } from "./reflected-light.ts";
import { isSurface } from "./shell-parts.ts";
import { glassDust, shellDirt, tyreDirt } from "./wagon-dirt.ts";
import { wheelSunk, wornValues } from "./wagon-look.ts";
import { bowedNormal, closeness, fadedPaint, keepDarkTones, thrownLight } from "./wagon-surroundings.ts";

// What the 4×4 is made of, as light tells it apart: satin paint, dull rubber, scuffed bare metal,
// grained plastic and clear glass. Everything that shines mirrors the sky and the country around it,
// worked out in the shader. `?off=materials` draws plain-finish.ts instead.

/** One drawing for all wear and for the crowns in what the car mirrors. */
export const wearMap = noiseMap(83);

/** Metres from the body down to the mirrored road. */
const roadBelow = 1.2;

const towardsEye = () => cameraPosition.sub(positionWorld).normalize();
const facing = (normal: Node<"vec3">) => normal.dot(towardsEye()).clamp(0, 1);
/** Schlick's share of light mirrored at this angle, from `straight` head on to `most` at the edge. */
export const mirroredShare = (normal: Node<"vec3">, straight: number, most: number) =>
    mix(float(straight), float(most), facing(normal).oneMinus().pow(5));

/** The country mirrored by `normal`, with its crowns drifting past while driving. `soften` blurs it. */
export function mirrored(normal: Node<"vec3">, soften: Node<"float">, light: ReflectedLight)
{
    const ray = reflect(towardsEye().negate(), normal);
    const heading = ray.xz.div(ray.xz.length().max(0.001));
    const trees = drawnNoise(wearMap, vec3(heading.mul(5), positionWorld.x.add(positionWorld.z).mul(0.09)));
    return { ray, heading, view: (clearing: Node<"float">) => horizonLine(ray, mix(float(0.52), float(0.2), clearing).add(trees.mul(0.17)), soften, roadBelow, light) };
}

/** 1 inside the wheel housings, 0 elsewhere. Each is a box up to the liner's top, and its corners lie as deep as its middle. */
function housed(p: Node<"vec3">)
{
    return [-1, 1].map(end =>
    {
        const along = p.z.sub(wagon.axleMidpoint + end * wagon.wheelbase / 2).abs();
        return smoothstep(0.56, 0.53, along).mul(smoothstep(0.015, -0.005, p.y)).mul(smoothstep(1.06, 0.9, p.x.abs()));
    }).reduce<Node<"float">>((sum, well) => sum.max(well), float(0));
}

/** How much open sky reaches a place on the shell: little under the body and inside the arches. */
function openness(p: Node<"vec3">)
{
    const below = smoothstep(-0.34, -0.62, p.y).mul(smoothstep(1.08, 0.86, p.x.abs()));
    // Panels darken a little towards the ground, whatever they are made of.
    const low = smoothstep(0.1, -0.6, p.y).mul(normalLocal.y.max(0).oneMinus()).mul(0.22);
    return below.max(housed(p)).mul(0.8).add(low).min(0.9).oneMinus();
}

/** The shell's material. `coated` adds the clear coat to its paint, `muddy` the dirt of driving in place of an even dust, and `lifelike` the light and shade of its surroundings. */
export function shellMaterial({ coated, muddy, lifelike }: { coated: boolean; muddy: boolean; lifelike: boolean }, light: ReflectedLight)
{
    const worn = wornValues();
    const p = positionLocal;
    const [paint, lamp, rubber, metal, trim, chrome, cloth, canvas] = (["paint", "lamp", "rubber", "metal", "trim", "chrome", "cloth", "canvas"] as const).map(isSurface) as [Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">, Node<"float">];
    const enamel = paint.add(lamp);
    const sky = lifelike ? openness(p).mul(closeness()).toVar() : openness(p);
    const form = lifelike ? bowedNormal().toVar() : normalLocal;

    const fine = drawnNoise(wearMap, p.mul(95).add(worn.grain)).toVar();
    const streak = drawnNoise(wearMap, p.mul(vec3(6, 21, 6))).toVar();
    const broad = drawnNoise(wearMap, p.mul(2.3).add(worn.grain)).toVar();
    const low = smoothstep(-0.66, -0.15, p.y.add(streak.mul(0.09))).oneMinus();
    const film = smoothstep(2.16, 2.24, p.z).mul(smoothstep(-0.1, 0.24, p.y).oneMinus()).mul(0.23);
    const dust = low.add(film).mul(fine.mul(0.36).add(streak.mul(0.13)).add(0.24)).clamp(0, 0.57);

    // Folds and edges turn the normal within millimetres. Seen from afar they are narrower than a pixel.
    const pixel = positionWorld.fwidth().length();
    const bend = normalWorldGeometry.fwidth().length().div(pixel.max(1e-5));
    const edge = smoothstep(8, 40, bend).mul(smoothstep(0.006, 0.002, pixel));
    const rubbed = edge.mul(smoothstep(-0.1, 0.55, fine.mul(0.35).add(streak.mul(0.45)).add(broad.mul(0.5)))).toVar();
    // Long scratches along the car, in the bumpers and steps.
    const scratches = smoothstep(0.28, 0.5, texture(wearMap, vec2(p.x.add(p.z).mul(0.35), p.y.mul(6))).r.sub(0.5).mul(2)).mul(smoothstep(0.007, 0.002, pixel));

    const tint = attribute("color", "vec3");
    const painted = tint.mul(lifelike ? fadedPaint(worn.paint.rgb, wearMap, worn.grain) : worn.paint.rgb).mul(broad.mul(0.14).add(1)).mul(rubbed.mul(0.45).add(1));
    const steel = tint.mul(broad.mul(0.3).add(1.25)).add(rubbed.mul(0.2).add(scratches.mul(0.09)));
    const perished = tint.mul(1.25).add(vec3(0.016, 0.014, 0.012).mul(broad.mul(0.5).add(1))).add(rubbed.mul(0.012));
    // Sun and rain bleach what faces up.
    const bleached = smoothstep(0.25, 0.9, normalLocal.y).mul(streak.mul(0.3).add(0.8)).mul(0.016);
    const grained = tint.mul(fine.mul(0.25).add(1.1)).add(rubbed.mul(0.02)).add(bleached);
    // Threads two millimetres apart, which blur to an even cloth a few steps away.
    const threads = p.mul(Math.PI * 1000).sin();
    const weave = threads.x.mul(threads.y.add(threads.z)).mul(smoothstep(0.0011, 0.0004, pixel));
    const woven = tint.mul(weave.mul(0.17).add(fine.mul(0.1)).add(broad.mul(0.12)).add(0.95));
    // Coarser than the seats, bleached and stained in patches.
    const thick = p.mul(Math.PI * 420).sin();
    const duck = tint.mul(thick.x.add(thick.y).mul(thick.z).mul(smoothstep(0.0026, 0.0009, pixel)).mul(0.12).add(streak.mul(0.12)).add(broad.mul(0.24)).add(fine.mul(0.1)).add(1));
    let surface: Node<"vec3"> = tint;
    for (const [share, look] of [[chrome, tint.mul(0.3)], [cloth, woven], [canvas, duck], [paint, painted], [metal, steel], [rubber, perished], [trim, grained]] as const) {surface = mix(surface, look, share);}

    // Joints are thinner than a pixel from a few metres on. There they blend into the paint instead of breaking into dashes.
    surface = mix(surface, tint.add(worn.paint.mul(0.22).mul(smoothstep(0.003, 0.008, cameraPosition.sub(positionWorld).length().div(screenSize.y)))), isSurface("seam"));

    const outside = paint.add(lamp).add(rubber).add(metal).add(trim).add(canvas).min(1);
    const dirt = muddy ? shellDirt(form) : undefined;
    /** Water standing on the paint. */
    const wet = lifelike && dirt ? dirt.rain.mul(paint).toVar() : float(0);
    // The flaps flex it off and the bumpers and the underside keep only a thin coat: as brown as the road, they leave the car hovering over it.
    const holds = lamp.mul(0.6).add(rubber.mul(0.93)).add(metal.add(trim).mul(mix(float(0.5), float(0.88), smoothstep(-0.56, -0.62, p.y)))).min(1).oneMinus();
    const mud = dirt ? dirt.mud.mul(outside).mul(holds).toVar() : float(0);
    const powder = dirt ? dirt.dust.mul(outside).mul(rubber.mul(0.75).oneMinus()).toVar() : dust.mul(enamel);
    const clean = mud.oneMinus();
    const dull = dirt ? powder.mul(1.2).min(1) : dust.mul(1.7).min(1);
    const roughness = attribute("finish", "float")
        .add(paint.mul(coated ? 0.16 : 0)).add(paint.mul(rubbed).mul(0.25))
        .sub(metal.mul(broad.mul(0.1).add(0.24).add(rubbed.mul(0.1))))
        .add(rubber.mul(0.14)).sub(trim.mul(fine.mul(0.1).add(0.16)));

    const material = new MeshPhysicalNodeMaterial();
    const dusted = mix(surface.mul(wet.mul(0.5).oneMinus()), dirt ? dirt.colour.dust : color(0xa08c72), powder);
    const seen = (dirt ? mix(dusted, dirt.colour.mud, mud) : dusted).toVar();
    material.colorNode = seen;
    const grip = roughness.add(powder).clamp(0.05, 1);
    material.roughnessNode = dirt ? mix(grip, mix(float(0.96), float(0.4), dirt.wet), mud) : grip;
    material.metalnessNode = metal.mul(0.45).mul(clean);
    if (dirt) {material.normalNode = dirt.normal;}
    else if (lifelike) {material.normalNode = transformNormalToView(form);}
    material.aoNode = sky;
    // A shadow map starts its shadows a few centimetres behind what casts them, so the sun would shine into the corners
    // behind the tyre and under the housing's top. three.js types this hook by what it hands over, a shadow of any kind.
    const corner = housed(p).mul(smoothstep(0.75, 0.62, p.x.abs()).max(smoothstep(-0.12, -0.05, p.y))).oneMinus();
    (material as { receivedShadowNode: unknown }).receivedShadowNode = (cast: Node<"float">) => cast.mul(corner);

    const coat = paint.mul(coated ? 1 : 0).mul(clean).mul(dull.mul(0.85).oneMinus()).mul(rubbed.mul(0.7).oneMinus());
    if (coated)
    {
        material.clearcoatNode = coat.mul(light.highlight);
        material.specularIntensityNode = paint.mul(light.highlight.oneMinus()).oneMinus();
        // A smoother coat burns the bonnet's fold to a white stripe.
        material.clearcoatRoughnessNode = mix(mix(float(0.52), float(0.7), dull), float(0.22), wet);
    }
    // The lamps' fluted glass breaks what their bowls mirror into upright bands.
    const flutes = vec3(p.x.mul(270).sin(), 0, 0).mul(chrome).mul(step(2, p.z.abs())).mul(smoothstep(0.008, 0.002, pixel)).mul(0.34);
    // Pressed sheet is never quite flat, which shows in what it mirrors and nowhere else.
    const normal = normalWorld.add(vec3(broad, broad.mul(-0.6), broad.negate()).mul(paint).mul(0.022)).add(flutes).normalize();
    // Water runs off doors and tail, so they never shine like the roof.
    const upright = lifelike ? smoothstep(0.75, 0.35, normalLocal.y.abs()).mul(paint) : float(0);
    const soften = mix(mix(mix(float(lifelike ? 0.09 : 0.18), float(0.4), dull), float(0.09), wet).add(upright.mul(0.13)), float(0.34), metal.add(rubber).add(trim).min(1));
    const { ray, heading, view } = mirrored(normal, soften, light);
    // Trees stand back where the road opens the forest ahead and behind.
    const clearing = smoothstep(0.7, 1, heading.dot(modelWorldMatrix.mul(vec4(0, 0, -1, 0)).xz).abs());
    const gloss = lifelike ? mix(mix(mirroredShare(normal, 0.11, 0.75), mirroredShare(normal, 0.2, 1), wet), mix(mirroredShare(normal, 0.09, 0.6), mirroredShare(normal, 0.11, 0.65), wet), upright) : mirroredShare(normal, 0.045, 0.4);
    const share = gloss.mul(coat)
        .add(mirroredShare(normal, 0.04, 0.5).mul(lamp))
        .add(mirroredShare(normal, 0.02, 0.1).mul(rubber))
        .add(mirroredShare(normal, 0.03, 0.2).mul(trim))
        .add(mirroredShare(normal, 0.17, 0.5).mul(metal).mul(tint.g.mul(6).clamp(0.4, 1)).mul(rubbed.mul(0.6).add(0.85))).mul(clean)
        .add(dirt ? mirroredShare(normal, 0.06, 0.4).mul(mud).mul(dirt.wet) : 0);
    // A rolled edge within one pixel would sparkle as the car moves.
    const steady = smoothstep(0.25, 0.9, normalWorldGeometry.fwidth().length()).mul(0.8).oneMinus();
    const sheen = light.zenith.mul(coat).mul(0.015);
    // Undersides mirror the dark ground, not the country beyond it.
    const silver = mix(vec3(1), tint, chrome);
    const gleam = view(clearing).mul(share.add(chrome.mul(0.72))).mul(silver).mul(steady).mul(smoothstep(-0.9, -0.2, ray.y).mul(0.7).add(0.3)).add(sheen);
    material.emissiveNode = (lifelike ? gleam.add(seen.mul(thrownLight(light))) : gleam).mul(sky);
    if (lifelike) {keepDarkTones(material, light);}
    return material;
}

/** Clear panes with a tint of their own over the cabin, and the country mirrored on top. */
export function glazing({ muddy, lifelike }: { muddy: boolean; lifelike: boolean }, light: ReflectedLight)
{
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const { view } = mirrored(normalWorld, float(0.05), light);
    // Both faces of a pane mirror.
    // Fluted glass narrower than a pixel would sparkle.
    const steady = smoothstep(0.2, 0.8, normalWorldGeometry.fwidth().length()).mul(0.7).oneMinus();
    const share = mirroredShare(normalWorld, 0.11, 0.95).mul(steady);
    const tint = attribute("finish", "float").mul(1.1);
    const opacity = tint.add(share.mul(tint.oneMinus()));
    // Divided by the opacity, which the blending multiplies back in.
    const pane = color(0x0c1210).rgb.mul(tint).mul(share.oneMinus()).add(view(float(0)).mul(share)).div(opacity);
    material.colorNode = pane;
    material.opacityNode = opacity;
    if (muddy)
    {
        // Dust lies on top and is lit by the open sky.
        const { cover, colour } = glassDust();
        const both = cover.add(opacity.mul(cover.oneMinus()));
        const lit = colour.mul(mix(light.horizon, light.zenith, 0.5)).mul(0.9);
        material.colorNode = lit.mul(cover).add(pane.mul(opacity).mul(cover.oneMinus())).div(both);
        material.opacityNode = both;
    }
    if (lifelike) {keepDarkTones(material, light, 0.5);}
    return material;
}

/** A tyre with a greyed sidewall and darker tread on a satin steel rim. Read in the wheel's own space, so wear turns with it. */
export function wheelMaterial({ muddy, lifelike }: { muddy: boolean; lifelike: boolean }, light: ReflectedLight)
{
    const material = new MeshStandardNodeMaterial();
    const p = positionLocal;
    const radius = p.yz.length().div(wagon.radius);
    const tyre = smoothstep(0.52, 0.53, radius);
    const tread = smoothstep(0.93, 0.965, radius);
    const fine = drawnNoise(wearMap, p.mul(85));
    const broad = drawnNoise(wearMap, p.mul(7));
    const tint = attribute("color", "vec3");
    const sidewall = mix(color(0x45423e).rgb, color(0x57534c).rgb, broad.mul(0.5).add(0.5)).add(fine.mul(0.006));
    // The name is scuffed paler than the wall it stands on.
    const name = smoothstep(0.15, 0.2, tint.r).mul(smoothstep(0.64, 0.68, radius));
    const rubber = mix(sidewall.mul(name.mul(broad.mul(0.5).add(0.85)).add(1)), color(0x2c2a28).rgb.add(fine.mul(0.004)), tread);
    // Without the curve's loss the same rubber needs a darker colour.
    const black = lifelike ? vec3(0.4, 0.42, 0.43) : vec3(1);
    const rim = tint.mul(lifelike ? 0.8 : 1).mul(broad.mul(0.12).add(0.95));
    const dirt = muddy ? tyreDirt(radius) : undefined;
    const clean = dirt ? dirt.mud.oneMinus().mul(dirt.dust.oneMinus()) : float(1);
    const bare = mix(rim, rubber.mul(black), tyre);
    const finish = mix(broad.mul(0.1).add(0.46), float(0.93), tyre);
    // Little light reaches the foot of the tyre, and soil pushed up around it breaks the line it would draw on the ground.
    const sunk = wheelSunk();
    const height = positionWorld.y.sub(modelWorldMatrix.mul(vec4(0, 0, 0, 1)).y).add(wagon.radius).sub(sunk);
    const crumbs = drawnNoise(wearMap, positionWorld.mul(26)).mul(0.6).add(drawnNoise(wearMap, positionWorld.mul(70)).mul(0.4));
    const foot = lifelike ? smoothstep(0, 0.17, height).mul(0.7).add(0.3) : float(1);
    const pushed = lifelike ? smoothstep(0.012, -0.012, height.sub(crumbs.mul(0.9).add(0.6).mul(sunk))) : float(0);
    const worn = dirt ? mix(mix(bare, dirt.colour.dust, dirt.dust), dirt.colour.mud, dirt.mud) : bare;
    const seen = mix(worn.mul(foot), color(0x43382a).rgb.mul(crumbs.mul(0.6).add(0.8)), pushed).toVar();
    material.colorNode = seen;
    material.roughnessNode = dirt ? mix(finish, mix(float(0.96), float(0.42), dirt.wet), clean.oneMinus()) : finish;
    material.metalnessNode = tyre.oneMinus().mul(0.45).mul(clean);
    // The rim's dish and the grooves between the lugs see less of the sky.
    const shade = mix(smoothstep(0.1, 0.5, radius).mul(0.25).add(0.7), float(1), tyre);
    material.aoNode = shade;
    const { view } = mirrored(normalWorld, float(0.36), light);
    // Painted holes and bolts keep their own darkness in what the rim mirrors.
    const share = mix(mirroredShare(normalWorld, 0.15, 0.45).mul(tint.g.mul(3.6).min(1)), mirroredShare(normalWorld, 0.015, 0.07), tyre).mul(clean)
        .add(dirt ? mirroredShare(normalWorld, 0.025, 0.2).mul(dirt.mud).mul(dirt.wet) : 0);
    const gleam = view(float(0.3)).mul(share);
    material.emissiveNode = (lifelike ? gleam.add(seen.mul(thrownLight(light))) : gleam).mul(shade);
    if (lifelike) {keepDarkTones(material, light);}
    return material;
}
