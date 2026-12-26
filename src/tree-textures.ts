import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three/webgpu";

import { createRandom } from "./noise.ts";
import { bled } from "./plant-textures.ts";
import { spruceSheet } from "./spruce-shape.ts";
import type { Stock } from "./tree-placement.ts";

// Original procedural textures. The same fissures drive the colour and relief so a plate
// catches light on the right edge even when walking around the trunk.

/** A periodic field with a whole number of cells around and along the trunk. */
function field(seed: number, columns: number, rows: number)
{
    const random = createRandom(seed);
    const grid = Float32Array.from({ length: columns * rows }, () => random() - 0.5);
    const at = (i: number, j: number): number => grid[((j + rows) % rows) * columns + (i + columns) % columns] ?? 0;
    return (u: number, v: number): number =>
    {
        const x = u * columns;
        const y = v * rows;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const a = x - i;
        const b = y - j;
        return (1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) + b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1));
    };
}

/** Chalky bark with lenticels, broken pine plates or the small round scales of a spruce, tiled over about four metres. */
export function barkTexture(kind: Stock["kind"]): DataTexture
{
    const width = 512;
    const height = 1024;
    const pixels = new Uint8Array(width * height * 4);
    const warp = field(1, 8, 14);
    const grain = field(2, 135, 205);
    const plate = field(3, 22, 16);
    const cracks = field(4, 52, 33);
    const fibre = field(8, 166, 72);
    const stripes = field(5, 14, 380);
    const fleck = field(6, 48, 96);
    const random = createRandom(7);
    for (let y = 0; y < height; y++)
    {
        for (let x = 0; x < width; x++)
        {
            const u = x / width;
            const v = y / height;
            const detail = grain(u, v);
            const chip = fleck(u, v);
            const s = u + warp(u, v) * 0.064 + chip * 0.016 + detail * 0.006;
            const t = v + 0.025 * plate(u, v) + 0.006 * chip;
            const large = plate(s, t);
            const fine = cracks(s, t);
            const grit = detail * 0.32 + (random() - 0.5) * 0.13;
            let value: number;
            if (kind === "birch")
            {
                const line = stripes(u, v + 0.007 * warp(u, v) + 0.002 * detail);
                const scar = Math.max(line - 0.21, large + 0.28 * chip - 0.29);
                value = 0.91 - Math.max(0, scar) * 5 + line * 0.23 + fine * 0.12 + grit * 0.5;
            }
            else if (kind === "spruce")
            {
                const scale = Math.min(1, Math.abs(fine + 0.35 * chip) * 7);
                value = 0.42 + 0.3 * scale + 0.22 * large + 0.3 * chip + fibre(s, t) * 0.16 + grit * 0.9;
            }
            else
            {
                // Split large scales along the grain, leaving a pale lip beside the split.
                const split = fibre(s, t) + chip * 0.18;
                const ridge = Math.min(1, Math.abs(large) * 9, Math.abs(fine) * 13 + 0.14);
                const lip = Math.max(0, 1 - Math.abs(fine - 0.072) * 31);
                value = 0.24 + 0.52 * ridge + lip * 0.21 + split * 0.48 + chip * 0.29 + grit * 1.4;
            }
            const i = 4 * (y * width + x);
            const shade = Math.min(255, Math.max(28, 255 * value));
            pixels[i] = shade;
            pixels[i + 1] = shade;
            pixels[i + 2] = shade;
            pixels[i + 3] = 255;
        }
    }
    const texture = new DataTexture(pixels, width, height);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** One forked spray rooted at bottom centre, with hanging leaves or fans of needles. */
export function sprayTexture(birch: boolean): CanvasTexture
{
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (!ctx) { throw new Error("Cannot draw the foliage texture."); }
    const random = createRandom(birch ? 24 : 93);
    const stroke = (x: number, y: number, ex: number, ey: number, width: number, colour: string): void =>
    {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
    };
    for (let i = 0; i < 18; i++)
    {
        const a = (i % 2 ? 1 : -1) * (0.12 + random() * 0.99);
        const reach = 200 + random() * 208;
        const x = 256 + Math.sin(a) * reach * 0.51;
        const y = 510 - Math.cos(a) * reach;
        stroke(256, 510, x, y, 3, "#514537");
        for (let j = 0; j < 9; j++)
        {
            const f = 0.42 + random() * 0.58;
            const bx = 256 + (x - 256) * f;
            const by = 510 + (y - 510) * f;
            const angle = a + random() * 1.7 - 0.85;
            const dx = Math.sin(angle) * 57;
            const dy = -Math.cos(angle) * 64;
            stroke(bx, by, bx + dx, by + dy, 2, "#615435");
            const light = 24 + random() * 20 + (1 - by / 512) * 13;
            for (let k = 0; k < (birch ? 12 : 46); k++)
            {
                const along = random();
                const px = bx + dx * along;
                const py = by + dy * along;
                const tilt = angle + (random() - 0.5) * 2.7;
                const length = 11 + random() * 20;
                const ex = px + Math.sin(tilt) * length;
                const ey = py - Math.cos(tilt) * length;
                const colour = "hsl(" + (birch ? 76 : 99) + "," + (birch ? 46 : 26) + "%," + (light + random() * 12) + "%)";
                if (birch)
                {
                    ctx.beginPath();
                    ctx.ellipse(ex, ey, 6, 10, tilt, 0, Math.PI * 2);
                    ctx.fillStyle = colour;
                    ctx.fill();
                }
                else { stroke(px, py, ex, ey, 2.4, colour); }
            }
        }
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

/**
 * A spruce's needles, sharing one sheet: a flat frond on the left and twigs hanging from a bough on
 * the right, both with the stem at the top, where v is zero.
 */
export function spruceTexture(): DataTexture
{
    const size = 1024;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) { throw new Error("Cannot draw the spruce's needles."); }
    const random = createRandom(611);
    const stroke = (x: number, y: number, ex: number, ey: number, width: number, colour: string): void =>
    {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
    };
    // A twig bristling with needles, dark in its middle. `angle` is zero towards the tip and `fresh` pales its end.
    const twig = (x: number, y: number, angle: number, length: number, fresh: number, light: number): void =>
    {
        const [dx, dy] = [Math.sin(angle), Math.cos(angle)];
        stroke(x, y, x + dx * length, y + dy * length, 2.4, "#2c251d");
        for (let d = 0; d < length + 4; d += 1.7)
        {
            const at = Math.min(d, length);
            const age = d / (length + 4);
            for (const side of [-1, 1])
            {
                const tilt = angle + side * (d > length ? 0.3 * random() : 0.62 + 0.5 * random());
                const needle = (9 + 5 * random()) * (1 - 0.3 * age);
                const pale = light * (0.62 + 0.7 * random()) + fresh * 13 * age ** 3;
                const [ex, ey] = [x + dx * at + Math.sin(tilt) * needle, y + dy * at + Math.cos(tilt) * needle];
                stroke(x + dx * at, y + dy * at, ex, ey, 1.6, "hsl(" + (116 + 20 * random() - 28 * fresh * age ** 2) + "," + (20 + 10 * random()) + "%," + pale + "%)");
            }
        }
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size / 2 - 3, size);
    ctx.clip();
    const middle = (spruceSheet.frond[0] + spruceSheet.frond[1]) / 2 * size;
    // Older growth fills the middle, too deep to tell its needles apart.
    for (let y = 0; y < 900; y += 14)
    {
        const s = y / 1000;
        const wide = 150 * Math.min(1, 0.4 + 1.8 * s) * (1 - s ** 2.2) * (0.75 + 0.35 * random());
        for (const side of [-1, 1]) {stroke(middle, y, middle + side * wide, y + wide * (0.75 + 0.4 * random()), 9, "hsl(110,22%," + (4 + 2.5 * random()) + "%)");}
    }
    // Lower twigs show dark through the gaps between the upper ones.
    for (const upper of [false, true])
    {
        for (let y = 6; y < 930; y += upper ? 37 : 30)
        {
            for (const side of [-1, 1])
            {
                const s = y / 1000;
                const length = 252 * Math.min(1, 0.45 + 1.8 * s) * (1 - s ** 2.4) * (upper ? 0.62 + 0.46 * random() : 0.5 + 0.3 * random());
                const angle = side * ((upper ? 0.92 : 1.12) - 0.38 * s + 0.2 * (random() - 0.5));
                const start = y + 20 * random();
                const light = upper ? 15 : 7;
                for (let d = 34 + 22 * random(); upper && d < length * 0.85; d += 34 + 16 * random())
                {
                    const fork = random() < 0.5 ? -1 : 1;
                    twig(middle + Math.sin(angle) * d, start + Math.cos(angle) * d, angle + fork * (0.6 + 0.2 * random()), (length - d) * 0.42 + 8, 0.7, 13);
                }
                twig(middle, start, angle, length, upper ? 1 : 0.2, light);
            }
        }
    }
    twig(middle, 0, 0, 985, 0.6, 15);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(size / 2 + 3, 0, size / 2 - 3, size);
    ctx.clip();
    const top = spruceSheet.curtain[0] * size;
    for (let y = 8; y < 1000; y += 19)
    {
        // Combs of twigs of all lengths, longest in the middle of the bough.
        const length = 480 * (0.22 + 0.78 * random() ** 1.5) * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, y / 940)));
        const angle = Math.PI / 2 + 0.3 * (random() - 0.5);
        for (let d = 40; d < length * 0.8; d += 55 + 40 * random())
        {
            twig(top + d, y + Math.cos(angle) * d, angle + (random() < 0.5 ? -1 : 1) * 0.6, 24 + 30 * random(), 0.4, 11);
        }
        twig(top, y, angle, length, 0.8, 14);
    }
    ctx.restore();
    return bled(ctx.getImageData(0, 0, size, size));
}
