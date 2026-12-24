import { cameraPosition, color, float, fwidth, mix, modelWorldMatrixInverse, mx_noise_float, mx_noise_vec3, normalGeometry, normalWorld, positionGeometry, positionWorld, reflect, smoothstep, transformNormalToView, vec2, vec3, vec4, vertexColor } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshStandardNodeMaterial } from "three/webgpu";

import { edgeDrop, edgeReach, eye, neck } from "./axe-shape.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { treeline } from "./reflected-light.ts";

// An axe with years of work behind it, drawn in its own coordinates (`axe-shape.ts`). The axe casts no
// shadow into the maps, so the shade that head and handle throw on each other is worked out here from
// their shapes: soft contact shade that is always there, and the sun's shadow across the joint.

type Float = Node<"float">;
type Vec3 = Node<"vec3">;

const band = (from: number, to: number, value: Float): Float => smoothstep(from, to, value);
const falling = (from: number, to: number, value: Float): Float => smoothstep(from, to, value).oneMinus();

// Lines finer than a pixel would glitter, so they fade out before that.
const fine = (at: Float, perMetre: number): Float => falling(0.25, 0.8, fwidth(at).mul(perMetre));

/** The way to the sun as the axe sees it. */
const towardsSun = (light: ReflectedLight): Vec3 => modelWorldMatrixInverse.mul(vec4(light.sun, 0)).xyz.normalize();

/** Metres from the handle's surface, level with the head. */
const offHandle = (at: Node<"vec2">): Float => at.div(vec2(neck.wide, neck.thick)).length().sub(1).mul(neck.thick);

/** Adds a shadow of its own to the ones the sun's maps give a material. */
function shaded(material: MeshStandardNodeMaterial, shadow: Float): void
{
    // three.js types this hook by what it hands over, a shadow of any kind.
    (material as { receivedShadowNode: unknown }).receivedShadowNode = (cast: Float) => cast.mul(shadow);
}

/** Forged steel: dark scale rubbed bright by wood, a ground and honed edge, a battered poll and rust round the eye. */
export function wornSteel(light: ReflectedLight): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ metalness: 0.75 });
    const p = positionGeometry;
    const blotches = mx_noise_float(p.mul(48));
    const grit = mx_noise_float(p.mul(260)).mul(fine(p.x.add(p.y), 260));
    // Metres back from the curved edge.
    const back = float(edgeReach).sub(p.x).sub(p.y.add(edgeDrop).div(0.0675).pow2().mul(0.016));
    const ground = falling(0.0195, 0.0235, back.add(blotches.mul(0.0035)));
    const honed = falling(0.0025, 0.0048, back.add(grit.mul(0.0012)));
    const rubbed = falling(0.022, 0.062, back.add(blotches.mul(0.03)));
    const poll = falling(-0.052, -0.047, p.x.add(blotches.mul(0.004)));
    const corner = normalGeometry.abs();
    // A side seen edge on is thinner than a pixel, and would glitter as well.
    const broad = falling(0.4, 1.1, fwidth(normalGeometry).length());
    const worn = falling(0.8, 0.93, corner.x.max(corner.y).max(corner.z)).mul(broad).mul(blotches.mul(0.6).add(0.6));
    // Scratches run back from the edge as the head goes in and is pulled out, some of them aslant.
    const scratch = (slant: number, pitch: number): Float => band(0.42, 0.62, mx_noise_float(vec3(p.x.mul(15), p.y.add(p.x.mul(slant)).mul(pitch), p.z.sign().mul(3)))).mul(fine(p.y, pitch));
    const scratches = scratch(0.22, 520).add(scratch(-0.4, 330)).add(scratch(0.1, 170).mul(0.6)).min(1).mul(falling(0.05, 0.13, back)).mul(poll.oneMinus());
    const grinding = mx_noise_float(vec3(p.x.mul(60), p.y.mul(700), 0)).mul(fine(p.y, 700)).mul(ground);

    // The rim of the eye, on the top and the underside.
    const face = band(0.5, 0.8, corner.y);
    const off = offHandle(p.xz);
    const gap = falling(0.0004, 0.0012, off).mul(face);
    const rust = band(0.3, 0.9, blotches.add(grit.mul(0.6)).add(falling(0.001, 0.02, off).mul(0.55))).mul(rubbed.oneMinus()).mul(poll.oneMinus()).mul(0.7);

    const scale = mix(color(0x4e4a45), color(0x7c766f), blotches.mul(0.5).add(0.5).add(grit.mul(0.4)).clamp(0, 1));
    const bright = scratches.mul(0.5).add(rubbed.mul(0.42)).add(worn.mul(0.7)).add(poll.mul(blotches.mul(0.2).add(0.3))).clamp(0, 1);
    const forged = mix(mix(scale, color(0x634c3a), rust), color(0xb6b3ad), bright);
    const steel = mix(mix(forged, color(0xc8c6c1).mul(grinding.mul(0.35).add(1)), ground), color(0xf0eeea), honed);
    const shade = mix(float(1), band(-0.001, 0.011, off).mul(0.8).add(0.2), face).mul(gap.mul(0.85).oneMinus());

    // Hammer marks, and the filed rim leaning into the eye.
    const dents = mx_noise_vec3(p.mul(70)).mul(mix(float(0.13), float(0.03), ground).add(poll.mul(0.12)));
    const rim = vec3(p.x, 0.0001, p.z.mul(3)).normalize().mul(falling(0.001, 0.0032, off)).mul(face).mul(0.8);
    material.normalNode = transformNormalToView(normalGeometry.add(dents).sub(rim).normalize());

    const rough = mix(mix(float(0.76), float(0.42), bright), float(0.3), ground).add(rust.mul(0.25)).add(grit.mul(0.08));
    material.colorNode = steel.mul(shade);
    material.roughnessNode = rough;
    const view = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(view, normalWorld);
    const crowns = mx_noise_float(ray.mul(5)).mul(0.2).add(0.42);
    const facing = normalWorld.dot(view.negate()).clamp(0, 1);
    const mirrored = mix(steel, vec3(1), facing.oneMinus().pow(5).mul(broad).mul(0.5)).mul(rust.mul(0.8).oneMinus());
    material.emissiveNode = treeline(ray, crowns, rough.mul(0.9), 1.4, light).mul(mirrored).mul(shade).mul(mix(float(0.58), float(0.95), bright.max(ground)));

    // The handle's shadow on the faces it comes out of, followed towards the sun past its axis.
    const sun = towardsSun(light);
    const nearest = p.xz.dot(sun.xz).negate().div(sun.xz.dot(sun.xz).max(0.0001)).max(0);
    const passes = offHandle(p.xz.add(sun.xz.mul(nearest)));
    const under = falling(-0.002, 0.002, p.y.add(sun.y.mul(nearest)).sub(neck.top));
    shaded(material, falling(-0.002, 0.002, passes).mul(under).mul(face).mul(band(0, 0.001, nearest)).oneMinus());
    return material;
}

/** Oiled ash: open grain, dents where blows went wide, dark below the head and where the hands run. */
export function wornAsh(light: ReflectedLight): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial();
    const p = positionGeometry;
    const grain = mx_noise_float(vec3(p.x.mul(330), p.y.mul(7), p.z.mul(330))).mul(fine(p.x.add(p.z), 330));
    const figure = mx_noise_float(vec3(p.x.mul(90), p.y.mul(4), p.z.mul(90)));
    const pores = band(0.15, 0.55, mx_noise_float(vec3(p.x.mul(620), p.y.mul(24), p.z.mul(620)))).mul(fine(p.x.add(p.z), 620));
    const stains = mx_noise_float(p.mul(vec3(40, 22, 40)));
    const below = p.y.add(eye.tall).negate();

    // Blows that went wide bruised the wood on the edge's side.
    const struck = falling(0.03, 0.12, below).mul(band(0, 0.014, p.x));
    const dents = band(0.05, 0.4, mx_noise_float(vec3(p.x.mul(60), p.y.mul(170), p.z.mul(60)))).mul(struck);
    const oil = falling(0.01, 0.11, below.add(stains.mul(0.03)));
    const wood = vertexColor().rgb.mul(color(0xe6e6e6)).mul(grain.mul(0.32).add(figure.mul(0.22)).add(stains.mul(0.16)).sub(pores.mul(0.3)).add(1));
    const used = mix(mix(wood, wood.mul(color(0x8f6f52)), oil.mul(0.9)), color(0x4a3220), dents.mul(0.65));

    // The end above the head: end grain across a wedge driven in along the eye.
    const end = band(0.7, 0.9, normalGeometry.y).mul(band(0, 0.002, p.y.sub(eye.tall)));
    const rings = p.x.add(p.z.mul(0.35)).add(stains.mul(0.002)).mul(2600).sin().mul(0.08).mul(fine(p.x, 420));
    const wedge = falling(0.0009, 0.0014, p.z.abs().add(p.x.mul(0.012)));
    const split = falling(0.0002, 0.0007, p.z.abs().sub(0.0016).abs());
    const cut = mix(color(0x7d5c3b).mul(rings.add(1)), color(0xa98a5e), wedge).mul(split.mul(0.75).oneMinus());

    // The underside of the head, a little higher towards its cheeks.
    const lip = float(1).sub(p.z.abs().div(eye.thick).pow(2 / eye.square)).max(0).pow(eye.square / 2).mul(eye.tall);
    const out = p.y.negate().sub(lip).max(p.y.sub(lip));
    const shade = band(-0.0005, 0.003, out).mul(0.22).add(band(0, 0.05, out).mul(0.75)).add(0.03);
    material.colorNode = mix(used, cut, end).mul(mix(shade, float(1), end));
    material.roughnessNode = mix(float(0.62), float(0.52), oil).add(grain.mul(0.1)).add(dents.mul(0.2)).add(end.mul(0.25));

    // The head's shadow: where the way to the sun crosses the level of its underside.
    const sun = towardsSun(light);
    const way = p.y.add(lip).negate().div(sun.y.max(0.001)).max(0);
    const crossing = p.xz.add(sun.xz.mul(way));
    const soft = way.mul(0.12).add(0.0012);
    const half = mix(float(eye.thick), float(0.004), band(0.02, 0.1, crossing.x));
    const inside = smoothstep(soft.negate(), soft, half.sub(crossing.y.abs())).mul(smoothstep(soft.negate(), soft, crossing.x.add(0.055))).mul(smoothstep(soft.negate(), soft, float(edgeReach).sub(crossing.x)));
    shaded(material, inside.mul(band(0, 0.02, sun.y)).mul(band(0, 0.0005, way)).oneMinus().mul(shade.mul(0.6).add(0.4)));
    return material;
}
