import { cameraPosition, color, dot, exp, float, Fn, If, max, mix, mx_fractal_noise_float, positionWorld, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { Daylight } from "./daylight.ts";
import { horizon } from "./world-tile.ts";

// The air: the sky and the haze that fades the world into it, shared by every layer that draws
// either. The overcast below is simple. One function gives the sky's colour in any direction; the
// dome shows it and the haze mixes distant surfaces towards the sky behind them, so far trees
// dissolve into the cloud they stand against rather than into a flat fog colour. Ported in spirit
// from Farfall's cloud experiment, where sky, haze and clouds read one shared atmosphere, at a far
// smaller scale: no scattering tables, just the overcast gradient, a brighter break around the sun
// and a faint, static cloud texture. mist.ts gives a condition with mist another air behind the
// same two functions.

/** The sky and the haze in front of everything. */
export interface Air
{
    /** The sky's linear colour looking along a unit direction. */
    skyColour: (direction: Node<"vec3">) => Node<"vec3">;
    /** What the air adds and covers between the camera and the surface being drawn. */
    surfaceHaze: () => { colour: Node<"vec3">; amount: Node<"float"> };
    /** The haze in front of the water that the lake's mirror leaves out, where it holds only what lies beyond. */
    beforeWater?: Air["surfaceHaze"];
    /** Moves the air on to a time in seconds, seen from `eye`. */
    update?: (time: number, eye: readonly [number, number, number]) => void;
}

/** The air of a condition without mist. */
export function plainAir(daylight: Daylight): Air
{
    const sun = vec3(...daylight.sun.direction);
    const skyColour = Fn(([direction]: [Node<"vec3">]) =>
    {
        const { sky } = daylight;
        const up = direction.y;
        const overcast = mix(color(...sky.horizon), color(...sky.zenith), pow(smoothstep(0, 1, up), 0.55));
        const below = mix(color(...sky.horizon), color(...sky.ground), smoothstep(0, -0.12, up));
        const dome = up.greaterThan(0).select(overcast, below);

        // Cloud texture projected onto a flat deck, fading towards the horizon where it would alias.
        const deck = direction.xz.div(max(up, 0.06)).mul(0.9);
        // Haze over the ground and the water looks level or down, where there are no clouds to work out.
        const clouds = float(0).toVar();
        const shown = smoothstep(0.02, 0.25, up);
        If(shown.greaterThan(0), () => { clouds.assign(mx_fractal_noise_float(deck, 4, 2, 0.5).mul(shown)); });

        const towardsSun = max(dot(direction, sun), 0);
        // A wide warm lift where the cloud thins, and a tighter bright patch at the break itself.
        const glow = pow(towardsSun, 6).mul(0.55).add(pow(towardsSun, 48).mul(0.9));
        return dome.mul(float(1).add(clouds.mul(sky.texture))).add(color(...sky.glow).mul(glow));
    });

    const surfaceHaze = () =>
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
        const covered = mix(amount, 1, fade);
        const sky = skyColour(mix(heading, toSurface.normalize(), fade).normalize());
        const { shade } = daylight.haze;
        // Under dark crowns the near air has little light to scatter, so only a long view goes pale.
        return { colour: shade ? mix(vec3(...shade), sky, covered) : sky, amount: covered };
    };
    return { skyColour, surfaceHaze };
}

/** Two airs over each other, `clear` replacing `grey` by a share from 0 to 1. Only the airs that show are worked out. */
export function blendedAir<Clear extends Air>(grey: Air, clear: Clear): Clear & { clear: (share: number) => void }
{
    const share = uniform(0);
    const either = (before: () => Node<"vec4">, after: () => Node<"vec4">) => Fn(() =>
    {
        const sum = vec4(0).toVar();
        If(share.lessThan(1), () => { sum.addAssign(before().mul(share.oneMinus())); });
        If(share.greaterThan(0), () => { sum.addAssign(after().mul(share)); });
        return sum;
    })();
    // Mixing what each air adds and covers gives the mix of the two pictures.
    const covering = ({ colour, amount }: ReturnType<Air["surfaceHaze"]>) => vec4(colour.mul(amount), amount);
    const uncover = (haze: Node<"vec4">) =>
    {
        const seen = haze.toVar();
        return { colour: seen.rgb.div(seen.a.max(1e-5)), amount: seen.a };
    };
    const { beforeWater } = clear;
    return {
        ...clear,
        skyColour: direction =>
        {
            const ray = direction.toVar();
            return either(() => vec4(grey.skyColour(ray), 1), () => vec4(clear.skyColour(ray), 1)).rgb;
        },
        surfaceHaze: () => uncover(either(() => covering(grey.surfaceHaze()), () => covering(clear.surfaceHaze()))),
        ...beforeWater && { beforeWater: () => uncover(either(() => vec4(0), () => covering(beforeWater()))) },
        clear: (next: number) => { share.value = next; },
    };
}
