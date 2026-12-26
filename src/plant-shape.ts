import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three/webgpu";

import type { Deadwood } from "./deadwood.ts";
import { logSizes, stumpSizes } from "./deadwood.ts";
import type { Random } from "./noise.ts";
import { createNoise2, createRandom } from "./noise.ts";
import type { PlantKind } from "./plant-placement.ts";

// The mixed plants as low triangle meshes in metres around one buried pivot. How each one grows
// (fronds arching out of a shuttlecock, bracken's flat blade on a single stalk, heather as a dome of
// thin stems, moss as overlapping cushions) is ported from the generators in rallybench-film
// (https://github.com/matthewthedude/rallybench-film, assets/veg_floor.py at 54c4b27, MIT License,
// Copyright (c) 2026 @matthewabides; the notice is in index.html), with its thousands of leaves
// replaced by a few bent strips under a drawn texture. `near` only adds rows and leaves along the
// same curves, so a plant keeps its outline when its detail changes.

const tau = 2 * Math.PI;

class Shape
{
    readonly positions: number[] = [];
    readonly colours: number[] = [];
    readonly coords: number[] = [];
    readonly indices: number[] = [];

    vertex(p: Vector3, colour: Color, strength: number, u = 0, v = 0): number
    {
        this.positions.push(p.x, p.y, p.z);
        this.colours.push(colour.r * strength, colour.g * strength, colour.b * strength);
        this.coords.push(u, v);
        return this.positions.length / 3 - 1;
    }

    /** A strip bent along `path`, `width(t)` metres wide, whose middle lies `fold` times its half-width below its edges. The texture's root is at v = 1. */
    strip(path: readonly Vector3[], { side, width, fold, shade, crease = true }: Strip): void
    {
        const last = path.length - 1;
        const widest = Math.max(...path.map((_, i) => width(i / last)));
        const across = crease ? [-1, 0, 1] : [-1, 1];
        let before = -1;
        for (const [i, p] of path.entries())
        {
            const t = i / last;
            const half = width(t) / 2;
            const along = (path[Math.min(last, i + 1)] ?? p).clone().sub(path[Math.max(0, i - 1)] ?? p).normalize();
            const up = side.clone().cross(along).normalize();
            const first = this.positions.length / 3;
            for (const s of across)
            {
                const lift = (Math.abs(s) - 0.5) * fold * half;
                this.vertex(p.clone().addScaledVector(side, s * half).addScaledVector(up, lift), white, shade(t) * (s === 0 ? 0.85 : 1), 0.5 + s * width(t) / widest / 2, 1 - t);
            }
            for (let k = 0; before >= 0 && k + 1 < across.length; k++)
            {
                const [a, b] = [before + k, first + k];
                this.indices.push(a, a + 1, b, b, a + 1, b + 1);
            }
            before = first;
        }
    }

    /** A thin three-sided stem that takes its colour from one spot of the texture. */
    stem(path: readonly Vector3[], width: number, colour: Color, shade: (t: number) => number, u = 0.5, v = 1): void
    {
        for (const [i, p] of path.entries())
        {
            const next = path[i + 1];
            const t = i / (path.length - 1);
            for (let k = 0; k < 3; k++)
            {
                const angle = k * tau / 3;
                this.vertex(p.clone().add(new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(width * (1 - 0.5 * t))), colour, shade(t), u, v);
            }
            const j = this.positions.length / 3 - 3;
            for (let k = 0; next && k < 3; k++) {this.indices.push(j + k, j + 3 + k, j + (k + 1) % 3, j + (k + 1) % 3, j + 3 + k, j + 3 + (k + 1) % 3);}
        }
    }

    geometry(): BufferGeometry
    {
        const shape = new BufferGeometry();
        shape.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
        shape.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
        shape.setAttribute("uv", new Float32BufferAttribute(this.coords, 2));
        shape.setIndex(this.indices);
        shape.computeVertexNormals();
        return shape;
    }
}

interface Strip
{
    side: Vector3;
    width: (t: number) => number;
    fold: number;
    shade: (t: number) => number;
    crease?: boolean;
}

const white = new Color(1, 1, 1);

function outward(angle: number, reach = 1, y = 0): Vector3
{
    return new Vector3(Math.cos(angle) * reach, y, Math.sin(angle) * reach);
}

/** Points along a stem that leaves `from` at `rise` radians above the horizon and bends by `bend(t)`, in the direction `heading(t)`. */
function grow(from: Vector3, length: number, rows: number, rise: (t: number) => number, heading: (t: number) => number): Vector3[]
{
    // Always the same fine steps, so fewer rows still follow the same curve.
    const steps = 24;
    const p = from.clone();
    const path = [p.clone()];
    for (let i = 0; i < steps; i++)
    {
        const t = (i + 0.5) / steps;
        const flat = Math.cos(rise(t));
        p.add(new Vector3(Math.cos(heading(t)) * flat, Math.sin(rise(t)), Math.sin(heading(t)) * flat).multiplyScalar(length / steps));
        if ((i + 1) * rows % steps < rows) {path.push(p.clone());}
    }
    return path;
}

/** One plant of a kind. */
export function plantShape(kind: PlantKind, variant: number, seed: number, near: boolean): BufferGeometry
{
    const random = createRandom(seed + 2003 + 97 * variant);
    const shape = new Shape();
    const grower = { fern, bracken, heather, lingonberry, moss, shrub, sedge }[kind];
    grower(shape, random, near, variant);
    return shape.geometry();
}

function fern(shape: Shape, random: Random, near: boolean, variant: number): void
{
    // Young and upright, full, or old and spread out.
    const fronds = [8, 11, 10][variant] ?? 10;
    const spread = [0.1, 0.3, 0.55][variant] ?? 0.3;
    for (let i = 0; i < fronds; i++)
    {
        const angle = (i + (random() - 0.5) * 0.6) / fronds * tau;
        const old = Math.min(1, spread + random() * 0.55);
        const length = (0.6 + 0.26 * random()) * (0.88 + 0.12 * old);
        const rise = 1.36 - 0.62 * old;
        const droop = 1.05 + 0.75 * random();
        const twist = (random() - 0.5) * 0.7;
        const path = grow(outward(angle, 0.025, -0.02), length, near ? 8 : 4, t => rise - droop * t ** 1.5, t => angle + twist * t * t);
        const light = 0.86 + 0.28 * random();
        shape.strip(path, {
            side: outward(angle + twist * 0.5 - Math.PI / 2),
            width: t => length * 0.34 * Math.min(1, 0.45 + 2.2 * t, 0.3 + 2.1 * (1 - t)),
            fold: 0.28,
            shade: t => light * (0.3 + 0.75 * Math.min(1, t * 1.7)),
            crease: near,
        });
    }
}

function bracken(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const stalks = [1, 2, 3][variant] ?? 2;
    const green = new Color(0.8, 0.85, 0.6);
    const start = random() * tau;
    for (let i = 0; i < stalks; i++)
    {
        const angle = start + i * 2.4 + (random() - 0.5) * 0.6;
        const height = 0.5 + 0.24 * random();
        const lean = 1.44 - 0.14 * random();
        const foot = outward(angle + 0.8, stalks > 1 ? 0.06 + 0.1 * random() : 0, -0.03);
        const stalk = grow(foot, height, near ? 3 : 2, t => lean - 0.3 * t ** 3, () => angle);
        const light = 0.88 + 0.24 * random();
        shape.stem(stalk, 0.0055, green, t => light * (0.32 + 0.5 * t), 0.5, 0.985);
        const crook = stalk.at(-1) ?? foot;
        // The blade carries on from the stalk and turns over until it lies almost flat.
        const length = 0.52 + 0.18 * random();
        const tilt = 0.55 + 0.25 * random();
        const blade = (heading: number, reach: number, rise: number, droop: number, rows: number, breadth: number) =>
        {
            shape.strip(grow(crook, reach, rows, t => rise - droop * t, () => heading), {
                side: outward(heading - Math.PI / 2),
                width: t => reach * breadth * Math.max(0.06, Math.min(1, 6 * t + 0.1, 1.1 * (1 - t) + 0.05)),
                fold: 0.22,
                shade: t => light * (0.62 + 0.42 * t),
                crease: near,
            });
        };
        blade(angle, length, tilt, 0.95, near ? 6 : 3, 0.98);
        // The lowest pair is nearly a frond each and holds the blade up like a tripod.
        for (const s of [-1, 1]) {blade(angle + s * (1.12 + 0.15 * random()), length * (0.62 + 0.1 * random()), tilt * 0.62, 0.72, near ? 4 : 2, 0.72);}
    }
}

function heather(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const stems = near ? 34 : 17;
    const radius = [0.17, 0.22, 0.25][variant] ?? 0.2;
    for (let i = 0; i < 34; i++)
    {
        const out = Math.sqrt((i + 0.5) / 34);
        const angle = i * 2.4 + (random() - 0.5) * 0.5;
        const length = (0.24 + 0.1 * random()) * (1 - 0.12 * out);
        const rise = 1.48 - 0.86 * out + (random() - 0.5) * 0.2;
        const light = 0.8 + 0.4 * random();
        const turn = random() * tau;
        // Every other stem from afar, broad enough to fill the gaps.
        if (i % (34 / stems) >= 1) {continue;}
        shape.strip(grow(outward(angle, radius * 0.42 * out, -0.02), length, near ? 3 : 2, t => rise + 0.32 * t, () => angle), {
            // Turned at random, so the dome is full from every side.
            side: outward(turn, 1, 0).addScaledVector(outward(angle), -0.4).normalize(),
            width: () => near ? 0.085 : 0.125,
            fold: 0,
            shade: t => light * (0.24 + 0.86 * t),
            crease: false,
        });
    }
}

function lingonberry(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const stems = [13, 16, 19][variant] ?? 16;
    const radius = [0.16, 0.2, 0.23][variant] ?? 0.2;
    const dark = new Color(0x2c4a22);
    const fresh = new Color(0x6f8c3a);
    const red = new Color(0xa3170f);
    const wood = new Color(0x6d5236);
    for (let i = 0; i < stems; i++)
    {
        const angle = i * 2.4 + random();
        const root = outward(angle, radius * Math.sqrt((i + 0.4) / stems), -0.015);
        const height = 0.07 + 0.065 * random();
        const lean = angle + (random() - 0.5) * 2;
        const tip = root.clone().add(outward(lean, height * 0.45, height + 0.015));
        if (near) {shape.stem([root, tip], 0.0016, wood, t => 0.4 + 0.4 * t);}
        const leaves = 9;
        const young = random() < 0.3 ? 0.7 : 0.12;
        for (let j = 0; j < leaves; j++)
        {
            const t = 0.22 + 0.78 * (j + 0.5) / leaves;
            const heading = lean + j * 2.4 + (random() - 0.5) * 0.5;
            const length = (0.019 + 0.009 * random()) * (near ? 1 : 1.7);
            const lift = 0.35 + 0.5 * random();
            const colour = dark.clone().lerp(fresh, young * t * (0.5 + 0.5 * random()));
            if (!near && j % 3 !== 1) {continue;}
            const base = root.clone().lerp(tip, t);
            const axis = outward(heading, Math.cos(lift) * length, Math.sin(lift) * length);
            const side = outward(heading + Math.PI / 2, length * 0.3);
            const middle = base.clone().addScaledVector(axis, 0.55);
            const strength = 0.5 + 0.75 * t;
            const a = shape.vertex(base, colour, strength * 0.7);
            const c = shape.vertex(base.clone().add(axis), colour, strength * 1.15);
            const b = shape.vertex(middle.clone().sub(side), colour, strength * 1.2);
            const d = shape.vertex(middle.clone().add(side), colour, strength * 1.2);
            // Leathery leaves with their edges curled down from the midrib.
            const m = shape.vertex(middle.add(new Vector3(0, length * 0.13, 0)), colour, strength);
            shape.indices.push(a, m, b, b, m, c, a, d, m, m, d, c);
        }
        if (random() < 0.4)
        {
            const cluster = Math.floor(2 + 3 * random());
            for (let j = 0; j < cluster; j++)
            {
                const at = tip.clone().add(outward(j * 2.1 + random(), 0.008 + 0.004 * random(), -0.006 - 0.006 * random()));
                if (near || j === 0) {berry(shape, at, near ? 0.0045 : 0.009, red);}
            }
        }
    }
}

function berry(shape: Shape, at: Vector3, radius: number, colour: Color): void
{
    const top = shape.vertex(at.clone().add(new Vector3(0, radius, 0)), colour, 1.3);
    const bottom = shape.vertex(at.clone().sub(new Vector3(0, radius, 0)), colour, 0.5);
    const ring = [0, 1, 2, 3].map(k => shape.vertex(at.clone().add(outward(k * tau / 4, radius)), colour, 0.95));
    for (const [k, a] of ring.entries())
    {
        const b = ring[(k + 1) % 4] ?? a;
        shape.indices.push(top, b, a, bottom, a, b);
    }
}

function moss(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const radius = [0.16, 0.22, 0.28][variant] ?? 0.2;
    const height = [0.075, 0.085, 0.1][variant] ?? 0.08;
    const noise = createNoise2(Math.floor(random() * 1e6));
    // One large cushion with smaller ones leaning on it.
    const domes = [{ x: 0, z: 0, r: radius * 0.7, h: height }];
    for (let i = 0; i < 3 + variant; i++)
    {
        const { x, z } = outward(i * 2.4 + random(), radius * (0.35 + 0.35 * random()));
        domes.push({ x, z, r: radius * (0.34 + 0.26 * random()), h: height * (0.5 + 0.4 * random()) });
    }
    const surface = (x: number, z: number) =>
    {
        const top = Math.max(...domes.map(dome => dome.h * (1 - (Math.hypot(x - dome.x, z - dome.z) / dome.r) ** 2.3)));
        return Math.max(-0.03, top) * (1 + 0.25 * noise(x * 16, z * 16)) + 0.007 * noise(x * 45, z * 45) - 0.006;
    };
    const [rings, sides] = near ? [8, 20] : [3, 10];
    const green = new Color(1, 1, 1);
    const centre = shape.vertex(new Vector3(0, surface(0, 0), 0), green, 1);
    for (let j = 1; j <= rings; j++)
    {
        for (let k = 0; k < sides; k++)
        {
            const p = outward(k * tau / sides, radius * 1.15 * j / rings);
            p.y = surface(p.x, p.z);
            // The gaps between the cushions stay dark.
            shape.vertex(p, green, 0.45 + 0.65 * Math.min(1, Math.max(0, p.y / height * 1.6)));
            const a = centre + 1 + (j - 1) * sides + k;
            const b = centre + 1 + (j - 1) * sides + (k + 1) % sides;
            if (j === 1) {shape.indices.push(centre, b, a);}
            else {shape.indices.push(a, a - sides, b, b, a - sides, b - sides);}
        }
    }
}

/** A knee-high bush of arching twigs in small leaves, broad enough to close up with its neighbours. */
function shrub(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const twigs = [15, 18, 21][variant] ?? 18;
    const spread = [0.2, 0.26, 0.32][variant] ?? 0.26;
    const dark = new Color(0x2f5426);
    const fresh = new Color(0x7d9a48);
    const wood = new Color(0x5e4a30);
    for (let i = 0; i < twigs; i++)
    {
        const out = Math.sqrt((i + 0.5) / twigs);
        const angle = i * 2.4 + random() * 0.6;
        const length = (0.56 + 0.26 * random()) * (1 - 0.15 * out);
        const rise = 1.45 - 0.75 * out;
        const path = grow(outward(angle, spread * 0.35 * out, -0.02), length, 4, t => rise - 0.7 * t * t, () => angle);
        if (near) {shape.stem([path[0], path[2], path[4]].filter(p => p !== undefined), 0.0032, wood, t => 0.3 + 0.4 * t);}
        const leaves = 21;
        const young = random() * 0.5;
        for (let j = 0; j < leaves; j++)
        {
            const t = 0.2 + 0.8 * (j + 0.5) / leaves;
            const heading = angle + j * 2.4 + random() * 0.6;
            const reach = (0.044 + 0.026 * random()) * (near ? 1 : 1.75);
            const lift = random() * 0.8 - 0.15;
            const colour = dark.clone().lerp(fresh, young + 0.5 * t * random());
            if (!near && j % 3 !== 1) {continue;}
            const step = Math.min(3, Math.floor(t * 4));
            const base = (path[step] ?? outward(angle)).clone().lerp(path[step + 1] ?? outward(angle), t * 4 - step);
            const axis = outward(heading, Math.cos(lift) * reach, Math.sin(lift) * reach);
            const side = outward(heading + Math.PI / 2, reach * 0.29, reach * 0.1);
            const middle = base.clone().addScaledVector(axis, 0.5);
            const strength = 0.32 + 0.8 * t;
            const a = shape.vertex(base, colour, strength * 0.7);
            const b = shape.vertex(middle.clone().sub(side), colour, strength);
            const c = shape.vertex(base.clone().add(axis), colour, strength * 1.15);
            const d = shape.vertex(middle.add(side), colour, strength * 1.1);
            shape.indices.push(a, d, b, b, d, c);
        }
    }
}

/** A tussock of long blades that arch over, some of them straw. */
function sedge(shape: Shape, random: Random, near: boolean, variant: number): void
{
    const blades = [54, 66, 78][variant] ?? 66;
    const straw = new Color(0xb39a5e);
    const green = new Color(0x92a552);
    for (let i = 0; i < blades; i++)
    {
        const angle = random() * tau;
        // Evenly from the upright middle to the outside, so the few blades seen from afar stand as tall.
        const out = i / blades;
        const length = (0.6 + 0.16 * random()) * (1 - 0.3 * out);
        const colour = random() < 0.2 ? straw : green;
        const light = 0.8 + 0.4 * random();
        if (!near && i % 3) {continue;}
        const path = grow(outward(angle, 0.1 * out, -0.02), length, near ? 4 : 2, t => 1.5 - 0.5 * out - (0.7 + out) * t * t, () => angle);
        const side = outward(angle + Math.PI / 2, near ? 0.005 : 0.012);
        let before = -1;
        for (const [j, p] of path.entries())
        {
            const t = j / (path.length - 1);
            const half = side.clone().multiplyScalar(1 - 0.92 * t);
            const first = shape.vertex(p.clone().sub(half), colour, light * (0.22 + 0.85 * t));
            shape.vertex(p.clone().add(half), colour, light * (0.28 + 0.85 * t));
            if (before >= 0) {shape.indices.push(before, before + 1, first, first, before + 1, first + 1);}
            before = first;
        }
    }
}

/** A stump or log with its axis up or along x. The `bare` attribute is one where the wood shows and zero on bark. */
export function deadwoodShape(kind: Deadwood["kind"], variant: number, seed: number): BufferGeometry
{
    const random = createRandom(seed + 3001 + 89 * variant + (kind === "log" ? 7 : 0));
    const noise = createNoise2(Math.floor(random() * 1e6));
    const shape = new Shape();
    const bare: number[] = [];
    const bark = new Color(0.23, 0.14, 0.085);
    const rot = new Color(0x6f5c45);
    const sides = 14;
    const put = (p: Vector3, wood: boolean, strength: number, u: number, v: number) =>
    {
        bare.push(wood ? 1 : 0);
        return shape.vertex(p, wood ? rot : bark, strength, u, v);
    };
    const skin = (rows: readonly (readonly Vector3[])[], turned: boolean, strength: (row: number) => number, v: (row: number) => number) =>
    {
        for (const [j, row] of rows.entries())
        {
            for (const [k, p] of row.entries())
            {
                const at = put(p, false, strength(j), k / sides, v(j));
                if (!j || !k) {continue;}
                const [a, b, c, d] = [at - sides - 2, at - sides - 1, at - 1, at];
                if (turned) {shape.indices.push(a, b, c, c, b, d);}
                else {shape.indices.push(a, c, b, b, c, d);}
            }
        }
    };
    const cap = (rim: readonly Vector3[], middle: Vector3, flipped: boolean) =>
    {
        const inner = rim.map(p => p.clone().lerp(middle, 0.45));
        const rows = [rim, inner].map((row, j) => row.map(p => put(p, true, j ? 0.62 : 1, 0, 0)));
        const heart = put(middle, true, 0.4, 0, 0);
        for (let k = 0; k < sides; k++)
        {
            const [a = 0, b = 0, c = 0, d = 0] = [rows[0]?.[k], rows[0]?.[k + 1], rows[1]?.[k], rows[1]?.[k + 1]];
            const faces = [[a, c, b], [b, c, d], [c, heart, d]];
            for (const [x = 0, y = 0, z = 0] of faces) {shape.indices.push(...flipped ? [x, z, y] : [x, y, z]);}
        }
    };
    if (kind === "stump")
    {
        const { radius, height } = stumpSizes[variant] ?? stumpSizes[0];
        const roots = 4 + Math.floor(random() * 3);
        const phase = random() * tau;
        // Broken off, not sawn: one side stands higher.
        const rim = (angle: number) => height * (0.9 + 0.16 * Math.cos(angle - phase) + 0.2 * noise(Math.cos(angle) * 2.2, Math.sin(angle) * 2.2));
        const levels = [-0.14, 0.02, 0.12, 0.3, 0.65, 1];
        const rows = levels.map((level, j) => Array.from({ length: sides + 1 }, (_, k) =>
        {
            const angle = k % sides * tau / sides;
            const flare = Math.exp(-Math.max(0, level) * 7);
            const root = Math.max(0, Math.cos(roots * (angle - phase))) ** 2;
            const wide = radius * (1 + flare * (0.22 + 0.75 * root) + 0.07 * noise(Math.cos(angle) * 3 + j, Math.sin(angle) * 3));
            return outward(angle, wide, level * (level > 0.5 ? rim(angle) : height));
        }));
        skin(rows, false, j => j < 2 ? 0.5 : 0.75 + 0.05 * j, j => (levels[j] ?? 0) * height / 4);
        cap(rows.at(-1) ?? [], new Vector3(0, height * 0.72, 0), false);
    }
    else
    {
        const { length, butt, tip } = logSizes[variant] ?? logSizes[0];
        const rows = 9;
        const phase = random() * tau;
        const ring = (j: number) => Array.from({ length: sides + 1 }, (_, k) =>
        {
            const angle = k % sides * tau / sides;
            const t = j / rows;
            const radius = (butt + (tip - butt) * t) * (1 + 0.09 * noise(t * 7 + phase, Math.cos(angle) * 1.5) + 0.05 * noise(t * 19, Math.sin(angle) * 2));
            const ragged = j === 0 || j === rows ? 0.05 * noise(Math.cos(angle) * 2 + phase, Math.sin(angle) * 2 + j) : 0;
            const sway = 0.03 * Math.sin(t * Math.PI + phase);
            return new Vector3((t - 0.5) * length + ragged, Math.cos(angle) * radius, Math.sin(angle) * radius + sway);
        });
        const rings = Array.from({ length: rows + 1 }, (_, j) => ring(j));
        skin(rings, true, () => 0.95, j => j / rows * length / 4);
        const middle = (row: readonly Vector3[], inset: number) => row.slice(1).reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(sides).add(new Vector3(inset, 0, 0));
        const [first = [], last = []] = [rings[0], rings.at(-1)];
        cap(first, middle(first, 0.05), false);
        cap(last, middle(last, -0.05), true);
        // The stubs of its branches.
        for (let i = 0; i < 4; i++)
        {
            const t = 0.25 + 0.17 * i + 0.1 * random();
            const angle = (random() - 0.5) * 2.4;
            const from = new Vector3((t - 0.5) * length, Math.cos(angle) * butt * 0.7, Math.sin(angle) * butt * 0.7);
            const out = new Vector3(0.35, Math.cos(angle), Math.sin(angle)).multiplyScalar(0.1 + 0.14 * random());
            const before = shape.positions.length / 3;
            limb(shape, from, from.clone().add(out), 0.02 + 0.012 * random(), bark);
            for (let k = before; k < shape.positions.length / 3; k++) {bare.push(0);}
        }
    }
    const geometry = shape.geometry();
    geometry.setAttribute("bare", new Float32BufferAttribute(bare, 1));
    return geometry;
}

function limb(shape: Shape, from: Vector3, to: Vector3, radius: number, colour: Color): void
{
    const axis = to.clone().sub(from).normalize();
    const side = axis.clone().cross(new Vector3(1, 0.1, 0)).normalize();
    const first = shape.positions.length / 3;
    for (let k = 0; k < 4; k++)
    {
        shape.vertex(from.clone().addScaledVector(side, radius), colour, 0.8, k / 4, 0);
        shape.vertex(to.clone().addScaledVector(side, radius * 0.6), colour, 1, k / 4, 0.1);
        side.applyAxisAngle(axis, tau / 4);
        const [a, b] = [first + 2 * k, first + 2 * ((k + 1) % 4)];
        shape.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    shape.indices.push(first + 1, first + 3, first + 5, first + 1, first + 5, first + 7);
}
