// How an axe opens a trunk: where a blow lands, how deep the notches are after so many of them and
// how much wood that leaves. The change log keeps the blows and everything drawn follows from them.
// Lengths in metres. Pure, for the Node tests.

/** One notch: its height in metres to the centimetre, the side it was struck from as for a cut, and the blows it took. */
export interface Mark
{
    height: number;
    side: number;
    hits: number;
}

/** Knee to waist: a blow aimed higher or lower lands at the nearer end. */
export const choppingBand = { min: 0.45, max: 1.1 } as const;
/** The most notches on one tree, and blows in one notch, that a log may hold. */
export const mostMarks = 4;
export const mostHits = 40;

const bite = 0.035;
/** One notch goes this far through; the rest has to come from another side. */
const deepest = 0.55;
/** With less than this share of its section left, the trunk no longer stands. */
const hinge = 0.12;
// A blow this close to a notch goes into it.
const sameHeight = 0.25;
const sameSide = 35;

/** How far a notch goes into a trunk of this radius. */
export function notchDepth(hits: number, radius: number): number
{
    return Math.min(hits * Math.min(bite, 0.45 * radius), deepest * 2 * radius);
}

/** What still stands of the trunk's section, all notches taken as one height: its share, and its middle in radii from the trunk's. */
function section(marks: readonly Mark[], radius: number): { share: number; x: number; z: number }
{
    const faces = marks.map(({ side, hits }) =>
    {
        const angle = side * Math.PI / 180;
        return [Math.cos(angle), Math.sin(angle), 1 - notchDepth(hits, radius) / radius] as const;
    });
    const half = 20;
    let all = 0;
    let left = 0;
    const sum = { x: 0, z: 0 };
    for (let i = -half; i <= half; i++)
    {
        for (let j = -half; j <= half; j++)
        {
            const [x, z] = [i / half, j / half];
            if (x * x + z * z > 1) {continue;}
            all++;
            if (!faces.every(([c, s, face]) => x * c + z * s <= face)) {continue;}
            left++;
            sum.x += x;
            sum.z += z;
        }
    }
    return { share: left / all, x: sum.x / Math.max(1, left), z: sum.z / Math.max(1, left) };
}

/** The share of the trunk's section still standing. */
export function woodLeft(marks: readonly Mark[], radius: number): number
{
    return section(marks, radius).share;
}

/** Whether these notches leave too little wood to hold the tree. */
export function severed(marks: readonly Mark[], radius: number): boolean
{
    return woodLeft(marks, radius) < hinge;
}

/**
 * The hinge a tree goes over on, from its notches before the last blow: its middle in metres from
 * the trunk's, and the side it falls away from, as for a cut. A tree goes to where the least wood
 * holds it, so towards the deeper notch, and between two notches side by side.
 */
export function hingeOf(marks: readonly Mark[], radius: number): { x: number; z: number; side: number }
{
    const { x, z } = section(marks, radius);
    const side = Math.hypot(x, z) > 0.04 ? Math.atan2(z, x) * 180 / Math.PI : (marks[0]?.side ?? 0) + 180;
    return { x: x * radius, z: z * radius, side: (Math.round(side) % 360 + 360) % 360 };
}

/**
 * The height at which a felled tree parts from its stump, at a place in metres from the trunk's
 * middle: along the bottom of each notch, and from one to the other through the hinge.
 */
export function partingHeight(marks: readonly Mark[], radius: number, x: number, z: number): number
{
    let [sum, weights] = [0, 0];
    for (const { height, side, hits } of marks)
    {
        const angle = side * Math.PI / 180;
        const behind = Math.max(0, radius - notchDepth(hits, radius) - x * Math.cos(angle) - z * Math.sin(angle));
        const weight = 1 / (0.05 * radius + behind) ** 2;
        sum += weight * height;
        weights += weight;
    }
    return sum / weights;
}

/** The angle between two sides, in degrees. */
function apart(a: number, b: number): number
{
    return Math.abs(((a - b) % 360 + 540) % 360 - 180);
}

/** The notch a blow would go into, if it does not begin one. */
export function openedBy(marks: readonly Mark[], { height, side }: Pick<Mark, "height" | "side">): Mark | undefined
{
    const distance = (mark: Mark) => apart(mark.side, side) / sameSide + Math.abs(mark.height - height) / sameHeight;
    const nearest = [...marks].sort((a, b) => distance(a) - distance(b))[0];
    const inside = nearest && (marks.length >= mostMarks || apart(nearest.side, side) <= sameSide && Math.abs(nearest.height - height) <= sameHeight);
    return inside ? nearest : undefined;
}

/** The notches after one more blow, or none if this one goes no deeper. */
export function struck(marks: readonly Mark[], blow: Pick<Mark, "height" | "side">, radius: number): Mark[] | undefined
{
    const height = Math.round(100 * Math.min(choppingBand.max, Math.max(choppingBand.min, blow.height))) / 100;
    const side = (Math.round(blow.side) % 360 + 360) % 360;
    const open = openedBy(marks, { height, side });
    if (open && notchDepth(open.hits, radius) >= deepest * 2 * radius) {return undefined;}
    return open ? marks.map(mark => mark === open ? { ...mark, hits: mark.hits + 1 } : mark) : [...marks, { height, side, hits: 1 }];
}

/** Whether notches read from a log are ones that blows could have made. */
export function validMarks(marks: readonly Mark[]): boolean
{
    return marks.length > 0 && marks.length <= mostMarks && marks.every(({ height, side, hits }) =>
        height >= choppingBand.min && height <= choppingBand.max && Number.isInteger(side) && side >= 0 && side < 360 && Number.isInteger(hits) && hits > 0 && hits <= mostHits);
}
