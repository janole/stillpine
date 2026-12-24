import { expression, Fn, If } from "three/tsl";
import type { Node, NodeBuilder } from "three/webgpu";

/**
 * The colour of a card cut out by its alpha, where `colour` runs only for the texels that show.
 * Discarding a fragment doesn't stop it, so it also returns: without that the card's empty part
 * costs its full lighting and haze.
 */
export function cutOut(sheet: Node<"vec4">, alphaTest: number, colour?: (rgb: Node<"vec3">) => Node<"vec3">): Node<"vec4">
{
    return Fn((builder: NodeBuilder) =>
    {
        const texel = sheet.toVar();
        If(texel.a.lessThanEqual(alphaTest), () =>
        {
            expression("discard").toStack();
            // three.js names the fragment's result `output` in WGSL and an out variable in GLSL.
            expression("isWebGLBackend" in builder.renderer.backend ? "return" : "return output").toStack();
        });
        if (colour) {texel.rgb.assign(colour(texel.rgb));}
        return texel;
    })();
}
