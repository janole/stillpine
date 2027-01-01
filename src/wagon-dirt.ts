import { atan, color, float, floor, fract, fwidth, mix, mx_cell_noise_float, normalLocal, positionLocal, smoothstep, step, texture, transformNormalToView, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

import { wagon } from "./car.ts";
import type { DrivingFrame } from "./driving.ts";
import { groundMoisture } from "./ground-moisture.ts";
import type { LayerContext } from "./layer.ts";
import { noiseMap } from "./noise-map.ts";
import { createVehicleDirt } from "./vehicle-dirt.ts";
import type { CarValues } from "./wagon-look.ts";
import { soil, wheelDirt, wornDirt } from "./wagon-look.ts";
import { flow, footing } from "./wheel-spray.ts";
import { wiperBlade, wiperPivots } from "./wipers.ts";

// Mud and dust on the 4×4, placed by position on its body from the few amounts in vehicle-dirt.ts.
// `?off=mud` leaves the plain, even dust instead.

/** Longest step between two frames that still counts, in seconds. */
const longest = 2;
/** Seconds between two steps of the weather while nobody drives. */
const parkedStep = 1 / 4;
const front = wagon.axleMidpoint - wagon.wheelbase / 2;
const rear = front + wagon.wheelbase;
/** Linear reflectance, dry and wet. */
const mudTones = { dry: color(0x6c5e4a), wet: color(0x352b21) } as const;
const dustTones = { dry: color(0x857762), wet: color(0x463d31) } as const;

/** Dirt at the point being drawn. Coverage and wetness run from 0 to 1. */
export interface DirtNodes
{
    mud: Node<"float">;
    dust: Node<"float">;
    wet: Node<"float">;
    colour: { mud: Node<"vec3">; dust: Node<"vec3"> };
    /** Rain on the whole car, from 0 to 1. Puddles wet only the sides they splash. */
    rain: Node<"float">;
    /** The surface with the mud's lumps in it, in view space. */
    normal: Node<"vec3">;
}

function colours(wet: Node<"float">, lumps: Node<"float">)
{
    return {
        mud: mix(mudTones.dry.rgb, mudTones.wet.rgb, wet).mul(lumps.mul(0.5).add(0.78)),
        dust: mix(dustTones.dry.rgb, dustTones.wet.rgb, wet),
    };
}

/** Round drops of a few millimetres that fell on a surface, by how `crowded` they lie there, from 0 to 1. `at` is in metres. */
function fallenDrops(at: Node<"vec2">, crowded: Node<"float">): Node<"float">
{
    const pixel = fwidth(at).length().toVar();
    // Each size has a grid of its own, turned against the others, with at most one drop to a cell.
    return ([[0.0085, 0.4, 1], [0.018, 1.3, 0.95], [0.041, 2.2, 0.6]] as const).map(([cell, turn, share], i) =>
    {
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const grid = vec2(at.dot(vec2(c, s)), at.dot(vec2(-s, c))).div(cell).toVar();
        const home = floor(grid).toVar();
        const random = (n: number) => mx_cell_noise_float(vec3(home, i * 7 + n));
        const radius = random(2).pow(2).mul(0.23).add(0.08);
        const middle = vec2(random(0), random(1)).mul(0.4).add(0.3);
        const blur = pixel.div(cell);
        const away = fract(grid).sub(middle).length().sub(radius);
        const sharp = smoothstep(blur.mul(0.6).add(0.02), blur.mul(-0.6).sub(0.02), away);
        const chance = crowded.mul(share).toVar();
        // Smaller than a pixel they melt into an even tint as dark as all of them together.
        return mix(sharp.mul(step(random(3), chance)), chance.mul(0.1), smoothstep(0.15, 0.4, blur));
    }).reduce((most, each) => most.max(each));
}

/** The dirt on the shell: a fan behind each wheel, low sills, the tail, and a thin film above them. `surface` is the normal under it, in the car's space. */
export function shellDirt(surface: Node<"vec3"> = normalLocal): DirtNodes
{
    const { mud, dust, wet, rest, splash } = wornDirt();
    const p = positionLocal;
    const map = noiseMap(131);
    // Along the sides and across the tail, drawn out a little the way the dirt flies. Ledges go on into their depth.
    const at = vec2(p.z.add(p.x), p.y.add(p.z.mul(normalLocal.y.abs())));
    const coarse = texture(map, at.mul(vec2(0.11, 0.19)).add(0.37)).r.sub(0.5).mul(2).toVar();
    const fine = texture(map, at.mul(vec2(0.62, 0.9))).r.toVar();
    const speck = texture(map, at.mul(vec2(2.1, 2.7)).add(0.61)).r.toVar();

    const right = step(0, p.x);
    const tail = smoothstep(2.12, 2.2, p.z).toVar();
    const towards = smoothstep(-0.2, 0.9, p.z);
    /** An amount beside this point: its wheel's, or that of the back. */
    const beside = (wheels: Node<"vec4">, behind: Node<"float">): Node<"float"> =>
        mix(mix(mix(wheels.x, wheels.y, right), mix(wheels.z, wheels.w, right), towards), behind, tail);

    /** Metres above the sill. */
    const height = p.y.add(0.64);
    const fan = (axle: number): Node<"float"> =>
    {
        const behind = p.z.sub(axle);
        return smoothstep(0.1, 0.55, behind).mul(smoothstep(0.6, 2, behind).oneMinus());
    };
    const hub = p.y.add(0.55);
    const lip = [front, rear].map(axle =>
    {
        const away = vec2(p.z.sub(axle), hub).length();
        return smoothstep(0.8, 0.62, away);
    }).reduce<Node<"float">>((sum, each) => sum.max(each), float(0)).mul(tail.oneMinus());
    const fans = fan(front).max(fan(rear)).mul(tail.oneMinus()).max(tail.mul(0.7));

    // The first splash already shows, and more of it mostly climbs higher.
    const muddy = beside(mud, rest.x).sqrt().toVar();
    const reach = muddy.mul(fans.mul(0.62).add(0.2)).add(muddy.mul(lip).mul(0.2));
    const over = reach.sub(height).add(coarse.mul(0.2).add(fine.sub(0.5).mul(0.3)).mul(muddy)).toVar();
    const caked = smoothstep(0, 0.1, over);
    // Where the tyres fling more: loose rays, all leading away from the tread.
    const flung = [front, rear].map(axle =>
    {
        const from = p.zy.sub(vec2(axle + 0.35, -0.62));
        const away = from.length();
        const ray = texture(map, vec2(atan(from.y, from.x).mul(0.9), away.mul(0.1)).add(axle)).r;
        return smoothstep(0.35, 0.7, ray).mul(smoothstep(0.1, 0.3, from.x)).mul(smoothstep(muddy.mul(0.85).add(0.3), 0.3, away));
    }).reduce<Node<"float">>((most, each) => most.max(each), float(0)).mul(tail.oneMinus()).mul(smoothstep(0.05, 0.4, muddy));
    // Drops a few millimetres to a centimetre wide. Larger ones read as camouflage.
    const crowded = smoothstep(-0.36, 0.04, over).mul(0.8).max(flung.mul(0.75)).toVar();
    const drops = ([[5.3, 0.17], [11.7, 0.43]] as const).map(([scale, shift]) =>
    {
        const grain = texture(map, at.mul(scale).add(coarse.mul(0.3)).add(shift)).r;
        const least = mix(float(0.86), float(0.56), crowded);
        return smoothstep(least, least.add(0.07), grain);
    }).reduce((most, each) => most.max(each)).mul(smoothstep(0.02, 0.2, muddy)).mul(smoothstep(0, 0.15, crowded));
    // The tyres throw mud at the sides, not up at the bonnet and the roof.
    const top = smoothstep(0.35, 0.75, normalLocal.y).mul(smoothstep(-0.3, -0.1, p.y));
    const thrown = caked.mul(smoothstep(0.2, 0.55, fine.add(over.mul(2))).mul(0.35).add(0.65)).max(drops.mul(0.9)).mul(smoothstep(0.01, 0.1, muddy)).mul(top.oneMinus());

    // What a puddle sends over the nose comes down on the bonnet, thickest in front and over the wheels.
    const fallen = mix(splash.x, splash.y, smoothstep(-0.55, 0.55, p.x));
    const nose = smoothstep(-1.15, -2.2, p.z).mul(0.75);
    const wings = vec2(p.x.abs().sub(0.92).div(0.3), p.z.sub(front).div(0.5)).length();
    const near = nose.max(smoothstep(1.3, 0.2, wings)).mul(0.75).add(0.25);
    // Rain runs forward down the slope and clears lanes.
    const lanes = texture(map, vec2(p.x.mul(1.7), p.z.mul(0.09))).r;
    const washed = smoothstep(0.35, 0.62, lanes.add(fallen.mul(0.6))).max(rest.z.oneMinus());
    const bonnet = top.mul(step(p.z, -0.95)).toVar();
    const crowd = fallen.sqrt().mul(near).mul(washed).mul(coarse.mul(0.35).add(0.85)).mul(bonnet).clamp(0, 1).toVar();
    const spots = fallenDrops(p.xz.add(vec2(speck, fine).sub(0.5).mul(0.014)), crowd).toVar();
    const covered = thrown.max(spots.mul(0.92)).toVar();

    const dusty = beside(dust, rest.y);
    const settled = rest.w.mul(normalLocal.y.max(0).mul(0.3).add(0.12));
    const low = smoothstep(0.85, 0.05, height.sub(fans.mul(0.25)).add(coarse.mul(0.12)));
    const film = dusty.mul(low.mul(0.62).add(tail.mul(0.16))).add(settled).add(crowd.mul(0.34)).mul(fine.mul(0.7).add(speck.mul(0.35)).add(0.5)).clamp(0, 0.66);

    // Thick mud stays wet the longest.
    const soaked = beside(wet, rest.z);
    const wetness = smoothstep(0, 1, soaked.mul(1.25).sub(fine.oneMinus().mul(0.3))).toVar();

    const beyond = texture(map, at.mul(vec2(2.1, 2.7)).add(vec2(0.61 + 0.012, 0.61))).r;
    const above = texture(map, at.mul(vec2(2.1, 2.7)).add(vec2(0.61, 0.61 + 0.012))).r;
    const slope = vec2(speck.sub(beyond), speck.sub(above)).mul(covered).mul(1.6);
    return {
        mud: covered, dust: film.mul(wetness.mul(0.45).oneMinus()), wet: wetness, // Lone drops dry to a thin crust and stay darker than caked mud.
        colour: colours(wetness, speck.sub(spots.mul(0.6))),
        rain: wet.x.min(wet.y).min(wet.z).min(wet.w).min(rest.z),
        normal: transformNormalToView(surface.add(vec3(slope.x.mul(tail), slope.y, slope.x.mul(tail.oneMinus()))).normalize()),
    };
}

/** The dirt on a road wheel, in its own turning space: between the lugs, over the sidewall and in the rim's dish. */
export function tyreDirt(radius: Node<"float">): Omit<DirtNodes, "normal" | "rain">
{
    const { x: mud, y: dust, z: wet } = wheelDirt();
    const p = positionLocal;
    const map = noiseMap(137);
    const at = p.zy.add(p.x.mul(0.7));
    const coarse = texture(map, at.mul(0.5)).r.toVar();
    const fine = texture(map, at.mul(2.3)).r.toVar();
    const muddy = mud.sqrt();
    // The road wipes the tops of the lugs, and the dish collects what runs off the spokes.
    const lugs = smoothstep(0.985, 0.995, radius).oneMinus();
    const outer = smoothstep(0.35, 0.95, radius).mul(0.62).add(0.3);
    const covered = smoothstep(0.02, 0.28, muddy.mul(outer).mul(1.15).sub(coarse.mul(0.5)).sub(fine.mul(0.28))).mul(lugs.mul(0.75).add(0.25));
    const film = dust.mul(0.38).mul(coarse.mul(0.8).add(0.4)).mul(lugs.mul(0.6).add(0.4)).clamp(0, 0.8);
    return { mud: covered, dust: film.mul(wet.mul(0.45).oneMinus()), wet, colour: colours(wet, fine) };
}

/** Dust on the panes, thickest along their lower edges and gone where the wipers pass. Only seen from outside. */
export function glassDust(): { cover: Node<"float">; colour: Node<"vec3"> }
{
    const { wet, rest, splash } = wornDirt();
    const p = positionLocal;
    const map = noiseMap(139);
    const speck = texture(map, vec2(p.z.add(p.x), p.y).mul(0.9)).r;
    const behind = step(2.15, p.z);
    const pane = vec2(p.x, p.y.sub(0.405).div(Math.cos(0.35)));
    const swept = wiperPivots.map(pivot =>
    {
        const from = pane.sub(vec2(pivot, wiperBlade.foot));
        const reach = from.length();
        return smoothstep(wiperBlade.to + 0.004, wiperBlade.to - 0.004, reach).mul(step(wiperBlade.from, reach)).mul(step(0, from.y));
    }).reduce<Node<"float">>((sum, each) => sum.max(each), float(0)).mul(step(p.z, -0.7)).mul(step(p.x.abs(), 0.94));
    const edge = smoothstep(0.62, 0.17, p.y);
    const amount = rest.w.max(rest.y.mul(behind));
    const soaked = mix(wet.x.add(wet.y).mul(0.5), rest.z, behind);
    // A few drops clear the bonnet and land on the windscreen, where the wipers take most of them.
    const ahead = step(p.z, -0.7).mul(step(p.x.abs(), 0.93));
    const landed = fallenDrops(pane, mix(splash.x, splash.y, smoothstep(-0.55, 0.55, p.x)).sqrt().mul(0.3).mul(ahead)).mul(swept.oneMinus()).toVar();
    const film = amount.mul(edge.mul(0.42).add(0.14)).mul(speck.mul(0.8).add(0.6)).mul(swept.mul(0.93).oneMinus()).mul(soaked.mul(0.7).oneMinus()).clamp(0, 0.6);
    return {
        cover: film.max(landed.mul(0.85)),
        colour: mix(dustTones.dry.rgb, mix(mudTones.dry.rgb, mudTones.wet.rgb, soaked), landed),
    };
}

/** Lets one car gather and lose dirt: with every physics step while it drives, and by the scene clock while it is parked. */
export function gatherDirt(context: LayerContext, values: CarValues, start: number)
{
    const { terrain, vehicleSteps, weather } = context;
    const dirt = createVehicleDirt(start);
    const moisture = groundMoisture(context);
    let run: number | undefined;
    let steps = 0;
    const follow = (next: number): void =>
    {
        if (run === next) {return;}
        if (run !== undefined) {dirt.reset();}
        run = next;
        steps = 0;
    };
    vehicleSteps.push(({ read, stepSeconds, run: now }) =>
    {
        follow(now);
        const { wheels, speed } = read();
        // The ground is the dear part, so the wheels take turns.
        const wheel = steps++ % wheels.length;
        const tread = wheels[wheel]?.tread;
        if (tread)
        {
            const ground = footing(terrain, tread.x, tread.z, moisture());
            dirt.throwUp(wheel, stepSeconds * wheels.length, flow(tread, ground), ground);
        }
        dirt.weather(stepSeconds, weather.rain(), speed);
    });

    let last: number | undefined;
    let waiting = 0;
    const update = (vehicle: Pick<DrivingFrame, "run" | "occupied">, time: number): void =>
    {
        const seconds = last === undefined ? 0 : time - last;
        last = time;
        follow(vehicle.run);
        waiting = vehicle.occupied ? 0 : waiting + (seconds > 0 && seconds < longest ? seconds : 0);
        for (; waiting >= parkedStep; waiting -= parkedStep) {dirt.weather(parkedStep, weather.rain(), 0);}
        soil(values, dirt.state());
    };
    return {
        update,
        /** For the checks: the dirt now, and starting over from another amount or letting the weather work on it for a while. */
        check: {
            state: () => structuredClone(dirt.state()),
            start: (amount?: number): void => { dirt.reset(amount); },
            pass: (seconds: number, rain = 0): void => { for (let left = seconds; left > 0; left -= 1) {dirt.weather(Math.min(1, left), rain, 0);} },
        },
    };
}

/** What the checks see and change of the dirt. */
export type DirtCheck = ReturnType<typeof gatherDirt>["check"];
