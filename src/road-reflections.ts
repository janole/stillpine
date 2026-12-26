import { Break, float, If, Loop, positionWorld, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { Mirror, SceneCopy } from "./renderer.ts";

// Where water on the road looks up what it reflects: in the mirrored scene or on the screen.

/** The mirror's picture along a reflected ray, more blurred at a higher mip `level`. */
export function reflected(mirror: Mirror, ray: Node<"vec3">, level: Node<"float"> = float(0.65))
{
    const clip = uniform(mirror.projection).mul(vec4(ray, 0));
    const uv = clip.xy.div(clip.w.max(0.001)).mul(vec2(0.5, -0.5)).add(0.5);
    return texture(mirror.texture, uv.clamp()).level(level).rgb;
}

// Step out from the gravel in clip space. Refine the first crossing and reject silhouettes,
// the bed itself and rays leaving the screen before they reach a visible surface.
/** Follows a ray to what the screen shows there, as screen coordinates and confidence. */
export function trace(scene: SceneCopy, direction: Node<"vec3">)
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
