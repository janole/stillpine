import { attribute, Break, cameraPosition, float, Fn, fwidth, If, Loop, mix, mx_noise_float, positionLocal, positionWorld, reflect, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Box3, BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { fillHollows } from "./hollows.ts";
import type { GroundChannels, Layer, LayerContext } from "./layer.ts";
import type { Mirror, SceneCopy } from "./renderer.ts";
import type { Air } from "./sky.ts";

// One transparent batch for the walk. The bed stays visible through the film. Only the nearest
// visible pool gets a second camera, and every missing reflection falls back to the same sky.

/** Seeded pools in the wheel tracks, built on first use and switched live. */
export const puddlesLayer: Layer = {
    name: "puddles",
    add: context =>
    {
        const { ground, fx } = context;
        if (!ground?.roadCover || !ground.geometry.index) {return undefined;}
        const { geometry, material } = ground;
        const { colorNode, roughnessNode, normalNode } = material;
        const base = { colorNode, roughnessNode, normalNode };
        let batch: ReturnType<typeof puddles> | undefined;
        const apply = () =>
        {
            const option = fx.option("puddles");
            const addedField = !batch && option !== "off";
            if (addedField && geometry.index)
            {
                const filled = fillHollows(geometry.getAttribute("position").array, geometry.getAttribute("surface").array, geometry.index.array);
                ground.addField("poolBed", filled.bed, 2);
                batch = puddles(context, filled);
            }
            batch?.choose(option);
            const finish = option === "off" ? undefined : wetGravel;
            if (ground.finish === finish) {return;}
            ground.finish = finish;
            if (ground.refresh) {ground.refresh(addedField);}
            else
            {
                Object.assign(material, { positionNode: null }, finish?.(base) ?? base);
                material.needsUpdate = true;
            }
        };
        fx.watch("puddles", apply);
        apply();
        return ({ time }) => batch?.update(time);
    },
};

function wetGravel(base: GroundChannels, position: Node<"vec3"> = positionLocal)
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
}

function puddles({ scene, camera, conditions, fx, addMirror, sceneCopy }: LayerContext, { water, depths, pools }: ReturnType<typeof fillHollows>)
{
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
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const mesh = new Mesh(geometry, material);
    scene.add(mesh);
    const mirror = addMirror(mesh);
    const screen = sceneCopy();
    const clock = uniform(0);
    const near = uniform(0);
    const far = uniform(0);
    const chosen = uniform(-1);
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
    material.opacityNode = rim.mul(fade(far)).mul(grazing.mul(0.89).add(0.11));
    let mode = "off";
    const shade = (air: Air) =>
    {
        const sky = air.skyColour(ray);
        if (mode === "ssr" && screen)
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
        if (mode === "planar" && mirror)
        {
            const match = pool.sub(chosen).abs().lessThan(0.5);
            return mix(sky, reflected(mirror, ray), match.select(fade(near), 0));
        }
        return sky;
    };
    const refresh = () =>
    {
        material.colorNode = shade(conditions.current().air);
        material.needsUpdate = true;
    };
    conditions.watch(refresh);
    const frustum = new Frustum();
    const view = new Matrix4();
    return {
        choose: (option: string) =>
        {
            if (option === mode) {return;}
            mode = option;
            mesh.visible = false;
            if (mirror) {mirror.regions = [];}
            if (option !== "off") {refresh();}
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
            regions.forEach((box, i) =>
            {
                const metres = box.distanceToPoint(camera.position);
                if (metres >= far.value || box.min.y >= camera.position.y || !frustum.intersectsBox(box)) {return;}
                mesh.visible = true;
                if (mode !== "planar" || !mirror || metres >= closest) {return;}
                closest = metres;
                chosen.value = i;
                mirror.level = box.min.y;
                mirror.regions = [box];
            });
        },
    };
}

function reflected(mirror: Mirror, ray: Node<"vec3">)
{
    const clip = uniform(mirror.projection).mul(vec4(ray, 0));
    const uv = clip.xy.div(clip.w.max(0.001)).mul(vec2(0.5, -0.5)).add(0.5);
    return texture(mirror.texture, uv.clamp()).level(float(0.65)).rgb;
}

// Step out from the gravel in clip space. Refine the first crossing and reject silhouettes,
// the bed itself and rays leaving the screen before they reach a visible surface.
function trace(scene: SceneCopy, direction: Node<"vec3">)
{
    const ray = direction.toVar();
    const from = scene.toClip(vec4(positionWorld, 1)).toVar();
    const along = scene.toClip(vec4(ray, 0)).toVar();
    const clip = (t: Node<"float">) => from.add(along.mul(t));
    const low = float(0).toVar();
    const high = float(0).toVar();
    Loop(20, ({ i }) =>
    {
        high.assign(float(i).add(1).pow(2).mul(0.1));
        const point = clip(high).toVar();
        If(point.x.abs().max(point.y.abs()).greaterThanEqual(point.w), () => {high.assign(low); Break();});
        If(scene.hidden(point), () => {Break();});
        low.assign(high);
    });
    Loop(6, () =>
    {
        const mid = low.add(high).mul(0.5).toVar();
        If(scene.hidden(clip(mid)), () => {high.assign(mid);}).Else(() => {low.assign(mid);});
    });
    const target = positionWorld.add(ray.mul(high));
    const uv = scene.project(target).clamp();
    const hit = scene.position(uv);
    const edge = uv.sub(0.5).abs();
    const valid = high.greaterThan(low).and(hit.y.greaterThan(positionWorld.y.add(0.02)));
    const confidence = smoothstep(0.43, 0.5, edge.x.max(edge.y)).oneMinus().mul(smoothstep(0.05, 0.24, hit.distance(target)).oneMinus());
    return vec3(uv, valid.select(confidence, 0));
}
