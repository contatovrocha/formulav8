import bpy
import bmesh
import math
from mathutils import Vector, Euler

# ==============================================================================
# EVO-26 ULTRA-DETAILED COCKPIT & ASSEMBLY MANUAL (BLENDER 4.x / CYCLES / AgX)
# ==============================================================================
MANUAL_SPEC = {
    "root_collection": "EVO26_Cockpit_Manual_100",
    "exploded_view": True,      # True = vista explodida com folgas; False = montado
    "explode_scale": 1.0,
    "dimensions_mm": {
        "total_length": 5630.0,
        "wheelbase": 3400.0,
        "front_overhang": 1229.0,
        "rear_overhang": 1095.0,
        "wheel_diameter": 720.0,
        "front_tire_width": 365.0,
        "rear_tire_width": 405.0,
        "brake_disc_diameter": 270.0,
        "halo_bevel_diameter": 50.0,
        "halo_pillar_diameter": 36.0,
        "sw_width": 278.0,
        "sw_height": 158.0,
        "sw_tilt_deg": -16.0,
        "buckle_diameter": 90.0,
        "buckle_tilt_deg": -55.0,
        "mirror_housing_w": 155.0,
        "mirror_housing_h": 68.0,
        "mirror_stalk_len": 240.0,
        "wishbone_span": 520.0,
    },
    "palette": {
        "cement_bg": (0.29, 0.31, 0.34, 1.0),
        "navy_deep": (0.015, 0.023, 0.045, 1.0),
        "navy_edge": (0.028, 0.042, 0.076, 1.0),
        "yellow_sig": (0.95, 0.61, 0.01, 1.0),
        "carbon_dark": (0.008, 0.010, 0.013, 1.0),
        "carbon_light": (0.038, 0.043, 0.052, 1.0),
        "alcantara": (0.022, 0.023, 0.026, 1.0),
        "titanium": (0.58, 0.60, 0.64, 1.0),
        "dark_alloy": (0.14, 0.15, 0.18, 1.0),
        "harness": (0.020, 0.034, 0.072, 1.0),
        "tire": (0.020, 0.020, 0.023, 1.0),
    },
}


def log(mod, msg):
    print(f"[EVO26-MANUAL | {mod}] {msg}")


def recreate_col(name, parent):
    col = bpy.data.collections.get(name)
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    col = bpy.data.collections.new(name)
    parent.children.link(col)
    return col


def link_only(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def make_part(name, col, mat, dims, loc, rot_deg=(0.0, 0.0, 0.0), bevel_w=0.0025, segs=3, kind="CUBE"):
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    link_only(obj, col)
    if mat is not None:
        obj.data.materials.append(mat)

    bm = bmesh.new()
    if kind == "CUBE":
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=dims, verts=bm.verts)
    elif kind == "CYL":
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=32,
            radius1=dims[0], radius2=dims[1], depth=dims[2]
        )
    elif kind == "SPHERE":
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=dims[0])
    bm.to_mesh(mesh)
    bm.free()

    obj.location = Vector(loc)
    obj.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")

    for poly in obj.data.polygons:
        poly.use_smooth = True
    if bevel_w > 0.0 and kind == "CUBE":
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel_w
        mod.segments = segs
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32.0)
    return obj


def get_or_build_mat(name, builder):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    builder(nodes, links)
    return mat


def shader_carbon_2x2(coat=0.68, scale=540.0, bump_str=0.16):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = 0.25
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.08
        if "Anisotropic" in bsdf.inputs:
            bsdf.inputs["Anisotropic"].default_value = 0.65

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
        mix_w.inputs["Factor"].default_value = 0.85

        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.16
        ramp.color_ramp.elements[0].color = MANUAL_SPEC["palette"]["carbon_dark"]
        ramp.color_ramp.elements[1].position = 0.84
        ramp.color_ramp.elements[1].color = MANUAL_SPEC["palette"]["carbon_light"]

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


def shader_fresnel_navy():
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = 0.22
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.72
            bsdf.inputs["Coat Roughness"].default_value = 0.06

        lw = nodes.new("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.35
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = MANUAL_SPEC["palette"]["navy_deep"]
        ramp.color_ramp.elements[1].position = 0.85
        ramp.color_ramp.elements[1].color = MANUAL_SPEC["palette"]["navy_edge"]

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 1500.0
        noise.inputs["Detail"].default_value = 7.0
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.22
        mr.inputs["To Max"].default_value = 0.32

        links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def shader_pbr_simple(color, rough=0.35, metal=0.0, coat=0.0, scale=1800.0, bump_str=0.08):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metal
        bsdf.inputs["Roughness"].default_value = rough
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.08

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 8.0
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str
        bump.inputs["Distance"].default_value = 0.001

        links.new(tc.outputs["Object"], noise.inputs["Vector"])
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


def build_oled_texture():
    name = "EVO26_Manual_OLED_Img"
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    w, h = 1024, 640
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    buf = [0.0] * (w * h * 4)

    def rect(x0, y0, x1, y1, r, g, b):
        for y in range(max(0, int(y0)), min(h, int(y1))):
            row = y * w * 4
            for x in range(max(0, int(x0)), min(w, int(x1))):
                i = row + x * 4
                buf[i], buf[i + 1], buf[i + 2], buf[i + 3] = r, g, b, 1.0

    rect(0, 0, w, h, 0.006, 0.008, 0.012)
    rect(24, 24, w - 24, 30, 0.22, 0.26, 0.34)
    rect(345, 96, 351, h - 88, 0.20, 0.24, 0.32)
    rect(675, 96, 681, h - 88, 0.20, 0.24, 0.32)
    rect(370, h - 135, 515, h - 104, 0.06, 0.88, 0.26)
    rect(522, h - 135, 655, h - 104, 0.96, 0.65, 0.02)
    # Marcha N central
    rect(448, 195, 472, 415, 0.96, 0.98, 1.0)
    rect(554, 195, 578, 415, 0.96, 0.98, 1.0)
    for k in range(106):
        rect(468 + k * 0.82, 400 - k * 1.9, 488 + k * 0.82, 422 - k * 1.9, 0.96, 0.98, 1.0)
    # Faixa inferior E-26 STATUS: READY
    rect(32, 38, w - 32, 76, 0.02, 0.18, 0.06)
    rect(48, 50, 450, 64, 0.14, 0.95, 0.34)

    img.pixels = buf
    img.pack()
    return img


def shader_oled(img):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.01, 0.01, 0.01, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.06
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = img
        if "Emission Color" in bsdf.inputs:
            links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 4.2
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


# ------------------------------------------------------------------------------
# SUBCONJUNTO 01: HALO, PILAR CENTRAL, SUPORTES E ROLL HOOP
# ------------------------------------------------------------------------------
def build_01_halo_and_rollhoop(root_col, mats):
    col = recreate_col("01_Halo_And_RollHoop", root_col)
    dz = 0.28 if MANUAL_SPEC["exploded_view"] else 0.0

    curve = bpy.data.curves.new("EVO26_Halo_Main_Curve", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = (MANUAL_SPEC["dimensions_mm"]["halo_bevel_diameter"] * 0.5) / 1000.0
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
    for idx, p in enumerate(pts):
        bp = sp.bezier_points[idx]
        bp.co = Vector((p[0], p[1], p[2] + dz))
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    halo = bpy.data.objects.new("EVO26_Halo_Arch", curve)
    link_only(halo, col)
    halo.data.materials.append(mats["carbon_gloss"])

    pillar_r = (MANUAL_SPEC["dimensions_mm"]["halo_pillar_diameter"] * 0.5) / 1000.0
    make_part("EVO26_Halo_CenterPillar", col, mats["carbon_gloss"], (pillar_r, pillar_r, 0.28), (0.61, 0.0, 0.60 + dz * 0.5), (0.0, 16.0, 0.0), kind="CYL")
    make_part("EVO26_Halo_FairingBlade", col, mats["carbon_matte"], (0.022, 0.095, 0.065), (0.58, 0.0, 0.76 + dz), (0.0, 12.0, 0.0))
    make_part("EVO26_RollHoop_Upper", col, mats["carbon_gloss"], (0.055, 0.140, 0.120), (-0.42, 0.0, 0.78 + dz), (0.0, -8.0, 0.0), bevel_w=0.012)

    for side, sy in [("L", 0.34), ("R", -0.34)]:
        make_part(f"EVO26_Halo_MountBracket_{side}", col, mats["titanium"], (0.045, 0.035, 0.024), (-0.28, sy, 0.63 + dz))
        make_part(f"EVO26_Halo_Bolt_{side}", col, mats["dark_alloy"], (0.008, 0.008, 0.028), (-0.28, sy, 0.645 + dz), kind="CYL")


# ------------------------------------------------------------------------------
# SUBCONJUNTO 02: VOLANTE, QUICK-RELEASE, OLED, LEDS, BOTOES, DIALS E PADDLES
# ------------------------------------------------------------------------------
def build_02_steering_wheel(root_col, mats, oled_img):
    col = recreate_col("02_SteeringWheel_Assembly", root_col)
    sw_pos = (0.36, -0.26, 0.50) if MANUAL_SPEC["exploded_view"] else (0.36, 0.0, 0.50)
    sw_root = bpy.data.objects.new("EVO26_SteeringWheel_Root", None)
    link_only(sw_root, col)
    sw_root.location = Vector(sw_pos)
    sw_root.rotation_euler = Euler((0.0, math.radians(MANUAL_SPEC["dimensions_mm"]["sw_tilt_deg"]), 0.0), "XYZ")

    w_m = MANUAL_SPEC["dimensions_mm"]["sw_width"] / 1000.0
    h_m = MANUAL_SPEC["dimensions_mm"]["sw_height"] / 1000.0

    body = make_part("EVO26_SW_CarbonCasing", col, mats["carbon_gloss"], (0.026, w_m, h_m), (0.0, 0.0, 0.0), bevel_w=0.008)
    body.parent = sw_root

    qr = make_part("EVO26_SW_QuickRelease_Hub", col, mats["titanium"], (0.036, 0.036, 0.048), (0.036, 0.0, 0.0), (0.0, 90.0, 0.0), kind="CYL")
    qr.parent = sw_root

    for side, sy in [("L", 0.134), ("R", -0.134)]:
        grip = make_part(f"EVO26_SW_Grip_Alcantara_{side}", col, mats["alcantara"], (0.038, 0.035, 0.148), (-0.004, sy, -0.004), bevel_w=0.012)
        grip.parent = sw_root

        # Paddles duplos (cambio + embreagem)
        pad_shift = make_part(f"EVO26_SW_Paddle_Shift_{side}", col, mats["carbon_matte"], (0.006, 0.062, 0.034), (0.024, sy * 0.65, 0.018), bevel_w=0.002)
        pad_shift.parent = sw_root
        pad_clutch = make_part(f"EVO26_SW_Paddle_Clutch_{side}", col, mats["titanium"], (0.005, 0.052, 0.020), (0.028, sy * 0.65, -0.016), bevel_w=0.001)
        pad_clutch.parent = sw_root

    # Display OLED mapeado por UV
    scr_mesh = bpy.data.meshes.new("EVO26_SW_OLED_Mesh")
    scr = bpy.data.objects.new("EVO26_SW_OLED_Screen", scr_mesh)
    link_only(scr, col)
    scr.data.materials.append(mats["oled"])
    scr.parent = sw_root
    scr.location = Vector((-0.014, 0.0, 0.018))
    bm = bmesh.new()
    v0 = bm.verts.new((0.0, 0.058, 0.035))
    v1 = bm.verts.new((0.0, -0.058, 0.035))
    v2 = bm.verts.new((0.0, -0.058, -0.035))
    v3 = bm.verts.new((0.0, 0.058, -0.035))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_l = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]):
        loop[uv_l].uv = uv
    bm.to_mesh(scr_mesh)
    bm.free()

    # 15 LEDs RPM
    led_mats = [mats["led_green"]] * 5 + [mats["led_red"]] * 5 + [mats["led_blue"]] * 5
    for idx in range(15):
        ly = 0.054 - idx * (0.108 / 14.0)
        led = make_part(f"EVO26_SW_RPM_LED_{idx+1:02d}", col, led_mats[idx], (0.0025, 0.0025, 0.0025), (-0.015, ly, 0.062), kind="SPHERE")
        led.parent = sw_root

    # 8 Botoes + 5 Dials + Emblema #26
    btns = [
        ("Btn_L1", 0.090, 0.048, mats["btn_red"]), ("Btn_L2", 0.073, 0.042, mats["btn_yellow"]),
        ("Btn_L3", 0.090, 0.022, mats["btn_blue"]), ("Btn_L4", 0.073, 0.016, mats["btn_green"]),
        ("Btn_R1", -0.090, 0.048, mats["btn_red"]), ("Btn_R2", -0.073, 0.042, mats["btn_blue"]),
        ("Btn_R3", -0.090, 0.022, mats["btn_yellow"]), ("Btn_R4", -0.073, 0.016, mats["btn_green"]),
    ]
    for bname, by, bz, bmat in btns:
        b = make_part(f"EVO26_SW_{bname}", col, bmat, (0.0056, 0.0048, 0.006), (-0.015, by, bz), (0.0, 90.0, 0.0), kind="CYL")
        b.parent = sw_root

    dials = [
        ("Dial_Mid_L", 0.038, -0.032, mats["btn_red"]), ("Dial_Mid_R", -0.038, -0.032, mats["btn_green"]),
        ("Dial_Bot_L", 0.048, -0.060, mats["btn_blue"]), ("Dial_Bot_C", 0.0, -0.060, mats["btn_yellow"]),
        ("Dial_Bot_R", -0.048, -0.060, mats["btn_yellow"]),
    ]
    for dname, dy, dz, dmat in dials:
        d = make_part(f"EVO26_SW_{dname}", col, dmat, (0.0115, 0.010, 0.010), (-0.016, dy, dz), (0.0, 90.0, 0.0), kind="CYL")
        d.parent = sw_root

    badge = make_part("EVO26_SW_Badge_26", col, mats["yellow"], (0.003, 0.036, 0.019), (-0.0145, 0.0, -0.032), bevel_w=0.001)
    badge.parent = sw_root


# ------------------------------------------------------------------------------
# SUBCONJUNTO 03: MONOCOQUE, BICO AMARELO, BANCO, CINTO 6 PONTOS E PAINEL LATERAL
# ------------------------------------------------------------------------------
def build_03_monocoque_and_harness(root_col, mats):
    col = recreate_col("03_Monocoque_And_Harness", root_col)
    make_part("EVO26_Monocoque_NavyShell", col, mats["navy"], (2.20, 0.74, 0.36), (1.20, 0.0, 0.34), bevel_w=0.035)
    make_part("EVO26_Nose_YellowTip", col, mats["yellow"], (0.82, 0.34, 0.035), (1.52, 0.0, 0.51), bevel_w=0.010)
    make_part("EVO26_SeatTub_Alcantara", col, mats["alcantara"], (0.68, 0.44, 0.24), (-0.12, 0.0, 0.26), bevel_w=0.025)
    make_part("EVO26_Left_SwitchConsole", col, mats["carbon_matte"], (0.25, 0.078, 0.032), (0.12, 0.21, 0.26), (-22.0, 0.0, 0.0), bevel_w=0.004)

    # Chaves e botoes no painel lateral esquerdo
    make_part("EVO26_SwitchPanel_RedGuardBtn", col, mats["btn_red"], (0.009, 0.008, 0.012), (0.19, 0.20, 0.28), kind="CYL")
    make_part("EVO26_SwitchPanel_RotaryDial", col, mats["titanium"], (0.011, 0.010, 0.010), (0.06, 0.21, 0.28), kind="CYL")

    # Fivela central de titanio (90mm) + pinos de trava
    buckle_r = (MANUAL_SPEC["dimensions_mm"]["buckle_diameter"] * 0.5) / 1000.0
    buckle_tilt = MANUAL_SPEC["dimensions_mm"]["buckle_tilt_deg"]
    make_part("EVO26_Harness_Buckle_Center", col, mats["titanium"], (buckle_r, buckle_r * 0.92, 0.022), (0.02, 0.0, 0.22), (0.0, buckle_tilt, 0.0), kind="CYL")
    for ang in range(0, 360, 60):
        rad = math.radians(ang)
        px = 0.02 + math.cos(rad) * (buckle_r * 0.72)
        py = math.sin(rad) * (buckle_r * 0.72)
        make_part(f"EVO26_Buckle_Pin_{ang}", col, mats["dark_alloy"], (0.005, 0.005, 0.026), (px, py, 0.225), (0.0, buckle_tilt, 0.0), kind="CYL")

    for side, sy in [("L", 0.31), ("R", -0.31)]:
        make_part(f"EVO26_Cockpit_SideWall_{side}", col, mats["carbon_gloss"], (1.20, 0.075, 0.38), (0.02, sy, 0.44), bevel_w=0.015)
        make_part(f"EVO26_Headrest_Pad_{side}", col, mats["alcantara"], (0.35, 0.078, 0.165), (-0.24, sy * 0.84, 0.55), bevel_w=0.022)
        make_part(f"EVO26_Harness_Strap_{side}", col, mats["harness"], (0.26, 0.048, 0.006), (-0.08, sy * 0.35, 0.34), (0.0, 42.0, 0.0), bevel_w=0.001)
        make_part(f"EVO26_Harness_Anchor_{side}", col, mats["titanium"], (0.024, 0.024, 0.014), (-0.20, sy * 0.55, 0.44), bevel_w=0.002)


# ------------------------------------------------------------------------------
# SUBCONJUNTO 04: RETROVISORES, SUSPENSÃO WISHBONE E RODAS 18" (720mm x 365mm)
# ------------------------------------------------------------------------------
def build_04_mirrors_suspension_and_wheels(root_col, mats):
    col = recreate_col("04_Mirrors_Suspension_Wheels", root_col)
    wheel_r = (MANUAL_SPEC["dimensions_mm"]["wheel_diameter"] * 0.5) / 1000.0
    tire_w = MANUAL_SPEC["dimensions_mm"]["front_tire_width"] / 1000.0
    m_w = MANUAL_SPEC["dimensions_mm"]["mirror_housing_w"] / 1000.0
    m_h = MANUAL_SPEC["dimensions_mm"]["mirror_housing_h"] / 1000.0
    m_stalk = MANUAL_SPEC["dimensions_mm"]["mirror_stalk_len"] / 1000.0
    wb_len = MANUAL_SPEC["dimensions_mm"]["wishbone_span"] / 1000.0
    exp_y = 0.24 if MANUAL_SPEC["exploded_view"] else 0.0

    for side, sy in [("L", 1.0), ("R", -1.0)]:
        my = sy * (0.54 + exp_y)
        make_part(f"EVO26_Mirror_Stalk_{side}", col, mats["navy"], (0.035, m_stalk, 0.012), (0.52, sy * 0.42, 0.56), bevel_w=0.003)
        make_part(f"EVO26_Mirror_Housing_{side}", col, mats["navy"], (0.085, m_w, m_h), (0.52, my, 0.58), (0.0, 0.0, -14.0 * sy), bevel_w=0.012)
        make_part(f"EVO26_Mirror_Glass_{side}", col, mats["titanium"], (0.003, m_w * 0.92, m_h * 0.82), (0.476, my, 0.58), (0.0, 0.0, -14.0 * sy), bevel_w=0.001)

        wy = sy * (0.82 + exp_y * 1.3)
        make_part(f"EVO26_FrontTire_{side}", col, mats["tire"], (wheel_r, wheel_r, tire_w), (1.65, wy, wheel_r), (90.0, 0.0, 0.0), kind="CYL")
        make_part(f"EVO26_TireStripe_Yellow_{side}", col, mats["yellow"], (wheel_r * 0.76, wheel_r * 0.76, tire_w + 0.004), (1.65, wy, wheel_r), (90.0, 0.0, 0.0), kind="CYL")
        make_part(f"EVO26_Wheel_ValveSensor_{side}", col, mats["titanium"], (0.006, 0.006, 0.022), (1.65, wy + sy * (tire_w * 0.52), wheel_r + wheel_r * 0.55), (90.0, 0.0, 0.0), kind="CYL")

        for idx, az in enumerate([0.44, 0.28]):
            make_part(f"EVO26_Wishbone_Arm_{side}_{idx+1}", col, mats["carbon_matte"], (0.045, wb_len, 0.018), (1.60, sy * 0.45, az), (0.0, 0.0, 12.0 * sy), bevel_w=0.003)
            make_part(f"EVO26_Wishbone_RodEnd_{side}_{idx+1}", col, mats["titanium"], (0.014, 0.014, 0.024), (1.60, sy * 0.70, az), kind="CYL")


# ------------------------------------------------------------------------------
# SUBCONJUNTO 05: PEDAIS (FREIO, ACELERADOR, DEAD PEDAL) E FOOTBOX
# ------------------------------------------------------------------------------
def build_05_pedals_and_footbox(root_col, mats):
    col = recreate_col("05_Pedals_And_Footbox", root_col)
    dx = 0.22 if MANUAL_SPEC["exploded_view"] else 0.0

    make_part("EVO26_Footbox_Bulkhead", col, mats["carbon_matte"], (0.020, 0.46, 0.34), (1.05 + dx, 0.0, 0.22), bevel_w=0.005)
    make_part("EVO26_Pedal_DeadFootrest", col, mats["titanium"], (0.012, 0.085, 0.210), (0.96 + dx, 0.16, 0.20), (0.0, -28.0, 0.0), bevel_w=0.002)
    make_part("EVO26_Pedal_Brake", col, mats["titanium"], (0.016, 0.095, 0.075), (0.95 + dx, 0.03, 0.22), (0.0, -35.0, 0.0), bevel_w=0.002)
    make_part("EVO26_Pedal_Throttle", col, mats["dark_alloy"], (0.014, 0.075, 0.165), (0.95 + dx, -0.09, 0.19), (0.0, -25.0, 0.0), bevel_w=0.002)


def setup_scene_and_cam(root_col):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    if hasattr(scene, "cycles"):
        scene.cycles.samples = 128
        scene.cycles.use_denoising = True
        if hasattr(scene.cycles, "denoiser"):
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
        scene.view_settings.exposure = -0.05
    except Exception:
        pass

    world = scene.world or bpy.data.worlds.new("EVO26_Manual_World")
    scene.world = world
    world.use_nodes = True
    wnodes = world.node_tree.nodes
    wlinks = world.node_tree.links
    wnodes.clear()
    w_out = wnodes.new("ShaderNodeOutputWorld")
    w_bg = wnodes.new("ShaderNodeBackground")
    w_bg.inputs["Color"].default_value = MANUAL_SPEC["palette"]["cement_bg"]
    w_bg.inputs["Strength"].default_value = 0.85
    wlinks.new(w_bg.outputs["Background"], w_out.inputs["Surface"])

    cam_data = bpy.data.cameras.new("EVO26_Manual_Cam")
    cam_obj = bpy.data.objects.new("EVO26_Manual_Cam", cam_data)
    link_only(cam_obj, root_col)
    cam_obj.location = Vector((-1.45, -1.55, 1.38))
    cam_obj.rotation_euler = (Vector((0.65, 0.0, 0.52)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    cam_obj.data.lens = 28.0
    scene.camera = cam_obj


def run_manual_100():
    log("INICIO", "Gerando cockpit EVO-26 100% detalhado com subpecas...")
    root_col = recreate_col(MANUAL_SPEC["root_collection"], bpy.context.scene.collection)
    oled_img = build_oled_texture()
    p = MANUAL_SPEC["palette"]

    mats = {
        "carbon_gloss": get_or_build_mat("Man_Carbon_2x2_Gloss", shader_carbon_2x2(0.68, 540.0, 0.16)),
        "carbon_matte": get_or_build_mat("Man_Carbon_2x2_Matte", shader_carbon_2x2(0.18, 540.0, 0.15)),
        "navy": get_or_build_mat("Man_EVO26_Navy", shader_fresnel_navy()),
        "yellow": get_or_build_mat("Man_EVO26_Yellow", shader_pbr_simple(p["yellow_sig"], 0.20, 0.04, 0.82, 900.0, 0.02)),
        "alcantara": get_or_build_mat("Man_Alcantara", shader_pbr_simple(p["alcantara"], 0.88, 0.0, 0.0, 3200.0, 0.22)),
        "titanium": get_or_build_mat("Man_Titanium", shader_pbr_simple(p["titanium"], 0.22, 0.95, 0.0, 1200.0, 0.05)),
        "dark_alloy": get_or_build_mat("Man_DarkAlloy", shader_pbr_simple(p["dark_alloy"], 0.34, 0.85, 0.0, 1400.0, 0.06)),
        "harness": get_or_build_mat("Man_Harness", shader_pbr_simple(p["harness"], 0.78, 0.0, 0.0, 1800.0, 0.18)),
        "tire": get_or_build_mat("Man_Tire_18", shader_pbr_simple(p["tire"], 0.54, 0.0, 0.02, 2600.0, 0.25)),
        "oled": get_or_build_mat("Man_OLED", shader_oled(oled_img)),
        "led_green": get_or_build_mat("Man_LED_G", shader_emit((0.08, 0.95, 0.22, 1.0), 14.0)),
        "led_red": get_or_build_mat("Man_LED_R", shader_emit((0.98, 0.12, 0.08, 1.0), 14.0)),
        "led_blue": get_or_build_mat("Man_LED_B", shader_emit((0.10, 0.45, 1.0, 1.0), 14.0)),
        "btn_red": get_or_build_mat("Man_Btn_R", shader_pbr_simple((0.82, 0.06, 0.06, 1.0), 0.30, 0.05, 0.35)),
        "btn_yellow": get_or_build_mat("Man_Btn_Y", shader_pbr_simple((0.95, 0.65, 0.02, 1.0), 0.30, 0.05, 0.35)),
        "btn_blue": get_or_build_mat("Man_Btn_B", shader_pbr_simple((0.08, 0.35, 0.88, 1.0), 0.30, 0.05, 0.35)),
        "btn_green": get_or_build_mat("Man_Btn_G", shader_pbr_simple((0.08, 0.68, 0.24, 1.0), 0.30, 0.05, 0.35)),
    }

    build_01_halo_and_rollhoop(root_col, mats)
    build_02_steering_wheel(root_col, mats, oled_img)
    build_03_monocoque_and_harness(root_col, mats)
    build_04_mirrors_suspension_and_wheels(root_col, mats)
    build_05_pedals_and_footbox(root_col, mats)
    setup_scene_and_cam(root_col)
    log("FIM", "Cockpit EVO-26 gerado em 5 subcolecoes modulares.")


if __name__ == "__main__":
    run_manual_100()
