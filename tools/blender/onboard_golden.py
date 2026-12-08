"""EVO-26 onboard / golden hour 360 — script otimizado do dono do projeto (Blender 4.x / Cycles).
Lê sol, câmera onboard, exposição e paleta de src/game/look.json (os mesmos valores que o jogo usa
na pista do Vale). Sem logos de patrocinador nesta cena de referência.

  blender -b <cena.blend> -P tools/blender/onboard_golden.py -- [render.png] [pasta_export]
Variáveis: SAMPLES (128), DENOISE=0 sem OpenImageDenoise, MODE=VIEWPORT_AND_CYCLES|EXPORT_GAME|BOTH,
GROUND=0 para não criar o chão de asfalto quando a cena não tem pista.
"""
import bpy, math, os, sys
from mathutils import Vector, Euler
sys.path.append(os.path.dirname(__file__))
from lookcfg import LOOK, rgba

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
GH, CAM = LOOK['golden_hour'], LOOK['onboard_camera']
OPT_CONFIG = {
    "mode": os.environ.get('MODE', 'BOTH'),
    "aspect_9_16": True,
    "resolution": tuple(CAM['resolution']),
    "render_path": args[0] if args else "",
    "render": {"engine": "CYCLES", "use_gpu": True, "samples_render": int(os.environ.get('SAMPLES', 128)),
               "max_bounces": 6, "glossy_bounces": 3, "diffuse_bounces": 2,
               "use_denoiser": os.environ.get('DENOISE', '1') != '0', "motion_blur": LOOK['render']['motion_blur'],
               "shutter_angle_deg": LOOK['render']['shutter_angle'], "view_transform": LOOK['render']['view_transform'],
               "look": LOOK['render']['look'], "exposure": GH['exposure']},
    "onboard_camera": CAM,
    "golden_hour_sky": GH,
    "evo26_palette": {
        "navy_carbon": rgba('evo26_navy'), "yellow_accent": rgba('evo26_yellow'),
        "raw_carbon_dark": rgba('carbon_dark'), "raw_carbon_light": rgba('raw_carbon_light'),
        "tire_rubber": rgba('tire_rubber'), "asphalt": rgba('asphalt_track'), "kerb_red": rgba('kerb_red'),
        "grass": rgba('grass_field'), "forest": rgba('forest'), "barrier": rgba('barrier_steel'),
    },
    "export": {"output_dir": args[1] if len(args) > 1 else "//export_evo26_onboard/", "asset_name": "EVO26_Onboard_GoldenHour",
               "export_glb": True, "export_fbx": False, "bake_textures": False, "bake_res": 2048},
    "keywords": {
        "yellow": ["yellow", "nose", "bico", "airbox"],
        "carbon": ["carbon", "wing", "asa", "floor", "assoalho", "diffuser", "intake", "duct"],
        "navy": ["evo26", "evo_26", "car_26", "chassis", "body", "sidepod", "cover"],
        "tire": ["tire", "wheel", "pneu", "roda"],
        "asphalt": ["asphalt", "track", "road", "pista"],
        "kerb": ["kerb", "curb", "zebra", "runoff"],
        "grass": ["grass", "grama"],
        "forest": ["tree", "forest", "arvore", "floresta", "foliage"],
        "barrier": ["barrier", "armco", "fence", "guarda"],
    },
}


def log(tag, msg):
    print(f"[EVO26-OPT | {tag}] {msg}")


def get_or_create_mat(name, builder):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    builder(nodes, links)
    return mat


def mat_car_paint(base_col, rough_min=0.22, rough_max=0.32, coat=0.72, metallic=0.18, noise_scale=1200.0):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = base_col
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = 0.06
        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 7.0
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = rough_min
        mr.inputs["To Max"].default_value = rough_max
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.03
        bump.inputs["Distance"].default_value = 0.0005
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def mat_carbon_twill(c_dark, c_light):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = 0.25
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.55
            bsdf.inputs["Coat Roughness"].default_value = 0.10
        tc = nodes.new("ShaderNodeTexCoord")
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (450.0, 450.0, 450.0)
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(45.0))
        wx = nodes.new("ShaderNodeTexWave"); wx.bands_direction = "X"
        wx.inputs["Scale"].default_value = 18.0; wx.inputs["Distortion"].default_value = 0.35
        wy = nodes.new("ShaderNodeTexWave"); wy.bands_direction = "Y"
        wy.inputs["Scale"].default_value = 18.0; wy.inputs["Distortion"].default_value = 0.35
        mix_w = nodes.new("ShaderNodeMix"); mix_w.data_type = "FLOAT"; mix_w.blend_type = "MULTIPLY"
        mix_w.inputs["Factor"].default_value = 0.85
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.15; ramp.color_ramp.elements[0].color = c_dark
        ramp.color_ramp.elements[1].position = 0.85; ramp.color_ramp.elements[1].color = c_light
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.22; mr.inputs["To Max"].default_value = 0.42
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.14; bump.inputs["Distance"].default_value = 0.0008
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


def mat_asphalt_or_tire(base_col, grain_scale=2400.0, rough_min=0.45, rough_max=0.78, bump_str=0.42):
    def _build(nodes, links):
        out = nodes.new("ShaderNodeOutputMaterial")
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = base_col
        bsdf.inputs["Metallic"].default_value = 0.0
        tc = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = grain_scale
        noise.inputs["Detail"].default_value = 11.0
        noise.inputs["Roughness"].default_value = 0.75
        mr = nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = rough_min; mr.inputs["To Max"].default_value = rough_max
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_str; bump.inputs["Distance"].default_value = 0.006
        links.new(tc.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], mr.inputs["Value"])
        links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return _build


def setup_render_and_world():
    scene = bpy.context.scene
    rc = OPT_CONFIG["render"]
    scene.render.engine = rc["engine"]
    if OPT_CONFIG["aspect_9_16"]:
        scene.render.resolution_x, scene.render.resolution_y = OPT_CONFIG["resolution"]
        scene.render.resolution_percentage = 100
    c = scene.cycles
    if rc["use_gpu"]:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.get_devices()
            if any(d.type != 'CPU' for d in prefs.devices):
                c.device = 'GPU'
        except Exception:
            pass  # servidor sem GPU: segue na CPU
    c.samples = rc["samples_render"]
    c.max_bounces = rc["max_bounces"]
    c.glossy_bounces = rc["glossy_bounces"]
    c.diffuse_bounces = rc["diffuse_bounces"]
    c.use_denoising = rc["use_denoiser"]
    if rc["use_denoiser"]:
        c.denoiser = "OPENIMAGEDENOISE"
    scene.render.use_motion_blur = rc["motion_blur"]
    scene.render.motion_blur_shutter = rc["shutter_angle_deg"] / 360.0
    try:
        scene.view_settings.view_transform = rc["view_transform"]
        scene.view_settings.look = rc["look"]
        scene.view_settings.exposure = rc["exposure"]
    except Exception as e:
        log("COR", f"Aviso: {e}")
    gh = OPT_CONFIG["golden_hour_sky"]
    world = scene.world or bpy.data.worlds.new("EVO26_GoldenHour_World")
    scene.world = world
    world.use_nodes = True
    wn, wl = world.node_tree.nodes, world.node_tree.links
    wn.clear()
    w_out = wn.new("ShaderNodeOutputWorld"); w_bg = wn.new("ShaderNodeBackground"); sky = wn.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"; sky.sun_disc = True
    sky.sun_elevation = math.radians(gh["sun_elevation_deg"])
    sky.sun_rotation = math.radians(gh["sun_rotation_deg"][2])
    w_bg.inputs["Strength"].default_value = gh["sky_strength"]
    wl.new(sky.outputs["Color"], w_bg.inputs["Color"])
    wl.new(w_bg.outputs["Background"], w_out.inputs["Surface"])
    sun = bpy.data.objects.get("EVO26_GoldenHour_Sun")
    if sun is None:
        sun = bpy.data.objects.new("EVO26_GoldenHour_Sun", bpy.data.lights.new("EVO26_GoldenHour_Sun", type="SUN"))
        scene.collection.objects.link(sun)
    sun.data.energy = gh["sun_energy"]
    sun.data.color = gh["sun_color"][:3]
    sun.data.angle = math.radians(gh["sun_angle_deg"])
    sun.rotation_euler = Euler([math.radians(a) for a in gh["sun_rotation_deg"]], "XYZ")
    log("RENDER", "Cycles + AgX + Golden Hour configurados.")


def ensure_ground():
    """Cena só com o carro (como evo26.blend): cria um chão de asfalto para a luz baixa ter onde bater."""
    if os.environ.get('GROUND', '1') == '0':
        return
    kw = OPT_CONFIG["keywords"]["asphalt"]
    if any(o.type == 'MESH' and any(k in o.name.lower() for k in kw) for o in bpy.data.objects):
        return
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
    bpy.context.active_object.name = "Track_Asphalt_Ground"
    log("CENA", "Chao de asfalto criado (a cena nao tinha pista).")


def setup_onboard_camera():
    scene = bpy.context.scene
    cc = OPT_CONFIG["onboard_camera"]
    cam = bpy.data.objects.get(cc["name"])
    if cam is None:
        cam = bpy.data.objects.new(cc["name"], bpy.data.cameras.new(cc["name"]))
        scene.collection.objects.link(cam)
    cam.location = Vector(cc["location"])
    direction = Vector(cc["target"]) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = cc["lens_mm"]
    cam.data.dof.use_dof = cc["dof_enabled"]
    cam.data.dof.focus_distance = max(0.2, direction.length)
    cam.data.dof.aperture_fstop = cc["fstop"]
    scene.camera = cam
    log("CAMERA", f"Camera onboard '{cc['name']}' pronta ({cc['lens_mm']}mm).")


def apply_optimized_materials():
    p = OPT_CONFIG["evo26_palette"]
    mats = {
        "yellow": get_or_create_mat("Opt_EVO26_Yellow", mat_car_paint(p["yellow_accent"], 0.16, 0.24, 0.85, 0.03, 900.0)),
        "carbon": get_or_create_mat("Opt_EVO26_Carbon", mat_carbon_twill(p["raw_carbon_dark"], p["raw_carbon_light"])),
        "navy": get_or_create_mat("Opt_EVO26_Navy", mat_car_paint(p["navy_carbon"], 0.24, 0.34, 0.72, 0.18, 1400.0)),
        "tire": get_or_create_mat("Opt_EVO26_Tire", mat_asphalt_or_tire(p["tire_rubber"], 2800.0, 0.44, 0.76, 0.26)),
        "asphalt": get_or_create_mat("Opt_Track_Asphalt", mat_asphalt_or_tire(p["asphalt"], 2400.0, 0.52, 0.84, 0.44)),
        "kerb": get_or_create_mat("Opt_Track_Kerb", mat_asphalt_or_tire(p["kerb_red"], 1100.0, 0.45, 0.72, 0.32)),
        "grass": get_or_create_mat("Opt_Track_Grass", mat_asphalt_or_tire(p["grass"], 900.0, 0.78, 0.95, 0.45)),
        "forest": get_or_create_mat("Opt_Track_Forest", mat_asphalt_or_tire(p["forest"], 500.0, 0.68, 0.90, 0.28)),
        "barrier": get_or_create_mat("Opt_Track_Barrier", mat_car_paint(p["barrier"], 0.32, 0.48, 0.10, 0.85, 600.0)),
    }
    kw = OPT_CONFIG["keywords"]
    order = ["yellow", "carbon", "navy", "tire", "asphalt", "kerb", "grass", "forest", "barrier"]
    applied = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        lname = obj.name.lower()
        for key in order:
            if any(w in lname for w in kw[key]):
                if len(obj.data.materials) == 0: obj.data.materials.append(mats[key])
                else: obj.data.materials[0] = mats[key]
                applied += 1
                break
    log("MATERIAIS", f"Shaders otimizados aplicados em {applied} malha(s).")


def export_game_asset_if_enabled():
    if OPT_CONFIG["mode"] not in ("EXPORT_GAME", "BOTH"):
        return
    exp = OPT_CONFIG["export"]
    out_dir = bpy.path.abspath(exp["output_dir"])
    os.makedirs(out_dir, exist_ok=True)
    if exp["export_glb"]:
        glb = os.path.join(out_dir, f"{exp['asset_name']}.glb")
        try:
            bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_apply=True, export_texcoords=True,
                                      export_normals=True, export_materials="EXPORT")
            log("EXPORT", f"GLB salvo em: {glb}")
        except Exception as e:
            log("EXPORT-AVISO", f"GLB: {e}")


def render_if_requested():
    if OPT_CONFIG["mode"] not in ("VIEWPORT_AND_CYCLES", "BOTH") or not OPT_CONFIG["render_path"]:
        return
    bpy.context.scene.render.filepath = OPT_CONFIG["render_path"]
    bpy.ops.render.render(write_still=True)
    log("RENDER", f"Imagem salva em: {OPT_CONFIG['render_path']}")


def run_optimized():
    log("INICIO", "Executando pipeline otimizado EVO-26.")
    setup_render_and_world()
    ensure_ground()
    setup_onboard_camera()
    apply_optimized_materials()
    export_game_asset_if_enabled()
    render_if_requested()
    log("FIM", "Concluido com sucesso.")


if __name__ == "__main__":
    run_optimized()
