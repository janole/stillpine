import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three/webgpu";

// Bent tubes and creased sheets, the two shapes a quad bike is made of.

export type Spot = readonly [x: number, y: number, z: number];

/** Geometry from flat lists. */
function built(positions: number[], normals: number[], index: number[]): BufferGeometry
{
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geometry.setIndex(index);
    return geometry;
}

/** The same part on the other side of the vehicle. */
export function mirrored(geometry: BufferGeometry): BufferGeometry
{
    const other = geometry.clone().scale(-1, 1, 1);
    const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: geometry.getAttribute("position").count }, (_, i) => i);
    return other.setIndex(index.reverse());
}

interface Sample { at: Vector3; way: Vector3 }

/** Walks a line of points, rounding each corner over `bend` metres on either side in `turns` steps. */
function rounded(points: readonly Vector3[], bend: number, turns: number): Sample[]
{
    const line: Sample[] = [];
    points.forEach((point, i) =>
    {
        const [before, after] = [points[i - 1], points[i + 1]];
        if (!before || !after)
        {
            const way = after ? after.clone().sub(point) : point.clone().sub(before ?? point);
            line.push({ at: point.clone(), way: way.normalize() });
            return;
        }
        const [come, go] = [point.clone().sub(before), after.clone().sub(point)];
        const reach = Math.min(bend, come.length() * 0.45, go.length() * 0.45);
        come.normalize();
        go.normalize();
        const [from, to] = [point.clone().addScaledVector(come, -reach), point.clone().addScaledVector(go, reach)];
        for (let k = 0; k <= turns; k++)
        {
            const t = k / turns;
            const at = from.clone().multiplyScalar((1 - t) ** 2).addScaledVector(point, 2 * t * (1 - t)).addScaledVector(to, t * t);
            line.push({ at, way: come.clone().multiplyScalar(1 - t).addScaledVector(go, t).normalize() });
        }
    });
    return line;
}

/** A round tube bent through `points`, closed at both ends. */
export function tube(points: readonly Spot[], radius: number, bend = 0.05, sides = 8): BufferGeometry
{
    const line = rounded(points.map(point => new Vector3(...point)), bend, 5);
    const [positions, normals, index]: [number[], number[], number[]] = [[], [], []];
    const first = line[0]?.way ?? new Vector3(0, 1, 0);
    const across = new Vector3(Math.abs(first.x) < 0.9 ? 1 : 0, Math.abs(first.x) < 0.9 ? 0 : 1, 0);
    line.forEach(({ at, way }, i) =>
    {
        // Carrying the last ring's direction along keeps the tube from twisting.
        across.addScaledVector(way, -across.dot(way)).normalize();
        const up = way.clone().cross(across);
        for (let k = 0; k < sides; k++)
        {
            const angle = 2 * Math.PI * k / sides;
            const out = across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
            positions.push(...at.clone().addScaledVector(out, radius).toArray());
            normals.push(...out.toArray());
            if (i === 0) {continue;}
            const [a, b] = [(i - 1) * sides + k, (i - 1) * sides + (k + 1) % sides];
            index.push(a, b, a + sides, b, b + sides, a + sides);
        }
    });
    for (const [end, sign] of [[line[0], -1], [line.at(-1), 1]] as const)
    {
        if (!end) {continue;}
        const start = positions.length / 3;
        const ring = sign < 0 ? 0 : (line.length - 1) * sides;
        for (let k = 0; k < sides; k++)
        {
            positions.push(...positions.slice((ring + k) * 3, (ring + k) * 3 + 3));
            normals.push(...end.way.clone().multiplyScalar(sign).toArray());
            if (k > 1) {index.push(start, ...sign > 0 ? [start + k - 1, start + k] : [start + k, start + k - 1]);}
        }
    }
    return built(positions, normals, index);
}

/** Adds as many points after each one as `columns` says. Light and shade are worked out at the points. */
function filled(line: readonly Sample[], columns: readonly number[]): Sample[]
{
    return line.flatMap((here, i) =>
    {
        const next = line[i + 1];
        const extra = columns[i] ?? 0;
        return next ? [here, ...Array.from({ length: extra }, (_, k) => ({ at: here.at.clone().lerp(next.at, (k + 1) / (extra + 1)), way: here.way.clone() }))] : [here];
    });
}

interface Panel
{
    /** Roughly where its face looks. */
    out: Spot;
    /** Metres over which a crease is rounded. */
    crease?: number;
    /** Flows through the sections in one sweep. Otherwise it is folded at each, like a pressed panel. */
    flowing?: boolean;
    thick?: number;
}

/** Half a section, listed from the middle outwards, with its mirror image. */
export function symmetric(half: readonly Spot[]): Spot[]
{
    return [...half.slice(1).reverse().map(([x, y, z]): Spot => [-x, y, z]), ...half];
}

/** How much of the way to the next section a fold is rounded over. */
const fold = 0.13;

/** The same corner of every section at `t`, counted in sections. */
function through(sections: readonly (readonly Spot[])[], corner: number, t: number, flowing: boolean): Vector3
{
    const last = sections.length - 1;
    const at = (k: number) => new Vector3(...sections[Math.min(last, Math.max(0, k))]?.[corner] ?? [0, 0, 0]);
    if (!flowing)
    {
        const near = Math.round(t);
        const off = t - near;
        const [before, here, after] = [at(near - 1), at(near), at(near + 1)];
        if (near === 0 || near === last || Math.abs(off) >= fold) {return here.lerp(off < 0 ? before : after, Math.abs(off));}
        const s = (off / fold + 1) / 2;
        const [from, to] = [here.clone().lerp(before, fold), here.clone().lerp(after, fold)];
        return from.multiplyScalar((1 - s) ** 2).addScaledVector(here, 2 * s * (1 - s)).addScaledVector(to, s * s);
    }
    const i = Math.min(last - 1, Math.max(0, Math.floor(t)));
    const f = t - i;
    const [p, q] = [at(i), at(i + 1)];
    const [into, out] = [i > 0 ? q.clone().sub(at(i - 1)).divideScalar(2) : q.clone().sub(p), i + 1 < last ? at(i + 2).sub(p).divideScalar(2) : q.clone().sub(p)];
    return p.multiplyScalar(2 * f ** 3 - 3 * f ** 2 + 1).addScaledVector(into, f ** 3 - 2 * f ** 2 + f).addScaledVector(q, 3 * f ** 2 - 2 * f ** 3).addScaledVector(out, f ** 3 - f ** 2);
}

/**
 * A moulded sheet through `sections`, which all have the same corners. Each corner runs on as a crease, and the
 * faces between two creases stay flat across. Gives its face with the rim round it, and its back.
 */
export function panel(sections: readonly (readonly Spot[])[], { out, crease = 0.012, flowing = false, thick = 0.004 }: Panel): { face: BufferGeometry; back: BufferGeometry }
{
    const corners = sections[0]?.length ?? 0;
    const between = flowing ? [0, 0.2, 0.4, 0.6, 0.8] : [0, fold / 2, fold, 0.32, 0.5, 0.68, 1 - fold, 1 - fold / 2];
    const steps = [...sections.slice(1).flatMap((_, i) => between.map(t => i + t)), sections.length - 1];
    const length = steps.length - 1;
    const line = (t: number) => rounded(Array.from({ length: corners }, (_, k) => through(sections, k, t, flowing)), crease, 2);
    const middle = line((sections.length - 1) / 2);
    const extra = middle.map(({ at }, i) => Math.floor((middle[i + 1]?.at ?? at).distanceTo(at) / 0.035));
    const row = (t: number) => filled(line(t), extra);
    const grid = steps.map(t =>
    {
        const [here, before, after] = [row(t), row(Math.max(0, t - 1e-3)), row(Math.min(sections.length - 1, t + 1e-3))];
        return here.map(({ at, way }, i) =>
        {
            const along = (after[i]?.at ?? at).clone().sub(before[i]?.at ?? at);
            return { at, normal: way.clone().cross(along).normalize() };
        });
    });
    const facing = grid.flat().reduce((sum, { normal }) => sum + normal.dot(new Vector3(...out)), 0) < 0 ? -1 : 1;
    const columns = (grid[0]?.length ?? 1) - 1;
    const side = (sign: number) =>
    {
        const [positions, normals, index]: [number[], number[], number[]] = [[], [], []];
        for (const { at, normal } of grid.flat())
        {
            const n = normal.clone().multiplyScalar(facing * sign);
            positions.push(...(sign > 0 ? at : at.clone().addScaledVector(n, thick)).toArray());
            normals.push(...n.toArray());
        }
        for (let j = 0; j < length; j++)
        {
            for (let i = 0; i < columns; i++)
            {
                const a = j * (columns + 1) + i;
                const [b, c, d] = [a + 1, a + columns + 1, a + columns + 2];
                index.push(...facing * sign > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]);
            }
        }
        return { positions, normals, index };
    };
    const face = side(1);
    const border = [
        ...Array.from({ length: columns }, (_, i) => [0, i]), ...Array.from({ length }, (_, j) => [j, columns]),
        ...Array.from({ length: columns }, (_, i) => [length, columns - i]), ...Array.from({ length: length + 1 }, (_, j) => [length - j, 0]),
    ].flatMap(([j = 0, i = 0]) => grid[j]?.[i] ?? []);
    border.forEach((here, k) =>
    {
        const next = border[k + 1];
        if (!next) {return;}
        const start = face.positions.length / 3;
        const away = next.at.clone().sub(here.at).cross(here.normal).normalize();
        for (const { at, normal } of [here, next])
        {
            face.positions.push(...at.toArray(), ...at.clone().addScaledVector(normal, -facing * thick).toArray());
            for (let n = 0; n < 2; n++) {face.normals.push(...away.toArray());}
        }
        face.index.push(...facing > 0 ? [start, start + 1, start + 2, start + 2, start + 1, start + 3] : [start, start + 2, start + 1, start + 2, start + 3, start + 1]);
    });
    const behind = side(-1);
    return { face: built(face.positions, face.normals, face.index), back: built(behind.positions, behind.normals, behind.index) };
}
