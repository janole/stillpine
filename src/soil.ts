import { attribute, Break, dFdx, dFdy, float, If, Loop, mix, normalGeometry, normalWorldGeometry, positionGeometry, positionLocal, property, smoothstep, texture, uniform, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Vector2, Vector3 } from "three/webgpu";

import type { Board } from "./fx.ts";
import type { Reading, Tap } from "./scan-taps.ts";
import { blendTaps, means, scanSpan, scanTaps } from "./scan-taps.ts";
import type { Scans } from "./scans.ts";

// The scanned ground by distance. Near the eye a dense mesh is displaced by the scan's height, in
// the middle the same height is searched along the view ray (parallax occlusion), and far away the
// scan gives way to its mean colour. Both reliefs are centred on the walked surface and share one
// height, and the parallax takes over exactly the part the displacement gives up, so the bands
// blend without a ring. On steep banks the litter can also be projected from the sides.

/** The bands' options. */
export interface SoilChoice
{
    near: string;
    mid: string;
    far: string;
    steep: string;
}

/** Reads the soil techniques; undefined while every band draws the plain normal map everywhere. */
export function soilChoice(fx: Pick<Board, "option">): SoilChoice | undefined
{
    const choice = { near: fx.option("nearSoil"), mid: fx.option("midSoil"), far: fx.option("farSoil"), steep: fx.option("steepSoil") };
    const plain = choice.near === "normal" && choice.mid === "normal" && choice.far === "normal" && choice.steep === "top";
    return plain ? undefined : choice;
}

/** Metres between a scan's lowest and highest sample. */
const litterRelief = 0.1;
const gravelRelief = 0.045;
// The litter's scan again, this much larger and lower: clods and roots under the litter.
const clodSize = 3.2;
const clodShare = 0.6;
// Highest and lowest relief a ray is searched through.
const top = 0.05;
const bottom = -0.045;
const steps = 14;
// Below this the ray would skim along the ground and smear the scan.
const shallowest = 0.2;

/** Uniforms every soil shader reads: the eye, and the band edges in metres. */
export function soilBands()
{
    const eye = uniform(new Vector3());
    /** Where the displacement starts to fade and where it is gone; zero without the dense ground. */
    const displaced = uniform(new Vector2(-1, 0));
    /** The near, middle and far edges. */
    const edges = uniform(new Vector3(6, 25, 60));
    const distance = positionGeometry.xz.distance(eye.xz);
    return {
        eye,
        edges,
        setDisplaced: (reach: number) =>
        {
            const end = Math.max(reach - 0.2, 0);
            displaced.value.set(end * 0.6 - 0.01, end);
        },
        distance,
        /** The share of the relief the mesh itself carries. */
        lifted: smoothstep(displaced.x, displaced.y, distance).oneMinus(),
        /** Keeps the ground out from under the dense copy. The copy goes on a little, undisplaced, over the ground's edge. */
        beyondPatch: distance.greaterThan(displaced.y),
    };
}

type Bands = ReturnType<typeof soilBands>;
type Sets = Pick<Scans["sets"], "litter" | "gravel" | "moss">;

/** The relief of litter over clods, and of gravel, in metres around the walked surface. */
function relief(litter: Node<"float">, clods: Node<"float">, gravel: Node<"float">, road: Node<"float">): Node<"float">
{
    const mean = means.litter.packed[2];
    const raw = litter.sub(mean).add(clods.sub(mean).mul(clodSize * clodShare)).mul(litterRelief);
    // Hold back the extremes, or a twig's larger copy would stand up as a wall.
    const forest = raw.div(raw.abs().mul(12).add(1));
    return mix(forest, gravel.sub(means.gravel.packed[2]).mul(gravelRelief), road);
}

/** Scan coordinates for the clods, turned so that no twig lies along its larger copy. */
function clodUv(at: Node<"vec3">): Node<"vec2">
{
    return vec2(at.z, at.x.negate()).div(scanSpan * clodSize).add(0.37);
}

/** Wheels press the relief flat, and it ends before the waterline. */
function firmness(): Node<"float">
{
    const surface = attribute("surface", "vec4");
    return smoothstep(0.4, 2, surface.w).mul(surface.y.mul(-0.6).add(1));
}

/** How much of the scan seen from above is used; the rest comes from the sides. */
function topShare(up: Node<"float">): Node<"float">
{
    return smoothstep(0.72, 0.92, up);
}

/** The litter's two side projections: how much each counts, its scan coordinates, and the way it leans the normal. */
function sides(at: Node<"vec3">, normal: Node<"vec3">)
{
    const lean = normal.xz.abs().pow(vec2(4));
    const x = lean.x.div(lean.x.add(lean.y).max(1e-6));
    // Images start at v=0, so v runs down the bank and the map's +Y points up it.
    return [
        { share: x, uv: vec2(at.z, at.y.negate()).div(scanSpan), tilt: (map: Node<"vec3">) => vec3(0, map.y, map.x) },
        { share: x.oneMinus(), uv: vec2(at.x, at.y.negate()).div(scanSpan), tilt: (map: Node<"vec3">) => vec3(map.x, map.y, 0) },
    ];
}

/** Lifts the dense ground's vertices by the scan's height. */
export function displacedPosition({ litter, gravel }: Sets, { lifted }: Bands, { steep }: SoilChoice, seed?: number): Node<"vec3">
{
    // Twigs stay whole and finer grain does not alias at the vertex spacing.
    const read = (map: Sets["litter"]["surface"], taps: Tap[]) => blendTaps(map, taps, (scan, uv) => texture(scan, uv).level(float(3)).rgb).z;
    const at = positionGeometry;
    const taps = scanTaps(at.xz.div(scanSpan), seed);
    const road = smoothstep(-0.49, 0.38, attribute("surface", "vec4").x).oneMinus();
    const clods = read(litter.surface, scanTaps(clodUv(at), seed));
    let height = relief(read(litter.surface, taps), clods, read(gravel.surface, taps), road);
    if (steep === "triplanar")
    {
        const side = sides(at, normalGeometry).map(({ share, uv }) => read(litter.surface, scanTaps(uv, seed)).mul(share)).reduce((sum, value) => sum.add(value));
        height = mix(relief(side, clods, side, float(0)), height, topShare(normalGeometry.y));
    }
    return positionLocal.add(vec3(0, 1, 0).mul(height.mul(lifted).mul(firmness())));
}

/** Reads the scans by band. Run `prepare` before anything uses the reading. */
export function soilReading({ litter, gravel, moss }: Sets, bands: Bands, choice: SoilChoice, cover: Node<"float">, seed?: number): Reading & { prepare: () => void }
{
    const detail = property("vec3", "soilDetail");
    const packed = property("vec3", "soilPacked");
    const tilt = property("vec3", "soilTilt");
    const green = property("vec3", "soilMoss");
    const bare = property("float", "soilBare");
    const triplanar = choice.steep === "triplanar";

    /** How much of the relief the parallax shows at this distance. */
    function searched(): Node<"float">
    {
        const { edges, distance, lifted } = bands;
        const near = smoothstep(edges.x.mul(0.65), edges.x, distance).oneMinus();
        const mid = choice.mid === "parallax" ? smoothstep(edges.y.mul(0.6), edges.y, distance).oneMinus() : float(0);
        if (choice.near === "displaced") {return lifted.oneMinus().mul(mid);}
        return choice.near === "parallax" ? mix(mid, float(1), near) : near.oneMinus().mul(mid);
    }

    function prepare(): void
    {
        // Everything used in more than one branch is worked out before the first.
        const at = positionGeometry.toVar();
        const dx = dFdx(at).div(scanSpan).toVar();
        const dy = dFdy(at).div(scanSpan).toVar();
        const normal = normalWorldGeometry.toVar();
        const road = cover.toVar();
        const firm = firmness().toVar();
        const { distance, eye, edges } = bands;
        const kept = (choice.far === "flat" ? smoothstep(edges.z.mul(0.7), edges.z, distance).oneMinus() : float(1)).toVar();
        const above = (triplanar ? topShare(normal.y) : float(1)).toVar();
        const sought = searched().toVar();
        const amount = sought.mul(firm).mul(above).toVar();
        // Where the soil has depth, by either means.
        const deep = (choice.near === "displaced" ? sought.add(bands.lifted) : sought).mul(firm).clamp().toVar();

        const flatPacked = mix(vec3(...means.litter.packed), vec3(...means.gravel.packed), road).toVar();
        detail.assign(vec3(1));
        packed.assign(flatPacked);
        tilt.assign(vec3(0));
        green.assign(vec3(...means.moss.colour));
        bare.assign(deep.mul(road.oneMinus()));

        If(kept.greaterThan(0).and(firm.greaterThan(0)), () =>
        {
            const colour = vec3(0).toVar();
            const surface = vec3(0).toVar();
            const lean = vec3(0).toVar();
            const mossy = vec3(0).toVar();
            const slide = vec2(0).toVar();
            If(above.greaterThan(0), () =>
            {
                const taps = scanTaps(at.xz.div(scanSpan), seed).map(({ uv, weight }) => ({ uv: uv.toVar(), weight: weight?.toVar() }));
                if (choice.near === "parallax" || choice.mid === "parallax")
                {
                    If(amount.greaterThan(0.01), () => { slide.assign(search(taps, amount)); });
                }
                const shifted = taps.map(({ uv, weight }) => ({ uv: uv.add(slide.div(scanSpan)).toVar(), weight }));
                const read = (map: Sets["litter"]["colour"]) => blendTaps(map, shifted, (scan, place) => texture(scan, place).grad(dx.xz, dy.xz).rgb);
                // Seen from above, the map's +Y points along -Z.
                const leaning = (map: Node<"vec3">) => vec3(map.x.mul(2).sub(1), 0, map.y.mul(-2).add(1));
                const off = road.oneMinus();
                If(off.greaterThan(0), () =>
                {
                    colour.addAssign(read(litter.colour).div(vec3(...means.litter.colour)).mul(off));
                    surface.addAssign(read(litter.surface).mul(off));
                    lean.addAssign(leaning(read(litter.normal)).mul(off));
                    if (seed !== undefined) {mossy.addAssign(read(moss.colour));}
                });
                If(road.greaterThan(0), () =>
                {
                    colour.addAssign(read(gravel.colour).div(vec3(...means.gravel.colour)).mul(road));
                    surface.addAssign(read(gravel.surface).mul(road));
                    lean.addAssign(leaning(read(gravel.normal)).mul(road));
                });
            });
            if (triplanar)
            {
                for (const value of [colour, surface, lean, mossy]) {value.mulAssign(above);}
                sides(at, normal).forEach(({ share, uv, tilt: turn }, i) =>
                {
                    const part = above.oneMinus().mul(share).toVar();
                    If(part.greaterThan(0.004), () =>
                    {
                        const taps = scanTaps(uv, seed);
                        const across = (d: Node<"vec3">) => i === 0 ? vec2(d.z, d.y.negate()) : vec2(d.x, d.y.negate());
                        const read = (map: Sets["litter"]["colour"]) => blendTaps(map, taps, (scan, place) => texture(scan, place).grad(across(dx), across(dy)).rgb);
                        colour.addAssign(read(litter.colour).div(vec3(...means.litter.colour)).mul(part));
                        surface.addAssign(read(litter.surface).mul(part));
                        lean.addAssign(turn(read(litter.normal).mul(2).sub(1)).mul(part));
                        if (seed !== undefined) {mossy.addAssign(read(moss.colour).mul(part));}
                    });
                });
            }
            If(deep.greaterThan(0.01), () =>
            {
                // Light reaches the tops of the relief and fades between them.
                const clods = vec3(means.litter.packed[2]).toVar();
                If(road.lessThan(1), () =>
                {
                    const taps = scanTaps(clodUv(vec3(at.x.add(slide.x), at.y, at.z.add(slide.y))), seed).map(({ uv, weight }) => ({ uv: uv.toVar(), weight: weight?.toVar() }));
                    const across = (d: Node<"vec3">) => vec2(d.z, d.x.negate()).div(clodSize);
                    const read = (map: Sets["litter"]["colour"]) => blendTaps(map, taps, (scan, place) => texture(scan, place).grad(across(dx), across(dy)).rgb);
                    clods.assign(read(litter.surface));
                    const slope = read(litter.normal).mul(2).sub(1).mul(clodShare).mul(deep).mul(road.oneMinus());
                    // This copy's u runs along Z and its v against X.
                    lean.addAssign(vec3(slope.y, 0, slope.x));
                });
                // The scan's own relief is as deep as the clods, so it leans the light as far.
                lean.mulAssign(deep.mul(0.6).add(1));
                const height = relief(surface.z, clods.z, surface.z, road);
                colour.mulAssign(height.mul(20).add(1).clamp(0.3, 1.7).sub(1).mul(deep).add(1));
            });
            detail.assign(mix(vec3(1), colour, kept));
            packed.assign(mix(flatPacked, surface, kept));
            tilt.assign(lean.mul(kept));
            green.assign(mix(green, mossy, kept));
        });

        /** The shift over the ground, in metres, to where the view ray meets the relief. */
        function search(taps: Tap[], share: Node<"float">): Node<"vec2">
        {
            const view = eye.sub(at).normalize().toVar();
            const upward = view.dot(normal).toVar();
            // How far the ray moves over the ground per metre of height.
            const slide = view.sub(normal.mul(upward)).div(upward.max(shallowest)).xz.toVar();
            // Coarser than the picture along the ray, so that no step jumps over what it should meet.
            const finest = dx.dot(dx).min(dy.dot(dy)).max(1e-12).log2().mul(0.5).add(10);
            const level = finest.max(1.5).toVar();
            const clodTaps = scanTaps(clodUv(at), seed).map(({ uv, weight }) => ({ uv: uv.toVar(), weight: weight?.toVar() }));
            const clodSlide = vec2(slide.y, slide.x.negate()).div(scanSpan * clodSize).toVar();
            const heightAt = (y: Node<"float">) =>
            {
                const moved = taps.map(({ uv, weight }) => ({ uv: uv.add(slide.mul(y).div(scanSpan)), weight }));
                const deeper = clodTaps.map(({ uv, weight }) => ({ uv: uv.add(clodSlide.mul(y)), weight }));
                const read = (map: Sets["litter"]["surface"], places = moved) => blendTaps(map, places, (scan, uv) => texture(scan, uv).level(level).rgb).z;
                const a = float(means.litter.packed[2]).toVar();
                const b = float(means.gravel.packed[2]).toVar();
                const c = float(means.litter.packed[2]).toVar();
                If(road.lessThan(1), () =>
                {
                    a.assign(read(litter.surface));
                    c.assign(read(litter.surface, deeper));
                });
                If(road.greaterThan(0), () => { b.assign(read(gravel.surface)); });
                return relief(a, c, b, road).mul(share);
            };
            const stride = float((top - bottom) / steps).mul(share).toVar();
            const y = float(top).mul(share).toVar();
            const gap = y.sub(heightAt(y)).max(0).toVar();
            Loop(steps, () =>
            {
                const next = y.sub(stride).toVar();
                const below = next.sub(heightAt(next)).toVar();
                If(below.lessThanEqual(0), () =>
                {
                    // Meet it between the last two steps.
                    y.subAssign(stride.mul(gap.div(gap.sub(below).max(1e-6))));
                    Break();
                });
                y.assign(next);
                gap.assign(below);
            });
            return slide.mul(y);
        }
    }
    return { detail, packed, tilt, moss: green, bare, prepare };
}
