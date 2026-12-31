import type { Noise2 } from "./noise.ts";
import { createNoise2, smoothstep } from "./noise.ts";
import type { Growth, PlantKind, PlantRule, PlantSite } from "./plant-placement.ts";
import { farReach, fernShade, naturalPlanting } from "./plant-placement.ts";
import type { Terrain } from "./terrain.ts";
import { tundraPlanting } from "./tundra-planting.ts";

// The verge of `?fx=verge:bands`: three bands along every road, planted in communities a few metres
// wide. Each stretch of road has a character that weights the communities of each band, as the
// hand-written table in rallybench-film does for its one road (https://github.com/matthewthedude/rallybench-film,
// assets/side_plan.py at 54c4b27, MIT License, Copyright (c) 2026 @matthewabides; the notice is in
// index.html). Here the characters follow from the seed, the moisture, the crowns, the spruces
// and the lakes. Everything is sampled in world space, so tiles, junctions and both sides of a road
// agree without knowing of each other.

/** The plantings to choose from: the forest's own up to the gravel, or bands along the road. */
export const plantings = { "001": naturalPlanting, bands: roadsidePlanting } as const;
export type Verge = keyof typeof plantings;

/** The planting of a terrain. Open country has one of its own, whichever is chosen for the forest. */
export function plantingOf(terrain: Terrain, verge: Verge): PlantRule
{
    return terrain.wooded ? plantings[verge](terrain) : tundraPlanting(terrain);
}

type Community = "gravel" | "litter" | "turf" | "sedge" | "heather" | "berries" | "fern" | "bracken" | "moss";
type Mix = Partial<Record<Community, number>>;

/** The plants of each community as [density, size]. What a community leaves out does not grow there. */
const communities: Record<Community, Partial<Record<PlantKind, readonly [number, number]>>> = {
    gravel: { sedge: [0.15, 0.45], heather: [0.1, 0.6] },
    litter: { lingonberry: [0.5, 0.8], moss: [0.4, 0.7], fern: [0.05, 0.7] },
    turf: { sedge: [4.6, 0.62], lingonberry: [0.4, 0.8] },
    sedge: { sedge: [4.2, 1.05], shrub: [0.15, 0.8], fern: [0.15, 0.8] },
    heather: { heather: [4.8, 1.12], lingonberry: [1.6, 1] },
    berries: { shrub: [2.6, 1.2], lingonberry: [1.5, 1], moss: [0.6, 0.9], fern: [0.12, 0.9] },
    fern: { fern: [2.6, 1.12], shrub: [0.8, 1.25], moss: [0.6, 0.9], sedge: [0.15, 0.8] },
    bracken: { bracken: [1.3, 1.2], fern: [0.5, 0.9], shrub: [0.4, 1], sedge: [0.5, 0.8] },
    moss: { moss: [3.4, 1.1], lingonberry: [2.2, 1], shrub: [0.2, 0.8], fern: [0.15, 0.85] },
};
const names = Object.keys(communities) as Community[];
/** The odds of bare litter under the pines, beside those of the characters. */
const needles = 3;

/** The odds of each community on the shoulder, at the foot of the bank and up to the trees. */
const characters: Record<"ferny" | "berried" | "grassy" | "heathy", readonly [Mix, Mix, Mix]> = {
    ferny: [{ fern: 5, berries: 2, turf: 1.2, moss: 0.8, gravel: 0.4 }, { fern: 9, berries: 2.5, bracken: 1, moss: 0.4, sedge: 0.4 }, { fern: 5, berries: 3, bracken: 1.5, moss: 1, litter: 0.3 }],
    berried: [{ moss: 2, gravel: 1.5, litter: 1, berries: 1.5 }, { berries: 5, moss: 2, fern: 1 }, { berries: 5, moss: 1.5, fern: 0.8, litter: 1 }],
    grassy: [{ turf: 4, gravel: 1, sedge: 1 }, { sedge: 4, bracken: 2, fern: 1, turf: 1 }, { bracken: 4, sedge: 1.5, berries: 1, fern: 1 }],
    heathy: [{ gravel: 1, turf: 2.5, heather: 2.5, litter: 0.7 }, { heather: 4, turf: 1, gravel: 0.7, moss: 0.6 }, { heather: 4, berries: 1, litter: 1.5, moss: 1 }],
};

/** Plants every roadside in bands and leaves the forest behind them to `naturalPlanting`. */
export function roadsidePlanting(terrain: Terrain): PlantRule
{
    const forest = naturalPlanting(terrain);
    const noise = (salt: number): Noise2 => createNoise2(terrain.seed + salt);
    const [waver, damp, open] = [noise(1601), noise(1607), noise(1609)];
    const patches = names.map((_, i) => noise(1621 + 6 * i));

    // How much of each character a stretch has. Tens of metres long, and the plants' own needs count.
    const character = (site: PlantSite, x: number, z: number) =>
    {
        const { moisture, light, shore } = site;
        const bog = smoothstep(1.1, 1.6, moisture);
        const wet = damp(x / 85 + 0.4, z / 85 + 0.6) + 0.2 * (Math.min(moisture, 1) - 0.5) + 0.2 * smoothstep(70, 15, shore);
        const sunny = 0.4 * (light - 0.8);
        const field = open(x / 70, z / 70);
        return {
            ferny: Math.exp(7 * (0.02 + 0.25 * fernShade(site) + wet - sunny - bog)),
            berried: Math.exp(7 * (0.02 - 0.8 * field - 0.5 * sunny - bog)),
            grassy: Math.exp(7 * (0.8 * field + sunny + 1.5 * bog)),
            heathy: Math.exp(7 * (sunny - wet - 0.05)),
        };
    };

    const community = (site: PlantSite, x: number, z: number, edge: number): Community =>
    {
        const layer = edge < 0.75 ? 0 : edge < 2.6 ? 1 : 2;
        const shares = character(site, x, z);
        // Past the ditch the pines have needles where the spruces and the lakes have ferns.
        const pines = layer === 2 ? 1 - fernShade(site) : 0;
        let best = -Infinity;
        let chosen: Community = "litter";
        for (const [i, name] of names.entries())
        {
            let odds = 0;
            for (const kind of Object.keys(shares) as (keyof typeof shares)[]) {odds += shares[kind] * (characters[kind][layer][name] ?? 0);}
            if (name === "fern") {odds *= 1 - 0.88 * pines;}
            if (name === "litter") {odds += pines * (shares.ferny + shares.berried + shares.grassy + shares.heathy) * needles;}
            if (!odds) {continue;}
            // Noise bent into a Gumbel variable: the largest sum wins as often as its odds say.
            const n = patches[i]?.(x / 4.6 + 0.37 * i, z / 4.6 + 0.61 * i) ?? 0;
            const score = Math.log(odds) - Math.log(Math.log1p(Math.exp(-5 * n)));
            if (score <= best) {continue;}
            best = score;
            chosen = name;
        }
        return chosen;
    };

    // The kinds ask one after another, each at places of its own, so there is nothing to keep.
    return (kind, site): Growth =>
    {
        const { x, z, road, shore } = site;
        const ragged = waver(x / 1.3, z / 1.3);
        const edge = road.edge + 0.45 * waver(x / 4 + 5.1, z / 4) + 0.25 * ragged;
        // Tongues of the verge run in among the trunks.
        const reach = waver(x / 11 + 3.7, z / 11);
        const behind = smoothstep(6 + 3 * reach, 10 + 7 * reach, edge);
        const wild = behind > 0 ? forest(kind, site) : { density: 0, size: 1 };
        if (behind === 1) {return wild;}
        // The clumps' borders fray.
        const patch = community(site, x + 0.5 * ragged, z + 0.5 * waver(x / 1.3 + 7.7, z / 1.3), edge);
        const [density, size] = communities[patch][kind] ?? [0, 1];
        const clear = smoothstep(-0.05, 0.2, road.edge) * smoothstep(0.8, 2.5, shore);
        // Neighbours share their height, so clumps stand out from one another.
        const tall = 0.72 + 0.68 * smoothstep(-0.4, 0.45, waver(x / 3.1 + 2.3, z / 3.1));
        // Young and low beside the wheels, and moss climbs the roots.
        const low = 0.78 + 0.22 * smoothstep(0.1, 0.9, road.edge);
        const foot = kind === "moss" ? 1.6 * smoothstep(0.9, 0.15, site.trunk) : 0;
        return {
            density: (density + foot) * clear * (1 - behind) + wild.density * behind,
            // Seen along the road from afar, unlike the plants between the trees.
            reach: farReach + (1 - farReach) * behind,
            size: size * low * tall * (1 - behind) + wild.size * behind,
        };
    };
}
