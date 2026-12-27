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

For documentation-only changes, do not run the full gate or a browser check
by default.

**Never start a headless browser on your own machine.** It has no GPU, so it
draws the whole forest on the CPU and takes every core for many minutes.
`pnpm run smoke:check`, the check against the built site, therefore refuses to
run outside GitHub Actions. Don't work around that, and don't launch Chromium
or Playwright some other way.

The page runs the same check itself, on the real GPU, in about 15 seconds: run
`pnpm run build && pnpm run preview:check`, open it with `?seed=1` in a normal
browser window, call `stillpine.check.start()` and read
`stillpine.check.status()` until its `state` is no longer `running`. One run
covers WebGPU and the WebGL 2 fallback. Stop the server right afterwards: it
holds the one port the check runs on, so other sessions wait for it.

The headless check **is paused** on GitHub too, where it takes about 24 minutes. It is
still worth running for a change that could break the start failure without
WebGL, or for a change to `tools/check-smoke.mjs` itself: start the CI workflow's
`browser` job by hand (Actions → CI → Run workflow, or `gh workflow run ci.yml
--ref <branch>`).

The CI workflow keeps it as a `browser` job beside the fast `qa` job, but the
job runs only when the workflow is started by hand; pull requests and pushes
to `main` run `qa` alone. What `smoke:check` covers is in
`docs/CHECKS.md`.

### Checking in a browser

Use a normal browser window on the real GPU, never a headless one. Fit the
browser check to the change; tests and `pnpm run ok` carry the rest.

- **Visual change** (anything that alters a picture): the production preview
  on native WebGPU and with `?renderer=webgl`, at the same camera, time and
  drawing resolution. Check the views the change affects plus one view it
  shouldn't touch; add a clip only when motion is the point. Say in the PR
  which backend was actually used.
- **Non-visual change** (audio, controls, physics, tooling): the page's own
  check, which loads both backends and fails on console errors or a standing
  frame counter, then the behaviour itself through `stillpine.*` hooks on each
  backend it can differ on. No sweep of the named views.
- **After a merge**, when the change reaches the page: one cache-busted load
  of the live page on the default backend, confirming the new build runs
  without console errors. Don't repeat the scenario or the WebGL run there;
  Pages serves the same `dist/`.
- Numbers from the `stillpine.*` hooks decide a check; screenshots are a
  record for the reader. Keep at most one per backend unless the change is
  visual.

Keep it light: `?dpr=1` and a paused view (`?view=<name>&pause`) unless motion
is what is being checked, and close the tab and stop the preview server as
soon as the check is done. Run `measure()` and `gpuTime()` only for a
performance change. The page's hooks, query parameters, timing methods and
the manual native-WebGPU check are in `docs/CHECKS.md`; read it for
performance, lighting, physics or camera work.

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
- The canvas fills the window, capped at two device pixels per CSS pixel. By
  default the resolution goes down when frames are slow (`src/auto-resolution.ts`,
  the same file as in Farfall); the player can also fix it.
- Only `src/renderer.ts` talks to the GPU and owns the camera's projection.
- Modules share nothing through globals; `window.stillpine` exists only for
  the checks, in the page and in `tools/`.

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
- Check each change in the browser as "Checking in a browser" describes, and
  say in the PR which backend was actually used.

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
- `docs/CHECKS.md` - the smoke check, the page's check hooks and query
  parameters, and how to time and compare builds.
- The code - rationale in each module's header comment and the JSDoc on its
  exports.

Keep committed docs self-contained: a reader should not need private plans,
local notes or another repository.
