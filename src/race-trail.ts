import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import type { Layer } from "./layer.ts";
import { createNoise2, smoothstep } from "./noise.ts";
import type { CourseSpot, RaceCourse } from "./race-course.ts";
import { groomed } from "./race-ground.ts";
import { teamTable } from "./sled-team.ts";
import type { Terrain } from "./terrain.ts";
import { drawnHeight, horizon } from "./world-tile.ts";

// The race's trail, for now: a strip of packed snow laid over the road along the whole course, with
// posts at the start and a chequered banner over the finish. It needs no snowfall and changes
// nothing under it. The team stands `trailLift` above the ground, which is where the strip lies.

/** Metres the packed snow lies above the groomed ground, which clears the crests of a washboard road. */
export const trailLift = 0.09;
/** Metres along the course between two rows of the strip, and in one of its pieces. */
const rowGap = 0.5;
const pieceRows = 80;
/** Metres to the right of the middle: the runners' grooves, the ruts of the road under it, the packed edge and the soft one. */
const across = [-teamTable.soft, -1.8, -teamTable.packed, -0.8, -0.38, -0.27, -0.16, 0, 0.16, 0.27, 0.38, 0.8, teamTable.packed, 1.8, teamTable.soft];
const groove = 0.27;

type Colour = readonly [number, number, number];
const packed: Colour = [0.66, 0.72, 0.79];
const soft: Colour = [0.86, 0.89, 0.92];

/** One piece of the strip, from `first` for `rows` rows. */
function piece(course: RaceCourse, height: (x: number, z: number) => number, snow: (x: number, z: number) => number, first: number, rows: number, noise: (x: number, y: number) => number): BufferGeometry
{
    const positions: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    const side = across.length;
    for (let row = 0; row <= rows; row++)
    {
        const distance = first + row * rowGap;
        const { x, z, yaw } = course.at(distance);
        const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
        for (const [i, out] of across.entries())
        {
            const edge = i === 0 || i === side - 1;
            // The rim wanders a little and runs out into the ground.
            const wide = edge ? out * (1 + 0.09 * noise(distance * 0.55, i)) : out;
            const [px, pz] = [x + rx * wide, z + rz * wide];
            positions.push(px, edge ? height(px, pz) - 0.03 : snow(px, pz) + (Math.abs(out) === groove ? trailLift - 0.012 : trailLift), pz);
            const loose = smoothstep(teamTable.packed - 0.3, teamTable.soft, Math.abs(out));
            const worn = (Math.abs(out) === groove ? 0.8 : 1) * (1 + 0.06 * noise(distance * 0.8, out * 2));
            colours.push(...packed.map((value, channel) => Math.min(1, (value + ((soft[channel] ?? 1) - value) * loose) * worn)));
            if (row < rows && !edge || row < rows && i === 0)
            {
                const a = row * side + i;
                indices.push(a, a + 1, a + side, a + 1, a + side + 1, a + side);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** Two posts beside the trail, with a chequered banner between them or not. */
function gate(terrain: Terrain, { x, z, yaw }: CourseSpot, banner: boolean): Group
{
    const paint = (color: string): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ color, roughness: 0.7 });
    const [red, white, black] = [paint("#b3261e"), paint("#f1f1ea"), paint("#1c1e1b")];
    const group = new Group();
    const middle = terrain.height(x, z);
    group.position.set(x, middle, z);
    group.rotation.y = yaw;
    const [half, top] = [teamTable.soft + 0.5, banner ? 3.4 : 1.3];
    for (const side of [-half, half])
    {
        const foot = terrain.height(x + Math.cos(yaw) * side, z - Math.sin(yaw) * side) - middle - 0.4;
        const post = new Mesh(new CylinderGeometry(0.05, 0.05, top - foot, 10), red);
        post.position.set(side, (top + foot) / 2, 0);
        group.add(post);
    }
    if (banner)
    {
        const [columns, rows] = [14, 2];
        const size = 2 * half / columns;
        const square = new BoxGeometry(size, size, 0.03);
        for (let i = 0; i < columns * rows; i++)
        {
            const [column, row] = [i % columns, Math.floor(i / columns)];
            const mesh = new Mesh(square, (column + row) % 2 ? white : black);
            mesh.position.set(-half + (column + 0.5) * size, top - (row + 0.5) * size, 0);
            group.add(mesh);
        }
    }
    for (const mesh of group.children) {mesh.castShadow = true;}
    return group;
}

/** The packed strip with its start and finish, drawn where the ground under it is. */
export const raceTrailLayer: Layer = {
    name: "trail",
    optIn: true,
    needsTrees: true,
    add: context =>
    {
        const { scene, terrain, course, ground } = context;
        if (!course) {return undefined;}
        const height = drawnHeight(terrain, ground?.meshHeight);
        const snow = groomed(course, height);
        const noise = createNoise2(terrain.seed + 811);
        const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
        const parts: { x: number; z: number; object: Mesh | Group }[] = [];
        const sections: BufferGeometry[] = [];
        const rows = Math.floor((course.to - course.from) / rowGap);
        for (let row = 0; row < rows; row += pieceRows)
        {
            const count = Math.min(pieceRows, rows - row);
            const strip = new Mesh(piece(course, height, snow, course.from + row * rowGap, count, noise), material);
            sections.push(strip.geometry);
            strip.name = "Race trail";
            strip.receiveShadow = true;
            parts.push({ ...course.at(course.from + (row + count / 2) * rowGap), object: strip });
        }
        for (const [distance, banner] of [[0, false], [course.length, true]] as const)
        {
            const spot = course.at(distance);
            parts.push({ x: spot.x, z: spot.z, object: gate(terrain, spot, banner) });
        }
        context.trailHeight = (x, z, near) =>
        {
            // Search only the rows within reach of the dog. Across a turn even
            // adjacent rows can be skewed, so interpolate the actual triangles.
            const middle = Math.floor((near - course.from) / rowGap);
            for (let row = middle - 2; row <= middle + 2; row++)
            {
                const geometry = sections[Math.floor(row / pieceRows)];
                if (!geometry || row < 0 || row >= rows) {continue;}
                const p = geometry.getAttribute("position");
                const side = across.length;
                const first = row % pieceRows * side;
                const triangle = (a: number, b: number, c: number): number | undefined =>
                {
                    const dx = x - p.getX(a);
                    const dz = z - p.getZ(a);
                    const bx = p.getX(b) - p.getX(a);
                    const bz = p.getZ(b) - p.getZ(a);
                    const cx = p.getX(c) - p.getX(a);
                    const cz = p.getZ(c) - p.getZ(a);
                    const area = bx * cz - cx * bz;
                    const u = (dx * cz - dz * cx) / area;
                    const v = (dz * bx - dx * bz) / area;
                    if (u < 0 || v < 0 || u + v > 1) {return undefined;}
                    return (1 - u - v) * p.getY(a) + u * p.getY(b) + v * p.getY(c);
                };
                for (let a = first; a < first + side - 1; a++)
                {
                    const y = triangle(a, a + 1, a + side) ?? triangle(a + 1, a + side + 1, a + side);
                    if (y !== undefined) {return y;}
                }
            }
            return snow(x, z) + trailLift;
        };
        scene.add(...parts.map(({ object }) => object));
        return ({ eye: [x, , z] }) =>
        {
            for (const part of parts) {part.object.visible = Math.hypot(part.x - x, part.z - z) < horizon - pieceRows * rowGap / 2;}
        };
    },
};
