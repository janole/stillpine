import { chromium } from "playwright";

import { serveDist } from "./serve-dist.mjs";

// Opens the built site, served locally with every other request blocked, and fails on page or
// console errors, a missing handle, a frame counter that doesn't move, a canvas that doesn't
// follow a resize, or a frame with too few colours to be the scene. It runs once on the default
// backend and once with `?renderer=webgl`, then in a browser with WebGL turned off, where the page
// must show its start failure instead of a blank canvas. The canvas is read back in the same task
// that draws it, before the browser clears it, by copying it into a 2D canvas.
const sizes = [{ width: 960, height: 540 }, { width: 640, height: 400 }];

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

/** Opens the site with a query and checks frames, pixels and resize; returns what it saw. */
async function check(browser, query)
{
    const { page, errors } = await openPage(browser);
    await page.goto(sitePage + query);
    await page.waitForFunction(() => (window.stillpine?.frames ?? 0) >= 3, null, { timeout: 30_000 });
    const backend = await page.evaluate(() => window.stillpine.backend);
    const before = await page.evaluate(() => window.stillpine.frames);
    await page.waitForFunction(count => window.stillpine.frames >= count + 5, before, { timeout: 30_000 });

    const frames = [];
    for (const size of sizes)
    {
        await page.setViewportSize(size);
        await page.waitForFunction(({ width }) => window.stillpine.canvas.clientWidth === width, size);
        const frame = await page.evaluate(readFrame);
        if (frame.width !== size.width || frame.height !== size.height) throw new Error(`${query || "default"}: canvas is ${frame.width} × ${frame.height}, expected ${size.width} × ${size.height}.`);
        if (frame.colours < 64) throw new Error(`${query || "default"}: canvas looks blank at ${size.width} × ${size.height} (${frame.colours} colours).`);
        frames.push(frame);
    }
    if (errors.length) throw errors[0];
    await page.context().close();
    return { backend, frames };
}

// Software WebGL, so the check also runs on machines without a GPU, such as CI.
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const noGpu = await chromium.launch({ args: ["--disable-webgl", "--disable-webgpu"] });
try
{
    const first = await check(browser, "");
    const forced = await check(browser, "?renderer=webgl");
    if (forced.backend !== "webgl") throw new Error(`?renderer=webgl opened on "${forced.backend}".`);

    const { page } = await openPage(noGpu);
    await page.goto(sitePage);
    await page.waitForFunction(() => document.querySelector("#status")?.classList.contains("failure"), null, { timeout: 30_000 });
    const failure = await page.textContent("#status");
    if (!failure?.startsWith("Stillpine could not start")) throw new Error(`Without WebGL the page says "${failure}".`);

    const colours = result => result.frames.map(frame => frame.colours).join("/");
    console.log(`smoke: ok, ${first.backend} by default (${colours(first)} colours at ${sizes.map(size => size.width + " × " + size.height).join(", then ")}), forced webgl (${colours(forced)} colours), frames advancing, no console errors; without WebGL the page explains the failure`);
}
finally
{
    await browser.close();
    await noGpu.close();
    await server.close();
}
