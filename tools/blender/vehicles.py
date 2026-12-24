# Builds Getaway's 3D vehicles in Blender, renders review images and exports GLB.
# Run headless:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/vehicles.py -- <outdir> airliner,sedan,ferry
# Model space: real-world metres, +X forward, +Y left, +Z up, origin on the ground at the middle.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'out')
WHICH = (argv[1] if len(argv) > 1 else 'airliner,sedan,ferry').split(',')
VIEWS = (argv[2] if len(argv) > 2 else 'hero,top').split(',')
os.makedirs(OUT, exist_ok=True)


# ---------------------------------------------------------------- helpers
def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def mat(name, hexcol, rough=0.4, metal=0.0, emit=0.0, coat=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat and 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.08
    if emit:
        b.inputs['Emission Color'].default_value = (*lin(hexcol), 1)
        b.inputs['Emission Strength'].default_value = emit
    return m


def new_obj(name, bm, mats, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    return ob


def assign(ob, fn):
    """fn(center, normal) -> material index"""
    for p in ob.data.polygons:
        p.material_index = fn(p.center, p.normal)


def subsurf(ob, lv=2):
    m = ob.modifiers.new('ss', 'SUBSURF')
    m.levels = m.render_levels = lv
    return ob


def bevel(ob, w, seg=3):
    m = ob.modifiers.new('bv', 'BEVEL')
    m.width = w
    m.segments = seg
    m.limit_method = 'ANGLE'
    m.harden_normals = False
    return ob


def loft(name, rings, mats, cap=True, smooth=True):
    """rings: list of equal-length lists of 3D points; consecutive rings are bridged."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            bm.faces.new((vs[i][j], vs[i][k], vs[i + 1][k], vs[i + 1][j]))
    if cap:
        bm.faces.new(vs[0])
        bm.faces.new(vs[-1][::-1])
    return new_obj(name, bm, mats, smooth)


def sring(x, w, zb, zt, n=20, p=4.0, taper=0.0, cy=0.0):
    """Superellipse cross-section in the Y-Z plane at x. taper narrows the top (tumblehome)."""
    cz, h = (zb + zt) / 2, (zt - zb) / 2
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        y = w * math.copysign(abs(c) ** (2 / p), c)
        z = h * math.copysign(abs(s) ** (2 / p), s)
        y *= 1 - taper * (z / h + 1) / 2 if h > 0 else 1
        pts.append((x, cy + y, cz + z))
    return pts


def resample(prof, steps=3):
    """Insert smooth (Catmull-Rom) samples between profile rows (tuples of numbers)."""
    out = []
    for i in range(len(prof) - 1):
        p0, p1, p2, p3 = prof[max(i - 1, 0)], prof[i], prof[i + 1], prof[min(i + 2, len(prof) - 1)]
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3)
                             for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(prof[-1])
    return out


def box(name, c, s, m, bev=0.0, seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0] + c[0], v.co.y * s[1] + c[1], v.co.z * s[2] + c[2]))
    ob = new_obj(name, bm, [m], smooth=False)
    if bev:
        bevel(ob, bev, seg)
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.shade_smooth()
        ob.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    return ob


def cyl(name, c, r, depth, m, axis='Y', seg=32, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    rot = {'X': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'Y': Matrix.Rotation(math.pi / 2, 4, 'X'), 'Z': Matrix.Identity(4)}[axis]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ rot, verts=bm.verts)
    return new_obj(name, bm, [m])


def airfoil(xle, chord, y, z, t, n=9):
    """Symmetric NACA section in the X-Z plane at span position y (leading edge at xle, trailing toward -X)."""
    xs = [(1 - math.cos(math.pi * i / (n - 1))) / 2 for i in range(n)]
    yt = lambda u: 5 * t * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4)
    up = [(xle - u * chord, y, z + yt(u) * chord) for u in xs]
    lo = [(xle - u * chord, y, z - yt(u) * chord) for u in xs[1:-1]][::-1]
    return up + lo


def fin_foil(xle, chord, y, z, t, n=9):
    """Same section, but lying in the X-Y plane (for a vertical fin), at height z."""
    return [(x, y + (zz - z), z) for (x, _, zz) in airfoil(xle, chord, 0, z, t, n)]


def mirror_y(rings):
    return [[(x, -y, z) for (x, y, z) in r] for r in rings]


# ---------------------------------------------------------------- vehicles
def flat_caps(ob):
    """Loft caps (last two faces) shade flat, so slab edges stay crisp."""
    ps = ob.data.polygons
    ps[-1].use_smooth = ps[-2].use_smooth = False


def slab(name, x, L, B, z0, h, m, p=5.0, n=32, front=1.0):
    """Rounded-rectangle deck in plan (superellipse), straight walls. front<1 makes the bow end blunter/rounder."""
    ring = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        xx = (L / 2) * math.copysign(abs(c) ** (2 / (p * (front if c > 0 else 1))), c)
        yy = (B / 2) * math.copysign(abs(s) ** (2 / p), s)
        ring.append((x + xx, yy))
    ob = loft(name, [[(a, b, z0) for a, b in ring], [(a, b, z0 + h) for a, b in ring]], [m])
    flat_caps(ob)
    return ob


def airliner():
    paint = mat('paint', '#f6f8fb', 0.22, coat=0.6)
    accent = mat('accent', '#1557FF', 0.28, coat=0.5)
    glass = mat('glass', '#141c28', 0.06, 0.2)
    metal = mat('metal', '#c3c9d2', 0.28, 0.75)
    grey = mat('wing', '#dde2e8', 0.32)
    dark = mat('dark', '#23272e', 0.45)

    prof = [(18.7, 0.06, 0.05), (18.45, 0.6, 0.02), (17.9, 1.2, -0.04), (17.0, 1.68, -0.03), (15.7, 1.98, 0), (14.0, 2.06, 0),
            (4, 2.06, 0), (-6, 2.06, 0), (-9.5, 1.95, 0.08), (-12.5, 1.6, 0.36), (-15.2, 1.08, 0.78), (-17.3, 0.56, 1.18), (-18.7, 0.16, 1.42)]
    P = resample(prof, 3)
    rings = [[(x, r * math.cos(a), zc + r * 1.04 * math.sin(a)) for a in [2 * math.pi * i / 22 for i in range(22)]] for (x, r, zc) in P]
    fus = loft('fuselage', rings, [paint])
    subsurf(fus, 1)

    def rad(x):  # fuselage radius / centre at x (from the resampled profile)
        for (x0, r0, z0), (x1, r1, z1) in zip(P, P[1:]):
            if x1 <= x <= x0:
                t = (x0 - x) / (x0 - x1)
                return r0 + (r1 - r0) * t, z0 + (z1 - z0) * t
        return P[-1][1], P[-1][2]

    # cockpit windscreen: a patch on the upper nose, wrapping round to the sides and sloping down at the edges
    def surf(x, th, k=1.012):
        r, zc = rad(x)
        return (x, r * k * math.sin(th), zc + r * 1.04 * k * math.cos(th))
    rows = []
    for i in range(4):
        row = []
        for j in range(17):
            th = math.radians(-78 + 156 * j / 16)
            e = abs(th) / math.radians(78)
            x0 = 16.25 - 0.55 * e            # rear edge sweeps back at the sides
            x1 = 16.95 - 0.25 * e
            x = x0 + (x1 - x0) * i / 3
            th2 = th * (1 + 0.12 * (i / 3))  # front row wraps a little further down
            row.append(surf(x, th2 if abs(th2) < math.radians(84) else math.copysign(math.radians(84), th2)))
        rows.append(row)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    for i in range(3):
        for j in range(16):
            bm.faces.new((vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]))
    ws = new_obj('windscreen', bm, [glass])
    # the top centre of that patch is roof, not glass: cut it with a painted frame strip
    for j in (0,):
        pass

    # cabin windows: small rounded dark panes
    for s in (1, -1):
        for i in range(27):
            x = 12.6 - i * 0.86
            if abs(x - 1.0) < 1.0:
                continue
            r, zc = rad(x)
            yy = math.sqrt(r * r - (0.55 / 1.04) ** 2) * s
            box('win', (x, yy, zc + 0.55), (0.32, 0.12, 0.42), glass)
    # blue cheat-line under the windows
    for s in (1, -1):
        rs = []
        for x in [13.6 - i * 1.5 for i in range(16)]:
            r, zc = rad(x)
            pts = [(x, s * r * 1.008 * math.cos(math.radians(a)), zc + r * 1.04 * 1.008 * math.sin(math.radians(a))) for a in (-4, 6)]
            rs.append(pts + [(p[0], p[1] * 0.99, p[2]) for p in pts[::-1]])
        loft('cheat', rs, [accent])

    def wing(sgn):
        secs = [airfoil(3.2, 7.6, 1.4, -1.05, 0.14), airfoil(0.9, 5.0, 6.4, -0.82, 0.13), airfoil(-6.6, 1.6, 16.8, 0.32, 0.11),
                airfoil(-7.25, 1.05, 17.15, 1.05, 0.1), airfoil(-8.0, 0.7, 17.25, 2.15, 0.1)]
        return loft('wing', secs if sgn > 0 else mirror_y(secs), [grey])
    wing(1); wing(-1)
    for sgn in (1, -1):
        tip = [airfoil(-7.3, 1.0, 17.17, 1.2, 0.1), airfoil(-8.0, 0.7, 17.25, 2.15, 0.1)]
        loft('winglet', tip if sgn > 0 else mirror_y(tip), [accent])

    nac = [(3.6, 1.0), (3.45, 1.17), (2.6, 1.24), (0.6, 1.18), (-1.2, 0.92), (-2.2, 0.5), (-2.6, 0.3)]
    for sgn in (1, -1):
        y, z = 6.0 * sgn, -2.25
        rings = [[(x, y + r * math.cos(a), z + r * math.sin(a)) for a in [2 * math.pi * i / 24 for i in range(24)]] for (x, r) in resample(nac, 2)]
        n = loft('nacelle', rings, [paint, metal])
        assign(n, lambda c, nrm: 1 if c.x > 3.3 or c.x < -1.6 else 0)
        cyl('fan', (3.5, y, z), 0.95, 0.12, dark, axis='X', seg=28)
        cyl('spinner', (3.56, y, z), 0.3, 0.5, metal, axis='X', seg=16, r2=0.02)
        box('pylon', (0.9, y, z + 1.25), (3.6, 0.28, 0.9), paint, 0.12, 2)

    for sgn in (1, -1):
        secs = [airfoil(-13.4, 4.2, 0.6, 1.0, 0.11), airfoil(-17.0, 1.6, 6.6, 1.55, 0.1)]
        loft('stab', secs if sgn > 0 else mirror_y(secs), [grey])
    fin = [fin_foil(-11.2, 6.6, 0, 1.2, 0.11), fin_foil(-13.6, 4.8, 0, 3.4, 0.11), fin_foil(-16.6, 2.3, 0, 8.4, 0.1)]
    loft('fin', fin, [accent])


# ---- glass as separate panels lying on a superellipse loft (clean window edges, body-coloured pillars)
def sring_pt(x, w, zb, zt, p, taper, a):
    cz, h = (zb + zt) / 2, (zt - zb) / 2
    c, s = math.cos(a), math.sin(a)
    y = w * math.copysign(abs(c) ** (2 / p), c)
    z = h * math.copysign(abs(s) ** (2 / p), s)
    y *= 1 - taper * (z / h + 1) / 2
    return Vector((x, y, cz + z)), Vector((x, 0, cz))


def angle_at_z(z, zb, zt, p):
    """Angle on the +y side of the section where the surface is at height z."""
    cz, h = (zb + zt) / 2, (zt - zb) / 2
    s = max(-1.0, min(1.0, (z - cz) / h))
    return math.asin(math.copysign(abs(s) ** (p / 2), s))


def interp(rows, x):
    """Linear interpolation of profile rows (x first, descending) at x -> remaining columns."""
    for r0, r1 in zip(rows, rows[1:]):
        if r1[0] <= x <= r0[0]:
            t = (r0[0] - x) / (r0[0] - r1[0])
            return [a + (b - a) * t for a, b in zip(r0[1:], r1[1:])]
    return list((rows[0] if x > rows[0][0] else rows[-1])[1:])


def glass_patch(name, sec, x0, x1, alo, ahi, m, nu=12, nv=6, k=1.012, mirror=False):
    """sec(x) -> (w, zb, zt, p, taper). Quads over x in [x0,x1] and angle alo(x)..ahi(x), nudged outward."""
    bm = bmesh.new()
    sides = (1, -1) if mirror else (1,)
    for sgn in sides:
        grid = []
        for i in range(nu + 1):
            x = x0 + (x1 - x0) * i / nu
            w, zb, zt, p, tp = sec(x)
            a0, a1 = alo(x), ahi(x)
            if a1 < a0:
                a1 = a0
            row = []
            for j in range(nv + 1):
                a = a0 + (a1 - a0) * j / nv
                P, C = sring_pt(x, w, zb, zt, p, tp, a)
                P = C + (P - C) * k
                row.append(bm.verts.new((P.x, P.y * sgn, P.z)))
            grid.append(row)
        for i in range(nu):
            for j in range(nv):
                q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
                bm.faces.new(q if sgn > 0 else q[::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return new_obj(name, bm, [m])


def sedan():
    """Everyday four-door saloon: bonnet, cabin and boot as three distinct boxes, upright glass, pillars."""
    paint = mat('paint', '#c9302a', 0.22, 0.25, coat=0.8)
    glass = mat('glass', '#141c26', 0.05, 0.3)
    trim = mat('trim', '#24272d', 0.6)
    chrome = mat('chrome', '#cfd4da', 0.2, 0.9)
    rimm = mat('rim', '#8d949c', 0.3, 0.85)
    tyre = mat('tyre', '#151618', 0.8)
    head = mat('head', '#fff6dd', 0.15, emit=1.4)
    tail = mat('tail', '#d8111c', 0.25, emit=0.9)

    prof = [(2.4, 0.78, 0.44, 0.72), (2.34, 0.87, 0.34, 0.78), (2.16, 0.9, 0.3, 0.84), (1.98, 0.9, 0.44, 0.86), (1.76, 0.9, 0.68, 0.87),
            (1.45, 0.9, 0.74, 0.88), (1.14, 0.9, 0.68, 0.9), (0.92, 0.91, 0.34, 0.92), (0.4, 0.92, 0.3, 0.94), (-0.4, 0.92, 0.3, 0.95),
            (-0.9, 0.92, 0.34, 0.96), (-1.1, 0.92, 0.68, 0.98), (-1.4, 0.92, 0.74, 0.99), (-1.7, 0.92, 0.68, 1.0), (-1.95, 0.91, 0.44, 1.0),
            (-2.2, 0.9, 0.32, 1.0), (-2.36, 0.86, 0.36, 0.97), (-2.42, 0.78, 0.46, 0.92)]
    body = loft('body', [sring(x, w, zb, zt, 24, 6.0, 0.04) for (x, w, zb, zt) in resample(prof, 2)], [paint, trim])
    assign(body, lambda c, n: 1 if (n.z < -0.6 or c.z < 0.37 or (abs(c.x) > 2.25 and c.z < 0.56)) else 0)
    subsurf(body, 1)
    # cabin shell in body colour; the glass goes on top as separate panels
    cab = resample([(1.0, 0.95), (0.8, 1.1), (0.45, 1.37), (0.22, 1.45), (-0.85, 1.46), (-1.15, 1.39), (-1.5, 1.13), (-1.74, 0.99)], 3)
    CW, CZB, CP, CT = 0.85, 0.92, 4.5, 0.2
    subsurf(loft('cabin', [sring(x, CW, CZB, zt, 28, CP, CT) for (x, zt) in cab], [paint]), 1)
    sec = lambda x: (CW, CZB, interp(cab, x)[0], CP, CT)
    belt = lambda x: angle_at_z(1.0, CZB, interp(cab, x)[0], CP)
    top = lambda x: min(0.66, angle_at_z(interp(cab, x)[0] - 0.07, CZB, interp(cab, x)[0], CP))
    glass_patch('glass_front_door', sec, 0.72, -0.27, belt, top, glass, 14, 5, mirror=True)
    glass_patch('glass_rear_door', sec, -0.41, -1.08, belt, top, glass, 10, 5, mirror=True)
    glass_patch('windscreen', sec, 0.96, 0.3, lambda x: 0.62, lambda x: math.pi - 0.62, glass, 10, 12, k=1.02)
    glass_patch('rear_window', sec, -1.18, -1.68, lambda x: 0.62, lambda x: math.pi - 0.62, glass, 8, 12, k=1.025)
    for x in (1.45, -1.4):
        for s in (1, -1):
            t = cyl('tyre', (x, s * 0.79, 0.33), 0.33, 0.23, tyre, 'Y', 24)
            bevel(t, 0.06, 2)
            cyl('rim', (x, s * 0.85, 0.33), 0.215, 0.13, rimm, 'Y', 20)
            cyl('rimlip', (x, s * 0.895, 0.33), 0.215, 0.012, chrome, 'Y', 20, r2=0.18)
            cyl('hub', (x, s * 0.91, 0.33), 0.06, 0.02, trim, 'Y', 10)
    for s in (1, -1):
        box('headlight', (2.25, s * 0.6, 0.7), (0.3, 0.36, 0.11), head, 0.04, 2)
        box('taillight', (-2.24, s * 0.62, 0.86), (0.36, 0.42, 0.12), tail, 0.04, 2)
        box('mirror', (0.86, s * 0.9, 0.98), (0.14, 0.18, 0.11), paint, 0.04, 2)
        box('handle', (0.25, s * 0.866, 0.84), (0.16, 0.03, 0.03), chrome, 0.0)
        box('handle', (-0.65, s * 0.868, 0.84), (0.16, 0.03, 0.03), chrome, 0.0)
    box('grille', (2.33, 0, 0.62), (0.16, 0.82, 0.14), trim, 0.04, 2)
    box('plate', (-2.39, 0, 0.66), (0.04, 0.42, 0.12), chrome, 0.01, 1)


def ferry():
    hull_c = mat('hull', '#1d3f86', 0.32, coat=0.4)
    deck = mat('deck', '#4f8a86', 0.7)
    roof = mat('roof', '#d9dee5', 0.6)
    white = mat('paint', '#f5f7fa', 0.3, coat=0.3)
    glass = mat('glass', '#141c28', 0.08, 0.25)
    accent = mat('accent', '#1557FF', 0.3, coat=0.4)
    dark = mat('dark', '#24282f', 0.5)
    orange = mat('lifeboat', '#ff7a1a', 0.35)

    prof = [(30.4, 0.35, 4.6, 7.4), (29.4, 2.2, 2.6, 7.2), (27.0, 4.6, 1.0, 6.9), (22.0, 6.4, 0.3, 6.6), (14.0, 7.0, 0.0, 6.35),
            (0.0, 7.0, 0.0, 6.2), (-20.0, 7.0, 0.0, 6.2), (-27.0, 6.9, 0.4, 6.25), (-29.6, 6.7, 1.6, 6.3), (-30.0, 6.5, 2.0, 6.3)]
    hull = loft('hull', [sring(x, w, zb, zt, 24, 7.0, 0.0) for (x, w, zb, zt) in resample(prof, 2)], [hull_c, deck])
    assign(hull, lambda c, n: 1 if n.z > 0.9 else 0)
    subsurf(hull, 1)
    # white bulwark band along the sheer
    rs = []
    for (x, w, zb, zt) in resample(prof, 2)[1:-1]:
        rs.append([(x, w * 1.004, zt - 1.1), (x, w * 1.004, zt + 0.02), (x, w * 0.95, zt + 0.02), (x, w * 0.95, zt - 1.1)])
    for s in (1, -1):
        loft('sheer', [[(a, s * b, c) for (a, b, c) in r] for r in rs], [white])

    # superstructure tiers: rounded fronts, window bands, stepping back toward the stern
    tiers = [(-3.0, 38.0, 12.8, 6.2, 3.1), (-5.0, 31.0, 12.0, 9.3, 2.9), (-7.5, 22.0, 11.2, 12.2, 2.7)]
    for (x, L, B, z0, h) in tiers:
        t = slab('tier', x, L, B, z0, h, white, 4.0, 40, 0.7)
        t.data.materials.append(roof)
        t.data.polygons[-1].material_index = 1 if t.data.polygons[-1].normal.z > 0 else 0
        t.data.polygons[-2].material_index = 1 if t.data.polygons[-2].normal.z > 0 else 0
        slab('band', x, L + 0.14, B + 0.14, z0 + h * 0.42, h * 0.34, glass, 4.0, 40, 0.7)
    slab('bridge', 5.8, 7.5, 15.4, 13.0, 2.4, white, 6.0, 32)
    slab('bridgeglass', 5.8, 7.64, 15.54, 13.8, 0.95, glass, 6.0, 32)
    slab('bridgeroof', 5.6, 8.0, 15.8, 15.4, 0.28, white, 6.0, 32)
    # funnel: raked, oval, blue with a white band and a black top
    def fring(z, a, b):
        return [(-15.5 - 0.45 * (z - 15.0) + a * math.cos(t), b * math.sin(t), z) for t in [2 * math.pi * i / 24 for i in range(24)]]
    loft('funnel', [fring(14.6, 2.8, 1.9), fring(16.4, 2.6, 1.78), fring(16.4, 2.6, 1.78)], [accent])
    loft('funnelband', [fring(16.4, 2.6, 1.78), fring(17.2, 2.52, 1.73)], [white])
    loft('funnelup', [fring(17.2, 2.52, 1.73), fring(18.6, 2.42, 1.66)], [accent])
    loft('funneltop', [fring(18.6, 2.42, 1.66), fring(19.3, 2.36, 1.62)], [dark])
    cyl('mast', (5.0, 0, 17.6), 0.15, 4.6, white, 'Z', 10)
    box('radar', (5.0, 0, 19.0), (0.3, 2.6, 0.16), dark, 0.05, 1)
    for s in (1, -1):
        for i in range(4):
            box('lifeboat', (-1.5 - i * 5.0, s * 6.62, 10.2), (3.8, 1.25, 1.15), orange, 0.45, 2)
    for i, (vx, vy) in enumerate([(-11, 3.2), (-11, -3.2), (-4, 2.6), (-4, -2.6), (-20, 0)]):  # roof vents / units
        box('vent', (vx, vy, 15.1), (2.2, 1.6, 0.9), roof if i < 4 else dark, 0.2, 2)
    slab('sundeck', -2.0, 9.0, 7.5, 14.9, 0.12, deck, 4.0, 24)
    for s in (1, -1):  # bow mooring bollards
        cyl('bollard', (24.0, s * 3.0, 6.9), 0.35, 0.7, dark, 'Z', 12)


def van():
    """White minibus / van with a short bonnet, big windscreen, side window band and a blue stripe."""
    paint = mat('paint', '#f4f6f9', 0.25, coat=0.6)
    stripe = mat('accent', '#1557FF', 0.3, coat=0.4)
    glass = mat('glass', '#141c26', 0.05, 0.3)
    trim = mat('trim', '#262a30', 0.6)
    chrome = mat('chrome', '#cfd4da', 0.2, 0.9)
    rimm = mat('rim', '#8d949c', 0.3, 0.85)
    tyre = mat('tyre', '#151618', 0.8)
    head = mat('head', '#fff6dd', 0.15, emit=1.4)
    tail = mat('tail', '#d8111c', 0.25, emit=0.9)
    P_, T_ = 7.0, 0.06
    prof = [(2.98, 0.82, 0.5, 0.98), (2.9, 0.94, 0.4, 1.06), (2.62, 0.99, 0.37, 1.16), (2.35, 1.0, 0.5, 1.3), (2.12, 1.0, 0.76, 1.62),
            (1.95, 1.0, 0.8, 1.98), (1.72, 1.0, 0.76, 2.3), (1.5, 1.0, 0.44, 2.44), (1.1, 1.0, 0.38, 2.5), (-1.2, 1.0, 0.38, 2.52),
            (-1.5, 1.0, 0.44, 2.52), (-1.72, 1.0, 0.76, 2.52), (-1.95, 1.0, 0.8, 2.52), (-2.2, 1.0, 0.76, 2.52), (-2.45, 1.0, 0.44, 2.5),
            (-2.84, 0.99, 0.42, 2.45), (-2.95, 0.94, 0.46, 2.36)]
    R = resample(prof, 2)
    body = loft('body', [sring(x, w, zb, zt, 28, P_, T_) for (x, w, zb, zt) in R], [paint, trim])
    assign(body, lambda c, n: 1 if (n.z < -0.6 or c.z < 0.46 or (abs(c.x) > 2.75 and c.z < 0.66)) else 0)
    subsurf(body, 1)
    sec = lambda x: (*interp(R, x), P_, T_)
    # the arches lift the section bottom, so window angles are taken from the section without them
    flat = lambda x: (interp(R, x)[0], 0.38, interp(R, x)[2], P_, T_)
    glass_patch('side_windows', flat, 1.42, -2.72, lambda x: angle_at_z(1.46, 0.38, interp(R, x)[2], P_),
                lambda x: angle_at_z(min(2.14, interp(R, x)[2] - 0.2), 0.38, interp(R, x)[2], P_), glass, 24, 4, mirror=True)
    glass_patch('windscreen', sec, 2.2, 1.62, lambda x: 0.5, lambda x: math.pi - 0.5, glass, 8, 14)
    for s in (1, -1):  # rear door windows
        box('rearglass', (-2.955, s * 0.44, 1.86), (0.03, 0.7, 0.62), glass, 0.03, 1)
    for s in (1, -1):
        box('stripe', (-0.3, s * 1.0, 1.05), (4.9, 0.03, 0.16), stripe, 0.0)
        box('headlight', (2.86, s * 0.66, 0.94), (0.2, 0.34, 0.14), head, 0.04, 2)
        box('taillight', (-2.93, s * 0.86, 1.3), (0.08, 0.14, 0.5), tail, 0.03, 2)
        box('mirror', (2.0, s * 1.1, 1.72), (0.14, 0.2, 0.24), trim, 0.04, 2)
    box('grille', (2.95, 0, 0.78), (0.1, 0.9, 0.22), trim, 0.04, 2)
    box('roofrack', (-0.6, 0, 2.58), (3.2, 1.5, 0.08), chrome, 0.03, 1)
    for x in (1.95, -1.95):
        for s in (1, -1):
            t = cyl('tyre', (x, s * 0.86, 0.37), 0.37, 0.25, tyre, 'Y', 24)
            bevel(t, 0.06, 2)
            cyl('rim', (x, s * 0.92, 0.37), 0.23, 0.14, rimm, 'Y', 20)
            cyl('hub', (x, s * 0.995, 0.37), 0.07, 0.02, trim, 'Y', 10)


# ---- people: rounded limbs and blobs
def limb(name, pts, rads, m, seg=10):
    """Smooth tube through points (a leg, an arm), radius per point, with rounded ends."""
    P = [Vector(p) for p in pts]
    rings = []
    for i, (p, r) in enumerate(zip(P, rads)):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a).normalized()
        rings.append([p + (a * math.cos(t) + b * math.sin(t)) * r for t in [2 * math.pi * k / seg for k in range(seg)]])
    # rounded caps: shrink toward the ends
    d0, d1 = (P[1] - P[0]).normalized(), (P[-1] - P[-2]).normalized()
    c0 = [P[0] + (v - P[0]) * 0.55 - d0 * rads[0] * 0.75 for v in rings[0]]
    c1 = [P[-1] + (v - P[-1]) * 0.55 + d1 * rads[-1] * 0.75 for v in rings[-1]]
    ob = loft(name, [c0] + rings + [c1], [m])
    subsurf(ob, 1)
    return ob


def blob(name, c, r, m, seg=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co = Vector((c[0] + v.co.x * r[0], c[1] + v.co.y * r[1], c[2] + v.co.z * r[2]))
    return new_obj(name, bm, [m])


def scooter():
    """Classic step-through scooter with a helmeted rider."""
    body = mat('paint', '#f2b51d', 0.22, 0.2, coat=0.8)
    seat = mat('seat', '#3a2a22', 0.6)
    trim = mat('trim', '#25282e', 0.55)
    chrome = mat('chrome', '#cfd4da', 0.2, 0.9)
    tyre = mat('tyre', '#151618', 0.8)
    head = mat('head', '#fff6dd', 0.15, emit=1.4)
    jacket = mat('jacket', '#2f6fd6', 0.6)
    jeans = mat('jeans', '#2b3344', 0.7)
    skin = mat('skin', '#c98d63', 0.6)
    helmet = mat('helmet', '#e23a2e', 0.2, coat=1.0)
    visor = mat('visor', '#141c26', 0.05, 0.3)
    shoes = mat('shoes', '#efeff0', 0.6)

    for x, r in ((0.66, 0.25), (-0.62, 0.25)):
        t = cyl('tyre', (x, 0, r), r, 0.12, tyre, 'Y', 24)
        bevel(t, 0.04, 2)
        cyl('rim', (x, 0, r), 0.14, 0.13, chrome, 'Y', 16)
    blob('rearcowl', (-0.42, 0, 0.5), (0.44, 0.21, 0.22), body)
    box('floor', (0.12, 0, 0.3), (0.62, 0.34, 0.08), body, 0.03, 2)
    # leg shield: a raked, slightly curved panel rising from the floor to the handlebars
    rings = []
    for i in range(5):
        z = 0.3 + 0.62 * i / 4
        x = 0.42 + 0.12 * i / 4
        w = 0.21 - 0.07 * i / 4
        rings.append([(x + 0.05 * math.cos(t) - 0.03 * (math.sin(t) ** 2), w * math.sin(t), z) for t in [2 * math.pi * k / 16 for k in range(16)]])
    subsurf(loft('shield', rings, [body]), 1)
    blob('fender', (0.66, 0, 0.47), (0.26, 0.09, 0.08), body)
    limb('column', [(0.54, 0, 0.9), (0.6, 0, 1.06)], [0.04, 0.04], trim)
    limb('bars', [(0.6, 0.34, 1.07), (0.6, 0, 1.08), (0.6, -0.34, 1.07)], [0.025, 0.03, 0.025], trim)
    blob('headset', (0.62, 0, 1.06), (0.09, 0.12, 0.07), body)
    blob('headlight', (0.7, 0, 1.03), (0.03, 0.06, 0.05), head)
    blob('seat', (-0.36, 0, 0.75), (0.34, 0.16, 0.06), seat)
    blob('taillight', (-0.85, 0, 0.58), (0.03, 0.07, 0.04), mat('tail', '#d8111c', 0.25, emit=0.9))
    # rider: leaning slightly forward, elbows bent, hands on the grips
    blob('hips', (-0.24, 0, 0.86), (0.15, 0.18, 0.11), jeans)
    limb('torso', [(-0.24, 0, 0.92), (-0.17, 0, 1.15), (-0.08, 0, 1.33)], [0.15, 0.165, 0.15], jacket, seg=14)
    for sg in (1, -1):
        limb('thigh', [(-0.22, sg * 0.1, 0.86), (0.14, sg * 0.15, 0.89)], [0.075, 0.065], jeans)
        limb('shin', [(0.14, sg * 0.15, 0.89), (0.21, sg * 0.13, 0.42)], [0.06, 0.05], jeans)
        blob('shoe', (0.27, sg * 0.13, 0.37), (0.12, 0.055, 0.05), shoes)
        limb('arm', [(-0.07, sg * 0.19, 1.32), (0.17, sg * 0.25, 1.12), (0.5, sg * 0.3, 1.08)], [0.058, 0.05, 0.042], jacket)
        blob('hand', (0.53, sg * 0.3, 1.08), (0.045, 0.04, 0.04), skin)
    limb('neck', [(-0.06, 0, 1.38), (-0.03, 0, 1.47)], [0.05, 0.05], skin)
    blob('helmet', (0.0, 0, 1.57), (0.15, 0.135, 0.14), helmet)
    blob('visor', (0.11, 0, 1.55), (0.06, 0.11, 0.06), visor)


def hiker():
    """Walker mid-stride with a backpack, sun hat and trekking pole."""
    jacket = mat('jacket', '#ef7d22', 0.6)
    pants = mat('pants', '#3b4250', 0.7)
    skin = mat('skin', '#c98d63', 0.6)
    pack = mat('pack', '#2e7d4f', 0.55)
    roll = mat('roll', '#c94f3a', 0.6)
    hat = mat('hat', '#d9b56a', 0.7)
    boots = mat('boots', '#5a3d2b', 0.6)
    pole = mat('pole', '#9aa3ad', 0.3, 0.8)

    blob('hips', (0, 0, 0.93), (0.12, 0.17, 0.12), pants)
    blob('torso', (0.0, 0, 1.22), (0.13, 0.19, 0.29), jacket)
    # legs: left forward, right back
    limb('legL', [(0.02, 0.09, 0.9), (0.13, 0.09, 0.5), (0.2, 0.09, 0.11)], [0.075, 0.06, 0.05], pants)
    limb('legR', [(-0.02, -0.09, 0.9), (-0.06, -0.09, 0.5), (-0.2, -0.09, 0.13)], [0.075, 0.06, 0.05], pants)
    blob('bootL', (0.25, 0.09, 0.06), (0.12, 0.055, 0.06), boots)
    blob('bootR', (-0.15, -0.09, 0.07), (0.12, 0.055, 0.06), boots)
    # arms swing opposite to the legs; the right hand holds the pole
    limb('armL', [(0.0, 0.2, 1.4), (-0.1, 0.24, 1.14), (-0.13, 0.25, 0.93)], [0.055, 0.048, 0.04], jacket)
    limb('armR', [(0.0, -0.2, 1.4), (0.12, -0.24, 1.15), (0.27, -0.24, 1.02)], [0.055, 0.048, 0.04], jacket)
    blob('handL', (-0.13, 0.25, 0.9), (0.04, 0.035, 0.045), skin)
    blob('handR', (0.29, -0.24, 1.0), (0.04, 0.035, 0.045), skin)
    limb('pole', [(0.3, -0.24, 1.12), (0.44, -0.27, 0.02)], [0.012, 0.012], pole, seg=6)
    limb('neck', [(0.01, 0, 1.47), (0.02, 0, 1.55)], [0.05, 0.05], skin)
    blob('head', (0.03, 0, 1.64), (0.1, 0.095, 0.11), skin)
    cyl('brim', (0.03, 0, 1.71), 0.19, 0.015, hat, 'Z', 24)
    blob('crown', (0.03, 0, 1.74), (0.1, 0.095, 0.07), hat)
    # backpack with a rolled mat on top
    bp = box('pack', (-0.22, 0, 1.2), (0.2, 0.34, 0.5), pack, 0.07, 3)
    cyl('roll', (-0.22, 0, 1.5), 0.07, 0.4, roll, 'Y', 14)
    for s in (1, -1):
        limb('strap', [(-0.1, s * 0.12, 1.42), (0.1, s * 0.12, 1.36), (0.12, s * 0.13, 1.1)], [0.02, 0.02, 0.02], pack, seg=6)


BUILDERS = {'airliner': airliner, 'sedan': sedan, 'ferry': ferry, 'van': van, 'scooter': scooter, 'hiker': hiker}
# the wider fleet lives in fleet.py and shares these helpers
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fleet.py')).read())
BUILDERS.update(FLEET)


# ---------------------------------------------------------------- render + export
def setup_render(transparent=False):
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 1200, 900
    sc.render.film_transparent = transparent
    try:
        sc.view_settings.view_transform = 'Standard'
    except TypeError:
        pass
    try:
        sc.eevee.taa_render_samples = 64
    except AttributeError:
        pass
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*lin('#9fb3c8'), 1)
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(6)
    sun.rotation_euler = (math.radians(38), math.radians(-18), math.radians(-35))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 60
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def bounds():
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH' and not ob.get('cutter'):
            for c in ob.bound_box:
                w = ob.matrix_world @ Vector(c)
                lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def shoot(cam, path, az, el):
    lo, hi = bounds()
    ctr = (lo + hi) / 2
    R = (hi - lo).length / 2
    d = R / math.sin(math.atan(13.5 / cam.data.lens)) * 1.0
    a, e = math.radians(az), math.radians(el)
    cam.location = ctr + Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e))) * d
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = d * 4
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def tri_count():
    dg = bpy.context.evaluated_depsgraph_get()
    n = 0
    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH' and not ob.get('cutter'):
            me = ob.evaluated_get(dg).to_mesh()
            me.calc_loop_triangles()
            n += len(me.loop_triangles)
            ob.evaluated_get(dg).to_mesh_clear()
    return n


TARGET = 6500  # triangles per vehicle


def finalize(name):
    """Apply modifiers, drop degenerate faces, and join all parts into one mesh (one draw call per material)."""
    sc = bpy.context.scene
    for ob in list(sc.objects):
        if ob.get('cutter'):
            bpy.data.objects.remove(ob)
    parts = [o for o in sc.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bm.to_mesh(ob.data); bm.free()
    # merge duplicate material slots (each part brought its own copy of the slot list)
    seen = {}
    for i, m in enumerate(ob.data.materials):
        seen.setdefault(m.name if m else None, i)
    remap = [seen[m.name if m else None] for m in ob.data.materials]
    for p in ob.data.polygons:
        p.material_index = remap[p.material_index]
    print('FINAL', name, 'tris', sum(len(p.vertices) - 2 for p in ob.data.polygons), 'materials', len(set(remap)))


def slim():
    dg = bpy.context.evaluated_depsgraph_get()
    counts = {}
    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH' and not ob.get('cutter'):
            me = ob.evaluated_get(dg).to_mesh(); me.calc_loop_triangles()
            counts[ob] = len(me.loop_triangles); ob.evaluated_get(dg).to_mesh_clear()
    total = sum(counts.values())
    if total <= TARGET:
        return
    big = {o: n for o, n in counts.items() if n > 600}
    excess = total - TARGET
    pool = sum(big.values())
    for o, n in big.items():
        d = o.modifiers.new('slim', 'DECIMATE')
        d.ratio = max(0.25, 1 - excess / pool)


for name in WHICH:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    BUILDERS[name]()
    cam = setup_render()
    raw = tri_count(); slim()
    print('TRIS', name, raw, '->', tri_count())
    for v in VIEWS:
        az, el = {'hero': (35, 24), 'top': (20, 62), 'side': (270, 4), 'front': (0, 10)}[v]
        shoot(cam, os.path.join(OUT, '%s_%s.png' % (name, v)), az, el)
    finalize(name)
    for ob in bpy.context.scene.objects:
        ob.select_set(ob.type == 'MESH' and not ob.get('cutter'))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + '.glb'), export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
    print('GLB', name, os.path.getsize(os.path.join(OUT, name + '.glb')))
