import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import { float, texture, uniform, vec2 } from "three/tsl";
import type { DepthTexture, DirectionalLight, LightShadow, Node, PerspectiveCamera } from "three/webgpu";

import type { Daylight, Vec3 } from "./daylight.ts";
import { snapToTexels } from "./daylight.ts";

// How the sun casts shadows, with each setup behind the same small function so their cost can be
// compared with `?fx=shadows:` (or the older `?shadows=`):
//
// - `cascades` (the default): three maps split along the view as far as the daylight asks, fading into each
//   other, so the verge at one's feet gets centimetre texels and far trunks still stand in their
//   shade. three.js's CSMShadowNode (MIT, from the three.js addons) places them and snaps each to
//   its texel grid.
// - `single`: one 80 m box around the walker, snapped to its texel grid; cheaper, but shadows end
//   40 m out.
// - `off`: no shadows, for measuring what they cost.
//
// Both kinds of map are filtered with three.js's PCF, widened to a soft penumbra; the biases keep
// trunks from shadowing themselves without lifting their shadows off the ground.

const singleReach = 40;
const sunDistance = 200;

/** How the sun casts shadows. */
export type ShadowMode = "cascades" | "single" | "off";

/** The switchboard's option as a mode; anything unknown casts cascades. */
export function shadowMode(option: string): ShadowMode
{
    return option === "off" || option === "single" ? option : "cascades";
}

/** Repositions the shadows for a new eye position; returns nothing to do when there are none. */
export type ShadowUpdate = (eye: Vec3) => void;

/** Sets the sun up to cast shadows the requested way. The sun must already be in the scene. `maps` lists the shadow maps, nearest first, once a frame has been drawn; disposing the sun frees the rest. A light whose sun can hide behind the cloud takes new numbers in `turn`, all but the reach. */
export function castShadows(sun: DirectionalLight, camera: PerspectiveCamera, mode: ShadowMode, mapSize: number, daylight: Daylight): { follow: ShadowUpdate; turn: (daylight: Daylight) => void; maps: () => readonly LightShadow[]; dispose: () => void }
{
    const { reach, penumbra } = daylight.shadows;
    let sunDirection = daylight.sun.from ?? daylight.sun.direction;
    let { lift } = daylight.shadows;
    const radius = uniform(penumbra);
    const changing = daylight.cleared !== undefined;
    const turn = (next: Daylight): void =>
    {
        if (!changing) {return;}
        sunDirection = next.sun.from ?? next.sun.direction;
        ({ lift } = next.shadows);
        radius.value = next.shadows.penumbra;
        sun.position.set(...scaled(sunDirection, sunDistance));
    };
    sun.position.set(...scaled(sunDirection, sunDistance));
    sun.target.position.set(0, 0, 0);
    if (mode === "off") {return { follow: () => undefined, turn, maps: () => [], dispose: () => undefined };}

    sun.castShadow = true;
    const { shadow } = sun;
    shadow.mapSize.set(mapSize, mapSize);
    shadow.radius = penumbra;
    shadow.bias = -0.0003;
    shadow.normalBias = 0.03;

    const smooth = (map?: LightShadow): void =>
    {
        if (lift && map) {(map as LightShadow & { filterNode?: unknown }).filterNode = evenFilter(changing ? radius : penumbra, mapSize);}
    };
    smooth(shadow);

    if (mode === "cascades")
    {
        shadow.camera.near = 1;
        shadow.camera.far = 2 * sunDistance + reach;
        // Three initializes the cascades from the first render, which can be
        // the oblique mirror. Always fit them to the walking camera.
        class WalkCascades extends CSMShadowNode
        {
            override updateFrustums(): void
            {
                this.camera = camera;
                super.updateFrustums();
                // The cascades' own shadows are clones, which leave the filter behind.
                for (const light of this.lights) {smooth(light.shadow);}
            }
        }
        const cascades = new WalkCascades(sun, { cascades: 3, maxFar: reach, mode: "practical", lightMargin: sunDistance });
        cascades.fade = true;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- three's nodes are typed apart from their classes.
        shadow.shadowNode = cascades;
        // The cascades are cut from the camera's frustum, so they follow a resize.
        let { aspect, fov } = camera;
        const follow = () =>
        {
            // The overcast keeps the cascades of its first field of view, and its frames with them.
            if ((camera.aspect !== aspect || lift && camera.fov !== fov) && cascades.camera)
            {
                ({ aspect, fov } = camera);
                cascades.updateFrustums();
            }
            // Both views use the same maps. Refresh once per scene update.
            for (const light of cascades.lights)
            {
                if (light.shadow)
                {
                    light.shadow.autoUpdate = false;
                    light.shadow.needsUpdate = true;
                    const { left, right } = light.shadow.camera;
                    if (lift) {light.shadow.normalBias = lift * (right - left) / mapSize;}
                }
            }
        };
        // three.js leaves the cascades' own maps behind when the sun is disposed.
        const dispose = () =>
        {
            for (const node of (cascades as unknown as { _shadowNodes: { dispose: () => void }[] })._shadowNodes) {node.dispose();}
        };
        return { follow, turn, maps: () => cascades.lights.flatMap(({ shadow: map }) => map ?? []), dispose };
    }

    shadow.autoUpdate = false;
    const box = shadow.camera;
    box.left = box.bottom = -singleReach;
    box.right = box.top = singleReach;
    box.near = 1;
    box.far = 2 * sunDistance;
    box.updateProjectionMatrix();
    const texel = 2 * singleReach / mapSize;
    const follow = (eye: Vec3) =>
    {
        if (lift) {shadow.normalBias = lift * texel;}
        shadow.needsUpdate = true;
        const centre = snapToTexels(eye, texel, sunDirection);
        sun.target.position.set(...centre);
        sun.position.set(...scaled(sunDirection, sunDistance, centre));
    };
    return { follow, turn, maps: () => [shadow], dispose: () => undefined };
}

// Nine even taps instead of three's five scattered ones, whose grain shows as a weave where a low
// sun draws each texel out over the ground.
function evenFilter(radius: number | Node<"float">, mapSize: number)
{
    const step = typeof radius === "number" ? radius * 0.6 / mapSize : radius.mul(0.6 / mapSize);
    const offset = (x: number, y: number) => typeof step === "number" ? vec2(x * step, y * step) : vec2(x, y).mul(step);
    return ({ depthTexture, shadowCoord }: { depthTexture: DepthTexture; shadowCoord: Node<"vec3"> }) =>
    {
        const taps = [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y =>
            texture(depthTexture, shadowCoord.xy.add(offset(x, y))).compare(shadowCoord.z).r.mul((2 - Math.abs(x)) * (2 - Math.abs(y)) / 16)));
        return taps.reduce<Node<"float">>((sum, tap) => sum.add(tap), float(0));
    };
}

function scaled(direction: Vec3, length: number, from: Vec3 = [0, 0, 0]): Vec3
{
    return [from[0] + direction[0] * length, from[1] + direction[1] * length, from[2] + direction[2] * length];
}
