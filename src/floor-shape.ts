import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from "three/webgpu";

import type { Patch } from "./floor-placement.ts";
import { floorStoneSize } from "./floor-placement.ts";
import { createRandom } from "./noise.ts";

// Build in metres around one buried pivot. Leaves have a raised midrib and grass bends
// outwards in progressively narrower sections, so both keep a silhouette from above. Both spread
// wider than they stand tall, so neighbouring clumps overlap into low cover instead of tufts.

/** One reusable piece of ground cover, with shaded bases and lighter new growth. */
export function floorShape(kind: Patch["kind"], seed: number)
{
    const random = createRandom(seed);
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const point = (p: Vector3, color: Color, strength: number) =>
    {
        positions.push(p.x, p.y, p.z);
        colors.push(color.r * strength, color.g * strength, color.b * strength);
        return positions.length / 3 - 1;
    };
    const radial = (angle: number, radius: number, y: number) => new Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

    function stick(a: Vector3, b: Vector3, width: number, color: Color)
    {
        const axis = b.clone().sub(a).normalize();
        const side = axis.clone().cross(new Vector3(0, 0, 1)).normalize().multiplyScalar(width);
        const first = positions.length / 3;
        for (let i = 0; i < 3; i++)
        {
            point(a.clone().add(side), color, 0.46);
            point(b.clone().addScaledVector(side, 0.53), color, 0.94);
            const j = first + i * 2;
            const next = first + (i + 1) % 3 * 2;
            indices.push(j, next, j + 1, next, next + 1, j + 1);
            side.applyAxisAngle(axis, Math.PI * 2 / 3);
        }
    }

    if (kind === "grass")
    {
        for (let i = 0; i < 19; i++)
        {
            const angle = random() * Math.PI * 2;
            const reach = 0.06 + random() * 0.17;
            // The outer blades lie flatter, so the clump arches out from a taller centre.
            const height = (0.09 + random() * 0.18) * (1.15 - reach * 2.2);
            const blade = new Color(random() < 0.14 ? 0xb69b58 : 0xa2ad54);
            const width = 0.0025 + random() * 0.002;
            const root = radial(angle, random() * 0.026, -0.024);
            const first = positions.length / 3;
            for (let k = 0; k <= 3; k++)
            {
                const t = k / 3;
                const p = root.clone().add(radial(angle, reach * t ** 2, height * t * (1.5 - t * 0.5)));
                const side = radial(angle + Math.PI / 2 + t * 0.55, width * (1 - 0.95 * t), 0);
                const j = point(p.clone().sub(side), blade, 0.16 + t);
                point(p.add(side), blade, 0.26 + t);
                if (j > first) {indices.push(j - 2, j - 1, j, j, j - 1, j + 1);}
            }
        }
    }
    else if (kind === "bilberry")
    {
        for (let i = 0; i < 11; i++)
        {
            const angle = i * 2.4 + random() * 0.6;
            const root = radial(angle, 0.04 + random() * 0.06, -0.025);
            const tip = radial(angle, 0.12 + random() * 0.14, 0.12 + random() * 0.17);
            stick(root, tip, 0.0038, new Color(0x786339));
            for (let j = 0; j < 10; j++)
            {
                const t = 0.27 + j * 0.08;
                const base = root.clone().lerp(tip, t);
                const yaw = angle + j * 2.67;
                const length = 0.031 + random() * 0.027;
                const axis = radial(yaw, length, length * (random() - 0.24));
                const side = radial(yaw + Math.PI / 2, length * 0.34, 0.004 * random());
                const mid = base.clone().addScaledVector(axis, 0.52);
                const leaf = new Color(0x396530).lerp(new Color(0x789642), random() * t);
                const a = point(base, leaf, t * 0.54);
                const b = point(mid.clone().sub(side).addScaledVector(axis, -0.15), leaf, t);
                const f = point(mid.clone().addScaledVector(side, -0.78).addScaledVector(axis, 0.2), leaf, t + 0.09);
                const c = point(base.add(axis), leaf, t + 0.23);
                const d = point(mid.clone().add(side).addScaledVector(axis, -0.15), leaf, t + 0.14);
                const g = point(mid.clone().addScaledVector(side, 0.78).addScaledVector(axis, 0.2), leaf, t + 0.19);
                const e = point(mid.add(new Vector3(0, 0.004, 0)), leaf, t + 0.35);
                indices.push(a, d, e, e, d, g, e, g, c, a, e, b, b, e, f, f, e, c);
            }
        }
    }
    else if (kind === "twig")
    {
        const bark = new Color(0x876144);
        const fork = new Vector3(0, 0.005, 0);
        stick(new Vector3(-0.13, 0, 0.012), fork, 0.008, bark);
        stick(fork, new Vector3(0.11, 0, 0.006), 0.005, bark);
        stick(fork, new Vector3(0.074, 0.016, -0.041), 0.003, bark);
    }
    else
    {
        const stone = new IcosahedronGeometry(1);
        const vertices = stone.getAttribute("position");
        for (let i = 0; i < vertices.count; i++)
        {
            const p = new Vector3().fromBufferAttribute(vertices, i);
            const light = 0.38 + Math.max(0, p.y) * 0.72;
            p.multiply(new Vector3(...floorStoneSize));
            indices.push(point(p, new Color(0x827668), light));
        }
    }

    const shape = new BufferGeometry();
    shape.setAttribute("position", new Float32BufferAttribute(positions, 3));
    shape.setAttribute("color", new Float32BufferAttribute(colors, 3));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    return shape;
}
