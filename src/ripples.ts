import { dot, float, Fn, fwidth, If, mx_noise_float, smoothstep, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";

import { createRandom } from "./noise.ts";
import { windHeading } from "./spectrum.ts";

// Three bands retain the range of Lake Lab’s five scales. Advect directional
// slope noise to break up crests without regular interference between waves.

/** Shading only. Wind changes patch coverage and energy without resetting phase. */
export function fineRipples(p: Node<"vec2">, clock: Node<"float">, wind: Node<"float">, open: Node<"float">, gust: Node<"float"> | undefined, seed: number)
{
    const random = createRandom(seed + 733);
    const coverage = gust ? smoothstep(0.42, 0.82, gust.add(wind.sub(1).mul(0.35))) : float(1);
    const strength = coverage.mul(open).mul(wind);
    let slope: Node<"vec2"> = vec2(0);
    let lost: Node<"float"> = float(0);
    for (const [i, length] of [0.16, 0.058, 0.016].entries())
    {
        const angle = windHeading() + (i % 2 ? -1 : 1) * (0.18 + random() * 0.56);
        const direction = vec2(Math.cos(angle), Math.sin(angle));
        const across = vec2(-Math.sin(angle), Math.cos(angle));
        const k = 2 * Math.PI / length;
        // Deep water with surface tension ~0.073 N/m and density ~1000 kg/m³.
        const speed = Math.sqrt(9.81 / k + 0.000073 * k);
        const uv = vec2(dot(p, direction).sub(clock.mul(speed)), dot(p, across).mul(0.45)).div(length);
        const resolved = smoothstep(0.14, 0.6, fwidth(uv).length()).oneMinus();
        const amplitude = 0.123 * 0.9 ** i;
        const noise = noiseWhere(uv, resolved);
        slope = slope.add(direction.mul(noise.mul(amplitude)));
        // Mean square of the 2D gradient noise, estimated with waveNoise.
        lost = lost.add(resolved.mul(resolved).oneMinus().mul(0.1 * amplitude ** 2));
    }
    return { slope: slope.mul(strength), variance: lost.mul(strength).mul(strength) };
}

/** Noise times `weight`, worked out only where that isn't zero: far water resolves none of it. */
export function noiseWhere(uv: Node<"vec2">, weight: Node<"float">)
{
    return Fn(() =>
    {
        const at = uv.toVar();
        const share = weight.toVar();
        const noise = float(0).toVar();
        If(share.greaterThan(0), () => { noise.assign(mx_noise_float(at).mul(share)); });
        return noise;
    })();
}
