import type { Scene } from "three/webgpu";
import { Color, DirectionalLight, Fog, HemisphereLight, Object3D } from "three/webgpu";

// Plain overcast daylight for the blockout: a pale sky, hemisphere fill, one soft sun casting
// shadows in a box that follows the walker, and distance fog that hides the world's edge. The
// daylight layer replaces it.

const sky = 0xc3cbce;
const shadowReach = 40;
// From the left and behind at the start, about 40° high.
const sunDirection = [-0.45, 0.66, 0.6] as const;

/** Light that follows the viewer. */
export interface Light
{
    /** Centres the shadow box on a ground position. */
    follow: (x: number, y: number, z: number) => void;
}

/** Adds the sky colour, fog, fill and sun. */
export function addLight(scene: Scene): Light
{
    scene.background = new Color(sky);
    scene.fog = new Fog(sky, 30, 240);
    scene.add(new HemisphereLight(0xd3dbe0, 0x3b3a2a, 1.5));

    const sun = new DirectionalLight(0xfff0dc, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const box = sun.shadow.camera;
    box.left = box.bottom = -shadowReach;
    box.right = box.top = shadowReach;
    box.near = 1;
    box.far = 200;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.05;
    const target = new Object3D();
    sun.target = target;
    scene.add(sun, target);

    return {
        follow: (x, y, z) =>
        {
            target.position.set(x, y, z);
            sun.position.set(x + sunDirection[0] * 100, y + sunDirection[1] * 100, z + sunDirection[2] * 100);
        },
    };
}
