import { attribute, cameraPosition, color, dFdx, dFdy, dot, float, Fn, If, max, mix, mx_noise_float, normalWorld, positionWorld, property, smoothstep, texture, transformNormalToView, vec2, vec3 } from "three/tsl";
import type { DataTexture, Node } from "three/webgpu";

import type { LayerContext } from "./layer.ts";
import type { WaterConditions } from "./water.ts";
import type { WorldTerrain } from "./world.ts";

// Sample two fixed grain sizes in metres. Changing their coverage instead of
// stretching the UVs keeps individual chips still across exposure gradients.

/** The bank a world draws. The shores belong to the forest, so elsewhere they leave the bank as it is. */
export function bankOf({ world }: Pick<WorldTerrain, "world">, { gravel = "off" }: WaterConditions): NonNullable<WaterConditions["gravel"]>
{
    return gravel === "shores" && !world.shores ? "off" : gravel;
}

/** Blend exposed chip tops into sand, then let sheltered fines bury the relief. */
export function dressBank(ground: NonNullable<LayerContext["ground"]>, depth: Node<"float">, tile: DataTexture)
{
    const { material } = ground;
    const surface = attribute("surface", "vec4");
    const xz = positionWorld.xz;
    const chips = texture(tile, xz.mul(0.64));
    const grit = texture(tile, xz.yx.mul(2.27));
    const patch = mx_noise_float(xz.mul(0.9)).add(mx_noise_float(xz.mul(2.6)).mul(0.42));
    const open = attribute<"vec3">("exposure", "vec3").x;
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

/**
 * The banks of the forest's lakes: gravel and cobbles in the open, dark peat in the lee and sand on the
 * beaches, by the shares in `exposure`. `below` is the depth under the lake's level, negative on land.
 * Everything is worked out near water only, by the colour, and the other channels read it from there.
 */
export function dressShores(ground: NonNullable<LayerContext["ground"]>, below: Node<"float">, tile: DataTexture, sky: Node<"vec3">)
{
    const { material } = ground;
    const cover = property("float", "bankCover");
    const deposit = property("vec3", "bankColour");
    const tilt = property("vec2", "bankTilt");
    const rough = property("float", "bankRough");
    const sheen = property("float", "bankSheen");
    const surface = attribute<"vec4">("surface", "vec4");
    const shares = attribute<"vec3">("exposure", "vec3");
    const xz = positionWorld.xz;
    const base = material.colorNode;
    material.colorNode = Fn(() =>
    {
        const bare = base.toVar();
        const strewn = (ground.needles ?? float(0)).toVar();
        // A texture read inside a branch has to be told its mipmap.
        const [dx, dy] = [dFdx(xz).toVar(), dFdy(xz).toVar()];
        const straight = (scale: number) => texture(tile, xz.mul(scale)).grad(dx.mul(scale), dy.mul(scale)).toVar();
        const turned = (scale: number) => texture(tile, xz.yx.mul(scale)).grad(dx.yx.mul(scale), dy.yx.mul(scale)).toVar();
        cover.assign(0);
        deposit.assign(vec3(0));
        tilt.assign(vec2(0));
        rough.assign(0.95);
        sheen.assign(0);
        const shore = surface.w;
        If(shore.lessThan(7).and(below.lessThan(2)), () =>
        {
            const chips = straight(0.64);
            const cobbles = turned(0.17);
            const grit = turned(2.27);
            const broad = mx_noise_float(xz.mul(0.23)).toVar();
            const patch = mx_noise_float(xz.mul(0.9)).add(mx_noise_float(xz.mul(2.6)).mul(0.42)).toVar();
            const grain = grit.r.sub(0.45).toVar();
            const open = shares.x;
            const peaty = smoothstep(0.35, 0.65, shares.y.add(patch.mul(0.3)).add(broad.mul(0.25))).toVar();
            const sandy = smoothstep(0.38, 0.62, shares.z.add(patch.mul(0.24)).add(grain.mul(0.2))).toVar();

            // Needles and moss reach into the bank and stones into the forest.
            const edge = broad.mul(1.4).add(patch.mul(0.7)).add(2.5).clamp(1.5, 3.6);
            const rim = smoothstep(-0.4, 0.4, edge.sub(shore).add(chips.r.sub(0.45).mul(1.1)));
            const deep = below.add(patch.mul(0.28));
            const dressed = max(rim.mul(smoothstep(0.35, 1, deep).oneMinus()), sandy.mul(smoothstep(0.75, 1.4, deep).oneMinus()));
            cover.assign(dressed.mul(smoothstep(0.3, 0.85, surface.x)));

            // Soaked at the waterline, and the water itself darkens what lies deeper.
            const soaked = smoothstep(0.03, 0.2, below.negate().add(patch.mul(0.1)).add(grain.mul(0.05))).oneMinus().toVar();
            const settled = smoothstep(0.16, 0.92, below);
            const wash = open.mul(0.65).add(patch.mul(0.73)).add(0.12).clamp().toVar();
            const lee = wash.oneMinus().mul(settled.mul(0.55).add(0.45));

            const exposed = smoothstep(0.76, 1.08, chips.a.add(wash.mul(0.62)).add(0.19).sub(settled.mul(0.45))).toVar();
            const stony = smoothstep(0.6, 0.82, cobbles.a.add(wash.mul(0.3)).add(broad.mul(0.25)).sub(settled.mul(0.3))).toVar();
            const fines = mix(mix(color(0x7d6547), color(0xb09c74), wash), color(0x493a2b), lee).mul(grain.mul(0.9).add(1));
            const pebbles = mix(color(0x5d534a), color(0xaaa294), chips.r);
            const stones = mix(color(0x4e4740), color(0xb3ab9e), cobbles.r).mul(grain.mul(0.35).add(1));
            const litter = strewn.mul(smoothstep(0.4, 2.6, shore).mul(0.8).add(lee.mul(0.5))).clamp();
            const gravel = mix(mix(mix(fines, pebbles, exposed), stones, stony), color(0x5a3a20), litter);
            const gravelLight = chips.r.sub(0.45).mul(0.5).add(patch.mul(0.3)).add(1);

            // Needles and stems lie in the peat, and its hollows hold water.
            const wetPeat = smoothstep(-0.05, 0.3, patch.negate().add(soaked.mul(0.35)).add(broad.mul(0.2))).toVar();
            const crumbs = mix(color(0x1d150e), color(0x4a3725), grit.r.mul(0.6).add(chips.r.mul(0.4)));
            const stems = mix(crumbs, color(0x7a5a38), strewn.mul(0.75).add(smoothstep(0.86, 1, chips.a).mul(0.4)).clamp());
            const peat = stems.mul(cobbles.r.sub(0.45).mul(0.7).add(1)).mul(wetPeat.mul(-0.4).add(1));

            // A line of needles marks where the waves have reached.
            const height = below.negate().add(patch.mul(0.06));
            const drift = smoothstep(0.1, 0.2, height).mul(smoothstep(0.34, 0.22, height));
            const few = smoothstep(0.86, 0.98, chips.a.add(patch.mul(0.22)).add(broad.mul(0.12)));
            const grains = mix(color(0x9f8874), color(0xc8b19c), patch.mul(0.55).add(0.5).clamp()).mul(grain.mul(0.42).add(1)).mul(cobbles.r.sub(0.45).mul(0.16).add(broad.mul(0.2)).add(1));
            const sand = mix(mix(grains, pebbles, few), color(0x6b4a2c), strewn.mul(drift.mul(0.65).add(0.22)));

            const stuff = mix(mix(gravel.mul(gravelLight), peat, peaty), sand, sandy);
            const dark = mix(vec3(0.6, 0.58, 0.55), vec3(0.52, 0.45, 0.37), sandy);
            deposit.assign(stuff.mul(mix(vec3(1), dark, soaked.mul(settled.mul(-0.3).add(1)))));

            const fine = grit.bg.sub(0.5);
            const gravelTilt = chips.gb.sub(0.5).mul(exposed).mul(1.5).add(fine.mul(0.42)).add(cobbles.bg.sub(0.5).mul(stony).mul(1.3));
            const peatTilt = fine.mul(0.7).add(chips.gb.sub(0.5).mul(0.5)).add(cobbles.bg.sub(0.5).mul(0.7)).mul(wetPeat.mul(-0.6).add(1));
            const sandTilt = fine.mul(0.3).add(chips.gb.sub(0.5).mul(few)).add(cobbles.bg.sub(0.5).mul(0.22));
            tilt.assign(mix(mix(gravelTilt, peatTilt, peaty), sandTilt, sandy));
            // Broad sheets of it turn grey under an open sky if they shine like wet stone.
            const damp = soaked.mul(peaty.mul(-0.4).add(0.6));
            const pools = wetPeat.mul(peaty).mul(sandy.oneMinus()).toVar();
            rough.assign(mix(0.95, 0.34, max(damp, pools.mul(0.2))));
            sheen.assign(max(damp, pools.mul(0.25)).mul(cover).mul(below.lessThan(0).select(float(1), 0)));
        });
        return mix(bare, deposit, cover);
    })();
    const normal = material.normalNode ?? transformNormalToView(normalWorld);
    const relief = transformNormalToView(normalWorld.add(vec3(tilt.x, 0, tilt.y)).normalize());
    material.normalNode = mix(normal, relief, cover).normalize();
    material.roughnessNode = mix(material.roughnessNode ?? float(0.95), rough, cover);
    // As in the road's wet pockets, the sky is a backdrop and has to be reflected by hand.
    const view = cameraPosition.sub(positionWorld).normalize();
    const grazing = dot(view, normalWorld.add(vec3(tilt.x, 0, tilt.y).mul(0.5)).normalize()).clamp(0, 1).oneMinus().pow(4);
    const shine = sky.mul(grazing).mul(sheen.pow(2)).mul(0.13);
    material.emissiveNode = material.emissiveNode ? vec3(material.emissiveNode as Node<"vec3">).add(shine) : shine;
    ground.bank = cover;
}
