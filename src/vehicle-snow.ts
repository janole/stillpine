// How much of the snow on a vehicle the wind of driving has taken, apart from how much lies on the
// ground. It goes from the bonnet first, then from the roof, and only fresh snow brings it back.
// Pure, for the Node tests.

/** What is left where the wind reaches, each from 0 swept clear to 1 untouched. */
export interface SnowLeft
{
    bonnet: number;
    roof: number;
}

/** Metres per second at which snow starts to go, and at which it goes fastest. */
const wind = { from: 6, full: 20 } as const;
/** Seconds at full wind until a panel is clear. */
const clearing = { bonnet: 25, roof: 70 } as const;
/** Seconds of thick snowfall that cover a clear panel again. */
const covering = 80;

/** The snow's own account of one vehicle, as the scene clock runs. */
export interface VehicleSnow
{
    left: () => Readonly<SnowLeft>;
    /** `speed` in m/s, `falling` the snowfall and `level` the snow on open ground, both from 0 to 1. */
    advance: (seconds: number, weather: { speed: number; falling: number; level: number }) => void;
    /** Covers it evenly again, as for a fresh scene. */
    reset: () => void;
}

/** Starts untouched. */
export function createVehicleSnow(): VehicleSnow
{
    const left: SnowLeft = { bonnet: 1, roof: 1 };
    let before = 0;
    const reset = (): void => { left.bonnet = left.roof = 1; };
    return {
        left: () => left,
        reset,
        advance: (seconds, { speed, falling, level }) =>
        {
            // What the ground gains, the vehicle gains too, also when a check sets the level.
            const fresh = Math.max(seconds * falling / covering, level - before);
            before = level;
            // Bare anyway, so the next snow starts evenly.
            if (level <= 0)
            {
                reset();
                return;
            }
            const gust = Math.min(1, Math.max(0, (Math.abs(speed) - wind.from) / (wind.full - wind.from)));
            for (const panel of ["bonnet", "roof"] as const)
            {
                left[panel] = Math.min(1, Math.max(0, left[panel] + Math.max(0, fresh) - seconds * gust / clearing[panel]));
            }
        },
    };
}
