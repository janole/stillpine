import type { Flow, Footing } from "./wheel-spray.ts";

// How dirty one vehicle is and how wet that dirt, by what its wheels throw and what the weather takes
// off again. The caller steps it evenly, so the same drive leaves the same dirt at any frame rate.
// wagon-dirt.ts works out from these few amounts where the dirt sits. Pure, for the Node tests.

/** The back, after the four wheels in their own order: front left and right, rear left and right. */
export const back = 4;

/** Amounts from 0 to 1 beside each wheel and at the back. */
export interface Dirt
{
    mud: number[];
    dust: number[];
    wet: number[];
    /** The thin film of dust higher up and on the glass. */
    film: number;
    /** Mud that came down on the left and right of the bonnet. */
    splash: [left: number, right: number];
}

/** What one piece or second of each does. */
const rates = { soil: 0.00042, puddle: 0.0016, dust: 0.0013, water: 0.002, ford: 1.5, splash: 0.013, flung: 0.0003 } as const;
/** Sheets of water and pieces of wet soil a second that a wheel throws before any fly as high as the bonnet. At walking pace none do. */
const low = { sheets: 5, soil: 25 } as const;
/** Seconds of steady downpour that take most of it off. */
const washing = { mud: 500, dust: 150, film: 60, splash: 210 } as const;
/** Seconds until a downpour has soaked it, and until it has mostly dried while parked. */
const soaking = 15;
const drying = 200;

/** Closes in on 1, and never depends on how the time was cut up. */
const fill = (value: number, by: number): number => 1 - (1 - value) * Math.exp(-by);

/** From 0, washed, to 1, a day on wet gravel that has since dried. */
export function dirtOf(amount: number): Dirt
{
    const all = (value: number): number[] => Array.from({ length: 5 }, () => value);
    return { mud: all(amount ** 1.3), dust: all(Math.min(1, amount * 1.5)), wet: all(0), film: amount * 0.7, splash: [0.7 * amount ** 1.3, 0.7 * amount ** 1.3] };
}

/** One vehicle's dirt, starting at `amount`. */
export function createVehicleDirt(amount: number)
{
    const dirt = dirtOf(amount);
    const { mud, dust, wet } = dirt;
    const add = (amounts: number[], place: number, by: number): void => { amounts[place] = fill(amounts[place] ?? 0, by); };
    const keep = (amounts: number[], place: number, share: number): void => { amounts[place] = (amounts[place] ?? 0) * share; };
    return {
        state: (): Readonly<Dirt> => dirt,
        /** Starts over, from another amount if given. */
        reset: (from = amount): void =>
        {
            const fresh = dirtOf(from);
            for (const kind of ["mud", "dust", "wet"] as const) {dirt[kind].splice(0, 5, ...fresh[kind]);}
            dirt.film = fresh.film;
            dirt.splash = fresh.splash;
        },
        /** What a wheel throws in some seconds lands behind it, and some of it on the back. */
        throwUp: (wheel: number, seconds: number, { grit, dust: dusty, drops, sheets }: Flow, { film, ford }: Footing): void =>
        {
            const rear = wheel >= 2;
            const soil = seconds * (rates.soil * grit * film + (ford ? 0 : rates.puddle * sheets));
            const powder = seconds * rates.dust * dusty;
            const water = seconds * rates.water * drops;
            for (const [place, share] of [[wheel, 1], [back, rear ? 0.45 : 0.1]] as const)
            {
                add(mud, place, soil * share);
                add(wet, place, water * share);
            }
            add(dust, wheel, powder * (rear ? 1 : 0.6));
            add(dust, back, powder * 0.8);
            dirt.film = fill(dirt.film, powder * 0.15);
            if (!rear)
            {
                // A ford stirs up little mud, a puddle a lot.
                const high = seconds * (rates.splash * Math.max(0, sheets - low.sheets) * (ford ? 0.12 : 1) + rates.flung * Math.max(0, grit * film - low.soil));
                add(dirt.splash, wheel, high);
                // The wheel's own side catches most of it.
                add(dirt.splash, 1 - wheel, high * 0.15);
            }
            // Lake water is clean, and the deeper the better it rinses.
            const rinse = seconds * rates.ford * Math.min(1, ford / 0.12);
            add(wet, wheel, rinse);
            for (const amounts of [mud, dust])
            {
                keep(amounts, wheel, Math.exp(-rinse));
                keep(amounts, back, Math.exp(-rinse * 0.25));
            }
        },
        /** Lets `rain`, from 0 to 1, soak and wash it, or lets it dry, sooner at speed. */
        weather: (seconds: number, rain: number, speed: number): void =>
        {
            const dry = Math.exp(-seconds * (1 + Math.abs(speed) / 10) / drying);
            for (let place = 0; place <= back; place++)
            {
                if (rain > 0) {add(wet, place, seconds * rain / soaking);}
                else {keep(wet, place, dry);}
                keep(mud, place, Math.exp(-seconds * rain / washing.mud));
                keep(dust, place, Math.exp(-seconds * rain / washing.dust));
            }
            dirt.film *= Math.exp(-seconds * rain / washing.film);
            for (const side of [0, 1]) {keep(dirt.splash, side, Math.exp(-seconds * rain / washing.splash));}
        },
    };
}
