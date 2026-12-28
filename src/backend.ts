// Which GPU API the page asks for and how it explains a failure to start. Pure, so the Node tests
// can import it without a browser.

/** The GPU API that actually draws the frame. */
export type Backend = "webgpu" | "webgl";

/** What the page asks three.js for: WebGPU with automatic WebGL 2 fallback, or WebGL 2 only. */
export type BackendRequest = "auto" | "webgl";

/** Reads `?renderer=webgl` from a query string; anything else asks for WebGPU with fallback. */
export function requestedBackend(search: string): BackendRequest
{
    return new URLSearchParams(search).get("renderer") === "webgl" ? "webgl" : "auto";
}

/** The message shown in the page when no backend could be started. */
export function startFailureMessage(request: BackendRequest, error: unknown): string
{
    const tried = request === "webgl" ? "WebGL 2 (forced by ?renderer=webgl) is unavailable" : "neither WebGPU nor the WebGL 2 fallback is available";
    const reason = error instanceof Error ? error.message : String(error);
    return `Stillpine could not start: ${tried}. It needs a desktop browser with WebGPU or WebGL 2 and hardware acceleration turned on. (${reason})`;
}

/** A backend's name for the reader. */
export function backendName(backend: Backend): string
{
    return backend === "webgpu" ? "WebGPU" : "WebGL 2";
}
