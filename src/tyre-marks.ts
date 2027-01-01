import type { BufferGeometry } from "three/webgpu";
import { BoxGeometry, Matrix4, TorusGeometry } from "three/webgpu";

// What is moulded into a tyre's sidewall: a name, rings and ribs at the shoulder. The name is invented.

type Stroke = readonly [x0: number, y0: number, x1: number, y1: number];

/** Letters drawn with straight strokes in a cell 0.7 wide and 1 high. */
const letters = {
    K: [[0.1, 0, 0.1, 1], [0.14, 0.44, 0.6, 1], [0.24, 0.58, 0.62, 0]],
    O: [[0.1, 0.12, 0.1, 0.88], [0.6, 0.12, 0.6, 0.88], [0.12, 0.92, 0.58, 0.92], [0.12, 0.08, 0.58, 0.08]],
    R: [[0.1, 0, 0.1, 1], [0.1, 0.92, 0.54, 0.92], [0.59, 0.56, 0.59, 0.9], [0.1, 0.5, 0.54, 0.5], [0.32, 0.48, 0.62, 0]],
    P: [[0.1, 0, 0.1, 1], [0.1, 0.92, 0.54, 0.92], [0.59, 0.5, 0.59, 0.9], [0.1, 0.45, 0.54, 0.45]],
    I: [[0.2, 0, 0.2, 1]],
} satisfies Record<string, readonly Stroke[]>;
const name = ["K", "O", "R", "P", "I"] as const;
/** How far the marks stand out. */
const raised = 0.0016;

/** Marks for both sidewalls of a tyre that rolls about x. `bulge` is the sidewall's distance from the middle at a radius. */
export function tyreMarks(radius: number, bulge: (r: number) => number): { letters: BufferGeometry[]; ribs: BufferGeometry[] }
{
    const marks = { letters: [] as BufferGeometry[], ribs: [] as BufferGeometry[] };
    const size = radius * 0.088;
    const middle = radius * 0.755;
    for (const side of [-1, 1])
    {
        /** Lays a bar on the sidewall, `along` the ring and `out` from `at`, turned by `tilt` and then round the wheel by `angle`. */
        const bar = (long: number, wide: number, along: number, at: number, tilt: number, angle: number): BufferGeometry =>
        {
            const slope = Math.atan((bulge(at + 0.01) - bulge(at - 0.01)) / 0.02);
            const thick = 0.006;
            return new BoxGeometry(long, wide, thick).rotateZ(tilt).translate(along, 0, raised - thick / 2)
                // From the page to the wheel: the page's x runs clockwise round the ring as seen from outside.
                .rotateX(slope).applyMatrix4(new Matrix4().set(0, 0, side, side * bulge(at), 0, 1, 0, at, -side, 0, 0, 0, 0, 0, 0, 1))
                .rotateX(angle);
        };
        for (const turn of [0, Math.PI])
        {
            for (const [i, letter] of name.entries())
            {
                // Seen from outside, the word reads clockwise.
                const angle = turn + side * (-(i - (name.length - 1) / 2) * size * 0.98 / middle);
                for (const [x0, y0, x1, y1] of letters[letter])
                {
                    const [dx, dy] = [(x1 - x0) * size, (y1 - y0) * size];
                    marks.letters.push(bar(Math.hypot(dx, dy), size * 0.17, ((x0 + x1) / 2 - 0.35) * size, middle + ((y0 + y1) / 2 - 0.5) * size, Math.atan2(dy, dx), angle));
                }
            }
        }
        for (let i = 0; i < 72; i++) {marks.ribs.push(bar(0.005, radius * 0.055, 0, radius * 0.868, 0, i * Math.PI / 36));}
        for (const r of [0.665, 0.835]) {marks.ribs.push(new TorusGeometry(radius * r, 0.0022, 3, 48).rotateY(Math.PI / 2).translate(side * (bulge(radius * r) - 0.0008), 0, 0));}
    }
    return marks;
}
