import { BoxGeometry, BufferGeometry, EdgesGeometry, Group, Line, LineBasicNodeMaterial, LineSegments, Vector3 } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import type { Layer } from "./layer.ts";
import type { Settings } from "./settings.ts";
import { gearLabel, vehicles } from "./vehicle.ts";
import type { createWagon } from "./wagon.ts";
import { allGear, lightlyUsed, spruce } from "./wagon-look.ts";

type Wagon = ReturnType<typeof createWagon>;

/** Metres the drawn tyres sink into the ground. The physics rolls them on top, often a few millimetres clear of the drawn ground. */
const pressed = { firm: 0.025, soft: 0.06 };
/** Seconds in which a tyre settles to most of its depth on new ground. */
const settling = 0.08;

// Keep the lines above the paint when inspecting the swept tyre envelope.
function outline(kind: DrivingFrame["kind"], hubs: Group[])
{
    const { width, height, length, radius, tyreWidth } = vehicles[kind];
    const box = new BoxGeometry(width, height, length);
    const body = new LineSegments(new EdgesGeometry(box), new LineBasicNodeMaterial({ color: 0xffc662, toneMapped: false, depthTest: false, transparent: true }));
    box.dispose();
    const tyre = new LineBasicNodeMaterial({ color: 0x8cfff3, toneMapped: false, depthTest: false, transparent: true });
    const circle = new BufferGeometry().setFromPoints(Array.from({ length: 25 }, (_, i) =>
    {
        const angle = i * Math.PI / 12;
        return new Vector3(0, radius * Math.sin(angle), radius * Math.cos(angle));
    }));
    const rims: Line[] = [];
    for (const hub of hubs)
    {
        for (const side of [-1, 1])
        {
            const rim = new Line(circle, tyre);
            rim.position.x = side * tyreWidth / 2;
            hub.add(rim);
            rims.push(rim);
        }
    }
    const tracks = kind === "tracked" ? hubs.slice(0, 2).map(() =>
    {
        const line = new LineSegments(new BufferGeometry().setFromPoints(Array.from({ length: 4 }, () => new Vector3())), tyre);
        line.frustumCulled = false;
        body.add(line);
        return line;
    }) : [];
    const update = (visible: boolean) =>
    {
        body.visible = visible;
        for (const rim of rims) {rim.visible = visible;}
        tracks.forEach(({ geometry }, side) =>
        {
            const front = hubs[side]?.position;
            const rear = hubs[side + 2]?.position;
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
    return { body, update };
}

function telemetry(state: DrivingFrame)
{
    const gear = gearLabel(state.gear);
    const rows = state.wheels.map(w =>
        w.label + (1000 * w.travel).toFixed().padStart(5) + "mm" + String(Math.round(100 * w.slip)).padStart(6) + "%  " + w.surface);
    return [
        state.kind.toUpperCase() + "  /  " + state.camera + (state.scripted ? "  /  replay" : ""),
        (3.6 * state.speed).toFixed(1) + " km/h  ·  Gear " + gear + "  ·  " + state.rpm.toFixed() + " rpm",
        "   Travel   Slip   Surface",
        ...rows,
    ].join("\n");
}

/** What the layer asks of a model. Only the 4×4 has glass and gathers snow and dirt. */
interface VehicleModel extends Pick<Wagon, "body" | "reflect" | "whiten" | "wheel" | "update" | "contacts">, Partial<Pick<Wagon, "glass" | "snow" | "dirt" | "press">> {}

async function loadModel(kind: DrivingFrame["kind"], settings: Settings): Promise<VehicleModel>
{
    if (kind === "quad") {return (await import("./quad.ts")).createQuad();}
    const finish = { sculpted: !settings.off.includes("bodywork"), shaped: !settings.off.includes("shape"), fitted: !settings.off.includes("parts"), coated: !settings.off.includes("paint"), detailed: !settings.off.includes("materials"), muddy: !settings.off.includes("mud"), lifelike: !settings.off.includes("lifelike") };
    const { createWagon } = await import("./wagon.ts");
    return createWagon({ paint: spruce, seed: settings.seed, dirt: lightlyUsed, trim: !settings.off.includes("trim"), gear: settings.off.includes("gear") ? [] : allGear.filter(name => !settings.off.includes(name)) }, !settings.off.includes("cockpit"), finish);
}

/**
 * Load only the requested model. A missing chunk leaves the tuning rig usable for a named vehicle.
 * The opening walk goes without one instead, and shows telemetry only with `?on=telemetry`.
 */
export async function createVehicleLayer(kind: DrivingFrame["kind"], settings: Settings, opening: boolean): Promise<Layer | undefined>
{
    const wantsModel = (kind === "offroad" || kind === "quad") && !settings.off.includes("model");
    const model = wantsModel ? await loadModel(kind, settings).catch((error: unknown) =>
    {
        console.warn(opening ? "Walking without the vehicle" : "Using vehicle outline", error);
        return undefined;
    }) : undefined;
    if (opening && wantsModel && !model) {return undefined;}
    const wantsTelemetry = !settings.off.includes("telemetry") && (!opening || settings.on.includes("telemetry"));
    return {
        name: "vehicle",
        add: context =>
        {
            const { scene, ground, conditions, terrain, snowCover } = context;
            const frame = new Group();
            const hubs = Array.from({ length: 4 }, () => new Group());
            frame.visible = false;
            frame.add(...hubs);
            const lines = !model || settings.on.includes("outline") ? outline(kind, hubs) : undefined;
            if (lines) {frame.add(lines.body);}
            if (model)
            {
                frame.add(model.body);
                conditions.follow(({ daylight }) => { model.reflect(daylight, !terrain.wooded); });
                hubs.forEach((hub, place) => { hub.add(model.wheel(place)); });
            }
            const glass = model?.glass?.(context);
            context.glass = glass?.state;
            const snow = model?.snow?.(context);
            context.vehicleSnow = snow?.state;
            const dirt = model?.dirt?.(context);
            context.vehicleDirt = dirt?.check;
            // A failed physics start must leave the ground untouched too.
            let shade: ((frame: Group, state: DrivingFrame) => void) | undefined;
            scene.add(frame);
            const display = wantsTelemetry ? document.createElement("pre") : undefined;
            if (display)
            {
                display.id = "telemetry";
                display.hidden = true;
                document.body.append(display);
            }
            const depths = hubs.map(() => 0);
            let last = -Infinity;
            return ({ vehicle, time }) =>
            {
                if (!vehicle) {return;}
                if (model && ground) {shade ??= model.contacts(ground.material);}
                frame.visible = true;
                frame.position.set(vehicle.x, vehicle.y, vehicle.z);
                frame.rotation.set(vehicle.pitch, vehicle.yaw, vehicle.roll, "YXZ");
                const passed = time - last;
                const settled = passed >= 0 && passed < 1 ? 1 - Math.exp(-passed / settling) : 1;
                last = time;
                vehicle.wheels.forEach(({ centre, steer, spin, surface }, index) =>
                {
                    const hub = hubs[index];
                    if (!hub) {return;}
                    hub.position.copy(centre);
                    if (model)
                    {
                        const depth = surface === "air" ? 0 : surface === "moss" || surface === "mud" ? pressed.soft : pressed.firm;
                        depths[index] = (depths[index] ?? 0) + (depth - (depths[index] ?? 0)) * settled;
                        hub.position.y -= depths[index] ?? 0;
                    }
                    // Jolt counts forward turns positive. Forward here is −Z.
                    hub.rotation.set(-spin, steer, 0, "YXZ");
                });
                model?.press?.(depths);
                model?.update?.(vehicle);
                model?.whiten(snowCover.level());
                glass?.update(vehicle, time);
                snow?.update(vehicle, time);
                dirt?.update(vehicle, time);
                lines?.update(!vehicle.occupied || vehicle.camera === "chase");
                shade?.(frame, vehicle);
                if (!display) {return;}
                display.hidden = !vehicle.occupied;
                if (vehicle.occupied)
                {
                    const text = telemetry(vehicle);
                    if (display.textContent !== text) {display.textContent = text;}
                }
            };
        },
    };
}
