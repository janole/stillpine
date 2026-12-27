import { chromium } from "playwright";

import { serveDist } from "./serve-dist.mjs";

// Opens the built site, served locally with every other request blocked, and fails on page or
// console errors, a missing handle, a frame counter that doesn't move, a canvas that doesn't
// follow a resize, a frame with too few colours to be the scene, W that doesn't walk, R that
// doesn't return to the start pose, a switchboard whose live switch, Tab panel and address don't
// agree, or views and a route that differ between the backends. The plain page must show the scenes
// as cards, and Enter must start the chosen one. It
// runs once on the default backend and once with `?renderer=webgl`, then in a browser with WebGL
// turned off, where the page must show its start failure instead of a blank canvas. The canvas is
// read back in the same task that draws it, before the browser clears it, by copying it into a 2D
// canvas.

if (process.env.GITHUB_ACTIONS !== "true")
{
    // Without a GPU the forest is drawn on the CPU, which takes every core for many minutes.
    console.error("smoke:check draws the forest on the CPU and runs only on GitHub: gh workflow run ci.yml --ref <branch>. To check the built site here, open it in a real browser (pnpm run build && pnpm run preview:check) and call stillpine.check.start(); see \"Checking in a browser\" in AGENTS.md.");
    process.exit(1);
}

const sizes = [{ width: 960, height: 540 }, { width: 640, height: 400 }];
// Software WebGL draws the whole forest in seconds per frame, so waits on frames allow minutes.
const frameWait = 240_000;

const server = await serveDist();
const sitePage = server.origin + "/index.html";

/** Opens a fresh page in a browser and collects its errors. */
async function openPage(browser)
{
    const context = await browser.newContext({ viewport: sizes[0] });
    await context.route(url => url.origin !== server.origin, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error));
    page.on("console", message => { if (message.type() === "error") errors.push(new Error(message.text())); });
    return { page, errors };
}

/** Reads the canvas size and the number of distinct colours in a frame drawn just now. */
const readFrame = () =>
{
    const { canvas, draw } = window.stillpine;
    draw();
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const g = copy.getContext("2d");
    g.drawImage(canvas, 0, 0);
    const pixels = g.getImageData(0, 0, copy.width, copy.height).data;
    const colours = new Set();
    for (let i = 0; i < pixels.length; i += 4) colours.add(pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2]);
    return { width: canvas.clientWidth, height: canvas.clientHeight, pixels: canvas.width, colours: colours.size };
};

/** Walks forward with W, checks the camera moved at eye height, and that R returns to the start pose. */
async function checkWalk(page, query)
{
    const label = query || "default";
    await page.evaluate(() => window.stillpine.reset());
    const start = await page.evaluate(() => window.stillpine.pose());
    await page.keyboard.down("KeyW");
    await page.waitForFunction(z => window.stillpine.pose().z < z - 0.5, start.z, { timeout: frameWait });
    await page.keyboard.up("KeyW");
    const moved = await page.evaluate(() => window.stillpine.pose());
    // The physics walker rides the road's camber, so it may drift a few millimetres sideways.
    if (moved.mode !== "free" || Math.abs(moved.x - start.x) > 0.01) throw new Error(`${label}: W did not walk straight ahead (${JSON.stringify(moved)}).`);
    await page.keyboard.press("KeyR");
    const reset = await page.evaluate(() => window.stillpine.pose());
    if (JSON.stringify(reset) !== JSON.stringify(start)) throw new Error(`${label}: R reset to ${JSON.stringify(reset)}, not ${JSON.stringify(start)}.`);
    const views = await page.evaluate(() => window.stillpine.views.map(name => { window.stillpine.view(name); return window.stillpine.pose(); }));
    await page.evaluate(() => window.stillpine.route(23.5));
    const route = await page.evaluate(() => { window.stillpine.pause(); window.stillpine.setTime(23.5); window.stillpine.draw(); return window.stillpine.pose(); });
    return JSON.stringify({ start, views, route });
}

/** Switches undergrowth off live through `setFx`, checks the address and the Tab panel follow, and switches it back. */
async function checkFx(page, query)
{
    const label = query || "default";
    const result = await page.evaluate(() => window.stillpine.setFx("undergrowth:off"));
    const state = await page.evaluate(() => window.stillpine.fx());
    if (result !== "live" || state.techniques.undergrowth?.option !== "off") throw new Error(`${label}: setFx did not switch undergrowth off live (${result}, ${JSON.stringify(state)}).`);
    if (!new URL(page.url()).searchParams.get("fx")?.includes("undergrowth:off")) throw new Error(`${label}: the address ${page.url()} does not say fx=undergrowth:off.`);
    await page.keyboard.press("Tab");
    const shown = await page.evaluate(() => !document.querySelector("#fx").classList.contains("hidden") && document.querySelector("#fx select[name=undergrowth]").value);
    await page.keyboard.press("Tab");
    if (shown !== "off") throw new Error(`${label}: Tab did not open the panel showing undergrowth off (${shown}).`);
    await page.evaluate(() => window.stillpine.setFx("undergrowth:procedural"));
    if (new URL(page.url()).searchParams.has("fx")) throw new Error(`${label}: switching back left ${page.url()}.`);
}

/** Checks that the plain page shows the scenes and that Enter starts one, with its address. */
async function checkCards(browser)
{
    const { page, errors } = await openPage(browser);
    await page.goto(sitePage);
    await page.waitForFunction(() => document.activeElement?.matches(".first-screen .card"));
    await page.keyboard.press("ArrowDown");
    const chosen = await page.evaluate(() => document.activeElement.dataset.scene);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => (window.stillpine?.frames ?? 0) >= 1, null, { timeout: frameWait });
    const opened = new URL(page.url()).searchParams.get("scene");
    if (!chosen || opened !== chosen) throw new Error(`Enter on the card "${chosen}" opened ${page.url()}.`);
    if (errors.length) throw errors[0];
    await page.context().close();
}

/** Opens the site with a query and checks frames, pixels and resize; returns what it saw. */
async function check(browser, query)
{
    const { page, errors } = await openPage(browser);
    await page.goto(sitePage + query);
    await page.waitForFunction(() => (window.stillpine?.frames ?? 0) >= 3, null, { timeout: frameWait });
    const backend = await page.evaluate(() => window.stillpine.backend);
    const before = await page.evaluate(() => window.stillpine.frames);
    await page.waitForFunction(count => window.stillpine.frames >= count + 5, before, { timeout: frameWait });

    const frames = [];
    for (const size of sizes)
    {
        await page.setViewportSize(size);
        await page.waitForFunction(({ width }) => window.stillpine.canvas.clientWidth === width, size, { timeout: frameWait });
        const frame = await page.evaluate(readFrame);
        if (frame.width !== size.width || frame.height !== size.height) throw new Error(`${query || "default"}: canvas is ${frame.width} × ${frame.height}, expected ${size.width} × ${size.height}.`);
        if (frame.colours < 64) throw new Error(`${query || "default"}: canvas looks blank at ${size.width} × ${size.height} (${frame.colours} colours).`);
        frames.push(frame);
    }
    const walk = await checkWalk(page, query);
    await checkFx(page, query);
    if (errors.length) throw errors[0];
    await page.context().close();
    return { backend, frames, walk };
}

// Software WebGL, because GitHub's runners have no GPU.
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const noGpu = await chromium.launch({ args: ["--disable-webgl", "--disable-webgpu"] });
try
{
    const first = await check(browser, "?seed=1");
    await checkCards(browser);
    const forced = await check(browser, "?renderer=webgl");
    if (forced.backend !== "webgl") throw new Error(`?renderer=webgl opened on "${forced.backend}".`);
    if (forced.walk !== first.walk) throw new Error("The start pose, views or route differ between the backends.");

    const { page } = await openPage(noGpu);
    await page.goto(sitePage + "?seed=1");
    await page.waitForFunction(() => document.querySelector("#status")?.classList.contains("failure"), null, { timeout: 30_000 });
    const failure = await page.textContent("#status");
    if (!failure?.startsWith("Stillpine could not start")) throw new Error(`Without WebGL the page says "${failure}".`);

    const colours = result => result.frames.map(frame => frame.colours).join("/");
    console.log(`smoke: ok, ${first.backend} by default (${colours(first)} colours at ${sizes.map(size => size.width + " × " + size.height).join(", then ")}), forced webgl (${colours(forced)} colours), frames advancing, W walks and R resets to the same pose, the switchboard switches live and keeps the address, views and route match on both, the plain page shows the scenes and Enter starts one, no console errors; without WebGL the page explains the failure`);
}
finally
{
    await browser.close();
    await noGpu.close();
    await server.close();
}
