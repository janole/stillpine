import { attribute, cameraPosition, color, cos, dot, float, fwidth, mix, mx_noise_float, positionWorld, reflect, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Object3D, PlaneGeometry } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { sunDirection } from "./daylight.ts";
import type { Layer } from "./layer.ts";
import { createRandom } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { overcast } from "./water.ts";
import type { WaterSampler } from "./water-sampler.ts";

// Inspired by Lake Lab's cat's paws study. At this distance only the slopes matter.
// Keep the surface level at the bank and shade it in one pass under the scene haze.

/** Wind-ruffled sky reflection over dark water. */
export const lakeLayer: Layer = {
    name: "lake",
    add: ({ scene, terrain, water, settings }) =>
    {
        const clock = uniform(0);
        const material = new MeshBasicNodeMaterial();
        material.colorNode = waterColour(clock, settings.water);
        const mesh = new Mesh(surface(terrain, water), material);
        mesh.position.set(terrain.lake.x, water.meanLevel, terrain.lake.z);
        scene.add(mesh, shoreStones(terrain, water));
        return ({ time }) => { clock.value = time; };
    },
};

// Overlap dry ground so the terrain itself cuts the outline. Interpolate the bank
// distance on the same metre spacing as the lake bed.
function surface({ lake }: Terrain, water: WaterSampler)
{
    const size = 2 * (lake.radius + 20);
    const geometry = new PlaneGeometry(size, size, size, size).rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute("position");
    const distance = new Float32Array(positions.count);
    for (let i = 0; i < distance.length; i++)
    {
        // The shader fades in towards open water, where it expects positive distances.
        distance[i] = -water.bankDistance(lake.x + positions.getX(i), lake.z + positions.getZ(i));
    }
    geometry.setAttribute("bankDistance", new Float32BufferAttribute(distance, 1));
    return geometry;
}

function waterColour(clock: Node<"float">, water: WaterConditions)
{
    const strength = uniform(water.wind).onFrameUpdate(() => water.wind);
    const clarity = uniform(water.clarity).onFrameUpdate(() => water.clarity);
    const tint = uniform(new Color()).onFrameUpdate((_, node) => node.value.setRGB(...water.tint));
    const sun = uniform(water.sunVisibility).onFrameUpdate(() => water.sunVisibility);
    const sky = (band: keyof WaterConditions["sky"]) =>
        uniform(new Color()).onFrameUpdate((_, node) => node.value.setRGB(...water.sky[band]));

    const p = positionWorld.xz;
    const wind = vec2(breeze.x, breeze.z);
    const drift = wind.mul(clock.mul(breeze.rate / (breeze.x ** 2 + breeze.z ** 2)));
    const moving = p.sub(drift);
    const patches = mx_noise_float(moving.mul(0.14));
    const lanes = moving.mul(vec2(0.38, 1.1));
    const streaks = mx_noise_float(lanes).mul(smoothstep(0.45, 1.4, fwidth(lanes).length()).oneMinus());
    const gust = smoothstep(-0.55, 0.55, patches.add(streaks.mul(0.62)));
    const bank = attribute("bankDistance", "float");
    const open = smoothstep(0, 6, bank);

    // Deep-water dispersion. Fade each slope before its phase spans half a cycle
    // per pixel, leaving broad gust lanes even when no crests can be resolved.
    const wave = (length: number, turn: number, amplitude: number) =>
    {
        const angle = Math.atan2(breeze.z, breeze.x) + turn;
        const direction = vec2(Math.cos(angle), Math.sin(angle));
        const k = 2 * Math.PI / length;
        const phase = dot(p, direction).mul(k).sub(clock.mul(Math.sqrt(9.81 * k)));
        const resolved = smoothstep(0.7, 2.8, fwidth(phase)).oneMinus();
        return direction.mul(cos(phase).mul(amplitude).mul(resolved));
    };
    const slope = wave(2.6, 0, 0.039).add(wave(1.4, -0.64, 0.027)).add(wave(0.82, 0.81, 0.023))
        .mul(gust.mul(0.8).add(0.3)).mul(open).mul(strength);
    const normal = vec3(slope.x, 1, slope.y).normalize();
    const ray = reflect(positionWorld.sub(cameraPosition).normalize(), normal);
    const gradient = mix(sky("horizon"), sky("zenith"), ray.y.clamp());
    const glow = dot(ray, vec3(...sunDirection)).max(0).pow(6).mul(sun.add(0.55));
    const cloud = gradient.add(sky("glow").mul(glow));

    // The low reflected rays meet the wooded bank. Blend that silhouette into a
    // broad sky band, with less reflection on rough patches and at steep angles.
    const skyWeight = smoothstep(0.025, 0.115, ray.y).mul(0.78).add(0.12);
    const fresnel = float(1).sub(ray.y.clamp()).pow(5);
    const reflection = skyWeight.mul(fresnel).mul(gust.mul(strength).mul(-0.36).add(1)).mul(open);

    // The opaque colour already includes overcast absorption. Apply only the
    // change in extinction over a representative 3 m path through the basin.
    const attenuation = vec3(...overcast.tint).sub(tint.mul(clarity)).mul(3).exp();
    return mix(color(0x1d3435).rgb.mul(attenuation), cloud, reflection);
}

// Small groups of erratics break up the contact between the water and the wooded slope.
function shoreStones({ seed, lake }: Terrain, water: WaterSampler)
{
    const random = createRandom(seed + 642);
    const stones = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardNodeMaterial({ roughness: 1 }), 320);
    const stone = new Object3D();
    const tint = new Color();
    for (let i = 0; i < stones.count; i++)
    {
        const angle = Math.floor(i / 10) * 2.4 + (random() - 0.5) * 0.19;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        // The sampler measures radial distance, so one query finds the bank on this bearing.
        const radius = lake.radius - water.bankDistance(lake.x + dx * lake.radius, lake.z + dz * lake.radius) + 4 * random() - 1.5;
        const x = lake.x + dx * radius;
        const z = lake.z + dz * radius;
        const size = 0.23 + random() ** 3 * 1.55;
        stone.position.set(x, water.sample(x, z).bed, z);
        stone.rotation.set(random() * 0.4, random() * Math.PI, random() * 0.45);
        stone.scale.set(size, size * (0.35 + random() * 0.38), size * 0.72);
        stone.updateMatrix();
        stones.setMatrixAt(i, stone.matrix);
        stones.setColorAt(i, tint.setHex(0x47473c).multiplyScalar(0.5 + random()));
    }
    stones.receiveShadow = true;
    return stones;
}
