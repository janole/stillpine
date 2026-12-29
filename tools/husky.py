"""Original Stillpine model, rig, vertex paint and actions. FSL-1.1-ALv2, see LICENSE.
Rebuild from the repository root with Blender 5.2 --background --factory-startup --python tools/husky.py.
All design coordinates are in metres, y up, nose towards -z.
"""
import random
from pathlib import Path
from math import cos, hypot, pi, sin
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
random.seed(43)


def blender(p):
    x, y, z = p
    return (x, -z, y)


def clamp(t):
    return min(1, max(t, 0))


def mix(a, b, t):
    return tuple(x + clamp(t) * (y - x) for x, y in zip(a, b))


def weights(a, b, t):
    return {a: 1 - clamp(t), b: clamp(t)}


skeleton = bpy.data.armatures.new("Wheel dog")
rig = bpy.data.objects.new("Husky", skeleton)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")


def joint(name, p, parent=None):
    bone = skeleton.edit_bones.new(name)
    bone.head = blender(p)
    bone.tail = bone.head + Vector((0, 0, .05))
    if parent:
        bone.parent = skeleton.edit_bones[parent]


joint("Ribs", (0, .45, -.16))
joint("Hip", (0, .45, .2))
joint("Ruff", (0, .50, -.2), "Ribs")
joint("Head", (0, .645, -.326), "Ruff")
joint("Brush", (0, .517, .258), "Hip")
joint("Tip", (0, .558, .449), "Brush")
for i in range(4):
    x = .074 * (-1 if i % 2 == 0 else 1)
    for name, (y, z) in zip(("Upper", "Shin", "Hock", "Foot"),
                            [(.45, .195), (.306, .116), (.148, .257), (.037, .215)] if i >= 2 else
                            [(.436, -.214), (.286, -.158), (.11, -.212), (.037, -.225)]):
        joint(name + str(i), (x, y, z))
bpy.ops.object.mode_set(mode="OBJECT")

white, pearl, stone = (246, 241, 228), (198, 202, 202), (119, 130, 140)
slate, ink, black = (63, 73, 85), (31, 35, 44), (15, 13, 17)
verts, faces, paint, binding, texels = [], [], [], [], []


def point(p, c, w, uv):
    verts.append(blender(p))
    paint.append(tuple((min(255, n) / 255) ** 2.2 for n in c) + (1,))
    binding.append({w: 1} if isinstance(w, str) else w)
    texels.append(uv)
    return len(verts) - 1


def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    uv = mesh.uv_layers.new()
    for loop in mesh.loops:
        uv.data[loop.index].uv = texels[loop.vertex_index]
    colors = mesh.color_attributes.new(name="Coat", type="BYTE_COLOR", domain="POINT")
    for v, c in enumerate(paint):
        colors.data[v].color = c
        for bone, weight in binding[v].items():
            if weight > 0:
                group = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
                group.add([v], weight, "REPLACE")
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj.parent = rig
    obj.modifiers.new("Skin", "ARMATURE").object = rig
    for data in (verts, faces, paint, binding, texels):
        data.clear()


# Join rings along the body or down a leg. Duplicate only the UV seam.
def grid(rows, n, sample, reverse=False):
    for j in range(rows):
        for i in range(n + 1):
            k = sample(j, i / n)
            if i and j:
                face = (k - n - 2, k - n - 1, k, k - 1)
                faces.append(face[::-1] if reverse else face)


def loft(rows, shade, upright=False, n=20):
    def sample(j, t):
        x, y, z, width, depth = rows[j]
        angle = t * 2 * pi
        u, v = sin(angle), cos(angle)
        p = (x + width * u, y if upright else y + depth * v, z + depth * v if upright else z)
        c, w = shade(j, u, v, p)
        return point(p, c, w, (t * 3, j * .2))
    grid(len(rows), n, sample, True)


def oval(center, radius, colour, bone):
    x, y, z = center
    a, b, c = radius
    loft([(x, y, z + c * sin(k * pi / 8), a * cos(k * pi / 8), b * cos(k * pi / 8))
          for k in range(-4, 5)], lambda *_: (colour, bone), n=12)


# Withers, barrel, tucked flank and croup. The same sections and skin weights
# support the webbing. Sink the coat under each padded rail.
sections = [
    (-.319, .427, .006, .024), (-.30, .44, .065, .10), (-.265, .449, .098, .137),
    (-.22, .45, .115, .151), (-.16, .449, .12, .153), (-.10, .444, .116, .148),
    (-.04, .445, .11, .136), (.025, .452, .097, .119), (.093, .46, .089, .107),
    (.153, .46, .099, .111), (.202, .45, .108, .122), (.251, .447, .102, .11),
    (.288, .454, .074, .083), (.307, .47, .035, .043), (.313, .48, .002, .005),
]
rings = [mix(a, b, i / 4) for a, b in zip(sections, sections[1:]) for i in range(4)] + sections[-1:]


def rails(z):
    return ((z - .014) * 3.78, 1.69 - (z + .21) * 2.54)


def surface(j, a, height=0):
    z, y, width, depth = rings[j]
    d = min(abs(abs(a) - abs(r)) for r in rails(z))
    flatten = .007 * clamp(2 - 7 * d) if -.24 < z < .29 else 0
    lift = height - flatten
    x = (width + lift) * sin(a)
    w = weights("Ribs", "Hip", (z + .115) / .25)
    # A shoulder blade slides inside the mantle.
    blade = .24 * clamp(1 - abs(z + .19) * 10) * sin(a) ** 2
    if blade:
        w["Ribs"] -= blade
        w["Upper0" if x < 0 else "Upper1"] = blade
    return (x, y + (depth + lift) * cos(a), z), w


def saddle(j, t):
    a = (2 * t - 1) * pi
    p, w = surface(j, a)
    x, y, z = p
    shade = cos(a) + .09 * sin(35 * z + 4 * a) + random.uniform(-.11, .11)
    grey = mix(stone, ink, shade * .63 + .23 * cos(12 * a + z * 7))
    return point(p, mix(white, grey, (shade + .48) * 2.8), w, (6 * t, 3 * z - .48 * cos(a)))


grid(len(rings), 48, saddle, True)

# Neck and cheek ruff flare out towards the chest.
def mantle(j, u, v, p):
    grey = mix(stone, slate, .42 + .6 * v + .12 * sin(u * 18))
    return mix(white, grey, (v + .14 + .14 * sin(12 * u + j * .6)) * 2), weights("Head", "Ruff", (j - 1) / 4)


loft([(0, y, z, a, b) for y, z, a, b in [
    (.708, -.35, .038, .036), (.669, -.33, .083, .081), (.632, -.32, .096, .096),
    (.595, -.299, .108, .11), (.556, -.27, .12, .123), (.51, -.25, .127, .133),
    (.46, -.24, .12, .122), (.396, -.226, .094, .103), (.35, -.22, .03, .04),
]], mantle, True, 36)


def mask(j, u, v, p):
    x, y, z = p
    cap = v - .49 + .34 * clamp((z + .426) * 14) + .28 * clamp(1 - abs(x) * 42)
    brow = hypot((abs(x) - .042) / .026, (y - .692) / .013)
    grey = mix(slate, ink, .6 + .3 * cos(u * 13))
    c = mix(white, grey, cap * 7) if j > 5 else white
    if z < -.406:
        c = mix(c, white, 2 * (1.1 - brow))
    return c, "Head"


loft([(0, y, z, a, b) for z, y, a, b in [
    (-.548, .639, .018, .013), (-.532, .64, .034, .024), (-.509, .638, .04, .03),
    (-.485, .64, .043, .033), (-.463, .642, .046, .037), (-.449, .647, .055, .045),
    (-.434, .654, .068, .059), (-.423, .659, .079, .07), (-.405, .659, .09, .084),
    (-.379, .658, .096, .093), (-.352, .66, .095, .091), (-.323, .658, .084, .08),
    (-.29, .652, .063, .064), (-.261, .64, .01, .02),
]], mask, n=48)
oval((0, .652, -.543), (.029, .019, .018), ink, "Head")
oval((0, .609, -.494), (.039, .009, .051), black, "Head")
oval((0, .601, -.478), (.037, .014, .054), pearl, "Head")
for s in (-1, 1):
    oval((s * .014, .652, -.558), (.006, .005, .004), black, "Head")
    oval((s * .055, .669, -.434), (.023, .014, .014), ink, "Head")
    oval((s * .062, .67, -.443), (.011, .01, .007), (152, 196, 204), "Head")
    oval((s * .064, .67, -.449), (.006, .007, .003), black, "Head")
    oval((s * .068, .674, -.452), (.0025, .0025, .001), white, "Head")
    loft([(s * x, y, z, a, b) for x, y, z, a, b in [
        (.076, .817, -.35, .001, .002), (.076, .81, -.35, .009, .008),
        (.074, .782, -.348, .024, .023), (.068, .748, -.353, .035, .026),
        (.063, .715, -.358, .043, .033), (.06, .69, -.362, .035, .03),
    ]], lambda j, u, v, p: (mix(ink, stone, .19 * j) if v > -.35 or j < 2 else
                              mix(white, (163, 128, 119), -v * .94), "Head"), True)

# Bent stifle and hock, narrowing to the pastern. Independent leg bones allow
# the player to place a foot on a sloping trail after sampling the actions.
for i in range(4):
    x = .074 * (-1 if i % 2 == 0 else 1)
    rear = i >= 2
    upper, shin, hock, foot = [name + str(i) for name in ("Upper", "Shin", "Hock", "Foot")]
    rows = [
        (.544, .196, .008, .025), (.495, .202, .023, .06), (.448, .194, .047, .087),
        (.391, .175, .056, .092), (.341, .144, .053, .081), (.306, .116, .044, .059),
        (.274, .137, .036, .049), (.232, .186, .033, .045), (.186, .237, .024, .031),
        (.148, .257, .022, .028), (.117, .247, .018, .021), (.076, .23, .017, .019), (.034, .215, .021, .024),
    ] if rear else [
        (.553, -.177, .01, .024), (.506, -.19, .022, .051), (.436, -.214, .046, .066),
        (.38, -.201, .051, .067), (.33, -.172, .043, .056), (.286, -.158, .033, .042),
        (.257, -.168, .029, .033), (.204, -.187, .023, .026), (.149, -.206, .02, .022),
        (.11, -.212, .022, .024), (.087, -.215, .019, .02), (.058, -.22, .018, .019), (.033, -.225, .023, .022),
    ]

    def leg(j, u, v, p):
        w = weights("Hip" if rear else "Ribs", upper, (j / 3) ** 2) if j < 3 else (
            weights(upper, shin, (j - 4) / 2) if j < 8 else weights(shin, hock, (j - 8) / 2))
        shade = .89 - .156 * j + .19 * v + .07 * sin(8 * u)
        return mix(white, mix(stone, slate, shade), (shade - .15) * 2.3), w

    loft([(x, y, z, a, b) for y, z, a, b in rows], leg, True)
    z = .215 if rear else -.225
    oval((x, .028, z - .013), (.034, .027, .046), white, foot)
    oval((x, .006, z - .008), (.024, .006, .023), ink, foot)
    for k in range(-1, 2):
        toe = z - .046 + .008 * abs(k)
        oval((x + k * .019, .019, toe), (.015, .018, .023), white, foot)
        oval((x + k * .019, .005, toe), (.009, .005, .013), ink, foot)


def plume(j, u, v, p):
    return mix(white, mix(stone, slate, v), (v + .5) * 1.6 * clamp((9 - j) / 3)), weights("Brush", "Tip", (j - 3) / 3)


tail = [(.24, .52, .03), (.29, .53, .038), (.34, .545, .044), (.39, .557, .052),
        (.45, .558, .056), (.50, .55, .058), (.55, .532, .054), (.59, .51, .044),
        (.626, .49, .03), (.65, .471, .016), (.665, .461, .002)]
loft([(0, y, z, r * .87, r) for z, y, r in tail], plume, n=24)
finish("Fleece")

# Webbing and binding at the edges share their weights with the coat.
def strap(j, t, sign, rail):
    a = sign * rails(rings[j][0])[rail] + (t - .5) * .269
    p, w = surface(j, a, .009 + .003 * rail)
    c = ink if t in (0, 1) else ((255, 188, 94) if t in (.25, .75) else (219, 52, 18))
    return point(p, c, w, (t, j / 4))


for sign in (-1, 1):
    for rail in range(2):
        grid(37, 8, lambda j, t: strap(j + 12, t, sign, rail), True)

    # Collar follows the breast from the pad at the withers to the low strap.
    yoke = [(0, .621, -.168), (.076, .598, -.172), (.104, .555, -.191),
            (.122, .513, -.197), (.13, .466, -.214), (.128, .427, -.239),
            (.104, .401, -.288), (.066, .39, -.319), (0, .382, -.338)]

    def collar(j, t):
        x, y, z = yoke[j]
        p = (sign * x, y - max(0, j - 4) * .008 * (t - .5), z + .04 * (t - .5))
        c = ink if t in (0, 1) else ((255, 188, 94) if t in (.25, .75) else (219, 52, 18))
        return point(p, c, "Ribs", (t, j / 4))
    grid(len(yoke), 8, collar, sign < 0)
    # Reinforced joins turn the side rails into the collar.
    def join(j, t):
        p, w = surface(13, sign * rails(rings[13][0])[1] + (t - .5) * .269, .012)
        q = (sign * .131, .456 - .039 * (t - .5), -.221)
        return point(mix(p, q, j / 3), ink if t in (0, 1) else (219, 52, 18),
                     {k: v * (1 - j / 3) + (j / 3 if k == "Ribs" else 0) for k, v in w.items()}, (t, j))
    grid(4, 6, join, True)

    # Rear straps gather at a single attachment beside the tail.
    def gather(j, t):
        p, w = surface(48, sign * rails(rings[48][0])[rail] + (t - .5) * .269, .011)
        return point(mix(p, (0, .499 + .024 * (t - .5), .352), j / 4),
                     ink if t in (0, 1) else (233, 68, 23), "Hip", (t, j))
    for rail in range(2):
        grid(5, 6, gather, True)
oval((0, .499, .352), (.013, .014, .014), ink, "Hip")
finish("Harness")

# Small tapered locks, with their roots inside the contour. UVs follow the hair.
def lock(p, direction, width, c, w):
    start = Vector(p)
    end = start + Vector(direction)
    a = point(start - width, c, w, (0, 0))
    b = point(start + width, c, w, (1, 0))
    tip = point(end, mix(c, white, .26), w, (.5, 1))
    faces.append((a, b, tip))


for s in (-1, 1):
    for _ in range(90):
        j = random.randint(1, 7)
        z, y, r = tail[j]
        a = random.uniform(-2.6, 2.6)
        c, w = plume(j, sin(a), cos(a), None)
        lock((s * r * .81 * sin(a), y + r * .95 * cos(a), z),
             (s * .014 * sin(a), .016 * cos(a) - .011, random.uniform(.027, .059)),
             Vector((.005 * cos(a), -.005 * s * sin(a), 0)), c, w)
    for _ in range(110):
        j = random.randint(14, 43)
        a = s * random.uniform(1.85, 2.52)
        p, w = surface(j, a, -.003)
        lock(p, (s * .009, -.021, random.uniform(.017, .044)), Vector((0, .008, .004)), pearl, w)
    for _ in range(95):
        h = random.uniform(.46, .62)
        a = random.uniform(-.85, .72)
        lock((s * (.119 - .14 * (h - .48)) * cos(a), h, -.25 - .45 * (h - .48) + .106 * sin(a)),
             (s * random.uniform(.006, .016), -.032, .022), Vector((0, .003, .005)),
             mix(white, slate, (a + .2) * 1.4), "Ruff")
finish("Tufts")

# The local y axis runs up the bone. The independent shoulder and hip
# oscillations drive the leg sockets, with the feet solved on the trail.
def key(name, frame, location, angles):
    bone = rig.pose.bones[name]
    bone.rotation_mode = "XYZ"
    bone.location = location
    bone.rotation_euler = angles
    for path in ("location", "rotation_euler"):
        bone.keyframe_insert(data_path=path, frame=frame)


rig.animation_data_create()
for action in ("Glance", "Stride"):
    rig.animation_data.action = bpy.data.actions.new(action)
    rig.animation_data.action.use_fake_user = True
    if action == "Glance":
        for frame, turn, lift in [(0, 0, 0), (5, .24, .08), (11, .86, .13), (15, 1, .16),
                                  (24, .98, .21), (30, .82, .15), (39, .15, .07), (44, 0, 0)]:
            key("Ruff", frame, (.034 * turn, .029 * turn, 0), (lift, -.98 * turn, -.25 * turn))
            key("Head", frame, (0, 0, 0), (lift * .7, -1.76 * turn, .12 * turn))
    else:
        for frame in range(0, 25, 3):
            a = frame * pi / 12
            key("Hip", frame, (-.016 * cos(a), -.027 * cos(a), .035 * sin(a)), (.11 * sin(a), .06 * cos(a), .053 * sin(a)))
            key("Ribs", frame, (.012 * cos(a), .031 * cos(a), -.03 * sin(a)), (-.11 * sin(a), -.05 * cos(a), -.055 * sin(a)))
            key("Brush", frame, (0, 0, 0), (-.18 + .16 * cos(a), .16 * sin(a), 0))
            key("Tip", frame, (0, 0, 0), (.19 * sin(a), -.14 * cos(a), 0))
    rig.animation_data.action = None
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()

bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parents[1] / "public" / "husky.glb"),
    export_format="GLB", export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True,
    export_animation_mode="ACTIONS", export_anim_single_armature=True, export_force_sampling=False,
    export_copyright="Stillpine contributors, FSL-1.1-ALv2",
)
