import { attribute, cameraPosition, color, float, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, reflect, smoothstep, vec3 } from "three/tsl";
import { BoxGeometry, Group, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry } from "three/webgpu";

import { wagon } from "./car.ts";
import type { Daylight } from "./daylight.ts";
import { daylights } from "./daylight.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { reflectedLight, treesAway } from "./reflected-light.ts";
import { contactShade, roadWheel } from "./running-gear.ts";
import type { ShellParts, Swatch } from "./shell-parts.ts";
import { isSurface, shell, shellParts } from "./shell-parts.ts";
import { parts } from "./vehicle-parts.ts";
import { frontHeight, wagonPanels } from "./wagon-body.ts";
import { wagonCockpit } from "./wagon-cockpit.ts";
import { wagonGlass } from "./wagon-glass.ts";
import type { WagonLook } from "./wagon-look.ts";
import { carValues, dress, wornValues } from "./wagon-look.ts";
import { clearCoat } from "./wagon-paint.ts";
import { wagonSnow } from "./wagon-snow.ts";

// Original forestry wagon. Dimensions in docs/UTILITY-4X4.md use the collision box centre.
const front = wagon.axleMidpoint - wagon.wheelbase / 2;
const rear = front + wagon.wheelbase;
type Panes = ReturnType<typeof parts>;

function shellMaterial(coated: boolean, light: ReflectedLight)
{
    const finish = attribute("finish", "float");
    const p = positionLocal;
    const worn = wornValues();
    const grain = mx_noise_float(p.mul(95).add(worn.grain));
    const streak = mx_noise_float(p.mul(vec3(6, 21, 6)));
    const low = smoothstep(-0.66, -0.15, p.y.add(streak.mul(0.09))).oneMinus();
    const film = smoothstep(2.16, 2.24, p.z).mul(smoothstep(-0.1, 0.24, p.y).oneMinus()).mul(0.23);
    const dust = low.add(film).mul(grain.mul(0.36).add(streak.mul(0.13)).add(0.24)).clamp(0, 0.57);
    // Lamps keep their plain sheen under the clear coat of the panels beside them.
    const painted = isSurface("paint");
    const enamel = painted.add(isSurface("lamp"));
    const coating = coated ? clearCoat(painted, dust, light) : undefined;
    const material = coating?.material ?? new MeshStandardNodeMaterial();
    const tint = attribute("color", "vec3");
    material.colorNode = mix(mix(tint, tint.mul(worn.paint), painted), color(0xa08c72), dust.mul(enamel));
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
function sculptedPanels({ box, add }: ShellParts)
{
    const { bonnet, quarters } = wagonPanels();
    for (const { skin, recess } of [bonnet, ...quarters.map(({ wing }) => wing)])
    {
        add(skin, shell.paint);
        add(recess, shell.dark);
    }
    for (const { liner } of quarters) {add(liner, shell.dark);}
    box(shell.rubber, 0, 0.123, -1.0125, 1.94, 0.09, 0.008);
    for (const side of [-1, 1])
    {
        box(shell.rubber, side * 0.89, 0.025, -1.6165, 0.24, 0.05, 1.211);
        // Behind the seam at the nose, a few millimetres under the skin. Painted, so the seam looks no bolder than the door's.
        box(shell.edge, side * 0.975, -0.197, -2.2205, 0.16, 0.494, 0.012, 0);
        // Below the corner post, between the rear opening and the bumper.
        box(shell.rubber, side * 0.98, -0.4975, 2.124, 0.15, 0.136, 0.05);
    }
}

function chassis(panels: ShellParts, sculpted: boolean)
{
    const { box, add } = panels;
    box(shell.rubber, 0, -0.56, 0, 0.99, 0.42, 4.44, 0.07);
    box(shell.steel, 0, -0.42, -0.05, 2.01, 0.45, 2.21, 0.03);
    if (sculpted) {sculptedPanels(panels);}
    else
    {
        box(shell.edge, 0, 0.035, -1.57, 2.13, 0.099, 1.36, 0.032);
        box(shell.paint, 0, 0.102, -1.56, 1.68, 0.09, 1.29, 0.036, -0.042);
    }
    box(shell.steel, 0, -0.21, -1.56, 1.03, 0.56, 1.34);
    // Keep the floor above the curved liners.
    box(shell.steel, 0, sculpted ? 0.012 : 0.002, 1.61, 2.06, 0.032, 1.18);
    box(shell.rubber, 0, 0.021, 1.615, 1.84, 0.016, 1.17);
    box(shell.rubber, 0, -0.194, -2.218, 2.06, 0.494, 0.012);
    for (const side of [-1, 1])
    {
        box(shell.rubber, side * 0.87, -0.134, 2.1, 0.33, 0.56, 0.016);
        box(shell.steel, side * 0.43, -0.61, 0, 0.13, 0.26, 4.48);
        box(shell.steel, side * 1.02, -0.64, -0.05, 0.14, 0.085, 2.16, 0.028);
        for (const axle of [front, rear])
        {
            // A splayed return over each opening. Its inner edge clears the
            // combined lock and compression envelope even at intermediate angles.
            const returnPanel = (x: number, depth: number, made: Swatch) =>
            {
                box(made, side * x, 0.03, axle, depth, 0.084, 1.14);
                for (const end of [-1, 1])
                {
                    const wing = new BoxGeometry(depth, 0.278, 0.04);
                    const points = wing.getAttribute("position");
                    for (let i = 0; i < points.count; i++)
                    {
                        if (points.getY(i) > 0 && points.getZ(i) * end < 0) {points.setZ(i, -end * 0.19);}
                    }
                    wing.computeVertexNormals();
                    add(wing.translate(side * x, -0.151, axle + end * 0.55), made);
                    box(made, side * x, -0.43, axle + end * 0.55, depth, 0.28, 0.04);
                }
            };
            if (!sculpted)
            {
                returnPanel(0.78, 0.51, shell.dark);
                returnPanel(1.055, 0.07, shell.paint);
            }
            box(shell.rubber, side * 0.51, -0.335, axle, 0.03, 0.69, 1.12);
            box(shell.rubber, side * 0.89, -0.64, axle + 0.55, 0.345, 0.29, 0.022);
        }
    }
}

function nose({ box }: ShellParts, sculpted: boolean)
{
    box(shell.paint, 0, -0.19, -2.265, 2.12, 0.53, 0.09, 0.019);
    box(shell.steel, 0, -0.525, -2.285, 2.18, 0.18, 0.13, 0.02);
    for (const y of [-0.074, -0.264])
    {
        box(shell.rubber, 0, y, -2.309, 1.19, 0.15, 0.028, 0.012);
        for (let i = -16; i <= 16; i++) {box(shell.steel, i * 0.035, y, -2.324, 0.007, 0.127, 0.005);}
        for (const dy of [-0.04, 0, 0.04]) {box(shell.steel, 0, y + dy, -2.326, 1.16, 0.006, 0.006);}
    }
    for (const side of [-1, 1])
    {
        box(shell.rubber, side * 0.819, -0.155, -2.31, 0.385, 0.255, 0.036, 0.018);
        box(shell.alloy, side * 0.798, -0.15, -2.324, 0.29, 0.2, 0.022, 0.012);
        box(shell.headlamp, side * 0.798, -0.15, -2.334, 0.25, 0.16, 0.019, 0.009);
        box(shell.indicator, side * 0.978, -0.15, -2.33, 0.051, 0.17, 0.025, 0.008);
        const lift = sculpted ? frontHeight(0.874, -1.989) - 0.0845 : 0;
        box(shell.rubber, side * 0.874, 0.086 + lift, -1.989, 0.047, 0.039, 0.135, 0.008);
        // The plain bonnet covers these vents. The curved one dips below them.
        if (sculpted) {continue;}
        box(shell.steel, side * 0.61, 0.151, -1.076, 0.26, 0.013, 0.15);
        for (let i = 0; i < 6; i++) {box(shell.rubber, side * 0.61, 0.16, -1.13 + i * 0.021, 0.232, 0.009, 0.011);}
    }
}

function doorSeal(box: ShellParts["box"], side: number, sculpted: boolean)
{
    if (!sculpted)
    {
        box(shell.rubber, side * 0.981, -0.201, -0.05, 0.092, 0.80, 2.22);
        return;
    }
    // Keep its front end under the curved wing.
    box(shell.rubber, side * 0.981, -0.201, 0.03, 0.092, 0.80, 2.06);
    box(shell.rubber, side * 0.9885, -0.228, -1.08, 0.107, 0.746, 0.16);
}

function doors(box: ShellParts["box"], side: number)
{
    for (const [start, end] of [[-1.124, 0.025], [0.039, 1.023]] as const)
    {
        const z = (start + end) / 2;
        const size = end - start;
        box(shell.paint, side * 1.029, -0.209, z, 0.079, 0.739, size, 0.019);
        box(shell.edge, side * 1.069, -0.365, z, 0.009, 0.027, size - 0.065, 0.004);
        box(shell.rubber, side * 1.069, 0.001, end - 0.163, 0.022, 0.079, 0.217, 0.011);
        box(shell.steel, side * 1.086, 0.014, end - 0.163, 0.026, 0.032, 0.161, 0.007);
        for (const y of [-0.424, 0.009])
        {
            box(shell.edge, side * 1.073, y, start + 0.04, 0.016, 0.062, 0.116, 0.005);
            box(shell.steel, side * 1.081, y, start, 0.021, 0.084, 0.023, 0.006);
        }
    }
}

function cabin({ box }: ShellParts, panes: Panes, sculpted: boolean)
{
    box(shell.paint, 0, 0.698, 0.747, 2.04, 0.104, 3.08, 0.049);
    for (let i = -3; i <= 3; i++)
    {
        box(shell.paint, i * 0.249, 0.749, 0.838, 0.088, 0.042, 2.556, 0.02);
    }
    box(shell.rubber, 0, 0.648, 0.747, 1.94, 0.03, 3.02, 0.014);
    box(shell.steel, 0, -0.048, -0.895, 1.96, 0.43, 0.23, 0.04);
    box(shell.steel, 0, -0.14, 0.53, 0.69, 0.36, 2.74, 0.055);
    box(shell.rubber, 0, 0.167, -0.939, 1.94, 0.038, 0.068);
    box(shell.rubber, 0, 0.643, -0.763, 1.94, 0.036, 0.07);
    panes.add(new PlaneGeometry(1.93, 0.51).rotateY(Math.PI).rotateX(0.35).translate(0, 0.405, -0.851), 0xffffff, 0.27);
    for (const side of [-1, 1])
    {
        const x = side * 0.963;
        box(shell.paint, x, 0.405, -0.851, 0.108, 0.55, 0.113, 0.018, 0.35);
        box(shell.edge, x, 0.385, -0.889, 0.12, 0.52, 0.039, 0.01, 0.35);
        box(shell.edge, x, 0.651, 0.735, 0.14, 0.049, 3.08, 0.009);
        doorSeal(box, side, sculpted);
        box(shell.paint, side * 1.006, 0.112, 0.653, 0.107, 0.109, 3.19, 0.018);
        for (const z of [0.029, 1.06, 2.164])
        {
            box(shell.paint, x, 0.394, z, 0.119, 0.545, 0.134, 0.014);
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
            for (const y of [0.177, 0.624]) {box(shell.rubber, x, y, z, 0.085, 0.034, size + 0.013);}
            for (const at of [start, end])
            {
                const slope = at < -0.8;
                box(shell.rubber, x, 0.4, at + (slope ? 0.086 : 0), 0.087, 0.47, 0.033, 0, slope ? 0.35 : 0);
            }
        }
        doors(box, side);
        if (!sculpted) {box(shell.paint, side * 1.01, 0.115, 1.638, 0.12, 0.121, 1.18, 0.017);}
        box(shell.steel, side * 1.13, 0.204, -0.802, 0.27, 0.042, 0.054, 0.01);
        box(shell.rubber, side * 1.26, 0.307, -0.802, 0.188, 0.27, 0.078, 0.032);
        box(shell.mirror, side * 1.26, 0.309, -0.761, 0.152, 0.227, 0.009, 0.004);
        for (const z of [-0.233, 0.73])
        {
            const seat = side * 0.65;
            box(shell.cushion, seat, -0.248, z, 0.552, 0.128, 0.536, 0.055);
            box(shell.backrest, seat, 0.069, z + 0.256, 0.542, 0.599, 0.155, 0.064, 0.13);
            box(shell.steel, seat, 0.393, z + 0.29, 0.21, 0.11, 0.043);
            box(shell.headrest, seat, 0.482, z + 0.3, 0.33, 0.19, 0.17, 0.048);
        }
    }
}

function tail({ box }: ShellParts, panes: Panes)
{
    box(shell.steel, 0, -0.529, 2.246, 2.18, 0.146, 0.208, 0.019);
    box(shell.rubber, 0, -0.45, 2.292, 1.55, 0.024, 0.113, 0.008);
    box(shell.rubber, 0, 0.407, 2.204, 0.03, 0.53, 0.079);
    box(shell.rubber, 0, -0.13, 2.179, 1.79, 0.59, 0.079);
    for (const side of [-1, 1])
    {
        const x = side * 0.442;
        box(shell.paint, x, -0.13, 2.219, 0.868, 0.595, 0.08, 0.023);
        box(shell.edge, x, -0.281, 2.258, 0.762, 0.027, 0.014, 0.006);
        box(shell.paint, side * 0.974, -0.135, 2.184, 0.194, 0.62, 0.15, 0.021);
        box(shell.rubber, side * 0.975, -0.119, 2.259, 0.156, 0.405, 0.037, 0.015);
        for (const [y, made] of [[0.008, shell.rearIndicator], [-0.112, shell.tailLamp], [-0.242, shell.reversingLamp]] as const)
        {
            box(made, side * 0.975, y, 2.278, 0.127, 0.106, 0.039, 0.011);
        }
        for (const y of [-0.343, 0.103]) {box(shell.steel, side * 0.858, y, 2.271, 0.127, 0.056, 0.039, 0.009);}
        for (const pillar of [0.038, 0.862]) {box(shell.paint, side * pillar, 0.407, 2.209, 0.063, 0.518, 0.097, 0.011);}
        for (const y of [0.172, 0.625]) {box(shell.rubber, x, y, 2.209, 0.814, 0.038, 0.069);}
        for (const pillar of [0.083, 0.815]) {box(shell.rubber, side * pillar, 0.398, 2.209, 0.036, 0.433, 0.069);}
        panes.add(new PlaneGeometry(0.739, 0.45).translate(x, 0.402, 2.199), 0xffffff, 0.49);
        box(shell.reflector, side * 0.872, -0.53, 2.349, 0.15, 0.039, 0.008, 0.004);
    }
    box(shell.rubber, -0.144, -0.019, 2.27, 0.206, 0.079, 0.039, 0.014);
    box(shell.alloy, -0.144, -0.005, 2.294, 0.165, 0.026, 0.016, 0.006);
    box(shell.steel, 0.45, -0.682, 2.174, 0.101, 0.085, 0.31, 0.023);
    box(shell.rubber, 0.45, -0.682, 2.33, 0.079, 0.065, 0.01, 0.005);
}

/** How the 4×4 is built, the same for every car. `sculpted` swaps in the curved panels and `coated` the clear-coated paint. */
interface Build
{
    sculpted?: boolean;
    coated?: boolean;
    daylight?: Daylight;
}

/** What all 4×4s share: one geometry and one material per part. `car` adds another that differs only in its look. */
export function wagonModel(cockpit: boolean, { sculpted = false, coated = false, daylight = daylights.overcast }: Build = {})
{
    const light = reflectedLight(daylight);
    const panels = shellParts();
    const panes = parts();
    chassis(panels, sculpted);
    nose(panels, sculpted);
    cabin(panels, panes, sculpted);
    if (!cockpit) {panels.box(shell.rubber, 0, 0.12, -0.83, 1.92, 0.086, 0.32, 0.036);}
    tail(panels, panes);
    const finish = shellMaterial(coated, light);
    const body = panels.mesh(finish);
    const windows = panes.mesh(glazing(light));
    windows.castShadow = false;
    const car = (look: WagonLook) =>
    {
        const values = carValues(look);
        const group = new Group();
        group.add(body.clone(), windows.clone());
        dress(group, values);
        return { body: group, values };
    };
    return { light, finish, car, snow: wagonSnow(finish), wheel: roadWheel(wagon.radius, wagon.tyreWidth) };
}

/** Build the 4×4 the player drives, with its optional cockpit, wet glass and the road wheel for the four hub pivots. Paint and glass mirror `daylight` until `reflect` changes it. */
export function createWagon(look: WagonLook, cockpit: boolean, build: Build = {})
{
    const { light, finish, car, snow, wheel } = wagonModel(cockpit, build);
    const { body, values } = car(look);
    const cabinDetail = cockpit ? wagonCockpit(light) : undefined;
    const glass = wagonGlass(finish, light, look.seed);
    dress(glass.group, values);
    body.add(glass.group);
    if (cabinDetail) {body.add(cabinDetail.interior);}
    return {
        body,
        reflect: (next: Daylight) =>
        {
            light.set(next);
            glass.setLight(next);
        },
        glass: glass.attach,
        snow: (context: Parameters<typeof snow>[0]) => snow(context)(values),
        update: cabinDetail?.update,
        wheel,
        contacts: (material: MeshStandardNodeMaterial) => contactShade(material, wagon.radius, wagon.width, wagon.length),
    };
}
