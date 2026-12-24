import { attribute, Break, dot, Fn, fwidth, If, Loop, positionWorld, sin, smoothstep, uniform, uniformArray, vec2 } from "three/tsl";
import { Vector4 } from "three/webgpu";

import { disturbanceCapacity } from "./disturbances.ts";
import type { WaterSampler } from "./water-sampler.ts";

/** Pack active wave fronts for both backends. Width sets the spacing of trailing crests. `attach` moves them to a lake. */
export function disturbanceSlopes()
{
    const vectors = () => Array.from({ length: disturbanceCapacity }, () => new Vector4());
    const centres = vectors();
    const trails = vectors();
    const waves = uniformArray<"vec4">(centres, "vec4");
    const paths = uniformArray<"vec4">(trails, "vec4");
    const count = uniform(0, "int");
    let events: WaterSampler["disturbances"];

    function update(time: number)
    {
        const packets = events?.at(time) ?? [];
        count.value = packets.length;
        for (const [i, packet] of packets.entries())
        {
            centres[i]?.set(packet.x, packet.z, packet.front, packet.strength);
            trails[i]?.set(packet.ux, packet.uz, packet.trail, packet.radius);
        }
    }

    const slope = Fn(() =>
    {
        const p = positionWorld.xz;
        const pixel = fwidth(p).length().toVar();
        const sum = vec2(0).toVar();
        Loop(disturbanceCapacity, ({ i }) =>
        {
            If(i.greaterThanEqual(count), () => {Break();});
            const wave = waves.element(i);
            const path = paths.element(i);
            const delta = p.sub(wave.xy);
            const width = path.w;
            const distance = delta.length();
            const axis = delta.div(distance.max(width.mul(0.2))).toVar();
            const offset = distance.sub(wave.z).toVar();
            const gain = wave.w.toVar();
            If(path.z.greaterThan(0), () =>
            {
                // A section astern has spread for just the time since the probe passed.
                const behind = dot(delta, path.xy).negate();
                const across = vec2(path.y.negate(), path.x);
                const side = dot(delta, across);
                const opening = wave.z.div(path.z);
                const lateral = vec2(side, width.mul(0.25)).length();
                offset.assign(lateral.sub(behind.mul(opening)));
                axis.assign(across.mul(side.div(lateral)).add(path.xy.mul(opening)).normalize());
                gain.mulAssign(smoothstep(0, width, behind).mul(smoothstep(0, path.z, behind).oneMinus()));
            });
            const phase = offset.div(width);
            const envelope = smoothstep(-1.6, -0.15, phase).mul(smoothstep(0, 0.5, phase).oneMinus());
            const resolved = smoothstep(0.18, 0.65, pixel.div(width)).oneMinus();
            sum.addAssign(axis.mul(sin(phase.mul(2 * Math.PI))).mul(envelope).mul(resolved).mul(gain));
        });
        return sum.mul(smoothstep(0, 0.12, attribute("bankDistance", "float")));
    })();
    return { attach: (from: WaterSampler["disturbances"]) => { events = from; }, update, slope };
}
