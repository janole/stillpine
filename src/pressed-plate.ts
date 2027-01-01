import { BufferGeometry, Float32BufferAttribute, Matrix4, ShapeUtils, Vector2, Vector3 } from "three/webgpu";

// Flat sheet metal with rounded openings and rolled edges. Normals are worked out, not averaged from
// the triangles, so a large flat face stays flat right up to its roll.

/** A corner of an outline and the radius it is rounded by. */
export type Corner = readonly [u: number, v: number, radius: number];

interface Rim
{
    at: Vector2;
    /** Away from the area the outline encloses. */
    out: Vector2;
}

const turns = 4;

/** A rectangle with one radius at every corner. */
export function rectangle(u0: number, v0: number, u1: number, v1: number, radius: number): Corner[]
{
    return [[u0, v0, radius], [u1, v0, radius], [u1, v1, radius], [u0, v1, radius]];
}

/** Rounds the corners of a convex outline given anticlockwise. */
function rounded(corners: readonly Corner[]): Rim[]
{
    return corners.flatMap(([u, v, radius], i) =>
    {
        const [before, after] = [corners.at(i - 1), corners[(i + 1) % corners.length]];
        if (!before || !after) {return [];}
        const corner = new Vector2(u, v);
        const into = corner.clone().sub(new Vector2(before[0], before[1])).normalize();
        const on = new Vector2(after[0], after[1]).sub(corner).normalize();
        const [first, last] = [into, on].map(way => new Vector2(way.y, -way.x)) as [Vector2, Vector2];
        // The centre lies on both inner parallels.
        const centre = corner.clone().addScaledVector(first.clone().add(last), -radius / (1 + first.dot(last)));
        const from = first.angle();
        const sweep = (last.angle() - from + 2 * Math.PI) % (2 * Math.PI);
        return Array.from({ length: turns + 1 }, (_, k) =>
        {
            const angle = from + sweep * k / turns;
            const out = new Vector2(Math.cos(angle), Math.sin(angle));
            return { at: centre.clone().addScaledVector(out, radius), out };
        });
    });
}

/** How thick a plate is, and the radius that rolls its edges and openings over. Corners must be rounder than that. */
interface Sheet
{
    depth: number;
    roll: number;
}

/** A plate in the u-v plane with its face at w = 0, looking along +w, and its back left open. */
function plate(outline: readonly Corner[], openings: readonly (readonly Corner[])[], { depth, roll }: Sheet)
{
    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    const vertex = (at: Vector2, w: number, normal: readonly [number, number, number]): number =>
    {
        positions.push(at.x, at.y, w);
        normals.push(...normal);
        return positions.length / 3 - 1;
    };
    const loops = [outline, ...openings].map((corners, i) =>
    {
        const away = i === 0 ? 1 : -1;
        const rims = rounded(corners);
        const ring = (out: number, w: number, tilt: number): number[] => rims.map(rim =>
            vertex(rim.at.clone().addScaledVector(rim.out, away * (out - roll)), w, [away * rim.out.x * Math.sin(tilt), away * rim.out.y * Math.sin(tilt), Math.cos(tilt)]));
        const rings = [0, 1, 2].map(k => k * Math.PI / 4).map(tilt => ring(roll * Math.sin(tilt), roll * (Math.cos(tilt) - 1), tilt));
        rings.push(ring(roll, -depth, Math.PI / 2));
        for (const [k, row] of rings.entries())
        {
            const next = rings[k + 1];
            if (!next) {break;}
            for (let j = 0; j < row.length; j++)
            {
                const l = (j + 1) % row.length;
                const [a = 0, b = 0, c = 0, d = 0] = [row[j], row[l], next[l], next[j]];
                index.push(...away > 0 ? [a, d, b, b, d, c] : [a, b, d, b, c, d]);
            }
        }
        return { edge: rims.map(rim => rim.at.clone().addScaledVector(rim.out, -away * roll)), first: rings[0] ?? [] };
    });
    const face = loops.flatMap(({ first }) => first);
    const [edge, ...holes] = loops.map(loop => loop.edge);
    for (const triangle of ShapeUtils.triangulateShape(edge ?? [], holes))
    {
        const [a = 0, b = 0, c = 0] = triangle;
        const all = [edge ?? [], ...holes].flat();
        const [p, q, r] = [all[a], all[b], all[c]];
        const turn = p && q && r ? q.clone().sub(p).cross(r.clone().sub(p)) : 0;
        index.push(face[a] ?? 0, ...turn > 0 ? [face[b] ?? 0, face[c] ?? 0] : [face[c] ?? 0, face[b] ?? 0]);
    }
    return { positions, normals, index };
}

/** Where a plate goes: the point of u = v = w = 0 and the directions of u, v and its face. */
export interface Placing
{
    origin: readonly [number, number, number];
    u: readonly [number, number, number];
    v: readonly [number, number, number];
    face: readonly [number, number, number];
}

/** Presses a plate with `openings` out of a sheet and puts it in its place. */
export function pressedPlate(outline: readonly Corner[], openings: readonly (readonly Corner[])[], sheet: Sheet, { origin, u, v, face }: Placing): BufferGeometry
{
    const { positions, normals, index } = plate(outline, openings, sheet);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    const basis = new Matrix4().makeBasis(new Vector3(...u), new Vector3(...v), new Vector3(...face));
    // A mirrored plate would otherwise turn its back on the eye.
    geometry.setIndex(basis.determinant() < 0 ? index.reverse() : index);
    return geometry.applyMatrix4(basis.setPosition(...origin));
}
