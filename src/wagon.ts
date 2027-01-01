import { attribute, cameraPosition, color, float, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, reflect, smoothstep, vec3 } from "three/tsl";
import { BoxGeometry, Group, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry } from "three/webgpu";

import { wagon } from "./car.ts";
import type { Daylight } from "./daylight.ts";
import { daylights } from "./daylight.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { reflectedLight, treesAway } from "./reflected-light.ts";
import { contactShade, roadWheel } from "./running-gear.ts";
import { parts } from "./vehicle-parts.ts";
import { frontHeight, wagonPanels } from "./wagon-body.ts";
import { wagonCockpit } from "./wagon-cockpit.ts";
import { wagonGlass } from "./wagon-glass.ts";
import { clearCoat } from "./wagon-paint.ts";
import { wagonSnow } from "./wagon-snow.ts";

// Original forestry wagon. Dimensions in docs/UTILITY-4X4.md use the collision box centre.
const spruce = 0x566659;
const edge = 0x435348;
const seal = 0x171c1b;
const steel = 0x414644;
const alloy = 0x999a8e;
const paint = 0.37;
const front = wagon.axleMidpoint - wagon.wheelbase / 2;
const rear = front + wagon.wheelbase;
type Parts = ReturnType<typeof parts>;

function shellMaterial(seed: number, coated: boolean, light: ReflectedLight)
{
    const finish = attribute("finish", "float");
    const p = positionLocal;
    const grain = mx_noise_float(p.mul(95).add(seed % 251));
    const streak = mx_noise_float(p.mul(vec3(6, 21, 6)));
    const low = smoothstep(-0.66, -0.15, p.y.add(streak.mul(0.09))).oneMinus();
    const film = smoothstep(2.16, 2.24, p.z).mul(smoothstep(-0.1, 0.24, p.y).oneMinus()).mul(0.23);
    const dust = low.add(film).mul(grain.mul(0.36).add(streak.mul(0.13)).add(0.24)).clamp(0, 0.57);
    const enamel = smoothstep(0.4, 0.6, finish).oneMinus();
    // Lamps are smoother than any painted panel and keep their plain sheen.
    const painted = enamel.mul(smoothstep(0.29, 0.36, finish));
    const coating = coated ? clearCoat(painted, dust, light) : undefined;
    const material = coating?.material ?? new MeshStandardNodeMaterial();
    material.colorNode = mix(attribute("color", "vec3"), color(0xa08c72), dust.mul(enamel));
    // Under the coat, the enamel itself scatters the sun more widely.
    material.roughnessNode = finish.add(dust.mul(enamel)).add(coating ? painted.mul(0.16) : 0).min(1);
    const view = cameraPosition.sub(positionWorld).normalize();
    const grazing = normalWorld.dot(view).clamp(0, 1).oneMinus().pow(4);
    const reflection = reflect(view.negate(), normalWorld);
    const sky = smoothstep(-0.4, 0.45, reflection.y).mul(0.045);
    const sheen = light.zenith.mul(grazing.mul(0.13).add(sky).add(0.012));
    material.emissiveNode = coating ? sheen.mul(enamel.sub(painted)).add(coating.gleam) : sheen.mul(enamel);
    return material;
}

// Single outward faces leave the view from the seat clear. The reflected horizon
// moves across each pane as the walker passes it.
function glazing(light: ReflectedLight)
{
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const view = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(view, normalWorld);
    const treeLine = mx_noise_float(ray.xz.mul(24)).mul(0.14);
    const sky = smoothstep(-0.36, 0.31, ray.y.add(treeLine));
    const grazing = normalWorld.dot(view.negate()).clamp(0, 1).oneMinus().pow(3);
    const tint = attribute("finish", "float");
    material.colorNode = mix(light.veiled(color(0x243330).rgb, ray, float(treesAway)), light.openSky(light.zenith, ray), sky.mul(0.64).add(grazing.mul(0.24)));
    material.opacityNode = tint.add(grazing.mul(0.5)).min(0.92);
    return material;
}

// Dark filler closes what the gaps between the curved panels would reveal.
function sculptedPanels({ box, add }: Parts)
{
    const { bonnet, quarters } = wagonPanels();
    for (const { skin, recess } of [bonnet, ...quarters.map(({ wing }) => wing)])
    {
        add(skin, spruce, paint);
        add(recess, seal, 0.86);
    }
    for (const { liner } of quarters) {add(liner, seal, 0.86);}
    box(seal, 0, 0.123, -1.0125, 1.94, 0.09, 0.008);
    for (const side of [-1, 1])
    {
        box(seal, side * 0.89, 0.025, -1.6165, 0.24, 0.05, 1.211);
        // Behind the seam at the nose, a few millimetres under the skin. Painted, so the seam looks no bolder than the door's.
        box(edge, side * 0.975, -0.197, -2.2205, 0.16, 0.494, 0.012, 0, paint);
        // Below the corner post, between the rear opening and the bumper.
        box(seal, side * 0.98, -0.4975, 2.124, 0.15, 0.136, 0.05);
    }
}

function chassis(panels: Parts, sculpted: boolean)
{
    const { box, add } = panels;
    box(seal, 0, -0.56, 0, 0.99, 0.42, 4.44, 0.07);
    box(steel, 0, -0.42, -0.05, 2.01, 0.45, 2.21, 0.03);
    if (sculpted) {sculptedPanels(panels);}
    else
    {
        box(edge, 0, 0.035, -1.57, 2.13, 0.099, 1.36, 0.032, paint);
        box(spruce, 0, 0.102, -1.56, 1.68, 0.09, 1.29, 0.036, paint, -0.042);
    }
    box(steel, 0, -0.21, -1.56, 1.03, 0.56, 1.34);
    // Keep the floor above the curved liners.
    box(steel, 0, sculpted ? 0.012 : 0.002, 1.61, 2.06, 0.032, 1.18);
    box(seal, 0, 0.021, 1.615, 1.84, 0.016, 1.17);
    box(seal, 0, -0.194, -2.218, 2.06, 0.494, 0.012);
    for (const side of [-1, 1])
    {
        box(seal, side * 0.87, -0.134, 2.1, 0.33, 0.56, 0.016);
        box(steel, side * 0.43, -0.61, 0, 0.13, 0.26, 4.48);
        box(steel, side * 1.02, -0.64, -0.05, 0.14, 0.085, 2.16, 0.028);
        for (const axle of [front, rear])
        {
            // A splayed return over each opening. Its inner edge clears the
            // combined lock and compression envelope even at intermediate angles.
            const returnPanel = (x: number, depth: number, tint: number) =>
            {
                const finish = tint === seal ? 0.86 : paint;
                box(tint, side * x, 0.03, axle, depth, 0.084, 1.14, 0, finish);
                for (const end of [-1, 1])
                {
                    const wing = new BoxGeometry(depth, 0.278, 0.04);
                    const points = wing.getAttribute("position");
                    for (let i = 0; i < points.count; i++)
                    {
                        if (points.getY(i) > 0 && points.getZ(i) * end < 0) {points.setZ(i, -end * 0.19);}
                    }
                    wing.computeVertexNormals();
                    add(wing.translate(side * x, -0.151, axle + end * 0.55), tint, finish);
                    box(tint, side * x, -0.43, axle + end * 0.55, depth, 0.28, 0.04, 0, finish);
                }
            };
            if (!sculpted)
            {
                returnPanel(0.78, 0.51, seal);
                returnPanel(1.055, 0.07, spruce);
            }
            box(seal, side * 0.51, -0.335, axle, 0.03, 0.69, 1.12);
            box(seal, side * 0.89, -0.64, axle + 0.55, 0.345, 0.29, 0.022);
        }
    }
}

function nose({ box }: Parts, sculpted: boolean)
{
    box(spruce, 0, -0.19, -2.265, 2.12, 0.53, 0.09, 0.019, paint);
    box(steel, 0, -0.525, -2.285, 2.18, 0.18, 0.13, 0.02);
    for (const y of [-0.074, -0.264])
    {
        box(seal, 0, y, -2.309, 1.19, 0.15, 0.028, 0.012);
        for (let i = -16; i <= 16; i++) {box(steel, i * 0.035, y, -2.324, 0.007, 0.127, 0.005);}
        for (const dy of [-0.04, 0, 0.04]) {box(steel, 0, y + dy, -2.326, 1.16, 0.006, 0.006);}
    }
    for (const side of [-1, 1])
    {
        box(seal, side * 0.819, -0.155, -2.31, 0.385, 0.255, 0.036, 0.018);
        box(alloy, side * 0.798, -0.15, -2.324, 0.29, 0.2, 0.022, 0.012);
        box(0xe4e2cb, side * 0.798, -0.15, -2.334, 0.25, 0.16, 0.019, 0.009, 0.21);
        box(0xd88431, side * 0.978, -0.15, -2.33, 0.051, 0.17, 0.025, 0.008, 0.28);
        const lift = sculpted ? frontHeight(0.874, -1.989) - 0.0845 : 0;
        box(seal, side * 0.874, 0.086 + lift, -1.989, 0.047, 0.039, 0.135, 0.008);
        // The plain bonnet covers these vents. The curved one dips below them.
        if (sculpted) {continue;}
        box(steel, side * 0.61, 0.151, -1.076, 0.26, 0.013, 0.15);
        for (let i = 0; i < 6; i++) {box(seal, side * 0.61, 0.16, -1.13 + i * 0.021, 0.232, 0.009, 0.011);}
    }
}

function doorSeal(box: Parts["box"], side: number, sculpted: boolean)
{
    if (!sculpted)
    {
        box(seal, side * 0.981, -0.201, -0.05, 0.092, 0.80, 2.22);
        return;
    }
    // Keep its front end under the curved wing.
    box(seal, side * 0.981, -0.201, 0.03, 0.092, 0.80, 2.06);
    box(seal, side * 0.9885, -0.228, -1.08, 0.107, 0.746, 0.16);
}

function doors(box: Parts["box"], side: number)
{
    for (const [start, end] of [[-1.124, 0.025], [0.039, 1.023]] as const)
    {
        const z = (start + end) / 2;
        const size = end - start;
        box(spruce, side * 1.029, -0.209, z, 0.079, 0.739, size, 0.019, paint);
        box(edge, side * 1.069, -0.365, z, 0.009, 0.027, size - 0.065, 0.004, paint);
        box(seal, side * 1.069, 0.001, end - 0.163, 0.022, 0.079, 0.217, 0.011);
        box(steel, side * 1.086, 0.014, end - 0.163, 0.026, 0.032, 0.161, 0.007);
        for (const y of [-0.424, 0.009])
        {
            box(edge, side * 1.073, y, start + 0.04, 0.016, 0.062, 0.116, 0.005, paint);
            box(steel, side * 1.081, y, start, 0.021, 0.084, 0.023, 0.006);
        }
    }
}

function cabin({ box }: Parts, panes: Parts, sculpted: boolean)
{
    box(spruce, 0, 0.698, 0.747, 2.04, 0.104, 3.08, 0.049, paint);
    for (let i = -3; i <= 3; i++)
    {
        box(spruce, i * 0.249, 0.749, 0.838, 0.088, 0.042, 2.556, 0.02, paint);
    }
    box(seal, 0, 0.648, 0.747, 1.94, 0.03, 3.02, 0.014);
    box(steel, 0, -0.048, -0.895, 1.96, 0.43, 0.23, 0.04);
    box(steel, 0, -0.14, 0.53, 0.69, 0.36, 2.74, 0.055);
    box(seal, 0, 0.167, -0.939, 1.94, 0.038, 0.068);
    box(seal, 0, 0.643, -0.763, 1.94, 0.036, 0.07);
    panes.add(new PlaneGeometry(1.93, 0.51).rotateY(Math.PI).rotateX(0.35).translate(0, 0.405, -0.851), 0xffffff, 0.27);
    for (const side of [-1, 1])
    {
        const x = side * 0.963;
        box(spruce, x, 0.405, -0.851, 0.108, 0.55, 0.113, 0.018, paint, 0.35);
        box(edge, x, 0.385, -0.889, 0.12, 0.52, 0.039, 0.01, paint, 0.35);
        box(edge, x, 0.651, 0.735, 0.14, 0.049, 3.08, 0.009, paint);
        doorSeal(box, side, sculpted);
        box(spruce, side * 1.006, 0.112, 0.653, 0.107, 0.109, 3.19, 0.018, paint);
        for (const z of [0.029, 1.06, 2.164])
        {
            box(spruce, x, 0.394, z, 0.119, 0.545, 0.134, 0.014, paint);
        }
        // Recessed side panes and the forward rake of the windscreen pillar.
        for (const [start, end] of [[-0.905, -0.031], [0.09, 1], [1.12, 2.105]] as const)
        {
            const z = (start + end) / 2;
            const size = end - start;
            const glass = new PlaneGeometry(size, 0.47);
            if (start < 0)
            {
                const points = glass.getAttribute("position");
                points.setX(side > 0 ? 1 : 0, side * (size / 2 - 0.175));
            }
            panes.add(glass.rotateY(side * Math.PI / 2).translate(x, 0.401, z), 0xffffff, start > 1 ? 0.57 : 0.32);
            for (const y of [0.177, 0.624]) {box(seal, x, y, z, 0.085, 0.034, size + 0.013);}
            for (const at of [start, end])
            {
                const slope = at < -0.8;
                box(seal, x, 0.4, at + (slope ? 0.086 : 0), 0.087, 0.47, 0.033, 0, 0.76, slope ? 0.35 : 0);
            }
        }
        doors(box, side);
        if (!sculpted) {box(spruce, side * 1.01, 0.115, 1.638, 0.12, 0.121, 1.18, 0.017, paint);}
        box(steel, side * 1.13, 0.204, -0.802, 0.27, 0.042, 0.054, 0.01);
        box(seal, side * 1.26, 0.307, -0.802, 0.188, 0.27, 0.078, 0.032);
        box(0x899899, side * 1.26, 0.309, -0.761, 0.152, 0.227, 0.009, 0.004, 0.2);
        for (const z of [-0.233, 0.73])
        {
            const seat = side * 0.65;
            box(0x615e55, seat, -0.248, z, 0.552, 0.128, 0.536, 0.055);
            box(0x756f63, seat, 0.069, z + 0.256, 0.542, 0.599, 0.155, 0.064, 0.91, 0.13);
            box(steel, seat, 0.393, z + 0.29, 0.21, 0.11, 0.043);
            box(0x706a60, seat, 0.482, z + 0.3, 0.33, 0.19, 0.17, 0.048);
        }
    }
}

function tail({ box }: Parts, panes: Parts)
{
    box(steel, 0, -0.529, 2.246, 2.18, 0.146, 0.208, 0.019);
    box(seal, 0, -0.45, 2.292, 1.55, 0.024, 0.113, 0.008);
    box(seal, 0, 0.407, 2.204, 0.03, 0.53, 0.079);
    box(seal, 0, -0.13, 2.179, 1.79, 0.59, 0.079);
    for (const side of [-1, 1])
    {
        const x = side * 0.442;
        box(spruce, x, -0.13, 2.219, 0.868, 0.595, 0.08, 0.023, paint);
        box(edge, x, -0.281, 2.258, 0.762, 0.027, 0.014, 0.006, paint);
        box(spruce, side * 0.974, -0.135, 2.184, 0.194, 0.62, 0.15, 0.021, paint);
        box(seal, side * 0.975, -0.119, 2.259, 0.156, 0.405, 0.037, 0.015);
        for (const [y, tint] of [[0.008, 0xeb8028], [-0.112, 0xad1714], [-0.242, 0xdddac9]] as const)
        {
            box(tint, side * 0.975, y, 2.278, 0.127, 0.106, 0.039, 0.011, 0.24);
        }
        for (const y of [-0.343, 0.103]) {box(steel, side * 0.858, y, 2.271, 0.127, 0.056, 0.039, 0.009);}
        for (const pillar of [0.038, 0.862]) {box(spruce, side * pillar, 0.407, 2.209, 0.063, 0.518, 0.097, 0.011, paint);}
        for (const y of [0.172, 0.625]) {box(seal, x, y, 2.209, 0.814, 0.038, 0.069);}
        for (const pillar of [0.083, 0.815]) {box(seal, side * pillar, 0.398, 2.209, 0.036, 0.433, 0.069);}
        panes.add(new PlaneGeometry(0.739, 0.45).translate(x, 0.402, 2.199), 0xffffff, 0.49);
        box(0xa41f16, side * 0.872, -0.53, 2.349, 0.15, 0.039, 0.008, 0.004);
    }
    box(seal, -0.144, -0.019, 2.27, 0.206, 0.079, 0.039, 0.014);
    box(alloy, -0.144, -0.005, 2.294, 0.165, 0.026, 0.016, 0.006);
    box(steel, 0.45, -0.682, 2.174, 0.101, 0.085, 0.31, 0.023);
    box(seal, 0.45, -0.682, 2.33, 0.079, 0.065, 0.01, 0.005);
}

/** Build the optional cockpit, shell and shared road wheel for the four hub pivots. `sculpted` swaps in the curved panels, `coated` the clear-coated paint, and the paint and glass mirror `daylight` until `reflect` changes it. */
export function createWagon(seed: number, cockpit: boolean, { sculpted = false, coated = false, daylight = daylights.overcast } = {})
{
    const light = reflectedLight(daylight);
    const body = new Group();
    const panels = parts();
    const panes = parts();
    chassis(panels, sculpted);
    nose(panels, sculpted);
    cabin(panels, panes, sculpted);
    if (!cockpit) {panels.box(seal, 0, 0.12, -0.83, 1.92, 0.086, 0.32, 0.036);}
    tail(panels, panes);
    const cabinDetail = cockpit ? wagonCockpit(light) : undefined;
    const windows = panes.mesh(glazing(light));
    windows.castShadow = false;
    const finish = shellMaterial(seed, coated, light);
    const glass = wagonGlass(finish, light, seed, { black: seal, steel });
    body.add(panels.mesh(finish), windows, glass.group);
    if (cabinDetail) {body.add(cabinDetail.interior);}
    return {
        body,
        reflect: (next: Daylight) =>
        {
            light.set(next);
            glass.setLight(next);
        },
        glass: glass.attach,
        snow: wagonSnow(finish),
        update: cabinDetail?.update,
        wheel: roadWheel(wagon.radius, wagon.tyreWidth),
        contacts: (material: MeshStandardNodeMaterial) => contactShade(material, wagon.radius, wagon.width, wagon.length),
    };
}
