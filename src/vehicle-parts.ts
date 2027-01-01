import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Material } from "three/webgpu";
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

// Batch original parts by moving pivot. RoundedBoxGeometry is from Three.js (MIT).
/** A sheet through `at`, which takes 0 to 1 both ways. It faces the side from which the second way runs anticlockwise of the first. */
export function curvedSheet(columns: number, rows: number, at: (s: number, t: number) => readonly [number, number, number]): BufferGeometry
{
    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    const point = (s: number, t: number) => new Vector3(...at(s, t));
    const step = 1e-4;
    for (let j = 0; j <= rows; j++)
    {
        for (let i = 0; i <= columns; i++)
        {
            const [s, t] = [i / columns, j / rows];
            positions.push(...at(s, t));
            const across = point(s + step, t).sub(point(s - step, t));
            const along = point(s, Math.min(1, t + step)).sub(point(s, Math.max(0, t - step)));
            normals.push(...across.cross(along).normalize().toArray());
            if (i === columns || j === rows) {continue;}
            const a = j * (columns + 1) + i;
            index.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
        }
    }
    const sheet = new BufferGeometry();
    sheet.setAttribute("position", new Float32BufferAttribute(positions, 3));
    sheet.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    sheet.setIndex(index);
    return sheet;
}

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
