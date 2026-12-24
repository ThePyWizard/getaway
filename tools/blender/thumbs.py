# Transparent picker tiles for the transport menu: imports each GLB and renders a 3/4 front view.
#   Blender -b --factory-startup -P tools/blender/thumbs.py -- <glb dir> <out dir> [names]
# Then convert the PNGs to assets/vehicles/<name>.webp (see README).
import bpy, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = os.path.abspath(argv[0]), os.path.abspath(argv[1])
NAMES = argv[2].split(',') if len(argv) > 2 else sorted(f[:-4] for f in os.listdir(SRC) if f.endswith('.glb'))
os.makedirs(OUT, exist_ok=True)

for name in NAMES:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = eng; break
        except TypeError:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 400, 300
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.6, 0.68, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.4; sun.data.angle = math.radians(8)
    sun.rotation_euler = (math.radians(38), math.radians(-18), math.radians(-35))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + '.glb'))
    obs = [o for o in sc.objects if o.type == 'MESH']
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for ob in obs:
        for c in ob.bound_box:
            p = ob.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    ctr, R = (lo + hi) / 2, (hi - lo).length / 2
    a, e = math.radians(35), math.radians(24)
    cam.data.lens = 50
    d = R / math.sin(math.atan(12.5 / cam.data.lens)) * 0.84
    cam.location = ctr + Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e))) * d
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = d * 4
    sc.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
