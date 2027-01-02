import { float, Fn, mx_noise_float, positionWorld, smoothstep, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Group, Material, MeshStandardNodeMaterial, Node } from "three/webgpu";
import { BoxGeometry, CylinderGeometry, LatheGeometry, Matrix4, Vector2, Vector3 } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import { tyreMarks } from "./tyre-marks.ts";
import { parts } from "./vehicle-parts.ts";

/** Tells the moulded name from the rest of the rubber. */
const letterTint = 0x8c877e;

// The mesh rolls about local X. Each lug sits just inside the rolling cylinder.
/** Make a shared tyre and pressed steel rim with staggered tread and recessed vents. `marked` moulds a name and ribs into the sidewalls. */
export function roadWheel(radius: number, width: number, marked: boolean, material?: Material)
{
    const { add, mesh } = parts();
    const half = width / 2;
    const steel = 0x88877b;
    const rim = radius * 0.515;
    const disc = (r: number, d: number, x: number, tint: number, y = 0, z = 0) =>
    {
        add(new CylinderGeometry(r, r, d, r > 0.1 ? 48 : 10).rotateZ(Math.PI / 2).translate(x, y, z), tint);
    };
    const profile = [
        new Vector2(rim, -half * 0.74), new Vector2(radius * 0.67, -half * 0.96),
        new Vector2(radius * 0.83, -half), new Vector2(radius * 0.94, -half * 0.9),
        new Vector2(radius * 0.964, -half * 0.78),
    ];
    const opposite = profile.map(p => new Vector2(p.x, -p.y)).reverse();
    add(new LatheGeometry([...profile, ...opposite], 64).rotateZ(Math.PI / 2), 0x474440);
    const count = 36;
    const pitch = 2 * Math.PI / count;
    for (let i = 0; i < count; i++)
    {
        for (const row of [-1.5, -0.5, 0.5, 1.5])
        {
            const lug = new BoxGeometry(width * 0.23, radius * 0.048, radius * pitch * 0.67);
            lug.rotateY(Math.sign(row) * (Math.abs(row) > 1 ? 0.19 : -0.28));
            lug.translate(row * width * 0.245, radius * 0.972, 0).rotateX((i + row * 0.35) * pitch);
            add(lug, 0x292a2b);
        }
    }
    if (marked)
    {
        const wall = opposite.map(({ x, y }) => [x, y] as const).reverse();
        const { letters, ribs } = tyreMarks(radius, r =>
        {
            const next = Math.max(1, wall.findIndex(([at]) => at >= r));
            const [[r0, x0], [r1, x1]] = [wall[next - 1] ?? [0, 0], wall[next] ?? [1, 0]];
            return x0 + (x1 - x0) * (r - r0) / (r1 - r0);
        });
        for (const letter of letters) {add(letter, letterTint);}
        for (const rib of ribs) {add(rib, 0x474440);}
    }
    disc(rim * 1.05, width * 0.78, 0, steel);
    for (const side of [-1, 1])
    {
        const lip = side * half;
        disc(rim * 0.97, 0.012, lip * 0.79, 0x373936);
        disc(rim * 0.9, 0.022, lip * 0.8, 0x73746b);
        disc(rim * 0.53, 0.04, lip * 0.82, steel);
        disc(rim * 0.29, 0.045, lip * 0.85, 0x3b4140);
        for (let i = 0; i < 8; i++)
        {
            const angle = i * Math.PI / 4;
            const y = Math.cos(angle) * rim;
            const z = Math.sin(angle) * rim;
            disc(rim * 0.145, 0.006, lip * 0.88, 0x1d201f, y * 0.71, z * 0.71);
            disc(rim * 0.052, 0.022, lip * 0.92, 0x494941, y * 0.41, z * 0.41);
        }
    }
    return mesh(material);
}

/** Darken the ground around the belly and contact patches in the moving body frame: the sky's light widely, the sun's only close to each tyre. `size` is how large the tyres are beside the 4×4's. */
export function contactShade(material: MeshStandardNodeMaterial, radius: number, width: number, length: number, size = 1)
{
    const inverse = uniform(new Matrix4());
    const local = inverse.mul(vec4(positionWorld, 1)).xyz;
    const belly = local.xz.div(vec2(width * 0.56, length * 0.58)).length();
    const clearance = local.y.negate();
    let light = smoothstep(0.35, 1.15, belly).oneMinus().mul(smoothstep(0.85, 1.65, clearance).oneMinus()).mul(0.61).oneMinus();
    const hubs = Array.from({ length: 4 }, () => uniform(new Vector3()));
    for (const hub of hubs)
    {
        const gap = local.sub(hub).div(vec3(0.33 * size, 0.28 * size, 0.41 * size));
        light = light.mul(smoothstep(0.27, 1, gap.length()).mul(0.84).add(0.16));
    }
    // The shadow map is too coarse for the crease under a tyre. Without it, a tyre in full sun seems to hover.
    const ragged = mx_noise_float(positionWorld.xz.mul(38)).mul(0.03);
    const open = hubs.map(hub =>
    {
        const from = local.sub(hub);
        const beside = from.xz.abs().sub(vec2(0.16 * size, 0.24 * size)).max(0).length().add(from.y.abs().sub(0.14 * size).max(0)).add(ragged);
        return smoothstep(0, 0.32, beside).sqrt();
    }).reduce<Node<"float">>((least, each) => least.min(each), float(1)).mul(0.95).add(0.05);
    material.aoNode = light.mul(open);
    // three.js passes the shadow in, which its types leave out.
    material.receivedShadowNode = Fn(([shadow]: [Node<"float">]) => shadow.mul(open)) as unknown as () => Node;
    return (frame: Group, state: DrivingFrame) =>
    {
        frame.updateMatrix();
        inverse.value.copy(frame.matrix).invert();
        state.wheels.forEach((wheel, i) => { hubs[i]?.value.copy(wheel.centre).setY(wheel.centre.y - radius); });
    };
}
