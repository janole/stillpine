import { attribute, cameraPosition, color, cos, dot, float, fwidth, mix, mx_noise_float, positionWorld, reflect, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { BufferGeometry, Node } from "three/webgpu";
import { Box3, Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Object3D, PlaneGeometry, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { sunDirection } from "./daylight.ts";
import { disturbanceSlopes } from "./disturbance-slopes.ts";
import { prescribeDisturbances } from "./disturbances.ts";
import { foamCover } from "./foam-cover.ts";
import { shoreRocks } from "./lakebed-placement.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { refractedWater } from "./refraction.ts";
import type { Mirror, SceneCopy } from "./renderer.ts";
import { fineRipples } from "./ripples.ts";
import { bendWeight } from "./shoaling.ts";
import { surfaceHaze } from "./sky.ts";
import { originalWaves, waveAmplitudes, waveModes, windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { overcast } from "./water.ts";
import { opticalDepth, throughWater, wetBed, wetStones } from "./water-optics.ts";
import type { WaterSampler } from "./water-sampler.ts";

// Inspired by Lake Lab's cat's paws study. Short ripples only affect shading.
// Keep the surface level at the bank and apply haze once along each light path.

/** Wind-ruffled sky reflection over dark water. */
export const lakeLayer: Layer = {
    name: "lake",
    add: ({ scene, terrain, water, settings, ground, views, addMirror, sceneCopy, reedCover, pads }) =>
    {
        const clock = uniform(0);
        const material = new MeshBasicNodeMaterial();
        const { geometry, coast } = surface(terrain, water);
        const mesh = new Mesh(geometry, material);
        mesh.position.set(terrain.lake.x, water.meanLevel, terrain.lake.z);
        const mirror = settings.water.reflection === "planar" ? addMirror(mesh, wetRegions(mesh.geometry, mesh.position)) : undefined;
        const screen = settings.water.shallows === "alpha" && settings.water.refraction === "screen" ? sceneCopy() : undefined;
        material.fog = !mirror && !screen;
        const rocks = shoreRocks(terrain, water);
        const stones = shoreStones(rocks);
        const foam = foamCover(water, settings.water, rocks);
        const transmission = screen ? { screen } : settings.water.shallows === "alpha"
            ? { depth: opticalDepth(terrain, ground?.meshHeight ?? terrain.height) } : undefined;
        if (transmission)
        {
            material.transparent = true;
            if (ground) {ground.material.colorNode = wetBed(ground.material.colorNode, water.meanLevel, settings.water);}
            wetStones(stones, water.meanLevel, settings.water);
        }
        const disturbances = lakeDisturbances(water, views.shore, settings.water);
        material.colorNode = waterColour(clock, settings.water, terrain, mirror, !settings.off.includes("light"), reedCover, pads, disturbances?.slope, foam, transmission);
        scene.add(mesh, stones);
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
            disturbances?.update(time);
            foam?.update(time);
            coast?.update();
            water.grid?.update(time);
            if (marker) {marker.position.y = water.surface(marker.position.x, marker.position.z, time).height;}
        };
    },
};

function lakeDisturbances(water: WaterSampler, shore: LayerContext["views"]["shore"], conditions: WaterConditions)
{
    if (!water.disturbances) {return undefined;}
    if (conditions.disturbances === "rings" || conditions.disturbances === "wakes")
    {
        prescribeDisturbances(water.disturbances, shore, conditions.disturbances === "wakes");
    }
    return disturbanceSlopes(water.disturbances);
}

// Overlap dry ground so the terrain itself cuts the outline.
function surface({ lake }: Terrain, water: WaterSampler)
{
    if (water.grid)
    {
        const { geometry, bank } = water.grid;
        geometry.setAttribute("bankDistance", new Float32BufferAttribute(bank, 1));
        return { geometry, coast: undefined };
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
    return { geometry, coast: water.field?.(geometry, distance) };
}

// Cull small wet patches independently. The grid also extends well under dry land.
function wetRegions(geometry: BufferGeometry, origin: Vector3)
{
    const regions = new Map<string, Box3>();
    const position = geometry.getAttribute("position");
    const distance = geometry.getAttribute("bankDistance");
    const point = new Vector3();
    for (let i = 0; i < position.count; i++)
    {
        if (distance.getX(i) <= 0) {continue;}
        point.fromBufferAttribute(position, i).add(origin);
        const key = Math.floor(point.x / 6) + "," + Math.floor(point.z / 6);
        const box = regions.get(key) ?? new Box3();
        box.expandByPoint(point);
        regions.set(key, box);
    }
    // Include adjacent triangles and all vertical motion.
    return [...regions.values()].map(box => box.expandByVector(new Vector3(1, 0.1, 1)));
}

function waterColour(clock: Node<"float">, water: WaterConditions, terrain: Terrain, mirror: Mirror | undefined, light: boolean, reedCover: LayerContext["reedCover"], pads: LayerContext["pads"], disturbance: Node<"vec2"> | undefined, foam: ReturnType<typeof foamCover>, transmission?: { depth: Node<"float"> } | { screen: SceneCopy })
{
    const strength = uniform(water.wind).onFrameUpdate(() => water.wind);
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

    const { normal, detail, compression } = surfaceNormal(terrain, water, clock, gust, strength, open, pads, disturbance);
    const incident = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(incident, normal);
    const gradient = mix(sky("horizon"), sky("zenith"), ray.y.clamp());
    const glow = dot(ray, vec3(...sunDirection)).max(0).pow(6).mul(sun.add(0.55));
    const cloud = gradient.add(sky("glow").mul(glow));

    const skyWeight = reflectedSkyWeight(ray, detail?.variance, reedCover);
    const scene = mirror ? reflectedScene(mirror, incident, ray, cloud, detail?.variance ?? float(0)) : undefined;
    const cosine = dot(incident.negate(), normal).clamp();
    const reflected = scene ?? cloud.mul(skyWeight);
    const { cover, transparent } = surfaceCover(pads, reflected, cosine, foam?.coverage(compression),
        Boolean(mirror || (transmission && "screen" in transmission)), light);
    if (transmission)
    {
        const scatter = water.preset === "clear" ? color(0x102e32).rgb : color(0x201408).rgb;
        if ("depth" in transmission)
        {
            return transparent(throughWater(water, transmission.depth, cosine, reflected, hazedBody(scatter, Boolean(mirror), light)));
        }
        const haze = light ? surfaceHaze() : undefined;
        const fogged = (c: Node<"vec3">) => haze ? mix(c, haze.colour, haze.amount) : c;
        return cover(refractedWater(transmission.screen, water, incident, normal, cosine, scene ?? fogged(reflected), fogged(scatter)));
    }

    const clarity = uniform(water.clarity).onFrameUpdate(() => water.clarity);
    const tint = uniform(new Color()).onFrameUpdate((_, node) => node.value.setRGB(...water.tint));
    const fresnel = float(1).sub(ray.y.clamp()).pow(5);
    const contrast = gust.mul(strength).mul(-0.36).add(1);
    const reflection = skyWeight.mul(fresnel).mul(contrast).mul(open);

    // The opaque colour already includes overcast absorption. Apply only the
    // change in extinction over a representative 3 m path through the basin.
    const attenuation = vec3(...overcast.tint).sub(tint.mul(clarity)).mul(3).exp();
    const body = color(0x1d3435).rgb.mul(attenuation);
    if (!scene) {return cover(mix(body, cloud, reflection));}
    return cover(mix(hazedBody(body, true, light), scene, fresnel.mul(contrast).mul(open)));
}

function surfaceNormal(terrain: Terrain, water: WaterConditions, clock: Node<"float">, gust: Node<"float">, strength: Node<"float">, open: Node<"float">, pads: LayerContext["pads"], disturbance?: Node<"vec2">)
{
    const p = positionWorld.xz;
    // Use the undisplaced coordinates for both tangents so the crests travel
    // with the mesh. The continuous normal includes the shorter shading modes.
    const rest = water.displacement === "mesh" ? attribute("uv", "vec2") : p;
    const { gain, travel } = shoreWaves(rest, terrain, water, open);
    const { base, compression } = water.waves === "spectrum"
        ? spectrumNormal(rest, clock, terrain, water, gust.mul(0.8).add(0.3).mul(gain), travel)
        : { base: originalNormal(rest, clock, gust, gain, strength, travel), compression: undefined };
    const detail = water.ripples && water.ripples !== "off"
        ? fineRipples(rest, clock, strength, pads ? gain.mul(pads.shelter.oneMinus()) : gain, water.ripples === "gusts" ? gust : undefined, terrain.seed)
        : undefined;
    const slope = disturbance && detail ? disturbance.add(detail.slope) : disturbance ?? detail?.slope;
    const normal = slope ? base.add(vec3(slope.x, 0, slope.y).mul(base.y)).normalize() : base;
    return { normal, detail, compression };
}

// Floating leaves cover the froth. Blend both in premultiplied space for the transparent bed.
function surfaceCover(pads: LayerContext["pads"], reflected: Node<"vec3">, cosine: Node<"float">, bubbles: Node<"float"> | undefined, manualFog: boolean, light: boolean)
{
    const white = bubbles ? hazedBody(color(0xdce6dd).rgb, manualFog, light) : undefined;
    const leaf = pads ? mix(pads.colour, reflected, cosine.oneMinus().pow(5).mul(0.48).add(0.045)) : undefined;
    function cover(base: Node<"vec3">)
    {
        const surface = white && bubbles ? mix(base, white, bubbles) : base;
        return pads && leaf ? mix(surface, leaf, pads.coverage) : surface;
    }
    function transparent(result: Node<"vec4">)
    {
        if (!pads && !bubbles) {return result;}
        const wetAlpha = bubbles ? mix(result.a, 1, bubbles) : result.a;
        const alpha = pads ? mix(wetAlpha, 1, pads.coverage) : wetAlpha;
        return vec4(cover(result.rgb.mul(result.a)).div(alpha), alpha);
    }
    return { cover, transparent };
}

// The bank breaks up the reflected sky. A mirror doubles the slope angle.
// Add lost variance (half per axis) to the smoothstep kernel variance, width²/20.
function reflectedSkyWeight(ray: Node<"vec3">, variance?: Node<"float">, reedCover?: LayerContext["reedCover"])
{
    const halfWidth = variance?.mul(10).add(0.045 ** 2).sqrt();
    const weight = (halfWidth
        ? smoothstep(halfWidth.negate(), halfWidth, ray.y.sub(0.07))
        : smoothstep(0.025, 0.115, ray.y)).mul(0.78).add(0.12);
    return reedCover ? weight.mul(reedCover(ray).oneMinus()) : weight;
}

// The mirror already sees haze over the entire reflected path.
function hazedBody(body: Node<"vec3">, manualFog: boolean, light: boolean)
{
    if (!manualFog || !light) {return body;}
    const haze = surfaceHaze();
    return mix(body, haze.colour, haze.amount);
}

function reflectedScene(mirror: Mirror, incident: Node<"vec3">, ray: Node<"vec3">, sky: Node<"vec3">, variance: Node<"float">)
{
    // At mean level a flat reflection projects exactly along the mirrored
    // eye ray. Limit downward bends so troughs rarely sample beyond the bank.
    const heading = vec3(ray.x, ray.y.max(incident.y.mul(-0.92)), ray.z);
    const clip = uniform(mirror.projection).mul(vec4(heading, 0));
    const ndc = clip.xy.div(clip.w.max(0.001));
    const uv = ndc.mul(vec2(0.5, -0.5)).add(0.5);
    const edge = smoothstep(0.9, 1, ndc.abs().x.max(ndc.abs().y)).oneMinus();
    const map = texture(mirror.texture);
    const blur = variance.sqrt().mul(uniform(1).onFrameUpdate(() => mirror.texture.height)).mul(0.6);
    const sample = map.sample(uv.clamp()).level(blur.add(1).log2());
    return mix(sky, sample.rgb, edge.mul(smoothstep(0, 0.1, clip.w)));
}

function shoreWaves(rest: Node<"vec2">, terrain: Terrain, water: WaterConditions, open: Node<"float">)
{
    const field = water.shore === "fetch" || water.shore === "shoal" ? attribute("shoreField", "vec4") : undefined;
    const gain = field?.x ?? open;
    const travel = water.shore === "shoal" && field ? shelfTravel(rest, terrain, field) : undefined;
    return { gain, travel };
}

// Project a radial coordinate stretch onto each fixed wave. Its gradient
// adds a component normal to the depth contours without rotating the phase origin.
function shelfTravel(p: Node<"vec2">, { lake }: Terrain, field: Node<"vec4">)
{
    const radial = p.sub(vec2(lake.x, lake.z)).div(lake.radius);
    return (direction: Node<"vec2">, k: number) =>
    {
        const weight = bendWeight(k);
        if (!weight) {return undefined;}
        const projection = dot(radial, direction).mul(weight);
        return {
            advance: projection.mul(field.y),
            gradient: direction.mul(field.y.mul(weight / lake.radius).add(1)).add(field.zw.mul(projection)),
        };
    };
}

type Travel = ReturnType<typeof shelfTravel>;

function originalNormal(p: Node<"vec2">, clock: Node<"float">, gust: Node<"float">, open: Node<"float">, strength: Node<"float">, travel?: Travel)
{
    // Deep-water dispersion. Fade each slope before its phase spans half a cycle
    // per pixel, leaving broad gust lanes even when no crests can be resolved.
    const wave = ({ length, turn, slope: amplitude }: typeof originalWaves[number]) =>
    {
        const angle = Math.atan2(breeze.z, breeze.x) + turn;
        const direction = vec2(Math.cos(angle), Math.sin(angle));
        const k = 2 * Math.PI / length;
        const bend = travel?.(direction, k);
        const along = dot(p, direction);
        const phase = (bend ? along.add(bend.advance) : along).mul(k).sub(clock.mul(Math.sqrt(9.81 * k)));
        const resolved = smoothstep(0.7, 2.8, fwidth(phase)).oneMinus();
        return (bend?.gradient ?? direction).mul(cos(phase).mul(amplitude).mul(resolved));
    };
    const slope = originalWaves.map(wave).reduce((a, b) => a.add(b))
        .mul(gust.mul(0.8).add(0.3)).mul(open).mul(strength);
    return vec3(slope.x, 1, slope.y).normalize();
}

function spectrumNormal(p: Node<"vec2">, clock: Node<"float">, { seed, lake }: Terrain, water: WaterConditions, envelope: Node<"float">, travel?: Travel)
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
    let stretch: Node<"vec4"> = vec4(0);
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
        const bend = travel?.(d, k);
        const along = dot(sample, d);
        const theta = (bend ? along.add(bend.advance) : along).mul(k).mul(height.sign()).add(phase).sub(clock.mul(omega));
        const resolved = smoothstep(0.7, 2.8, fwidth(theta).max(footprint.mul(k))).oneMinus();
        const ak = height.mul(k).mul(resolved).mul(envelope);
        const gradient = bend?.gradient ?? d;
        slope = slope.add(gradient.mul(ak).mul(cos(theta)));
        stretch = stretch.add(vec4(d.mul(gradient.x), d.mul(gradient.y)).mul(ak.abs()).mul(sin(theta)));
    }
    const tx = vec3(stretch.x.oneMinus(), slope.x, stretch.y.negate());
    const tz = vec3(stretch.z.negate(), slope.y, stretch.w.oneMinus());
    return { base: tz.cross(tx).normalize(), compression: stretch.x.add(stretch.w) };
}

// Small groups of erratics break up the contact between the water and the wooded slope.
function shoreStones(rocks: ReturnType<typeof shoreRocks>)
{
    const stones = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardNodeMaterial({ roughness: 1 }), rocks.length);
    const stone = new Object3D();
    const tint = new Color();
    rocks.forEach(({ x, y, z, radius, rotation, scale, tone }, i) =>
    {
        stone.position.set(x, y, z);
        stone.rotation.set(...rotation);
        stone.scale.set(radius, radius * scale, radius * 0.72);
        stone.updateMatrix();
        stones.setMatrixAt(i, stone.matrix);
        stones.setColorAt(i, tint.setHex(0x47473c).multiplyScalar(tone));
    });
    stones.receiveShadow = true;
    return stones;
}
