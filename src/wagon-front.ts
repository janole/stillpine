import { BufferGeometry, Float32BufferAttribute, MathUtils, Vector3 } from "three/webgpu";

import { wagon } from "./car.ts";
import type { Surface } from "./panel-mesh.ts";
import { panelMesh } from "./panel-mesh.ts";

// Trial bodywork behind `?on=bodywork`: the bonnet and the driver's front wing as curved panels cut from one
// surface. The numbers below describe this wagon in the box-centre frame of docs/UTILITY-4X4.md.
//
// `join`, a rounded maximum with no jump in curvature, is ported from `rmax` in
// https://github.com/matthewthedude/rallybench-film/blob/54c4b27a2c1eb04ffe5d77e4d0877149eec1e84f/assets/car_shape.py
// MIT License, Copyright (c) 2026 @matthewabides. The full text is in index.html.

const hub = wagon.axleMidpoint - wagon.wheelbase / 2;
// Skin limits before the edges roll over. The untouched nose starts at −2.22, the door at −1.124.
const noseLine = -2.2125;
const doorLine = -1.135;
const cowlLine = -1.021;
const shut = 0.803;
const halfGap = 0.003;
const edgeRadius = 0.005;
const bottom = -0.565;
// Wheel opening: straight posts below `spring`, a squared-off curve above.
const spring = -0.29;
const opening = { half: 0.489, rise: 0.283, power: 2.9 };
// Where the raised centre drops to the shelves.
const fold = { from: 0.694, to: 0.734 };
const { lerp, smootherstep } = MathUtils;

function join(a: number, b: number, radius: number)
{
    const power = 2.35;
    const u = Math.max(a + radius, 0);
    const v = Math.max(b + radius, 0);
    return Math.min(Math.max(a, b), -radius) + (u ** power + v ** power) ** (1 / power);
}

const along = (z: number) => (z - noseLine) / (doorLine - noseLine);

/** Height of the sculpted wing and bonnet, which share one skin. */
export function frontHeight(x: number, z: number)
{
    const across = Math.abs(x);
    const q = along(z);
    // Shelves beside the raised centre stay low. Only their outer edge climbs to the top of the door.
    const climb = lerp(0.036, 0.08, smootherstep(across, 0.83, 0.975));
    const wing = 0.08 + climb * q ** 2 - 0.04 * (1 - q) * Math.max(0, across - 0.9);
    // The centre stays under the height of the plain bonnet, so the seat sees as much road.
    const centre = 0.1435 + (z + 1.56) * 0.042 - 0.003 * ((z + 1.6) / 0.6) ** 2 - 0.004 * (across / 0.7) ** 2;
    return lerp(centre, wing, smootherstep(across, fold.from, fold.to));
}

function archDistance(y: number, z: number)
{
    const dz = Math.abs(z - hub);
    const dy = Math.max(0, y - spring);
    if (dy === 0) {return dz - opening.half;}
    const scale = ((dz / opening.half) ** opening.power + (dy / opening.rise) ** opening.power) ** (1 / opening.power);
    return Math.hypot(dz, dy) * (1 - 1 / scale);
}

function halfWidth(y: number, z: number)
{
    const q = along(z);
    const flare = 0.019 * (1 - smootherstep(archDistance(y, z), 0.016, 0.075));
    // Meet the flat nose and door flush.
    const ends = smootherstep(q, 0, 0.13) * (1 - smootherstep(q, 0.9, 1));
    return 1.06 + 0.0085 * smootherstep(q, 0, 1) + 0.016 * q * (1 - q) + flare * ends;
}

const front: Surface = (x, y, z) =>
{
    const across = Math.abs(x);
    // Tighten the shoulder towards the door's own edge.
    const shoulder = lerp(0.032, 0.021, smootherstep(along(z), 0.45, 1));
    const skin = join(across - halfWidth(y, z), y - frontHeight(x, z), shoulder);
    return join(skin, -2.262 + 0.018 * (across / 0.8) ** 2 - z, 0.035);
};

const steps = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => lerp(from, to, i / count));

function bonnet()
{
    const { shoot, grid, roll, parts } = panelMesh(front);
    const half = shut - halfGap - edgeRadius;
    const right = [...steps(0, fold.from, 3), ...steps(fold.from, fold.to, 7).slice(1), half];
    const stations = [...right.slice(1).map(x => -x).reverse(), ...right];
    const up = new Vector3(0, 1, 0);
    grid(stations.map(x =>
    {
        const lip = -2.262 + 0.018 * (x / 0.8) ** 2 + 0.042;
        const centre = frontHeight(x, lip) - 0.04;
        const top = steps(cowlLine, lip, 8).map(z => shoot(new Vector3(x, centre - 0.02, z), up, 0.3));
        // Roll the leading edge down to just above the untouched nose.
        const end = Math.asin(MathUtils.clamp((0.0835 - centre) / 0.04, 0.1, 0.96));
        const over = steps(Math.PI / 2, end, 5).slice(1)
            .map(angle => shoot(new Vector3(x, centre, lip), new Vector3(0, Math.sin(angle), -Math.cos(angle)), 0.08));
        return [...top, ...over];
    }));
    // Reach down to the plain wing on the passenger's side.
    const inwards = new Vector3(0, -1, 0);
    roll(edgeRadius, ({ x, y }, outward) =>
    {
        const open = x > 0 && outward.x > 0.5;
        return { depth: open ? Math.max(0.018, y - 0.07) : 0.018, open, inwards };
    });
    return parts();
}

/** The opening's outline by direction from its middle, which spaces points evenly round the squared corners. */
function archCurve(half: number, rise: number)
{
    return (angle: number): [y: number, z: number] =>
    {
        const c = Math.cos(angle);
        const s = Math.max(0, Math.sin(angle));
        const reach = (Math.abs(c) ** opening.power + s ** opening.power) ** (-1 / opening.power);
        return [spring + rise * s * reach, hub + half * c * reach];
    };
}

function wing(side: number)
{
    const { shoot, grid, roll, parts } = panelMesh(front);
    const inner = shut + halfGap + edgeRadius;
    const outer = 0.979;
    const up = new Vector3(0, 1, 0);
    const out = new Vector3(side, 0, 0);
    const lift = (x: number, z: number) => shoot(new Vector3(side * x, frontHeight(x, z) - 0.07, z), up, 0.2);
    const flat = steps(inner, outer, 5);
    // Stations bunch above the squared corners of the opening, so the side's rows run nearly upright.
    const arch = steps(Math.PI, 0, 28).map(archCurve(opening.half, opening.rise));
    const stations = arch.map(([, z], i) =>
        lerp(noseLine, doorLine, 0.5 + 0.375 * (z - hub) / opening.half + 0.125 * (2 * i / (arch.length - 1) - 1)));
    const centre = (z: number) => frontHeight(outer, z) - 0.075;
    const top = stations.map(z =>
    {
        const y = centre(z);
        const shoulder = steps(Math.PI / 2, 0, 9).slice(1)
            .map(angle => shoot(new Vector3(side * outer, y, z), new Vector3(side * Math.cos(angle), Math.sin(angle), 0), 0.2));
        return [...flat.map(x => lift(x, z)), ...shoulder];
    });
    grid(top);
    // A narrow tongue continues between the bonnet and the door up to the windscreen.
    grid([(top.at(-1) ?? []).slice(0, flat.length), ...steps(doorLine, cowlLine, 2).slice(1).map(z => flat.map(x => lift(x, z)))]);

    // The side fans out from the wheel opening to the shoulder and down both posts, closest at the flared lip.
    const spokes = [0, 0.25, 0.5, 0.65, 0.76, 0.85, 0.93, 1];
    const spoke = (start: number | undefined, [y0, z0]: [number, number], [y1, z1]: [number, number]) => spokes.map((t, i) =>
        i === 0 && start !== undefined ? start : shoot(new Vector3(side * 0.9, lerp(y0, y1, t), lerp(z0, z1, t)), out, 0.3));
    const over = arch.map((lip, i) => spoke(top[i]?.at(-1), [centre(stations[i] ?? hub), stations[i] ?? hub], lip));
    const post = (line: number, end: number) => steps(0, 1, 5).slice(1).map(t =>
        spoke(undefined, [lerp(centre(line), bottom, t), line], [lerp(spring, bottom, t), hub + end * opening.half]));
    grid([...post(noseLine, -1).reverse(), ...over, ...post(doorLine, 1)]);
    roll(edgeRadius, ({ y, z }) =>
    {
        const lip = z > noseLine + 1e-4 && z < doorLine - 1e-4 && y < 0.03;
        // Deeper flanges would fold over themselves inside the tight shoulder.
        return { depth: y < 0.03 ? 0.032 : 0.009, open: lip };
    });
    return parts();
}

/** The dark return from the wing's lip to the chassis, clear of the tyre at full lock. */
function liner(side: number)
{
    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    const angles = steps(Math.PI, 0, 28);
    // The first loop overlaps the wing's flange from behind and follows its flare.
    const lap = (y: number, z: number) => halfWidth(y, z) - 0.022;
    const rows = ([[lap, 0.4865], [() => 1, 0.53], [() => 0.525, 0.53]] as const).map(([x, half]) =>
    {
        const curve = archCurve(half, 0.2805);
        const line = angles.map(angle => curve(angle));
        return [[-0.57, hub - half] as const, ...line, [-0.57, hub + half] as const].map(([y, z]) => new Vector3(side * x(y, z), y, z));
    });
    const width = angles.length + 2;
    for (const [i, row] of rows.entries())
    {
        for (const [j, point] of row.entries())
        {
            positions.push(...point.toArray());
            const normal = new Vector3(0, Math.min(0, spring - point.y), hub - point.z).normalize();
            normals.push(...normal.toArray());
            if (i + 1 === rows.length || j + 1 === width) {continue;}
            const a = i * width + j;
            const quad = [a, a + 1, a + width, a + 1, a + width + 1, a + width];
            index.push(...side < 0 ? quad.reverse() : quad);
        }
    }
    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(positions, 3));
    result.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    result.setIndex(index);
    return result;
}

/** Build the bonnet with the front wing and wheel liner on one side, −1 for the driver's. */
export function wagonFront(side: number)
{
    return { bonnet: bonnet(), wing: wing(side), liner: liner(side) };
}
