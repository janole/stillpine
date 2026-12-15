import type { Backend } from "./backend.ts";
import { requestedBackend, startFailureMessage } from "./backend.ts";
import { addPlaceholder } from "./placeholder-scene.ts";
import { startView } from "./renderer.ts";

// Starts the renderer, builds the scene and runs the frame loop. `window.stillpine` exposes the
// backend actually in use and a frame counter for the checks in tools/; nothing else reads it.

/** What the checks in tools/ may touch. */
interface CheckHandle
{
    canvas: HTMLCanvasElement;
    backend: Backend;
    /** Frames drawn by the loop so far. */
    frames: number;
    /** Draws one frame now, so a check can read the canvas back in the same task. */
    draw: () => void;
}

declare global
{
    interface Window
    {
        stillpine?: CheckHandle;
    }
}

const canvas = document.querySelector("canvas");
const status = document.querySelector("#status");
if (!canvas || !status) {throw new Error("Stillpine needs its <canvas> and #status in the page.");}

const request = requestedBackend(location.search);

try
{
    const view = await startView(canvas, request);
    view.camera.position.set(2.2, 1.65, 3.2);
    view.camera.lookAt(0, 0.3, 0);
    const placeholder = addPlaceholder(view.scene);

    const handle: CheckHandle = { canvas, backend: view.backend, frames: 0, draw: view.draw };
    window.stillpine = handle;
    console.info(`Stillpine: drawing with ${view.backend}${request === "webgl" ? " (forced)" : ""}.`);

    view.loop(seconds =>
    {
        placeholder.update(seconds);
        view.draw();
        handle.frames += 1;
    });
    status.textContent = view.backend === "webgpu" ? "WebGPU" : "WebGL 2";
    status.classList.add("backend");
}
catch (error)
{
    console.error(error);
    status.textContent = startFailureMessage(request, error);
    status.classList.add("failure");
}
