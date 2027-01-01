import type { LayerContext } from "./layer.ts";
import type { Moisture } from "./wheel-spray.ts";
import { shelterAround } from "./world-tile.ts";

/** Reads what the weather has made of the ground now, for the wheels that run over it. */
export function groundMoisture(context: Pick<LayerContext, "fx" | "ground" | "snowCover" | "terrain" | "wetness">): () => Moisture
{
    const { fx, snowCover, terrain, wetness } = context;
    const shelter = shelterAround(terrain);
    /** How full a resident hollow is here, once the puddles have filled them. */
    const hollow = (x: number, z: number): number =>
    {
        const drawn = context.ground?.drawn(x, z);
        const bed = drawn?.geometry.getAttribute("poolBed");
        return drawn && bed ? drawn.corners.reduce((sum, corner, i) => sum + bed.getY(corner) * (drawn.weights[i] ?? 0), 0) : 0;
    };
    return () => ({ level: wetness.level(), snow: snowCover.level(), pools: fx.option("puddles") !== "off", hollow, shelter });
}
