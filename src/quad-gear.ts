import { BoxGeometry, CylinderGeometry, LatheGeometry, Vector2 } from "three/webgpu";

import { quad } from "./car.ts";
import { both } from "./quad-body.ts";
import { coatedTube } from "./quad-frame.ts";
import type { Spot } from "./sheet-shapes.ts";
import { panel, tube } from "./sheet-shapes.ts";
import type { ShellParts } from "./shell-parts.ts";
import { shell, swatch } from "./shell-parts.ts";
import { rod, stud } from "./wagon-fittings.ts";

// The quad's moving parts: wheels, arms, axle, springs and handlebars. Each stands round its own pivot.

const tyre = swatch("rubber", 0x1d1c1b, 0.9);
const rim = swatch("trim", 0x1b1d1e, 0.5);
const nut = swatch("metal", 0xa08345, 0.5);
const grey = swatch("metal", 0x605d56, 0.6);
const plain = swatch("metal", 0x94948d, 0.5);
const black = swatch("trim", 0x242423, 0.78);

/** Where the arms hang on the frame, as x and y, and how far out the wheel carriers stand. */
export const hangs = { lower: [0.11, -0.16], upper: [0.1, -0.05], carrier: 0.335, lowerBall: -0.065, upperBall: 0.06 } as const;

/** A fat block-tread tyre on a black steel rim, turning round x. Its blocks end on the cylinder used for contacts. */
export function quadWheel({ add }: ShellParts): void
{
    const { radius, tyreWidth } = quad;
    const half = tyreWidth / 2;
    const bead = radius * 0.5;
    const turned = (profile: readonly (readonly [number, number])[], sides = 48) => new LatheGeometry(profile.map(([r, x]) => new Vector2(r, x)), sides).rotateZ(-Math.PI / 2);
    const wall = [[bead, 0.7], [radius * 0.56, 0.86], [radius * 0.68, 0.97], [radius * 0.8, 0.97], [radius * 0.89, 0.86], [radius * 0.925, 0.7]] as const;
    add(turned([...wall.map(([r, x]) => [r, -x * half] as const), ...wall.map(([r, x]) => [r, x * half] as const).reverse()], 72), tyre);
    const count = 15;
    for (let i = 0; i < count; i++)
    {
        for (const [row, x, width, long, lift] of [[0, 0.2, 0.036, 0.05, 0], [1, 0.62, 0.042, 0.056, 0.006], [2, 0.9, 0.024, 0.046, 0.034]] as const)
        {
            for (const side of [-1, 1])
            {
                // Blocks narrow towards the ground and lean in with the shoulder.
                const block = new BoxGeometry(width, 0.034, long);
                const at = block.getAttribute("position");
                for (let k = 0; k < at.count; k++) {if (at.getY(k) > 0) {at.setXYZ(k, at.getX(k) * 0.8, at.getY(k), at.getZ(k) * 0.82);}}
                block.computeVertexNormals();
                const angle = (i + (side > 0 ? 0.5 : 0) + row * 0.5) * 2 * Math.PI / count;
                const top = Math.sqrt(radius ** 2 - (long * 0.41) ** 2) - 0.0005;
                add(block.rotateZ(-side * row * (row === 2 ? 0.42 : 0.1)).translate(side * x * half * (row === 2 ? 0.96 : 1), top - 0.017 - lift - row * 0.0015, 0).rotateX(angle), tyre);
            }
        }
    }
    // Rolled lips, a deep well and a dish with round holes.
    for (const side of [-1, 1])
    {
        const lip: (readonly [number, number])[] = [[bead - 0.012, side * half * 0.45], [bead - 0.012, side * half * 0.74], [bead + 0.002, side * half * 0.8], [bead + 0.007, side * half * 0.76], [bead + 0.002, side * half * 0.7]];
        add(turned(side > 0 ? lip.reverse() : lip), rim);
    }
    const well = bead - 0.012;
    for (const side of [-1, 1])
    {
        const shape: (readonly [number, number])[] = [[well, side * half * 0.45], [well - 0.004, side * half * 0.12], [0.118, side * half * 0.2], [0.07, side * half * 0.34], [0.046, side * half * 0.36], [0, side * half * 0.36]];
        add(turned(side > 0 ? shape : [...shape].reverse()), rim);
        for (let i = 0; i < 8; i++)
        {
            const angle = i * Math.PI / 4;
            add(new CylinderGeometry(0.0125, 0.0125, 0.003, 16).rotateZ(Math.PI / 2).translate(side * half * 0.285, 0.096 * Math.cos(angle), 0.096 * Math.sin(angle)), shell.seam);
        }
        for (let i = 0; i < 4; i++)
        {
            const angle = i * Math.PI / 2 + 0.4;
            add(stud(0.0085).scale(1, 1, 2.4).rotateY(side * Math.PI / 2).translate(side * half * 0.36, 0.045 * Math.cos(angle), 0.045 * Math.sin(angle)), nut);
        }
        add(new CylinderGeometry(0.021, 0.024, 0.03, 20).rotateZ(-side * Math.PI / 2).translate(side * half * 0.46, 0, 0), grey);
    }
}

/** An A-shaped front arm on the right, hanging at its inner end and reaching `length` along x. */
export function frontArm({ add }: ShellParts, length: number, lower: boolean): void
{
    const spread = lower ? 0.15 : 0.1;
    const radius = lower ? 0.0145 : 0.0125;
    for (const side of [-1, 1])
    {
        add(tube([[0, 0, side * spread], [length, 0, side * 0.012]], radius, 0, 10), coatedTube);
        add(rod([0, 0, side * spread - 0.024], [0, 0, side * spread + 0.024], radius + 0.006), coatedTube);
    }
    if (lower) {add(rod([length * 0.5, 0, -spread * 0.54], [length * 0.5, 0, spread * 0.54], 0.011), coatedTube);}
    add(new CylinderGeometry(0.019, 0.019, 0.034, 14).translate(length, 0, 0), grey);
}

/** What carries a front wheel on the right and turns with it. */
export function carrier({ add, box }: ShellParts): void
{
    add(tube([[hangs.carrier - 0.46, hangs.lowerBall, 0], [-0.1, 0, 0.004], [hangs.carrier - 0.46, hangs.upperBall, 0]], 0.017, 0.03, 10), grey);
    add(rod([-0.115, 0, 0], [-0.03, 0, 0], 0.024), grey);
    add(new CylinderGeometry(0.083, 0.083, 0.004, 40).rotateZ(Math.PI / 2).translate(-0.066, 0, 0), plain);
    box(grey, -0.068, 0.035, 0.07, 0.036, 0.065, 0.045, 0.01, 0.5);
    add(rod([-0.11, -0.005, 0.01], [-0.13, -0.005, 0.085], 0.009), grey);
}

/** A spring over its damper, from 0 up to 1 along y. Stretched to its length each frame. */
export function strut({ add }: ShellParts, length: number): void
{
    const coils: Spot[] = Array.from({ length: 7 * 12 + 1 }, (_, i) =>
    {
        const turn = i * Math.PI / 6;
        return [0.031 * Math.cos(turn), (0.2 + 0.58 * i / 84) * length, 0.031 * Math.sin(turn)];
    });
    add(tube(coils, 0.0055, 0, 6), plain);
    add(rod([0, 0.02 * length, 0], [0, 0.5 * length, 0], 0.011), plain);
    add(new CylinderGeometry(0.021, 0.021, 0.5 * length, 16).translate(0, 0.7 * length, 0), grey);
    for (const y of [0.19, 0.79]) {add(new CylinderGeometry(0.037, 0.037, 0.008, 24).translate(0, y * length, 0), black);}
    for (const y of [0, 1]) {add(new CylinderGeometry(0.016, 0.016, 0.032, 14).rotateX(Math.PI / 2).translate(0, y * length, 0), grey);}
}

/** The rear swingarm from its pivot back to the axle, `length` behind it. */
export function swingarm(parts: ShellParts, length: number): void
{
    both(parts, tube([[0.1, 0, 0], [0.085, 0, length * 0.5], [0.07, 0, length]], 0.02, 0.05, 10), coatedTube);
    parts.add(rod([-0.118, 0, 0], [0.118, 0, 0], 0.022), coatedTube);
    parts.add(rod([-0.088, 0.005, length * 0.5], [0.088, 0.005, length * 0.5], 0.016), coatedTube);
    parts.add(rod([-0.11, 0, length], [0.11, 0, length], 0.034), grey);
}

/** The solid rear axle with its chain wheel and brake disc, from wheel to wheel. It turns with them. */
export function rearAxle({ add }: ShellParts): void
{
    add(rod([-0.44, 0, 0], [0.44, 0, 0], 0.0165), grey);
    for (const side of [-1, 1]) {add(rod([side * 0.36, 0, 0], [side * 0.44, 0, 0], 0.03), grey);}
    add(new CylinderGeometry(0.09, 0.09, 0.005, 40).rotateZ(Math.PI / 2).translate(0.145, 0, 0), plain);
    add(new CylinderGeometry(0.083, 0.083, 0.006, 36).rotateZ(Math.PI / 2).translate(-0.145, 0, 0), grey);
    for (let i = 0; i < 30; i++) {add(new BoxGeometry(0.0055, 0.014, 0.009).translate(-0.145, 0.088, 0).rotateX(i * Math.PI / 15), grey);}
}

/** Handlebars round the steering head, with grips, levers, guards and what is clamped on. */
export function handlebars(parts: ShellParts): void
{
    const { add, box } = parts;
    add(tube([[-0.43, 0.135, 0.125], [-0.235, 0.15, 0.045], [-0.1, 0.055, -0.005], [0.1, 0.055, -0.005], [0.235, 0.15, 0.045], [0.43, 0.135, 0.125]], 0.0115, 0.07, 12), coatedTube);
    add(rod([0, 0.01, -0.002], [0, -0.09, 0.02], 0.022), coatedTube);
    box(grey, 0, 0.012, -0.002, 0.14, 0.024, 0.06, 0.008);
    for (const side of [-1, 1])
    {
        box(plain, side * 0.045, 0.053, -0.005, 0.034, 0.046, 0.05, 0.01);
        for (const z of [-0.022, 0.012]) {add(stud(0.006).rotateX(-Math.PI / 2).translate(side * 0.045, 0.0755, z), coatedTube);}
    }
    box(black, 0, 0.082, -0.028, 0.08, 0.016, 0.055, 0.006, 0.35);
    // Everything out here lies along the grip, which runs out, back and a little down.
    const along = (t: number, up = 0, back = 0): Spot => [0.235 + 0.195 * t, 0.15 - 0.015 * t + up, 0.045 + 0.08 * t + back];
    both(parts, tube([along(0.38), along(1)], 0.0165, 0, 14), shell.rubber);
    for (let i = 0; i < 12; i++) {both(parts, rod(along(0.43 + i * 0.045), along(0.445 + i * 0.045), 0.0178), shell.rubber);}
    both(parts, rod(along(0.35), along(0.38), 0.024), shell.rubber);
    both(parts, rod(along(1), along(1.03), 0.0185), grey);
    both(parts, rod(along(0.1), along(0.3), 0.021), black);
    both(parts, tube([along(0.12, -0.004, -0.02), along(0.25, -0.006, -0.055), along(0.95, -0.012, -0.05)], 0.0052, 0.03, 8), plain);
    box(grey, 0.255, 0.182, 0.045, 0.055, 0.03, 0.036, 0.007);
    box(black, 0.255, 0.2, 0.045, 0.05, 0.007, 0.032, 0.003);
    both(parts, rod(along(0.2, 0, 0), along(0.2, 0.02, 0.004), 0.01), black);
    box(shell.redBowl, -0.262, 0.158, 0.073, 0.012, 0.01, 0.006, 0.002);
    // Guards bend round the front of the hands.
    const guard = [[0.05, 0.02, 0.03], [0.3, 0.05, 0.045], [0.75, 0.05, 0.052], [1.1, 0.03, 0.045], [1.28, -0.005, 0.025]].map(([t = 0, high = 0, low = 0]) =>
    {
        const back = t > 1 ? 0.06 * (t - 1) / 0.28 : 0;
        return [along(t, high, -0.07 + back), along(t, high * 0.35, -0.088 + back), along(t, -low, -0.075 + back)];
    });
    const { face, back } = panel(guard, { out: [0.3, 0, -1], crease: 0.012, thick: 0.003 });
    both(parts, face, black);
    both(parts, back, black);
    both(parts, rod(along(0.15), along(0.2, 0, -0.082), 0.006), black);
    // Cables and the brake hose, drooping to the steering head.
    for (const [from, to, lift] of [[0.245, 0.03, 0.19], [-0.245, -0.03, 0.2], [-0.25, -0.012, 0.16]] as const) {add(tube([[from, 0.165, 0.035], [from * 0.62, lift, -0.055], [to * 2.5, 0.08, -0.085], [to, -0.05, -0.05]], 0.0036, 0.09, 6), black);}
}
