// CPU equivalent of three.js MaterialXNoise.js mx_perlin_noise_float(vec2)
// (three.js authors, MIT, see index.html). Keep the crest bend in phase with TSL.
// It runs thousands of times a frame. `| 0` keeps the hash in whole numbers, which is much faster.
function hash(x: number, y: number)
{
    let c = (0xdead_beef + 21) | 0;
    let a = (c + x) | 0;
    let b = (c + y) | 0;
    c = ((c ^ b) - rotate(b, 14)) | 0;
    a = ((a ^ c) - rotate(c, 11)) | 0;
    b = ((b ^ a) - rotate(a, 25)) | 0;
    c = ((c ^ b) - rotate(b, 16)) | 0;
    a = ((a ^ c) - rotate(c, 4)) | 0;
    b = ((b ^ a) - rotate(a, 14)) | 0;
    return ((c ^ b) - rotate(b, 24)) & 7;
}

function rotate(n: number, bits: number)
{
    return (n << bits) | (n >>> (32 - bits));
}

function slope(h: number, x: number, y: number)
{
    const u = h < 4 ? x : y;
    const v = h < 4 ? y : x;
    return (h & 1 ? -u : u) + (h & 2 ? -2 : 2) * v;
}

function fade(t: number)
{
    return t * t * t * (t * (6 * t - 15) + 10);
}

/** Match the two-dimensional gradient noise that bends the spectrum's crests. */
export function waveNoise(x: number, y: number)
{
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fade(fx);
    const v = fade(fy);
    const near = (1 - u) * slope(hash(ix, iy), fx, fy) + u * slope(hash(ix + 1, iy), fx - 1, fy);
    const far = (1 - u) * slope(hash(ix, iy + 1), fx, fy - 1) + u * slope(hash(ix + 1, iy + 1), fx - 1, fy - 1);
    return 0.6616 * ((1 - v) * near + v * far);
}
