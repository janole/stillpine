import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, TorusGeometry } from "three/webgpu";

import type { Layer } from "./layer.ts";
import type { RaceView } from "./race-camera.ts";
import type { DogMotion } from "./race-dog.ts";
import { createDog } from "./race-dog.ts";
import { createCord, sagOf } from "./race-lines.ts";
import { trailLift } from "./race-trail.ts";
import type { Heard, TeamState } from "./sled-team.ts";
import { teamTable } from "./sled-team.ts";
import type { TeamPose } from "./team-clock.ts";
import { drawnHeight } from "./world-tile.ts";

// The sled team: a skinned wheel dog, trial dogs, the lines between them and the sled with its
// driver. Where everything is comes from the simulation. What the team feels shows here: dogs lean
// into a loaded line, the line hangs through when it is slack, the leaders look the way they were
// called and lift their heads when they are unsure.

/** The team as a frame shows it. */
export interface RaceFrame
{
    pose: TeamPose;
    countdown: number;
    team: TeamState;
    view: RaceView;
    /** The call at the next junction, to tell a doubt from an answer. */
    wanted?: Heard["call"];
}

const coats = [
    { back: "#4b4f55", belly: "#dcdcd6" },
    { back: "#2c2d30", belly: "#d8d5cb" },
    { back: "#8a8d90", belly: "#eceae3" },
    { back: "#7a5038", belly: "#e6ddcf" },
] as const;
/** Newtons on one pair at which its dogs lean all the way in. */
const fullLoad = 70;
/** Seconds for heads and the driver to change their posture. */
const settle = 0.18;
/** Metres above the ground: where the tug lines meet the harness and the line runs. */
const harness = 0.5;
const low = 0.34;

/** A sled facing -z with its runners on y = 0, and the parts of it that move. */
function buildSled(): { group: Group; driver: Group; mat: Group; brake: Group }
{
    const paint = (color: string, roughness = 0.7): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ color, roughness });
    const [wood, cloth, coat, dark, metal] = [paint("#a8763e"), paint("#b3421f", 0.95), paint("#23435c", 0.95), paint("#1b1d1f", 0.9), paint("#8b9094", 0.4)];
    const group = new Group();
    const box = (parent: Group, material: MeshStandardNodeMaterial, [w, h, l]: readonly [number, number, number], [x, y, z]: readonly [number, number, number], tilt = 0): Mesh =>
    {
        const mesh = new Mesh(new BoxGeometry(w, h, l), material);
        mesh.position.set(x, y, z);
        mesh.rotation.x = tilt;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    };
    const { bow, tail } = teamTable;
    const handle = { y: 0.98, z: -0.05 };
    for (const side of [-0.25, 0.25])
    {
        box(group, wood, [0.045, 0.03, bow + tail - 0.3], [side, 0.02, 0.15]);
        box(group, wood, [0.045, 0.03, 0.36], [side, 0.085, -0.85], 0.42);
        box(group, wood, [0.03, 0.22, 0.03], [side, 0.13, -0.55]);
        box(group, wood, [0.03, 0.22, 0.03], [side, 0.13, 0.12]);
        box(group, wood, [0.03, 0.78, 0.03], [side, 0.6, 0], -0.1);
        box(group, wood, [0.03, 0.03, 0.95], [side, 0.42, -0.42], -0.22);
        // A glove on the handlebar.
        box(group, dark, [0.09, 0.07, 0.1], [side * 0.72, handle.y + 0.01, handle.z]);
    }
    box(group, wood, [0.56, 0.035, 0.035], [0, handle.y, handle.z]);
    for (let i = 0; i < 5; i++) {box(group, wood, [0.09, 0.015, 0.9], [-0.2 + i * 0.1, 0.24, -0.25]);}
    box(group, cloth, [0.42, 0.2, 0.72], [0, 0.35, -0.24]);
    const brush = new Mesh(new TorusGeometry(0.25, 0.018, 8, 18, Math.PI), wood);
    // Lying flat, its round towards the dogs.
    brush.rotation.x = -Math.PI / 2;
    brush.position.set(0, 0.2, -0.75);
    brush.castShadow = true;
    group.add(brush);

    const mat = new Group();
    mat.position.set(0, 0.2, 0.42);
    box(mat, dark, [0.36, 0.02, 0.42], [0, 0, 0.21]);
    const brake = new Group();
    brake.position.set(0, 0.24, 0.34);
    box(brake, metal, [0.4, 0.03, 0.05], [0, 0, 0.16]);
    for (const side of [-0.14, 0.14]) {box(brake, metal, [0.025, 0.12, 0.025], [side, -0.05, 0.16]);}
    group.add(mat, brake);

    const driver = new Group();
    // It leans from the feet.
    driver.position.set(0, 0.05, 0.62);
    const body = (mesh: Mesh, x: number, y: number, z: number, tilt = 0): void =>
    {
        mesh.position.set(x, y, z);
        mesh.rotation.x = tilt;
        mesh.castShadow = true;
        driver.add(mesh);
    };
    for (const side of [-0.17, 0.17])
    {
        body(new Mesh(new CapsuleGeometry(0.075, 0.72, 4, 10), dark), side, 0.45, 0);
        body(new Mesh(new CylinderGeometry(0.045, 0.045, 0.6, 8), coat), side * 1.25, 1.14, -0.3, 1.05);
    }
    body(new Mesh(new CapsuleGeometry(0.17, 0.42, 4, 14), coat), 0, 1.14, -0.02, -0.12);
    body(new Mesh(new SphereGeometry(0.12, 14, 12), cloth), 0, 1.6, -0.08);
    group.add(driver);
    return { group, driver, mat, brake };
}

/** The team, drawn wherever the race has it. */
export const raceTeamLayer: Layer = {
    name: "team",
    optIn: true,
    needsTrees: true,
    add: ({ scene, course, terrain, ground, huskies, fx, trailHeight }) =>
    {
        if (!course) {return undefined;}
        const group = new Group();
        group.name = "Sled team";
        group.position.y = trailLift;
        const height = drawnHeight(terrain, ground?.meshHeight);
        let near = 0;
        const dogs = coats.map((coat, i) =>
        {
            if (huskies && (i === 2 || huskies.four))
            {
                huskies.count++;
                return huskies.make((x, z) => trailHeight ? trailHeight(x, z, near) - trailLift : height(x, z));
            }
            return createDog(coat, i * 0.37);
        });
        const sled = buildSled();
        sled.group.rotation.order = "YXZ";
        const cord = new MeshStandardNodeMaterial({ color: "#d9a520", roughness: 0.8 });
        const [towline, gangline] = [createCord(cord, 0.011), createCord(cord, 0.011)];
        const tugs = dogs.map(() => createCord(cord, 0.007));
        group.add(...dogs.map(dog => dog.group), sled.group, towline.mesh, gangline.mesh, ...tugs.map(({ mesh }) => mesh));
        scene.add(group);
        let [glance, alert, crouch] = [0, 0, 0];
        let last = 0;

        return ({ race, time }) =>
        {
            group.visible = !!race;
            if (!race) {return;}
            const { pose, team, view, wanted } = race;
            const share = 1 - Math.exp(-Math.max(0, Math.min(0.1, time - last)) / settle);
            last = time;
            const { heard } = team;
            const unsure = heard.committed && heard.call !== wanted || team.regroup > 0;
            const heading = (heard.listening || heard.committed) && heard.call !== "straight" ? heard.call === "left" ? 1 : -1 : 0;
            glance += (heading - glance) * share;
            alert += (Number(unsure) - alert) * share;
            crouch += (Math.max(team.brake, team.push > 0 ? 0.6 : 0) - crouch) * share;

            if (huskies) {huskies.tufts = huskies.fur && fx.choice().preset !== "low";}
            for (const [i, dog] of dogs.entries())
            {
                const place = pose.dogs[i];
                if (!place) {continue;}
                const leads = i < 2;
                near = (leads ? team.lead : team.wheel).distance;
                dog.group.position.set(place.x, place.y, place.z);
                dog.group.rotation.y = place.yaw;
                const motion: DogMotion = {
                    travelled: place.travelled, speed: place.speed, time,
                    effort: Math.min(1, (leads ? team.lead : team.wheel).load / fullLoad) * (team.regroup > 0 ? 0.4 : 1),
                    glance: leads ? glance : 0.25 * glance,
                    alert: leads ? alert : 0.5 * alert,
                };
                if ("tug" in dog) {dog.move(motion, place, race.countdown, !!huskies?.tufts);}
                else {dog.move(motion);}
            }

            const { x, y, z, yaw, pitch, roll } = pose.sled;
            sled.group.position.set(x, y, z);
            sled.group.rotation.set(pitch, yaw, roll);
            sled.mat.rotation.x = 0.42 * team.mat;
            sled.mat.position.y = 0.2 - 0.02 * team.mat;
            sled.brake.position.y = 0.24 - 0.17 * team.brake;
            // From the runners the driver is where the eye is.
            sled.driver.visible = view === "chase";
            sled.driver.rotation.x = -0.16 * crouch;

            /** Between the dogs of a pair, `behind` metres behind their middles. */
            const between = (pair: 0 | 2, behind: number, height: number): readonly [number, number, number] =>
            {
                const [a, b] = [pose.dogs[pair], pose.dogs[pair + 1]];
                if (!a || !b) {return [x, y, z];}
                return [(a.x + b.x) / 2 + Math.sin(a.yaw) * behind, (a.y + b.y) / 2 + height, (a.z + b.z) / 2 + Math.cos(a.yaw) * behind];
            };
            const { bow, dogReach, line, pairGap } = teamTable;
            const nose = [x - Math.sin(yaw) * bow, y + 0.2 + Math.sin(pitch) * bow, z - Math.cos(yaw) * bow] as const;
            const hitch = between(2, dogReach, low);
            const front = between(0, dogReach, low);
            const apart = (a: readonly [number, number, number], b: readonly [number, number, number]): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
            towline.lay(nose, hitch, sagOf(line, apart(nose, hitch)), Math.min(nose[1], hitch[1]) - 0.18);
            gangline.lay(hitch, front, sagOf(pairGap, apart(hitch, front)), Math.min(hitch[1], front[1]) - 0.3);
            for (const [i, tug] of tugs.entries())
            {
                const dog = pose.dogs[i];
                if (!dog) {continue;}
                const model = dogs[i];
                const knot = model && "tug" in model ? model.tug : undefined;
                tug.lay(i < 2 ? front : hitch, knot ? [knot.x, knot.y, knot.z] : [dog.x + Math.sin(dog.yaw) * 0.3, dog.y + harness, dog.z + Math.cos(dog.yaw) * 0.3]);
            }
        };
    },
};
