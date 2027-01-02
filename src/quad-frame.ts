import type { BufferGeometry } from "three/webgpu";
import { CylinderGeometry, LatheGeometry, TorusGeometry, Vector2 } from "three/webgpu";

import { both } from "./quad-body.ts";
import type { Spot } from "./sheet-shapes.ts";
import { tube } from "./sheet-shapes.ts";
import type { ShellParts } from "./shell-parts.ts";
import { shell, swatch } from "./shell-parts.ts";
import { rod, stud } from "./wagon-fittings.ts";

// What shows under the quad's bodywork: tubular frame, engine, exhaust, footrests and front bumper.

/** Black powder coat on tubes. */
export const coatedTube = swatch("trim", 0x1e2021, 0.62);
const casting = swatch("metal", 0x7b7a73, 0.66);
const cover = swatch("metal", 0x8c8a82, 0.58);
const bare = swatch("metal", 0xa39d90, 0.6);
const dark = swatch("metal", 0x3a3c3b, 0.6);
/** A header pipe and silencer that have been hot and wet for years. */
const rusty = swatch("metal", 0x6a4630, 0.72);
const tinted = swatch("metal", 0x70645a, 0.5);
const blued = swatch("metal", 0x4c4f63, 0.45);

function frame(parts: ShellParts): void
{
    const { add, box } = parts;
    const pair = (points: readonly Spot[], radius = 0.0155, bend = 0.06) => { both(parts, tube(points, radius, bend, 10), coatedTube); };
    pair([[0.1, -0.165, -0.84], [0.13, -0.175, -0.55], [0.145, -0.175, 0.2], [0.135, -0.1, 0.33], [0.115, 0.08, 0.42], [0.105, 0.27, 0.88]]);
    pair([[0.045, 0.34, -0.5], [0.12, 0.27, -0.26], [0.14, 0.17, 0.06], [0.125, 0.19, 0.4], [0.1, 0.32, 0.9]]);
    pair([[0.05, 0.33, -0.45], [0.135, 0.12, -0.3], [0.147, -0.17, -0.14]], 0.017);
    pair([[0.14, 0.17, 0.08], [0.147, -0.17, 0.22]], 0.014);
    pair([[0.1, -0.16, -0.82], [0.095, 0.08, -0.77], [0.05, 0.32, -0.5]]);
    pair([[0.13, -0.17, -0.5], [0.1, 0.1, -0.58], [0.06, 0.3, -0.52]], 0.0135);
    for (const [x, y, z] of [[0.1, -0.165, -0.83], [0.13, -0.175, -0.5], [0.095, 0.1, -0.74], [0.145, -0.175, 0.18], [0.115, 0.1, 0.43], [0.105, 0.27, 0.86]] as const) {add(rod([-x, y, z], [x, y, z], 0.0125), coatedTube);}
    // Steering head.
    add(rod([0, 0.43, -0.42], [0, 0.2, -0.52], 0.026), coatedTube);
    add(rod([0, 0.3, -0.48], [0, -0.14, -0.68], 0.011), dark);
    // Skid plate under nose and engine, and the tray that closes the tail from below.
    box(bare, 0, -0.197, -0.18, 0.25, 0.005, 0.72, 0.002);
    box(bare, 0, -0.185, -0.7, 0.19, 0.005, 0.32, 0.002, -0.05);
    box(shell.plastic, 0, 0.285, 0.64, 0.21, 0.03, 0.56, 0.012, -0.2);
    // Airbox and battery fill the room behind the engine.
    box(shell.plastic, 0, 0.17, 0.3, 0.19, 0.17, 0.2, 0.03, -0.12);
    box(shell.plastic, 0, 0.18, -0.6, 0.11, 0.14, 0.12, 0.02, 0.3);
}

/** A stack of thin fins with rounded ends round a cylinder. */
function engine(parts: ShellParts): void
{
    const { add, box } = parts;
    box(casting, 0, -0.085, 0.01, 0.19, 0.15, 0.27, 0.045);
    box(casting, 0, -0.055, 0.1, 0.16, 0.13, 0.17, 0.04);
    for (const side of [-1, 1])
    {
        const face = (geometry: BufferGeometry) => geometry.rotateZ(-side * Math.PI / 2);
        add(face(new CylinderGeometry(0.073, 0.08, 0.034, 40)).translate(side * 0.11, -0.082, -0.045), cover);
        add(face(new CylinderGeometry(0.058, 0.064, 0.012, 40)).translate(side * 0.131, -0.082, -0.045), cover);
        add(new TorusGeometry(0.046, 0.0026, 6, 40).rotateY(Math.PI / 2).translate(side * 0.1375, -0.082, -0.045), casting);
        add(face(new CylinderGeometry(0.05, 0.056, 0.03, 32)).translate(side * 0.103, -0.078, 0.085), cover);
        for (let i = 0; i < 8; i++)
        {
            const angle = i * Math.PI / 4 + 0.2;
            add(stud(0.006).rotateY(side * Math.PI / 2).translate(side * 0.1275, -0.082 + 0.07 * Math.sin(angle), -0.045 + 0.07 * Math.cos(angle)), bare);
        }
    }
    // The barrel leans a little forward. Fins are cut from one size of plate, shorter towards the foot.
    const lean = -0.14;
    const up = (distance: number): readonly [number, number] => [-0.02 + distance * Math.cos(lean), -0.03 + distance * Math.sin(lean)];
    const put = (made: typeof casting, distance: number, width: number, height: number, depth: number, bevel: number): void =>
    {
        const [y, z] = up(distance);
        box(made, 0, y, z, width, height, depth, bevel, lean);
    };
    put(dark, 0.1, 0.118, 0.22, 0.118, 0.03);
    for (let i = 0; i < 9; i++) {put(casting, 0.015 + i * 0.0145, 0.158 + 0.0015 * i, 0.0052, 0.155 + 0.0015 * i, 0.0024);}
    put(casting, 0.15, 0.15, 0.016, 0.15, 0.006);
    for (let i = 0; i < 4; i++) {put(casting, 0.17 + i * 0.0145, 0.176, 0.0052, 0.17, 0.0024);}
    put(cover, 0.235, 0.118, 0.034, 0.14, 0.014);
    for (const [x, z] of [[-0.05, -0.1], [0.05, -0.1], [-0.05, 0], [0.05, 0]] as const) {add(stud(0.008).rotateX(-Math.PI / 2).translate(x, 0.232, z), bare);}
    // Ignition lead, intake and the oil line.
    add(tube([[-0.085, 0.14, -0.06], [-0.13, 0.155, -0.08], [-0.12, 0.23, -0.16], [-0.05, 0.27, -0.24]], 0.0042, 0.05, 6), shell.plastic);
    add(rod([-0.065, 0.135, -0.055], [-0.1, 0.143, -0.064], 0.0085), shell.plastic);
    add(rod([0, 0.155, 0.03], [0, 0.165, 0.2], 0.031), shell.plastic);
    box(casting, 0, 0.158, 0.105, 0.085, 0.095, 0.06, 0.014);
    add(tube([[0.085, -0.02, 0.06], [0.125, 0.02, 0.05], [0.115, 0.14, 0.0], [0.07, 0.17, -0.02]], 0.004, 0.04, 6), dark);
    // Gear lever and brake pedal.
    add(tube([[-0.11, -0.1, 0.09], [-0.16, -0.115, 0.08], [-0.17, -0.12, -0.05], [-0.215, -0.118, -0.06]], 0.0065, 0.03, 8), bare);
    add(tube([[0.15, -0.14, 0.12], [0.17, -0.13, 0.06], [0.175, -0.11, -0.08], [0.225, -0.108, -0.09]], 0.007, 0.03, 8), bare);
}

function exhaust({ add }: ShellParts): void
{
    const bend: Spot[] = [[0.02, 0.15, -0.09], [0.035, 0.15, -0.19], [0.1, 0.05, -0.215], [0.168, -0.02, -0.12], [0.172, 0, 0.1], [0.166, 0.07, 0.24], [0.15, 0.15, 0.42], [0.15, 0.2, 0.56]];
    add(tube(bend, 0.0185, 0.075, 12), rusty);
    add(rod([0.02, 0.15, -0.095], [0.022, 0.15, -0.115], 0.029), dark);
    const [x, y, z] = [0.15, 0.185, 0.52];
    // Along its own axis, from the pipe to the outlet.
    const turned = (profile: readonly (readonly [number, number])[]) => new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 32).rotateX(Math.PI / 2 - 0.2).translate(x, y, z);
    add(turned([[0.018, 0], [0.024, 0.02], [0.054, 0.06]]), blued);
    add(turned([[0.054, 0.06], [0.0565, 0.066], [0.0565, 0.078], [0.054, 0.084], [0.054, 0.33], [0.0565, 0.336], [0.0565, 0.348], [0.054, 0.354]]), tinted);
    add(turned([[0.054, 0.354], [0.046, 0.385], [0.03, 0.41], [0.027, 0.416], [0.027, 0.45]]), rusty);
    add(turned([[0.027, 0.45], [0.024, 0.452], [0.0225, 0.45], [0.0225, 0.38], [0, 0.38]]), dark);
    add(rod([0.15, 0.27, 0.72], [0.1, 0.33, 0.7], 0.008), coatedTube);
}

/** Toothed bare-metal footrests in a guard, which a boot has polished. */
function footrests(parts: ShellParts): void
{
    const plate = (x: number, y: number, z: number, width: number, height: number, depth: number, bevel: number): void =>
    {
        for (const side of [-1, 1]) {parts.box(bare, side * x, y, z, width, height, depth, bevel);}
    };
    for (const x of [0.2, 0.245, 0.29, 0.335]) {plate(x, -0.178, 0.035, 0.0055, 0.028, 0.235, 0.002);}
    for (const z of [-0.083, 0.153]) {plate(0.268, -0.178, z, 0.142, 0.028, 0.0055, 0.002);}
    for (const x of [0.2, 0.335])
    {
        for (let i = 0; i < 9; i++) {plate(x, -0.161, -0.07 + i * 0.026, 0.006, 0.012, 0.012, 0.0015);}
    }
    for (let i = 1; i < 6; i++) {plate(0.268, -0.18, -0.083 + i * 0.0393, 0.135, 0.02, 0.0045, 0.0015);}
    for (const z of [-0.06, 0.13]) {both(parts, rod([0.14, -0.178, z], [0.2, -0.178, z], 0.011), coatedTube);}
    // Keeps a heel off the rear tyre.
    both(parts, tube([[0.335, -0.18, 0.14], [0.345, -0.13, 0.2], [0.33, -0.03, 0.215], [0.2, 0.0, 0.24], [0.13, 0.0, 0.3]], 0.0095, 0.04, 8), coatedTube);
}

function bumper(parts: ShellParts): void
{
    parts.add(tube([[-0.1, -0.165, -0.82], [-0.105, -0.15, -0.96], [-0.15, 0.06, -1.005], [0.15, 0.06, -1.005], [0.105, -0.15, -0.96], [0.1, -0.165, -0.82]], 0.0155, 0.06, 12), coatedTube);
    parts.add(rod([-0.115, -0.09, -0.975], [0.115, -0.09, -0.975], 0.012), coatedTube);
    both(parts, tube([[0.125, 0.055, -1.0], [0.125, 0.045, -0.92], [0.096, 0.06, -0.775]], 0.011, 0.04, 8), coatedTube);
}

/** Frame, engine, exhaust, footrests and front bumper. */
export function quadFrame(parts: ShellParts): void
{
    frame(parts);
    engine(parts);
    exhaust(parts);
    footrests(parts);
    bumper(parts);
}
