import { positionWorld, vec3 } from "three/tsl";
import type { MeshStandardNodeMaterial } from "three/webgpu";
import { BufferGeometry, Color, Float32BufferAttribute, Mesh } from "three/webgpu";

import type { Pad } from "./aquatic-placement.ts";
import type { lakeMap } from "./lake-map.ts";

/** World-anchored pads conform to every triangle without a second coplanar mesh. */
export function padField(sheet: ReturnType<typeof lakeMap>)
{
    const field = sheet.at(positionWorld.xz);
    return { colour: vec3(field.r, field.g, field.g.mul(0.18)).div(field.a.max(0.001)), coverage: field.a, shelter: field.b };
}

/** White stars and smaller yellow cups, with raised golden centres. */
export function blossoms(pads: readonly Pad[], material: MeshStandardNodeMaterial)
{
    return pads.filter(p => p.flower).map(({ x, z, turn, flower }) =>
    {
        const white = flower === "white";
        const positions: number[] = [];
        const colours: number[] = [];
        const petals = white ? 21 : 8;
        for (let i = 0; i < petals + 8; i++)
        {
            const centre = i >= petals;
            const angle = turn + i * 2.4;
            const length = centre ? 0.012 : white ? 0.071 - i * 0.002 : 0.031;
            const height = centre ? 0.047 : white ? 0.026 + i * 0.0015 : 0.052;
            const width = centre ? 0.006 : 0.016;
            const tint = new Color(centre ? 0xff9f14 : white ? 0xfffbea : 0xffcf18);
            function point(t: number, y: number, side: number)
            {
                positions.push(length * t * Math.cos(angle) - side * Math.sin(angle), y, length * t * Math.sin(angle) + side * Math.cos(angle));
                colours.push(...tint.clone().multiplyScalar(0.46 + 0.6 * t).toArray());
            }
            point(0, -0.003, 0);
            point(0.66, height * 0.55, width);
            point(0.66, height * 0.55, -width);
            point(0.66, height * 0.55, -width);
            point(0.66, height * 0.55, width);
            point(1, height, 0);
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, 0, z);
        return { x, z, mesh };
    });
}
