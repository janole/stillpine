import { uniform } from "three/tsl";
import type { Object3D } from "three/webgpu";
import { Color } from "three/webgpu";

// What makes one 4×4 look different from the next. Cars share their geometry and materials; each
// car's own values travel with its meshes and reach the shader one object at a time.

/** One car's appearance. */
export interface WagonLook
{
    /** The paint. Darker edges follow from it. */
    paint: number;
    /** Varies the grain of its dust, and the drops on its glass. */
    seed: number;
}

/** Muted spruce, as the forestry wagon wears it. */
export const spruce = 0x566659;

/** What changes from car to car, now and while driving. */
export interface CarValues
{
    paint: Color;
    grain: number;
    /** Snow left on the bonnet and the roof, from 0 to 1. */
    bonnet: number;
    roof: number;
}

const wearers = new WeakMap<Object3D, CarValues>();

/** A car's values as it leaves the yard. */
export function carValues({ paint, seed }: WagonLook): CarValues
{
    return { paint: new Color(paint), grain: seed % 251, bonnet: 1, roof: 1 };
}

/** Gives `values` to everything under `root`. Meshes drawn with the shell's material need them. */
export function dress(root: Object3D, values: CarValues): void
{
    root.traverse(object => { wearers.set(object, values); });
}

const amount = (name: "grain" | "bonnet" | "roof") =>
    uniform(1).onObjectUpdate(({ object }, self) => (object && wearers.get(object)?.[name]) ?? self.value);

/** Nodes that read the values of whichever car is being drawn. */
export function wornValues()
{
    return {
        paint: uniform(new Color()).onObjectUpdate(({ object }, self) => (object && wearers.get(object)?.paint) ?? self.value),
        grain: amount("grain"), bonnet: amount("bonnet"), roof: amount("roof"),
    };
}
