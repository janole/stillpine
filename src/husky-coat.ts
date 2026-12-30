import type { JointName } from "./husky-rig.ts";
import { bones, joints } from "./husky-rig.ts";
import type { Skin } from "./husky-shape.ts";
import { lipLine } from "./husky-shape.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";

// The husky's coat: what colour every place has, and one strand of fur after another, rooted
// on the skins of `husky-shape.ts`. Length, lie and thickness go by body part, the pattern by
// place: a dark saddle and cap, pale legs, belly and face. Pure and seeded.

type Rgb = readonly [number, number, number];

/** The colours of one dog, linear, and what sets its pattern apart. */
export interface Coat
{
    dark: Rgb;
    mid: Rgb;
    pale: Rgb;
    /** Metres the saddle hangs lower than the classic one. */
    saddle?: number;
    /** A white patch over the withers, off to the left. */
    patch?: boolean;
}

const linear = (hex: string): Rgb => [1, 3, 5].map(i => (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as unknown as Rgb;

/** Grey and white, the classic. */
export const greyCoat: Coat = { dark: linear("#34373d"), mid: linear("#868a90"), pale: linear("#f7f3ec") };
/** Black and white, with a deep saddle. */
export const blackCoat: Coat = { dark: linear("#17181b"), mid: linear("#4b4d53"), pale: linear("#f5f2ec"), saddle: 0.028 };
/** Red and white. */
export const redCoat: Coat = { dark: linear("#6e4330"), mid: linear("#ad8468"), pale: linear("#f9f0e3"), saddle: 0.008 };
/** Silver, with a white patch at the withers. */
export const silverCoat: Coat = { dark: linear("#70757d"), mid: linear("#aeb2b8"), pale: linear("#faf7f1"), saddle: -0.012, patch: true };
const pink = linear("#c99a90");
const black = linear("#17161a");

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const noise = createNoise2(71);

/** The hollow in front of an ear. */
function innerEar(x: number, y: number, z: number): boolean
{
    const up = (y - 0.768) / 0.037;
    return up > 0 && up < 1 && z < -0.329 && Math.abs(Math.abs(x) - 0.0515 - 0.0125 * up) < 0.021 * (1 - up * 0.85);
}

/** How dark the pattern is at a place, from 0, pale, to 1. */
function darkness(x: number, y: number, z: number, bone: JointName, { saddle = 0, patch }: Coat): number
{
    const side = Math.abs(x);
    const wild = 0.016 * noise(z * 21 + 3 * Math.sign(x), y * 21) + 0.007 * noise(z * 70, y * 70 + x * 40);
    if (bone.startsWith("tail"))
    {
        const tip = smoothstep(0.575, 0.525, z + 2 * wild);
        return smoothstep(-0.012, 0.012, y - 0.51 + wild) * tip;
    }
    if (innerEar(x, y, z)) {return 0;}
    if (bone === "ear") {return 1;}
    if (bone === "jaw") {return 0;}
    if (y > 0.6 && z < -0.24)
    {
        // The cap comes to a point between the eyes and runs down to the cheeks beside them.
        const front = smoothstep(-0.31, -0.35, z);
        const line = mix(0.6 + Math.max(0, -0.25 - z), 0.739 - 0.42 * Math.max(0, 0.026 - side) + 0.12 * Math.max(0, side - 0.05), front);
        const cap = smoothstep(-0.006, 0.008, y - line + 0.35 * wild);
        // Pale brows, and a pale blaze up the forehead.
        const brow = smoothstep(1.25, 0.75, Math.hypot((side - 0.031) / 0.0155, (y - 0.7435) / 0.0095)) * front;
        const bridge = 0.42 * smoothstep(0.012, 0.005, side) * smoothstep(0.7, 0.712, y) * smoothstep(-0.475, -0.43, z);
        const behind = smoothstep(-0.27, -0.33, z);
        const cheek = smoothstep(0.012, -0.004, Math.abs(y - 0.722 + (side - 0.06) * 0.25 + wild * 0.3)) * smoothstep(0.057, 0.066, side) * 0.9;
        return Math.max(Math.max(cap, cheek * behind) * (1 - brow * 0.95), bridge);
    }
    // The saddle hangs lower over shoulders and thighs, higher over the flanks, and up the neck's back.
    const rump = 0.035 * smoothstep(0.18, 0.29, z);
    const shoulder = 0.055 * Math.exp(-(((z + 0.13) / 0.055) ** 2));
    const line = 0.42 - rump - shoulder - saddle;
    const nape = smoothstep(-0.012, 0.03, z + 0.185 + 0.7 * Math.max(0, y - 0.46) + wild);
    const white = patch ? smoothstep(0.075, 0.05, Math.hypot(x + 0.03, y - 0.55, 0.8 * (z + 0.12)) + 1.5 * wild) : 0;
    return smoothstep(-0.028, 0.03, y - line + 1.6 * wild) * nape * (1 - white);
}

/** The coat's colour at a place on a bone. */
function colour(coat: Coat, x: number, y: number, z: number, bone: JointName): Rgb
{
    const dark = darkness(x, y, z, bone, coat);
    // Pale, then grey, then nearly black along the back.
    const spine = smoothstep(0.42, 0.53, y) * smoothstep(0.09, 0.02, Math.abs(x));
    const deep = blend(coat.mid, coat.dark, Math.min(1, dark * (0.62 + 0.5 * spine + (y > 0.6 ? 0.45 : 0))));
    return blend(coat.pale, deep, smoothstep(0.1, 0.75, dark));
}

/** Fur by body part: metres long, radians it stands off, which way it lies, and strands per square metre in thousands. */
interface Lie { long: number; lift: number; way: Rgb; many: number }

const lies: Record<string, Lie> = {
    pelvis: { long: 0.05, lift: 0.36, way: [0, -0.35, 1], many: 130 },
    loin: { long: 0.045, lift: 0.3, way: [0, -0.35, 1], many: 130 },
    chest: { long: 0.05, lift: 0.34, way: [0, -0.5, 1], many: 130 },
    neck: { long: 0.053, lift: 0.4, way: [0, -1, 0.5], many: 150 },
    nape: { long: 0.054, lift: 0.58, way: [0, -0.85, 0.6], many: 150 },
    head: { long: 0.016, lift: 0.3, way: [0, 0.12, 1], many: 520 },
    jaw: { long: 0.009, lift: 0.25, way: [0, -0.2, 1], many: 700 },
    ear: { long: 0.0125, lift: 0.3, way: [0, 1, 0.15], many: 700 },
    blade: { long: 0.048, lift: 0.34, way: [0, -0.7, 0.8], many: 140 },
    upper: { long: 0.026, lift: 0.34, way: [0, -1, 0.5], many: 170 },
    fore: { long: 0.018, lift: 0.3, way: [0, -1, 0.25], many: 300 },
    wrist: { long: 0.012, lift: 0.3, way: [0, -1, 0.1], many: 420 },
    paw: { long: 0.01, lift: 0.32, way: [0, -0.5, -0.8], many: 560 },
    thigh: { long: 0.04, lift: 0.28, way: [0, -1, 0.6], many: 140 },
    shin: { long: 0.025, lift: 0.3, way: [0, -0.9, 0.5], many: 220 },
    hock: { long: 0.013, lift: 0.3, way: [0, -1, 0.1], many: 380 },
    foot: { long: 0.01, lift: 0.32, way: [0, -0.5, -0.8], many: 560 },
    tail: { long: 0.082, lift: 0.62, way: [0, 0, 1], many: 260 },
};
const lieOf = bones.map(({ joint }) => lies[joint.startsWith("tail") ? "tail" : joint] ?? lies.chest) as Lie[];

/** Strands as ribbons, five points each: two at the root, two half way and one at the tip. */
export interface Strands
{
    count: number;
    positions: Float32Array;
    normals: Int8Array;
    /** The way each point runs on, for turning the ribbon to the eye. */
    tangents: Int8Array;
    /** One set for each coat. */
    colours: Uint8Array[];
    /** Which edge, how far along, how loose, and half the width in millimetres. */
    ribbon: Float32Array;
    bones: Uint8Array;
    weights: Uint8Array;
    indices: Uint32Array;
    /** How many strands there are after each sowing. Every sowing covers the whole dog, so the first few make a thinner coat. */
    sown: number[];
}

/** How a coat is grown. */
export interface Growth
{
    /** Scales how many strands there are. They widen to cover the same. */
    density: number;
    seed: number;
    sowings?: number;
    /** From 0 to 1, how flat something presses the fur at a place. */
    pressed?: (x: number, y: number, z: number) => number;
}

/** Where the fur is short, so that light reaches the skin. */
const legs = new Set<JointName>(["upper", "fore", "wrist", "paw", "shin", "hock", "foot"]);

/** Skin colour at each vertex, seen where fur is thin. Tight dark lids, lips and pads. */
export function skinColours(skin: Skin, coat: Coat): Float32Array
{
    const count = skin.positions.length / 3;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++)
    {
        const [x, y, z] = [skin.positions[3 * i] ?? 0, skin.positions[3 * i + 1] ?? 0, skin.positions[3 * i + 2] ?? 0];
        const bone = bones[skin.bones[4 * i] ?? 0]?.joint ?? "chest";
        const open = skin.open[i] ?? 1;
        let c = blend(colour(coat, x, y, z, bone), pink, innerEar(x, y, z) ? 0.75 : 0);
        const light = mix((legs.has(bone) ? 0.78 : 0.55) * open, 0.85, stretched(y, z, bone));
        c = [c[0] * light, c[1] * light, c[2] * light];
        c = blend(c, black, bald(x, y, z));
        out.set(c, 3 * i);
    }
    return out;
}

/** From 0 to 1, where skin is bare and black: lids, lips, the inside of the mouth and the pads. */
function bald(x: number, y: number, z: number): number
{
    // Almond shaped, the outer corner higher.
    const out = Math.abs(x) - joints.eye[0] - 0.002;
    const eye = Math.hypot(out * 0.88, (y - joints.eye[1] - 0.22 * out) * 1.3, (z + 0.413) * 0.6);
    const lids = smoothstep(0.0178, 0.0155, eye);
    const lips = z < -0.386 ? smoothstep(0.0034, 0.0014, Math.abs(y - lipLine(z))) : 0;
    const pads = smoothstep(0.006, 0.003, y);
    return Math.max(lids, lips, pads);
}

/** From 0 to 1 towards the front of the hind knee, whose skin stretches most when the dog sits. */
const stretched = (y: number, z: number, bone: JointName): number =>
    bone === "shin" || bone === "thigh" ? Math.exp(-(((y - joints.shin[1] + 0.01) / 0.045) ** 2)) * smoothstep(0.265, 0.225, z) : 0;

/** Grows one coat of strands, coloured for each of `coats`. */
export function growCoat(skins: readonly Skin[], coats: readonly Coat[], { density, seed, sowings = 1, pressed }: Growth): Strands
{
    const random = createRandom(seed);
    const [positions, normals, tangents, ribbon, boneList, weightList, indices]: number[][] = [[], [], [], [], [], [], []];
    const colours: number[][] = coats.map(() => []);
    const sown: number[] = [];
    const wider = 1 / Math.sqrt(density);
    let count = 0;
    const sow = (skin: Skin): void =>
    {
        const at = (list: Float32Array, i: number): Rgb => [list[3 * i] ?? 0, list[3 * i + 1] ?? 0, list[3 * i + 2] ?? 0];
        let owed = 0;
        for (let f = 0; f < skin.indices.length; f += 3)
        {
            const corners = [skin.indices[f] ?? 0, skin.indices[f + 1] ?? 0, skin.indices[f + 2] ?? 0] as const;
            const [a, b, c] = [at(skin.positions, corners[0]), at(skin.positions, corners[1]), at(skin.positions, corners[2])];
            const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as [Rgb, Rgb];
            const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
            const first = corners[0];
            // The lie of the fur there, mixed as the bones are.
            const lie = { long: 0, lift: 0, x: 0, y: 0, z: 0, many: 0 };
            for (let j = 0; j < 4; j++)
            {
                const w = skin.weights[4 * first + j] ?? 0;
                const own = lieOf[skin.bones[4 * first + j] ?? 0];
                if (!w || !own) {continue;}
                lie.long += w * own.long; lie.lift += w * own.lift; lie.many += w * own.many;
                lie.x += w * own.way[0]; lie.y += w * own.way[1]; lie.z += w * own.way[2];
            }
            const bone = bones[skin.bones[4 * first] ?? 0]?.joint ?? "chest";
            owed += area * lie.many * 1000 * density / sowings * (1 + 1.6 * stretched(a[1], a[2], bone));
            while (owed > random())
            {
                owed--;
                let [s, t] = [random(), random()];
                if (s + t > 1) {[s, t] = [1 - s, 1 - t];}
                const p: Rgb = [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t, a[2] + u[2] * s + v[2] * t];
                if (bald(...p) > 0.35) {continue;}
                const n = at(skin.normals, first);
                strand({ p, n, bone, lie, first, skin });
            }
        }
    };
    for (let i = 0; i < sowings; i++)
    {
        for (const skin of skins) {sow(skin);}
        sown.push(count);
    }

    function strand({ p, n, bone, lie, first, skin }: { p: Rgb; n: Rgb; bone: JointName; lie: { long: number; lift: number; x: number; y: number; z: number }; first: number; skin: Skin }): void
    {
        const [x, y, z] = p;
        const side = Math.sign(x);
        let long = lie.long * (0.72 + 0.5 * random());
        let lift = lie.lift + 0.22 * (random() - 0.5);
        const way = [lie.x, lie.y, lie.z] as [number, number, number];
        if (bone === "head") {[long, lift] = face(p, way, long, lift);}
        if (innerEar(x, y, z)) {long *= 1.5; lift += 0.35; way[0] += 0.9 * side;}
        // Trousers, feathers, chest and belly.
        if (bone === "thigh" || bone === "pelvis")
        {
            const behind = smoothstep(0.2, 0.7, n[2]) * smoothstep(0.2, 0.3, y);
            long *= 1 + 0.45 * behind;
            way[1] -= 0.9 * behind;
        }
        if (bone === "upper" || bone === "fore") {long *= 1 + 0.9 * smoothstep(0.3, 0.8, n[2]);}
        if ((bone === "chest" || bone === "loin") && n[1] < -0.4) {long *= 0.8; way[2] *= 0.6;}
        // Shorter towards the legs, so that no skirt of fur ends above them.
        if (z < -0.1 && (bone === "chest" || bone === "neck" || bone === "blade")) {long *= mix(0.55, 1, smoothstep(0.34, 0.48, y));}
        if (bone === "upper") {long *= mix(0.55, 1, smoothstep(0.27, 0.38, y));}
        if (bone === "fore") {long *= mix(0.6, 1, smoothstep(0.12, 0.26, y));}
        if (bone === "thigh") {long *= mix(0.6, 1, smoothstep(0.27, 0.4, y));}
        if (bone === "shin") {long *= mix(0.5, 1, smoothstep(0.15, 0.27, y));}
        long *= 1 + 0.1 * stretched(y, z, bone);
        if (bone === "chest" || bone === "neck" || bone === "blade")
        {
            const breast = smoothstep(0.35, 0.8, -n[2]);
            way[1] -= 1.6 * breast;
            way[2] *= 1 - breast;
            way[0] += 0.35 * side * breast;
        }
        // The plume opens like a bottle brush, fullest in the middle.
        if (bone.startsWith("tail")) {long *= 0.62 + 0.55 * smoothstep(0.315, 0.435, z) * smoothstep(0.695, 0.575, z);}
        const flattened = pressed?.(x, y, z) ?? 0;
        // Nothing shows of the fur right under a strap, but it might poke through.
        if (flattened > 0.85) {return;}
        long *= 1 - 0.72 * flattened;
        lift *= 1 - 0.6 * flattened;
        // Locks: neighbours lean the same way.
        const lean = 0.34 * noise(x * 60 + z * 75, y * 75 + x * 30) + 0.16 * (random() - 0.5);
        const off = way[0] * n[0] + way[1] * n[1] + way[2] * n[2];
        const flat = [way[0] - off * n[0], way[1] - off * n[1], way[2] - off * n[2]];
        const size = Math.hypot(...flat) || 1;
        const [fx, fy, fz] = flat.map(value => value / size) as [number, number, number];
        const cross = [n[1] * fz - n[2] * fy, n[2] * fx - n[0] * fz, n[0] * fy - n[1] * fx];
        const run = [fx + lean * (cross[0] ?? 0), fy + lean * (cross[1] ?? 0), fz + lean * (cross[2] ?? 0)];
        const [up, down] = [Math.sin(lift), Math.cos(lift)];
        const start = [0, 1, 2].map(i => (n[i] ?? 0) * up * 1.35 + (run[i] ?? 0) * down);
        const finish = [0, 1, 2].map(i => (n[i] ?? 0) * up * 0.55 + (run[i] ?? 0) * down - (i === 1 ? 0.18 * long / 0.05 : 0));
        const root = [0, 1, 2].map(i => (p[i] ?? 0) - Math.min(0.0015, 0.06 * long) * (n[i] ?? 0));
        const half = root.map((value, i) => value + 0.5 * long * (start[i] ?? 0));
        const tip = half.map((value, i) => value + 0.5 * long * (finish[i] ?? 0));

        const loose = smoothstep(0.012, 0.08, long);
        const light = 0.86 + 0.28 * random();
        const open = 0.35 + 0.65 * (skin.open[first] ?? 1);
        // Guard hairs in the dark parts are banded: pale wool below, dark further out, some tips frosted.
        const frost = random() < 0.16 ? 0.4 : 0;
        for (const [i, coat] of coats.entries())
        {
            const own = colour(coat, x, y, z, bone);
            const wool = blend(own, coat.mid, 0.35);
            const shades = [wool.map(value => value * mix(0.75, 0.42, loose) * open), own.map(value => value * light * mix(0.8, 1, open)), blend(own, coat.pale, frost).map(value => value * light)];
            for (const point of [0, 0, 1, 1, 2]) {colours[i]?.push(...(shades[point] ?? []).map(value => Math.round(255 * Math.min(1, Math.sqrt(value)))), 255);}
        }
        const width = 0.5 * mix(0.75, 1.55, smoothstep(0.012, 0.05, long)) * wider * (0.8 + 0.4 * random());
        const base = count * 5;
        const add = (at: number[], going: number[], edge: number, t: number): void =>
        {
            positions?.push(...at);
            const g = Math.hypot(...going) || 1;
            // Lit mostly as the body is, a little as the lock stands.
            const lit = [0, 1, 2].map(i => (n[i] ?? 0) + 0.3 * (going[i] ?? 0) / g + 0.25 * lean * (cross[i] ?? 0));
            const l = Math.hypot(...lit) || 1;
            normals?.push(...lit.map(value => Math.round(127 * value / l)), 0);
            tangents?.push(...going.map(value => Math.round(127 * value / g)), 127);
            ribbon?.push(edge, t, loose, width);
            for (let j = 0; j < 4; j++)
            {
                boneList?.push(skin.bones[4 * first + j] ?? 0);
                weightList?.push(Math.round(255 * (skin.weights[4 * first + j] ?? 0)));
            }
        };
        add(root, start, -1, 0);
        add(root, start, 1, 0);
        add(half, start.map((value, i) => value + (finish[i] ?? 0)), -0.9, 0.5);
        add(half, start.map((value, i) => value + (finish[i] ?? 0)), 0.9, 0.5);
        add(tip, finish, 0, 1);
        indices?.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4);
        count++;
    }
    return {
        count, sown,
        positions: new Float32Array(positions ?? []), normals: new Int8Array(normals ?? []), tangents: new Int8Array(tangents ?? []),
        colours: colours.map(list => new Uint8Array(list)), ribbon: new Float32Array(ribbon ?? []),
        bones: new Uint8Array(boneList ?? []), weights: new Uint8Array(weightList ?? []), indices: new Uint32Array(indices ?? []),
    };
}

/** Short on the muzzle and round the eyes, growing into the cheek ruff; it lies away from the nose. */
function face([x, y, z]: Rgb, way: [number, number, number], long: number, lift: number): [number, number]
{
    const side = Math.sign(x);
    const muzzle = smoothstep(-0.39, -0.43, z);
    const cheek = smoothstep(-0.385, -0.31, z) * smoothstep(0.75, 0.7, y);
    const eye = Math.hypot(Math.abs(x) - joints.eye[0], y - joints.eye[1], (z + 0.413) * 0.7);
    way[0] += side * (0.35 + 0.5 * cheek);
    way[1] += mix(0.35, -0.7, cheek) * (1 - muzzle);
    const near = smoothstep(0.034, 0.018, eye);
    return [mix(long * mix(1, 0.42, muzzle), 0.058, cheek * cheek) * (1 - 0.6 * near), lift * (1 - 0.35 * muzzle) + 0.2 * cheek + 0.1 * near];
}
