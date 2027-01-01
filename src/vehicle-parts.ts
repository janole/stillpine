import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Material } from "three/webgpu";
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

// Batch original parts by moving pivot. RoundedBoxGeometry is from Three.js (MIT).
/** Assemble one rigid piece with a colour and surface finish per vertex. `extras` names further attributes every geometry brings, with their sizes. */
export function parts(extras: Readonly<Record<string, number>> = {})
{
    const positions: number[] = [];
    const normals: number[] = [];
    const colours: number[] = [];
    const finish: number[] = [];
    const kept = Object.entries(extras).map(([name, size]) => ({ name, size, values: [] as number[] }));
    const add = (geometry: BufferGeometry, tint: number | Color, roughness = 0.76) =>
    {
        const colour = new Color(tint);
        const position = geometry.getAttribute("position");
        const normal = geometry.getAttribute("normal");
        const count = geometry.index?.count ?? position.count;
        for (let i = 0; i < count; i++)
        {
            const j = geometry.index?.getX(i) ?? i;
            positions.push(position.getX(j), position.getY(j), position.getZ(j));
            normals.push(normal.getX(j), normal.getY(j), normal.getZ(j));
            colours.push(colour.r, colour.g, colour.b);
            finish.push(roughness);
            for (const { name, size, values } of kept)
            {
                const extra = geometry.getAttribute(name);
                for (let part = 0; part < size; part++) {values.push(extra.getComponent(j, part));}
            }
        }
        geometry.dispose();
    };
    const box = (tint: number, x: number, y: number, z: number, width: number, height: number, depth: number, bevel = 0, roughness = 0.76, tilt = 0) =>
    {
        const geometry = bevel ? new RoundedBoxGeometry(width, height, depth, 1, bevel) : new BoxGeometry(width, height, depth);
        add(geometry.rotateX(tilt).translate(x, y, z), tint, roughness);
    };
    const mesh = (material: Material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 })) =>
    {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
        geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
        geometry.setAttribute("finish", new Float32BufferAttribute(finish, 1));
        for (const { name, size, values } of kept) {geometry.setAttribute(name, new Float32BufferAttribute(values, size));}
        const result = new Mesh(geometry, material);
        result.castShadow = true;
        result.receiveShadow = true;
        return result;
    };
    return { add, box, mesh };
}
