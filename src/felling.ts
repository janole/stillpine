import { Quaternion, Vector3 } from "three/webgpu";

import type { Curves } from "./bow.ts";
import type { Edits, Fell } from "./edits.ts";
import { trunkSections } from "./fallen.ts";
import type { ForestPhysics } from "./forest-physics.ts";
import { layerFelled } from "./forest-physics.ts";
import type { TreeSolid } from "./forest-solids.ts";
import { hingeOf } from "./notch.ts";
import { created } from "./physics.ts";
import { lieAt, pushFrom, stemMass, tipped } from "./stem.ts";

// A tree on its way down. As soon as the change log says that the axe has felled one, its trunk
// becomes a Jolt body on a hinge where the last wood holds, which lets go once the notch has
// closed. The trunk meets the ground, other trunks, vehicles and the walker. The crown has no shape
// of its own: it drags through the air, brushes past everything standing and holds the trunk off
// the ground on springs, as its branches would. Once it lies still, its pose goes into the change
// log and the body gives way to colliders that stay.

/** What there is to see and hear of the falling trees in one frame. */
export interface FellingFrame
{
    /** The middle of each trunk's lower end in world metres, and the turn. */
    falling: ReadonlyMap<string, { position: Vector3; rotation: Quaternion }>;
    /** How loudly the crowns rush through the air, from zero to one. */
    rush: number;
    /** What happened since the last frame: the wood giving way, and the trunk hitting something. */
    events: readonly { kind: "creak" | "thud"; mass: number }[];
}

interface Falling
{
    solid: TreeSolid;
    height: number;
    mass: number;
    /** Points of the crown along the trunk, and how far their branches reach below it. */
    boughs: readonly { along: number; reach: number }[];
    body: InstanceType<ForestPhysics["jolt"]["BodyID"]>;
    hinge?: InstanceType<ForestPhysics["jolt"]["TwoBodyConstraint"]>;
    age: number;
    still: number;
    /** Its fastest turn so far, until it has hit something. */
    fastest: number;
    landed: boolean;
    held: boolean;
    /** Steps it has been stuck on its way down. */
    stuck: number;
    now: { position: Vector3; rotation: Quaternion };
    before: { position: Vector3; rotation: Quaternion };
}

// The notch has closed by then and tears the last wood.
const hingeLean = 62 * Math.PI / 180;
/** Radians per second it starts with: the wood gives way slowly, then its weight takes over. */
const start = 0.13;
const steps = { still: 20, stuck: 12, longest: 60 * 25 };
// Leaning less than this it has not come down: it hangs in another tree, and is helped past.
const downLean = 68 * Math.PI / 180;
const nudge = { force: 0.12, turns: 200, most: 1200 };
// Where the live crown begins, and its widest reach, as shares of the tree's height.
const crown = { from: 0.5, spread: 0.17, stiff: 0.32 };
const boughCount = 5;
const gravity = 9.81;
const friction = 0.8;
const up = new Vector3(0, 1, 0);

/** Fells the trees the change log names, `ground` being the height of the soil. */
export function createFelling(physics: ForestPhysics, edits: Edits, ground: (x: number, z: number) => number, curves?: Curves)
{
    const { jolt, world, stepSeconds } = physics;
    const system = world.GetPhysicsSystem();
    const bodies = system.GetBodyInterface();
    const falling = new Map<string, Falling>();
    let events: FellingFrame["events"][number][] = [];
    let record = () => {};

    const poseOf = (body: Falling["body"]) =>
    {
        const p = bodies.GetPosition(body);
        const position = new Vector3(p.GetX(), p.GetY(), p.GetZ());
        const q = bodies.GetRotation(body);
        return { position, rotation: new Quaternion(q.GetX(), q.GetY(), q.GetZ(), q.GetW()) };
    };
    const letGo = (tree: Falling) =>
    {
        if (tree.hinge) {system.RemoveConstraint(tree.hinge);}
        tree.hinge = undefined;
    };
    const remove = (id: string, tree: Falling) =>
    {
        letGo(tree);
        bodies.RemoveBody(tree.body);
        bodies.DestroyBody(tree.body);
        jolt.destroy(tree.body);
        falling.delete(id);
    };

    const begin = (edit: Fell, solid: TreeSolid) =>
    {
        const { x, y, z, id, tree } = solid;
        if (!tree) {return;}
        const vector = (a: number, b: number, c: number) => new jolt.Vec3(a, b, c);
        const settings = new jolt.StaticCompoundShapeSettings();
        const sections = trunkSections({ id, ...tree }, edit.height, curves);
        for (const [i, to] of sections.entries())
        {
            const from = sections[i - 1];
            if (!from) {continue;}
            const [a, b] = [new Vector3(...from.at), new Vector3(...to.at)];
            const turn = new Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize());
            const middle = vector((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
            const along = new jolt.Quat(turn.x, turn.y, turn.z, turn.w);
            settings.AddShape(middle, along, new jolt.TaperedCapsuleShapeSettings(a.distanceTo(b) / 2, to.radius, from.radius), 0);
            jolt.destroy(middle);
            jolt.destroy(along);
        }
        const shape = created(jolt, settings);
        const heart = shape.GetCenterOfMass();
        const middle = new Vector3(heart.GetX(), heart.GetY(), heart.GetZ());
        const [dx, dz] = pushFrom(edit.side);
        const upright = tipped(tree.turn, dx, dz, 0);
        const origin = new jolt.RVec3(x, y + edit.height, z);
        const rotation = new jolt.Quat(upright.x, upright.y, upright.z, upright.w);
        const creation = new jolt.BodyCreationSettings(shape, origin, rotation, jolt.EMotionType_Dynamic, layerFelled);
        const mass = stemMass(tree);
        creation.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
        creation.mMassPropertiesOverride.mMass = mass;
        creation.mMotionQuality = jolt.EMotionQuality_LinearCast;
        creation.mFriction = friction;
        creation.mRestitution = 0.02;
        creation.mLinearDamping = 0.05;
        creation.mAngularDamping = 0.1;
        const body = new jolt.BodyID(bodies.CreateAndAddBody(creation, jolt.EActivation_Activate).GetIndexAndSequenceNumber());
        shape.Release();

        const hinge = hingeOf(edits.marks(edit.target), tree.radius);
        const pin = new jolt.HingeConstraintSettings();
        const at = new jolt.RVec3(x + hinge.x, y + edit.height, z + hinge.z);
        pin.mPoint1 = pin.mPoint2 = at;
        const axis = vector(dz, 0, -dx);
        const normal = vector(0, 1, 0);
        pin.mHingeAxis1 = pin.mHingeAxis2 = axis;
        pin.mNormalAxis1 = pin.mNormalAxis2 = normal;
        // An invalid id stands for the world itself.
        const world = new jolt.BodyID();
        const constraint = bodies.CreateConstraint(pin, world, body);
        system.AddConstraint(constraint);

        const turning = new Vector3(dz, 0, -dx).multiplyScalar(start);
        const moving = turning.clone().cross(middle.applyQuaternion(upright).sub(new Vector3(hinge.x, 0, hinge.z)));
        const linear = vector(moving.x, moving.y, moving.z);
        const angular = vector(turning.x, turning.y, turning.z);
        bodies.SetLinearAndAngularVelocity(body, linear, angular);
        for (const object of [origin, rotation, creation, pin, at, axis, normal, world, linear, angular]) {jolt.destroy(object);}

        const boughs = Array.from({ length: boughCount }, (_, i) =>
        {
            const f = i / boughCount;
            return { along: (crown.from + (1 - crown.from) * f) * tree.height - edit.height, reach: crown.spread * crown.stiff * tree.height * Math.sqrt(1 - f) };
        });
        const now = poseOf(body);
        falling.set(edit.target, { solid, height: tree.height, mass, boughs, body, hinge: constraint, age: 0, still: 0, fastest: 0, landed: false, held: false, stuck: 0, now, before: now });
        events.push({ kind: "creak", mass });
    };

    /** The branches in the air and against the ground. */
    const brush = ({ body, hinge, boughs, now, mass, height }: Falling) =>
    {
        const [force, at] = [new jolt.Vec3(0, 0, 0), new jolt.RVec3(0, 0, 0)];
        let held = 0;
        for (const { along, reach } of boughs)
        {
            const point = up.clone().multiplyScalar(along).applyQuaternion(now.rotation).add(now.position);
            at.Set(point.x, point.y, point.z);
            const v = bodies.GetPointVelocity(body, at);
            const [vx, vy, vz] = [v.GetX(), v.GetY(), v.GetZ()];
            const drag = -0.02 * height ** 2 * Math.hypot(vx, vy, vz);
            const pressed = Math.min(1.5, (reach - point.y + ground(point.x, point.z)) / reach);
            let lift = 0;
            let grip = 0;
            const slide = Math.hypot(vx, vz);
            if (pressed > 0)
            {
                const share = mass / boughs.length;
                // Springy, but they break and give rather than throw the trunk back.
                lift = Math.max(0, share * (3 * gravity * pressed ** 1.5 - 5 * vy * pressed));
                // Twigs dig in: they hold against a slope, up to a point.
                grip = -share * Math.min(1, pressed) * 1.6 * gravity / (slide + 0.15);
                held += Math.min(1, pressed) / boughs.length;
            }
            force.Set(vx * (drag + grip), vy * drag + lift, vz * (drag + grip));
            bodies.AddForce(body, force, at, jolt.EActivation_DontActivate);
        }
        // The torn end digs in as well.
        const { position } = now;
        if (!hinge && position.y - ground(position.x, position.z) < 0.6)
        {
            at.Set(position.x, position.y, position.z);
            const v = bodies.GetPointVelocity(body, at);
            const [vx, vz] = [v.GetX(), v.GetZ()];
            const grip = -0.45 * mass * gravity / (Math.hypot(vx, vz) + 0.3);
            force.Set(vx * grip, 0, vz * grip);
            bodies.AddForce(body, force, at, jolt.EActivation_DontActivate);
        }
        // The branches keep it from rolling away, too.
        const axis = up.clone().applyQuaternion(now.rotation);
        const spin = bodies.GetAngularVelocity(body);
        const roll = -(spin.GetX() * axis.x + spin.GetY() * axis.y + spin.GetZ() * axis.z) * held * 1.5 * mass;
        force.Set(axis.x * roll, axis.y * roll, axis.z * roll);
        bodies.AddTorque(body, force, jolt.EActivation_DontActivate);
        jolt.destroy(force);
        jolt.destroy(at);
    };

    /** Rolls a tree that hangs in another off to one side, then to the other. */
    const free = (tree: Falling) =>
    {
        const { body, now, height, mass } = tree;
        if (++tree.stuck < steps.stuck || tree.stuck > nudge.most) {return;}
        letGo(tree);
        const axis = up.clone().applyQuaternion(now.rotation);
        const side = Math.floor(tree.stuck / nudge.turns) % 2 ? -1 : 1;
        const across = Math.hypot(axis.x, axis.z) || 1;
        const push = side * nudge.force * mass * gravity * Math.min(3, 1 + tree.stuck / nudge.turns / 2);
        const point = axis.clone().multiplyScalar(0.7 * height).add(now.position);
        const force = new jolt.Vec3(-axis.z / across * push, 0, axis.x / across * push);
        const at = new jolt.RVec3(point.x, point.y, point.z);
        bodies.SetFriction(body, 0.02);
        bodies.AddForce(body, force, at, jolt.EActivation_Activate);
        jolt.destroy(force);
        jolt.destroy(at);
    };

    const settle = (id: string, tree: Falling) =>
    {
        const { solid, now: { position, rotation } } = tree;
        const offset = position.clone().sub(new Vector3(solid.x, solid.y, solid.z));
        remove(id, tree);
        // One that slipped out of the world, as when its ground went, lies as if it had fallen straight.
        edits.settle(id, offset.y > -8 && offset.length() < 45 ? lieAt(offset, rotation) : undefined);
        record();
    };

    const fall = (id: string, tree: Falling) =>
    {
        const { body, solid } = tree;
        tree.before = tree.now;
        tree.now = poseOf(body);
        // Asleep on a vehicle: it goes on when that drives away.
        if (!bodies.IsActive(body) && tree.held) {return;}
        tree.age++;
        tree.held = physics.onHeavy(body);
        const lean = Math.acos(Math.min(1, Math.max(-1, up.clone().applyQuaternion(tree.now.rotation).y)));
        if (tree.hinge && lean > hingeLean) {letGo(tree);}
        if (tree.stuck && lean > downLean)
        {
            tree.stuck = 0;
            bodies.SetFriction(body, friction);
        }
        const turning = bodies.GetAngularVelocity(body).Length();
        if (!tree.landed && tree.fastest > 0.35 && turning < 0.65 * tree.fastest)
        {
            tree.landed = true;
            events.push({ kind: "thud", mass: tree.mass });
        }
        tree.fastest = Math.max(tree.fastest, turning);
        const moving = bodies.GetLinearVelocity(body).Length() + turning * tree.height / 4;
        if (lean < downLean && !tree.held && tree.age > 60 && (tree.stuck || turning < 0.08)) {free(tree);}
        // While the last wood still holds, it only looks as if it stood still.
        tree.still = moving < 0.12 && !tree.held && !tree.hinge && (lean > downLean || tree.stuck > nudge.most) ? tree.still + 1 : 0;
        const lost = tree.now.position.y < solid.y - 8;
        if (tree.still > steps.still || !tree.held && tree.age > steps.longest || lost)
        {
            settle(id, tree);
            return;
        }
        brush(tree);
    };

    physics.onStep(() => { for (const [id, tree] of [...falling]) {fall(id, tree);} });

    edits.watch(ids =>
    {
        for (const id of ids)
        {
            const edit = edits.of(id);
            const tree = falling.get(id);
            const falls = edit?.kind === "fell" && edit.falling;
            if (tree && !falls) {remove(id, tree);}
            if (tree || !falls) {continue;}
            const solid = physics.trunk(id);
            if (solid) {begin(edit, solid);}
        }
    });

    return {
        /** Calls `listener` whenever a tree has come to rest in the change log. */
        onRecord: (listener: () => void) => { record = listener; },
        /** What moves, blended to the frame, and what happened since the last call. */
        frame: (): FellingFrame =>
        {
            const t = physics.blend();
            const taken = events;
            events = [];
            let rush = 0;
            for (const { body, height } of falling.values()) {rush = Math.max(rush, Math.min(1, bodies.GetAngularVelocity(body).Length() * height / 14));}
            return {
                falling: new Map([...falling].map(([id, { now, before }]) =>
                    [id, { position: before.position.clone().lerp(now.position, t), rotation: before.rotation.clone().slerp(now.rotation, t) }])),
                rush,
                events: taken,
            };
        },
        /** Counts for the checks: trees on their way down. */
        state: () => ({ falling: falling.size, seconds: Math.max(0, ...[...falling.values()].map(({ age }) => age * stepSeconds)) }),
        dispose: () => { for (const [id, tree] of [...falling]) {remove(id, tree);} },
    };
}
