// The lighting conditions as plain numbers, shared by the sky, the haze, the lights, the shadows,
// the water and the paint so they agree. The address (`?light=morning`) and the menu choose one, and conditions.ts carries it to every reader; a new condition is another entry in
// `daylights`. Colours are linear RGB, so intensities multiply them directly. Pure, for the Node tests.

import { smoothstep } from "./noise.ts";

/** Linear RGB, 0 to 1 per channel before intensity. */
export type Rgb = readonly [number, number, number];

/** A direction or position in metres. */
export type Vec3 = readonly [number, number, number];

/** Mist that thins with height, lit by the sky and by the sun shining through it. */
export interface MistConditions
{
    /** Extinction per metre at the height of the lake's surface: the thin haze throughout and the ground mist. */
    air: number;
    ground: number;
    /** Extinction of the shallow bank lying on the water, on top of the ground mist. */
    lake: number;
    /** Share of the ground mist left over open water, so the lake shows from the road above it. */
    overLake: number;
    /** Metres of height over which each of them thins to a third. */
    airDepth: number;
    groundDepth: number;
    lakeDepth: number;
    /** Metres in front of the eye that stay nearly clear, so the nearest trunks keep their contrast. */
    clear: number;
    /** How far the drifting patches thicken and thin the ground mist, as a fraction. */
    patches: number;
    /** Light the mist scatters from the sky, looking towards the sun's side and away from it. */
    towards: Rgb;
    away: Rgb;
    /** Sunlight it scatters: a wide glow and a tighter one around the sun. */
    glow: Rgb;
    wide: number;
    tight: number;
    /** Share of the mist in sunlight under the trees, where no shafts are drawn. */
    lit: number;
    /** How far the shafts move that share up or down, as a fraction. */
    shafts: number;
}

/** Leaves under a low sun. */
export interface LeafConditions
{
    /** How far their shading leans towards the sun. */
    lean: number;
    /** Share of the sunlight that passes through to the far side. */
    transmission: number;
}

/** Heaped clouds with flat bases, in kilometres. */
export interface CumulusConditions
{
    /** Height of the bases and how far the highest tops rise above them. */
    base: number;
    depth: number;
    /** How much of the sky they fill: about half at 0, more above it. */
    cover: number;
    /** Sunlight on their tops, and the light left on their shaded sides, from the bases up. */
    light: Rgb;
    shade: Rgb;
}

/** One lighting condition: sky, haze, sun, fill and exposure. */
export interface Daylight
{
    sky: {
        /** Straight up, the horizon band and the light around the sun, added on top. */
        zenith: Rgb;
        horizon: Rgb;
        /** Below the horizon the sky dome shows haze over far forest. */
        ground: Rgb;
        glow: Rgb;
        /** How much the cloud texture brightens or darkens the dome, as a fraction. */
        texture: number;
    };
    /**
     * How plain haze closes in: 1 − e^(−(d / distance)²), up to `max` at the world's edge. Near
     * haze takes the colour `shade`, if given, and reaches the sky's own only where it is thick.
     * Where forest stands on the horizon, `forest` replaces all that: the colours of its nearest and
     * farthest ridge, and how far the last trees pale to the nearest. In open country, haze over `open`
     * metres covers 63% of what lies behind it instead.
     */
    haze: { distance: number; max: number; open: number; shade?: Rgb; forest?: { near: Rgb; far: Rgb; most: number } };
    /** Heaped clouds in front of the sky's colours. */
    cumulus?: CumulusConditions;
    /** Replaces the plain haze. */
    mist?: MistConditions;
    /**
     * `direction` is the unit vector towards the sun, which the sky, the mist and mirrors glow around.
     * `from`, if given, is where the light and its shadows come from instead: a bright patch of cloud.
     */
    sun: { direction: Vec3; from?: Vec3; colour: Rgb; intensity: number };
    /** Sky fill from above and dark bounce from the forest floor. */
    fill: { sky: Rgb; ground: Rgb; intensity: number };
    /** Fixed exposure for Neutral tone mapping, so the image never adapts while walking. */
    exposure: number;
    /**
     * How far the shadows reach in metres and their softness in texels of the nearest map. A sun
     * low over flat ground also needs its lookups lifted off the surface by `lift` texels of each map.
     */
    shadows: { reach: number; penumbra: number; lift?: number };
    /** Leaves the sun shines through; without it they only reflect. */
    leaves?: LeafConditions;
    /** Strength of the sun's highlight on car paint, 1 unless given. The mirrored surroundings keep theirs. */
    paintHighlight?: number;
    /** In the changing light, how far the clear sky has replaced the grey one, from 0 to 1. */
    cleared?: number;
    /** Whether that clear sky is the sunny day's rather than the one with mist. */
    blue?: boolean;
}

/**
 * A bright overcast with a soft break in the cloud behind the walker's left shoulder at the start,
 * about 40° up. Sun and fill are balanced so sunlit ground gets about twice the light of ground in
 * shade: soft, but the canopy's shadows still read.
 */
const overcast: Daylight = {
    sky: {
        zenith: [0.56, 0.62, 0.68],
        horizon: [0.96, 0.98, 0.98],
        ground: [0.45, 0.48, 0.47],
        glow: [0.7, 0.58, 0.42],
        texture: 0.2,
    },
    haze: { distance: 180, max: 0.97, open: 14_000 },
    sun: { direction: normalize([-0.45, 0.66, 0.6]), colour: [1, 0.9, 0.76], intensity: 3.5 },
    fill: { sky: [0.62, 0.68, 0.74], ground: [0.3, 0.29, 0.24], intensity: 3.3 },
    exposure: 0.82,
    // The break is a soft source, not a point.
    shadows: { reach: 160, penumbra: 3.5 },
};

/**
 * Shortly after sunrise: a low sun ahead and to the right of the start, over the inside of the
 * bend, so the walk and the drive into the bend look partly towards it and the shadows cross the
 * road. It clears the bank beside the road by a few degrees.
 */
const morning: Daylight & Required<Pick<Daylight, "leaves" | "mist" | "paintHighlight">> = {
    sky: {
        zenith: [0.28, 0.46, 0.7],
        horizon: [0.86, 0.84, 0.78],
        ground: [0.5, 0.52, 0.52],
        glow: [1, 0.76, 0.48],
        texture: 0.08,
    },
    haze: { distance: 180, max: 0.97, open: 28_000 },
    mist: {
        air: 0.0065,
        ground: 0.034,
        lake: 0.035,
        overLake: 0,
        airDepth: 26,
        groundDepth: 4,
        lakeDepth: 1,
        clear: 7,
        patches: 0.7,
        towards: [0.58, 0.56, 0.52],
        away: [0.38, 0.47, 0.56],
        glow: [1, 0.77, 0.48],
        wide: 1.5,
        tight: 2.6,
        lit: 0.5,
        shafts: 0.78,
    },
    sun: { direction: fromBearing(-0.66, 11.5), colour: [1, 0.76, 0.5], intensity: 11 },
    fill: { sky: [0.6, 0.72, 0.88], ground: [0.32, 0.29, 0.24], intensity: 3.2 },
    exposure: 0.95,
    shadows: { reach: 120, penumbra: 2.5, lift: 3.5 },
    leaves: { lean: 0.55, transmission: 0.75 },
    paintHighlight: 0.04,
};

/**
 * A clear summer's day: deep blue between heaped white clouds, and a high sun in a gap between them,
 * where the overcast has its break. The sun does most of the lighting, so the shade is dark and blue.
 */
const sunny: Daylight & Required<Pick<Daylight, "cumulus">> = {
    sky: {
        zenith: [0.045, 0.16, 0.5],
        horizon: [0.42, 0.63, 0.86],
        ground: [0.3, 0.42, 0.5],
        glow: [0.3, 0.27, 0.22],
        texture: 0,
    },
    haze: { distance: 420, max: 0.97, open: 20_000, shade: [0.2, 0.3, 0.36], forest: { near: [0.085, 0.15, 0.17], far: [0.24, 0.38, 0.52], most: 0.7 } },
    cumulus: { base: 1.1, depth: 1, cover: -0.17, light: [1, 0.97, 0.92], shade: [0.25, 0.3, 0.38] },
    sun: { direction: normalize([-0.45, 0.66, 0.6]), colour: [1, 0.93, 0.8], intensity: 7 },
    fill: { sky: [0.5, 0.68, 0.95], ground: [0.3, 0.3, 0.22], intensity: 2.3 },
    exposure: 0.82,
    shadows: { reach: 160, penumbra: 1.8 },
    leaves: { lean: 0.3, transmission: 0.5 },
};

/**
 * Heavy rain cloud over a dark forest. The sky stays far brighter than the ground, so it shows in
 * puddles and pales the road's far end, while crowns and trunks keep most of the light off the
 * verges. No sun is drawn: the directional light stands for the brightest part of the cloud, high
 * up, and only grounds things with a soft shadow.
 */
const rainy: Daylight = {
    sky: {
        zenith: [0.35, 0.43, 0.49],
        horizon: [0.82, 0.92, 0.94],
        // The haze's own colour: where the drawn ground ends, anything darker shows as a block at the road's far end.
        ground: [0.82, 0.92, 0.94],
        glow: [0, 0, 0],
        texture: 0.22,
    },
    haze: { distance: 80, max: 0.98, open: 2800, shade: [0.09, 0.14, 0.15] },
    sun: { direction: normalize([-0.3, 0.9, 0.35]), colour: [0.78, 0.95, 1], intensity: 0.9 },
    fill: { sky: [0.51, 0.67, 0.73], ground: [0.15, 0.19, 0.17], intensity: 1.7 },
    exposure: 0.85,
    shadows: { reach: 90, penumbra: 6 },
    paintHighlight: 0,
};

/**
 * A break in the rain: the misty morning with a more golden sun, a little lower and in line with
 * the north road, so that it shines down the wet gravel between the trees.
 */
const clear = {
    ...morning,
    sky: { ...morning.sky, horizon: [0.9, 0.81, 0.68], glow: [1, 0.68, 0.36] },
    mist: { ...morning.mist, ground: 0.028, towards: [0.62, 0.54, 0.44], glow: [1, 0.68, 0.36], tight: 2 },
    sun: { direction: fromBearing(-0.015, 10.5), colour: [1, 0.68, 0.38], intensity: 11 },
} as const satisfies Daylight;

/** Where in a clearing the cloud's light has gone, the sun takes its place, and the mist begins. */
const turn = { gone: 0.13, over: 0.16, sunny: 0.19 } as const;

/** The other break: the sunny day, with the reach and the filter that every shadow of the changing light shares. */
const bright = { ...sunny, shadows: { reach: clear.shadows.reach, penumbra: sunny.shadows.penumbra, lift: 1.5 }, leaves: { lean: 0.3, transmission: 0.5 }, paintHighlight: 1 } as const satisfies Daylight;

/**
 * The light between the rainy forest at 0 and, at 1, low sun in golden mist or, if `blue`, the sunny
 * day. At 0 the two are the same but for where a sun would come out. The sun never moves across the sky: the cloud's faint light fades out, and only at no strength at all do the shadows
 * turn to that sun, which then grows from nothing, slower than the mist: wet gravel glints early.
 */
export function changingDaylight(clearing: number, blue = false): Daylight
{
    const cleared = smoothstep(turn.sunny, 1, clearing);
    const sunny = clearing > turn.over;
    const target = blue ? bright : clear;
    const { leaves, shadows } = target;
    const { mist } = clear;
    const between = (from: Rgb, to: Rgb, share: number): Rgb => [lerp(from[0], to[0], share), lerp(from[1], to[1], share), lerp(from[2], to[2], share)];
    const band = (name: "zenith" | "horizon" | "ground" | "glow"): Rgb => between(rainy.sky[name], target.sky[name], cleared);
    return {
        sky: { zenith: band("zenith"), horizon: band("horizon"), ground: band("ground"), glow: band("glow"), texture: lerp(rainy.sky.texture, target.sky.texture, cleared) },
        haze: rainy.haze,
        ...!blue && { mist: { ...mist, air: mist.air * cleared, ground: mist.ground * cleared, lake: mist.lake * cleared } },
        sun: sunny
            ? { direction: target.sun.direction, colour: target.sun.colour, intensity: target.sun.intensity * cleared ** 1.6 }
            : { direction: target.sun.direction, from: rainy.sun.direction, colour: rainy.sun.colour, intensity: rainy.sun.intensity * (1 - smoothstep(0, turn.gone, clearing)) },
        fill: { sky: between(rainy.fill.sky, target.fill.sky, clearing), ground: between(rainy.fill.ground, target.fill.ground, clearing), intensity: lerp(rainy.fill.intensity, target.fill.intensity, clearing) },
        exposure: lerp(rainy.exposure, target.exposure, clearing),
        shadows: sunny ? shadows : { reach: shadows.reach, penumbra: rainy.shadows.penumbra, lift: 1.5 },
        leaves: { ...leaves, lean: leaves.lean * cleared },
        paintHighlight: lerp(0, target.paintHighlight, cleared),
        cleared,
        blue,
    };
}

/** The conditions the changing light goes between: from the grey into either of the others. */
export const changingBetween = { grey: rainy, clear, blue: sunny } as const;

/** The conditions `?light=` chooses from. `changing` stands for its start: conditions.ts moves it on. */
export const daylights = { overcast, sunny, morning, rainy, changing: changingDaylight(0) } as const;

export type DaylightName = keyof typeof daylights;

/** Reads `?light=`; anything unknown is the overcast. */
export function readDaylight(name: string | null): DaylightName
{
    return name && Object.hasOwn(daylights, name) ? name as DaylightName : "overcast";
}

/** The sun's elevation above the horizon in degrees. */
export function sunElevation({ sun }: Daylight): number
{
    return Math.asin(sun.direction[1]) * 180 / Math.PI;
}

/**
 * Snaps a point to the shadow map's texel grid in the plane across the sun, keeping its distance
 * along the sun. A shadow box centred on the snapped point moves by whole texels as the walker
 * moves, so its edges don't crawl.
 */
export function snapToTexels(point: Vec3, texel: number, sunDirection: Vec3): Vec3
{
    const [right, up] = sunBasis(sunDirection);
    const along = dot(point, sunDirection);
    const r = Math.round(dot(point, right) / texel) * texel;
    const u = Math.round(dot(point, up) / texel) * texel;
    const at = (i: 0 | 1 | 2): number => right[i] * r + up[i] * u + sunDirection[i] * along;
    return [at(0), at(1), at(2)];
}

/** Two unit vectors across the sun direction, right and up as seen from the sun. */
export function sunBasis(sunDirection: Vec3): [Vec3, Vec3]
{
    const right = normalize(cross([0, 1, 0], sunDirection));
    return [right, cross(sunDirection, right)];
}

// A heading as the camera's yaw, 0 along -z and positive to the left, and an elevation in degrees.
function fromBearing(yaw: number, elevation: number): Vec3
{
    const up = elevation * Math.PI / 180;
    return [-Math.sin(yaw) * Math.cos(up), Math.sin(up), -Math.cos(yaw) * Math.cos(up)];
}

function lerp(from: number, to: number, share: number): number
{
    return from * (1 - share) + to * share;
}

function dot(a: Vec3, b: Vec3): number
{
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3
{
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: Vec3): Vec3
{
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
}
