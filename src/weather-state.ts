import type { Conditions } from "./conditions.ts";
import { createNoise2, smoothstep } from "./noise.ts";
import type { Weather } from "./precipitation.ts";
import type { Terrain } from "./terrain.ts";

// The weather of `?light=changing` as one state that moves together, and what moves them. The light
// (daylight.ts), the air and the rain all follow this one state. Place decides it now: slow seeded
// noise, so a spot always looks the same and nothing changes while one stands still. The time of day
// or an event can drive it instead by passing another source. Pure, for the Node tests.

/** Grey rain or one of two clearings, and how much of the chosen rain falls. */
export interface WeatherState
{
    /** From 0, the rainy forest, to 1, low sun in golden mist or the blue sky. */
    clearing: number;
    /** Whether it clears to the blue sky of the sunny day. A source may only change its mind in the grey, below a clearing of 0.16. */
    blue?: boolean;
    /** From 0, dry, to 1, as hard as `?precipitation=` says. */
    rain: number;
}

/** The weather at a place in metres and a scene time in seconds. */
export type WeatherSource = (x: number, z: number, time: number) => WeatherState;

/** Metres across which the noise turns from one weather to the next. */
const size = { clearing: 540, rain: 280 } as const;

/** Where the sun breaks through on the north road, as places on the z axis: it opens behind the dense stretch and closes at the junction beyond. */
const northRoad = { from: -290, opens: -455, open: -640, closes: -680, closed: -820, x: 45, near: 60, far: 330 } as const;

/** Blue sky on both roads that lead away from the junction beyond, measured along them and across. */
const afterwards = { x: 40, z: -800, opens: 130, open: 370, closes: 540, closed: 780, near: 60, far: 330 } as const;

/** The weather that follows from the place alone. */
export function weatherByPlace({ seed }: Pick<Terrain, "seed">): WeatherSource
{
    const clouds = createNoise2(seed + 5309);
    const showers = createNoise2(seed + 7177);
    return (x, z) =>
    {
        // Mist above zero and blue sky below it, so there is always a grey stretch between them.
        const cloud = clouds(x / size.clearing, z / size.clearing);
        const scattered = smoothstep(0.02, 0.44, cloud) - smoothstep(0.16, 0.58, -cloud);
        const along = Math.max(northRoad.closed, Math.min(northRoad.from, z));
        const beside = 1 - smoothstep(northRoad.near, northRoad.far, Math.hypot(x - northRoad.x, z - along));
        const opened = smoothstep(northRoad.opens, northRoad.open, z) * smoothstep(northRoad.closed, northRoad.closes, z);
        const north = scattered + (opened - scattered) * beside;
        const out = Math.abs(x - afterwards.x);
        const away = smoothstep(afterwards.opens, afterwards.open, out) * smoothstep(afterwards.closed, afterwards.closes, out)
            * smoothstep(afterwards.far, afterwards.near, Math.abs(z - afterwards.z));
        const sky = north - (1 + north) * away;
        const clearing = Math.abs(sky);
        const heavy = 0.45 + 0.55 * smoothstep(-0.3, 0.2, showers(x / size.rain, z / size.rain));
        return { clearing, blue: sky < 0, rain: (heavy + (1 - heavy) * beside) * (1 - smoothstep(0.25, 0.95, clearing)) };
    };
}

/** Keeps the light and the rain in the state its source gives. The fixed lights take no part and get all of the rain. */
export function driveWeather(conditions: Conditions, weather: Weather, source: WeatherSource)
{
    let held: WeatherState | undefined;
    let state: WeatherState = { clearing: 0, rain: 1 };
    return {
        update: (x: number, z: number, time: number): void =>
        {
            const changing = conditions.current().name === "changing";
            state = changing ? held ?? source(x, z, time) : { clearing: 0, rain: 1 };
            conditions.move(state.clearing, state.blue);
            weather.vary(state.rain);
        },
        /** Keeps one state everywhere, or goes back to the source without one. */
        hold: (next: WeatherState | undefined): void => { held = next; },
        state: (): WeatherState => ({ ...state }),
    };
}
