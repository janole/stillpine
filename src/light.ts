import { Color, DirectionalLight, HemisphereLight, NeutralToneMapping } from "three/webgpu";

import { daylight } from "./daylight.ts";
import type { Layer } from "./layer.ts";
import { castShadows, shadowMode } from "./shadows.ts";
import { addSky } from "./sky.ts";

// The daylight layer: the overcast sky and its haze, sky fill with a dark bounce from the forest
// floor, one soft sun through the break casting the shadows chosen on the switchboard, and one fixed
// exposure. Every number comes from daylight.ts. Khronos PBR Neutral tone mapping rolls the bright
// cloud off without clipping it and, unlike AgX, keeps the greens and bark browns from washing
// out; nothing adapts as the walker turns from the sky to the forest floor.

/** Sky, haze, fill, sun, shadows and exposure. */
export const lightLayer: Layer = {
    name: "light",
    add: ({ scene, camera, setLook, settings, fx }) =>
    {
        setLook({ toneMapping: NeutralToneMapping, exposure: daylight.exposure });
        addSky(scene);

        const { fill, sun } = daylight;
        scene.add(new HemisphereLight(new Color(...fill.sky), new Color(...fill.ground), fill.intensity));

        const light = new DirectionalLight(new Color(...sun.colour), sun.intensity);
        scene.add(light, light.target);
        const follow = castShadows(light, camera, shadowMode(fx.option("shadows")), settings.shadowMapSize);
        return ({ eye }) => { follow(eye); };
    },
};
