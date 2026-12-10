import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

# ==============================================================================
# EVO-26 PARAMETRIC MULTIPLIER & ULTRA-DETAIL GENERATOR (BLENDER 4.x / CYCLES)
# ==============================================================================
MASTER_SPEC = {
    "collection_name": "EVO26_UltraDetail_Generated",
    "export_expanded_py_path": "",  # Ex: "//evo26_expanded_scene.py" (opcional)
    "dimensions_mm": {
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
        "navy_light": (0.028, 0.042, 0.076, 1.0),
        "yellow_sig": (0.95, 0.61, 0.01, 1.0),
        "carbon_dark": (0.008, 0.010, 0.013, 1.0),
        "carbon_light": (0.038, 0.043, 0.052, 1.0),
        "alcantara": (0.022, 0.023, 0.026, 1.0),
        "titanium": (0.58, 0.60, 0.64, 1.0),
        "dark_alloy": (0.14, 0.15, 0.18, 1.0),
        "brake_glow": (1.0, 0.14, 0.01, 1.0),
        "asphalt": (0.050, 0.053, 0.058, 1.0),
        "kerb_red": (0.58, 0.035, 0.035, 1.0),
        "kerb_white": (0.78, 0.80, 0.82, 1.0),
    },
    "multiplier_counts": {
        "fasteners_per_side": 24,     # Parafusos/rebites em monocoque, assoalho e carenagem
        "knurl_ridges_per_dial": 18, # Estrias perifericas em cada seletor rotativo
        "brake_cooling_holes": 28,   # Furos/canais radiais por disco de freio (270mm)
        "kerb_segments": 40,         # Segmentos alternados de zebra vermelha/branca
        "barrier_posts": 32,         # Postes de protecao ao longo da borda
    },
    "brake_heat": 0.65,
    "render": {
        "res_x": 1920,
        "res_y": 1080,
        "samples": 128,
        "exposure": -0.05,
    },
}


def log(mod, msg):
    print(f"[EVO26-MULTIPLIER | {mod}] {msg}")


def get_clean_collection(name, parent=None):
    parent = parent or bpy.context.scene.collection
    col = bpy.data.collections.get(name)
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    col = bpy.data.collections.new(name)
    parent.children.link(col)
    return col


def link_exclusive(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def spawn_mesh(name, col, mat, kind="CUBE", dims=(0.1, 0.1, 0.1), loc=(0.0, 0.0, 0.0), rot_deg=(0.0, 0.0, 0.0), bevel_w=0.002, segs=3):
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    link_exclusive(obj, col)
    if mat is not None:
        obj.data.materials.append(mat)

    bm = bmesh.new()
    if kind == "CUBE":
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=dims, verts=bm.verts)
    elif kind == "CYL":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=dims[0], radius2=dims[1], depth=dims[2])
    elif kind == "SPHERE":
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=dims[0])
    bm.to_mesh(mesh)
    bm.free()

    obj.location = Vector(loc)
    obj.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")

    for p in obj.data.polygons:
        p.use_smooth = True
    if bevel_w > 0.0 and kind == "CUBE":
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_w
        bev.segments = segs
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32.0)
    return obj


# ------------------------------------------------------------------------------
# SHADERS PBR PROCEDURAIS (CARBONO 2x2 TWILL, PINTURA AZUL-MARINHO, FREIO, ASFALTO)
# ------------------------------------------------------------------------------
def build_mat(name, builder):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    builder(nodes, links)
    return mat


def mat_carbon_twill(coat=0.68, scale=540.0, bump_str=0.17):
    def _fn(nodes, links):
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
        ramp.color_ramp.elements[0].color = MASTER_SPEC["palette"]["carbon_dark"]
        ramp.color_ramp.elements[1].position = 0.84
        ramp.color_ramp.elements[1].color = MASTER_SPEC["palette"]["carbon_light"]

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
    return _fn


def mat_navy_fresnel():
    def _fn(nodes, links):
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
        ramp.color_ramp.elements[0].color = MASTER_SPEC["palette"]["navy_deep"]
        ramp.color_ramp.elements[1].position = 0.85
        ramp.color_ramp.elements[1].color = MASTER_SPEC["palette"]["navy_light"]

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 1600.0
        noise.inputs["Detail"].default_value = 7.0
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.22
        mr.inputs["To Max"].default_value = 0.33

        links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _fn


def mat_pbr_grain(color, rough=0.35, metal=0.0, coat=0.0, scale=2000.0, bump_str=0.12, emit_strength=0.0):
    def _fn(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metal
        bsdf.inputs["Roughness"].default_value = rough
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.07
        if emit_strength > 0.0 and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = MASTER_SPEC["palette"]["brake_glow"]
            bsdf.inputs["Emission Strength"].default_value = emit_strength

        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 10.0
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str
        bump.inputs["Distance"].default_value = 0.002

        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _fn


# ------------------------------------------------------------------------------
# MULTIPLICADORES GEOMETRICOS DE MICRO-DETALHES (PARAFUSOS, DIALS, FREIOS, PISTA)
# ------------------------------------------------------------------------------
def multiply_chassis_fasteners(col, mat_ti):
    count = MASTER_SPEC["multiplier_counts"]["fasteners_per_side"]
    total = 0
    for side, sy in [("L", 0.35), ("R", -0.35)]:
        for i in range(count):
            t = i / max(1, count - 1)
            x = -1.6 + t * 3.4
            z = 0.24 + 0.14 * math.sin(t * math.pi)
            spawn_mesh(
                f"EVO26_Fastener_{side}_{i+1:02d}",
                col, mat_ti, kind="CYL",
                dims=(0.0045, 0.0045, 0.010),
                loc=(x, sy, z),
                rot_deg=(90.0, 0.0, 0.0),
                bevel_w=0.0
            )
            total += 1
    log("FASTENERS", f"{total} fixadores/rebites multiplicados no chassi.")


def multiply_dial_knurls_and_leds(root_col, mats):
    col = get_clean_collection("02_SteeringWheel_MicroDetails", root_col)
    sw_root = bpy.data.objects.new("EVO26_SteeringWheel_Root", None)
    link_exclusive(sw_root, col)
    sw_root.location = Vector((0.36, 0.0, 0.50))
    sw_root.rotation_euler = Euler((0.0, math.radians(-16.0), 0.0), "XYZ")

    body = spawn_mesh("EVO26_SW_CarbonBody", col, mats["carbon_gloss"], "CUBE", (0.026, 0.278, 0.158), (0.0, 0.0, 0.0), bevel_w=0.008)
    body.parent = sw_root

    dial_centers = [
        ("Dial_ML", 0.038, -0.032, mats["btn_red"]),
        ("Dial_MR", -0.038, -0.032, mats["btn_green"]),
        ("Dial_BL", 0.048, -0.060, mats["btn_blue"]),
        ("Dial_BC", 0.0, -0.060, mats["btn_yellow"]),
        ("Dial_BR", -0.048, -0.060, mats["btn_yellow"]),
    ]
    ridges = MASTER_SPEC["multiplier_counts"]["knurl_ridges_per_dial"]
    knurl_total = 0
    for dname, dy, dz, dmat in dial_centers:
        d_obj = spawn_mesh(f"EVO26_SW_{dname}", col, dmat, "CYL", (0.0115, 0.010, 0.010), (-0.016, dy, dz), (0.0, 90.0, 0.0), bevel_w=0.0)
        d_obj.parent = sw_root
        for k in range(ridges):
            ang = (2.0 * math.pi * k) / ridges
            ky = dy + math.cos(ang) * 0.011
            kz = dz + math.sin(ang) * 0.011
            rib = spawn_mesh(f"EVO26_SW_{dname}_Rib_{k+1:02d}", col, mats["titanium"], "CUBE", (0.008, 0.0016, 0.0016), (-0.016, ky, kz), bevel_w=0.0)
            rib.parent = sw_root
            knurl_total += 1

    log("STEERING-MICRO", f"{len(dial_centers)} seletores e {knurl_total} estrias geradas.")


def multiply_brake_discs_and_track_elements(root_col, mats):
    col = get_clean_collection("03_Brakes_And_Track_Elements", root_col)
    disc_r = (MASTER_SPEC["dimensions_mm"]["brake_disc_diameter"] * 0.5) / 1000.0
    holes = MASTER_SPEC["multiplier_counts"]["brake_cooling_holes"]

    # Discos de freio 270mm nas 4 rodas com furos radiais multiplicados
    wheel_coords = [
        ("FL", 1.70, 0.82),
        ("FR", 1.70, -0.82),
        ("RL", -1.70, 0.86),
        ("RR", -1.70, -0.86),
    ]
    hole_total = 0
    for wname, wx, wy in wheel_coords:
        spawn_mesh(f"EVO26_BrakeDisc_{wname}", col, mats["brake_disc"], "CYL", (disc_r, disc_r, 0.032), (wx, wy, 0.36), (90.0, 0.0, 0.0), bevel_w=0.0)
        for h in range(holes):
            ang = (2.0 * math.pi * h) / holes
            hx = wx + math.cos(ang) * (disc_r * 0.72)
            hz = 0.36 + math.sin(ang) * (disc_r * 0.72)
            spawn_mesh(f"EVO26_BrakeHole_{wname}_{h+1:02d}", col, mats["dark_alloy"], "CYL", (0.004, 0.004, 0.036), (hx, wy, hz), (90.0, 0.0, 0.0), bevel_w=0.0)
            hole_total += 1

    # Segmentos alternados de zebra (vermelho/branco) e postes de barreira ao longo do eixo X
    k_segs = MASTER_SPEC["multiplier_counts"]["kerb_segments"]
    for i in range(k_segs):
        kx = -20.0 + i * 1.2
        kmat = mats["kerb_red"] if (i % 2 == 0) else mats["kerb_white"]
        spawn_mesh(f"Track_Kerb_Seg_{i+1:02d}", col, kmat, "CUBE", (1.15, 1.40, 0.04), (kx, 4.8, 0.02), bevel_w=0.005)

    b_posts = MASTER_SPEC["multiplier_counts"]["barrier_posts"]
    for j in range(b_posts):
        bx = -20.0 + j * 1.5
        spawn_mesh(f"Track_Barrier_Post_{j+1:02d}", col, mats["titanium"], "CYL", (0.04, 0.04, 0.85), (bx, 6.6, 0.425), bevel_w=0.0)

    log("TRACK-MULTIPLIER", f"{hole_total} furos de freio, {k_segs} zebras e {b_posts} postes multiplicados.")


def setup_cycles_agx():
    scene = bpy.context.scene
    rc = MASTER_SPEC["render"]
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


def export_expanded_script_if_requested():
    raw_path = MASTER_SPEC["export_expanded_py_path"].strip()
    if not raw_path:
        return
    out_file = bpy.path.abspath(raw_path)
    os.makedirs(os.path.dirname(out_file) or ".", exist_ok=True)
    objs = [o.name for o in bpy.data.objects if o.type == "MESH"]
    with open(out_file, "w", encoding="utf-8") as f:
        f.write("# Auto-generated object manifest for EVO-26 scene\n")
        f.write(f"GENERATED_OBJECTS = {repr(objs)}\n")
    log("EXPORT-PY", f"Manifesto salvo em: {out_file} ({len(objs)} malhas).")


def run_multiplier_pipeline():
    log("INICIO", "Executando gerador multiplicador EVO-26...")
    setup_cycles_agx()
    root_col = get_clean_collection(MASTER_SPEC["collection_name"])
    pal = MASTER_SPEC["palette"]

    mats = {
        "carbon_gloss": build_mat("Mult_Carbon_2x2", mat_carbon_twill(0.68, 540.0, 0.17)),
        "navy": build_mat("Mult_Navy_Fresnel", mat_navy_fresnel()),
        "yellow": build_mat("Mult_Yellow_Sig", mat_pbr_grain(pal["yellow_sig"], 0.20, 0.04, 0.82, 900.0, 0.025)),
        "titanium": build_mat("Mult_Titanium", mat_pbr_grain(pal["titanium"], 0.22, 0.95, 0.0, 1400.0, 0.05)),
        "dark_alloy": build_mat("Mult_DarkAlloy", mat_pbr_grain(pal["dark_alloy"], 0.34, 0.85, 0.0, 1400.0, 0.06)),
        "brake_disc": build_mat("Mult_BrakeDisc_270", mat_pbr_grain((0.06, 0.062, 0.068, 1.0), 0.34, 0.75, 0.0, 1800.0, 0.14, emit_strength=MASTER_SPEC["brake_heat"] * 12.0)),
        "kerb_red": build_mat("Mult_Kerb_Red", mat_pbr_grain(pal["kerb_red"], 0.58, 0.0, 0.02, 1200.0, 0.28)),
        "kerb_white": build_mat("Mult_Kerb_White", mat_pbr_grain(pal["kerb_white"], 0.55, 0.0, 0.02, 1200.0, 0.28)),
        "btn_red": build_mat("Mult_Btn_R", mat_pbr_grain((0.82, 0.06, 0.06, 1.0), 0.28, 0.05, 0.35)),
        "btn_yellow": build_mat("Mult_Btn_Y", mat_pbr_grain((0.95, 0.65, 0.02, 1.0), 0.28, 0.05, 0.35)),
        "btn_blue": build_mat("Mult_Btn_B", mat_pbr_grain((0.08, 0.35, 0.88, 1.0), 0.28, 0.05, 0.35)),
        "btn_green": build_mat("Mult_Btn_G", mat_pbr_grain((0.08, 0.68, 0.24, 1.0), 0.28, 0.05, 0.35)),
    }

    multiply_chassis_fasteners(root_col, mats["titanium"])
    multiply_dial_knurls_and_leds(root_col, mats)
    multiply_brake_discs_and_track_elements(root_col, mats)
    export_expanded_script_if_requested()
    log("FIM", "Multiplicacao de geometria e shaders concluida.")


if __name__ == "__main__":
    run_multiplier_pipeline()
