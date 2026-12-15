// Seeded randomness for everything placed or shaped: a small PRNG and 2D gradient noise. Pure and
// deterministic across browsers and Node, so one seed always gives the same world.

/** A pseudo-random number generator returning floats in [0, 1). */
export type Random = () => number;

/** Mulberry32: a fast 32-bit PRNG, good enough for placement. */
export function createRandom(seed: number): Random
{
    let state = seed >>> 0;
    return () =>
    {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Two-dimensional noise in roughly [-1, 1], continuous with continuous slope. */
export type Noise2 = (x: number, y: number) => number;

/** Gradient (Perlin-style) noise with a permutation shuffled from the seed. */
export function createNoise2(seed: number): Noise2
{
    const random = createRandom(seed);
    const table = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--)
    {
        const j = Math.floor(random() * (i + 1));
        const swap = table[i] ?? 0;
        table[i] = table[j] ?? 0;
        table[j] = swap;
    }
    const perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {perm[i] = table[i & 255] ?? 0;}
    // Eight unit gradients; the corner's hash picks one.
    const gx = [1, -1, 0, 0, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2];
    const gy = [0, 0, 1, -1, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2];
    const corner = (ix: number, iy: number, dx: number, dy: number): number =>
    {
        const h = (perm[(perm[ix & 255] ?? 0) + (iy & 255)] ?? 0) & 7;
        return (gx[h] ?? 0) * dx + (gy[h] ?? 0) * dy;
    };
    const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

    return (x, y) =>
    {
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const fx = x - ix;
        const fy = y - iy;
        const u = fade(fx);
        const v = fade(fy);
        const a = corner(ix, iy, fx, fy) + u * (corner(ix + 1, iy, fx - 1, fy) - corner(ix, iy, fx, fy));
        const b = corner(ix, iy + 1, fx, fy - 1) + u * (corner(ix + 1, iy + 1, fx - 1, fy - 1) - corner(ix, iy + 1, fx, fy - 1));
        return (a + v * (b - a)) * Math.SQRT2;
    };
}

/** Sums `octaves` layers of noise, each at twice the frequency and half the amplitude. */
export function fbm(noise: Noise2, x: number, y: number, octaves: number): number
{
    let sum = 0;
    let amplitude = 1;
    let frequency = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++)
    {
        sum += noise(x * frequency, y * frequency) * amplitude;
        norm += amplitude;
        amplitude *= 0.5;
        frequency *= 2;
    }
    return sum / norm;
}

/** Hermite step from 0 at `edge0` to 1 at `edge1`; the edges may be given in either order. */
export function smoothstep(edge0: number, edge1: number, x: number): number
{
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
    return t * t * (3 - 2 * t);
}
