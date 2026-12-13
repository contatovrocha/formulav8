"""
EVO-26 — Pipeline de ultrarrealidade AAA (Blender 4.x/5.x, bpy), por blocos.

Adaptado do roteiro do Victor (evo_26_blender_aaa_ultrareality_pipeline_bpy.py) para a cena real
do jogo (evo26.blend gerado por evo26.py), com as regras de gosto do projeto:
  * pretos bem pretos e FOSCOS por fora; verniz suave na pintura (verniz forte = carro de brinquedo);
  * carbono brilhante (clearcoat 0.85) só onde ele é brilhante de verdade: cockpit/volante;
  * pneu é VR GRIP (nunca Pirelli).

Uso (bpy instalado como módulo ou blender -b):
  python aaa_ultrareal.py -- <cena.blend> <pasta_saida> [bloco1|bloco2|bloco3|tudo]
  blender -b cena.blend -P aaa_ultrareal.py -- <cena.blend> <pasta_saida> tudo
Cada bloco abre o .blend do bloco anterior (evo26_aaa_bN.blend) e salva o seu.
Variáveis: RES (bake, 2048), SAMPLES (render, 96), BAKE=0 pula o bake.
"""
import bpy, bmesh, os, sys, math, json, time
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC = args[0] if args else bpy.data.filepath
OUT = os.path.abspath(args[1] if len(args) > 1 else '/tmp/evo26_aaa_build')
STAGE = args[2] if len(args) > 2 else 'tudo'
os.makedirs(OUT, exist_ok=True)
TEX = os.path.join(OUT, 'textures'); os.makedirs(TEX, exist_ok=True)
BAKE_RES = int(os.environ.get('RES', 2048))
SAMPLES = int(os.environ.get('SAMPLES', 96))
REPORT_PATH = os.path.join(OUT, 'relatorio.json')
REPORT = json.load(open(REPORT_PATH)) if os.path.exists(REPORT_PATH) else {}

# ordem importa: rodas/suspensão antes do volante ("wheel" está nos dois)
COLLECTIONS_MAP = {
    "SUSPENSION_WHEELS": ["wheel_f", "wheel_r", "tire", "tyre", "rim_", "brake", "wishbone", "suspension", "hub", "corner_"],
    "COCKPIT_WHEEL": ["photo_", "steering", "oled", "paddle", "cockpit", "seat", "belt", "strap", "buckle", "headrest", "switch"],
    "DRIVER_HELMET": ["helmet", "visor", "glove", "arm", "driver", "suit"],
    "TRACK_ENVIRONMENT": ["track", "asphalt", "kerb", "barrier", "rail", "fence", "pit", "gantry", "tree", "stand"],
    "CHASSIS_AERO": ["chassis", "body", "wing", "halo", "floor", "diffuser", "monocoque", "mirror", "flap"],
}
HARD = ["CHASSIS_AERO", "COCKPIT_WHEEL", "SUSPENSION_WHEELS"]


def log(b, msg):
    print(f"[EVO26-AAA | {b}] {msg}", flush=True)


def open_blend(path):
    bpy.ops.wm.open_mainfile(filepath=path)
    log('ABRIR', path)


def save(name):
    p = os.path.join(OUT, name)
    bpy.ops.wm.save_as_mainfile(filepath=p, compress=True)
    log('SALVAR', p)
    return p


def write_report():
    json.dump(REPORT, open(REPORT_PATH, 'w'), indent=2, ensure_ascii=False)


def tris(o):
    return sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)


def eval_tris(o):
    dg = bpy.context.evaluated_depsgraph_get()
    m = o.evaluated_get(dg).to_mesh()
    t = sum(max(0, len(p.vertices) - 2) for p in m.polygons)
    o.evaluated_get(dg).to_mesh_clear()
    return t


def car_meshes():
    return [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('LOD1_', 'LOD2_', 'TRK_'))]


# ==============================================================================
# BLOCO 1 — coleções, escala métrica, normais, bevel 2 mm + weighted normal, LODs, UVs
# ==============================================================================
def ensure_collections():
    cols = {}
    for name in list(COLLECTIONS_MAP) + ['LOD1', 'LOD2']:
        c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
        if c.name not in bpy.context.scene.collection.children:
            bpy.context.scene.collection.children.link(c)
        cols[name] = c
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.scale_length = 1.0
    return cols


def classify(o):
    n = o.name.lower()
    for col, kws in COLLECTIONS_MAP.items():
        if any(k in n for k in kws):
            return col
    return "CHASSIS_AERO"


def recalc_normals_if_closed(o):
    """Recalcula para fora só em malha fechada (manifold); em superfície aberta (asas, placas)
    o lado da normal é intencional e o recalc poderia virar faces."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    closed = all(e.is_manifold for e in bm.edges) and len(bm.edges) > 0
    flipped = 0
    if closed:
        before = [f.normal.copy() for f in bm.faces]
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        flipped = sum(1 for f, n0 in zip(bm.faces, before) if f.normal.dot(n0) < 0)
        if flipped:
            bm.to_mesh(o.data)
    bm.free()
    return closed, flipped


def bloco1():
    t0 = time.time()
    cols = ensure_collections()
    rep = {"objetos": 0, "triangulos_antes": 0, "classificados": {k: [] for k in COLLECTIONS_MAP},
           "escala_aplicada": [], "normais": {}, "bevel_wn": [], "lods": {}, "uv_bake": []}
    meshes = car_meshes()
    for o in meshes:
        rep["objetos"] += 1
        rep["triangulos_antes"] += tris(o)
        # 1 unidade = 1 metro: aplica escala só na raiz, filhos herdam
        if o.parent is None and any(abs(s - 1) > 1e-6 for s in o.scale):
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True); bpy.context.view_layer.objects.active = o
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            rep["escala_aplicada"].append(o.name)
        c = classify(o)
        if o.name not in cols[c].objects:
            cols[c].objects.link(o)  # vincula sem tirar da hierarquia/coleção original
        rep["classificados"][c].append(o.name)
        closed, flipped = recalc_normals_if_closed(o)
        rep["normais"][o.name] = {"fechada": closed, "faces_corrigidas": flipped}

    # bevel 2 mm (2 segmentos, limite por ângulo 32°) + weighted normal nas peças duras
    for o in meshes:
        if classify(o) not in HARD or len(o.data.polygons) > 180000:
            continue
        for p in o.data.polygons:
            p.use_smooth = True
        if "AAA_Bevel" not in o.modifiers:
            b = o.modifiers.new("AAA_Bevel", 'BEVEL')
            b.width = 0.002; b.segments = 2
            b.limit_method = 'ANGLE'; b.angle_limit = math.radians(32.0)
            b.harden_normals = False
            b.miter_outer = 'MITER_ARC'
        if "AAA_WeightedNormal" not in o.modifiers:
            w = o.modifiers.new("AAA_WeightedNormal", 'WEIGHTED_NORMAL')
            w.keep_sharp = True; w.weight = 50
        rep["bevel_wn"].append(o.name)

    # UV de bake: segunda camada "UV_Bake" (a "UVMap" original fica para adesivos/pneus)
    for o in meshes:
        if classify(o) == "COCKPIT_WHEEL" and len(o.data.polygons) < 300:
            continue  # pecinhas do cockpit: procedural direto, sem bake
        uv = o.data.uv_layers.get("UV_Bake") or o.data.uv_layers.new(name="UV_Bake")
        o.data.uv_layers.active = uv
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=0.0,
                                 correct_aspect=True, scale_to_bounds=False)
        bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        # verificação de sobreposição: área UV somada deve caber em 1 (sem ilhas empilhadas)
        bm = bmesh.new(); bm.from_mesh(o.data); lay = bm.loops.layers.uv["UV_Bake"]
        area = 0.0
        for f in bm.faces:
            pts = [l[lay].uv for l in f.loops]
            area += abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts))) / 2)
        bm.free()
        rep["uv_bake"].append({"objeto": o.name, "ocupacao_uv": round(area, 3)})
        if o.data.uv_layers.get("UVMap"):
            o.data.uv_layers["UVMap"].active_render = True

    # LODs: LOD0 = original com bevel; LOD1 (corrida) e LOD2 (pelotão) por decimação
    for o in meshes:
        if classify(o) == "COCKPIT_WHEEL":
            continue  # cockpit só aparece de perto
        lod0 = eval_tris(o)
        rep["lods"][o.name] = {"LOD0": lod0}
        for lvl, ratio in (("LOD1", 0.40), ("LOD2", 0.12)):
            name = f"{lvl}_{o.name}"
            old = bpy.data.objects.get(name)
            if old:
                bpy.data.objects.remove(old, do_unlink=True)
            c = o.copy(); c.data = o.data.copy(); c.name = name
            for m in list(c.modifiers):
                if m.name == "AAA_Bevel":
                    c.modifiers.remove(m)  # bevel de 2 mm não aparece de longe
            d = c.modifiers.new(f"AAA_{lvl}", 'DECIMATE'); d.ratio = ratio; d.use_collapse_triangulate = True
            c.modifiers.move(len(c.modifiers) - 1, 0)
            cols[lvl].objects.link(c)
            c.hide_render = True
            rep["lods"][o.name][lvl] = eval_tris(c)
    cols['LOD1'].hide_render = True; cols['LOD2'].hide_render = True
    rep["triangulos_LOD0"] = sum(v["LOD0"] for v in rep["lods"].values())
    rep["triangulos_LOD1"] = sum(v["LOD1"] for v in rep["lods"].values())
    rep["triangulos_LOD2"] = sum(v["LOD2"] for v in rep["lods"].values())
    rep["segundos"] = round(time.time() - t0, 1)
    REPORT["bloco1"] = rep; write_report()
    log('BLOCO 1', f"{rep['objetos']} objetos, {rep['triangulos_antes']} tri antes; LOD0 {rep['triangulos_LOD0']}, "
        f"LOD1 {rep['triangulos_LOD1']}, LOD2 {rep['triangulos_LOD2']} ({rep['segundos']} s)")
    return save('evo26_aaa_b1.blend')


# ==============================================================================
# BLOCO 2 — shaders PBR multicapa + bake (Albedo, Normal, ORM)
# ==============================================================================
def np_save(path, arr):
    """Grava PNG pelo próprio Blender (sem depender do PIL dentro do Blender)."""
    a = np.clip(arr, 0, 1).astype(np.float32)
    if a.ndim == 2:
        a = np.stack([a, a, a], -1)
    h, w = a.shape[:2]
    rgba = np.concatenate([a, np.ones((h, w, 1), np.float32)], -1)[::-1]  # Blender: linha 0 = baixo
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    im.colorspace_settings.name = 'Non-Color'  # valores gravados como estão
    im.pixels[:] = rgba.ravel()
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)


def make_twill_tiles(res=1024, tows=16):
    """Tile de carbono 2x2 twill: cada célula é um feixe (tow) que passa por cima de 2 e por baixo
    de 2, deslocado 1 a cada fileira (diagonal característica). Gera cor, rugosidade e altura."""
    path = {k: os.path.join(TEX, f'carbon_twill_{k}.png') for k in ('albedo', 'rough', 'height')}
    if all(os.path.exists(p) for p in path.values()):
        return path
    y, x = np.mgrid[0:res, 0:res] / res * tows
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    horiz = ((i + j) % 4) < 2  # 2 por cima, 2 por baixo, deslocado = twill
    # perfil do feixe: abaulado no sentido transversal, fibras finas no sentido do feixe
    across = np.where(horiz, fy, fx); along = np.where(horiz, fx, fy)
    crown = np.sin(np.pi * np.clip(across, 0, 1)) ** 0.6
    rng = np.random.default_rng(26)
    fib_noise = rng.normal(0, 1, (res, res))
    k = 9
    ker = np.ones(k) / k
    fib_h = np.apply_along_axis(lambda r: np.convolve(r, ker, 'same'), 1, fib_noise)
    fib_v = np.apply_along_axis(lambda r: np.convolve(r, ker, 'same'), 0, fib_noise)
    fibers = np.where(horiz, fib_h, fib_v)
    fibers = (fibers - fibers.min()) / (np.ptp(fibers) + 1e-6)
    height = 0.75 * crown + 0.25 * fibers * crown
    # fibras que correm na horizontal refletem diferente das verticais (efeito "xadrez" do sol)
    base = np.where(horiz, 0.030, 0.022) + 0.010 * crown + 0.006 * (fibers - 0.5)
    albedo = np.stack([base, base * 1.04, base * 1.12], -1)
    rough = np.where(horiz, 0.18, 0.32) + 0.04 * (fibers - 0.5) + 0.05 * (1 - crown)  # 0.18–0.32
    np_save(path['albedo'], albedo ** (1 / 2.2))
    np_save(path['rough'], np.clip(rough, 0, 1))
    np_save(path['height'], height)
    return path


def principled(nt):
    return next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')


def fresh(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (600, 0)
    b = nt.nodes.new('ShaderNodeBsdfPrincipled'); b.location = (300, 0)
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    return m, nt, b


def set_in(b, name, v):
    if name in b.inputs:
        b.inputs[name].default_value = v


def box_image(nt, path, coord, scale, noncolor=True, blend=0.25):
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    nt.links.new(coord.outputs['Object'], mp.inputs['Vector'])
    im = nt.nodes.new('ShaderNodeTexImage')
    im.image = bpy.data.images.load(path, check_existing=True)
    im.image.colorspace_settings.name = 'Non-Color' if noncolor else 'sRGB'
    im.projection = 'BOX'; im.projection_blend = blend; im.interpolation = 'Cubic'
    nt.links.new(mp.outputs['Vector'], im.inputs['Vector'])
    return im


def build_carbon(name, coat, coat_rough, rough_mul, tile_m=0.024):
    """Carbono 2x2 twill (tile = 16 feixes; 0.024 m → feixe de 1,5 mm, como o 3K/245 g real)."""
    tw = make_twill_tiles()
    m, nt, b = fresh(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    s = 1.0 / tile_m
    alb = box_image(nt, tw['albedo'], tc, s, noncolor=False)
    rg = box_image(nt, tw['rough'], tc, s)
    ht = box_image(nt, tw['height'], tc, s)
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = rough_mul
    nt.links.new(rg.outputs['Color'], mul.inputs[0])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35; bump.inputs['Distance'].default_value = 0.0004
    nt.links.new(ht.outputs['Color'], bump.inputs['Height'])
    nt.links.new(alb.outputs['Color'], b.inputs['Base Color'])
    nt.links.new(mul.outputs['Value'], b.inputs['Roughness'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    set_in(b, 'Metallic', 0.0); set_in(b, 'IOR', 1.52)
    set_in(b, 'Anisotropic', 0.35)
    set_in(b, 'Coat Weight', coat); set_in(b, 'Coat Roughness', coat_rough); set_in(b, 'Coat IOR', 1.5)
    return m


def build_paint(name, rgb, coat=0.45, coat_rough=0.12, metallic=0.22, flake=True):
    """Pintura de corrida: base acetinada com flocos metálicos finos + um verniz suave."""
    m, nt, b = fresh(name)
    set_in(b, 'Base Color', (*rgb, 1)); set_in(b, 'Metallic', metallic); set_in(b, 'Roughness', 0.34)
    set_in(b, 'Coat Weight', coat); set_in(b, 'Coat Roughness', coat_rough)
    if flake:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 2600
        nt.links.new(tc.outputs['Object'], vo.inputs['Vector'])
        rr = nt.nodes.new('ShaderNodeMapRange')
        rr.inputs['To Min'].default_value = 0.30; rr.inputs['To Max'].default_value = 0.40
        nt.links.new(vo.outputs['Distance'], rr.inputs['Value'])
        nt.links.new(rr.outputs['Result'], b.inputs['Roughness'])
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.03
        nt.links.new(vo.outputs['Distance'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])  # o verniz fica liso por cima
    return m


def build_alcantara(name, rgb=(0.035, 0.035, 0.038)):
    m, nt, b = fresh(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900; nz.inputs['Detail'].default_value = 8
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.25
    nt.links.new(nz.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    set_in(b, 'Base Color', (*rgb, 1)); set_in(b, 'Roughness', 0.92)
    set_in(b, 'Sheen Weight', 0.6); set_in(b, 'Sheen Roughness', 0.45); set_in(b, 'Sheen Tint', (0.25, 0.25, 0.27, 1))
    return m


def build_leather_stitched(name, rgb=(0.02, 0.02, 0.022), thread=(0.7, 0.05, 0.04)):
    """Couro de luva com costura: linha pontilhada em faixas (wave + mod) sobre grão de couro."""
    m, nt, b = fresh(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    grain = nt.nodes.new('ShaderNodeTexVoronoi'); grain.inputs['Scale'].default_value = 700
    nt.links.new(tc.outputs['Object'], grain.inputs['Vector'])
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    seam = nt.nodes.new('ShaderNodeMath'); seam.operation = 'PINGPONG'; seam.inputs[1].default_value = 0.03
    nt.links.new(sep.outputs['X'], seam.inputs[0])
    line = nt.nodes.new('ShaderNodeMath'); line.operation = 'LESS_THAN'; line.inputs[1].default_value = 0.0015
    nt.links.new(seam.outputs['Value'], line.inputs[0])
    dash = nt.nodes.new('ShaderNodeMath'); dash.operation = 'PINGPONG'; dash.inputs[1].default_value = 0.002
    nt.links.new(sep.outputs['Y'], dash.inputs[0])
    dgt = nt.nodes.new('ShaderNodeMath'); dgt.operation = 'GREATER_THAN'; dgt.inputs[1].default_value = 0.001
    nt.links.new(dash.outputs['Value'], dgt.inputs[0])
    st = nt.nodes.new('ShaderNodeMath'); st.operation = 'MULTIPLY'
    nt.links.new(line.outputs['Value'], st.inputs[0]); nt.links.new(dgt.outputs['Value'], st.inputs[1])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    mix.inputs['A'].default_value = (*rgb, 1); mix.inputs['B'].default_value = (*thread, 1)
    nt.links.new(st.outputs['Value'], mix.inputs['Factor'])
    nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.3
    nt.links.new(grain.outputs['Distance'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    set_in(b, 'Roughness', 0.55); set_in(b, 'Sheen Weight', 0.2)
    return m


def build_brushed_titanium(name):
    m, nt, b = fresh(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (4000, 6, 6)  # riscos longos em x
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1; nz.inputs['Detail'].default_value = 6
    nt.links.new(mp.outputs['Vector'], nz.inputs['Vector'])
    rr = nt.nodes.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = 0.22; rr.inputs['To Max'].default_value = 0.34
    nt.links.new(nz.outputs['Fac'], rr.inputs['Value']); nt.links.new(rr.outputs['Result'], b.inputs['Roughness'])
    set_in(b, 'Base Color', (0.52, 0.50, 0.47, 1)); set_in(b, 'Metallic', 1.0)
    set_in(b, 'Anisotropic', 0.75); set_in(b, 'Anisotropic Rotation', 0.0)
    return m


def build_tyre_rubber(name):
    """Borracha de pneu VR GRIP: banda fosca 0.64, micro-relevo, sem metal."""
    m = bpy.data.materials.get(name)
    if m is None:
        m, nt, b = fresh(name)
    nt = m.node_tree; b = principled(nt)
    if not b.inputs['Roughness'].is_linked:
        b.inputs['Roughness'].default_value = 0.64
    b.inputs['Metallic'].default_value = 0.0
    if not b.inputs['Normal'].is_linked:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1500; nz.inputs['Detail'].default_value = 4
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.12
        nt.links.new(nz.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def build_asphalt(name="EVO26_FIA_Asphalt_AAA"):
    """Asfalto FIA, 3 escalas: pedrisco (mm), macro-textura porosa (cm) e manchas (m); mais a faixa
    emborrachada da linha de corrida (atributo 'rubber' pintado nos vértices da pista)."""
    m, nt, b = fresh(name)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    fine = nt.nodes.new('ShaderNodeTexVoronoi'); fine.inputs['Scale'].default_value = 380   # agregado ~3 mm
    nt.links.new(tc.outputs['Object'], fine.inputs['Vector'])
    macro = nt.nodes.new('ShaderNodeTexNoise'); macro.inputs['Scale'].default_value = 45; macro.inputs['Detail'].default_value = 10; macro.inputs['Roughness'].default_value = 0.68
    nt.links.new(tc.outputs['Object'], macro.inputs['Vector'])
    blot = nt.nodes.new('ShaderNodeTexNoise'); blot.inputs['Scale'].default_value = 0.35; blot.inputs['Detail'].default_value = 3
    nt.links.new(tc.outputs['Object'], blot.inputs['Vector'])
    # pedrisco claro que brilha contra o sol baixo
    stone = nt.nodes.new('ShaderNodeMath'); stone.operation = 'LESS_THAN'; stone.inputs[1].default_value = 0.12
    nt.links.new(fine.outputs['Distance'], stone.inputs[0])
    col = nt.nodes.new('ShaderNodeMix'); col.data_type = 'RGBA'
    col.inputs['A'].default_value = (0.050, 0.052, 0.056, 1); col.inputs['B'].default_value = (0.20, 0.20, 0.205, 1)
    nt.links.new(stone.outputs['Value'], col.inputs['Factor'])
    patch = nt.nodes.new('ShaderNodeMix'); patch.data_type = 'RGBA'; patch.blend_type = 'MULTIPLY'
    rr = nt.nodes.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = 0.0; rr.inputs['To Max'].default_value = 0.35
    nt.links.new(blot.outputs['Fac'], rr.inputs['Value']); nt.links.new(rr.outputs['Result'], patch.inputs['Factor'])
    nt.links.new(col.outputs['Result'], patch.inputs['A']); patch.inputs['B'].default_value = (0.75, 0.75, 0.76, 1)
    # linha de corrida emborrachada (atributo de vértice 'rubber' 0..1)
    attr = nt.nodes.new('ShaderNodeAttribute'); attr.attribute_name = 'rubber'
    rub = nt.nodes.new('ShaderNodeMix'); rub.data_type = 'RGBA'
    nt.links.new(attr.outputs['Fac'], rub.inputs['Factor'])
    nt.links.new(patch.outputs['Result'], rub.inputs['A']); rub.inputs['B'].default_value = (0.018, 0.018, 0.02, 1)
    nt.links.new(rub.outputs['Result'], b.inputs['Base Color'])
    # rugosidade: pedra exposta mais lisa (brilha), borracha mais lisa ainda
    rg = nt.nodes.new('ShaderNodeMapRange'); rg.inputs['To Min'].default_value = 0.70; rg.inputs['To Max'].default_value = 0.92
    nt.links.new(macro.outputs['Fac'], rg.inputs['Value'])
    rg2 = nt.nodes.new('ShaderNodeMix'); rg2.data_type = 'FLOAT'
    nt.links.new(stone.outputs['Value'], rg2.inputs['Factor']); nt.links.new(rg.outputs['Result'], rg2.inputs[2]); rg2.inputs[3].default_value = 0.42
    rg3 = nt.nodes.new('ShaderNodeMix'); rg3.data_type = 'FLOAT'
    nt.links.new(attr.outputs['Fac'], rg3.inputs['Factor']); nt.links.new(rg2.outputs[0], rg3.inputs[2]); rg3.inputs[3].default_value = 0.5
    nt.links.new(rg3.outputs[0], b.inputs['Roughness'])
    h = nt.nodes.new('ShaderNodeMath'); h.operation = 'ADD'
    inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
    nt.links.new(fine.outputs['Distance'], inv.inputs[1])
    nt.links.new(inv.outputs['Value'], h.inputs[0]); nt.links.new(macro.outputs['Fac'], h.inputs[1])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.45; bump.inputs['Distance'].default_value = 0.003
    nt.links.new(h.outputs['Value'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def simple(name, rgb, rough, metal=0.0, coat=0.0, emit=None):
    m, nt, b = fresh(name)
    set_in(b, 'Base Color', (*rgb, 1)); set_in(b, 'Roughness', rough); set_in(b, 'Metallic', metal); set_in(b, 'Coat Weight', coat)
    if emit:
        set_in(b, 'Emission Color', (*emit, 1)); set_in(b, 'Emission Strength', 4.0)
    return m


def build_track_module():
    """Trecho modular de pista FIA (60 m): abaulamento de 1,5 % do centro para as bordas, zebras em
    dente de serra com relevo físico, guard-rail triplo, alambrado e árvores em camadas."""
    for o in [o for o in bpy.data.objects if o.name.startswith('TRK_')]:
        bpy.data.objects.remove(o, do_unlink=True)
    col = bpy.data.collections['TRACK_ENVIRONMENT']
    asphalt = build_asphalt()
    kerb_r = simple('EVO26_Kerb_Red', (0.55, 0.02, 0.015), 0.55)
    kerb_w = simple('EVO26_Kerb_White', (0.78, 0.78, 0.76), 0.5)
    steel = build_brushed_titanium('EVO26_Galvanized_Steel'); principled(steel.node_tree).inputs['Base Color'].default_value = (0.62, 0.63, 0.64, 1)
    grass = simple('EVO26_Grass', (0.045, 0.11, 0.025), 0.85)
    bark = simple('EVO26_Bark', (0.06, 0.045, 0.035), 0.9)
    leaf = build_leaves()
    fence = build_fence()

    L, HW, N = 60.0, 7.0, 240   # comprimento, meia largura, divisões ao longo
    # asfalto (y = frente no Blender; carro do evo26.blend aponta para -Y? ver bloco3: câmera trata)
    bm = bmesh.new(); rub = bm.verts.layers.float.new('rubber')
    cols_x = np.linspace(-HW, HW, 57)
    grid = []
    for k in range(N + 1):
        y = -L / 2 + L * k / N
        row = []
        for x in cols_x:
            v = bm.verts.new((x, y, -0.015 * abs(x)))  # 1,5 % do centro para fora (drenagem)
            line = math.exp(-((x - 1.2) / 0.9) ** 2)  # borracha escura na linha (pneus do lado direito)
            line += math.exp(-((x + 0.6) / 0.9) ** 2) * 0.6
            v[rub] = min(1.0, 0.55 * line)
            row.append(v)
        grid.append(row)
    for k in range(N):
        for i in range(len(cols_x) - 1):
            bm.faces.new((grid[k][i], grid[k][i + 1], grid[k + 1][i + 1], grid[k + 1][i]))
    me = bpy.data.meshes.new('TRK_Asphalt'); bm.to_mesh(me); bm.free()
    attr = me.attributes.get('rubber')
    if attr is None:
        pass
    o = bpy.data.objects.new('TRK_Asphalt', me); o.data.materials.append(asphalt); col.objects.link(o)
    for p in me.polygons:
        p.use_smooth = True

    # zebras: blocos de 1 m alternando vermelho/branco, dente de serra (sobe 35 mm na face de fora)
    for side in (1, -1):
        bm = bmesh.new()
        for k in range(int(L)):
            y0 = -L / 2 + k; y1 = y0 + 1.0
            x_in, x_out = side * HW, side * (HW + 1.1)
            z0 = -0.015 * HW  # borda do asfalto abaulado
            vs = [bm.verts.new((px, py, pz + z0)) for px, py, pz in ((x_in, y0, 0.0), (x_out, y0, 0.035), (x_out, y1, 0.035), (x_in, y1, 0.0),
                                             (x_out, y0, -0.05), (x_out, y1, -0.05))]
            f = bm.faces.new((vs[0], vs[1], vs[2], vs[3]) if side > 0 else (vs[3], vs[2], vs[1], vs[0]))
            f.material_index = k % 2
            f2 = bm.faces.new((vs[1], vs[4], vs[5], vs[2]) if side > 0 else (vs[2], vs[5], vs[4], vs[1]))
            f2.material_index = k % 2
            # serrilha: 6 dentes de 3 cm por bloco
            for t in range(6):
                ty = y0 + (t + 0.5) / 6
                a = bm.verts.new((x_in + side * 0.15, ty - 0.06, z0 + 0.012)); b_ = bm.verts.new((x_out - side * 0.1, ty - 0.06, z0 + 0.045))
                c = bm.verts.new((x_out - side * 0.1, ty + 0.06, z0 + 0.045)); d = bm.verts.new((x_in + side * 0.15, ty + 0.06, z0 + 0.012))
                ft = bm.faces.new((a, b_, c, d) if side > 0 else (d, c, b_, a)); ft.material_index = k % 2
        me = bpy.data.meshes.new(f'TRK_Kerb_{side}'); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(f'TRK_Kerb_{"L" if side > 0 else "R"}', me)
        o.data.materials.append(kerb_r); o.data.materials.append(kerb_w); col.objects.link(o)
        b = o.modifiers.new('AAA_Bevel', 'BEVEL'); b.width = 0.004; b.segments = 2; b.limit_method = 'ANGLE'
        # grama depois da zebra
        bpy.ops.mesh.primitive_plane_add(size=1, location=(side * (HW + 1.1 + 6), 0, -0.015 * HW - 0.03))
        g = bpy.context.active_object; g.name = f'TRK_Grass_{side}'; g.scale = (12, L, 1)
        g.data.materials.append(grass)
        for c in g.users_collection: c.objects.unlink(g)
        col.objects.link(g)

    # guard-rail triplo (perfil W extrudado) a 13 m do centro, dos dois lados
    for side in (1, -1):
        for lvl in range(3):
            prof = [(0, 0), (0.04, 0.03), (0.04, 0.08), (0, 0.11), (0.04, 0.14), (0.04, 0.19), (0, 0.22)]
            bm = bmesh.new()
            rows = []
            for yy in (-L / 2, L / 2):
                rows.append([bm.verts.new((side * (13.0 + px), yy, 0.35 + lvl * 0.32 + pz)) for px, pz in prof])
            for i in range(len(prof) - 1):
                q = (rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i])
                bm.faces.new(q if side < 0 else q[::-1])
            me = bpy.data.meshes.new('TRK_Rail'); bm.to_mesh(me); bm.free()
            o = bpy.data.objects.new(f'TRK_GuardRail_{side}_{lvl}', me); o.data.materials.append(steel); col.objects.link(o)
            s = o.modifiers.new('Solid', 'SOLIDIFY'); s.thickness = 0.004
            for p in me.polygons:
                p.use_smooth = True
        for k in range(0, int(L) + 1, 2):  # postes
            bpy.ops.mesh.primitive_cube_add(size=1, location=(side * 13.12, -L / 2 + k, 0.55))
            p = bpy.context.active_object; p.name = f'TRK_Post_{side}_{k}'; p.scale = (0.08, 0.06, 1.1)
            p.data.materials.append(steel)
            for c in p.users_collection: c.objects.unlink(p)
            col.objects.link(p)
        # alambrado FIA atrás do guard-rail
        bpy.ops.mesh.primitive_plane_add(size=1, location=(side * 13.6, 0, 2.2), rotation=(math.pi / 2, 0, math.pi / 2))
        f = bpy.context.active_object; f.name = f'TRK_Fence_{side}'; f.scale = (L, 3.6, 1)
        f.data.materials.append(fence)
        for c in f.users_collection: c.objects.unlink(f)
        col.objects.link(f)

    # árvores em camadas: troncos 3D + copas de cartões (alpha hashed + translucência)
    rng = np.random.default_rng(7)
    for t in range(34):
        side = 1 if t % 2 else -1
        x = side * rng.uniform(17, 30); y = rng.uniform(-L / 2 - 10, L / 2 + 10); h = rng.uniform(7, 13)
        bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.22 * h / 10, radius2=0.08, depth=h * 0.7, location=(x, y, h * 0.35))
        tr = bpy.context.active_object; tr.name = f'TRK_Tree_Trunk_{t}'; tr.data.materials.append(bark)
        for c in tr.users_collection: c.objects.unlink(tr)
        col.objects.link(tr)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=h * 0.32, location=(x, y, h * 0.72))
        cr = bpy.context.active_object; cr.name = f'TRK_Tree_Canopy_{t}'
        cr.scale = (1, 1, 0.8)
        d = cr.modifiers.new('Disp', 'DISPLACE'); tex = bpy.data.textures.new(f'tc{t}', 'CLOUDS'); tex.noise_scale = 1.2; d.texture = tex; d.strength = h * 0.12
        cr.data.materials.append(leaf)
        for c in cr.users_collection: c.objects.unlink(cr)
        col.objects.link(cr)
    return col


def build_leaves():
    m, nt, b = fresh('EVO26_Foliage_AAA')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 9
    nt.links.new(tc.outputs['Object'], vo.inputs['Vector'])
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.16
    nt.links.new(vo.outputs['Distance'], gt.inputs[0])
    nt.links.new(gt.outputs['Value'], b.inputs['Alpha'])  # buracos na copa: o sol passa e faz manchas
    set_in(b, 'Base Color', (0.03, 0.075, 0.02, 1)); set_in(b, 'Roughness', 0.6)
    set_in(b, 'Subsurface Weight', 0.25); set_in(b, 'Subsurface Radius', (0.1, 0.3, 0.05))
    set_in(b, 'Transmission Weight', 0.15)
    if hasattr(m, 'surface_render_method'):
        m.surface_render_method = 'DITHERED'  # alpha hashed
    return m


def build_fence():
    m, nt, b = fresh('EVO26_FIA_Fence')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (60 * 16, 3.6 * 16, 1)
    mp.inputs['Rotation'].default_value = (0, 0, math.radians(45))
    nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])
    # malha losangular: fio = perto da borda da célula (|frac - 0.5| > 0.44 em u ou v)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(mp.outputs['Vector'], sep.inputs['Vector'])
    wires = []
    for ax in ('X', 'Y'):
        fr = nt.nodes.new('ShaderNodeMath'); fr.operation = 'FRACT'; nt.links.new(sep.outputs[ax], fr.inputs[0])
        cen = nt.nodes.new('ShaderNodeMath'); cen.operation = 'SUBTRACT'; cen.inputs[1].default_value = 0.5; nt.links.new(fr.outputs[0], cen.inputs[0])
        ab = nt.nodes.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; nt.links.new(cen.outputs[0], ab.inputs[0])
        gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.44; nt.links.new(ab.outputs[0], gt.inputs[0])
        wires.append(gt)
    mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'
    nt.links.new(wires[0].outputs[0], mx.inputs[0]); nt.links.new(wires[1].outputs[0], mx.inputs[1])
    nt.links.new(mx.outputs[0], b.inputs['Alpha'])
    set_in(b, 'Base Color', (0.5, 0.5, 0.5, 1)); set_in(b, 'Metallic', 1.0); set_in(b, 'Roughness', 0.45)
    if hasattr(m, 'surface_render_method'):
        m.surface_render_method = 'DITHERED'
    return m


def assign_materials():
    """Troca os materiais do carro pelos PBR (mesmo nome de slot → o jogo continua achando)."""
    rep = {}
    navy = tuple(principled(bpy.data.materials['paint'].node_tree).inputs['Base Color'].default_value)[:3]
    yellow = tuple(principled(bpy.data.materials['accent'].node_tree).inputs['Base Color'].default_value)[:3]
    build_paint('paint', navy); rep['paint'] = 'base acetinada + flocos, verniz 0.45 / 0.12'
    build_paint('accent', yellow, metallic=0.05, flake=False); rep['accent'] = 'amarelo, verniz 0.45 / 0.12'
    build_carbon('carbon', coat=0.15, coat_rough=0.45, rough_mul=2.2); rep['carbon'] = '2x2 twill FOSCO por fora (regra do Victor)'
    build_carbon('Photo_Carbon_2x2_Gloss', coat=0.85, coat_rough=0.06, rough_mul=1.0); rep['Photo_Carbon_2x2_Gloss'] = '2x2 twill, clearcoat 0.85 / 0.06'
    build_carbon('Photo_Carbon_2x2_Matte', coat=0.0, coat_rough=0.5, rough_mul=2.6); rep['Photo_Carbon_2x2_Matte'] = '2x2 twill fosco'
    simple('dark', (0.006, 0.006, 0.007), 0.78); rep['dark'] = 'preto fosco 0.78'
    build_brushed_titanium('titanium'); build_brushed_titanium('Photo_Titanium'); rep['titanium'] = 'titânio escovado anisotrópico'
    build_alcantara('Photo_Alcantara'); rep['Photo_Alcantara'] = 'alcântara (sheen + micro-relevo)'
    build_alcantara('Photo_SeatFabric', (0.03, 0.03, 0.033))
    build_leather_stitched('EVO26_Glove_Leather_AAA'); rep['EVO26_Glove_Leather_AAA'] = 'couro com costura (para as luvas do piloto)'
    for t in ('rubber',):
        build_tyre_rubber(t)
    rep['rubber'] = 'VR GRIP: banda fosca 0.64 + micro-relevo'
    # clamp de albedo dos demais (sem branco estourado > 0.84; preto mínimo 0.004 para não morrer)
    for m in bpy.data.materials:
        if not m.use_nodes or m.name in rep:
            continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b and not b.inputs['Base Color'].is_linked:
            r, g, bb, a = b.inputs['Base Color'].default_value
            b.inputs['Base Color'].default_value = (max(0.004, min(0.84, r)), max(0.004, min(0.84, g)), max(0.004, min(0.84, bb)), a)
    return rep


def setup_cycles(samples):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8; sc.cycles.diffuse_bounces = 3; sc.cycles.glossy_bounces = 4
    sc.cycles.transparent_max_bounces = 16
    sc.render.threads_mode = 'AUTO'


def bake_object(o, res):
    """Albedo, Normal (tangente) e ORM (R = AO, G = rugosidade, B = metal) na UV_Bake."""
    sc = bpy.context.scene
    # AO de contato: raio de 35 cm (sem mundo, o Cycles usa distância longa e escurece tudo)
    sc.world = sc.world or bpy.data.worlds.new('EVO26_World_AAA')
    sc.world.light_settings.distance = 0.35
    o.data.uv_layers.active = o.data.uv_layers['UV_Bake']
    mats = [s.material for s in o.material_slots if s.material]
    out = {}
    passes = [('albedo', 'DIFFUSE', 'sRGB'), ('normal', 'NORMAL', 'Non-Color'), ('ao', 'AO', 'Non-Color'),
              ('rough', 'ROUGHNESS', 'Non-Color'), ('metal', 'EMIT', 'Non-Color')]
    for key, kind, cs in passes:
        img = bpy.data.images.new(f'{o.name}_{key}', res, res, alpha=False, float_buffer=False)
        img.colorspace_settings.name = cs
        nodes = []
        emit_links = []
        for m in mats:
            nt = m.node_tree
            n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; nt.nodes.active = n; nodes.append((nt, n))
            if kind == 'EMIT':  # metal → emissão temporária
                b = next((x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'), None)
                if b:
                    em = nt.nodes.new('ShaderNodeEmission'); outn = next(x for x in nt.nodes if x.type == 'OUTPUT_MATERIAL')
                    old = [l.from_socket for l in nt.links if l.to_socket == outn.inputs['Surface']]
                    val = b.inputs['Metallic'].default_value
                    em.inputs['Color'].default_value = (val, val, val, 1)
                    nt.links.new(em.outputs['Emission'], outn.inputs['Surface'])
                    emit_links.append((nt, em, outn, old))
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        sc.cycles.samples = 16 if kind == 'AO' else 1
        kw = dict(type=kind, margin=8, use_clear=True)
        if kind == 'DIFFUSE':
            sc.render.bake.use_pass_direct = False; sc.render.bake.use_pass_indirect = False; sc.render.bake.use_pass_color = True
        if kind == 'NORMAL':
            kw.update(normal_space='TANGENT')
        bpy.ops.object.bake(**kw)
        for nt, em, outn, old in emit_links:
            nt.nodes.remove(em)
            if old:
                nt.links.new(old[0], outn.inputs['Surface'])
        for nt, n in nodes:
            nt.nodes.remove(n)
        out[key] = img
    # empacota ORM
    px = lambda im: np.array(im.pixels[:], dtype=np.float32).reshape(res, res, 4)
    orm = np.stack([px(out['ao'])[..., 0], px(out['rough'])[..., 0], px(out['metal'])[..., 0], np.ones((res, res))], -1)
    files = {}
    for key in ('albedo', 'normal'):
        p = os.path.join(TEX, f'{o.name}_{key}.png'); out[key].filepath_raw = p; out[key].file_format = 'PNG'; out[key].save(); files[key] = p
    ormimg = bpy.data.images.new(f'{o.name}_ORM', res, res, alpha=False)
    ormimg.colorspace_settings.name = 'Non-Color'; ormimg.pixels[:] = orm.ravel()
    p = os.path.join(TEX, f'{o.name}_ORM.png'); ormimg.filepath_raw = p; ormimg.file_format = 'PNG'; ormimg.save(); files['ORM'] = p
    for key in ('ao', 'rough', 'metal'):
        bpy.data.images.remove(out[key])
    return files


def bloco2():
    t0 = time.time()
    rep = {"materiais": assign_materials()}
    build_track_module(); rep["pista"] = "módulo FIA de 60 m: abaulamento 1,5 %, zebras serrilhadas, guard-rail triplo, alambrado, 34 árvores"
    setup_cycles(SAMPLES)
    rep["bake"] = {}
    if os.environ.get('BAKE', '1') != '0':
        targets = [n for n in ('Body', 'FrontFlap', 'RearFlap', 'Wheel_FL', 'Corner_FL') if bpy.data.objects.get(n)]
        for n in targets:
            t = time.time()
            rep["bake"][n] = bake_object(bpy.data.objects[n], BAKE_RES if n == 'Body' else BAKE_RES // 2)
            log('BLOCO 2', f'bake {n}: {time.time() - t:.0f} s')
    rep["segundos"] = round(time.time() - t0, 1)
    REPORT["bloco2"] = rep; write_report()
    return save('evo26_aaa_b2.blend')


# ==============================================================================
# BLOCO 3 — céu físico, sol 32°, AgX Medium High Contrast, AO, foto de verificação, .glb Draco
# ==============================================================================
def setup_sky_agx():
    sc = bpy.context.scene
    sc.view_settings.view_transform = 'AgX'
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except TypeError:
        sc.view_settings.look = 'Medium High Contrast'
    sc.view_settings.exposure = -0.35; sc.view_settings.gamma = 1.0
    w = sc.world or bpy.data.worlds.new('EVO26_World_AAA'); sc.world = w
    w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.15  # 0.85 estourava tudo com o céu físico do 5.x (medido)
    sky = nt.nodes.new('ShaderNodeTexSky')
    types = sky.bl_rna.properties['sky_type'].enum_items.keys()
    sky.sky_type = 'NISHITA' if 'NISHITA' in types else 'MULTIPLE_SCATTERING'  # Nishita virou "multiple scattering" no 5.x
    sky.sun_disc = False;  # o disco fica com a lâmpada de sol abaixo (sombra nítida controlada)
    sky.sun_size = math.radians(0.65); sky.sun_intensity = 0.85
    sky.sun_elevation = math.radians(32.0); sky.sun_rotation = math.radians(138.0)
    sky.altitude = 180.0; sky.air_density = 1.15
    if hasattr(sky, 'dust_density'): sky.dust_density = 1.35
    if hasattr(sky, 'aerosol_density'): sky.aerosol_density = 1.35
    sky.ozone_density = 1.2
    nt.links.new(sky.outputs['Color'], bg.inputs['Color']); nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    # sol direcional junto (sombras nítidas das árvores, 5600 K)
    for o in [o for o in bpy.data.objects if o.name == 'EVO26_Sun']:
        bpy.data.objects.remove(o, do_unlink=True)
    ld = bpy.data.lights.new('EVO26_Sun', 'SUN'); ld.energy = 3.2; ld.angle = math.radians(0.55)
    ld.color = (1.0, 0.955, 0.90)  # ~5600 K
    so = bpy.data.objects.new('EVO26_Sun', ld); sc.collection.objects.link(so)
    so.rotation_euler = (math.radians(90 - 32), 0, math.radians(138.0 + 90))
    return sky.sky_type


def verification_render(path, cam_name, loc, target, lens=26.0, fstop=5.6, focus=None):
    sc = bpy.context.scene
    for n in ('Photo_Deck',):  # anel da foto do cockpit: só serve à câmera da foto
        if bpy.data.objects.get(n):
            bpy.data.objects[n].hide_render = True
    setup_cycles(SAMPLES)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1920, 1080, 100
    sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = path
    sc.render.use_motion_blur = True; sc.render.motion_blur_shutter = 0.5  # 1/120 s a 60 fps
    cd = bpy.data.cameras.get(cam_name) or bpy.data.cameras.new(cam_name)
    cd.lens = lens; cd.sensor_width = 35.0
    cd.dof.use_dof = True; cd.dof.aperture_fstop = fstop
    co = bpy.data.objects.get(cam_name) or bpy.data.objects.new(cam_name, cd)
    if co.name not in sc.collection.objects:
        sc.collection.objects.link(co)
    co.location = loc
    d = Vector(target) - Vector(loc); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cd.dof.focus_distance = focus or d.length
    sc.camera = co
    t = time.time(); bpy.ops.render.render(write_still=True)
    log('BLOCO 3', f'render {os.path.basename(path)} {time.time() - t:.0f} s')
    return path


def export_glb():
    """Carro (LOD0) em .glb Draco com hierarquia/pivôs preservados; LOD1/LOD2 em arquivos próprios."""
    files = {}
    def sel(objs):
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.hide_set(False); o.select_set(True)
    car = [o for o in bpy.data.objects if not o.name.startswith(('LOD1_', 'LOD2_', 'TRK_', 'EVO26_Sun', 'EVO26_Verif', 'EVO26_Cam'))
           and o.type in ('MESH', 'EMPTY', 'CAMERA')]
    for tag, objs in (('LOD0', car),
                      ('LOD1', [o for o in bpy.data.objects if o.name.startswith('LOD1_')]),
                      ('LOD2', [o for o in bpy.data.objects if o.name.startswith('LOD2_')])):
        sel(objs)
        p = os.path.join(OUT, f'EVO26_Ultrareal_{tag}.glb')
        bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, export_apply=True,
                                  export_texcoords=True, export_normals=True, export_tangents=True,
                                  export_materials='EXPORT', export_cameras=(tag == 'LOD0'), export_lights=False,
                                  export_yup=True,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                                  export_draco_position_quantization=14, export_draco_normal_quantization=10,
                                  export_draco_texcoord_quantization=12)
        files[tag] = {"arquivo": p, "kb": round(os.path.getsize(p) / 1024)}
        log('BLOCO 3', f'{tag}: {files[tag]["kb"]} KB')
    return files


def bloco3():
    t0 = time.time()
    rep = {"ceu": setup_sky_agx(), "tone_mapping": "AgX - Medium High Contrast, exposição -0.35",
           "sol": "32° elevação, 138° azimute, 5600 K, disco 0.55°"}
    # carro no meio do trecho de pista; o evo26.blend tem o bico para -Y
    rep["renders"] = [
        verification_render(os.path.join(OUT, '01_VERIFICACAO_VISUAL_AGX_CYCLES.png'), 'EVO26_Verification_Cam',
                            (2.6, -4.2, 1.35), (0.0, 0.0, 0.55)),
        verification_render(os.path.join(OUT, '02_VERIFICACAO_TRASEIRA.png'), 'EVO26_Cam_Rear',
                            (-3.4, 5.2, 1.6), (0.0, 0.0, 0.5)),
        verification_render(os.path.join(OUT, '03_VERIFICACAO_COCKPIT.png'), 'EVO26_Cam_Close',
                            (0.55, 0.55, 1.42), (0.0, -0.45, 0.62), lens=30.0, fstop=4.0),
    ]
    rep["glb"] = export_glb()
    rep["segundos"] = round(time.time() - t0, 1)
    REPORT["bloco3"] = rep; write_report()
    return save('evo26_aaa_b3.blend')


if __name__ == '__main__':
    if STAGE in ('bloco1', 'tudo'):
        open_blend(SRC); bloco1()
    if STAGE in ('bloco2', 'tudo'):
        open_blend(os.path.join(OUT, 'evo26_aaa_b1.blend')); bloco2()
    if STAGE in ('bloco3', 'tudo'):
        open_blend(os.path.join(OUT, 'evo26_aaa_b2.blend')); bloco3()
    log('FIM', f'relatório: {REPORT_PATH}')
