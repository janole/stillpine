import type { BufferGeometry, MeshStandardNodeMaterial, Node, PerspectiveCamera, Scene, UniformNode } from "three/webgpu";

import type { AxeFrame } from "./axe.ts";
import type { Curve } from "./bow.ts";
import type { Conditions } from "./conditions.ts";
import type { DrivingFrame, VehicleStep } from "./driving.ts";
import type { Edits } from "./edits.ts";
import type { FellingFrame } from "./felling.ts";
import type { ForestSolid } from "./forest-solids.ts";
import type { Board } from "./fx.ts";
import type { GroundPoint } from "./ground-grid.ts";
import type { ImpactFrame } from "./impacts.ts";
import type { LakeLayer } from "./lake-stream.ts";
import type { createPalette } from "./palette.ts";
import type { Weather } from "./precipitation.ts";
import type { RaceCourse } from "./race-course.ts";
import type { TeamDog } from "./race-husky.ts";
import type { RaceFrame } from "./race-team-layer.ts";
import type { Look, View } from "./renderer.ts";
import type { ViewName } from "./route.ts";
import type { Scans } from "./scans.ts";
import type { Settings } from "./settings.ts";
import type { TeamState } from "./sled-team.ts";
import type { Pawfall } from "./snow-spray.ts";
import type { TileCover, TileLayer } from "./stream.ts";
import type { Terrain } from "./terrain.ts";
import type { Footfall } from "./traces.ts";
import type { TreeSpot } from "./tree-placement.ts";
import type { SnowLeft } from "./vehicle-snow.ts";
import type { DirtCheck } from "./wagon-dirt.ts";
import type { GlassState } from "./wagon-glass.ts";
import type { Pose } from "./walker.ts";
import type { SurfaceLevel } from "./wet-surfaces.ts";
import type { WorldTerrain } from "./world.ts";

// The one seam every feature enters the scene through. A feature module exports a `Layer`; main.ts
// lists them in one place, so replacing a feature means pointing its entry at another module that
// honours the same contract, and `?off=` / `?on=` switch layers by name for comparisons.

/** Ground channels shared by the resident mesh and its dense copy. */
export interface GroundChannels
{
    colorNode: Node<"vec3">;
    roughnessNode: Node<"float"> | null;
    normalNode: Node<"vec3"> | null;
}

/** Changes the finished ground, whichever scans or dense copy it wears. */
export type GroundFinish = (base: GroundChannels, position?: Node<"vec3">) => GroundChannels & { positionNode: Node<"vec3"> };

/** The treatments of the finished ground, in the order they apply. */
export const groundFinishes = ["wetness", "puddles", "distance", "snow"] as const;

/** What a layer is built from: the scene, the shared world data and the address settings. */
export interface LayerContext
{
    scene: Scene;
    camera: PerspectiveCamera;
    /** Sets the image's tone mapping and exposure; only the light layer is expected to call it. */
    setLook: (look: Look) => void;
    addMirror: View["addMirror"];
    /** Draws into a small texture before every frame; only the light layer is expected to call it. */
    addScreenPass: View["addScreenPass"];
    addLighting: View["addLighting"];
    addMap: View["addMap"];
    /** Frees a material that a preparation in the background may still be compiling. */
    release: View["release"];
    /** The lighting condition with its sky and haze or mist. What depends on it belongs in `watch`. */
    conditions: Conditions;
    /** What falls from the sky and how hard, whatever the light. `weather.rain()` and `weather.snow()` are 0 while none falls. */
    weather: Weather;
    /** How wet the open ground is, whether or not it rains now. */
    wetness: SurfaceLevel;
    /** How much snow lies on open ground, whether or not it snows now. */
    snowCover: SurfaceLevel;
    sceneCopy: View["sceneCopy"];
    scans?: Scans["sets"];
    terrain: WorldTerrain;
    /** Metres below the nearest lake's mean level, negative above it. `ground` stays dry in hollows away from the lake. */
    waterDepth: { any: Node<"float">; ground: Node<"float"> };
    waterLevel: Node<"float">;
    /** How far the drawn lake has taken over from the still water of a long view, from 0 to 1. The lake layer sets it. */
    lakeShown: UniformNode<"float", number>;
    /** Base material supplied by the ground layer for subsequent surface treatments. */
    ground?: {
        material: MeshStandardNodeMaterial & GroundChannels;
        /** Coverage at the broken gravel edge, absent with the road disabled. */
        roadCover?: Node<"float">;
        /** Filtered litter strokes for sheltered deposits along the bank. */
        needles?: Node<"float">;
        /** How much of the ground a lake's bank covers. The colour works it out first. */
        bank?: Node<"float">;
        /** The light and dark of the smallest tufts, about one half. */
        grain?: Node<"float">;
        /** Extend the resident ground, supplying zeros on the coarser streamed tiles. */
        addField: (name: string, values: Float32Array, size: number) => void;
        /** The gravel's own brightness from 0 to 1, whose dark gaps lie lowest; absent with the road disabled. */
        chips?: Node<"float">;
        /** Sets or removes one treatment. Call it once every layer that dresses the ground is built. */
        treat: (name: typeof groundFinishes[number], finish: GroundFinish | undefined, addedField?: boolean) => void;
        /** All treatments in force as one, for whoever switches scans or rebuilds the dense copy. */
        finish?: GroundFinish;
        refresh?: (addedField: boolean) => void;
        geometry: BufferGeometry;
        /** Gives the resident ground its `lane` attribute, which streamed tiles bring along: metres across the road from between the wheel tracks, metres along it, and the crowns' shelter from the rain. False if it was there. */
        addLanes: () => boolean;
        meshHeight: (x: number, z: number) => number;
        /** The drawn triangle at a point, on the walk or a streamed tile, or nothing while no ground is loaded there. */
        drawn: (x: number, z: number) => GroundPoint & { geometry: BufferGeometry } | undefined;
    };
    /** Fraction of sky blocked by nearby emergent plants along the reflected ray. */
    reedCover?: (ray: Node<"vec3">) => Node<"float">;
    /** Floating foliage evaluated on the water mesh, including a soft ripple mask. */
    pads?: { colour: Node<"vec3">; coverage: Node<"float">; shelter: Node<"float"> };
    /** How many wood chips are drawn, for the checks. */
    chips?: () => { lying: number; flying: number };
    /** The mixed plants drawn, for the checks. */
    plants?: () => { near: number; far: number; deadwood: number; tiles: number; waiting: number; buildMs: number };
    /** The pieces in the air that the wheels threw and all those thrown since the last reset, for the checks. */
    spray?: () => { flecks: number; clouds: number; thrown: number };
    /** The drops on the 4×4's windscreen, left and right window, how many of them run, and the wipers, for the sound and the checks. */
    glass?: () => GlassState;
    /** How many marks the snow holds and how much it has healed since the first, for the checks. */
    tracks?: () => { marks: number; healed: number };
    /** What the wind of driving has left of the snow on the 4×4, from the vehicle layer. */
    vehicleSnow?: () => SnowLeft;
    /** The dirt on the 4×4, for the checks. */
    vehicleDirt?: DirtCheck;
    /** Where the coarse landscape of a long view is, and how often it moved, for the checks. */
    vista?: () => { steps: number; jumps: number; failed: boolean; middle?: { x: number; z: number } };
    /** Called at every physics step while driving. Add to it while the layers are built. */
    vehicleSteps: ((step: VehicleStep) => void)[];
    /** Called with every foot the walker sets down. Add to it while the layers are built. */
    footfalls: ((foot: Footfall) => void)[];
    /** Called when R starts the scene over. Add to it while the layers are built. */
    resets: (() => void)[];
    views: Record<ViewName, Pose>;
    /** The race course, in the race or with `?on=course`. */
    course?: RaceCourse;
    /** Height of the packed triangle near a given course distance. */
    trailHeight?: (x: number, z: number, near: number) => number;
    /** What makes the race's dogs on a ground, the share of their fur asked for, and how many strands the last frame drew. */
    huskies?: { make: (ground: (x: number, z: number) => number) => TeamDog[]; fur: number; strands: number };
    /** What the dogs' paws did since the last frame. The team layer fills it in. */
    pawfalls?: readonly Pawfall[];
    /** The snow in the air behind the team and all thrown since the start, for the checks. */
    powder?: () => { grains: number; puffs: number; thrown: number };
    /** Called at every step of the sled team, with the run it belongs to. Add to it while the layers are built. */
    teamSteps: ((team: TeamState, attempt: number) => void)[];
    /** Tree footprints shared by everything that must agree with the stand. */
    trees: readonly TreeSpot[];
    /** How the drawn trunks curve, by tree, for the colliders of a felled one. The layer that draws them fills it in. */
    curves: Map<string, Curve>;
    settings: Settings;
    /** The technique switchboard: which option each technique draws and its band edges. */
    fx: Board;
    palette: ReturnType<typeof createPalette>;
    /** What was changed in the seeded world. Offer what can change, and redraw it in `watch`. */
    edits: Edits;
    /** Colliders a layer adds for what it draws, as seeded; the change log is applied to them later. The physics world is built from them after every layer. */
    solids: ForestSolid[];
    /** Renderers attached at the horizon and at the shorter undergrowth distance. */
    tiles: TileLayer[];
    cover: TileCover[];
    /** Draw the lake that is loaded. */
    lakes: LakeLayer[];
}

/** What a running layer sees each frame. */
export interface LayerFrame
{
    vehicle?: DrivingFrame;
    /** Young trees giving way to the 4×4, while there is one. */
    impacts?: ImpactFrame;
    /** Trees the axe brought down that are still falling. */
    felling?: FellingFrame;
    /** The axe, while it is out. */
    axe?: AxeFrame;
    /** The sled team, in the race. */
    race?: RaceFrame;
    /** The camera's eye position in metres. */
    eye: readonly [number, number, number];
    /** The scene clock in seconds. */
    time: number;
}

/** Called before every frame is drawn. */
export type LayerUpdate = (frame: LayerFrame) => void;

/** One replaceable feature of the scene. */
export interface Layer
{
    /** The name `?off=` and `?on=` use. */
    name: string;
    /** Left out unless `?on=` names it, for calibration and debug layers. */
    optIn?: boolean;
    /** Left out of a world without trees. */
    needsTrees?: boolean;
    /** Left out of a world whose trees close in the view. */
    needsOpenCountry?: boolean;
    /** Builds the layer into the scene and returns what must run every frame, if anything. */
    add: (context: LayerContext) => LayerUpdate | undefined;
}

/** The layers that the `on` and `off` lists and the world leave in, in their listed order. */
export function activeLayers(layers: readonly Layer[], settings: Pick<Settings, "on" | "off">, { wooded }: Pick<Terrain, "wooded">): Layer[]
{
    return layers.filter(layer => !settings.off.includes(layer.name) && (!layer.optIn || settings.on.includes(layer.name)) && (wooded ? !layer.needsOpenCountry : !layer.needsTrees));
}
