import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Material, Mesh } from "three/webgpu";
import { CylinderGeometry, Group, TorusGeometry } from "three/webgpu";

import type { Corner } from "./pressed-plate.ts";
import { pressedPlate, rectangle } from "./pressed-plate.ts";
import type { ShellParts } from "./shell-parts.ts";
import { shell, shellParts } from "./shell-parts.ts";
import { curvedSheet } from "./vehicle-parts.ts";
import { facing, put, rod, stud } from "./wagon-fittings.ts";
import type { Gear } from "./wagon-look.ts";

// What a 4×4 carries: a low roof rack with two recovery boards and a canvas bag on it, and a spare wheel on
// a rear door. Each is a piece of its own that a car's look asks for (`gear` in wagon-look.ts). All of it is
// for the eye only: what the car collides with ends at its roof and its bumper.

/** The rack's outline, half its width and its two ends along the car. It stays behind the roof's front edge, out of the driver's view. */
const rack = { half: 0.9, from: -0.5, to: 2.14, corner: 0.09, foot: 0.815, rail: 0.885, tube: 0.0145 } as const;
/** Top of the slats, which everything on the rack lies on. */
const floor = rack.foot + 0.014;

function roofRack({ add, box }: ShellParts)
{
    const { half, from, to, corner, foot, rail, tube } = rack;
    for (const y of [foot, rail])
    {
        for (const side of [-1, 1])
        {
            add(rod([side * half, y, from + corner], [side * half, y, to - corner], tube), shell.rack);
            const z = side < 0 ? from : to;
            add(rod([corner - half, y, z], [half - corner, y, z], tube), shell.rack);
            for (const [end, angle] of [[from, side > 0 ? 0 : Math.PI / 2], [to, side > 0 ? -Math.PI / 2 : Math.PI]] as const)
            {
                const inward = end === from ? corner : -corner;
                add(new TorusGeometry(corner, tube, 10, 6, Math.PI / 2).rotateZ(angle).rotateX(-Math.PI / 2).translate(side * (half - corner), y, end + inward), shell.rack);
            }
        }
    }
    const posts = 5;
    for (let i = 0; i < posts; i++)
    {
        const z = from + 0.16 + (to - from - 0.32) * i / (posts - 1);
        for (const side of [-1, 1])
        {
            add(rod([side * half, foot, z], [side * half, rail, z], 0.0105), shell.rack);
            // A bolted foot reaches out and down to the gutter.
            add(rod([side * half, foot, z], [side * 0.985, 0.757, z], 0.0125), shell.rack);
            box(shell.rack, side * 0.985, 0.75, z, 0.05, 0.014, 0.085, 0.004);
            for (const end of [-1, 1]) {add(stud(0.0075).rotateX(-Math.PI / 2).translate(side * 0.985, 0.757, z + end * 0.028), shell.steel);}
        }
    }
    for (const x of [-0.45, 0, 0.45])
    {
        for (const z of [from, to]) {add(rod([x, foot, z], [x, rail, z], 0.0105), shell.rack);}
    }
    const slats = 9;
    for (let i = 0; i < slats; i++)
    {
        box(shell.rack, 0, foot + 0.004, from + 0.14 + (to - from - 0.28) * i / (slats - 1), 2 * half, 0.02, 0.055, 0.005);
    }
}

/** A flat webbing strap across the load, pulled down to the slats at both ends. `over` is its height along x. */
function strap({ add, box }: ShellParts, z: number, [from, to]: readonly [number, number], over: (x: number) => number)
{
    add(curvedSheet(24, 1, (s, t) =>
    {
        const x = from + (to - from) * s;
        return [x, over(x), z + 0.019 - 0.038 * t];
    }), shell.webbing);
    // The cam buckle sits near the outer end.
    const x = from + (to - from) * 0.86;
    box(shell.steel, x, over(x) + 0.006, z, 0.05, 0.012, 0.046, 0.003);
}

const boards = { x: 0.52, z: 0.62, width: 0.33, length: 1.14, each: 0.036 } as const;

function recoveryBoards(panels: ShellParts)
{
    const { x, z, width, length, each } = boards;
    const [across, along] = [width / 2, length / 2];
    for (const [i, slip] of [0, 0.022].entries())
    {
        const top = floor + (i + 1) * each;
        const place = { origin: [x - slip * 0.4, top, z + slip], u: [0, 0, 1], v: [1, 0, 0], face: [0, 1, 0] } as const;
        const grips: Corner[][] = [-1, 1].flatMap(end => [-1, 1].map(side => rectangle(end * (along - 0.065) - 0.02, side * 0.07 - 0.05, end * (along - 0.065) + 0.02, side * 0.07 + 0.05, 0.015)));
        const slots = [-0.3, -0.1, 0.1, 0.3].map(at => rectangle(at - 0.055, -0.022, at + 0.055, 0.022, 0.012));
        panels.add(pressedPlate(rectangle(-along, -across, along, across, 0.045), [...grips, ...slots], { depth: 0.032, roll: 0.005 }, place), shell.board);
        // Under the openings the board is closed, or the roof would show through both.
        panels.box(shell.seam, x - slip * 0.4, top - 0.024, z + slip, width - 0.03, 0.004, length - 0.03);
        // Blunt teeth in staggered rows, which bite into the tread.
        for (let row = 0; row < 15; row++)
        {
            for (const column of row % 2 ? [-0.125, -0.06, 0.06, 0.125] : [-0.093, 0.093])
            {
                panels.add(put(new CylinderGeometry(0.006, 0.0125, 0.012, 6).rotateX(Math.PI / 2).translate((row - 7) * 0.058, column, 0.006), place), shell.board);
            }
        }
    }
    const top = floor + 2 * each + 0.0165;
    const reach = across + 0.05;
    for (const at of [-0.26, 0.26])
    {
        strap(panels, z + at, [x - reach, x + reach], over =>
        {
            const beyond = Math.max(0, Math.abs(over - x) - across + 0.01) / 0.06;
            return top - (top - floor) * Math.min(1, beyond) ** 0.8;
        });
    }
}

const bag = { x: -0.4, z: 0.66, half: 0.235, long: 0.56, up: 0.125, down: 0.095 } as const;
const bagStraps = [0.27, 0.73] as const;

/** A point of the bag's skin, `s` once round it and `t` from end to end, `proud` metres outside it. */
function bagSkin(s: number, t: number, proud = 0): [number, number, number]
{
    const { x, z, half, long, up, down } = bag;
    const angle = s * 2 * Math.PI;
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    const along = 2 * t - 1;
    // Full in the middle, slack towards the ends, drawn in by its straps.
    const drawn = bagStraps.reduce((sum, at) => sum + Math.exp(-(((t - at) / 0.045) ** 2)), 0);
    const full = (1 - 0.3 * Math.abs(along) ** 7) * (1 - 0.055 * drawn);
    const folds = proud ? 0 : 0.0045 * Math.sin(along * 23 + 2.2 * Math.sin(angle * 2)) * Math.sin(angle * 3 + along * 5) + 0.003 * Math.sin(along * 41 - angle * 4);
    const round = (Math.abs(c) ** 2.7 + Math.abs(n) ** 2.7) ** (-1 / 2.7);
    const slack = n > 0 ? 1 - 0.05 * Math.cos(along * 4.2 + 0.6) : 1;
    return [
        x + c * (half * full * round + folds + proud),
        floor + down + n * ((n > 0 ? up * slack : down) * full * round + (n > 0 ? folds : 0) + proud),
        z + along * long,
    ];
}

function canvasBag(panels: ShellParts)
{
    const { add, box } = panels;
    const { x, z, long } = bag;
    add(curvedSheet(44, 56, (s, t) => bagSkin(s, t)), shell.canvas);
    for (const end of [0, 1])
    {
        // A round panel closes each end, sewn in along a piped seam.
        const middle = floor + bag.down;
        add(curvedSheet(28, 4, (s, t) =>
        {
            const [px, py, pz] = bagSkin(end ? s : 1 - s, end);
            const size = 1 - t * 0.985;
            return [x + (px - x) * size, middle + (py - middle) * size, pz + (end ? 1 : -1) * 0.028 * (1 - size ** 2)];
        }), shell.canvas);
        add(curvedSheet(36, 6, (s, t) =>
        {
            const turn = t * 2 * Math.PI;
            const [px, py, pz] = bagSkin(s, end, 0.001 + 0.005 * Math.cos(turn));
            return [px, py, pz + 0.005 * Math.sin(turn)];
        }), shell.webbing);
    }
    for (const at of bagStraps)
    {
        add(curvedSheet(40, 1, (s, t) => bagSkin(s, at + (t - 0.5) * 0.036 / long / 2, 0.005)), shell.webbing);
        const [bx, by, bz] = bagSkin(0.13, at, 0.009);
        add(new RoundedBoxGeometry(0.046, 0.01, 0.05, 1, 0.003).rotateZ(-0.75).translate(bx, by, bz), shell.steel);
    }
    // The zip under its flap, and a carrying handle fallen to one side.
    add(curvedSheet(2, 40, (s, t) => bagSkin(0.238 + s * 0.024, 0.06 + t * 0.88, 0.0035)), shell.stitching);
    const [, top] = bagSkin(0.25, 0.5);
    add(new TorusGeometry(0.085, 0.009, 6, 16, Math.PI).scale(1, 0.55, 1.6).rotateY(Math.PI / 2).rotateZ(0.9).translate(x + 0.01, top - 0.004, z), shell.webbing);
    for (const side of [-1, 1]) {box(shell.webbing, x + 0.012, top + 0.001, z + side * 0.085, 0.05, 0.008, 0.03, 0.003);}
}

/** Where the spare wheel's middle is. It hangs low enough to leave most of the window above it clear, and behind the bumper. */
const spare = { x: 0.43, y: -0.17, z: 2.535 } as const;

/** The bracket on the rear door that carries the spare wheel. */
function carrier({ add, box }: ShellParts)
{
    const { x, y, z } = spare;
    const door = 2.259;
    add(pressedPlate(rectangle(-0.17, -0.15, 0.17, 0.15, 0.03), [], { depth: 0.012, roll: 0.004 }, facing([x, y + 0.04, door + 0.011], "rear")), shell.rack);
    for (const [u, v] of [[-0.14, -0.08], [0.14, -0.08], [-0.14, 0.16], [0.14, 0.16]] as const)
    {
        add(put(stud(0.011), facing([x + u, y + v, door + 0.011], "rear")), shell.steel);
        add(rod([x + u * 0.8, y + v * 0.8, door + 0.01], [x + u * 0.35, y + v * 0.35, z - 0.12], 0.014), shell.rack);
    }
    add(new CylinderGeometry(0.085, 0.085, 0.03, 20).rotateX(Math.PI / 2).translate(x, y, z - 0.125), shell.rack);
    // A plate across the hub, held by one large nut.
    box(shell.rack, x, y, z + 0.142, 0.15, 0.05, 0.012, 0.004);
    add(new CylinderGeometry(0.021, 0.021, 0.03, 6).rotateX(Math.PI / 2).translate(x, y, z + 0.16), shell.steel);
}

/** Builds every piece a car can carry. The result makes one car's own set, `wheel` being a road wheel to hang on the back. */
export function wagonGear(material: Material, wheel: Mesh)
{
    const piece = (name: Gear, build: (panels: ShellParts) => void): Mesh =>
    {
        const panels = shellParts();
        build(panels);
        return Object.assign(panels.mesh(material), { name });
    };
    const pieces = { rack: piece("rack", roofRack), boards: piece("boards", recoveryBoards), bag: piece("bag", canvasBag), spare: piece("spare", carrier) };
    return (wanted: readonly Gear[]): Group =>
    {
        const group = new Group();
        for (const name of wanted)
        {
            // Without the rack there is nothing for these to lie on.
            if ((name === "boards" || name === "bag") && !wanted.includes("rack")) {continue;}
            group.add(pieces[name].clone());
            if (name !== "spare") {continue;}
            const own = wheel.clone();
            own.name = "spare wheel";
            own.position.set(spare.x, spare.y, spare.z);
            own.rotation.set(0.35, -Math.PI / 2, 0, "ZYX");
            group.add(own);
        }
        return group;
    };
}
