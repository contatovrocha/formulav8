"""
EVO-26 — modelagem procedural no Blender (rodar: blender -b -P tools/blender/evo26.py -- <saida_dir>)

Coordenadas escritas no sistema do jogo (metros): +z = frente, +y = cima, +x = esquerda do piloto.
Convertidas para o Blender (Z para cima, frente = -Y) para que o exportador glTF devolva o sistema do jogo.

Cotas travadas (prancha REV. B): comprimento 5.630, entre-eixos 3.400, balanço dianteiro 1.229,
traseiro 1.001, pneus 720 mm (365/405 mm de largura), disco 270 mm, bitolas 1.600/1.550.

Nós exportados (o jogo procura por nome):
  Body            carroceria estática (todas as peças fixas)
  Wheel_FL/FR/RL/RR   pneu + aro (origem no cubo; gira no eixo x)
  Corner_FL/FR/RL/RR  manga, disco, pinça e tambor (origem no cubo; esterça, não gira)
Materiais (o jogo troca pelos dele, com as cores da equipe): paint, accent, carbon, dark, rubber,
  rim, titanium, disc, glass, rainlight, sidewall
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp'
os.makedirs(OUT, exist_ok=True)

FRONT_Z, REAR_Z = 1.7, -1.7
TRACK_F, TRACK_R = 0.8, 0.775
R = 0.36
W_F, W_R = 0.365, 0.405


def G(x, y, z):
    """jogo -> Blender"""
    return Vector((x, -z, y))


# ------------------------------------------------------------------ cena / materiais
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

MATS = {}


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


mat('paint', (0.016, 0.024, 0.046), 0.22, 0.28, 0.72)   # valores do pipeline de realismo (realism.py)
mat('accent', (0.94, 0.61, 0.012), 0.03, 0.2, 0.85)
mat('carbon', (0.02, 0.022, 0.025), 0.25, 0.33, 0.45)
mat('dark', (0.004, 0.004, 0.005), 0.0, 0.6)
mat('rubber', (0.022, 0.022, 0.025), 0.0, 0.58)
mat('sidewall', (0.007, 0.007, 0.007), 0.0, 0.55)
mat('rim', (0.03, 0.032, 0.035), 0.9, 0.3)
mat('titanium', (0.05, 0.05, 0.055), 0.8, 0.32)
mat('disc', (0.03, 0.03, 0.03), 0.3, 0.55)
mat('glass', (0.3, 0.4, 0.5), 1.0, 0.05)
mat('rainlight', (0.25, 0.0, 0.0), 0.0, 0.4, emit=(1, 0.1, 0.05))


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


parts = []  # peças da carroceria (vão virar "Body")

# ------------------------------------------------------------------ [02]/[04] bico + monocoque + tampa do motor
nose_tip = loft('nose_tip', [
    S(2.94, 0.07, 0.1, 0.17, n=3, nb=4), S(2.88, 0.085, 0.1, 0.19, n=3, nb=4), S(2.7, 0.098, 0.11, 0.235, n=3, nb=4),
    S(2.6, 0.1005, 0.1145, 0.2525, n=3, nb=4)], 'accent', seg=28)
parts.append(nose_tip)

tub = loft('tub', [
    S(2.62, 0.1, 0.115, 0.252, n=3, nb=4), S(2.45, 0.108, 0.13, 0.295, n=3, nb=3.5), S(2.15, 0.118, 0.15, 0.37, n=2.8),
    S(1.85, 0.126, 0.17, 0.435), S(1.609, 0.13, 0.19, 0.48), S(1.3, 0.24, 0.15, 0.56, n=2.6), S(0.9, 0.31, 0.1, 0.62, n=3),
    S(0.5, 0.35, 0.09, 0.655, n=3.2), S(0.1, 0.35, 0.09, 0.66, n=3.2), S(-0.3, 0.34, 0.09, 0.69, n=3), S(-0.571, 0.3, 0.1, 0.69),
    S(-1.0, 0.23, 0.12, 0.62), S(-1.5, 0.16, 0.16, 0.55), S(-1.95, 0.11, 0.2, 0.48), S(-2.3, 0.07, 0.26, 0.42), S(-2.45, 0.025, 0.31, 0.36)],
    'paint', seg=32)
# abertura do cockpit (corte real) com borda
cut = loft('cockpit_cut', [S(0.56, 0.05, 0.5, 0.9), S(0.48, 0.2, 0.5, 0.95, n=4), S(0.1, 0.232, 0.5, 0.95, n=4), S(-0.06, 0.2, 0.5, 0.95, n=4), S(-0.12, 0.06, 0.5, 0.95)], 'dark', seg=24, subsurf=1)
boolean(tub, cut)
parts.append(tub)
# interior do cockpit (banco/assoalho escuro) e encosto de cabeça
parts.append(loft('cockpit_inner', [S(0.5, 0.1, 0.25, 0.4), S(0.3, 0.21, 0.2, 0.55, n=4), S(-0.05, 0.2, 0.2, 0.6, n=4), S(-0.1, 0.1, 0.3, 0.6)], 'dark', seg=20))
for sx in (1, -1):
    parts.append(loft(f'headrest_{sx}', [S(0.12, 0.02, 0.6, 0.69, cx=sx * 0.2), S(0.0, 0.055, 0.6, 0.72, cx=sx * 0.205), S(-0.1, 0.05, 0.62, 0.71, cx=sx * 0.2), S(-0.15, 0.015, 0.64, 0.69, cx=sx * 0.2)], 'carbon', seg=16))

# airbox / célula de capotamento com entrada amarela recortada
airbox = loft('airbox', [S(0.06, 0.098, 0.62, 0.95), S(-0.12, 0.124, 0.6, 0.975), S(-0.55, 0.11, 0.6, 0.91), S(-1.05, 0.062, 0.56, 0.76), S(-1.5, 0.02, 0.5, 0.6)], 'paint', seg=28)
boolean(airbox, loft('airbox_mouth', [S(0.2, 0.075, 0.675, 0.925, n=2.6), S(0.0, 0.075, 0.675, 0.925, n=2.6), S(-0.08, 0.06, 0.7, 0.9)], 'dark', seg=20, subsurf=1))
parts.append(airbox)
parts.append(loft('airbox_lip', [S(0.075, 0.102, 0.628, 0.958, n=2.3), S(0.04, 0.112, 0.615, 0.965, n=2.3), S(0.0, 0.118, 0.61, 0.97, n=2.3)], 'accent', seg=28, subsurf=1))
boolean(parts[-1], loft('lip_cut', [S(0.2, 0.08, 0.67, 0.93, n=2.6), S(-0.1, 0.08, 0.67, 0.93, n=2.6)], 'dark', seg=20, subsurf=1))
# câmera T (amarela) e antena
parts.append(loft('tcam', [S(-0.02, 0.06, 0.985, 0.995, n=4), S(-0.06, 0.1, 0.98, 1.008, n=4), S(-0.1, 0.06, 0.985, 0.995, n=4)], 'accent', seg=16, subsurf=1))
# barbatana do motor
parts.append(plate('shark_fin', lambda u, v: (0, 0.62 + v * (0.24 - u * 0.2) + 0.02, -0.7 - u * 1.25), 0.01, 20, 6, 'paint'))

# ------------------------------------------------------------------ [07] sidepods com entrada recortada, rebaixo e aletas
for sx in (1, -1):
    sp = loft(f'sidepod_{sx}', [
        S(0.64, 0.13, 0.42, 0.6, cx=sx * 0.48, n=5, nb=2.2), S(0.5, 0.21, 0.36, 0.615, cx=sx * 0.48, n=5, nb=1.7),
        S(0.1, 0.23, 0.31, 0.6, cx=sx * 0.47, n=5, nb=1.5), S(-0.4, 0.2, 0.26, 0.5, cx=sx * 0.4, n=4.5, nb=1.6),
        S(-0.85, 0.13, 0.22, 0.4, cx=sx * 0.3, n=4), S(-0.99, 0.08, 0.22, 0.34, cx=sx * 0.26)], 'paint', seg=32)
    # boca do radiador (fenda horizontal) — corte com profundidade
    boolean(sp, box_cutter(f'inlet_cut_{sx}', sx * 0.53, 0.545, 0.66, 0.2, 0.085, 0.3, bevel=0.03))
    # aletas de refrigeração recortadas no topo
    for k in range(6):
        z = -0.06 - k * 0.075
        tt = (0.1 - z) / 0.5
        y = 0.6 + (0.5 - 0.6) * tt
        cx = 0.52 + (0.45 - 0.52) * tt
        boolean(sp, box_cutter(f'louvre_{sx}_{k}', sx * cx, y, z, 0.17, 0.05, 0.022, bevel=0.004))
    parts.append(sp)
    # radiador visível no fundo da boca
    parts.append(plate(f'radiator_{sx}', lambda u, v, sx=sx: (sx * (0.42 + 0.2 * u), 0.51 + 0.07 * v, 0.5), 0.01, 6, 3, 'dark', 0))
    # retrovisor: carenagem, espelho e hastes
    parts.append(loft(f'mirror_{sx}', [S(0.86, 0.01, 0.75, 0.76, cx=sx * 0.5), S(0.8, 0.075, 0.728, 0.785, cx=sx * 0.5, n=3), S(0.7, 0.06, 0.733, 0.78, cx=sx * 0.5, n=3), S(0.64, 0.012, 0.75, 0.76, cx=sx * 0.5)], 'paint', seg=20))
    parts.append(plate(f'mirror_glass_{sx}', lambda u, v, sx=sx: (sx * (0.45 + 0.1 * u), 0.737 + 0.04 * v, 0.638), 0.004, 4, 2, 'glass', 0))
    parts.append(tube(f'mirror_stalk_{sx}', [(sx * 0.3, 0.64, 0.78), (sx * 0.46, 0.74, 0.76)], 0.02, 'carbon', flat=0.45))
    # defletores (bargeboards)
    for k, x0 in enumerate((0.6, 0.69, 0.78)):
        parts.append(plate(f'barge_{sx}_{k}', lambda u, v, sx=sx, x0=x0, k=k: (sx * (x0 + 0.05 * u * u + 0.015 * k * u), 0.07 + v * (0.2 - 0.05 * k) * math.sin(math.pi * (0.15 + 0.85 * u)), 1.18 - u * 0.55), 0.008, 14, 6))
    # câmera lateral do bico
    parts.append(loft(f'nosecam_{sx}', [S(2.36, 0.005, 0.24, 0.25, cx=sx * 0.12), S(2.32, 0.018, 0.23, 0.265, cx=sx * 0.125), S(2.22, 0.016, 0.235, 0.26, cx=sx * 0.12), S(2.18, 0.004, 0.245, 0.25, cx=sx * 0.115)], 'carbon', seg=16))

# ------------------------------------------------------------------ [08] assoalho Venturi, borda, prancha, difusor
def floor_hw(z):
    if z > 0.6:
        return 0.35 + 0.475 * min(1, (1.3 - z) / 0.7) ** 0.6
    if z > -1.4:
        return 0.825
    return 0.825 - 0.27 * ((-1.4 - z) / 0.95)


parts.append(plate('floor', lambda u, v: ((v * 2 - 1) * floor_hw(1.3 - u * 3.65), 0.06 + 0.035 * abs(v * 2 - 1) ** 10, 1.3 - u * 3.65), 0.02, 48, 16, 'carbon', 1))
for sx in (1, -1):
    # asa da borda do assoalho (edge wing) com ondulação
    parts.append(plate(f'floor_edge_{sx}', lambda u, v, sx=sx: (sx * (floor_hw(0.9 - u * 2.2) + 0.01), 0.07 + v * 0.06 + 0.004 * math.sin(u * 14), 0.9 - u * 2.2), 0.008, 30, 3))
    # cercas sob o assoalho (entrada dos túneis)
    for k, x0 in enumerate((0.18, 0.3, 0.42, 0.54)):
        parts.append(plate(f'fence_{sx}_{k}', lambda u, v, sx=sx, x0=x0: (sx * (x0 + 0.12 * u), 0.02 + 0.04 * v, 1.25 - u * 0.6), 0.008, 10, 2, 'carbon', 0))
parts.append(plate('plank', lambda u, v: ((v * 2 - 1) * 0.15, 0.045, 1.2 - u * 2.6), 0.012, 20, 4, 'dark', 0))
parts.append(plate('diffuser', lambda u, v: ((v * 2 - 1) * 0.55, 0.075 + 0.3 * u * u, -1.45 - u * 0.95), 0.012, 20, 10, 'carbon', 1))
for fx in (-0.5, -0.25, 0.0, 0.25, 0.5):
    parts.append(plate(f'strake_{fx}', lambda u, v, fx=fx: (fx, 0.075 + 0.3 * u * u - 0.02 + v * (0.04 + 0.1 * u), -1.45 - u * 0.95), 0.008, 16, 3, 'carbon', 0))
# T-tray
parts.append(plate('ttray', lambda u, v: ((v * 2 - 1) * (0.2 - 0.06 * u), 0.05, 1.65 - u * 0.45), 0.014, 10, 6))

# ------------------------------------------------------------------ [01] asa dianteira: 4 elementos encadeados + endplates + flap adjusters
fw_span = 2.009 / 2
front_flaps = []  # 2 flaps de cima: aerodinâmica ativa (abrem na reta)
els = [(0.3, 2.93, 0.075, 0.05)]
for c, a in ((0.2, 0.3), (0.15, 0.55), (0.12, 0.8)):
    pc, pz, py, pa = els[-1]
    els.append((c, pz - pc * math.cos(pa) + 0.045, py + pc * math.sin(pa) + 0.012, a))
for k, (c, z0, y0, a0) in enumerate(els):
    def st(x, s, k=k, c=c, z0=z0, y0=y0, a0=a0):
        tip = max(0, min(1, (s - 0.62) / 0.38)) ** 2 * (3 - 2 * max(0, min(1, (s - 0.62) / 0.38)))
        mid = 1 if k == 0 else max(0, min(1, (s - 0.08) / 0.22))
        return (x, z0 - 0.08 * tip * k + 0.03 * (1 - mid), y0 + 0.1 * tip * (k + 1) / 2, c * (0.35 + 0.65 * mid if k else 1) * (1 - 0.25 * tip), a0 + 0.25 * tip)
    wobj = wing(f'fw_{k}', mirrored(fw_span - 0.015, 60, st), naca(0.08, 0.4, 0.12 if k == 0 else 0.09))
    (front_flaps if k >= 2 else parts).append(wobj)
for sx in (1, -1):
    ep = plate(f'fw_endplate_{sx}', lambda u, v, sx=sx: (sx * (fw_span - 0.02) - sx * 0.02 * v, 0.04 + v * (0.24 - 0.1 * u), 2.94 - u * 0.62), 0.012, 20, 8, 'carbon', 0)
    add_mod(ep, 'BEVEL', width=0.004, segments=2)
    parts.append(ep)
    parts.append(plate(f'fw_pylon_{sx}', lambda u, v, sx=sx: (sx * 0.06, 0.1 + v * 0.1, 2.68 - u * 0.25), 0.012, 8, 4))
    parts.append(tube(f'fw_adjuster_{sx}', [(sx * 0.3, 0.12, 2.62), (sx * 0.3, 0.27, 2.45)], 0.008, 'titanium'))

# ------------------------------------------------------------------ [13] asa traseira + DRS + beam wing + pilone
rw_span = 1.05 / 2
def tipdrop(s):
    t = max(0, min(1, (s - 0.78) / 0.22))
    return t * t * (3 - 2 * t)
parts.append(wing('rw_main', mirrored(rw_span, 50, lambda x, s: (x, -2.2 + 0.02 * tipdrop(s), 0.83 - 0.16 * tipdrop(s) ** 1.5, 0.33 - 0.08 * tipdrop(s), 0.16 + 0.5 * tipdrop(s))), naca(0.08, 0.4, 0.12)))
rear_flap = (wing('rw_drs', mirrored(rw_span - 0.03, 50, lambda x, s: (x, -2.47, 0.845 - 0.1 * tipdrop(s) ** 1.5, 0.21 - 0.05 * tipdrop(s), 0.62 + 0.3 * tipdrop(s))), naca(0.06, 0.4, 0.09)))
for sx in (1, -1):
    ep = plate(f'rw_endplate_{sx}', lambda u, v, sx=sx: (sx * rw_span, 0.41 + v * 0.55 - 0.08 * u * v, -2.12 - u * 0.57), 0.016, 18, 16, 'carbon', 0)
    apply_all(ep)
    for k in range(5):  # fendas (louvres) na endplate
        boolean(ep, box_cutter(f'ep_slot_{sx}_{k}', sx * rw_span, 0.5 + k * 0.05, -2.2, 0.06, 0.012, 0.16, bevel=0.003))
    parts.append(ep)
for y, z, c in ((0.43, -2.32, 0.16), (0.5, -2.45, 0.12)):
    parts.append(wing(f'beam_{y}', mirrored(0.42, 30, lambda x, s, y=y, z=z, c=c: (x, z, y - 0.03 * s * s, c, 0.22)), naca(0.06, 0.4, 0.1)))
parts.append(plate('swan_neck', lambda u, v: (0, 0.36 + u * 0.52 + 0.04 * math.sin(u * math.pi), -2.1 - u * 0.2 - v * (0.16 - 0.06 * u)), 0.018, 14, 6))
parts.append(loft('drs_pod', [S(-2.36, 0.005, 0.86, 0.87), S(-2.4, 0.022, 0.85, 0.9), S(-2.5, 0.02, 0.855, 0.895), S(-2.53, 0.004, 0.87, 0.88)], 'carbon', seg=12))
# escape central, wastegates e luz de chuva
parts.append(lathe('exhaust', [(0.06, -0.12), (0.062, 0.0), (0.06, 0.12), (0.052, 0.12)], 'titanium', 32))
parts[-1].data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))       # eixo do cano: lateral -> longitudinal
parts[-1].data.transform(Matrix.Translation(G(0, 0.36, -2.46)))
for sx in (1, -1):
    parts.append(tube(f'wastegate_{sx}', [(sx * 0.08, 0.41, -2.37), (sx * 0.08, 0.41, -2.53)], 0.022, 'titanium'))
parts.append(plate('rain_light', lambda u, v: ((u - 0.5) * 0.12, 0.26 + v * 0.05, -2.52), 0.02, 4, 2, 'rainlight', 0))

# ------------------------------------------------------------------ [06] halo (seção achatada) com pilar central
parts.append(tube('halo', [(-0.31, 0.6, -0.16), (-0.31, 0.83, 0.1), (-0.22, 0.92, 0.36), (0, 0.94, 0.46), (0.22, 0.92, 0.36), (0.31, 0.83, 0.1), (0.31, 0.6, -0.16)], 0.027, 'paint', flat=1.0, res=16))
# pilar central fino (seção de lâmina: ~20 mm de largura × 48 mm no sentido do vento) para não
# cortar a visão do piloto ao meio
_pil = tube('halo_pillar', [(0, 0.94, 0.46), (0, 0.82, 0.66), (0, 0.64, 0.8)], 0.024, 'paint', res=12)
for _v in _pil.data.vertices:
    _v.co.x *= 0.42
parts.append(_pil)

# ------------------------------------------------------------------ [10]/[11] suspensão (braços com seção de aerofólio)
for z, width, track in ((FRONT_Z, W_F, TRACK_F), (REAR_Z, W_R, TRACK_R)):
    inner = 0.125 if z > 0 else 0.13
    for sx in (1, -1):
        out_x = sx * (track - width / 2 - 0.07)
        low_o, up_o = (out_x, R - 0.13, z), (out_x, R + 0.14, z)
        for dz in (0.24, -0.2):
            parts.append(tube(f'arm_l_{z}_{sx}_{dz}', [(sx * inner, 0.2, z + dz), low_o], 0.016, 'carbon', flat=0.4))
            parts.append(tube(f'arm_u_{z}_{sx}_{dz}', [(sx * inner, 0.42, z + dz * 0.8), up_o], 0.016, 'carbon', flat=0.4))
        parts.append(tube(f'pushrod_{z}_{sx}', [(out_x - sx * 0.03, R - 0.11, z), (sx * inner, 0.52 if z > 0 else 0.46, z - 0.05)], 0.014, 'carbon', flat=0.5))
        if z > 0:
            parts.append(tube(f'track_rod_{sx}', [(sx * inner, 0.3, z + 0.1), (out_x, R - 0.02, z + 0.1)], 0.012, 'carbon', flat=0.5))
        # winglets do duto de freio traseiro
        if z < 0:
            for k in range(3):
                parts.append(wing(f'rbd_{sx}_{k}', [(sx * 0.47, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12), (sx * 0.56, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12)], naca(0.06, 0.4, 0.1, 12)))

# ------------------------------------------------------------------ rodas (pneu + aro) e cantos (manga, disco, pinça, tambor)
def make_wheel(name, width, sx):
    hw = width / 2
    prof = [(0.231, -hw + 0.012)]
    for k in range(9):  # ombro
        a = -math.pi / 2 + k / 8 * math.pi / 2
        prof.append((R - 0.05 + math.cos(a) * 0.05, -hw + 0.05 + math.sin(a) * 0.05))
    for k in range(9):
        a = k / 8 * math.pi / 2
        prof.append((R - 0.05 + math.cos(a) * 0.05, hw - 0.05 + math.sin(a) * 0.05))
    prof.append((0.231, hw - 0.012))
    tyre = lathe(name + '_tyre', [(r, x) for r, x in prof], 'rubber', 72)
    # parede lateral (material separado, mais lisa) e faixa amarela do composto
    side = lathe(name + '_side', [(0.24, hw - 0.004), (0.3, hw + 0.002), (0.335, hw - 0.004)], 'sidewall', 72)
    side2 = lathe(name + '_side2', [(0.335, -hw + 0.004), (0.3, -hw - 0.002), (0.24, -hw + 0.004)], 'sidewall', 72)
    band = lathe(name + '_band', [(0.287, sx * (hw + 0.0035)), (0.293, sx * (hw + 0.0035))], 'accent', 72)
    rim = lathe(name + '_rim', [(0.232, -hw + 0.01), (0.232, hw - 0.01), (0.215, hw - 0.012), (0.12, sx * hw * 0.6 + (hw - 0.02) * (1 - abs(sx)))], 'rim', 48)
    cover = lathe(name + '_cover', [(0.0, sx * (hw + 0.002)), (0.12, sx * (hw - 0.006)), (0.215, sx * (hw - 0.002)), (0.229, sx * (hw - 0.008))], 'rim', 48)
    nut = lathe(name + '_nut', [(0.0, sx * (hw + 0.03)), (0.045, sx * (hw + 0.03)), (0.05, sx * (hw + 0.0)), ], 'titanium', 6)
    obs = [tyre, side, side2, band, rim, cover, nut]
    for o in obs:
        apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = tyre
    bpy.ops.object.join()
    tyre.name = name
    return tyre


def make_corner(name, width, sx, front):
    hw = width / 2
    disc = lathe(name + '_disc', [(0.06, -0.016), (0.135, -0.016), (0.135, 0.016), (0.06, 0.016)], 'disc', 48)
    disc.data.transform(Matrix.Translation((-sx * 0.06, 0, 0)))
    bell = lathe(name + '_bell', [(0.03, -0.02), (0.065, -0.02), (0.065, 0.02), (0.03, 0.02)], 'titanium', 24)
    bell.data.transform(Matrix.Translation((-sx * 0.06, 0, 0)))
    # pinça (bloco curvo) sobre o disco
    cal = box_cutter(name + '_caliper', 0, 0, 0, 0.06, 0.07, 0.14, material='titanium', bevel=0.01)
    apply_all(cal)
    cal.location = (0, 0, 0)
    cal.data.transform(Matrix.Translation((-sx * 0.06, -0.0, 0.12)))
    drum = lathe(name + '_drum', [(0.2, sx * 0.0), (0.2, sx * 0.16), (0.205, sx * 0.165)], 'carbon', 48)
    upright = box_cutter(name + '_upright', 0, 0, 0, 0.05, 0.3, 0.09, material='titanium', bevel=0.008)
    apply_all(upright)
    upright.location = (0, 0, 0)
    upright.data.transform(Matrix.Translation((-sx * (hw + 0.07), 0, 0)))
    obs = [disc, bell, cal, drum, upright]
    for o in obs:
        apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = disc
    bpy.ops.object.join()
    disc.name = name
    return disc


for tag, z, width, track in (('F', FRONT_Z, W_F, TRACK_F), ('R', REAR_Z, W_R, TRACK_R)):
    for side, sx in (('L', 1), ('R', -1)):
        hub = G(sx * track, R, z)
        w = make_wheel(f'Wheel_{tag}{side}', width, sx)
        w.location = hub
        c = make_corner(f'Corner_{tag}{side}', width, sx, tag == 'F')
        c.location = hub

# ------------------------------------------------------------------ flaps móveis com origem na articulação
def hinge_obj(name, objs, hinge):
    for o in objs: apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name
    bpy.context.scene.cursor.location = hinge
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    add_mod(o, 'WEIGHTED_NORMAL', keep_sharp=True); apply_all(o)
    return o
hinge_obj('RearFlap', [rear_flap], G(0, 0.845, -2.47))
hinge_obj('FrontFlap', front_flaps, G(0, els[2][2], els[2][1]))

# ------------------------------------------------------------------ junta a carroceria num só objeto "Body"
for p in parts:
    apply_all(p)
bpy.ops.object.select_all(action='DESELECT')
for p in parts:
    p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'Body'
add_mod(body, 'WEIGHTED_NORMAL', keep_sharp=True)
apply_all(body)

# ------------------------------------------------------------------ medidas (conferência das cotas travadas)
def bbox(objs):
    mn = Vector((1e9, 1e9, 1e9)); mx = -mn
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx


allobs = [o for o in col.objects if o.type == 'MESH']
mn, mx = bbox(allobs)
print('EVO26 dims (mm): comprimento %.0f largura %.0f altura %.0f' % ((mx.y - mn.y) * 1000, (mx.x - mn.x) * 1000, (mx.z - mn.z) * 1000))
tris = sum(len(o.data.polygons) for o in allobs)
print('faces', tris)

# ------------------------------------------------------------------ exporta alta e baixa (rivais)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'evo26.glb'), export_format='GLB', export_apply=True, export_yup=True)
for o in allobs:
    d = o.modifiers.new('dec', 'DECIMATE')
    d.ratio = 0.5
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'evo26-lod.glb'), export_format='GLB', export_apply=True, export_yup=True)
for o in allobs:
    o.modifiers.clear()

# ------------------------------------------------------------------ cockpit da foto (só no .blend)
# As peças do cockpit reconstruídas da foto (tools/blender/cockpit_photo.py, que exporta o
# cockpit_photo.glb do jogo) entram no arquivo do carro numa coleção própria, junto com a câmera do
# piloto calibrada e a foto de referência ao fundo dela. Os GLB acima já foram gravados sem elas.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cockpit_photo  # noqa: E402
cp_col = bpy.data.collections.new('Cockpit_Foto')
bpy.context.scene.collection.children.link(cp_col)
before = set(bpy.data.objects)
cockpit_photo.build(clear=False)
cam = cockpit_photo.pilot_camera()
bpy.context.scene.camera = cam
for o in set(bpy.data.objects) - before:
    for c in list(o.users_collection):
        c.objects.unlink(o)
    cp_col.objects.link(o)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'evo26.blend'))
print('OK', OUT)
