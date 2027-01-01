import { attribute, float, mix, mx_noise_float, normalView, normalWorldGeometry, positionLocal, positionWorld, smoothstep, transformNormalToView } from "three/tsl";
import type { MeshStandardNodeMaterial, Node } from "three/webgpu";

import type { GroundFinish, Layer, LayerContext } from "./layer.ts";
import { snowColour, snowDrifts, snowHold, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { snowTracks } from "./snow-tracks.ts";

// Snow on the shared ground, last of its treatments, so it covers the gravel, the forest floor and
// the far tones of open country alike. The lake's edge stays bare where the waves reach.

/** Snow on level ground under crowns that keep off a share of it. */
export function forestSnow(level: Node<"float">, shelter: Node<"float">, late: Node<"float"> = float(0)): Node<"float">
{
    const slope = smoothstep(0.55, 0.88, normalWorldGeometry.y);
    const patches = snowPatches(0.5).toVar();
    // The drip line is as ragged as the rain's.
    const kept = smoothstep(0.1, 1, shelter.mul(patches.add(0.55))).mul(-0.52).add(1);
    return snowLies(level, slope.mul(kept), patches.add(late));
}

/** Whitens stones and logs at a lake, as far as they rise out of the waves' reach. `depth` is in metres under the water. */
export function shoreSnow(snowCover: LayerContext["snowCover"], depth: Node<"float">): (material: MeshStandardNodeMaterial) => void
{
    const settled = snowLies(snowCover.node, snowHold().mul(smoothstep(-0.05, -0.18, depth)), snowPatches(0.25));
    return material => { snowMaterial(snowCover, material, settled); };
}

/** Covers the ground of the walk and of the streamed tiles. */
export const snowGroundLayer: Layer = {
    name: "snowcover",
    add: context =>
    {
        const { ground, snowCover } = context;
        if (!ground) {return undefined;}
        const tracks = snowTracks(context);
        const finish: GroundFinish = (base, position = positionLocal) =>
        {
            const surface = attribute("surface", "vec4");
            const grain = ground.grain ?? float(0.5);
            const road = ground.roadCover ?? float(0);
            // The highest stones and tufts show longest, and so do the wheel tracks.
            const relief = mix(grain.sub(0.5).mul(0.35), (ground.chips ?? float(0.5)).sub(0.5).mul(0.45).add(surface.y.clamp().mul(0.14)), road);
            const shore = smoothstep(0.25, 1.1, surface.w.add(mx_noise_float(positionWorld.xz.mul(1.1)).mul(0.35)));
            const lies = forestSnow(snowCover.node, attribute("lane", "vec3").z, relief).mul(shore).toVar();
            const marked = tracks.look(lies, relief);
            const smooth = transformNormalToView(marked ? marked.tilt(snowDrifts()) : snowDrifts());
            return {
                positionNode: position,
                colorNode: mix(base.colorNode, marked?.colour ?? snowColour, marked?.lies ?? lies),
                roughnessNode: mix(base.roughnessNode ?? float(0.95), 0.9, marked?.lies ?? lies),
                normalNode: mix(base.normalNode ?? normalView, smooth, (marked?.lies ?? lies).mul(0.85)).normalize(),
            };
        };
        // A treatment of its own for each, so the ground keeps both materials.
        const plain: GroundFinish = (...channels) => finish(...channels);
        let snowy = false;
        const dress = (): void =>
        {
            const added = snowy && ground.addLanes();
            ground.treat("snow", !snowy ? undefined : tracks.on() ? finish : plain, added);
        };
        snowCover.watch(on =>
        {
            snowy = on;
            dress();
        });
        context.fx.watch("tracks", dress);
        return tracks.update;
    },
};
