import type { Mesh } from "three/webgpu";
import { Float32BufferAttribute, Vector3 } from "three/webgpu";

// How much open sky each corner of a part sees past the parts around it, worked out once while building.
// Parts are filled into a coarse grid, and a few rays from every corner feel their way through it.

/** Metres across a cell of the grid. */
const cell = 0.022;
/** Metres beyond which a part no longer shades another. */
const reach = 0.42;
/** Spread evenly over the sphere. */
const rays = Array.from({ length: 34 }, (_, i) =>
{
    const y = 1 - 2 * (i + 0.5) / 34;
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    const flat = Math.sqrt(1 - y * y);
    return new Vector3(flat * Math.cos(turn), y, flat * Math.sin(turn));
});

/** Marks a corner that lies inside another part. */
const buried = -1;

const key = (x: number, y: number, z: number): number => ((Math.floor(x / cell) + 512) * 1024 + Math.floor(y / cell) + 512) * 1024 + Math.floor(z / cell) + 512;

/** Marks every cell a triangle of `mesh` passes through. */
function fill(mesh: Mesh, taken: Set<number>): void
{
    const at = mesh.geometry.getAttribute("position");
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < at.count; i += 3)
    {
        a.fromBufferAttribute(at, i).add(mesh.position);
        b.fromBufferAttribute(at, i + 1).add(mesh.position).sub(a);
        c.fromBufferAttribute(at, i + 2).add(mesh.position).sub(a);
        const steps = Math.ceil(Math.max(b.length(), c.length()) / (cell * 0.7));
        for (let u = 0; u <= steps; u++)
        {
            for (let v = 0; v <= steps - u; v++) {taken.add(key(a.x + (b.x * u + c.x * v) / steps, a.y + (b.y * u + c.y * v) / steps, a.z + (b.z * u + c.z * v) / steps));}
        }
    }
}

/** The share of the sky over a surface that reaches `from`, past everything `taken`. */
function seen(from: Vector3, normal: Vector3, taken: ReadonlySet<number>): number
{
    let [light, all] = [0, 0];
    for (const ray of rays)
    {
        const share = ray.dot(normal);
        if (share <= 0.05) {continue;}
        all += share;
        let free = 1;
        for (let far = cell; far < reach; far += cell)
        {
            if (!taken.has(key(from.x + ray.x * far, from.y + ray.y * far, from.z + ray.z * far))) {continue;}
            free = Math.min(1, 1.3 * far / reach);
            break;
        }
        light += share * free;
    }
    return all ? light / all : 1;
}

/** Gives every mesh an `open` value per corner, from 0, shut in, to 1, free, as they stand together. */
export function bakeOpenness(meshes: readonly Mesh[]): void
{
    const taken = new Set<number>();
    for (const mesh of meshes) {fill(mesh, taken);}
    for (const { geometry, position: shift } of meshes)
    {
        const [at, normal] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
        const open = new Float32Array(at.count);
        const known = new Map<string, number>();
        const places: string[] = [];
        for (let i = 0; i < at.count; i++)
        {
            const n = new Vector3().fromBufferAttribute(normal, i);
            // Clear of the cells its own surface lies in.
            const from = new Vector3().fromBufferAttribute(at, i).add(shift).addScaledVector(n, cell * 1.6);
            const place = from.toArray().map(x => x.toFixed(3)).join();
            places.push(place);
            if (!known.has(place)) {known.set(place, taken.has(key(from.x, from.y, from.z)) ? buried : seen(from, n, taken));}
            open[i] = known.get(place) ?? 1;
        }
        // A corner inside another part would draw a ragged black spot round the joint. It takes after its neighbours.
        const beside = new Map<string, [sum: number, count: number]>();
        for (let i = 0; i < at.count; i++)
        {
            if (open[i] !== buried) {continue;}
            const sum = beside.get(places[i] ?? "") ?? [0, 0];
            for (let k = i - i % 3; k < i - i % 3 + 3; k++)
            {
                const other = open[k] ?? buried;
                if (other === buried) {continue;}
                sum[0] += other;
                sum[1]++;
            }
            beside.set(places[i] ?? "", sum);
        }
        places.forEach((place, i) =>
        {
            const [sum, count] = beside.get(place) ?? [0, 0];
            if (open[i] === buried) {open[i] = count ? 0.85 * sum / count : 0.25;}
        });
        geometry.setAttribute("open", new Float32BufferAttribute(open, 1));
    }
}
