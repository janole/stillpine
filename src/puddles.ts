import { attribute, cameraPosition, float, Fn, fwidth, If, mix, mx_noise_float, positionLocal, positionWorld, reflect, sin, smoothstep, transformNormalToView, uniform, vec2, vec3 } from "three/tsl";
import type { Material, Node } from "three/webgpu";
import { Box3, BufferGeometry, Float32BufferAttribute, Frustum, Group, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { fillHollows } from "./hollows.ts";
import type { GroundFinish, Layer, LayerContext } from "./layer.ts";
import { modeMaterials } from "./mode-materials.ts";
import { reflected, trace } from "./road-reflections.ts";
import type { Air } from "./sky.ts";
import { standingWater } from "./standing-water.ts";
import { groundPieces, wetRoad } from "./wet-road.ts";

// One transparent batch for the walk. The bed stays visible through the film. Only the nearest
// visible pool gets a second camera, and every missing reflection falls back to the same sky.
// Once the ground is wet, wet-road.ts takes over from this batch: its water covers the hollows too.

/** Seeded pools in the wheel tracks, built on first use and switched live. */
export const puddlesLayer: Layer = {
    name: "puddles",
    add: context =>
    {
        const { ground, fx, wetness } = context;
        if (!ground?.roadCover || !ground.geometry.index) {return undefined;}
        const { geometry } = ground;
        let batch: ReturnType<typeof puddles> | undefined;
        const pieces = groundPieces(context);
        let wet = false;
        let seen: number | undefined;
        const apply = () =>
        {
            const option = fx.option("puddles");
            const addedField = !batch && option !== "off";
            if (addedField && geometry.index)
            {
                const filled = fillHollows(geometry.getAttribute("position").array, geometry.getAttribute("surface").array, geometry.index.array);
                ground.addField("poolBed", filled.bed, 2);
                batch = puddles(context, pieces, filled);
            }
            batch?.choose(option);
            // A rehearsal (quality-change.ts) compiles what is in place now, without a frame of its own.
            // The first update cuts the road into pieces, too much on top of filling the hollows.
            if (seen !== undefined && !addedField) {batch?.update(seen);}
            // The wet ground brings the lanes, unless `?off=wetness` left it out.
            const addedLanes = wet && option !== "off" && ground.addLanes();
            ground.treat("puddles", option === "off" ? undefined : wet ? flooded : muddy, addedField || addedLanes);
        };
        const flooded: GroundFinish = (channels, position) =>
        {
            const base = muddy(channels, position);
            const water = standingWater(context);
            return {
                ...base,
                colorNode: base.colorNode.mul(mix(vec3(1), vec3(0.42, 0.4, 0.4), water)),
                roughnessNode: mix(base.roughnessNode ?? float(0.9), 0.1, water),
                normalNode: base.normalNode && mix(base.normalNode, transformNormalToView(vec3(0, 1, 0)), water.mul(0.97)).normalize(),
            };
        };
        fx.watch("puddles", apply);
        // After the wet ground has added what the water reads.
        wetness.watch(on =>
        {
            wet = on;
            apply();
        });
        return ({ time }) =>
        {
            seen = time;
            batch?.update(time);
        };
    },
};

const muddy: GroundFinish = (base, position = positionLocal) =>
{
    const bed = attribute("poolBed", "vec2");
    const mud = mx_noise_float(positionWorld.xz.mul(24));
    const wet = smoothstep(0, 0.85, bed.y.mul(mud.mul(0.35).add(1)));
    return {
        ...base,
        positionNode: position.add(vec3(0, bed.x, 0)),
        colorNode: base.colorNode.mul(mix(vec3(1), vec3(0.52, 0.4, 0.32), wet)),
        roughnessNode: mix(base.roughnessNode ?? float(0.9), 0.14, wet),
    };
};

function puddles(context: LayerContext, pieces: ReturnType<typeof groundPieces>, { water, depths, pools }: ReturnType<typeof fillHollows>)
{
    const { scene, camera, conditions, fx, wetness, addMirror, sceneCopy } = context;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(water, 3));
    geometry.setAttribute("poolDepth", new Float32BufferAttribute(depths, 1));
    const point = new Vector3();
    const regions = pools.map(({ start, end }) =>
    {
        const box = new Box3();
        for (let i = start; i < end; i++)
        {
            if ((depths[i] ?? 0) > 0) {box.expandByPoint(point.fromArray(water, i * 3));}
        }
        return box.expandByVector(new Vector3(0.05, 0, 0.05));
    });
    const mesh = new Mesh<BufferGeometry, Material>(geometry);
    // One mirror serves the pools and the wet road, and must see neither.
    const surfaces = new Group();
    surfaces.add(mesh);
    scene.add(surfaces);
    const mirror = addMirror(surfaces);
    const screen = sceneCopy();
    const road = wetRoad(context, pieces, { surfaces, mirror, screen });
    const clock = uniform(0);
    const near = uniform(0);
    const far = uniform(0);
    const chosen = uniform(-1);
    const drowned = uniform(0);
    const pool = attribute("poolIndex", "float");
    const ids = new Float32Array(depths.length);
    pools.forEach(({ start, end }, i) => ids.fill(i, start, end));
    geometry.setAttribute("poolIndex", new Float32BufferAttribute(ids, 1));
    const incident = positionWorld.sub(cameraPosition);
    const distance = incident.length();
    const at = positionWorld.xz;
    const wind = at.dot(vec2(breeze.x, breeze.z));
    const phase = clock.mul(breeze.rate);
    const gust = sin(wind.sub(phase)).mul(0.4).add(0.6);
    const slope = vec2(sin(wind.mul(19).sub(phase.mul(4))), sin(at.dot(vec2(21, -32)).sub(phase.mul(3))));
    const tilt = slope.mul(gust).mul(0.004).mul(smoothstep(4, 12, distance).oneMinus());
    const normal = vec3(tilt.x, 1, tilt.y).normalize();
    const ray = reflect(incident.normalize(), normal);
    const depth = attribute("poolDepth", "float");
    // Break up the waterline in world space, then filter the last pixel of coverage.
    const grit = mx_noise_float(at.mul(52)).mul(0.003).add(mx_noise_float(at.mul(16)).mul(0.003));
    const rim = smoothstep(0, fwidth(depth).max(0.003), depth.sub(grit.abs()));
    const grazing = ray.y.clamp().oneMinus().pow(5);
    const fade = (edge: Node<"float">) => smoothstep(edge.mul(0.75), edge.max(0.001), distance).oneMinus();
    const opacityNode = rim.mul(fade(far)).mul(drowned.oneMinus()).mul(grazing.mul(0.89).add(0.11));
    let mode = "off";
    const shade = (air: Air, option: string) =>
    {
        const sky = air.skyColour(ray);
        if (option === "ssr" && screen)
        {
            const hit = Fn(() =>
            {
                const result = vec3(0).toVar();
                If(distance.lessThan(near), () => {result.assign(trace(screen, ray));});
                return result;
            })();
            const sample = screen.colour(hit.xy);
            return mix(sky, sample.bent, hit.z.mul(fade(near)));
        }
        if (option === "planar" && mirror)
        {
            // The wet road's mirror is near enough for every pool.
            const match = pool.sub(chosen).abs().lessThan(0.5).or(chosen.lessThan(-1.5));
            return mix(sky, reflected(mirror, ray), match.select(fade(near), 0));
        }
        return sky;
    };
    const materialFor = modeMaterials(conditions, (option, { air }) =>
        Object.assign(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), { colorNode: shade(air, option), opacityNode }));
    const refresh = () =>
    {
        if (mode !== "off") {mesh.material = materialFor(mode);}
    };
    conditions.watch(refresh);
    const frustum = new Frustum();
    const view = new Matrix4();
    return {
        choose: (option: string) =>
        {
            if (option === mode) {return;}
            mode = option;
            surfaces.visible = option !== "off";
            mesh.visible = false;
            if (mirror) {mirror.regions = [];}
            road.choose(option);
            refresh();
        },
        update: (time: number) =>
        {
            if (mode === "off") {return;}
            clock.value = time;
            const band = fx.band("puddles");
            far.value = band.far ?? 0;
            near.value = Math.min(far.value, band.near ?? 0);
            camera.updateMatrixWorld();
            frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
            mesh.visible = false;
            let closest = near.value;
            chosen.value = -1;
            if (mirror) {mirror.regions = [];}
            const level = wetness.level();
            drowned.value = Math.min(1, Math.max(0, (level - 0.08) / 0.3));
            const mirrored = road.update(time, far.value, frustum);
            if (mirrored) {chosen.value = -2;}
            if (drowned.value === 1) {return;}
            regions.forEach((box, i) =>
            {
                const metres = box.distanceToPoint(camera.position);
                if (metres >= far.value || box.min.y >= camera.position.y || !frustum.intersectsBox(box)) {return;}
                mesh.visible = true;
                if (mode !== "planar" || !mirror || mirrored || metres >= closest) {return;}
                closest = metres;
                chosen.value = i;
                mirror.level = box.min.y;
                mirror.regions = [box];
            });
        },
    };
}
