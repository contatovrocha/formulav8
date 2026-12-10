"""Executa os scripts de cockpit do dono do projeto sem interface (servidor de build) e
renderiza / exporta. Não altera a geometria nem os materiais deles: carrega cada script, chama a
função principal dele e só depois liga o render ou a exportação.

  blender -b -P tools/blender/run_cockpit.py -- master     saida.jpg   (cockpit_master.py, câmera POV)
  blender -b -P tools/blender/run_cockpit.py -- plan       saida.jpg   (cockpit_plan.py, vista explodida)
  blender -b -P tools/blender/run_cockpit.py -- manual     saida.jpg   (cockpit_manual.py, explodido)
  blender -b -P tools/blender/run_cockpit.py -- assembled  saida.jpg   (manual montado + multiplicador)
  blender -b -P tools/blender/run_cockpit.py -- wheel      saida.jpg   (volante modelado em curva,
                                                                        cockpit_sculpt.py, estúdio)
  SCULPT=1 ... game: exporta com o volante modelado
  WHEEL=board ... wheel|game: volante pela prancha técnica (tools/blender/wheel_board.py);
  VIEWS=1 ... wheel <pasta>: vistas frontal, 3/4, lateral e traseira
  blender -b -P tools/blender/run_cockpit.py -- game       cockpit.glb (manual montado + estrias do
                                                                        multiplicador -> jogo)
SAMPLES (padrão 48) e DENOISE (padrão 0: este servidor não tem OpenImageDenoise).
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
mode, out = args[0], os.path.abspath(args[1])

for o in list(bpy.data.objects):  # cena vazia (sem cubo/luz/câmera padrão)
    bpy.data.objects.remove(o, do_unlink=True)


HAS_OIDN = getattr(bpy.app.build_options, "openimagedenoise", False)


def load(name):
    """Carrega o script sem rodar o __main__. Se este Blender não tem OpenImageDenoise (o do
    servidor não tem), a linha que escolhe esse denoiser é pulada só na execução: o arquivo não muda."""
    path = os.path.join(HERE, name)
    src = open(path, encoding="utf-8").read()
    if not HAS_OIDN:
        src = src.replace('scene.cycles.denoiser = "OPENIMAGEDENOISE"', 'pass  # sem OIDN neste Blender')
    g = {"__name__": "evo26_" + name[:-3], "__file__": path}
    exec(compile(src, path, "exec"), g)
    return g


def knurls_onto_manual_wheel():
    """Multiplicador: estrias dos 5 seletores (multiply_dial_knurls_and_leds) presas ao volante do
    manual. O multiplicador cria um volante próprio com a mesma posição/inclinação; as estrias passam
    para o volante do manual e o resto desse segundo volante é apagado (seria peça duplicada)."""
    mul = load("cockpit_multiplier.py")
    pal = mul["MASTER_SPEC"]["palette"]
    mats = {
        "carbon_gloss": mul["build_mat"]("Mult_Carbon_2x2", mul["mat_carbon_twill"](0.68, 540.0, 0.17)),
        "titanium": mul["build_mat"]("Mult_Titanium", mul["mat_pbr_grain"](pal["titanium"], 0.22, 0.95, 0.0, 1400.0, 0.05)),
        "btn_red": mul["build_mat"]("Mult_Btn_R", mul["mat_pbr_grain"]((0.82, 0.06, 0.06, 1.0), 0.28, 0.05, 0.35)),
        "btn_yellow": mul["build_mat"]("Mult_Btn_Y", mul["mat_pbr_grain"]((0.95, 0.65, 0.02, 1.0), 0.28, 0.05, 0.35)),
        "btn_blue": mul["build_mat"]("Mult_Btn_B", mul["mat_pbr_grain"]((0.08, 0.35, 0.88, 1.0), 0.28, 0.05, 0.35)),
        "btn_green": mul["build_mat"]("Mult_Btn_G", mul["mat_pbr_grain"]((0.08, 0.68, 0.24, 1.0), 0.28, 0.05, 0.35)),
    }
    manual_root = bpy.data.objects["EVO26_SteeringWheel_Root"]
    root_col = mul["get_clean_collection"]("EVO26_UltraDetail_Generated")
    mul["multiply_dial_knurls_and_leds"](root_col, mats)
    mul["multiply_chassis_fasteners"](root_col, mats["titanium"])
    mul_root = next(o for o in bpy.data.objects if o.name.startswith("EVO26_SteeringWheel_Root.") or (o.name.startswith("EVO26_SteeringWheel_Root") and o is not manual_root))
    for o in list(mul_root.children):
        if "_Rib_" in o.name:
            o.parent = manual_root  # mesma posição/inclinação do volante: transformação local igual
        else:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.objects.remove(mul_root, do_unlink=True)
    return mul


def manual(exploded):
    m = load("cockpit_manual.py")
    m["MANUAL_SPEC"]["exploded_view"] = exploded
    m["run_manual_100"]()
    return m


if mode == "master":
    load("cockpit_master.py")["run_cockpit_master"]()
elif mode == "plan":
    load("cockpit_plan.py")["run_exploded_cockpit"]()
elif mode == "manual":
    manual(True)
elif mode in ("assembled", "game", "wheel"):
    man = manual(False)
    knurls_onto_manual_wheel()
    sys.path.insert(0, HERE)
    if os.environ.get("WHEEL") == "board":
        # volante pela prancha técnica do dono do projeto (300 × 160 mm)
        import wheel_board
        wheel_board.build_board_wheel()
    elif mode == "wheel" or os.environ.get("SCULPT") == "1":
        import cockpit_sculpt
        cockpit_sculpt.sculpt_wheel(man["MANUAL_SPEC"])
    if mode == "wheel":
        import cockpit_sculpt
        cockpit_sculpt.wheel_camera()
else:
    raise SystemExit("modo desconhecido: " + mode)

# peças que o carro do jogo usa (carroceria, Halo, roll hoop, retrovisores e rodas o jogo já tem)
GAME = ("EVO26_SteeringWheel_Root", "EVO26_SW_", "EVO26_SeatTub_Alcantara", "EVO26_Left_SwitchConsole",
        "EVO26_SwitchPanel_", "EVO26_Harness_", "EVO26_Buckle_Pin_", "EVO26_Cockpit_SideWall_",
        "EVO26_Footbox_Bulkhead", "EVO26_Pedal_")

if mode == "game":
    bpy.ops.object.select_all(action="DESELECT")
    n = 0
    for o in bpy.data.objects:
        if o.name.startswith(GAME):
            o.select_set(True)
            n += 1
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_apply=True,
                              export_texcoords=True, export_normals=True, export_materials="EXPORT", export_yup=True)
    print(f"[RUN-COCKPIT] {n} pecas exportadas para {out}")
else:
    sc = bpy.context.scene
    sc.cycles.samples = int(os.environ.get("SAMPLES", 48))
    sc.cycles.use_denoising = os.environ.get("DENOISE", "0") != "0"
    sc.render.resolution_percentage = int(os.environ.get("PCT", 100))
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 90
    if mode == "wheel" and os.environ.get("VIEWS"):
        # vistas da prancha do volante: frontal, 3/4, lateral e traseira (out = pasta)
        from mathutils import Vector
        os.makedirs(out, exist_ok=True)
        root = bpy.data.objects["EVO26_SteeringWheel_Root"]
        R = root.matrix_world.to_3x3()
        tgt = root.matrix_world.translation
        cam = sc.camera
        for name, d in (("frontal", (-1, 0, 0.12)), ("tres_quartos", (-0.72, 0.62, 0.22)),
                        ("lateral", (-0.05, 1, 0.08)), ("traseira", (1, -0.15, 0.12))):
            cam.location = tgt + (R @ Vector(d)).normalized() * 0.78
            cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(out, name + ".jpg")
            bpy.ops.render.render(write_still=True)
            print(f"[RUN-COCKPIT] vista {name}")
    else:
        sc.render.filepath = out
        bpy.ops.render.render(write_still=True)
        print(f"[RUN-COCKPIT] render {mode} salvo em {out}")
