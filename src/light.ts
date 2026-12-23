import { fog, positionWorldDirection } from "three/tsl";
import { Color, DirectionalLight, HemisphereLight, NeutralToneMapping } from "three/webgpu";

import type { Condition } from "./conditions.ts";
import type { Layer, LayerContext, LayerUpdate } from "./layer.ts";
import { castShadows, shadowMode } from "./shadows.ts";
import { addShafts } from "./shafts.ts";

// The daylight layer: the sky and its haze or mist, sky fill with a dark bounce from the forest
// floor, one sun casting the shadows chosen on the switchboard, and one fixed exposure. Every
// number comes from the condition in daylight.ts, and a change of condition replaces the lot. Khronos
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
        return frame => { lit?.update(frame); };
    },
};

function illuminate({ scene, camera, setLook, addScreenPass, settings, fx }: LayerContext, { daylight, air }: Condition): { update: LayerUpdate; dispose: () => void }
{
    setLook({ toneMapping: NeutralToneMapping, exposure: daylight.exposure });
    scene.backgroundNode = air.skyColour(positionWorldDirection);
    const { colour, amount } = air.surfaceHaze();
    scene.fogNode = fog(colour, amount);

    const { fill, sun } = daylight;
    const sky = new HemisphereLight(new Color(...fill.sky), new Color(...fill.ground), fill.intensity);
    const light = new DirectionalLight(new Color(...sun.colour), sun.intensity);
    scene.add(sky, light, light.target);
    const shadows = castShadows(light, camera, shadowMode(fx.option("shadows")), settings.shadowMapSize, daylight);
    const shafts = air.shafts && settings.shafts ? addShafts(air.shafts, camera, shadows.maps, addScreenPass) : undefined;
    return {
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
