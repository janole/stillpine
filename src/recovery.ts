import type { quad } from "./car.ts";
import { wagon } from "./car.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose, Trunk } from "./walker.ts";
import { wrapAngle } from "./walker.ts";

/** What has to fit on a place. */
type Chassis = typeof wagon | typeof quad;

// Leave space beyond the bumpers to pull away, and room beside the doors to steer.
function fits(terrain: Terrain, trunks: readonly Trunk[], { x, z, yaw }: Pose, chassis: Chassis, beside = 0.5)
{
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const width = chassis.width / 2;
    const length = chassis.length / 2;
    const { axleMidpoint, wheelbase } = chassis;
    const { bounds } = terrain;
    if (Math.max(Math.abs(x - bounds.x), Math.abs(z - bounds.z)) >= bounds.radius - 16) {return false;}
    for (const tree of trunks)
    {
        const dx = tree.x - x;
        const dz = tree.z - z;
        if (Math.abs(dx) > 4 + tree.radius || Math.abs(dz) > 4 + tree.radius) {continue;}
        const side = Math.max(0, Math.abs(dx * c - dz * s) - width - beside);
        const end = Math.max(0, Math.abs(dx * s + dz * c) - length - 1);
        if (side * side + end * end <= tree.radius ** 2) {return false;}
    }

    // The fresh chassis starts level. Check the corners, axles and belly for
    // water, a drop or a rise beyond the usable suspension travel.
    const ground = terrain.height(x, z);
    for (const side of [-width, 0, width])
    {
        for (const back of [-length, axleMidpoint - wheelbase / 2, 0, axleMidpoint + wheelbase / 2, length])
        {
            const px = x + side * c + back * s;
            const pz = z - side * s + back * c;
            if (terrain.shore(px, pz) < 0.5 || Math.abs(terrain.height(px, pz) - ground) > 0.3) {return false;}
        }
    }
    return true;
}

// Inboard wheels stay clear of the worn tracks and the walking line.
const verge = 2.75;
// A person can stand and step out at either door.
const doorRoom = 1.2;

/**
 * A level, clear spot a few steps down the road, facing along it. The outside of the bend comes
 * first, because a vehicle on the inside hides where the road goes.
 */
export function roadsidePose(terrain: Terrain, trunks: readonly Trunk[], chassis: Chassis = wagon): Pose | undefined
{
    for (const side of [-verge, verge])
    {
        for (let along = 7.5; along <= 12; along += 0.5)
        {
            const { x, z, yaw } = terrain.roadPoint(terrain.walk.start + along);
            const at = { x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side, yaw, pitch: 0 };
            if (fits(terrain, trunks, at, chassis, doorRoom)) {return at;}
        }
    }
    return undefined;
}

/** How far along the road to look for a clear place, in metres. */
const roadReach = 200;

/** Places on the road to put a vehicle back on, best first: from `start` down the walk in the forest, but the nearest ones on a road of stations, whose start may be kilometres away. */
function* roadPlaces(terrain: Terrain, start: Pose, here: Pose): Generator<Pose>
{
    if (terrain.stations.length === 0)
    {
        yield start;
        for (let distance = 5; distance <= terrain.walk.end - terrain.walk.start; distance += 5)
        {
            yield { ...terrain.roadPoint(terrain.walk.start + distance), pitch: 0 };
        }
        return;
    }
    const { along } = terrain.roadAt(here.x, here.z);
    for (let distance = 0; distance <= roadReach; distance += 5)
    {
        for (const offset of distance ? [-distance, distance] : [0])
        {
            const { x, z, yaw } = terrain.roadPoint(along + offset);
            // Go on in the direction it was driving.
            const turned = Math.abs(wrapAngle(here.yaw - yaw)) > Math.PI / 2;
            yield { x, z, yaw: turned ? wrapAngle(yaw + Math.PI) : yaw, pitch: 0 };
        }
    }
    yield start;
}

/** Remember grounded positions while driving and recheck against the live streamed trunks on reset. */
export function vehicleRecovery(terrain: Terrain, trunks: readonly Trunk[], start: Pose, chassis: Chassis)
{
    let last: Pose | undefined;
    const remember = (pose: Pose & { roll: number; wheels: { travel: number }[] }, angularSpeed: number) =>
    {
        if (Math.abs(pose.roll) > 0.25 || Math.abs(pose.pitch) > 0.2 || angularSpeed > 0.8 ||
            !pose.wheels.every(wheel => wheel.travel > 0) || !fits(terrain, trunks, pose, chassis)) {return;}
        last = { x: pose.x, z: pose.z, yaw: pose.yaw, pitch: 0 };
    };
    return {
        remember,
        clear: () => { last = undefined; },
        destination: (here: Pose, road: boolean) =>
        {
            // Stay close by or use the road.
            if (!road && last && Math.hypot(last.x - here.x, last.z - here.z) < 40 && fits(terrain, trunks, last, chassis)) {return last;}
            for (const at of roadPlaces(terrain, start, here))
            {
                if (fits(terrain, trunks, at, chassis)) {return at;}
            }
            return undefined;
        },
    };
}
