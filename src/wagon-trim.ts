import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BufferGeometry, Material } from "three/webgpu";
import { CylinderGeometry, MathUtils, Vector3 } from "three/webgpu";

import { mirrored } from "./panel-mesh.ts";
import { pressedPlate, rectangle } from "./pressed-plate.ts";
import { shell, shellParts } from "./shell-parts.ts";
import { curvedSheet } from "./vehicle-parts.ts";
import type { Arch } from "./wagon-body.ts";
import { arches } from "./wagon-body.ts";
import { facing, put, stud } from "./wagon-fittings.ts";
import { doorSpans, doorWidth } from "./wagon-shape.ts";

// Black plastic bolted round the 4×4's wheel openings and along the foot of its doors. A car wears it or
// not (`trim` in wagon-look.ts); `?off=trim` leaves it off. It keeps every opening as wide as the sheet
// metal does, so it clears the tyres wherever that does.

const { lerp, smoothstep } = MathUtils;

/** How far the trim reaches over the opening's edge, to hide the sheet metal's own lip. */
const over = 0.007;
/** How wide it is above the wheel. The front wing rounds off just above that. */
const above = 0.05;
/**
 * How wide it is towards the front and the back of the car, beside the wheel and at its foot. `lean` is how far
 * its return runs on into the opening, as the sheet metal behind it does. In front of the front wheel it has to
 * stay short of the tyre on full lock.
 */
const beside = {
    front: [{ upper: 0.06, foot: 0.028, lean: 0.0025 }, { upper: 0.07, foot: 0.07, lean: 0.006 }],
    rear: [{ upper: 0.076, foot: 0.076, lean: 0.006 }, { upper: 0.062, foot: 0.056, lean: 0.006 }],
} as const;
/** The bumpers start here. Towards them the trim gets narrow and lies flatter. */
const bumper = -0.44;
/** How deep its return covers the sheet metal. */
const inside = 0.036;
const reaches = [0, 0.25, 0.5, 0.75, 1];

/** One place along the trim: its edge over the wheel, its edge on the paint, and how far it stands out and leans in there. */
interface Station
{
    inner: readonly [y: number, z: number];
    outer: readonly [y: number, z: number];
    proud: number;
    lean: number;
}

/** The right-hand trim from the foot in front of the wheel to the foot behind it. */
function stations({ hub, half, spring, rise, bottom, angles, curve }: Arch, widths: typeof beside[keyof typeof beside]): Station[]
{
    const post = (end: 0 | 1): Station[] => reaches.map(t =>
    {
        const y = lerp(spring, bottom, t);
        const { upper, foot, lean } = widths[end];
        const near = smoothstep(-y, -spring, -bumper);
        const way = end ? 1 : -1;
        return { inner: [y, hub + way * (half - over)], outer: [y, hub + way * (half + lerp(upper, foot, near))], proud: foot < upper ? lerp(1, 0.62, near) : 1, lean };
    });
    const arch = angles.map((angle): Station =>
    {
        const { upper } = widths[Math.cos(angle) < 0 ? 0 : 1];
        return { inner: curve(hub, half - over, rise - over)(angle), outer: curve(hub, half + upper, rise + above)(angle), proud: 1, lean: lerp(widths[0].lean, widths[1].lean, (1 + Math.cos(angle)) / 2) };
    });
    return [...post(0).slice(1).reverse(), ...arch, ...post(1).slice(1)];
}

/** Its section: metres from the edge over the wheel, or back from the edge on the paint, and metres out from the paint. */
const section = [
    { from: 0, out: -inside }, { from: 0, out: 0.006 }, { from: 0.0012, out: 0.0185 }, { from: 0.005, out: 0.0268 }, { from: 0.0115, out: 0.0315 }, { from: 0.019, out: 0.033 },
    { back: 0.013, out: 0.0215 }, { back: 0.006, out: 0.0195 }, { back: 0.0018, out: 0.0155 }, { back: 0, out: 0.0095 }, { back: 0, out: -0.004 },
] as const;

/** Turns a sheet to face `way` if it faces the other side. */
function turned(sheet: BufferGeometry, way: Vector3): BufferGeometry
{
    const normals = sheet.getAttribute("normal");
    const facesWay = new Vector3().fromBufferAttribute(normals, Math.floor(normals.count / 2)).dot(way) > 0;
    if (facesWay) {return sheet;}
    for (let i = 0; i < normals.count; i++) {normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));}
    return sheet.setIndex(Array.from(sheet.index?.array ?? []).reverse());
}

/** One wheel's trim on the right of the car, with the joint around it and its bolts. */
function archTrim(arch: Arch, widths: typeof beside[keyof typeof beside])
{
    const line = stations(arch, widths);
    const last = line.length - 1;
    /** A point `across` metres from the inner edge towards the outer one, and `out` from the paint. Behind the paint it leans into the opening. */
    const point = (t: number, across: (width: number) => number, out: number): [number, number, number] =>
    {
        const i = Math.min(last - 1, Math.floor(t * last));
        const [a, b] = [line[i], line[i + 1]];
        if (!a || !b) {throw new Error("Trim station out of range.");}
        const f = t * last - i;
        const [y0, z0] = [lerp(a.inner[0], b.inner[0], f), lerp(a.inner[1], b.inner[1], f)];
        const [y1, z1] = [lerp(a.outer[0], b.outer[0], f), lerp(a.outer[1], b.outer[1], f)];
        const width = Math.hypot(y1 - y0, z1 - z0);
        const flat = across(width) / width;
        const share = flat - lerp(a.lean, b.lean, f) * (Math.max(0, -out) / inside) * (1 - flat) / width;
        const [y, z] = [lerp(y0, y1, share), lerp(z0, z1, share)];
        return [arch.width(y, z) + (out > 0 ? out * lerp(a.proud, b.proud, f) : out), y, z];
    };
    const profile = (s: number, t: number, flat = 0): [number, number, number] =>
    {
        const i = Math.min(section.length - 2, Math.max(0, Math.floor(s * (section.length - 1))));
        const f = s * (section.length - 1) - i;
        const [a, b] = [section[i], section[i + 1]] as const;
        if (!a || !b) {throw new Error("Trim section out of range.");}
        const place = (corner: typeof a, width: number): number => "from" in corner ? corner.from : width - corner.back;
        return point(t, width => lerp(place(a, width), place(b, width), f), lerp(lerp(a.out, b.out, f), -inside, flat));
    };
    const out = new Vector3(1, 0, 0);
    const down = new Vector3(0, -1, 0);
    const bolt = (z: number, y: number, x: number) => put(stud(0.0085), facing([x, y, z], "side"));
    const upper = (z: number): number =>
    {
        const half = arch.half + widths[z < arch.hub ? 0 : 1].upper;
        return arch.spring + (arch.rise + above) * (1 - (Math.abs(z - arch.hub) / half) ** 4) ** 0.25;
    };
    return {
        plastic: [
            turned(curvedSheet(section.length - 1, last, (s, t) => profile(s, t)), out),
            // Close both feet, leaving out the ends of the section, which already point inwards.
            ...[0, 1].map(t => turned(curvedSheet(section.length - 3, 1, (s, flat) => profile((1 + s * (section.length - 3)) / (section.length - 1), t, flat)), down)),
        ],
        joint: turned(curvedSheet(1, last, (s, t) => point(t, width => width + lerp(-0.004, 0.0035, s), 0.0012)), out),
        // Three stand on the upper edge. The feet that are wide enough carry two more each.
        pockets: [-0.27, 0, 0.27].map(dz =>
        {
            const z = arch.hub + dz;
            const y = upper(z) - 0.011;
            return { y, z, x: arch.width(y, z) + 0.016 };
        }),
        bolts: widths.flatMap(({ foot }, end) => foot < 0.06 ? [] : [-0.35, -0.5].map(y =>
        {
            const z = arch.hub + (end ? 1 : -1) * (arch.half + foot * 0.52);
            return bolt(z, y, arch.width(y, z) + 0.0255);
        })),
    };
}

/** Builds the trim of both sides as one mesh, to be drawn with the shell's own material. */
export function wagonTrim(material: Material)
{
    const { add, box, mesh } = shellParts();
    /** A raised pocket with a bolt in it, its back at `x`. */
    const pocket = (side: number, x: number, y: number, z: number, [long, high]: readonly [number, number]) =>
    {
        add(new RoundedBoxGeometry(0.022, high, long, 2, 0.006).translate(side * x, y, z), shell.trim);
        const face = facing([side * (x + 0.0111), y, z], "side", side);
        add(put(new CylinderGeometry(0.0115, 0.0115, 0.0006, 14).rotateX(Math.PI / 2), face), shell.seam);
        add(put(stud(0.0082), face), shell.steel);
    };
    for (const [arch, widths] of [[arches.front, beside.front], [arches.rear, beside.rear]] as const)
    {
        const { plastic, joint, pockets, bolts } = archTrim(arch, widths);
        for (const [pieces, made] of [[plastic, shell.trim], [[joint], shell.seam], [bolts, shell.steel]] as const)
        {
            for (const piece of pieces) {for (const both of [mirrored(piece), piece]) {add(both, made);}}
        }
        for (const side of [-1, 1]) {for (const { x, y, z } of pockets) {pocket(side, x, y, z, [0.052, 0.034]);}}
    }
    // A guard along the foot of each door, parted where the doors are.
    const guard = { bottom: -0.574, top: -0.478, out: 1.0875 } as const;
    for (const side of [-1, 1])
    {
        for (const [from, to] of doorSpans)
        {
            const [middle, reach] = [(from + to) / 2, (to - from) / 2 - 0.006];
            const y = (guard.bottom + guard.top) / 2;
            const place = facing([side * guard.out, 0, middle], "side", side);
            const field = { reach: reach - 0.07, bottom: guard.bottom + 0.022, top: guard.top - 0.03 };
            add(pressedPlate(rectangle(-reach, guard.bottom, reach, guard.top, 0.014), [rectangle(-field.reach, field.bottom, field.reach, field.top, 0.012)], { depth: 0.02, roll: 0.005 }, place), shell.trim);
            box(shell.trim, side * (guard.out - 0.0105), y, middle, 0.006, guard.top - guard.bottom - 0.012, 2 * reach - 0.012);
            box(shell.seam, side * (doorWidth(guard.top, middle) - 0.001), guard.top, middle, 0.004, 0.008, 2 * reach + 0.002);
            for (const at of [-0.78, 0, 0.78]) {pocket(side, guard.out - 0.005, guard.top - 0.009, middle + at * reach, [0.046, 0.026]);}
        }
    }
    const trim = mesh(material);
    trim.name = "Wheel arch trim";
    return trim;
}
