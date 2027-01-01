import { uniform } from "three/tsl";
import type { Object3D } from "three/webgpu";
import { Color, Vector3, Vector4 } from "three/webgpu";

import type { Dirt } from "./vehicle-dirt.ts";
import { back, dirtOf } from "./vehicle-dirt.ts";

// What makes one 4×4 look different from the next. Cars share their geometry and materials; each
// car's own values travel with its meshes and reach the shader one object at a time.

/** Everything a 4×4 can carry. */
export const allGear = ["rack", "boards", "bag", "spare"] as const;
export type Gear = typeof allGear[number];

/** One car's appearance. */
export interface WagonLook
{
    /** The paint. Darker edges follow from it. */
    paint: number;
    /** Varies the grain of its dust, and the drops on its glass. */
    seed: number;
    /** The dirt it starts with, from 0, washed, to 1, a day on wet gravel. */
    dirt: number;
    /** Whether it wears black trim round its wheels and along its sills. Needs the shaped body. */
    trim?: boolean;
    /** What it carries. Boards and bag lie on the rack and need it. */
    gear?: readonly Gear[];
}

/** As the 4×4 stands at the road: used, but not just back from the mud. */
export const lightlyUsed = 0.16;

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
    /** Mud, dust and wetness beside the four wheels. */
    mud: Vector4;
    dust: Vector4;
    wet: Vector4;
    /** The same three at the back, and the film higher up. */
    rest: Vector4;
    /** Mud fallen on the left and right of the bonnet, in x and y. */
    splash: Vector4;
    /** Metres each tyre is drawn into the ground. */
    sunk: Vector4;
}

const wearers = new WeakMap<Object3D, CarValues>();

/** A car's values as it leaves the yard. */
export function carValues({ paint, seed, dirt }: WagonLook): CarValues
{
    const values = { paint: new Color(paint), grain: seed % 251, bonnet: 1, roof: 1, mud: new Vector4(), dust: new Vector4(), wet: new Vector4(), rest: new Vector4(), splash: new Vector4(), sunk: new Vector4() };
    soil(values, dirtOf(dirt));
    return values;
}

/** Hands a car's dirt to what it is drawn with. */
export function soil({ mud, dust, wet, rest, splash }: Pick<CarValues, "mud" | "dust" | "wet" | "rest" | "splash">, dirt: Readonly<Dirt>): void
{
    mud.fromArray(dirt.mud);
    dust.fromArray(dirt.dust);
    wet.fromArray(dirt.wet);
    rest.set(dirt.mud[back] ?? 0, dirt.dust[back] ?? 0, dirt.wet[back] ?? 0, dirt.film);
    splash.set(...dirt.splash, 0, 0);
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

const four = (name: "mud" | "dust" | "wet" | "rest" | "splash") =>
    uniform(new Vector4()).onObjectUpdate(({ object }, self) => (object && wearers.get(object)?.[name]) ?? self.value);

/** Nodes that read the dirt of whichever car is being drawn. */
export function wornDirt()
{
    return { mud: four("mud"), dust: four("dust"), wet: four("wet"), rest: four("rest"), splash: four("splash") };
}

const places = new WeakMap<Object3D, number>();

/** Gives a road wheel its car's `values` and its place, in the order of the hubs. */
export function dressWheel(root: Object3D, values: CarValues, place: number): void
{
    dress(root, values);
    root.traverse(object => { places.set(object, place); });
}

/** Metres the wheel being drawn is sunk into the ground. A spare, which has no place under the car, hangs a metre above it. */
export function wheelSunk()
{
    return uniform(0).onObjectUpdate(({ object }, self) =>
    {
        if (!object) {return self.value;}
        const place = places.get(object);
        return place === undefined ? -1 : wearers.get(object)?.sunk.getComponent(place) ?? self.value;
    });
}

/** Mud, dust and wetness of the wheel being drawn. A spare gets what reaches the back of the car, with less mud so high up. */
export function wheelDirt()
{
    return uniform(new Vector3()).onObjectUpdate(({ object }, { value }) =>
    {
        const car = object && wearers.get(object);
        if (!car) {return value;}
        const place = places.get(object);
        return place === undefined ? value.set(0.55 * car.rest.x, car.rest.y, car.rest.z) : value.set(car.mud.getComponent(place), car.dust.getComponent(place), car.wet.getComponent(place));
    });
}
