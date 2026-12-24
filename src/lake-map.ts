import { texture, uniform } from "three/tsl";
import type { Node, PixelFormat, TextureDataType } from "three/webgpu";
import { DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, UnsignedByteType, Vector3 } from "three/webgpu";

import type { Point } from "./water-shape.ts";

/** A square of texels laid over a lake. */
export interface LakeSheet
{
    data: Uint8Array | Uint16Array;
    /** Texels along a side, and how many cover a metre. */
    size: number;
    perMetre: number;
}

/** A texture around the lake that is loaded. Shaders keep the node while the lakes change under it. */
export function lakeMap(format: PixelFormat, { type = UnsignedByteType, mipmaps = false }: { type?: TextureDataType; mipmaps?: boolean } = {})
{
    const create = (data: LakeSheet["data"], size: number) =>
    {
        const map = new DataTexture(data, size, size, format, type);
        map.magFilter = LinearFilter;
        map.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
        map.generateMipmaps = mipmaps;
        map.needsUpdate = true;
        return map;
    };
    const blank = create(type === HalfFloatType ? new Uint16Array(4) : new Uint8Array(4), 1);
    const map = texture(blank);
    const place = uniform(new Vector3(0, 0, 0));
    return {
        /** Reads the map at world (x, z). */
        at: (xz: Node<"vec2">) => map.sample(xz.sub(place.xy).mul(place.z).add(0.5)),
        /** Lays a sheet around `centre` and returns what takes it away. */
        show: ({ data, size, perMetre }: LakeSheet, { x, z }: Point) =>
        {
            const shown = create(data, size);
            map.value = shown;
            place.value.set(x, z, perMetre / size);
            return () =>
            {
                if (map.value === shown) {map.value = blank;}
                shown.dispose();
            };
        },
    };
}
