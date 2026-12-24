import type { Random } from "./noise.ts";

// The gentle curve every grown stem has, for what must follow the drawn wood: the mesh itself, and
// the body and the colliders of a felled tree, whose trunk would otherwise float or sink in. Pure.

/** A stem's curve as grown: how far it leans over its height, and where its wobble starts. */
export interface Bow
{
    lean: number;
    phase: number;
}

/** How far a tree's stem is off its foot at a height, in metres, before the tree is turned. */
export type Curve = (y: number) => readonly [number, number];

/** The curves of the trees in the scene by id, kept by the layer that draws them. */
export type Curves = ReadonlyMap<string, Curve>;

/** The curve of the trees grown from one stream of random numbers, which it starts. */
export function bowFrom(random: Random): Bow
{
    return { lean: random() * 0.06, phase: random() * Math.PI * 2 };
}

/** The stem's offset at height `y` of a tree this tall, as grown. */
export function bowAt({ lean, phase }: Bow, y: number, height: number): [number, number]
{
    const t = Math.max(0, y / height);
    return [lean * y * t, 0.023 * y * Math.sin(phase + t * 6) * t];
}
