import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import type { DirectionalLight, PerspectiveCamera } from "three/webgpu";

import type { Vec3 } from "./daylight.ts";
import { daylight, snapToTexels, sunDirection } from "./daylight.ts";

// How the sun casts shadows, with each setup behind the same small function so their cost can be
// compared with `?fx=shadows:` (or the older `?shadows=`):
//
// - `cascades` (the default): three maps split along the view out to 160 m, fading into each
//   other, so the verge at one's feet gets centimetre texels and far trunks still stand in their
//   shade. three.js's CSMShadowNode (MIT, from the three.js addons) places them and snaps each to
//   its texel grid.
// - `single`: one 80 m box around the walker, snapped to its texel grid; cheaper, but shadows end
//   40 m out.
// - `off`: no shadows, for measuring what they cost.
//
// Both kinds of map are filtered with three.js's PCF, widened to a soft penumbra; the biases keep
// trunks from shadowing themselves without lifting their shadows off the ground.

const cascadeReach = 160;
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

/** Sets the sun up to cast shadows the requested way. The sun must already be in the scene. */
export function castShadows(sun: DirectionalLight, camera: PerspectiveCamera, mode: ShadowMode, mapSize: number): ShadowUpdate
{
    sun.position.set(...scaled(sunDirection, sunDistance));
    sun.target.position.set(0, 0, 0);
    if (mode === "off") {return () => undefined;}

    sun.castShadow = true;
    const { shadow } = sun;
    shadow.mapSize.set(mapSize, mapSize);
    shadow.radius = daylight.penumbra;
    shadow.bias = -0.0003;
    shadow.normalBias = 0.03;

    if (mode === "cascades")
    {
        shadow.camera.near = 1;
        shadow.camera.far = 2 * sunDistance + cascadeReach;
        // Three initializes the cascades from the first render, which can be
        // the oblique mirror. Always fit them to the walking camera.
        class WalkCascades extends CSMShadowNode
        {
            override updateFrustums(): void
            {
                this.camera = camera;
                super.updateFrustums();
            }
        }
        const cascades = new WalkCascades(sun, { cascades: 3, maxFar: cascadeReach, mode: "practical", lightMargin: sunDistance });
        cascades.fade = true;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- three's nodes are typed apart from their classes.
        shadow.shadowNode = cascades;
        // The cascades are cut from the camera's frustum, so they follow a resize.
        let aspect = camera.aspect;
        return () =>
        {
            // Both views use the same maps. Refresh once per scene update.
            for (const light of cascades.lights)
            {
                if (light.shadow)
                {
                    light.shadow.autoUpdate = false;
                    light.shadow.needsUpdate = true;
                }
            }
            if (camera.aspect !== aspect && cascades.camera)
            {
                aspect = camera.aspect;
                cascades.updateFrustums();
            }
        };
    }

    shadow.autoUpdate = false;
    const box = shadow.camera;
    box.left = box.bottom = -singleReach;
    box.right = box.top = singleReach;
    box.near = 1;
    box.far = 2 * sunDistance;
    box.updateProjectionMatrix();
    const texel = 2 * singleReach / mapSize;
    return eye =>
    {
        shadow.needsUpdate = true;
        const centre = snapToTexels(eye, texel);
        sun.target.position.set(...centre);
        sun.position.set(...scaled(sunDirection, sunDistance, centre));
    };
}

function scaled(direction: Vec3, length: number, from: Vec3 = [0, 0, 0]): Vec3
{
    return [from[0] + direction[0] * length, from[1] + direction[1] * length, from[2] + direction[2] * length];
}
