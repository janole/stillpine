import { attribute, color, float, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, vec3 } from "three/tsl";
import type { DataTexture } from "three/webgpu";

import type { LayerContext } from "./layer.ts";

// Sample two fixed grain sizes in metres. Changing their coverage instead of
// stretching the UVs keeps individual chips still across exposure gradients.

/** Blend exposed chip tops into sand, then let sheltered fines bury the relief. */
export function dressBank(ground: NonNullable<LayerContext["ground"]>, level: number, tile: DataTexture)
{
    const { material } = ground;
    const surface = attribute("surface", "vec4");
    const depth = float(level).sub(positionWorld.y);
    const xz = positionWorld.xz;
    const chips = texture(tile, xz.mul(0.64));
    const grit = texture(tile, xz.yx.mul(2.27));
    const patch = mx_noise_float(xz.mul(0.9)).add(mx_noise_float(xz.mul(2.6)).mul(0.42));
    const open = attribute("exposure", "float");
    const slope = smoothstep(0.01, 0.12, normalWorld.y.oneMinus());
    const wash = open.mul(0.65).add(slope.mul(0.42)).add(patch.mul(0.73)).clamp();
    const settled = smoothstep(0.16, 0.92, depth);
    const coarse = wash.mul(0.62).add(0.19).sub(settled.mul(0.45));
    const exposed = smoothstep(0.76, 1.08, chips.a.add(coarse));
    const lee = wash.oneMinus().mul(settled.mul(0.55).add(0.45));
    const sand = mix(color(0x987b56), color(0xcab485), wash);
    const fines = mix(sand, color(0x544331), lee).mul(grit.r.sub(0.45).mul(lee.oneMinus()).add(1));
    const gravel = mix(color(0x65594e), color(0xa69e90), chips.r);
    const needles = (ground.needles ?? float(0)).mul(lee).mul(1.7).clamp();
    const deposit = mix(mix(fines, gravel, exposed), color(0x462c19), needles);
    const light = chips.r.sub(0.45).mul(wash.mul(0.48).add(0.28)).add(patch.mul(0.32)).add(1);
    const bank = smoothstep(0.55, 2.45, surface.w.add(patch.mul(0.85))).oneMinus();
    const shelf = smoothstep(0.38, 1.05, depth.add(patch.mul(0.25))).oneMinus();
    const cover = bank.mul(shelf).mul(smoothstep(0.3, 0.85, surface.x));
    material.colorNode = mix(material.colorNode, deposit.mul(light), cover);

    const tilt = chips.gb.sub(0.5).mul(exposed).mul(1.55).add(grit.bg.sub(0.5).mul(0.42));
    const normal = transformNormalToView(normalWorld.add(vec3(tilt.x, 0, tilt.y)).normalize());
    const base = material.normalNode ?? transformNormalToView(normalWorld);
    material.normalNode = mix(base, normal, cover).normalize();
}
