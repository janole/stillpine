import { cameraPosition, color, dot, exp, float, Fn, If, max, mix, mx_fractal_noise_float, positionWorld, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { Daylight } from "./daylight.ts";
import { frosted } from "./far-forest.ts";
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

/** What stands in front of a plain sky. */
export interface Backdrop
{
    /** Clouds: their light, dimmed by their cover, and that cover. */
    heaped?: (direction: Node<"vec3">) => Node<"vec4">;
    /** Forest on the horizon, laid over the light behind it. With it, far surfaces stay in front of the sky almost to the world's edge. */
    forest?: (direction: Node<"vec3">, light: Node<"vec3">) => Node<"vec3">;
    /** Whether the land goes on to the mountains. Then nothing fades into the sky at the edge of the detailed ground. */
    open?: boolean;
    /** How much snow lies on that forest. */
    snow?: Node<"float">;
}

// Metres of height over which the haze of open country thins to a third, so peaks stand out above it.
const hazeDepth = 1800;

/** Share of the light that the haze of open country takes on the way to the surface being drawn. */
export function openHaze({ haze }: Daylight): Node<"float">
{
    const toSurface = positionWorld.sub(cameraPosition);
    // The mean density of an exponential layer between two heights, never dividing by zero.
    const climb = toSurface.y.div(hazeDepth);
    const steep = climb.abs().max(1e-3).mul(climb.lessThan(0).select(-1, 1));
    const density = exp(steep.negate()).oneMinus().div(steep).mul(exp(cameraPosition.y.div(-hazeDepth)));
    return exp(toSurface.length().mul(density).div(-haze.open)).oneMinus();
}

/** The air of a condition without mist. */
export function plainAir(daylight: Daylight, { heaped, forest, open = false, snow = float(0) }: Backdrop = {}): Air
{
    const sun = vec3(...daylight.sun.direction);
    const { sky } = daylight;
    /** The light behind the clouds. */
    const gradient = (up: Node<"float">) =>
    {
        const overcast = mix(color(...sky.horizon), color(...sky.zenith), pow(smoothstep(0, 1, up), 0.55));
        const below = mix(color(...sky.horizon), color(...sky.ground), smoothstep(0, -0.12, up));
        return up.greaterThan(0).select(overcast, below);
    };
    /** A wide warm lift where the cloud thins, and a tighter bright patch at the break itself. */
    const glowing = (towardsSun: Node<"float">) => color(...sky.glow).mul(pow(towardsSun, 6).mul(0.55).add(pow(towardsSun, 48).mul(0.9)));
    const skyColour = Fn(([direction]: [Node<"vec3">]) =>
    {
        const up = direction.y;
        // Cloud texture projected onto a flat deck, fading towards the horizon where it would alias.
        const deck = direction.xz.div(max(up, 0.06)).mul(0.9);
        // Haze over the ground and the water looks level or down, where there are no clouds to work out.
        const clouds = float(0).toVar();
        const shown = smoothstep(0.02, 0.25, up);
        if (sky.texture > 0) {If(shown.greaterThan(0), () => { clouds.assign(mx_fractal_noise_float(deck, 4, 2, 0.5).mul(shown)); });}

        const towardsSun = max(dot(direction, sun), 0);
        const bare = gradient(up).mul(float(1).add(clouds.mul(sky.texture))).add(glowing(towardsSun));
        const before = (light: Node<"vec3">) => forest ? forest(direction, light) : light;
        if (!heaped) {return before(bare);}
        const heap = heaped(direction).toVar();
        const disc = color(...sky.glow).mul(pow(towardsSun, 3000).mul(20));
        return before(bare.add(disc).mul(heap.a.oneMinus()).add(heap.rgb));
    });

    const surfaceHaze = () =>
    {
        const toSurface = positionWorld.sub(cameraPosition);
        const distance = toSurface.length();
        // Haze takes the sky's colour just above the horizon in the same heading, so the far edge of
        // the forest meets the sky behind it without a seam.
        const heading = vec3(toSurface.x, max(toSurface.y, distance.mul(0.02)), toSurface.z).normalize();
        if (open)
        {
            // Clouds stand behind the mountains, so the haze has only the light around them.
            return { colour: gradient(heading.y).add(glowing(max(dot(heading, sun), 0))), amount: openHaze(daylight) };
        }
        // Squared, so the near forest keeps its contrast and the haze closes in towards the world's edge.
        const depth = distance.div(daylight.haze.distance);
        const amount = float(1).sub(exp(depth.mul(depth).negate())).min(daylight.haze.max);
        const { shade, forest: silhouette } = daylight.haze;
        if (forest && silhouette)
        {
            // Clouds must not show through a tree. It pales to the nearest ridge instead, and only
            // the last metres turn into whatever is behind.
            const pale = smoothstep(60, horizon - 10, distance).mul(silhouette.most);
            const edge = smoothstep(horizon - 8, horizon, distance);
            const colour = Fn(() =>
            {
                const seen = frosted(silhouette.near, snow).toVar();
                If(edge.greaterThan(0), () => { seen.assign(mix(seen, skyColour(toSurface.normalize()), edge)); });
                return seen;
            })();
            return { colour, amount: mix(pale, 1, edge) };
        }
        const fade = smoothstep(horizon - 35, horizon, distance);
        const covered = mix(amount, 1, fade);
        const sky = skyColour(mix(heading, toSurface.normalize(), fade).normalize());
        // Under dark crowns the near air has little light to scatter, so only a long view goes pale.
        return { colour: shade ? mix(vec3(...shade), sky, covered) : sky, amount: covered };
    };
    return { skyColour, surfaceHaze };
}

/** A `grey` air that gives way to a `misty` or a `blue` one, by a share from 0 to 1. Only the airs that show are worked out. */
export function blendedAir<Misty extends Air>(grey: Air, misty: Misty, blue: Air): Misty & { clear: (share: number, blue: boolean) => void }
{
    const shares = { misty: uniform(0), blue: uniform(0) };
    const blend = (part: (air: Air) => Node<"vec4">) => Fn(() =>
    {
        const sum = vec4(0).toVar();
        const left = shares.misty.add(shares.blue).oneMinus();
        for (const [air, share] of [[grey, left], [misty, shares.misty], [blue, shares.blue]] as const)
        {
            If(share.greaterThan(0), () => { sum.addAssign(part(air).mul(share)); });
        }
        return sum;
    })();
    // Mixing what each air adds and covers gives the mix of the pictures.
    const covering = (haze?: ReturnType<Air["surfaceHaze"]>) => haze ? vec4(haze.colour.mul(haze.amount), haze.amount) : vec4(0);
    const uncover = (haze: Node<"vec4">) =>
    {
        const seen = haze.toVar();
        return { colour: seen.rgb.div(seen.a.max(1e-5)), amount: seen.a };
    };
    return {
        ...misty,
        skyColour: direction =>
        {
            const ray = direction.toVar();
            return blend(air => vec4(air.skyColour(ray), 1)).rgb;
        },
        surfaceHaze: () => uncover(blend(air => covering(air.surfaceHaze()))),
        ...misty.beforeWater && { beforeWater: () => uncover(blend(air => covering(air.beforeWater?.()))) },
        clear: (share: number, toBlue: boolean) =>
        {
            shares.misty.value = toBlue ? 0 : share;
            shares.blue.value = toBlue ? share : 0;
        },
    };
}
