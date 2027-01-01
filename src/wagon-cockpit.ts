import { CylinderGeometry, Group, LatheGeometry, Quaternion, Vector2, Vector3 } from "three/webgpu";

import type { Blocker } from "./cabin-light.ts";
import { cabinMaterial } from "./cabin-material.ts";
import type { CabinParts, Place, Point } from "./cabin-parts.ts";
import { cabinParts, finishes } from "./cabin-parts.ts";
import { wagon } from "./car.ts";
import type { DrivingFrame } from "./driving.ts";
import { housing, instruments } from "./instruments.ts";
import type { ReflectedLight } from "./reflected-light.ts";

// Hand-built cabin around the outboard eye. Keep the centre tunnel broad and everything on the
// dash below the line from the eye to the bonnet. Speed, gear and map are on the HUD, so the dash
// carries no screens. Detail goes first where the seat's 55° view shows it.
const { vinyl, darkVinyl, rubber, leather, plastic, lining, carpet, painted, steel, black, print, amber } = finishes;
const driver = wagon.eye[0];
const dials = new Vector3(driver, 0.194, -0.692);
const columnTilt = -0.46;
// How far the steering wheel turns each way. A real wagon's goes round one and a half times, but the
// keys steer faster than hands could, and at that gearing a short tap would spin it.
const wheelLock = 150 * Math.PI / 180;
const screenTilt = 0.35;
const up = new Vector3(0, 1, 0);
const back = new Vector3(0, 0, 1);

/** The dash from the windscreen's foot over its padded nose and under, as [z, y]. */
const dashProfile = [
    [-0.935, 0.176], [-0.905, 0.19], [-0.87, 0.196], [-0.83, 0.199], [-0.785, 0.2], [-0.745, 0.198], [-0.715, 0.192], [-0.692, 0.18],
    [-0.677, 0.163], [-0.671, 0.143], [-0.675, 0.122], [-0.686, 0.106], [-0.7, 0.092], [-0.704, 0.06], [-0.712, 0.02], [-0.724, -0.02], [-0.745, -0.052], [-0.79, -0.07], [-0.87, -0.074],
] as const;

/** What shades the cabin, simplified. Each lies just inside the parts it stands for. */
const shades: readonly Blocker[] = [
    { centre: [0, 0.055, -0.81], size: [1.88, 0.25, 0.23] },
    { centre: [0, -0.1, 0.25], size: [0.62, 0.32, 2.2] },
    ...[-1, 1].flatMap((side): Blocker[] => [
        { centre: [side * 0.592, 0.609, -0.63], size: [0.53, 0.02, 0.16] },
        { centre: [side * 0.65, -0.25, -0.233], size: [0.53, 0.11, 0.5] },
        { centre: [side * 0.65, 0.07, 0.023], size: [0.52, 0.57, 0.12], tilt: 0.13 },
        { centre: [side * 0.65, 0.48, 0.067], size: [0.31, 0.17, 0.14] },
    ]),
];

function dash({ sheet, box, tube, screw, stitches, add }: CabinParts)
{
    const columns = Array.from({ length: 37 }, (_, i) => -0.935 + i * 1.87 / 36);
    sheet(vinyl, dashProfile.map(([z, y]) => columns.map(x => new Vector3(x, y, z))));
    // Two sewn seams where the padded top meets the front, clear of the dials.
    for (const [from, to] of [[-0.92, -0.835], [-0.455, 0.92]] as const)
    {
        box(black, [(from + to) / 2, 0.1985, -0.738], [to - from, 0.0012, 0.0022]);
        for (const z of [-0.746, -0.73]) {stitches(new Vector3(from, 0.1985 - (z + 0.746) * 0.12, z), new Vector3(to, 0.1985 - (z + 0.746) * 0.12, z));}
    }
    // Demister slots at the foot of the windscreen.
    for (const middle of [-0.62, 0, 0.62])
    {
        box(plastic, [middle, 0.1965, -0.858], [0.42, 0.007, 0.046], { bevel: 0.003, tilt: 0.09 });
        for (let i = -9; i <= 9; i++) {box(black, [middle + i * 0.021, 0.2002, -0.858], [0.013, 0.0012, 0.032], { tilt: 0.09 });}
        for (const end of [-0.2, 0.2]) {screw([middle + end, 0.2005, -0.858], up, 0.0045);}
    }
    // The passenger's grab rail.
    tube(rubber, [[0.36, 0.2, -0.79], [0.37, 0.238, -0.775], [0.42, 0.252, -0.768], [0.62, 0.254, -0.767], [0.82, 0.252, -0.768], [0.87, 0.238, -0.775], [0.88, 0.2, -0.79]], 0.0125, { steps: 7 });
    for (const x of [0.36, 0.88])
    {
        box(painted, [x, 0.202, -0.79], [0.052, 0.008, 0.062], { bevel: 0.003, edges: 0.9 });
        for (const z of [-0.812, -0.768]) {screw([x, 0.207, z], up);}
    }
    // Four rockers beside the dials, with a printed mark each.
    const bank: Place = { position: new Vector3(-0.385, 0.2, -0.715), turn: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.62) };
    box(plastic, [0, 0, 0], [0.118, 0.062, 0.03], { bevel: 0.007, edges: 0.5, place: bank });
    for (let i = 0; i < 4; i++)
    {
        const x = -0.0405 + i * 0.027;
        box(black, [x, -0.004, 0.0148], [0.021, 0.036, 0.001], { place: bank });
        box(rubber, [x, -0.004, 0.017], [0.0185, 0.0335, 0.007], { bevel: 0.0025, tilt: i === 1 ? 0.12 : -0.12, place: bank });
        box(i === 1 ? amber : print, [x, 0.0215, 0.0151], [0.009, 0.0016, 0.0006], { place: bank });
        for (let ray = 0; ray <= i; ray++) {box(print, [x - i * 0.0018 + ray * 0.0036, 0.0245, 0.0151], [0.0014, 0.0034, 0.0006], { place: bank });}
    }
    // Round air vents at both ends and beside the switches.
    for (const x of [-0.892, 0.62, 0.892])
    {
        const facing = new Vector3(0, 0.25, 1);
        const vent: Place = { position: new Vector3(x, 0.146, -0.669), turn: new Quaternion().setFromUnitVectors(back, facing.normalize()) };
        const ring = [[0.026, 0], [0.027, 0.008], [0.031, 0.01], [0.035, 0.007], [0.036, -0.004]].map(([r = 0, z = 0]) => new Vector2(r, z));
        add(new LatheGeometry(ring, 32).rotateX(Math.PI / 2), plastic, vent, 0.6);
        add(new CylinderGeometry(0.027, 0.027, 0.002, 24).rotateX(Math.PI / 2), black, vent);
        for (let i = -2; i <= 2; i++) {box(rubber, [0, i * 0.0095, 0.004], [2 * Math.sqrt(0.0007 - (i * 0.0095) ** 2), 0.0024, 0.009], { tilt: 0.35, place: vent });}
    }
}

function tunnel({ box, add, tube }: CabinParts)
{
    // Its top lies clear of the shell's own tunnel at 0.04, or the two flicker through each other.
    box(carpet, [0, 0.038, 0.35], [0.69, 0.02, 2.3], { bevel: 0.008 });
    box(vinyl, [0, 0.054, -0.308], [0.68, 0.078, 0.837], { bevel: 0.022, edges: 0.6 });
    box(rubber, [0, 0.092, -0.349], [0.57, 0.01, 0.547], { bevel: 0.004 });
    for (let i = -7; i <= 7; i++) {box(rubber, [i * 0.035, 0.098, -0.349], [0.009, 0.005, 0.502]);}
    for (const x of [-0.068, 0, 0.068])
    {
        add(new CylinderGeometry(0.02, 0.023, 0.03, 24).rotateX(Math.PI / 2).translate(x, 0.05, -0.69), plastic);
        box(print, [x, 0.062, -0.6745], [0.003, 0.012, 0.001]);
    }
    // Selector and transfer lever in rubber boots.
    for (const [x, z, height] of [[-0.155, -0.398, 0.12], [-0.045, -0.36, 0.085]] as const)
    {
        const boot = [[0.05, 0], [0.046, 0.012], [0.034, 0.017], [0.036, 0.026], [0.023, 0.031], [0.024, 0.039], [0.011, 0.045]].map(([r = 0, y = 0]) => new Vector2(r, y));
        add(new LatheGeometry(boot.reverse(), 28).translate(x, 0.095, z), rubber);
        tube(steel, [[x, 0.13, z], [x, 0.13 + height / 2, z + 0.008], [x, 0.13 + height, z + 0.02]], 0.0065);
        box(leather, [x, 0.14 + height, z + 0.022], [0.04, 0.05, 0.042], { bevel: 0.018, edges: 0.8 });
    }
}

function roof({ sheet, box, stitches, tube, screw }: CabinParts)
{
    const rows = Array.from({ length: 29 }, (_, i) => 2.1 - i * 0.1);
    const columns = Array.from({ length: 17 }, (_, i) => -0.89 + i * 0.11125);
    // Sagging a little between the bows that hold it.
    const sag = (z: number) => 0.62 - 0.006 * Math.sin(Math.PI * ((z + 0.7) / 0.56 % 1)) ** 2;
    sheet(lining, rows.map(z => columns.map(x => new Vector3(x, sag(z), z))));
    for (let i = 1; i < 5; i++) {box(vinyl, [0, 0.62, -0.7 + i * 0.56], [1.78, 0.006, 0.018], { bevel: 0.002 });}
    // The windscreen's header with its seam.
    box(vinyl, [0, 0.62, -0.727], [1.86, 0.034, 0.062], { bevel: 0.012 });
    for (const side of [-1, 1])
    {
        box(vinyl, [side * 0.592, 0.603, -0.622], [0.546, 0.024, 0.174], { bevel: 0.011 });
        for (const z of [-0.695, -0.55]) {stitches(new Vector3(side * 0.592 - 0.25, 0.5912, z), new Vector3(side * 0.592 + 0.25, 0.5912, z), 0.013);}
        tube(steel, [[side * 0.32, 0.607, -0.708], [side * 0.592, 0.607, -0.712], [side * 0.865, 0.607, -0.708]], 0.0055);
        for (const end of [-0.272, 0.272])
        {
            box(plastic, [side * 0.592 + end, 0.609, -0.712], [0.03, 0.026, 0.034], { bevel: 0.006 });
            screw([side * 0.592 + end, 0.5955, -0.712], up.clone().negate(), 0.005);
        }
    }
}

function sides({ box, tube, screw, stitches }: CabinParts)
{
    // Rubber around the windscreen, a finger's width inside the pane.
    const pane: Place = { position: new Vector3(0, 0.405, -0.839), turn: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), screenTilt) };
    for (const y of [-0.222, 0.228]) {tube(rubber, [[-0.9, y, 0], [0, y, 0], [0.9, y, 0]], 0.011, { place: pane, steps: 2 });}
    for (const side of [-1, 1])
    {
        tube(rubber, [[side * 0.898, -0.222, 0], [side * 0.898, 0, 0], [side * 0.898, 0.228, 0]], 0.011, { place: pane, steps: 2 });
        // The pillar's cover in short lengths, so the light can change along it.
        const pillar: Place = { position: new Vector3(side * 0.918, 0.399, -0.813), turn: pane.turn };
        for (let i = 0; i < 6; i++) {box(vinyl, [0, -0.2 + i * 0.08, 0], [0.075, 0.08, 0.074], { place: pillar });}
        for (const edge of [-0.0375, 0.0375]) {tube(vinyl, [[edge, -0.24, 0.034], [edge, 0, 0.034], [edge, 0.24, 0.034]], 0.005, { place: pillar, steps: 4 });}
        const inwards = new Vector3(0, 0, 1).applyQuaternion(pane.turn);
        const onPillar = (x: number, y: number, z: number): Point => new Vector3(x, y, z).applyQuaternion(pillar.turn).add(pillar.position).toArray();
        // A handle to climb in by.
        tube(rubber, [[0, -0.12, 0.034], [0, -0.108, 0.06], [0, -0.06, 0.068], [0, 0.06, 0.068], [0, 0.108, 0.06], [0, 0.12, 0.034]], 0.0095, { place: pillar, steps: 6 });
        for (const y of [-0.132, 0.132])
        {
            box(plastic, [0, y, 0.039], [0.034, 0.05, 0.008], { bevel: 0.003, place: pillar });
            screw(onPillar(0, y + Math.sign(y) * 0.012, 0.0445), inwards, 0.0065);
        }
        for (const y of [-0.215, 0.215]) {screw(onPillar(0, y, 0.0385), inwards, 0.006);}

        // Door tops, cards, arm rests and latches.
        const x = side * 0.918;
        for (let i = 0; i < 6; i++) {box(vinyl, [x, 0.155, -0.835 + i * 0.15], [0.077, 0.095, 0.15]);}
        tube(rubber, [[side * 0.914, 0.206, -0.88], [side * 0.914, 0.206, -0.45], [side * 0.914, 0.206, -0.02]], 0.008, { steps: 3 });
        tube(vinyl, [[side * 0.8805, 0.2, -0.9], [side * 0.8805, 0.2, -0.45], [side * 0.8805, 0.2, -0.01]], 0.005, { steps: 3 });
        stitches(new Vector3(side * 0.879, 0.183, -0.66), new Vector3(side * 0.879, 0.183, -0.02), 0.013);
        for (const z of [-0.44, 0.548])
        {
            box(darkVinyl, [x, 0.038, z], [0.048, 0.225, 0.78], { bevel: 0.019 });
            box(vinyl, [x * 0.96, 0.042, z], [0.067, 0.054, 0.42], { bevel: 0.02, edges: 0.7 });
            box(plastic, [x * 0.974, 0.118, z - 0.115], [0.025, 0.054, 0.168], { bevel: 0.01 });
            box(steel, [x * 0.963, 0.118, z - 0.12], [0.018, 0.019, 0.115], { bevel: 0.007 });
        }
    }
    // The aerial's lead, tied down the driver's pillar beside the handle.
    const lead: Place = { position: new Vector3(-0.918, 0.399, -0.813), turn: pane.turn };
    tube(black, [[0.03, 0.24, 0.04], [0.028, 0.12, 0.041], [0.031, 0, 0.041], [0.028, -0.12, 0.041], [0.03, -0.235, 0.04]], 0.0028, { place: lead });
    for (const y of [0.17, 0.02, -0.17]) {box(plastic, [0.029, y, 0.041], [0.011, 0.004, 0.008], { bevel: 0.001, place: lead });}
}

function steeringWheel(light: ReflectedLight)
{
    const { add, box, screw, tube, mesh } = cabinParts();
    const rim = (radius: number, from: number, arc: number, segments: number) =>
    {
        const profile = Array.from({ length: 17 }, (_, i) =>
        {
            const a = i * Math.PI / 8;
            return new Vector2(0.185 + radius * Math.cos(a), radius * 1.12 * Math.sin(a));
        });
        return new LatheGeometry(profile, segments, from - arc / 2, arc).rotateX(-Math.PI / 2);
    };
    add(rim(0.0155, 0, 2 * Math.PI, 96), leather);
    // Thicker where the hands lie, with a welt at each end and a light band at the top.
    for (const side of [-1, 1])
    {
        const middle = side * 1.25;
        add(rim(0.0172, middle, 0.92, 28), { ...leather, grain: 1, wear: 0.3 });
        for (const end of [-0.46, 0.46]) {add(rim(0.0184, middle + end, 0.022, 2), rubber);}
    }
    add(rim(0.0163, 0, 0.075, 6), { tint: 0xa58a5e, roughness: 0.7, grain: 0.5 });
    // Lacing along the inside of the rim.
    for (let i = 0; i < 120; i++)
    {
        const turn = new Quaternion().setFromAxisAngle(back, i * Math.PI / 60);
        box(finishes.thread, [0, 0, 0], [0.0058, 0.0014, 0.0014], { place: { position: new Vector3(0, 0.1692, 0.0035).applyQuaternion(turn), turn: turn.multiply(new Quaternion().setFromAxisAngle(back, 0.5)) } });
    }
    for (const angle of [-0.19, Math.PI + 0.19, -Math.PI / 2])
    {
        const spoke: Place = { position: new Vector3(), turn: new Quaternion().setFromAxisAngle(back, angle) };
        tube(steel, [[0.04, 0.011, 0.004], [0.11, 0.0095, -0.001], [0.174, 0.008, 0]], 0.0042, { place: spoke, steps: 4 });
        tube(steel, [[0.04, -0.011, 0.004], [0.11, -0.0095, -0.001], [0.174, -0.008, 0]], 0.0042, { place: spoke, steps: 4 });
        box(plastic, [0.105, 0, -0.001], [0.125, 0.017, 0.006], { bevel: 0.0025, edges: 0.6, place: spoke });
        screw(new Vector3(0.062, 0, 0.012).applyQuaternion(spoke.turn).toArray(), back, 0.005);
    }
    add(new CylinderGeometry(0.044, 0.05, 0.03, 40).rotateX(Math.PI / 2).translate(0, 0, 0.004), plastic);
    add(new LatheGeometry([[0, 0.008], [0.016, 0.0072], [0.029, 0.004], [0.035, -0.002]].map(([r = 0, z = 0]) => new Vector2(r, z)).reverse(), 40).rotateX(Math.PI / 2).translate(0, 0, 0.0205), { ...darkVinyl, wear: 0.4 });
    return mesh(cabinMaterial(light, true));
}

function column({ add, tube, box }: CabinParts)
{
    const shroud: Place = { position: new Vector3(driver, 0.163, -0.535), turn: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), columnTilt) };
    add(new CylinderGeometry(0.036, 0.047, 0.15, 32, 5).rotateX(Math.PI / 2).translate(0, -0.012, -0.095), plastic, shroud);
    // Indicator and wiper stalks.
    for (const side of [-1, 1])
    {
        tube(plastic, [[side * 0.03, -0.004, -0.06], [side * 0.08, 0.004, -0.058], [side * 0.125, 0.012, -0.05]], 0.0048, { place: shroud, steps: 5 });
        box(rubber, [side * 0.137, 0.014, -0.0485], [0.03, 0.015, 0.013], { bevel: 0.005, place: shroud });
        box(print, [side * 0.139, 0.0147, -0.0418], [0.009, 0.0016, 0.0006], { place: shroud });
    }
}

/** Attach the lit trim, two plain dials and the inclined steering column to the rigid body. */
export function wagonCockpit(light: ReflectedLight)
{
    const { place, shades: hood } = housing(dials);
    const trim = cabinParts([...shades, ...hood]);
    dash(trim);
    tunnel(trim);
    roof(trim);
    sides(trim);
    column(trim);
    const { cluster, update } = instruments(trim, place, light);
    const wheel = steeringWheel(light);
    wheel.name = "Steering wheel";
    const axle = new Group();
    axle.position.set(driver, 0.163, -0.535);
    axle.rotation.x = columnTilt;
    axle.add(wheel);
    const panels = trim.mesh(cabinMaterial(light));
    panels.name = "Cabin trim";
    const interior = new Group();
    interior.add(panels, axle, cluster);
    return {
        interior,
        update: (state: DrivingFrame) =>
        {
            // Jolt's right turn is negative about Y.
            wheel.rotation.z = (state.wheels[0]?.steer ?? 0) * wheelLock / wagon.lock;
            update(state);
        },
    };
}
