import type { Color } from "three/webgpu";
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three/webgpu";

// Collects the vertices of a tree's wood and foliage as it grows.

const tau = Math.PI * 2;
const up = new Vector3(0, 1, 0);

/** A step of `length` metres along the ground towards an angle, and `rise` up. */
export function radial(angle: number, length: number, rise: number): Vector3
{
    return new Vector3(Math.cos(angle) * length, rise, Math.sin(angle) * length);
}

/** A mesh under construction, coloured and textured per vertex. */
export class Surface
{
    positions: number[] = [];
    colours: number[] = [];
    coords: number[] = [];
    indices: number[] = [];
    normals: number[] = [];

    vertex(p: Vector3, c: Color, u: number, v: number): void
    {
        this.positions.push(p.x, p.y, p.z);
        this.colours.push(c.r, c.g, c.b);
        this.coords.push(u, v);
    }

    /** The way a vertex faces, given for all of them or none: without it they follow from the triangles. */
    normal(n: Vector3): void
    {
        const { x, y, z } = n.normalize();
        this.normals.push(x, y, z);
    }

    seams: [number, number][] = [];

    geometry(): BufferGeometry
    {
        const g = new BufferGeometry();
        g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
        g.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
        g.setAttribute("uv", new Float32BufferAttribute(this.coords, 2));
        g.setIndex(this.indices);
        if (this.normals.length)
        {
            g.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
            return g;
        }
        g.computeVertexNormals();
        // Smooth across the duplicated UV seam.
        const normal = g.getAttribute("normal");
        for (const [a, b] of this.seams)
        {
            const n = new Vector3().fromBufferAttribute(normal, a).add(new Vector3().fromBufferAttribute(normal, b)).normalize();
            normal.setXYZ(a, n.x, n.y, n.z);
            normal.setXYZ(b, n.x, n.y, n.z);
        }
        return g;
    }

    // Tapered limbs with the axis chosen perpendicular to the branch.
    limb(start: Vector3, end: Vector3, r: number, tip: number, c: Color, sides: number): void
    {
        const axis = end.clone().sub(start);
        const right = axis.clone().cross(up).normalize();
        const back = right.clone().cross(axis).normalize();
        for (let i = 0; i <= sides; i++)
        {
            const a = i * tau / sides;
            const d = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(back, Math.sin(a));
            const j = this.positions.length / 3;
            this.vertex(start.clone().addScaledVector(d, r), c, i / sides, 0);
            this.vertex(end.clone().addScaledVector(d, tip), c, i / sides, axis.length() / 4);
            if (i < sides) { this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3); }
        }
    }

    spray(base: Vector3, angle: number, width: number, reach: number, rise: number, c: Color): void
    {
        const across = radial(angle + Math.PI / 2, width / 2, 0);
        const top = base.clone().add(radial(angle, reach, rise));
        const j = this.positions.length / 3;
        for (const [p, v] of [[base, 0], [top, 1]] as const)
        {
            this.vertex(p.clone().sub(across), c, 0, v);
            this.vertex(p.clone().add(across), c, 1, v);
        }
        this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
}
