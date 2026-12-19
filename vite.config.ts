import { defineConfig } from "vite";

// Relative paths, so the same dist/ works from any folder or subpath.
export default defineConfig({
    base: "./",
    // Scanning nested worktrees can split Three.js and its shader state across two installs.
    // Keep the loader beside its relative Basis URLs in the dev server too.
    optimizeDeps: { entries: ["index.html"], exclude: ["three/addons/loaders/KTX2Loader.js"] },
    // size:check reports the size of the whole of dist/, so the per-chunk warning is only noise.
    build: { target: "es2022", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1024 },
    // The ground worker is a module, like the page.
    worker: { format: "es" },
});
