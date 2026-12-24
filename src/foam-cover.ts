import { attribute, Break, float, Fn, fwidth, If, Loop, mx_noise_float, positionWorld, smoothstep, uniform, uniformArray, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Vector4 } from "three/webgpu";

import { createFoam, foamCapacity, rockWash } from "./foam.ts";
import type { LakeData } from "./lake-data.ts";
import type { WaterConditions } from "./water.ts";
import type { WaterSampler } from "./water-sampler.ts";

/** Pack active patches for a single water draw, independent of the screen and mirror sizes. `attach` moves the foam to a lake. */
export function foamCover(conditions: WaterConditions)
{
    const history = conditions.foam === "history";
    const slots = Array.from({ length: foamCapacity }, () => new Vector4());
    const offsets = slots.map(() => new Vector4());
    const drift = uniformArray<"vec4">(offsets, "vec4");
    const patches = uniformArray<"vec4">(slots, "vec4");
    const bounds = uniform(new Vector4());
    const count = uniform(0, "int");

    let foam: ReturnType<typeof createFoam> | undefined;
    let last = Number.NaN;
    let wind = Number.NaN;
    function attach(water: WaterSampler, { rocks }: NonNullable<LakeData["foam"]>)
    {
        foam = createFoam(history, water.sample, water.disturbances, rockWash(rocks, water));
        last = Number.NaN;
    }

    function update(time: number)
    {
        if (time === last && wind === conditions.wind) {return;}
        last = time;
        wind = conditions.wind;
        const box = bounds.value.set(1e6, 1e6, -1e6, -1e6);
        count.value = 0;
        foam?.update(time, conditions.wind, ({ x, z, radius, strength }, vx, vz) =>
        {
            if (count.value >= slots.length) {return;}
            box.x = Math.min(box.x, x - radius);
            box.y = Math.min(box.y, z - radius);
            box.z = Math.max(box.z, x + radius);
            box.w = Math.max(box.w, z + radius);
            offsets[count.value]?.set(time * vx, time * vz, 0, 0);
            slots[count.value++]?.set(x, z, radius, strength);
        });
    }

    function coverage(compression?: Node<"float">)
    {
        return Fn(() =>
        {
            const p = positionWorld.xz;
            const pixel = fwidth(p).length().toVar();
            // The original three waves never reach breaking steepness.
            const amount = (compression ? smoothstep(0.38, 0.6, compression) : float(0)).toVar();
            const offset = vec2(0).toVar();
            const inside = p.x.greaterThan(bounds.x).and(p.y.greaterThan(bounds.y))
                .and(p.x.lessThan(bounds.z)).and(p.y.lessThan(bounds.w));
            If(inside, () =>
            {
                Loop(foamCapacity, ({ i }) =>
                {
                    If(i.greaterThanEqual(count), () => {Break();});
                    const patch = patches.element(i);
                    const delta = p.sub(patch.xy);
                    const weight = smoothstep(0, patch.z, delta.length()).oneMinus().mul(patch.w);
                    If(weight.greaterThan(amount), () =>
                    {
                        amount.assign(weight);
                        // Adjacent releases in the same current share one noise field.
                        offset.assign(drift.element(i).xy);
                    });
                });
            });
            // Filter out bubble detail before it sparkles in distant views.
            const local = p.sub(offset);
            const coarse = mx_noise_float(local.mul(vec2(9.3, 7.1))).mul(smoothstep(0.025, 0.09, pixel).oneMinus());
            const fine = mx_noise_float(local.mul(29)).mul(smoothstep(0.012, 0.035, pixel).oneMinus());
            const froth = smoothstep(-0.15, 0.42, coarse.add(fine.mul(0.8)).add(amount.mul(0.28)));
            const wet = smoothstep(0, 0.12, attribute("bankDistance", "float"));
            return amount.mul(froth).mul(wet).mul(0.86);
        })();
    }
    return { attach, coverage, update };
}
