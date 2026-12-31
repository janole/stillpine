import { fog, positionWorldDirection } from "three/tsl";
import { DirectionalLight, Group, HemisphereLight, NeutralToneMapping } from "three/webgpu";

import type { Condition } from "./conditions.ts";
import type { Daylight, Vec3 } from "./daylight.ts";
import type { Layer, LayerContext, LayerFrame } from "./layer.ts";
import type { ShadowMode } from "./shadows.ts";
import { castShadows, shadowMode } from "./shadows.ts";
import { addShafts } from "./shafts.ts";

// The daylight layer: the sky and its haze or mist, sky fill with a dark bounce from the forest
// floor, one sun casting the shadows chosen on the switchboard, and one fixed exposure. Every
// number comes from the condition in daylight.ts, and a change of condition replaces the lot; the changing
// light only moves the numbers. Khronos
// PBR Neutral tone mapping rolls the bright cloud off without clipping it and, unlike AgX, keeps the
// greens and bark browns from washing out; nothing adapts as the walker turns from the sky to the
// forest floor.

/** Sky, haze, fill, sun, shadows and exposure. */
export const lightLayer: Layer = {
    name: "light",
    add: context =>
    {
        let lit: ReturnType<typeof illuminate> | undefined;
        context.conditions.watch(condition =>
        {
            lit?.dispose();
            lit = illuminate(context, condition);
        });
        context.fx.watch("shadows", () => { lit?.cast(); });
        // A rehearsed change is not announced, so its sun stays until it is adopted or given up.
        context.fx.onChange(() => { lit?.tidy(); });
        context.conditions.follow(({ daylight }) => { lit?.adjust(daylight); });
        return frame => { lit?.update(frame); };
    },
};

function illuminate(context: LayerContext, { daylight, air }: Condition)
{
    const { scene, setLook, fx, snowCover } = context;
    scene.backgroundNode = air.skyColour(positionWorldDirection);
    const { colour, amount } = air.surfaceHaze();
    scene.fogNode = fog(colour, amount);

    const sky = new HemisphereLight();
    scene.add(sky);
    // How the sun casts shadows is part of every lit shader. So each way has a sun of its own, and
    // the next one can be compiled while the last still shines.
    const suns = new Map<ShadowMode, ReturnType<typeof shine>>();
    let now = daylight;
    let sun: ReturnType<typeof shine> | undefined;
    const cast = (): void =>
    {
        const mode = shadowMode(fx.option("shadows"));
        const next = suns.get(mode) ?? shine(context, mode, daylight, air);
        suns.set(mode, next);
        next.adjust(now);
        sun?.leave();
        next.enter();
        sun = next;
    };
    /** Lying snow throws the sky's light back up under the boughs. */
    const bounce = (): void =>
    {
        const { ground, sky: above } = now.fill;
        const white = 0.6 * snowCover.level();
        const lit = (channel: 0 | 1 | 2): number => ground[channel] + (0.8 * above[channel] - ground[channel]) * white;
        sky.groundColor.setRGB(lit(0), lit(1), lit(2));
    };
    const adjust = (next: Daylight): void =>
    {
        now = next;
        const { fill, exposure, cleared = 1, blue = false } = next;
        setLook({ toneMapping: NeutralToneMapping, exposure });
        sky.color.setRGB(...fill.sky);
        bounce();
        sky.intensity = fill.intensity;
        sun?.adjust(next);
        air.clear?.(cleared, blue);
    };
    adjust(daylight);
    cast();
    return {
        adjust,
        cast,
        tidy: () =>
        {
            for (const [mode, other] of suns)
            {
                if (other === sun) {continue;}
                suns.delete(mode);
                other.dispose();
            }
        },
        update: ({ eye, time }: LayerFrame) =>
        {
            bounce();
            sun?.follow(eye);
            air.update?.(time, eye);
        },
        dispose: () =>
        {
            sun?.leave();
            for (const each of suns.values()) {each.dispose();}
            scene.remove(sky);
            sky.dispose();
        },
    };
}

/** A sun with its shadows and its beams in the mist. It is in the scene from `enter` to `leave`. */
function shine({ scene, camera, addScreenPass, addLighting, settings }: LayerContext, mode: ShadowMode, daylight: Daylight, air: Condition["air"])
{
    const light = new DirectionalLight();
    const group = new Group().add(light, light.target);
    const lighting = addLighting();
    const shadows = castShadows(light, camera, mode, settings.shadowMapSize, daylight);
    let misty = 1;
    let frames = 0;
    // The beams read the maps of the frame before.
    const early = (): boolean => group.parent === null || frames < 2;
    const shafts = air.shafts && settings.shafts ? addShafts(air.shafts, camera, shadows.maps, addScreenPass, early, air.clear && (() => misty === 0)) : undefined;
    return {
        enter: () =>
        {
            scene.add(group);
            lighting.use();
        },
        leave: () => { scene.remove(group); },
        adjust: (next: Daylight) =>
        {
            const { sun, cleared = 1, blue } = next;
            light.color.setRGB(...sun.colour);
            light.intensity = sun.intensity;
            misty = blue ? 0 : cleared;
            shadows.turn(next);
        },
        follow: (eye: Vec3) =>
        {
            frames++;
            shadows.follow(eye);
        },
        dispose: () =>
        {
            shafts?.dispose();
            lighting.dispose(() =>
            {
                shadows.dispose();
                light.dispose();
            });
        },
    };
}
