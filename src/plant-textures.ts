import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "three/webgpu";

import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";

// Original drawings of a fern's frond, bracken's blade and a sprig of heather, each growing from the
// bottom middle of its sheet. The shapes in plant-shape.ts bend them into plants.

/** The kinds drawn on a sheet. */
export type SheetKind = "fern" | "bracken" | "heather";

type Pen = CanvasRenderingContext2D;

/** One frond or sprig, cut out by its alpha. */
export function plantSheet(kind: SheetKind): DataTexture
{
    const [width, height] = { fern: [384, 1024], bracken: [768, 768], heather: [256, 768] }[kind] as [number, number];
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) {throw new Error("Cannot draw the plants' textures.");}
    pen.lineCap = "round";
    // One unit is the sheet's width, with y up from the root.
    pen.translate(width / 2, height);
    pen.scale(width, -width);
    const random = createRandom({ fern: 311, bracken: 313, heather: 317 }[kind]);
    ({ fern: frond, bracken: blade, heather: sprig })[kind](pen, random, height / width);
    return bled(pen.getImageData(0, 0, width, height));
}

function hsl(hue: number, saturation: number, light: number): string
{
    return `hsl(${hue.toFixed(1)} ${saturation.toFixed(1)}% ${light.toFixed(1)}%)`;
}

function line(pen: Pen, x: number, y: number, toX: number, toY: number, width: number, colour: string): void
{
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(toX, toY);
    pen.lineWidth = width;
    pen.strokeStyle = colour;
    pen.stroke();
}

/** A pinna from (x, y) towards `angle` (from the vertical), cut into lobes that shrink to its tip. */
function pinna(pen: Pen, random: Random, { x, y, angle, length, breadth, lobes, light }: { x: number; y: number; angle: number; length: number; breadth: number; lobes: number; light: number }): void
{
    const hue = 84 + 14 * random();
    const [dx, dy] = [Math.sin(angle), Math.cos(angle)];
    const curl = (random() - 0.4) * 0.12;
    const at = (t: number) => [x + (dx + curl * t * dy) * length * t, y + (dy - curl * t * dx) * length * t] as const;
    for (let i = lobes - 1; i >= 0; i--)
    {
        const t = (i + 0.4) / lobes;
        const [px, py] = at(t);
        const size = breadth * (t < 0.12 ? 0.8 : 1) * (1 - t) ** 0.62;
        for (const side of [-1, 1])
        {
            const out = angle + side * (1.12 - 0.5 * t);
            pen.save();
            pen.translate(px, py);
            pen.rotate(-out);
            pen.beginPath();
            pen.ellipse(0, size * 0.52, length / lobes * 0.6, size * 0.56, 0, 0, 2 * Math.PI);
            pen.fillStyle = hsl(hue + 5 * random(), 40 + 10 * random(), light * (0.86 + 0.22 * random()) + (side > 0 ? 2.5 : 0) + 4 * t);
            pen.fill();
            pen.restore();
        }
    }
    const [tx, ty] = at(0.96);
    line(pen, x, y, tx, ty, breadth * 0.13, hsl(hue - 6, 40, light + 3));
}

function frond(pen: Pen, random: Random, tall: number): void
{
    const pairs = 25;
    for (let i = pairs - 1; i >= 0; i--)
    {
        const t = 0.1 + 0.89 * (i + 0.5) / pairs;
        // Widest below the middle, short again near the root.
        const reach = 0.47 * Math.min(1, 0.5 + 2.1 * (t - 0.1)) * (1 - ((t - 0.36) / 0.66) ** 2 * (t > 0.36 ? 1 : 0)) + 0.012;
        for (const side of [-1, 1])
        {
            pinna(pen, random, {
                x: 0,
                y: (t + side * 0.006) * tall,
                angle: side * (1.42 - 0.62 * t + 0.08 * (random() - 0.5)),
                length: reach * (0.92 + 0.14 * random()),
                breadth: Math.min(0.058, 0.02 + reach * 0.11),
                lobes: Math.max(4, Math.round(reach * 34)),
                light: 27 + 9 * random() + 5 * t,
            });
        }
    }
    line(pen, 0, 0, 0, tall * 0.55, 0.022, "hsl(48 34% 34%)");
    line(pen, 0, tall * 0.5, 0, tall * 0.98, 0.011, "hsl(66 36% 38%)");
}

function blade(pen: Pen, random: Random): void
{
    const pairs = 11;
    for (let i = pairs - 1; i >= 0; i--)
    {
        // Far apart at the bottom and closing up towards the tip.
        const t = 0.05 + 0.92 * (1 - (1 - i / pairs) ** 1.4);
        const reach = 0.53 * (1 - t) ** 0.85 + 0.015;
        for (const side of [-1, 1])
        {
            const angle = side * (1.3 - 0.42 * t + 0.07 * (random() - 0.5));
            const [dx, dy] = [Math.sin(angle), Math.cos(angle)];
            const light = 30 + 7 * random();
            const parts = Math.max(3, Math.round(reach * 26));
            // The lower pinnae are feathers themselves.
            if (reach > 0.12)
            {
                for (let j = parts - 1; j >= 0; j--)
                {
                    const s = 0.08 + 0.9 * j / parts;
                    for (const half of [-1, 1])
                    {
                        const length = (Math.min(0.074, reach * 0.19) * (1 - s) ** 0.6 + 0.008) * (0.85 + 0.3 * random());
                        pinna(pen, random, { x: dx * reach * s, y: t + dy * reach * s, angle: angle + half * (1.08 + 0.2 * random()), length, breadth: 0.0118, lobes: 6, light: light * (0.82 + 0.3 * random()) + 5 * s });
                    }
                }
                line(pen, 0, t, dx * reach * 0.97, t + dy * reach * 0.97, 0.005, "hsl(64 36% 40%)");
            }
            else {pinna(pen, random, { x: 0, y: t, angle, length: reach, breadth: 0.02, lobes: 7, light });}
        }
    }
    line(pen, 0, 0, 0, 0.7, 0.014, "hsl(56 34% 38%)");
    line(pen, 0, 0.65, 0, 0.97, 0.007, "hsl(64 36% 40%)");
}

function sprig(pen: Pen, random: Random, tall: number): void
{
    const shoot = (x: number, y: number, angle: number, length: number, flowers: boolean) =>
    {
        const [dx, dy] = [Math.sin(angle), Math.cos(angle)];
        line(pen, x, y, x + dx * length, y + dy * length, 0.018, "hsl(26 26% 25%)");
        const scales = Math.round(length * 62);
        for (let i = 0; i < scales; i++)
        {
            const t = 0.1 + 0.9 * i / scales;
            const bloom = flowers && t > 0.34 && random() < 0.7;
            const out = angle + (i % 2 ? 1 : -1) * (0.55 + 0.5 * random()) * (bloom ? 1.5 : 1);
            const reach = bloom ? 0.042 : 0.05;
            pen.save();
            pen.translate(x + dx * length * t, y + dy * length * t);
            pen.rotate(-out);
            pen.beginPath();
            pen.ellipse(0, reach * 0.6, bloom ? 0.021 : 0.012, reach * 0.62, 0, 0, 2 * Math.PI);
            // Many of the bells have already dried to a pale brown.
            pen.fillStyle = !bloom ? hsl(72 + 26 * random(), 26, 22 + 13 * random()) :
                random() < 0.4 ? hsl(22, 20, 36 + 14 * random()) : hsl(314 + 18 * random(), 16 + 10 * random(), 42 + 16 * random());
            pen.fill();
            pen.restore();
        }
    };
    line(pen, 0, 0, 0, tall * 0.5, 0.032, "hsl(24 24% 22%)");
    for (let i = 0; i < 15; i++)
    {
        const t = 0.12 + 0.6 * i / 15;
        shoot(0, t * tall, (i % 2 ? 1 : -1) * (0.3 + 0.34 * random()), 0.62 + 0.42 * random(), random() < 0.62);
    }
    shoot(0, tall * 0.42, 0.04, tall * 0.54, true);
}

/** The drawing with its colours carried on past its edges, so no dark fringe shows when it is filtered. */
export function bled({ data, width, height }: ImageData): DataTexture
{
    const pixels = new Uint8Array(data);
    const mean = [0, 0, 0];
    let solid = 0;
    for (let i = 0; i < pixels.length; i += 4)
    {
        if ((pixels[i + 3] ?? 0) < 200) {continue;}
        solid++;
        for (let k = 0; k < 3; k++) {mean[k] = (mean[k] ?? 0) + (pixels[i + k] ?? 0);}
    }
    for (let i = 0; i < pixels.length; i += 4)
    {
        const share = (pixels[i + 3] ?? 0) / 255;
        for (let k = 0; k < 3; k++) {pixels[i + k] = (pixels[i + k] ?? 0) * share + (mean[k] ?? 0) / Math.max(1, solid) * (1 - share);}
    }
    const map = new DataTexture(pixels, width, height);
    map.colorSpace = SRGBColorSpace;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
}
