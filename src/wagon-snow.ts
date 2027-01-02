import { float, mix, normalGeometry, normalView, normalWorld, positionLocal, smoothstep, step, transformNormalToView, vec3 } from "three/tsl";
import type { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Node } from "three/webgpu";

import type { DrivingFrame } from "./driving.ts";
import type { LayerContext } from "./layer.ts";
import { isSurface } from "./shell-parts.ts";
import { snowDrifts, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { createVehicleSnow } from "./vehicle-snow.ts";
import type { CarValues } from "./wagon-look.ts";
import { wheelSunk, wornValues } from "./wagon-look.ts";

// Snow on the 4×4's shell, as deep as on the ground around it. Everything is read in the body's own
// space, so it stays put on the paint while the car drives, pitches and rolls.

/** Longest step between two frames that still counts as driving, in seconds. */
const longest = 2;

/** 1 outside the cabin and on the outer faces, 0 where the body keeps the snow off. The wipers' own small frame falls inside. */
function openToSky(p: Node<"vec3">): Node<"float">
{
    // Out to the panes, along the raked windscreen in front.
    const windscreen = p.y.sub(0.15).max(0).mul(0.365).sub(0.99);
    const cabin = step(p.x.abs(), 0.963).mul(step(p.y, 0.66)).mul(step(windscreen, p.z)).mul(step(p.z, 2.2));
    // Below the doors only the bumpers stick out; the rest is frame and wheel housing.
    const under = step(p.y, -0.44).mul(step(-2.21, p.z)).mul(step(p.z, 2.14));
    return cabin.oneMinus().mul(under.oneMinus());
}

/** Lays snow on `material` where it `lies`, over its gloss, its metal and its clear coat too. `soft` is the snow's own normal in the mesh's space. */
function cover(snowCover: LayerContext["snowCover"], material: MeshStandardNodeMaterial, lies: Node<"float">, soft?: Node<"vec3">): void
{
    snowMaterial(snowCover, material, lies);
    const coat = material as MeshStandardNodeMaterial & Partial<Pick<MeshPhysicalNodeMaterial, "clearcoatNode">>;
    const { roughnessNode, emissiveNode, clearcoatNode, metalnessNode, normalNode } = coat;
    const bare = lies.oneMinus();
    const snowy = {
        roughness: mix((roughnessNode ?? float(0.8)) as Node<"float">, 0.9, lies),
        emissive: ((emissiveNode ?? vec3(0)) as Node<"vec3">).mul(bare),
        clearcoat: clearcoatNode && (clearcoatNode as Node<"float">).mul(bare),
        metalness: metalnessNode && (metalnessNode as Node<"float">).mul(bare),
        normal: soft && mix((normalNode ?? normalView) as Node<"vec3">, transformNormalToView(soft), lies.mul(0.85)).normalize(),
    };
    snowCover.watch(on =>
    {
        material.roughnessNode = on ? snowy.roughness : roughnessNode;
        material.emissiveNode = on ? snowy.emissive : emissiveNode;
        if (snowy.normal) {material.normalNode = on ? snowy.normal : normalNode;}
        if (snowy.metalness) {material.metalnessNode = on ? snowy.metalness : metalnessNode;}
        if (clearcoatNode) {coat.clearcoatNode = on ? snowy.clearcoat : clearcoatNode;}
        material.needsUpdate = true;
    });
}

/** Lays snow on the shell's `material` and on a spare drawn with the `wheel`'s. Returns how to join it to the scene, and then how each car keeps its own. */
export function wagonSnow(material: MeshStandardNodeMaterial, wheel: MeshStandardNodeMaterial)
{
    return ({ snowCover, weather }: Pick<LayerContext, "snowCover" | "weather">) =>
    {
        const { bonnet, roof } = wornValues();

        const p = positionLocal;
        const onRoof = step(0.66, p.y);
        const patches = snowPatches(0.14, undefined, p).toVar();
        // The wind clears each panel from its front edge backwards, raggedly. The mirrors go with the bonnet.
        const along = mix(smoothstep(-2.3, -1, p.z), smoothstep(-0.8, 2.3, p.z), onRoof);
        const reached = mix(step(p.z, -0.74).mul(step(-0.1, p.y)), 1, onRoof);
        const left = mix(bonnet, roof, onRoof);
        const swept = smoothstep(0, 0.25, left.oneMinus().mul(2.05).sub(along.mul(0.8)).sub(patches.clamp().mul(0.8)).sub(0.05)).mul(reached);
        // Deep snow fills the grooves between the roof's ribs, but not the sides of what stands above them.
        const filled = step(0.745, p.y).mul(step(p.y, 0.775)).mul(smoothstep(0.55, 0.95, snowCover.node));
        // It hangs over rounded edges a little further than on stones. It slides off the lamps.
        const hold = smoothstep(0.2, 0.68, normalGeometry.y).max(filled).mul(openToSky(p)).mul(isSurface("lamp").add(isSurface("chrome")).oneMinus());
        const lies = snowLies(snowCover.node, hold.mul(swept.oneMinus()), patches).toVar();

        const soft = snowDrifts(mix(normalGeometry, vec3(0, 1, 0), filled.mul(0.8)), p.xz.div(1.7));
        cover(snowCover, material, lies, soft);
        // A spare hangs still, so snow stays on it. Nothing lies on a wheel that rolls.
        const spare = step(wheelSunk(), -0.5);
        cover(snowCover, wheel, snowLies(snowCover.node, smoothstep(0.2, 0.68, normalWorld.y).mul(spare), patches).toVar());

        return (car: Pick<CarValues, "bonnet" | "roof">) =>
        {
            const snow = createVehicleSnow();
            let last: number | undefined;
            let run: number | undefined;
            const update = (vehicle: Pick<DrivingFrame, "run" | "speed">, time: number): void =>
            {
                const seconds = last === undefined ? 0 : time - last;
                last = time;
                if (run !== vehicle.run) {snow.reset();}
                ({ run } = vehicle);
                snow.advance(seconds > 0 && seconds < longest ? seconds : 0, { speed: vehicle.speed, falling: weather.snow(), level: snowCover.level() });
                Object.assign(car, snow.left());
            };
            return { update, state: () => ({ ...snow.left() }) };
        };
    };
}
