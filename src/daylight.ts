// The one lighting condition of the spike as plain numbers, shared by the sky, the haze, the
// lights and the shadows so they agree: a bright overcast with a soft break in the cloud behind
// the walker's left shoulder at the start. Colours are linear RGB, so intensities multiply them
// directly. Sun and fill are balanced so sunlit ground gets about twice the light of ground in
// shade: soft, but the canopy's shadows still read. Pure, for the Node tests.

/** Linear RGB, 0 to 1 per channel before intensity. */
export type Rgb = readonly [number, number, number];

/** A direction or position in metres. */
export type Vec3 = readonly [number, number, number];

/** Unit vector towards the sun: from the left and behind at the start, about 40° up. */
export const sunDirection: Vec3 = normalize([-0.45, 0.66, 0.6]);

/** The lighting condition: sky, haze, sun, fill and exposure. */
export const daylight = {
    /** Overcast cloud straight up, the horizon band and the brighter cloud around the break. */
    sky: {
        zenith: [0.56, 0.62, 0.68] as Rgb,
        horizon: [0.96, 0.98, 0.98] as Rgb,
        /** Below the horizon the sky dome shows haze over far forest. */
        ground: [0.45, 0.48, 0.47] as Rgb,
        /** The warm, thinner cloud around the sun; added on top of the overcast. */
        glow: [0.7, 0.58, 0.42] as Rgb,
        /** How much the cloud texture brightens or darkens the dome, as a fraction. */
        texture: 0.2,
    },
    /** How the haze closes in: 1 − e^(−(d / distance)²), up to `max` at the world's edge. */
    haze: { distance: 180, max: 0.97 },
    /** The soft sun through the break. */
    sun: { colour: [1, 0.9, 0.76] as Rgb, intensity: 3.5 },
    /** Sky fill from above and dark bounce from the forest floor. */
    fill: { sky: [0.62, 0.68, 0.74] as Rgb, ground: [0.3, 0.29, 0.24] as Rgb, intensity: 3.3 },
    /** Fixed exposure for Neutral tone mapping, so the image never adapts while walking. */
    exposure: 0.82,
    /** Shadow softness in texels of the nearest map: the break is a soft source, not a point. */
    penumbra: 3.5,
} as const;

/** The sun's elevation above the horizon in degrees. */
export function sunElevation(): number
{
    return Math.asin(sunDirection[1]) * 180 / Math.PI;
}

/**
 * Snaps a point to the shadow map's texel grid in the plane across the sun, keeping its distance
 * along the sun. A shadow box centred on the snapped point moves by whole texels as the walker
 * moves, so its edges don't crawl.
 */
export function snapToTexels(point: Vec3, texel: number): Vec3
{
    const [right, up] = sunBasis();
    const along = dot(point, sunDirection);
    const r = Math.round(dot(point, right) / texel) * texel;
    const u = Math.round(dot(point, up) / texel) * texel;
    const at = (i: 0 | 1 | 2): number => right[i] * r + up[i] * u + sunDirection[i] * along;
    return [at(0), at(1), at(2)];
}

/** Two unit vectors across the sun direction, right and up as seen from the sun. */
function sunBasis(): [Vec3, Vec3]
{
    const right = normalize(cross([0, 1, 0], sunDirection));
    return [right, cross(sunDirection, right)];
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
