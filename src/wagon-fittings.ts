import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BufferGeometry } from "three/webgpu";
import { CylinderGeometry, LatheGeometry, MathUtils, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three/webgpu";

import type { Corner, Placing } from "./pressed-plate.ts";
import { pressedPlate, rectangle } from "./pressed-plate.ts";
import type { ShellParts, Swatch } from "./shell-parts.ts";
import { shell } from "./shell-parts.ts";
import type { parts } from "./vehicle-parts.ts";
import { curvedSheet } from "./vehicle-parts.ts";

// The 4×4's small parts: lamps with a bowl behind glass, handles, hinges, mirrors, seats and what is
// bolted to the shell. `?off=parts` draws the boxes in wagon.ts and wagon-shape.ts instead. Each part is
// built lying in a plane that faces +z and then put in its place, and none reaches past the plain body.

type Panes = ReturnType<typeof parts>;
type Spot = readonly [x: number, y: number, z: number];

/** A place on the car's side, its rear or its nose, `out` being the way the part faces. Always turned, never mirrored. */
export function facing(origin: Spot, out: "side" | "rear" | "nose", side = 1): Placing
{
    if (out === "side") {return { origin, u: [0, 0, -side], v: [0, 1, 0], face: [side, 0, 0] };}
    const way = out === "rear" ? 1 : -1;
    return { origin, u: [way, 0, 0], v: [0, 1, 0], face: [0, 0, way] };
}

function put(geometry: BufferGeometry, { origin, u, v, face }: Placing): BufferGeometry
{
    return geometry.applyMatrix4(new Matrix4().makeBasis(new Vector3(...u), new Vector3(...v), new Vector3(...face)).setPosition(...origin));
}

/** A rod between two points, open at its ends. */
function rod(from: Spot, to: Spot, radius: number): BufferGeometry
{
    const [start, end] = [new Vector3(...from), new Vector3(...to)];
    const way = end.clone().sub(start);
    return new CylinderGeometry(radius, radius, way.length(), 10, 1, true)
        .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()))
        .translate(...start.add(end).divideScalar(2).toArray());
}

/** The low dome of a bolt or a rivet on a face at z = 0. */
const stud = (radius: number, sides = 6): BufferGeometry =>
    new LatheGeometry([new Vector2(radius, 0), new Vector2(radius * 0.72, radius * 0.5), new Vector2(0, radius * 0.66)], sides).rotateX(Math.PI / 2);

interface Lamp
{
    /** The clear opening. */
    width: number;
    height: number;
    /** From the glass to the bottom of the bowl. */
    depth: number;
    /** What the bowl mirrors with. A coloured one makes the whole lamp look coloured. */
    bowl: Swatch;
    bulb: Swatch;
    /** Flutes pressed into the glass. */
    flutes: number;
}

/** A reflector bowl with a bulb behind a fluted glass, which lies at z = 0. */
function lamp({ add }: ShellParts, panes: Panes, { width, height, depth, bowl, bulb, flutes }: Lamp, place: Placing)
{
    const [across, up] = [width / 2, height / 2];
    // A squarish mouth that turns round towards the bulb.
    const reach = (angle: number): number => (Math.abs(Math.cos(angle)) ** 5 + Math.abs(Math.sin(angle)) ** 5) ** -0.2;
    add(put(curvedSheet(24, 4, (s, t) =>
    {
        const angle = s * 2 * Math.PI;
        const size = 1 - t * 0.86;
        const round = (1 - t) * reach(angle) + t;
        return [across * size * round * Math.cos(angle), up * size * round * Math.sin(angle), -depth * (1 - size ** 2)];
    }), place), bowl);
    const small = Math.min(across, up);
    add(put(new CylinderGeometry(small * 0.27, small * 0.27, 0.006, 12).rotateX(Math.PI / 2).translate(0, 0, 0.003 - depth), place), shell.steel);
    add(put(new SphereGeometry(small * 0.2, 8, 6).scale(1, 1, 1.25).translate(0, 0, small * 0.2 - depth + 0.004), place), bulb);
    const glass = curvedSheet(flutes * 4, 4, (s, t) =>
    {
        const [u, v] = [2 * s - 1, 2 * t - 1];
        return [u * (across + 0.004), v * (up + 0.004), 0.005 * (1 - u ** 2) * (1 - v ** 2) + 0.0011 * Math.cos(s * flutes * 2 * Math.PI)];
    });
    panes.add(put(glass, place), 0xffffff, 0.05);
}

const clearLamp = { bowl: shell.chrome, bulb: shell.headlamp } as const;
const amberLamp = { bowl: shell.amberBowl, bulb: shell.rearIndicator } as const;
const redLamp = { bowl: shell.redBowl, bulb: shell.tailLamp } as const;

/** Headlamps set into the openings of the nose, and the indicators beside them. `openings` is one headlamp's. */
export function frontLamps(panels: ShellParts, panes: Panes, { from, to, bottom, top }: { from: number; to: number; bottom: number; top: number }, face: number): void
{
    const { add } = panels;
    const y = (bottom + top) / 2;
    for (const side of [-1, 1])
    {
        const x = side * (from + to) / 2;
        const [width, height] = [to - from, top - bottom];
        // A rubber ring seals the glass against the sheet.
        add(pressedPlate(rectangle(-width / 2 - 0.006, -height / 2 - 0.006, width / 2 + 0.006, height / 2 + 0.006, 0.045), [rectangle(0.015 - width / 2, 0.015 - height / 2, width / 2 - 0.015, height / 2 - 0.015, 0.034)], { depth: 0.014, roll: 0.005 }, facing([x, y, face + 0.014], "nose")), shell.plastic);
        lamp(panels, panes, { ...clearLamp, width: width - 0.026, height: height - 0.026, depth: 0.052, flutes: 11 }, facing([x, y, face + 0.02], "nose"));
        // The indicator stands a little proud, in a frame of its own.
        const beside = side * 0.998;
        add(pressedPlate(rectangle(-0.034, -0.1, 0.034, 0.1, 0.014), [rectangle(-0.024, -0.09, 0.024, 0.09, 0.01)], { depth: 0.026, roll: 0.004 }, facing([beside, y, face - 0.024], "nose")), shell.plastic);
        for (const half of [-1, 1])
        {
            lamp(panels, panes, { ...amberLamp, width: 0.05, height: 0.09, depth: 0.016, flutes: 4 }, facing([beside, y + half * 0.0455, face - 0.019], "nose"));
        }
    }
}

const chambers = [[0.01, amberLamp], [-0.117, redLamp], [-0.244, clearLamp]] as const;

/** A grip in a dished frame, with its lock. `towards` is the end of the frame the lock sits at, along the part's own x. */
export function handle({ add }: ShellParts, place: Placing, towards: number): void
{
    add(put(new RoundedBoxGeometry(0.196, 0.06, 0.004, 1, 0.0015).translate(0, 0, 0.0015), place), shell.dark);
    add(pressedPlate(rectangle(-0.11, -0.041, 0.11, 0.041, 0.018), [rectangle(-0.094, -0.027, 0.094, 0.027, 0.013)], { depth: 0.016, roll: 0.0045 }, {
        ...place, origin: place.origin.map((at, i) => at + 0.0105 * (place.face[i] ?? 0)) as unknown as Spot,
    }), shell.plastic);
    // Two posts carry the grip clear of the dish.
    for (const x of [-0.05, 0.05]) {add(put(new CylinderGeometry(0.007, 0.007, 0.018, 8).rotateX(Math.PI / 2).translate(x - towards * 0.016, 0.004, 0.009), place), shell.steel);}
    add(put(new RoundedBoxGeometry(0.138, 0.027, 0.012, 1, 0.0055).translate(-towards * 0.016, 0.004, 0.021), place), shell.alloy);
    add(put(new CylinderGeometry(0.0095, 0.0105, 0.012, 14).rotateX(Math.PI / 2).translate(towards * 0.074, 0, 0.008), place), shell.alloy);
    add(put(new RoundedBoxGeometry(0.0025, 0.011, 0.001, 1, 0.0004).translate(towards * 0.074, 0, 0.0143), place), shell.dark);
}

/** A hinge whose pin stands at x = 0, with a bolted leaf on the door, `towards` along the part's own x, and a short one on the post. */
export function hinge({ add }: ShellParts, place: Placing, towards: number): void
{
    add(put(new RoundedBoxGeometry(0.086, 0.058, 0.008, 1, 0.003).translate(towards * 0.05, 0, 0.004), place), shell.edge);
    add(put(new RoundedBoxGeometry(0.03, 0.058, 0.008, 1, 0.003).translate(-towards * 0.019, 0, 0.004), place), shell.edge);
    // Three knuckles round one pin.
    for (const y of [-0.0255, 0, 0.0255]) {add(put(new CylinderGeometry(0.0095, 0.0095, 0.0235, 8).translate(0, y, 0.008), place), shell.steel);}
    add(put(new CylinderGeometry(0.006, 0.006, 0.086, 6).translate(0, 0, 0.008), place), shell.steel);
    for (const [x, y] of [[0.034, 0.016], [0.034, -0.016], [0.076, 0]] as const) {add(put(stud(0.0075).translate(towards * x, y, 0.0078), place), shell.steel);}
}

/** Indicator, tail and reversing lamp on both corners, each in a chamber of its own, and what the rear doors hang and open by. */
export function rearFittings(panels: ShellParts, panes: Panes): void
{
    const [across, up, face] = [0.062, 0.057, 2.298];
    for (const side of [-1, 1])
    {
        const openings = chambers.map(([y]): Corner[] => rectangle(-across, y - up, across, y + up, 0.016));
        panels.add(pressedPlate(rectangle(-0.078, -0.321, 0.078, 0.087, 0.02), openings, { depth: 0.042, roll: 0.0045 }, facing([side * 0.975, 0, face], "rear")), shell.plastic);
        for (const [y, made] of chambers)
        {
            lamp(panels, panes, { ...made, width: 2 * across, height: 2 * up, depth: 0.026, flutes: 7 }, facing([side * 0.975, y, face - 0.007], "rear"));
        }
        for (const y of [-0.352, 0.118]) {hinge(panels, facing([side * 0.876, y, 2.259], "rear"), -side);}
    }
    handle(panels, facing([-0.144, -0.019, 2.259], "rear"), 1);
}

/** Door mirrors on two thin arms. The glass sits back in its housing. */
export function mirrors({ add }: ShellParts): void
{
    const z = -0.802;
    for (const side of [-1, 1])
    {
        const [x, middle] = [side * 1.26, 0.307];
        add(new RoundedBoxGeometry(0.188, 0.27, 0.062, 3, 0.03).translate(x, middle, z - 0.008), shell.plastic);
        const back: Placing = facing([x, middle, z + 0.039], "rear");
        add(pressedPlate(rectangle(-0.094, -0.135, 0.094, 0.135, 0.044), [rectangle(-0.081, -0.122, 0.081, 0.122, 0.034)], { depth: 0.036, roll: 0.005 }, back), shell.plastic);
        // Slightly domed, so that it gathers more of the road behind.
        add(put(curvedSheet(6, 8, (s, t) =>
        {
            const [u, v] = [2 * s - 1, 2 * t - 1];
            return [0.084 * u, 0.125 * v, -0.0095 - 0.003 * (u ** 2 + v ** 2)];
        }), back), shell.silvered);
        // Both arms stay low, where they hide no road from the seat.
        for (const [y, foot] of [[0.1875, 0.018], [0.2125, -0.012]] as const)
        {
            add(rod([side * 1.02, y, z - foot], [side * 1.2, y, z - 0.006], 0.0085), shell.plastic);
        }
        add(new RoundedBoxGeometry(0.014, 0.042, 0.042, 1, 0.004).translate(side * 1.027, 0.2, z), shell.steel);
    }
}

/** Seats sewn from panels: a middle between two bolsters, parted by the seams. */
export function seats({ add }: ShellParts): void
{
    const pad = (made: Swatch, at: Spot, size: Spot, bevel: number, tilt = 0): void =>
    {
        // Only the bolsters and headrests are round enough to need the finer bend.
        add(new RoundedBoxGeometry(...size, bevel > 0.04 ? 2 : 1, bevel).rotateX(tilt).translate(...at), made);
    };
    for (const side of [-1, 1])
    {
        for (const z of [-0.233, 0.73])
        {
            const x = side * 0.65;
            pad(shell.cushion, [x, -0.25, z], [0.356, 0.124, 0.536], 0.026);
            pad(shell.stitching, [x, -0.255, z], [0.5, 0.09, 0.49], 0.03);
            // The back leans, so what sits higher on it also sits further back.
            const lean = (up: number): number => z + 0.256 + up * Math.sin(0.13);
            pad(shell.stitching, [x, 0.069, z + 0.262], [0.49, 0.55, 0.11], 0.04, 0.13);
            for (const [up, tall] of [[-0.196, 0.2], [0.012, 0.208], [0.208, 0.178]] as const)
            {
                pad(shell.backrest, [x, 0.069 + up, lean(up)], [0.346, tall, 0.142], 0.02, 0.13);
            }
            for (const end of [-1, 1])
            {
                pad(shell.cushion, [x + end * 0.226, -0.241, z], [0.1, 0.142, 0.536], 0.045);
                pad(shell.backrest, [x + end * 0.221, 0.069, z + 0.25], [0.1, 0.597, 0.166], 0.046, 0.13);
                add(new CylinderGeometry(0.007, 0.007, 0.13, 8).translate(x + end * 0.07, 0.392, z + 0.29), shell.steel);
            }
            pad(shell.headrest, [x, 0.482, z + 0.3], [0.33, 0.19, 0.14], 0.055);
        }
    }
}

/** Round beads pressed into the roof, lower at their ends. They rise as high as the plain ribs. */
export function roofRibs({ add }: ShellParts): void
{
    const [half, length, middle, foot, rise] = [0.064, 2.64, 0.838, 0.7485, 0.0215];
    for (let i = -3; i <= 3; i++)
    {
        add(curvedSheet(10, 14, (s, t) =>
        {
            // Stations crowd at both ends, where the bead comes up.
            const along = t - 0.11 * Math.sin(4 * Math.PI * t) * 0.5 - 0.06 * Math.sin(2 * Math.PI * t);
            const across = 2 * s - 1;
            const end = MathUtils.clamp((0.5 - Math.abs(along - 0.5)) * length / 0.09, 0, 1);
            const swell = Math.max(0, Math.cos(across * Math.PI / 2)) ** 1.5 * Math.sin(end * Math.PI / 2) ** 1.5;
            return [i * 0.249 + half * across, foot + rise * swell, middle - length * (along - 0.5)];
        }), shell.paint);
    }
}

/** Rivets along the gutter, a fuel cap, flaps behind the wheels and eyes to tow by. */
export function fixings(panels: ShellParts, flaps: readonly number[]): void
{
    const { add, box } = panels;
    for (const side of [-1, 1])
    {
        for (let i = 0; i < 24; i++) {add(put(stud(0.0062, 5), facing([side * 1.0328, 0.652, -0.72 + i * 0.1265], "side", side)), shell.edge);}
        for (const z of flaps)
        {
            box(shell.rubber, side * 0.89, -0.64, z, 0.345, 0.29, 0.016, 0.007);
            box(shell.steel, side * 0.89, -0.527, z + 0.011, 0.3, 0.03, 0.008, 0.002);
            for (const x of [-0.11, 0, 0.11]) {add(put(stud(0.009), facing([side * 0.89 + x, -0.527, z + 0.0148], "rear")), shell.steel);}
        }
        // Forged eyes under both bumpers.
        for (const [z, x] of [[-2.285, 0.48], [2.285, 0.72]] as const)
        {
            add(new TorusGeometry(0.031, 0.0105, 8, 18).rotateY(Math.PI / 2).translate(side * x, -0.643, z), shell.steel);
            box(shell.steel, side * x, -0.607, z, 0.05, 0.022, 0.09, 0.005);
        }
    }
    const cap = facing([-1.0705, 0.1, 1.45], "side", -1);
    const profile = [[0.045, -0.006], [0.045, 0.002], [0.042, 0.005], [0.037, 0.005], [0.035, 0.002], [0.034, 0.002], [0.033, 0.011], [0.029, 0.0145], [0, 0.0155]] as const;
    add(put(new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 28).rotateX(Math.PI / 2), cap), shell.plastic);
    add(put(new RoundedBoxGeometry(0.05, 0.011, 0.009, 1, 0.003).translate(0, 0, 0.018), cap), shell.plastic);
}

/** Rubber straps that hold the bonnet down, hooked over a steel plate. */
export function straps({ box }: ShellParts, lift: number): void
{
    for (const side of [-1, 1])
    {
        const x = side * 0.874;
        box(shell.steel, x, 0.072 + lift, -1.989, 0.046, 0.01, 0.132, 0.003);
        box(shell.rubber, x, 0.083 + lift, -1.992, 0.026, 0.018, 0.1, 0.007);
        box(shell.rubber, x, 0.092 + lift, -2.03, 0.034, 0.02, 0.022, 0.007);
    }
}
