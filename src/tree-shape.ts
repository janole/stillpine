import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three/webgpu";

import type { Bow } from "./bow.ts";
import { bowAt, bowFrom } from "./bow.ts";
import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";

// Grow wood and foliage together. Detail changes only the tessellation and fine forks,
// never the random stream, branch endpoints or broad silhouette.
const tau = Math.PI * 2;
const up = new Vector3(0, 1, 0);

function radial(angle: number, length: number, rise: number): Vector3
{
    return new Vector3(Math.cos(angle) * length, rise, Math.sin(angle) * length);
}

class Surface
{
    positions: number[] = [];
    colours: number[] = [];
    coords: number[] = [];
    indices: number[] = [];

    vertex(p: Vector3, c: Color, u: number, v: number): void
    {
        this.positions.push(p.x, p.y, p.z);
        this.colours.push(c.r, c.g, c.b);
        this.coords.push(u, v);
    }

    seams: [number, number][] = [];

    geometry(): BufferGeometry
    {
        const g = new BufferGeometry();
        g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
        g.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
        g.setAttribute("uv", new Float32BufferAttribute(this.coords, 2));
        g.setIndex(this.indices);
        g.computeVertexNormals();
        // Smooth across the duplicated UV seam.
        const normal = g.getAttribute("normal");
        for (const [a, b] of this.seams)
        {
            const n = new Vector3().fromBufferAttribute(normal, a).add(new Vector3().fromBufferAttribute(normal, b)).normalize();
            normal.setXYZ(a, n.x, n.y, n.z);
            normal.setXYZ(b, n.x, n.y, n.z);
        }
        return g;
    }

    // Tapered limbs with the axis chosen perpendicular to the branch.
    limb(start: Vector3, end: Vector3, r: number, tip: number, c: Color, sides: number): void
    {
        const axis = end.clone().sub(start);
        const right = axis.clone().cross(up).normalize();
        const back = right.clone().cross(axis).normalize();
        for (let i = 0; i <= sides; i++)
        {
            const a = i * tau / sides;
            const d = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(back, Math.sin(a));
            const j = this.positions.length / 3;
            this.vertex(start.clone().addScaledVector(d, r), c, i / sides, 0);
            this.vertex(end.clone().addScaledVector(d, tip), c, i / sides, axis.length() / 4);
            if (i < sides) { this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3); }
        }
    }

    spray(base: Vector3, angle: number, width: number, reach: number, rise: number, c: Color): void
    {
        const across = radial(angle + Math.PI / 2, width / 2, 0);
        const top = base.clone().add(radial(angle, reach, rise));
        const j = this.positions.length / 3;
        for (const [p, v] of [[base, 0], [top, 1]] as const)
        {
            this.vertex(p.clone().sub(across), c, 0, v);
            this.vertex(p.clone().add(across), c, 1, v);
        }
        this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
}

/** Nominal dimensions for scaling a prototype to its footprint. */
export function dimensions(birch: boolean, young: boolean)
{
    if (young) { return { height: 4, radius: 0.055 }; }
    return birch ? { height: 14, radius: 0.15 } : { height: 20, radius: 0.24 };
}

/** The curve of the stem `treeShape` grows from a seed. */
export function stemBow(seed: number): Bow
{
    return bowFrom(createRandom(seed));
}

/** Builds one reusable tree in metres, with its origin on the soil. */
export function treeShape(birch: boolean, young: boolean, seed: number, near: boolean)
{
    const tree = sprout(birch, young, seed, near);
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
export function stumpShape(birch: boolean, young: boolean, seed: number, height: number, side: number, random: Random)
{
    const tree = sprout(birch, young, seed, true);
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
export function brokenShape(birch: boolean, young: boolean, seed: number, height: number)
{
    const random = createRandom(seed + 5003);
    const { radius } = dimensions(birch, young);
    // Long fibres pull out here and there; the two ends fit each other.
    const fibres = Array.from({ length: detailedSides }, () => radius * (2.4 * random() ** 3 - 0.3));
    const torn = { at: height, rim: (i: number) => fibres[i % detailedSides] ?? 0 };
    const foot = sprout(birch, young, seed, true);
    trunk(foot, [...footRings.filter(y => y < height - radius / 2), height], torn);
    const top = sprout(birch, young, seed, true);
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

function sprout(birch: boolean, young: boolean, seed: number, near: boolean): Tree
{
    const random = createRandom(seed);
    const { height, radius } = dimensions(birch, young);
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
    return { wood, foliage, stem, height, radius, phase, crown, birch, young, near, random };
}

interface Tree
{
    wood: Surface;
    foliage: Surface;
    stem: (y: number) => Vector3;
    height: number;
    radius: number;
    phase: number;
    crown: number;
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

// `torn` lifts the vertices of the ring where the wood is cut.
function trunk(tree: Tree, rings = stemRings(tree), torn?: { at: number; rim: (i: number) => number }): void
{
    const { wood, stem, height, radius, phase, birch, near } = tree;
    const sides = near ? detailedSides : 6;
    const dark = new Color(birch ? 0x564738 : 0x856451);
    const light = new Color(birch ? 0xe7e3d8 : 0xcc8050);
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
