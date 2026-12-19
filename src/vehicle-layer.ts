import { BoxGeometry, BufferGeometry, EdgesGeometry, Group, Line, LineBasicNodeMaterial, LineSegments, Vector3 } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import type { Layer } from "./layer.ts";
import { vehicles } from "./vehicle.ts";

// Debug lines share the interpolated chassis transform with the cameras. The cockpit
// hides the box so its top edges never cut across the driver's sightline.
function outline(kind: DrivingFrame["kind"])
{
    const { width, height, length, radius, tyreWidth } = vehicles[kind];
    const frame = new Group();
    const box = new BoxGeometry(width, height, length);
    const edges = new EdgesGeometry(box);
    box.dispose();
    const body = new LineBasicNodeMaterial({ color: 0xffc662, toneMapped: false });
    frame.add(new LineSegments(edges, body));
    const tyre = new LineBasicNodeMaterial({ color: 0x8cfff3, toneMapped: false });
    const circle = new BufferGeometry().setFromPoints(Array.from({ length: 25 }, (_, i) =>
    {
        const angle = i * Math.PI / 12;
        return new Vector3(0, radius * Math.sin(angle), radius * Math.cos(angle));
    }));
    const wheels = Array.from({ length: 4 }, () =>
    {
        const axle = new Group();
        for (const side of [-1, 1])
        {
            const rim = new Line(circle, tyre);
            rim.position.x = side * tyreWidth / 2;
            axle.add(rim);
        }
        frame.add(axle);
        return axle;
    });
    const tracks = kind === "tracked" ? wheels.slice(0, 2).map(() =>
    {
        const line = new LineSegments(new BufferGeometry().setFromPoints(Array.from({ length: 4 }, () => new Vector3())), tyre);
        line.frustumCulled = false;
        frame.add(line);
        return line;
    }) : [];
    const update = (state: DrivingFrame) =>
    {
        frame.visible = !state.occupied || state.camera === "chase";
        frame.position.set(state.x, state.y, state.z);
        frame.rotation.set(state.pitch, state.yaw, state.roll, "YXZ");
        state.wheels.forEach(({ centre, steer }, index) =>
        {
            const wheel = wheels[index];
            if (!wheel) {return;}
            wheel.position.copy(centre);
            wheel.rotation.y = steer;
        });
        tracks.forEach(({ geometry }, side) =>
        {
            const front = wheels[side]?.position;
            const rear = wheels[side + 2]?.position;
            if (!front || !rear) {return;}
            const points = geometry.getAttribute("position");
            for (const i of [0, 1])
            {
                const offset = i === 0 ? radius : -radius;
                points.setXYZ(i * 2, front.x, front.y + offset, front.z);
                points.setXYZ(i * 2 + 1, rear.x, rear.y + offset, rear.z);
            }
            points.needsUpdate = true;
        });
    };
    return { frame, update };
}

function telemetry(state: DrivingFrame)
{
    const gear = state.gear === 0 ? "N" : String(state.gear);
    const rows = state.wheels.map(w =>
        w.label + (1000 * w.travel).toFixed().padStart(5) + "mm" + String(Math.round(100 * w.slip)).padStart(6) + "%  " + w.surface);
    return [
        state.kind.toUpperCase() + "  /  " + state.camera + (state.scripted ? "  /  replay" : ""),
        (3.6 * state.speed).toFixed(1) + " km/h  ·  Gear " + gear + "  ·  " + state.rpm.toFixed() + " rpm",
        "   Travel   Slip   Surface",
        ...rows,
    ].join("\n");
}

/** Draw the optional chassis and wheel contacts, with instruments only while driving. */
export const vehicleLayer: Layer = {
    name: "vehicle",
    add: ({ scene }) =>
    {
        const display = document.createElement("pre");
        display.id = "telemetry";
        display.hidden = true;
        document.body.append(display);
        let lines: ReturnType<typeof outline> | undefined;
        return ({ vehicle }) =>
        {
            if (!vehicle) {return;}
            if (!lines)
            {
                lines = outline(vehicle.kind);
                scene.add(lines.frame);
            }
            lines.update(vehicle);
            display.hidden = !vehicle.occupied;
            if (vehicle.occupied)
            {
                const text = telemetry(vehicle);
                if (display.textContent !== text) {display.textContent = text;}
            }
        };
    },
};
