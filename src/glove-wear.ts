import { attribute, color, float, mix, mx_noise_float, positionGeometry, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshStandardNodeMaterial } from "three/webgpu";

// What a work glove is sewn from (`glove-shape.ts` says where): grey leather on the palm, the
// fingertips and the knuckle strap, blue drill on the back, and a row of pale stitches along every
// seam. Dirt and wear sit where the leather takes hold of things.

/** The cloth of the back and the cuff. */
export const drill = 0x616970;
/** The soil rubbed into it. */
export const soil = 0x4a4338;

/** Leather and cloth with the seams between them. */
export function gloveMaterial(): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial();
    const made = attribute<"vec4">("made", "vec4");
    const p = positionGeometry;
    const blotches = mx_noise_float(p.mul(75));
    const grit = mx_noise_float(p.mul(420));
    const isCloth = smoothstep(-0.0003, 0.0003, made.x);
    const near = (off: number, wide: number): Node<"float"> => smoothstep(wide * 0.6, wide, made.x.sub(off).abs()).oneMinus();
    const dash = smoothstep(0.55, 0.65, made.y.div(0.005).fract().sub(0.5).abs().mul(2)).oneMinus();
    const stitches = near(-0.0025, 0.001).mul(dash);

    const handled = made.w.mul(blotches.mul(0.5).add(0.75)).clamp(0, 1);
    // Scuffed pale where it stands out, dark and greasy where it holds the bar.
    const scuffs = smoothstep(0.15, 0.55, mx_noise_float(p.mul(190)).add(blotches.mul(0.5))).mul(made.z).mul(0.16);
    const leather = mix(mix(color(0x74716b), color(0x45413c), handled), color(0x9a9488), scuffs).mul(blotches.mul(0.25).add(grit.mul(0.12)).add(1));
    // Soil rubbed into the cloth beside the leather.
    const soiled = smoothstep(0.012, 0, made.x).mul(0.35).add(smoothstep(0, 0.6, blotches).mul(0.55));
    const cloth = mix(color(drill), color(soil), soiled).mul(grit.mul(0.22).add(1));
    const sewn = mix(mix(leather, cloth, isCloth).mul(near(0, 0.0012).mul(0.6).oneMinus()), color(0xbfb598), stitches.mul(0.8));
    material.colorNode = sewn.mul(made.z.mul(0.65).add(0.35));
    material.roughnessNode = mix(mix(float(0.72), float(0.55), handled), float(0.95), isCloth);
    return material;
}
