import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { attribute, step } from "three/tsl";
import type { BufferGeometry, Material } from "three/webgpu";
import { BoxGeometry, Color, Float32BufferAttribute } from "three/webgpu";

import { parts } from "./vehicle-parts.ts";
import { spruce } from "./wagon-look.ts";

// What the 4×4's shell is made of. Every vertex says which surface it belongs to, so the shader never
// has to guess from a colour or a roughness. RoundedBoxGeometry is from Three.js (MIT).

const kinds = ["paint", "lamp", "rubber", "metal", "trim", "cloth", "seam", "chrome", "canvas"] as const;

/** A kind of surface on the shell. */
export type SurfaceKind = typeof kinds[number];

/** A surface with its colour. On paint the colour is a shade that the car's own paint is multiplied by. */
export interface Swatch
{
    kind: SurfaceKind;
    tint: Color;
    roughness: number;
}

/** A surface that looks the same on every vehicle. */
export const swatch = (kind: SurfaceKind, tint: number, roughness = 0.76): Swatch => ({ kind, tint: new Color(tint), roughness });
/** Paint that looks like `tint` on a spruce car and keeps that relation on any other. */
const shade = (tint: number): Swatch =>
{
    const [own, base] = [new Color(tint), new Color(spruce)];
    return { kind: "paint", tint: new Color().setRGB(own.r / base.r, own.g / base.g, own.b / base.b), roughness: 0.37 };
};
const lamp = (tint: number, roughness: number): Swatch => swatch("lamp", tint, roughness);

/** Everything the shell is built from. */
export const shell = {
    paint: shade(spruce),
    edge: shade(0x435348),
    rubber: swatch("rubber", 0x171c1b),
    /** Rubber and lining out of the weather, in seams and arches. */
    dark: swatch("rubber", 0x171c1b, 0.86),
    /** The depth of a joint between two panels, which neither dust nor mud lightens. */
    seam: swatch("seam", 0x171c1b, 0.86),
    plastic: swatch("trim", 0x171c1b),
    /** The plastic round the wheels and along the sills, dull and a little greyed. */
    trim: swatch("trim", 0x1f2322, 0.9),
    /** Black powder coat on the roof rack and the spare wheel's bracket. */
    rack: swatch("trim", 0x1d2120, 0.72),
    /** Hard plastic of the recovery boards, bleached by the sun. */
    board: swatch("trim", 0x5b5d52, 0.84),
    /** Waxed cotton and the webbing that holds it down. */
    canvas: swatch("canvas", 0x6a6048, 0.96),
    webbing: swatch("canvas", 0x2b2a25, 0.92),
    steel: swatch("metal", 0x414644),
    alloy: swatch("metal", 0x999a8e),
    headlamp: lamp(0xe4e2cb, 0.21),
    indicator: lamp(0xd88431, 0.28),
    rearIndicator: lamp(0xeb8028, 0.24),
    tailLamp: lamp(0xad1714, 0.24),
    reversingLamp: lamp(0xdddac9, 0.24),
    /** Mirror glass and the bowls behind the lamps, which mirror in their own colour. */
    silvered: swatch("chrome", 0xb9bfbd, 0.3),
    chrome: swatch("chrome", 0xe6e8e6, 0.3),
    amberBowl: swatch("chrome", 0xf27a14, 0.3),
    redBowl: swatch("chrome", 0xc4160f, 0.3),
    mirror: lamp(0x899899, 0.2),
    reflector: swatch("trim", 0xa41f16),
    cushion: swatch("cloth", 0x615e55),
    backrest: swatch("cloth", 0x756f63, 0.91),
    headrest: swatch("cloth", 0x706a60),
    /** Between the panels of a seat. */
    stitching: swatch("cloth", 0x3d3a34, 0.95),
} satisfies Record<string, Swatch>;

/** 1 on surfaces of this kind, 0 elsewhere. */
export function isSurface(kind: SurfaceKind)
{
    return step(attribute("surface", "float").sub(kinds.indexOf(kind)).abs(), 0.5);
}

/** Collects parts of the shell into one mesh. */
export function shellParts()
{
    const { add: join, mesh } = parts({ surface: 1 });
    const add = (geometry: BufferGeometry, { kind, tint, roughness }: Swatch) =>
    {
        const { count } = geometry.getAttribute("position");
        geometry.setAttribute("surface", new Float32BufferAttribute(new Float32Array(count).fill(kinds.indexOf(kind)), 1));
        join(geometry, tint, roughness);
    };
    const box = (made: Swatch, x: number, y: number, z: number, width: number, height: number, depth: number, bevel = 0, tilt = 0) =>
    {
        const geometry = bevel ? new RoundedBoxGeometry(width, height, depth, 1, bevel) : new BoxGeometry(width, height, depth);
        add(geometry.rotateX(tilt).translate(x, y, z), made);
    };
    return { add, box, mesh: (material: Material) => mesh(material) };
}

/** What a part builder draws with. */
export type ShellParts = ReturnType<typeof shellParts>;
