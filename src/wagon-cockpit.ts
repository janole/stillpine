import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { attribute, mx_noise_float, positionLocal } from "three/tsl";
import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, SRGBColorSpace, Vector2 } from "three/webgpu";

import { wagon } from "./car.ts";
import type { DashMap } from "./dash-map.ts";
import type { DrivingFrame } from "./driving.ts";
import { instruments } from "./instruments.ts";
import { parts } from "./vehicle-parts.ts";

// Hand-built cabin around the outboard eye. Keep the centre tunnel broad
// and the instrument hood below the line from the eye to the bonnet.
const rubber = 0x353734;
const vinyl = 0x55584e;
const satin = 0x868579;
const driver = wagon.eye[0];

function trim({ box, add }: ReturnType<typeof parts>)
{
    box(0x756f63, 0, 0.633, 0.72, 1.86, 0.021, 2.9, 0.01);
    for (const side of [-1, 1])
    {
        // Centre the visor on the sightline. An inboard one reads as a turned cabin.
        const visor = side * driver;
        box(vinyl, visor, 0.609, -0.622, 0.45, 0.031, 0.174, 0.014);
        box(rubber, visor, 0.592, -0.678, 0.39, 0.004, 0.006);
        for (const end of [-0.178, 0.178])
        {
            box(satin, visor + end, 0.605, -0.709, 0.035, 0.029, 0.035, 0.006);
        }
        const x = side * 0.918;
        box(vinyl, x, 0.155, -0.46, 0.077, 0.095, 0.9, 0.018);
        box(vinyl, x, 0.399, -0.813, 0.075, 0.484, 0.074, 0.016, 0.8, 0.35);
        for (const y of [0.252, 0.559])
        {
            add(new CylinderGeometry(0.009, 0.009, 0.007, 10).rotateX(Math.PI / 2 + 0.35).translate(x, y, -0.774 + (y - 0.399) * 0.365), satin);
        }
        for (const z of [-0.44, 0.548])
        {
            box(0x655f53, x, 0.038, z, 0.048, 0.225, 0.78, 0.019);
            box(rubber, x * 0.96, 0.042, z, 0.067, 0.054, 0.42, 0.02);
            box(rubber, x * 0.974, 0.118, z - 0.115, 0.025, 0.054, 0.168, 0.01);
            box(satin, x * 0.963, 0.118, z - 0.12, 0.018, 0.019, 0.115, 0.007);
        }
    }
    box(vinyl, 0, 0.054, -0.308, 0.68, 0.078, 0.837, 0.022);
    box(rubber, 0, 0.092, -0.349, 0.57, 0.01, 0.547, 0.004);
    for (let i = -7; i <= 7; i++) {box(0x333630, i * 0.035, 0.098, -0.349, 0.009, 0.005, 0.502);}
    box(vinyl, 0, 0.073, -0.754, 0.681, 0.242, 0.235, 0.026);
    box(rubber, 0, 0.106, -0.637, 0.624, 0.126, 0.026, 0.009);
    for (const x of [-0.206, 0.206])
    {
        for (let i = -2; i <= 2; i++) {box(vinyl, x, 0.105 + i * 0.021, -0.62, 0.166, 0.009, 0.021, 0.003);}
        box(satin, x, 0.105, -0.606, 0.039, 0.012, 0.015, 0.003);
    }
    for (const x of [-0.068, 0, 0.068])
    {
        add(new CylinderGeometry(0.028, 0.028, 0.041, 24).rotateX(Math.PI / 2).translate(x, 0.109, -0.612), vinyl);
        box(satin, x, 0.124, -0.59, 0.004, 0.015, 0.005);
    }
    box(rubber, -0.155, 0.108, -0.398, 0.099, 0.044, 0.176, 0.015);
    box(satin, -0.155, 0.154, -0.391, 0.019, 0.099, 0.019, 0.006, 0.7, 0.25);
    box(rubber, -0.155, 0.203, -0.374, 0.081, 0.052, 0.05, 0.018);
}

function steeringWheel(material: MeshStandardNodeMaterial)
{
    const { add, box, mesh } = parts();
    const rim = (radius: number, arc: number, segments: number) =>
    {
        const profile = Array.from({ length: 17 }, (_, i) =>
        {
            const a = i * Math.PI / 8;
            return new Vector2(0.185 + radius * Math.cos(a), radius * Math.sin(a));
        });
        return new LatheGeometry(profile, segments, -arc / 2, arc).rotateX(-Math.PI / 2);
    };
    add(rim(0.017, 2 * Math.PI, 96), rubber);
    add(rim(0.0177, 0.083, 6), 0xd7ac69);
    for (const angle of [-0.19, Math.PI + 0.19, -Math.PI / 2])
    {
        add(new BoxGeometry(0.148, 0.019, 0.018).translate(0.11, 0, 0).rotateZ(angle), rubber);
        add(new BoxGeometry(0.096, 0.008, 0.002).translate(0.106, 0, 0.01).rotateZ(angle), satin);
    }
    box(rubber, 0, 0, 0.007, 0.126, 0.088, 0.049, 0.024);
    box(vinyl, 0, 0, 0.027, 0.098, 0.069, 0.019, 0.009);
    return mesh(material);
}

// A little diffuse bounce from the upholstery keeps dark controls legible under the roof.
function cabinMaterial()
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.81 });
    const vinylColour = attribute("color", "vec3");
    material.colorNode = vinylColour.mul(mx_noise_float(positionLocal.mul(310)).mul(0.18).add(1));
    material.emissiveNode = vinylColour.mul(0.34);
    return material;
}

// A tablet on the dash between the rim and the gear window, below the line to the
// bonnet's far edge and inside a 4:3 view. Dimmed so it sits with the printed dials.
function mapScreen(map: DashMap, panels: ReturnType<typeof parts>)
{
    const width = 0.168;
    const height = width * map.canvas.height / map.canvas.width;
    const texture = new CanvasTexture(map.canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicNodeMaterial({ map: texture, color: 0xc4c4c0, toneMapped: false }));
    face.name = "Map";
    face.position.set(-0.322, 0.26, -0.8);
    face.rotation.set(-0.27, -0.45, 0, "YXZ");
    const place = (geometry: BoxGeometry | RoundedBoxGeometry) => geometry.applyQuaternion(face.quaternion).translate(...face.position.toArray());
    panels.add(place(new RoundedBoxGeometry(width + 0.018, height + 0.018, 0.02, 2, 0.007).translate(0, 0, -0.0105)), rubber);
    panels.add(place(new BoxGeometry(0.05, 0.11, 0.03).translate(0, -0.05, -0.034)), vinyl);
    return {
        face,
        update: (state: DrivingFrame) => { if (map.refresh(state)) {texture.needsUpdate = true;} },
    };
}

/** Attach the live instruments, an optional map screen and inclined steering column to the rigid body. */
export function wagonCockpit(map?: DashMap)
{
    const panels = parts();
    trim(panels);
    const interior = new Group();
    const { cluster, indicator, update } = instruments();
    cluster.position.set(driver, 0.149, -0.751);
    cluster.rotation.x = -0.46;
    panels.box(rubber, driver, 0.15, -0.888, 0.418, 0.182, 0.174, 0.029);
    panels.box(vinyl, driver, 0.136, -0.778, 0.403, 0.185, 0.05, 0.017, 0.77, -0.46);
    for (const x of [-0.188, 0.188])
    {
        for (const y of [-0.067, 0.067])
        {
            panels.add(new CylinderGeometry(0.005, 0.005, 0.004, 8).rotateX(Math.PI / 2)
                .translate(x, y, 0).rotateX(cluster.rotation.x).translate(...cluster.position.toArray()), satin);
        }
    }
    // Keep the gear outside the sweep of the spokes, facing the driver.
    indicator.position.set(-0.302, 0.209, -0.606);
    indicator.rotation.set(-0.37, -0.67, 0, "YXZ");
    panels.add(new BoxGeometry(0.081, 0.096, 0.086).translate(0, 0, -0.044)
        .applyQuaternion(indicator.quaternion).translate(...indicator.position.toArray()), rubber);
    const screen = map ? mapScreen(map, panels) : undefined;
    if (screen) {interior.add(screen.face);}
    const material = cabinMaterial();
    const wheel = steeringWheel(material);
    wheel.name = "Steering wheel";
    const column = new Group();
    column.position.set(driver, 0.163, -0.535);
    column.rotation.x = -0.46;
    panels.add(new CylinderGeometry(0.042, 0.052, 0.286, 32).rotateX(Math.PI / 2 - 0.46).translate(driver, 0.1, -0.663), rubber);
    column.add(wheel);
    interior.add(panels.mesh(material), column, cluster, indicator);
    return {
        interior,
        update: (state: DrivingFrame) =>
        {
            // Three turns lock to lock. Jolt's right turn is negative about Y.
            wheel.rotation.z = (state.wheels[0]?.steer ?? 0) * 3 * Math.PI / wagon.lock;
            update(state);
            screen?.update(state);
        },
    };
}
