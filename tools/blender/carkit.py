"""Kit de modelagem compartilhado pelos carros das equipes (teamcar.py).
Mesmas primitivas do evo26.py (loft de superelipses, asas NACA, placas, tubos, torno, booleanas),
no sistema do jogo: +z = frente, +y = cima, +x = esquerda do piloto. G() converte para o Blender.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

FRONT_Z, REAR_Z = 1.7, -1.7
TRACK_F, TRACK_R = 0.8, 0.775
R = 0.36
W_F, W_R = 0.365, 0.405


def G(x, y, z):
    """jogo -> Blender"""
    return Vector((x, -z, y))


MATS = {}
col = None


def reset():
    """cena vazia com os materiais de nome estável (o jogo troca pelos dele)"""
    global col
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.context.scene.collection
    MATS.clear()
    mat('paint', (0.016, 0.024, 0.046), 0.22, 0.28, 0.72)
    mat('accent', (0.94, 0.61, 0.012), 0.03, 0.2, 0.85)
    mat('carbon', (0.02, 0.022, 0.025), 0.25, 0.33, 0.45)
    mat('dark', (0.004, 0.004, 0.005), 0.0, 0.6)
    mat('glass', (0.3, 0.4, 0.5), 1.0, 0.05)
    mat('titanium', (0.05, 0.05, 0.055), 0.8, 0.32)
    mat('rainlight', (0.25, 0.0, 0.0), 0.0, 0.4, emit=(1, 0.1, 0.05))

def mat(name, color, metal=0.0, rough=0.5, coat=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 4
    MATS[name] = m
    return m


def obj_from_bm(bm, name, material, smooth=True, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    me.materials.append(MATS[material])
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if parent:
        ob.parent = parent
    return ob


def add_mod(ob, kind, **kw):
    if kind == 'WEIGHTED_NORMAL' and hasattr(ob.data, 'use_auto_smooth'):
        ob.data.use_auto_smooth = True
    m = ob.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def apply_all(ob):
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


# ------------------------------------------------------------------ primitivas
def superellipse(z, w, yb, yt, cx=0.0, n=2.4, nb=3.0, seg=24):
    pts = []
    h = (yt - yb) / 2
    yc = (yt + yb) / 2
    for j in range(seg):
        t = j / seg * math.tau
        c, s = math.cos(t), math.sin(t)
        e = n if s >= 0 else nb
        x = cx + w * math.copysign(abs(c) ** (2 / e), c)
        y = yc + h * math.copysign(abs(s) ** (2 / e), s)
        pts.append((x, y, z))
    return pts


def loft(name, sections, material, seg=24, subsurf=2, crease_ends=False):
    """sections: lista de dicts {z,w,yb,yt,cx,n,nb} (jogo). Malha de controle + subdivisão."""
    bm = bmesh.new()
    rings = []
    for s in sections:
        ring = [bm.verts.new(G(*p)) for p in superellipse(s['z'], s['w'], s['yb'], s['yt'], s.get('cx', 0), s.get('n', 2.4), s.get('nb', 3.0), seg)]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(seg):
            bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(bm, name, material)
    if subsurf:
        add_mod(ob, 'SUBSURF', levels=subsurf, render_levels=subsurf)
    return ob


def S(z, w, yb, yt, **k):
    d = dict(z=z, w=w, yb=yb, yt=yt)
    d.update(k)
    return d


def naca(m, p, t, n=24):
    up, lo = [], []
    for i in range(n + 1):
        x = (1 - math.cos(i / n * math.pi)) / 2
        yt = 5 * t * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        yc = (m / (p * p)) * (2 * p * x - x * x) if x < p else (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x)
        up.append((x, yc + yt))
        lo.append((x, yc - yt))
    return list(reversed(up)) + lo[1:-1]


def wing(name, stations, profile, material='carbon', bevel=True):
    """stations: [(x, z_le, y_le, chord, angle)] — perfil invertido (downforce), corda para trás (-z)."""
    bm = bmesh.new()
    rings = []
    for (x, z, y, c, a) in stations:
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for (u, v) in profile:
            lu, lv = u * c, -v * c
            ring.append(bm.verts.new(G(x, y + lu * sa + lv * ca, z - lu * ca + lv * sa)))
        rings.append(ring)
    n = len(profile)
    for A, B in zip(rings, rings[1:]):
        for j in range(n):
            bm.faces.new((A[j], A[(j + 1) % n], B[(j + 1) % n], B[j]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(bm, name, material)
    if bevel:
        add_mod(ob, 'WEIGHTED_NORMAL', keep_sharp=True)
    return ob


def mirrored(span, n, f):
    out = []
    for i in range(n + 1):
        x = -span + 2 * span * i / n
        out.append(f(x, abs(x) / span))
    return out


def plate(name, fn, thick, nu=24, nv=10, material='carbon', subsurf=1):
    """superfície paramétrica fn(u,v)->(x,y,z) do jogo, com espessura (solidify) e bordas arredondadas"""
    bm = bmesh.new()
    grid = [[bm.verts.new(G(*fn(i / nu, j / nv))) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    ob = obj_from_bm(bm, name, material)
    add_mod(ob, 'SOLIDIFY', thickness=thick, offset=0)
    if subsurf:
        add_mod(ob, 'SUBSURF', levels=subsurf, render_levels=subsurf)
    return ob


def tube(name, pts, radius, material='carbon', flat=1.0, res=12, closed=False):
    """tubo por pontos (jogo); flat < 1 achata a seção (perfil aerodinâmico)"""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY' if len(pts) == 2 else 'BEZIER')
    if len(pts) == 2:
        sp.points.add(1)
        for p, q in zip(sp.points, pts):
            p.co = (*G(*q), 1)
    else:
        sp.bezier_points.add(len(pts) - 1)
        for b, q in zip(sp.bezier_points, pts):
            b.co = G(*q)
            b.handle_left_type = b.handle_right_type = 'AUTO'
    sp.use_cyclic_u = closed
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    cu.resolution_u = res
    cu.use_fill_caps = True
    ob = bpy.data.objects.new(name, cu)
    col.objects.link(ob)
    cu.materials.append(MATS[material])
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.convert(target='MESH')
    ob.select_set(False)
    if flat != 1.0:
        # achata na direção vertical da peça (aprox.: escala em y do jogo = z do Blender)
        me = ob.data
        c = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
        for v in me.vertices:
            v.co.z = c.z + (v.co.z - c.z) * flat
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def lathe(name, profile, material, seg=64, axis_center=(0, 0, 0)):
    """perfil [(raio, x_lateral)] girado em torno do eixo lateral (x do jogo) — rodas"""
    bm = bmesh.new()
    rings = []
    for k in range(seg):
        a = k / seg * math.tau
        ring = []
        for (r, xl) in profile:
            ring.append(bm.verts.new(Vector((xl, math.cos(a) * r, math.sin(a) * r)) + Vector(axis_center)))
        rings.append(ring)
    n = len(profile)
    for k in range(seg):
        A, B = rings[k], rings[(k + 1) % seg]
        for j in range(n - 1):
            bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, material)


def boolean(target, cutter, op='DIFFERENCE'):
    apply_all(target)
    apply_all(cutter)
    m = target.modifiers.new('bool', 'BOOLEAN')
    m.operation = op
    m.object = cutter
    m.solver = 'EXACT'
    if hasattr(m, 'material_mode'):
        m.material_mode = 'TRANSFER'
    apply_all(target)
    bpy.data.objects.remove(cutter, do_unlink=True)


def box_cutter(name, cx, cy, cz, sx, sy, sz, material='dark', bevel=0.02):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sz, v.co.z * sy))  # jogo (x, y, z) -> Blender (x, -z, y): sz em y
    ob = obj_from_bm(bm, name, material, smooth=False)
    ob.location = G(cx, cy, cz)
    if bevel:
        add_mod(ob, 'BEVEL', width=bevel, segments=3)
    return ob


