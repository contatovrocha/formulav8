"""Pipeline do dono do projeto: padronização, bake PBR e exportação (Blender 4.x -> jogo).
Os sockets de FX vêm de src/game/look.json, os mesmos pontos de onde o jogo solta faíscas e spray.

  blender -b <cena.blend> -P tools/blender/pipeline.py -- <pasta_saida> [GAME_EXPORT|CYCLES_RENDER]
Variáveis: BAKE=0 pula o bake; RES=1024|2048|4096; FBX=0 pula o FBX.
"""
import bpy, os, sys, math
from mathutils import Vector
sys.path.append(os.path.dirname(__file__))
from lookcfg import LOOK, game_to_blender

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PIPELINE_CONFIG = {
    "delivery_mode": args[1] if len(args) > 1 else "GAME_EXPORT",
    "export": {
        "output_dir": args[0] if args else "//export_evo26_game/",
        "asset_name": "EVO26_Track_And_Car_Pro",
        "export_glb": True,
        "export_fbx": os.environ.get('FBX', '1') != '0',
        "bake_textures": os.environ.get('BAKE', '1') != '0',
        "texture_resolution": int(os.environ.get('RES', 2048)),
        "apply_transforms": True,
        "remove_debug_objects": True,
        "debug_keywords": ["dummy", "manequim", "placeholder", "temp", "hud", "debug"],
    },
    "layers": {"layer_1_base_visuals": True, "layer_2_dynamic_fx": True, "layer_3_environment_360": True},
    # trava de geometria (mm -> m): 5630 = 1229 + 3400 + 1001
    "specs_meters": {"total_length": 5.630, "wheelbase": 3.400, "wheel_diameter": 0.720,
                     "tire_front_width": 0.365, "tire_rear_width": 0.405, "brake_disc_diameter": 0.270},
}


def log(step, msg):
    print(f"[EVO26-PIPELINE | {step}] {msg}")


def sanitize_and_standardize_scene():
    log("ETAPA 1-2", f"Modo de entrega: {PIPELINE_CONFIG['delivery_mode']}")
    cfg = PIPELINE_CONFIG["export"]
    removed = 0
    for obj in list(bpy.data.objects):
        if cfg["remove_debug_objects"] and any(k in obj.name.lower() for k in cfg["debug_keywords"]):
            bpy.data.objects.remove(obj, do_unlink=True); removed += 1
    log("LIMPEZA", f"{removed} objeto(s) de debug/prototipo removidos.")
    if cfg["apply_transforms"]:
        for obj in bpy.data.objects:
            if obj.type != "MESH" or obj.data.users > 1:
                continue  # malha compartilhada (rodas instanciadas) não aceita aplicar transformação
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            try:
                bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            except Exception:
                pass
        log("TRANSFORM", "Escala (1.0) e rotacao aplicadas.")
    fixed = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH" and any(k in obj.name.lower() for k in ["wheel", "tire", "roda", "pneu"]):
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True); bpy.context.view_layer.objects.active = obj
            bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS"); fixed += 1
    log("PIVOS", f"Pivo centralizado em {fixed} roda(s)/pneu(s).")


def ensure_uv_map(obj):
    if obj.data.uv_layers:
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True); bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_pbr_maps_for_game(tex_dir):
    if not PIPELINE_CONFIG["export"]["bake_textures"]:
        log("BAKE-PBR", "Pulado (BAKE=0).")
        return
    res = PIPELINE_CONFIG["export"]["texture_resolution"]
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 8
    os.makedirs(tex_dir, exist_ok=True)
    baked, done = 0, set()
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.data.materials:
            continue
        mat = obj.data.materials[0]
        if not mat or not mat.use_nodes or mat.name in done:
            continue
        ensure_uv_map(obj)
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        img_name = f"{mat.name}_BaseColor"
        img = bpy.data.images.get(img_name) or bpy.data.images.new(img_name, width=res, height=res)
        tex_node = nodes.new("ShaderNodeTexImage"); tex_node.image = img; nodes.active = tex_node
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True); bpy.context.view_layer.objects.active = obj
        try:
            bpy.ops.object.bake(type="DIFFUSE")
            img.filepath_raw = os.path.join(tex_dir, f"{img_name}.png"); img.file_format = "PNG"; img.save()
            bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
            baked += 1; done.add(mat.name)
        except Exception as e:
            log("BAKE-AVISO", f"Nao foi possivel assar {obj.name}: {e}")
    log("BAKE-PBR", f"{baked} material(is) convertidos em PNG {res}x{res}.")


def build_layered_architecture():
    layers = PIPELINE_CONFIG["layers"]
    scene = bpy.context.scene
    if layers["layer_1_base_visuals"]:
        try:
            scene.view_settings.view_transform = LOOK['render']['view_transform']
            scene.view_settings.look = LOOK['render']['look']
        except Exception:
            pass
        log("CAMADA 1", "Base visual (AgX) validada.")
    if layers["layer_2_dynamic_fx"]:
        col = bpy.data.collections.get("EVO26_Game_FX_Sockets") or bpy.data.collections.new("EVO26_Game_FX_Sockets")
        if col.name not in scene.collection.children:
            scene.collection.children.link(col)
        for name, pos in LOOK['sockets'].items():
            e = bpy.data.objects.get(name)
            if e is None:
                e = bpy.data.objects.new(name, None); e.empty_display_type = "ARROWS"; e.empty_display_size = 0.25
                col.objects.link(e)
            e.location = Vector(game_to_blender(pos))
        log("CAMADA 2", f"{len(LOOK['sockets'])} sockets de FX (look.json) criados.")
    if layers["layer_3_environment_360"]:
        col = bpy.data.collections.get("EVO26_Audio_Race_Triggers") or bpy.data.collections.new("EVO26_Audio_Race_Triggers")
        if col.name not in scene.collection.children:
            scene.collection.children.link(col)
        for name, loc in {"Trigger_StartGrid_Grandstand_Doppler": (0.0, 12.0, 2.0),
                          "Trigger_Turn1_Braking_Grandstand": (85.0, 15.0, 2.0),
                          "Trigger_FinishLine_Chequered_Roar": (-45.0, 12.0, 2.0)}.items():
            t = bpy.data.objects.get(name)
            if t is None:
                t = bpy.data.objects.new(name, None); t.empty_display_type = "CUBE"; t.empty_display_size = 4.0
                col.objects.link(t)
            t.location = Vector(loc)
        log("CAMADA 3", "Triggers de arquibancada criados.")


def export_production_assets():
    if PIPELINE_CONFIG["delivery_mode"] != "GAME_EXPORT":
        log("EXPORT", "Modo CYCLES_RENDER: exportacao pulada.")
        return
    cfg = PIPELINE_CONFIG["export"]
    base = bpy.path.abspath(cfg["output_dir"])
    os.makedirs(base, exist_ok=True)
    bake_pbr_maps_for_game(os.path.join(base, "textures_pbr"))
    if cfg["export_glb"]:
        path = os.path.join(base, f"{cfg['asset_name']}.glb")
        try:
            bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_texcoords=True,
                                      export_normals=True, export_tangents=True, export_materials="EXPORT",
                                      export_cameras=True, export_lights=True, export_extras=True)
            log("EXPORT-GLB", path)
        except Exception as e:
            log("ERRO-GLB", str(e))
    if cfg["export_fbx"]:
        path = os.path.join(base, f"{cfg['asset_name']}.fbx")
        try:
            bpy.ops.export_scene.fbx(filepath=path, use_selection=False, apply_scale_options="FBX_SCALE_ALL",
                                     object_types={"MESH", "EMPTY", "CAMERA", "LIGHT"}, use_mesh_modifiers=True,
                                     mesh_smooth_type="FACE", use_tspace=True, path_mode="COPY", embed_textures=True)
            log("EXPORT-FBX", path)
        except Exception as e:
            log("ERRO-FBX", str(e))


def run_full_pipeline():
    sanitize_and_standardize_scene()
    build_layered_architecture()
    export_production_assets()
    log("CONCLUIDO", "Fluxo completo executado.")


if __name__ == "__main__":
    run_full_pipeline()
