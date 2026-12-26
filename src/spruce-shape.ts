import type { Vector3 } from "three/webgpu";
import { Color } from "three/webgpu";

import { radial } from "./surface.ts";
import type { Tree } from "./tree-shape.ts";

// The boughs of a spruce. Each is a curved strip of the frond in `spruceTexture`, folded like a low
// roof, with a curtain of hanging twigs below its axis. Low boughs droop to the ground and lift
// their tips, high ones reach for the light. A spruce among others is bare below and keeps dead
// twigs there. The simpler tree draws a share of the same boughs, wider.

/** Where the frond and the curtain lie in the texture, as its left and right edges. */
export const spruceSheet = { frond: [0.004, 0.496], curtain: [0.504, 0.996] } as const;

/** Lowest that a bough may hang above its tree's foot, in metres. */
const lowest = 0.1;
// The inside of the crown gets next to no sky, and no shadow map is fine enough to say so.
const inner = 0.22;

interface Bough
{
    base: Vector3;
    angle: number;
    length: number;
    /** The slope at the stem and how much the tip lifts again. */
    drop: number;
    lift: number;
    width: number;
    hang: number;
    shade: number;
}

/** Grows the boughs, and below them the dead twigs, onto a tree that has its stem. */
export function spruceCrown(tree: Tree): void
{
    const { wood, stem, height, radius, stock: { young, shaded }, near, random } = tree;
    const bark = new Color(0x3b3530);
    const from = shaded ? 0.13 + 0.1 * random() : young ? 0.035 : 0.022;
    const reach = young ? 1.02 : shaded ? 1.9 : 2.3;
    const count = young ? 96 : shaded ? 84 : 204;
    const share = near ? 1 : young || shaded ? 2 : 3;
    for (let i = 0; i < count; i++)
    {
        const f = (i + 0.7 * random()) / count;
        const t = from + (0.985 - from) * f ** 1.12;
        const angle = i * 2.4 + 0.7 * random();
        const taper = (1 - t) ** 0.74 * (shaded ? Math.min(1, 0.55 + 2.4 * f) : 1);
        const length = Math.max(young ? 0.12 : 0.22, reach * taper * (0.72 + 0.42 * random()));
        const shade = (0.72 + 0.28 * random()) * (0.72 + 0.34 * t);
        const hang = random();
        if (i % share) {continue;}
        const y = Math.max(0.25, t * height);
        const steep = young ? 0.42 - 1.05 * t : 0.78 - 1.25 * t;
        const bough: Bough = {
            base: stem(y), angle, length, shade,
            drop: steep, lift: young ? 0.24 : 0.34,
            width: (young ? 0.56 : 0.44) * length * (near ? 1 : share === 3 ? 1.75 : 1.45) + 0.12,
            hang: (young ? 0.1 : 0.34 + 0.42 * hang) * Math.min(1, length) * (near ? 1 : 1.25),
        };
        needles(tree, bough);
        const end = along(bough, 0.62);
        if (near && length > 0.35) {wood.limb(bough.base, end, radius * (0.2 - 0.13 * t), 0.005, bark, 3);}
    }
    if (shaded) {deadTwigs(tree, from);}
}

function along({ base, angle, length, drop, lift }: Bough, s: number): Vector3
{
    const at = base.clone().add(radial(angle + 0.12 * s * s, length * s, length * (lift * s * s * s - drop * s)));
    at.y = Math.max(at.y, lowest + 0.1 * s);
    return at;
}

function needles({ foliage, near, stock: { young } }: Tree, bough: Bough): void
{
    const { angle, width, hang, shade, length } = bough;
    const steps = near ? length > 0.9 ? 4 : 3 : 2;
    const out = radial(angle, 1, 0);
    const across = radial(angle + Math.PI / 2, 1, 0);
    // The tips carry the bluish green of the year's needles.
    const tone = (s: number, light: number) => new Color(0.93 + 0.07 * s, 1, 0.98 - 0.08 * s).multiplyScalar(shade * light * (inner + (1 - inner) * Math.min(1, 1.12 * s) ** 1.25));
    const [left, right] = spruceSheet.frond;
    const sides = near ? [-1, 0, 1] : [-1, 1];
    const start = foliage.positions.length / 3;
    for (let i = 0; i <= steps; i++)
    {
        const s = i / steps;
        const spine = along(bough, s);
        const half = width * (0.36 + 0.14 * Math.min(1, 2 * s));
        for (const side of sides)
        {
            const p = spine.clone().addScaledVector(across, side * half);
            if (side) {p.y -= half * (0.62 - 0.26 * s);}
            foliage.vertex(p, tone(s, side ? 0.88 : 1), left + (right - left) * (side + 1) / 2, s);
            foliage.normal(out.clone().multiplyScalar(0.25 + 0.4 * s).addScaledVector(across, 0.5 * side).setY(0.85));
        }
    }
    const row = sides.length;
    for (let i = 0; i < steps; i++)
    {
        for (let k = 0; k < row - 1; k++)
        {
            const j = start + i * row + k;
            foliage.indices.push(j, j + row, j + 1, j + 1, j + row, j + row + 1);
        }
    }
    if (hang < (young ? 0.06 : 0.12)) {return;}
    const [top, bottom] = spruceSheet.curtain;
    const first = foliage.positions.length / 3;
    const drops = near ? 3 : 1;
    for (let i = 0; i <= drops; i++)
    {
        const s = 0.12 + 0.86 * i / drops;
        const p = along(bough, s);
        const foot = p.clone().addScaledVector(across, 0.12 * hang * Math.sin(5 * s + angle));
        foot.y = Math.max(0.03, foot.y - hang);
        for (const [q, u, light] of [[p, top, 0.72], [foot, bottom, 0.5]] as const)
        {
            foliage.vertex(q, tone(s, light), u, s);
            foliage.normal(out.clone().setY(0.35));
        }
    }
    for (let i = 0; i < drops; i++)
    {
        const j = first + 2 * i;
        foliage.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
}

// Brittle and grey, thinner the lower they are.
function deadTwigs({ wood, stem, height, radius, near, random }: Tree, crown: number): void
{
    const grey = new Color(0x4a4641);
    const count = 38;
    for (let i = 0; i < count; i++)
    {
        const t = 0.05 + (crown - 0.03) * i / count;
        const a = i * 2.4 + random();
        const length = (0.35 + 1.05 * random()) * (0.45 + 0.55 * t / crown);
        const sag = 0.12 + 0.3 * random();
        if (!near && i % 3) {continue;}
        const p = stem(t * height);
        const q = p.clone().add(radial(a, length * 0.55, -length * sag));
        const r = p.clone().add(radial(a + 0.2, length, -length * sag * 1.25));
        const thick = radius * 0.07;
        wood.limb(p, q, thick, thick * 0.6, grey, 3);
        wood.limb(q, r, thick * 0.6, 0.002, grey, 3);
        if (near) {wood.limb(q, q.clone().add(radial(a - 0.7, length * 0.36, -0.07)), thick * 0.4, 0.002, grey, 3);}
    }
}
