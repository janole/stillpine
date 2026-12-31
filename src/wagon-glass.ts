import { atan, attribute, cameraPosition, exp, float, Fn, fwidth, length, mix, modelWorldMatrix, mx_noise_float, normalize, positionGeometry, positionWorld, select, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4 } from "three/tsl";
import type { Material,Node, Object3D } from "three/webgpu";
import { BoxGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, Vector4 } from "three/webgpu";

import type { Daylight } from "./daylight.ts";
import type { DrivingFrame } from "./driving.ts";
import type { Drops, Pane } from "./glass-drops.ts";
import { createDrops, glassSettling } from "./glass-drops.ts";
import type { LayerContext } from "./layer.ts";
import type { ReflectedLight } from "./reflected-light.ts";
import { treeline } from "./reflected-light.ts";
import { parts } from "./vehicle-parts.ts";
import type { Wipers } from "./wipers.ts";
import { createWipers, wiperBlade, wiperPivots } from "./wipers.ts";

// Rain on the 4×4's windscreen and front side windows, and the wipers against it. glass-drops.ts
// moves the drops; each is drawn as a small lens lying on the glass that shows the view upside down,
// from a copy of the picture so far or, cheaper, from the treeline that the paint mirrors. It is all
// worked out from the seat alone, and only while the glass is wet. The wipers run in every view.
// Whatever else may settle on the glass, such as snow, can lie in the same panes and be cleared by
// the same wipers.

/** The windscreen's middle and rake, as `cabin` in wagon.ts builds it. */
const screen = { y: 0.405, z: -0.851, rake: 0.35 } as const;
const sideWindow = { x: 0.963, near: -0.42 } as const;
const sideEdges = { left: -0.9, right: -0.05, bottom: 0.18, top: 0.622, lean: 0.17, wiped: false, catches: 0.3 } as const;
/** From the front of the car backwards, as the air streams past the doors. */
const besides: Pane = { ...sideEdges, air: () => [0.75, 0.1] };
const windscreen: Pane = { left: -0.9, right: 0.9, bottom: -0.224, top: 0.23, lean: 0, wiped: true, catches: 1, air: x => [0.6 * x, 1] };
/** Metres outside the glass. */
const outside = 0.004;
/** How much wider than its drop a quad is, for the soft edge. */
const margin = 1.15;
/** How long the glass may go unseen before it is worked out afresh, and the longest step, in seconds. */
const forgets = 3;
const longest = 0.25;
const stepSeconds = 1 / 60;
/** Coarser while nobody watches, so that getting in does not hold a frame up. */
const settlingStep = 1 / 8;

/** What the drops show: nothing, the mirrored treeline, or the scene behind them. */
type Showing = "off" | "treeline" | "scene";

function quads(capacity: number)
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const [place, motion] = ["place", "motion"].map(name =>
    {
        const buffer = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        buffer.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, buffer);
        return buffer;
    }) as [InstancedBufferAttribute, InstancedBufferAttribute];
    geometry.instanceCount = 0;
    const send = (drops: Drops): number =>
    {
        const count = drops.count();
        geometry.instanceCount = count;
        if (count === 0) {return 0;}
        drops.write(place.array as Float32Array, motion.array as Float32Array);
        for (const buffer of [place, motion])
        {
            buffer.clearUpdateRanges();
            buffer.addUpdateRange(0, count * 4);
            buffer.needsUpdate = true;
        }
        return count;
    };
    return { geometry, send };
}

/** Where a pane's drops may look for the view: its edges as left, bottom, right and top. */
const looks = new WeakMap<Object3D, Vector4>();

/** Sunlight as the drops catch it. */
function sunOnGlass()
{
    const colour = uniform(new Vector3());
    const toSun = new Vector3();
    const set = ({ sun, mist, cumulus, cleared = 1 }: Daylight): void =>
    {
        toSun.set(...sun.direction);
        // Cloud hides the sun itself, however bright it is.
        colour.value.set(...sun.colour).multiplyScalar(mist ?? cumulus ? 5 * cleared : 0);
    };
    return { colour, toSun, set };
}

function dropMaterial(showing: Exclude<Showing, "off">, { camera, sceneCopy }: Pick<LayerContext, "camera" | "sceneCopy">, light: ReflectedLight, sun: ReturnType<typeof sunOnGlass>)
{
    // Worked out on the CPU in double precision: far from the origin, the shader's would shake a millimetre.
    const toClip = uniform(new Matrix4()).onObjectUpdate(({ object }, { value }) =>
    {
        if (object) {value.copy(object.matrixWorld).premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix);}
        return value;
    });
    const edges = uniform(new Vector4()).onObjectUpdate(({ object }, self) => (object && looks.get(object)) ?? self.value);
    const back = new Matrix4();
    const sunward = uniform(new Vector3()).onObjectUpdate(({ object }, { value }) =>
        object ? value.copy(sun.toSun).transformDirection(back.copy(object.matrixWorld).invert()) : value);

    const place = attribute("place", "vec4");
    const motion = attribute("motion", "vec4");
    const quad = positionGeometry.xy.mul(margin);
    const long = motion.z.mul(6).clamp(0, 1.3);
    const ahead = normalize(motion.xy.add(vec2(0, -1e-4)));
    const aside = vec2(ahead.y.negate(), ahead.x);
    const flat = place.w.mul(0.3).add(0.85);
    // Metres from the drop's middle, in radii, on the glass and along its own way.
    const spread = aside.mul(quad.x).div(flat.sqrt()).add(ahead.mul(quad.y).mul(flat.sqrt()).mul(long.add(1)));
    const own = varying(vec4(quad, long, place.w));
    const from = varying(spread);
    const middle = varying(place.xyz);

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
    material.positionNode = vec3(place.xy.add(spread.mul(place.z)), -outside);
    const rim = Fn(() =>
    {
        // Narrower behind while it runs, and never quite round.
        const x = own.x.mul(own.y.negate().max(0).mul(own.z).mul(0.7).add(1));
        const turn = atan(own.y, x);
        const lumps = sin(turn.mul(2).add(own.w.mul(50))).mul(0.06).add(sin(turn.mul(3).add(own.w.mul(91))).mul(0.045));
        return length(vec2(x, own.y)).mul(lumps.add(1));
    })().toVar();
    const seen = (): Node<"vec3"> =>
    {
        const scene = showing === "scene" ? sceneCopy() : undefined;
        if (!scene)
        {
            const view = positionWorld.sub(cameraPosition).normalize();
            const bend = modelWorldMatrix.mul(vec4(from.mul(-0.75), 0, 0)).xyz;
            const ray = view.add(bend).normalize();
            const crowns = mx_noise_float(ray.xz.mul(9)).mul(0.12).add(0.3);
            return treeline(ray, crowns, float(0.12), 1.5, light);
        }
        // The middle of a drop shows what lies straight behind it, its edges the far sides of the view.
        const reach = rim.mul(0.7).add(0.3);
        const at = middle.xy.sub(from.mul(reach).mul(vec2(0.42, 0.3))).clamp(edges.xy, edges.zw);
        const clip = toClip.mul(vec4(at, 0, 1));
        const uv = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).clamp(0.002, 0.998);
        return scene.colour(uv).bent;
    };
    material.colorNode = Fn(() =>
    {
        const up = from.y;
        const sky = mix(light.horizon, light.zenith, 0.4);
        const through = seen().mul(smoothstep(0.1, 1, up).mul(-0.62).add(1));
        const lit = mix(through, sky, smoothstep(0.2, 1, up.negate()).mul(0.5));
        const shaded = lit.mul(smoothstep(0.72, 1, rim).mul(-0.42).add(1));
        // The sun stands upside down in it, too, and only shines in from in front of the pane.
        const spot = from.add(sunward.xy.mul(0.8));
        const glint = exp(spot.dot(spot).mul(-26)).mul(smoothstep(0.05, -0.3, sunward.z));
        return shaded.add(sun.colour.mul(glint));
    })();
    const soft = fwidth(rim).clamp(0.02, 0.7);
    material.opacityNode = smoothstep(float(1), float(1).sub(soft), rim).mul(0.96);
    return material;
}

/** The film a blade leaves: rings of fine streaks that are gone before it comes back. */
function filmOf(light: ReflectedLight)
{
    const blade = uniform(0);
    const way = uniform(1);
    /** Radians since it last turned back. */
    const since = uniform(0);
    const strength = uniform(0);
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
    material.colorNode = mix(light.horizon, light.zenith, 0.4);
    material.opacityNode = Fn(() =>
    {
        const sum = float(0).toVar();
        for (const pivot of wiperPivots)
        {
            const at = positionGeometry.xy.sub(vec2(pivot, wiperBlade.foot));
            const reach = length(at);
            const behind = blade.sub(atan(at.y, at.x)).mul(way);
            // What lies ahead was passed before it turned back.
            const turned = select(behind.greaterThan(0), behind, behind.negate().add(since.mul(2)));
            const streaks = mx_noise_float(vec2(reach.mul(150), turned.mul(2.5).add(pivot))).mul(0.7).add(0.45).clamp(0, 1);
            const swept = step(wiperBlade.from, reach).mul(smoothstep(wiperBlade.to, wiperBlade.to - 0.004, reach)).mul(step(0, at.y));
            // It begins behind the rubber, not on it.
            const trails = exp(turned.mul(-2.6)).mul(smoothstep(0.008, 0.02, turned.mul(reach)));
            sum.addAssign(trails.mul(streaks).mul(swept));
        }
        return sum.mul(strength).mul(0.07);
    })();
    const mesh = new Mesh(new PlaneGeometry(1.8, 0.45), material);
    /** Follows the wipers for a step. Without a sweep the film dries at once. */
    const follow = (wipers: Wipers, rain: number, seconds: number): boolean =>
    {
        const next = wipers.outwards() ? 1 : -1;
        since.value = way.value === next ? since.value + Math.abs(wipers.angle() - blade.value) : 0;
        way.value = next;
        blade.value = wipers.angle();
        const goal = wipers.speed() > 0 ? Math.min(1, 0.3 + rain) : 0;
        strength.value += (goal - strength.value) * Math.min(1, seconds * 6);
        return strength.value > 0.01;
    };
    return { mesh, follow };
}

/** The arms with their blades, turning about the foot of the windscreen. Each is a thin steel arm along the rubber's back. */
function arms(finish: Material, black: number, steel: number)
{
    const { add, mesh, box } = parts();
    const { from, to } = wiperBlade;
    // The rubber, the spine that holds it, and the arm rising from the pivot to its middle.
    box(black, (from + to) / 2, 0, 0.002, to - from, 0.006, 0.011);
    box(steel, (from + to) / 2, 0, -0.006, to - from - 0.03, 0.008, 0.005);
    box(steel, 0.12, 0, -0.016, 0.24, 0.012, 0.007, 0.002);
    box(steel, 0.237, 0, -0.011, 0.02, 0.015, 0.014, 0.003);
    add(new CylinderGeometry(0.015, 0.019, 0.026, 14).rotateX(Math.PI / 2).translate(0, 0, -0.008), black);
    const arm = mesh(finish);
    return wiperPivots.map(pivot =>
    {
        const copy = arm.clone();
        copy.name = "Wiper";
        copy.position.set(pivot, wiperBlade.foot, -0.02);
        return copy;
    });
}

/** The trim of a windscreen without working wipers. */
function fixedTrim(finish: Material, black: number)
{
    const { add, mesh } = parts();
    for (const side of [-1, 1]) {add(new BoxGeometry(0.66, 0.018, 0.015).rotateZ(-0.09).rotateX(screen.rake).translate(side * 0.444, 0.233, -0.939), black);}
    return mesh(finish);
}

/** The wet glass and the wipers of one 4×4. `finish` is the body's own material. */
export function wagonGlass(finish: Material, light: ReflectedLight, seed: number, tints: { black: number; steel: number })
{
    const pane = new Group();
    pane.position.set(0, screen.y, screen.z);
    pane.rotation.x = screen.rake;
    const blades = arms(finish, tints.black, tints.steel);
    pane.add(...blades);
    const trim = fixedTrim(finish, tints.black);
    const group = new Group();
    group.add(pane, trim);
    const sun = sunOnGlass();
    const wipers = createWipers();
    const turnBlades = (): void => { for (const blade of blades) {blade.rotation.z = wipers.angle();} };
    turnBlades();
    const show = (working: boolean): void =>
    {
        trim.visible = !working;
        for (const blade of blades) {blade.visible = working;}
    };
    show(false);

    /** Joins it to the scene. Returns what runs before each frame. */
    const attach = ({ camera, fx, sceneCopy, weather }: Pick<LayerContext, "camera" | "fx" | "sceneCopy" | "weather">) =>
    {
        const panes = [windscreen, besides, besides].map((edges, i) =>
        {
            const capacity = i === 0 ? 5000 : 1200;
            const drops = createDrops(edges, seed + 4021 + i, capacity);
            const { geometry, send } = quads(capacity);
            const mesh = new Mesh(geometry);
            looks.set(mesh, i === 0 ? new Vector4(-0.86, -0.17, 0.86, 0.205) : new Vector4(-0.84, 0.21, sideWindow.near, 0.6));
            if (i === 0) {pane.add(mesh);}
            else
            {
                // x backwards along the car and y up, so the pane's z points to the left.
                const side = i === 1 ? -1 : 1;
                mesh.matrixAutoUpdate = false;
                mesh.matrix.makeBasis(new Vector3(0, 0, 1), new Vector3(0, 1, 0), new Vector3(-1, 0, 0)).setPosition(side * sideWindow.x + (side < 0 ? -2 * outside : 0), 0, 0);
                group.add(mesh);
            }
            return { drops, send, mesh };
        });
        const film = filmOf(light);
        pane.add(film.mesh);
        for (const mesh of [film.mesh, ...panes.map(({ mesh }) => mesh)])
        {
            mesh.visible = false;
            mesh.frustumCulled = false;
            mesh.raycast = () => undefined;
            // Only the driver's own camera sees them, no mirror. They lie before the rain outside.
            mesh.layers.set(1);
            mesh.renderOrder = 2;
        }
        camera.layers.enable(1);
        const materials = new Map<Showing, MeshBasicNodeMaterial>();
        const showing = (): Showing => fx.option("windscreen") as Showing;
        const wear = (): void =>
        {
            const now = showing();
            show(now !== "off");
            if (now === "off") {return;}
            let material = materials.get(now);
            if (!material)
            {
                material = dropMaterial(now, { camera, sceneCopy }, light, sun);
                materials.set(now, material);
            }
            for (const { mesh } of panes) {mesh.material = material;}
        };
        wear();
        fx.watch("windscreen", wear);

        let last: number | undefined;
        let lastSeen: number | undefined;
        let run: number | undefined;
        /** When the driver got in, or long ago. */
        let since: number | undefined;
        const advance = (seconds: number, speed: number, pair: Wipers | undefined): void =>
        {
            const rain = weather.rain();
            const from = pair?.angle() ?? 0;
            pair?.advance(seconds, rain);
            const turned = pair && { from, to: pair.angle() };
            for (const { drops } of panes) {if (rain > 0 || drops.count() > 0) {drops.advance(seconds, { rain, speed, blades: turned });}}
        };
        const clear = (): void => { for (const { drops } of panes) {drops.clear();} };
        /** The glass as the rain so far has left it, wiped for as long as somebody has been at the wheel. */
        const settle = (speed: number, driven: number): void =>
        {
            clear();
            if (weather.rain() === 0) {return;}
            // Wipers that are running keep their place, and others stand in for them here.
            const pair = wipers.sweeps() > 0 ? createWipers() : wipers;
            for (let left = glassSettling; left > 0; left -= settlingStep) {advance(settlingStep, speed, left <= driven ? pair : undefined);}
        };
        const update = (vehicle: DrivingFrame, time: number): void =>
        {
            const seconds = last === undefined ? 0 : time - last;
            const step = seconds > 0 && seconds < 2 ? Math.min(longest, seconds) : 0;
            // Whoever is at the wheel in the first frame has been there for long.
            since = vehicle.occupied ? since ?? (last === undefined ? -Infinity : time) : undefined;
            last = time;
            const working = showing() !== "off";
            const seated = working && vehicle.occupied && vehicle.camera === "cockpit";
            const speed = Math.max(0, vehicle.speed);
            if (run !== undefined && run !== vehicle.run)
            {
                wipers.park();
                clear();
                lastSeen = time;
            }
            ({ run } = vehicle);
            const load = vehicle.occupied ? weather.rain() : 0;
            if (seated && (lastSeen === undefined || Math.abs(time - lastSeen) > forgets)) {settle(speed, time - (since ?? time));}
            for (let left = step; working && left > 1e-6; left -= stepSeconds)
            {
                const part = Math.min(left, stepSeconds);
                if (seated) {advance(part, speed, wipers);}
                else {wipers.advance(part, load);}
            }
            if (seated) {lastSeen = time;}
            turnBlades();
            for (const { drops, send, mesh } of panes) {mesh.visible = seated && send(drops) > 0;}
            film.mesh.visible = film.follow(wipers, weather.rain(), step) && seated;
        };
        const state = () => ({
            drops: panes.map(({ drops }) => drops.count()),
            running: panes.map(({ drops }) => drops.running()),
            wiper: { angle: wipers.angle(), speed: wipers.speed(), sweeps: wipers.sweeps() },
        });
        return { update, state };
    };
    return { group, attach, setLight: sun.set };
}

/** What the checks and the sound see of the glass. */
export type GlassState = ReturnType<ReturnType<ReturnType<typeof wagonGlass>["attach"]>["state"]>;
