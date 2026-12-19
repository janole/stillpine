import { attribute, color, float, mix, positionWorld, smoothstep, texture } from "three/tsl";
import type { BufferGeometry } from "three/webgpu";
import { CylinderGeometry, DataTexture, Float32BufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, Object3D, RepeatWrapping, Vector3 } from "three/webgpu";

import { gravelPixels } from "./gravel.ts";
import { lakeStones } from "./lake-stones.ts";
import { bankExposure, placeLakebed, shorePebbles } from "./lakebed-placement.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { createNoise2 } from "./noise.ts";
import { dressBank } from "./shore-gravel.ts";
import { wetBed } from "./water-optics.ts";

// Sediment reflects prevailing exposure. Bake it once, independent of the live wave strength.

/** Dress the bank and shelf with sediment, erratics and fallen timber. */
export const lakebedLayer: Layer = {
    name: "lakebed",
    add: context =>
    {
        const { settings, terrain, water, ground, trees, scene } = context;
        const shelf = settings.water.bed === "shelf";
        const gravel = settings.water.gravel ?? "off";
        if (!ground || (!shelf && gravel === "off")) {return undefined;}
        const { geometry, material, meshHeight } = ground;
        bakeExposure(geometry, terrain, water, gravel !== "off");
        const wet = settings.water.shallows === "alpha" && !settings.off.includes("lake");
        const level = wet ? terrain.waterLevel : undefined;
        if (shelf) {dressShelf(material, terrain.seed, terrain.waterLevel);}
        if (gravel !== "off")
        {
            const size = 256;
            dressBank(ground, terrain.waterLevel, filteredTile(gravelPixels(terrain.seed, size, "height"), size));
            if (gravel === "pebbles")
            {
                scene.add(...lakeStones(shorePebbles(terrain, water, meshHeight), terrain.seed, settings.water, level));
            }
        }
        if (!shelf) {return undefined;}
        const { stones, logs } = placeLakebed(terrain, trees, meshHeight, water.fetch);
        context.bedStones = stones;
        const wood = logMesh(logs);
        if (wet)
        {
            wood.material.colorNode = wetBed(color(wood.material.color).rgb, terrain.waterLevel, settings.water);
        }
        scene.add(...lakeStones(stones, terrain.seed, settings.water, level), wood);
        return undefined;
    },
};

function bakeExposure(geometry: BufferGeometry, terrain: LayerContext["terrain"], water: LayerContext["water"], includeBank: boolean)
{
    const positions = geometry.getAttribute("position");
    const surface = geometry.getAttribute("surface");
    const exposure = new Float32Array(positions.count);
    for (let i = 0; i < exposure.length; i++)
    {
        const shore = surface.getW(i);
        if (includeBank && shore < 5 && shore > -1)
        {
            exposure[i] = bankExposure(terrain, water.fetch, positions.getX(i), positions.getZ(i), shore);
        }
        else if (positions.getY(i) < terrain.waterLevel)
        {
            exposure[i] = Math.min(1, water.fetch(positions.getX(i), positions.getZ(i)) / terrain.lake.radius);
        }
    }
    geometry.setAttribute("exposure", new Float32BufferAttribute(exposure, 1));
}

function dressShelf(material: NonNullable<LayerContext["ground"]>["material"], seed: number, level: number)
{
    const depth = float(level).sub(positionWorld.y);
    const tile = sediment(seed);
    const fine = texture(tile, positionWorld.xz.mul(0.35));
    const patches = texture(tile, positionWorld.zx.mul(0.047)).b.sub(0.5);
    const open = attribute("exposure", "float").add(patches.mul(0.8));
    const sand = mix(color(0x756147), color(0xd0b98b), smoothstep(0, 0.9, open));
    const shoal = smoothstep(1.05, 2.8, depth.add(patches)).oneMinus();
    const bed = mix(color(0x30271f), sand, shoal);
    const grain = fine.r.sub(0.46).mul(open.clamp().add(0.45));
    const light = fine.g.sub(0.5).mul(0.23).add(grain).mul(shoal).add(fine.b.sub(0.5).mul(0.5)).add(patches).add(1);
    material.colorNode = mix(material.colorNode, bed.mul(light.max(0.2)), smoothstep(0, 0.28, depth));
}

function logMesh(logs: ReturnType<typeof placeLakebed>["logs"])
{
    const transform = new Object3D();
    const wood = new InstancedMesh(new CylinderGeometry(0.62, 1, 1, 8), new MeshStandardNodeMaterial({ color: 0x493326, roughness: 1 }), logs.length * 4);
    const up = new Vector3(0, 1, 0);
    function limb(a: Vector3, b: Vector3, radius: number, index: number)
    {
        const axis = b.clone().sub(a);
        transform.position.lerpVectors(a, b, 0.5);
        transform.scale.set(radius, axis.length(), radius);
        transform.quaternion.setFromUnitVectors(up, axis.normalize());
        transform.updateMatrix();
        wood.setMatrixAt(index, transform.matrix);
    }
    logs.forEach(({ start, end, radius }, i) =>
    {
        const a = new Vector3(start.x, start.y, start.z);
        const b = new Vector3(end.x, end.y, end.z);
        const side = b.clone().sub(a).cross(up).normalize();
        limb(a, b, radius, 4 * i);
        for (let j = 1; j <= 3; j++)
        {
            const fork = a.clone().lerp(b, 0.23 * j);
            const tip = fork.clone().lerp(b, 0.26).addScaledVector(side, (j % 2 ? 1 : -1) * radius * (2 + j));
            tip.y = fork.y + radius * 1.4;
            limb(fork, tip, radius * 0.28, 4 * i + j);
        }
    });
    wood.receiveShadow = true;
    return wood;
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
