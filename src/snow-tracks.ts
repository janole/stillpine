import { float, mix, smoothstep, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { LayerContext, LayerUpdate } from "./layer.ts";
import { snowColour } from "./snow-cover.ts";
import { createTraceMap } from "./trace-map.ts";
import { createTraces, wheelTraces } from "./traces.ts";

// What the 4×4's tyres and the walker's boots leave in lying snow: packed, darker snow between soft
// edges, with the ground showing where the snow is thin or a tyre dug through it. Shading alone: feet,
// wheels and the ground's shape stay as they are. The marks come from traces.ts and trace-map.ts,
// which know nothing of snow. This module is only what snow does with them, so another soft ground
// is a module like this one: a list of its own, what reaches it, how it heals and how a mark looks.

/** Seconds of thick snowfall and of a few flakes that fill a mark. */
const filling = { thick: 150, sparse: 900 } as const;
/** Longest step between two frames that still counts as time passing, in seconds. */
const longest = 2;
/** Less snow than this takes no marks. */
const thinnest = 0.05;
/** Metres that the light makes of the deepest mark. */
const depth = 0.05;

/** The share of a mark that a snowfall from 0 to 1 fills in `seconds`. */
export function filled(seconds: number, snow: number): number
{
    return snow > 0 ? seconds / (filling.sparse + (filling.thick - filling.sparse) * Math.min(1, snow) ** 0.5) : 0;
}

/** Keeps the snow's marks. */
export function snowTracks(context: Pick<LayerContext, "addMap" | "footfalls" | "fx" | "resets" | "scans" | "snowCover" | "tracks" | "vehicleSteps" | "weather">)
{
    const { addMap, footfalls, fx, resets, scans, snowCover, vehicleSteps, weather } = context;
    const traces = createTraces();
    const map = createTraceMap(traces, addMap);
    // The scanned ground leaves no room for another texture.
    const on = (): boolean => !scans && fx.option("tracks") !== "off";
    const takes = (): boolean => on() && snowCover.level() > thinnest;
    const roll = wheelTraces(traces);
    vehicleSteps.push(step => { if (takes()) {roll(step);} });
    footfalls.push(foot => { if (takes()) {traces.step(foot);} });
    resets.push(traces.clear);
    context.tracks = () => ({ marks: traces.count(), healed: traces.healed() });

    let before: number | undefined;
    const update: LayerUpdate = ({ eye: [x, , z], time }) =>
    {
        const passed = before === undefined ? 0 : time - before;
        before = time;
        if (passed > 0 && passed < longest) {traces.heal(filled(passed, weather.snow()));}
        // What melted away leaves the next snow untouched.
        if (snowCover.level() <= 0 && fx.option("snowCover") === "on") {traces.clear();}
        if (on()) {map.update(x, z);}
    };
    return {
        on, update,
        /** What the marks make of snow that `lies`, or nothing while they are off. `relief` is how late a spot of the ground is covered. */
        look: (lies: Node<"float">, relief: Node<"float">) =>
        {
            if (!on()) {return undefined;}
            const { pressed, pushed, ridges, slope } = map.read(depth);
            const thick = smoothstep(0.35, 0.95, snowCover.node).toVar();
            // Thin snow is trodden down to the ground, deep snow only where a tyre dug.
            const through = pressed.mul(mix(1.25, 0.1, thick)).add(smoothstep(0.76, 1, pressed).mul(0.6));
            const bare = through.mul(ridges.mul(-0.5).add(1)).mul(relief.mul(2).add(1).clamp(0.4, 1.3)).clamp();
            const packed = vec3(0.6, 0.66, 0.76);
            // Less of the sky reaches the foot of a wall, whatever the light.
            const walled = smoothstep(0.25, 1.6, slope.length()).mul(smoothstep(0.05, 0.4, pressed)).mul(-0.3).add(1);
            const shade = mix(vec3(1), packed, pressed.mul(1.2).clamp()).mul(ridges.mul(0.25).add(1)).mul(pushed.mul(0.1).add(1)).mul(walled);
            return {
                lies: lies.mul(bare.oneMinus()).toVar(),
                colour: snowColour.mul(shade),
                tilt: (normal: Node<"vec3">): Node<"vec3"> =>
                {
                    const steep = slope.mul(mix(0.4, 1, thick)).toVar();
                    // No wall is steeper than snow can stand.
                    const eased = steep.div(steep.length().mul(0.6).add(float(1)));
                    return normal.sub(vec3(eased.x, 0, eased.y)).normalize();
                },
            };
        },
    };
}
