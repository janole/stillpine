import { attribute, exp, float, Fn, fract, length, max, mix, positionGeometry, positionWorld, screenSize, sin, smoothstep, step, texture, uniform, varyingProperty, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, DoubleSide, DynamicDrawUsage, Euler, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial, RedFormat, RepeatWrapping, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import type { Daylight } from "./daylight.ts";
import type { VehicleStep } from "./driving.ts";
import type { Layer } from "./layer.ts";
import { createRandom } from "./noise.ts";
import { eyeMotion } from "./rain-motion.ts";
import type { VehicleKind } from "./vehicle.ts";
import { vehicles } from "./vehicle.ts";
import type { Moisture, Ring } from "./wheel-spray.ts";
import { alive, cloudKinds, createWheelSpray, drag, gravity } from "./wheel-spray.ts";
import { shelterAround } from "./world-tile.ts";

// Draws what the wheels throw up (wheel-spray.ts) in two batches: flecks as the streaks a short
// exposure leaves, seen from the moving camera as in rain.ts, and soft clouds that turn to the eye.
// A piece is uploaded once and its place follows from its age, so only new ones cost anything on
// the CPU. Nothing here gives light: water and dust are lit like a white or a sandy wall facing the
// same sky. Clouds fade out where they would cut into the ground, the body or the lens, which needs
// no depth texture. Like the rain, the spray keeps out of the cabin and of the mirrors.

/** Seconds of movement one streak shows. */
const exposure = 1 / 75;
/** Never thinner than this many pixels, but fainter instead. */
const hairline = 0.95;
/** Linear reflectance of wet stones and of dry road dust. */
const tones = { grit: [0.075, 0.062, 0.05], dust: [0.5, 0.42, 0.34] } as const;
const downwind = [breeze.x / Math.hypot(breeze.x, breeze.z), 0, breeze.z / Math.hypot(breeze.x, breeze.z)] as const;

/** The space that stays dry, in the body's own frame. */
function shell(kind: VehicleKind)
{
    const { width, length: long, height } = vehicles[kind];
    // Only the 4×4 has a model with a roof; the driver of the others sits where its cabin will be.
    return kind === "offroad" ? { side: width / 2, floor: -0.42, roof: height / 2 + 0.03, half: long / 2 }
        : { side: width / 2, floor: -height / 2, roof: 1.05, half: long / 2 };
}

/** What a white surface shows under this sky, and the light a clear drop bends towards the eye. */
function lit({ fill, sun, sky }: Daylight): { white: Vector3; clear: Vector3 }
{
    const white = new Vector3(...fill.sky).multiplyScalar(0.7).add(new Vector3(...fill.ground).multiplyScalar(0.3))
        .multiplyScalar(fill.intensity / Math.PI)
        .add(new Vector3(...sun.colour).multiplyScalar(0.3 * sun.intensity / Math.PI));
    const clear = new Vector3(...sky.horizon).lerp(new Vector3(...sky.zenith), 0.5);
    return { white, clear: clear.lerp(white, 0.5) };
}

/** One quad per piece, with the ring's own arrays as attributes. */
function quads(from: Ring)
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const { origin, launch, look, air, capacity } = from;
    const attributes = Object.entries({ origin, launch, look, ...air ? { air } : {} }).map(([name, values]) =>
    {
        const buffer = new InstancedBufferAttribute(values, 4);
        buffer.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, buffer);
        return buffer;
    });
    let sent = 0;
    let era = 0;
    const send = (): void =>
    {
        if (from.era !== era) {sent = 0;}
        ({ era } = from);
        const fresh = Math.min(from.written - sent, capacity);
        if (fresh > 0)
        {
            const first = (from.written - fresh) % capacity;
            const before = Math.min(fresh, capacity - first);
            for (const buffer of attributes)
            {
                buffer.addUpdateRange(first * 4, before * 4);
                if (fresh > before) {buffer.addUpdateRange(0, (fresh - before) * 4);}
                buffer.needsUpdate = true;
            }
        }
        sent = from.written;
        // One piece even while there is none, so the shaders are ready for the first.
        geometry.instanceCount = Math.max(1, Math.min(from.written, capacity));
    };
    return { geometry, send };
}

/** Smooth noise that repeats, for the ragged edges of the clouds. */
function tatters(seed: number): DataTexture
{
    const size = 128;
    const random = createRandom(seed + 6113);
    const total = new Float32Array(size * size);
    for (const [cells, weight] of [[8, 0.5], [16, 0.28], [32, 0.15], [64, 0.07]] as const)
    {
        const grid = Array.from({ length: cells * cells }, random);
        const ease = (t: number): number => t * t * (3 - 2 * t);
        for (let i = 0; i < size * size; i++)
        {
            const [x, y] = [i % size * cells / size, Math.floor(i / size) * cells / size];
            const [u, v] = [ease(x % 1), ease(y % 1)];
            const at = (dx: number, dy: number): number => grid[(Math.floor(y) + dy) % cells * cells + (Math.floor(x) + dx) % cells] ?? 0;
            total[i] = (total[i] ?? 0) + weight * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v);
        }
    }
    const map = new DataTexture(Uint8Array.from(total, value => Math.round(255 * value)), size, size, RedFormat);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

/** The spray of one kind of vehicle, behind the `spray` technique. */
export function createSprayLayer(kind: VehicleKind): Layer
{
    return {
        name: "spray",
        add: context =>
        {
            const { scene, camera, conditions, terrain, fx, settings, ground, wetness, vehicleSteps } = context;
            const spray = createWheelSpray(settings.seed, terrain, vehicles[kind]);
            const on = (): boolean => fx.option("spray") === "on";
            const sheltered = shelterAround(terrain);
            /** How full a resident hollow is here, once the puddles have filled them. */
            const hollow = (x: number, z: number): number =>
            {
                const drawn = ground?.drawn(x, z);
                const bed = drawn?.geometry.getAttribute("poolBed");
                return drawn && bed ? drawn.corners.reduce((sum, corner, i) => sum + bed.getY(corner) * (drawn.weights[i] ?? 0), 0) : 0;
            };
            const throwSpray = ({ read, seconds, stepSeconds, run }: VehicleStep): void =>
            {
                if (!on()) {return;}
                spray.follow(run, seconds);
                const moisture: Moisture = { level: wetness.level(), pools: fx.option("puddles") !== "off", hollow, shelter: sheltered };
                spray.step(read(), seconds, stepSeconds, moisture);
            };
            vehicleSteps.push(throwSpray);

            let latest = 0;
            const count = (ring: Ring): number => alive(ring, latest);
            context.spray = () => ({ flecks: count(spray.flecks), clouds: count(spray.clouds), thrown: spray.flecks.written + spray.clouds.written });
            let drawing: ReturnType<typeof draw> | undefined;
            const draw = () =>
            {
                const now = uniform(0);
                const eye = uniform(new Vector3());
                const velocity = uniform(new Vector3());
                const spread = uniform(1);
                const white = uniform(new Vector3());
                const clear = uniform(new Vector3());
                const toBody = uniform(new Matrix4());
                const body = shell(kind);
                const flecks = quads(spray.flecks);
                const clouds = quads(spray.clouds);

                const origin = attribute("origin", "vec4");
                const launch = attribute("launch", "vec4");
                const look = attribute("look", "vec4");
                const air = attribute("air", "vec4");
                /** A fall with drag that follows the wind, in closed form. */
                const flight = (age: Node<"float">, k: Node<"float">, weight: Node<"float"> | number, wind: Node<"vec3">): Node<"vec3"> =>
                {
                    const slowed = exp(k.mul(age).negate()).oneMinus().div(k);
                    return origin.xyz.add(launch.xyz.mul(slowed)).add(wind.mul(age.sub(slowed))).sub(vec3(0, float(gravity).mul(weight).mul(age.sub(slowed)).div(k), 0));
                };
                const living = (age: Node<"float">): Node<"float"> => step(0, age).mul(step(age, launch.w));
                /** Metres outside the body, 0 within it. */
                const outside = (point: Node<"vec3">): Node<"float"> =>
                {
                    const local = toBody.mul(vec4(point, 1)).xyz;
                    const middle = vec3(0, (body.floor + body.roof) / 2, 0);
                    return length(max(local.sub(middle).abs().sub(vec3(body.side, (body.roof - body.floor) / 2, body.half)), 0));
                };

                const strength = varyingProperty("float", "sprayStrength");
                const tint = varyingProperty("vec3", "sprayTint");
                const streak = Fn(() =>
                {
                    const age = now.sub(origin.w).toVar();
                    const stone = step(look.x, 0).toVar();
                    const k = mix(float(drag.drop).add(look.y.mul(1.2)), float(drag.grit), stone).toVar();
                    const calm = vec3(0);
                    const head = flight(age, k, 1, calm).sub(eye).toVar();
                    const back = age.clamp(0, exposure).toVar();
                    // Where it was against the camera of that moment.
                    const tail = flight(age.sub(back), k, 1, calm).sub(eye).add(velocity.mul(back)).toVar();
                    const motion = head.sub(tail).add(vec3(0, 1e-4, 0)).toVar();
                    const middle = head.add(tail).mul(0.5).toVar();
                    const distance = max(length(middle), 0.05).toVar();
                    const across = motion.cross(middle).toVar();
                    const side = across.div(max(length(across), 1e-6)).toVar();
                    const along = side.cross(middle).div(distance).toVar();
                    const size = look.x.abs();
                    const drawn = max(size, distance.mul(spread).div(screenSize.y).mul(hairline)).toVar();
                    const seen = living(age).mul(smoothstep(0.55, 1, age.div(launch.w)).oneMinus())
                        .mul(smoothstep(0.5, 1.8, distance)).mul(smoothstep(45, 70, distance).oneMinus())
                        .mul(size.div(drawn).pow(0.6)).mul(step(0.001, outside(head.add(eye)))).toVar();
                    strength.assign(seen.mul(look.z));
                    const water = mix(white, clear, look.y).mul(mix(0.75, 1.1, look.y));
                    const grit = white.mul(vec3(...tones.grit)).mul(mix(0.7, 1.7, look.y));
                    tint.assign(mix(water, grit, stone).mul(look.w));
                    const { x, y } = positionGeometry;
                    const point = mix(tail, head, y.mul(0.5).add(0.5)).add(side.mul(x).add(along.mul(y.mul(motion.dot(along).sign()))).mul(drawn).mul(0.5));
                    return point.mul(step(0.002, seen)).add(eye);
                });
                const thin = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
                thin.positionNode = streak();
                thin.colorNode = tint;
                const { x: across, y: along } = positionGeometry;
                thin.opacityNode = strength.mul(across.mul(across).oneMinus()).mul(along.pow(4).oneMinus());

                const map = texture(tatters(settings.seed));
                const density = varyingProperty("float", "cloudDensity");
                const shade = varyingProperty("vec3", "cloudShade");
                const billow = Fn(() =>
                {
                    const age = now.sub(origin.w).toVar();
                    const life = age.div(launch.w).clamp().toVar();
                    const dusty = step(cloudKinds.dust - 0.5, air.x).mul(step(air.x, cloudKinds.dust + 0.5)).toVar();
                    const sheet = step(cloudKinds.sheet - 0.5, air.x).toVar();
                    const k = mix(mix(float(drag.mist), float(drag.dust), dusty), float(drag.sheet), sheet).toVar();
                    const wind = vec3(...downwind).mul(air.z).mul(sheet.oneMinus());
                    // Mist sinks a little, dust hangs.
                    const centre = flight(age, k, mix(mix(float(0.035), float(0.012), dusty), float(1), sheet), wind).sub(eye).toVar();
                    const distance = max(length(centre), 0.05).toVar();
                    const size = mix(look.x, look.y, life.pow(0.6)).toVar();
                    // Mist stands upright; a splash is drawn out along its way past the eye, as the drops in it are.
                    const passing = launch.xyz.mul(exp(k.mul(age).negate())).sub(vec3(0, age.mul(gravity), 0)).sub(velocity);
                    const right = centre.cross(mix(vec3(0, 1, 0), passing.add(vec3(0, 1e-3, 0)), sheet)).normalize().toVar();
                    const up = right.cross(centre).div(distance).mul(mix(1, 2.4, sheet)).toVar();
                    const seen = living(age)
                        .mul(smoothstep(0, mix(float(0.12), float(0.05), sheet), age))
                        .mul(smoothstep(mix(float(0.15), float(0.4), sheet), 1, life).oneMinus())
                        .mul(smoothstep(1, 3.6, distance.sub(size.mul(0.5)))).mul(look.z).toVar();
                    density.assign(seen);
                    const colour = mix(white.mul(0.78), white.mul(vec3(...tones.dust)).mul(1.4), dusty);
                    shade.assign(colour.mul(air.y));
                    const { x, y } = positionGeometry;
                    return centre.add(right.mul(x).add(up.mul(y)).mul(size)).mul(step(0.002, seen)).add(eye);
                });
                const soft = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
                soft.positionNode = billow();
                soft.colorNode = shade;
                const puff = Fn(() =>
                {
                    const at = positionGeometry.xy.toVar();
                    const seed = look.w;
                    const age = now.sub(origin.w);
                    const sheet = step(cloudKinds.sheet - 0.5, air.x);
                    const angle = seed.mul(40).add(age.mul(seed.sub(0.5)));
                    const [c, s] = [sin(angle.add(Math.PI / 2)), sin(angle)];
                    const turned = mix(vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c))).mul(0.16), at.mul(vec2(0.42, 0.13)), sheet);
                    const torn = map.sample(turned.add(vec2(fract(seed.mul(17.3)), fract(seed.mul(71.9))))).r;
                    const round = at.dot(at).oneMinus().clamp();
                    // A splash tears into strands, mist only gets uneven.
                    const shape = mix(round.mul(round).mul(smoothstep(0.2, 0.75, torn)), smoothstep(0.4, 0.95, torn.add(round.mul(0.25))).mul(round), sheet);
                    const low = smoothstep(0, mix(float(0.4), float(0.08), sheet), positionWorld.y.sub(air.w));
                    return shape.mul(low).mul(smoothstep(0.02, 0.3, outside(positionWorld))).mul(density);
                });
                soft.opacityNode = puff();
                // Clouds behind the streaks, both after the lake, the puddles and the glass.
                const meshes = [new Mesh(clouds.geometry, soft), new Mesh(flecks.geometry, thin)] as const;
                for (const [i, mesh] of meshes.entries())
                {
                    mesh.frustumCulled = false;
                    mesh.layers.set(1);
                    mesh.renderOrder = 1 + i / 10;
                    scene.add(mesh);
                }
                camera.layers.enable(1);
                conditions.follow(({ daylight }) =>
                {
                    const light = lit(daylight);
                    white.value.copy(light.white);
                    clear.value.copy(light.clear);
                });
                return { now, eye, velocity, spread, toBody, flecks, clouds, meshes };
            };

            fx.watch("spray", () =>
            {
                spray.clear(0);
                if (!on()) {for (const mesh of drawing?.meshes ?? []) {mesh.visible = false;}}
            });
            const motionOf = eyeMotion();
            const pose = new Matrix4();
            const turn = new Euler();
            let warm = 0;
            return ({ eye: at, time, vehicle }) =>
            {
                if (!on() || !vehicle) {return;}
                drawing ??= draw();
                const { now, eye, velocity, spread, toBody, flecks, clouds, meshes } = drawing;
                spray.follow(vehicle.run, vehicle.seconds);
                // The drawn pose lies between the last two steps, and so does the spray.
                const seconds = spray.since(vehicle.seconds - vehicle.stepSeconds);
                const ahead = vehicle.occupied ? vehicle.speed : 0;
                velocity.value.set(...motionOf(at, time, [-Math.sin(vehicle.yaw) * ahead, 0, -Math.cos(vehicle.yaw) * ahead]));
                now.value = seconds;
                eye.value.set(...at);
                spread.value = 2 / camera.projectionMatrix.elements[5];
                toBody.value.copy(pose.makeRotationFromEuler(turn.set(vehicle.pitch, vehicle.yaw, vehicle.roll, "YXZ")).setPosition(vehicle.x, vehicle.y, vehicle.z)).invert();
                flecks.send();
                clouds.send();
                // The first frames compile the shaders, before anything flies.
                const starting = warm++ < 2;
                meshes[0].visible = starting || seconds < spray.clouds.ends;
                meshes[1].visible = starting || seconds < spray.flecks.ends;
                latest = seconds;
            };
        },
    };
}
