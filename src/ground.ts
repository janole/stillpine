import { attribute, color, mix, mx_noise_float, positionLocal, positionWorld, smoothstep } from "three/tsl";
import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import { groundGrid } from "./ground-grid.ts";
import { discard } from "./instances.ts";
import type { GroundChannels, GroundFinish, Layer, LayerContext } from "./layer.ts";
import { groundFinishes } from "./layer.ts";
import type { Tile } from "./world-tile.ts";
import { horizon, intervals, shelterAround, tileAt, tilePoint } from "./world-tile.ts";

// One continuous surface. Later layers can dress the same material without an overlapping mesh.

/** Forest floor, grassy verge and lake mud beneath the road layer. */
export const groundLayer: Layer = {
    name: "ground",
    add: context =>
    {
        const { positions, surface, lanes, indices, locate, meshHeight } = groundGrid(context.terrain);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.setAttribute("surface", new Float32BufferAttribute(surface, 4));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const material = groundMaterial(context.palette);
        const { core } = context.terrain;
        const tiles = new Map<string, { tile: Tile; geometry: BufferGeometry; mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial> }>();
        const drawn = (x: number, z: number) =>
        {
            if (Math.max(Math.abs(x - core.x), Math.abs(z - core.z)) < core.radius)
            {
                const point = locate(x, z);
                return point && { ...point, geometry };
            }
            const { x: left, z: top } = tileAt(context.terrain, x, z);
            const found = tiles.get(left + "," + top);
            return found && { ...tilePoint(found.tile, x, z), geometry: found.geometry };
        };
        const fields = new Map<string, number>();
        const empty = (buffer: BufferGeometry, name: string, size: number) =>
        {
            buffer.setAttribute(name, new BufferAttribute(new Float32Array(buffer.getAttribute("position").count * size), size));
        };
        const addField = (name: string, values: Float32Array, size: number) =>
        {
            geometry.setAttribute(name, new BufferAttribute(values, size));
            fields.set(name, size);
            for (const tile of tiles.values()) {empty(tile.geometry, name, size);}
        };
        const addLanes = () =>
        {
            if (geometry.hasAttribute("lane")) {return false;}
            const shelter = shelterAround(context.terrain);
            const values = new Float32Array(positions.length);
            for (let i = 0; i < values.length; i += 3)
            {
                values.set([lanes[i / 3 * 2] ?? 0, lanes[i / 3 * 2 + 1] ?? 0, shelter(positions[i] ?? 0, positions[i + 2] ?? 0)], i);
            }
            geometry.setAttribute("lane", new BufferAttribute(values, 3));
            return true;
        };
        const finishes = new Map<typeof groundFinishes[number], GroundFinish>();
        let base: GroundChannels | undefined;
        // Once the ground has been drawn, each mix of treatments keeps a material of its own, so that one
        // can be compiled while another is on show, and going back to it costs nothing.
        const worn = new Map<string, MeshStandardNodeMaterial>();
        const numbered: GroundFinish[] = [];
        const dress = (active: readonly GroundFinish[], channels: GroundChannels & Partial<ReturnType<GroundFinish>>): void =>
        {
            numbered.push(...active.filter(finish => !numbered.includes(finish)));
            const key = active.map(finish => numbered.indexOf(finish)).join();
            if (!started)
            {
                Object.assign(material, { positionNode: null }, channels);
                material.needsUpdate = true;
                worn.clear();
                worn.set(key, material);
                return;
            }
            let next = worn.get(key);
            if (!next)
            {
                const { color: tint, roughness, emissiveNode, aoNode, receivedShadowNode } = material;
                next = Object.assign(new MeshStandardNodeMaterial({ roughness }), { color: tint, emissiveNode, aoNode, receivedShadowNode }, channels);
                worn.set(key, next);
            }
            mesh.material = next;
            for (const tile of tiles.values()) {tile.mesh.material = next;}
        };
        let started = false;
        const ground: NonNullable<LayerContext["ground"]> = { material, geometry, meshHeight, drawn, addField, addLanes, treat: (name, finish, addedField = false) =>
        {
            base ??= { colorNode: material.colorNode, roughnessNode: material.roughnessNode, normalNode: material.normalNode };
            if (finishes.get(name) === finish) {return;}
            if (finish) {finishes.set(name, finish);}
            else {finishes.delete(name);}
            const active = groundFinishes.flatMap(known => finishes.get(known) ?? []);
            ground.finish = active.length ? (channels, position = positionLocal) =>
                active.reduce((all, next) => next(all, all.positionNode), { ...channels, positionNode: position }) : undefined;
            if (ground.refresh) {ground.refresh(addedField);}
            else {dress(active, ground.finish?.(base) ?? base);}
        } };
        context.ground = ground;
        const mesh = new Mesh<BufferGeometry, MeshStandardNodeMaterial>(geometry, material);
        mesh.receiveShadow = true;
        context.scene.add(mesh);
        context.tiles.push(({ grid, tile: place }) =>
        {
            if (!grid) {return undefined;}
            const buffer = new BufferGeometry();
            buffer.setAttribute("position", new BufferAttribute(grid.positions, 3));
            buffer.setAttribute("surface", new BufferAttribute(grid.surface, 4));
            buffer.setAttribute("lane", new BufferAttribute(grid.lanes, 3));
            buffer.setAttribute("moisture", new BufferAttribute(grid.damp, 2));
            buffer.setAttribute("exposure", new BufferAttribute(grid.exposure, 3));
            buffer.setIndex(new BufferAttribute(triangles.slice(), 1));
            buffer.setAttribute("normal", new BufferAttribute(grid.normals, 3));
            for (const [name, size] of fields) {empty(buffer, name, size);}
            const tile = new Mesh(buffer, mesh.material);
            tile.receiveShadow = true;
            context.scene.add(tile);
            const key = place.x + "," + place.z;
            tiles.set(key, { tile: place, geometry: buffer, mesh: tile });
            return () =>
            {
                tiles.delete(key);
                context.scene.remove(tile);
                discard(tile);
            };
        });
        return ({ eye: [x, , z] }) =>
        {
            started = true;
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
