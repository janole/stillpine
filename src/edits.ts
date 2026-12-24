import type { Mark } from "./notch.ts";
import { choppingBand, hingeOf, partingHeight, severed, struck, validMarks } from "./notch.ts";
import type { Tile } from "./world-tile.ts";

// What people changed in the forest, as a short ordered log on top of the seed: the seed builds the
// untouched stand as always, and every layer asks here what became of a thing by its id. Placement
// never looks at the log, so cutting a tree cannot move its neighbours. An id counts the draws of
// the seeded placement: `t1234` is a tree of the walk, `t37_5_-12` one of a streamed tile, `f` a
// plant, twig or stone of the forest floor and `s` a loose stone on the road. A lake's boulders have
// none, since `?water=` changes where they lie. Ids only hold while the placement rules do, so a log
// names their version and its seed, and any other log is refused rather than hitting the wrong tree.
// A thing changes once, except that a tree may be notched first: every blow of the axe goes into its
// one record, which stays in the log, in its place, when the tree is felled, cut or broken later.
// Pure, for the Node tests.

/** Raise this with any change to where trees, floor patches or road stones are placed; `test/edits.test.mjs` notices when that is due. */
export const placementVersion = 1;

/** A tree cut off above the ground, leaving a stump. */
export interface Cut
{
    kind: "cut";
    target: string;
    /** Metres of stump, to the centimetre. */
    height: number;
    /** Where the cut came from, seen from the trunk: whole degrees from +x towards +z. */
    side: number;
    /** Picks the seeded random numbers of whatever this change leaves behind. */
    index: number;
}

/** A stone, plant or twig taken away. */
export interface Clear
{
    kind: "clear";
    target: string;
    index: number;
}

/**
 * Where a broken or felled stem came to rest: the middle of its lower end from the foot of its tree in whole centimetres
 * (x, y, z), then its turn as XYZ Euler angles in tenths of a degree.
 */
export type Lie = readonly [number, number, number, number, number, number];

/** A young tree snapped off near the ground, its stem lying beside the stump. */
export interface Break
{
    kind: "break";
    target: string;
    /** Where the push came from, as for a cut. */
    side: number;
    index: number;
    /** Missing until the stem has come to rest; it is then drawn lying straight away from the push. */
    lie?: Lie;
}

/** A sapling or brush pressed flat, still rooted. */
export interface Bend
{
    kind: "bend";
    target: string;
    /** Where the push came from, as for a cut. */
    side: number;
    index: number;
}

/** A standing tree with notches from an axe. */
export interface Notch
{
    kind: "notch";
    target: string;
    index: number;
    /** In the order they were begun. */
    marks: readonly Mark[];
}

/** A tree the axe brought down. Its notches, in a record of their own, shape both ends of the wood. */
export interface Fell
{
    kind: "fell";
    target: string;
    /** Metres of stump in the middle of the trunk, to the centimetre. */
    height: number;
    /** The side it fell away from, as for a cut. */
    side: number;
    index: number;
    /** Missing until it has come to rest, as for a break. */
    lie?: Lie;
    /** While it is on its way down, which the log's code leaves out: read back, it lies straight away from its side. */
    falling?: true;
}

/** One change to the seeded world. */
export type Edit = Cut | Clear | Break | Bend | Notch | Fell;
/** One blow of an axe, its height in metres and its side as for a cut. */
export type Blow = { kind: "notch"; target: string } & Pick<Mark, "height" | "side">;
/** A change to make; the log gives it its index. */
export type EditRequest = Blow | Omit<Cut, "index"> | Omit<Clear, "index"> | Omit<Break, "index"> | Omit<Bend, "index">;

/** The stump heights a cut accepts, in metres. */
export const stumpRange = { min: 0.1, max: 1.5 } as const;

/** Something seeded that a change can name. */
export interface Target
{
    id: string;
    kind: string;
    x: number;
    z: number;
    /** Only a young tree breaks or bends. */
    young?: boolean;
    /** Only a trunk of a known radius takes a notch. */
    radius?: number;
}

/** The log every layer reads. */
export interface Edits
{
    /** The latest change to a thing, or none while the log is not shown. */
    of: (id: string) => Edit | undefined;
    /** Calls `apply` with the ids whose state may have changed. */
    watch: (apply: (ids: ReadonlySet<string>) => void) => void;
    /** Adds things that are in the scene now, so they can be found and changed. */
    offer: (things: () => Iterable<Target>) => void;
    /** The things within `reach` metres of a place, nearest first. */
    near: (x: number, z: number, reach: number) => Target[];
    /** Records a change to something in the scene; throws if it cannot be made. */
    apply: (request: EditRequest) => Edit;
    /** The notches of a thing, also once it is felled; none while the log is not shown. */
    marks: (id: string) => readonly Mark[];
    /** Records a blow to a standing tree, and that it falls once too little wood holds it. Nothing comes of a blow into a notch that is as deep as it gets. */
    strike: (blow: Omit<Blow, "kind">) => Notch | Fell | undefined;
    /** Records where a broken or felled stem came to rest, or only that it did. */
    settle: (target: string, lie?: Lie) => void;
    /** Forgets every change. */
    reset: () => void;
    /** Shows the changes or the untouched forest. The log stays either way. */
    show: (on: boolean) => void;
    list: () => readonly Edit[];
}

/** Starts from a log that was already checked, such as one `decodeEdits` returned. */
export function createEdits(start: readonly Edit[], shown = true): Edits
{
    const log = new Map(start.filter(edit => edit.kind !== "notch").map(edit => [edit.target, edit]));
    const notches = new Map(start.filter(edit => edit.kind === "notch").map(edit => [edit.target, edit]));
    const list = () => [...notches.values(), ...log.values()].sort((a, b) => a.index - b.index);
    const targets = () => new Set([...notches.keys(), ...log.keys()]);
    const watchers: ((ids: ReadonlySet<string>) => void)[] = [];
    const offers: (() => Iterable<Target>)[] = [];
    const notify = (ids: ReadonlySet<string>) => { for (const apply of watchers) {apply(ids);} };
    const find = (id: string) =>
    {
        for (const things of offers)
        {
            for (const thing of things()) {if (thing.id === id) {return thing;}}
        }
        return undefined;
    };
    const next = () => (list().at(-1)?.index ?? -1) + 1;
    const strike = ({ target, height, side }: Omit<Blow, "kind">): Notch | Fell | undefined =>
    {
        const standing = notches.get(target);
        if (log.has(target)) {throw new Error(`"${target}" has already been changed.`);}
        const { radius } = find(target) ?? {};
        if (!radius || !tree.test(target)) {throw new Error(`No trunk called "${target}" is in the scene.`);}
        const marks = struck(standing?.marks ?? [], { height, side }, radius);
        if (!marks) {return undefined;}
        const edit: Notch = { kind: "notch", target, index: standing?.index ?? next(), marks };
        if (!valid(edit)) {throw new Error(`Cannot strike "${target}" at ${String(height)} m from ${String(side)}°.`);}
        notches.set(target, edit);
        let fell: Fell | undefined;
        if (severed(marks, radius))
        {
            const hinge = hingeOf(standing?.marks ?? marks, radius);
            fell = { kind: "fell", target, height: Math.round(100 * partingHeight(marks, radius, 0, 0)) / 100, side: hinge.side, index: next(), falling: true };
            log.set(target, fell);
        }
        notify(new Set([target]));
        return fell ?? edit;
    };
    return {
        of: id => shown ? log.get(id) ?? notches.get(id) : undefined,
        marks: id => shown ? notches.get(id)?.marks ?? [] : [],
        strike,
        watch: apply => { watchers.push(apply); },
        offer: things => { offers.push(things); },
        near: (x, z, reach) =>
        {
            const found: (Target & { distance: number })[] = [];
            for (const things of offers)
            {
                for (const { id, kind, x: atX, z: atZ } of things())
                {
                    const distance = Math.hypot(atX - x, atZ - z);
                    if (distance <= reach) {found.push({ id, kind, x: atX, z: atZ, distance });}
                }
            }
            return found.sort((a, b) => a.distance - b.distance).map(({ id, kind, x: atX, z: atZ }) => ({ id, kind, x: atX, z: atZ }));
        },
        apply: request =>
        {
            if (request.kind === "notch")
            {
                const notch = strike(request);
                if (!notch) {throw new Error(`The notch in "${request.target}" there is as deep as it gets.`);}
                return notch;
            }
            if ((request.kind as string) === "fell") {throw new Error("Only blows of the axe fell a tree.");}
            const edit = settled(request, next());
            if (!valid(edit)) {throw new Error(`Cannot make this change: ${JSON.stringify(request)}.`);}
            if (log.has(edit.target)) {throw new Error(`"${edit.target}" has already been changed.`);}
            const thing = find(edit.target);
            if (!thing) {throw new Error(`Nothing called "${edit.target}" is in the scene.`);}
            if ((edit.kind === "break" || edit.kind === "bend") && !thing.young) {throw new Error(`"${edit.target}" is too thick to ${edit.kind}.`);}
            log.set(edit.target, edit);
            notify(new Set([edit.target]));
            return edit;
        },
        settle: (target, lie) =>
        {
            const edit = log.get(target);
            if (edit?.kind !== "break" && edit?.kind !== "fell") {return;}
            const { falling: _, ...down } = edit as Fell | Break & { falling?: true };
            const rested = lie ? { ...down, lie: whole6(lie) } : down;
            log.set(target, valid(rested) ? rested : down);
            notify(new Set([target]));
        },
        reset: () =>
        {
            const ids = targets();
            log.clear();
            notches.clear();
            notify(ids);
        },
        show: on =>
        {
            if (on === shown) {return;}
            shown = on;
            notify(targets());
        },
        list,
    };
}

// Round to what the code can carry, so a replay is exact.
function settled(request: Exclude<EditRequest, Blow>, index: number): Exclude<Edit, Notch | Fell>
{
    if (request.kind === "clear") {return { kind: "clear", target: request.target, index };}
    const { kind, target } = request;
    const side = (Math.round(request.side) % 360 + 360) % 360;
    if (kind === "bend") {return { kind, target, side, index };}
    if (kind === "break") {return { kind, target, side, index, ...request.lie && { lie: whole6(request.lie) } };}
    return { kind, target, height: Math.round(request.height * 100) / 100, side, index };
}

function whole6(lie: Lie): Lie
{
    // Adding zero turns -0 into 0, which is what the code reads back.
    return lie.map(value => Math.round(value) + 0) as unknown as Lie;
}

// A stem comes to rest within reach of its stump, not across the forest.
const farthestLie = 5000;

const tree = /^t\d+(_-?\d+_-?\d+)?$/;
const loose = /^(f\d+(_-?\d+_-?\d+)?|s\d+)$/;

function valid(edit: Edit): boolean
{
    if (!Number.isSafeInteger(edit.index) || edit.index < 0) {return false;}
    if (edit.kind === "clear") {return loose.test(edit.target);}
    if (edit.kind === "notch") {return tree.test(edit.target) && validMarks(edit.marks);}
    if (!tree.test(edit.target) || !Number.isInteger(edit.side) || edit.side < 0 || edit.side >= 360) {return false;}
    if (edit.kind === "bend") {return true;}
    if ((edit.kind === "break" || edit.kind === "fell") && edit.lie?.some(value => !Number.isInteger(value) || Math.abs(value) > farthestLie)) {return false;}
    if (edit.kind === "break") {return true;}
    if (edit.kind === "fell") {return edit.height >= choppingBand.min && edit.height <= choppingBand.max;}
    // A check may pass any kind; the types only hold inside the page.
    return (edit.kind as string) === "cut" && edit.height >= stumpRange.min && edit.height <= stumpRange.max;
}

/** The log as a short text of characters an address leaves alone, empty without changes. */
export function encodeEdits(seed: number, edits: readonly Edit[]): string
{
    if (!edits.length) {return "";}
    const records = edits.map(edit =>
    {
        switch (edit.kind)
        {
            case "cut": return ["c", edit.target, Math.round(edit.height * 100), edit.side, edit.index].join("*");
            case "break": return ["b", edit.target, edit.side, edit.index, ...edit.lie ?? []].join("*");
            case "fell": return ["d", edit.target, Math.round(edit.height * 100), edit.side, edit.index, ...edit.lie ?? []].join("*");
            case "bend": return ["l", edit.target, edit.side, edit.index].join("*");
            case "notch": return ["n", edit.target, edit.index, ...edit.marks.flatMap(({ height, side, hits }) => [Math.round(height * 100), side, hits])].join("*");
            default: return ["x", edit.target, edit.index].join("*");
        }
    });
    return [placementVersion, seed, ...records].join(".");
}

/** Reads a log back, or says why it cannot be replayed on this seed. */
export function decodeEdits(code: string, seed: number): { edits: Edit[]; refused?: string }
{
    if (!code) {return { edits: [] };}
    const refuse = (refused: string) => ({ edits: [], refused });
    const [version, madeFor, ...records] = code.split(".");
    if (!whole(version) || !whole(madeFor)) {return refuse("the list of changes is damaged");}
    if (Number(version) !== placementVersion) {return refuse(`they were made in another version of the forest (${version}, now ${String(placementVersion)})`);}
    if (Number(madeFor) !== seed) {return refuse(`they were made in the forest of seed ${madeFor}, not ${String(seed)}`);}
    const edits: Edit[] = [];
    const targets = new Map<string, Edit["kind"]>();
    for (const record of records)
    {
        const edit = readRecord(record);
        // One damaged record leaves the rest in doubt too.
        const before = edit && targets.get(edit.target);
        if (!edit || before && (before !== "notch" || edit.kind === "notch") || edit.kind === "fell" && !before || edit.index <= (edits.at(-1)?.index ?? -1)) {return refuse("the list of changes is damaged");}
        targets.set(edit.target, edit.kind);
        edits.push(edit);
    }
    return { edits };
}

function whole(text: string | undefined): text is string
{
    return /^-?\d+$/.test(text ?? "");
}

function readRecord(record: string): Edit | undefined
{
    const [kind, target = "", ...fields] = record.split("*");
    if (!fields.every(whole)) {return undefined;}
    const numbers = fields.map(Number);
    const [a = -1, b = -1, c = -1] = numbers;
    let edit: Edit | undefined;
    if (kind === "c" && fields.length === 3) {edit = { kind: "cut", target, height: a / 100, side: b, index: c };}
    if (kind === "b" && fields.length === 2) {edit = { kind: "break", target, side: a, index: b };}
    if (kind === "b" && fields.length === 8) {edit = { kind: "break", target, side: a, index: b, lie: numbers.slice(2) as unknown as Lie };}
    if (kind === "d" && (fields.length === 3 || fields.length === 9))
    {
        edit = { kind: "fell", target, height: a / 100, side: b, index: c, ...fields.length === 9 && { lie: numbers.slice(3) as unknown as Lie } };
    }
    if (kind === "l" && fields.length === 2) {edit = { kind: "bend", target, side: a, index: b };}
    if (kind === "x" && fields.length === 1) {edit = { kind: "clear", target, index: a };}
    if (kind === "n" && fields.length % 3 === 1)
    {
        const marks = Array.from({ length: (fields.length - 1) / 3 }, (_, i) =>
        {
            const [height = 0, side = -1, hits = 0] = numbers.slice(3 * i + 1);
            return { height: height / 100, side, hits };
        });
        edit = { kind: "notch", target, index: a, marks };
    }
    return edit && valid(edit) ? edit : undefined;
}

/** Whether a thing no longer stands as it grew. A notched tree still does. */
export function gone(edit: Edit | undefined): boolean
{
    return !!edit && edit.kind !== "notch";
}

/** What tells a streamed tile's ids from the walk's and from other tiles': its place on the grid of tiles. */
export function tileSuffix(core: { x: number; z: number }, tile: Pick<Tile, "x" | "z">, span: number): string
{
    return "_" + Math.round((tile.x - core.x) / span) + "_" + Math.round((tile.z - core.z) / span);
}
