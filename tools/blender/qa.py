# QA pass on the exported vehicles: imports each GLB, reports size / triangles / materials / mesh
# defects, and renders review angles (hero 3/4, side profile, top, front).
#   Blender -b --factory-startup -P tools/blender/qa.py -- <glb dir> <out dir> [names]
import bpy, bmesh, math, os, sys, json
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = os.path.abspath(argv[0]), os.path.abspath(argv[1])
NAMES = (argv[2] if len(argv) > 2 else 'airliner,sedan,van,scooter,ferry,hiker').split(',')
os.makedirs(OUT, exist_ok=True)


def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def setup():
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = eng; break
        except TypeError:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 1000, 750
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (*lin('#9fb3c8'), 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2; sun.data.angle = math.radians(6)
    sun.rotation_euler = (math.radians(38), math.radians(-18), math.radians(-35))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    return cam


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def bounds():
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for ob in meshes():
        for c in ob.bound_box:
            w = ob.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def shoot(cam, path, az, el, ortho=False):
    lo, hi = bounds(); ctr = (lo + hi) / 2; R = (hi - lo).length / 2
    a, e = math.radians(az), math.radians(el)
    d = R * 3.2
    cam.location = ctr + Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e))) * d
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = d * 4
    if ortho:
        cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(hi.x - lo.x, hi.y - lo.y, (hi.z - lo.z) * 1.33) * 1.1
    else:
        cam.data.type = 'PERSP'; cam.data.lens = 50
        cam.location = ctr + (cam.location - ctr).normalized() * (R / math.sin(math.atan(13.5 / 50)) * 1.05)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


report = {}
for name in NAMES:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + '.glb'))
    tris = mats = 0; matset = set()
    nonman = loose = degen = 0
    for ob in meshes():
        me = ob.data
        me.calc_loop_triangles(); tris += len(me.loop_triangles)
        for m in me.materials:
            if m: matset.add(m.name)
        bm = bmesh.new(); bm.from_mesh(me)
        nonman += sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        loose += sum(1 for v in bm.verts if not v.link_faces)
        degen += sum(1 for f in bm.faces if f.calc_area() < 1e-10)
        bm.free()
    lo, hi = bounds()
    report[name] = {
        'size_m': [round(hi[i] - lo[i], 2) for i in range(3)],
        'min': [round(v, 2) for v in lo], 'max': [round(v, 2) for v in hi],
        'tris': tris, 'materials': len(matset), 'objects': len(meshes()),
        'nonmanifold_edges': nonman, 'loose_verts': loose, 'degenerate_faces': degen,
        'kb': round(os.path.getsize(os.path.join(SRC, name + '.glb')) / 1024),
    }
    cam = setup()
    for v, (az, el, ortho) in {'hero': (35, 24, False), 'side': (90, 0, True), 'top': (0, 90, True), 'front': (0, 8, False)}.items():
        if v == 'top':  # straight down, nose to the right
            lo, hi = bounds(); ctr = (lo + hi) / 2
            cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(hi.x - lo.x, (hi.y - lo.y) * 1.33) * 1.1
            cam.location = ctr + Vector((0, 0, (hi - lo).length * 2)); cam.rotation_euler = (0, 0, 0)
            cam.data.clip_end = (hi - lo).length * 6
            bpy.context.scene.render.filepath = os.path.join(OUT, '%s_%s.png' % (name, v))
            bpy.ops.render.render(write_still=True)
        else:
            shoot(cam, os.path.join(OUT, '%s_%s.png' % (name, v)), az, el, ortho)
print('QAREPORT ' + json.dumps(report))
