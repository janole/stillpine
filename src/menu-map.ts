import { createPen } from "./hud-pen.ts";
import type { Look } from "./looks.ts";
import type { LineTheme, mapPainter } from "./map-paint.ts";
import { prominentLandmarks, roadName, traceArrow } from "./map-paint.ts";
import type { MapView } from "./map-view.ts";
import { toCanvas } from "./map-view.ts";
import { button, element } from "./menu-rows.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";

// The menu's Map: the whole world as the bright lines of the HUD's map, north up, with you and the
// 4×4 on it. The full map behind N, which pans and zooms, opens from here too.

type Place = Pick<Pose, "x" | "z" | "yaw">;

/** What the map shows when it comes up. */
export interface MapNow
{
    look: Look;
    you: Place;
    /** The 4×4 while it is parked. */
    parked?: Place;
}

/** How far from a road you can be and still count as on it, in metres. */
const onRoad = 15;

/** Where along a road its name stands, as a share of its length, for those whose middle is crowded. */
const nameSpots: Record<string, number> = { straight: 0.3, north: 0.78, west: 0.67, cut: 0.12, marsh: 0.35, climb: 0.25, ford: 0.9, Siikatie: 0.85, Vaaratie: 0.2, Selkätie: 0.17, shore: 0.2, basin: 0.3 };

/** The point a share of the way along a path. */
function along(path: readonly (readonly [number, number])[], share: number): [number, number]
{
    const lengths = path.slice(1).map(([x, z], i) => Math.hypot(x - (path[i]?.[0] ?? x), z - (path[i]?.[1] ?? z)));
    let left = lengths.reduce((sum, length) => sum + length, 0) * share;
    for (const [i, length] of lengths.entries())
    {
        const from = path[i];
        const to = path[i + 1];
        if (from && to && left <= length) {return [from[0] + (to[0] - from[0]) * left / length, from[1] + (to[1] - from[1]) * left / length];}
        left -= length;
    }
    return [0, 0];
}

/** Builds the panel; `now` is asked whenever it draws and `openFull` opens the full map. */
export function createMapPanel(terrain: Terrain, painter: ReturnType<typeof mapPainter>, now: () => MapNow, openFull: () => void)
{
    const canvas = element("canvas");
    canvas.role = "img";
    canvas.ariaLabel = "All roads and lakes, with where you are";
    const context = canvas.getContext("2d");
    if (!context) {throw new Error("Cannot draw the menu's map.");}
    const full = button("Zoom and pan", openFull);
    full.name = "fullMap";
    const panel = element("div", "chart", [element("header", "", [element("h2", "", ["Map"]), full]), canvas]);
    const names = terrain.links.map(({ name, path }) => ({ name, at: along(path, nameSpots[name] ?? 0.5) }));

    const draw = (): void =>
    {
        const { clientWidth: width, clientHeight: height } = canvas;
        if (!width || !height) {return;}
        const { look, you, parked } = now();
        const ratio = Math.min(devicePixelRatio, 2);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        const reach = Math.max(...terrain.links.flatMap(({ path }) => path.flatMap(([x, z]) => [Math.abs(x), Math.abs(z)]))) + 40;
        const view: MapView = { x: 0, z: 0, scale: Math.min(width, height) / (2 * reach), turn: 0, left: width / 2, top: height / 2 };
        const { colours, glow, map: { roadWidth, hereWidth } } = look;
        const theme: LineTheme = { road: colours.ink, here: colours.main, water: colours.water, glow, roadWidth: roadWidth * 0.8, hereWidth: hereWidth * 0.8 };
        const road = terrain.roadAt(you.x, you.z);
        const here = road.distance <= onRoad ? road.link : undefined;
        painter.paintLines(context, { ...view, scale: view.scale * ratio, left: view.left * ratio, top: view.top * ratio }, theme, ratio, here);

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        const pen = createPen(context, look);
        for (const { name, at } of names)
        {
            // The bend is too short for a name of its own beside the lake's.
            if (name === "bend") {continue;}
            const [x, y] = toCanvas(view, ...at);
            const right = x > width * 0.75;
            // Below the road where the top edge would cut the name off.
            pen.text(roadName(name), right ? x - 8 : x + 8, y < 24 ? y + 20 : y - 6, 15, name === here ? "main" : "ink", { align: right ? "right" : "left", strong: false });
        }
        for (const lake of terrain.lakes)
        {
            const [x, y] = toCanvas(view, lake.x, lake.z);
            const edge = lake.radius * view.scale;
            // Beside Kuikkajärvi stands a road's name.
            if (lake.name === "Kuikkajärvi") {pen.text(lake.name, x, y + edge + 16, 15, "water", { align: "center", strong: false });}
            else {pen.text(lake.name, x + edge + 7, y + 5, 15, "water", { align: "left", strong: false });}
        }
        for (const { name, x, z } of prominentLandmarks(terrain))
        {
            const [left, top] = toCanvas(view, x, z);
            pen.text(name, left, top + 5, 13, "ink", { align: "center", strong: false });
        }
        if (parked)
        {
            const [x, y] = toCanvas(view, parked.x, parked.z);
            pen.fill(path => { path.arc(x, y, 5, 0, 2 * Math.PI); }, "main");
            pen.text("4×4", x - 12, y + 5, 15, "main", { align: "right", strong: false });
        }
        context.translate(...toCanvas(view, you.x, you.z));
        context.rotate(-you.yaw);
        context.beginPath();
        traceArrow(context, 11);
        context.lineJoin = "round";
        context.lineWidth = 6;
        context.strokeStyle = "#0a100d";
        context.stroke();
        pen.fill(path => { traceArrow(path, 11); }, "warn");
        context.lineWidth = 2;
        context.strokeStyle = "#ffffff";
        context.stroke();
    };
    new ResizeObserver(draw).observe(canvas);
    return { panel, draw };
}
