import { attribute, color, float, mix, mx_noise_float, positionWorld, smoothstep } from "three/tsl";
import type { Scene } from "three/webgpu";
import { BufferAttribute, BufferGeometry, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { Terrain } from "./terrain.ts";

// The ground as one height-field mesh sampled from the shared terrain, coloured as gravel, verge,
// forest floor and lake mud from per-vertex road and shore distances. A blockout for scale and
// sightlines; the road and floor layers replace its colours with real materials.

const spacing = 1;

/** The blockout ground. */
export const groundLayer: Layer = {
    name: "ground",
    add: ({ scene, terrain }) =>
    {
        addGround(scene, terrain);
        return undefined;
    },
};

/** Adds the ground mesh covering the terrain's bounds. */
function addGround(scene: Scene, terrain: Terrain): void
{
    const { bounds } = terrain;
    const count = Math.round(2 * bounds.radius / spacing) + 1;
    const positions = new Float32Array(count * count * 3);
    const roadDistance = new Float32Array(count * count);
    const shore = new Float32Array(count * count);
    for (let j = 0; j < count; j++)
    {
        for (let i = 0; i < count; i++)
        {
            const k = j * count + i;
            const x = bounds.x - bounds.radius + i * spacing;
            const z = bounds.z - bounds.radius + j * spacing;
            positions.set([x, terrain.height(x, z), z], k * 3);
            roadDistance[k] = terrain.roadAt(x, z).distance;
            shore[k] = terrain.shore(x, z);
        }
    }
    const indices = new Uint32Array((count - 1) * (count - 1) * 6);
    let n = 0;
    for (let j = 0; j < count - 1; j++)
    {
        for (let i = 0; i < count - 1; i++)
        {
            const a = j * count + i;
            const b = a + 1;
            const c = a + count;
            const d = c + 1;
            indices.set([a, c, b, b, c, d], n);
            n += 6;
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("roadDistance", new BufferAttribute(roadDistance, 1));
    geometry.setAttribute("shore", new BufferAttribute(shore, 1));
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const mesh = new Mesh(geometry, groundMaterial(terrain));
    mesh.receiveShadow = true;
    scene.add(mesh);
}

/** Gravel on the road bed, a grassy verge, mossy floor beyond and dark mud at the water. */
function groundMaterial(terrain: Terrain): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const road = attribute("roadDistance", "float");
    const shore = attribute("shore", "float");
    const xz = positionWorld.xz;
    const patches = mx_noise_float(xz.mul(0.18)).mul(0.5).add(0.5);
    const grain = mx_noise_float(xz.mul(3.1)).mul(0.5).add(0.5);
    const ragged = mx_noise_float(xz.mul(0.9)).mul(0.6);

    const floor = mix(color(0x343d22), color(0x4b4630), patches);
    const verge = mix(color(0x5b5c37), color(0x6b6440), grain);
    const gravel = mix(color(0x6d675b), color(0x8b8475), grain);
    const mud = color(0x3f392d);
    const half = float(terrain.roadHalfWidth);

    const onVerge = smoothstep(half.add(3.5), half.add(0.8), road.add(ragged));
    const onRoad = smoothstep(half.add(0.5), half.sub(0.4), road.add(ragged.mul(0.5)));
    const atWater = smoothstep(4, 0.5, shore.add(ragged));
    material.colorNode = mix(mix(mix(floor, verge, onVerge), gravel, onRoad), mud, atWater);
    return material;
}
