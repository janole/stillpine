import { attribute, color, mix, mx_noise_float, positionWorld, smoothstep } from "three/tsl";
import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import { groundGrid } from "./ground-grid.ts";
import { discard } from "./instances.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { horizon, intervals } from "./world-tile.ts";

// One continuous surface. Later layers can dress the same material without an overlapping mesh.

/** Forest floor, grassy verge and lake mud beneath the road layer. */
export const groundLayer: Layer = {
    name: "ground",
    add: context =>
    {
        const { positions, surface, indices, meshHeight } = groundGrid(context.terrain);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.setAttribute("surface", new Float32BufferAttribute(surface, 4));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const material = groundMaterial(context.palette);
        context.ground = { material, geometry, meshHeight };
        const mesh = new Mesh(geometry, material);
        mesh.receiveShadow = true;
        context.scene.add(mesh);
        context.tiles.push(({ grid }) =>
        {
            if (!grid) {return undefined;}
            const buffer = new BufferGeometry();
            buffer.setAttribute("position", new BufferAttribute(grid.positions, 3));
            buffer.setAttribute("surface", new BufferAttribute(grid.surface, 4));
            buffer.setAttribute("moisture", new BufferAttribute(grid.damp, 1));
            buffer.setAttribute("exposure", new BufferAttribute(grid.exposure, 1));
            buffer.setIndex(new BufferAttribute(triangles.slice(), 1));
            buffer.setAttribute("normal", new BufferAttribute(grid.normals, 3));
            const tile = new Mesh(buffer, material);
            tile.receiveShadow = true;
            context.scene.add(tile);
            return () =>
            {
                context.scene.remove(tile);
                discard(tile);
            };
        });
        return ({ eye: [x, , z] }) =>
        {
            const { core } = context.terrain;
            mesh.visible = Math.max(Math.abs(x - core.x), Math.abs(z - core.z)) <= core.radius + horizon;
        };
    },
};

const triangles = new Uint16Array(intervals ** 2 * 6);
for (let j = 0; j < intervals; j++)
{
    for (let i = 0; i < intervals; i++)
    {
        const a = i + j * (intervals + 1);
        const b = a + intervals + 1;
        triangles.set([a, b, b + 1, a, b + 1, a + 1], (j * intervals + i) * 6);
    }
}

function groundMaterial({ swatch }: LayerContext["palette"])
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const surface = attribute("surface", "vec4");
    const xz = positionWorld.xz;
    const patches = mx_noise_float(xz.mul(0.18)).mul(0.5).add(0.5);
    const grain = mx_noise_float(xz.mul(3.1)).mul(0.5).add(0.5);
    const ragged = mx_noise_float(xz.mul(0.9)).mul(0.6);

    const floor = mix(swatch("litter", 0x343d22, 0x39362b), swatch("litter", 0x4b4630, 0x594837), patches);
    const verge = mix(swatch("litter", 0x5b5c37, 0x625546), swatch("litter", 0x6b6440, 0x75634d), grain);
    const onVerge = smoothstep(0.8, 3.5, surface.x.add(ragged)).oneMinus();
    const atWater = smoothstep(0.5, 4, surface.w.add(ragged)).oneMinus();
    const colorNode = mix(mix(floor, verge, onVerge), color(0x3f392d), atWater);
    return Object.assign(material, { colorNode, normalNode: null, roughnessNode: null });
}
