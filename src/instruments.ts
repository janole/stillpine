import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SRGBColorSpace } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import { gearLabel } from "./vehicle.ts";
import { parts } from "./vehicle-parts.ts";

// The printed graduations and the needles share the same 240° sweep, measured
// counterclockwise from twelve o'clock. Only the small gear window needs repainting.
function angle(fraction: number)
{
    return (1 - 2 * Math.min(1, Math.max(0, fraction))) * 2 * Math.PI / 3;
}

function plate(width: number, height: number)
{
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    if (!pen) {throw new Error("Cannot draw the instrument faces.");}
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const material = new MeshBasicNodeMaterial({ map, toneMapped: false });
    const face = new Mesh(new PlaneGeometry(width / 3000, height / 3000), material);
    return { pen, face, map };
}

function dial(pen: CanvasRenderingContext2D, x: number, step: number, unit: string)
{
    pen.save();
    pen.translate(x, 225);
    for (const [radius, colour] of [[221, "#101312"], [213, "#858477"], [207, "#333937"], [196, "#101515"]] as const)
    {
        pen.fillStyle = colour;
        pen.beginPath();
        pen.arc(0, 0, radius, 0, 2 * Math.PI);
        pen.fill();
    }
    const ink = "#f4efda";
    for (let i = 0; i <= 24; i++)
    {
        const a = angle(i / 24);
        pen.save();
        pen.rotate(-a);
        pen.fillStyle = step === 1 && i >= 22 ? "#ff6642" : ink;
        if (i % 4 === 0) {pen.fillRect(-6, -188, 12, 31);}
        else {pen.fillRect(-3, -188, 6, 16);}
        pen.restore();
        if (i % 4 === 0)
        {
            pen.fillStyle = ink;
            pen.font = "bold 40px sans-serif";
            pen.fillText(String(i / 4 * step), -124 * Math.sin(a), -124 * Math.cos(a));
        }
    }
    pen.font = "bold 30px sans-serif";
    pen.fillText(unit, 0, 120);
    pen.restore();
}

/** Physical twin gauges with speed in km/h and engine speed in thousands of rpm. */
export function instruments()
{
    const cluster = new Group();
    const panel = plate(1080, 450);
    panel.pen.fillStyle = "#222623";
    panel.pen.fillRect(0, 0, 1080, 450);
    dial(panel.pen, 240, 1, "rpm × 1000");
    dial(panel.pen, 840, 20, "km/h");
    const gear = plate(180, 216);
    let lastGear: number | undefined;
    const hand = parts();
    hand.add(new BoxGeometry(0.004, 0.071, 0.002).translate(0, 0.023, 0), 0xff5926);
    hand.add(new CylinderGeometry(0.009, 0.009, 0.004, 24).rotateX(Math.PI / 2).translate(0, 0, 0.002), 0x585952);
    const tach = hand.mesh(new MeshBasicNodeMaterial({ vertexColors: true, toneMapped: false }));
    tach.castShadow = false;
    const speed = tach.clone();
    tach.name = "Tachometer";
    speed.name = "Speedometer";
    gear.face.name = "Gear";
    tach.position.set(-0.1, 0, 0.003);
    speed.position.set(0.1, 0, 0.003);
    cluster.add(panel.face, tach, speed);
    const update = (state: DrivingFrame) =>
    {
        tach.rotation.z = angle(state.rpm / 6000);
        speed.rotation.z = angle(state.speed * 3.6 / 120);
        if (state.gear === lastGear) {return;}
        lastGear = state.gear;
        gear.pen.fillStyle = "#0e120e";
        gear.pen.fillRect(0, 0, 180, 216);
        gear.pen.font = "bold 36px sans-serif";
        gear.pen.fillStyle = "#d1d1b9";
        gear.pen.fillText("GEAR", 90, 34);
        gear.pen.font = "bold 140px monospace";
        gear.pen.fillStyle = "#ffc265";
        gear.pen.fillText(gearLabel(lastGear), 90, 142);
        gear.map.needsUpdate = true;
    };
    return { cluster, indicator: gear.face, update };
}
