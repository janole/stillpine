import { BufferGeometry, Float32BufferAttribute } from "three/webgpu";

// A wood chip and a bark flake in a unit box, to be scaled to size. Lit by facets, since both are
// split rather than worn.

type Point = readonly [number, number, number];

/** A slab between two copies of an outline, its top shifted along the grain and both ends curled up. */
function slab(outline: readonly (readonly [number, number])[], { shift, curl }: { shift: number; curl: number }, tones: { top: Point; bottom: Point; side: Point }): BufferGeometry
{
    const at = (i: number, top: boolean): Point =>
    {
        const [x = 0, z = 0] = outline[i % outline.length] ?? [];
        return [x + (top ? shift : -shift), (top ? 0.3 : -0.3) + curl * (4 * x * x - 0.5) * 0.4, z];
    };
    const points: Point[] = [];
    const colours: Point[] = [];
    const face = (corners: readonly Point[], tone: Point) =>
    {
        points.push(...corners);
        colours.push(tone, tone, tone);
    };
    const n = outline.length;
    for (let i = 0; i < n; i++)
    {
        if (i > 1) {face([at(0, true), at(i, true), at(i - 1, true)], tones.top);}
        if (i > 1) {face([at(0, false), at(i - 1, false), at(i, false)], tones.bottom);}
        face([at(i, false), at(i, true), at(i + 1, true)], tones.side);
        face([at(i, false), at(i + 1, true), at(i + 1, false)], tones.side);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(points.flat(), 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
    geometry.computeVertexNormals();
    return geometry;
}

/** Split along the grain, which runs along x, with the slanted ends an axe leaves. */
export function woodChip(): BufferGeometry
{
    return slab([[-0.4, -0.36], [0.22, -0.5], [0.33, -0.12], [0.4, 0.34], [-0.2, 0.5], [-0.31, 0.12]], { shift: 0.1, curl: 1 },
        { top: [1, 1, 1], bottom: [0.9, 0.85, 0.78], side: [0.62, 0.53, 0.43] });
}

/** Weathered on top, with the fresh inner bark below and at its edges. */
export function barkFlake(): BufferGeometry
{
    return slab([[-0.47, -0.12], [-0.25, -0.46], [0.16, -0.5], [0.46, -0.2], [0.4, 0.3], [0.06, 0.5], [-0.36, 0.36]], { shift: 0.02, curl: 1 },
        { top: [1, 1, 1], bottom: [1.2, 1.02, 0.8], side: [1, 0.84, 0.66] });
}
