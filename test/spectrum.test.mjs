import assert from "node:assert/strict";
import { test } from "node:test";

import { breeze } from "../src/breeze.ts";
import { waveAmplitudes, waveModes, windSea } from "../src/spectrum.ts";

const fetchMetres = 48;
const modes = waveModes(1, fetchMetres);

test("seeded wave phases and directions share deep-water dispersion", () =>
{
    assert.equal(modes.length, 12);
    assert.deepEqual(modes, waveModes(1, fetchMetres));
    assert.notDeepEqual(modes, waveModes(2, fetchMetres));
    assert.equal(new Set(modes.map(mode => mode.phase)).size, 12);
    for (const { omega, k, phase } of modes)
    {
        assert.ok(Math.abs(omega ** 2 - 9.81 * k) < 1e-10);
        assert.ok(phase >= 0 && phase < 2 * Math.PI);
    }
});

test("a centre-lake breeze peaks around 20 cm with centimetre-scale waves", () =>
{
    const { peak } = windSea(1, fetchMetres);
    const length = 2 * Math.PI * 9.81 / peak ** 2;
    assert.ok(length > 0.19 && length < 0.22);
    const amplitudes = waveAmplitudes(modes, 1, fetchMetres);
    const height = 4 * Math.hypot(...amplitudes) / Math.sqrt(2);
    assert.ok(height > 0.013 && height < 0.016);
    assert.ok(Math.abs(modes[amplitudes.indexOf(Math.max(...amplitudes))].omega / peak - 1) < 0.15);
});

test("calm is flat and finite, even the strongest gust leaves the tangents unfolded", () =>
{
    assert.ok(Number.isFinite(windSea(0, fetchMetres).peak));
    for (const seed of [1, 2, 77])
    {
        const waves = waveModes(seed, fetchMetres);
        for (const wind of [0, 0.01, 0.35, 1, 1.5])
        {
            for (let angle = 0; angle < 6.3; angle += 0.1)
            {
                const a = waveAmplitudes(waves, wind, fetchMetres, angle);
                const bound = waves.reduce((sum, { k }, i) => sum + k * Math.abs(a[i]), 0);
                assert.ok(bound * 1.1 < 0.89);
                if (wind === 0) {assert.equal(bound, 0);}
            }
        }
    }
});

test("wind edits reweight fixed phases and pass through silence when a mode turns", () =>
{
    const before = structuredClone(modes);
    const heading = Math.atan2(breeze.z, breeze.x);
    const normal = waveAmplitudes(modes, 1, fetchMetres);
    const light = waveAmplitudes(modes, 0.35, fetchMetres);
    const reverse = waveAmplitudes(modes, 1, fetchMetres, heading + Math.PI);
    assert.ok(light.indexOf(Math.max(...light)) > normal.indexOf(Math.max(...normal)));
    for (const [i, mode] of modes.entries())
    {
        assert.ok(Math.abs(normal[i] + reverse[i]) < 1e-12);
        const across = mode.angle + Math.PI / 2;
        for (const delta of [-1e-5, 1e-5])
        {
            assert.ok(Math.abs(waveAmplitudes(modes, 1, fetchMetres, across + delta)[i]) < 1e-10);
        }
    }
    assert.deepEqual(modes, before);
});
