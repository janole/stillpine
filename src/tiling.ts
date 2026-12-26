import { attribute, dFdx, dFdy, float, Fn, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, vec2, vec3 } from "three/tsl";
import type { CompressedTexture, Node } from "three/webgpu";
import { MeshStandardNodeMaterial } from "three/webgpu";

import type { GroundChannels as Channels, Layer } from "./layer.ts";
import { createRandom } from "./noise.ts";
import type { Reading } from "./scan-taps.ts";
import { blendTaps, means, scanSpan, scanTaps } from "./scan-taps.ts";
import type { Scans } from "./scans.ts";
import { displacedPosition, soilBands, soilChoice, soilReading } from "./soil.ts";
import { soilPatch } from "./soil-patch.ts";

// CC0 1.0 scans from https://ambientcg.com/a/Ground077, https://ambientcg.com/a/Gravel009
// and https://ambientcg.com/a/Moss001. Keep the underlying palette, contact shade and tyre wear.

/** Dress the finished terrain so switching back restores every layer, including the lake bed. */
export const tilingLayer: Layer = {
    name: "tiling",
    add: ({ scene, ground, scans, terrain, fx, palette }) =>
    {
        if (!ground || !scans) {return undefined;}
        const { material, roadCover } = ground;
        const { colorNode, roughnessNode, normalNode } = material;
        const procedural = { colorNode, roughnessNode, normalNode };
        const road = roadCover ?? float(0);
        const duff = palette.swatch("litter", 0x5c4a34, 0x66523d).rgb;
        const plain = scannedGround(procedural, road, plainReading(scans, road), duff);
        const stochastic = scannedGround(procedural, road, plainReading(scans, road, terrain.seed), duff, terrain.seed);
        const bands = soilBands();
        // The dense ground near the eye wears the same nodes on its displaced vertices.
        const dense = new MeshStandardNodeMaterial();
        const patch = soilPatch(scene, ground, dense);
        let displaced = false;
        const apply = () =>
        {
            const option = fx.option("tiling");
            const seed = option === "stochastic" ? terrain.seed : undefined;
            const choice = option === "procedural" ? undefined : soilChoice(fx);
            const everywhere = option === "stochastic" ? stochastic : option === "plain" ? plain : procedural;
            const channels = choice ? banded(procedural, road, soilReading(scans, bands, choice, road, seed), duff, seed) : everywhere;
            Object.assign(material, { positionNode: null }, ground.finish?.(channels) ?? channels);
            displaced = choice?.near === "displaced";
            // Where the dense ground lies, the ground itself makes way.
            material.maskNode = displaced ? bands.beyondPatch : null;
            material.needsUpdate = true;
            if (!choice || !displaced)
            {
                patch.clear();
                return;
            }
            const position = displacedPosition(scans, bands, choice, seed);
            Object.assign(dense, { emissiveNode: material.emissiveNode, positionNode: position }, ground.finish?.(channels, position) ?? channels);
            dense.needsUpdate = true;
        };
        ground.refresh = addedField =>
        {
            // A new vertex field needs fresh interpolated copies.
            if (addedField) {patch.clear();}
            apply();
        };
        for (const name of ["tiling", "nearSoil", "midSoil", "farSoil", "steepSoil"]) {fx.watch(name, apply);}
        apply();
        return ({ eye: [x, y, z] }) =>
        {
            const near = fx.band("nearSoil").near ?? 0;
            bands.eye.value.set(x, y, z);
            bands.edges.value.set(near, fx.band("midSoil").mid ?? 0, fx.band("farSoil").far ?? 0);
            if (displaced) {bands.setDisplaced(patch.update(x, z, near));}
        };
    },
};

/** Every map read the same way at any distance. */
function plainReading({ litter, gravel, moss }: Scans["sets"], road: Node<"float">, seed?: number): Reading
{
    const uv = positionWorld.xz.div(scanSpan);
    const taps = scanTaps(uv, seed);
    // Offsets jump at cell boundaries. Only the continuous UVs determine the mip.
    const dx = dFdx(uv);
    const dy = dFdy(uv);
    const read = (map: CompressedTexture) => blendTaps(map, taps, (scan, at) => seed === undefined ? texture(scan, at).rgb : texture(scan, at).grad(dx, dy).rgb);
    // Divide out the scans' means before tinting with the local ground.
    const duff = read(litter.colour).div(vec3(...means.litter.colour));
    const chips = read(gravel.colour).div(vec3(...means.gravel.colour));
    const lean = mix(read(litter.normal), read(gravel.normal), road).mul(2).sub(1);
    return {
        detail: mix(duff, chips, road),
        packed: mix(read(litter.surface), read(gravel.surface), road),
        // Images start at v=0 along -Z. OpenGL tangent +Y points up the image.
        tilt: vec3(lean.x, 0, lean.y.negate()),
        moss: read(moss.colour),
    };
}

/** The scans over the ground's own channels, with damp and moss patches where a seed is given. */
function scannedGround(base: Channels, road: Node<"float">, reading: Reading, duff: Node<"vec3">, seed?: number): Channels
{
    const { xz } = positionWorld;
    const surface = attribute("surface", "vec4");
    const land = smoothstep(0.4, 2, surface.w);
    const { packed } = reading;
    let { detail, tilt } = reading;
    let roughness = packed.g;
    if (seed !== undefined)
    {
        const random = createRandom(seed + 711);
        const noise = (scale: number) => mx_noise_float(xz.mul(scale).add(vec2(random() * 128, random() * 128)));
        const tone = noise(0.13).mul(vec3(0.38, 0.30, 0.22)).add(1);
        const damp = smoothstep(0.04, 0.56, noise(0.27).add(surface.z.mul(0.45)).add(noise(1.3).mul(0.24)));
        const growth = smoothstep(0.12, 0.6, noise(0.5).add(damp.mul(0.32)).add(noise(3).mul(0.24))).mul(road.oneMinus());
        const green = reading.moss.mul(vec3(1.9, 4.2, 4.3));
        detail = mix(detail, green, growth).mul(tone).mul(damp.mul(-0.34).add(1));
        // Cushion the relief and dull the sheen without two more texture bindings.
        tilt = tilt.mul(growth.mul(-0.65).add(1));
        roughness = mix(roughness.add(noise(0.21).mul(0.14)).sub(damp.mul(0.33)), 0.94, growth);
    }
    const own = reading.bare ? mix(base.colorNode, duff, reading.bare.mul(0.75)) : base.colorNode;
    const colour = own.mul(detail.clamp(0.1, 3.5)).mul(packed.r.mul(0.5).add(0.5));
    const normal = transformNormalToView(normalWorld.add(tilt).normalize());
    return {
        colorNode: mix(base.colorNode, colour, land.mul(0.84)),
        roughnessNode: mix(base.roughnessNode ?? float(0.95), roughness.clamp(0.18, 1), land.mul(0.75)),
        normalNode: mix(base.normalNode ?? transformNormalToView(normalWorld), normal, land.mul(0.85)).normalize(),
    };
}

/** The same with the scans read by distance, ahead of everything that uses them. */
function banded(base: Channels, road: Node<"float">, reading: ReturnType<typeof soilReading>, duff: Node<"vec3">, seed?: number): Channels
{
    const channels = scannedGround(base, road, reading, duff, seed);
    // The material works out its colour first, so its other channels find the reading ready.
    const colorNode = Fn(() =>
    {
        reading.prepare();
        return channels.colorNode;
    })();
    return { ...channels, colorNode };
}
