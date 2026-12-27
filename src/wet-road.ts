import { attribute, cameraPosition, float, Fn, If, mix, positionLocal, positionWorld, reflect, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import type { Frustum, Group, Material } from "three/webgpu";
import { Box3, BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial, Sphere, Vector3 } from "three/webgpu";

import { discard } from "./instances.ts";
import type { LayerContext } from "./layer.ts";
import { modeMaterials } from "./mode-materials.ts";
import type { Mirror, SceneCopy } from "./renderer.ts";
import { reflected, trace } from "./road-reflections.ts";
import type { Air } from "./sky.ts";
import { dropRings, standingWater } from "./standing-water.ts";
import { groundWetness } from "./wet-ground.ts";

// What a wet road reflects, as a film over the drawn ground: its own triangles again, on the walk and
// on every streamed tile, so nothing needs to be laid out and nothing floats. Standing water mirrors
// sharply, damp gravel only as a blurred sheen. The film is a mesh of its own because the mirror's
// camera must not see what reads the mirror. The reflection is looked up by direction, so one mirror
// at the road's height near the eye serves the whole stretch in view, up and down its grades.

/** How far the wet road mirrors, as a multiple of where single pools fade out: its strips lead the eye down the road. */
const stretch = 2.6;
/** Metres of road that share one draw on the walk. */
const chunk = 17;
/** Metres ahead of the eye at which the mirror takes the road's height. */
const ahead = 6;

/** The ground's triangles on the road, in chunks that share its vertices. */
function roadChunks(ground: BufferGeometry): BufferGeometry[]
{
    const { index } = ground;
    const surface = ground.getAttribute("surface");
    const position = ground.getAttribute("position");
    const chunks = new Map<string, number[]>();
    for (let i = 0; index && i < index.count; i += 3)
    {
        const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        if (corners.every(k => surface.getX(k) > -0.1)) {continue;}
        const first = corners[0] ?? 0;
        const key = Math.floor(position.getX(first) / chunk) + "," + Math.floor(position.getZ(first) / chunk);
        const triangles = chunks.get(key);
        if (triangles) {triangles.push(...corners);}
        else {chunks.set(key, corners);}
    }
    return [...chunks.values()].map(triangles =>
    {
        const part = new BufferGeometry();
        for (const name of ["position", "surface", "lane", "poolBed"]) {part.setAttribute(name, ground.getAttribute(name));}
        part.setIndex(new BufferAttribute(new Uint32Array(triangles), 1));
        const box = new Box3();
        const point = new Vector3();
        for (const k of triangles) {box.expandByPoint(point.fromBufferAttribute(position, k));}
        part.boundingSphere = box.getBoundingSphere(new Sphere());
        return part;
    });
}

/** Keeps track of the drawn ground: the walk and the tiles streamed in now. */
export function groundPieces({ ground, tiles }: Pick<LayerContext, "ground" | "tiles">)
{
    const live = new Set<BufferGeometry>();
    const listeners: { added: (piece: BufferGeometry) => void; removed: (piece: BufferGeometry) => void }[] = [];
    if (ground) {live.add(ground.geometry);}
    tiles.push(({ tile, grid }) =>
    {
        const piece = grid && ground?.drawn(tile.x + 1, tile.z + 1)?.geometry;
        if (!piece) {return undefined;}
        live.add(piece);
        for (const { added } of listeners) {added(piece);}
        return () =>
        {
            live.delete(piece);
            for (const { removed } of listeners) {removed(piece);}
        };
    });
    return {
        /** Calls back for every piece now and later, and before one goes. */
        watch: (added: (piece: BufferGeometry) => void, removed: (piece: BufferGeometry) => void): void =>
        {
            listeners.push({ added, removed });
            for (const piece of live) {added(piece);}
        },
    };
}

/** Where the film goes: the group its mirror leaves out, that mirror, and the screen's copy. */
interface Reflectors
{
    surfaces: Group;
    mirror: Mirror | undefined;
    screen: SceneCopy | undefined;
}

/** Adds the film to `surfaces`. It is laid when the ground first gets wet. */
export function wetRoad(context: LayerContext, pieces: ReturnType<typeof groundPieces>, { surfaces, mirror, screen }: Reflectors)
{
    const { ground, terrain, camera, conditions, weather, wetness } = context;
    const clock = uniform(0);
    const rain = uniform(0);
    const reach = uniform(1);
    const positionNode = positionLocal.add(vec3(0, attribute("poolBed", "vec2").x, 0));
    let mode = "off";
    const shade = (air: Air, option: string) => Fn(() =>
    {
        const incident = positionWorld.sub(cameraPosition).toVar();
        const distance = incident.length().toVar();
        const pooled = standingWater(context).toVar();
        const wet = smoothstep(0.35, 1, groundWetness(wetness.node)).mul(smoothstep(-0.5, 0.1, attribute("surface", "vec4").x).oneMinus());
        const rings = dropRings(clock, rain).mul(pooled);
        const ray = reflect(incident.normalize(), vec3(rings.x, 1, rings.y).normalize()).toVar();
        const grazing = ray.y.clamp().oneMinus().pow(5).toVar();
        const sharp = grazing.mul(0.82).add(0.18);
        // Rough stone spreads the light, so little of it comes back towards the eye.
        const sheen = grazing.mul(0.3).mul(ground?.chips ?? float(0.5)).mul(wet);
        const amount = mix(sheen, sharp, pooled).mul(smoothstep(reach.mul(0.55), reach, distance).oneMinus()).toVar();
        const colour = vec3(0).toVar();
        if (option === "planar" && mirror) {colour.assign(reflected(mirror, ray, mix(float(4.5), float(0.4), pooled)));}
        else {colour.assign(air.skyColour(ray));}
        if (option === "ssr" && screen)
        {
            const hit = vec3(0).toVar();
            If(distance.lessThan(reach.div(stretch)).and(pooled.greaterThan(0.05)), () => { hit.assign(trace(screen, ray)); });
            colour.assign(mix(colour, screen.colour(hit.xy).bent, hit.z));
        }
        return vec4(colour, amount);
    })();

    const materialFor = modeMaterials(conditions, (option, { air }) => Object.assign(
        new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
        { colorNode: shade(air, option), positionNode },
    ));
    const films = new Map<BufferGeometry, Mesh<BufferGeometry, Material>[]>();
    const lay = (): void =>
    {
        pieces.watch(piece =>
        {
            films.set(piece, roadChunks(piece).map(part =>
            {
                const film = new Mesh<BufferGeometry, Material>(part, materialFor(mode));
                film.visible = false;
                surfaces.add(film);
                return film;
            }));
        }, piece =>
        {
            for (const film of films.get(piece) ?? [])
            {
                surfaces.remove(film);
                discard(film);
            }
            films.delete(piece);
        });
    };
    let laid = false;
    const refresh = (): void =>
    {
        if (!laid || mode === "off") {return;}
        for (const film of [...films.values()].flat()) {film.material = materialFor(mode);}
    };
    conditions.watch(refresh);

    const forward = new Vector3();
    const region = new Box3();
    /** The mirror's height and where the road can be seen, if there is one within reach. */
    const place = (far: number): boolean =>
    {
        if (!mirror || !ground) {return false;}
        const { x, y, z } = camera.position;
        camera.getWorldDirection(forward);
        const flat = Math.max(0.01, Math.hypot(forward.x, forward.z));
        const road = terrain.roadAt(x + forward.x / flat * ahead, z + forward.z / flat * ahead);
        const level = terrain.height(road.x, road.z) - 0.03;
        if (Math.hypot(road.x - x, road.z - z) > far || level > y - 0.1) {return false;}
        mirror.level = level;
        region.min.set(road.x - far, level - 2, road.z - far);
        region.max.set(road.x + far, level + 2, road.z + far);
        mirror.regions = [region];
        return true;
    };
    return {
        choose: (option: string): void =>
        {
            mode = option;
            refresh();
        },
        /** Shows the film near the eye; true if the mirror now follows the road. */
        update: (time: number, far: number, frustum: Frustum): boolean =>
        {
            const wet = wetness.level() > 0;
            if (wet && !laid)
            {
                laid = true;
                lay();
                refresh();
            }
            clock.value = time % 3600;
            rain.value = weather.rain();
            reach.value = far * stretch;
            let any = false;
            for (const film of [...films.values()].flat())
            {
                const { boundingSphere: sphere } = film.geometry;
                film.visible = wet && !!sphere && sphere.distanceToPoint(camera.position) < reach.value;
                any ||= film.visible && !!sphere && frustum.intersectsSphere(sphere);
            }
            return any && mode === "planar" && place(reach.value);
        },
    };
}
