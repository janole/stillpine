import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Vector3 } from "three/webgpu";

import type { Arm } from "./arm-pose.ts";
import { armLengths, wristAt } from "./arm-pose.ts";
import { smoothstep } from "./noise.ts";

// The sleeves of a work jacket on bent arms: one closed tube each from the hem over the glove to
// the chest, laid along the bones anew for every pose. The cloth keeps its creases and gathers more
// of them inside a bent elbow.

const points = 26;
// Places averaged on either side to round a corner.
const corners = 3;
// From the hem, in the fist's space, to the wrist and along the bones.
const hem = 0.022;
const elbowAt = hem + armLengths.fore;
const shoulderAt = elbowAt + armLengths.upper;
// Along the sleeve, then its radius there. The first two close the hem against the glove.
const cuff = [[0, 0.018], [0, 0.0385], [0.002, 0.0415], [0.006, 0.0425], [0.04, 0.0415], [0.044, 0.0415], [0.046, 0.0398]] as const;
const along = Array.from({ length: 50 }, (_, i) => 0.052 + (shoulderAt - 0.052) * i / 49);
const beyond = Array.from({ length: 12 }, (_, i) => (i + 1) / 12);
const rings = cuff.length + along.length + beyond.length;

const cloth = new Color(0x474a45);
const faded = new Color(0x6d6e64);

const between = (from: number, to: number, t: number): number => from + (to - from) * t;

/** Its radius on an arm held straight. */
function girth(s: number): number
{
    if (s > shoulderAt) {return between(0.074, 0.15, smoothstep(shoulderAt, shoulderAt + 0.4, s));}
    return s < elbowAt ? between(0.041, 0.054, smoothstep(0.03, elbowAt, s)) : between(0.054, 0.074, smoothstep(elbowAt, shoulderAt, s));
}

/** Creases that stay in the cloth, in metres. */
function creases(s: number, angle: number): number
{
    const a = Math.sin(s * 71 + 2 * angle + 0.6) * Math.sin(s * 23 - angle + 1.1);
    const b = Math.sin(s * 128 - 3 * angle + 2 * Math.sin(s * 31 + angle));
    // Pushed up behind the cuff.
    const gathered = Math.exp(-(((s - 0.075) / 0.03) ** 2)) * Math.sin(s * 330 + 1.6 * Math.sin(angle * 2 + 0.7));
    return smoothstep(0.046, 0.07, s) * (0.0034 * a + 0.0015 * b + 0.002 * gathered);
}

/** Both sleeves as one mesh. `lay` puts them on the arms. */
export function sleeves(): { geometry: BufferGeometry; lay: (arms: readonly [Arm, Arm]) => void }
{
    const each = rings * points + 1;
    const positions = new Float32BufferAttribute(new Float32Array(2 * each * 3), 3).setUsage(DynamicDrawUsage);
    const normals = new Float32BufferAttribute(new Float32Array(2 * each * 3), 3).setUsage(DynamicDrawUsage);
    const colours: number[] = [];
    const cloths: number[] = [];
    const indices: number[] = [];
    const lengths = [...cuff.map(([s]) => s), ...along, ...beyond.map(u => shoulderAt + 0.4 * u)];
    for (const arm of [0, 1])
    {
        const first = arm * each;
        for (const [r, s] of lengths.entries())
        {
            for (let i = 0; i < points; i++)
            {
                const angle = i / points * 2 * Math.PI;
                // Paler on the ridges, darker where it folds in, and stitched at the cuff.
                const ridge = creases(s, angle) / 0.0055;
                const seam = r === 0 ? 0.35 : r === 5 || r === 3 ? 0.72 : 1;
                colours.push(...cloth.clone().lerp(faded, Math.min(1, Math.max(0, 0.35 + 0.35 * ridge))).multiplyScalar(seam * (1 + 0.16 * Math.min(0, ridge))).toArray());
                cloths.push(angle * 0.05, s + arm);
                if (!r) {continue;}
                const [a, b] = [first + (r - 1) * points + i, first + (r - 1) * points + (i + 1) % points];
                indices.push(a, b, a + points, b, b + points, a + points);
            }
        }
        const last = first + (rings - 1) * points;
        for (let i = 0; i < points; i++) {indices.push(last + i, last + (i + 1) % points, first + each - 1);}
        colours.push(...cloth.toArray());
        cloths.push(0, 0);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", positions);
    geometry.setAttribute("normal", normals);
    geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(cloths, 2));
    geometry.setIndex(indices);

    const layOne = ({ side, grip, hand, wrist, elbow, shoulder, chest }: Arm, first: number) =>
    {
        const back = new Vector3(0, 0, 1).applyQuaternion(hand);
        const start = new Vector3(wristAt.x * side, 0, wristAt.z - hem).applyQuaternion(hand).add(grip);
        const joints = [start, wrist, elbow, shoulder, chest] as const;
        const stops = [0, hem, elbowAt, shoulderAt, shoulderAt + 0.4] as const;
        const bone = (s: number): Vector3 =>
        {
            const i = s < hem ? 0 : s < elbowAt ? 1 : s < shoulderAt ? 2 : 3;
            return new Vector3().lerpVectors(joints[i], joints[i + 1] ?? chest, Math.min(1, (s - stops[i]) / ((stops[i + 1] ?? s) - stops[i])));
        };
        // Cloth cuts the corners the bones make.
        const line = (s: number): Vector3 =>
        {
            const round = Math.min(s, stops[4] - s, between(0.03, 0.055, smoothstep(0.05, 0.2, s)));
            const sum = new Vector3();
            for (let i = -corners; i <= corners; i++) {sum.add(bone(s + round * i / corners));}
            return sum.divideScalar(2 * corners + 1);
        };
        const straight = elbow.clone().sub(wrist).normalize().dot(shoulder.clone().sub(elbow).normalize());
        const bent = Math.min(1, Math.max(0, (1 - straight) / 1.4));
        const inner = wrist.clone().add(shoulder).multiplyScalar(0.5).sub(elbow).normalize();

        const middles = lengths.map(line);
        const tangent = back.clone();
        const over = new Vector3(side, 0, 0).applyQuaternion(hand);
        const aside = new Vector3();
        const out = new Vector3();
        const place = new Vector3();
        for (const [r, s] of lengths.entries())
        {
            const middle = middles[r] ?? chest;
            if (s > 0.004) {tangent.subVectors(middles[r + 1] ?? middle, middles[r - 1] ?? middle).normalize();}
            over.addScaledVector(tangent, -over.dot(tangent)).normalize();
            aside.crossVectors(tangent, over);
            const near = Math.exp(-(((s - elbowAt) / 0.06) ** 2));
            for (let i = 0; i < points; i++)
            {
                const angle = i / points * 2 * Math.PI;
                out.copy(over).multiplyScalar(Math.cos(angle)).addScaledVector(aside, Math.sin(angle));
                const facing = out.dot(inner);
                const gather = Math.max(0, facing) * (0.007 * Math.sin((s - elbowAt) * 235) - 0.006) + 0.012 * Math.max(0, -facing);
                const radius = (cuff[r]?.[1] ?? girth(s) + creases(s, angle)) + bent * near * gather;
                place.copy(middle).addScaledVector(out, radius);
                positions.setXYZ(first + r * points + i, place.x, place.y, place.z);
            }
        }
        positions.setXYZ(first + each - 1, chest.x, chest.y, chest.z);
        normals.setXYZ(first + each - 1, tangent.x, tangent.y, tangent.z);

        const [u, v] = [new Vector3(), new Vector3()];
        const read = (into: Vector3, r: number, i: number) => into.fromBufferAttribute(positions, first + r * points + (i + points) % points);
        for (let r = 0; r < rings; r++)
        {
            for (let i = 0; i < points; i++)
            {
                read(u, r, i + 1).sub(read(place, r, i - 1));
                read(v, Math.min(rings - 1, r + 1), i).sub(read(place, Math.max(0, r - 1), i));
                u.cross(v).normalize();
                normals.setXYZ(first + r * points + i, u.x, u.y, u.z);
            }
        }
    };
    return {
        geometry,
        lay: ([left, right]) =>
        {
            layOne(left, 0);
            layOne(right, each);
            positions.needsUpdate = true;
            normals.needsUpdate = true;
        },
    };
}
