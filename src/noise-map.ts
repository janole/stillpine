import { texture, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three/webgpu";

import { tiledNoise } from "./noise.ts";

/** How a height map tilts the ground, for a normal in world space. */
export function bumps(map: DataTexture, at: Node<"vec2">)
{
    const here = texture(map, at).r;
    return vec3(here.sub(texture(map, at.add(vec3(0.012, 0, 0).xy)).r), 0, here.sub(texture(map, at.add(vec3(0, 0.012, 0).xy)).r)).mul(4);
}

/** Grey noise that repeats without a seam. */
export function noiseMap(seed: number, size = 256): DataTexture
{
    const map = new DataTexture(tiledNoise(seed, size), size, size);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}
