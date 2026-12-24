import { Quaternion, Vector3 } from "three/webgpu";

import type { Edits } from "./edits.ts";
import { gone } from "./edits.ts";
import type { Physics } from "./physics.ts";
import { created, layerFalling, layerHeavy, layerSettling } from "./physics.ts";
import type { TrunkSolid } from "./solids.ts";
import { breakHeight, brushRadius, bumperHeight, flat, laidLean, lieAt, pressed, sideOf, snapImpulse, snapLean, snapSpeed, stemForce, stemMass, tipped } from "./stem.ts";

// The 4×4 against young trees. They are no wall to it (`physics.blockHeavy`): each step this
// finds the stems inside its outline, leans them away from the side that touched them and pushes
// back on the chassis with what the wood can bear. Brush stays pressed flat. A thicker stem snaps
// when hit hard or leaned too far; it then falls as a Jolt body on a hinge that soon lets go. The
// change log gets one entry per tree, and the resting pose once the stem lies still.
//
// The split into things that bend, break and stand, the capped momentum of a break and the
// broken part as a body that never pushes back follow the roadside posts of RallyBench by
// matthewthedude (https://github.com/matthewthedude/rallybench). No code of it is used.

/** What the impacts need of the vehicle: its outline, motion and a way to push it. */
export interface Hull
{
    width: number;
    length: number;
    mass: number;
    pose: () => { x: number; y: number; z: number; yaw: number };
    /** Velocity along x and z of the chassis at a point. */
    velocityAt: (x: number, y: number, z: number) => [number, number];
    /** Applies an impulse in N·s along x and z at a point. */
    push: (ix: number, iz: number, x: number, y: number, z: number) => void;
}

/** A stem that has just snapped. */
export interface Snap
{
    id: string;
    x: number;
    /** Height of the break. */
    y: number;
    z: number;
    /** The way it was pushed, and how fast. */
    dx: number;
    dz: number;
    speed: number;
    radius: number;
    /** Its change's index, for seeded splinters. */
    index: number;
}

/** What moves in the current frame. */
export interface ImpactFrame
{
    /** Whether the vehicle flattens what it drives over. */
    on: boolean;
    /** Stems leaning by an angle towards (dx, dz). */
    leaning: ReadonlyMap<string, { lean: number; dx: number; dz: number }>;
    /** Broken stems on their way down: the broken end in world metres and the turn. */
    falling: ReadonlyMap<string, { position: Vector3; rotation: Quaternion }>;
    /** Breaks since the last frame. */
    snaps: readonly Snap[];
}

interface Stem
{
    solid: TrunkSolid;
    id: string;
    radius: number;
    height: number;
    turn: number;
}

/** A face of the vehicle's outline: across it or along it, and which end. */
interface Contact
{
    side: boolean;
    sign: number;
    /** Outward normal where it touched, in the vehicle's frame. */
    right: number;
    back: number;
}

interface Leaning
{
    stem: Stem;
    lean: number;
    before: number;
    speed: number;
    dx: number;
    dz: number;
    contact?: Contact;
}

interface Falling
{
    stem: Stem;
    body: InstanceType<Physics["jolt"]["BodyID"]>;
    hinge?: InstanceType<Physics["jolt"]["TwoBodyConstraint"]>;
    age: number;
    still: number;
    now: { position: Vector3; rotation: Quaternion };
    before: { position: Vector3; rotation: Quaternion };
}

const reach = 7;
// Bumper corners are round: a stem caught near one is pushed aside rather than ahead.
const corner = 0.35;
const sideways = 0.5;
// A break slows the vehicle over a tenth of a second rather than in one jolt.
const breakSteps = 6;
const steps = { hinge: 70, settling: 240, longest: 600, still: 15 };
const hingeLean = 65 * Math.PI / 180;
const quickest = 7;

function touch(right: number, back: number, { width, length }: Hull): Contact
{
    const x = Math.max(0, Math.abs(right) - width / 2 + corner);
    const z = Math.max(0, Math.abs(back) - length / 2 + corner);
    const signs = [Math.sign(right) || 1, Math.sign(back) || 1] as const;
    const reached = Math.hypot(x, z);
    if (reached === 0)
    {
        // Already well inside, as after a jump: out by the nearer face.
        const side = width / 2 - Math.abs(right) < length / 2 - Math.abs(back);
        return { side, sign: side ? signs[0] : signs[1], right: side ? signs[0] : 0, back: side ? 0 : signs[1] };
    }
    const side = x / reached > sideways;
    return { side, sign: side ? signs[0] : signs[1], right: signs[0] * x / reached, back: signs[1] * z / reached };
}

/** Lets the vehicle `hull` returns flatten and break young trees, recording each in the change log. */
export function createImpacts(physics: Physics, edits: Edits, hull: () => Hull)
{
    const { jolt, world, stepSeconds } = physics;
    const system = world.GetPhysicsSystem();
    const bodies = system.GetBodyInterface();
    const leaning = new Map<string, Leaning>();
    const falling = new Map<string, Falling>();
    let snaps: Snap[] = [];
    let blows: { ix: number; iz: number; right: number; back: number; left: number }[] = [];
    let near: Stem[] = [];
    let searched = { x: Infinity, z: Infinity };
    let on = false;
    let record = () => {};

    // The falling stem yields to the chassis and never the other way round.
    const listener = new jolt.ContactListenerJS();
    const ease = (first: number, second: number, _: number, settings: number) =>
    {
        const layers = [first, second].map(body => jolt.wrapPointer(body, jolt.Body).GetObjectLayer());
        if (!layers.includes(layerFalling)) {return;}
        const contact = jolt.wrapPointer(settings, jolt.ContactSettings);
        if (layers[0] === layerHeavy) {contact.mInvMassScale1 = contact.mInvInertiaScale1 = 0;}
        if (layers[1] === layerHeavy) {contact.mInvMassScale2 = contact.mInvInertiaScale2 = 0;}
    };
    listener.OnContactValidate = () => jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    listener.OnContactAdded = ease;
    listener.OnContactPersisted = ease;
    listener.OnContactRemoved = () => {};
    system.SetContactListener(listener);

    const poseOf = (body: Falling["body"]) =>
    {
        const p = bodies.GetPosition(body);
        const position = new Vector3(p.GetX(), p.GetY(), p.GetZ());
        const q = bodies.GetRotation(body);
        return { position, rotation: new Quaternion(q.GetX(), q.GetY(), q.GetZ(), q.GetW()) };
    };

    const letGo = (stem: Falling) =>
    {
        if (stem.hinge) {system.RemoveConstraint(stem.hinge);}
        stem.hinge = undefined;
    };
    const remove = (id: string, stem: Falling) =>
    {
        letGo(stem);
        bodies.RemoveBody(stem.body);
        bodies.DestroyBody(stem.body);
        jolt.destroy(stem.body);
        falling.delete(id);
    };

    const fell = (stem: Stem, dx: number, dz: number, speed: number, lean: number) =>
    {
        const { x, y, z } = stem.solid;
        const stump = breakHeight * stem.height;
        const length = stem.height - stump;
        const vector = (a: number, b: number, c: number) => new jolt.Vec3(a, b, c);
        const settings = new jolt.StaticCompoundShapeSettings();
        const upright = new jolt.Quat(0, 0, 0, 1);
        const wood = vector(0, length / 2, 0);
        settings.AddShape(wood, upright, new jolt.TaperedCapsuleShapeSettings(length / 2 - stem.radius, Math.max(0.01, stem.radius * 0.2), stem.radius), 0);
        const crown = [0.35, 0.65].map((share, i) =>
        {
            const at = vector(0, share * length, 0);
            // Springy branches hold the stem a little off the ground, but under the vehicle's belly.
            settings.AddShape(at, upright, new jolt.SphereShapeSettings(Math.min(0.17, stem.height * (0.04 - 0.012 * i))), 0);
            return at;
        });
        const shape = created(jolt, settings);
        const heart = shape.GetCenterOfMass();
        const middle = new Vector3(heart.GetX(), heart.GetY(), heart.GetZ());
        const start = tipped(stem.turn, dx, dz, lean);
        const origin = new jolt.RVec3(x, y + stump, z);
        const rotation = new jolt.Quat(start.x, start.y, start.z, start.w);
        const creation = new jolt.BodyCreationSettings(shape, origin, rotation, jolt.EMotionType_Dynamic, layerFalling);
        creation.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
        creation.mMassPropertiesOverride.mMass = stemMass(stem);
        creation.mMotionQuality = jolt.EMotionQuality_LinearCast;
        creation.mFriction = 0.7;
        creation.mRestitution = 0.05;
        // The crown drags through the air and the undergrowth.
        creation.mLinearDamping = 0.3;
        creation.mAngularDamping = 0.9;
        const body = new jolt.BodyID(bodies.CreateAndAddBody(creation, jolt.EActivation_Activate).GetIndexAndSequenceNumber());
        shape.Release();

        const spin = Math.min(quickest, 0.6 + speed / 0.8);
        const turning = new Vector3(dz, 0, -dx).multiplyScalar(spin);
        const moving = turning.clone().cross(middle.applyQuaternion(start));
        const linear = vector(moving.x, moving.y, moving.z);
        const angular = vector(turning.x, turning.y, turning.z);
        bodies.SetLinearAndAngularVelocity(body, linear, angular);

        const pin = new jolt.HingeConstraintSettings();
        pin.mPoint1 = pin.mPoint2 = origin;
        const axis = vector(dz, 0, -dx);
        const normal = vector(0, 1, 0);
        pin.mHingeAxis1 = pin.mHingeAxis2 = axis;
        pin.mNormalAxis1 = pin.mNormalAxis2 = normal;
        // An invalid id stands for the world itself.
        const ground = new jolt.BodyID();
        const hinge = bodies.CreateConstraint(pin, ground, body);
        system.AddConstraint(hinge);
        for (const object of [upright, wood, ...crown, origin, rotation, creation, linear, angular, pin, axis, normal, ground]) {jolt.destroy(object);}
        const now = poseOf(body);
        falling.set(stem.id, { stem, body, hinge, age: 0, still: 0, now, before: now });
    };

    const snap = (stem: Stem, { lean, dx, dz }: Leaning, speed: number, square: number, at: { right: number; back: number }, mass: number) =>
    {
        const edit = edits.apply({ kind: "break", target: stem.id, side: sideOf(dx, dz) });
        record();
        leaning.delete(stem.id);
        // The stem slides off a bumper it meets at an angle before it has taken all it could.
        const impulse = square * snapImpulse(stem, speed, mass) / breakSteps;
        blows.push({ ix: -dx * impulse, iz: -dz * impulse, ...at, left: breakSteps });
        fell(stem, dx, dz, speed, Math.min(lean, 1));
        const { x, y, z } = stem.solid;
        snaps.push({ id: stem.id, x, y: y + breakHeight * stem.height, z, dx, dz, speed, radius: stem.radius, index: edit.index });
    };

    /** One step of a stem inside the outline, `right` and `back` of the vehicle's middle. */
    const press = (stem: Stem, right: number, back: number, vehicle: Hull, yaw: number) =>
    {
        const { x, y, z } = stem.solid;
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        const entry: Leaning = leaning.get(stem.id) ?? { stem, lean: 0, before: 0, speed: 0, dx: 0, dz: 0 };
        const first = !entry.contact;
        const contact = entry.contact ??= touch(right, back, vehicle);
        if (first)
        {
            leaning.set(stem.id, entry);
            entry.dx = contact.right * c + contact.back * s;
            entry.dz = contact.back * c - contact.right * s;
        }
        const { dx, dz } = entry;
        const [vx, vz] = vehicle.velocityAt(x, y + bumperHeight, z);
        const speed = vx * dx + vz * dz;
        const depth = contact.side ? vehicle.width / 2 + stem.radius - contact.sign * right : vehicle.length / 2 + stem.radius - contact.sign * back;
        const lean = Math.min(flat, Math.atan2(Math.max(0, depth), bumperHeight) * (depth > 2 * bumperHeight ? 1.3 : 1));
        const moved = (lean - entry.lean) * 0.6;
        entry.speed = Math.max(-6, Math.min(6, moved / stepSeconds));
        entry.lean += moved;
        if (gone(edits.of(stem.id))) {return;}
        const brush = stem.radius <= brushRadius;
        const limit = snapLean(stem.radius);
        if (!brush && speed > 0.1 && (first && speed > snapSpeed(stem.radius) || entry.lean > limit))
        {
            snap(stem, entry, speed, speed / Math.hypot(vx, vz), { right, back }, vehicle.mass);
            return;
        }
        if (brush && entry.lean > pressed)
        {
            edits.apply({ kind: "bend", target: stem.id, side: sideOf(dx, dz) });
            record();
        }
        if (speed <= 0 || depth > 2 * bumperHeight) {return;}
        // Pushes back as far as it is bent, but can only stop the vehicle, not throw it back.
        const impulse = Math.min(stemForce(stem.radius) * Math.min(1, entry.lean / limit) * stepSeconds, vehicle.mass * speed / 4);
        vehicle.push(-dx * impulse, -dz * impulse, x, y + bumperHeight, z);
    };

    /** One step of a stem on its own: it swings back, or to where it stays pressed. */
    const swing = (entry: Leaning) =>
    {
        entry.contact = undefined;
        const { stem } = entry;
        const edit = edits.of(stem.id);
        const rest = edit?.kind === "bend" ? laidLean(edit) : 0;
        const pace = 2 * Math.PI * 1.7 * Math.sqrt(3 / Math.max(1, stem.height));
        const off = entry.lean - rest;
        entry.speed += (-(pace ** 2) * off - 2 * (rest ? 0.7 : 0.16) * pace * entry.speed) * stepSeconds;
        entry.lean += entry.speed * stepSeconds;
        if (Math.abs(entry.lean - rest) < 0.008 && Math.abs(entry.speed) < 0.06) {leaning.delete(stem.id);}
    };

    const settle = (id: string, entry: Falling) =>
    {
        const { solid } = entry.stem;
        const { position, rotation } = entry.now;
        const offset = position.clone().sub(new Vector3(solid.x, solid.y, solid.z));
        remove(id, entry);
        // One that slipped out of the world, as when its ground went, keeps the pose it is given.
        if (offset.y > -3 && offset.length() < 45)
        {
            edits.settle(id, lieAt(offset, rotation));
            record();
        }
    };

    const fall = (id: string, entry: Falling) =>
    {
        entry.age++;
        entry.before = entry.now;
        entry.now = poseOf(entry.body);
        const lean = Math.acos(Math.min(1, Math.max(-1, new Vector3(0, 1, 0).applyQuaternion(entry.now.rotation).y)));
        if (entry.hinge && (lean > hingeLean || entry.age > steps.hinge)) {letGo(entry);}
        if (entry.age === steps.settling) {bodies.SetObjectLayer(entry.body, layerSettling);}
        const moving = bodies.GetLinearVelocity(entry.body).Length() + bodies.GetAngularVelocity(entry.body).Length();
        entry.still = moving < 0.12 && !entry.hinge ? entry.still + 1 : 0;
        // What lies still on the bonnet has not come to rest yet.
        const down = entry.age > steps.settling || entry.now.position.y - entry.stem.solid.y < 0.5;
        if (entry.still > steps.still && down || entry.age > steps.longest || entry.now.position.y < entry.stem.solid.y - 5) {settle(id, entry);}
    };

    physics.onStep(() =>
    {
        for (const [id, entry] of [...falling]) {fall(id, entry);}
        for (const entry of leaning.values()) {entry.before = entry.lean;}
        const vehicle = hull();
        const { x, y, z, yaw } = vehicle.pose();
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        for (const blow of blows)
        {
            vehicle.push(blow.ix, blow.iz, x + blow.right * c + blow.back * s, y, z - blow.right * s + blow.back * c);
            blow.left--;
        }
        blows = blows.filter(({ left }) => left > 0);
        const touched = new Set<string>();
        if (on)
        {
            if (Math.hypot(x - searched.x, z - searched.z) > 2)
            {
                searched = { x, z };
                near = physics.saplings(x, z, reach).flatMap(solid => solid.id !== undefined && solid.young ? [{ solid, id: solid.id, ...solid.young }] : []);
            }
            for (const stem of near)
            {
                const [px, pz] = [stem.solid.x - x, stem.solid.z - z];
                const right = px * c - pz * s;
                const back = px * s + pz * c;
                if (Math.abs(right) >= vehicle.width / 2 + stem.radius || Math.abs(back) >= vehicle.length / 2 + stem.radius || y - stem.solid.y > 2.5) {continue;}
                // Broken, cut or already lying there.
                if (gone(edits.of(stem.id)) && !leaning.has(stem.id)) {continue;}
                touched.add(stem.id);
                press(stem, right, back, vehicle, yaw);
            }
        }
        for (const [id, entry] of [...leaning]) {if (!touched.has(id)) {swing(entry);}}
    });

    edits.watch(ids =>
    {
        for (const id of ids)
        {
            const entry = falling.get(id);
            if (entry && !edits.of(id)) {remove(id, entry);}
        }
    });

    return {
        /** Off, young trees are as solid to the vehicle as any trunk. */
        enable: (value: boolean) =>
        {
            on = value;
            searched = { x: Infinity, z: Infinity };
            physics.blockHeavy(!value);
        },
        /** Calls `listener` whenever the vehicle has added to the change log. */
        onRecord: (listener: () => void) => { record = listener; },
        /** What moves, blended to the frame, and the breaks since the last call. */
        frame: (): ImpactFrame =>
        {
            const t = physics.blend();
            const taken = snaps;
            snaps = [];
            return {
                on,
                leaning: new Map([...leaning].map(([id, { lean, before, dx, dz }]) => [id, { lean: before + (lean - before) * t, dx, dz }])),
                falling: new Map([...falling].map(([id, { now, before }]) =>
                    [id, { position: before.position.clone().lerp(now.position, t), rotation: before.rotation.clone().slerp(now.rotation, t) }])),
                snaps: taken,
            };
        },
        /** Counts for the checks: stems leaning now and stems still falling. */
        state: () => ({ on, leaning: leaning.size, falling: falling.size }),
        dispose: () =>
        {
            for (const [id, entry] of [...falling]) {remove(id, entry);}
        },
    };
}
