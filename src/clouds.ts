import { asin, atan, Break, cos, exp, float, Fn, If, interleavedGradientNoise, Loop, mix, mx_noise_float, screenCoordinate, screenUV, sin, smoothstep, sqrt, texture, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, RepeatWrapping } from "three/webgpu";

import type { CumulusConditions, Daylight } from "./daylight.ts";
import type { View } from "./renderer.ts";

// Fair-weather cumulus: flat grey bases at one height and bright, billowing tops, in rows that close
// up towards the horizon. They are marched once into a panorama of the upper half of the sky, which
// the dome, the haze, the puddles and the lake's mirror then only sample, so clouds this thick cost a
// frame next to nothing. They stand still, as the overcast's do.
//
// The panorama runs once around the compass and from the horizon at the top row to straight up at
// the last, with more rows near the horizon, where the clouds are small. Distances are in kilometres.

const size = { width: 4096, height: 1024 } as const;
const steps = 160;
const earth = 6371;
/** Distances towards the sun at which a cloud's own shade is read, and the stretch each stands for. */
const shadeSteps = [[0.03, 0.06], [0.1, 0.09], [0.22, 0.16], [0.45, 0.3], [0.9, 0.5]] as const;

/** Paints the clouds before the next frame. Gives their light, dimmed by their cover, and that cover along a unit direction, or nothing where the device cannot paint them. */
export function cumulus(clouds: CumulusConditions, { sky, sun }: Daylight, seed: number, addScreenPass: View["addScreenPass"]): ((direction: Node<"vec3">) => Node<"vec4">) | undefined
{
    const none = new DataTexture(new Uint8Array(4), 1, 1);
    none.needsUpdate = true;
    const map = texture(none);
    const painted = addScreenPass({
        ...size,
        node: () => paint(clouds, sky.horizon, sun.direction, seed),
        idle: () => true,
        ready: panorama =>
        {
            // The compass closes without a seam.
            panorama.wrapS = RepeatWrapping;
            map.value = panorama;
        },
    });
    if (!painted)
    {
        console.warn("Drawing the sky without clouds: this device has no float render targets.");
        return undefined;
    }
    return direction =>
    {
        const across = atan(direction.z, direction.x).div(2 * Math.PI).add(0.5);
        const up = asin(direction.y.clamp()).div(Math.PI / 2).sqrt();
        return map.sample(vec2(across, up)).level(float(0));
    };
}

function paint({ base, depth, cover, light, shade }: CumulusConditions, horizon: Daylight["sky"]["horizon"], sun: readonly [number, number, number], seed: number)
{
    const offset = vec2(seed * 7.31 % 97, seed * 13.7 % 89);
    // A gap where the sun shines through, so that the ground is in sunlight for a reason.
    const gap = vec2(sun[0], sun[2]).mul(base / sun[1]);

    /** How far a point is inside a cloud, `fine` octaves of billows deep; negative outside. */
    const inside = (at: Node<"vec3">, height: Node<"float">, fine: number) =>
    {
        const plan = at.xz.add(offset);
        const away = at.xz.sub(gap);
        const heap = mx_noise_float(plan.mul(0.95)).add(mx_noise_float(plan.mul(2.3).add(31)).mul(0.5)).add(mx_noise_float(plan.mul(0.22).add(57)).mul(0.35))
            .add(cover).sub(exp(away.dot(away).mul(-1.6)).mul(0.7));
        // Creases between round bulges, deeper towards the top.
        const billows = Array.from({ length: fine }, (_, i) =>
            mx_noise_float(at.add(vec3(offset.x, 0, offset.y)).mul(2.9 * 2.15 ** i)).abs().sub(0.2).mul(0.55 ** i)).reduce<Node<"float">>((sum, part) => sum.add(part), float(0));
        return heap.sub(height.pow(1.3).mul(0.8)).add(billows.mul(height.mul(0.55).add(0.22)));
    };
    const thickness = (at: Node<"vec3">, height: Node<"float">, fine: number) =>
        smoothstep(0, 0.09, inside(at, height, fine)).mul(smoothstep(0, 0.05, height)).mul(smoothstep(0.85, 1, height).oneMinus()).mul(24);

    return Fn(() =>
    {
        const turn = screenUV.x.sub(0.5).mul(2 * Math.PI);
        const lift = screenUV.y.mul(screenUV.y).mul(Math.PI / 2);
        const ray = vec3(cos(turn).mul(cos(lift)), sin(lift), sin(turn).mul(cos(lift))).toVar();
        // The earth falls away below a level look, which brings the farthest clouds down to the horizon.
        const fall = cos(lift).mul(cos(lift)).div(2 * earth).toVar();
        const reach = (height: number) => float(2 * height).div(ray.y.add(sqrt(ray.y.mul(ray.y).add(fall.mul(4 * height)))));
        const start = reach(base).toVar();
        const stride = reach(base + depth).min(start.add(16)).sub(start).div(steps).toVar();
        // Starting at uneven depths keeps the steps from showing as bands in the far rows.
        const offBeat = interleavedGradientNoise(screenCoordinate.xy).toVar();
        const sum = vec4(0).toVar();
        Loop(steps, ({ i }) =>
        {
            const distance = start.add(stride.mul(float(i).add(offBeat))).toVar();
            const at = vec3(ray.xz.mul(distance), ray.y.mul(distance).add(fall.mul(distance).mul(distance)).sub(base)).xzy.toVar();
            const height = at.y.div(depth).toVar();
            const here = thickness(at, height, 5).toVar();
            If(here.greaterThan(0.01), () =>
            {
                const shaded = shadeSteps.reduce<Node<"float">>((total, [away, length]) =>
                {
                    const towards = at.add(vec3(...sun).mul(away));
                    return total.add(thickness(towards, towards.y.div(depth), 3).mul(length));
                }, float(0)).toVar();
                // Light scattered many times reaches deeper than the direct sun.
                const lit = exp(shaded.negate()).mul(0.55).add(exp(shaded.mul(-0.18)).mul(0.45));
                // A flat base is dark under the thick of a cloud and pale towards its rim.
                const core = smoothstep(0, 0.55, inside(at, height, 2));
                const colour = vec3(...shade).mul(mix(1.7, 0.9, core).add(height.mul(0.5))).add(vec3(...light).mul(lit));
                const veiled = mix(vec3(...horizon), colour, exp(distance.div(-55)));
                const covered = exp(here.mul(stride).negate()).oneMinus().mul(sum.a.oneMinus());
                sum.addAssign(vec4(veiled.mul(covered), covered));
            });
            If(sum.a.greaterThan(0.995), () => { Break(); });
        });
        // The farthest rows melt into the haze over the horizon.
        return sum.mul(smoothstep(35, 75, start).oneMinus());
    })();
}
