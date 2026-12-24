import { Break, float, Fn, If, Loop, mix, positionWorld, refract, screenUV, smoothstep, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { SceneCopy } from "./renderer.ts";
import type { WaterConditions } from "./water.ts";
import { viewingOptics, waterIndex } from "./water-optics.ts";

// March in metres. A visible rock can intercept the ray well above the terrain.
// A single depth layer cannot reveal the back of an occluder or anything off screen.
function trace(scene: SceneCopy, direction: Node<"vec3">)
{
    // Settle the ray first. Left to its first use inside a loop that breaks, the water's normal would be
    // worked out there at every step, from screen derivatives that are undefined at the edges of things.
    const ray = direction.toVar();
    const point = (t: Node<"float">) => positionWorld.add(ray.mul(t));
    // A straight ray stays straight in clip space, so a step costs one depth sample and no matrices.
    const from = scene.toClip(vec4(positionWorld, 1)).toVar();
    const along = scene.toClip(vec4(ray, 0)).toVar();
    const reached = (t: Node<"float">) => scene.hidden(from.add(along.mul(t)));
    const near = float(0).toVar();
    const far = float(0).toVar();
    // Concentrate steps at the surface and cover the full basin at normal incidence.
    Loop(12, ({ i }) =>
    {
        far.assign(float(i).add(1).pow(2).mul(0.1));
        If(reached(far), () => {Break();});
        near.assign(far);
    });
    Loop(5, () =>
    {
        const mid = near.add(far).mul(0.5).toVar();
        If(reached(mid), () => {far.assign(mid);}).Else(() => {near.assign(mid);});
    });
    const target = point(far);
    const uv = scene.project(target);
    const hit = scene.position(uv.clamp());
    const edge = uv.sub(0.5).abs().max(screenUV.sub(0.5).abs());
    const fade = smoothstep(0.42, 0.5, edge.x.max(edge.y)).oneMinus();
    const error = hit.distance(target);
    const valid = hit.y.lessThan(positionWorld.y).and(ray.y.lessThan(0)).and(far.greaterThan(near));
    const weight = valid.select(fade.mul(smoothstep(0.04, 0.18, error).oneMinus()), 0);
    return vec4(uv.clamp(), weight, far);
}

/** Wet materials already filter incoming light. Attenuate the return path per channel. */
export function refractedWater(scene: SceneCopy, water: WaterConditions, incident: Node<"vec3">, normal: Node<"vec3">, cosine: Node<"float">, reflection: Node<"vec3">, scatter: Node<"vec3">)
{
    const ray = refract(incident, normal, 1 / waterIndex);
    const hit = Fn(() => trace(scene, ray))();
    const { bent, straight } = scene.colour(hit.xy);
    const { fresnel, clarity, extinction } = viewingOptics(water, cosine);
    const loss = extinction.mul(clarity);
    const body = (colour: Node<"vec3">, distance: Node<"float">) =>
        mix(scatter, colour, loss.mul(distance.negate()).exp());
    const direct = scene.position(screenUV).sub(positionWorld);
    const transmitted = mix(body(straight, direct.length()), body(bent, hit.w), hit.z);
    return mix(transmitted, reflection, fresnel);
}
