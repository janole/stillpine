import { attribute, float, Fn, fract, length, max, mix, positionGeometry, screenSize, smoothstep, step, uniform, varyingProperty, vec3, vec4 } from "three/tsl";
import { BufferAttribute, Color, DoubleSide, Euler, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3 } from "three/webgpu";

import { airflow } from "./breeze.ts";
import { wagon } from "./car.ts";
import type { Layer } from "./layer.ts";
import { box, boxesPerCycle, cycle, dropCount, exposure, eyeMotion,mostDrops, rainDrops } from "./rain-motion.ts";

// Falling rain. A box of drops repeats through the world around the eye (rain-motion.ts), and each is
// drawn as the streak it leaves on a short exposure, seen from the moving camera: nearly upright when
// standing, rushing at the windscreen at speed, with no special case for either. The method follows
// rain.js in 1300Rally (https://github.com/raduparvete/1300Rally, MIT); the code is our own.
// The scene's depth hides what falls behind trunks and under the ground. A camera layer of its own
// keeps the drops, which are placed around this eye, out of the lake's and the puddles' mirrors.

/** Metres from the eye at which a streak is gone: drops at the lens would flash across the picture. */
const near = { none: 0.6, full: 2 };
/** A streak's width in metres for the finest and the coarsest drop. Never drawn thinner than `hairline` pixels, but fainter instead. */
const width = { fine: 0.0016, coarse: 0.0034 };
const hairline = 0.9;
const opacity = 0.43;
/** The dry room in and under the 4×4, in its own frame: below the roof, from the raked windscreen's foot to the tailgate. */
const cabin = { side: wagon.width / 2 - 0.04, roof: wagon.height / 2 + 0.03, front: -0.99, sill: 0.15, rake: 0.365, back: wagon.length / 2 };

/** One quad per drop: x is the side of the streak, y runs from its tail to the drop. */
function streaks(seed: number): InstancedBufferGeometry
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute("drop", new InstancedBufferAttribute(rainDrops(seed), 4));
    geometry.instanceCount = 0;
    return geometry;
}

/** Rain around the eye, as hard as the weather says. */
export const rainLayer: Layer = {
    name: "rain",
    add: ({ scene, camera, conditions, weather, settings }) =>
    {
        const eye = uniform(new Vector3());
        /** Where the air has carried the box, and how far through the cycle the fall is. */
        const drift = uniform(new Vector3());
        const phase = uniform(0);
        /** The air's velocity as seen from the eye. */
        const wind = uniform(new Vector3());
        const light = uniform(new Color());
        /** The view's height at one metre. */
        const spread = uniform(1);
        const toCabin = uniform(new Matrix4());
        const sheltered = uniform(0);

        const drop = attribute("drop", "vec4");
        const size = drop.w.sub(boxesPerCycle.slow).div(boxesPerCycle.fast - boxesPerCycle.slow).clamp();
        const extent = vec3(box.width, box.height, box.width);
        const centre = vec3(0, box.lift, 0);
        const strength = varyingProperty("float", "rainStrength");
        const placed = Fn(() =>
        {
            const cell = drop.xyz.sub(vec3(0, fract(drop.w.mul(phase)), 0));
            const at = fract(cell.add(drift.sub(eye).sub(centre).div(extent)).add(0.5)).sub(0.5).mul(extent).add(centre).toVar();
            const fall = drop.w.mul(box.height / cycle);
            const motion = wind.sub(vec3(0, fall, 0)).toVar();
            const tail = at.sub(motion.mul(exposure)).toVar();
            const along = positionGeometry.y;
            const point = mix(tail, at, along).toVar();
            const distance = max(length(point), 0.05).toVar();

            const across = motion.cross(point).toVar();
            const side = across.div(max(length(across), 1e-4));
            const pixel = distance.mul(spread).div(screenSize.y);
            const wide = mix(float(width.fine), float(width.coarse), size).toVar();
            const drawn = max(wide, pixel.mul(hairline)).toVar();

            const inside = (end: typeof at) =>
            {
                const local = toCabin.mul(vec4(end.add(eye), 1)).xyz;
                return step(local.x.abs(), cabin.side).mul(step(local.y, cabin.roof)).mul(step(max(local.y.sub(cabin.sill), 0).mul(cabin.rake).add(cabin.front), local.z)).mul(step(local.z, cabin.back));
            };
            const dry = max(inside(at), inside(tail)).mul(sheltered);
            const seen = smoothstep(near.none, near.full, length(at)).mul(smoothstep(near.none, near.full, length(tail)))
                .mul(smoothstep(box.width * 0.3, box.width * 0.49, length(at.xz)).oneMinus())
                .mul(smoothstep(box.height / 2 - 1.5, box.height / 2, at.y.sub(box.lift).abs()).oneMinus())
                // The same drop smeared over a longer streak is fainter.
                .mul(fall.div(length(motion)).min(1).sqrt())
                .mul(wide.div(drawn).pow(0.5)).mul(dry.oneMinus());
            strength.assign(seen);
            // A streak nobody can see takes no pixels.
            return point.add(side.mul(positionGeometry.x).mul(drawn).mul(0.5).mul(step(0.004, seen))).add(eye);
        });

        const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
        material.positionNode = placed();
        material.colorNode = light;
        // Rounded across the streak and tapered at both ends.
        const { x, y } = positionGeometry;
        material.opacityNode = strength.mul(x.mul(x).oneMinus()).mul(y.mul(y.oneMinus()).mul(4).sqrt()).mul(opacity);
        const mesh = new Mesh(streaks(settings.seed), material);
        mesh.frustumCulled = false;
        mesh.layers.set(1);
        camera.layers.enable(1);
        // After the lake, the puddles and the 4×4's glass.
        mesh.renderOrder = 1;
        scene.add(mesh);

        conditions.follow(({ daylight: { sky } }) =>
        {
            // A drop shows the bright sky above and around it upside down, whatever stands behind it.
            light.value.setRGB(...sky.horizon).lerp(new Color().setRGB(...sky.zenith), 0.4);
        });
        weather.watch(() =>
        {
            // One drop stays between showers, so that the next does not wait for a shader.
            const least = weather.current().kind === "rain" ? 1 : 0;
            mesh.geometry.instanceCount = Math.max(least, Math.min(mostDrops, dropCount(weather.rain())));
            mesh.visible = mesh.geometry.instanceCount > 0;
        });

        const motionOf = eyeMotion();
        const pose = new Matrix4();
        const turn = new Euler();
        return ({ eye: at, time, vehicle }) =>
        {
            const ahead = vehicle?.occupied ? vehicle.speed : 0;
            const velocity = motionOf(at, time, vehicle ? [-Math.sin(vehicle.yaw) * ahead, 0, -Math.cos(vehicle.yaw) * ahead] : undefined);
            if (!mesh.visible) {return;}
            const air = airflow(time);
            eye.value.set(...at);
            spread.value = 2 / camera.projectionMatrix.elements[5];
            drift.value.set(air.drift.x % box.width, 0, air.drift.z % box.width);
            wind.value.set(air.velocity.x - velocity[0], -velocity[1], air.velocity.z - velocity[2]);
            phase.value = (time % cycle + cycle) % cycle / cycle;
            sheltered.value = vehicle?.kind === "offroad" ? 1 : 0;
            if (vehicle) {toCabin.value.copy(pose.makeRotationFromEuler(turn.set(vehicle.pitch, vehicle.yaw, vehicle.roll, "YXZ")).setPosition(vehicle.x, vehicle.y, vehicle.z)).invert();}
        };
    },
};
