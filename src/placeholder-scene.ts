import { color, float, mix, mx_noise_float, positionLocal, positionWorld } from "three/tsl";
import type { Scene } from "three/webgpu";
import { DirectionalLight, HemisphereLight, IcosahedronGeometry, Mesh, MeshStandardNodeMaterial, PlaneGeometry } from "three/webgpu";

// A stand-in until the first walk: a rough stone on a patch of ground under soft daylight, in
// metres. Both materials are TSL, so the scaffold proves node materials compile on both backends.

/** The placeholder's moving part, advanced by the frame loop. */
export interface Placeholder
{
    /** Poses everything that moves for a time in seconds. */
    update: (seconds: number) => void;
}

/** Adds the placeholder ground, stone and lights to the scene. */
export function addPlaceholder(scene: Scene): Placeholder
{
    scene.background = null;

    const ground = new MeshStandardNodeMaterial({ roughness: 0.95 });
    // Two scales of noise over dark soil and drier patches, so a blank frame is easy to tell apart.
    const patches = mx_noise_float(positionWorld.xz.mul(0.6)).mul(0.5).add(0.5);
    const grain = mx_noise_float(positionWorld.xz.mul(9)).mul(0.15);
    ground.colorNode = mix(color(0x2f2a20), color(0x6b6a45), patches.add(grain).clamp(0, 1));
    const plane = new Mesh(new PlaneGeometry(40, 40), ground);
    plane.rotation.x = -Math.PI / 2;
    plane.receiveShadow = true;
    scene.add(plane);

    const rock = new MeshStandardNodeMaterial({ roughness: 0.8 });
    const speckle = mx_noise_float(positionLocal.mul(7)).mul(0.5).add(0.5);
    rock.colorNode = mix(color(0x6d6a63), color(0xb9b4a8), speckle.mul(float(0.8)).add(positionLocal.y.mul(0.3)));
    const stone = new Mesh(new IcosahedronGeometry(0.5, 3), rock);
    stone.scale.set(1.2, 0.7, 1);
    stone.position.set(0, 0.32, 0);
    stone.castShadow = true;
    scene.add(stone);

    scene.add(new HemisphereLight(0xc9d6e2, 0x3a3326, 1.2));
    const sun = new DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(4, 7, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -4;
    sun.shadow.camera.right = sun.shadow.camera.top = 4;
    scene.add(sun);

    return {
        update: seconds => { stone.rotation.y = seconds * 0.4; },
    };
}
