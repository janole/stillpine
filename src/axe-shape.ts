import { BufferGeometry, Color, Float32BufferAttribute } from "three/webgpu";

// A felling axe in metres. The handle runs down -y from the head at the origin, the edge looks
// along +x. Both parts are lofted from cross-sections.

/** How far the edge stands out from the middle of the head. */
export const edgeReach = 0.132;
/** From the head to where the hands end. */
export const handleLength = 0.88;
/** From the head to the middle of the lower hand. */
export const gripBelow = 0.76;
/** How far the middle of the edge lies below the middle of the head. */
export const edgeDrop = 0.02;

const handleTop = 0.036;
const handleRun = handleLength + handleTop + 0.04;

/** How far the handle's middle lies towards the edge at a height above the middle of the head. */
export function handleBend(y: number): number
{
    const u = (handleTop - y) / handleRun;
    return 0.014 * Math.sin(u * 2 * Math.PI) * u - 0.02 * Math.max(0, u - 0.86) / 0.14;
}

type Ring = [number, number, number][];

/** Joins rings of equally many points and closes both ends. Colours are given per ring and point. */
function loft(rings: readonly Ring[], colour: (ring: number, point: number) => Color): BufferGeometry
{
    const positions: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    const wide = rings[0]?.length ?? 0;
    for (const [r, ring] of rings.entries())
    {
        for (const [i, point] of ring.entries())
        {
            positions.push(...point);
            colours.push(...colour(r, i).toArray());
            if (r)
            {
                const [a, b] = [(r - 1) * wide + i, (r - 1) * wide + (i + 1) % wide];
                indices.push(a, b, a + wide, b, b + wide, a + wide);
            }
        }
    }
    for (const [r, flip] of [[0, true], [rings.length - 1, false]] as const)
    {
        // Points of its own, so the end stays flat.
        const from = positions.length / 3;
        for (const [i, point] of (rings[r] ?? []).entries())
        {
            positions.push(...point);
            colours.push(...colour(r, i).toArray());
            if (i > 1) {indices.push(from, ...flip ? [from + i, from + i - 1] : [from + i - 1, from + i]);}
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

const around = (count: number, i: number, square: number): [number, number] =>
{
    const a = i / count * 2 * Math.PI;
    const round = (value: number) => Math.sign(value) * Math.abs(value) ** square;
    return [round(Math.cos(a)), round(Math.sin(a))];
};

/** The forged head: a flat poll, the eye, and a cheek thinning to a curved, bearded edge. */
function head(): BufferGeometry
{
    // Along x: the middle's height, half the height, half the thickness.
    const sections = [
        [-0.054, 0, 0.029, 0.0145], [-0.049, 0, 0.0335, 0.0185], [-0.023, 0, 0.034, 0.0193], [0.013, 0, 0.032, 0.0185], [0.039, -0.001, 0.032, 0.0136],
        [0.068, -0.0055, 0.039, 0.0092], [0.094, -0.011, 0.0505, 0.0064], [0.115, -0.016, 0.062, 0.0044], [0.1167, -0.0165, 0.0625, 0.0041], [edgeReach, -edgeDrop, 0.0675, 0.0003],
    ] as const;
    const points = 28;
    const [forged, ground, edge] = [new Color(0x7a756d), new Color(0xb3b1ac), new Color(0xe6e4df)];
    const rings = sections.map(([x, y, tall, thick]) => Array.from({ length: points }, (_, i): [number, number, number] =>
    {
        const [up, out] = around(points, i, 0.55);
        const sweep = Math.max(0, (x - 0.05) / (edgeReach - 0.05));
        return [x - 0.016 * sweep * up ** 2, y + tall * up, thick * out];
    }));
    return loft(rings, ring => ring === sections.length - 1 ? edge : ring === sections.length - 2 ? ground : forged);
}

/** The ash handle: oval, slightly curved, with a swell at its end. */
function handle(): BufferGeometry
{
    const points = 16;
    const count = 30;
    const wood = new Color(0xb58d5c);
    const worn = new Color(0x96683c);
    const rings = Array.from({ length: count + 1 }, (_, r) =>
    {
        const u = r / count;
        const y = handleTop - u * handleRun;
        const swell = Math.exp(-(((u - 0.96) / 0.05) ** 2));
        const wide = 0.0165 + 0.004 * (1 - u) ** 3 + 0.006 * swell;
        const thick = 0.0115 + 0.003 * swell;
        return Array.from({ length: points }, (__, i): [number, number, number] =>
        {
            // Runs the other way round than the head's, since y falls along it.
            const [x, z] = around(points, i, 0.9);
            return [handleBend(y) + wide * x, y, thick * z];
        });
    });
    return loft(rings, (ring, i) => wood.clone().lerp(worn, 0.75 * Math.max(0, (ring / count - 0.55) / 0.45) ** 0.7).multiplyScalar(0.93 + 0.07 * Math.sin(i * 2.4)));
}

/** The axe's two parts. */
export function axeShape(): { head: BufferGeometry; handle: BufferGeometry }
{
    return { head: head(), handle: handle() };
}
