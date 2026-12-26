import { attribute, dFdx, dFdy, exp, float, floor, Fn, fract, fwidth, If, max, mix, mx_cell_noise_float, mx_noise_float, positionWorld, sin, smoothstep, step, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { LayerContext } from "./layer.ts";
import { groundWetness } from "./wet-ground.ts";

// Water standing in the wheel tracks. A pixel is under water where the level, which rises and falls
// with the wetness, stands above the road's bed there: low in the two tracks, higher over slow
// swells along them, and highest on the stones. So water shows first as specks between the chips,
// grows into long pools and joins across the breaks. The bed only decides where water shows; feet
// and wheels keep the ground they have.

/** Metres from the middle between the tracks to each of them, and from a track's middle to its edge. */
const track = { out: 0.82, half: 0.46 } as const;

/** How much of each pixel stands under water, from 0 to 1. Needs the ground's `lane` and `poolBed` attributes. */
export function standingWater({ ground, wetness }: Pick<LayerContext, "ground" | "wetness">): Node<"float">
{
    const lane = attribute("lane", "vec3");
    const surface = attribute("surface", "vec4");
    const { xz } = positionWorld;
    const across = lane.x.abs().sub(track.out).abs();
    const rut = smoothstep(0, track.half, across).oneMinus();
    // Each track has swells of its own, some metres long, with shorter breaks on top.
    // Where two roads meet, one triangle can span both of their lengths; it gets a plain level instead of stripes.
    const pace = vec2(dFdx(lane.y), dFdy(lane.y)).length().div(max(dFdx(xz).length(), dFdy(xz).length()).max(1e-6));
    const whole = smoothstep(2, 4, pace).oneMinus();
    const swell = mx_noise_float(vec2(lane.x.mul(0.8), lane.y.mul(0.17))).mul(whole);
    const breaks = mx_noise_float(vec2(lane.x.mul(2.1).add(31), lane.y.mul(0.75))).mul(whole);
    const edge = mx_noise_float(xz.mul(5.5));
    const chips = (ground?.chips ?? float(0.5)).sub(0.45);
    const hollow = attribute("poolBed", "vec2").y;
    const bed = float(1.02).sub(rut.mul(0.78)).sub(swell.mul(0.62)).sub(breaks.mul(0.3)).sub(edge.mul(0.12)).sub(hollow.mul(0.28)).add(chips.mul(0.42));
    const level = groundWetness(wetness.node).mul(1.02).sub(0.22);
    const depth = level.sub(bed);
    // Keep water off the loose edge and out of the lake.
    const road = smoothstep(-0.55, -0.15, surface.x).oneMinus().mul(smoothstep(0.3, 1, surface.w));
    return smoothstep(0, max(0.07, fwidth(depth)), depth).mul(road);
}

/** Metres across a cell, in which one drop falls at a time. */
const cell = 0.5;

/** The slope of rings around fresh drops, while `rain` falls. Gone before a ring is finer than the pixels. */
export function dropRings(clock: Node<"float">, rain: Node<"float">): Node<"vec2">
{
    const { xz } = positionWorld;
    const footprint = max(dFdx(xz).length(), dFdy(xz).length());
    const seen = smoothstep(0.01, 0.05, footprint).oneMinus().toVar();
    const rings = (at: Node<"vec2">, salt: number): Node<"vec2"> =>
    {
        const place = at.div(cell).toVar();
        const home = floor(place).toVar();
        const random = (n: Node<"float"> | number) => mx_cell_noise_float(vec3(home.add(salt), n));
        const age = clock.div(mix(float(0.5), float(0.67), random(1))).add(random(2)).toVar();
        const drop = floor(age).toVar();
        const spent = fract(age).toVar();
        const centre = vec2(random(drop.mul(2).add(10)), random(drop.mul(2).add(11))).mul(0.36).add(0.32);
        const away = fract(place).sub(centre).mul(cell).toVar();
        const distance = max(away.length(), 0.001).toVar();
        const behind = distance.sub(spent.mul(0.15)).toVar();
        const wave = sin(behind.mul(2 * Math.PI / 0.03)).mul(exp(behind.div(0.022).pow(2).negate())).mul(spent.oneMinus().pow(1.5));
        // Lighter rain leaves cells empty for a drop's turn.
        return away.div(distance).mul(wave).mul(step(random(drop.add(0.5)), rain.sqrt()));
    };
    return Fn(() =>
    {
        const slope = vec2(0).toVar();
        If(rain.greaterThan(0).and(seen.greaterThan(0)), () =>
        {
            slope.assign(rings(xz, 0));
            slope.addAssign(rings(vec2(xz.x.mul(0.8).sub(xz.y.mul(0.6)), xz.x.mul(0.6).add(xz.y.mul(0.8))).add(7.3), 57));
        });
        return slope.mul(seen).mul(0.3);
    })();
}
