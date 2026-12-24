import assert from "node:assert/strict";
import { test } from "node:test";
import { color, float, vec3 } from "three/tsl";
import { BufferAttribute, BufferGeometry, CompressedTexture, MeshStandardNodeMaterial, Scene } from "three/webgpu";

import { createBoard, readFx } from "../src/fx.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { soilChoice } from "../src/soil.ts";
import { cellsWithin, divisions, farthestPatch, fillCell, soilPatch } from "../src/soil-patch.ts";
import { groundTechniques, needsScans, techniques } from "../src/techniques.ts";
import { createTerrain } from "../src/terrain.ts";
import { tilingLayer } from "../src/tiling.ts";
import { buildTile, span, tileAt, tileHeight, tilePoint } from "../src/world-tile.ts";

const terrain = createTerrain(1, "shelf");
const { positions, surface, indices, locate, meshHeight } = groundGrid(terrain);
const geometry = new BufferGeometry();
geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
geometry.setAttribute("surface", new BufferAttribute(new Float32Array(surface), 4));
geometry.setIndex(indices);
geometry.computeVertexNormals();
const drawn = (x, z) =>
{
    const point = locate(x, z);
    return point && { ...point, geometry };
};

function cell()
{
    const target = new BufferGeometry();
    for (const [name, { itemSize }] of Object.entries(geometry.attributes))
    {
        target.setAttribute(name, new BufferAttribute(new Float32Array((divisions + 1) ** 2 * itemSize), itemSize));
    }
    return target;
}

test("the soil bands leave today's ground alone and say when they have nothing to shape", () =>
{
    const board = createBoard(groundTechniques(true), readFx(techniques, "?fx=nearSoil:displaced"), "webgpu");
    assert.equal(needsScans(board.choice()), false);
    assert.equal(board.state().techniques.nearSoil.waitsFor, "Ground tiling");
    board.set("tiling", "plain");
    assert.equal(board.state().techniques.nearSoil.waitsFor, undefined);
    assert.equal(soilChoice(board).near, "displaced");
    board.set("nearSoil", "normal");
    assert.equal(soilChoice(board), undefined);
    for (const [name, option] of [["midSoil", "parallax"], ["farSoil", "flat"], ["steepSoil", "triplanar"]])
    {
        const single = createBoard(techniques, readFx(techniques, `?fx=tiling:plain,${name}:${option}`), "webgl");
        assert.ok(soilChoice(single), name);
    }
});

test("the dense cells lie on the drawn ground and share their edges exactly", () =>
{
    // Beside the road, across it, and on the bank.
    for (const [x, z] of [[4, -12], [0, -3], [10, -20]])
    {
        const [a, b] = [cell(), cell()];
        assert.ok(fillCell(a, drawn, x, z));
        assert.ok(fillCell(b, drawn, x + 1, z));
        const at = a.getAttribute("position");
        for (let i = 0; i < at.count; i += 37)
        {
            assert.ok(Math.abs(at.getY(i) - meshHeight(at.getX(i), at.getZ(i))) < 1e-4);
        }
        for (let j = 0; j <= divisions; j++)
        {
            const right = j * (divisions + 1) + divisions;
            const left = j * (divisions + 1);
            assert.equal(at.getX(right), b.getAttribute("position").getX(left));
            assert.ok(Math.abs(at.getY(right) - b.getAttribute("position").getY(left)) < 1e-4);
        }
    }
    assert.equal(fillCell(cell(), () => undefined, 0, 0), false);
});

test("a streamed tile's triangle under a point matches its height", () =>
{
    const tile = tileAt(terrain, 300, 100);
    const { grid } = buildTile(terrain, tile);
    for (const [u, v] of [[0.2, 0.1], [0.1, 0.2], [7.3, 20.9], [span - 0.01, span - 0.02]])
    {
        const { corners, weights } = tilePoint(tile, tile.x + u, tile.z + v);
        const height = corners.reduce((sum, corner, i) => sum + grid.positions[corner * 3 + 1] * weights[i], 0);
        assert.ok(Math.abs(height - tileHeight(tile, grid.positions, tile.x + u, tile.z + v)) < 1e-6);
        assert.ok(Math.abs(corners.reduce((sum, corner, i) => sum + grid.positions[corner * 3] * weights[i], 0) - tile.x - u) < 1e-4);
    }
});

test("the dense ground is complete after a jump, grows without gaps on a walk and stays bounded", () =>
{
    const scene = new Scene();
    let loaded = true;
    const patch = soilPatch(scene, { drawn: (x, z) => loaded || x < 6 ? drawn(x, z) : undefined, geometry }, new MeshStandardNodeMaterial());
    assert.equal(patch.update(3, -12, 3), 3);
    const full = patch.count();
    assert.equal(full, cellsWithin(3, -12, 3).length);
    for (let i = 1; i <= 60; i++)
    {
        const reach = patch.update(3, -12 - i * 0.03, 3);
        assert.ok(reach > 2 && reach <= 3, String(reach));
    }
    assert.ok(patch.count() < full * 2.5);
    // Where a tile is missing the reach ends before it.
    loaded = false;
    patch.clear();
    assert.equal(patch.count(), 0);
    assert.equal(scene.children.length, 0);
    assert.equal(patch.update(3, -12, 4), 3);
    assert.ok(cellsWithin(0, 0, farthestPatch).length < 600);
});

test("displacing the near soil swaps meshes and switching back restores the ground", () =>
{
    const fx = createBoard(groundTechniques(true), readFx(techniques, "?fx=tiling:stochastic,nearSoil:displaced&band=nearSoil:near2"), "webgpu");
    const material = Object.assign(new MeshStandardNodeMaterial(), { colorNode: vec3(0.5), roughnessNode: float(0.7), normalNode: vec3(0, 1, 0) });
    const original = material.colorNode;
    const scan = () => ({ colour: new CompressedTexture(), normal: new CompressedTexture(), surface: new CompressedTexture() });
    const scene = new Scene();
    const update = tilingLayer.add({ scene, ground: { material, roadCover: float(0.5), geometry, drawn }, scans: { gravel: scan(), litter: scan(), moss: scan() }, terrain, fx, palette: { swatch: () => color(0x66523d) } });
    const frame = { eye: [4, 2, -12], time: 0 };
    update(frame);
    assert.ok(scene.children.length > 8);
    assert.ok(scene.children.every(mesh => mesh.material.positionNode && mesh.material.colorNode === material.colorNode));
    assert.ok(material.maskNode);
    fx.hold("nearSoil");
    update(frame);
    assert.equal(scene.children.length, 0);
    assert.equal(material.maskNode, null);
    fx.release();
    update(frame);
    assert.ok(scene.children.length > 8);
    fx.set("tiling", "procedural");
    assert.equal(material.colorNode, original);
    assert.equal(material.maskNode, null);
    assert.equal(scene.children.length, 0);
});
