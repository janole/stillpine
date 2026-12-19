import { cameraPosition, color, dot, exp, float, Fn, fog, max, mix, mx_fractal_noise_float, positionWorld, positionWorldDirection, pow, smoothstep, vec3 } from "three/tsl";
import type { Node, Scene } from "three/webgpu";

import { daylight, sunDirection } from "./daylight.ts";
import { horizon } from "./world-tile.ts";

// A simple overcast sky and the haze that fades the world into it. One function gives the sky's
// colour in any direction; the dome shows it and the haze mixes distant surfaces towards the sky
// behind them, so far trees dissolve into the cloud they stand against rather than into a flat fog
// colour. Ported in spirit from Farfall's cloud experiment, where sky, haze and clouds read one
// shared atmosphere, at a far smaller scale: no scattering tables, just the overcast gradient, a
// brighter break around the sun and a faint, static cloud texture.

const sun = vec3(...sunDirection);

/** The sky's linear colour looking along a unit direction. */
export const skyColour = Fn(([direction]: [Node<"vec3">]) =>
{
    const { sky } = daylight;
    const up = direction.y;
    const overcast = mix(color(...sky.horizon), color(...sky.zenith), pow(smoothstep(0, 1, up), 0.55));
    const below = mix(color(...sky.horizon), color(...sky.ground), smoothstep(0, -0.12, up));
    const dome = up.greaterThan(0).select(overcast, below);

    // Cloud texture projected onto a flat deck, fading towards the horizon where it would alias.
    const deck = direction.xz.div(max(up, 0.06)).mul(0.9);
    const clouds = mx_fractal_noise_float(deck, 4, 2, 0.5).mul(smoothstep(0.02, 0.25, up));

    const towardsSun = max(dot(direction, sun), 0);
    // A wide warm lift where the cloud thins, and a tighter bright patch at the break itself.
    const glow = pow(towardsSun, 6).mul(0.55).add(pow(towardsSun, 48).mul(0.9));
    return dome.mul(float(1).add(clouds.mul(sky.texture))).add(color(...sky.glow).mul(glow));
});

/** Shows the sky on the background and fades every lit surface into it with distance. */
export function addSky(scene: Scene): void
{
    scene.backgroundNode = skyColour(positionWorldDirection);
    const { colour, amount } = surfaceHaze();
    scene.fogNode = fog(colour, amount);
}

/** Haze for materials that mix a surface with already fogged scene colour. */
export function surfaceHaze()
{
    const toSurface = positionWorld.sub(cameraPosition);
    const distance = toSurface.length();
    // Haze takes the sky's colour just above the horizon in the same heading, so the far edge of
    // the forest meets the sky behind it without a seam.
    const heading = vec3(toSurface.x, max(toSurface.y, distance.mul(0.02)), toSurface.z).normalize();
    // Squared, so the near forest keeps its contrast and the haze closes in towards the world's edge.
    const depth = distance.div(daylight.haze.distance);
    const amount = float(1).sub(exp(depth.mul(depth).negate())).min(daylight.haze.max);
    const fade = smoothstep(horizon - 35, horizon, distance);
    return { colour: skyColour(mix(heading, toSurface.normalize(), fade).normalize()), amount: mix(amount, 1, fade) };
}
