import type { BufferGeometry } from "three/webgpu";
import { CylinderGeometry, SphereGeometry, TorusGeometry, Vector3 } from "three/webgpu";

import { pressedPlate } from "./pressed-plate.ts";
import type { Spot } from "./sheet-shapes.ts";
import { mirrored, panel, symmetric, tube } from "./sheet-shapes.ts";
import type { ShellParts, Swatch } from "./shell-parts.ts";
import { shell, swatch } from "./shell-parts.ts";
import { put, stud } from "./wagon-fittings.ts";

// The quad's yellow bodywork, saddle, nose and lamps. Built for the right side and mirrored.

/** Everything bolted on in black plastic. */
const plastic = swatch("trim", 0x272624, 0.8);
const saddle = swatch("rubber", 0x1b1c1d, 0.72);
const bolt = swatch("metal", 0x8d8f88);
const lens = swatch("lamp", 0xfff3d2, 0.15);

/** A profile of corners `[x, y]` at one place along the quad. */
const at = (z: number, ...corners: readonly (readonly [number, number])[]): Spot[] => corners.map(([x, y]) => [x, y, z]);

/** Adds a part and its mirror image. */
export function both({ add }: ShellParts, geometry: BufferGeometry, made: Swatch): void
{
    add(mirrored(geometry), made);
    add(geometry, made);
}

const tank = [
    at(-0.46, [0, 0.425], [0.05, 0.43], [0.13, 0.405], [0.185, 0.345], [0.2, 0.29], [0.17, 0.25]),
    at(-0.3, [0, 0.47], [0.05, 0.47], [0.13, 0.445], [0.19, 0.37], [0.215, 0.28], [0.17, 0.215]),
    at(-0.12, [0, 0.485], [0.055, 0.485], [0.125, 0.455], [0.18, 0.37], [0.205, 0.255], [0.155, 0.17]),
    at(0.05, [0, 0.45], [0.05, 0.45], [0.108, 0.425], [0.16, 0.335], [0.185, 0.225], [0.147, 0.125]),
    at(0.18, [0, 0.365], [0.045, 0.365], [0.1, 0.35], [0.148, 0.275], [0.17, 0.17], [0.145, 0.055]),
    at(0.31, [0, 0.31], [0.04, 0.31], [0.09, 0.3], [0.138, 0.24], [0.156, 0.15], [0.14, 0.03]),
];
// The nose runs to a point between the lamps.
const hood: readonly Spot[][] = [
    [[0, 0.165, -0.955], [0.022, 0.178, -0.95], [0.075, 0.19, -0.9], [0.13, 0.19, -0.84]],
    [[0, 0.25, -0.86], [0.035, 0.274, -0.85], [0.12, 0.262, -0.82], [0.2, 0.222, -0.78]],
    [[0, 0.345, -0.7], [0.045, 0.372, -0.7], [0.15, 0.345, -0.68], [0.235, 0.28, -0.66]],
    [[0, 0.42, -0.54], [0.05, 0.444, -0.54], [0.145, 0.41, -0.54], [0.225, 0.335, -0.54]],
    [[0, 0.455, -0.4], [0.05, 0.472, -0.4], [0.125, 0.445, -0.4], [0.19, 0.37, -0.42]],
];
/** Side panels that stand proud of the tank and run down to a point behind the engine. */
const shroud = [
    at(-0.5, [0.19, 0.35], [0.236, 0.3], [0.214, 0.262]),
    at(-0.34, [0.185, 0.392], [0.252, 0.3], [0.212, 0.172]),
    at(-0.1, [0.16, 0.382], [0.232, 0.275], [0.196, 0.15]),
    at(0.1, [0.148, 0.305], [0.198, 0.22], [0.184, 0.115]),
    at(0.27, [0.143, 0.2], [0.166, 0.13], [0.158, 0.035]),
];
const frontFender = [
    at(-0.97, [0.262, 0.205], [0.35, 0.237], [0.45, 0.217], [0.5, 0.18]),
    at(-0.8, [0.215, 0.305], [0.33, 0.402], [0.452, 0.38], [0.528, 0.312]),
    at(-0.6, [0.19, 0.345], [0.315, 0.455], [0.43, 0.435], [0.528, 0.35]),
    at(-0.385, [0.18, 0.305], [0.305, 0.385], [0.41, 0.355], [0.503, 0.28]),
    at(-0.225, [0.17, 0.12], [0.275, 0.1], [0.35, 0.06], [0.408, 0]),
];
const rearFender = [
    at(0.205, [0.14, 0.03], [0.235, 0.015], [0.315, -0.03], [0.375, -0.08]),
    at(0.265, [0.14, 0.17], [0.262, 0.187], [0.37, 0.14], [0.45, 0.055]),
    at(0.4, [0.135, 0.28], [0.27, 0.348], [0.4, 0.332], [0.495, 0.268]),
    at(0.66, [0.12, 0.33], [0.258, 0.418], [0.405, 0.398], [0.51, 0.34]),
    at(0.86, [0.11, 0.375], [0.235, 0.46], [0.372, 0.455], [0.475, 0.392]),
    at(1, [0.1, 0.42], [0.19, 0.505], [0.295, 0.505], [0.368, 0.457]),
];

/** A black strip bolted over a fender's outer edge. */
function flare(parts: ShellParts, fender: readonly (readonly Spot[])[]): void
{
    const strip = fender.map(corners =>
    {
        const [, , facet = [0, 0, 0], edge = [0, 0, 0]] = corners;
        const down = new Vector3(edge[0] - facet[0], edge[1] - facet[1], 0).normalize();
        const out = new Vector3(-down.y, down.x, 0);
        const from = (along: number, off: number): Spot => [edge[0] + down.x * along + out.x * off, edge[1] + down.y * along + out.y * off, edge[2]];
        return [from(-0.05, 0.001), from(-0.046, 0.007), from(0.006, 0.01), from(0.028, -0.004), from(0.034, -0.03)];
    });
    const { face, back } = panel(strip, { out: [1, 0.6, 0], crease: 0.006, thick: 0.003 });
    both(parts, face, plastic);
    both(parts, back, plastic);
    for (const [i, points] of strip.entries())
    {
        const [, inner, outer] = points;
        if (!inner || !outer || i === 0 || i === strip.length - 1) {continue;}
        const middle = new Vector3(...inner).lerp(new Vector3(...outer), 0.45);
        const down = new Vector3(...outer).sub(new Vector3(...inner)).normalize();
        const face = new Vector3(-down.y, down.x, 0);
        const u = new Vector3().crossVectors(face, down);
        both(parts, put(stud(0.0095, 8), { origin: middle.toArray(), u: u.toArray(), v: down.negate().toArray(), face: face.toArray() }), bolt);
    }
}

/** Moulded skin with its darker back. */
function skin(parts: ShellParts, sections: readonly (readonly Spot[])[], out: Spot, pair: boolean): void
{
    const { face, back } = panel(sections, { out, crease: 0.009 });
    if (pair)
    {
        both(parts, face, shell.paint);
        both(parts, back, plastic);
        return;
    }
    parts.add(face, shell.paint);
    parts.add(back, plastic);
}

function seat(parts: ShellParts): void
{
    const { add } = parts;
    const rows = ([[-0.005, 0.462, 0.05], [0.05, 0.468, 0.085], [0.14, 0.42, 0.108], [0.28, 0.365, 0.122], [0.46, 0.35, 0.135], [0.64, 0.372, 0.138], [0.8, 0.415, 0.125], [0.9, 0.45, 0.1], [0.935, 0.445, 0.07]] as const)
        .map(([z, y, half]) => symmetric(at(z, [0, y], [half * 0.55, y - 0.004], [half * 0.9, y - 0.022], [half, y - 0.055], [half * 0.98, y - 0.1])));
    const { face, back } = panel(rows, { out: [0, 1, 0], crease: 0.03, flowing: true });
    add(face, saddle);
    add(back, plastic);
    // The seam where the cover's top is sewn to its sides.
    both(parts, tube(rows.slice(1, -1).map(points => points[7]).filter(point => point !== undefined).map(([x, y, z]): Spot => [x + 0.002, y + 0.004, z]), 0.0022, 0.05, 5), plastic);
}

/** Black hexagonal mesh between the lamps, over a dark hollow. */
function grille({ add, box }: ShellParts): void
{
    const [tilt, size] = [0.2, 0.0125];
    const place = (x: number, y: number, z: number): Spot => [x, y * Math.cos(tilt) + z * Math.sin(tilt) + 0.03, -0.885 - z * Math.cos(tilt) + y * Math.sin(tilt) * -1];
    const half = (y: number): number => 0.062 + (y + 0.13) * 0.2;
    for (let row = -9; row <= 7; row++)
    {
        const y = row * size * 1.5;
        for (let column = -10; column <= 10; column++)
        {
            const x = (column + (row % 2 ? 0.5 : 0)) * size * Math.sqrt(3);
            if (Math.abs(x) > half(y) || y < -0.125) {continue;}
            const corner = (k: number): Spot => place(x + size * Math.sin(k * Math.PI / 3), y + size * Math.cos(k * Math.PI / 3), 0);
            for (const k of [0, 1, 2]) {add(tube([corner(k), corner(k + 1)], 0.0021, 0, 4), plastic);}
        }
    }
    box(shell.seam, 0, 0.02, -0.84, 0.17, 0.26, 0.012, 0, -tilt);
    for (const side of [-1, 1]) {add(tube([place(side * 0.085, -0.135, -0.002), place(side * half(0.115), 0.115, -0.002)], 0.009, 0, 8), plastic);}
    add(tube([place(-0.085, -0.135, -0.002), place(0.085, -0.135, -0.002)], 0.009, 0, 8), plastic);
}

/** A slim lamp between hood and grille, swept back along the nose. */
function headlamp(parts: ShellParts): void
{
    const face = new Vector3(0.42, -0.06, -1).normalize();
    const u = new Vector3(-1, -0.16, -0.42);
    u.addScaledVector(face, -u.dot(face)).normalize();
    const v = new Vector3().crossVectors(face, u);
    const place = { origin: [0.163, 0.142, -0.904] as Spot, u: u.toArray(), v: v.toArray(), face: face.toArray() };
    const opening = [[-0.064, -0.018, 0.006], [0.058, -0.024, 0.006], [0.066, 0.016, 0.006], [-0.066, 0.02, 0.006]] as const;
    const on = (geometry: BufferGeometry) => put(geometry, place);
    both(parts, pressedPlate([[-0.082, -0.032, 0.012], [0.074, -0.04, 0.012], [0.082, 0.028, 0.012], [-0.084, 0.034, 0.012]], [opening], { depth: 0.03, roll: 0.004 }, place), plastic);
    both(parts, on(new CylinderGeometry(0.02, 0.012, 0.03, 20, 1, true).rotateX(Math.PI / 2).translate(-0.03, 0, -0.018)), shell.chrome);
    both(parts, on(new CylinderGeometry(0.02, 0.012, 0.03, 20, 1, true).rotateX(Math.PI / 2).translate(0.025, -0.003, -0.018)), shell.chrome);
    for (const x of [-0.03, 0.025]) {both(parts, on(new SphereGeometry(0.0155, 16, 8).scale(1, 1, 0.7).translate(x, x > 0 ? -0.003 : 0, -0.016)), lens);}
    both(parts, on(new TorusGeometry(0.021, 0.0025, 6, 20).translate(-0.03, 0, -0.004)), shell.silvered);
    both(parts, on(new TorusGeometry(0.021, 0.0025, 6, 20).translate(0.025, -0.003, -0.004)), shell.silvered);
    both(parts, pressedPlate(opening, [], { depth: 0.002, roll: 0.001 }, { ...place, origin: new Vector3(...place.origin).addScaledVector(face, -0.036).toArray() }), shell.silvered);
}

function tail(parts: ShellParts): void
{
    const { box, add } = parts;
    skin(parts, [[0.86, 0.375, 0.13], [0.93, 0.405, 0.125], [1, 0.428, 0.115]].map(([z = 0, y = 0, half = 0]) => symmetric(at(z, [0, y + 0.005], [half * 0.6, y], [half, y - 0.03]))), [0, 1, 0], false);
    box(plastic, 0, 0.375, 0.962, 0.2, 0.06, 0.06, 0.012, -0.2);
    box(shell.tailLamp, 0, 0.38, 0.993, 0.168, 0.036, 0.022, 0.009, -0.2);
    for (let i = -4; i <= 4; i++) {box(shell.redBowl, i * 0.0175, 0.38, 1.0045, 0.0025, 0.03, 0.003, 0, -0.2);}
    // A slim rack of bent tube over the tail.
    const black = shell.rack;
    add(tube([[-0.15, 0.35, 0.69], [-0.15, 0.53, 0.76], [-0.15, 0.545, 1.0], [0.15, 0.545, 1.0], [0.15, 0.53, 0.76], [0.15, 0.35, 0.69]], 0.0105, 0.05, 10), black);
    for (const x of [-0.05, 0.05]) {add(tube([[x, 0.53, 0.77], [x, 0.545, 1.0]], 0.0075, 0, 8), black);}
    add(tube([[-0.15, 0.53, 0.77], [0.15, 0.53, 0.77]], 0.009, 0, 8), black);
    both(parts, tube([[0.15, 0.543, 0.93], [0.155, 0.43, 0.9]], 0.0095, 0, 8), black);
}

/** Bodywork, saddle, nose, lamps and rear rack. */
export function quadBody(parts: ShellParts): void
{
    skin(parts, tank.map(symmetric), [0, 1, 0], false);
    skin(parts, hood.map(symmetric), [0, 1, 0], false);
    skin(parts, shroud, [1, 0.3, 0], true);
    for (const fender of [frontFender, rearFender])
    {
        skin(parts, fender, [0.2, 1, 0], true);
        flare(parts, fender);
    }
    seat(parts);
    grille(parts);
    headlamp(parts);
    tail(parts);
    // Fuel cap.
    parts.add(new CylinderGeometry(0.034, 0.038, 0.022, 24).translate(0, 0.495, -0.14), plastic);
    for (let i = 0; i < 12; i++)
    {
        const angle = i * Math.PI / 6;
        parts.box(plastic, 0.0365 * Math.cos(angle), 0.498, -0.14 + 0.0365 * Math.sin(angle), 0.007, 0.016, 0.007, 0.002);
    }
}
