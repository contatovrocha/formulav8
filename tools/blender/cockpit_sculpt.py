"""Modelagem curva das peças do cockpit, sobre a cena dos scripts do dono do projeto.

Não cria peças novas nem muda posições: troca só a FORMA da malha de peças que os scripts fazem em
bloco, mantendo nome, pai (volante), material e as medidas do MANUAL_SPEC.

Etapa 1 · volante (sculpt_wheel):
  - EVO26_SW_CarbonCasing: placa 26 × 278 × 158 mm vira carcaça recortada (topo reto com cantos
    arredondados, lóbulos laterais que viram as empunhaduras e base em arco), mesma espessura e
    mesmas largura/altura totais, com chanfro;
  - EVO26_SW_Grip_Alcantara_L/R: blocos viram empunhaduras curvas (tubo em arco, seção oval);
  - EVO26_SW_Screen_Bezel: moldura de carbono em volta da tela OLED (mesmo material da carcaça).
"""
import math

import bmesh
import bpy
from mathutils import Vector


def _outline(half_w, half_h):
    """Contorno (y, z) da carcaça no plano do volante, normalizado para ±half_w × ±half_h."""
    right = [(0.00, 1.00), (0.55, 1.00), (0.70, 0.985), (0.80, 0.95), (0.88, 0.86), (0.95, 0.74), (0.99, 0.55),
             (1.00, 0.30), (1.00, -0.45), (0.98, -0.72), (0.93, -0.90), (0.85, -1.00), (0.74, -1.00),
             (0.67, -0.90), (0.60, -0.80), (0.48, -0.86), (0.30, -0.95), (0.00, -1.00)]
    pts = right + [(-y, z) for y, z in reversed(right[1:-1])]
    return [(y * half_w, z * half_h) for y, z in pts]


def _replace_mesh(obj, bm):
    old = obj.data
    me = bpy.data.meshes.new(old.name)
    bm.to_mesh(me)
    bm.free()
    for m in old.materials:
        me.materials.append(m)
    obj.data = me
    for p in me.polygons:
        p.use_smooth = True
    bpy.data.meshes.remove(old)


def _casing_bm(thick, half_w, half_h):
    bm = bmesh.new()
    pts = _outline(half_w, half_h)
    front = [bm.verts.new((-thick / 2, y, z)) for y, z in pts]
    face = bm.faces.new(front)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.x += thick
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def sculpt_wheel(spec):
    d = spec["dimensions_mm"]
    w, h = d["sw_width"] / 1000.0, d["sw_height"] / 1000.0
    casing = bpy.data.objects.get("EVO26_SW_CarbonCasing")
    root = bpy.data.objects.get("EVO26_SteeringWheel_Root")
    if casing is None or root is None:
        raise RuntimeError("rode o cockpit_manual.py antes (volante não encontrado)")
    for m in list(casing.modifiers):
        casing.modifiers.remove(m)
    _replace_mesh(casing, _casing_bm(0.026, w / 2, h / 2))
    bev = casing.modifiers.new("Bevel", "BEVEL")
    bev.width, bev.segments, bev.limit_method = 0.006, 3, "ANGLE"

    # empunhaduras: tubo em arco acompanhando o lóbulo lateral, seção oval (35 × 38 mm como no manual)
    for side, sgn in (("L", 1), ("R", -1)):
        grip = bpy.data.objects.get(f"EVO26_SW_Grip_Alcantara_{side}")
        if grip is None:
            continue
        cu = bpy.data.curves.new(f"EVO26_Grip_Curve_{side}", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.0175
        cu.bevel_resolution = 5
        cu.resolution_u = 10
        cu.use_fill_caps = True
        sp = cu.splines.new("BEZIER")
        path = [(0.122, 0.060), (0.136, 0.020), (0.138, -0.030), (0.128, -0.068)]
        sp.bezier_points.add(len(path) - 1)
        for i, (y, z) in enumerate(path):
            bp = sp.bezier_points[i]
            bp.co = Vector((-0.004 - grip.location.x, sgn * y - grip.location.y, z - grip.location.z))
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
        bmesh.ops.scale(bm, vec=(1.1, 1.0, 1.0), verts=bm.verts)  # seção oval: mais funda que larga
        for m in list(grip.modifiers):
            grip.modifiers.remove(m)
        _replace_mesh(grip, bm)
        for poly in grip.data.polygons:
            poly.use_smooth = True

    # moldura da tela OLED (116 × 70 mm no manual): aro de 5 mm saltado 3 mm da carcaça
    scr = bpy.data.objects.get("EVO26_SW_OLED_Screen")
    if scr is not None and bpy.data.objects.get("EVO26_SW_Screen_Bezel") is None:
        bm = bmesh.new()
        ow, oh, iw, ih = 0.064, 0.041, 0.058, 0.035
        outer = [bm.verts.new((0, y, z)) for y, z in ((ow, oh), (-ow, oh), (-ow, -oh), (ow, -oh))]
        inner = [bm.verts.new((0, y, z)) for y, z in ((iw, ih), (-iw, ih), (-iw, -ih), (iw, -ih))]
        for i in range(4):
            bm.faces.new((outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]))
        ext = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
        for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
            v.co.x -= 0.003
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("EVO26_SW_Screen_Bezel_Mesh")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(casing.data.materials[0])
        bez = bpy.data.objects.new("EVO26_SW_Screen_Bezel", me)
        for c in casing.users_collection:
            c.objects.link(bez)
        bez.parent = root
        bez.location = scr.location + Vector((0.0005, 0, 0))
    print("[EVO26-SCULPT] volante: carcaca recortada, empunhaduras curvas e moldura da tela")


def wheel_camera():
    """Câmera de estúdio de frente para o volante (para aprovar a peça)."""
    root = bpy.data.objects["EVO26_SteeringWheel_Root"]
    cam = bpy.data.objects.new("EVO26_Wheel_Studio_Cam", bpy.data.cameras.new("EVO26_Wheel_Studio_Cam"))
    bpy.context.scene.collection.objects.link(cam)
    # só o volante no render (no manual ele fica dentro do monocoque em caixa)
    keep = {root} | set(root.children_recursive)
    for o in bpy.data.objects:
        if o.type in ("MESH", "CURVE") and o not in keep:
            o.hide_render = True
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.32, 0.34, 0.37, 1)
    target = root.matrix_world.translation
    normal = root.matrix_world.to_3x3() @ Vector((-1, 0, 0))
    cam.location = target + normal * 0.85 + Vector((0, 0.22, 0.16))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 55
    bpy.context.scene.camera = cam
    for name, loc, energy in (("EVO26_Studio_Key", (cam.location + Vector((0, 0.6, 0.6))), 60.0),
                              ("EVO26_Studio_Fill", (cam.location + Vector((0, -0.7, 0.2))), 25.0)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy, ld.size = energy, 0.6
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (target - lo.location).to_track_quat("-Z", "Y").to_euler()
