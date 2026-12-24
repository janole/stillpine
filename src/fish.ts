import { attribute, positionGeometry, positionLocal, sin, vec3 } from "three/tsl";
import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, MeshBasicNodeMaterial, Object3D } from "three/webgpu";

import { createDisturbances } from "./disturbances.ts";
import type { Layer } from "./layer.ts";
import type { Settings } from "./settings.ts";
import { createShoals } from "./shoals.ts";
import { wetBed } from "./water-optics.ts";

// Unit length along +X. Dark barred back, a narrow silver flank and amber fins.
function body()
{
    const positions: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    const sections = [
        [0.5, 0.024, 0.02], [0.39, 0.093, 0.062], [0.22, 0.131, 0.082],
        [0.15, 0.135, 0.083], [0.05, 0.124, 0.075], [-0.015, 0.112, 0.068],
        [-0.12, 0.088, 0.05], [-0.18, 0.068, 0.04], [-0.34, 0.033, 0.015],
    ] as const;
    for (const [i, [x, h, w]] of sections.entries())
    {
        for (let j = 0; j < 8; j++)
        {
            const angle = j * Math.PI / 4;
            const y = Math.cos(angle);
            positions.push(x, h * y, w * Math.sin(angle));
            const shade = y > 0.5 ? (i > 1 && i % 2 ? 0.018 : 0.066) : y > -0.5 ? 0.34 : 0.51;
            colours.push(shade * 0.81, shade, shade * 0.68);
            if (i === 0) {continue;}
            const a = i * 8 + j;
            const b = i * 8 + (j + 1) % 8;
            indices.push(a, a - 8, b, b, a - 8, b - 8);
        }
    }
    for (let i = 1; i < 7; i++) {indices.push(0, i, i + 1);}
    const fin = positions.length / 3;
    positions.push(-0.3, 0, 0, -0.5, 0.11, 0, -0.45, 0, 0, -0.5, -0.11, 0,
        0.2, 0.1, 0, 0.04, 0.205, 0, -0.11, 0.08, 0);
    indices.push(fin, fin + 1, fin + 2, fin, fin + 2, fin + 3, fin + 4, fin + 5, fin + 6);
    for (let i = 0; i < 7; i++) {colours.push(0.19, 0.103, 0.035);}
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("scales", new Float32BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    return geometry;
}

/** Whether shoals swim in the lakes. */
export function hasFish({ water, off }: Settings)
{
    return water.fish === "on" && water.shallows === "alpha" && !off.includes("lake") && !off.includes("fish");
}

/** Draw submerged shoals before the lake filters the scene. */
export const fishLayer: Layer = {
    name: "fish",
    add: ({ settings, lakes, waterDepth }) =>
    {
        const options = settings.water;
        if (!hasFish(settings)) {return undefined;}
        const shape = body();
        // The screen ray steps across thin silhouettes, smearing them over the bed.
        // Include fish in the colour copy but use the continuous depth behind them.
        const screen = options.refraction === "screen";
        const material = new MeshBasicNodeMaterial({ side: DoubleSide, transparent: screen, depthWrite: !screen });
        // positionLocal already includes the instance transform. Measure the wave
        // on the unit body and bend along the rotated, scaled lateral axis.
        const beat = attribute("beat", "vec3");
        const tail = positionGeometry.x.oneMinus().sub(0.5);
        const wave = sin(beat.y.sub(tail.mul(6))).mul(tail.pow(2)).mul(0.135);
        material.positionNode = positionLocal.add(vec3(beat.x, 0, beat.z).mul(wave));
        material.colorNode = wetBed(attribute("scales", "vec3"), waterDepth.any, options);
        lakes.push(function* ({ lake, water, data, start })
        {
            if (options.disturbances !== "off") {water.disturbances ??= createDisturbances(water.sample);}
            const shoals = createShoals(lake.seed, data.approach, water, start);
            const phase = new InstancedBufferAttribute(new Float32Array(shoals.count * 3), 3);
            const mesh = new InstancedMesh(shape.clone().setAttribute("beat", phase), material, shoals.count);
            mesh.renderOrder = -1;
            const pose = new Object3D();
            yield mesh;
            return { update: ({ time, eye }) =>
            {
                const fish = shoals.update(time, { x: eye[0], z: eye[2] });
                for (const [i, f] of fish.entries())
                {
                    pose.position.set(f.x, f.y, f.z);
                    pose.rotation.y = Math.atan2(-f.vz, f.vx);
                    pose.scale.setScalar(f.length);
                    pose.updateMatrix();
                    mesh.setMatrixAt(i, pose.matrix);
                    phase.setXYZ(i, pose.matrix.elements[8], f.phase + time * (18 + f.phase), pose.matrix.elements[10]);
                }
                mesh.instanceMatrix.needsUpdate = phase.needsUpdate = true;
                mesh.computeBoundingSphere();
            } };
        });
        return undefined;
    },
};
