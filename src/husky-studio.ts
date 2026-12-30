import { color, float, fwidth, mix, positionWorld, smoothstep, uniform, vec2 } from "three/tsl";
import { ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

import { backendName, requestedBackend, startFailureMessage } from "./backend.ts";
import { createHuskies } from "./husky-dog.ts";
import { createMotion } from "./husky-motion.ts";
import { moves } from "./husky-moves.ts";
import { teamLooks } from "./husky-team.ts";
import { startView } from "./renderer.ts";

// A page of its own (`husky.html`) that shows the husky and nothing else, to be turned and
// looked at from all sides. It travels over a plain floor and the camera goes with it.
// `?move=sit&t=2&orbit=40,8,1.6&aim=0.4&pause&bare` repeats a frame, `?fur=0.3` thins the coat.

const query = new URLSearchParams(location.search);
const number = (key: string, otherwise: number): number =>
{
    const value = Number.parseFloat(query.get(key) ?? "");
    return Number.isFinite(value) ? value : otherwise;
};
const message = document.querySelector<HTMLElement>("#message");
const canvas = document.querySelector<HTMLCanvasElement>("#view");
const backdrop = "#aab3b9";

/** The floor: plain, with small marks a metre apart that show whether paws slide. */
function floor(middle: ReturnType<typeof uniform<"vec3", Vector3>>): Mesh
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const place = positionWorld.xz;
    const cell = place.mul(2).fract().sub(0.5).abs();
    const near = vec2(0.5).sub(cell).length().div(2);
    const mark = smoothstep(0.012, float(0.012).sub(fwidth(near).max(0.0015)), near);
    const far = place.sub(middle.xz).length();
    material.colorNode = mix(mix(color("#c3cacf"), color("#8f999f"), mark.mul(0.6)), color(backdrop), smoothstep(1.2, 4.5, far));
    material.opacityNode = smoothstep(5.5, 2.5, far);
    material.transparent = true;
    const mesh = new Mesh(new CircleGeometry(6, 48).rotateX(-Math.PI / 2), material);
    mesh.receiveShadow = true;
    return mesh;
}

async function start(target: HTMLCanvasElement): Promise<void>
{
    const view = await startView(target, requestedBackend(location.search), { timing: query.has("time"), pixelRatio: query.has("dpr") ? number("dpr", 1) : undefined, fov: 26, far: 100 });
    view.setLook({ toneMapping: ACESFilmicToneMapping, exposure: 1.02 });
    view.scene.background = new Color(backdrop);
    await new Promise(resolve => { setTimeout(resolve, 20); });
    const look = teamLooks.find(({ name }) => name === (query.get("coat") ?? "grey"));
    const [dog] = createHuskies(look ? [look] : [], { density: number("fur", 1), seed: 5, racing: query.has("harness") });
    if (!dog) {throw new Error("There is no husky with that coat.");}
    const motion = createMotion(1);
    const middle = uniform(new Vector3());
    const ground = floor(middle);
    const sun = new DirectionalLight("#fff0dd", 3.1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.012;
    sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -0.9, right: 0.9, top: 0.9, bottom: -0.9, near: 0.5, far: 6 });
    const rim = new DirectionalLight("#cfe2ff", 1.7);
    const rig = new Group();
    rig.add(sun, sun.target, rim, rim.target);
    sun.position.set(-1.5, 2.6, -1.7);
    rim.position.set(1.4, 1.6, 2.4);
    view.scene.add(rig, new HemisphereLight("#e6eef6", "#a39c93", 1.75), dog.group, ground);

    const first = (query.get("orbit") ?? "").split(",").map(Number);
    const orbit = { turn: first[0] || 38, tilt: first[1] ?? 9, far: first[2] || 2.6, aim: number("aim", 0.4), ahead: number("ahead", 0) };
    let pace = number("speed", 1);
    let paused = query.has("pause");

    const draw = (): void =>
    {
        const { places, lids, sway, tongue } = motion.state();
        const { x, z, yaw } = motion.place;
        dog.pose(places, lids, sway, tongue);
        dog.group.position.set(x, 0, z);
        dog.group.rotation.y = yaw;
        rig.position.set(x, 0, z);
        ground.position.set(x, 0, z);
        middle.value.set(x, 0, z);
        // 0 looks the standing dog in the face, 90 sees its left side.
        const [turn, tilt] = [orbit.turn * Math.PI / 180, orbit.tilt * Math.PI / 180];
        const aim = new Vector3(x, orbit.aim, z - orbit.ahead);
        view.camera.position.set(aim.x - Math.sin(turn) * Math.cos(tilt) * orbit.far, Math.max(0.03, aim.y + Math.sin(tilt) * orbit.far), aim.z - Math.cos(turn) * Math.cos(tilt) * orbit.far);
        view.camera.lookAt(aim);
        view.draw();
    };

    const buttons = new Map<string, HTMLButtonElement>();
    const begin = (name: string): boolean =>
    {
        if (!motion.begin(name)) {return false;}
        for (const [key, button] of buttons) {button.setAttribute("aria-pressed", String(key === name));}
        return true;
    };
    const button = (label: string, press: () => void, into: string): HTMLButtonElement =>
    {
        const made = document.createElement("button");
        made.type = "button";
        made.textContent = label;
        made.addEventListener("click", press);
        document.querySelector(into)?.append(made);
        return made;
    };
    for (const { name, label } of moves) {buttons.set(name, button(label, () => { begin(name); }, "#moves"));}
    const looks: readonly [string, Partial<typeof orbit>][] = [
        ["Front", { turn: 0, tilt: 5, far: 2.4, aim: 0.42, ahead: 0 }], ["Side", { turn: 90, tilt: 4, far: 2.6, aim: 0.38, ahead: 0 }],
        ["Rear", { turn: 180, tilt: 14, far: 2.4, aim: 0.4, ahead: 0 }], ["Face", { turn: 24, tilt: 3, far: 0.95, aim: 0.69, ahead: 0.36 }],
    ];
    for (const [label, to] of looks) {button(label, () => { Object.assign(orbit, to); }, "#tools");}
    const slow = button("Slow motion", () => { pace = pace === 1 ? 0.2 : 1; slow.setAttribute("aria-pressed", String(pace !== 1)); }, "#tools");
    const hold = button("Pause", () => { paused = !paused; hold.setAttribute("aria-pressed", String(paused)); }, "#tools");
    hold.setAttribute("aria-pressed", String(paused));
    document.body.classList.toggle("bare", query.has("bare"));

    let drag: { x: number; y: number } | undefined;
    target.addEventListener("pointerdown", event => { drag = { x: event.clientX, y: event.clientY }; target.setPointerCapture(event.pointerId); });
    target.addEventListener("pointerup", () => { drag = undefined; });
    target.addEventListener("pointercancel", () => { drag = undefined; });
    target.addEventListener("pointermove", event =>
    {
        if (!drag) {return;}
        orbit.turn = (orbit.turn + (event.clientX - drag.x) * 0.35) % 360;
        orbit.tilt = Math.max(-6, Math.min(85, orbit.tilt + (event.clientY - drag.y) * 0.3));
        drag = { x: event.clientX, y: event.clientY };
    });
    target.addEventListener("wheel", event =>
    {
        event.preventDefault();
        orbit.far = Math.max(0.5, Math.min(6, orbit.far * Math.exp(event.deltaY * 0.0012)));
    }, { passive: false });
    addEventListener("keydown", event =>
    {
        const move = moves["1234567890".indexOf(event.key)];
        if (event.key === " " && event.target === target) {hold.click();}
        else if (move) {begin(move.name);}
    });

    begin("stand");
    const wanted = query.get("move");
    if (wanted) {motion.advance(1); begin(wanted);}
    motion.advance(number("t", 0));
    draw();
    if (message) {message.textContent = "";}
    let last: number | undefined;
    let frames = 0;
    view.loop(seconds =>
    {
        const passed = Math.min(0.05, seconds - (last ?? seconds));
        last = seconds;
        frames++;
        if (!paused) {motion.advance(passed * pace);}
        draw();
    });
    Object.assign(window, {
        husky: {
            backend: backendName(view.backend), strands: dog.thin(1), orbit, begin,
            /** Pauses and goes on by exactly this long. */
            step: (seconds: number) => { paused = true; motion.advance(seconds); },
            state: () => { const { places: _places, ...rest } = motion.state(); return { ...rest, place: { ...motion.place }, frames }; },
            gpuTime: view.gpuTime,
        },
    });
}

if (canvas)
{
    start(canvas).catch((error: unknown) =>
    {
        console.error(error);
        if (message) {message.textContent = startFailureMessage(requestedBackend(location.search), error);}
    });
}
