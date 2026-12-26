import type { BufferGeometry } from "three/webgpu";
import { Color, Vector3 } from "three/webgpu";

import type { Bow } from "./bow.ts";
import { bowAt, bowFrom } from "./bow.ts";
import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";
import { spruceCrown } from "./spruce-shape.ts";
import { radial, Surface } from "./surface.ts";
import type { Stock } from "./tree-placement.ts";

// Grow wood and foliage together. Detail changes only the tessellation and fine forks,
// never the random stream, branch endpoints or broad silhouette.
const tau = Math.PI * 2;

/** Nominal dimensions for scaling a prototype to its footprint. */
export function dimensions({ kind, young }: Stock)
{
    if (young) { return { height: 4, radius: 0.055 }; }
    return { pine: { height: 20, radius: 0.24 }, birch: { height: 14, radius: 0.15 }, spruce: { height: 17, radius: 0.17 } }[kind];
}

/** The curve of the stem `treeShape` grows from a seed. */
export function stemBow(seed: number): Bow
{
    return bowFrom(createRandom(seed));
}

/** Builds one reusable tree in metres, with its origin on the soil. */
export function treeShape(stock: Stock, seed: number, near: boolean)
{
    const tree = sprout(stock, seed, near);
    trunk(tree);
    branches(tree);
    return { wood: tree.wood.geometry(), foliage: tree.foliage.geometry() };
}

// Growth rings from the heart to the bark, as a share of the radius: tone and paleness.
const grain = [[0, 0x9a6b3f], [0.3, 0xb98a56], [0.42, 0xa8784a], [0.6, 0xd3ab74], [0.7, 0xc49a64], [0.88, 0xe0bf8c], [1, 0xc9a572]] as const;

/**
 * The foot of the same tree up to a cut, and the wood it bares. `height` is in the prototype's metres,
 * `side` the angle the cut came from; the face drops that way and `random` splinters its rim.
 */
export function stumpShape(stock: Stock, seed: number, height: number, side: number, random: Random)
{
    const tree = sprout(stock, seed, true);
    const { wood, radius, stem } = tree;
    const splinters = Array.from({ length: detailedSides }, () => (random() - 0.5) * 0.14);
    const rim = (i: number) => radius * ((splinters[i % detailedSides] ?? 0) - 0.16 * Math.cos(i * tau / detailedSides - side));
    trunk(tree, [...footRings.filter(y => y < height - radius / 2), height], { at: height, rim });
    return { wood: wood.geometry(), face: bareFace(wood.positions.slice(-3 * (detailedSides + 1)), stem(height), random) };
}

/**
 * The same tree snapped at `height`, in the prototype's metres: the foot, everything above, and the
 * torn wood of both ends. The upper part keeps its place, so standing on the foot it is the whole tree.
 */
export function brokenShape(stock: Stock, seed: number, height: number)
{
    const random = createRandom(seed + 5003);
    const { radius } = dimensions(stock);
    // Long fibres pull out here and there; the two ends fit each other.
    const fibres = Array.from({ length: detailedSides }, () => radius * (2.4 * random() ** 3 - 0.3));
    const torn = { at: height, rim: (i: number) => fibres[i % detailedSides] ?? 0 };
    const foot = sprout(stock, seed, true);
    trunk(foot, [...footRings.filter(y => y < height - radius / 2), height], torn);
    const top = sprout(stock, seed, true);
    trunk(top, [height, ...stemRings(top).filter(y => y > height + 2.2 * radius)], torn);
    const end = top.wood.positions.slice(0, 3 * (detailedSides + 1));
    branches(top);
    const middle = foot.stem(height);
    return {
        foot: { wood: foot.wood.geometry(), face: bareFace(end, middle, random) },
        top: { wood: top.wood.geometry(), face: bareFace(end, middle, random, true) },
    };
}

/** Bare wood from the heart to the edge of a cut, facing up, or down for the end of a fallen part. */
function bareFace(edge: number[], middle: Vector3, random: Random, down = false): BufferGeometry
{
    const face = new Surface();
    grain.forEach(([share, tone], ring) =>
    {
        const colour = new Color(tone).multiplyScalar(0.9 + 0.2 * random());
        for (let i = 0; i <= detailedSides; i++)
        {
            const out = new Vector3().fromArray(edge, 3 * i);
            face.vertex(middle.clone().lerp(out, share), colour, 0, 0);
            const j = ring * (detailedSides + 1) + i;
            const k = j - detailedSides - 1;
            if (ring && i < detailedSides) {face.indices.push(...down ? [k, j, k + 1, k + 1, j, j + 1] : [k, k + 1, j, k + 1, j + 1, j]);}
        }
    });
    return face.geometry();
}

function sprout(stock: Stock, seed: number, near: boolean): Tree
{
    const { young } = stock;
    const birch = stock.kind === "birch";
    const random = createRandom(seed);
    const { height, radius } = dimensions(stock);
    const wood = new Surface();
    const foliage = new Surface();
    const bow = bowFrom(random);
    const { phase } = bow;
    const stem = (y: number): Vector3 =>
    {
        const [x, z] = bowAt(bow, y, height);
        return new Vector3(x, y, z);
    };
    const crown = young ? 0.13 : (birch ? 0.22 : 0.49) + random() * 0.16;
    return { wood, foliage, stem, height, radius, phase, crown, stock, birch, young, near, random };
}

/** A tree while it grows. */
export interface Tree
{
    wood: Surface;
    foliage: Surface;
    stem: (y: number) => Vector3;
    height: number;
    radius: number;
    phase: number;
    crown: number;
    stock: Stock;
    birch: boolean;
    young: boolean;
    near: boolean;
    random: Random;
}

const detailedSides = 24;
const footRings = [-0.46, 0, 0.17, 0.44, 0.78];
/** A detailed tree's stem comes first in its wood: this many rings, each of `sides` + 1 vertices. */
export const stemGrid = { sides: detailedSides, rings: footRings.length + 8 } as const;

function stemRings({ height, near }: Tree): number[]
{
    const rings = near ? [...footRings] : [-0.46, 0.44];
    for (let i = 1; i <= 8; i++) { rings.push(height * i * 0.124); }
    return rings.sort((a, b) => a - b);
}

const tones = {
    pine: { dark: 0x856451, light: 0xcc8050 },
    birch: { dark: 0x564738, light: 0xe7e3d8 },
    spruce: { dark: 0x4f4943, light: 0x6f655c },
} as const;

// `torn` lifts the vertices of the ring where the wood is cut.
function trunk(tree: Tree, rings = stemRings(tree), torn?: { at: number; rim: (i: number) => number }): void
{
    const { wood, stem, height, radius, phase, stock, birch, near } = tree;
    const sides = near ? detailedSides : 6;
    const dark = new Color(tones[stock.kind].dark);
    const light = new Color(tones[stock.kind].light);
    for (const y of rings)
    {
        const t = Math.max(0, y / height);
        const flare = Math.exp(-Math.max(0, y) / (radius * 1.6));
        for (let i = 0; i <= sides; i++)
        {
            const a = i * tau / sides;
            const rib = Math.pow(0.5 + 0.5 * Math.cos(a * 5 + phase + Math.sin(3 * a)), 3);
            const r = radius * (1 - 0.96 * t + flare * (0.26 + rib * 1.02) + 0.04 * Math.sin(7 * a + 3 * t) * (1 - t));
            const colour = dark.clone().lerp(light, Math.min(1, Math.max(0, (birch ? y * 0.82 : t * 2 - 0.28) + 0.12 * Math.sin(5 * a + phase + y))));
            colour.multiplyScalar((1 - flare * 0.57) * (0.92 + 0.08 * Math.sin(9 * a + phase)));
            const j = wood.positions.length / 3;
            const lift = y === torn?.at ? torn.rim(i) : 0;
            wood.vertex(stem(y).add(radial(a, r, lift)), colour, i / sides + phase, y / 4 + phase);
            if (i === sides) { wood.seams.push([j - sides, j]); }
            const k = j - sides - 1;
            if (k >= 0 && i < sides) { wood.indices.push(k, j, k + 1, k + 1, j, j + 1); }
        }
    }
}

function branches(tree: Tree): void
{
    if (tree.stock.kind === "spruce")
    {
        spruceCrown(tree);
        return;
    }
    const { wood, stem, height, radius, crown, birch, young, near, random } = tree;
    const bark = new Color(birch ? 0x675342 : 0x865538);
    if (!young)
    {
        for (let i = 0; i < (birch ? 6 : 16); i++)
        {
            const y = (0.09 + random() * (crown - 0.09)) * height;
            const a = i * 2.4 + random();
            const p = stem(y);
            const length = radius * (1.25 + random() ** 2 * (birch ? 1 : 4.3));
            const q = p.clone().add(radial(a, length, length * (random() - 0.35)));
            if (near || length > 0.56) { wood.limb(p, q, radius * 0.18, 0.005, bark, near ? 5 : 3); }
            const fork = q.clone().add(radial(a + 0.8, length * 0.29, random() * 0.25));
            if (near && length > 0.6) { wood.limb(p.clone().lerp(q, 0.7), fork, 0.019, 0.003, bark, 3); }
        }
    }
    liveCrown(tree, bark);
}

function liveCrown({ wood, foliage, stem, height, radius, crown, birch, young, near, random }: Tree, bark: Color): void
{
    const count = young ? 17 : 30;
    for (let i = 0; i < count; i++)
    {
        const f = i / count;
        const t = crown + (1 - crown) * f;
        const a = i * 2.4 + random() * 0.94;
        const base = stem(t * height);
        const spread = (young ? 0.94 : 3.1) * (0.55 + random() * 0.55) * Math.sqrt(1 - f);
        const rise = Math.min(height * (1 - t) * 0.7, spread * (birch ? 1.15 : 0.4) * (0.55 + random()));
        const elbow = base.clone().add(radial(a, spread * 0.53, rise * 0.29));
        const end = base.clone().add(radial(a + 0.19, spread, rise));
        const thick = radius * (0.34 - f * 0.23);
        wood.limb(base, elbow, thick, thick * 0.62, bark, near ? 5 : 3);
        wood.limb(elbow, end, thick * 0.65, 0.007, bark, near ? 4 : 3);
        const size = (young ? 0.82 : birch ? 2.45 : 2.1) * (0.76 + random() * 0.48) * (1 - f * 0.4);
        const shade = new Color().setScalar((0.55 + random() * 0.45) * (0.7 + 0.4 * f));
        for (const side of [-1, 1])
        {
            const direction = a + side * (0.48 + random() * 0.6);
            const fork = elbow.clone().add(radial(direction, size * 0.38, 0.16 * size));
            if (near) { wood.limb(elbow, fork, thick * 0.48, 0.006, bark, 3); }
            foliage.spray(elbow, direction, size, size * 0.74, size * (birch ? 0.75 : 0.46), shade);
            if (birch) { foliage.spray(end, direction, size * 0.67, size * 0.51, -size * 0.76, shade); }
        }
        foliage.spray(end, a, size, size * 0.33, size * (0.44 + random() * 0.43), shade);
    }
}
