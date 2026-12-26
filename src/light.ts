import { fog, positionWorldDirection } from "three/tsl";
import { DirectionalLight, HemisphereLight, NeutralToneMapping } from "three/webgpu";

import type { Condition } from "./conditions.ts";
import type { Daylight } from "./daylight.ts";
import type { Layer, LayerContext, LayerUpdate } from "./layer.ts";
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
        const relight = (condition: Condition): void =>
        {
            lit?.dispose();
            lit = illuminate(context, condition);
        };
        context.conditions.watch(relight);
        context.fx.watch("shadows", () => { relight(context.conditions.current()); });
        context.conditions.follow(({ daylight }) => { lit?.adjust(daylight); });
        return frame => { lit?.update(frame); };
    },
};

function illuminate({ scene, camera, setLook, addScreenPass, settings, fx }: LayerContext, { daylight, air }: Condition): { adjust: (daylight: Daylight) => void; update: LayerUpdate; dispose: () => void }
{
    scene.backgroundNode = air.skyColour(positionWorldDirection);
    const { colour, amount } = air.surfaceHaze();
    scene.fogNode = fog(colour, amount);

    const sky = new HemisphereLight();
    const light = new DirectionalLight();
    scene.add(sky, light, light.target);
    const shadows = castShadows(light, camera, shadowMode(fx.option("shadows")), settings.shadowMapSize, daylight);
    let misty = 1;
    const adjust = ({ fill, sun, exposure, cleared = 1 }: Daylight): void =>
    {
        setLook({ toneMapping: NeutralToneMapping, exposure });
        sky.color.setRGB(...fill.sky);
        sky.groundColor.setRGB(...fill.ground);
        sky.intensity = fill.intensity;
        light.color.setRGB(...sun.colour);
        light.intensity = sun.intensity;
        misty = cleared;
        air.clear?.(cleared);
    };
    adjust(daylight);
    const shafts = air.shafts && settings.shafts ? addShafts(air.shafts, camera, shadows.maps, addScreenPass, air.clear && (() => misty === 0)) : undefined;
    return {
        adjust: next =>
        {
            adjust(next);
            shadows.turn(next);
        },
        update: ({ eye, time }) =>
        {
            shadows.follow(eye);
            air.update?.(time, eye);
        },
        dispose: () =>
        {
            shafts?.dispose();
            shadows.dispose();
            scene.remove(sky, light, light.target);
            sky.dispose();
            light.dispose();
        },
    };
}
