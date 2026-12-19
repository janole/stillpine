import type { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import type { CompressedTexture } from "three/webgpu";
import { RepeatWrapping } from "three/webgpu";

// CC0 1.0 surface scans. The keys name their use in the forest. Bark009's species is unspecified.
// See docs/SCANS.md for the source maps and tools/convert-scans.sh for the channel packing.
// three.js KTX2Loader (MIT) uses Binomial's Basis Universal (Apache 2.0),
// https://github.com/BinomialLLC/basis_universal, bundled locally by Vite.
export const sources = {
    litter: "https://ambientcg.com/a/Ground077",
    gravel: "https://ambientcg.com/a/Gravel009",
    mud: "https://ambientcg.com/a/Ground083",
    pine: "https://polyhaven.com/a/pine_bark",
    birch: "https://ambientcg.com/a/Bark009",
    moss: "https://ambientcg.com/a/Moss001",
    rock: "https://ambientcg.com/a/Rock026",
};

type Role = keyof typeof sources;
interface Scan
{
    colour: CompressedTexture;
    normal: CompressedTexture;
    /** Linear RGB holds occlusion, roughness and height respectively. */
    surface: CompressedTexture;
}

/** All maps ready for sampling, with the size of the transcoded mip chains. */
export interface Scans
{
    sets: Record<Role, Scan>;
    stats: { loadMs: number; textureBytes: number; textures: number };
}

/** Share one worker pool across the batch and finish every job before releasing it. */
export async function loadScans(loader: KTX2Loader, upload: (map: CompressedTexture) => void, start: number): Promise<Scans>
{
    const sets = {} as Record<Role, Scan>;
    const maps: CompressedTexture[] = [];
    let textureBytes = 0;
    const jobs = [];
    for (const role of Object.keys(sources) as Role[])
    {
        const set = sets[role] = {} as Scan;
        for (const kind of ["colour", "normal", "surface"] as const)
        {
            jobs.push(loader.loadAsync(`./scans/${role}-${kind}.ktx2`).then(map =>
            {
                maps.push(map);
                map.wrapS = map.wrapT = RepeatWrapping;
                set[kind] = map;
                for (const mip of map.mipmaps) {textureBytes += mip.data.byteLength;}
                upload(map);
            }));
        }
    }
    const results = await Promise.allSettled(jobs);
    loader.dispose();
    const failure = results.find(result => result.status === "rejected");
    if (failure)
    {
        for (const map of maps) {map.dispose();}
        throw new Error("Could not preload the scan library", { cause: failure.reason });
    }
    return { sets, stats: { loadMs: Math.round(performance.now() - start), textureBytes, textures: maps.length } };
}
