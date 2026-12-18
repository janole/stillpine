import { attribute, cameraPosition, color, cos, dot, float, fwidth, mix, mx_noise_float, positionWorld, reflect, sin, smoothstep, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Object3D, PlaneGeometry } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { sunDirection } from "./daylight.ts";
import type { Layer } from "./layer.ts";
import { createRandom } from "./noise.ts";
import { fineRipples } from "./ripples.ts";
import { originalWaves, waveAmplitudes, waveModes, windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { overcast } from "./water.ts";
import type { WaterSampler } from "./water-sampler.ts";

// Inspired by Lake Lab's cat's paws study. Short ripples only affect reflection.
// Keep the surface level at the bank and shade it in one pass under the scene haze.

/** Wind-ruffled sky reflection over dark water. */
export const lakeLayer: Layer = {
    name: "lake",
    add: ({ scene, terrain, water, settings, views }) =>
    {
        const clock = uniform(0);
        const material = new MeshBasicNodeMaterial();
        material.colorNode = waterColour(clock, settings.water, terrain);
        const mesh = new Mesh(surface(terrain, water), material);
        mesh.position.set(terrain.lake.x, water.meanLevel, terrain.lake.z);
        scene.add(mesh, shoreStones(terrain, water));
        const marker = settings.on.includes("float") ? new Mesh(new IcosahedronGeometry(0.06, 2),
            new MeshBasicNodeMaterial({ color: 0xff7518 })) : undefined;
        if (marker)
        {
            const { x, z, yaw } = views.shore;
            marker.position.set(x - 5 * Math.sin(yaw), 0, z - 5 * Math.cos(yaw));
            scene.add(marker);
        }
        return ({ time }) =>
        {
            clock.value = time;
            water.grid?.update(time);
            if (marker) {marker.position.y = water.surface(marker.position.x, marker.position.z, time).height;}
        };
    },
};

// Overlap dry ground so the terrain itself cuts the outline.
function surface({ lake }: Terrain, water: WaterSampler)
{
    if (water.grid)
    {
        const { geometry, bank } = water.grid;
        geometry.setAttribute("bankDistance", new Float32BufferAttribute(bank, 1));
        return geometry;
    }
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

function waterColour(clock: Node<"float">, water: WaterConditions, terrain: Terrain)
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

    // Use the undisplaced coordinates for both tangents so the crests travel
    // with the mesh. The continuous normal includes the shorter shading modes.
    const rest = water.displacement === "mesh" ? attribute("uv", "vec2") : p;
    const base = water.waves === "spectrum"
        ? spectrumNormal(rest, clock, terrain, water, gust.mul(0.8).add(0.3).mul(open))
        : originalNormal(rest, clock, gust, open, strength);
    const detail = water.ripples && water.ripples !== "off"
        ? fineRipples(rest, clock, strength, open, water.ripples === "gusts" ? gust : undefined, terrain.seed)
        : undefined;
    const normal = detail ? base.add(vec3(detail.slope.x, 0, detail.slope.y).mul(base.y)).normalize() : base;
    const ray = reflect(positionWorld.sub(cameraPosition).normalize(), normal);
    const gradient = mix(sky("horizon"), sky("zenith"), ray.y.clamp());
    const glow = dot(ray, vec3(...sunDirection)).max(0).pow(6).mul(sun.add(0.55));
    const cloud = gradient.add(sky("glow").mul(glow));

    // The low reflected rays meet the wooded bank. Blend that silhouette into a
    // broad sky band, with less reflection on rough patches and at steep angles.
    // A mirror doubles the slope angle. Approximate isotropic lost variance
    // (half per axis) and add it to the smoothstep kernel's variance, width²/20.
    const halfWidth = detail?.variance.mul(10).add(0.045 ** 2).sqrt();
    const skyWeight = (halfWidth
        ? smoothstep(halfWidth.negate(), halfWidth, ray.y.sub(0.07))
        : smoothstep(0.025, 0.115, ray.y)).mul(0.78).add(0.12);
    const fresnel = float(1).sub(ray.y.clamp()).pow(5);
    const reflection = skyWeight.mul(fresnel).mul(gust.mul(strength).mul(-0.36).add(1)).mul(open);

    // The opaque colour already includes overcast absorption. Apply only the
    // change in extinction over a representative 3 m path through the basin.
    const attenuation = vec3(...overcast.tint).sub(tint.mul(clarity)).mul(3).exp();
    return mix(color(0x1d3435).rgb.mul(attenuation), cloud, reflection);
}

function originalNormal(p: Node<"vec2">, clock: Node<"float">, gust: Node<"float">, open: Node<"float">, strength: Node<"float">)
{
    // Deep-water dispersion. Fade each slope before its phase spans half a cycle
    // per pixel, leaving broad gust lanes even when no crests can be resolved.
    const wave = ({ length, turn, slope: amplitude }: typeof originalWaves[number]) =>
    {
        const angle = Math.atan2(breeze.z, breeze.x) + turn;
        const direction = vec2(Math.cos(angle), Math.sin(angle));
        const k = 2 * Math.PI / length;
        const phase = dot(p, direction).mul(k).sub(clock.mul(Math.sqrt(9.81 * k)));
        const resolved = smoothstep(0.7, 2.8, fwidth(phase)).oneMinus();
        return direction.mul(cos(phase).mul(amplitude).mul(resolved));
    };
    const slope = originalWaves.map(wave).reduce((a, b) => a.add(b))
        .mul(gust.mul(0.8).add(0.3)).mul(open).mul(strength);
    return vec3(slope.x, 1, slope.y).normalize();
}

function spectrumNormal(p: Node<"vec2">, clock: Node<"float">, { seed, lake }: Terrain, water: WaterConditions, envelope: Node<"float">)
{
    const modes = waveModes(seed, lake.radius);
    let wind = water.wind;
    let bearing = windHeading();
    let amplitudes = waveAmplitudes(modes, wind, lake.radius, bearing);
    // Slightly bend crests in world space to break up regular interference diamonds.
    const sample = p.add(vec2(mx_noise_float(p), mx_noise_float(p.add(17.3))).mul(0.085));
    // A pixel looking along a crest may span several bent crests even if
    // the local phase derivative happens to vanish.
    const footprint = fwidth(p).length().mul(0.45);
    let slope: Node<"vec2"> = vec2(0);
    let stretch: Node<"vec3"> = vec3(0);
    for (const [i, { k, angle, omega, phase }] of modes.entries())
    {
        const height = uniform(amplitudes[i] ?? 0).onFrameUpdate(() =>
        {
            const nextBearing = windHeading();
            if (wind !== water.wind || bearing !== nextBearing)
            {
                wind = water.wind;
                bearing = nextBearing;
                amplitudes = waveAmplitudes(modes, wind, lake.radius, bearing);
            }
            return amplitudes[i] ?? 0;
        });
        const d = vec2(Math.cos(angle), Math.sin(angle));
        const theta = dot(sample, d).mul(k).mul(height.sign()).add(phase).sub(clock.mul(omega));
        const resolved = smoothstep(0.7, 2.8, fwidth(theta).max(footprint.mul(k))).oneMinus();
        const ak = height.mul(k).mul(resolved).mul(envelope);
        slope = slope.add(d.mul(ak).mul(cos(theta)));
        stretch = stretch.add(vec3(d.x.mul(d.x), d.x.mul(d.y), d.y.mul(d.y)).mul(ak.abs()).mul(sin(theta)));
    }
    const tx = vec3(stretch.x.oneMinus(), slope.x, stretch.y.negate());
    const tz = vec3(stretch.y.negate(), slope.y, stretch.z.oneMinus());
    return tz.cross(tx).normalize();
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
