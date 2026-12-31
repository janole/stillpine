import { attribute, cos, float, Fn, fract, length, max, mix, positionGeometry, screenSize, sin, smoothstep, step, uniform, varyingProperty, vec2, vec3 } from "three/tsl";
import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, Vector3 } from "three/webgpu";

import { airflow } from "./breeze.ts";
import type { Daylight } from "./daylight.ts";
import { dryCabin } from "./dry-cabin.ts";
import type { Layer } from "./layer.ts";
import { eyeMotion } from "./rain-motion.ts";
import { driftParts, flakeCount, mostFlakes, snowBox, snowCycle, snowFlakes } from "./snow-motion.ts";

// Falling snow. A box of flakes repeats through the world around the eye (snow-motion.ts), as the
// rain's drops do. A flake is a soft, uneven tuft that turns as it flutters; at speed it is drawn out
// along its way past the eye, as on a short exposure. It is lit as a white thing under the same sky,
// which makes it bright before a dark trunk and nearly vanish before the clouds.
// The scene's depth hides what falls behind trunks and under the ground. Like the rain, the snow
// keeps out of the 4×4 and, on the camera's own layer, out of the mirrors.

/** Metres from the eye at which a flake is gone, so that none covers the lens. */
const near = { none: 0.5, full: 1.5 };
/** Radius in metres of the finest and the coarsest flake. Never drawn smaller than `least` pixels, but fainter instead. */
const radius = { fine: 0.005, coarse: 0.017 };
const least = 0.85;
const opacity = 0.92;
/** Seconds of movement a flake shows, and the share of its own way through the air in it: an eye at rest follows the flakes. */
const exposure = 1 / 130;
const ownWay = 0.2;
/** Metres that eddies carry neighbouring flakes together, and that each flutters by itself. */
const sway = { eddy: 0.45, flutter: 0.11 };
/** Turns of the eddies in a cycle: about 11 and 17 seconds each. */
const eddies = [55, 35] as const;

/** One quad per flake. */
function flakes(seed: number): InstancedBufferGeometry
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const { places, looks } = snowFlakes(seed);
    geometry.setAttribute("place", new InstancedBufferAttribute(places, 4));
    geometry.setAttribute("look", new InstancedBufferAttribute(looks, 4));
    geometry.instanceCount = 0;
    return geometry;
}

/** What a white flake shows under this sky, which lights it from all around. */
function lit(white: Vector3, { fill, sun }: Daylight): void
{
    white.set(...fill.sky).multiplyScalar(0.7).add(new Vector3(...fill.ground).multiplyScalar(0.3))
        .multiplyScalar(fill.intensity / Math.PI)
        .add(new Vector3(...sun.colour).multiplyScalar(0.3 * sun.intensity / Math.PI));
}

/** Snow around the eye, as thick as the weather says. */
export const snowLayer: Layer = {
    name: "snow",
    add: ({ scene, camera, conditions, weather, settings }) =>
    {
        const eye = uniform(new Vector3());
        /** Where the air has carried the box, and how far through the cycle the clock is. */
        const drift = uniform(new Vector3());
        const phase = uniform(0);
        const wind = uniform(new Vector3());
        /** The eye's own velocity. */
        const velocity = uniform(new Vector3());
        const white = uniform(new Vector3());
        /** The view's height at one metre. */
        const spread = uniform(1);
        const cabin = dryCabin();

        const place = attribute("place", "vec4");
        const look = attribute("look", "vec4");
        const extent = vec3(snowBox.width, snowBox.height, snowBox.width);
        const centre = vec3(0, snowBox.lift, 0);
        const strength = varyingProperty("float", "snowStrength");
        const stretch = varyingProperty("float", "snowStretch");
        const angle = varyingProperty("float", "snowAngle");
        const placed = Fn(() =>
        {
            const follows = look.y.div(driftParts).toVar();
            const cell = place.xyz.sub(vec3(0, fract(place.w.mul(phase)), 0)).add(drift.mul(follows).div(extent)).toVar();
            const home = fract(cell.sub(eye.add(centre).div(extent)).add(0.5)).sub(0.5).mul(extent).add(centre).toVar();
            // Eddies are waves through the air that fit the box, so neighbours share them and its copies join.
            const turn = Math.PI * 2;
            const slow = fract(phase.mul(eddies[0])).add(cell.x.mul(2)).add(cell.y).mul(turn).toVar();
            const slower = fract(phase.mul(eddies[1])).add(cell.z.mul(2)).sub(cell.y).mul(turn).toVar();
            const own = fract(phase.mul(look.w)).add(look.z).mul(turn).toVar();
            const swing = mix(1.3, 0.6, look.x).mul(sway.flutter);
            const carried = vec3(sin(slow), sin(slow.add(slower)).mul(0.3), cos(slower)).mul(sway.eddy)
                .add(vec3(sin(own), cos(own.mul(2)).mul(0.15), cos(own.add(look.z.mul(9)))).mul(swing));
            const at = home.add(carried).toVar();
            const distance = max(length(at), 0.05).toVar();

            const fall = place.w.mul(snowBox.height / snowCycle);
            const motion = wind.mul(follows).sub(vec3(0, fall, 0)).mul(ownWay).sub(velocity).toVar();
            const across = motion.cross(at).toVar();
            const side = across.div(max(length(across), 1e-4)).toVar();
            const along = side.cross(at).div(distance).toVar();
            const size = mix(float(radius.fine), float(radius.coarse), look.x).toVar();
            const drawn = max(size, distance.mul(spread).div(screenSize.y).mul(least)).toVar();
            const smear = motion.dot(along).abs().mul(exposure / 2).toVar();
            const long = smear.div(drawn).toVar();

            const seen = smoothstep(near.none, near.full, distance)
                .mul(smoothstep(snowBox.width * 0.3, snowBox.width * 0.48, length(home.xz)).oneMinus())
                .mul(smoothstep(snowBox.height / 2 - 2, snowBox.height / 2, home.y.sub(snowBox.lift).abs()).oneMinus())
                .mul(size.div(drawn).pow(0.8))
                // The same flake smeared over a longer way is fainter.
                .mul(long.mul(0.8).add(1).pow(-0.75))
                .mul(cabin.inside(at.add(eye)).oneMinus()).toVar();
            strength.assign(seen);
            stretch.assign(long);
            angle.assign(sin(own).mul(1.5).add(look.z.mul(40)));
            const { x, y } = positionGeometry;
            // A flake nobody can see takes no pixels.
            return at.add(side.mul(x).mul(drawn).add(along.mul(y).mul(drawn.add(smear))).mul(step(0.004, seen))).add(eye);
        });

        const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
        material.positionNode = placed();
        material.colorNode = white.mul(mix(0.85, 1.1, look.z));
        const tuft = Fn(() =>
        {
            const { x, y } = positionGeometry;
            const up = y.mul(stretch.add(1));
            const at = vec2(x, max(up.abs().sub(stretch), 0).mul(up.sign())).toVar();
            // Uneven lobes, which a smear blurs away.
            const c = cos(angle);
            const s = sin(angle);
            const turned = vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c))).toVar();
            const lobes = sin(turned.x.mul(4).add(look.z.mul(20))).mul(sin(turned.y.mul(5).add(look.z.mul(50)))).mul(0.3).div(stretch.add(1));
            // Even the longest lobe ends inside the quad.
            return smoothstep(0.2, 1, length(at).mul(lobes.add(1.3))).oneMinus().mul(strength).mul(opacity);
        });
        material.opacityNode = tuft();
        const mesh = new Mesh(new InstancedBufferGeometry(), material);
        mesh.name = "Falling snow";
        mesh.frustumCulled = false;
        mesh.layers.set(1);
        camera.layers.enable(1);
        // After the lake, the puddles and the 4×4's glass.
        mesh.renderOrder = 1;
        scene.add(mesh);

        conditions.follow(({ daylight }) => { lit(white.value, daylight); });
        weather.watch(() =>
        {
            // One flake stays between showers, so that the next does not wait for a shader.
            const fewest = weather.current().kind === "snow" ? 1 : 0;
            // Most visits see no snow, so the flakes are made for the first.
            if (fewest && !mesh.geometry.hasAttribute("place")) {mesh.geometry = flakes(settings.seed);}
            mesh.geometry.instanceCount = Math.max(fewest, Math.min(mostFlakes, flakeCount(weather.snow())));
            mesh.visible = mesh.geometry.instanceCount > 0;
        });

        const motionOf = eyeMotion();
        return ({ eye: at, time, vehicle }) =>
        {
            const ahead = vehicle?.occupied ? vehicle.speed : 0;
            const moving = motionOf(at, time, vehicle ? [-Math.sin(vehicle.yaw) * ahead, 0, -Math.cos(vehicle.yaw) * ahead] : undefined);
            if (!mesh.visible) {return;}
            const air = airflow(time);
            const wraps = snowBox.width * driftParts;
            eye.value.set(...at);
            velocity.value.set(...moving);
            spread.value = 2 / camera.projectionMatrix.elements[5];
            drift.value.set(air.drift.x % wraps, 0, air.drift.z % wraps);
            wind.value.set(air.velocity.x, 0, air.velocity.z);
            phase.value = (time % snowCycle + snowCycle) % snowCycle / snowCycle;
            cabin.follow(vehicle);
        };
    },
};
