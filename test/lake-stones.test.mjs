import assert from "node:assert/strict";
import { test } from "node:test";
import { float } from "three/tsl";
import { Matrix4, Vector3 } from "three/webgpu";

import { granitePixels, graniteSize } from "../src/granite-texture.ts";
import { packStones } from "../src/lake-instances.ts";
import { lakeStones } from "../src/lake-stones.ts";
import { placeLakebed, shoreRocks } from "../src/lakebed-placement.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

const terrain = createTerrain(1, "shelf");
const water = createWaterSampler(terrain, readWater(null));
const shore = shoreRocks(terrain, water);
const shelf = placeLakebed(terrain, [], terrain.height, water).stones;

function build(rocks, mode, depth)
{
    const water = readWater(mode);
    return packStones(rocks, 1, water).map(lakeStones(1, water, depth));
}

function transforms(meshes)
{
    const rows = [];
    const matrix = new Matrix4();
    for (const mesh of meshes)
    {
        for (let i = 0; i < mesh.count; i++)
        {
            mesh.getMatrixAt(i, matrix);
            rows.push(matrix.toArray());
        }
    }
    return rows.sort((a, b) => a[12] - b[12]);
}

test("stone trials preserve placement and the normals trial preserves every vertex", () =>
{
    for (const rocks of [shore, shelf])
    {
        const stones = mode => build(rocks, mode, float(0));
        const original = stones("water:001");
        const normals = stones("stones:normals");
        assert.equal(original.length, 1);
        assert.equal(stones("stones:001").length, 1);
        assert.equal(stones(null).length, 7);
        assert.equal(original[0].material.flatShading, rocks === shelf);
        assert.equal(normals[0].material.flatShading, false);
        assert.deepEqual(original[0].geometry.attributes.position.array, normals[0].geometry.attributes.position.array);
        assert.notDeepEqual(original[0].geometry.attributes.normal.array, normals[0].geometry.attributes.normal.array);
        for (const mode of ["stones:normals", "stones:worn", "stones:granite"])
        {
            assert.deepEqual(transforms(stones(mode)), transforms(original));
        }
    }
});

test("six repeatable worn profiles fit the shared radius even when tilted", () =>
{
    for (const rocks of [shore, shelf])
    {
        const shapes = mode => build(rocks, mode).map(mesh => mesh.geometry).filter(g => g.index);
        const worn = shapes("stones:worn");
        const granite = shapes("stones:granite");
        assert.equal(worn.length, 6);
        assert.equal(new Set(worn.map(g => g.attributes.position.array.join())).size, 6);
        for (const [i, geometry] of worn.entries())
        {
            const { position, normal } = geometry.attributes;
            assert.deepEqual(position.array, granite[i].attributes.position.array);
            assert.equal(geometry.index.count / 3, rocks === shore ? 1280 : 320);
            for (let v = 0; v < position.count; v++)
            {
                const ray = new Vector3().fromBufferAttribute(position, v);
                const direction = new Vector3().fromBufferAttribute(normal, v);
                assert.ok(Math.hypot(ray.x, 0.73 * ray.y, 0.85 * ray.z) <= 1.000001);
                assert.ok(Math.abs(direction.length() - 1) < 1e-6 && ray.dot(direction) > 0);
            }
        }
    }
});

test("the granite tile repeats, keeps its mean and has no seam", () =>
{
    const pixels = granitePixels(1);
    assert.deepEqual(pixels, granitePixels(1));
    assert.notDeepEqual(pixels, granitePixels(2));
    const texels = pixels.length / 4;
    // The stones' tint is the colour far away, so brightness and slopes must average out.
    for (const channel of [0, 1, 2])
    {
        let sum = 0;
        for (let k = 0; k < texels; k++) {sum += pixels[4 * k + channel];}
        assert.ok(Math.abs(sum / texels - 127.5) < 2.5, `channel ${channel}`);
    }
    const step = (from, to) =>
    {
        let sum = 0;
        for (let j = 0; j < graniteSize; j++) {sum += Math.abs(pixels[4 * (from + j * graniteSize)] - pixels[4 * (to + j * graniteSize)]);}
        return sum / graniteSize;
    };
    assert.ok(step(graniteSize - 1, 0) < 2 * step(200, 201));
});
