import { cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, getScreenPosition, getViewPosition, screenUV, texture, vec2, vec4, viewportDepthTexture, viewportSharedTexture } from "three/tsl";
import type { Box3, Node, Object3D, Texture, ToneMapping } from "three/webgpu";
import { Camera, Frustum, HalfFloatType, InstancedMesh, Lighting, LinearFilter, LinearMipmapLinearFilter, Matrix4, NodeMaterial, PerspectiveCamera, Plane, QuadMesh, RenderTarget, Scene, Vector3, Vector4, WebGLCoordinateSystem, WebGPURenderer } from "three/webgpu";

import { createAutoResolution } from "./auto-resolution.ts";
import type { Backend, BackendRequest } from "./backend.ts";
import type { Scans } from "./scans.ts";
import { loadScans } from "./scans.ts";
import type { Pixels } from "./settings.ts";
import { drawAlone, firstOfEachKind, lightsOf } from "./shader-kinds.ts";
import { shadowCasters } from "./shadow-casters.ts";

// The one place that talks to the GPU and owns the camera's projection. three.js's WebGPURenderer
// draws with WebGPU where the browser has it and falls back to WebGL 2 on its own where it
// doesn't; `?renderer=webgl` forces the fallback so both paths can be compared on one machine.

// Above two device pixels per CSS pixel the extra fill cost buys nothing visible.
const maxPixelRatio = 2;

// Milliseconds between two shaders that a WebGL driver finishes, at least, so that frames get through.
const driverPause = 40;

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
    /** Sets the drawing resolution; a fixed `pixelRatio` wins. */
    setResolution: (pixels: Pixels) => void;
    /** Tells the resolution set to "auto" how long the last frame took, in milliseconds, or null where that says nothing about the machine. To be called before a frame is drawn, as it may wipe the canvas. */
    pace: (ms: number | null) => void;
    /** Sets the tone mapping and exposure every frame is drawn with. */
    setLook: (look: Look) => void;
    /** Registers a horizontal mirror: a mesh, or a group of them with one reflection. */
    addMirror: (surface: Object3D) => Mirror | undefined;
    /** Capture linear colour and depth before a transparent draw when supported. */
    sceneCopy: () => SceneCopy | undefined;
    /** Draws a node over the whole view into a small linear texture before every frame, until disposed. Nothing when the device can't. */
    addScreenPass: (pass: ScreenPass) => DrawnPass | undefined;
    /** Draws a picture of its own, such as a map of the ground, before the frames that need it anew. */
    addMap: (map: DrawnMap) => void;
    /** Frees something once nothing is being compiled any more. A shader freed halfway would never be ready. */
    release: (free: () => void) => void;
    /** What is drawn under one set of lights. Another set can be compiled beside the one in use. */
    addLighting: () => LightSet;
    /** Transcodes and uploads the optional material library for the active device. */
    preloadScans: () => Promise<Scans>;
    /** The scene's views. Each prepares what it would draw at the moment it is called, a step at a time while frames go on, and resolves to whether there is another step. After the last one, all of it can be drawn without a wait. */
    views: readonly ((first: boolean) => Promise<boolean>)[];
    /** Draws the scene once. Behind a cover, warm the reflection and samples held for later. */
    draw: (warm?: boolean) => void;
    /** Resolves once the GPU is done with everything asked of it so far, new shaders included. */
    caughtUp: () => Promise<void>;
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

/** Shaders belong to the lights they were compiled for, and are freed with them. */
export interface LightSet
{
    /** Draws under these lights from now on. The scene must hold the same ones. */
    use: () => void;
    /** Frees everything, once nothing is being compiled any more. */
    dispose: (free: () => void) => void;
}

/** A full-view pass, `height` pixels high at the view's shape unless it has a `width`. */
export interface ScreenPass
{
    height: number;
    /** A fixed width instead, for a picture that is not the view's. */
    width?: number;
    /** Builds what to draw, asked again before each frame until it has everything it reads. */
    node: () => Node<"vec4"> | undefined;
    /** Whether the next frame can do without it. It is drawn once regardless, so that its shader is ready. */
    idle?: () => boolean;
    /** Whether what it reads is not on show yet. Unlike an idle one, it is not even drawn once. */
    early?: () => boolean;
    /** Runs before each draw, with the camera placed. */
    update?: () => void;
    /** Receives the result's texture once it has been drawn. */
    ready?: (result: Texture) => void;
}

/** A picture of a fixed size with smaller copies for the distance, drawn from a scene whose materials place their own vertices. */
export interface DrawnMap
{
    width: number;
    height: number;
    scene: Scene;
    /** Whether the last picture still holds. */
    idle: () => boolean;
    /** Runs after each draw. */
    drawn: () => void;
    /** Receives the texture once it has been drawn. */
    ready: (result: Texture) => void;
}

/** How a view of the scene gets its shaders ready. */
interface Preparation
{
    /** Left out where drawing does it all. */
    compile?: () => Promise<void>;
    /** Draws something of a kind not yet in `drawn` where nobody sees it, and tells whether there was any. */
    draw: (drawn: Set<string>) => boolean;
}

/** A pass in place. */
export interface DrawnPass
{
    /** The result, for another pass to read, once this one knows what to draw. */
    result: () => Texture | undefined;
    dispose: () => void;
}

/** How the view is started: GPU timestamp queries throughout, a fixed pixel ratio instead of the screen's, the vertical field of view in degrees, and how far it sees in metres. */
export interface ViewOptions
{
    timing: boolean;
    pixelRatio: number | undefined;
    fov: number;
    far: number;
}

/** Starts a GPU backend on the canvas; rejects when neither WebGPU nor WebGL 2 is available. */
export async function startView(canvas: HTMLCanvasElement, request: BackendRequest, { timing, pixelRatio, fov, far }: ViewOptions): Promise<View>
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
    // Metres throughout; the near plane sits close enough to look at the ground at one's feet. It alone
    // sets the depth's precision, so a far view costs none.
    const camera = new PerspectiveCamera(fov, 1, 0.05, far);

    camera.coordinateSystem = renderer.coordinateSystem;
    const mirrors = new Map<Object3D, (warm?: boolean) => void>();
    const maps: (() => void)[] = [];
    // three.js gathers what to compile before its first wait, so the scene may change right after the call.
    const compile = async (eye: PerspectiveCamera): Promise<void> =>
    {
        const restore = showEveryShader(scene);
        const ready = renderer.compileAsync(scene, eye);
        restore();
        await ready;
    };
    const drawnLike = (samples: number) => new RenderTarget(8, 8, { type: HalfFloatType, samples, stencilBuffer: renderer.stencil });
    const unseen = { view: drawnLike(renderer.samples), mirror: drawnLike(0) };
    const drawNext = (drawn: Set<string>, eye: PerspectiveCamera, target: RenderTarget): boolean =>
    {
        const next = [...firstOfEachKind(scene, () => true)].find(([kind]) => !drawn.has(kind));
        if (!next) {return false;}
        drawn.add(next[0]);
        drawAlone(renderer, scene, [next[1], ...lightsOf(scene)], eye, target);
        return true;
    };
    const passes = new Set<ReturnType<typeof screenPass>>();
    let compiling: Promise<unknown> = Promise.resolve();
    const release = (free: () => void): void => { void compiling.then(free); };
    // One after the other, since three.js keeps the state of only one compilation.
    const inSteps = ({ compile: start, draw }: Preparation) =>
    {
        const drawn = new Set<string>();
        return async (first: boolean): Promise<boolean> =>
        {
            // Compiling leaves its target behind.
            renderer.setRenderTarget(null);
            if (first)
            {
                drawn.clear();
                const ready = start?.();
                compiling = Promise.resolve(ready).catch(() => undefined);
                await ready;
                return !!gl || !start;
            }
            // A WebGL driver leaves part of the work to the first draw with a shader, and holds the
            // page for it. So each is drawn once, with a pause after it.
            const more = draw(drawn);
            if (more && gl) {await finished(gl);}
            return more;
        };
    };
    const views = [
        // First, because drawing anything in the light of a new sun draws its shadow maps.
        shadowCasters(renderer, scene),
        { compile: () => compile(camera), draw: (drawn: Set<string>) => drawNext(drawn, camera, unseen.view) },
        {
            draw: () => [...passes].some(pass => pass.rehearse()),
        },
    ].map(inSteps);
    let pixels: Pixels = "auto";
    const full = () => ({ width: innerWidth, height: innerHeight, ratio: Math.min(devicePixelRatio, maxPixelRatio) });
    const auto = createAutoResolution(full());
    const resize = (): void =>
    {
        const picture = full();
        auto.fit(picture);
        const chosen = pixels === "auto" ? auto.ratio() : pixels === "full" ? picture.ratio : Math.min(picture.ratio, pixels);
        renderer.setPixelRatio(pixelRatio ?? chosen);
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
        setResolution: next =>
        {
            if (next === pixels) {return;}
            pixels = next;
            auto.rest();
            resize();
        },
        pace: ms =>
        {
            if (ms === null || pixelRatio !== undefined || pixels !== "auto") {auto.rest();}
            else if (auto.frame(ms)) {resize();}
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
            views.push(inSteps({
                compile: async () =>
                {
                    await pass.aim((eye, target) =>
                    {
                        renderer.setRenderTarget(target);
                        const ready = compile(eye);
                        renderer.setRenderTarget(null);
                        return ready;
                    });
                },
                draw: drawn => pass.aim(eye => drawNext(drawn, eye, unseen.mirror)) ?? false,
            }));
            return pass;
        },
        addScreenPass: pass =>
        {
            if (!supportsFloat) {return undefined;}
            const added = screenPass(renderer, camera, pass);
            passes.add(added);
            return {
                result: added.result,
                dispose: () =>
                {
                    passes.delete(added);
                    added.dispose();
                },
            };
        },
        addMap: map => { maps.push(drawnMap(renderer, map)); },
        release,
        addLighting: () =>
        {
            const lighting = new Lighting();
            return {
                use: () => { renderer.lighting = lighting; },
                dispose: free =>
                {
                    release(() =>
                    {
                        lighting.dispose();
                        free();
                    });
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
        views,
        draw: warm =>
        {
            const before = renderer.info.render.drawCalls;
            if (passes.size > 0) {camera.updateMatrixWorld();}
            for (const pass of passes) {pass.draw();}
            for (const drawMap of maps) {drawMap();}
            const restore = warm && showEveryShader(scene, true);
            try
            {
                for (const reflect of mirrors.values()) {reflect(warm);}
                // Compiling leaves its target behind.
                renderer.setRenderTarget(null);
                renderer.render(scene, camera);
            }
            finally {if (restore) {restore();}}
            calls = renderer.info.render.drawCalls - before;
        },
        caughtUp: async () =>
        {
            if (gl) {await finished(gl);}
            // The typings leave the device out. A lost one has nothing left to wait for.
            else {await (renderer.backend as unknown as { device: GPUDevice }).device.queue.onSubmittedWorkDone().catch(() => undefined);}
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

/** Resolves a moment after the driver is done with everything asked of it so far. */
async function finished(gl: WebGL2RenderingContext): Promise<void>
{
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do {await new Promise(resolve => { setTimeout(resolve, driverPause); });}
    while (fence && !gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED);
    gl.deleteSync(fence);
}

/** Keeps one mesh of every kind from being culled, until the returned call. */
function showEveryShader(scene: Scene, draw = false): () => void
{
    const shown = [...firstOfEachKind(scene, mesh => mesh.frustumCulled || draw && mesh.count === 0).values()];
    const restore = shown.map(mesh =>
    {
        const { frustumCulled, count } = mesh;
        mesh.frustumCulled = false;
        // A driver can defer work until the first non-empty draw.
        if (draw && count === 0 && (!(mesh instanceof InstancedMesh) || mesh.instanceMatrix.count > 0)) {mesh.count = 1;}
        return () =>
        {
            mesh.frustumCulled = frustumCulled;
            mesh.count = count;
        };
    });
    return () => { for (const reset of restore) {reset();} };
}

function mirrorPass(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, surface: Object3D, mirrors: ReadonlyMap<Object3D, (warm?: boolean) => void>)
{
    const target = new RenderTarget(1, 1, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    const mirror = new PerspectiveCamera();
    const projection = new Matrix4();
    const frustum = new Frustum();
    const view = new Matrix4();
    const scale = 0.5;
    const pass: Mirror = { texture: target.texture, projection, regions: [], share: 1 };
    const draw = (warm = false) =>
    {
        // A race can pay for the first reflection while its cover is still up.
        if (!pass.regions.length || !warm && (!surface.visible || !pass.share)) {return;}
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
        if (!warm && !pass.regions.some(region => frustum.intersectsBox(region))) {return;}

        mirrorCamera(camera, mirror, pass.level ?? surface.position.y, pass.share || 1);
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
    /** Runs `use` with the mirror's camera in place and the water out of the way, unless there is nothing to reflect. */
    const aim = <T>(use: (eye: PerspectiveCamera, target: RenderTarget) => T): T | undefined =>
    {
        if (!surface.visible || !pass.share) {return undefined;}
        camera.updateMatrixWorld();
        mirrorCamera(camera, mirror, pass.level ?? surface.position.y, pass.share);
        const visible = [...mirrors.keys()].filter(mesh => mesh.visible);
        for (const mesh of visible) {mesh.visible = false;}
        try {return use(mirror, target);}
        finally {for (const mesh of visible) {mesh.visible = true;}}
    };
    return Object.assign(pass, { draw, aim });
}

function screenPass(renderer: WebGPURenderer, camera: PerspectiveCamera, { height, width, node, idle, early, update, ready }: ScreenPass)
{
    const target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    let quad: QuadMesh | undefined;
    let shown = false;
    let rehearsed = false;
    const fit = (): void => { target.setSize(width ?? Math.max(1, Math.round(height * camera.aspect)), height); };
    const build = (): QuadMesh | undefined =>
    {
        const drawn = quad ? undefined : node();
        if (!drawn) {return quad;}
        const material = new NodeMaterial();
        material.fragmentNode = drawn;
        quad = new QuadMesh(material);
        return quad;
    };
    const draw = () =>
    {
        if (early?.() || shown && idle?.()) {return;}
        fit();
        const drawn = build();
        if (!drawn) {return;}
        update?.();
        renderer.setRenderTarget(target);
        drawn.render(renderer);
        renderer.setRenderTarget(null);
        if (!shown) {ready?.(target.texture);}
        shown = true;
    };
    /** Draws it once before it is on show; false when that is done. three.js cannot compile a pass ahead as it will be drawn, but its shader is small. */
    const rehearse = (): boolean =>
    {
        const drawn = shown || rehearsed ? undefined : build();
        if (!drawn) {return false;}
        rehearsed = true;
        fit();
        renderer.setRenderTarget(target);
        drawn.render(renderer);
        renderer.setRenderTarget(null);
        return true;
    };
    const dispose = () =>
    {
        (quad?.material as NodeMaterial | undefined)?.dispose();
        target.dispose();
    };
    return { draw, rehearse, result: () => quad && target.texture, dispose };
}

function drawnMap(renderer: WebGPURenderer, { width, height, scene, idle, drawn, ready }: DrawnMap): () => void
{
    const target = new RenderTarget(width, height, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 8 });
    const eye = new Camera();
    let shown = false;
    return () =>
    {
        if (idle()) {return;}
        renderer.setRenderTarget(target);
        renderer.render(scene, eye);
        renderer.setRenderTarget(null);
        drawn();
        if (!shown) {ready(target.texture);}
        shown = true;
    };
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
