// CPU equivalent of three.js MaterialXNoise.js mx_perlin_noise_float(vec2)
// (three.js authors, MIT, see index.html). Keep the crest bend in phase with TSL.
function hash(x: number, y: number)
{
    const rotate = (n: number, bits: number) => (n << bits) | (n >>> (32 - bits));
    let c = 0xdead_beef + 21;
    let a = c + x;
    let b = c + y;
    c = (c ^ b) - rotate(b, 14);
    a = (a ^ c) - rotate(c, 11);
    b = (b ^ a) - rotate(a, 25);
    c = (c ^ b) - rotate(b, 16);
    a = (a ^ c) - rotate(c, 4);
    b = (b ^ a) - rotate(a, 14);
    return ((c ^ b) - rotate(b, 24)) & 7;
}

/** Match the two-dimensional gradient noise that bends the spectrum's crests. */
export function waveNoise(x: number, y: number)
{
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const corner = (i: number, j: number) =>
    {
        const h = hash(i, j);
        const u = h < 4 ? x - i : y - j;
        const v = h < 4 ? y - j : x - i;
        return (h & 1 ? -u : u) + (h & 2 ? -2 : 2) * v;
    };
    const fade = (t: number) => t ** 3 * (t * (6 * t - 15) + 10);
    const u = fade(x - ix);
    const v = fade(y - iy);
    const row = (j: number) => (1 - u) * corner(ix, j) + u * corner(ix + 1, j);
    return 0.6616 * ((1 - v) * row(iy) + v * row(iy + 1));
}
