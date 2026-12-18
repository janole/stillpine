import { CanvasTexture, SRGBColorSpace } from "three/webgpu";

import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";
import type { Clump } from "./reed-placement.ts";

// Draw in a metre-wide strip, from the roots upwards. The taller species
// need more vertical texels to keep their fine seed heads at arm's length.
export const kinds = ["reed", "clubrush", "horsetail", "sedge"] as const;
export const variants = 4;

/** Seeded silhouettes shared by the crossed cards and distant impostors. */
export function reedAtlas(seed: number)
{
    const canvas = document.createElement("canvas");
    canvas.width = 256 * variants;
    canvas.height = 512 * kinds.length;
    const c = canvas.getContext("2d");
    if (!c) {throw new Error("Cannot draw the shore plant atlas.");}
    const random = createRandom(seed + 833);
    kinds.forEach((kind, row) =>
    {
        for (let column = 0; column < variants; column++)
        {
            c.save();
            c.translate(256 * column + 128, canvas.height - 512 * row - 2);
            c.scale(1, -1);
            c.beginPath();
            c.rect(-125, 0, 250, 508);
            c.clip();
            if (kind === "sedge")
            {
                for (let i = 0; i < 38; i++)
                {
                    const reach = 2 * random() - 1;
                    blade(c, reach * 27, 0, reach * 95, 250 + random() * 240, 6 + random() * 7, random());
                }
            }
            else
            {
                for (let i = 0; i < (kind === "reed" ? 4 : 7); i++) {stem(c, kind, i, random);}
            }
            c.restore();
        }
    });
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
}

type Pen = CanvasRenderingContext2D;

function blade(c: Pen, x: number, y: number, reach: number, rise: number, width: number, tone: number)
{
    const tip = y + rise * (1 - 0.00009 * reach ** 2);
    c.fillStyle = tone < 0.2 ? "#99834b" : tone < 0.6 ? "#616a3d" : "#83874e";
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + reach * 0.48 - width, y + rise, x + reach, tip);
    c.quadraticCurveTo(x + reach * 0.48 + width, y + rise * 0.94, x, y);
    c.fill();
}

function stem(c: Pen, kind: Clump["kind"], i: number, random: Random)
{
    c.save();
    c.translate((random() - 0.5) * 70, 0);
    c.rotate((random() - 0.5) * 0.18);
    const top = i === 0 ? 500 : 315 + random() * 165;
    const green = kind === "horsetail" ? "#586f39" : kind === "clubrush" ? "#606833" : "#908445";
    c.fillStyle = green;
    c.fillRect(-1.6, 0, 3.2, top);
    if (kind === "reed")
    {
        for (let j = 0; j < 8; j++)
        {
            const reach = (j % 2 ? -1 : 1) * (36 + 45 * random());
            blade(c, 0, top * (0.18 + j * 0.075), reach, 45 + random() * 58, 5 + random() * 4, random());
        }
        c.strokeStyle = random() < 0.5 ? "#927c61" : "#b4a688";
        c.lineWidth = 1.35;
        for (let j = 0; j < 55; j++)
        {
            const d = 72 * random();
            const side = (random() - 0.5) * Math.sqrt(d) * 4.5;
            c.beginPath();
            c.moveTo(0, top - d);
            c.quadraticCurveTo(side, top - d + 12, side * 0.9, top - d + 5 + random() * 12);
            c.stroke();
        }
    }
    else if (kind === "horsetail")
    {
        for (let y = 16; y < top; y += 37)
        {
            c.fillStyle = "#363e20";
            c.fillRect(-3, y, 6, 6);
            c.fillStyle = "#96a25c";
            c.fillRect(-2, y + 6, 2, 28);
        }
    }
    else
    {
        c.fillStyle = "#744729";
        for (let j = 0; j < 5; j++) {c.fillRect(random() * 14 - 7, top - 31 + random() * 15, 5, 9);}
    }
    c.restore();
}
