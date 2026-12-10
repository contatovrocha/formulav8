import bpy
import bmesh
import math
from mathutils import Vector, Euler, Matrix

# ==============================================================================
# EVO-26 ULTRA-DETAILED COCKPIT BUILDER (BLENDER 4.x / CYCLES / AgX)
# ==============================================================================
COCKPIT_SPEC = {
    "collection_name": "EVO26_Cockpit_Master",
    "chassis_mm": {
        "total_length": 5630.0,
        "wheelbase": 3400.0,
        "front_overhang": 1229.0,
        "rear_overhang": 1095.0,
        "wheel_diameter": 720.0,
        "front_tire_width": 365.0,
        "rear_tire_width": 405.0,
        "brake_disc_diameter": 270.0,
    },
    "palette": {
        "navy_deep": (0.014, 0.022, 0.044, 1.0),
        "navy_highlight": (0.028, 0.042, 0.075, 1.0),
        "yellow_sig": (0.95, 0.61, 0.01, 1.0),
        "carbon_weave_dark": (0.008, 0.010, 0.013, 1.0),
        "carbon_weave_light": (0.038, 0.043, 0.052, 1.0),
        "alcantara": (0.022, 0.023, 0.026, 1.0),
        "titanium": (0.56, 0.58, 0.62, 1.0),
        "harness_strap": (0.018, 0.030, 0.062, 1.0),
        "tire_rubber": (0.019, 0.019, 0.022, 1.0),
        "pit_concrete": (0.28, 0.29, 0.31, 1.0),
        "asphalt_track": (0.052, 0.055, 0.062, 1.0),
    },
    "render": {
        "res_x": 1920,
        "res_y": 1080,
        "samples": 128,
        "exposure": -0.05,
        "pov_location": (-0.08, 0.0, 0.67),
        "pov_target": (1.45, 0.0, 0.49),
        "pov_lens_mm": 21.0,
    },
}


def log(stage, msg):
    print(f"[EVO26-MASTER | {stage}] {msg}")


def recreate_collection(name):
    col = bpy.data.collections.get(name)
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_to_col(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def make_mesh_obj(name, col, mat=None):
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj, mesh


def apply_smoothing_and_bevel(obj, bevel_w=0.0025, segments=3, angle_deg=32.0):
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if bevel_w > 0.0:
        bev = obj.modifiers.new(name="Bevel_Detail", type="BEVEL")
        bev.width = bevel_w
        bev.segments = segments
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(angle_deg)


# ------------------------------------------------------------------------------
# 1. TEXTURA TELEMETRICA OLED DO VOLANTE EVO-26
# ------------------------------------------------------------------------------
def build_oled_telemetry_texture():
    img_name = "EVO26_OLED_Telemetry_Map"
    existing = bpy.data.images.get(img_name)
    if existing is not None:
        bpy.data.images.remove(existing)

    w, h = 1024, 640
    img = bpy.data.images.new(img_name, width=w, height=h, alpha=False)
    buf = [0.0] * (w * h * 4)

    def rect(x0, y0, x1, y1, r, g, b):
        xa, xb = max(0, int(x0)), min(w, int(x1))
        ya, yb = max(0, int(y0)), min(h, int(y1))
        for y in range(ya, yb):
            row = y * w * 4
            for x in range(xa, xb):
                idx = row + x * 4
                buf[idx] = r
                buf[idx + 1] = g
                buf[idx + 2] = b
                buf[idx + 3] = 1.0

    # Fundo preto OLED
    rect(0, 0, w, h, 0.006, 0.008, 0.012)

    # Moldura e grade interna do painel digital
    rect(20, 20, w - 20, 26, 0.22, 0.26, 0.34)
    rect(20, h - 88, w - 20, h - 82, 0.22, 0.26, 0.34)
    rect(340, 96, 346, h - 88, 0.20, 0.24, 0.32)
    rect(680, 96, 686, h - 88, 0.20, 0.24, 0.32)
    rect(20, 240, 340, 246, 0.14, 0.18, 0.24)
    rect(686, 290, w - 20, 296, 0.14, 0.18, 0.24)

    # Barra superior de delta/temperatura (verde + amarelo)
    rect(365, h - 135, 515, h - 104, 0.06, 0.88, 0.26)
    rect(522, h - 135, 660, h - 104, 0.96, 0.65, 0.02)

    # Indicador central de marcha "N"
    rect(448, 195, 472, 415, 0.96, 0.98, 1.0)
    rect(554, 195, 578, 415, 0.96, 0.98, 1.0)
    for i in range(106):
        rect(468 + i * 0.82, 400 - i * 1.9, 488 + i * 0.82, 422 - i * 1.9, 0.96, 0.98, 1.0)

    # Coluna esquerda: RPM (10,800) + DRS: OFF
    rect(48, 305, 305, 355, 0.90, 0.94, 1.0)
    rect(48, 272, 165, 292, 0.55, 0.65, 0.78)
    rect(48, 175, 225, 202, 0.12, 0.72, 0.96)

    # Coluna direita: SPEED 0 + LAP 01/52 + BIAS 54.2%
    rect(710, 415, 795, 455, 0.90, 0.94, 1.0)
    rect(710, 325, 955, 362, 0.92, 0.95, 1.0)
    rect(710, 210, 950, 238, 0.96, 0.62, 0.02)

    # Faixa inferior: E-26 STATUS: READY
    rect(32, 38, w - 32, 76, 0.02, 0.18, 0.06)
    rect(48, 50, 460, 64, 0.14, 0.95, 0.34)

    img.pixels = buf
    img.pack()
    return img


# ------------------------------------------------------------------------------
# 2. SHADERS PBR MULTICAMADAS (CARBONO 2x2 TWILL, PINTURA, ALCANTARA, TITANIO)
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


def shader_carbon_2x2(coat=0.68, scale=540.0, bump_str=0.17):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = 0.25
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.08
        if "Anisotropic" in bsdf.inputs:
            bsdf.inputs["Anisotropic"].default_value = 0.68

        tc = nodes.new("ShaderNodeTexCoord")
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale)
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(45.0))

        wx = nodes.new("ShaderNodeTexWave")
        wx.bands_direction = "X"
        wx.inputs["Scale"].default_value = 18.0
        wx.inputs["Distortion"].default_value = 0.28

        wy = nodes.new("ShaderNodeTexWave")
        wy.bands_direction = "Y"
        wy.inputs["Scale"].default_value = 18.0
        wy.inputs["Distortion"].default_value = 0.28

        mix_w = nodes.new("ShaderNodeMix")
        mix_w.data_type = "FLOAT"
        mix_w.blend_type = "MULTIPLY"
        mix_w.inputs["Factor"].default_value = 0.86

        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.16
        ramp.color_ramp.elements[0].color = COCKPIT_SPEC["palette"]["carbon_weave_dark"]
        ramp.color_ramp.elements[1].position = 0.84
        ramp.color_ramp.elements[1].color = COCKPIT_SPEC["palette"]["carbon_weave_light"]

        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.20
        mr.inputs["To Max"].default_value = 0.42

        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str
        bump.inputs["Distance"].default_value = 0.0007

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


def shader_fresnel_paint(col_a, col_b, metallic=0.22, coat=0.75, rough_min=0.22, rough_max=0.33):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.055

        lw = nodes.new("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.35

        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = col_a
        ramp.color_ramp.elements[1].position = 0.85
        ramp.color_ramp.elements[1].color = col_b

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 1600.0
        noise.inputs["Detail"].default_value = 7.0

        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = rough_min
        mr.inputs["To Max"].default_value = rough_max

        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.025
        bump.inputs["Distance"].default_value = 0.0004

        links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def shader_pbr_noise(base_col, rough_min=0.30, rough_max=0.55, metallic=0.0, coat=0.0, scale=1800.0, bump_str=0.12):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = base_col
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.08

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 10.0

        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = rough_min
        mr.inputs["To Max"].default_value = rough_max

        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str
        bump.inputs["Distance"].default_value = 0.0015

        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def shader_emit(color, strength=14.0):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        em = nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = color
        em.inputs["Strength"].default_value = strength
        links.new(em.outputs["Emission"], out.inputs["Surface"])
    return _build


def shader_oled(img):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.01, 0.01, 0.01, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.06
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.92
            bsdf.inputs["Coat Roughness"].default_value = 0.02

        tex = nodes.new("ShaderNodeTexImage")
        tex.image = img
        if "Emission Color" in bsdf.inputs:
            links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 4.2
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def shader_mirror():
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.88, 0.90, 0.94, 1.0)
        bsdf.inputs["Metallic"].default_value = 1.0
        bsdf.inputs["Roughness"].default_value = 0.012
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


# ------------------------------------------------------------------------------
# 3. CONSTRUCAO GEOMETRICA COMPLETA DO COCKPIT EVO-26
# ------------------------------------------------------------------------------
def create_halo(col, mat_carbon):
    curve = bpy.data.curves.new("EVO26_Halo_Curve", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.025
    curve.bevel_resolution = 10

    sp = curve.splines.new("BEZIER")
    pts = [
        (-0.30, -0.35, 0.63),
        (0.18, -0.34, 0.72),
        (0.57, 0.0, 0.74),
        (0.18, 0.34, 0.72),
        (-0.30, 0.35, 0.63),
    ]
    sp.bezier_points.add(len(pts) - 1)
    for idx, co in enumerate(pts):
        bp = sp.bezier_points[idx]
        bp.co = Vector(co)
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"

    halo = bpy.data.objects.new("EVO26_Halo_Arch", curve)
    link_to_col(halo, col)
    halo.data.materials.append(mat_carbon)

    pillar_c = bpy.data.curves.new("EVO26_Halo_Pillar_Curve", type="CURVE")
    pillar_c.dimensions = "3D"
    pillar_c.bevel_depth = 0.018
    pillar_c.bevel_resolution = 8
    ps = pillar_c.splines.new("POLY")
    ps.points.add(1)
    ps.points[0].co = (0.57, 0.0, 0.74, 1.0)
    ps.points[1].co = (0.65, 0.0, 0.47, 1.0)
    pillar = bpy.data.objects.new("EVO26_Halo_CenterPillar", pillar_c)
    link_to_col(pillar, col)
    pillar.data.materials.append(mat_carbon)


def create_steering_wheel(col, mats):
    root = bpy.data.objects.new("EVO26_SteeringWheel_Root", None)
    link_to_col(root, col)
    root.location = Vector((0.36, 0.0, 0.50))
    root.rotation_euler = Euler((0.0, math.radians(-16.0), 0.0), "XYZ")

    # Corpo central em carbono
    body, mesh = make_mesh_obj("EVO26_SW_Body", col, mats["carbon_gloss"])
    body.parent = root
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.026, 0.278, 0.158), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    apply_smoothing_and_bevel(body, bevel_w=0.008, segments=4)

    # Punhos esquerdo e direito em Alcantara
    for side, sy in [("L", 0.134), ("R", -0.134)]:
        grip, gmesh = make_mesh_obj(f"EVO26_SW_Grip_{side}", col, mats["alcantara"])
        grip.parent = root
        grip.location = Vector((-0.004, sy, -0.004))
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.038, 0.035, 0.148), verts=bm.verts)
        bm.to_mesh(gmesh)
        bm.free()
        apply_smoothing_and_bevel(grip, bevel_w=0.012, segments=4)

        # Borboletas traseiras de cambio/embreagem (paddles)
        pad, pmesh = make_mesh_obj(f"EVO26_SW_Paddle_{side}", col, mats["carbon_matte"])
        pad.parent = root
        pad.location = Vector((0.024, sy * 0.65, 0.015))
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.006, 0.062, 0.034), verts=bm.verts)
        bm.to_mesh(pmesh)
        bm.free()
        apply_smoothing_and_bevel(pad, bevel_w=0.002, segments=2)

    # Tela OLED central mapeada por UV
    scr, smesh = make_mesh_obj("EVO26_SW_OLED", col, mats["oled"])
    scr.parent = root
    scr.location = Vector((-0.014, 0.0, 0.018))
    bm = bmesh.new()
    v0 = bm.verts.new((0.0, 0.058, 0.035))
    v1 = bm.verts.new((0.0, -0.058, 0.035))
    v2 = bm.verts.new((0.0, -0.058, -0.035))
    v3 = bm.verts.new((0.0, 0.058, -0.035))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]):
        loop[uv_layer].uv = uv
    bm.to_mesh(smesh)
    bm.free()

    # Barra de 15 LEDs de RPM
    led_mats = [mats["led_green"]] * 5 + [mats["led_red"]] * 5 + [mats["led_blue"]] * 5
    for idx in range(15):
        ly = 0.054 - idx * (0.108 / 14.0)
        led, lmesh = make_mesh_obj(f"EVO26_SW_LED_{idx+1:02d}", col, led_mats[idx])
        led.parent = root
        led.location = Vector((-0.015, ly, 0.062))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0025)
        bm.to_mesh(lmesh)
        bm.free()

    # Botoes superiores e seletores rotativos inferiores
    buttons = [
        ("Btn_L1", 0.090, 0.048, mats["btn_red"]),
        ("Btn_L2", 0.073, 0.042, mats["btn_yellow"]),
        ("Btn_L3", 0.090, 0.022, mats["btn_blue"]),
        ("Btn_L4", 0.073, 0.016, mats["btn_green"]),
        ("Btn_R1", -0.090, 0.048, mats["btn_red"]),
        ("Btn_R2", -0.073, 0.042, mats["btn_blue"]),
        ("Btn_R3", -0.090, 0.022, mats["btn_yellow"]),
        ("Btn_R4", -0.073, 0.016, mats["btn_green"]),
    ]
    for bname, by, bz, bmat in buttons:
        bobj, bmesh_d = make_mesh_obj(f"EVO26_SW_{bname}", col, bmat)
        bobj.parent = root
        bobj.location = Vector((-0.015, by, bz))
        bobj.rotation_euler = Euler((0.0, math.radians(90.0), 0.0), "XYZ")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.0056, radius2=0.0048, depth=0.006)
        bm.to_mesh(bmesh_d)
        bm.free()

    dials = [
        ("Dial_Mid_L", 0.038, -0.032, mats["btn_red"]),
        ("Dial_Mid_R", -0.038, -0.032, mats["btn_green"]),
        ("Dial_Bot_L", 0.048, -0.060, mats["btn_blue"]),
        ("Dial_Bot_C", 0.0, -0.060, mats["btn_yellow"]),
        ("Dial_Bot_R", -0.048, -0.060, mats["btn_yellow"]),
    ]
    for dname, dy, dz, dmat in dials:
        dobj, dmesh_d = make_mesh_obj(f"EVO26_SW_{dname}", col, dmat)
        dobj.parent = root
        dobj.location = Vector((-0.016, dy, dz))
        dobj.rotation_euler = Euler((0.0, math.radians(90.0), 0.0), "XYZ")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=22, radius1=0.0115, radius2=0.010, depth=0.010)
        bm.to_mesh(dmesh_d)
        bm.free()

    # Emblema amarelo #26 no centro inferior do volante
    badge, b_mesh = make_mesh_obj("EVO26_SW_Badge_26", col, mats["yellow"])
    badge.parent = root
    badge.location = Vector((-0.0145, 0.0, -0.032))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.003, 0.036, 0.019), verts=bm.verts)
    bm.to_mesh(b_mesh)
    bm.free()


def create_monocoque_harness_and_switches(col, mats):
    # Monocoque azul-marinho + detalhe amarelo no bico
    mono, m_mesh = make_mesh_obj("EVO26_Monocoque_Navy", col, mats["navy"])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(2.20, 0.74, 0.36), verts=bm.verts)
    bm.to_mesh(m_mesh)
    bm.free()
    mono.location = Vector((1.20, 0.0, 0.34))
    apply_smoothing_and_bevel(mono, bevel_w=0.035, segments=4)

    nose_y, ny_mesh = make_mesh_obj("EVO26_Nose_Yellow_Trim", col, mats["yellow"])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.82, 0.34, 0.035), verts=bm.verts)
    bm.to_mesh(ny_mesh)
    bm.free()
    nose_y.location = Vector((1.52, 0.0, 0.51))
    apply_smoothing_and_bevel(nose_y, bevel_w=0.01, segments=3)

    # Paredes internas do cockpit e apoios de cabeca
    for side, sy in [("L", 0.31), ("R", -0.31)]:
        wall, w_mesh = make_mesh_obj(f"EVO26_Cockpit_SideWall_{side}", col, mats["carbon_gloss"])
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(1.20, 0.075, 0.38), verts=bm.verts)
        bm.to_mesh(w_mesh)
        bm.free()
        wall.location = Vector((0.02, sy, 0.44))
        apply_smoothing_and_bevel(wall, bevel_w=0.015, segments=3)

        pad, p_mesh = make_mesh_obj(f"EVO26_Headrest_{side}", col, mats["alcantara"])
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.35, 0.078, 0.165), verts=bm.verts)
        bm.to_mesh(p_mesh)
        bm.free()
        pad.location = Vector((-0.24, sy * 0.84, 0.55))
        apply_smoothing_and_bevel(pad, bevel_w=0.022, segments=4)

    # Console de botoes esquerdo interno
    sw_box, sb_mesh = make_mesh_obj("EVO26_Left_SwitchPanel", col, mats["carbon_matte"])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.25, 0.078, 0.032), verts=bm.verts)
    bm.to_mesh(sb_mesh)
    bm.free()
    sw_box.location = Vector((0.12, 0.21, 0.26))
    sw_box.rotation_euler = Euler((math.radians(-22.0), 0.0, 0.0), "XYZ")
    apply_smoothing_and_bevel(sw_box, bevel_w=0.004, segments=3)

    # Fivela central de titanio + cintos de 6 pontos
    buckle, b_mesh = make_mesh_obj("EVO26_Harness_Buckle_Ti", col, mats["titanium"])
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=0.045, radius2=0.041, depth=0.022)
    bm.to_mesh(b_mesh)
    bm.free()
    buckle.location = Vector((0.02, 0.0, 0.22))
    buckle.rotation_euler = Euler((0.0, math.radians(-55.0), 0.0), "XYZ")
    apply_smoothing_and_bevel(buckle, bevel_w=0.003, segments=3)

    straps = [
        ("Shoulder_L", (-0.18, 0.11, 0.45), (0.02, 0.02, 0.23)),
        ("Shoulder_R", (-0.18, -0.11, 0.45), (0.02, -0.02, 0.23)),
        ("Lap_L", (0.02, 0.22, 0.21), (0.02, 0.03, 0.22)),
        ("Lap_R", (0.02, -0.22, 0.21), (0.02, -0.03, 0.22)),
        ("Sub_L", (0.14, 0.05, 0.14), (0.02, 0.02, 0.21)),
        ("Sub_R", (0.14, -0.05, 0.14), (0.02, -0.02, 0.21)),
    ]
    for sname, p0, p1 in straps:
        v0, v1 = Vector(p0), Vector(p1)
        diff = v1 - v0
        st, st_mesh = make_mesh_obj(f"EVO26_Strap_{sname}", col, mats["harness"])
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(diff.length, 0.048, 0.006), verts=bm.verts)
        bm.to_mesh(st_mesh)
        bm.free()
        st.location = (v0 + v1) * 0.5
        st.rotation_euler = diff.to_track_quat("X", "Z").to_euler()


def create_mirrors_wheels_and_backdrop(col, mats):
    # Retrovisores externos
    for side, sy in [("L", 0.54), ("R", -0.54)]:
        stalk, st_m = make_mesh_obj(f"EVO26_Mirror_Stalk_{side}", col, mats["navy"])
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.035, 0.24, 0.012), verts=bm.verts)
        bm.to_mesh(st_m)
        bm.free()
        stalk.location = Vector((0.52, sy * 0.78, 0.56))

        hous, h_m = make_mesh_obj(f"EVO26_Mirror_Housing_{side}", col, mats["navy"])
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.085, 0.155, 0.068), verts=bm.verts)
        bm.to_mesh(h_m)
        bm.free()
        hous.location = Vector((0.52, sy, 0.58))
        hous.rotation_euler = Euler((0.0, 0.0, math.radians(-14.0 if sy > 0 else 14.0)), "XYZ")
        apply_smoothing_and_bevel(hous, bevel_w=0.012, segments=4)

        glass, g_m = make_mesh_obj(f"EVO26_Mirror_Glass_{side}", col, mats["mirror"])
        glass.parent = hous
        glass.location = Vector((-0.043, 0.0, 0.0))
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.002, 0.142, 0.056), verts=bm.verts)
        bm.to_mesh(g_m)
        bm.free()

    # Rodas dianteiras 720mm x 365mm + faixa amarela + suspensao
    wheel_r = (COCKPIT_SPEC["chassis_mm"]["wheel_diameter"] * 0.5) / 1000.0
    tire_w = COCKPIT_SPEC["chassis_mm"]["front_tire_width"] / 1000.0
    for side, sy in [("FL", 0.82), ("FR", -0.82)]:
        tire, t_m = make_mesh_obj(f"EVO26_FrontTire_{side}", col, mats["tire"])
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=wheel_r, radius2=wheel_r, depth=tire_w)
        bm.to_mesh(t_m)
        bm.free()
        tire.location = Vector((1.65, sy, wheel_r))
        tire.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0), "XYZ")
        apply_smoothing_and_bevel(tire, bevel_w=0.025, segments=4)

        stripe, s_m = make_mesh_obj(f"EVO26_TireStripe_{side}", col, mats["yellow"])
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=False, segments=48, radius1=wheel_r * 0.76, radius2=wheel_r * 0.76, depth=tire_w + 0.004)
        bm.to_mesh(s_m)
        bm.free()
        stripe.location = Vector((1.65, sy, wheel_r))
        stripe.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0), "XYZ")

        for arm_i, az in enumerate([0.44, 0.28]):
            arm, a_m = make_mesh_obj(f"EVO26_Wishbone_{side}_{arm_i+1}", col, mats["carbon_matte"])
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.045, 0.52, 0.018), verts=bm.verts)
            bm.to_mesh(a_m)
            bm.free()
            arm.location = Vector((1.60, sy * 0.55, az))

    # Piso de pit-lane / pista a frente do carro
    ground, gr_m = make_mesh_obj("EVO26_Pit_And_Track_Ground", col, mats["asphalt"])
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=4, y_segments=4, size=60.0)
    bm.to_mesh(gr_m)
    bm.free()
    ground.location = Vector((20.0, 0.0, 0.0))


def setup_cycles_agx_and_pov(col):
    scene = bpy.context.scene
    rc = COCKPIT_SPEC["render"]
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = rc["res_x"]
    scene.render.resolution_y = rc["res_y"]

    if hasattr(scene, "cycles"):
        scene.cycles.samples = rc["samples"]
        scene.cycles.use_denoising = True
        if hasattr(scene.cycles, "denoiser"):
            scene.cycles.denoiser = "OPENIMAGEDENOISE"

    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
        scene.view_settings.exposure = rc["exposure"]
    except Exception:
        pass

    world = scene.world or bpy.data.worlds.new("EVO26_PitDaylight_World")
    scene.world = world
    world.use_nodes = True
    wnodes = world.node_tree.nodes
    wlinks = world.node_tree.links
    wnodes.clear()
    w_out = wnodes.new("ShaderNodeOutputWorld")
    w_bg = wnodes.new("ShaderNodeBackground")
    sky = wnodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(46.0)
    sky.sun_rotation = math.radians(28.0)
    w_bg.inputs["Strength"].default_value = 0.55
    wlinks.new(sky.outputs["Color"], w_bg.inputs["Color"])
    wlinks.new(w_bg.outputs["Background"], w_out.inputs["Surface"])

    cam_data = bpy.data.cameras.new("EVO26_Cockpit_POV_Cam")
    cam_obj = bpy.data.objects.new("EVO26_Cockpit_POV_Cam", cam_data)
    link_to_col(cam_obj, col)
    cam_obj.location = Vector(rc["pov_location"])
    cam_obj.rotation_euler = (Vector(rc["pov_target"]) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    cam_obj.data.lens = rc["pov_lens_mm"]
    cam_obj.data.dof.use_dof = True
    cam_obj.data.dof.focus_distance = 0.55
    cam_obj.data.dof.aperture_fstop = 5.6
    scene.camera = cam_obj


def run_cockpit_master():
    log("INICIO", "Gerando cockpit completo EVO-26...")
    col = recreate_collection(COCKPIT_SPEC["collection_name"])
    oled_img = build_oled_telemetry_texture()
    pal = COCKPIT_SPEC["palette"]

    mats = {
        "carbon_gloss": get_or_create_mat("Cockpit_Carbon_2x2_Gloss", shader_carbon_2x2(coat=0.70, scale=540.0, bump_str=0.17)),
        "carbon_matte": get_or_create_mat("Cockpit_Carbon_2x2_Matte", shader_carbon_2x2(coat=0.18, scale=540.0, bump_str=0.16)),
        "navy": get_or_create_mat("Cockpit_EVO26_Navy", shader_fresnel_paint(pal["navy_deep"], pal["navy_highlight"], metallic=0.22, coat=0.75)),
        "yellow": get_or_create_mat("Cockpit_EVO26_Yellow", shader_pbr_noise(pal["yellow_sig"], 0.17, 0.24, 0.04, 0.82, 900.0, 0.025)),
        "alcantara": get_or_create_mat("Cockpit_Alcantara", shader_pbr_noise(pal["alcantara"], 0.82, 0.94, 0.0, 0.0, 3400.0, 0.24)),
        "titanium": get_or_create_mat("Cockpit_Titanium", shader_pbr_noise(pal["titanium"], 0.20, 0.34, 0.95, 0.0, 1200.0, 0.05)),
        "harness": get_or_create_mat("Cockpit_Harness", shader_pbr_noise(pal["harness_strap"], 0.72, 0.86, 0.0, 0.0, 2000.0, 0.18)),
        "tire": get_or_create_mat("Cockpit_Tire_18", shader_pbr_noise(pal["tire_rubber"], 0.44, 0.72, 0.0, 0.02, 2600.0, 0.26)),
        "asphalt": get_or_create_mat("Cockpit_Asphalt", shader_pbr_noise(pal["asphalt_track"], 0.55, 0.85, 0.0, 0.04, 2400.0, 0.38)),
        "mirror": get_or_create_mat("Cockpit_Mirror", shader_mirror()),
        "oled": get_or_create_mat("Cockpit_OLED", shader_oled(oled_img)),
        "led_green": get_or_create_mat("Cockpit_LED_G", shader_emit((0.08, 0.95, 0.22, 1.0), 14.0)),
        "led_red": get_or_create_mat("Cockpit_LED_R", shader_emit((0.98, 0.12, 0.08, 1.0), 14.0)),
        "led_blue": get_or_create_mat("Cockpit_LED_B", shader_emit((0.10, 0.45, 1.0, 1.0), 14.0)),
        "btn_red": get_or_create_mat("Cockpit_Btn_R", shader_pbr_noise((0.82, 0.06, 0.06, 1.0), 0.26, 0.36, 0.05, 0.35)),
        "btn_yellow": get_or_create_mat("Cockpit_Btn_Y", shader_pbr_noise((0.95, 0.65, 0.02, 1.0), 0.26, 0.36, 0.05, 0.35)),
        "btn_blue": get_or_create_mat("Cockpit_Btn_B", shader_pbr_noise((0.08, 0.35, 0.88, 1.0), 0.26, 0.36, 0.05, 0.35)),
        "btn_green": get_or_create_mat("Cockpit_Btn_G", shader_pbr_noise((0.08, 0.68, 0.24, 1.0), 0.26, 0.36, 0.05, 0.35)),
    }

    create_halo(col, mats["carbon_gloss"])
    create_steering_wheel(col, mats)
    create_monocoque_harness_and_switches(col, mats)
    create_mirrors_wheels_and_backdrop(col, mats)
    setup_cycles_agx_and_pov(col)
    log("FIM", "Cockpit EVO-26 gerado com sucesso na colecao EVO26_Cockpit_Master.")


if __name__ == "__main__":
    run_cockpit_master()
