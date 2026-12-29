import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, SRGBColorSpace } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { CourseSign } from "./race-course.ts";
import { signColours } from "./race-course.ts";
import { horizon } from "./world-tile.ts";

// The signs along the race course, shown with `?on=course`: painted boards on posts beside the
// road, in the shapes that race-course.ts places. One at the start shows all three with what they
// mean. Nothing else in the forest changes.

/** Metres from the ground to the middle of a sign, and across it. */
const lift = 1.6;
const size = 0.9;
const thick = 0.03;

type Shape = Exclude<CourseSign["kind"], "distance" | "lesson">;

const lessons: readonly { kind: Shape; text: string }[] = [
    { kind: "turn", text: "Turn" },
    { kind: "straight", text: "Straight on" },
    { kind: "caution", text: "Take care" },
];

const paint = (color: string): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ color, roughness: 0.55 });

/** A shape facing +z, `across` metres wide. */
function shapeGeometry(kind: Shape, across: number, depth: number): BoxGeometry | CylinderGeometry
{
    if (kind === "straight") {return new BoxGeometry(across * 0.92, across * 0.92, depth);}
    const round = kind === "turn";
    // The triangle stands on its base, a little lower so that it looks centred.
    const geometry = new CylinderGeometry(across / 2, across / 2, depth, round ? 40 : 3).rotateX(Math.PI / 2);
    return round ? geometry : geometry.rotateZ(Math.PI).scale(1.35, 1.35, 1).translate(0, -across * 0.12, 0);
}

/** White paint with black lettering, `width` by `height` metres. */
function lettered(width: number, height: number, write: (pen: CanvasRenderingContext2D, unit: number) => void): Mesh
{
    const unit = 320;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * unit);
    canvas.height = Math.round(height * unit);
    const pen = canvas.getContext("2d");
    if (!pen) {throw new Error("Cannot letter the course signs.");}
    pen.fillStyle = signColours.distance;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#1c1e1b";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    write(pen, unit);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const face = new Mesh(new PlaneGeometry(width, height), new MeshStandardNodeMaterial({ map, roughness: 0.6 }));
    face.position.z = thick / 2 + 0.002;
    return face;
}

/** The race course's signs, each drawn while the ground under it is. */
export const courseSignsLayer: Layer = {
    name: "course",
    optIn: true,
    needsTrees: true,
    add: ({ scene, terrain, course }) =>
    {
        if (!course) {return undefined;}
        const materials = { turn: paint(signColours.turn), straight: paint(signColours.straight), caution: paint(signColours.caution) };
        const white = paint(signColours.distance);
        const black = paint("#1c1e1b");
        const wood = new MeshStandardNodeMaterial({ color: "#6d5a43", roughness: 0.9 });

        const shape = (kind: Shape, across: number): Mesh[] =>
        {
            // A rim keeps the outline clear against the forest, dark where the paint is pale.
            const rim = new Mesh(shapeGeometry(kind, across, thick * 0.8), kind === "caution" ? black : white);
            const face = new Mesh(shapeGeometry(kind, across * 0.88, thick), materials[kind]);
            return [rim, face];
        };
        const board = (width: number, height: number): Mesh => new Mesh(new BoxGeometry(width, height, thick), white);
        const post = (x: number, top: number): Mesh =>
        {
            const sunk = 0.4;
            const mesh = new Mesh(new CylinderGeometry(0.035, 0.04, top + sunk, 10), wood);
            mesh.position.set(x, (top - sunk) / 2, -0.055);
            return mesh;
        };

        const lesson = (): Mesh[] =>
        {
            const [width, height] = [1.6, 2.1];
            const row = height / lessons.length;
            const at = (i: number): number => height / 2 - (i + 0.5) * row;
            const words = lettered(width, height, (pen, unit) =>
            {
                pen.font = `600 ${String(0.165 * unit)}px system-ui, sans-serif`;
                for (const [i, { text }] of lessons.entries()) {pen.fillText(text, 1.05 * unit, (height / 2 - at(i)) * unit, 0.86 * unit);}
            });
            const shapes = lessons.flatMap(({ kind }, i) => shape(kind, 0.48).map(mesh =>
            {
                mesh.position.set(-0.48, at(i), thick);
                return mesh;
            }));
            const parts = [board(width, height), words, ...shapes];
            for (const part of parts) {part.position.y += lift;}
            return [...parts, post(-0.6, lift + 1), post(0.6, lift + 1)];
        };
        const distance = (left: number): Mesh[] =>
        {
            const parts = [board(1.3, 0.8), lettered(1.3, 0.8, (pen, unit) =>
            {
                pen.font = `700 ${String(0.43 * unit)}px system-ui, sans-serif`;
                pen.fillText(`${String(left)} m`, 0.65 * unit, 0.42 * unit, 1.18 * unit);
            })];
            for (const part of parts) {part.position.y += lift;}
            return [...parts, post(0, lift + 0.3)];
        };
        const build = ({ kind, left = 0 }: CourseSign): Mesh[] =>
        {
            if (kind === "lesson") {return lesson();}
            if (kind === "distance") {return distance(left);}
            const parts = shape(kind, size);
            for (const part of parts) {part.position.y = lift;}
            return [...parts, post(0, lift + 0.3)];
        };

        const signs = course.signs.map(sign =>
        {
            const group = new Group();
            group.name = `Course sign: ${sign.kind}`;
            group.position.set(sign.x, terrain.height(sign.x, sign.z), sign.z);
            // The boards are built facing +z, and a yaw of 0 looks down -z.
            group.rotation.y = sign.yaw + Math.PI;
            for (const mesh of build(sign))
            {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                group.add(mesh);
            }
            scene.add(group);
            return group;
        });
        return ({ eye: [x, , z] }) =>
        {
            for (const sign of signs) {sign.visible = Math.hypot(sign.position.x - x, sign.position.z - z) < horizon;}
        };
    },
};
