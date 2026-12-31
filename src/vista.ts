import { attribute, cameraPosition, float, max, mix, normalWorld, normalWorldGeometry, positionLocal, positionWorld, reflect, smoothstep, transformNormalToView, uniform, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, MeshStandardNodeMaterial, Vector2 } from "three/webgpu";

import { countryPaint, countryRoughness } from "./country-paint.ts";
import type { GridSamples } from "./distance-grid.ts";
import { gridReach, outerCountry } from "./distance-grid.ts";
import { ridgeFoot } from "./highland-ridges.ts";
import type { GroundFinish, Layer, LayerContext } from "./layer.ts";
import { mountains } from "./mountains.ts";
import { snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { vistaFeed } from "./vista-feed.ts";
import { horizon } from "./world-tile.ts";

// The view beyond the detailed ground: a coarse landscape that follows the eye out to 2 km, fixed
// land from there to the foot of the mountains, and the mountains. None of it is solid or casts shadows.
//
// The detailed and the coarse ground overlap in a ring. The detailed one takes on the colours of
// the coarse one on the way out, and then the two swap by height: inside the ring the coarse ground
// lies a little lower, outside it the detailed one. Neither ever ends in view, so there is no gap,
// and they cross at an angle instead of fighting for the same depth. Close to the eye the coarse
// ground lies deep below, and shows only until the detailed tiles arrive after a jump.
//
// Water starts as part of the coarse ground, flat and with a plain reflection. As the drawn lake
// takes over, it sinks and becomes that lake's bed.

// Metres from the eye.
const swap = horizon - 2;
const coarseRise = [swap - 24, swap - 2] as const;
const detailSink = [swap, swap + 22] as const;
const detailFade = [70, swap - 18] as const;
// Metres down. More than the two grounds differ by.
const coarseDrop = 1.5;
const coarseDepth = 8;
const detailDrop = 4;

/** Everything from the edge of the detailed ground to the mountains. */
export const vistaLayer: Layer = {
    name: "vista",
    needsOpenCountry: true,
    add: context =>
    {
        const { scene, terrain, ground, fx } = context;
        const eye = uniform(new Vector2());
        const away = positionLocal.xz.sub(eye).length();
        const paint = countryPaint(context.palette);
        ground?.treat("distance", handOver(away, paint));

        const feed = vistaFeed(terrain);
        const middle = uniform(new Vector2());
        const land = coarseGround(context, away, paint);
        const grid = new Mesh(gridGeometry(feed.count, feed.indices), land());
        // A square around the eye is always in view.
        grid.frustumCulled = false;
        const rim = outerCountry(terrain, ridgeFoot.radius, ridgeFoot.depth + 10);
        const beyond = land();
        const off = positionWorld.xz.sub(middle).abs();
        beyond.maskNode = off.x.max(off.y).greaterThan(gridReach - 64);
        const outer = new Mesh(gridGeometry(rim.positions.length / 3, rim.indices, rim), beyond);
        const peaks = mountains(terrain.seed, context.palette, context.snowCover);
        fx.watch("mountains", () => { peaks.show(fx.option("mountains") !== "simple"); });
        peaks.show(fx.option("mountains") !== "simple");
        scene.add(grid, outer, peaks.group);
        context.vista = feed.stats;

        return ({ eye: [x, , z] }) =>
        {
            eye.value.set(x, z);
            const next = feed.update(x, z);
            if (!next) {return;}
            middle.value.set(next.middle.x, next.middle.z);
            for (const [name, values] of channels(next))
            {
                const buffer = grid.geometry.getAttribute(name) as BufferAttribute;
                buffer.array.set(values);
                buffer.needsUpdate = true;
            }
        };
    },
};

type Paint = ReturnType<typeof countryPaint>;

/** Turns the detailed ground into the coarse one on the way out, then lowers it out of the way. */
function handOver(away: Node<"float">, paint: Paint): GroundFinish
{
    return (base, position = positionLocal) =>
    {
        const surface = attribute<"vec4">("surface", "vec4");
        const share = smoothstep(...detailFade, away);
        const gravel = smoothstep(1.2, -1.2, surface.x);
        const plain = transformNormalToView(normalWorld);
        return {
            positionNode: position.sub(vec3(0, smoothstep(...detailSink, away).mul(detailDrop), 0)),
            colorNode: mix(base.colorNode, paint(gravel, surface.w, normalWorld.y), share),
            roughnessNode: mix(base.roughnessNode ?? float(0.95), countryRoughness, share),
            normalNode: base.normalNode ? mix(base.normalNode, plain, share).normalize() : null,
        };
    };
}

function coarseGround({ conditions, lakeShown, snowCover }: LayerContext, away: Node<"float">, paint: Paint): () => MeshStandardNodeMaterial
{
    const country = attribute<"vec3">("country", "vec3");
    const shore = country.y;
    const wet = smoothstep(0.3, -0.3, shore);
    // The bed falls away from the bank, so the drawn water still meets the land at the same line.
    const bed = shore.negate().mul(0.25).clamp(0, 6).mul(lakeShown);
    // Land just above the water, and the bed just below, keep a depth step away from its surface.
    const apart = away.mul(away).mul(2.5e-6).min(2).mul(shore.lessThan(0).select(lakeShown.negate(), 1));
    const near = smoothstep(...coarseRise, away).oneMinus().mul(coarseDrop).add(smoothstep(100, 140, away).oneMinus().mul(coarseDepth));
    const sky = { horizon: uniform(new Color()), zenith: uniform(new Color()), glow: uniform(new Color()) };
    const sunward = uniform(new Color());
    conditions.follow(({ daylight }) =>
    {
        for (const band of ["horizon", "zenith", "glow"] as const) {sky[band].value.setRGB(...daylight.sky[band]);}
        sunward.value.setRGB(...daylight.sun.direction);
    });
    const incident = positionWorld.sub(cameraPosition).normalize();
    const ray = reflect(incident, vec3(0, 1, 0));
    // Low rays end on the mountains. Ripples blur their skyline.
    const open = mix(sky.horizon.rgb.mul(0.38), mix(sky.horizon.rgb, sky.zenith.rgb, ray.y.clamp().sqrt()), smoothstep(0.07, 0.17, ray.y));
    const reflected = open.add(sky.glow.rgb.mul(max(ray.dot(sunward.rgb), 0).pow(6).mul(0.55)));
    const fresnel = ray.y.clamp().oneMinus().pow(5).mul(0.98).add(0.02);
    const water = mix(vec3(0.012, 0.018, 0.02), reflected, fresnel);
    const still = wet.mul(lakeShown.oneMinus());
    // As on the detailed ground, whose shelter and stones are too small to tell from here.
    const settled = snowLies(snowCover.node, smoothstep(0.55, 0.88, normalWorldGeometry.y), snowPatches(4)).mul(smoothstep(0.25, 1.1, shore));
    return () =>
    {
        const material = Object.assign(new MeshStandardNodeMaterial({ roughness: 1 }), {
            positionNode: positionLocal.sub(vec3(0, near.add(bed).sub(apart), 0)),
            colorNode: paint(country.x, shore, normalWorld.y).mul(still.oneMinus()),
            // Its own light, since the water's is all reflected.
            emissiveNode: water.mul(still),
            roughnessNode: countryRoughness,
        });
        snowMaterial(snowCover, material, settled);
        return material;
    };
}

function channels({ positions, normals, surface }: Pick<GridSamples, "positions" | "normals" | "surface">)
{
    return [["position", positions], ["normal", normals], ["country", surface]] as const;
}

function gridGeometry(count: number, indices: Uint16Array, samples?: Pick<GridSamples, "positions" | "normals" | "surface">): BufferGeometry
{
    const empty = () => new Float32Array(3 * count);
    const geometry = new BufferGeometry();
    for (const [name, values] of channels(samples ?? { positions: empty(), normals: empty(), surface: empty() }))
    {
        const buffer = new BufferAttribute(values, 3);
        if (!samples) {buffer.setUsage(DynamicDrawUsage);}
        geometry.setAttribute(name, buffer);
    }
    geometry.setIndex(new BufferAttribute(indices, 1));
    return geometry;
}
