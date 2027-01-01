import { attribute, cameraPosition, clamp, Discard, float, Fn, fract, instanceIndex, max, min, mix, mx_noise_float, positionGeometry, positionWorld, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { AddEquation, CustomBlending, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NodeMaterial, OneFactor, OneMinusSrcAlphaFactor, Scene, Vector2 } from "three/webgpu";

import type { View } from "./renderer.ts";
import type { Traces } from "./traces.ts";
import { traceShapes, traceSize } from "./traces.ts";

// A list of marks (traces.ts) as the ground's shader sees it: a picture of the ground from above that
// follows the eye, so a pixel costs the same few readings however many marks lie there and however
// often they cross. The list alone would need a loop over every mark near a pixel, and a tyre that
// turns on the spot has no bound on those. Two windows lie side by side in one texture, a sharp one
// around the feet and a coarse one out to where a track is a hair wide. They move in whole steps of
// several pixels, so nothing shifts on the ground. Everything is redrawn from the list when a mark,
// the healing or the window changes, and never while the scene stands still.
//
// Red is how deep the ground is pressed, green what was pushed up beside the mark, blue the ridges
// that the sole or the tread left standing. A later mark replaces an earlier one where it pressed.

const pixels = 2048;
/** Metres along a side of each window, and how far from the eye it takes over from the next or fades out. */
const windows = {
    near: { size: 25.6, from: 8, to: 10 },
    far: { size: 204.8, from: 72, to: 92 },
} as const;
type Name = keyof typeof windows;
// Whole steps keep the smaller copies of the picture in place as well.
const snap = 16;
/** Metres around a mark for what it pushes up. */
const margin = 0.1;
/** Healing between two drawings. */
const healing = 1 / 100;

/** What the ground shows at a place. */
export interface TraceReading
{
    /** How deep the ground is pressed, from 0 to 1: about 0.75 under a tyre that rolls, more where it digs. */
    pressed: Node<"float">;
    /** What was pushed up beside a mark, from 0 to 1. */
    pushed: Node<"float">;
    /** Ridges left standing in the mark, from 0 to 1. */
    ridges: Node<"float">;
    /** How steeply the mark's walls rise along x and z. */
    slope: Node<"vec2">;
}

/** Draws a list of marks for the ground around the eye, with memory taken at the first mark. */
export function createTraceMap(traces: Traces, addMap: View["addMap"])
{
    const empty = new DataTexture(new Uint8Array(4), 1, 1);
    empty.needsUpdate = true;
    const map = texture(empty);
    const middles = { near: uniform(new Vector2(Infinity, Infinity)), far: uniform(new Vector2(Infinity, Infinity)) };
    const healed = uniform(0);
    const count = uniform(0);
    const scene = new Scene();
    const geometry = quads(traces);
    for (const name of ["near", "far"] as const)
    {
        const mesh = new Mesh(geometry, stamp(name, middles[name], healed, count, traces.most));
        mesh.frustumCulled = false;
        scene.add(mesh);
    }
    let version = -1;
    let due = false;
    let added = false;
    const start = () =>
    {
        added = true;
        addMap({ width: 2 * pixels, height: pixels, scene, idle: () => !due, ready: result => { map.value = result; }, drawn: () => { due = false; } });
    };

    /** The place in the texture for a point of the ground. */
    const spot = (name: Name, at: Node<"vec2">): Node<"vec2"> =>
    {
        const inside = clamp(at.sub(middles[name]).div(windows[name].size).add(0.5), 0.001, 0.999);
        return vec2(inside.x.add(name === "near" ? 0 : 1).mul(0.5), inside.y);
    };
    const height = ({ r, g, b }: { r: Node<"float">; g: Node<"float">; b: Node<"float"> }, depth: number): Node<"float"> =>
        r.mul(b.mul(-0.35).add(1)).mul(-depth).add(g.mul(r.oneMinus()).mul(depth * 0.45));

    return {
        /** Takes the list into the next frame, around the eye. */
        update: (x: number, z: number): void =>
        {
            const marks = traces.count();
            if (!marks && !added) {return;}
            if (!added) {start();}
            for (const name of ["near", "far"] as const)
            {
                const { size, to } = windows[name];
                const middle = middles[name].value;
                if (Math.max(Math.abs(x - middle.x), Math.abs(z - middle.y)) < (size / 2 - to) * 0.8) {continue;}
                const stride = size / pixels * snap;
                middle.set(Math.round(x / stride) * stride, Math.round(z / stride) * stride);
                due = true;
            }
            if (traces.version() !== version)
            {
                const first = traces.takeDirty();
                const grown = first < marks;
                if (grown || !marks || traces.healed() - healed.value > healing || traces.healed() < healed.value)
                {
                    version = traces.version();
                    healed.value = traces.healed();
                    due = true;
                }
                if (grown) {geometry.send(first, marks);}
            }
            count.value = marks;
            geometry.instanceCount = marks;
        },
        /** Reads the map at the ground that is drawn, for a ground that gives way by `depth` metres. Call it once per shader and share the result. */
        read: (depth: number): TraceReading =>
        {
            const flat = positionWorld.xz;
            const away = flat.sub(cameraPosition.xz).length().toVar();
            // The floor of a mark lies lower than the ground that is drawn, so the eye meets it further on.
            const glance = flat.sub(cameraPosition.xz).div(max(cameraPosition.y.sub(positionWorld.y), 0.3)).toVar();
            const first = map.sample(spot("near", flat)).r.mul(smoothstep(4, 8, away).oneMinus());
            const at = flat.add(glance.div(max(glance.length().mul(0.5), 1)).mul(first).mul(depth)).toVar();
            const seen = (name: Name): Node<"float"> => smoothstep(windows[name].from, windows[name].to, away).oneMinus();
            const near = seen("near").toVar();
            const far = seen("far").toVar();
            const sample = (name: Name, dx = 0, dz = 0) => map.sample(spot(name, at.add(vec2(dx, dz)))).toVar();
            const here = { near: sample("near"), far: sample("far") };
            const mixed = mix(here.far.mul(far), here.near, near).toVar();
            const slope = (): Node<"vec2"> =>
            {
                const [close, wide] = (["near", "far"] as const).map(name =>
                {
                    const reach = windows[name].size / pixels * 1.25;
                    const level = height(here[name], depth);
                    return vec2(height(sample(name, reach), depth).sub(level), height(sample(name, 0, reach), depth).sub(level)).div(reach);
                }) as [Node<"vec2">, Node<"vec2">];
                return mix(wide.mul(far), close, near);
            };
            return { pressed: mixed.r, pushed: mixed.g.mul(mixed.r.oneMinus()), ridges: mixed.b.mul(mixed.r), slope: slope().toVar() };
        },
    };
}

/** One quad per mark, with the list's own numbers as attributes. */
function quads(traces: Traces)
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const buffer = new InstancedInterleavedBuffer(traces.marks, traceSize);
    buffer.setUsage(DynamicDrawUsage);
    for (const [index, name] of ["ends", "sides", "shape", "state"].entries()) {geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, index * 4));}
    return Object.assign(geometry, {
        /** Passes on the marks from `first` up to `end`. */
        send: (first: number, end: number) =>
        {
            buffer.addUpdateRange(first * traceSize, (end - first) * traceSize);
            buffer.needsUpdate = true;
        },
    });
}

/** Draws the marks into one window. */
function stamp(name: Name, middle: Node<"vec2">, healed: Node<"float">, count: Node<"float">, most: number): NodeMaterial
{
    const { size } = windows[name];
    const texel = size / pixels;
    const ends = attribute("ends", "vec4");
    const sides = attribute("sides", "vec4");
    const shape = attribute("shape", "vec4");
    const state = attribute("state", "vec4");
    const index = instanceIndex.toFloat();
    const { x: across, y: along } = positionGeometry;

    const length = shape.y;
    const print = step(0.5, shape.w);
    const way = ends.zw.sub(ends.xy).div(max(ends.zw.sub(ends.xy).length(), 1e-4));
    // Stretches meet edge to edge, so that they join; a print has room all around it.
    const reach = print.mul(margin);
    const forward = mix(reach.negate(), length.add(reach), along);
    const wide = across.mul(shape.x.add(margin));
    const at = ends.xy.add(way.mul(forward)).add(mix(sides.xy, sides.zw, along).mul(wide));
    const place = varying(at.sub(middle).div(size / 2));
    const world = varying(at);
    const point = varying(vec2(wide, forward));
    const form = varying(shape);
    // The oldest fade out before they are dropped.
    const kept = smoothstep(0, most * 0.1, float(most).sub(count.sub(index)));
    const depth = varying(vec3(state.x, state.y, healed.sub(state.z).oneMinus().clamp().mul(kept)));

    const material = new NodeMaterial();
    material.side = DoubleSide;
    material.depthTest = material.depthWrite = false;
    material.transparent = true;
    material.blending = CustomBlending;
    material.blendEquation = AddEquation;
    material.blendSrc = OneFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
    material.vertexNode = vec4(at.sub(middle).div(size / 2).mul(vec2(0.5, -1)).add(vec2(name === "near" ? -0.5 : 0.5, 0)), 0, 1);
    material.fragmentNode = Fn(() =>
    {
        // The other window begins right beside this one.
        Discard(max(place.x.abs(), place.y.abs()).greaterThan(1));
        const half = form.x.toVar();
        const kind = form.w;
        const boot = step(traceShapes.boot.kind - 0.5, kind).toVar();
        const patch = step(0.5, kind).mul(boot.oneMinus()).toVar();
        const t = point.y.div(max(form.y, 1e-3)).toVar();

        // Metres outside the mark, negative within it.
        const rolled = point.x.abs().sub(half);
        const corner = vec2(point.x.abs().sub(half), point.y.sub(form.y.mul(0.5)).abs().sub(form.y.mul(0.5))).add(0.04).toVar();
        const box = max(corner, 0).length().add(min(max(corner.x, corner.y), 0)).sub(0.04);
        const outside = mix(mix(rolled, box, patch), sole(point, form.z, t, half), boot).toVar();
        const fine = name === "near";
        if (fine) {outside.addAssign(mx_noise_float(world.mul(17)).mul(0.012).add(mx_noise_float(world.mul(5)).mul(0.006)).mul(mix(1, 0.4, boot)));}

        const soft = Math.max(0.011, texel * 0.6);
        const within = smoothstep(soft, -soft, outside).toVar();
        const scuff = depth.y;
        const strength = depth.z;
        // Lifted soil stands close to the edge and runs out; torn ground throws up more.
        const rim = smoothstep(-0.005, 0.02, outside).mul(smoothstep(0.02, margin * 0.95, outside).oneMinus())
            .mul(fine ? mx_noise_float(world.mul(9)).mul(0.5).add(0.75) : 0.7).mul(mix(0.55, 1, scuff)).mul(mix(1, 0.7, boot)).mul(patch.oneMinus());
        const ridges = fine ? mix(tread(point.x.div(half), point.y.add(form.z)), lugs(point, t), boot).mul(scuff.mul(0.85).oneMinus()) : float(0.35);
        const sunk = mix(depth.x, 1, scuff.mul(0.9));
        return vec4(within.mul(sunk).mul(strength), rim.clamp().mul(strength), within.mul(ridges), within);
    })();
    return material;
}

/** Metres outside a boot's sole: a round heel, a narrow waist and a broad ball that leans inwards. */
function sole(point: Node<"vec2">, side: Node<"float">, t: Node<"float">, half: Node<"float">): Node<"float">
{
    const inwards = smoothstep(0.25, 0.7, t).mul(0.012).sub(0.004).mul(side);
    const waist = smoothstep(0.12, 0.36, t).mul(smoothstep(0.38, 0.62, t).oneMinus()).mul(0.2);
    const broad = mix(0.78, 1, smoothstep(0.35, 0.68, t)).sub(waist);
    const ends = t.mul(2).sub(1).clamp(-1, 1).abs().pow(5).oneMinus().sqrt();
    const beyond = max(t.sub(1), t.negate()).max(0).mul(traceShapes.boot.length);
    return max(point.x.add(inwards).abs().sub(half.mul(broad).mul(ends)), beyond.sub(0.001));
}

/** The gaps between a tyre's blocks: a wavy groove along the middle and slanted ones to the shoulders. */
function tread(v: Node<"float">, along: Node<"float">): Node<"float">
{
    const slanted = fract(along.add(v.abs().mul(0.045)).add(step(0, v).mul(0.045)).div(0.09)).sub(0.5).abs();
    const across = smoothstep(0.3, 0.42, slanted).mul(smoothstep(0.12, 0.3, v.abs()));
    const groove = smoothstep(0.17, 0.06, v.abs());
    return max(across, groove.mul(0.8));
}

/** The gaps between the lugs of a sole, with a step before the heel. */
function lugs(point: Node<"vec2">, t: Node<"float">): Node<"float">
{
    const bars = smoothstep(0.24, 0.42, fract(point.y.add(point.x.abs().mul(0.25)).div(0.042)).sub(0.5).abs());
    const arch = smoothstep(0.26, 0.31, t).mul(smoothstep(0.38, 0.45, t).oneMinus());
    return max(bars.mul(0.55), arch.mul(0.8));
}
