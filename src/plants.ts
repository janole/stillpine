import { attribute, mix, normalWorld, normalWorldGeometry, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uniform, uv, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, DoubleSide, MeshStandardNodeMaterial, Vector2 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import type { Deadwood } from "./deadwood.ts";
import { deadwoodSolids, deadwoodVariants } from "./deadwood.ts";
import { createFlattening } from "./flattening.ts";
import { pack } from "./instances.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { bumps, noiseMap } from "./noise-map.ts";
import { clumpId, plantBeds } from "./plant-beds.ts";
import type { PlantKind } from "./plant-placement.ts";
import { farReach, packPlants, placePlants, plantKinds, plantReach, plantVariants } from "./plant-placement.ts";
import { plantPool } from "./plant-pool.ts";
import { deadwoodShape, plantShape } from "./plant-shape.ts";
import { plantSheet } from "./plant-textures.ts";
import { plantingOf } from "./roadside-planting.ts";
import { snowHold, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { barkTexture } from "./tree-textures.ts";
import { soakedTints, wetMaterial } from "./wet-surfaces.ts";
import { walkDeadwood } from "./world-tile.ts";

// Ferns, bracken, heather, lingonberry, moss cushions, stumps and logs over today's floor, with
// `?fx=plants:mixed`. plant-placement.ts decides where the plants grow. Until the option is first
// chosen nothing is drawn, textured or asked for.
//
// Each shape is one draw near the eye and a simpler one farther off, refilled whenever the eye has
// crossed a metre. The shader shrinks a plant into its root towards its limit in between.

/** Metres from the eye at which plants change to their simpler shapes, staggered by up to `stagger`. */
const detailed = 10;
const stagger = 4;
/** Stumps and logs are gone between these distances, deep in the haze under the trees. */
const deadwoodReach = [60, 85] as const;
/** How far the eye moves between two refills, and what a refill adds beyond the limits for it. */
const stride = 1;
const margin = 1;

/** Mixed undergrowth and deadwood on the walk and the streamed tiles. */
export const plantsLayer: Layer = {
    name: "plants",
    add: context =>
    {
        const { terrain, trees, ground, solids, fx, edits, tiles, views } = context;
        if (!ground) {return undefined;}
        const walked = walkDeadwood(terrain, trees, ground.meshHeight, [...Object.values(views), ...parking(terrain)]);
        solids.push(...deadwoodSolids(walked));
        const wood = new Map<unknown, readonly Deadwood[]>([["walk", walked]]);
        let garden: ReturnType<typeof plant> | undefined;
        tiles.push(({ tile, deadwood }) =>
        {
            if (!deadwood.length) {return undefined;}
            wood.set(tile, deadwood);
            garden?.rewood();
            return () =>
            {
                wood.delete(tile);
                garden?.rewood();
            };
        });
        const beds = plantBeds(terrain, (tile, verge) => packPlants(placePlants(terrain, tile, plantingOf(terrain, verge), ground.meshHeight)));
        const flattening = createFlattening();
        edits.watch(() => { if (!edits.list().length) {flattening.clear();} });
        const mixed = (): boolean => fx.option("plants") === "mixed";
        fx.watch("plants", () => { if (!mixed()) {garden?.hide();} });
        // The plants themselves come with the next frame. Whoever compiles the scene before that sees a sample.
        fx.watch("undergrowth", () => { if (mixed()) {garden?.sample(fx.option("undergrowth") !== "off");} });
        context.plants = () => ({ ...garden?.counts() ?? { near: 0, far: 0, deadwood: 0 }, ...beds.stats() });
        return ({ time, eye: [x, , z], vehicle, impacts }) =>
        {
            if (!mixed()) {return;}
            garden ??= plant(context, wood, beds);
            const far = fx.option("undergrowth") === "off" ? 0 : fx.band("plants").far ?? plantReach;
            const bands = fx.option("verge") === "bands";
            if (far) {beds.update(x, z, far * (bands || !terrain.wooded ? farReach : 1), bands ? "bands" : "001");}
            if (vehicle && impacts?.on && flattening.drive(vehicle, clumps(beds))) {garden.press();}
            garden.update({ x, z, time, share: far / plantReach, pressed: impacts?.on ? flattening.pressed : undefined });
        };
    },
};

// Where `roadsidePose` may leave the 4×4, with room at its doors.
function* parking(terrain: LayerContext["terrain"])
{
    for (const side of [-2.75, 2.75])
    {
        for (let along = 6; along <= 14; along += 1.5)
        {
            const { x, z, yaw } = terrain.roadPoint(terrain.walk.start + along);
            yield { x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side };
        }
    }
}

function* clumps({ live }: Pick<ReturnType<typeof plantBeds>, "live">)
{
    for (const { spots } of live.values()) {yield { mesh: { boundingSphere: null }, spots };}
}

interface Moment
{
    x: number;
    z: number;
    time: number;
    /** Scales every plant's limit; zero hides them all but leaves the deadwood. */
    share: number;
    pressed: ReadonlyMap<string, number> | undefined;
}

// The textures, shapes and draws, made the first time they are wanted.
function plant(context: LayerContext, wood: ReadonlyMap<unknown, readonly Deadwood[]>, beds: ReturnType<typeof plantBeds>)
{
    const { scene, terrain } = context;
    const clock = uniform(0);
    const eye = uniform(new Vector2());
    const share = uniform(1);
    const { kinds, dead } = materials(context, { clock, eye, share });
    const poolOf = (kind: PlantKind, variant: number, near: boolean) => plantPool(scene, plantShape(kind, variant, terrain.seed, near), kinds[kind], kind !== "moss" && kind !== "lingonberry");
    const samples = plantKinds.map(kind => poolOf(kind, 0, false));
    const pools = Object.fromEntries(plantKinds.map(kind => [kind, Array.from({ length: plantVariants }, (_, variant) => ({ near: poolOf(kind, variant, true), far: poolOf(kind, variant, false) }))])) as Record<PlantKind, { near: ReturnType<typeof plantPool>; far: ReturnType<typeof plantPool> }[]>;
    const details = Object.values(pools).flat();
    const woods = { stump: deadPools("stump"), log: deadPools("log") };
    function deadPools(kind: Deadwood["kind"])
    {
        return Array.from({ length: deadwoodVariants[kind] }, (_, variant) => plantPool(scene, deadwoodShape(kind, variant, terrain.seed), dead, true));
    }

    const drawn = { near: 0, far: 0, deadwood: 0 };
    let filled = "";
    let version = 0;
    let flat: Moment["pressed"];
    const fill = (x: number, z: number, limits: number, pressed: Moment["pressed"]): void =>
    {
        for (const { near, far } of details)
        {
            near.clear();
            far.clear();
        }
        for (const { key, batches } of limits > 0 ? beds.live.values() : [])
        {
            for (const [b, batch] of batches.entries())
            {
                const pool = pools[batch.kind][batch.variant];
                const { roots } = batch;
                for (let i = 0; pool && i < roots.length / 4; i++)
                {
                    const limit = roots[4 * i + 3] ?? 0;
                    const d2 = ((roots[4 * i] ?? 0) - x) ** 2 + ((roots[4 * i + 2] ?? 0) - z) ** 2;
                    if (d2 > (limit * limits + margin) ** 2) {continue;}
                    // The limit is random already.
                    const near = d2 < (detailed + stagger * (limit * 7.3 % 1)) ** 2;
                    pool[near ? "near" : "far"].push(batch, i, pressed?.size ? pressed.get(clumpId(key, b, i)) : 0);
                }
            }
        }
        drawn.near = drawn.far = 0;
        for (const { near, far } of details)
        {
            drawn.near += near.commit();
            drawn.far += far.commit();
        }
        const all = [...wood.values()].flat().filter(piece => Math.hypot(piece.x - x, piece.z - z) < deadwoodReach[1] + margin);
        drawn.deadwood = 0;
        for (const kind of ["stump", "log"] as const)
        {
            for (const [variant, pool] of woods[kind].entries())
            {
                const group = all.filter(piece => piece.kind === kind && piece.variant === variant);
                const batch = laid(group);
                pool.clear();
                for (const i of group.keys()) {pool.push(batch, i);}
                drawn.deadwood += pool.commit();
            }
        }
    };
    const sample = (on: boolean): void => { for (const pool of samples) {pool[on ? "sample" : "hide"]();} };
    return {
        sample,
        rewood: () => { version++; },
        press: () => { version++; },
        counts: () => ({ ...drawn }),
        hide: () =>
        {
            for (const pool of [...details.flatMap(({ near, far }) => [near, far]), ...woods.stump, ...woods.log]) {pool.hide();}
            filled = "";
            drawn.near = drawn.far = drawn.deadwood = 0;
        },
        update: ({ x, z, time, share: limits, pressed }: Moment) =>
        {
            sample(false);
            clock.value = time;
            eye.value.set(x, z);
            share.value = Math.max(limits, 0.001);
            // Measured from the middle of the eye's cell, so a pose looks the same however it was reached.
            const [i, j] = [Math.round(x / stride), Math.round(z / stride)];
            const state = [i, j, limits, version, beds.version()].join();
            if (state === filled && pressed === flat) {return;}
            filled = state;
            flat = pressed;
            fill(i * stride, j * stride, limits, pressed);
        },
    };
}

function laid(group: readonly Deadwood[])
{
    const [first, last] = deadwoodReach;
    return {
        ...pack(group, ({ x, y, z, turn, pitch, scale, tone }, transform, tint) =>
        {
            transform.position.set(x, y, z);
            transform.rotation.set(0, turn, pitch, "YXZ");
            transform.scale.setScalar(scale);
            tint.setScalar(0.8 + 0.4 * tone);
        }),
        roots: Float32Array.from(group.flatMap(({ x, y, z, tone }) => [x, y, z, first + (last - first) * tone])),
    };
}

function materials({ palette, wetness, snowCover, terrain }: LayerContext, { clock, eye, share }: { clock: Node<"float">; eye: Node<"vec2">; share: Node<"float"> })
{
    const root = attribute("root", "vec4");
    const shrunk = (limit: Node<"float">) => mix(root.xyz, positionLocal, smoothstep(limit.mul(0.68), limit, root.xz.sub(eye).length()).oneMinus());
    // The grass's own wave. Tall stalks would lean too far with the square of their height.
    const phase = positionLocal.x.mul(breeze.x).add(positionLocal.z.mul(breeze.z));
    const wave = sin(phase.sub(clock.mul(breeze.rate))).add(sin(phase.mul(4.6).sub(clock.mul(4.3))).mul(0.27));
    const sway = (strength: number) => vec3(0.18, 0, 0.07).mul(positionGeometry.y.clamp(0, 0.7).pow(2).mul(wave).mul(strength));
    const upward = (lean: number) => transformNormalToView(normalWorld.add(vec3(0, lean, 0)).normalize());

    // Level leaves and cushions are covered, upright stalks only at their foot.
    const settle = (material: MeshStandardNodeMaterial, carried: number) =>
    {
        const level = normalWorldGeometry.y.abs().mul(0.7).add(0.3).mul(carried);
        const buried = smoothstep(0.12, 0.02, positionWorld.y.sub(root.y));
        snowMaterial(snowCover, material, snowLies(snowCover.node, mix(level, 1, buried), snowPatches(0.12)));
    };

    const leafy = (kind: "fern" | "bracken" | "heather", stiffness: number) =>
    {
        const material = new MeshStandardNodeMaterial({ map: plantSheet(kind), vertexColors: true, side: DoubleSide, alphaTest: 0.36, roughness: 0.92 });
        palette.tint(material.color, kind, white, browned[kind]);
        material.positionNode = shrunk(root.w.mul(share)).add(sway(stiffness));
        material.normalNode = upward(0.8);
        // Heather's scales are too fine to shine as one.
        wetMaterial(wetness, material, soakedTints.undergrowth, kind === "heather" ? 0.72 : 0.5);
        settle(material, 0.75);
        return material;
    };
    const lingonberry = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.55 });
    palette.tint(lingonberry.color, "lingonberry", white, browned.lingonberry);
    lingonberry.positionNode = shrunk(root.w.mul(share));
    lingonberry.normalNode = upward(0.4);
    wetMaterial(wetness, lingonberry, soakedTints.undergrowth, 0.3);
    settle(lingonberry, 0.9);

    const shrub = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 });
    palette.tint(shrub.color, "bilberry", terrain.wooded ? white : tundra.shrub, terrain.wooded ? browned.shrub : tundra.shrub);
    shrub.positionNode = shrunk(root.w.mul(share)).add(sway(0.5));
    shrub.normalNode = upward(0.6);
    wetMaterial(wetness, shrub, soakedTints.undergrowth, 0.4);
    settle(shrub, 0.7);
    const sedge = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.94 });
    palette.tint(sedge.color, "grass", terrain.wooded ? white : tundra.sedge, terrain.wooded ? browned.sedge : tundra.sedge);
    sedge.positionNode = shrunk(root.w.mul(share)).add(sway(1));
    sedge.normalNode = upward(0.8);
    wetMaterial(wetness, sedge, soakedTints.undergrowth, 0.5);
    settle(sedge, 0.5);

    const grain = noiseMap(terrain.seed + 611);
    // Open country has pale lichen for cushions.
    const [deep, tip] = terrain.wooded ? [palette.swatch("moss", 0x2c3a1a, 0x292f1c), palette.swatch("moss", 0x66742f, 0x575c36)] : [palette.swatch("moss", 0x57553f), palette.swatch("moss", 0x9a957c)];
    const green = (tone: Node<"float">) => mix(deep, tip, tone);
    const fuzz = (at: Node<"vec2">) => texture(grain, at.mul(13)).r.mul(0.55).add(texture(grain, at.yx.mul(1.7)).r.mul(0.45));
    const moss = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 });
    // Seen from above, but unrolled down the sides, where that alone would smear.
    const wrapped = positionWorld.xz.add(normalWorld.xz.mul(positionWorld.y.sub(root.y)).mul(1.4));
    const pile = fuzz(wrapped);
    moss.colorNode = green(smoothstep(0.25, 0.8, pile)).mul(pile.add(0.45));
    moss.positionNode = shrunk(root.w.mul(share));
    moss.normalNode = transformNormalToView(normalWorld.add(bumps(grain, wrapped.mul(9)).mul(1.1)).normalize());
    wetMaterial(wetness, moss, soakedTints.ground, 0.6);
    settle(moss, 1);

    const dead = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const bare = attribute("bare", "float");
    const speck = fuzz(wrapped);
    const patches = texture(grain, positionWorld.xz.mul(0.37)).r;
    const bark = mix(texture(barkTexture("pine"), uv()).rgb, vec3(speck.mul(0.8).add(0.4)), bare).mul(attribute("color", "vec3"));
    // Moss settles where the rain does, and takes the cut wood last.
    const settled = smoothstep(0.35, 0.75, normalWorld.y.mul(0.7).add(speck.sub(0.5).mul(1.6)).add(patches.sub(0.5).mul(1.4)).sub(bare.mul(0.25)).add(0.05));
    dead.colorNode = mix(bark, green(speck).mul(speck.add(0.5)), settled);
    dead.positionNode = shrunk(root.w);
    dead.normalNode = transformNormalToView(normalWorld.add(bumps(grain, wrapped.mul(5)).mul(0.8)).normalize());
    wetMaterial(wetness, dead, soakedTints.pine, 0.45);
    snowMaterial(snowCover, dead, snowLies(snowCover.node, snowHold(), snowPatches(0.2)));

    const kinds: Record<PlantKind, MeshStandardNodeMaterial> = { fern: leafy("fern", 0.75), bracken: leafy("bracken", 0.6), heather: leafy("heather", 0.6), lingonberry, moss, shrub, sedge };
    return { kinds, dead };
}

const white = new Color(1, 1, 1);
// Linear multipliers under the browner palette, as for the grass in floor.ts.
const browned = {
    fern: new Color(0.62, 0.5, 0.78),
    bracken: new Color(0.66, 0.5, 0.72),
    heather: new Color(0.72, 0.62, 0.62),
    lingonberry: new Color(0.95, 0.84, 0.9),
    shrub: new Color(0.8, 0.62, 0.8),
    sedge: new Color(0.6, 0.46, 0.62),
};

// The amber grass and russet dwarf birch of open country, under either palette.
const tundra = {
    shrub: new Color(2.3, 0.62, 0.5),
    sedge: new Color(1.08, 0.6, 0.85),
};
