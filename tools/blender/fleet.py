# The wider fleet for the transport picker. Loaded by vehicles.py (uses its helpers: mat, loft, sring,
# resample, glass_patch, box, cyl, limb, blob, airfoil, fin_foil, mirror_y, slab, subsurf, bevel, ...).
# Same conventions: metres, +X forward, +Y left, +Z up, origin on the ground in the middle.


def patch(name, fn, nu, nv, m):
    """Generic quad grid over fn(u, v) with u, v in [0, 1] (canopies and other curved glass)."""
    bm = bmesh.new()
    g = [[bm.verts.new(fn(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return new_obj(name, bm, [m])


def tri_sheet(name, pts, m):
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in pts])
    return new_obj(name, bm, [m], smooth=False)


def common_mats(paint_hex, rough=0.22, metal=0.25):
    return dict(
        paint=mat('paint', paint_hex, rough, metal, coat=0.8), glass=mat('glass', '#141c26', 0.05, 0.3),
        trim=mat('trim', '#24272d', 0.6), chrome=mat('chrome', '#cfd4da', 0.2, 0.9), rim=mat('rim', '#8d949c', 0.3, 0.85),
        tyre=mat('tyre', '#151618', 0.8), head=mat('head', '#fff6dd', 0.15, emit=1.4), tail=mat('tail', '#d8111c', 0.25, emit=0.9))


def wheelset(M, axles, r, y, width=0.23, dual=()):
    for x in axles:
        for s in (1, -1):
            for k, dy in enumerate((0.0, -0.26) if x in dual else (0.0,)):
                yy = s * (y + dy)
                t = cyl('tyre', (x, yy, r), r, width, M['tyre'], 'Y', 24)
                bevel(t, min(0.06, r * 0.18), 2)
                if k == 0:
                    cyl('rim', (x, yy + s * 0.06, r), r * 0.64, width * 0.6, M['rim'], 'Y', 20)
                    cyl('hub', (x, yy + s * (width / 2 + 0.005), r), r * 0.18, 0.02, M['trim'], 'Y', 10)


# ---------------------------------------------------------------- cars (shared builder)
def car(S):
    M = common_mats(S['color'])
    P = resample(S['prof'], 2)
    body = loft('body', [sring(x, w, zb, zt, 24, S.get('p', 6.0), 0.04) for (x, w, zb, zt) in P], [M['paint'], M['trim']])
    xf, xr, bz, sill = P[0][0], P[-1][0], S.get('bumper', 0.56), S.get('sill', 0.37)
    assign(body, lambda c, n: 1 if (n.z < -0.6 or c.z < sill or ((c.x > xf - 0.15 or c.x < xr + 0.15) and c.z < bz)) else 0)
    subsurf(body, 1)
    cab = resample(S['cab'], 3)
    CW, CZB, CP, CT = S['cw'], S['czb'], S.get('cp', 4.5), S.get('ct', 0.2)
    subsurf(loft('cabin', [sring(x, CW, CZB, zt, 28, CP, CT) for (x, zt) in cab], [M['paint']]), 1)
    sec = lambda x: (CW, CZB, interp(cab, x)[0], CP, CT)
    belt = S['belt']
    lo = lambda x: angle_at_z(belt, CZB, interp(cab, x)[0], CP)
    hi = lambda x: min(0.66, angle_at_z(interp(cab, x)[0] - 0.07, CZB, interp(cab, x)[0], CP))
    for i, (x0, x1) in enumerate(S['side']):
        glass_patch('side%d' % i, sec, x0, x1, lo, hi, M['glass'], 12, 5, mirror=True)
    glass_patch('windscreen', sec, S['ws'][0], S['ws'][1], lambda x: 0.62, lambda x: math.pi - 0.62, M['glass'], 10, 12, k=1.02)
    if S.get('rw'):
        glass_patch('rearwin', sec, S['rw'][0], S['rw'][1], lambda x: 0.62, lambda x: math.pi - 0.62, M['glass'], 8, 12, k=1.025)
    wheelset(M, S['axles'], S['r'], S['track'], S.get('tw', 0.23), S.get('dual', ()))
    hx, hy, hz = S['head']
    tx, ty, tz = S['tail']
    for s in (1, -1):
        box('headlight', (hx, s * hy, hz), (0.3, 0.36, 0.11), M['head'], 0.04, 2)
        box('taillight', (tx, s * ty, tz), (0.34, 0.34, 0.12), M['tail'], 0.04, 2)
        mx, my, mz = S['mirror']
        box('mirror', (mx, s * my, mz), (0.14, 0.18, 0.11), M['paint'], 0.04, 2)
    gx, gz, gw = S['grille']
    box('grille', (gx, 0, gz), (0.16, gw, 0.14), M['trim'], 0.04, 2)
    if S.get('extra'):
        S['extra'](M)


def hatchback():
    car(dict(color='#2563c9', r=0.32, track=0.77, axles=(1.27, -1.37), belt=0.99, cw=0.84, czb=0.91,
             prof=[(2.14, 0.76, 0.44, 0.70), (2.08, 0.86, 0.34, 0.76), (1.92, 0.89, 0.3, 0.82), (1.75, 0.89, 0.44, 0.85), (1.55, 0.89, 0.66, 0.86),
                   (1.27, 0.89, 0.72, 0.87), (0.99, 0.89, 0.66, 0.89), (0.78, 0.9, 0.34, 0.91), (0.3, 0.9, 0.3, 0.93), (-0.4, 0.9, 0.3, 0.95),
                   (-0.85, 0.9, 0.34, 0.96), (-1.07, 0.9, 0.66, 0.97), (-1.37, 0.9, 0.72, 0.98), (-1.67, 0.9, 0.66, 0.99), (-1.88, 0.89, 0.42, 0.99),
                   (-2.06, 0.86, 0.36, 0.97), (-2.13, 0.78, 0.46, 0.94)],
             cab=[(0.88, 0.94), (0.64, 1.1), (0.3, 1.38), (0.06, 1.46), (-1.35, 1.45), (-1.62, 1.38), (-1.9, 1.16), (-2.03, 0.99)],
             side=[(0.6, -0.33), (-0.46, -1.3)], ws=(0.86, 0.14), rw=(-1.5, -1.98),
             head=(2.0, 0.58, 0.71), tail=(-1.98, 0.62, 0.9), mirror=(0.7, 0.88, 0.97), grille=(2.08, 0.6, 0.76)))


def suv():
    def rails(M):
        for s in (1, -1):
            box('rail', (-0.6, s * 0.66, 1.72), (2.3, 0.06, 0.06), M['chrome'], 0.02, 1)
    car(dict(color='#2f5d50', r=0.37, track=0.82, axles=(1.35, -1.47), belt=1.15, cw=0.89, czb=1.04, sill=0.6, bumper=0.72,
             prof=[(2.3, 0.8, 0.52, 0.86), (2.24, 0.9, 0.44, 0.92), (2.06, 0.93, 0.42, 0.98), (1.85, 0.93, 0.55, 1.0), (1.62, 0.93, 0.78, 1.01),
                   (1.35, 0.93, 0.84, 1.02), (1.08, 0.93, 0.78, 1.03), (0.86, 0.93, 0.44, 1.04), (0.3, 0.93, 0.42, 1.05), (-0.5, 0.93, 0.42, 1.06),
                   (-0.98, 0.93, 0.44, 1.07), (-1.2, 0.93, 0.78, 1.08), (-1.47, 0.93, 0.84, 1.08), (-1.74, 0.93, 0.78, 1.08), (-1.96, 0.93, 0.55, 1.08),
                   (-2.2, 0.92, 0.46, 1.08), (-2.3, 0.86, 0.52, 1.04)],
             cab=[(1.0, 1.07), (0.78, 1.25), (0.42, 1.58), (0.2, 1.67), (-1.6, 1.68), (-1.9, 1.64), (-2.12, 1.42), (-2.24, 1.12)],
             side=[(0.62, -0.3), (-0.43, -1.25), (-1.38, -1.82)], ws=(0.96, 0.28), rw=(-1.98, -2.2),
             head=(2.16, 0.6, 0.86), tail=(-2.2, 0.66, 1.02), mirror=(0.82, 0.92, 1.12), grille=(2.24, 0.72, 0.9), extra=rails))


def sportscar():
    def spoiler(M):
        box('spoiler', (-2.05, 0, 0.98), (0.3, 1.6, 0.04), M['paint'], 0.02, 1)
        for s in (1, -1):
            box('spoilerleg', (-2.0, s * 0.55, 0.92), (0.1, 0.04, 0.12), M['trim'], 0.0)
    car(dict(color='#f2a900', r=0.33, track=0.83, axles=(1.3, -1.25), belt=0.86, cw=0.82, czb=0.8, cp=4.0, ct=0.28,
             sill=0.27, bumper=0.42,
             prof=[(2.25, 0.8, 0.3, 0.58), (2.18, 0.9, 0.24, 0.64), (2.0, 0.95, 0.22, 0.7), (1.82, 0.95, 0.36, 0.74), (1.6, 0.95, 0.62, 0.76),
                   (1.3, 0.95, 0.68, 0.78), (1.0, 0.95, 0.62, 0.8), (0.8, 0.96, 0.26, 0.82), (0.0, 0.95, 0.22, 0.84), (-0.7, 0.97, 0.24, 0.86),
                   (-0.95, 0.98, 0.62, 0.88), (-1.25, 0.98, 0.68, 0.9), (-1.55, 0.98, 0.62, 0.9), (-1.8, 0.96, 0.32, 0.9), (-2.1, 0.92, 0.26, 0.88),
                   (-2.25, 0.84, 0.3, 0.84)],
             cab=[(0.85, 0.82), (0.6, 0.98), (0.25, 1.18), (0.0, 1.24), (-0.55, 1.23), (-1.0, 1.12), (-1.5, 0.95), (-1.75, 0.88)],
             side=[(0.5, -0.78)], ws=(0.82, 0.06), rw=(-0.82, -1.55),
             head=(2.05, 0.62, 0.6), tail=(-2.18, 0.66, 0.78), mirror=(0.55, 0.92, 0.88), grille=(2.2, 0.42, 1.0), extra=spoiler))


def pickup():
    def bed(M):
        for s in (1, -1):
            box('bedside', (-1.8, s * 0.89, 1.27), (1.68, 0.08, 0.36), M['paint'], 0.03, 1)
        box('tailgate', (-2.62, 0, 1.27), (0.08, 1.86, 0.36), M['paint'], 0.03, 1)
        box('bedfront', (-0.97, 0, 1.27), (0.08, 1.86, 0.36), M['paint'], 0.03, 1)
        box('bedfloor', (-1.8, 0, 1.12), (1.62, 1.7, 0.04), M['trim'], 0.0)
        box('cabrear', (-0.9, 0, 1.5), (0.04, 1.2, 0.34), M['glass'], 0.02, 1)
    car(dict(color='#3c4a5c', r=0.38, track=0.82, axles=(1.68, -1.63), belt=1.2, cw=0.88, czb=1.08, sill=0.6, bumper=0.75,
             prof=[(2.65, 0.82, 0.56, 0.95), (2.58, 0.92, 0.46, 1.0), (2.4, 0.93, 0.44, 1.06), (2.2, 0.93, 0.6, 1.08), (1.98, 0.93, 0.84, 1.09),
                   (1.68, 0.93, 0.9, 1.1), (1.38, 0.93, 0.84, 1.1), (1.16, 0.93, 0.46, 1.1), (0.5, 0.93, 0.44, 1.1), (-1.0, 0.93, 0.44, 1.1),
                   (-1.12, 0.93, 0.46, 1.1), (-1.33, 0.93, 0.84, 1.1), (-1.63, 0.93, 0.9, 1.1), (-1.93, 0.93, 0.84, 1.1), (-2.15, 0.93, 0.6, 1.1),
                   (-2.55, 0.92, 0.46, 1.1), (-2.65, 0.86, 0.52, 1.08)],
             cab=[(1.16, 1.12), (0.92, 1.3), (0.58, 1.68), (0.38, 1.78), (-0.6, 1.8), (-0.8, 1.76), (-0.88, 1.5), (-0.92, 1.12)],
             side=[(0.74, -0.1), (-0.22, -0.76)], ws=(1.1, 0.44),
             head=(2.5, 0.6, 0.92), tail=(-2.6, 0.82, 1.2), mirror=(0.95, 0.94, 1.22), grille=(2.6, 0.78, 1.1), extra=bed))


# ---------------------------------------------------------------- big boxy road vehicles
def boxbody(prof, M, p=10.0, skirt=0.5):
    R = resample(prof, 1)
    body = loft('body', [sring(x, w, zb, zt, 20, p, 0.02) for (x, w, zb, zt) in R], [M['paint'], M['trim']])
    assign(body, lambda c, n: 1 if (n.z < -0.6 or c.z < skirt) else 0)
    subsurf(body, 1)
    return R


def side_windows(M, y, z0, z1, segs, both=True, m=None):
    for (x0, x1) in segs:
        for s in ((1, -1) if both else (1,)):
            box('win', ((x0 + x1) / 2, s * y, (z0 + z1) / 2), (abs(x0 - x1), 0.04, z1 - z0), m or M['glass'], 0.06, 2)


def citybus():
    M = common_mats('#f2f4f7', 0.3, 0.1)
    acc = mat('accent', '#1557FF', 0.3, coat=0.4)
    sign = mat('sign', '#ffb020', 0.3, emit=1.2)
    boxbody([(6.0, 1.17, 0.45, 2.95), (5.94, 1.25, 0.33, 3.05), (5.6, 1.27, 0.32, 3.1), (4.25, 1.27, 0.32, 3.1), (4.05, 1.27, 0.9, 3.1),
             (3.6, 1.27, 1.02, 3.1), (3.15, 1.27, 0.9, 3.1), (2.95, 1.27, 0.32, 3.1), (-1.95, 1.27, 0.32, 3.1), (-2.15, 1.27, 0.9, 3.1),
             (-2.6, 1.27, 1.02, 3.1), (-3.05, 1.27, 0.9, 3.1), (-3.25, 1.27, 0.32, 3.1), (-5.6, 1.27, 0.32, 3.1), (-5.94, 1.25, 0.33, 3.05),
             (-6.0, 1.17, 0.45, 2.95)], M, 10.0, 0.42)
    box('windscreen', (6.01, 0, 1.75), (0.05, 2.2, 1.9), M['glass'], 0.08, 2)
    box('destination', (6.02, 0, 2.86), (0.05, 1.8, 0.24), sign, 0.03, 1)
    box('rearwin', (-6.01, 0, 2.3), (0.05, 2.0, 0.9), M['glass'], 0.06, 2)
    panes = [(4.4, 3.0), (2.85, 1.45), (1.3, 0.75), (-0.75, -2.15), (-2.3, -3.7), (-3.85, -5.6)]
    side_windows(M, 1.275, 1.5, 2.75, panes)
    side_windows(M, 1.275, 1.5, 2.75, [(0.65, -0.65)], both=False)  # left side window over the right-side door
    for (x0, x1) in [(5.45, 4.6), (0.6, -0.6)]:  # doors on the right (-Y) side
        box('door', ((x0 + x1) / 2, -1.275, 1.6), (abs(x0 - x1), 0.04, 2.5), M['glass'], 0.05, 2)
    for s in (1, -1):
        box('band', (0, s * 1.272, 0.75), (11.7, 0.03, 0.32), acc, 0.0)
        box('headlight', (5.98, s * 0.85, 0.75), (0.06, 0.34, 0.16), M['head'], 0.03, 1)
        box('taillight', (-5.98, s * 1.0, 1.1), (0.06, 0.18, 0.5), M['tail'], 0.03, 1)
        box('mirror', (6.15, s * 1.35, 2.35), (0.1, 0.1, 0.4), M['trim'], 0.03, 1)
    box('bandfront', (5.97, 0, 0.75), (0.04, 2.2, 0.32), acc, 0.0)
    box('aircon', (-1.5, 0, 3.24), (3.2, 1.7, 0.3), M['chrome'], 0.1, 2)
    wheelset(M, (3.6, -2.6), 0.5, 1.02, 0.32)


def doubledecker():
    M = common_mats('#c8202a', 0.28, 0.15)
    cream = mat('cream', '#f1e7cf', 0.5)
    sign = mat('sign', '#ffb020', 0.3, emit=1.2)
    boxbody([(5.3, 1.17, 0.45, 4.25), (5.24, 1.25, 0.33, 4.36), (4.9, 1.27, 0.32, 4.4), (3.65, 1.27, 0.32, 4.4), (3.45, 1.27, 0.9, 4.4),
             (3.2, 1.27, 1.02, 4.4), (2.95, 1.27, 0.9, 4.4), (2.75, 1.27, 0.32, 4.4), (-1.55, 1.27, 0.32, 4.4), (-1.75, 1.27, 0.9, 4.4),
             (-2.2, 1.27, 1.02, 4.4), (-2.65, 1.27, 0.9, 4.4), (-2.85, 1.27, 0.32, 4.4), (-4.9, 1.27, 0.32, 4.4), (-5.24, 1.25, 0.33, 4.36),
             (-5.3, 1.17, 0.45, 4.25)], M, 10.0, 0.42)
    box('windscreen', (5.31, 0, 1.75), (0.05, 2.2, 1.1), M['glass'], 0.08, 2)
    box('upperfront', (5.31, 0, 3.35), (0.05, 2.2, 1.1), M['glass'], 0.08, 2)
    box('destination', (5.32, 0, 2.55), (0.05, 1.6, 0.3), sign, 0.03, 1)
    lower = [(3.9, 2.7), (2.55, 1.35), (1.2, 0.0), (-0.15, -1.35), (-1.5, -2.7), (-2.85, -4.9)]
    upper = [(4.9, 3.6), (3.45, 2.15), (2.0, 0.7), (0.55, -0.75), (-0.9, -2.2), (-2.35, -3.65), (-3.8, -5.0)]
    side_windows(M, 1.275, 1.35, 2.2, lower)
    side_windows(M, 1.275, 2.85, 3.85, upper)
    box('door', (4.6, -1.275, 1.35), (1.1, 0.04, 2.0), M['glass'], 0.05, 2)
    for s in (1, -1):
        box('stripe', (0, s * 1.272, 2.5), (10.5, 0.03, 0.18), cream, 0.0)
        box('headlight', (5.28, s * 0.85, 0.7), (0.06, 0.34, 0.16), M['head'], 0.03, 1)
        box('taillight', (-5.28, s * 1.0, 1.0), (0.06, 0.18, 0.4), M['tail'], 0.03, 1)
        box('mirror', (5.45, s * 1.35, 2.0), (0.1, 0.1, 0.4), M['trim'], 0.03, 1)
    box('stripefront', (5.29, 0, 2.5), (0.04, 2.2, 0.18), cream, 0.0)
    wheelset(M, (3.2, -2.2), 0.5, 1.02, 0.32)


def motorhome():
    M = common_mats('#f4f2ec', 0.3, 0.1)
    acc = mat('accent', '#3f8f8a', 0.35, coat=0.3)
    acc2 = mat('accent2', '#8a5a3c', 0.4)
    door = mat('door', '#e2e0da', 0.35)
    R = resample([(3.5, 0.92, 0.52, 1.0), (3.42, 1.04, 0.42, 1.08), (3.15, 1.09, 0.4, 1.18), (2.9, 1.1, 0.55, 1.32), (2.66, 1.1, 0.8, 1.62),
                  (2.5, 1.1, 0.84, 1.82), (2.35, 1.1, 0.8, 2.05), (2.12, 1.1, 0.46, 2.18), (1.95, 1.1, 0.42, 2.2)], 2)
    cab = loft('cab', [sring(x, w, zb, zt, 28, 7.0, 0.06) for (x, w, zb, zt) in R], [M['paint'], M['trim']])
    assign(cab, lambda c, n: 1 if (n.z < -0.6 or c.z < 0.5 or (c.x > 3.3 and c.z < 0.7)) else 0)
    subsurf(cab, 1)
    sec = lambda x: (*interp(R, x), 7.0, 0.06)
    glass_patch('windscreen', sec, 2.62, 2.18, lambda x: 0.5, lambda x: math.pi - 0.5, M['glass'], 8, 14)
    box('body', (-0.75, 0, 1.98), (5.5, 2.3, 2.34), M['paint'], 0.18, 3)
    box('overcab', (2.5, 0, 2.62), (1.3, 2.25, 0.95), M['paint'], 0.34, 3)
    box('overcabwin', (3.13, 0, 2.66), (0.05, 1.2, 0.36), M['glass'], 0.08, 2)
    for (x0, x1, z0, z1) in [(-0.1, -1.4, 0.45, 0.8), (-2.1, -3.45, 0.45, 0.8)]:
        box('skirt', ((x0 + x1) / 2, 0, (z0 + z1) / 2), (abs(x0 - x1), 2.2, z1 - z0), M['trim'], 0.04, 1)
    box('skirtmid', (0.95, 0, 0.62), (1.9, 2.2, 0.34), M['trim'], 0.04, 1)
    for s in (1, -1):
        box('swoosh', (-0.6, s * 1.152, 1.05), (5.2, 0.02, 0.22), acc, 0.0)
        box('swoosh2', (-1.0, s * 1.152, 1.3), (4.0, 0.02, 0.08), acc2, 0.0)
        box('win1', (0.7, s * 1.155, 2.05), (1.1, 0.03, 0.58), M['glass'], 0.1, 2)
        box('win2', (-2.2, s * 1.155, 2.05), (1.3, 0.03, 0.58), M['glass'], 0.1, 2)
        box('headlight', (3.4, s * 0.65, 0.96), (0.2, 0.32, 0.14), M['head'], 0.04, 2)
        box('taillight', (-3.5, s * 0.95, 1.1), (0.04, 0.16, 0.5), M['tail'], 0.02, 1)
        box('mirror', (2.4, s * 1.2, 1.8), (0.14, 0.2, 0.24), M['trim'], 0.04, 2)
    box('door', (1.15, -1.155, 1.55), (0.62, 0.035, 1.7), door, 0.05, 2)
    box('doorwin', (1.15, -1.175, 2.0), (0.4, 0.02, 0.4), M['glass'], 0.05, 1)
    box('aircon', (-1.0, 0, 3.24), (0.9, 0.7, 0.24), M['chrome'], 0.08, 2)
    box('roofhatch', (0.6, 0, 3.17), (0.6, 0.6, 0.1), M['trim'], 0.04, 1)
    box('grille', (3.47, 0, 0.78), (0.1, 0.9, 0.22), M['trim'], 0.04, 2)
    wheelset(M, (2.5, -1.75), 0.37, 0.88, 0.25)


def deliverytruck():
    M = common_mats('#e8702a', 0.25, 0.2)
    white = mat('box', '#f4f6f9', 0.35)
    acc = mat('accent', '#1557FF', 0.3, coat=0.4)
    R = resample([(3.75, 1.0, 0.62, 1.25), (3.66, 1.15, 0.52, 1.32), (3.4, 1.18, 0.5, 1.45), (3.2, 1.18, 0.78, 1.62), (2.95, 1.18, 0.98, 1.95),
                  (2.72, 1.18, 0.98, 2.4), (2.5, 1.18, 0.9, 2.62), (2.25, 1.18, 0.55, 2.68), (1.9, 1.18, 0.5, 2.68), (1.8, 1.12, 0.55, 2.6)], 2)
    cab = loft('cab', [sring(x, w, zb, zt, 28, 7.0, 0.06) for (x, w, zb, zt) in R], [M['paint'], M['trim']])
    assign(cab, lambda c, n: 1 if (n.z < -0.6 or c.z < 0.6 or (c.x > 3.55 and c.z < 0.8)) else 0)
    subsurf(cab, 1)
    sec = lambda x: (*interp(R, x), 7.0, 0.06)
    glass_patch('windscreen', sec, 2.98, 2.52, lambda x: 0.5, lambda x: math.pi - 0.5, M['glass'], 8, 14)
    for s in (1, -1):
        box('cabwin', (2.2, s * 1.185, 2.05), (0.6, 0.03, 0.6), M['glass'], 0.06, 2)
        box('headlight', (3.68, s * 0.72, 1.12), (0.16, 0.34, 0.16), M['head'], 0.04, 2)
        box('taillight', (-3.77, s * 1.0, 1.0), (0.04, 0.2, 0.3), M['tail'], 0.02, 1)
        box('mirror', (2.85, s * 1.32, 2.1), (0.12, 0.12, 0.45), M['trim'], 0.03, 1)
        box('logo', (-1.0, s * 1.231, 2.3), (4.6, 0.02, 0.32), acc, 0.0)
    box('cargo', (-1.0, 0, 2.25), (5.5, 2.45, 2.6), white, 0.12, 2)
    box('chassis', (-1.0, 0, 0.78), (5.6, 1.2, 0.32), M['trim'], 0.03, 1)
    box('reardoor', (-3.76, 0, 2.25), (0.03, 2.3, 2.45), mat('door', '#e2e5ea', 0.35), 0.03, 1)
    box('grille', (3.72, 0, 0.9), (0.08, 1.1, 0.3), M['trim'], 0.04, 2)
    wheelset(M, (2.95, -2.4), 0.46, 1.0, 0.3, dual=(-2.4,))


# ---------------------------------------------------------------- rail
def bogie(M, x, gauge=0.72):
    box('bogie', (x, 0, 0.42), (2.4, 1.7, 0.36), M['trim'], 0.05, 1)
    for dx in (-0.75, 0.75):
        for s in (1, -1):
            cyl('wheel', (x + dx, s * gauge, 0.36), 0.36, 0.12, M['trim'], 'Y', 18)


def pantograph(M, x, z):
    box('pantobase', (x, 0, z + 0.06), (1.0, 0.9, 0.12), M['trim'], 0.02, 1)
    for s in (1, -1):
        limb('pantoarm', [(x - 0.4, s * 0.3, z + 0.1), (x + 0.35, s * 0.3, z + 0.55), (x - 0.1, s * 0.3, z + 0.95)], [0.025, 0.025, 0.025], M['trim'], seg=6)
    box('pantohead', (x - 0.1, 0, z + 0.98), (0.12, 1.5, 0.05), M['chrome'], 0.0)


def tram():
    M = common_mats('#f3f4f6', 0.3, 0.1)
    red = mat('accent', '#d0312d', 0.28, coat=0.6)
    door = mat('door', '#9aa3ad', 0.35, 0.3)
    R = resample([(9.0, 0.7, 0.9, 2.5), (8.85, 1.05, 0.55, 3.05), (8.5, 1.18, 0.42, 3.25), (8.1, 1.2, 0.4, 3.3), (-8.1, 1.2, 0.4, 3.3),
                  (-8.5, 1.18, 0.42, 3.25), (-8.85, 1.05, 0.55, 3.05), (-9.0, 0.7, 0.9, 2.5)], 1)
    body = loft('body', [sring(x, w, zb, zt, 20, 9.0, 0.04) for (x, w, zb, zt) in R], [M['paint'], red, M['trim']])
    assign(body, lambda c, n: 2 if n.z < -0.6 else (1 if c.z < 1.0 else 0))
    subsurf(body, 1)
    for e in (1, -1):
        box('windscreen', (e * 8.93, 0, 2.15), (0.08, 1.7, 1.25), M['glass'], 0.1, 2)
        box('destination', (e * 8.9, 0, 2.95), (0.08, 1.2, 0.2), mat('sign', '#ffb020', 0.3, emit=1.2), 0.03, 1)
    for mc in (5.85, 0.0, -5.85):
        side_windows(M, 1.205, 1.35, 2.75, [(mc + 2.7, mc + 1.45), (mc + 1.3, mc + 0.75), (mc - 0.75, mc - 1.3), (mc - 1.45, mc - 2.7)])
        side_windows(M, 1.205, 0.5, 2.8, [(mc + 0.6, mc - 0.6)], m=door)
    for j in (2.93, -2.93):
        box('joint', (j, 0, 1.8), (0.16, 2.44, 2.9), M['trim'], 0.04, 1)
    for x in (5.85, -5.85):
        box('roofbox', (x, 0, 3.42), (2.4, 1.4, 0.26), M['chrome'], 0.08, 1)
    pantograph(M, 0.0, 3.3)
    for s in (1, -1):
        for e in (1, -1):
            box('lamp', (e * 8.96, s * 0.6, 1.05), (0.06, 0.26, 0.12), M['head'] if e > 0 else M['tail'], 0.03, 1)


def train():
    M = common_mats('#f3f4f6', 0.28, 0.1)
    acc = mat('accent', '#1557FF', 0.3, coat=0.4)
    red = mat('accent2', '#d0312d', 0.3, coat=0.4)
    door = mat('door', '#c7ccd3', 0.35)
    R = resample([(13.0, 0.25, 1.2, 1.6), (12.6, 0.85, 0.8, 2.35), (11.9, 1.25, 0.62, 3.1), (10.8, 1.42, 0.56, 3.65), (9.6, 1.45, 0.55, 3.85),
                  (-12.6, 1.45, 0.55, 3.85), (-13.0, 1.38, 0.62, 3.75)], 2)
    body = loft('body', [sring(x, w, zb, zt, 28, 6.0, 0.08) for (x, w, zb, zt) in R], [M['paint'], M['trim']])
    assign(body, lambda c, n: 1 if (n.z < -0.6 or c.z < 0.78) else 0)
    subsurf(body, 1)
    sec = lambda x: (*interp(R, x), 6.0, 0.08)
    glass_patch('windscreen', sec, 12.35, 11.2, lambda x: 0.4, lambda x: math.pi - 0.4, M['glass'], 10, 14, k=1.015)
    panes, x = [], 8.6
    while x > -12.0:
        if not (6.9 < x < 8.2 or -11.0 < x < -9.8):
            panes.append((x, x - 1.5))
        x -= 1.75
    side_windows(M, 1.455, 2.2, 2.95, panes)
    for d in (7.6, -10.4):
        side_windows(M, 1.455, 0.85, 2.95, [(d + 0.6, d - 0.6)], m=door)
    for s in (1, -1):
        box('stripe', (-1.0, s * 1.455, 1.6), (23.0, 0.03, 0.26), acc, 0.0)
        box('stripe2', (-1.0, s * 1.455, 1.36), (23.0, 0.03, 0.1), red, 0.0)
        box('headlight', (12.7, s * 0.5, 1.45), (0.2, 0.3, 0.1), M['head'], 0.03, 1)
    for x in (4.0, -4.0):
        box('roofbox', (x, 0, 3.95), (3.0, 1.5, 0.26), M['chrome'], 0.08, 1)
    pantograph(M, -7.5, 3.85)
    bogie(M, 9.0); bogie(M, -10.0)


# ---------------------------------------------------------------- air
def helicopter():
    red = mat('paint', '#d32f2f', 0.25, 0.2, coat=0.8)
    white = mat('white', '#f4f6f9', 0.3, coat=0.4)
    glass = mat('glass', '#141c26', 0.05, 0.3)
    dark = mat('trim', '#24272d', 0.5)
    metal = mat('chrome', '#b8bec6', 0.3, 0.8)
    prof = [(4.0, 0.12, 1.55), (3.75, 0.7, 1.5), (3.1, 1.12, 1.58), (2.0, 1.3, 1.68), (0.5, 1.3, 1.75), (-0.8, 1.1, 1.85), (-1.8, 0.6, 2.05),
            (-3.0, 0.3, 2.15), (-6.2, 0.2, 2.3), (-6.6, 0.12, 2.35)]
    P = resample(prof, 2)
    ring = lambda x, r, zc, a: (x, r * 0.82 * math.cos(a), zc + r * math.sin(a))
    fus = loft('fuselage', [[ring(x, r, zc, 2 * math.pi * i / 22) for i in range(22)] for (x, r, zc) in P], [red, white])
    assign(fus, lambda c, n: 1 if c.z < 1.2 else 0)
    subsurf(fus, 1)

    def at(x):
        r, zc = interp([(a, b, c) for (a, b, c) in P], x)
        return r, zc
    # canopy: wraps the nose from the chin up over the roof front
    def canopy(u, v):
        x = 3.8 - u * 2.1
        r, zc = at(x)
        a = math.radians(-5 + v * 190)
        p = ring(x, r * 1.015, zc, a)
        return p
    patch('canopy', canopy, 10, 16, glass)
    blob('engine', (0.0, 0, 3.0), (1.6, 0.72, 0.5), red)
    cyl('mast', (0.2, 0, 3.55), 0.12, 0.5, metal, 'Z', 12)
    cyl('hub', (0.2, 0, 3.8), 0.3, 0.16, dark, 'Z', 16)
    box('blade', (0.2, 0, 3.85), (11.0, 0.32, 0.05), dark, 0.0)
    box('blade', (0.2, 0, 3.85), (0.32, 11.0, 0.05), dark, 0.0)
    fin = [fin_foil(-5.7, 1.5, 0, 2.3, 0.12), fin_foil(-6.6, 0.9, 0, 3.6, 0.1)]
    loft('fin', fin, [red])
    for s in (1, -1):
        loft('stab', [airfoil(-5.2, 0.9, 0.1 * s, 2.25, 0.12), airfoil(-5.4, 0.7, 1.0 * s, 2.3, 0.12)], [red])
    box('tailrotor', (-6.4, 0.32, 3.2), (1.5, 0.03, 0.12), dark, 0.0)
    box('tailrotor', (-6.4, 0.32, 3.2), (0.12, 0.03, 1.5), dark, 0.0)
    cyl('tailhub', (-6.4, 0.3, 3.2), 0.1, 0.08, dark, 'Y', 10)
    for s in (1, -1):
        limb('skid', [(2.6, s * 1.0, 0.35), (2.2, s * 1.0, 0.1), (-2.0, s * 1.0, 0.1)], [0.07, 0.07, 0.07], metal, seg=8)
        for x in (1.3, -0.9):
            limb('strut', [(x, s * 1.0, 0.1), (x, s * 0.75, 0.75)], [0.05, 0.05], metal, seg=6)
    box('stripe', (-4.5, 0, 2.25), (3.0, 0.46, 0.08), white, 0.02, 1)


def fuselage_windows(rad, xs, z, m, w=0.3, h=0.4, k=1.0):
    for s in (1, -1):
        for x in xs:
            r, zc = rad(x)
            yy = math.sqrt(max(r * r - (z / 1.04) ** 2, 0.01)) * s * k
            box('win', (x, yy, zc + z), (w, 0.1, h), m)


def privatejet():
    paint = mat('paint', '#f6f8fb', 0.22, coat=0.6)
    navy = mat('accent', '#1b2a4a', 0.3, coat=0.5)
    gold = mat('accent2', '#c9a24b', 0.3, 0.6)
    glass = mat('glass', '#141c26', 0.06, 0.2)
    metal = mat('metal', '#c3c9d2', 0.28, 0.75)
    grey = mat('wing', '#dde2e8', 0.32)
    dark = mat('dark', '#23272e', 0.45)
    prof = [(10.3, 0.05, 0.0), (10.0, 0.4, -0.02), (9.3, 0.8, -0.03), (8.2, 1.0, 0.0), (7.0, 1.05, 0.0), (-2.0, 1.05, 0.0), (-4.5, 0.95, 0.1),
            (-7.5, 0.6, 0.35), (-9.5, 0.3, 0.55), (-10.3, 0.1, 0.65)]
    P = resample(prof, 3)
    fus = loft('fuselage', [[(x, r * math.cos(a), zc + r * 1.04 * math.sin(a)) for a in [2 * math.pi * i / 22 for i in range(22)]] for (x, r, zc) in P], [paint, navy])
    assign(fus, lambda c, n: 1 if c.z < -0.55 else 0)
    subsurf(fus, 1)
    rad = lambda x: tuple(interp(P, x))
    def ws(u, v):
        x = 9.15 - 0.6 * u
        r, zc = rad(x)
        a = math.radians(-70 + 140 * v)
        e = abs(a) / math.radians(70)
        x -= 0.25 * e
        r, zc = rad(x)
        return (x, r * 1.015 * math.sin(a), zc + r * 1.04 * 1.015 * math.cos(a))
    patch('windscreen', ws, 4, 14, glass)
    fuselage_windows(rad, [6.2 - i * 0.95 for i in range(6)], 0.18, glass, 0.32, 0.36)
    for s in (1, -1):
        rs = []
        for x in [8.6 - i * 1.2 for i in range(15)]:
            r, zc = rad(x)
            pts = [(x, s * r * 1.008 * math.cos(math.radians(a)), zc + r * 1.04 * 1.008 * math.sin(math.radians(a))) for a in (-14, -6)]
            rs.append(pts + [(p[0], p[1] * 0.99, p[2]) for p in pts[::-1]])
        loft('stripe', rs, [gold])
    for sgn in (1, -1):
        secs = [airfoil(1.9, 3.8, 0.8, -0.6, 0.13), airfoil(-2.3, 1.1, 9.4, -0.12, 0.1), airfoil(-2.7, 0.7, 9.6, 1.2, 0.1)]
        loft('wing', secs if sgn > 0 else mirror_y(secs), [grey])
        y, z = 1.55 * sgn, 0.55
        nac = [(-4.4, 0.42), (-4.6, 0.52), (-5.6, 0.53), (-6.9, 0.42), (-7.5, 0.3)]
        loft('nacelle', [[(x, y + r * math.cos(a), z + r * math.sin(a)) for a in [2 * math.pi * i / 20 for i in range(20)]] for (x, r) in resample(nac, 2)], [paint])
        cyl('fan', (-4.42, y, z), 0.4, 0.06, dark, 'X', 20)
        box('pylon', (-5.8, 0.95 * sgn, 0.5), (1.6, 0.9, 0.18), paint, 0.06, 1)
    fin = [fin_foil(-6.6, 3.2, 0, 0.8, 0.12), fin_foil(-9.2, 1.9, 0, 3.6, 0.1)]
    loft('fin', fin, [navy])
    for sgn in (1, -1):
        secs = [airfoil(-8.95, 1.9, 0.0, 3.58, 0.1), airfoil(-10.2, 1.0, 3.6, 3.7, 0.1)]
        loft('stab', secs if sgn > 0 else mirror_y(secs), [navy])


def propplane():
    paint = mat('paint', '#f6f8fb', 0.25, coat=0.5)
    red = mat('accent', '#d0312d', 0.3, coat=0.5)
    M = common_mats('#f6f8fb')
    prof = [(4.0, 0.45, 0.55, 1.25), (3.6, 0.55, 0.5, 1.42), (2.6, 0.58, 0.46, 1.58), (1.8, 0.6, 0.45, 1.9), (0.0, 0.58, 0.5, 1.9),
            (-0.8, 0.5, 0.66, 1.62), (-2.5, 0.3, 0.95, 1.42), (-3.8, 0.15, 1.15, 1.45), (-4.1, 0.1, 1.2, 1.42)]
    R = resample(prof, 2)
    fus = loft('fuselage', [sring(x, w, zb, zt, 24, 3.0, 0.1) for (x, w, zb, zt) in R], [paint, red])
    assign(fus, lambda c, n: 1 if (1.0 < c.z < 1.14 and c.x < 3.2) else 0)
    subsurf(fus, 1)
    sec = lambda x: (*interp(R, x), 3.0, 0.1)
    glass_patch('windscreen', sec, 2.25, 1.75, lambda x: 0.55, lambda x: math.pi - 0.55, M['glass'], 6, 12, k=1.02)
    glass_patch('sidewin', sec, 1.6, -0.55, lambda x: angle_at_z(1.32, *sec(x)[1:3], 3.0), lambda x: 0.95, M['glass'], 10, 5, mirror=True)
    for sgn in (1, -1):
        secs = [airfoil(1.7, 1.6, 0.0, 1.98, 0.12), airfoil(1.65, 1.55, 3.0, 2.04, 0.12), airfoil(1.5, 1.3, 5.5, 2.1, 0.12)]
        loft('wing', secs if sgn > 0 else mirror_y(secs), [paint])
        loft('wingtip', [airfoil(1.5, 1.3, 5.2 * sgn, 2.09, 0.125), airfoil(1.5, 1.3, 5.5 * sgn, 2.1, 0.125)], [red])
        limb('strut', [(1.0, sgn * 0.58, 0.62), (1.0, sgn * 2.7, 1.95)], [0.04, 0.04], M['chrome'], seg=6)
        limb('gear', [(0.5, sgn * 0.55, 0.62), (0.4, sgn * 1.15, 0.28)], [0.04, 0.04], M['chrome'], seg=6)
        t = cyl('tyre', (0.4, sgn * 1.18, 0.25), 0.25, 0.14, M['tyre'], 'Y', 18)
        blob('spat', (0.42, sgn * 1.18, 0.32), (0.4, 0.12, 0.2), paint)
    limb('nosegear', [(3.4, 0, 0.6), (3.45, 0, 0.25)], [0.04, 0.04], M['chrome'], seg=6)
    cyl('nosetyre', (3.45, 0, 0.2), 0.2, 0.1, M['tyre'], 'Y', 16)
    for sgn in (1, -1):
        loft('stab', [airfoil(-3.2, 1.1, 0.1 * sgn, 1.3, 0.1), airfoil(-3.5, 0.75, 1.75 * sgn, 1.32, 0.1)], [paint])
    loft('fin', [fin_foil(-2.8, 1.5, 0, 1.4, 0.1), fin_foil(-3.9, 0.9, 0, 2.7, 0.1)], [red])
    cyl('spinner', (4.15, 0, 0.92), 0.22, 0.4, red, 'X', 16, r2=0.03)
    box('prop', (4.12, 0, 0.92), (0.04, 0.16, 1.85), M['trim'], 0.02, 1)


# ---------------------------------------------------------------- sea
def sailboat():
    white = mat('paint', '#f6f8fb', 0.25, coat=0.5)
    navy = mat('accent', '#1d3f86', 0.3, coat=0.4)
    teak = mat('deck', '#b48a5a', 0.6)
    sail = mat('sail', '#fbfbf7', 0.7)
    glass = mat('glass', '#141c26', 0.06, 0.3)
    metal = mat('chrome', '#cfd4da', 0.2, 0.9)
    prof = [(5.6, 0.1, 1.2, 1.75), (5.0, 0.9, 0.6, 1.72), (3.8, 1.5, 0.25, 1.66), (2.0, 1.78, 0.05, 1.6), (0.0, 1.8, 0.0, 1.58),
            (-2.5, 1.7, 0.1, 1.6), (-4.5, 1.45, 0.4, 1.64), (-5.4, 1.3, 0.7, 1.66)]
    hull = loft('hull', [sring(x, w, zb, zt, 24, 2.6, 0.0) for (x, w, zb, zt) in resample(prof, 2)], [white, navy, teak])
    assign(hull, lambda c, n: 2 if n.z > 0.9 else (1 if c.z < 0.75 else 0))
    subsurf(hull, 1)
    slab('cabin', 0.3, 3.6, 2.2, 1.55, 0.5, white, 4.0, 24, 0.7)
    slab('cabinwin', 0.3, 3.62, 2.22, 1.72, 0.16, glass, 4.0, 24, 0.7)
    cyl('mast', (1.2, 0, 8.8), 0.1, 14.4, metal, 'Z', 10)
    limb('boom', [(1.15, 0, 3.0), (-3.7, 0, 3.0)], [0.07, 0.06], metal, seg=8)
    tri_sheet('mainsail', [(1.08, 0, 3.1), (-3.55, 0, 3.1), (1.08, 0, 15.6)], sail)
    tri_sheet('jib', [(1.3, 0, 13.6), (1.42, 0, 2.3), (5.25, 0, 1.85)], sail)
    limb('forestay', [(1.2, 0, 15.9), (5.5, 0, 1.8)], [0.015, 0.015], metal, seg=4)


def yacht():
    white = mat('paint', '#f6f8fb', 0.22, coat=0.6)
    navy = mat('accent', '#1d2c4e', 0.3, coat=0.6)
    teak = mat('deck', '#b48a5a', 0.6)
    glass = mat('glass', '#141c26', 0.05, 0.3)
    metal = mat('chrome', '#cfd4da', 0.2, 0.9)
    prof = [(11.2, 0.2, 2.4, 3.3), (10.2, 1.4, 1.0, 3.2), (8.5, 2.3, 0.4, 3.05), (6.0, 2.7, 0.1, 2.9), (0.0, 2.75, 0.0, 2.8),
            (-8.0, 2.7, 0.1, 2.8), (-10.6, 2.6, 0.4, 2.8), (-11.0, 2.5, 0.6, 2.8)]
    hull = loft('hull', [sring(x, w, zb, zt, 24, 4.0, 0.0) for (x, w, zb, zt) in resample(prof, 2)], [white, navy, teak])
    assign(hull, lambda c, n: 2 if n.z > 0.9 else (1 if c.z < 1.0 else 0))
    subsurf(hull, 1)
    slab('deck1', -1.0, 13.0, 4.6, 2.8, 1.9, white, 5.0, 36, 0.45)
    slab('band1', -1.0, 13.1, 4.7, 3.25, 0.95, glass, 5.0, 36, 0.45)
    slab('deck2', -2.0, 7.6, 4.0, 4.7, 1.3, white, 5.0, 32, 0.5)
    slab('band2', -2.0, 7.7, 4.1, 4.95, 0.7, glass, 5.0, 32, 0.5)
    slab('hardtop', -2.6, 6.4, 4.3, 6.15, 0.18, white, 5.0, 28, 0.6)
    for x in (-0.4, -4.8):
        for s in (1, -1):
            cyl('post', (x, s * 1.9, 5.4), 0.06, 1.5, metal, 'Z', 8)
    blob('radar', (-2.8, 0, 6.5), (0.5, 0.35, 0.25), white)
    for s in (1, -1):
        limb('rail', [(9.8, s * 1.1, 3.6), (6.0, s * 2.45, 3.4), (1.0, s * 2.55, 3.35)], [0.03, 0.03, 0.03], metal, seg=6)


# ---------------------------------------------------------------- bicycle
def bicycle():
    frame = mat('paint', '#1aa39a', 0.25, 0.3, coat=0.8)
    M = common_mats('#1aa39a')
    jersey = mat('jersey', '#f4c430', 0.6)
    shorts = mat('shorts', '#23262b', 0.7)
    skin = mat('skin', '#c98d63', 0.6)
    helmet = mat('helmet', '#f4f6f9', 0.25, coat=0.8)
    shoes = mat('shoes', '#2b2f36', 0.5)
    for x in (0.53, -0.53):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.33, minor_radius=0.022, major_segments=32, minor_segments=8,
                                         location=(x, 0, 0.35), rotation=(math.pi / 2, 0, 0))
        t = bpy.context.active_object; t.data.materials.append(M['tyre'])
        for p in t.data.polygons:
            p.use_smooth = True
        cyl('hub', (x, 0, 0.35), 0.04, 0.1, M['chrome'], 'Y', 10)
        for k in range(8):  # spokes
            a = math.pi * k / 8
            limb('spoke', [(x + 0.31 * math.cos(a), 0, 0.35 + 0.31 * math.sin(a)), (x - 0.31 * math.cos(a), 0, 0.35 - 0.31 * math.sin(a))], [0.004, 0.004], M['chrome'], seg=4)
    BB, SC, HT, HB = (-0.05, 0, 0.32), (-0.2, 0, 0.86), (0.4, 0, 0.95), (0.45, 0, 0.74)
    for a, b in [(BB, SC), (BB, HB), (SC, HT), (HT, HB), (HB, (0.53, 0, 0.35))]:
        limb('tube', [a, b], [0.022, 0.022], frame, seg=8)
    for s in (1, -1):
        limb('stay', [(BB[0], s * 0.05, BB[2]), (-0.53, s * 0.05, 0.35)], [0.015, 0.015], frame, seg=6)
        limb('stay', [(SC[0], s * 0.04, SC[2] - 0.04), (-0.53, s * 0.05, 0.35)], [0.014, 0.014], frame, seg=6)
    limb('stem', [HT, (0.46, 0, 1.0)], [0.02, 0.02], M['trim'], seg=6)
    limb('bars', [(0.46, 0.26, 1.0), (0.48, 0, 1.0), (0.46, -0.26, 1.0)], [0.016, 0.018, 0.016], M['trim'], seg=6)
    blob('saddle', (-0.23, 0, 0.92), (0.13, 0.065, 0.03), M['trim'])
    cyl('crank', (BB[0], 0, BB[2]), 0.1, 0.03, M['chrome'], 'Y', 16)
    # rider: leaning forward, one pedal up and one down
    blob('hips', (-0.2, 0, 0.98), (0.12, 0.15, 0.1), shorts)
    limb('torso', [(-0.18, 0, 1.02), (0.0, 0, 1.25), (0.14, 0, 1.38)], [0.13, 0.14, 0.13], jersey, seg=12)
    for s in (1, -1):
        limb('arm', [(0.12, s * 0.17, 1.36), (0.28, s * 0.22, 1.18), (0.44, s * 0.25, 1.02)], [0.045, 0.04, 0.035], jersey)
        blob('hand', (0.46, s * 0.25, 1.01), (0.035, 0.03, 0.03), skin)
    limb('legUp', [(-0.18, 0.09, 0.98), (0.16, 0.12, 0.88), (-0.02, 0.12, 0.44)], [0.06, 0.05, 0.04], skin)
    limb('legDown', [(-0.18, -0.09, 0.98), (0.06, -0.12, 0.66), (0.0, -0.12, 0.2)], [0.06, 0.05, 0.04], skin)
    blob('shoeUp', (0.02, 0.12, 0.42), (0.1, 0.045, 0.04), shoes)
    blob('shoeDown', (0.04, -0.12, 0.18), (0.1, 0.045, 0.04), shoes)
    limb('neck', [(0.16, 0, 1.4), (0.2, 0, 1.47)], [0.04, 0.04], skin)
    blob('head', (0.24, 0, 1.53), (0.09, 0.08, 0.09), skin)
    blob('helmet', (0.22, 0, 1.58), (0.13, 0.1, 0.08), helmet)


FLEET = {
    'hatchback': hatchback, 'suv': suv, 'sportscar': sportscar, 'pickup': pickup,
    'citybus': citybus, 'doubledecker': doubledecker, 'motorhome': motorhome, 'deliverytruck': deliverytruck,
    'tram': tram, 'train': train,
    'helicopter': helicopter, 'privatejet': privatejet, 'propplane': propplane,
    'sailboat': sailboat, 'yacht': yacht, 'bicycle': bicycle,
}
