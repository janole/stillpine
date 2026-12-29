import type { MeshStandardNodeMaterial } from "three/webgpu";
import { BufferAttribute, BufferGeometry, Mesh } from "three/webgpu";

// Lines between two moving points, for the sled team: a square cord that hangs through when it is
// longer than the way between its ends, and lies on the snow where it would hang below it.

type Point = readonly [x: number, y: number, z: number];

const parts = 10;
const corners = 4;

/** How far a line of this length hangs through between ends this far apart: the shallow arc's rule, with less for a line nearly folded up. */
export function sagOf(length: number, apart: number): number
{
    return length <= apart ? 0 : Math.min(length / 2, Math.sqrt(3 / 8 * length * (length - apart)));
}

/** Makes one cord; `lay` puts it between two points, `sag` metres deep in the middle and never below `floor`. */
export function createCord(material: MeshStandardNodeMaterial, radius: number): { mesh: Mesh; lay: (from: Point, to: Point, sag?: number, floor?: number) => void }
{
    const positions = new BufferAttribute(new Float32Array((parts + 1) * corners * 3), 3);
    const normals = new BufferAttribute(new Float32Array((parts + 1) * corners * 3), 3);
    const indices: number[] = [];
    for (let i = 0; i < parts; i++)
    {
        for (let j = 0; j < corners; j++)
        {
            const [a, b] = [i * corners + j, i * corners + (j + 1) % corners];
            indices.push(a, b, a + corners, b, b + corners, a + corners);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", positions);
    geometry.setAttribute("normal", normals);
    geometry.setIndex(indices);
    const mesh = new Mesh(geometry, material);
    // It moves with the team, which is always near.
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    return {
        mesh,
        lay: ([ax, ay, az], [bx, by, bz], sag = 0, floor = -Infinity) =>
        {
            const flat = Math.max(1e-6, Math.hypot(bx - ax, bz - az));
            const [sx, sz] = [-(bz - az) / flat, (bx - ax) / flat];
            for (let i = 0; i <= parts; i++)
            {
                const t = i / parts;
                const y = Math.max(floor, ay + (by - ay) * t - sag * 4 * t * (1 - t));
                for (let j = 0; j < corners; j++)
                {
                    const turn = (j + 0.5) / corners * 2 * Math.PI;
                    const [out, up] = [Math.cos(turn), Math.sin(turn)];
                    const k = i * corners + j;
                    positions.setXYZ(k, ax + (bx - ax) * t + sx * out * radius, y + up * radius, az + (bz - az) * t + sz * out * radius);
                    normals.setXYZ(k, sx * out, up, sz * out);
                }
            }
            positions.needsUpdate = true;
            normals.needsUpdate = true;
        },
    };
}
