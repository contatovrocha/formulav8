"""Reaprimoramento visual EVO-26 + pista (Blender 4.x). Script do dono do projeto, adaptado para
ler as cores PBR, sol, câmera e cor de src/game/look.json (o mesmo arquivo que o jogo usa).

  blender -b <cena.blend> -P tools/blender/refine.py -- [saida.glb] [render.png]
"""
import bpy, math, os, sys
from mathutils import Vector
sys.path.append(os.path.dirname(__file__))
from lookcfg import LOOK, rgba

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
REFINEMENT_CONFIG = {
    "hide_placeholder_objects": True,
    "placeholder_keywords": ["dummy", "manequim", "placeholder", "temp", "hud", "debug"],
    "export_glb_path": args[0] if args else "",
    "render_path": args[1] if len(args) > 1 else "",
    "render": {"engine": "CYCLES", "samples": int(os.environ.get('SAMPLES', 128)), "use_denoiser": True,
               "view_transform": LOOK['render']['view_transform'], "look": LOOK['render']['look'],
               "exposure": LOOK['render']['exposure'], "motion_blur": LOOK['render']['motion_blur'],
               "shutter_angle": LOOK['render']['shutter_angle']},
    "camera": LOOK['camera'],
}


def log(msg):
    print(f"[EVO26-REFINE] {msg}")


def ensure_pbr_mat(name, key):
    p = LOOK['pbr'][key]
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba(key)
    bsdf.inputs["Metallic"].default_value = p['metallic']
    bsdf.inputs["Roughness"].default_value = p['roughness']
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = p['coat']
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = p['noise_scale']
    noise.inputs["Detail"].default_value = 8.0
    map_r = nodes.new("ShaderNodeMapRange")
    map_r.inputs["To Min"].default_value = max(0.03, p['roughness'] - 0.12)
    map_r.inputs["To Max"].default_value = min(0.96, p['roughness'] + 0.12)
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = p['bump']
    bump.inputs["Distance"].default_value = 0.004
    links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], map_r.inputs["Value"])
    links.new(map_r.outputs["Result"], bsdf.inputs["Roughness"])
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def configure_render():
    scene = bpy.context.scene
    cfg = REFINEMENT_CONFIG["render"]
    scene.render.engine = cfg["engine"]
    scene.cycles.samples = cfg["samples"]
    # DENOISE=0 quando o Blender vem sem OpenImageDenoise (como no servidor de build)
    scene.cycles.use_denoising = cfg["use_denoiser"] and os.environ.get('DENOISE', '1') != '0'
    if scene.cycles.use_denoising:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.use_motion_blur = cfg["motion_blur"]
    scene.render.motion_blur_shutter = cfg["shutter_angle"] / 360.0
    try:
        scene.view_settings.view_transform = cfg["view_transform"]
        scene.view_settings.look = cfg["look"]
        scene.view_settings.exposure = cfg["exposure"]
    except Exception as exc:
        log(f"Aviso de cor: {exc}")
    log("Render Cycles e AgX configurados.")


def setup_sun_and_sky():
    scene = bpy.context.scene
    sc = LOOK['sun']
    world = scene.world or bpy.data.worlds.new("EVO26_Refine_World")
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputWorld")
    bg = nodes.new("ShaderNodeBackground")
    sky = nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_disc = True
    sky.sun_elevation = math.radians(sc['elevation_deg'])
    sky.sun_rotation = math.radians(sc['rotation_deg'])
    bg.inputs["Strength"].default_value = sc['sky_strength']
    links.new(sky.outputs["Color"], bg.inputs["Color"])
    links.new(bg.outputs["Background"], out.inputs["Surface"])
    sun = bpy.data.objects.get("EVO26_Sun")
    if sun is None:
        sun = bpy.data.objects.new("EVO26_Sun", bpy.data.lights.new("EVO26_Sun", type="SUN"))
        scene.collection.objects.link(sun)
    sun.data.energy = sc['energy']
    sun.data.angle = math.radians(sc['angle_deg'])
    sun.rotation_euler = (math.radians(90 - sc['elevation_deg']), math.radians(15.0), math.radians(sc['rotation_deg']))
    log("Iluminacao solar e ceu configurados.")


def setup_camera():
    scene = bpy.context.scene
    c = REFINEMENT_CONFIG["camera"]
    cam = bpy.data.objects.get(c["name"])
    if cam is None:
        cam = bpy.data.objects.new(c["name"], bpy.data.cameras.new(c["name"]))
        scene.collection.objects.link(cam)
    cam.location = Vector(c["location"])
    direction = Vector(c["target"]) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = c["lens"]
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = max(0.2, direction.length)
    cam.data.dof.aperture_fstop = c["fstop"]
    scene.camera = cam
    log("Camera configurada.")


def apply_materials_and_cleanup():
    mats = {k: ensure_pbr_mat("Ref_" + k, k) for k in LOOK['pbr']}
    rules = [
        (["yellow", "nose", "bico", "airbox"], mats["evo26_yellow"]),
        (["carbon", "wing", "asa", "floor", "assoalho", "diffuser", "halo"], mats["carbon_dark"]),
        (["evo26", "evo_26", "car_26", "chassis", "body"], mats["evo26_navy"]),
        (["asphalt", "track", "road", "pista"], mats["asphalt_track"]),
        (["kerb", "curb", "zebra"], mats["kerb_red"]),
        (["grass", "grama"], mats["grass_field"]),
        (["barrier", "armco", "fence", "guarda"], mats["barrier_steel"]),
    ]
    hidden = 0
    for obj in bpy.data.objects:
        lname = obj.name.lower()
        if REFINEMENT_CONFIG["hide_placeholder_objects"] and any(k in lname for k in REFINEMENT_CONFIG["placeholder_keywords"]):
            obj.hide_viewport = True; obj.hide_render = True; hidden += 1
            continue
        if obj.type != "MESH":
            continue
        for keys, mat in rules:
            if any(k in lname for k in keys):
                if len(obj.data.materials) == 0: obj.data.materials.append(mat)
                else: obj.data.materials[0] = mat
                break
    log(f"Objetos temporarios ocultados: {hidden}. Materiais PBR reaplicados.")


def export_if_configured():
    path = REFINEMENT_CONFIG["export_glb_path"].strip()
    if path:
        try:
            bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=False)
            log(f"Cena exportada para: {path}")
        except Exception as exc:
            log(f"Falha ao exportar GLB: {exc}")
    rp = REFINEMENT_CONFIG["render_path"].strip()
    if rp:
        bpy.context.scene.render.filepath = rp
        bpy.ops.render.render(write_still=True)
        log(f"Render salvo em: {rp}")


def run():
    configure_render()
    setup_sun_and_sky()
    setup_camera()
    apply_materials_and_cleanup()
    export_if_configured()
    log("Reaprimoramento concluido.")


if __name__ == "__main__":
    run()
