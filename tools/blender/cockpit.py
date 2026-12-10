"""EVO-26 — cockpit de alta fidelidade (script do dono do projeto, Blender 4.x / Cycles / AgX).

Constrói Halo, volante multifuncional com tela OLED, 15 LEDs de rpm, botões, seletores, cinto de
6 pontos com fivela de titânio, painel lateral, retrovisores, suspensão e pneus dianteiros, e a
câmera POV do piloto.

Uso sem interface (servidor de build):
  blender -b -P tools/blender/cockpit.py -- [render.png] [cockpit.glb]
  - render.png: render da câmera POV (SAMPLES=128 por padrão; DENOISE=0 sem OpenImageDenoise)
  - cockpit.glb: só o interior que o jogo usa (volante + filhos, cinto, fivela, painel lateral e
    apoios de cabeça). Carroceria, Halo, retrovisores e rodas o jogo já tem no próprio carro.
No Blender com interface: cole na aba Scripting e Run Script (sem argumentos só monta a cena).
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler

CFG = {
    "collection_name": "EVO26_Cockpit_UltraReal",
    "wheelbase_m": 3.400,
    "wheel_diameter_m": 0.720,
    "tire_front_width_m": 0.365,
    "navy_color": (0.015, 0.023, 0.045, 1.0),
    "yellow_color": (0.95, 0.62, 0.01, 1.0),
    "carbon_dark": (0.009, 0.011, 0.014, 1.0),
    "carbon_light": (0.036, 0.040, 0.048, 1.0),
    "alcantara_dark": (0.022, 0.023, 0.026, 1.0),
    "titanium_buckle": (0.52, 0.54, 0.58, 1.0),
    "belt_navy": (0.020, 0.032, 0.065, 1.0),
}


def log(msg):
    print(f"[EVO26-COCKPIT] {msg}")


def reset_and_get_collection(name):
    col = bpy.data.collections.get(name)
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def set_smooth_with_bevel(obj, bevel_width=0.003, segments=3):
    for p in obj.data.polygons:
        p.use_smooth = True
    if bevel_width > 0:
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_width
        bev.segments = segments
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32.0)


# ------------------------------------------------------------------------------
# 1. TEXTURA DO DISPLAY TELEMETRICO OLED
# ------------------------------------------------------------------------------
def create_telemetry_oled_image():
    img_name = "EVO26_Steering_OLED_Display"
    img = bpy.data.images.get(img_name)
    if img is not None:
        bpy.data.images.remove(img)
    w, h = 1024, 640
    img = bpy.data.images.new(img_name, width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)

    def fill_rect(x0, y0, x1, y1, r, g, b):
        x0, x1 = max(0, int(x0)), min(w, int(x1))
        y0, y1 = max(0, int(y0)), min(h, int(y1))
        for y in range(y0, y1):
            row_off = y * w * 4
            for x in range(x0, x1):
                idx = row_off + x * 4
                pixels[idx] = r
                pixels[idx + 1] = g
                pixels[idx + 2] = b
                pixels[idx + 3] = 1.0

    fill_rect(0, 0, w, h, 0.008, 0.010, 0.014)
    fill_rect(24, 24, w - 24, 30, 0.18, 0.22, 0.28)
    fill_rect(24, h - 95, w - 24, h - 89, 0.18, 0.22, 0.28)
    fill_rect(350, 110, 356, h - 95, 0.18, 0.22, 0.28)
    fill_rect(670, 110, 676, h - 95, 0.18, 0.22, 0.28)
    fill_rect(370, h - 145, 520, h - 115, 0.05, 0.85, 0.25)
    fill_rect(525, h - 145, 650, h - 115, 0.95, 0.65, 0.02)
    # marcha "N"
    fill_rect(445, 210, 468, 410, 0.95, 0.97, 1.0)
    fill_rect(555, 210, 578, 410, 0.95, 0.97, 1.0)
    for step in range(90):
        bx = 465 + int(step * 1.0)
        by = 395 - int(step * 2.0)
        fill_rect(bx, by, bx + 20, by + 22, 0.95, 0.97, 1.0)
    # "E-26 STATUS: READY"
    fill_rect(40, 48, w - 40, 82, 0.03, 0.22, 0.08)
    fill_rect(55, 60, 420, 70, 0.15, 0.95, 0.35)
    # blocos de telemetria (10,800 RPM | LAP 01/52 | BIAS 54.2%)
    fill_rect(55, 310, 310, 355, 0.88, 0.92, 0.98)
    fill_rect(55, 210, 240, 235, 0.12, 0.72, 0.95)
    fill_rect(705, 340, 960, 385, 0.88, 0.92, 0.98)
    fill_rect(705, 210, 940, 235, 0.95, 0.62, 0.02)
    img.pixels = pixels
    img.pack()
    return img


# ------------------------------------------------------------------------------
# 2. SHADERS PBR
# ------------------------------------------------------------------------------
def get_or_create_mat(name, builder):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    builder(nodes, links)
    return mat


def build_carbon_2x2_mat(coat=0.65, scale=480.0):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = 0.24
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.09
        if "Anisotropic" in bsdf.inputs:
            bsdf.inputs["Anisotropic"].default_value = 0.65
        tc = nodes.new("ShaderNodeTexCoord")
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale)
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(45.0))
        wx = nodes.new("ShaderNodeTexWave"); wx.bands_direction = "X"
        wx.inputs["Scale"].default_value = 18.0; wx.inputs["Distortion"].default_value = 0.3
        wy = nodes.new("ShaderNodeTexWave"); wy.bands_direction = "Y"
        wy.inputs["Scale"].default_value = 18.0; wy.inputs["Distortion"].default_value = 0.3
        mix_w = nodes.new("ShaderNodeMix"); mix_w.data_type = "FLOAT"; mix_w.blend_type = "MULTIPLY"
        mix_w.inputs["Factor"].default_value = 0.85
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.18; ramp.color_ramp.elements[0].color = CFG["carbon_dark"]
        ramp.color_ramp.elements[1].position = 0.82; ramp.color_ramp.elements[1].color = CFG["carbon_light"]
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.20; mr.inputs["To Max"].default_value = 0.40
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.16; bump.inputs["Distance"].default_value = 0.0007
        links.new(tc.outputs["Object"], mp.inputs["Vector"])
        links.new(mp.outputs["Vector"], wx.inputs["Vector"])
        links.new(mp.outputs["Vector"], wy.inputs["Vector"])
        links.new(wx.outputs["Fac"], mix_w.inputs["A"])
        links.new(wy.outputs["Fac"], mix_w.inputs["B"])
        links.new(mix_w.outputs["Result"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(mix_w.outputs["Result"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(mix_w.outputs["Result"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def build_pbr_solid(color, roughness=0.35, metallic=0.1, coat=0.0, noise_scale=1200.0, bump_str=0.04):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness  # valor exportado para o glTF
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.07
        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 10.0
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = max(0.03, roughness - 0.08)
        mr.inputs["To Max"].default_value = min(0.98, roughness + 0.08)
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str
        bump.inputs["Distance"].default_value = 0.001
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def build_emissive(color, strength=12.0):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        em = nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = color
        em.inputs["Strength"].default_value = strength
        links.new(em.outputs["Emission"], out.inputs["Surface"])
    return _build


def build_oled_screen_mat(oled_img):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.01, 0.01, 0.01, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.08
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.90
            bsdf.inputs["Coat Roughness"].default_value = 0.03
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = oled_img
        if "Emission Color" in bsdf.inputs:
            links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 4.5
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def build_mirror_glass_mat():
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.85, 0.88, 0.92, 1.0)
        bsdf.inputs["Metallic"].default_value = 1.0
        bsdf.inputs["Roughness"].default_value = 0.015
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


# ------------------------------------------------------------------------------
# 3. GEOMETRIA
# ------------------------------------------------------------------------------
def create_mesh_obj(name, col, mat=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    if mat:
        obj.data.materials.append(mat)
    return obj, mesh


def box(name, col, mat, size, loc=(0, 0, 0), rot=None, parent=None, bevel=0.0, seg=3):
    obj, mesh = create_mesh_obj(name, col, mat)
    if parent is not None:
        obj.parent = parent
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    if rot is not None:
        obj.rotation_euler = rot
    if bevel:
        set_smooth_with_bevel(obj, bevel_width=bevel, segments=seg)
    return obj


def build_halo_structure(col, mat_carbon):
    curve_data = bpy.data.curves.new("EVO26_Halo_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = 0.024
    curve_data.bevel_resolution = 8
    spline = curve_data.splines.new("BEZIER")
    pts = [(-0.28, -0.34, 0.64), (0.18, -0.33, 0.72), (0.56, 0.0, 0.73), (0.18, 0.33, 0.72), (-0.28, 0.34, 0.64)]
    spline.bezier_points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        bp = spline.bezier_points[i]
        bp.co = Vector(p)
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    halo_obj = bpy.data.objects.new("EVO26_Halo_Arch", curve_data)
    link_obj(halo_obj, col)
    halo_obj.data.materials.append(mat_carbon)
    pillar_curve = bpy.data.curves.new("EVO26_Halo_Pillar_Curve", type="CURVE")
    pillar_curve.dimensions = "3D"
    pillar_curve.bevel_depth = 0.017
    pillar_curve.bevel_resolution = 6
    ps = pillar_curve.splines.new("POLY")
    ps.points.add(1)
    ps.points[0].co = (0.56, 0.0, 0.73, 1.0)
    ps.points[1].co = (0.64, 0.0, 0.48, 1.0)
    pillar_obj = bpy.data.objects.new("EVO26_Halo_CenterPillar", pillar_curve)
    link_obj(pillar_obj, col)
    pillar_obj.data.materials.append(mat_carbon)


def build_steering_wheel_assembly(col, mats, oled_img):
    sw_root = bpy.data.objects.new("EVO26_SteeringWheel_Root", None)
    link_obj(sw_root, col)
    sw_root.location = Vector((0.36, 0.0, 0.50))
    sw_root.rotation_euler = Euler((0.0, math.radians(-16.0), 0.0), "XYZ")

    box("EVO26_SW_CarbonBody", col, mats["carbon_gloss"], (0.026, 0.275, 0.155), parent=sw_root, bevel=0.008, seg=4)
    for side, sy in [("L", 0.132), ("R", -0.132)]:
        box(f"EVO26_SW_Grip_{side}", col, mats["alcantara"], (0.036, 0.034, 0.145), (-0.004, sy, -0.005), parent=sw_root, bevel=0.012, seg=4)

    scr_obj, scr_mesh = create_mesh_obj("EVO26_SW_OLED_Screen", col, mats["oled"])
    scr_obj.parent = sw_root
    scr_obj.location = Vector((-0.014, 0.0, 0.018))
    bm = bmesh.new()
    v1 = bm.verts.new((0.0, 0.056, 0.034))
    v2 = bm.verts.new((0.0, -0.056, 0.034))
    v3 = bm.verts.new((0.0, -0.056, -0.034))
    v4 = bm.verts.new((0.0, 0.056, -0.034))
    face = bm.faces.new((v1, v2, v3, v4))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]):
        loop[uv_layer].uv = uv
    bm.normal_update()
    bm.to_mesh(scr_mesh)
    bm.free()

    led_colors = [mats["led_green"]] * 5 + [mats["led_red"]] * 5 + [mats["led_blue"]] * 5
    for i in range(15):
        ly = 0.052 - i * (0.104 / 14.0)
        led_obj, led_mesh = create_mesh_obj(f"EVO26_SW_RPM_LED_{i+1:02d}", col, led_colors[i])
        led_obj.parent = sw_root
        led_obj.location = Vector((-0.015, ly, 0.060))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0024)
        bm.to_mesh(led_mesh)
        bm.free()

    btn_specs = [
        ("Btn_L1", 0.088, 0.048, mats["btn_red"]), ("Btn_L2", 0.072, 0.042, mats["btn_yellow"]),
        ("Btn_L3", 0.088, 0.024, mats["btn_blue"]), ("Btn_L4", 0.072, 0.018, mats["btn_green"]),
        ("Btn_R1", -0.088, 0.048, mats["btn_red"]), ("Btn_R2", -0.072, 0.042, mats["btn_blue"]),
        ("Btn_R3", -0.088, 0.024, mats["btn_yellow"]), ("Btn_R4", -0.072, 0.018, mats["btn_green"]),
    ]
    for bname, by, bz, bmat in btn_specs:
        b_obj, b_mesh = create_mesh_obj(f"EVO26_SW_{bname}", col, bmat)
        b_obj.parent = sw_root
        b_obj.location = Vector((-0.015, by, bz))
        b_obj.rotation_euler = Euler((0.0, math.radians(90.0), 0.0), "XYZ")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.0055, radius2=0.0048, depth=0.006)
        bm.to_mesh(b_mesh)
        bm.free()

    dial_specs = [
        ("Dial_Mid_Left", 0.036, -0.032, mats["btn_red"]), ("Dial_Mid_Right", -0.036, -0.032, mats["btn_green"]),
        ("Dial_Bot_Left", 0.046, -0.060, mats["btn_blue"]), ("Dial_Bot_Center", 0.0, -0.060, mats["btn_yellow"]),
        ("Dial_Bot_Right", -0.046, -0.060, mats["btn_yellow"]),
    ]
    for dname, dy, dz, dmat in dial_specs:
        d_obj, d_mesh = create_mesh_obj(f"EVO26_SW_{dname}", col, dmat)
        d_obj.parent = sw_root
        d_obj.location = Vector((-0.016, dy, dz))
        d_obj.rotation_euler = Euler((0.0, math.radians(90.0), 0.0), "XYZ")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.011, radius2=0.010, depth=0.010)
        bm.to_mesh(d_mesh)
        bm.free()

    box("EVO26_SW_Badge26", col, mats["yellow"], (0.003, 0.034, 0.018), (-0.0145, 0.0, -0.032), parent=sw_root)

    # paddles de câmbio/embreagem atrás das empunhaduras (citados na descrição do cockpit)
    for side, sy in [("L", 0.105), ("R", -0.105)]:
        box(f"EVO26_SW_Paddle_{side}", col, mats["carbon_matte"], (0.006, 0.05, 0.075), (0.026, sy, 0.03), parent=sw_root, bevel=0.002)


def build_monocoque_and_interior(col, mats):
    box("EVO26_Monocoque_Navy", col, mats["navy"], (2.10, 0.72, 0.36), (1.15, 0.0, 0.34), bevel=0.035, seg=4)
    box("EVO26_Nose_YellowAccent", col, mats["yellow"], (0.75, 0.36, 0.04), (1.45, 0.0, 0.51), bevel=0.01)
    for side, sy in [("L", 0.31), ("R", -0.31)]:
        box(f"EVO26_Cockpit_Wall_{side}", col, mats["carbon_gloss"], (1.15, 0.07, 0.38), (0.02, sy, 0.44), bevel=0.015)
        box(f"EVO26_Headrest_Pad_{side}", col, mats["alcantara"], (0.34, 0.075, 0.16), (-0.24, sy * 0.84, 0.55), bevel=0.022, seg=4)
    box("EVO26_Left_SwitchBox", col, mats["carbon_matte"], (0.24, 0.075, 0.03), (0.12, 0.21, 0.26),
        rot=Euler((math.radians(-22.0), 0.0, 0.0), "XYZ"), bevel=0.004)

    buckle_obj, buckle_mesh = create_mesh_obj("EVO26_Harness_Buckle_Titanium", col, mats["titanium"])
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.044, radius2=0.040, depth=0.022)
    bm.to_mesh(buckle_mesh)
    bm.free()
    buckle_obj.location = Vector((0.02, 0.0, 0.22))
    buckle_obj.rotation_euler = Euler((0.0, math.radians(-55.0), 0.0), "XYZ")
    set_smooth_with_bevel(buckle_obj, bevel_width=0.003, segments=3)

    strap_configs = [
        ("Shoulder_L", (-0.18, 0.11, 0.45), (0.02, 0.02, 0.23)), ("Shoulder_R", (-0.18, -0.11, 0.45), (0.02, -0.02, 0.23)),
        ("Lap_L", (0.02, 0.22, 0.21), (0.02, 0.03, 0.22)), ("Lap_R", (0.02, -0.22, 0.21), (0.02, -0.03, 0.22)),
        ("Sub_L", (0.14, 0.05, 0.14), (0.02, 0.02, 0.21)), ("Sub_R", (0.14, -0.05, 0.14), (0.02, -0.02, 0.21)),
    ]
    for sname, p0, p1 in strap_configs:
        v0, v1 = Vector(p0), Vector(p1)
        diff = v1 - v0
        box(f"EVO26_Belt_{sname}", col, mats["belt_navy"], (diff.length, 0.048, 0.006), (v0 + v1) * 0.5,
            rot=diff.to_track_quat("X", "Z").to_euler())


def build_mirrors_suspension_and_wheels(col, mats):
    for side, sy in [("L", 0.54), ("R", -0.54)]:
        box(f"EVO26_Mirror_Stalk_{side}", col, mats["navy"], (0.035, 0.24, 0.012), (0.52, sy * 0.78, 0.56))
        hous = box(f"EVO26_Mirror_Housing_{side}", col, mats["navy"], (0.085, 0.155, 0.068), (0.52, sy, 0.58),
                   rot=Euler((0.0, 0.0, math.radians(-14.0 if sy > 0 else 14.0)), "XYZ"), bevel=0.012, seg=4)
        box(f"EVO26_Mirror_Glass_{side}", col, mats["mirror"], (0.002, 0.142, 0.056), (-0.043, 0.0, 0.0), parent=hous)

    wheel_r = CFG["wheel_diameter_m"] * 0.5
    tire_w = CFG["tire_front_width_m"]
    for side, sy in [("FL", 0.82), ("FR", -0.82)]:
        w_obj, w_mesh = create_mesh_obj(f"EVO26_FrontTire_{side}", col, mats["tire"])
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=wheel_r, radius2=wheel_r, depth=tire_w)
        bm.to_mesh(w_mesh)
        bm.free()
        w_obj.location = Vector((1.65, sy, wheel_r))
        w_obj.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0), "XYZ")
        set_smooth_with_bevel(w_obj, bevel_width=0.025, segments=4)
        stripe_obj, stripe_mesh = create_mesh_obj(f"EVO26_TireStripe_{side}", col, mats["yellow"])
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=False, segments=48, radius1=wheel_r * 0.76, radius2=wheel_r * 0.76, depth=tire_w + 0.004)
        bm.to_mesh(stripe_mesh)
        bm.free()
        stripe_obj.location = Vector((1.65, sy, wheel_r))
        stripe_obj.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0), "XYZ")
        box(f"EVO26_WheelDeflector_{side}", col, mats["carbon_gloss"], (0.48, 0.03, 0.34), (1.55, sy * 0.74, 0.58), bevel=0.01)
        for arm_idx, az in enumerate([0.44, 0.28]):
            box(f"EVO26_Wishbone_{side}_{arm_idx+1}", col, mats["carbon_matte"], (0.045, 0.52, 0.018), (1.60, sy * 0.55, az))


def setup_pov_camera_and_render(col, samples=128):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.cycles.samples = samples
    scene.cycles.use_denoising = os.environ.get("DENOISE", "1") != "0"
    if scene.cycles.use_denoising:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
        scene.view_settings.exposure = 0.0
    except Exception:
        pass
    cam_data = bpy.data.cameras.new("EVO26_Cockpit_POV_Cam")
    cam_obj = bpy.data.objects.new("EVO26_Cockpit_POV_Cam", cam_data)
    link_obj(cam_obj, col)
    cam_obj.location = Vector((-0.08, 0.0, 0.67))
    direction = Vector((1.35, 0.0, 0.48)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_obj.data.lens = 21.0
    cam_obj.data.dof.use_dof = True
    cam_obj.data.dof.focus_distance = 0.55
    cam_obj.data.dof.aperture_fstop = 5.6
    scene.camera = cam_obj


def setup_boxes_environment():
    """Ambiente de boxes para o render sem interface (o script original não define céu/luz)."""
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("EVO26_Pit_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.20, 0.22, 0.26, 1.0)
    bg.inputs["Strength"].default_value = 0.8
    for name, loc, energy, size in [("EVO26_Pit_Light_Top", (0.6, 0.0, 3.2), 260.0, 2.5),
                                    ("EVO26_Pit_Light_Front", (3.2, 0.8, 1.6), 140.0, 1.5)]:
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector((0.6, 0.0, 0.4)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    floor = bpy.data.meshes.new("EVO26_Pit_Floor")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12.0)
    bm.to_mesh(floor)
    bm.free()
    fo = bpy.data.objects.new("EVO26_Pit_Floor", floor)
    scene.collection.objects.link(fo)
    fm = bpy.data.materials.new("EVO26_Pit_Floor_Epoxy")
    fm.use_nodes = True
    p = fm.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (0.18, 0.19, 0.21, 1.0)
    p.inputs["Roughness"].default_value = 0.35
    floor.materials.append(fm)


GAME_PARTS = ("EVO26_SteeringWheel_Root", "EVO26_SW_", "EVO26_Belt_", "EVO26_Harness_Buckle_Titanium",
              "EVO26_Left_SwitchBox", "EVO26_Headrest_Pad_")


def export_game_cockpit(path):
    bpy.ops.object.select_all(action="DESELECT")
    n = 0
    for o in bpy.data.objects:
        if o.name.startswith(GAME_PARTS):
            o.select_set(True)
            n += 1
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_texcoords=True, export_normals=True, export_materials="EXPORT", export_yup=True)
    log(f"{n} pecas do interior exportadas para {path}")


def build_full_evo26_cockpit(samples=128):
    log("Iniciando construcao 3D do Cockpit EVO-26...")
    col = reset_and_get_collection(CFG["collection_name"])
    oled_img = create_telemetry_oled_image()
    mats = {
        "carbon_gloss": get_or_create_mat("Cockpit_Carbon_2x2_Gloss", build_carbon_2x2_mat(coat=0.68, scale=520.0)),
        "carbon_matte": get_or_create_mat("Cockpit_Carbon_2x2_Matte", build_carbon_2x2_mat(coat=0.18, scale=520.0)),
        "navy": get_or_create_mat("Cockpit_EVO26_Navy", build_pbr_solid(CFG["navy_color"], roughness=0.25, metallic=0.20, coat=0.75)),
        "yellow": get_or_create_mat("Cockpit_EVO26_Yellow", build_pbr_solid(CFG["yellow_color"], roughness=0.20, metallic=0.04, coat=0.82)),
        "alcantara": get_or_create_mat("Cockpit_Alcantara_Grip", build_pbr_solid(CFG["alcantara_dark"], roughness=0.88, metallic=0.0, coat=0.0, noise_scale=3200.0, bump_str=0.22)),
        "tire": get_or_create_mat("Cockpit_Tire_Slick_18", build_pbr_solid((0.020, 0.020, 0.023, 1.0), roughness=0.52, metallic=0.0, coat=0.02, noise_scale=2400.0, bump_str=0.24)),
        "titanium": get_or_create_mat("Cockpit_Titanium_Buckle", build_pbr_solid(CFG["titanium_buckle"], roughness=0.24, metallic=0.95, coat=0.0)),
        "belt_navy": get_or_create_mat("Cockpit_Harness_Belt", build_pbr_solid(CFG["belt_navy"], roughness=0.78, metallic=0.0, noise_scale=1800.0, bump_str=0.18)),
        "mirror": get_or_create_mat("Cockpit_Mirror_Glass", build_mirror_glass_mat()),
        "oled": get_or_create_mat("Cockpit_Steering_OLED", build_oled_screen_mat(oled_img)),
        "led_green": get_or_create_mat("Cockpit_LED_Green", build_emissive((0.08, 0.95, 0.22, 1.0), 14.0)),
        "led_red": get_or_create_mat("Cockpit_LED_Red", build_emissive((0.98, 0.12, 0.08, 1.0), 14.0)),
        "led_blue": get_or_create_mat("Cockpit_LED_Blue", build_emissive((0.10, 0.45, 1.0, 1.0), 14.0)),
        "btn_red": get_or_create_mat("Cockpit_Btn_Red", build_pbr_solid((0.82, 0.06, 0.06, 1.0), roughness=0.30, coat=0.35)),
        "btn_yellow": get_or_create_mat("Cockpit_Btn_Yellow", build_pbr_solid((0.95, 0.65, 0.02, 1.0), roughness=0.30, coat=0.35)),
        "btn_blue": get_or_create_mat("Cockpit_Btn_Blue", build_pbr_solid((0.08, 0.35, 0.88, 1.0), roughness=0.30, coat=0.35)),
        "btn_green": get_or_create_mat("Cockpit_Btn_Green", build_pbr_solid((0.08, 0.68, 0.24, 1.0), roughness=0.30, coat=0.35)),
    }
    build_halo_structure(col, mats["carbon_gloss"])
    build_steering_wheel_assembly(col, mats, oled_img)
    build_monocoque_and_interior(col, mats)
    build_mirrors_suspension_and_wheels(col, mats)
    setup_pov_camera_and_render(col, samples)
    log("Cockpit EVO-26 construido. Numpad 0 para ver pela camera POV.")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if bpy.app.background:
        # cena vazia (sem o cubo/luz/câmera padrão) para o render e o GLB
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    build_full_evo26_cockpit(int(os.environ.get("SAMPLES", 128)))
    if len(args) > 1 and args[1]:
        export_game_cockpit(args[1])
    if args and args[0]:
        if bpy.app.background:
            setup_boxes_environment()
        bpy.context.scene.render.filepath = args[0]
        bpy.ops.render.render(write_still=True)
        log(f"Render POV salvo em {args[0]}")
