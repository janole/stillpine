import { attribute, cameraPosition, color, cos, dot, float, fwidth, mix, mx_noise_float, positionWorld, reflect, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Node, PerspectiveCamera } from "three/webgpu";
import { Box3, BufferGeometry, Color, Float32BufferAttribute, Frustum, HalfFloatType, IcosahedronGeometry, Matrix4, Mesh, MeshBasicNodeMaterial, RedFormat, Uint32BufferAttribute, Vector2, Vector3, Vector4 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { disturbanceSlopes } from "./disturbance-slopes.ts";
import { prescribeDisturbances } from "./disturbances.ts";
import { hasFish } from "./fish.ts";
import { foamCover } from "./foam-cover.ts";
import { lakeMap } from "./lake-map.ts";
import { lakeStones } from "./lake-stones.ts";
import { bankFrom, lakeReach } from "./lake-stream.ts";
import type { Lake } from "./lakes.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { smoothstep as smoothFrom } from "./noise.ts";
import { refractedWater } from "./refraction.ts";
import type { Mirror, SceneCopy } from "./renderer.ts";
import { fineRipples, noiseWhere } from "./ripples.ts";
import { bendWeight } from "./shoaling.ts";
import type { Air } from "./sky.ts";
import { shoreSnow } from "./snow-ground.ts";
import { originalWaves, waveAmplitudes, waveModes, windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { overcast } from "./water.ts";
import { opticalDepth, throughWater, wetBed } from "./water-optics.ts";

// Inspired by Lake Lab's cat's paws study. Short ripples only affect shading.
// Keep the surface level at the bank and apply haze once along each light path.

/** Wind-ruffled sky reflection over dark water. One surface moves from lake to lake, so its shaders are built once. */
export const lakeLayer: Layer = {
    name: "lake",
    add: ({ scene, camera, terrain, settings, ground, addMirror, sceneCopy, reedCover, pads, conditions, fx, lakes, waterDepth, waterLevel, lakeShown, snowCover }) =>
    {
        const options = settings.water;
        const clock = uniform(0);
        const { sight } = lakeReach(terrain);
        const material = new MeshBasicNodeMaterial();
        const nothing = noWater(options);
        const mesh = new Mesh(nothing, material);
        const mirror = options.reflection === "planar" ? addMirror(mesh) : undefined;
        const alpha = options.shallows === "alpha";
        const screen = alpha && options.refraction === "screen" ? sceneCopy() : undefined;
        material.fog = !mirror && !screen;
        const basin = createBasin(terrain, options);
        const foam = options.foam && options.foam !== "off" ? foamCover(options) : undefined;
        const bed = alpha && !screen ? lakeMap(RedFormat, { type: HalfFloatType }) : undefined;
        const transmission = screen ? { screen } : bed && { depth: opticalDepth(bed, waterLevel) };
        if (transmission)
        {
            material.transparent = true;
            // Over the still water that stands for it in a long view.
            if (terrain.lakeSight) {material.opacityNode = lakeShown;}
            if (ground) {ground.material.colorNode = wetBed(ground.material.colorNode, waterDepth.ground, options);}
        }
        const drops = options.disturbances === "rings" || options.disturbances === "wakes";
        const disturbances = drops || (hasFish(settings) && options.disturbances !== "off") ? disturbanceSlopes() : undefined;
        // Whether the water has yet to be drawn in this light. Its shader takes up to half a second to
        // compile, so the next frame does that with nothing to draw, wherever the lake is.
        let unbuilt = true;
        const sunward = uniform(new Vector3());
        conditions.watch(({ air }) =>
        {
            unbuilt = true;
            material.colorNode = waterColour(clock, options, basin, mirror, settings.off.includes("light") ? undefined : air, sunward, reedCover, pads, disturbances?.slope, foam, transmission);
            material.needsUpdate = true;
        });
        // Other shadows come with other lights, and three.js builds every shader again for those.
        fx.watch("shadows", () => { unbuilt = mesh.visible = true; });
        conditions.follow(({ daylight }) =>
        {
            options.sky = daylight.sky;
            sunward.value.set(...daylight.sun.direction);
        });
        // Stays in the scene with nothing to draw between lakes.
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.onAfterRender = () => { unbuilt = false; };
        scene.add(mesh);
        const stone = lakeStones(terrain.seed, options, transmission && waterDepth.any, shoreSnow(snowCover, waterDepth.any));
        const marker = settings.on.includes("float") ? new Mesh(new IcosahedronGeometry(0.06, 2),
            new MeshBasicNodeMaterial({ color: 0xff7518 })) : undefined;
        if (marker) {scene.add(marker);}
        lakes.push(function* ({ lake, water, data })
        {
            for (const batch of data.rocks) {yield stone(batch);}
            const { x, z, yaw } = data.approach;
            marker?.position.set(x - 5 * Math.sin(yaw), 0, z - 5 * Math.cos(yaw));
            if (water.disturbances && drops) {prescribeDisturbances(water.disturbances, data.approach, options.disturbances === "wakes");}
            disturbances?.attach(water.disturbances);
            if (data.foam) {foam?.attach(water, data.foam);}
            const hide = data.bed && bed?.show(data.bed, lake);
            basin.show(lake);
            mesh.position.set(lake.x, lake.level, lake.z);
            // Upload the buffers in a frame of their own.
            mesh.geometry = water.drawn?.geometry ?? nothing;
            yield undefined;
            if (mirror) {mirror.regions = boxes(water.drawn?.regions ?? []);}
            return {
                release: () =>
                {
                    const { geometry } = mesh;
                    mesh.geometry = nothing;
                    mesh.count = 0;
                    mesh.visible = true;
                    geometry.dispose();
                    if (mirror) {mirror.regions = [];}
                    hide?.();
                    lakeShown.value = 0;
                },
                update: ({ time, eye: [x, , z] }) =>
                {
                    const bank = bankFrom(lake, { x, z });
                    const seen = bank < sight;
                    mesh.count = seen ? 1 : 0;
                    lakeShown.value = smoothFrom(sight, sight - 40, bank);
                    mesh.visible = seen || unbuilt;
                    // The bank may lie a little nearer than its circle. Until it leaves the haze, reflect more every frame.
                    if (mirror) {mirror.share = !seen ? 0 : bank < sight - 13 ? 1 : Math.min(1, mirror.share + 0.04);}
                    if (!seen) {return;}
                    clock.value = time;
                    if (water.drawn && water.drawn.geometry !== mesh.geometry)
                    {
                        mesh.geometry.dispose();
                        mesh.geometry = water.drawn.geometry;
                    }
                    basin.update();
                    disturbances?.update(time);
                    foam?.update(time);
                    water.drawn?.turn();
                    if (water.grid && inSight(camera, water.grid.reach)) {water.grid.update(time);}
                    if (marker) {marker.position.y = water.surface(marker.position.x, marker.position.z, time).height;}
                },
            };
        });
        return undefined;
    },
};

const frustum = new Frustum();
const view = new Matrix4();

// Whether waves of a few centimetres can be told from still water: in the picture, and near enough
// for them to cover a quarter of a pixel.
function inSight(camera: PerspectiveCamera, waves: Box3)
{
    if (waves.distanceToPoint(camera.position) > 100) {return false;}
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    return frustum.intersectsBox(waves);
}

// Has the attributes of a lake's surface, so the shaders built for it fit every lake.
function noWater(water: WaterConditions)
{
    const geometry = new BufferGeometry();
    const sizes = { position: 3, uv: 2, bankDistance: 1, ...shoreWater(water) ? { shoreField: 4 } : {} };
    for (const [name, size] of Object.entries(sizes)) {geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(3 * size), size));}
    geometry.setIndex(new Uint32BufferAttribute([0, 1, 2], 1));
    return geometry;
}

function shoreWater({ shore }: WaterConditions)
{
    return shore === "fetch" || shore === "shoal";
}

function boxes(regions: ArrayLike<number>)
{
    return Array.from({ length: regions.length / 6 }, (_, i) =>
        new Box3(new Vector3().fromArray(regions, 6 * i), new Vector3().fromArray(regions, 6 * i + 3)));
}

/** What the shader has to know of the lake it draws. */
type Basin = ReturnType<typeof createBasin>;

// The size of a lake stretches its waves. Their directions and phases follow from the world's seed alone.
function createBasin(terrain: Terrain, water: WaterConditions)
{
    const { seed, home } = terrain;
    const centre = uniform(new Vector2(home.x, home.z));
    const radius = uniform(home.radius);
    const spectra = new Map(terrain.lakes.map(lake => [lake, waveModes(seed, lake.radius)]));
    const spectrum = waveModes(seed, home.radius).map(({ angle, phase }, i) => ({
        angle, phase,
        // Height, wave number, frequency, and how far shallows bend the wave.
        terms: uniform(new Vector4()),
        bends: [...spectra.values()].some(modes => bendWeight(modes[i]?.k ?? 0) > 0),
    }));
    let near = home;
    let wind = Number.NaN;
    let bearing = Number.NaN;
    const update = () =>
    {
        if (wind === water.wind && bearing === windHeading()) {return;}
        wind = water.wind;
        bearing = windHeading();
        const modes = spectra.get(near) ?? [];
        const amplitudes = waveAmplitudes(modes, wind, near.radius, bearing);
        for (const [i, { k, omega }] of modes.entries()) {spectrum[i]?.terms.value.set(amplitudes[i] ?? 0, k, omega, bendWeight(k));}
    };
    const show = (lake: Lake) =>
    {
        near = lake;
        centre.value.set(lake.x, lake.z);
        radius.value = lake.radius;
        wind = Number.NaN;
        update();
    };
    return { seed, centre, radius, spectrum, show, update };
}

function waterColour(clock: Node<"float">, water: WaterConditions, basin: Basin, mirror: Mirror | undefined, air: Air | undefined, sunward: Node<"vec3">, reedCover: LayerContext["reedCover"], pads: LayerContext["pads"], disturbance: Node<"vec2"> | undefined, foam: ReturnType<typeof foamCover> | undefined, transmission?: { depth: Node<"float"> } | { screen: SceneCopy })
{
    const strength = uniform(water.wind).onFrameUpdate(() => water.wind);
    const sun = uniform(water.sunVisibility).onFrameUpdate(() => water.sunVisibility);
    const sky = (band: keyof WaterConditions["sky"]) =>
        uniform(new Color()).onFrameUpdate((_, node) => node.value.setRGB(...water.sky[band]));

    const p = positionWorld.xz;
    const wind = vec2(breeze.x, breeze.z);
    const drift = wind.mul(clock.mul(breeze.rate / (breeze.x ** 2 + breeze.z ** 2)));
    const moving = p.sub(drift);
    // Both even out where a pixel spans several of them, or they would sparkle across a far lake.
    const noise = (at: Node<"vec2">) => noiseWhere(at, smoothstep(0.45, 1.4, fwidth(at).length()).oneMinus());
    const patches = noise(moving.mul(0.14));
    const streaks = noise(moving.mul(vec2(0.38, 1.1)));
    const gust = smoothstep(-0.55, 0.55, patches.add(streaks.mul(0.62)));
    const bank = attribute("bankDistance", "float");
    const open = smoothstep(0, 6, bank);

    const { normal, detail, compression } = surfaceNormal(basin, water, clock, gust, strength, open, pads, disturbance);
    const incident = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(incident, normal);
    const gradient = mix(sky("horizon"), sky("zenith"), ray.y.clamp());
    const glow = dot(ray, sunward).max(0).pow(6).mul(sun.add(0.55));
    const cloud = gradient.add(sky("glow").mul(glow));

    const skyWeight = reflectedSkyWeight(ray, detail?.variance, reedCover);
    const mirrored = mirror ? reflectedScene(mirror, incident, ray, cloud, detail?.variance ?? float(0)) : undefined;
    const scene = mirrored && air?.beforeWater ? hazed(mirrored, air.beforeWater()) : mirrored;
    const cosine = dot(incident.negate(), normal).clamp();
    const reflected = scene ?? cloud.mul(skyWeight);
    const { cover, transparent } = surfaceCover(pads, reflected, cosine, foam?.coverage(compression),
        Boolean(mirror || (transmission && "screen" in transmission)), air);
    if (transmission)
    {
        const scatter = water.preset === "clear" ? color(0x102e32).rgb : color(0x201408).rgb;
        if ("depth" in transmission)
        {
            return transparent(throughWater(water, transmission.depth, cosine, reflected, hazedBody(scatter, Boolean(mirror), air)));
        }
        const haze = air?.surfaceHaze();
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
    return cover(mix(hazedBody(body, true, air), scene, fresnel.mul(contrast).mul(open)));
}

function surfaceNormal(basin: Basin, water: WaterConditions, clock: Node<"float">, gust: Node<"float">, strength: Node<"float">, open: Node<"float">, pads: LayerContext["pads"], disturbance?: Node<"vec2">)
{
    const p = positionWorld.xz;
    // Use the undisplaced coordinates for both tangents so the crests travel
    // with the mesh. The continuous normal includes the shorter shading modes.
    const rest = water.displacement === "mesh" ? attribute("uv", "vec2") : p;
    const { gain, travel } = shoreWaves(rest, basin, water, open);
    const { base, compression } = water.waves === "spectrum"
        ? spectrumNormal(rest, clock, basin, gust.mul(0.8).add(0.3).mul(gain), travel)
        : { base: originalNormal(rest, clock, gust, gain, strength, travel), compression: undefined };
    const detail = water.ripples && water.ripples !== "off"
        ? fineRipples(rest, clock, strength, pads ? gain.mul(pads.shelter.oneMinus()) : gain, water.ripples === "gusts" ? gust : undefined, basin.seed)
        : undefined;
    const slope = disturbance && detail ? disturbance.add(detail.slope) : disturbance ?? detail?.slope;
    const normal = slope ? base.add(vec3(slope.x, 0, slope.y).mul(base.y)).normalize() : base;
    return { normal, detail, compression };
}

// Floating leaves cover the froth. Blend both in premultiplied space for the transparent bed.
function surfaceCover(pads: LayerContext["pads"], reflected: Node<"vec3">, cosine: Node<"float">, bubbles: Node<"float"> | undefined, manualFog: boolean, air: Air | undefined)
{
    const white = bubbles ? hazedBody(color(0xdce6dd).rgb, manualFog, air) : undefined;
    const pad = pads && manualFog && air?.beforeWater ? hazed(pads.colour, air.beforeWater()) : pads?.colour;
    const leaf = pad ? mix(pad, reflected, cosine.oneMinus().pow(5).mul(0.48).add(0.045)) : undefined;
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

// The mirror already sees haze over the entire reflected path, unless the air says otherwise.
function hazedBody(body: Node<"vec3">, manualFog: boolean, air: Air | undefined)
{
    if (!manualFog || !air) {return body;}
    return hazed(body, air.surfaceHaze());
}

function hazed(body: Node<"vec3">, { colour, amount }: ReturnType<Air["surfaceHaze"]>)
{
    return mix(body, colour, amount);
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
    const size = uniform(new Vector2()).onFrameUpdate((_, node) => { node.value.set(mirror.texture.width, mirror.texture.height); });
    const blur = variance.sqrt().mul(size.y).mul(0.6);
    // Waves can throw neighbouring pixels far apart in the mirror. Without the texels between them, bright
    // sky and dark trees take turns in a pixel and the water flickers as one walks.
    const at = uv.mul(size);
    const spread = at.dFdx().length().max(at.dFdy().length());
    const sample = map.sample(uv.clamp()).level(blur.add(1).max(spread).log2());
    return mix(sky, sample.rgb, edge.mul(smoothstep(0, 0.1, clip.w)));
}

function shoreWaves(rest: Node<"vec2">, basin: Basin, water: WaterConditions, open: Node<"float">)
{
    const field = shoreWater(water) ? attribute("shoreField", "vec4") : undefined;
    const gain = field?.x ?? open;
    const travel = water.shore === "shoal" && field ? shelfTravel(rest, basin, field) : undefined;
    return { gain, travel };
}

// Project a radial coordinate stretch onto each fixed wave. Its gradient
// adds a component normal to the depth contours without rotating the phase origin.
function shelfTravel(p: Node<"vec2">, { centre, radius }: Basin, field: Node<"vec4">)
{
    const radial = p.sub(centre).div(radius);
    return (direction: Node<"vec2">, weight: Node<"float">) =>
    {
        const projection = dot(radial, direction).mul(weight);
        return {
            advance: projection.mul(field.y),
            gradient: direction.mul(field.y.mul(weight.div(radius)).add(1)).add(field.zw.mul(projection)),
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
        const weight = bendWeight(k);
        const bend = weight ? travel?.(direction, float(weight)) : undefined;
        const along = dot(p, direction);
        const phase = (bend ? along.add(bend.advance) : along).mul(k).sub(clock.mul(Math.sqrt(9.81 * k)));
        const resolved = smoothstep(0.7, 2.8, fwidth(phase)).oneMinus();
        return (bend?.gradient ?? direction).mul(cos(phase).mul(amplitude).mul(resolved));
    };
    const slope = originalWaves.map(wave).reduce((a, b) => a.add(b))
        .mul(gust.mul(0.8).add(0.3)).mul(open).mul(strength);
    return vec3(slope.x, 1, slope.y).normalize();
}

function spectrumNormal(p: Node<"vec2">, clock: Node<"float">, { spectrum }: Basin, envelope: Node<"float">, travel?: Travel)
{
    // Slightly bend crests in world space to break up regular interference diamonds.
    const sample = p.add(vec2(mx_noise_float(p), mx_noise_float(p.add(17.3))).mul(0.085));
    // A pixel looking along a crest may span several bent crests even if
    // the local phase derivative happens to vanish.
    const footprint = fwidth(p).length().mul(0.45);
    let slope: Node<"vec2"> = vec2(0);
    let stretch: Node<"vec4"> = vec4(0);
    for (const { angle, phase, terms, bends } of spectrum)
    {
        const { x: height, y: k, z: omega, w: weight } = terms;
        const d = vec2(Math.cos(angle), Math.sin(angle));
        const bend = bends ? travel?.(d, weight) : undefined;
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
