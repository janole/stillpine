import { defineConfig } from "vite";

import { buildName } from "./tools/build-name.mjs";

// Relative paths, so the same dist/ works from any folder or subpath.
export default defineConfig({
    base: "./",
    // Benchmark reports name the build they measured.
    define: { __BUILD__: JSON.stringify(buildName()) },
    // A missing file answers 404, as on the live site, instead of with the page.
    appType: "mpa",
    // Scanning nested worktrees can split Three.js and its shader state across two installs.
    // Keep the loader beside its relative Basis URLs in the dev server too.
    optimizeDeps: { entries: ["index.html", "husky.html"], exclude: ["three/addons/loaders/KTX2Loader.js"] },
    // size:check reports the size of the whole of dist/, so the per-chunk warning is only noise.
    build: { target: "es2022", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1024, rolldownOptions: { input: ["index.html", "husky.html"] } },
    // The ground worker is a module, like the page.
    worker: { format: "es" },
});
