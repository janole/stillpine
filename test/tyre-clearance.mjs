import assert from "node:assert/strict";

import { Box3, Triangle, Vector3 } from "three/webgpu";

/** Fails if a part of `shell` reaches into a tyre of `car` at any spring length or steering angle. */
export function clearsTyres(car, shell)
{
    // Enclose the rolling cylinder in thin slabs swept vertically through all
    // spring lengths. Test triangles in the steered wheel's coordinate frame.
    const { radius, tyreWidth, track, wheelbase, axleMidpoint, lock, minLength, maxLength } = car;
    const slabs = [];
    // Half the angular increment moves the outermost point by < 4 mm.
    const margin = 0.005;
    for (let i = -16; i < 16; i++)
    {
        const z = i * radius / 16;
        const end = (i + 1) * radius / 16;
        const h = Math.sqrt(radius ** 2 - Math.min(z ** 2, end ** 2));
        slabs.push(new Box3(new Vector3(-tyreWidth / 2, -maxLength - h, z), new Vector3(tyreWidth / 2, -minLength + h, end)).expandByScalar(margin));
    }
    const reach = Math.hypot(radius, tyreWidth / 2) + margin;
    const half = tyreWidth / 2 + margin;
    const vertices = shell.geometry.getAttribute("position");
    const triangle = new Triangle();
    const up = new Vector3(0, 1, 0);
    const bounds = new Box3();
    for (const axle of [-1, 1])
    {
        for (const side of [-1, 1])
        {
            const origin = new Vector3(side * track / 2, 0, axleMidpoint + axle * wheelbase / 2);
            for (let i = 0; i < vertices.count; i += 3)
            {
                triangle.setFromAttributeAndIndices(vertices, i, i + 1, i + 2);
                const corners = [triangle.a, triangle.b, triangle.c];
                bounds.setFromPoints(corners);
                if (bounds.min.y > radius - minLength + margin || bounds.max.y < -radius - maxLength - margin) {continue;}
                if (bounds.min.z > origin.z + reach || bounds.max.z < origin.z - reach) {continue;}
                const steps = axle < 0 ? 32 : 0;
                for (let j = -steps; j <= steps; j++)
                {
                    const steer = j * lock / 32;
                    triangle.setFromAttributeAndIndices(vertices, i, i + 1, i + 2);
                    for (const point of corners) {point.sub(origin).applyAxisAngle(up, -steer);}
                    bounds.setFromPoints(corners);
                    if (bounds.min.x > half || bounds.max.x < -half) {continue;}
                    if (slabs.some(slab => slab.intersectsTriangle(triangle)))
                    {
                        assert.fail(JSON.stringify({ origin, steer, triangle }));
                    }
                }
            }
        }
    }
}
