import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BufferGeometry } from "three/webgpu";
import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, PlaneGeometry, Quaternion, TubeGeometry, Vector3 } from "three/webgpu";

import type { Blocker } from "./cabin-light.ts";
import { windowBaker } from "./cabin-light.ts";
import { parts } from "./vehicle-parts.ts";

// Small helpers to build the 4×4's cabin from: finishes, padded boxes, tubes, bent sheets, screws
// and stitching. RoundedBoxGeometry is from Three.js (MIT).

/** A surface as cabin-material.ts draws it. `grain` is the depth of its pores, `weave` its threads and `wear` how far hands have polished it. */
export interface Finish
{
    tint: number;
    roughness: number;
    grain?: number;
    weave?: number;
    wear?: number;
}

/** What the cabin is made of. */
export const finishes = {
    vinyl: { tint: 0x66655c, roughness: 0.7, grain: 1 },
    darkVinyl: { tint: 0x4b4b46, roughness: 0.66, grain: 1 },
    rubber: { tint: 0x3a3b39, roughness: 0.88, grain: 0.3 },
    leather: { tint: 0x3b3834, roughness: 0.6, grain: 0.7, wear: 0.1 },
    plastic: { tint: 0x343635, roughness: 0.5, grain: 0.15 },
    lining: { tint: 0xa19c90, roughness: 0.98, weave: 1 },
    carpet: { tint: 0x55503f, roughness: 1, weave: 0.6, grain: 1 },
    thread: { tint: 0x8d8570, roughness: 0.9 },
    painted: { tint: 0x5c6a5c, roughness: 0.44, wear: 0.15 },
    steel: { tint: 0x8d8c82, roughness: 0.34 },
    black: { tint: 0x0b0d0c, roughness: 0.95 },
    print: { tint: 0xe6dfc8, roughness: 0.8 },
    amber: { tint: 0xc98a35, roughness: 0.6 },
    red: { tint: 0xb23a1f, roughness: 0.6 },
} satisfies Record<string, Finish>;

/** Where a group of parts sits. */
export interface Place
{
    position: Vector3;
    turn: Quaternion;
}

/** A position or size, in metres. */
export type Point = readonly [x: number, y: number, z: number];

const forward = new Vector3(0, 0, 1);

/** Collects the parts of one rigid piece. With `blockers`, each vertex learns what light reaches it past them; without, the material has to know. */
export function cabinParts(blockers?: readonly Blocker[])
{
    const { add: keep, mesh } = parts({ grain: 1, weave: 1, wear: 1, ...blockers && { windows: 3 } });
    const bake = blockers && windowBaker(blockers);

    /** Gives a geometry its finish, with edges worn by `edges` where it is rounded off. */
    const dress = (geometry: BufferGeometry, { grain = 0, weave = 0, wear = 0 }: Finish, edges = 0): BufferGeometry =>
    {
        const normal = geometry.getAttribute("normal");
        const worn = Array.from({ length: normal.count }, (_, i) =>
        {
            const slant = 1 - Math.max(Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i)));
            return Math.min(1, wear + edges * Math.min(1, slant * 5));
        });
        geometry.setAttribute("grain", new Float32BufferAttribute(worn.map(() => grain), 1));
        geometry.setAttribute("weave", new Float32BufferAttribute(worn.map(() => weave), 1));
        return geometry.setAttribute("wear", new Float32BufferAttribute(worn, 1));
    };
    const settle = (geometry: BufferGeometry, finish: Finish, place?: Place): void =>
    {
        if (place) {geometry.applyQuaternion(place.turn).translate(...place.position.toArray());}
        bake?.(geometry);
        keep(geometry, finish.tint, finish.roughness);
    };
    /** Adds any geometry, set in `place`. */
    const add = (geometry: BufferGeometry, finish: Finish, place?: Place, edges = 0): void =>
    {
        settle(dress(geometry, finish, edges), finish, place);
    };

    /** A box with softened edges, turned about its middle and then set in `place`. */
    const box = (finish: Finish, [x, y, z]: Point, [width, height, depth]: Point, { bevel = 0, tilt = 0, edges = 0, place }: { bevel?: number; tilt?: number; edges?: number; place?: Place } = {}): void =>
    {
        const geometry = bevel ? new RoundedBoxGeometry(width, height, depth, bevel > 0.012 ? 2 : 1, bevel) : new BoxGeometry(width, height, depth);
        settle(dress(geometry, finish, edges).rotateX(tilt).translate(x, y, z), finish, place);
    };
    /** A tube through the points. */
    const tube = (finish: Finish, points: readonly Point[], radius: number, { closed = false, steps = 10, place }: { closed?: boolean; steps?: number; place?: Place } = {}): void =>
    {
        const curve = new CatmullRomCurve3(points.map(point => new Vector3(...point)), closed, "centripetal");
        add(new TubeGeometry(curve, points.length * steps, radius, 8, closed), finish, place);
    };
    /** A sheet through rows of points, smooth across its folds. It shows on the side where rows run left to right and points upwards. */
    const sheet = (finish: Finish, rows: readonly (readonly Vector3[])[], { edges = 0, place }: { edges?: number; place?: Place } = {}): void =>
    {
        const width = (rows[0]?.length ?? 1) - 1;
        const geometry = new PlaneGeometry(1, 1, width, rows.length - 1);
        const position = geometry.getAttribute("position");
        rows.forEach((row, i) => { row.forEach((point, j) => { position.setXYZ(i * (width + 1) + j, point.x, point.y, point.z); }); });
        geometry.computeVertexNormals();
        add(geometry, finish, place, edges);
    };
    /** A slotted screw head facing `facing`. */
    const screw = (at: Point, facing: Vector3, radius = 0.006): void =>
    {
        const place = { position: new Vector3(...at), turn: new Quaternion().setFromUnitVectors(forward, facing.clone().normalize()) };
        add(new CylinderGeometry(radius * 0.8, radius, 0.004, 12).rotateX(Math.PI / 2), finishes.steel, place);
        box(finishes.black, [0, 0, 0.0021], [radius * 1.4, radius * 0.28, 0.0006], { place });
    };
    /** Short threads along a line. */
    const stitches = (from: Vector3, to: Vector3, gap = 0.011): void =>
    {
        const count = Math.max(1, Math.round(from.distanceTo(to) / gap));
        const turn = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), to.clone().sub(from).normalize());
        for (let i = 0; i < count; i++)
        {
            const position = from.clone().lerp(to, (i + 0.5) / count);
            box(finishes.thread, [0, 0, 0], [gap * 0.62, 0.0016, 0.0016], { place: { position, turn } });
        }
    };
    return { add, box, tube, sheet, screw, stitches, mesh };
}

/** The parts of one piece while it is put together. */
export type CabinParts = ReturnType<typeof cabinParts>;
