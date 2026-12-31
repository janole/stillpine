import type { Mesh } from "three/webgpu";
import { BoxGeometry, CircleGeometry, CylinderGeometry, Euler, Group, LatheGeometry, MeshStandardNodeMaterial, Quaternion, SphereGeometry, Vector2, Vector3 } from "three/webgpu";

import type { Blocker } from "./cabin-light.ts";
import { dialGlass } from "./cabin-material.ts";
import type { CabinParts, Place } from "./cabin-parts.ts";
import { finishes } from "./cabin-parts.ts";
import type { DrivingFrame } from "./driving.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { dialScale } from "./vehicle.ts";
import { parts } from "./vehicle-parts.ts";

// Two plain dials in a hooded housing behind the steering wheel. They dress the cockpit: marks and
// live needles without figures, since the HUD gives the numbers. Both sweep 240°, measured
// counterclockwise from twelve o'clock.

const radius = 0.056;
const spread = 0.082;
const lean = -0.46;

function angle(fraction: number)
{
    return (1 - 2 * Math.min(1, Math.max(0, fraction))) * 2 * Math.PI / 3;
}

/** The housing's outline: a rounded rectangle, `out` metres larger than its opening, seen by the driver. */
function outline(out: number, z: (up: number) => number): Vector3[]
{
    const [width, height, corner] = [0.156 + out, 0.069 + out, 0.045 + out];
    const points = Array.from({ length: 49 }, (_, i) =>
    {
        // Clockwise from the bottom, so the outer skin faces outwards.
        const turn = -Math.PI / 2 - i * Math.PI / 24;
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const x = Math.sign(c) * (Math.abs(c) < 1e-6 ? 0 : width - corner) + corner * c;
        const y = Math.sign(s) * (Math.abs(s) < 1e-6 ? 0 : height - corner) + corner * s;
        return new Vector3(x, y, z(y / height));
    });
    return points;
}

function dial({ add, box }: CabinParts, x: number, red: number, place: Place)
{
    const at = (geometry: CircleGeometry | LatheGeometry) => geometry.translate(x, 0, 0);
    add(at(new CircleGeometry(radius, 48)), finishes.black, place);
    const ring = [[0.99, 0.001], [1, 0.012], [1.03, 0.0145], [1.075, 0.0125], [1.09, 0.002]].map(([r = 1, z = 0]) => new Vector2(radius * r, z));
    add(at(new LatheGeometry(ring, 64).rotateX(Math.PI / 2)), finishes.steel, place);
    for (let i = 0; i <= 12; i++)
    {
        const share = i / 12;
        const turn = new Quaternion().setFromEuler(new Euler(0, 0, angle(share)));
        const long = i % 2 === 0;
        const length = long ? 0.0125 : 0.007;
        const mark: Place = {
            position: new Vector3(0, radius * 0.9 - length / 2, 0.0008).applyQuaternion(turn).add(new Vector3(x, 0, 0)).applyQuaternion(place.turn).add(place.position),
            turn: place.turn.clone().multiply(turn),
        };
        box(share >= red ? finishes.red : finishes.print, [0, 0, 0], [long ? 0.0032 : 0.0018, length, 0.0004], { place: mark });
    }
}

/** Where the housing stands, with `at` the middle between the dials, and how it shades them. */
export function housing(at: Vector3)
{
    const place: Place = { position: at, turn: new Quaternion().setFromEuler(new Euler(lean, 0, 0)) };
    const shades = ([[0, 0.078, -0.03, 0.33, 0.01, 0.14], [-0.166, 0, -0.05, 0.01, 0.16, 0.13], [0.166, 0, -0.05, 0.01, 0.16, 0.13], [0, 0, -0.06, 0.33, 0.16, 0.08]] as const).map(([x, y, z, ...size]): Blocker => ({
        centre: new Vector3(x, y, z).applyQuaternion(place.turn).add(at).toArray(), size, tilt: lean,
    }));
    return { place, shades };
}

/** Adds the housing and the dial faces to the cabin's trim; returns what moves or shines. */
export function instruments(trim: CabinParts, place: Place, light: ReflectedLight)
{
    const cluster = new Group();
    cluster.position.copy(place.position);
    cluster.quaternion.copy(place.turn);
    // The upper edge reaches further towards the driver and shades the dials.
    const lip = (depth: number) => (up: number) => depth + 0.026 * Math.max(0, up);
    const flat = (depth: number) => () => depth;
    trim.sheet(finishes.darkVinyl, [outline(0.014, flat(-0.12)), outline(0.014, flat(-0.05)), outline(0.014, lip(0.012)), outline(0.0125, lip(0.018)), outline(0.007, lip(0.0215)), outline(0.0015, lip(0.018)), outline(0, lip(0.012)), outline(0, flat(0.003)), outline(-0.002, flat(0))], { place });
    trim.box(finishes.plastic, [0, 0, -0.004], [0.3, 0.128, 0.006], { place });
    dial(trim, -spread, dialScale.redRpm / dialScale.topRpm, place);
    dial(trim, spread, 2, place);
    // Unlit warning lamps between them.
    for (const [i, finish] of [finishes.red, finishes.amber, finishes.plastic].entries())
    {
        trim.add(new CylinderGeometry(0.0042, 0.0046, 0.004, 16).rotateX(Math.PI / 2).translate(0, 0.024 - i * 0.02, 0.0005), { ...finish, roughness: 0.35 }, place);
    }

    const hand = parts();
    hand.add(new BoxGeometry(0.0026, 0.058, 0.0016).translate(0, 0.017, 0), 0xd9481f);
    hand.add(new CylinderGeometry(0.0075, 0.0085, 0.005, 24).rotateX(Math.PI / 2).translate(0, 0, 0.001), 0x1c1e1d);
    const tach = hand.mesh(new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 }));
    tach.castShadow = false;
    const speed = tach.clone();
    tach.name = "Tachometer";
    speed.name = "Speedometer";
    tach.position.set(-spread, 0, 0.005);
    speed.position.set(spread, 0, 0.005);
    // One shallow dome over each dial.
    const bend = 0.36;
    const dome = new SphereGeometry(radius / Math.sin(bend), 32, 6, 0, 2 * Math.PI, 0, bend).rotateX(Math.PI / 2).translate(0, 0, 0.0125 - radius / Math.tan(bend));
    const glass = parts();
    glass.add(dome.clone().translate(-spread, 0, 0), 0xffffff);
    glass.add(dome.translate(spread, 0, 0), 0xffffff);
    const panes: Mesh = glass.mesh(dialGlass(light));
    panes.name = "Dial glass";
    panes.castShadow = false;
    cluster.add(tach, speed, panes);
    return {
        cluster,
        update: (state: DrivingFrame) =>
        {
            tach.rotation.z = angle(state.rpm / dialScale.topRpm);
            speed.rotation.z = angle(state.speed * 3.6 / dialScale.topSpeed);
        },
    };
}
