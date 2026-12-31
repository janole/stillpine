import { attribute, cameraPosition, color, mix, normalWorld, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, DataTexture, DoubleSide, Float32BufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, Object3D, RedFormat, RepeatWrapping, Sphere, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { boulderCircles } from "./dense-stretch.ts";
import { tileSuffix } from "./edits.ts";
import { createFlattening } from "./flattening.ts";
import type { Patch } from "./floor-placement.ts";
import { moistureField, placeFloor } from "./floor-placement.ts";
import { floorShape } from "./floor-shape.ts";
import { floorStoneSolids } from "./forest-solids.ts";
import { drawNeedles, forestCover } from "./ground-cover.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { createRandom, smoothstep as fade } from "./noise.ts";
import { snowHold, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { soakedTints, wetMaterial } from "./wet-surfaces.ts";
import { span as tileSpan, walkRocks, walkShade } from "./world-tile.ts";

// The road dresses the same surface last, breaking the moss up with its own gravel mask.
// All detail is procedural. The scene clock drives a wave across otherwise fixed clumps.

/** Moss and duff on the terrain, with instanced undergrowth and fallen litter. */
export const floorLayer: Layer = {
    name: "floor",
    add: ({ scene, terrain, trees, ground, solids, fx, palette, cover, edits, wetness, snowCover, scans }) =>
    {
        if (!ground) {return undefined;}
        const patches = placeFloor(terrain, trees, ground.meshHeight, walkRocks(terrain).flatMap(boulderCircles));
        const sandy = ({ kind, x, z }: Patch) => (kind === "grass" || kind === "bilberry") && (terrain.sand?.(x, z, terrain.shore(x, z)) ?? 0) > 0.35;
        const remain = (spots: readonly Patch[]) => spots.filter(patch => !edits.of(patch.id) && !sandy(patch));
        const contact = contactMap(remain(patches));
        // The scans bring a cover of their own and leave no room for another texture.
        moss(ground, terrain, contact.map, palette, !scans && fx.option("ground") === "patches");
        solids.push(...floorStoneSolids(patches));
        const clock = uniform(0);
        const foliage = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, side: DoubleSide });
        foliage.normalNode = transformNormalToView(normalWorld.add(vec3(0, 0.8, 0)).normalize());
        const phase = positionLocal.x.mul(breeze.x).add(positionLocal.z.mul(breeze.z));
        const wave = sin(phase.sub(clock.mul(breeze.rate))).add(sin(phase.mul(4.6).sub(clock.mul(4.3))).mul(0.27));
        const bend = positionGeometry.y.max(0).pow(2).mul(wave);
        foliage.positionNode = positionLocal.add(vec3(0.18, 0, 0.07).mul(bend));

        // A whole meadow in one draw would send even the clumps behind us to every pass.
        const batches = new Set<{ mesh: InstancedMesh; seeded: Patch[]; spots: Patch[] }>();
        const span = 8;
        for (const kind of ["grass", "bilberry", "twig", "stone"] as const)
        {
            const material = kind === "grass" || kind === "bilberry" ? foliage.clone() :
                new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.98, side: DoubleSide });
            const tint = terrain.wooded ? coverTints[kind] : { ...coverTints, ...tundraTints }[kind];
            if (kind === "grass" || kind === "bilberry") {palette.tint(material.color, kind, terrain.wooded ? new Color() : tint, tint);}
            else {palette.watch(duff => duff ? material.color.copy(tint) : material.color.setScalar(1));}
            wetMaterial(wetness, material, soakedTints[wetTints[kind]], 0.5);
            // Blades stand in the snow and carry little of it.
            const buried = smoothstep(0.09, 0.02, positionGeometry.y).mul(0.75).add(0.35);
            snowMaterial(snowCover, material, snowLies(snowCover.node, kind === "grass" || kind === "bilberry" ? buried : snowHold(), snowPatches(0.1)));
            const shape = floorShape(kind, terrain.seed + 426);
            if (kind === "grass" || kind === "bilberry")
            {
                cover.push(({ tile, roots }) =>
                {
                    const spots: Patch[] = [];
                    const suffix = tileSuffix(terrain.core, tile, tileSpan);
                    for (let i = 0; i < roots.length; i += 7)
                    {
                        if ((roots[i + 6] === 1) !== (kind === "bilberry")) {continue;}
                        const x = roots[i] ?? 0;
                        const z = roots[i + 2] ?? 0;
                        const y = tile.core ? ground.meshHeight(x, z) : roots[i + 1] ?? 0;
                        spots.push({ id: "f" + i / 7 + suffix, x, y, z, kind, turn: roots[i + 3] ?? 0, scale: roots[i + 4] ?? 1, limit: roots[i + 5] ?? 0, tilt: 0 });
                    }
                    const mesh = new InstancedMesh(shape, material, spots.length);
                    mesh.castShadow = mesh.receiveShadow = true;
                    mesh.boundingSphere = new Sphere().setFromPoints(spots.map(p => new Vector3(p.x, p.y, p.z)));
                    mesh.boundingSphere.radius += 0.7;
                    const batch = { mesh, seeded: spots, spots: remain(spots) };
                    batches.add(batch);
                    scene.add(mesh);
                    lastX = Infinity;
                    return () =>
                    {
                        batches.delete(batch);
                        scene.remove(mesh);
                        mesh.dispose();
                    };
                });
            }
            const tiles = new Map<string, Patch[]>();
            for (const patch of patches)
            {
                if (patch.kind !== kind) {continue;}
                const key = Math.floor(patch.x / span) + "," + Math.floor(patch.z / span);
                const spots = tiles.get(key) ?? [];
                spots.push(patch);
                tiles.set(key, spots);
            }
            for (const spots of tiles.values())
            {
                const mesh = new InstancedMesh(shape, material, spots.length);
                mesh.castShadow = mesh.receiveShadow = true;
                mesh.boundingSphere = new Sphere().setFromPoints(spots.map(p => new Vector3(p.x, p.y, p.z)));
                mesh.boundingSphere.radius += 0.7;
                scene.add(mesh);
                batches.add({ mesh, seeded: spots, spots: remain(spots) });
            }
        }
        let lastX = Infinity;
        let lastZ = Infinity;
        // The `undergrowth` technique hides it or scales every clump's reach with its far edge.
        let reach = 1;
        // Grass and bilberry the 4×4 drove over, until the changes are reset or the page is left.
        const flattening = createFlattening();
        let flat: ReadonlyMap<string, number> | undefined;
        const refresh = (): void =>
        {
            if (lastX === Infinity) {return;}
            reach = fx.option("undergrowth") === "off" ? 0 : (fx.band("undergrowth").far ?? farthest) / farthest;
            for (const { mesh, spots } of batches) {populate(mesh, spots, lastX, lastZ, reach, flat);}
        };
        fx.watch("undergrowth", refresh);
        edits.offer(function* () { for (const { seeded } of batches) {yield* seeded;} });
        edits.watch(changed =>
        {
            if (patches.some(({ id }) => changed.has(id))) {contact.bake(remain(patches));}
            for (const batch of batches)
            {
                if (!batch.seeded.some(({ id }) => changed.has(id))) {continue;}
                batch.spots = remain(batch.seeded);
                if (lastX !== Infinity) {populate(batch.mesh, batch.spots, lastX, lastZ, reach, flat);}
            }
        });
        edits.watch(() => { if (!edits.list().length) {flattening.clear();} });
        return ({ time, eye: [x, , z], vehicle, impacts }) =>
        {
            clock.value = time;
            const crushed = !!vehicle && !!impacts?.on && flattening.drive(vehicle, batches);
            const shown = impacts?.on ? flattening.pressed : undefined;
            const changed = crushed || shown !== flat;
            flat = shown;
            // Snap the distance calculation so returning to a pose reproduces the same scales.
            x = Math.round(x * 25) / 25;
            z = Math.round(z * 25) / 25;
            if (x === lastX && z === lastZ && !changed) {return;}
            const first = lastX === Infinity;
            lastX = x;
            lastZ = z;
            if (first) {refresh();}
            else {for (const { mesh, spots } of batches) {populate(mesh, spots, x, z, reach, flat);}}
        };
    },
};

const wetTints = { grass: "undergrowth", bilberry: "undergrowth", twig: "pine", stone: "stone" } as const;

// Linear multipliers on the prototype colours, including the warm cast of the stones.
const coverTints = {
    grass: new Color(0.56, 0.36, 0.62),
    bilberry: new Color(0.84, 0.48, 0.82),
    twig: new Color(1, 1, 1),
    stone: new Color(0.89, 1.14, 1.51),
};

// The amber grass, reddened bilberry and granite chips of open country.
const tundraTints = {
    grass: new Color(1.02, 0.48, 0.6),
    bilberry: new Color(1.7, 0.42, 0.5),
    stone: new Color(1, 1.08, 1.16),
};

// The farthest any clump is drawn at the declared band, in metres.
const farthest = 22;

// Stagger each clump's retreat and shrink around its buried root before dropping it; `reach` scales every limit.
function populate(mesh: InstancedMesh, spots: Patch[], x: number, z: number, reach: number, flat?: ReadonlyMap<string, number>)
{
    const bounds = mesh.boundingSphere;
    if (reach <= 0 || bounds && (bounds.center.x - x) ** 2 + (bounds.center.z - z) ** 2 > (bounds.radius + farthest * reach) ** 2)
    {
        mesh.visible = false;
        return;
    }
    const transform = new Object3D();
    const tint = new Color();
    let count = 0;
    for (const p of spots)
    {
        const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
        const limit = p.limit * reach;
        if (d2 >= limit ** 2) {continue;}
        transform.position.set(p.x, p.y, p.z);
        transform.rotation.set(0, p.turn, p.tilt, "YXZ");
        transform.scale.setScalar(p.scale * fade(limit, limit * 0.68, Math.sqrt(d2)));
        const crushed = flat?.get(p.id);
        if (crushed)
        {
            // Splayed out as well as down.
            transform.scale.y *= 1 - 0.78 * crushed;
            transform.scale.x *= 1 + 0.25 * crushed;
            transform.scale.z *= 1 + 0.25 * crushed;
        }
        transform.updateMatrix();
        mesh.setMatrixAt(count, transform.matrix);
        mesh.setColorAt(count, tint.setScalar(0.76 + 0.48 * ((p.turn * 3) % 1)));
        count++;
    }
    mesh.visible = count > 0;
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {mesh.instanceColor.needsUpdate = true;}
}

function moss(ground: NonNullable<LayerContext["ground"]>, terrain: LayerContext["terrain"], contact: DataTexture, palette: LayerContext["palette"], patches: boolean)
{
    const { watch, swatch } = palette;
    const { material, geometry } = ground;
    const moisture = moistureField(terrain);
    const positions = geometry.getAttribute("position");
    const surface = geometry.getAttribute("surface");
    const shaded = walkShade(terrain);
    // How damp the ground is, and how deep in a spruce's shade.
    const damp = new Float32Array(positions.count * 2);
    for (let i = 0; i < positions.count; i++)
    {
        const [x, z] = [positions.getX(i), positions.getZ(i)];
        damp.set([moisture(x, z, surface.getW(i)), shaded(x, z)], 2 * i);
    }
    geometry.setAttribute("moisture", new Float32BufferAttribute(damp, 2));
    const xz = positionWorld.xz;
    const dampness = attribute("moisture", "vec2");
    const wet = dampness.x;
    const shore = attribute("surface", "vec4").w;
    // A dressed bank lies on top and brings its own edge.
    const land = terrain.sand ? smoothstep(0.2, 1.3, shore) : smoothstep(0.6, 3, shore);
    const shade = texture(contact, xz.sub(vec2(contactX, contactZ)).div(contactSpan).add(0.5)).r;
    if (terrain.wooded && patches)
    {
        const { colour, normal, needles, grain } = forestCover(terrain.seed, dampness, land, palette);
        ground.needles = needles;
        ground.grain = grain;
        material.normalNode = transformNormalToView(normal);
        material.colorNode = mix(material.colorNode, colour.mul(shade), land);
        return;
    }
    const map = duff(terrain.seed);
    const fine = texture(map, xz.mul(0.56));
    const coarse = texture(map, xz.yx.mul(0.113));
    const cushion = texture(map, xz.mul(0.031));
    const tuft = coarse.r.sub(0.5).add(cushion.r.sub(0.5)).add(fine.r.sub(0.5));
    // Reserve green cushions for the dampest pockets in the duff.
    const threshold = uniform(0);
    watch(active => { threshold.value = active ? 0.57 : 0; });
    const cover = smoothstep(0.09, 0.8, wet.add(tuft.mul(0.86)).sub(threshold));
    const humus = mix(swatch("litter", 0x453526, 0x40342c), swatch("litter", 0x665136, 0x796043), coarse.g);
    const green = mix(swatch("moss", 0x43532b, 0x303b2b), swatch("moss", 0x74783b, 0x505638), cushion.b);
    const floor = mix(humus, green, cover).mul(tuft.mul(0.76).add(0.94).max(0.28));
    const slope = fine.gb.add(coarse.bg).sub(1).mul(land).mul(0.39);
    material.normalNode = transformNormalToView(normalWorld.add(vec3(slope.x, 0, slope.y)).normalize());
    if (!terrain.wooded)
    {
        material.colorNode = mix(material.colorNode, openGround({ fine, coarse, cushion, cover: wet }, swatch), land);
        return;
    }
    ground.needles = fine.a;
    ground.grain = fine.r;
    const needles = fine.a.mul(coarse.g.add(0.35)).mul(cover.mul(-0.55).add(1));
    const litter = mix(floor, swatch("litter", 0xaa7441), needles).mul(shade);
    const peat = swatch("litter", 0x33261a).mul(coarse.g.add(0.65));
    material.colorNode = mix(material.colorNode, mix(litter, peat, smoothstep(1, 2, wet)), land);
}

type Swatch = LayerContext["palette"]["swatch"];

// Scoured grit, heath and withered grass by the cover, in the tones the long view goes on with.
function openGround({ fine, coarse, cushion, cover }: Record<"fine" | "coarse" | "cushion", Node<"vec4">> & { cover: Node<"float"> }, swatch: Swatch): Node<"vec3">
{
    const ragged = coarse.r.sub(0.5).mul(0.5).add(cushion.r.sub(0.5).mul(0.35)).add(fine.r.sub(0.5).mul(0.3));
    const place = cover.add(ragged);
    const grit = mix(color(0x544c42), color(0x968d7f), fine.g.mul(0.5).add(coarse.b.mul(0.5)));
    const heath = mix(swatch("litter", 0x3a3027), swatch("litter", 0x675640), coarse.g);
    const straw = mix(swatch("litter", 0x5e4f39), swatch("litter", 0x8c7756), cushion.b.mul(0.5).add(fine.b.mul(0.5)));
    const soil = mix(mix(grit, heath, smoothstep(0, 0.38, place).mul(0.8).add(0.2)), straw, smoothstep(0.52, 0.84, place));
    const bare = soil.mul(fine.r.sub(0.5).add(coarse.r.sub(0.5)).mul(0.8).add(0.96));
    // Where the plants thin out with distance the ground takes on their colour, or they would end in a ring.
    const grown = mix(color(0x5f4d42), color(0x8d7142), smoothstep(0.5, 0.78, place));
    const share = smoothstep(18, 44, positionWorld.sub(cameraPosition).length()).mul(smoothstep(0.12, 0.5, place)).mul(0.7);
    return mix(bare, grown.mul(coarse.r.sub(0.5).mul(0.6).add(1)), share);
}

// Mip-filter the grain and slender needles together. Wrap strokes crossing a tile edge.
function duff(seed: number)
{
    const random = createRandom(seed + 317);
    const size = 512;
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < pixels.length; i += 4)
    {
        pixels[i] = random() * 255;
        pixels[i + 1] = random() * 255;
        pixels[i + 2] = random() * 255;
    }
    drawNeedles(pixels, size, random);
    const map = new DataTexture(pixels, size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    return filtered(map);
}

// Cover the walk and the full planting margin in metres.
const contactX = 12;
const contactZ = -20;
const contactSpan = 112;

// Soft contact beneath clumps fills the gap below the resolution of the sun shadows.
function contactMap(patches: Patch[])
{
    const size = 2048;
    const pixels = new Uint8Array(size * size);
    const map = filtered(new DataTexture(pixels, size, size, RedFormat));
    const bake = (left: Patch[]) =>
    {
        darken(pixels, size, left);
        map.needsUpdate = true;
    };
    bake(patches);
    return { map, bake };
}

function darken(pixels: Uint8Array, size: number, patches: Patch[])
{
    pixels.fill(255);
    for (const { x, z, kind, scale } of patches)
    {
        const u = ((x - contactX) / contactSpan + 0.5) * size - 0.5;
        const v = ((z - contactZ) / contactSpan + 0.5) * size - 0.5;
        const radius = (kind === "bilberry" ? 0.24 : 0.115) * scale * size / contactSpan;
        for (let j = Math.ceil(v - radius); j <= v + radius; j++)
        {
            for (let i = Math.ceil(u - radius); i <= u + radius; i++)
            {
                const d = ((i - u) ** 2 + (j - v) ** 2) / radius ** 2;
                if (d >= 1) {continue;}
                const index = i + j * size;
                pixels[index] = (pixels[index] ?? 255) * (0.42 + d * 0.58);
            }
        }
    }
}

function filtered(map: DataTexture)
{
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}
