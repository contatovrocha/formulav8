"""
Materiais ultra-realistas do EVO-26 para renders em Cycles (pipeline enviado pelo dono do projeto).
Usado por render.py: troca as árvores de nós dos materiais do evo26.blend (paint, accent, carbon,
rubber, disc, titanium) por versões procedurais e monta luz/céu por preset.
O glTF do jogo não leva nós procedurais; os valores-base equivalentes estão em evo26.py e no
CarModel.ts. Geometria travada: 5630 mm de comprimento = 1229 (balanço dianteiro) + 3400
(entre-eixos) + 1001 (balanço traseiro).
"""
import bpy, math

CONFIG = {
    "brake_heat_intensity": 0.65,  # 0 frio … 1 incandescente
    "tire_wear_level": 0.45,       # 0 pneu novo … 1 granulado / marbles
}

PRESETS = {
    "day":         {"sun_energy": 4.8, "sun_angle": 1.8, "sun_elev": 52.0, "sun_rot": 38.0, "sun_color": (1.0, 0.97, 0.92), "sky": 0.45, "air": 1.1, "dust": 1.2, "ozone": 1.0, "flood": 0.0, "asph_rough": 0.68, "asph_coat": 0.05},
    "golden_hour": {"sun_energy": 3.4, "sun_angle": 4.2, "sun_elev": 9.5, "sun_rot": 65.0, "sun_color": (1.0, 0.72, 0.42), "sky": 0.32, "air": 1.4, "dust": 2.1, "ozone": 1.6, "flood": 0.0, "asph_rough": 0.66, "asph_coat": 0.08},
    "night":       {"sun_energy": 0.0, "sun_angle": 2.0, "sun_elev": -15.0, "sun_rot": 0.0, "sun_color": (0.8, 0.85, 1.0), "sky": 0.03, "air": 1.0, "dust": 1.0, "ozone": 1.0, "flood": 9500.0, "asph_rough": 0.56, "asph_coat": 0.14},
    "wet":         {"sun_energy": 1.5, "sun_angle": 8.0, "sun_elev": 25.0, "sun_rot": 42.0, "sun_color": (0.88, 0.92, 1.0), "sky": 0.28, "air": 1.3, "dust": 0.8, "ozone": 1.2, "flood": 0.0, "asph_rough": 0.15, "asph_coat": 0.90},
}
FLOODLIGHTS = [(12.0, 14.0, 14.0), (-14.0, 18.0, 14.0), (16.0, -16.0, 14.0), (-18.0, -12.0, 14.0)]


def _reset(mat):
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    return nt.nodes, nt.links


def _set(bsdf, name, value):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def carbon_weave(mat):
    """Fibra de carbono crua, trama 2x2 twill a 45° sob resina (asas, assoalho, halo)."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set(bsdf, "Metallic", 0.25); _set(bsdf, "Coat Weight", 0.45); _set(bsdf, "Coat Roughness", 0.14); _set(bsdf, "Anisotropic", 0.65)
    tc = nodes.new("ShaderNodeTexCoord"); mp = nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (420.0, 420.0, 420.0); mp.inputs["Rotation"].default_value = (0, 0, math.radians(45))
    wx = nodes.new("ShaderNodeTexWave"); wx.wave_type = "BANDS"; wx.bands_direction = "X"
    wy = nodes.new("ShaderNodeTexWave"); wy.wave_type = "BANDS"; wy.bands_direction = "Y"
    for w in (wx, wy): w.inputs["Scale"].default_value = 18.0; w.inputs["Distortion"].default_value = 0.4
    mix = nodes.new("ShaderNodeMix"); mix.data_type = "FLOAT"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 0.85
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15; ramp.color_ramp.elements[0].color = (0.008, 0.009, 0.012, 1)
    ramp.color_ramp.elements[1].position = 0.85; ramp.color_ramp.elements[1].color = (0.032, 0.036, 0.044, 1)
    rough = nodes.new("ShaderNodeMapRange"); rough.inputs["To Min"].default_value = 0.22; rough.inputs["To Max"].default_value = 0.44
    bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.16; bump.inputs["Distance"].default_value = 0.0008
    links.new(tc.outputs["Object"], mp.inputs["Vector"])
    links.new(mp.outputs["Vector"], wx.inputs["Vector"]); links.new(mp.outputs["Vector"], wy.inputs["Vector"])
    links.new(wx.outputs["Fac"], mix.inputs["A"]); links.new(wy.outputs["Fac"], mix.inputs["B"])
    links.new(mix.outputs["Result"], ramp.inputs["Fac"]); links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(mix.outputs["Result"], rough.inputs["Value"]); links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(mix.outputs["Result"], bump.inputs["Height"]); links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def navy_paint(mat):
    """Azul-marinho profundo (#111827–#1E293B) com variação por ângulo e casca de laranja fina no verniz."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set(bsdf, "Metallic", 0.22); _set(bsdf, "Coat Weight", 0.72); _set(bsdf, "Coat Roughness", 0.06); _set(bsdf, "Coat IOR", 1.52)
    tc = nodes.new("ShaderNodeTexCoord"); lw = nodes.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.35
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[0].color = (0.012, 0.018, 0.036, 1)
    ramp.color_ramp.elements[1].position = 0.85; ramp.color_ramp.elements[1].color = (0.026, 0.038, 0.068, 1)
    peel = nodes.new("ShaderNodeTexNoise"); peel.inputs["Scale"].default_value = 1800.0; peel.inputs["Detail"].default_value = 6.0
    rough = nodes.new("ShaderNodeMapRange"); rough.inputs["To Min"].default_value = 0.24; rough.inputs["To Max"].default_value = 0.33
    bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.025; bump.inputs["Distance"].default_value = 0.0005
    links.new(lw.outputs["Facing"], ramp.inputs["Fac"]); links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(tc.outputs["Object"], peel.inputs["Vector"])
    links.new(peel.outputs["Fac"], rough.inputs["Value"]); links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(peel.outputs["Fac"], bump.inputs["Height"]); links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def yellow_signature(mat):
    """Amarelo #FFD700 calibrado para não estourar sob AgX (bico, airbox, T-cam)."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.61, 0.012, 1)
    _set(bsdf, "Metallic", 0.03); _set(bsdf, "Coat Weight", 0.85); _set(bsdf, "Coat Roughness", 0.045)
    tc = nodes.new("ShaderNodeTexCoord"); nz = nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1200.0; nz.inputs["Detail"].default_value = 5.0
    rough = nodes.new("ShaderNodeMapRange"); rough.inputs["To Min"].default_value = 0.16; rough.inputs["To Max"].default_value = 0.23
    bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.02; bump.inputs["Distance"].default_value = 0.0004
    links.new(tc.outputs["Object"], nz.inputs["Vector"])
    links.new(nz.outputs["Fac"], rough.inputs["Value"]); links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(nz.outputs["Fac"], bump.inputs["Height"]); links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def race_tire(mat):
    """Slick 18'': granulação da borracha quente + faixas circunferenciais de desgaste."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    _set(bsdf, "Metallic", 0.0); _set(bsdf, "Specular IOR Level", 0.35)
    tc = nodes.new("ShaderNodeTexCoord")
    grain = nodes.new("ShaderNodeTexNoise"); grain.inputs["Scale"].default_value = 2600.0; grain.inputs["Detail"].default_value = 12.0; grain.inputs["Roughness"].default_value = 0.78
    wear = nodes.new("ShaderNodeTexWave"); wear.wave_type = "BANDS"; wear.inputs["Scale"].default_value = 6.5; wear.inputs["Distortion"].default_value = 3.2
    mix = nodes.new("ShaderNodeMix"); mix.data_type = "FLOAT"; mix.inputs["Factor"].default_value = CONFIG["tire_wear_level"]
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.2; ramp.color_ramp.elements[0].color = (0.015, 0.015, 0.017, 1)
    ramp.color_ramp.elements[1].position = 0.85; ramp.color_ramp.elements[1].color = (0.042, 0.042, 0.046, 1)
    rough = nodes.new("ShaderNodeMapRange"); rough.inputs["To Min"].default_value = 0.42; rough.inputs["To Max"].default_value = 0.74
    bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.28; bump.inputs["Distance"].default_value = 0.0025
    links.new(tc.outputs["Object"], grain.inputs["Vector"]); links.new(tc.outputs["Object"], wear.inputs["Vector"])
    links.new(grain.outputs["Fac"], mix.inputs["A"]); links.new(wear.outputs["Fac"], mix.inputs["B"])
    links.new(mix.outputs["Result"], ramp.inputs["Fac"]); links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(mix.outputs["Result"], rough.inputs["Value"]); links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(mix.outputs["Result"], bump.inputs["Height"]); links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def brake_disc(mat):
    """Disco de carbono-cerâmica: borda incandescente proporcional ao calor de frenagem."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.03, 0.03, 0.032, 1); _set(bsdf, "Roughness", 0.55); _set(bsdf, "Metallic", 0.3)
    h = CONFIG["brake_heat_intensity"]
    bb = nodes.new("ShaderNodeBlackbody"); bb.inputs["Temperature"].default_value = 900 + 900 * h
    _set(bsdf, "Emission Strength", 6.0 * h * h)
    links.new(bb.outputs["Color"], bsdf.inputs["Emission Color"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def titanium_exhaust(mat):
    """Titânio com azulado de calor."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    lw = nodes.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.4
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.18, 0.16, 0.3, 1); ramp.color_ramp.elements[1].color = (0.55, 0.45, 0.25, 1)
    _set(bsdf, "Metallic", 1.0); _set(bsdf, "Roughness", 0.28)
    links.new(lw.outputs["Facing"], ramp.inputs["Fac"]); links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def asphalt(mat, p):
    """Asfalto PBR em camadas (ruído fino + macro), rugosidade e verniz de água pelo preset."""
    nodes, links = _reset(mat)
    out = nodes.new("ShaderNodeOutputMaterial"); bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.052, 0.055, 0.060, 1)
    _set(bsdf, "Coat Weight", p["asph_coat"]); _set(bsdf, "Coat Roughness", 0.25 if p["asph_coat"] < 0.5 else 0.04)
    tc = nodes.new("ShaderNodeTexCoord")
    fine = nodes.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 2400.0; fine.inputs["Detail"].default_value = 10.0
    macro = nodes.new("ShaderNodeTexNoise"); macro.inputs["Scale"].default_value = 14.0; macro.inputs["Detail"].default_value = 5.0
    mix = nodes.new("ShaderNodeMix"); mix.data_type = "FLOAT"; mix.inputs["Factor"].default_value = 0.35
    rough = nodes.new("ShaderNodeMapRange"); rough.inputs["From Min"].default_value = 0.2; rough.inputs["From Max"].default_value = 0.8
    rough.inputs["To Min"].default_value = max(0.02, p["asph_rough"] - 0.17); rough.inputs["To Max"].default_value = min(0.98, p["asph_rough"] + 0.17)
    bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.42; bump.inputs["Distance"].default_value = 0.008
    links.new(tc.outputs["Object"], fine.inputs["Vector"]); links.new(tc.outputs["Object"], macro.inputs["Vector"])
    links.new(fine.outputs["Fac"], mix.inputs["A"]); links.new(macro.outputs["Fac"], mix.inputs["B"])
    links.new(mix.outputs["Result"], rough.inputs["Value"]); links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(mix.outputs["Result"], bump.inputs["Height"]); links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def apply_car():
    table = {"paint": navy_paint, "accent": yellow_signature, "carbon": carbon_weave, "rubber": race_tire, "disc": brake_disc, "titanium": titanium_exhaust}
    for name, fn in table.items():
        m = bpy.data.materials.get(name)
        if m: fn(m); print("[EVO26-REALISM]", name)


def apply_world(preset="day", ground=None):
    p = PRESETS.get(preset, PRESETS["day"])
    sc = bpy.context.scene
    w = sc.world or bpy.data.worlds.new("EVO26_World"); sc.world = w; w.use_nodes = True
    nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld"); bg = nt.nodes.new("ShaderNodeBackground"); sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"; sky.sun_disc = p["sun_energy"] > 0
    sky.sun_elevation = math.radians(p["sun_elev"]); sky.sun_rotation = math.radians(p["sun_rot"])
    sky.air_density = p["air"]; sky.dust_density = p["dust"]; sky.ozone_density = p["ozone"]
    bg.inputs["Strength"].default_value = p["sky"]
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"]); nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    sun = bpy.data.objects.new("EVO26_Sun", bpy.data.lights.new("EVO26_Sun", "SUN")); sc.collection.objects.link(sun)
    sun.data.energy = p["sun_energy"]; sun.data.color = p["sun_color"]; sun.data.angle = math.radians(p["sun_angle"])
    sun.rotation_euler = (math.radians(90 - p["sun_elev"]), 0, math.radians(p["sun_rot"]))
    if p["flood"] > 0:
        from mathutils import Vector
        for i, pos in enumerate(FLOODLIGHTS):
            fl = bpy.data.objects.new(f"EVO26_Flood_{i}", bpy.data.lights.new(f"EVO26_Flood_{i}", "AREA")); sc.collection.objects.link(fl)
            fl.location = pos; fl.rotation_euler = (Vector((0, 0, 0.5)) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
            fl.data.size = 4.5; fl.data.color = (0.85, 0.92, 1.0); fl.data.energy = p["flood"]
    if ground is not None and ground.data.materials:
        asphalt(ground.data.materials[0], p)
    try:
        sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
        sc.view_settings.exposure = {"day": -1.8, "golden_hour": -1.4, "wet": -0.6, "night": 0.0}.get(preset, -1.5)
    except Exception:
        pass
