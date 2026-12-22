import { fog, positionWorldDirection } from "three/tsl";
import { Color, DirectionalLight, HemisphereLight, NeutralToneMapping } from "three/webgpu";

import type { Layer } from "./layer.ts";
import { castShadows, shadowMode } from "./shadows.ts";
import { addShafts } from "./shafts.ts";

// The daylight layer: the sky and its haze or mist, sky fill with a dark bounce from the forest
// floor, one sun casting the shadows chosen on the switchboard, and one fixed exposure. Every
// number comes from the condition in daylight.ts. Khronos PBR Neutral tone mapping rolls the bright
// cloud off without clipping it and, unlike AgX, keeps the greens and bark browns from washing
// out; nothing adapts as the walker turns from the sky to the forest floor.

/** Sky, haze, fill, sun, shadows and exposure. */
export const lightLayer: Layer = {
    name: "light",
    add: ({ scene, camera, setLook, addScreenPass, settings, air, fx }) =>
    {
        const { daylight } = settings;
        setLook({ toneMapping: NeutralToneMapping, exposure: daylight.exposure });
        scene.backgroundNode = air.skyColour(positionWorldDirection);
        const { colour, amount } = air.surfaceHaze();
        scene.fogNode = fog(colour, amount);

        const { fill, sun } = daylight;
        scene.add(new HemisphereLight(new Color(...fill.sky), new Color(...fill.ground), fill.intensity));

        const light = new DirectionalLight(new Color(...sun.colour), sun.intensity);
        scene.add(light, light.target);
        const { follow, maps } = castShadows(light, camera, shadowMode(fx.option("shadows")), settings.shadowMapSize, daylight);
        if (air.shafts && settings.shafts) {addShafts(air.shafts, camera, maps, addScreenPass);}
        return ({ eye, time }) =>
        {
            follow(eye);
            air.update?.(time);
        };
    },
};
