import type { HudPart } from "./hud-part.ts";
import type { Pen, Role } from "./hud-pen.ts";
import type { Look } from "./looks.ts";
import { gearLabel } from "./vehicle.ts";

// Revs, speed and gear at the lower right of the chase view. The cockpit has its own dials
// (instruments.ts), so nothing shows there. The rev scale and its red zone match those dials.

const topRpm = 6000;
const redRpm = 5500;
/** The end of the fine arc's inner speed line, in km/h. */
const topSpeed = 120;
/** Tyre sliding in m/s, eased over about a tenth of a second, that lights the slip mark, and puts it out again. */
const slipOn = 1.6;
const slipOff = 0.8;

/** What the cluster shows, rounded to what can be seen. */
export interface Reading
{
    speed: number;
    gear: string;
    /** Revs and speed as shares of their scales. */
    revs: number;
    pace: number;
    lamps: readonly (readonly [word: string, role: Role])[];
}

/** Whether the slip mark is lit, with a gap between on and off so it doesn't flicker. */
export function slipping(lit: boolean, sliding: number): boolean
{
    return sliding > (lit ? slipOff : slipOn);
}

/** The speed to print: it holds its last figure until the speed is clearly past it. */
export function steadySpeed(shown: number, speed: number): number
{
    return Math.abs(speed - shown) > 0.65 ? Math.round(speed) : shown;
}

const arc = { from: Math.PI * 5 / 6, span: Math.PI * 4 / 3 };
const arcs = {
    segments: { radius: 128, count: 36, gap: 0.22, width: 15, figures: 92, numerals: 25 },
    fine: { radius: 124, count: 72, gap: 0.45, width: 9, figures: 82, numerals: 31 },
} as const;

function lamps(pen: Pen, reading: Reading, x: number, y: number, align: CanvasTextAlign): void
{
    reading.lamps.forEach(([word, role], row) => { pen.text(word, x, y - row * 25, 19, role, { align }); });
}

function arcCluster(pen: Pen, reading: Reading, kind: "segments" | "fine", minimal: boolean): void
{
    const { radius, count, gap, width, figures, numerals } = arcs[kind];
    pen.shade(0, 0, 215, 0.5);
    if (!minimal)
    {
        const segments = (first: number, end: number, role: Role, alpha: number, glow: number): void =>
        {
            if (end <= first) {return;}
            pen.line(path =>
            {
                for (let i = first; i < end; i++)
                {
                    const start = arc.from + arc.span * (i + gap / 2) / count;
                    path.moveTo(radius * Math.cos(start), radius * Math.sin(start));
                    path.arc(0, 0, radius, start, arc.from + arc.span * (i + 1 - gap / 2) / count);
                }
            }, role, width, { alpha, glow, cap: "butt" });
        };
        const lit = Math.round(reading.revs * count);
        const red = Math.floor(count * redRpm / topRpm);
        segments(0, red, "ink", 0.28, 0);
        segments(red, count, "warn", 0.6, 0);
        segments(0, Math.min(lit, red), "main", 1, 1);
        segments(red, lit, "warn", 1, 1);
        if (kind === "fine") {fineLines(pen, reading, radius);}
        for (let i = 0; i <= topRpm / 1000; i++)
        {
            const angle = arc.from + arc.span * i * 1000 / topRpm;
            const out = radius + numerals;
            pen.text(String(i), out * Math.cos(angle), out * Math.sin(angle) + 6, 17, i * 1000 >= redRpm ? "warn" : "ink", { strong: false, alpha: 0.9 });
        }
    }
    pen.digits(reading.speed, 0, 24, figures, "ink", "center");
    pen.text("km/h", 0, 52, 20, "ink", { strong: false, alpha: 0.85 });
    pen.text(reading.gear, 0, 110, 42, "main", { glow: true });
    lamps(pen, reading, 0, minimal ? -66 : -radius - 52, "center");
}

/** The fine arc's extra rings: an outline, the speed on the inside and a needle. */
function fineLines(pen: Pen, { revs, pace }: Reading, radius: number): void
{
    pen.line(path => { path.arc(0, 0, radius + 15, arc.from, arc.from + arc.span); }, "main", 1.2, { alpha: 0.7 });
    if (pace > 0) {pen.line(path => { path.arc(0, 0, radius - 17, arc.from, arc.from + arc.span * pace); }, "ink", 2.5);}
    const angle = arc.from + arc.span * revs;
    pen.line(path =>
    {
        path.moveTo((radius - 24) * Math.cos(angle), (radius - 24) * Math.sin(angle));
        path.lineTo((radius + 24) * Math.cos(angle), (radius + 24) * Math.sin(angle));
    }, "ink", 2.5);
}

function ruledCluster(pen: Pen, reading: Reading, minimal: boolean): void
{
    pen.shade(-20, 10, 230, 0.55);
    pen.digits(reading.speed, 70, 45, 128, "ink", "right");
    pen.text("km/h", 84, 45, 22, "ink", { align: "left", strong: false });
    // The gear on a road-sign plate.
    pen.fill(path => { path.rect(82, -53, 54, 62); }, "plate");
    pen.fill(path => { path.rect(85, -50, 48, 56); }, "main");
    pen.text(reading.gear, 109, -5, 46, "plate", { edge: false });
    if (!minimal)
    {
        const left = -160;
        const width = 296;
        const y = 100;
        const x = left + width * reading.revs;
        const along = (from: number, to: number) => (path: CanvasRenderingContext2D): void =>
        {
            path.moveTo(from, y);
            path.lineTo(to, y);
        };
        pen.line(path =>
        {
            for (let i = 0; i <= 24; i++)
            {
                const tick = left + width * i / 24;
                path.moveTo(tick, y);
                path.lineTo(tick, y - (i % 4 ? 10 : 20));
            }
        }, "ink", 1.8, { cap: "butt" });
        pen.line(along(left + width * redRpm / topRpm, left + width), "warn", 6, { cap: "butt" });
        pen.line(along(left, x), "ink", 6, { cap: "butt" });
        pen.line(path =>
        {
            path.moveTo(x, y - 27);
            path.lineTo(x, y + 2);
        }, "main", 5, { cap: "butt" });
        for (let i = 0; i <= topRpm / 1000; i++)
        {
            pen.text(String(i), left + width * i * 1000 / topRpm, y + 27, 17, i * 1000 >= redRpm ? "warn" : "ink", { strong: false });
        }
    }
    lamps(pen, reading, 136, -78, "right");
}

/** Steps of the rev display that can be told apart, so smaller changes don't redraw it. */
const revSteps: Record<Look["revs"], number> = { segments: arcs.segments.count, fine: 360, ruled: 600 };

/** The driving instruments. */
export const instrumentsPart: HudPart = {
    name: "instruments",
    side: "right",
    create: () =>
    {
        let reading: Reading = { speed: 0, gear: "N", revs: 0, pace: 0, lamps: [] };
        let sliding = 0;
        let slips = false;
        return {
            origin: ({ width, height }) => [width - 212, height - 205],
            box: [-250, -275, 212, 245],
            read: ({ vehicle, look, minimal, sweep, step }) =>
            {
                if (!vehicle?.occupied || vehicle.camera !== "chase") {return undefined;}
                const kmh = vehicle.speed * 3.6;
                const now = Math.max(...vehicle.wheels.map(wheel => wheel.scrub));
                sliding += (now - sliding) * (step > 0 ? 1 - Math.exp(-step * 9) : 1);
                slips = slipping(slips, sliding);
                const steps = revSteps[look.revs];
                const share = (value: number, of: number): number => Math.round(Math.min(1, value) * of) / of;
                const marks: [string, Role][] = [];
                if (vehicle.handbrake) {marks.push(["Handbrake", "warn"]);}
                if (vehicle.gear < 0) {marks.push(["Reverse", "ink"]);}
                if (slips) {marks.push(["Wheels slipping", "main"]);}
                reading = {
                    speed: steadySpeed(reading.speed, kmh),
                    // The automatic passes through neutral while it picks a gear.
                    gear: vehicle.shifting && vehicle.gear === 0 ? reading.gear : gearLabel(vehicle.gear),
                    revs: minimal ? 0 : share(vehicle.rpm / topRpm * Math.min(1, sweep * 1.2), steps),
                    pace: minimal || look.revs !== "fine" ? 0 : share(kmh / topSpeed, steps),
                    lamps: marks,
                };
                return JSON.stringify(reading);
            },
            draw: (pen, { look, minimal }) =>
            {
                if (look.revs === "ruled") {ruledCluster(pen, reading, minimal);}
                else {arcCluster(pen, reading, look.revs, minimal);}
            },
        };
    },
};
