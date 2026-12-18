import { positionWorld, texture, vec2, vec3 } from "three/tsl";
import { BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import type { Pad } from "./aquatic-placement.ts";
import { smoothstep } from "./noise.ts";

// Stamp a single local field onto the displaced surface itself. Red and green
// store premultiplied leaf pigment, blue shelters nearby water, alpha covers it.
const size = 1024;
const span = 10;

/** World-anchored pads conform to every triangle without a second coplanar mesh. */
export function padField(centre: { x: number; z: number }, pads: Pad[])
{
    const pixels = new Uint8Array(size * size * 4);
    for (const pad of pads)
    {
        const cx = (0.5 + (pad.x - centre.x) / span) * size - 0.5;
        const cz = (0.5 + (pad.z - centre.z) / span) * size - 0.5;
        const radius = pad.radius * size / span;
        const extent = radius * 2.4;
        for (let j = Math.floor(cz - extent); j <= cz + extent; j++)
        {
            for (let i = Math.floor(cx - extent); i <= cx + extent; i++)
            {
                const n = (j * size + i) * 4;
                const d = Math.hypot(i - cx, j - cz) / radius;
                pixels[n + 2] = Math.max(pixels[n + 2] ?? 0, 245 * smoothstep(2.4, 0.85, d));
                const angle = Math.atan2(j - cz, i - cx) - pad.turn;
                const edge = 0.94 + 0.06 * Math.cos(angle * 2) + 0.025 * Math.sin(angle * 7);
                if (d > edge || (d > 0.16 && Math.cos(angle) > 0.985)) {continue;}
                const vein = Math.max(0, Math.cos(angle * 11 + d * 1.4)) ** 9;
                const light = (0.63 + 0.42 * d + 0.25 * vein + (d > edge - 0.07 ? 0.24 : 0)) * (0.7 + 0.6 * pad.tone);
                pixels[n] = light * (15 + 13 * pad.tone);
                pixels[n + 1] = light * 42;
                pixels[n + 3] = 255;
            }
        }
    }
    const map = new DataTexture(pixels, size, size);
    map.generateMipmaps = true;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.needsUpdate = true;
    const field = texture(map, positionWorld.xz.sub(vec2(centre.x, centre.z)).div(span).add(0.5));
    return { colour: vec3(field.r, field.g, field.g.mul(0.18)).div(field.a.max(0.001)), coverage: field.a, shelter: field.b };
}

/** White stars and smaller yellow cups, with raised golden centres. */
export function blossoms(pads: Pad[])
{
    return pads.filter(p => p.flower).map(({ x, z, turn, flower }) =>
    {
        const white = flower === "white";
        const positions: number[] = [];
        const colours: number[] = [];
        const petals = white ? 21 : 8;
        for (let i = 0; i < petals + 8; i++)
        {
            const centre = i >= petals;
            const angle = turn + i * 2.4;
            const length = centre ? 0.012 : white ? 0.071 - i * 0.002 : 0.031;
            const height = centre ? 0.047 : white ? 0.026 + i * 0.0015 : 0.052;
            const width = centre ? 0.006 : 0.016;
            const tint = new Color(centre ? 0xff9f14 : white ? 0xfffbea : 0xffcf18);
            function point(t: number, y: number, side: number)
            {
                positions.push(length * t * Math.cos(angle) - side * Math.sin(angle), y, length * t * Math.sin(angle) + side * Math.cos(angle));
                colours.push(...tint.clone().multiplyScalar(0.46 + 0.6 * t).toArray());
            }
            point(0, -0.003, 0);
            point(0.66, height * 0.55, width);
            point(0.66, height * 0.55, -width);
            point(0.66, height * 0.55, -width);
            point(0.66, height * 0.55, width);
            point(1, height, 0);
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
        geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide }));
        mesh.position.set(x, 0, z);
        return { x, z, mesh };
    });
}
