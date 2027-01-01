import { MathUtils, Vector3 } from "three/webgpu";

import type { Surface } from "./panel-mesh.ts";
import { mirrored, panelMesh } from "./panel-mesh.ts";
import type { Corner, Placing } from "./pressed-plate.ts";
import { pressedPlate, rectangle } from "./pressed-plate.ts";
import type { ShellParts } from "./shell-parts.ts";
import { shell } from "./shell-parts.ts";
import type { parts } from "./vehicle-parts.ts";
import { frontLamps } from "./wagon-fittings.ts";

// The 4×4's doors, window frames, nose and bumpers, left out by `?off=shape`. Like the curved panels
// beside them in wagon-body.ts, they keep the box-centre frame of docs/UTILITY-4X4.md and every
// clear opening of the plain body, so the seat sees as much as before.

const { lerp, smootherstep } = MathUtils;
/** Distance of the flat neighbours' skin from the middle. */
const flush = 1.0685;
const edgeRadius = 0.005;
/** The front and rear door, from edge to edge. */
export const doorSpans = [[-1.124, 0.029], [0.035, 1.023]] as const;
const sill = { bottom: -0.5765, top: 0.1605 } as const;
/** Heights of the crease along the doors and of the pressed groove near their foot. */
const crease = -0.055;
const groove = -0.365;

/** How far a door's skin stands from the middle: a slight curve that folds at a soft crease and meets its neighbours flush. */
export function doorWidth(y: number, z: number): number
{
    const swell = smootherstep(z, -1.124, -0.8) * (1 - smootherstep(z, 0.72, 1.023));
    const away = y - crease;
    const fold = Math.hypot(away, 0.009) - 0.009;
    const pressed = doorSpans.reduce((sum, [from, to]) => sum + smootherstep(z, from + 0.05, from + 0.09) * (1 - smootherstep(z, to - 0.09, to - 0.05)), 0);
    const channel = 0.006 * (1 - smootherstep(Math.abs(y - groove), 0.006, 0.02)) * pressed;
    return flush + swell * (0.0135 - fold * (away > 0 ? 0.04 : 0.024)) - channel;
}

/** A door on the right of the car. */
function door([from, to]: readonly [number, number])
{
    const surface: Surface = (x, y, z) =>
    {
        const out = Math.abs(x) - doorWidth(y, z);
        // Both long edges turn in through a quarter circle.
        const over = Math.max(y - sill.top, sill.bottom - y);
        const radius = y > 0 ? 0.021 : 0.028;
        return Math.min(Math.max(out, over), -radius) + Math.hypot(Math.max(out + radius, 0), Math.max(over + radius, 0));
    };
    const { shoot, grid, roll, parts } = panelMesh(surface);
    const inner = 0.99;
    const heights = [0.05, -0.02, crease + 0.01, crease, crease - 0.01, -0.1, -0.22, groove + 0.022, groove + 0.013, groove + 0.005, groove - 0.005, groove - 0.013, groove - 0.022, -0.46];
    const [start, end] = [from + edgeRadius, to - edgeRadius];
    const ends = [0, 0.046, 0.06, 0.075, 0.09];
    const stations = [...ends.map(step => start + step), ...[1, 2, 3, 4].map(i => lerp(start + 0.09, end - 0.09, i / 5)), ...ends.map(step => end - step).reverse()];
    grid(stations.map(z =>
    {
        const turn = (y: number, angles: readonly number[]) => angles.map(degrees =>
        {
            const angle = degrees * Math.PI / 180;
            return shoot(new Vector3((flush - 0.032), y, z), new Vector3(Math.cos(angle), Math.sin(angle), 0), 0.2);
        });
        return [
            ...turn(0.125, [80, 56, 32, 0]),
            ...heights.map(y => shoot(new Vector3(inner, y, z), new Vector3(1, 0, 0), 0.2)),
            ...turn(-0.545, [-28, -54, -80]),
        ];
    }));
    roll(() => ({ radius: edgeRadius, depth: 0.022 }));
    return parts();
}

/** One side's outer window plates: [from, to] along the car at the foot, and the clear opening in it. */
const windows = [
    { from: -0.975, to: 0.029, opening: [-0.8885, -0.0475], raked: true },
    { from: 0.035, to: 1.023, opening: [0.1065, 0.9835], raked: false },
    { from: 1.029, to: 2.226, opening: [1.1365, 2.0885], raked: false },
] as const;
const frame = { bottom: 0.168, top: 0.634, outside: 1.0235 } as const;
/** The clear opening's height. */
const clear = { bottom: 0.194, top: 0.607 } as const;
/** How far the windscreen pillar leans back per metre of height. */
const rake = Math.tan(0.35);
const sheet = { depth: 0.03, roll: 0.006 } as const;
/** The seal shows this much inside the sheet metal. */
const seal = 0.016;

/** A window's outline, widened by `by` on every side. */
function windowOutline([from, to]: readonly [number, number], raked: boolean, radius: number, by = 0): Corner[]
{
    const lean = (y: number): number => raked ? (y - clear.bottom) * rake : 0;
    const [low, high] = [clear.bottom - by, clear.top + by];
    return [[from - by + lean(low), low, radius], [to + by, low, radius], [to + by, high, radius], [from - by + lean(high), high, radius]];
}

function sideWindows({ add, box }: ShellParts, side: number)
{
    const placing = (out: number): Placing => ({ origin: [side * out, 0, 0], u: [0, 0, 1], v: [0, 1, 0], face: [side, 0, 0] });
    for (const { from, to, opening, raked } of windows)
    {
        const lean = (y: number): number => from + (raked ? (y - clear.bottom) * rake : 0);
        const outline: Corner[] = [[lean(frame.bottom), frame.bottom, 0.008], [to, frame.bottom, 0.008], [to, frame.top, 0.008], [lean(frame.top), frame.top, 0.008]];
        add(pressedPlate(outline, [windowOutline(opening, raked, 0.06, seal)], sheet, placing(frame.outside)), shell.paint);
        // The seal stands back from the sheet and reaches in to the pane.
        add(pressedPlate(windowOutline(opening, raked, 0.07, seal + 0.012), [windowOutline(opening, raked, 0.046)], { depth: 0.05, roll: 0.005 }, placing(frame.outside - 0.008)), shell.rubber);
    }
    // Dark behind the joints that run up between the doors.
    for (const z of [0.032, 1.026]) {box(shell.seam, side * 1.004, 0.4, z, 0.006, 0.47, 0.03);}
}

/** The frames in the two rear doors and the sheet around them. */
function rearWindows({ add }: ShellParts)
{
    for (const side of [-1, 1])
    {
        const placing = (back: number): Placing => ({ origin: [0, 0, back], u: [side, 0, 0], v: [0, 1, 0], face: [0, 0, 1] });
        const opening = (by: number, radius: number): Corner[] => rectangle(0.101 - by, clear.bottom - by, 0.797 + by, clear.top - 0.001 + by, radius);
        add(pressedPlate(rectangle(0.004, 0.166, 0.9, 0.655, 0.008), [opening(seal, 0.06)], sheet, placing(2.2605)), shell.paint);
        add(pressedPlate(opening(seal + 0.012, 0.07), [opening(0, 0.046)], { depth: 0.05, roll: 0.005 }, placing(2.2525)), shell.rubber);
    }
}

/** Rounds the windscreen off with a seal in its own raked plane. */
function windscreenSeal({ add }: ShellParts)
{
    const [up, over] = [Math.cos(0.35), Math.sin(0.35)];
    add(pressedPlate(rectangle(-0.945, -0.262, 0.945, 0.262, 0.02), [rectangle(-0.907, -0.234, 0.907, 0.234, 0.042)], { depth: 0.012, roll: 0.004 }, {
        origin: [0, 0.405 + 0.006 * over, -0.851 - 0.006 * up], u: [-1, 0, 0], v: [0, up, over], face: [0, over, -up],
    }), shell.rubber);
}

/** Two doors a side with their seals, and every window frame. */
export function shapedSides(panels: ShellParts): void
{
    for (const span of doorSpans)
    {
        const { skin, recess } = door(span);
        for (const geometry of [mirrored(skin), skin]) {panels.add(geometry, shell.paint);}
        for (const geometry of [mirrored(recess), recess]) {panels.add(geometry, shell.seam);}
    }
    for (const side of [-1, 1]) {sideWindows(panels, side);}
    rearWindows(panels);
    windscreenSeal(panels);
}

/** A bumper of folded sheet: a channel between two lips, its ends swept back. `end` is its outermost z. */
function bumper({ add }: ShellParts, { y, height, end, back }: { y: number; height: number; end: number; back: number }): void
{
    const way = Math.sign(end);
    const outline = (inset: number): Corner[] =>
    {
        const [reach, tip] = [1.09 - inset, way * end - inset];
        return [[-reach, way * back, 0.012], [reach, way * back, 0.012], [reach, tip - 0.07, 0.03], [0.9 - inset / 2, tip, 0.05], [inset / 2 - 0.9, tip, 0.05], [-reach, tip - 0.07, 0.03]];
    };
    const layer = (top: number, depth: number, inset: number): void =>
    {
        // Pressed from above, and once more from below for the face that a walker sees under it.
        for (const up of [1, -1])
        {
            add(pressedPlate(outline(inset), [], { depth: depth / 2, roll: Math.min(0.006, depth / 3) }, {
                origin: [0, up > 0 ? top : top - depth, 0], u: [1, 0, 0], v: [0, 0, way], face: [0, up, 0],
            }), shell.steel);
        }
    };
    const lip = 0.026;
    layer(y + height / 2, lip, 0);
    layer(y + height / 2 - lip, height - 2 * lip, 0.014);
    layer(y - height / 2 + lip, lip, 0);
}

/** Where the headlamps and the grille sit behind the nose. */
const nose = { front: -2.31, grille: { reach: 0.598, bottom: -0.35, top: 0.008 }, lamp: { from: 0.655, to: 0.94, bottom: -0.262, top: -0.038 } } as const;

/** The front sheet with a recessed grille and lamps, and both bumpers. `panes` takes the glass of `fitted` lamps. */
export function shapedEnds(panels: ShellParts, panes: ReturnType<typeof parts>, fitted: boolean): void
{
    const { add, box } = panels;
    const { grille, lamp } = nose;
    const holes = [
        rectangle(-grille.reach, grille.bottom, grille.reach, grille.top, 0.05),
        ...[-1, 1].map(side => rectangle(Math.min(side * lamp.from, side * lamp.to), lamp.bottom, Math.max(side * lamp.from, side * lamp.to), lamp.top, 0.045)),
    ];
    add(pressedPlate(rectangle(-1.06, -0.455, 1.06, 0.075, 0.03), holes, { depth: 0.09, roll: 0.016 }, { origin: [0, 0, nose.front], u: [-1, 0, 0], v: [0, 1, 0], face: [0, 0, -1] }), shell.paint);
    // The grille's blades lean so that they catch the sky, with a dark core behind them.
    const pitch = (grille.top - grille.bottom) / 7;
    for (let i = 0; i < 7; i++)
    {
        box(shell.plastic, 0, grille.bottom + (i + 0.5) * pitch, -2.276, 2 * grille.reach + 0.02, 0.011, 0.042, 0.004, 0.42);
    }
    for (const x of [-0.3, 0, 0.3]) {box(shell.plastic, x, (grille.bottom + grille.top) / 2, -2.262, 0.018, grille.top - grille.bottom + 0.02, 0.03, 0.004);}
    box(shell.dark, 0, (grille.bottom + grille.top) / 2, -2.236, 2 * grille.reach + 0.06, grille.top - grille.bottom + 0.05, 0.01);
    for (const side of fitted ? [] : [-1, 1])
    {
        const [x, y] = [side * (lamp.from + lamp.to) / 2, (lamp.bottom + lamp.top) / 2];
        box(shell.plastic, x, y, -2.25, lamp.to - lamp.from + 0.03, lamp.top - lamp.bottom + 0.03, 0.012);
        box(shell.alloy, x, y, -2.268, 0.262, 0.196, 0.03, 0.012);
        box(shell.headlamp, x, y, -2.284, 0.242, 0.176, 0.024, 0.011);
        box(shell.plastic, side * 0.998, y, -2.309, 0.066, 0.196, 0.016, 0.007);
        box(shell.indicator, side * 0.998, y, -2.32, 0.048, 0.178, 0.02, 0.008);
    }
    if (fitted) {frontLamps(panels, panes, lamp, nose.front);}
    bumper(panels, { y: -0.525, height: 0.18, end: -2.35, back: -2.222 });
    bumper(panels, { y: -0.529, height: 0.146, end: 2.35, back: 2.144 });
}
