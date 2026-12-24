import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three/webgpu";

import type { Side } from "./arm-pose.ts";
import { createNoise2, smoothstep } from "./noise.ts";

// A worn work glove, leather with a cloth back, closed round a bar, in metres and in a fist's own space
// (`arm-pose.ts`): the bar runs along y, the thumb is up, the wrist along +z and the back of the
// right hand along +x. Fingers, thumb and palm are capsules melted into one implicit surface, which
// a grid of cubes then turns into triangles. It is solid, so nothing shows between it and the bar.

/** A capsule from one end to the other, with a radius at each. */
type Bone = readonly [ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number];

const fingers = [
    { y: 0.038, r: 0.0125, long: 1 }, { y: 0.013, r: 0.0129, long: 1.03 },
    { y: -0.0122, r: 0.0125, long: 1.01 }, { y: -0.036, r: 0.0113, long: 0.96 },
].map(({ y, r, long }) =>
{
    // Round the bar from the knuckle over its front to the palm.
    const joints = [[22, 0.0375], [84, 0.0372 * long], [152, 0.032 * long], [218, 0.0285]].map(([angle = 0, out = 0], i) =>
    {
        const a = angle * Math.PI / 180;
        return [out * Math.cos(a), y * (1 - 0.03 * i), -out * Math.sin(a)] as const;
    });
    const thick = [1.12, 1.08, 1, 0.9];
    const bones = joints.slice(1).map((to, i): Bone =>
    {
        const from = joints[i] ?? to;
        return [...from, ...to, r * (thick[i] ?? 1), r * (thick[i + 1] ?? 1)];
    });
    return { y, bones };
});
const thumb: Bone[] = [
    [0.012, 0.022, 0.062, -0.016, 0.047, 0.036, 0.0165, 0.0142],
    [-0.016, 0.047, 0.036, -0.043, 0.046, 0.01, 0.0142, 0.013],
    [-0.043, 0.046, 0.01, -0.05, 0.027, -0.014, 0.013, 0.0112],
];
const palm: Bone[] = [
    ...[0.034, 0.012, -0.011, -0.032].map((y): Bone => [0.0325, y, -0.008, 0.021, 0.62 * y, 0.072, 0.0142, 0.0185]),
    [-0.003, -0.027, 0.034, 0.01, -0.015, 0.072, 0.0178, 0.0185],
    [-0.004, 0.02, 0.041, 0.01, 0.013, 0.072, 0.0178, 0.0185],
    [0.016, 0.01, 0.07, 0.016, 0.003, 0.098, 0.0205, 0.016],
    [0.016, -0.01, 0.07, 0.016, -0.003, 0.098, 0.0205, 0.016],
];

function toBone(x: number, y: number, z: number, bone: Bone): number
{
    const [ax, ay, az, bx, by, bz, ra, rb] = bone;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const px = x - ax;
    const py = y - ay;
    const pz = z - az;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
    return Math.sqrt((px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2) - ra - (rb - ra) * t;
}

/** The nearer of two surfaces, melted together over `soft` metres. */
function melt(a: number, b: number, soft: number): number
{
    const h = Math.max(0, soft - Math.abs(a - b)) / soft;
    return Math.min(a, b) - h * h * soft / 4;
}

function bonesAt(x: number, y: number, z: number, bones: readonly Bone[], soft: number): number
{
    let near = Infinity;
    for (const bone of bones) {near = near === Infinity ? toBone(x, y, z, bone) : melt(near, toBone(x, y, z, bone), soft);}
    return near;
}

const wrinkle = createNoise2(41);

/** Signed distance to the glove in metres, negative inside. */
function gloveAt(x: number, y: number, z: number): number
{
    let hand = bonesAt(x, y, z, palm, 0.012);
    let front = Infinity;
    for (const finger of fingers)
    {
        // No nearer than this, which is all one needs to know of a finger on the other side.
        const apart = Math.abs(y - finger.y) - 0.018;
        front = Math.min(front, apart > 0.012 ? apart : bonesAt(x, y, z, finger.bones, 0.004));
    }
    hand = melt(hand, front, 0.006);
    hand = melt(hand, bonesAt(x, y, z, thumb, 0.006), 0.0035);
    if (hand > 0.006 || hand < -0.006) {return hand;}
    // Leather gathers across the thumb's root and the wrist, and is never quite smooth.
    const gathers = 0.0011 * Math.sin(z * 620 + 5 * wrinkle(x * 40, y * 40)) * smoothstep(0.045, 0.075, z);
    // The seam where the back meets the fingers.
    const seam = x > 0.02 ? 0.0013 * Math.exp(-(((z - 0.012 - 0.12 * Math.abs(y)) / 0.0022) ** 2)) : 0;
    return hand + gathers + seam + 0.0009 * wrinkle(x * 95 + z * 60, y * 95 - z * 45);
}

const cell = 0.0028;
const low = [-0.07, -0.064, -0.064] as const;
const count = [52, 52, 68] as const;

/** Distances on the grid's corners, worked out in full only near the surface. */
function sample(): Float32Array
{
    const [nx, ny, nz] = count;
    const field = new Float32Array(nx * ny * nz);
    const block = 4;
    const place = (i: number, axis: 0 | 1 | 2) => low[axis] + i * cell;
    for (let k = 0; k < nz; k += block)
    {
        for (let j = 0; j < ny; j += block)
        {
            for (let i = 0; i < nx; i += block)
            {
                const middle = gloveAt(place(i + 1.5, 0), place(j + 1.5, 1), place(k + 1.5, 2));
                const near = Math.abs(middle) < 1.5 * Math.sqrt(3) * cell + 0.003;
                for (let c = k; c < Math.min(nz, k + block); c++)
                {
                    for (let b = j; b < Math.min(ny, j + block); b++)
                    {
                        for (let a = i; a < Math.min(nx, i + block); a++)
                        {
                            field[a + nx * (b + ny * c)] = near ? gloveAt(place(a, 0), place(b, 1), place(c, 2)) : middle;
                        }
                    }
                }
            }
        }
    }
    return field;
}

/** One vertex in every cube the surface passes, a face across every edge it cuts. */
function triangles(field: Float32Array): { positions: number[]; indices: number[] }
{
    const [nx, ny, nz] = count;
    const steps = [1, nx, nx * ny] as const;
    const at = (i: number) => field[i] ?? 1;
    const vertex = new Map<number, number>();
    const positions: number[] = [];
    const indices: number[] = [];
    for (let k = 0; k < nz - 1; k++)
    {
        for (let j = 0; j < ny - 1; j++)
        {
            for (let i = 0; i < nx - 1; i++)
            {
                const corner = i + nx * (j + ny * k);
                const sum = [0, 0, 0];
                let cuts = 0;
                for (const [axis, step] of steps.entries())
                {
                    const [one, two] = [(axis + 1) % 3, (axis + 2) % 3] as const;
                    for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const)
                    {
                        const from = corner + p * (steps[one] ?? 0) + q * (steps[two] ?? 0);
                        const [a, b] = [at(from), at(from + step)];
                        if (a < 0 === b < 0) {continue;}
                        cuts++;
                        sum[axis] = (sum[axis] ?? 0) + a / (a - b);
                        sum[one] = (sum[one] ?? 0) + p;
                        sum[two] = (sum[two] ?? 0) + q;
                    }
                }
                if (!cuts) {continue;}
                vertex.set(corner, positions.length / 3);
                for (const [axis, n] of [i, j, k].entries()) {positions.push((low[axis] ?? 0) + (n + (sum[axis] ?? 0) / cuts) * cell);}
            }
        }
    }
    for (const corner of vertex.keys())
    {
        for (const [axis, step] of steps.entries())
        {
            const inside = at(corner) < 0;
            if (inside === at(corner + step) < 0) {continue;}
            const [one, two] = [steps[(axis + 1) % 3] ?? 0, steps[(axis + 2) % 3] ?? 0];
            const quad = [corner, corner - one, corner - one - two, corner - two].map(i => vertex.get(i));
            const [a, b, c, d] = inside ? quad : [...quad].reverse();
            if (a === undefined || b === undefined || c === undefined || d === undefined) {continue;}
            indices.push(a, b, c, a, c, d);
        }
    }
    return { positions, indices };
}

const leather = new Color(0xa08055);
const cloth = new Color(0x4d5148);
const worn = new Color(0x66503a);
const crease = new Color(0x261c14);

function dressed(): { positions: number[]; normals: number[]; colours: number[]; indices: number[] }
{
    const { positions, indices } = triangles(sample());
    const normals: number[] = [];
    const colours: number[] = [];
    const h = 0.0008;
    for (let i = 0; i < positions.length; i += 3)
    {
        const [x = 0, y = 0, z = 0] = positions.slice(i, i + 3);
        // The slope from four corners of a cube.
        const a = gloveAt(x + h, y - h, z - h);
        const b = gloveAt(x - h, y - h, z + h);
        const c = gloveAt(x - h, y + h, z - h);
        const d = gloveAt(x + h, y + h, z + h);
        const normal = new Vector3(a - b - c + d, c + d - a - b, b + d - a - c).normalize();
        normals.push(...normal.toArray());
        // Little room in front of it means a crease, where the dirt stays.
        const reach = 0.009;
        const open = Math.min(1, Math.max(0, gloveAt(x + reach * normal.x, y + reach * normal.y, z + reach * normal.z) / reach));
        const rubbed = 0.5 * smoothstep(0.02, -0.03, x) + 0.35 * smoothstep(-0.2, 0.7, wrinkle(y * 38 + 3, (x + z) * 38));
        // Cloth over the back of the hand, leather everywhere else.
        const back = smoothstep(0.3, 0.42, normal.x) * smoothstep(0.009, 0.012, z - 0.12 * Math.abs(y)) * smoothstep(0.012, 0.016, x);
        const colour = leather.clone().lerp(worn, rubbed).lerp(cloth, back).lerp(crease, 0.85 * (1 - open) ** 1.3).multiplyScalar(1 + 0.1 * wrinkle(x * 210 + y * 130, z * 210));
        colours.push(...colour.toArray());
    }
    return { positions, normals, colours, indices };
}

/** A left and a right glove. */
export function gloveShapes(): Record<Side, BufferGeometry>
{
    const { positions, normals, colours, indices } = dressed();
    const glove = (side: Side): BufferGeometry =>
    {
        const mirrored = (values: number[]) => side === 1 ? values : values.map((value, i) => i % 3 ? value : -value);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(mirrored(positions), 3));
        geometry.setAttribute("normal", new Float32BufferAttribute(mirrored(normals), 3));
        geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
        geometry.setIndex(side === 1 ? indices : [...indices].reverse());
        return geometry;
    };
    return { [-1]: glove(-1), 1: glove(1) };
}
