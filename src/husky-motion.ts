import { Vector3 } from "three/webgpu";

import type { Gait, Move } from "./husky-moves.ts";
import { moves } from "./husky-moves.ts";
import type { BonePlace, Frame, PawPlace } from "./husky-rig.ts";
import { channels, pawHome, solve } from "./husky-rig.ts";
import { createRandom, smoothstep } from "./noise.ts";

// Brings the husky to life in fixed steps, so the same moves at the same times always give the
// same picture: goes over from one move to the next, holds every standing paw to its spot on the
// ground, steps when a paw is out of place, and lets tail, ears and fur follow late. Pure.

/** Seconds in one step, at most. */
const longest = 1 / 120;
/** Seconds one corrective step takes, and how far off a paw may stand before it takes one. */
const stepTime = 0.2;
const astray = 0.012;

/** Metres the hind paws work ahead of where they stand at rest. */
const under = 0.05;

/** What a dog in harness does beyond running: how hard it pulls, where it looks (radians to the left) and how far it lifts its head, both from 0 to 1. */
export interface Bearing { effort: number; glance: number; alert: number }
/** Where a dog that is led has got to, and what it does until it goes. */
export interface Lead extends Place, Bearing { speed: number; idle: string }
/** Metres a second from which a led dog goes over to each gait, and below which it leaves it again. */
const gaits = [["walk", 0.12, 0.08], ["trot", 1.5, 1.2], ["gallop", 4.8, 4.2]] as const;

/** Where the dog is on the ground. */
export interface Place { x: number; z: number; yaw: number }

/** A paw coming down or pushing off: which one, where on the ground, and how many seconds before the dog got to where it is now. */
export interface Contact { leg: number; lands: boolean; x: number; z: number; ago: number }

interface Paw
{
    home: Vector3;
    /** Its spot on the ground while it stands. */
    spot: { x: number; z: number };
    /** Where it left the ground, in the dog's space, and how far along its way through the air it is. */
    from: { x: number; y: number; z: number };
    air: number | undefined;
    /** Off the ground before its turn. */
    trailing: boolean;
    now: PawPlace;
    /** What is left of a jump between two ways of moving, fading out. */
    ease: PawPlace;
}

/** A damped spring that a value follows. */
function follower(stiff: number, damping: number): (target: number, dt: number) => number
{
    let [at, speed] = [0, 0];
    return (target, dt) =>
    {
        speed += (stiff * (target - at) - damping * speed) * dt;
        at += speed * dt;
        return at;
    };
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** How far something has come at `t`, from 0 to 1, that turns from speed `v0` to a steady one and ends at `v1`, `whole` further on. */
function cruise(t: number, whole: number, v0: number, v1: number): number
{
    const ramp = 0.24;
    const steady = (whole - (v0 + v1) * ramp / 2) / (1 - ramp);
    const eased = (u: number): number => u ** 3 - u ** 4 / 2;
    if (t < ramp) {return v0 * t + (steady - v0) * ramp * eased(t / ramp);}
    if (t > 1 - ramp) {return whole - v1 * (1 - t) - (steady - v1) * ramp * eased((1 - t) / ramp);}
    return (v0 + steady) * ramp / 2 + steady * (t - ramp);
}
const still: Gait = { speed: 0, stride: 1, stance: 0.6, lands: [0.25, 0.75, 0, 0.5], lift: [0.04, 0.03] };

/** One dog in motion. `ground` is how high the ground is at a place, level unless given. */
export function createMotion(seed: number, ground?: (x: number, z: number) => number)
{
    let tick = longest;
    /** Where it is being led, how it carries itself there, and which height its own space starts from. */
    let lead: { from: Place & { speed: number }; to: Lead; share: number; y: number } | undefined;
    /** What the paws did on the way to where it is led, and how much of that way is left. */
    let contacts: Contact[] = [];
    let ahead = 0;
    const slope = { rise: 0, pitch: 0 };
    const random = createRandom(seed);
    const place: Place = { x: 0, z: 0, yaw: 0 };
    const paws: Paw[] = [0, 1, 2, 3].map(leg =>
    {
        const home = pawHome(leg);
        return { home, spot: { x: home.x, z: home.z }, from: { x: 0, y: 0, z: 0 }, air: undefined, trailing: false, ease: { x: 0, y: 0, z: 0, curl: 0 }, now: { x: home.x, y: home.y, z: home.z, curl: 0 } };
    });
    let move: Move = moves[0] as Move;
    /** A slower gait it is still braking for. */
    let next: Move | undefined;
    let since = 0;
    let time = 0;
    let phase = 0;
    let speed = 0;
    let turning = 0;
    let left: Frame = move.at(0, 0) as Frame;
    const frame: Frame = { ...left };
    let gait = still;
    let changed = false;
    let blink = { at: 1.4, twice: false };
    let twitch = { at: 2.2, side: 1 };
    const tailYaw = follower(130, 11);
    const tailLift = follower(120, 10);
    const ears = follower(420, 20);
    const swing = [follower(210, 11), follower(210, 11), follower(210, 11)] as const;
    const sway = new Vector3();
    let bounce = { y: 0, speed: 0, roll: 0, rolling: 0 };
    let posture = frame;
    let solved: { places: BonePlace[]; reach: number[] } = solve(frame, paws.map(({ now }) => now));

    const toDog = (x: number, z: number) =>
    {
        const [c, s] = [Math.cos(place.yaw), Math.sin(place.yaw)];
        const [dx, dz] = [x - place.x, z - place.z];
        return { x: dx * c - dz * s, z: dx * s + dz * c };
    };
    const toGround = (x: number, z: number) =>
    {
        const [c, s] = [Math.cos(place.yaw), Math.sin(place.yaw)];
        return { x: place.x + x * c + z * s, z: place.z - x * s + z * c };
    };

    /** Where a paw should come down so that the body passes over it evenly. */
    const landing = (leg: number, home: Vector3): { x: number; z: number } =>
    {
        const half = gait.speed ? gait.stride * gait.stance / 2 * Math.min(1, speed / gait.speed) : 0;
        const time = half / Math.max(0.3, speed);
        // In a turn the ground swings past sideways too.
        const [x, z] = [home.x * (gait.speed > 4 ? 0.72 : gait.speed > 2 ? 0.82 : 0.92), home.z - half + (leg < 2 ? 0.012 : (gait.speed > 4 ? 0.022 : -0.012) - under)];
        const angle = turning * time;
        return { x: x * Math.cos(angle) + z * Math.sin(angle), z: -x * Math.sin(angle) + z * Math.cos(angle) };
    };

    /** How much longer than built its strides are, when it runs faster than the gait was made for. The paws stand on the ground as far as ever; it flies further. */
    const longer = (): number => gait.speed ? Math.max(1, speed / gait.speed) ** 0.8 : 1;
    const stance = (): number => gait.stance / longer();
    /** Metres in a stride: while it gathers way they are shorter, not only slower. */
    const length = (): number => gait.stride * mix(0.55, 1, Math.min(1, speed / Math.max(0.1, gait.speed))) * longer();

    const striding = (paw: Paw, leg: number): void =>
    {
        const at = phase - (gait.lands[leg] ?? 0);
        const own = at - Math.floor(at);
        const stands = stance();
        if (own < stands)
        {
            if (paw.air !== undefined)
            {
                paw.air = undefined;
                paw.trailing = false;
                paw.spot = toGround(paw.now.x, paw.now.z + speed * tick);
            }
            paw.now = { ...toDog(paw.spot.x, paw.spot.z), y: paw.home.y, curl: 0.55 * smoothstep(0.78, 1, own / stands) };
            // The heel leaves the ground before the toes.
            paw.now.y += 0.012 * smoothstep(0.78, 1, own / stands);
            // One that stood too far back when the dog set off lets go early and trails until its turn.
            // So does one behind a body that has not taken up the new gait yet.
            const early = 0.06 * (1 - smoothstep(0, move.into, since));
            const behind = paw.home.z - early + gait.stride * gait.stance / 2 * Math.max(0.6, Math.min(1, speed / gait.speed)) + (leg < 2 ? 0.024 : 0.036 - under);
            if (paw.now.z > behind)
            {
                paw.now = { ...paw.now, z: behind, y: paw.home.y + 0.015, curl: 0.55 };
                paw.spot = toGround(paw.now.x, paw.now.z);
                paw.trailing = true;
            }
            return;
        }
        const along = (own - stands) / (1 - stands);
        if (paw.air === undefined) {paw.from = { x: paw.now.x, y: paw.now.y, z: paw.now.z };}
        paw.air = along;
        const to = landing(leg, paw.home);
        const share = smoothstep(0, 1, along);
        // It swings forwards at a steady pace. It lands moving back as fast as the ground does, so that
        // it neither stops nor snaps, and leaves with some of that. Both within what the leg can reach.
        const passing = length() * (1 - stands);
        const swung = Math.abs(paw.from.z - to.z);
        const high = gait.lift[leg < 2 ? 0 : 1];
        paw.now = {
            x: mix(paw.from.x, to.x, share), z: paw.from.z + cruise(along, to.z - paw.from.z, Math.min(passing, 0.35 * swung), Math.min(passing, 0.95 * swung)),
            y: mix(paw.from.y, paw.home.y, share) + high * Math.sin(Math.PI * along ** 0.8) ** 1.4,
            // A hind foot unfolds slowly, or the heel would whip forwards.
            curl: 0.55 * (1 - smoothstep(0, leg < 2 ? 0.3 : 0.75, along)) + (leg < 2 ? 1.2 : 0.4) * Math.sin(Math.PI * Math.min(1, along * (leg < 2 ? 1.1 : 1))) ** 2,
        };
    };

    /** Where a standing paw is, where the posture wants it, how far apart those are, and how high it is held. */
    const wanting = (paw: Paw, leg: number) =>
    {
        const name = ["LF", "RF", "LH", "RH"][leg] ?? "LF";
        const to = { x: paw.home.x + (frame[name + "x"] ?? 0), z: paw.home.z + (frame[name + "z"] ?? 0) };
        const here = toDog(paw.spot.x, paw.spot.z);
        return { here, to, off: Math.hypot(here.x - to.x, here.z - to.z), lift: frame[name + "y"] ?? 0 };
    };

    const stepping = (paw: Paw, leg: number): void =>
    {
        paw.trailing = false;
        const { here, to, off, lift: oy } = wanting(paw, leg);
        if (paw.air === undefined)
        {
            // The one furthest from its place goes first. The one across may join it, but only as it leaves.
            const free = paws.every((other, i) => other.air === undefined ? wanting(other, i).off <= off + 1e-6 : false)
                || paws.every((other, i) => other.air === undefined || (i === 3 - leg && other.air < 0.2));
            if (off > astray && free)
            {
                paw.air = 0;
                paw.from = { x: here.x, y: paw.now.y, z: here.z };
            }
            else {paw.now = { ...here, y: paw.home.y + oy, curl: Math.min(1, oy * 9) };}
        }
        if (paw.air === undefined) {return;}
        paw.air += tick / stepTime;
        const along = Math.min(1, paw.air);
        const share = smoothstep(0, 1, along);
        paw.now = { x: mix(paw.from.x, to.x, share), z: mix(paw.from.z, to.z, share), y: mix(paw.from.y, paw.home.y, share) + 0.032 * Math.sin(Math.PI * along), curl: 0.5 * Math.sin(Math.PI * along) };
        if (along >= 1)
        {
            paw.air = undefined;
            paw.spot = toGround(to.x, to.z);
        }
    };

    const planted = (paw: Paw): boolean => paw.air === undefined && !paw.trailing;
    const way = (paw: Paw): number => (speed > 0 ? 4 : 0) + (paw.air === undefined ? 0 : 1) + (paw.trailing ? 2 : 0);
    /** Goes on from where the paw was seen last, at the ground's pace. Only one in the air may still move over the ground. */
    const settle = (paw: Paw, before: PawPlace, anew: boolean): void =>
    {
        const { now, ease } = paw;
        const fade = Math.exp(-tick / 0.055);
        for (const key of ["x", "y", "z", "curl"] as const)
        {
            ease[key] = anew ? before[key] + (key === "z" ? Math.min(0.008, speed * tick) : 0) - now[key] : ease[key] * fade;
            if (paw.air === undefined && !paw.trailing && (key === "x" || key === "z")) {ease[key] = 0;}
        }
        paw.now = { x: now.x + ease.x, y: Math.max(paw.home.y, now.y + ease.y), z: now.z + ease.z, curl: now.curl + ease.curl };
    };

    /** Blinks, ear twitches and breath: what a living thing does anyway. */
    const alive = (out: Frame): void =>
    {
        if (time > blink.at + 0.17) {blink = { at: time + (blink.twice ? 0.12 : 1.6 + 3.2 * random()), twice: !blink.twice && random() < 0.25 };}
        if (time > blink.at) {out.lids = Math.max(out.lids ?? 0, Math.sin(Math.PI * Math.min(1, (time - blink.at) / 0.17)));}
        if (time > twitch.at + 0.35) {twitch = { at: time + 1.5 + 4 * random(), side: random() < 0.5 ? -1 : 1 };}
        const flick = time > twitch.at ? Math.sin(Math.PI * Math.min(1, (time - twitch.at) / 0.35)) : 0;
        const ear = twitch.side < 0 ? "earL" : "earR";
        out[ear] = (out[ear] ?? 0) + 0.5 * flick;
        const calm = 1 - Math.min(1, speed);
        const breath = Math.sin(2 * Math.PI * time * mix(1.6, 0.42, calm));
        out.chestPitch = (out.chestPitch ?? 0) + 0.007 * breath * calm;
        out.neckPitch = (out.neckPitch ?? 0) - 0.007 * breath * calm;
    };

    const start = (to: Move): void =>
    {
        next = undefined;
        left = { ...frame };
        move = to;
        since = 0;
        changed = true;
        if (!to.gait) {return;}
        if (speed === 0) {for (const paw of paws) {paw.air = undefined;}}
        gait = to.gait;
    };
    /** Follows the lead's place, pace and gait for one step. */
    const follow = ({ from, to, share }: NonNullable<typeof lead>): void =>
    {
        const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
        const yaw = from.yaw + turn * share;
        turning = (yaw - place.yaw) / tick;
        place.x = mix(from.x, to.x, share);
        place.z = mix(from.z, to.z, share);
        place.yaw = yaw;
        const [was, pace] = [speed, mix(from.speed, to.speed, share)];
        const now = gaits.findIndex(([name]) => name === move.name);
        let next = now;
        while (next + 1 < gaits.length && pace > (gaits[next + 1]?.[1] ?? Infinity)) {next++;}
        while (next >= 0 && pace < (gaits[next]?.[2] ?? 0)) {next--;}
        const wanted = gaits[next]?.[0] ?? to.idle;
        if (wanted !== move.name) {start(moves.find(({ name }) => name === wanted) ?? move);}
        speed = next < 0 ? 0 : pace;
        if (was > 0 && speed === 0) {halt();}
    };
    /** Comes to a stand. A paw caught in the air steps down from right there. */
    const halt = (): void =>
    {
        speed = 0;
        changed = true;
        for (const paw of paws)
        {
            if (paw.air === undefined && !paw.trailing) {continue;}
            paw.air = 0;
            paw.from = { x: paw.now.x, y: paw.now.y, z: paw.now.z };
        }
    };
    /** Bends the posture to the work in harness, and to the slope. */
    const bear = (out: Frame, { to: { effort, glance, alert }, y }: NonNullable<typeof lead>): void =>
    {
        const add = (key: string, value: number): void => { out[key] = (out[key] ?? 0) + value; };
        add("y", -0.018 * effort);
        add("neckPitch", -0.14 * effort + 0.3 * alert);
        add("headPitch", 0.1 * effort + 0.05 * alert);
        add("neckYaw", 0.3 * glance);
        add("napeYaw", 0.3 * glance);
        add("headYaw", 0.35 * glance);
        add("earsBack", -0.4 * alert);
        if (!ground) {return;}
        const height = (z: number): number =>
        {
            const at = toGround(0, z);
            return ground(at.x, at.z) - y;
        };
        const [fore, hind] = [height(-0.19), height(0.26)];
        // The body takes up what is sudden.
        const soon = 1 - Math.exp(-tick / 0.06);
        slope.rise += (hind - slope.rise) * soon;
        slope.pitch += (Math.atan2(fore - hind, 0.45) - slope.pitch) * soon;
        add("y", slope.rise);
        add("pelvisPitch", slope.pitch);
    };
    /** The paws on the ground as it is there. */
    const grounded = (): PawPlace[] => paws.map(({ now }) =>
    {
        if (!ground || !lead) {return now;}
        const at = toGround(now.x, now.z);
        return { ...now, y: now.y + ground(at.x, at.z) - lead.y };
    });

    /** Legs at a walk would whirr at the speed of a gallop. */
    const tooFast = (to: Move): boolean => to.gait !== undefined && speed > 1.5 * to.gait.speed;

    const step = (): void =>
    {
        time += tick;
        if (lead) {follow(lead);}
        if (next && !tooFast(next)) {start(next);}
        // It brakes before it settles into anything on the spot.
        since += tick * (move.gait ? 1 : 1 - 0.8 * Math.min(1, speed));
        // Getting up takes longer, so that the hind paws find their places first.
        const share = smoothstep(0, move.into + (move.gait ? 0 : 0.6 * (left.hocks ?? 0)), since);
        const to = move.at(since, phase) as Frame;
        if (!lead)
        {
            const wanted = (next ?? move).gait?.speed ?? 0;
            const ease = 1 - Math.exp(-tick * (wanted ? 3.4 : 5));
            speed += (wanted - speed) * ease;
            turning += (((next ?? move).turning ?? 0) - turning) * ease;
            if (!wanted && speed > 0 && speed < 0.12) {halt();}
            place.yaw += turning * tick;
            place.x -= Math.sin(place.yaw) * speed * tick;
            place.z -= Math.cos(place.yaw) * speed * tick;
        }
        for (const key of channels) {frame[key] = mix(left[key] ?? 0, to[key] ?? 0, share);}
        phase = (phase + speed * tick / length()) % 1;
        for (const [leg, paw] of paws.entries())
        {
            const before = paw.now;
            const was = way(paw);
            const stood = planted(paw);
            if (speed > 0) {striding(paw, leg);}
            else {stepping(paw, leg);}
            settle(paw, before, was !== way(paw) || changed);
            if (lead && stood !== planted(paw)) {contacts.push({ leg, lands: !stood, ...paw.spot, ago: ahead });}
        }

        changed = false;

        const out = { ...frame };
        alive(out);
        if (lead) {bear(out, lead);}
        // The body's own jolts swing what hangs loose.
        const y = (out.y ?? 0) + 0.12 * ((out.pelvisPitch ?? 0) + (out.loinPitch ?? 0));
        const roll = (out.pelvisRoll ?? 0) + (out.loinRoll ?? 0) + (out.chestRoll ?? 0);
        const [rise, rolling] = [(y - bounce.y) / tick, (roll - bounce.roll) / tick];
        const jolt = Math.max(-30, Math.min(30, (rise - bounce.speed) / tick));
        const twist = Math.max(-260, Math.min(260, (rolling - bounce.rolling) / tick));
        bounce = { y, speed: rise, roll, rolling };
        sway.set(swing[0](0.00011 * twist, tick), swing[1](-0.0011 * jolt - 0.001 * Math.min(6, speed), tick), swing[2](0.0016 * speed, tick));
        out.tailYaw = tailYaw(out.tailYaw ?? 0, tick);
        out.tailLift = tailLift((out.tailLift ?? 0) - 0.006 * jolt, tick);
        out.earsBack = Math.max(0, ears((out.earsBack ?? 0) + 0.006 * jolt, tick));
        posture = out;
        lids = out.lids ?? 0;
        tongue = out.tongue ?? 0;
    };
    let lids = 0;
    let tongue = 0;
    let rest = 0;

    return {
        place,
        /** Starts a move; it grows out of whatever the dog is doing. */
        begin: (name: string): boolean =>
        {
            const wanted = moves.find(other => other.name === name);
            if (!wanted) {return false;}
            if (tooFast(wanted)) {next = wanted;}
            else {start(wanted);}
            return true;
        },
        /** Goes on by some seconds, in whole ticks. */
        advance: (seconds: number): void =>
        {
            rest += seconds;
            if (rest < tick - 1e-9) {return;}
            while (rest >= tick - 1e-9)
            {
                rest -= tick;
                step();
            }
            solved = solve(posture, grounded());
        },
        /** Goes along with something else that decides where it is, `seconds` after the last call: at `to` on a ground whose height there is `y`. */
        lead: (to: Lead, y: number, seconds: number): void =>
        {
            contacts = [];
            // Put somewhere else, it has been running there for a moment already.
            const far = !lead || seconds > 1 || Math.hypot(to.x - place.x, to.z - place.z) > 0.3 + 1.5 * seconds * Math.max(to.speed, lead.to.speed);
            if (!far && seconds <= 0) {return;}
            const lasting = far ? 1 : seconds;
            if (far)
            {
                Object.assign(place, { x: to.x + Math.sin(to.yaw) * to.speed * lasting, z: to.z + Math.cos(to.yaw) * to.speed * lasting, yaw: to.yaw });
                speed = to.speed;
                for (const paw of paws)
                {
                    Object.assign(paw, { air: undefined, trailing: false, spot: toGround(paw.home.x, paw.home.z), ease: { x: 0, y: 0, z: 0, curl: 0 }, now: { x: paw.home.x, y: paw.home.y, z: paw.home.z, curl: 0 } });
                }
            }
            const from = { ...place, speed: far ? to.speed : lead?.to.speed ?? 0 };
            // Equal steps that end exactly at the frame, or the paws would jitter over the ground.
            const steps = Math.ceil(lasting / longest - 1e-6);
            tick = lasting / steps;
            for (let i = 1; i <= steps; i++)
            {
                lead = { from, to, share: i / steps, y };
                ahead = lasting - i * tick;
                step();
            }
            solved = solve(posture, grounded());
        },
        state: () => ({ move: (next ?? move).name, time, since, phase, speed, lids, tongue, sway, places: solved.places, reach: solved.reach, paws: paws.map(({ now, air, trailing }) => ({ ...now, planted: air === undefined && !trailing, ground: toGround(now.x, now.z) })) }),
        /** What the paws did during the last `lead`. */
        contacts: (): readonly Contact[] => contacts,
    };
}
