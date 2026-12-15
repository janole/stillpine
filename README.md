# Stillpine

A first-person walk through a Finnish pine forest in a desktop browser.

The first experiment follows 50 metres of wet gravel road. A bend hides the
lake until the last few steps. Look down at the stones, step into the bilberry
patches, then turn back to see how the trees and light hold up in motion.

It is drawn with Three.js on WebGPU, falling back to WebGL 2. For now the page
shows a placeholder: a lit stone on a patch of ground.

## Run it

Needs Node 22.18 or newer and pnpm 10 (`corepack enable` picks the pinned
version).

```bash
pnpm install --frozen-lockfile
pnpm run dev                          # live-reloading dev server
pnpm run build && pnpm run preview    # the production build in dist/
```

Open the printed address in a desktop browser with WebGPU (current Chrome or
Edge, Safari 26). Add `?renderer=webgl` to force the WebGL 2 fallback. The
backend in use shows in the top right corner and in the console.

`dist/` is a static site with relative paths; it can be served from any folder.

## Checks

`pnpm run ok` builds, type-checks, lints and runs the Node tests.
`pnpm run smoke:check` opens the built site in headless Chromium. See
[AGENTS.md](AGENTS.md) for what each check covers and how to repeat them.
