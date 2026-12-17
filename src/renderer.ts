import type { ToneMapping } from "three/webgpu";
import { PerspectiveCamera, Scene, WebGPURenderer } from "three/webgpu";

import type { Backend, BackendRequest } from "./backend.ts";

// The one place that talks to the GPU and owns the camera's projection. three.js's WebGPURenderer
// draws with WebGPU where the browser has it and falls back to WebGL 2 on its own where it
// doesn't; `?renderer=webgl` forces the fallback so both paths can be compared on one machine.

// Above two device pixels per CSS pixel the extra fill cost buys nothing visible.
const maxPixelRatio = 2;

/** How the linear image becomes the displayed one. */
export interface Look
{
    toneMapping: ToneMapping;
    exposure: number;
}

/** A started renderer with its scene and camera. */
export interface View
{
    canvas: HTMLCanvasElement;
    backend: Backend;
    scene: Scene;
    camera: PerspectiveCamera;
    /** Sets the camera's vertical field of view in degrees. */
    setFieldOfView: (degrees: number) => void;
    /** Draws at most this many device pixels per CSS pixel, or up to the usual two; a fixed `pixelRatio` wins. */
    setPixelLimit: (limit: number | undefined) => void;
    /** Sets the tone mapping and exposure every frame is drawn with. */
    setLook: (look: Look) => void;
    /** Draws the scene once from the camera. */
    draw: () => void;
    /** GPU milliseconds spent in the passes drawn since the last call; undefined without `timing`. */
    gpuTime: () => Promise<number | undefined>;
    /** Calls `frame` before every display refresh with the time in seconds since the page loaded; `null` stops the loop. */
    loop: (frame: ((seconds: number) => void) | null) => void;
}

/** How the view is started: GPU timestamp queries, a fixed pixel ratio instead of the screen's, and the vertical field of view in degrees. */
export interface ViewOptions
{
    timing: boolean;
    pixelRatio: number | undefined;
    fov: number;
}

/** Starts a GPU backend on the canvas; rejects when neither WebGPU nor WebGL 2 is available. */
export async function startView(canvas: HTMLCanvasElement, request: BackendRequest, { timing, pixelRatio, fov }: ViewOptions): Promise<View>
{
    const renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL: request === "webgl", powerPreference: "high-performance", trackTimestamp: timing });
    renderer.shadowMap.enabled = true;
    await renderer.init();
    const backend: Backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl";

    const scene = new Scene();
    // Metres throughout; the near plane sits close enough to look at the ground at one's feet.
    const camera = new PerspectiveCamera(fov, 1, 0.05, 2000);

    let pixelLimit: number | undefined;
    const resize = (): void =>
    {
        renderer.setPixelRatio(pixelRatio ?? Math.min(devicePixelRatio, pixelLimit ?? maxPixelRatio, maxPixelRatio));
        renderer.setSize(innerWidth, innerHeight, false);
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener("resize", resize);

    return {
        canvas,
        backend,
        scene,
        camera,
        setFieldOfView: degrees =>
        {
            camera.fov = degrees;
            camera.updateProjectionMatrix();
        },
        setPixelLimit: limit =>
        {
            pixelLimit = limit;
            resize();
        },
        setLook: look =>
        {
            renderer.toneMapping = look.toneMapping;
            renderer.toneMappingExposure = look.exposure;
        },
        draw: () => { renderer.render(scene, camera); },
        gpuTime: async () => timing ? await renderer.resolveTimestampsAsync() : undefined,
        loop: frame => { void renderer.setAnimationLoop(frame ? time => { frame(time / 1000); } : null); },
    };
}
