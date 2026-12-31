import { Break, cameraViewMatrix, float, Fn, If, int, ivec2, Loop, max, min, mix, mx_noise_float, normalWorld, positionWorld, property, smoothstep, textureLoad, transformNormalToView, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, MeshStandardNodeMaterial, NearestFilter } from "three/webgpu";

import type { Foot } from "./feet-map.ts";
import { cellCount, cellSize, createFeetMap, offsetSpan, slots, widest } from "./feet-map.ts";
import type { LakeData } from "./lake-data.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { createMounds } from "./mounds.ts";
import { snowMaterial } from "./snow-cover.ts";
import { forestSnow } from "./snow-ground.ts";
import { soakedTints, wetMaterial } from "./wet-surfaces.ts";
import { tileHeight } from "./world-tile.ts";

// Settles trunks and shore stones into the ground: shade close around them, a mound of needle litter
// and moss about a trunk, and damp grit about a stone. It dresses the shared ground after the road and
// the lake, on the walk and the streamed tiles alike. The bark's own part is in bark-foot.ts.

/** The ground around everything that stands on it. */
export const feetLayer: Layer = {
    name: "feet",
    needsTrees: true,
    add: ({ ground, terrain, scene, trees, tiles, lakes, fx, palette, scans, settings, wetness, snowCover }) =>
    {
        // The scanned ground leaves no room for another texture.
        if (!ground || scans || fx.option("feet") === "off") {return undefined;}
        const feet = createFeetMap();
        const map = new DataTexture(feet.pixels, slots * cellCount, cellCount);
        map.magFilter = map.minFilter = NearestFilter;
        const look = reading(map, ground, palette.swatch);
        dress(ground, look);
        const mounds = createMounds(terrain.seed, moundMaterial(look));
        wetMaterial(wetness, mounds.mesh.material, soakedTints.ground, 0.42);
        snowMaterial(snowCover, mounds.mesh.material, forestSnow(snowCover.node, float(0.85)));
        scene.add(mounds.mesh);

        const plant = (spots: LayerContext["trees"], height: (x: number, z: number) => number) =>
        {
            const releases = [feet.add(spots.map(({ x, z, radius }) => ({ x, z, radius, stone: false }))), mounds.add(spots, height)];
            return () => { for (const release of releases) {release();} };
        };
        if (!settings.off.includes("trees"))
        {
            plant(trees, ground.meshHeight);
            tiles.push(({ tile, grid, trees: spots }) => grid && plant(spots, (x, z) => tileHeight(tile, grid.positions, x, z)));
        }
        // eslint-disable-next-line require-yield
        lakes.push(function* ({ lake, data }) { return { release: feet.add(stonesOf(data, lake.level)) }; });
        return ({ eye: [x, , z] }) =>
        {
            if (feet.update(x, z)) {map.needsUpdate = true;}
            mounds.update(x, z);
        };
    },
};

/** The shore stones at the waterline and above it, a quarter of a metre and wider, as the packed batches place them. */
function stonesOf({ rocks }: LakeData, level: number): Foot[]
{
    return rocks.flatMap(({ matrices }) => Array.from({ length: matrices.length / 16 }, (_, i) =>
    {
        const [a = 0, b = 0, c = 0] = matrices.subarray(16 * i);
        const [x = 0, y = 0, z = 0] = matrices.subarray(16 * i + 12);
        return { x, y, z, radius: Math.hypot(a, b, c), stone: true };
    })).filter(({ y }) => y > level - 0.35);
}

/** What the feet do to a pixel of the ground. `prepare` must run before anything uses the rest. */
function reading(map: DataTexture, { needles = float(0), grain = float(0.5) }: NonNullable<LayerContext["ground"]>, swatch: LayerContext["palette"]["swatch"])
{
    const light = property("float", "footLight");
    const mound = property("float", "footMound");
    const damp = property("float", "footDamp");
    const rough = property("float", "footRough");
    const tilt = property("vec2", "footTilt");
    const xz = positionWorld.xz;

    const prepare = (): void =>
    {
        light.assign(1);
        mound.assign(0);
        damp.assign(0);
        rough.assign(0);
        tilt.assign(vec2(0));
        const cell = xz.div(cellSize).floor().toVar();
        const place = ivec2(cell.sub(cell.div(cellCount).floor().mul(cellCount))).toVar();
        const inCell = xz.sub(cell.add(0.5).mul(cellSize)).toVar();
        const foot = (slot: Node<"int">) => textureLoad(map, ivec2(place.x.mul(slots).add(slot), place.y)).toVar();
        If(foot(int(0)).z.greaterThan(0), () =>
        {
            rough.assign(mx_noise_float(xz.mul(2.7)).mul(0.65).add(mx_noise_float(xz.mul(8.5)).mul(0.35)));
            Loop(slots, ({ i }) =>
            {
                const { x, y, z, w: stone } = foot(i);
                If(z.equal(0), () => { Break(); });
                const radius = z.mul(z).mul(widest).toVar();
                const out = inCell.sub(vec2(x, y).sub(0.5).mul(offsetSpan)).toVar();
                const far = out.length().max(0.01).toVar();
                // The same reach as `footReach`.
                const trunkReach = radius.mul(2.3).add(0.3).add(min(0.9, radius.mul(5)));
                const stoneReach = radius.add(0.18).add(min(0.42, radius.mul(0.55)));
                const reach = mix(trunkReach, stoneReach, stone).toVar();
                const edge = radius.mul(mix(1.3, 0.8, stone)).toVar();
                // One against the wood or stone, zero at a ragged edge.
                const near = reach.sub(far).div(reach.sub(edge)).toVar();
                const ragged = near.add(rough.mul(near.oneMinus().clamp()).mul(near.clamp()).mul(2.4)).clamp().toVar();
                light.mulAssign(near.clamp().pow(1.6).mul(mix(0.72, 0.6, stone)).oneMinus());
                mound.assign(max(mound, smoothstep(0.2, 0.62, ragged).mul(stone.oneMinus())));
                damp.assign(max(damp, smoothstep(0.1, 0.6, ragged).mul(stone)));
                // Steepest half way up the mound, and level again at its foot.
                const slope = near.clamp().mul(near.oneMinus().clamp()).mul(4);
                tilt.addAssign(out.div(far).mul(slope).mul(stone.oneMinus()).mul(min(0.55, radius.mul(3))));
            });
        });
    };

    const strewn = needles.mul(0.9);
    const tufts = grain.sub(0.5).mul(1.5).add(1);
    const litter = mix(mix(swatch("litter", 0x3f2f20, 0x3d3024), swatch("litter", 0x6b5236, 0x73593c), grain), swatch("litter", 0xaa7441), strewn);
    const moss = mix(swatch("moss", 0x2f3d1d, 0x2b3220), swatch("moss", 0x5f6a33, 0x515639), grain);
    const cover = mix(litter, moss, smoothstep(-0.05, 0.35, rough.add(grain.sub(0.5).mul(0.7))).mul(0.8)).mul(tufts);
    // Wet soil with paler grains washed out of it, and needles left behind.
    const wetSoil = mix(swatch("litter", 0x241b13, 0x241d16), swatch("litter", 0x443627, 0x43382c), grain);
    const shingle = mix(wetSoil, vec3(0.17, 0.152, 0.125), smoothstep(0.6, 0.85, grain.add(rough.mul(0.25))));
    const wash = mix(shingle, swatch("litter", 0x6f4a29), needles.mul(0.7));
    return { prepare, light, mound, damp, tilt, cover, wash };
}

type Reading = ReturnType<typeof reading>;

function dress({ material, bank }: NonNullable<LayerContext["ground"]>, { prepare, light, mound, damp, tilt, cover, wash }: Reading): void
{
    const base = material.colorNode;
    // The material works out its colour first, so its other channels find the reading ready.
    material.colorNode = Fn(() =>
    {
        // First, or what the two share would be worked out inside a branch of the reading.
        const bare = base.toVar();
        prepare();
        // On a bank the margin is its own gravel, sand or peat, soaked.
        const margin = bank ? mix(wash, bare.mul(0.6), bank) : wash;
        return mix(mix(bare, cover, mound.mul(0.85)), margin, damp.mul(0.85)).mul(light);
    })();
    const normal = material.normalNode ?? transformNormalToView(normalWorld);
    material.normalNode = normal.add(cameraViewMatrix.mul(vec4(tilt.x, 0, tilt.y, 0)).xyz).normalize();
    material.roughnessNode = mix(material.roughnessNode ?? float(0.95), 0.62, damp.mul(0.6));
}

/** The raised litter wears what the ground around it wears, so its rim does not show. */
function moundMaterial({ prepare, light, cover }: Reading): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
    material.colorNode = Fn(() =>
    {
        prepare();
        return cover.mul(light);
    })();
    return material;
}
