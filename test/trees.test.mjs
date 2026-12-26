import assert from "node:assert/strict";
import { test } from "node:test";

import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";
import { dimensions, treeShape } from "../src/tree-shape.ts";

test("the mixed stand leaves the lake corridors and the clearing open", () =>
{
    const terrain = createTerrain(1);
    const views = Object.values(namedViews(terrain)).map(pose => ({ ...pose, radius: 2.5 }));
    const corridors = lakeSightlines(terrain);
    const trees = placeTrees(terrain, views, corridors);
    for (const kind of ["birch", "pine"])
    {
        assert.ok(trees.some(tree => tree.kind === kind && tree.young && tree.height < 6));
        assert.ok(trees.some(tree => tree.kind === kind && !tree.young && tree.height >= 10));
    }
    for (const { x, z, radius } of trees)
    {
        assert.ok(radius > 0 && terrain.shore(x, z) > radius);
        for (const circle of [...views, terrain.clearing])
        {
            assert.ok(Math.hypot(x - circle.x, z - circle.z) >= circle.radius);
        }
        for (const { from, to, width, spread } of corridors)
        {
            const angle = Math.atan2(to.z - from.z, to.x - from.x);
            const along = (x - from.x) * Math.cos(angle) + (z - from.z) * Math.sin(angle);
            if (along < 0 || along > Math.hypot(to.x - from.x, to.z - from.z)) {continue;}
            const across = (x - from.x) * Math.sin(angle) - (z - from.z) * Math.cos(angle);
            assert.ok(Math.abs(across) >= width + along * spread);
        }
    }
});

test("distant trees shed wood detail without moving any foliage", () =>
{
    for (const kind of ["pine", "birch"])
    {
        for (const young of [false, true])
        {
            const near = treeShape({ kind, young }, 32, true);
            const far = treeShape({ kind, young }, 32, false);
            assert.ok(far.wood.index.count < near.wood.index.count / 2);
            for (const key of ["position", "uv", "color"])
            {
                assert.deepEqual(near.foliage.attributes[key].array, far.foliage.attributes[key].array);
            }
            for (const geometry of [near.wood, far.wood, near.foliage])
            {
                for (const attribute of Object.values(geometry.attributes)) {assert.ok(attribute.array.every(Number.isFinite));}
                assert.ok(geometry.index.array.every(i => i < geometry.attributes.position.count));
            }
            const { radius } = dimensions({ kind, young });
            const p = near.wood.attributes.position;
            let flare = 0;
            for (let i = 0; i < p.count; i++)
            {
                if (p.getY(i) < 0) {flare = Math.max(flare, Math.hypot(p.getX(i), p.getZ(i)));}
            }
            assert.ok(flare > 1.5 * radius);
        }
    }
});
