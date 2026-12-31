import { attribute, cameraPosition, color, dot, mix, mx_noise_float, normalWorld, positionGeometry, positionWorld, smoothstep, texture, transformNormalToView, uniform, vec3 } from "three/tsl";
import { Color, DataTexture, IcosahedronGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, Object3D, RepeatWrapping } from "three/webgpu";

import { roadStoneSolids } from "./forest-solids.ts";
import { gravelPixels, placeStones, stoneRotation } from "./gravel.ts";
import type { Layer } from "./layer.ts";
import { snowHold, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import type { SurfaceLevel } from "./wet-surfaces.ts";
import { soakedTints, wetMaterial } from "./wet-surfaces.ts";

// Dress the terrain itself so tyre wear and wetness follow the depressions under the walker.

/** Gravel, wheel tracks and loose stones on the shared ground. */
export const roadLayer: Layer = {
    name: "road",
    add: ({ scene, terrain, ground, solids, conditions, edits, wetness, snowCover }) =>
    {
        if (!ground) {return undefined;}
        const surface = attribute("surface", "vec4");
        const xz = positionWorld.xz;
        const map = gravelMap(terrain.seed);
        const chips = texture(map, xz.mul(0.53));
        const grit = texture(map, xz.yx.mul(1.71));
        const mottling = mx_noise_float(xz.mul(1.65));
        const grain = mx_noise_float(xz.mul(8.7));
        const breakup = grain.mul(0.14).add(chips.r.sub(0.5).mul(0.24));
        const edge = surface.x.add(breakup);
        const cover = smoothstep(-0.49, 0.38, edge).oneMinus();
        ground.roadCover = cover;
        ground.chips = chips.r;
        const track = smoothstep(0.05, 0.95, surface.y.add(breakup));
        const wet = smoothstep(0.32, 0.9, surface.z.add(breakup).add(mottling.mul(0.16)));
        const loose = track.mul(-0.62).add(1);
        const base = mix(color(0x756657), color(0x918b83), chips.a);
        const fines = mix(base, color(0x615444), track.mul(mottling.mul(0.28).add(0.55)));
        const mud = mix(fines, color(0x443626), smoothstep(-0.8, 0.15, edge).mul(0.8));
        const flecks = chips.r.sub(0.47).mul(loose).mul(1.85).add(grit.r.sub(0.47).mul(1.15));
        const brightness = flecks.add(mottling.mul(0.24)).add(grain.mul(0.21)).add(1).max(0.13);
        const gravel = mud.mul(brightness).mul(wet.mul(-0.54).add(1));
        const shoulder = smoothstep(0, 0.95, edge).oneMinus();
        const verge = ground.material.colorNode.mul(flecks.mul(0.48).add(grain.mul(0.24)).mul(shoulder).add(1));
        ground.material.colorNode = mix(verge, gravel, cover);
        ground.material.roughnessNode = mix(0.95, chips.r.mul(0.19).add(0.77).sub(track.mul(0.15)).sub(wet.mul(0.47)), cover);
        const slope = chips.gb.sub(0.5).mul(loose).add(grit.bg.sub(0.5).mul(0.58)).mul(shoulder).mul(1.7);
        const normal = normalWorld.add(vec3(slope.x, 0, slope.y)).normalize();
        const roadNormal = transformNormalToView(normal);
        ground.material.normalNode = ground.material.normalNode ? mix(ground.material.normalNode, roadNormal, shoulder).normalize() : roadNormal;
        // The procedural sky is a backdrop, so supply its grazing reflection in wet pockets.
        const view = cameraPosition.sub(positionWorld).normalize();
        const grazing = dot(view, normal).clamp(0, 1).oneMinus().pow(4);
        const sky = uniform(new Color());
        conditions.follow(({ daylight }) => { sky.value.setRGB(...daylight.sky.horizon); });
        ground.material.emissiveNode = sky.rgb.mul(grazing).mul(wet.pow(2)).mul(0.13);
        const stones = placeStones(terrain, ground.meshHeight);
        const batch = stoneMesh(stones, map, wetness, snowCover);
        const lay = () => { batch.lay(stones.filter(({ id }) => !edits.of(id))); };
        lay();
        scene.add(batch.mesh);
        edits.offer(() => stones.map(({ id, x, z }) => ({ id, kind: "road stone", x, z })));
        const ids = new Set(stones.map(({ id }) => id));
        edits.watch(changed => { if ([...changed].some(id => ids.has(id))) {lay();} });
        solids.push(...roadStoneSolids(stones));
        return undefined;
    },
};

function gravelMap(seed: number): DataTexture
{
    const size = 512;
    const map = new DataTexture(gravelPixels(seed, size), size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

function stoneMesh(stones: ReturnType<typeof placeStones>, map: DataTexture, wetness: SurfaceLevel, snowCover: SurfaceLevel)
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.83, flatShading: true });
    const mineral = texture(map, positionWorld.xz.mul(2.4));
    const contact = smoothstep(0.1, 0.64, positionGeometry.y).mul(0.64).add(0.36);
    material.colorNode = mix(color(0x897664), color(0x807e7b), mineral.a).mul(contact).mul(mineral.r.mul(0.6).add(0.72));
    wetMaterial(wetness, material, soakedTints.stone, 0.4);
    snowMaterial(snowCover, material, snowLies(snowCover.node, snowHold(), snowPatches(0.12).add(0.2)));
    const mesh = new InstancedMesh(new IcosahedronGeometry(1), material, stones.length);
    const transform = new Object3D();
    const tint = new Color();
    mesh.receiveShadow = true;
    const lay = (left: typeof stones) =>
    {
        left.forEach((stone, i) =>
        {
            transform.position.set(stone.x, stone.y, stone.z);
            transform.rotation.set(...stoneRotation(stone.turn), "YXZ");
            transform.scale.set(stone.radius, stone.rise, stone.breadth);
            transform.updateMatrix();
            mesh.setMatrixAt(i, transform.matrix);
            mesh.setColorAt(i, tint.setScalar(stone.tone));
        });
        mesh.count = left.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {mesh.instanceColor.needsUpdate = true;}
    };
    return { mesh, lay };
}
