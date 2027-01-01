import { BufferGeometry, Float32BufferAttribute, MathUtils, Vector3 } from "three/webgpu";

import { wagon } from "./car.ts";
import type { Surface } from "./panel-mesh.ts";
import { mirrored, panelMesh } from "./panel-mesh.ts";

// Curved bodywork, left out by `?off=bodywork`: the bonnet and both front wings are cut from one surface, the panels
// over the rear wheels from another. The numbers describe this wagon in the box-centre frame of
// docs/UTILITY-4X4.md. Every panel exists on both sides, so the surfaces only look at the distance from the middle.
//
// `join`, a rounded maximum with no jump in curvature, is ported from `rmax` in
// https://github.com/matthewthedude/rallybench-film/blob/54c4b27a2c1eb04ffe5d77e4d0877149eec1e84f/assets/car_shape.py
// MIT License, Copyright (c) 2026 @matthewabides. The full text is in index.html.

const { lerp, smootherstep } = MathUtils;
const edgeRadius = 0.005;
const bottom = -0.565;
// Wheel openings: straight posts below `spring`, above it a flat top with tight corners.
const spring = -0.29;
const rise = 0.283;
const squareness = 4;
// The bonnet's own lines: its rear edge, the shut lines beside it and the drop from its raised centre to the shelves.
const cowlLine = -1.021;
const shut = 0.803;
const halfGap = 0.003;
const fold = { from: 0.694, to: 0.734 };

/** One wheel opening with the sheet metal around it. Lengths are in metres. */
interface Quarter
{
    /** Where the wheel sits along the car, and half the opening's length. */
    hub: number;
    half: number;
    /** Ends of the skin before its edges roll over. Each roll tucks just behind the neighbour's bevel. */
    from: number;
    to: number;
    /** Where the flat top starts beside the bonnet or window. */
    inner: number;
    columns: number;
    surface: Surface;
    height: (x: number, z: number) => number;
    width: (y: number, z: number) => number;
    /** How far a narrow tongue of the top runs on past `to`. */
    tongue?: number;
}

type Opening = Pick<Quarter, "hub" | "half" | "from" | "to">;

function join(a: number, b: number, radius: number)
{
    const power = 2.35;
    const u = Math.max(a + radius, 0);
    const v = Math.max(b + radius, 0);
    return Math.min(Math.max(a, b), -radius) + (u ** power + v ** power) ** (1 / power);
}

const along = ({ from, to }: Opening, z: number) => (z - from) / (to - from);

function archDistance({ hub, half }: Opening, y: number, z: number)
{
    const dz = Math.abs(z - hub);
    const dy = Math.max(0, y - spring);
    if (dy === 0) {return dz - half;}
    const scale = ((dz / half) ** squareness + (dy / rise) ** squareness) ** (1 / squareness);
    return Math.hypot(dz, dy) * (1 - 1 / scale);
}

/** How far the wheel opening's lip stands out. It fades towards the ends, to meet the flat neighbours flush. */
function flare(opening: Opening, y: number, z: number)
{
    const q = along(opening, z);
    const lip = 0.019 * (1 - smootherstep(archDistance(opening, y, z), 0.016, 0.075));
    return lip * smootherstep(q, 0, 0.13) * (1 - smootherstep(q, 0.9, 1));
}

// The untouched nose starts at −2.22, the front door at −1.124.
const frontOpening = { hub: wagon.axleMidpoint - wagon.wheelbase / 2, half: 0.489, from: -2.2125, to: -1.1315 };

/** Height of the front wings and bonnet, which share one skin. */
export function frontHeight(x: number, z: number)
{
    const across = Math.abs(x);
    const q = Math.min(1, along(frontOpening, z));
    // Shelves beside the raised centre stay low. Their outer edge climbs to the top of the door,
    // and the whole width sweeps up to the windscreen at the back.
    const climb = lerp(0.036, 0.08, smootherstep(across, 0.83, 0.975)) * q ** 2;
    const shelf = 0.08 + lerp(climb, 0.08, smootherstep(z, -1.27, -1.04));
    const wing = shelf - 0.04 * (1 - q) * Math.max(0, across - 0.9);
    // The centre stays under the height of the plain bonnet, so the seat sees as much road.
    const centre = 0.1435 + (z + 1.56) * 0.042 - 0.003 * ((z + 1.6) / 0.6) ** 2 - 0.004 * (across / 0.7) ** 2;
    return lerp(centre, wing, smootherstep(across, fold.from, fold.to));
}

function frontWidth(y: number, z: number)
{
    const q = along(frontOpening, z);
    return 1.06 + 0.0085 * smootherstep(q, 0, 1) + 0.016 * q * (1 - q) + flare(frontOpening, y, z);
}

const frontSurface: Surface = (x, y, z) =>
{
    const across = Math.abs(x);
    // Tighten the shoulder towards the door's own edge.
    const shoulder = lerp(0.032, 0.021, smootherstep(along(frontOpening, z), 0.45, 1));
    const skin = join(across - frontWidth(y, z), y - frontHeight(x, z), shoulder);
    return join(skin, -2.262 + 0.018 * (across / 0.8) ** 2 - z, 0.035);
};

const frontQuarter: Quarter = {
    ...frontOpening, inner: shut + halfGap + edgeRadius, columns: 5, tongue: cowlLine,
    surface: frontSurface, height: frontHeight, width: frontWidth,
};

// Between the rear door, which ends at 1.023, and the untouched corner post at 2.109. The rear wheels
// don't steer, so a slightly shorter opening leaves metal in front of the post.
const rearOpening = { hub: wagon.axleMidpoint + wagon.wheelbase / 2, half: 0.478, from: 1.0305, to: 2.1015 };
const rearHeight = (_x: number, z: number) => lerp(0.169, 0.1745, smootherstep(along(rearOpening, z), 0, 1));
const rearWidth = (y: number, z: number) => lerp(1.0685, 1.071, smootherstep(along(rearOpening, z), 0, 1)) + flare(rearOpening, y, z);

const rearQuarter: Quarter = {
    ...rearOpening, inner: 0.97, columns: 1, height: rearHeight, width: rearWidth,
    surface: (x, y, z) => join(Math.abs(x) - rearWidth(y, z), y - rearHeight(x, z), 0.021),
};

/** A wheel opening as what is bolted around it needs it. Lengths are in metres. */
export interface Arch extends Pick<Quarter, "hub" | "half" | "width">
{
    /** The posts beside the wheel run straight up from `bottom` to `spring`, and the top is `rise` higher. */
    bottom: number;
    spring: number;
    rise: number;
    /** Directions from the middle of the opening, from its front to its back. */
    angles: readonly number[];
    /** The outline of an opening this long and high, by direction. */
    curve: typeof archCurve;
}

const steps = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => lerp(from, to, i / count));

function bonnet()
{
    const { shoot, grid, roll, parts } = panelMesh(frontSurface);
    const half = shut - halfGap - edgeRadius;
    const right = [...steps(0, fold.from, 3), ...steps(fold.from, fold.to, 7).slice(1), half];
    const stations = [...right.slice(1).map(x => -x).reverse(), ...right];
    const up = new Vector3(0, 1, 0);
    grid(stations.map(x =>
    {
        const lip = -2.262 + 0.018 * (x / 0.8) ** 2 + 0.042;
        const centre = frontHeight(x, lip) - 0.04;
        const top = [...steps(cowlLine, -1.27, 5), ...steps(-1.27, lip, 6).slice(1)].map(z => shoot(new Vector3(x, centre - 0.02, z), up, 0.3));
        // Roll the leading edge down to just above the untouched nose.
        const end = Math.asin(MathUtils.clamp((0.0835 - centre) / 0.04, 0.1, 0.96));
        const over = steps(Math.PI / 2, end, 5).slice(1)
            .map(angle => shoot(new Vector3(x, centre, lip), new Vector3(0, Math.sin(angle), -Math.cos(angle)), 0.08));
        return [...top, ...over];
    }));
    roll(() => ({ radius: edgeRadius, depth: 0.018, inwards: new Vector3(0, -1, 0) }));
    return parts();
}

// Directions from the middle of an opening, bunched at its tight corners.
const archAngles = steps(Math.PI, 0, 32).map(angle => angle + 0.1 * Math.sin(4 * angle));

/** The opening's outline in a given direction from its middle. */
function archCurve(hub: number, half: number, height: number)
{
    return (angle: number): [y: number, z: number] =>
    {
        const c = Math.cos(angle);
        const s = Math.max(0, Math.sin(angle));
        const reach = (Math.abs(c) ** squareness + s ** squareness) ** (-1 / squareness);
        return [spring + height * s * reach, hub + half * c * reach];
    };
}

const arch = ({ hub, half, width }: Quarter): Arch => ({ hub, half, width, bottom, spring, rise, angles: archAngles, curve: archCurve });
/** The wheel openings on the right of the car. */
export const arches = { front: arch(frontQuarter), rear: arch(rearQuarter) };

function wing(quarter: Quarter)
{
    const { hub, half, from, to, inner, columns, height, tongue } = quarter;
    const { shoot, grid, roll, parts } = panelMesh(quarter.surface);
    const outer = 0.979;
    const up = new Vector3(0, 1, 0);
    const out = new Vector3(1, 0, 0);
    const lift = (x: number, z: number) => shoot(new Vector3(x, height(x, z) - 0.07, z), up, 0.2);
    const flat = steps(inner, outer, columns);
    // Stations bunch above the squared corners of the opening, so the side's rows run nearly upright.
    const arch = archAngles.map(archCurve(hub, half, rise));
    const stations = arch.map(([, z], i) => lerp(from, to, 0.5 + 0.375 * (z - hub) / half + 0.125 * (2 * i / (arch.length - 1) - 1)));
    const centre = (z: number) => height(outer, z) - 0.075;
    const top = stations.map(z =>
    {
        const y = centre(z);
        const shoulder = steps(Math.PI / 2, 0, 9).slice(1)
            .map(angle => shoot(new Vector3(outer, y, z), new Vector3(Math.cos(angle), Math.sin(angle), 0), 0.2));
        return [...flat.map(x => lift(x, z)), ...shoulder];
    });
    grid(top);
    if (tongue !== undefined)
    {
        // Continue between the bonnet and the door up to the windscreen.
        grid([(top.at(-1) ?? []).slice(0, flat.length), ...steps(to, tongue, 3).slice(1).map(z => flat.map(x => lift(x, z)))]);
    }

    // The side fans out from the wheel opening to the shoulder and down both posts, closest at the flared lip.
    const spokes = [0, 0.25, 0.5, 0.65, 0.76, 0.85, 0.93, 1];
    const spoke = (start: number | undefined, [y0, z0]: [number, number], [y1, z1]: [number, number]) => spokes.map((t, i) =>
        i === 0 && start !== undefined ? start : shoot(new Vector3(0.9, lerp(y0, y1, t), lerp(z0, z1, t)), out, 0.3));
    const over = arch.map((lip, i) => spoke(top[i]?.at(-1), [centre(stations[i] ?? hub), stations[i] ?? hub], lip));
    const post = (line: number, end: number) => steps(0, 1, 5).slice(1).map(t =>
        spoke(undefined, [lerp(centre(line), bottom, t), line], [lerp(spring, bottom, t), hub + end * half]));
    grid([...post(from, -1).reverse(), ...over, ...post(to, 1)]);
    roll(({ y, z }, outward) =>
    {
        const lip = z > from + 1e-4 && z < to - 1e-4 && y < 0.03;
        // A wider roll at the ends narrows the dark seam that a neighbour's bevel leaves in view.
        const radius = lip || z > to + 1e-4 ? edgeRadius : edgeRadius + 0.005 * smootherstep(Math.abs(outward.z), 0.75, 1);
        // Deeper flanges would fold over themselves inside the tight shoulder.
        return { radius, depth: y < 0.03 ? 0.032 : 0.014 - radius, open: lip };
    });
    return parts();
}

/** The dark return from an opening's lip to the chassis, clear of the tyre at full lock and travel. */
function liner({ hub, half, width: skin }: Quarter)
{
    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    // The first loop overlaps the lip's flange from behind and follows its flare.
    const lap = (y: number, z: number) => skin(y, z) - 0.022;
    const rows = ([[lap, half - 0.0025], [() => 1, 0.53], [() => 0.525, 0.53]] as const).map(([x, reach]) =>
    {
        const line = archAngles.map(archCurve(hub, reach, rise - 0.0025));
        return [[bottom, hub - reach] as const, ...line, [bottom, hub + reach] as const].map(([y, z]) => new Vector3(x(y, z), y, z));
    });
    const width = archAngles.length + 2;
    for (const [i, row] of rows.entries())
    {
        for (const [j, point] of row.entries())
        {
            positions.push(...point.toArray());
            const normal = new Vector3(0, Math.min(0, spring - point.y), hub - point.z).normalize();
            normals.push(...normal.toArray());
            if (i + 1 === rows.length || j + 1 === width) {continue;}
            const a = i * width + j;
            index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
        }
    }
    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(positions, 3));
    result.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    result.setIndex(index);
    return result;
}

/** Build the bonnet, then the panel and wheel liner around each of the four openings. */
export function wagonPanels()
{
    const quarters = [frontQuarter, rearQuarter].flatMap(quarter =>
    {
        const right = { wing: wing(quarter), liner: liner(quarter) };
        const left = { wing: { skin: mirrored(right.wing.skin), recess: mirrored(right.wing.recess) }, liner: mirrored(right.liner) };
        return [left, right];
    });
    return { bonnet: bonnet(), quarters };
}
