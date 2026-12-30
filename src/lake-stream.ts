import type { Material, Scene } from "three/webgpu";
import { Group, InstancedMesh, Mesh } from "three/webgpu";

import { discard } from "./instances.ts";
import type { LakeData, LakePlan } from "./lake-data.ts";
import { createLakeBuilder } from "./lake-data.ts";
import type { LakeAnswer, LakeRequest, LakeWorld } from "./lake-worker.ts";
import type { Lake } from "./lakes.ts";
import type { LayerFrame, LayerUpdate } from "./layer.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterSampler } from "./water-sampler.ts";
import { createWaterSampler } from "./water-sampler.ts";
import type { Point, WaterShape } from "./water-shape.ts";
import type { WorldTerrain } from "./world.ts";
import { horizon } from "./world-tile.ts";

// Draws at most one lake: the nearest, from well before its bank comes out of the haze until it is
// far behind. A worker prepares it, and the page takes it over in small steps that fit into a frame.
// The layers keep one set of materials for every lake (`keep`), so arriving compiles nothing.

/** The lake to draw. */
export interface LakeSite
{
    lake: Lake;
    water: WaterSampler;
    data: LakeData;
    /** The scene clock when it was attached, zero for a lake that was there from the start. */
    start: number;
}

/** What a layer keeps doing for a lake, and how it lets go of what it made besides the meshes. */
export interface LakePart
{
    update?: LayerUpdate;
    release?: () => void;
}

// Asked of the worker, with the answer once it is there.
interface Coming
{
    lake: Lake;
    data?: LakeData;
}

/** Yields a layer's meshes for a lake one by one, or `undefined` to wait for the next frame. */
export type LakeLayer = (site: LakeSite) => Generator<Mesh | undefined, LakePart | undefined, void>;

/** Metres from the nominal bank at which a lake is drawn, a little before it leaves the haze. */
export const sight = horizon + 28;

/** Nominal metres from the bank: where the water shows, where its stones and plants do, and where a lake is asked for and let go. Loading takes a few seconds and must be over at `sight`. */
export function lakeReach({ lakeSight }: Pick<Terrain, "lakeSight">)
{
    return lakeSight ? { sight: lakeSight, dressed: 450, ahead: lakeSight + 200, behind: lakeSight + 260 } : { sight, dressed: sight, ahead: 330, behind: 380 };
}

// Milliseconds and bytes of buffers per frame while a lake is attached.
const budget = 2;
const upload = 600_000;
// Metres in one frame that mean a jump rather than travel.
const jump = 50;

/** Metres from the nominal bank of a lake. */
export function bankFrom({ x, z, radius }: Lake, at: Point)
{
    return Math.hypot(at.x - x, at.z - z) - radius;
}

/** The lake to have ready at a place. A loaded one stays a little longer, to avoid churn on reversals. */
export function wantedLake(terrain: Pick<Terrain, "lakeAt" | "lakeSight">, at: Point, loaded?: Lake): Lake | undefined
{
    const lake = terrain.lakeAt(at.x, at.z);
    const { ahead, behind } = lakeReach(terrain);
    return bankFrom(lake, at) < (lake === loaded ? behind : ahead) ? lake : undefined;
}

/** Prepares lakes in a worker, or on the page if that fails. */
export function lakeWorkshop(terrain: WorldTerrain, plan: LakePlan)
{
    const worker = new Worker(new URL("./lake-worker.ts", import.meta.url), { type: "module" });
    const waiting: ((answer?: LakeAnswer) => void)[] = [];
    const builder = createLakeBuilder(terrain, plan);
    let failed = false;
    worker.postMessage({ world: terrain.world, plan } satisfies LakeWorld);
    worker.addEventListener("message", (event: MessageEvent<LakeAnswer>) => { waiting.shift()?.(event.data); });
    worker.addEventListener("error", () =>
    {
        worker.terminate();
        failed = true;
        for (const answer of waiting.splice(0)) {answer();}
    });
    const ask = (request: LakeRequest) => new Promise<LakeAnswer | undefined>(resolve =>
    {
        if (failed)
        {
            resolve(undefined);
            return;
        }
        waiting.push(resolve);
        worker.postMessage(request);
    });
    return {
        /** On the page, at once. */
        now: builder.build,
        build: async (lake: Lake) => await ask({ lake: lake.name }) as LakeData | undefined ?? builder.build(lake),
        shape: async (lake: Lake, focus: Point) => await ask({ lake: lake.name, focus }) as WaterShape | undefined ?? builder.shape(lake, focus),
        failed: () => failed,
    };
}

/** Swaps the lakes in and out as the eye moves. `level` takes the height of the nearest one. */
export function streamLakes(terrain: Terrain, workshop: ReturnType<typeof lakeWorkshop>, plan: LakePlan, layers: readonly LakeLayer[], scene: Scene, level: { value: number })
{
    const conditions = plan.layers.includes("lake") ? plan.water : undefined;
    const reach = lakeReach(terrain);
    const kept = new Set<Material | Material[]>();
    // Draws nothing for one frame while the buffers go to the GPU.
    const uploading = new Map<Mesh, () => void>();
    const retired: Mesh[] = [];
    let live: ReturnType<typeof attach> | undefined;
    let coming: Coming | undefined;
    // The race can start with the first lake already attached, beyond the
    // normal streaming window. Keep it until the eye reaches that window.
    let approaching: Lake | undefined;
    function wanted(at: Point, loaded?: Lake)
    {
        const lake = wantedLake(terrain, at, loaded);
        if (lake) {approaching = undefined;}
        return lake ?? approaching;
    }
    let last: Point | undefined;
    const stats = { visits: 0, buildMs: 0, attachMs: 0, attachFrames: 0, worstStepMs: 0, reshapes: 0 };

    function attach(lake: Lake, data: LakeData, start: number)
    {
        const water = createWaterSampler(terrain, conditions, lake, { shape: data.shape, fetch: data.foam?.fetch });
        const group = new Group();
        group.visible = false;
        scene.add(group);
        const parts: LakePart[] = [];
        function* steps(): Generator<Mesh | undefined, void, void>
        {
            for (const layer of layers)
            {
                const part = yield* layer({ lake, water, data, start });
                if (part) {parts.push(part);}
            }
        }
        const { x, z, yaw } = data.approach;
        const focus = { x: x - 5 * Math.sin(yaw), z: z - 5 * Math.cos(yaw) };
        stats.visits++;
        stats.buildMs = data.buildMs;
        stats.attachMs = stats.attachFrames = stats.worstStepMs = 0;
        return { lake, water, group, parts, steps: steps(), done: false, focus, reshaping: false };
    }

    // An empty copy of the first mesh of a material holds on to its shaders after the lake has gone.
    function keep(mesh: Mesh)
    {
        if (kept.has(mesh.material)) {return;}
        kept.add(mesh.material);
        const copy = mesh.clone();
        copy.geometry = mesh.geometry.clone();
        copy.count = 0;
        copy.frustumCulled = false;
        scene.add(copy);
    }

    function finish(site: NonNullable<typeof live>)
    {
        settle();
        for (const mesh of site.steps)
        {
            if (!mesh) {continue;}
            keep(mesh);
            site.group.add(mesh);
        }
        site.done = true;
    }

    function settle()
    {
        for (const show of uploading.values()) {show();}
        uploading.clear();
    }

    function hold(site: NonNullable<typeof live>, mesh: Mesh)
    {
        keep(mesh);
        const { geometry, count } = mesh;
        mesh.count = 0;
        mesh.frustumCulled = false;
        scene.add(mesh);
        uploading.set(mesh, () =>
        {
            mesh.count = count;
            mesh.frustumCulled = true;
            site.group.add(mesh);
        });
        return [...Object.values(geometry.attributes), geometry.index, ...mesh instanceof InstancedMesh ? [mesh.instanceMatrix] : []]
            .reduce((sum, buffer) => sum + (buffer?.array.byteLength ?? 0), 0);
    }

    // A few milliseconds of whatever is left to do.
    function advance(now: number)
    {
        const start = performance.now();
        const spent = () => performance.now() - start;
        settle();
        while (retired[0] && spent() < budget)
        {
            discard(retired[0]);
            retired.shift();
        }
        if (retired.length) {return;}
        if (!live && coming?.data)
        {
            live = attach(coming.lake, coming.data, now);
            coming = undefined;
        }
        if (!live || live.done) {return;}
        let bytes = 0;
        while (bytes < upload && spent() < budget)
        {
            const step = live.steps.next();
            if (step.done)
            {
                live.done = true;
                break;
            }
            if (!step.value) {break;}
            bytes += hold(live, step.value);
        }
        stats.attachFrames++;
        stats.attachMs += spent();
        stats.worstStepMs = Math.max(stats.worstStepMs, spent());
    }

    function release()
    {
        if (!live) {return;}
        settle();
        // A layer that hasn't finished has nothing to release yet, so let it.
        if (!live.done) {finish(live);}
        for (const part of live.parts) {part.release?.();}
        scene.remove(live.group);
        retired.push(...live.group.children.filter(child => child instanceof Mesh));
        live = undefined;
    }

    /** Leaves nothing to come into sight at a place, however long that takes. */
    function ensure(at: Point, now: number)
    {
        const lake = wanted(at, live?.lake);
        if (live && live.lake !== lake) {release();}
        if (!lake || live?.done || bankFrom(lake, at) > reach.sight) {return;}
        for (const mesh of retired.splice(0)) {discard(mesh);}
        const data = coming?.lake === lake ? coming.data : undefined;
        live ??= attach(lake, data ?? workshop.now(lake), now);
        coming = undefined;
        finish(live);
    }

    // Lays the water out again, finest where the walker stands. Driving past is too quick for it, and
    // the surface at the end of the walk stays as the `shore` view has it.
    function follow(at: Point, speed: number)
    {
        const site = live;
        if (!site?.done || site.reshaping || !site.water.grid || site.lake === terrain.home || speed > 3) {return;}
        const bank = site.lake.shore(at.x, at.z);
        if (bank > 12) {return;}
        const [dx, dz] = site.lake.offshore(at.x, at.z);
        const inward = (Math.max(0, bank) + 3) / Math.max(1e-6, Math.hypot(dx, dz));
        const focus = { x: at.x + dx * inward, z: at.z + dz * inward };
        if (Math.hypot(focus.x - site.focus.x, focus.z - site.focus.z) < 3) {return;}
        site.focus = focus;
        site.reshaping = true;
        void workshop.shape(site.lake, focus).then(shape =>
        {
            site.reshaping = false;
            if (site !== live) {return;}
            site.water.reshape(shape);
            stats.reshapes++;
        });
    }

    function update(frame: LayerFrame, step: number)
    {
        const at = { x: frame.eye[0], z: frame.eye[2] };
        const moved = last ? Math.hypot(at.x - last.x, at.z - last.z) : 0;
        last = at;
        if (moved > jump) {ensure(at, frame.time);}
        const lake = wanted(at, live?.lake ?? coming?.lake);
        if (live && live.lake !== lake) {release();}
        if (coming && coming.lake !== lake) {coming = undefined;}
        if (lake && !live && !coming)
        {
            const next: Coming = { lake };
            coming = next;
            void workshop.build(lake).then(data => { next.data = data; });
        }
        advance(frame.time);
        level.value = terrain.lakeAt(at.x, at.z).level;
        if (!live?.done) {return;}
        follow(at, step > 0 ? moved / step : 0);
        live.group.visible = bankFrom(live.lake, at) < reach.dressed;
        for (const part of live.parts) {part.update?.(frame);}
    }

    return {
        ensure, update,
        /** Attaches the lake for the first frame. */
        start: async (at: Point, lake: Lake, data: Promise<LakeData>) =>
        {
            if (!layers.length) {return;}
            if (!wantedLake(terrain, at)) {approaching = lake;}
            live = attach(lake, await data, 0);
            finish(live);
        },
        /** What is loaded, how far off its bank is and what the last visit cost. */
        state: () => ({
            ...stats, name: live?.lake.name, ready: !!live?.done, visible: !!live?.group.visible, coming: coming?.lake.name,
            bank: live && last && bankFrom(live.lake, last), failed: workshop.failed(),
        }),
    };
}
