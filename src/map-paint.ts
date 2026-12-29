import type { Survey } from "./map-survey.ts";
import { shoreline } from "./map-survey.ts";
import type { MapView } from "./map-view.ts";
import { labelSpots, scaleBar, toCanvas } from "./map-view.ts";
import type { CourseSign, RaceCourse } from "./race-course.ts";
import { signColours } from "./race-course.ts";
import type { Condition, RoadLink } from "./roads.ts";
import type { Landmark, Terrain } from "./terrain.ts";

// An original map drawing with two themes. The dashboard screen and the full map share the paper
// one: the surveyed base, the lake, the gravel links by condition, invented names and the wagon's
// arrow. The HUD's map (hud-map.ts) has the same lake and links as bright lines on nothing.

// Finnish for how each road in the forest feels: the washboard road is named after its corrugations,
// "nimismiehenkiharat". Norwegian for where each stretch of the highland road leads.
const roadNames: Record<string, string> = {
    bend: "Rantatie", straight: "Pitkätie", north: "Korpitie", west: "Nimismiehentie", east: "Uratie",
    cut: "Hakkuutie", marsh: "Suotie", climb: "Mäkitie", ford: "Kahluutie", ridge: "Harjutie",
    shore: "Strandvegen", gorge: "Juvvegen", pass: "Skardvegen", basin: "Speilvegen", camp: "Leirvegen",
};

/** What the maps call a link. The outer roads go by their names already. */
export function roadName(link: string): string
{
    return roadNames[link] ?? link;
}

/** The landmarks that the maps of bright lines name beside their lakes and roads. */
export function prominentLandmarks({ landmarks }: Pick<Terrain, "landmarks">): Landmark[]
{
    return landmarks.filter(({ prominent }) => prominent);
}

/** Road surfaces in the order the key lists them. */
export const conditions: readonly { condition: Condition; label: string }[] = [
    { condition: "smooth", label: "Maintained" },
    { condition: "washboard", label: "Washboard" },
    { condition: "rutted", label: "Deep ruts" },
    { condition: "wet", label: "Wet, soft" },
];

const surfaces: Record<Condition, { fill: string; mark?: string }> = {
    smooth: { fill: "#fffaf0" },
    washboard: { fill: "#f6d27e", mark: "#a8671d" },
    rutted: { fill: "#c99a6b", mark: "#6d4422" },
    wet: { fill: "#e4f1f6", mark: "#3d86ad" },
};

const waterColour = "#235a7c";
const landColours: Record<Landmark["kind"], string> = { hill: "#4b5b36", bog: "#2f6361", "clear-cut": "#6a5a27", ford: waterColour, plain: "#6a5a27", camp: "#8a3f1d" };

type Pen = CanvasRenderingContext2D;

/** The picture's size and lettering in its own units, and the canvas pixels in each. */
export interface Sheet
{
    width: number;
    height: number;
    size: number;
    ratio: number;
}

/** Colours and line widths, in the caller's units, of the map drawn as bright lines. */
export interface LineTheme
{
    road: string;
    /** The road being driven. */
    here: string;
    water: string;
    /** The colour of the light around the roads, or none. */
    glow?: string;
    roadWidth: number;
    hereWidth: number;
}

/** Stroke one link in its surface style, `width` and `unit` (one pixel) in the pen's own units. */
export function strokeRoad(pen: Pen, path: Path2D, condition: Condition, width: number, unit: number): void
{
    const { fill, mark } = surfaces[condition];
    pen.lineCap = "round";
    pen.lineWidth = width;
    pen.strokeStyle = fill;
    pen.stroke(path);
    if (!mark) {return;}
    pen.lineCap = "butt";
    pen.strokeStyle = mark;
    // Crosswise bars, a dark centre between two tracks, or a broken wet line.
    if (condition === "washboard") {pen.setLineDash([1.6 * unit, 4.4 * unit]);}
    else
    {
        pen.lineWidth = width * 0.36;
        if (condition === "wet") {pen.setLineDash([7 * unit, 5 * unit]);}
    }
    pen.stroke(path);
    pen.setLineDash([]);
}

/** Closed rings as one path. Filled by the even-odd rule, a lake's islands stay open. */
function outline(rings: readonly Float32Array[]): Path2D
{
    const path = new Path2D();
    for (const points of rings)
    {
        path.moveTo(points[0] ?? 0, points[1] ?? 0);
        for (let i = 2; i < points.length; i += 2) {path.lineTo(points[i] ?? 0, points[i + 1] ?? 0);}
        path.closePath();
    }
    return path;
}

/** The base map ready to draw. */
function baseMap(survey: Survey)
{
    const image = document.createElement("canvas");
    image.width = survey.size;
    image.height = survey.size;
    image.getContext("2d")?.putImageData(new ImageData(survey.pixels, survey.size, survey.size), 0, 0);
    return { image, shore: outline(survey.lakes.flatMap(({ shore }) => shore)), deep: outline(survey.lakes.flatMap(({ deep }) => deep)) };
}

/** An upright label with a pale halo. */
function lettering(pen: Pen, text: string, colour: string): void
{
    pen.strokeStyle = "rgb(250 251 243 / 88%)";
    pen.lineWidth = 3.5;
    pen.lineJoin = "round";
    pen.strokeText(text, 0, 0);
    pen.fillStyle = colour;
    pen.fillText(text, 0, 0);
}

/** Adds the arrow that marks the wagon, pointing up, to the path. */
export function traceArrow(pen: Pen, size: number): void
{
    pen.moveTo(0, -size);
    pen.lineTo(size * 0.72, size * 0.8);
    pen.lineTo(0, size * 0.42);
    pen.lineTo(-size * 0.72, size * 0.8);
    pen.closePath();
}

/** Draw the wagon, `turn` being its clockwise angle from the top of the canvas. */
function paintArrow(pen: Pen, x: number, y: number, turn: number, size: number): void
{
    pen.save();
    pen.translate(x, y);
    pen.rotate(turn);
    pen.beginPath();
    traceArrow(pen, size);
    pen.lineJoin = "round";
    pen.lineWidth = size * 0.42;
    pen.strokeStyle = "#ffffff";
    pen.stroke();
    pen.fillStyle = "#d2421f";
    pen.fill();
    pen.restore();
}

/** A sign's shape around the origin, `size` across. */
function signShape(kind: CourseSign["kind"], size: number): Path2D
{
    const path = new Path2D();
    const half = size / 2;
    if (kind === "turn") {path.arc(0, 0, half, 0, 2 * Math.PI);}
    else if (kind === "caution")
    {
        path.moveTo(0, -half * 1.1);
        path.lineTo(half * 1.15, half * 0.85);
        path.lineTo(-half * 1.15, half * 0.85);
        path.closePath();
    }
    else {path.rect(-half * 0.9, -half * 0.9, half * 1.8, half * 1.8);}
    return path;
}

/** Draws the race course and its signs, `unit` being one pixel in the pen's own units. The shapes stand upright on the sheet. */
function paintCourse(pen: Pen, { spots, length, signs }: RaceCourse, unit: number, turn: number): void
{
    const line = new Path2D();
    for (const { distance, x, z } of spots) {if (distance >= 0 && distance <= length) {line.lineTo(x, z);}}
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.strokeStyle = "#1c1e1b";
    pen.lineWidth = 4.5 * unit;
    pen.stroke(line);
    pen.strokeStyle = "#ff7a3d";
    pen.lineWidth = 2.5 * unit;
    pen.stroke(line);
    // On a map of the whole world a turn's signs overlap, and the disc says more.
    const turnsLast = signs.filter(({ kind }) => kind !== "turn").concat(signs.filter(({ kind }) => kind === "turn"));
    for (const sign of turnsLast)
    {
        if (sign.kind === "lesson") {continue;}
        const shape = signShape(sign.kind, 9 * unit);
        pen.save();
        pen.translate(sign.x, sign.z);
        pen.rotate(-turn);
        pen.strokeStyle = sign.kind === "distance" ? "#1c1e1b" : signColours.distance;
        pen.lineWidth = 3 * unit;
        pen.stroke(shape);
        pen.fillStyle = signColours[sign.kind];
        pen.fill(shape);
        pen.restore();
    }
}

/** Draw maps of one world, with a race course if there is one. Until the survey arrives the roads stand on one plain colour. */
export function mapPainter(terrain: Terrain, course?: RaceCourse)
{
    const { bounds } = terrain;
    const paper = terrain.wooded ? { land: "#b0c99e", beyond: "#8fa184" } : { land: "#cfc996", beyond: "#aaa583" };
    const roads = terrain.links.map(link =>
    {
        const path = new Path2D();
        for (const [x, z] of link.path) {path.lineTo(x, z);}
        return { ...link, line: path };
    });
    const places = [
        ...terrain.lakes.map(({ x, z, name }) => ({ x, z, text: name, colour: waterColour })),
        ...terrain.landmarks.map(({ x, z, name, kind }) => ({ x, z, text: name, colour: landColours[kind] })),
    ];
    let base: ReturnType<typeof baseMap> | undefined;
    let bank: Path2D | undefined;
    let network: Path2D | undefined;

    const ground = (pen: Pen, view: MapView) =>
    {
        const unit = 1 / view.scale;
        const edge = 2 * bounds.radius;
        pen.fillStyle = paper.land;
        pen.fillRect(bounds.x - bounds.radius, bounds.z - bounds.radius, edge, edge);
        if (base)
        {
            pen.drawImage(base.image, bounds.x - bounds.radius, bounds.z - bounds.radius, edge, edge);
            pen.fillStyle = "#a5d2e4";
            pen.fill(base.shore, "evenodd");
            pen.fillStyle = "#79b6d3";
            pen.fill(base.deep, "evenodd");
            pen.strokeStyle = "#4685a6";
            pen.lineWidth = 1.25 * unit;
            pen.stroke(base.shore);
        }
        // Real widths once they are wide enough to read.
        const width = (link: RoadLink, least: number) => Math.max(link.width, least * unit);
        pen.lineJoin = "round";
        pen.lineCap = "round";
        pen.strokeStyle = "#6f6b5a";
        for (const road of roads)
        {
            pen.lineWidth = width(road, 4) + 2 * unit;
            pen.stroke(road.line);
        }
        for (const road of roads) {strokeRoad(pen, road.line, road.condition, width(road, 4), unit);}
        if (course) {paintCourse(pen, course, unit, view.turn);}
        pen.strokeStyle = "#7d8a72";
        pen.lineWidth = 2 * unit;
        pen.strokeRect(bounds.x - bounds.radius, bounds.z - bounds.radius, edge, edge);
    };

    const labels = (pen: Pen, view: MapView, width: number, height: number, size: number, wagon: [number, number]) =>
    {
        const taken = [wagon];
        // Names claim their room in order, places first, as a row of dots along the text.
        const claim = (x: number, y: number, text: string, angle = 0) =>
        {
            const reach = text.length * size * 0.32;
            if (x < -reach || y < -reach || x > width + reach || y > height + reach) {return false;}
            const count = Math.ceil(reach / size);
            const dots = Array.from({ length: 2 * count + 1 }, (_, i): [number, number] =>
            {
                const along = (i / count - 1) * reach;
                return [x + along * Math.cos(angle), y + along * Math.sin(angle)];
            });
            if (dots.some(([left, top]) => taken.some(([a, b]) => Math.hypot(left - a, top - b) < 1.4 * size))) {return false;}
            taken.push(...dots);
            return true;
        };
        pen.textAlign = "center";
        pen.textBaseline = "middle";
        pen.font = `italic 600 ${String(size * 1.08)}px system-ui, sans-serif`;
        for (const { x, z, text, colour } of places)
        {
            const [left, top] = toCanvas(view, x, z);
            if (!claim(left, top, text)) {continue;}
            pen.save();
            pen.translate(left, top);
            lettering(pen, text, colour);
            pen.restore();
        }
        pen.font = `600 ${String(size)}px system-ui, sans-serif`;
        for (const { name, path } of roads)
        {
            const text = roadName(name);
            for (const { x, z, angle } of labelSpots(path, 18 * size / view.scale))
            {
                const [left, top] = toCanvas(view, x, z);
                const turned = angle + view.turn;
                if (!claim(left, top, text, turned)) {continue;}
                pen.save();
                pen.translate(left, top);
                pen.rotate(Math.cos(turned) < -1e-6 ? turned + Math.PI : turned);
                lettering(pen, text, "#38362d");
                pen.restore();
            }
        }
    };

    return {
        /** Take in the finished survey. */
        survey: (survey: Survey) => { base = baseMap(survey); },
        /** Paint the map and the wagon across `width` by `height` units, on a pen scaled by `ratio`. */
        paint: (pen: Pen, view: MapView, wagon: { x: number; z: number; yaw: number }, { width, height, size, ratio }: Sheet) =>
        {
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.fillStyle = paper.beyond;
            pen.fillRect(0, 0, width, height);
            pen.save();
            pen.translate(view.left, view.top);
            pen.rotate(view.turn);
            pen.scale(view.scale, view.scale);
            pen.translate(-view.x, -view.z);
            ground(pen, view);
            pen.restore();
            const at = toCanvas(view, wagon.x, wagon.z);
            labels(pen, view, width, height, size, at);
            paintArrow(pen, ...at, view.turn - wagon.yaw, size * 0.85);
        },
        /** Draw the lakes and the roads as bright lines on a cleared canvas, with the link called `here` picked out. The theme's units are `ratio` pixels. */
        paintLines: (pen: Pen, view: MapView, theme: LineTheme, ratio: number, here?: string) =>
        {
            bank ??= outline(terrain.lakes.flatMap(shoreline));
            const unit = ratio / view.scale;
            const stroke = (path: Path2D, colour: string, width: number, alpha: number) =>
            {
                pen.globalAlpha = alpha;
                pen.strokeStyle = colour;
                pen.lineWidth = width * unit;
                pen.stroke(path);
            };
            // As one path, so crossing roads don't add up.
            network ??= roads.reduce((all, { line }) => { all.addPath(line); return all; }, new Path2D());
            pen.setTransform(1, 0, 0, 1, view.left, view.top);
            pen.rotate(view.turn);
            pen.scale(view.scale, view.scale);
            pen.translate(-view.x, -view.z);
            pen.lineCap = "round";
            pen.lineJoin = "round";
            pen.globalAlpha = 0.3;
            pen.fillStyle = theme.water;
            pen.fill(bank, "evenodd");
            stroke(bank, theme.water, 2, 1);
            stroke(network, "#050a08", theme.roadWidth + 5.5, 0.55);
            if (theme.glow) {stroke(network, theme.glow, 17, 0.17);}
            stroke(network, theme.road, theme.roadWidth, 0.95);
            const driven = roads.find(({ name }) => name === here);
            if (driven) {stroke(driven.line, theme.here, theme.hereWidth, 1);}
            pen.globalAlpha = 1;
            if (course) {paintCourse(pen, course, unit, view.turn);}
        },
    };
}

/** Draw a round distance along the bottom, its left end at `x`. */
export function paintScale(pen: Pen, scale: number, x: number, y: number, room: number, size: number): void
{
    const metres = scaleBar(scale, room);
    const text = metres >= 1000 ? `${String(metres / 1000)} km` : `${String(metres)} m`;
    const end = x + metres * scale;
    const tick = size * 0.45;
    for (const [width, colour] of [[4.5, "rgb(250 251 243 / 88%)"], [2, "#2c2f28"]] as const)
    {
        pen.beginPath();
        pen.moveTo(x, y - tick);
        pen.lineTo(x, y);
        pen.lineTo(end, y);
        pen.lineTo(end, y - tick);
        pen.lineWidth = width;
        pen.strokeStyle = colour;
        pen.stroke();
    }
    pen.save();
    pen.font = `600 ${String(size)}px system-ui, sans-serif`;
    pen.textAlign = "left";
    pen.textBaseline = "alphabetic";
    pen.translate(x + 4, y - tick * 0.9);
    lettering(pen, text, "#2c2f28");
    pen.restore();
}

/** Draw a compass needle turned with the map. */
export function paintNorth(pen: Pen, x: number, y: number, turn: number, size: number): void
{
    pen.save();
    pen.translate(x, y);
    pen.beginPath();
    pen.arc(0, 0, size, 0, 2 * Math.PI);
    pen.fillStyle = "rgb(250 251 243 / 90%)";
    pen.fill();
    pen.rotate(turn);
    pen.beginPath();
    pen.moveTo(0, -size * 0.86);
    pen.lineTo(size * 0.34, -size * 0.1);
    pen.lineTo(-size * 0.34, -size * 0.1);
    pen.closePath();
    pen.fillStyle = "#c33c1c";
    pen.fill();
    pen.fillStyle = "#2c2f28";
    pen.font = `700 ${String(size * 0.86)}px system-ui, sans-serif`;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText("N", 0, size * 0.42);
    pen.restore();
}
