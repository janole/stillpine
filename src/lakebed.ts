import { attribute, color, mix, positionWorld, smoothstep, texture, uniform } from "three/tsl";
import type { BufferGeometry, Node } from "three/webgpu";
import { BufferAttribute, Color, CylinderGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, RepeatWrapping } from "three/webgpu";

import { gravelPixels } from "./gravel.ts";
import { instanced } from "./instances.ts";
import { lakeStones } from "./lake-stones.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { createNoise2 } from "./noise.ts";
import { windFetch } from "./shoaling.ts";
import { bankOf, dressBank, dressShores } from "./shore-gravel.ts";
import { shoreSnow } from "./snow-ground.ts";
import { wetBed } from "./water-optics.ts";
import type { WorldTerrain } from "./world.ts";
import { bankCover } from "./world-tile.ts";

// Sediment reflects prevailing exposure. Bake it once, independent of the live wave strength.

/** Dress the bank and shelf with sediment, erratics and fallen timber. */
export const lakebedLayer: Layer = {
    name: "lakebed",
    add: ({ settings, terrain, ground, lakes, waterDepth, conditions, snowCover }) =>
    {
        const shelf = settings.water.bed === "shelf";
        const gravel = bankOf(terrain, settings.water);
        if (!ground || (!shelf && gravel === "off")) {return undefined;}
        const { geometry, material } = ground;
        bakeExposure(geometry, terrain, gravel !== "off");
        if (shelf) {dressShelf(material, terrain.seed, waterDepth.ground);}
        if (gravel !== "off")
        {
            const size = 256;
            const tile = filteredTile(gravelPixels(terrain.seed, size, "height"), size);
            if (gravel === "shores")
            {
                const sky = uniform(new Color());
                conditions.follow(({ daylight }) => { sky.value.setRGB(...daylight.sky.horizon); });
                dressShores(ground, waterDepth.any, tile, sky.rgb);
            }
            else {dressBank(ground, waterDepth.ground, tile);}
        }
        const wet = settings.water.shallows === "alpha" && !settings.off.includes("lake");
        const snowy = shoreSnow(snowCover, waterDepth.any);
        const stone = lakeStones(terrain.seed, settings.water, wet ? waterDepth.any : undefined, snowy);
        const limb = new CylinderGeometry(0.62, 1, 1, 8);
        const wood = new MeshStandardNodeMaterial({ color: 0x493326, roughness: 1 });
        if (wet) {wood.colorNode = wetBed(color(wood.color).rgb, waterDepth.any, settings.water);}
        snowy(wood);
        lakes.push(function* ({ data })
        {
            for (const batch of [...data.pebbles, ...data.stones]) {yield stone(batch);}
            if (!data.logs?.matrices.length) {return undefined;}
            const logs = instanced(limb, wood, data.logs);
            logs.receiveShadow = true;
            yield logs;
            return undefined;
        });
        return undefined;
    },
};

function bakeExposure(geometry: BufferGeometry, terrain: WorldTerrain, bank: boolean)
{
    const positions = geometry.getAttribute("position");
    const surface = geometry.getAttribute("surface");
    const cover = bankCover(terrain, terrain.home, windFetch(terrain.home), bank);
    const exposure = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {exposure.set(cover(positions.getX(i), positions.getY(i), positions.getZ(i), surface.getW(i)), 3 * i);}
    geometry.setAttribute("exposure", new BufferAttribute(exposure, 3));
}

function dressShelf(material: NonNullable<LayerContext["ground"]>["material"], seed: number, depth: Node<"float">)
{
    const tile = sediment(seed);
    const fine = texture(tile, positionWorld.xz.mul(0.35));
    const patches = texture(tile, positionWorld.zx.mul(0.047)).b.sub(0.5);
    const open = attribute<"vec3">("exposure", "vec3").x.add(patches.mul(0.8));
    const sand = mix(color(0x756147), color(0xd0b98b), smoothstep(0, 0.9, open));
    const shoal = smoothstep(1.05, 2.8, depth.add(patches)).oneMinus();
    const bed = mix(color(0x30271f), sand, shoal);
    const grain = fine.r.sub(0.46).mul(open.clamp().add(0.45));
    const light = fine.g.sub(0.5).mul(0.23).add(grain).mul(shoal).add(fine.b.sub(0.5).mul(0.5)).add(patches).add(1);
    material.colorNode = mix(material.colorNode, bed.mul(light.max(0.2)), smoothstep(0, 0.28, depth));
}

// Retain gravel brightness in red and pack seamless sand ridges and mottle alongside it.
// Mipmaps filter the fine bands as they recede across the shelf.
function sediment(seed: number)
{
    const size = 256;
    const pixels = gravelPixels(seed, size);
    const noise = createNoise2(seed + 812);
    const tau = 2 * Math.PI;
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const u = i * tau / size;
            const v = j * tau / size;
            const k = 4 * (j * size + i);
            const warp = noise(3 * Math.cos(u) + Math.sin(v), 3 * Math.sin(u) + Math.cos(v));
            pixels[k + 1] = 128 + 110 * Math.sin(14 * u + 6 * v + 3 * warp + Math.sin(3 * v));
            pixels[k + 2] = 128 + 120 * warp;
        }
    }
    return filteredTile(pixels, size);
}

function filteredTile(pixels: Uint8Array, size: number)
{
    const map = new DataTexture(pixels, size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}
