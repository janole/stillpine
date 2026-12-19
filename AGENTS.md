# AGENTS.md

## Quality Gate

Before finishing any code, package metadata or behavior-affecting change, run:

```bash
pnpm run ok  # => build + size:check + typecheck + lint:fix + test
```

`pnpm run qa` is the same without `--fix`. `size:check` gzips every file in
`dist/` and prints the total and the largest files; it never fails.
`pnpm run test` runs the Node tests in `test/` without a browser: only
`?renderer=webgl` forces the fallback, and a failed start names what was tried.

The check against the built site in a headless browser **is paused**: it
renders the whole forest in software WebGL, which takes about 24 minutes in CI
and heats a laptop, so nothing runs it automatically. Don't run it on your
machine as a routine check. It is still worth running for a change that could
break the WebGL 2 fallback or the start failure: start the CI workflow's
`browser` job by hand (Actions → CI → Run workflow, or `gh workflow run ci.yml
--ref <branch>`). A change aimed at the check itself (fixing or extending it)
may also run it locally, once, near the end, and never in parallel with
another session's checks.

- `smoke:check` serves `dist/` locally with every other request blocked and
  opens it on the default backend and with `?renderer=webgl`. It fails on page
  or console errors, a frame counter that doesn't advance, a canvas that
  doesn't follow a resize from 960 × 540 to 640 × 400, a frame with too few
  colours to be the scene, W that doesn't walk, R that doesn't return to the
  start pose, or views and a route that differ between the backends. Then, in
  a browser with WebGL turned off, the page must show its start failure.

The CI workflow keeps it as a `browser` job beside the fast `qa` job, but the
job runs only when the workflow is started by hand; pull requests and pushes
to `main` run `qa` alone. Headless Chromium has no WebGPU, so it covers the
WebGL 2 fallback. Locally it needs Chromium once: `pnpm exec playwright install
chromium`.

Keep checks in a real browser light too: the page draws every frame while its
window has focus. Unfocused or hidden, it drops to 30 fps and stops drawing after
5 s (`stillpine.drawing()` says which); focus, a click or a key wakes it. Add
`?idle=off` to keep it drawing at full rate for timings. `?fps=60` (the
panel's "Limit to 60 fps") caps the frame rate, which otherwise follows the
display; `?rest` ("30 fps while standing still") draws at 30 fps after a
second without walking or looking; `?pixels=1.5` ("Draw at 1.5 pixels per
point") caps the resolution below two device pixels per CSS pixel, where `?dpr=`
fixes it. Leave all three off for timings. Use `?dpr=1` and a paused view (`?view=<name>&pause`)
unless the motion is what is being checked; run `measure()` and `gpuTime()`
only for a performance change; close the tab and stop the preview server as
soon as the check is done. Confirm native WebGPU by hand:

1. `pnpm run build && pnpm run preview` and open it in a browser with WebGPU.
2. In the console, `stillpine.backend` must be `"webgpu"`, and
   `stillpine.frames` must grow between two reads.
3. Repeat with `?renderer=webgl`; `stillpine.backend` must be `"webgl"`.
   Compare both views for the same picture, and check the console for warnings.

For visual comparisons, open `?view=<name>&pause` for each of `bend`, `verge`,
`grove`, `lake` and `shore` at one window size, and note `stillpine.canvas.width` and
`height`. `await stillpine.measure(30)` plays the scripted walk from its start
for 30 seconds and returns the backend, drawing-buffer size and median, p95
and worst frame times (`measure(30, "back")` walks it from the lake);
`stillpine.loadMs` is the time to the first frame. To time at a fixed drawing
buffer, add `?dpr=`: a 1280 × 720 window with `?dpr=1.5` draws 1920 × 1080.
Frame times are capped by the display's refresh rate. For GPU cost below
that cap, add `?gputime` and run `await stillpine.gpuTime(200)` at a paused
pose: it draws that many frames and returns the median and p95 GPU time from
timestamp queries. It is reliable on WebGPU; on WebGL 2 in Chrome on macOS the
timer reads the same with and without the work, so don't trust it there. For
lighting, `?on=probes` adds a light stone, bark and dark soil in sun and in
shade ahead of the `bend` view. `stillpine.physics` reports Jolt's `loadMs`, the
`waitMs` the page spent waiting for it, the world's `buildMs`, and
`stepTime()` (CPU time per 60 Hz step over the last 600 steps);
`physics.drop(x, z)` drops a 20 cm box and `physics.probe(i)` reports where
it came to rest against the sampler's height. `stillpine.walker` says which
walker free walking uses: `physics` (a Jolt character, the default) or
`simple` (`?walker=simple`, or when physics failed to start). The gait's feel
switches with `?walk=momentum:off,bob:off,ease:off` (`bob:0.5` or `?bob=0.5`
scales the step bob), and `anchor`, `nod`, `roll`, `spring` and `surge` scale
the head's motion the same way; the scripted walk never bobs, so its frames stay
comparable. `stillpine.camera()` reports the camera's position and its pitch,
yaw and roll with the head's motion included.
`stillpine.fx()` reports the technique switchboard (preset, each technique's
option, band edges and any WebGL 2 fallback) and `stillpine.setFx("trunks:simple")`
switches techniques, live where it can and by reloading the address otherwise.
Time a technique with `gpuTime()` before and after `setFx` at a paused view.
`?fov=` sets the vertical field of view in degrees (30–90, default 75) and
`?eye=` the eye height in metres (1–2, default 1.75). The settings panel
(`#settings`, `src/panel.ts`) changes these live and writes them back to
the address; collapse it, or use the address, for comparison frames.

For documentation-only changes, do not run the full gate by default.

## Project Overview

Stillpine is one browser scene in a single root package, not a workspace:

- `src/` - strict TypeScript modules.
- `index.html`, `style.css` - the source page; it only runs through Vite.
- `tools/` - Node scripts for the checks, run against the built site.
- `test/` - Node tests of the pure modules, part of the gate.

## Ground Rules

- **A static, local site.** `pnpm run build` writes a static site to `dist/`
  with relative paths. It requests nothing but its own files. There is no
  deployment.
- **Three.js as the renderer, no game engine.** It is used through
  `three/webgpu` (`WebGPURenderer`, node materials, TSL for shaders), which
  draws with WebGPU and falls back to WebGL 2. Everything must work on both;
  `?renderer=webgl` forces the fallback. No other runtime dependencies
  without the operator's say.
- **Metres throughout.** One unit is one metre.
- **Reproducible.** Geometry and materials follow from a seed, so views and
  frame times can be compared across builds.
- **Attribution.** Record the origin and licence of any reused code or asset
  in the module that uses it, and in `index.html`'s third-party notices when
  it ships. Avoid anything with unclear reuse rights.
- The canvas fills the window, capped at two device pixels per CSS pixel.
- Only `src/renderer.ts` talks to the GPU and owns the camera's projection.
- Modules share nothing through globals; `window.stillpine` exists only for
  the checks in `tools/`.

## Working Agreement

- Every change lands through a pull request against `main`. Branch from a
  fresh `origin/main`, ideally in a worktree of its own. Hand-made branches
  use the house prefixes (`feat/…`, `fix/…`, `refactor/…`, `chore/…`,
  `docs/…`); an agent workspace keeps the `agent/…` branch it was created
  with. One branch per change.
- Write the PR body from `.github/PULL_REQUEST_TEMPLATE.md`; `gh pr create
  --body-file` skips the template, so load it deliberately. Open PRs as ready.
- Agents merge with `gh pr merge <n> --squash` once `pnpm run ok` has passed
  locally; don't wait for CI. The `browser` job is paused, so there is no
  smoke result to read; if you started it by hand, fix a red one in a
  follow-up PR straight away. The squash commit takes the PR title and body,
  so keep both accurate up to the merge.
- If the branch falls behind `main`, merge `main` into it. Never rebase a
  pushed branch, never force-push, never push to `main` directly.
- Check each visual change in the production preview, on WebGPU and with
  `?renderer=webgl`, at the same camera, time and drawing resolution, and say
  in the PR which backend was actually used.

## Architecture Guardrails

- **Features are modules.** The road, trees, ground cover, water and light
  each live in their own modules, enter the scene at one seam wired in one
  place, and can be switched off for comparisons.
- **Features are replaceable.** Each feature exports a `Layer`
  (`src/layer.ts`) and is listed once in `main.ts`; nothing else imports its
  internals. A new implementation of a feature is a new module that honours
  the same contract and takes over that one entry, so the old and new can be
  swapped and compared. Shared data every layer must agree on (the terrain
  sampler, tree footprints, the lighting numbers in `daylight.ts`) comes
  through the layer context or a pure module, never from another layer.
  Alternatives within a feature (such as `?shadows=`) sit behind one function
  chosen by a setting.
- Keep modules small and explicit. Abstract where a second implementation, a
  test or a switch will use the seam, not before.

## Style

- TypeScript strict mode is authoritative.
- Follow the ESLint/style rules: Allman braces, sorted single-line imports,
  separate type imports, 4-space indent, double quotes, semicolons and
  trailing commas on multiline.
- Keep the explicit `.ts` import paths; Vite and `allowImportingTsExtensions`
  rely on them.
- Add a one-line JSDoc comment to every exported function, type and class
  unless the name alone is unambiguous.
- Keep comments concise and focused on non-obvious intent. No dead code.

## Documentation

- `README.md` - the front door: pitch, controls, how to run it. About one
  screen; never describe modules in it.
- `docs/ARCHITECTURE.md` - one line per `src/` module, grouped by feature,
  once the first real modules land.
- The code - rationale in each module's header comment and the JSDoc on its
  exports.

Keep committed docs self-contained: a reader should not need private plans,
local notes or another repository.
