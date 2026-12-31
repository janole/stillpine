// The 4×4's two windscreen wipers: when they run, where the blades are and which part of the glass
// they pass. They know nothing of what lies on the glass. Whatever does, asks `passes` whether a
// blade took it along, and whoever drives them says how hard it falls, so that snow can use the same
// blades as rain. Lengths are metres on the glass from its middle, x to the right as the driver sees
// it and y up. Pure, for the Node tests.

/** The pivots along the foot of the glass, and the reach of the rubber from them. */
export const wiperPivots = [-0.47, 0.45] as const;
export const wiperBlade = { foot: -0.212, from: 0.075, to: 0.418 } as const;
/** Radians above the glass's foot, turning from the right: where the blades park and where they turn back. */
export const wiperTurns = { parked: 0.06, far: Math.PI - 0.1 } as const;

/** Seconds of falling before they start, and seconds for a sweep there and back. */
const notice = 0.5;
const sweep = { steady: 1.35, fast: 0.92 } as const;
/** Below `steady` they rest between sweeps, for up to `longest` seconds; from `fast` they hurry. */
const demand = { steady: 0.35, fast: 0.7 } as const;
const rest = { shortest: 0.5, longest: 5.5 } as const;

/** Seconds for one sweep, and for the rest after it, when it falls this hard. */
export function wiperPace(load: number): { sweep: number; rest: number }
{
    const light = Math.max(0, 1 - load / demand.steady);
    return { sweep: load < demand.fast ? sweep.steady : sweep.fast, rest: light > 0 ? rest.shortest + (rest.longest - rest.shortest) * light : 0 };
}

/** Where a blade stands after a share of its sweep there and back. */
function angleAt(share: number): number
{
    return wiperTurns.parked + (wiperTurns.far - wiperTurns.parked) * (1 - Math.cos(2 * Math.PI * share)) / 2;
}

/** Whether a blade turning between two angles passes over a point of the glass. */
export function passes(x: number, y: number, from: number, to: number): boolean
{
    const up = y - wiperBlade.foot;
    if (from === to || up < 0) {return false;}
    return wiperPivots.some(pivot =>
    {
        const across = x - pivot;
        const reach = across * across + up * up;
        if (reach < wiperBlade.from ** 2 || reach > wiperBlade.to ** 2) {return false;}
        const angle = Math.atan2(up, across);
        return angle >= Math.min(from, to) && angle <= Math.max(from, to);
    });
}

/** The pair of wipers, parked. */
export function createWipers()
{
    let share: number | undefined;
    let pace = wiperPace(0);
    let resting = 0;
    let falling = 0;
    let sweeps = 0;
    const angle = (): number => angleAt(share ?? 0);
    return {
        angle,
        /** How fast the blades turn, as a share of their fastest. */
        speed: (): number => share === undefined ? 0 : Math.abs(Math.sin(2 * Math.PI * share)) * sweep.fast / pace.sweep,
        /** Whether they turn towards the far end. */
        outwards: (): boolean => share !== undefined && share < 0.5,
        /** Sweeps begun since the last `park`. */
        sweeps: (): number => sweeps,
        /** Moves on while it falls on the glass this hard, from 0 to 1. Once begun, a sweep is finished. */
        advance: (seconds: number, load: number): void =>
        {
            falling = load > 0 ? falling + seconds : 0;
            if (share === undefined)
            {
                resting -= seconds;
                if (falling < notice || resting > 0) {return;}
                pace = wiperPace(load);
                share = 0;
                sweeps++;
            }
            share += seconds / pace.sweep;
            if (share < 1) {return;}
            const next = wiperPace(load);
            if (load > 0 && next.rest === 0)
            {
                share = (share - 1) * pace.sweep / next.sweep;
                pace = next;
                sweeps++;
                return;
            }
            share = undefined;
            resting = load > 0 ? next.rest : 0;
        },
        park: (): void =>
        {
            share = undefined;
            resting = 0;
            falling = 0;
            sweeps = 0;
        },
    };
}

export type Wipers = ReturnType<typeof createWipers>;
