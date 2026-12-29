import type { HudFrame, HudPart } from "./hud-part.ts";
import type { Pen, Role } from "./hud-pen.ts";
import type { Look } from "./looks.ts";
import { mapPainter, prominentLandmarks, roadName, traceArrow } from "./map-paint.ts";
import type { MapView } from "./map-view.ts";
import { labelSpots, toCanvas } from "./map-view.ts";
import type { RaceCourse } from "./race-course.ts";
import type { Terrain } from "./terrain.ts";

// A round map at the lower left of the chase view, heading up and lying back as far as the look
// tilts it. It turns with the vehicle, so it changes nearly every frame. To keep that cheap the
// roads and the lake are drawn seldom, north up, on a sheet larger than the circle; each frame only
// turns and moves that sheet and writes the few names upright over it.

const radius = 150;
/** How far below the middle the vehicle stands, to show more of what is ahead. */
const drop = 0.36 * radius;
/** Half the sheet's edge. What it has beyond the circle is how far the vehicle gets on one sheet. */
const sheetHalf = 1.6 * radius;
/** How far the zoom may drift from the sheet's before its lines look too thick or thin. */
const zoomDrift = 1.12;
/** Metres from the nearest road's middle beyond which no road counts as the one being driven. */
const offRoad = 15;
/** Seconds another road must be the nearest before it takes over, so crossing one doesn't flash its name. */
const roadChange = 0.5;

/** Metres from the middle of the map to its rim, wider at speed. */
export function reachAt(speed: number): number
{
    return 150 + 7 * speed;
}

/** What a sheet shows: its middle in the world and HUD units per metre. */
type SheetView = Pick<MapView, "x" | "z" | "scale">;

/** Whether the circle around `view`, the same at the middle of the map, still lies on the sheet at a similar zoom. */
export function sheetCovers(sheet: SheetView, view: SheetView): boolean
{
    const zoom = view.scale / sheet.scale;
    if (zoom > zoomDrift || zoom < 1 / zoomDrift) {return false;}
    return Math.hypot(view.x - sheet.x, view.z - sheet.z) * view.scale + radius <= sheetHalf * zoom;
}

/** Something with a name and the places in the world where that may stand. */
export interface Named
{
    text: string;
    role: Role;
    spots: readonly { x: number; z: number }[];
    /** The link it names, if it is a road. */
    link?: string;
}

/** A name and where in the world it stands. */
export interface Label
{
    named: Named;
    x: number;
    z: number;
}

/**
 * Chooses the names on the map, apart from the driven road's, which stands below it. Those already
 * `shown` stay at their place in the world for as long as it suits, so they travel with their road.
 */
export function placeLabels(names: readonly Named[], shown: readonly Label[], view: MapView, here?: string): Label[]
{
    // Names stand a little above their place, so one just behind the vehicle would cover it.
    const taken: (readonly [number, number])[] = [[view.left, view.top + 14]];
    const labels: Label[] = [];
    const anchor = Math.hypot(view.left, view.top);
    const claim = (label: Label, room: number): void =>
    {
        const [left, top] = toCanvas(view, label.x, label.z);
        if (Math.hypot(left, top) > 0.68 * radius || taken.some(([a, b]) => Math.abs(a - left) < 92 * room && Math.abs(b - top) < 30 * room)) {return;}
        taken.push([left, top]);
        labels.push(label);
    };
    const others = (named: Named): boolean => named.link === undefined || named.link !== here;
    for (const label of shown) {if (others(label.named)) {claim(label, 0.8);}}
    for (const named of names)
    {
        if (!others(named) || labels.some(label => label.named === named)) {continue;}
        // Halfway to the rim and not yet passed, a road's name has room to travel.
        let best: Label | undefined;
        let miss = named.link === undefined ? Infinity : 25;
        for (const { x, z } of named.spots)
        {
            // Most places are far off the map, and this rules them out without turning them.
            if ((x - view.x) ** 2 + (z - view.z) ** 2 > ((radius / 2 + miss + anchor) / view.scale) ** 2) {continue;}
            const [left, top] = toCanvas(view, x, z);
            const off = Math.abs(Math.hypot(left, top) - radius / 2);
            if (off >= miss || named.link !== undefined && top > view.top) {continue;}
            miss = off;
            best = { named, x, z };
        }
        if (best) {claim(best, 1);}
    }
    return labels;
}

/** A square canvas to draw on before the HUD's own. */
function layer(): CanvasRenderingContext2D
{
    const context = document.createElement("canvas").getContext("2d");
    if (!context) {throw new Error("Cannot draw the HUD's map.");}
    return context;
}

/** Wipes a layer, giving it `size` pixels per edge. */
function wipe(context: CanvasRenderingContext2D, size: number): void
{
    const { canvas } = context;
    context.resetTransform();
    if (canvas.width === size) {context.clearRect(0, 0, size, size);}
    else
    {
        canvas.width = size;
        canvas.height = size;
    }
}

/** The round picture without names: ground, lake and roads, fading out at the rim. */
function createDisc(terrain: Terrain, course?: RaceCourse)
{
    const painter = mapPainter(terrain, course);
    const sheet = layer();
    const disc = layer();
    let drawn: { view: SheetView; look: Look; road?: string; ratio: number } | undefined;

    const refresh = (view: SheetView, look: Look, ratio: number, road?: string): SheetView =>
    {
        if (drawn?.look === look && drawn.road === road && drawn.ratio === ratio && sheetCovers(drawn.view, view)) {return drawn.view;}
        const size = Math.ceil(2 * sheetHalf * ratio);
        wipe(sheet, size);
        const { colours, glow, map: { roadWidth, hereWidth } } = look;
        const theme = { road: colours.ink, here: colours.main, water: colours.water, glow, roadWidth, hereWidth };
        painter.paintLines(sheet, { ...view, scale: view.scale * ratio, turn: 0, left: size / 2, top: size / 2 }, theme, ratio, road);
        drawn = { view, look, road, ratio };
        return view;
    };
    return (view: MapView, look: Look, ratio: number, road?: string): HTMLCanvasElement =>
    {
        // The middle of the circle lies ahead of the vehicle.
        const ahead = drop / view.scale;
        const middle = { x: view.x - Math.sin(view.turn) * ahead, z: view.z - Math.cos(view.turn) * ahead, scale: view.scale };
        const { x, z, scale } = refresh(middle, look, ratio, road);
        const size = Math.ceil(2 * radius * ratio);
        wipe(disc, size);
        disc.setTransform(ratio, 0, 0, ratio, size / 2, size / 2);
        disc.fillStyle = look.map.ground;
        disc.fillRect(-radius, -radius, 2 * radius, 2 * radius);
        disc.save();
        disc.translate(view.left, view.top);
        disc.rotate(view.turn);
        disc.scale(view.scale, view.scale);
        disc.translate(-view.x, -view.z);
        const half = sheet.canvas.width / ratio / 2 / scale;
        disc.drawImage(sheet.canvas, x - half, z - half, 2 * half, 2 * half);
        disc.restore();
        if (look.map.rings)
        {
            disc.globalAlpha = 0.4;
            disc.strokeStyle = look.colours.main;
            disc.lineWidth = 1;
            for (const ring of [50, 100, 150])
            {
                disc.beginPath();
                disc.arc(0, drop, ring, 0, 2 * Math.PI);
                disc.stroke();
            }
            disc.globalAlpha = 1;
        }
        const rim = disc.createRadialGradient(0, 0, radius * (look.map.rim ? 0.8 : 0.5), 0, 0, radius);
        rim.addColorStop(0, "#000");
        rim.addColorStop(1, "rgb(0 0 0 / 0)");
        disc.globalCompositeOperation = "destination-in";
        disc.fillStyle = rim;
        disc.fillRect(-radius, -radius, 2 * radius, 2 * radius);
        disc.globalCompositeOperation = "source-over";
        return disc.canvas;
    };
}

/** The vehicle, always pointing up, lying back half as far as the map so it stays readable. */
function drawVehicle({ context, strength }: Pen, look: Look): void
{
    context.save();
    context.translate(0, drop * look.tilt);
    context.scale(1, (1 + look.tilt) / 2);
    context.beginPath();
    traceArrow(context, 14);
    strength(1);
    context.lineJoin = "round";
    context.lineWidth = 6;
    context.strokeStyle = "#0a100d";
    context.stroke();
    context.fillStyle = look.colours.warn;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = "#ffffff";
    context.stroke();
    context.restore();
}

function drawRoadName(pen: Pen, name: string, look: Look): void
{
    const y = radius * look.tilt + 34;
    if (look.map.rim)
    {
        pen.text(name, 0, y, 24, "main");
        return;
    }
    const width = pen.measure(name, 24) + 30;
    pen.fill(path => { path.roundRect(-width / 2 - 3, y - 27, width + 6, 39, 6); }, "plate");
    pen.fill(path => { path.roundRect(-width / 2, y - 24, width, 33, 4); }, "main");
    pen.text(name, 0, y + 1, 24, "plate", { edge: false });
}

/** Follows which road is being driven, given the frames in order. */
export function createRoadWatch(terrain: Pick<Terrain, "roadAt">)
{
    let road: string | undefined;
    let waited = roadChange;
    return (x: number, z: number, step: number): string | undefined =>
    {
        const { link, distance } = terrain.roadAt(x, z);
        const now = distance > offRoad ? undefined : link;
        // A frame drawn on request has no past to wait for.
        waited = now === road ? 0 : step > 0 ? waited + step : roadChange;
        if (waited >= roadChange)
        {
            road = now;
            waited = 0;
        }
        return road;
    };
}

/** The live map. */
export const mapPart: HudPart = {
    name: "map",
    side: "left",
    create: ({ terrain, course }) =>
    {
        const names: Named[] = [
            ...terrain.lakes.map((lake): Named => ({ text: lake.name, role: "water", spots: [lake] })),
            ...terrain.links.map(({ name, path }): Named => ({ text: roadName(name), role: "ink", spots: labelSpots(path, 20), link: name })),
            ...prominentLandmarks(terrain).map((place): Named => ({ text: place.name, role: "ink", spots: [place] })),
        ];
        const follow = createRoadWatch(terrain);
        let disc: ReturnType<typeof createDisc> | undefined;
        let reach: number | undefined;
        let view: MapView = { x: 0, z: 0, scale: 1, turn: 0, left: 0, top: drop };
        let road: string | undefined;
        let labels: Label[] = [];

        const read = ({ vehicle, minimal, step }: HudFrame): string | undefined =>
        {
            if (!vehicle?.occupied || vehicle.camera !== "chase" || minimal) {return undefined;}
            const wanted = reachAt(vehicle.speed);
            reach = reach === undefined || step === 0 ? wanted : reach + (wanted - reach) * (1 - Math.exp(-1.8 * step));
            view = { ...view, x: vehicle.x, z: vehicle.z, scale: radius / reach, turn: vehicle.yaw };
            road = follow(vehicle.x, vehicle.z, step);
            labels = placeLabels(names, labels, view, road);
            return [view.x.toFixed(1), view.z.toFixed(1), view.turn.toFixed(3), reach.toFixed(0), road ?? "off the road", ...labels.map(({ named }) => named.text)].join(" ");
        };
        return {
            origin: ({ height }, { tilt }) => [206, height - (tilt * radius + 78)],
            box: [-215, -215, 215, 228],
            read,
            draw: (pen, { look }) =>
            {
                const { context } = pen;
                const { tilt } = look;
                pen.shade(0, 0, 215, 0.4);
                disc ??= createDisc(terrain, course);
                const picture = disc(view, look, context.getTransform().a, road);
                context.save();
                context.scale(1, tilt);
                pen.strength(1);
                context.drawImage(picture, -radius, -radius, 2 * radius, 2 * radius);
                if (look.map.rim)
                {
                    pen.line(path => { path.arc(0, 0, radius, 0, 2 * Math.PI); }, "ink", 1.3, { alpha: 0.5, glow: 0 });
                    pen.line(path => { path.arc(0, 0, radius, -Math.PI * 0.72, -Math.PI * 0.28); }, "main", 4);
                }
                context.restore();
                for (const { named, x, z } of labels)
                {
                    const [left, top] = toCanvas(view, x, z);
                    pen.text(named.text, left, top * tilt - 9, 16, named.role, { strong: look.map.strongNames });
                }
                drawVehicle(pen, look);
                pen.text("N", (radius + 1) * Math.sin(view.turn), -(radius + 1) * Math.cos(view.turn) * tilt + 6, 18, "ink");
                if (road !== undefined) {drawRoadName(pen, roadName(road), look);}
            },
        };
    },
};
