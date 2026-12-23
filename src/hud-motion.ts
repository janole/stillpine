// The HUD's small movements: instruments sweep in when the engine starts, lean away from braking
// and cornering as if loosely mounted, and fade in and out. Pure, and without knowledge of this
// game. `still` turns all of it off, for people who ask for reduced motion and for paused pictures.

/** What is being driven: signed forward speed in m/s, heading in radians (left is positive) and its own clock in seconds. */
export interface Moving
{
    speed: number;
    yaw: number;
    seconds: number;
}

/** Furthest sway in HUD units: sideways, up under power and down under braking. */
const reach = { side: 13, up: 9, down: 13 };
/** HUD units per m/s² of cornering and of speeding up. */
const give = { side: 1.7, along: 1.6 };
const sweepSeconds = 1.1;
const fadeSeconds = 0.25;
/** How quickly the felt acceleration and the sway follow, per second. */
const follow = { felt: 5, sway: 7.5 };

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const ease = (rate: number, step: number): number => 1 - Math.exp(-rate * step);

/** Moves a fade towards shown or hidden. */
export function stepFade(fade: number, shown: boolean, step: number, still: boolean): number
{
    if (still) {return Number(shown);}
    return clamp(fade + (shown ? step : -step) / fadeSeconds, 0, 1);
}

/** The sweep and sway of one HUD, stepped once per frame. */
export function createMotion()
{
    const felt = { along: 0, side: 0 };
    const sway = { x: 0, y: 0 };
    let sweep = 0;
    let last: Moving | undefined;
    return {
        /** Offset of the instruments in HUD units, in half steps so tiny changes don't redraw them. */
        sway: () => ({ x: Math.round(sway.x * 2) / 2, y: Math.round(sway.y * 2) / 2 }),
        /** 0 to 1 since the engine started. */
        sweep: () => sweep,
        /** Advances by `step` seconds; without anything `moving`, the engine is off. */
        step: (step: number, moving: Moving | undefined, still: boolean): void =>
        {
            const passed = moving && last ? moving.seconds - last.seconds : 0;
            if (moving && last && passed > 0)
            {
                const turned = Math.atan2(Math.sin(moving.yaw - last.yaw), Math.cos(moving.yaw - last.yaw));
                const share = ease(follow.felt, passed);
                // Clamped, since a recovery moves the vehicle and stops it at once.
                felt.along += (clamp((moving.speed - last.speed) / passed, -10, 10) - felt.along) * share;
                felt.side += (clamp(-turned / passed * moving.speed, -10, 10) - felt.side) * share;
            }
            if (!moving)
            {
                felt.along = 0;
                felt.side = 0;
            }
            last = moving;
            if (still)
            {
                sway.x = 0;
                sway.y = 0;
                sweep = moving ? 1 : 0;
                return;
            }
            const share = ease(follow.sway, step);
            sway.x += (clamp(-felt.side * give.side, -reach.side, reach.side) - sway.x) * share;
            sway.y += (clamp(-felt.along * give.along, -reach.up, reach.down) - sway.y) * share;
            sweep = moving ? Math.min(1, sweep + step / sweepSeconds) : 0;
        },
    };
}
