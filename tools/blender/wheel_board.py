"""Volante EVO-26 pela prancha técnica do dono do projeto (réplica de volante de fórmula, escala 1:1).

Cotas da prancha (mm):
  vista frontal 300 × 160 · base 270 · profundidade lateral 78 (empunhadura 52) · placa traseira 110
  peças: placa frontal 300 × 160 × 3 (carbono) · estrutura central 120 × 90 × 8 · aros/pegadores
  (empunhadura com seção de 40 mm, raios R18/R25) · paddles de câmbio 80 × 30 × 3 · paddles de
  embreagem 55 × 25 × 3 · 12 botões Ø12 · 6 encoders rotativos Ø20 × 12 · suporte do display
  100 × 45 × 5 · hub de engate rápido Ø70 × 40.
  Tela: o desenho mostra a tela maior que os 95 × 40 da lista (≈ 110 × 64 na vista frontal); vale o
  desenho, porque o painel do jogo (RPM / marcha / velocidade / volta) é desenhado nessa proporção.

Mantém os nomes que o jogo lê do cockpit.glb: EVO26_SW_OLED_Screen (material Man_OLED, UV 0..1),
EVO26_SW_RPM_LED_01..15 (materiais Man_LED_*), EVO26_SW_Badge_26 e o pai EVO26_SteeringWheel_Root.
Sem marca de fabricante: só a identidade do EVO-26 (número 26).

Referencial local do volante (o mesmo do manual): x = profundidade (−x olha para o piloto),
y = lateral (+y = esquerda do piloto), z = para cima.
"""
import math

import bmesh
import bpy
from mathutils import Vector

MM = 0.001
FACE_X = -0.015          # frente da placa frontal (lado do piloto)
PLATE_T = 3 * MM


def _mat(name):
    m = bpy.data.materials.get(name)
    if m is None:
        raise RuntimeError(f"material {name} não existe (rode o cockpit_manual.py antes)")
    return m


def _obj(name, bm, mat, root, smooth=True):
    me = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if hasattr(me, "use_auto_smooth"):  # Blender 4.0: tampas planas, laterais lisas
            me.use_auto_smooth = True
            me.auto_smooth_angle = math.radians(35)
    ob = bpy.data.objects.new(name, me)
    for c in root.users_collection:
        c.objects.link(ob)
    ob.parent = root
    return ob


def _bevel(ob, w, seg=3):
    b = ob.modifiers.new("Bevel", "BEVEL")
    b.width, b.segments, b.limit_method = w, seg, "ANGLE"
    ob.modifiers.new("WN", "WEIGHTED_NORMAL").keep_sharp = True


def outline(half_w, half_h):
    """Contorno frontal (y, z): topo reto com cantos arredondados, lóbulos laterais altos que descem
    até as empunhaduras e base em arco com o recorte central da prancha (base 270 de 300)."""
    r = [(0.00, 1.00), (0.40, 1.00), (0.58, 0.99), (0.70, 0.95), (0.80, 0.86), (0.90, 0.80), (0.96, 0.70),
         (0.995, 0.50), (1.00, 0.25), (0.995, -0.20), (0.975, -0.55), (0.94, -0.80), (0.90, -0.95),
         (0.84, -1.00), (0.76, -0.98), (0.68, -0.86), (0.58, -0.78), (0.42, -0.82), (0.22, -0.90), (0.00, -0.92)]
    pts = r + [(-y, z) for y, z in reversed(r[1:-1])]
    return [(y * half_w, z * half_h) for y, z in pts]


def _slab(pts, x0, x1):
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x0, y, z)) for y, z in pts])
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.x = x1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _cyl(r, depth, seg=32, x0=0.0, star=0, star_depth=0.0):
    """cilindro ao longo de x, de x0 a x0+depth; star>0 serrilha o perímetro (encoder recartilhado)."""
    bm = bmesh.new()
    ring0, ring1 = [], []
    n = seg if not star else star * 2
    for i in range(n):
        a = i / n * math.tau
        rr = r - (star_depth if star and i % 2 else 0)
        ring0.append(bm.verts.new((x0, math.cos(a) * rr, math.sin(a) * rr)))
        ring1.append(bm.verts.new((x0 + depth, math.cos(a) * rr, math.sin(a) * rr)))
    bm.faces.new(list(reversed(ring0)))
    bm.faces.new(ring1)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _torus(R, r, x, seg=40, ring=10):
    bm = bmesh.new()
    rows = []
    for i in range(seg):
        a = i / seg * math.tau
        row = []
        for j in range(ring):
            b = j / ring * math.tau
            rad = R + math.cos(b) * r
            row.append(bm.verts.new((x + math.sin(b) * r, math.cos(a) * rad, math.sin(a) * rad)))
        rows.append(row)
    for i in range(seg):
        for j in range(ring):
            a, b = rows[i][j], rows[(i + 1) % seg][j]
            c, d = rows[(i + 1) % seg][(j + 1) % ring], rows[i][(j + 1) % ring]
            bm.faces.new((a, b, c, d))
    return bm


def _place(bm, y, z):
    bmesh.ops.translate(bm, vec=(0, y, z), verts=bm.verts)
    return bm


def _grip(path_yz, radius, depth_scale):
    cu = bpy.data.curves.new("tmp_grip_curve", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 6
    cu.resolution_u = 14
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(path_yz) - 1)
    for bp, (y, z) in zip(sp.bezier_points, path_yz):
        bp.co = Vector((0.0, y, z))
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    tmp = bpy.data.objects.new("tmp_grip", cu)
    bpy.context.scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bmesh.ops.scale(bm, vec=(depth_scale, 1.0, 1.0), verts=bm.verts)
    return bm


def build_board_wheel():
    root = bpy.data.objects.get("EVO26_SteeringWheel_Root")
    if root is None:
        raise RuntimeError("rode o cockpit_manual.py antes (EVO26_SteeringWheel_Root não encontrado)")
    for ob in list(root.children_recursive):
        bpy.data.objects.remove(ob, do_unlink=True)

    carbon, matte = _mat("Man_Carbon_2x2_Gloss"), _mat("Man_Carbon_2x2_Matte")
    alc, oled, ti, dark = _mat("Man_Alcantara"), _mat("Man_OLED"), _mat("Man_Titanium"), _mat("Man_DarkAlloy")
    btn = {k: _mat(f"Man_Btn_{k}") for k in "RYBG"}
    led = {k: _mat(f"Man_LED_{k}") for k in "GRB"}

    hw, hh = 150 * MM, 80 * MM
    # [1] placa frontal 300 × 160 × 3 mm (carbono)
    ob = _obj("EVO26_SW_CarbonCasing", _slab(outline(hw, hh), FACE_X, FACE_X + PLATE_T), carbon, root)
    _bevel(ob, 0.0012, 2)
    # [2] corpo atrás da placa (aros + estrutura): mesmo contorno, 22 mm, fosco
    body = [(y * 0.985, z * 0.97) for y, z in outline(hw, hh)]
    ob = _obj("EVO26_SW_Body_Shell", _slab(body, FACE_X + PLATE_T, FACE_X + PLATE_T + 0.022), matte, root)
    _bevel(ob, 0.004, 3)
    # [3] estrutura central 120 × 90 × 8 e placa traseira 110 mm
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.008, 0.120, 0.090), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(FACE_X + PLATE_T + 0.026, 0, -0.004), verts=bm.verts)
    _bevel(_obj("EVO26_SW_Central_Structure", bm, dark, root), 0.002)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.010, 0.110, 0.070), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(FACE_X + PLATE_T + 0.035, 0, -0.006), verts=bm.verts)
    _bevel(_obj("EVO26_SW_Rear_Plate", bm, matte, root), 0.003)
    # [12] hub de engate rápido Ø70 × 40 (com anel interno escuro)
    x_hub = FACE_X + PLATE_T + 0.040
    _obj("EVO26_SW_QuickRelease_Hub", _cyl(0.035, 0.040, 48, x_hub), ti, root)
    _obj("EVO26_SW_QuickRelease_Core", _cyl(0.021, 0.042, 32, x_hub), dark, root)

    # [3] empunhaduras: seção de 40 mm, 52 mm no sentido da profundidade, arco que acompanha o lóbulo
    for side, s in (("L", 1), ("R", -1)):
        path = [(s * 0.118, 0.052), (s * 0.133, 0.022), (s * 0.137, -0.020), (s * 0.130, -0.058), (s * 0.114, -0.078)]
        bm = _grip(path, 0.020, 1.3)
        bmesh.ops.translate(bm, vec=(FACE_X + 0.020, 0, 0), verts=bm.verts)
        _obj(f"EVO26_SW_Grip_Alcantara_{side}", bm, alc, root)
        # paddles: câmbio 80 × 30 × 3 (em cima) e embreagem 55 × 25 × 3 (embaixo), atrás da placa
        for nm, (w, h), z, mat in (("Shift", (0.080, 0.030), 0.020, carbon), ("Clutch", (0.055, 0.025), -0.026, ti)):
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.003, w, h), verts=bm.verts)
            bmesh.ops.translate(bm, vec=(FACE_X + PLATE_T + 0.034, s * (0.060 + w / 2 - 0.012), z), verts=bm.verts)
            _bevel(_obj(f"EVO26_SW_Paddle_{nm}_{side}", bm, mat, root), 0.001, 2)

    # [9][11] tela com moldura (suporte do display) e UV 0..1 para o painel do jogo
    sw, sh, sz = 0.110, 0.062, 0.034
    bm = bmesh.new()
    o = [bm.verts.new((0, y, z)) for y, z in ((sw / 2 + 0.006, sz + sh / 2 + 0.005), (-sw / 2 - 0.006, sz + sh / 2 + 0.005),
                                              (-sw / 2 - 0.006, sz - sh / 2 - 0.006), (sw / 2 + 0.006, sz - sh / 2 - 0.006))]
    i_ = [bm.verts.new((0, y, z)) for y, z in ((sw / 2, sz + sh / 2), (-sw / 2, sz + sh / 2), (-sw / 2, sz - sh / 2), (sw / 2, sz - sh / 2))]
    for k in range(4):
        bm.faces.new((o[k], o[(k + 1) % 4], i_[(k + 1) % 4], i_[k]))
    ext = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.x -= 0.005
    for v in bm.verts:
        v.co.x += FACE_X
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _bevel(_obj("EVO26_SW_Screen_Bezel", bm, carbon, root), 0.0012, 2)
    bm = bmesh.new()
    vs = [bm.verts.new((FACE_X - 0.0035, y, z)) for y, z in ((sw / 2, sz + sh / 2), (-sw / 2, sz + sh / 2), (-sw / 2, sz - sh / 2), (sw / 2, sz - sh / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    for loop, t in zip(f.loops, ((0, 1), (1, 1), (1, 0), (0, 0))):
        loop[uv].uv = t
    _obj("EVO26_SW_OLED_Screen", bm, oled, root, smooth=False)

    # 15 LEDs de RPM na faixa do topo (5 verdes, 5 vermelhos, 5 azuis)
    order = ["G"] * 5 + ["R"] * 5 + ["B"] * 5
    for k in range(15):
        y = 0.049 - k * (0.098 / 14)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.0028)
        bmesh.ops.translate(bm, vec=(FACE_X - 0.0015, y, 0.0735), verts=bm.verts)
        _obj(f"EVO26_SW_RPM_LED_{k + 1:02d}", bm, led[order[k]], root)

    # [7] 12 botões Ø12: 6 de cada lado, em arco nos lóbulos de cima (capa colorida + base escura)
    colors = ["R", "Y", "B", "G", "Y", "R"]
    spots = [(0.074, 0.058), (0.094, 0.046), (0.110, 0.028), (0.074, 0.028), (0.094, 0.012), (0.110, -0.008)]
    for side, s in (("L", 1), ("R", -1)):
        for k, ((y, z), c) in enumerate(zip(spots, colors if s > 0 else list(reversed(colors)))):
            _bevel(_obj(f"EVO26_SW_Btn_{side}{k + 1}_Base", _place(_cyl(0.0075, 0.003, 24, FACE_X - 0.003), s * y, z), dark, root), 0.0006, 2)
            _bevel(_obj(f"EVO26_SW_Btn_{side}{k + 1}", _place(_cyl(0.006, 0.004, 24, FACE_X - 0.007), s * y, z), btn[c], root), 0.001, 2)

    # [8] 6 encoders rotativos Ø20 × 12: knob recartilhado escuro com anel de luz colorido
    enc = [("Enc_L1", 0.064, -0.030, "R"), ("Enc_R1", -0.064, -0.030, "G"), ("Enc_L2", 0.036, -0.058, "B"),
           ("Enc_R2", -0.036, -0.058, "Y"), ("Enc_C1", 0.0, -0.040, "Y"), ("Enc_C2", 0.0, -0.066, "R")]
    for nm, y, z, c in enc:
        r = 0.010 if nm[4] != "C" else 0.008
        _bevel(_obj(f"EVO26_SW_{nm}_Knob", _place(_cyl(r, 0.012, 0, FACE_X - 0.012, star=24, star_depth=0.0007), y, z), dark, root), 0.0008, 2)
        _bevel(_obj(f"EVO26_SW_{nm}_Cap", _place(_cyl(r * 0.62, 0.0012, 24, FACE_X - 0.0132), y, z), ti, root), 0.0004, 1)
        _obj(f"EVO26_SW_{nm}_Ring", _place(_torus(r + 0.0022, 0.0012, FACE_X - 0.0008), y, z), btn[c], root)

    # emblema #26 entre a tela e os encoders (o jogo escreve o 26 amarelo por cima)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.003, 0.036, 0.016), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(FACE_X - 0.0015, 0, -0.012), verts=bm.verts)
    _bevel(_obj("EVO26_SW_Badge_26", bm, carbon, root), 0.001, 2)
    n = len(root.children_recursive)
    print(f"[EVO26-WHEEL-BOARD] volante pela prancha: {n} peças (300 × 160 mm, prof. 78, hub Ø70)")
    return n
