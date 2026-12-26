import { cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, getScreenPosition, getViewPosition, screenUV, texture, vec2, vec4, viewportDepthTexture, viewportSharedTexture } from "three/tsl";
import type { Box3, Node, Object3D, Texture, ToneMapping } from "three/webgpu";
import { Frustum, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, NodeMaterial, PerspectiveCamera, Plane, QuadMesh, RenderTarget, Scene, Vector3, Vector4, WebGLCoordinateSystem, WebGPURenderer } from "three/webgpu";

import type { Backend, BackendRequest } from "./backend.ts";
import type { Scans } from "./scans.ts";
import { loadScans } from "./scans.ts";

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
    floatTargets: boolean;
    scene: Scene;
    camera: PerspectiveCamera;
    /** Sets the camera's vertical field of view in degrees. */
    setFieldOfView: (degrees: number) => void;
    /** Draws at most this many device pixels per CSS pixel, or up to the usual two; a fixed `pixelRatio` wins. */
    setPixelLimit: (limit: number | undefined) => void;
    /** Sets the tone mapping and exposure every frame is drawn with. */
    setLook: (look: Look) => void;
    /** Registers a horizontal mirror: a mesh, or a group of them with one reflection. */
    addMirror: (surface: Object3D) => Mirror | undefined;
    /** Capture linear colour and depth before a transparent draw when supported. */
    sceneCopy: () => SceneCopy | undefined;
    /** Draws a node over the whole view into a small linear texture before every frame, until disposed. Nothing when the device can't. */
    addScreenPass: (pass: ScreenPass) => { dispose: () => void } | undefined;
    /** Transcodes and uploads the optional material library for the active device. */
    preloadScans: () => Promise<Scans>;
    /** Draws the scene once from the camera. */
    draw: () => void;
    /** Draw calls in the last frame, including reflections and shadow passes. */
    drawCalls: () => number;
    /** What the GPU holds: counts, and the bytes of all buffers and textures. */
    memory: () => { geometries: number; textures: number; programs: number; bytes: number };
    /** GPU milliseconds spent in the passes drawn since the last call; undefined while not timing. */
    gpuTime: () => Promise<number | undefined>;
    /** Whether timestamp queries can be turned on: WebGPU with the feature, or `timing` from the start. */
    timingAvailable: boolean;
    /** Turns timestamp queries on or off while drawing, if available; `timing` keeps them on. */
    setTiming: (on: boolean) => void;
    /** Calls `frame` before every display refresh with the time in seconds since the page loaded; `null` stops the loop. */
    loop: (frame: ((seconds: number) => void) | null) => void;
}

/** A full-view pass, `height` pixels high at the view's shape. */
export interface ScreenPass
{
    height: number;
    /** Builds what to draw, asked again before each frame until it has everything it reads. */
    node: () => Node<"vec4"> | undefined;
    /** Whether the next frame can do without it. It is drawn once regardless, so that its shader is ready. */
    idle?: () => boolean;
    /** Runs before each draw, with the camera placed. */
    update?: () => void;
    /** Receives the result's texture once it has been drawn. */
    ready: (result: Texture) => void;
}

/** How the view is started: GPU timestamp queries throughout, a fixed pixel ratio instead of the screen's, and the vertical field of view in degrees. */
export interface ViewOptions
{
    timing: boolean;
    pixelRatio: number | undefined;
    fov: number;
}

/** Starts a GPU backend on the canvas; rejects when neither WebGPU nor WebGL 2 is available. */
export async function startView(canvas: HTMLCanvasElement, request: BackendRequest, { timing, pixelRatio, fov }: ViewOptions): Promise<View>
{
    // Ask for timestamps on WebGPU too, so the switchboard can time frames while its panel is open;
    // three.js reads the flag on every pass. WebGL 2's timer is only kept when asked for.
    const renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL: request === "webgl", powerPreference: "high-performance", trackTimestamp: timing || request !== "webgl" });
    renderer.shadowMap.enabled = true;
    await renderer.init();
    const backend: Backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl";
    // The typings leave the backend's flag out; WebGPU clears it when the device lacks the feature.
    const tracking = renderer.backend as unknown as { trackTimestamp: boolean };
    const timingAvailable = timing || backend === "webgpu" && tracking.trackTimestamp;
    let timed = timing;
    tracking.trackTimestamp = timed;

    const gl = backend === "webgl" ? renderer.getContext() as WebGL2RenderingContext : undefined;
    const supportsFloat = !gl || gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
    const scene = new Scene();
    // Metres throughout; the near plane sits close enough to look at the ground at one's feet.
    const camera = new PerspectiveCamera(fov, 1, 0.05, 2000);

    camera.coordinateSystem = renderer.coordinateSystem;
    const mirrors = new Map<Object3D, () => void>();
    const passes = new Set<ReturnType<typeof screenPass>>();
    let pixelLimit: number | undefined;
    const resize = (): void =>
    {
        renderer.setPixelRatio(pixelRatio ?? Math.min(devicePixelRatio, pixelLimit ?? maxPixelRatio, maxPixelRatio));
        renderer.setSize(innerWidth, innerHeight, false);
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
    };
    let calls = 0;
    resize();
    window.addEventListener("resize", resize);

    return {
        canvas,
        backend,
        floatTargets: !!supportsFloat,
        scene,
        camera,
        setFieldOfView: degrees =>
        {
            if (camera.fov === degrees) {return;}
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
        addMirror: surface =>
        {
            if (!supportsFloat) {return undefined;}
            const pass = mirrorPass(renderer, scene, camera, surface, mirrors);
            mirrors.set(surface, pass.draw);
            return pass;
        },
        addScreenPass: pass =>
        {
            if (!supportsFloat) {return undefined;}
            const added = screenPass(renderer, camera, pass);
            passes.add(added);
            return {
                dispose: () =>
                {
                    passes.delete(added);
                    added.dispose();
                },
            };
        },
        sceneCopy: () => supportsFloat ? sceneCopy(!!gl) : undefined,
        preloadScans: async () =>
        {
            const start = performance.now();
            const { KTX2Loader } = await import("three/addons/loaders/KTX2Loader.js");
            const loader = new KTX2Loader().detectSupport(renderer);
            return loadScans(loader, map => { renderer.initTexture(map); }, start);
        },
        draw: () =>
        {
            const before = renderer.info.render.drawCalls;
            if (passes.size > 0) {camera.updateMatrixWorld();}
            for (const pass of passes) {pass.draw();}
            for (const reflect of mirrors.values()) {reflect();}
            renderer.render(scene, camera);
            calls = renderer.info.render.drawCalls - before;
        },
        drawCalls: () => calls,
        memory: () =>
        {
            const { geometries, textures, programs, total } = renderer.info.memory;
            return { geometries, textures, programs, bytes: total };
        },
        gpuTime: async () => timed ? await renderer.resolveTimestampsAsync() : undefined,
        timingAvailable,
        setTiming: on =>
        {
            timed = timing || on && timingAvailable;
            tracking.trackTimestamp = timed;
        },
        loop: frame => { void renderer.setAnimationLoop(frame ? time => { frame(time / 1000); } : null); },
    };
}

/** Linear, fogged scene and its world-to-clip transform. */
export interface Mirror
{
    texture: Texture;
    projection: Matrix4;
    /** Override the mesh origin for a batch holding several waterlines. */
    level?: number;
    /** Where the surface can be seen, in world metres. Nothing is reflected without any. */
    regions: readonly Box3[];
    /** Share of the view's width that is reflected. Growing it spreads what a first reflection costs over some frames. */
    share: number;
}

/** Reflect the eye and basis across a horizontal plane, flipping camera up to preserve handedness. */
export function mirrorCamera(eye: PerspectiveCamera, mirror: PerspectiveCamera, level: number, share = 1): void
{
    mirror.coordinateSystem = eye.coordinateSystem;
    mirror.fov = eye.fov;
    mirror.aspect = eye.aspect;
    mirror.near = eye.near;
    mirror.far = eye.far;
    mirror.position.copy(eye.position);
    mirror.quaternion.copy(eye.quaternion);
    mirror.position.y = 2 * level - eye.position.y;
    mirror.quaternion.x *= -1;
    mirror.quaternion.z *= -1;
    mirror.updateMatrixWorld();
    // Leave room for waves to bend rays past the edges of the main view.
    mirror.zoom = eye.zoom / 1.25 / share;
    mirror.updateProjectionMatrix();

    // Make the water plane the near clip plane. Keep the opposite far corner
    // fixed, mapping the plane to z = -w on GL or z = 0 on WebGPU.
    const plane = new Plane(new Vector3(0, 1, 0), -level).applyMatrix4(mirror.matrixWorldInverse);
    const { x, y, z } = plane.normal;
    const clip = new Vector4(x, y, z, plane.constant);
    const corner = new Vector4(Math.sign(x), Math.sign(y), 1, 1).applyMatrix4(mirror.projectionMatrixInverse);
    const gl = eye.coordinateSystem === WebGLCoordinateSystem;
    clip.multiplyScalar((gl ? 2 : 1) / clip.dot(corner));
    const m = mirror.projectionMatrix.elements;
    m[2] = clip.x;
    m[6] = clip.y;
    m[10] = clip.z + (gl ? 1 : 0);
    m[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
}

function mirrorPass(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, surface: Object3D, mirrors: ReadonlyMap<Object3D, () => void>)
{
    const target = new RenderTarget(1, 1, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    const mirror = new PerspectiveCamera();
    const projection = new Matrix4();
    const frustum = new Frustum();
    const view = new Matrix4();
    const scale = 0.5;
    const pass: Mirror = { texture: target.texture, projection, regions: [], share: 1 };
    const draw = () =>
    {
        if (!surface.visible || !pass.share || !pass.regions.length) {return;}
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
        if (!pass.regions.some(region => frustum.intersectsBox(region))) {return;}

        mirrorCamera(camera, mirror, pass.level ?? surface.position.y, pass.share);
        projection.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
        const { width, height } = renderer.domElement;
        target.setSize(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
        // No water surface may read another mirror or copy the viewport during a mirror pass.
        const visible = [...mirrors.keys()].filter(mesh => mesh.visible);
        for (const mesh of visible) {mesh.visible = false;}
        try
        {
            renderer.setRenderTarget(target);
            renderer.render(scene, mirror);
        }
        finally
        {
            renderer.setRenderTarget(null);
            for (const mesh of visible) {mesh.visible = true;}
        }
    };
    return Object.assign(pass, { draw });
}

function screenPass(renderer: WebGPURenderer, camera: PerspectiveCamera, { height, node, idle, update, ready }: ScreenPass)
{
    const target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    let quad: QuadMesh | undefined;
    const draw = () =>
    {
        if (quad && idle?.()) {return;}
        target.setSize(Math.max(1, Math.round(height * camera.aspect)), height);
        const first = !quad;
        if (!quad)
        {
            const drawn = node();
            if (!drawn) {return;}
            const material = new NodeMaterial();
            material.fragmentNode = drawn;
            quad = new QuadMesh(material);
        }
        update?.();
        renderer.setRenderTarget(target);
        quad.render(renderer);
        renderer.setRenderTarget(null);
        if (first) {ready(target.texture);}
    };
    const dispose = () =>
    {
        (quad?.material as NodeMaterial | undefined)?.dispose();
        target.dispose();
    };
    return { draw, dispose };
}

/** Project world rays into the opaque scene captured immediately before this draw. */
function sceneCopy(gl: boolean)
{
    const depth = viewportDepthTexture();
    return {
        /** World to clip space. Rays, with a w of 0, take part too. */
        toClip: (point: Node<"vec4">) => cameraProjectionMatrix.mul(cameraViewMatrix.mul(point)),
        /** Whether a point in clip space lies behind what the copy holds there. */
        hidden: (clip: Node<"vec4">) =>
        {
            const uv = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).clamp();
            const behind = depth.sample(uv).r;
            return clip.z.greaterThanEqual((gl ? behind.mul(2).sub(1) : behind).mul(clip.w));
        },
        project: (point: Node<"vec3">) => getScreenPosition(cameraViewMatrix.mul(vec4(point, 1)).xyz, cameraProjectionMatrix),
        position: (uv: Node<"vec2">) =>
        {
            const view = getViewPosition(uv, depth.sample(uv).r, cameraProjectionMatrixInverse);
            return cameraWorldMatrix.mul(vec4(view, 1)).xyz;
        },
        colour: (uv: Node<"vec2">) =>
        {
            const copy = viewportSharedTexture(uv);
            const map = copy.getTextureForReference();
            map.minFilter = map.magFilter = LinearFilter;
            return { bent: copy.rgb, straight: texture(map, screenUV).rgb };
        },
    };
}

/** Screen-space sampling in world metres and linear RGB. */
export type SceneCopy = ReturnType<typeof sceneCopy>;
