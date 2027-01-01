import { BufferGeometry, Vector3 } from "three/webgpu";

// Trims panels out of one implicit surface. Normals come from the surface itself rather than
// the triangles, so a highlight runs on across the gap between two panels. The rolled edge and
// its flange follow the idea of `panel` in car_core.py from rallybench-film (see wagon-body.ts).

/** Signed distance near the skin in metres, negative inside. */
export type Surface = (x: number, y: number, z: number) => number;

/** Follow a ray from inside the surface to where it leaves. */
function leave(surface: Surface, from: Vector3, direction: Vector3, reach: number)
{
    let inside = 0;
    let outside = reach;
    const point = new Vector3();
    for (let i = 0; i < 24; i++)
    {
        const middle = (inside + outside) / 2;
        point.copy(from).addScaledVector(direction, middle);
        if (surface(point.x, point.y, point.z) < 0) {inside = middle;}
        else {outside = middle;}
    }
    return point;
}

function gradient(surface: Surface, { x, y, z }: Vector3)
{
    const h = 2.5e-4;
    return new Vector3(
        surface(x + h, y, z) - surface(x - h, y, z),
        surface(x, y + h, z) - surface(x, y - h, z),
        surface(x, y, z + h) - surface(x, y, z - h),
    ).normalize();
}

/** The same indexed geometry on the other side of the car. */
export function mirrored(geometry: BufferGeometry): BufferGeometry
{
    // Reading the corners backwards turns every face outwards again.
    return geometry.clone().scale(-1, 1, 1).setIndex(Array.from(geometry.index?.array ?? []).reverse());
}

/** Collect the grids of one panel, then close it with rolled edges. */
export function panelMesh(surface: Surface)
{
    const points: Vector3[] = [];
    const normals: Vector3[] = [];
    const faces: number[] = [];
    const recess: number[] = [];
    const at = (list: readonly Vector3[], i: number) =>
    {
        const vector = list[i];
        if (!vector) {throw new Error("Panel vertex out of range.");}
        return vector;
    };
    const vertex = (point: Vector3, normal: Vector3) => points.push(point) + normals.push(normal) - normals.length - 1;
    const shoot = (from: Vector3, direction: Vector3, reach: number) =>
    {
        const point = leave(surface, from, direction, reach);
        return vertex(point, gradient(surface, point));
    };
    const triangle = (a: number, b: number, c: number, into: number[]) =>
    {
        const origin = at(points, a);
        const cross = at(points, b).clone().sub(origin).cross(at(points, c).clone().sub(origin));
        if (cross.dot(at(normals, a)) > 0) {into.push(a, b, c);}
        else {into.push(a, c, b);}
    };
    /** Join rows of vertices. Grids that share vertices form one skin. */
    const grid = (rows: readonly (readonly number[])[], into = faces) =>
    {
        for (const [i, row] of rows.entries())
        {
            const next = rows[i + 1] ?? [];
            for (let j = 0; j + 1 < next.length; j++)
            {
                const [a, b, c, d] = [row[j], row[j + 1], next[j + 1], next[j]];
                if (a === undefined || b === undefined || c === undefined || d === undefined) {continue;}
                triangle(a, b, c, into);
                triangle(a, c, d, into);
            }
        }
    };
    /** Find edges used by one triangle, and the outward directions of the one or two meeting at each vertex. */
    const openEdges = () =>
    {
        const edges = new Map<string, [number, number]>();
        for (let i = 0; i < faces.length; i += 3)
        {
            for (const [from, to] of [[0, 1], [1, 2], [2, 0]] as const)
            {
                const a = faces[i + from] ?? 0;
                const b = faces[i + to] ?? 0;
                if (!edges.delete(`${String(b)},${String(a)}`)) {edges.set(`${String(a)},${String(b)}`, [a, b]);}
            }
        }
        const sides = new Map<number, Vector3[]>();
        for (const [a, b] of edges.values())
        {
            const along = at(points, b).clone().sub(at(points, a)).normalize();
            for (const i of [a, b])
            {
                const side = along.clone().cross(at(normals, i)).normalize();
                sides.set(i, [...sides.get(i) ?? [], side]);
            }
        }
        return { edges, sides };
    };
    /**
     * Turn every open edge through a radius, then return inwards by the flange depth at that point.
     * It follows the normal unless `inwards` gives one direction, which a tight fold in the edge needs.
     * Flanges that face another panel go to the recess, so the gap can be drawn dark.
     */
    const roll = (edge: (point: Vector3, outward: Vector3) => { radius: number; depth: number; open?: boolean; inwards?: Vector3 }) =>
    {
        const { edges, sides } = openEdges();
        const rings = new Map<number, number[]>();
        const shown = new Set<number>();
        for (const [i, [first, second = first]] of sides)
        {
            if (!first || !second) {continue;}
            const point = at(points, i);
            const normal = at(normals, i);
            const outward = first.clone().add(second).normalize();
            const { radius, depth, open, inwards } = edge(point, outward);
            // Keep the gap's width through a corner.
            const reach = radius * Math.min(1.45, 1 / Math.max(0.1, outward.dot(first)));
            const ring = [i];
            const turn = (angle: number, offset: Vector3) =>
            {
                const place = point.clone().addScaledVector(outward, reach * Math.sin(angle)).addScaledVector(normal, -radius * (1 - Math.cos(angle))).add(offset);
                ring.push(vertex(place, outward.clone().multiplyScalar(Math.sin(angle)).addScaledVector(normal, Math.cos(angle))));
            };
            for (const angle of [Math.PI / 4, Math.PI / 2]) {turn(angle, new Vector3());}
            if (open) {shown.add(i);}
            turn(Math.PI / 2, (inwards ?? normal.clone().negate()).clone().multiplyScalar(depth));
            rings.set(i, ring);
        }
        for (const [a, b] of edges.values())
        {
            const pair = [rings.get(a) ?? [], rings.get(b) ?? []];
            grid(pair.map(ring => ring.slice(0, -1)));
            grid(pair.map(ring => ring.slice(-2)), shown.has(a) && shown.has(b) ? faces : recess);
        }
    };
    const geometry = (index: number[]) =>
    {
        const result = new BufferGeometry().setFromPoints(points);
        result.setAttribute("normal", new BufferGeometry().setFromPoints(normals).getAttribute("position"));
        result.setIndex(index);
        return result;
    };
    return { shoot, grid, roll, parts: () => ({ skin: geometry(faces), recess: geometry(recess) }) };
}
