import { attribute, exp, float, Fn, fract, length, max, mix, positionGeometry, positionWorld, screenSize, sin, smoothstep, step, texture, transformNormalToView, uniform, varyingProperty, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DoubleSide, Mesh, MeshLambertNodeMaterial, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import type { Layer } from "./layer.ts";
import { trailLift } from "./race-trail.ts";
import { eyeMotion } from "./rain-motion.ts";
import { teamStep } from "./sled-team.ts";
import { createSnowSpray, puffWeight, snowDrag } from "./snow-spray.ts";
import { quads, tatters } from "./spray-draw.ts";
import { alive, gravity } from "./spray-ring.ts";

// Draws the snow that the sled team throws up (snow-spray.ts), as spray.ts does for the wheels:
// grains as the streaks a short exposure leaves, and soft puffs that turn to the eye. Both are lit
// like level snow at their place, shadows included, so they match the trail they came from.
// Loaded only with the race.

/** Seconds of movement one streak shows. */
const exposure = 1 / 90;
/** Never thinner than this many pixels, but fainter instead. */
const hairline = 0.95;
/** The share of the grains on the Low setting. */
const sparse = 0.4;
const pace = Math.hypot(breeze.x, breeze.z);
const downwind = [breeze.x / pace, 0, breeze.z / pace] as const;

/** The snow in the air behind the team. */
export const racePowderLayer: Layer = {
    name: "powder",
    optIn: true,
    needsTrees: true,
    add: context =>
    {
        const { scene, camera, settings, fx, teamSteps } = context;
        const snow = createSnowSpray(settings.seed, trailLift);
        const thin = (): void => { snow.thin(fx.choice().preset === "low" ? sparse : 1); };
        thin();
        teamSteps.push(snow.step);

        const now = uniform(0);
        const eye = uniform(new Vector3());
        const velocity = uniform(new Vector3());
        const spread = uniform(1);
        const grains = quads(snow.grains);
        const puffs = quads(snow.puffs);
        const origin = attribute("origin", "vec4");
        const launch = attribute("launch", "vec4");
        const look = attribute("look", "vec4");
        const air = attribute("air", "vec4");
        /** A fall with drag that follows the wind, in closed form. */
        const flight = (age: Node<"float">, k: number, weight: number, wind: Node<"vec3">): Node<"vec3"> =>
        {
            const slowed = exp(age.mul(-k)).oneMinus().div(k);
            return origin.xyz.add(launch.xyz.mul(slowed)).add(wind.mul(age.sub(slowed))).sub(vec3(0, age.sub(slowed).mul(gravity * weight / k), 0));
        };
        const living = (age: Node<"float">): Node<"float"> => step(0, age).mul(step(age, launch.w));
        const { x: across, y: along } = positionGeometry;

        const snowColour = vec3(0.9, 0.93, 0.97);
        /** Snow lit as if it lay on the ground. */
        const powder = (): MeshLambertNodeMaterial =>
        {
            const material = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
            material.normalNode = transformNormalToView(vec3(0, 1, 0));
            return material;
        };

        const strength = varyingProperty("float", "grainStrength");
        const streak = Fn(() =>
        {
            const age = now.sub(origin.w).toVar();
            const calm = vec3(0);
            const head = flight(age, snowDrag.grain, 1, calm).sub(eye).toVar();
            const back = age.clamp(0, exposure).toVar();
            // Where it was against the camera of that moment.
            const tail = flight(age.sub(back), snowDrag.grain, 1, calm).sub(eye).add(velocity.mul(back)).toVar();
            const motion = head.sub(tail).add(vec3(0, 1e-4, 0)).toVar();
            const middle = head.add(tail).mul(0.5).toVar();
            const distance = max(length(middle), 0.05).toVar();
            const wide = motion.cross(middle).toVar();
            const side = wide.div(max(length(wide), 1e-6)).toVar();
            const up = side.cross(middle).div(distance).toVar();
            const drawn = max(look.x, distance.mul(spread).div(screenSize.y).mul(hairline)).toVar();
            const seen = living(age).mul(smoothstep(0.7, 1, age.div(launch.w)).oneMinus())
                .mul(smoothstep(0.35, 0.8, distance)).mul(smoothstep(30, 50, distance).oneMinus())
                .mul(look.x.div(drawn).pow(0.7)).toVar();
            strength.assign(seen.mul(look.z));
            const point = mix(tail, head, along.mul(0.5).add(0.5)).add(side.mul(across).add(up.mul(along.mul(motion.dot(up).sign()))).mul(drawn).mul(0.5));
            return point.mul(step(0.002, seen)).add(eye);
        });
        const fine = powder();
        fine.positionNode = streak();
        // Some turn their shaded side.
        fine.colorNode = snowColour.mul(mix(0.5, 1.08, look.y));
        fine.opacityNode = strength.mul(across.mul(across).oneMinus()).mul(along.pow(4).oneMinus());

        const map = texture(tatters(settings.seed));
        const density = varyingProperty("float", "puffDensity");
        const radius = varyingProperty("float", "puffRadius");
        const billow = Fn(() =>
        {
            const age = now.sub(origin.w).toVar();
            const life = age.div(launch.w).clamp().toVar();
            const centre = flight(age, snowDrag.puff, puffWeight, vec3(...downwind).mul(air.z)).sub(eye).toVar();
            const distance = max(length(centre), 0.05).toVar();
            const size = mix(look.x, look.y, life.pow(0.55)).toVar();
            const right = centre.cross(vec3(0, 1, 0)).normalize().toVar();
            const up = right.cross(centre).div(distance).toVar();
            const seen = living(age).mul(smoothstep(0, 0.04, age)).mul(smoothstep(0.1, 1, life).oneMinus())
                .mul(smoothstep(0.5, 1.4, distance.sub(size))).mul(look.z).toVar();
            density.assign(seen);
            radius.assign(size);
            return centre.add(right.mul(across).add(up.mul(along)).mul(size)).mul(step(0.002, seen)).add(eye);
        });
        const soft = powder();
        soft.positionNode = billow();
        const puff = Fn(() =>
        {
            const at = positionGeometry.xy.toVar();
            const seed = look.w;
            const angle = seed.mul(40).add(now.sub(origin.w).mul(seed.sub(0.5)));
            const [c, s] = [sin(angle.add(Math.PI / 2)), sin(angle)];
            const turned = vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c))).mul(0.17);
            const torn = map.sample(turned.add(vec2(fract(seed.mul(17.3)), fract(seed.mul(71.9))))).r;
            const round = at.dot(at).oneMinus().clamp();
            // It thins out towards the ground instead of being cut off there.
            const low = smoothstep(0, max(radius.mul(0.5), float(0.02)), positionWorld.y.sub(air.w));
            return round.pow(1.7).mul(smoothstep(0.2, 0.65, torn)).mul(low).mul(density);
        });
        soft.opacityNode = puff();
        // Grey below and white above. Without that nobody would see it against snow of its own colour.
        soft.colorNode = mix(vec3(0.42, 0.48, 0.57), snowColour, smoothstep(-0.75, 0.45, along));

        // Puffs behind the grains, both after the lake. Like the rain, neither shows in mirrors.
        const meshes = [new Mesh(puffs.geometry, soft), new Mesh(grains.geometry, fine)] as const;
        for (const [i, mesh] of meshes.entries())
        {
            mesh.name = "Thrown snow";
            mesh.frustumCulled = false;
            mesh.receiveShadow = true;
            mesh.layers.set(1);
            mesh.renderOrder = 1 + i / 10;
            scene.add(mesh);
        }
        camera.layers.enable(1);

        context.powder = () => ({ grains: alive(snow.grains, now.value), puffs: alive(snow.puffs, now.value), thrown: snow.grains.written + snow.puffs.written });
        const motionOf = eyeMotion();
        let warm = 0;
        return ({ race, eye: at, time }) =>
        {
            if (!race) {return;}
            thin();
            snow.follow(race.attempt);
            // The team is drawn one step late, and so is its snow.
            now.value = Math.max(0, race.clock - teamStep);
            for (const fall of context.pawfalls ?? []) {snow.paw(fall, now.value);}
            eye.value.set(...at);
            velocity.value.set(...motionOf(at, time));
            spread.value = 2 / camera.projectionMatrix.elements[5];
            grains.send();
            puffs.send();
            // The first frames compile the shaders, before anything flies.
            const starting = warm++ < 2;
            meshes[0].visible = starting || now.value < snow.puffs.ends;
            meshes[1].visible = starting || now.value < snow.grains.ends;
        };
    },
};
