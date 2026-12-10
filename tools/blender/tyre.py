"""
Pneu VR GRIP (marca fictícia) do Formula V8: carcaça com flanco abaulado, ombro, banda de
rodagem e talão, nas duas larguras do EVO-26 (dianteiro 365 mm, traseiro 405 mm, Ø 720 mm, aro 18").

Uso:
  python tools/blender/tyre_textures.py            (gera as texturas antes)
  python tools/blender/tyre.py                     (bpy via pip; ou blender -b -P tools/blender/tyre.py)
  python tools/blender/tyre.py --render out.png    (prancha dos 5 compostos no Cycles)

Saída: public/models/tyres.glb com Tyre_F e Tyre_R (+ _lod para os rivais longe) (origem no cubo, eixo de giro = x do jogo).
Materiais: 'tread' (banda, uv u = volta, v = largura) e 'sidewall' (flanco, uv polar centrado no
cubo, u = 0,5 + z/0,72, v = 0,5 + y/0,72, espelhado no lado de dentro para as letras lerem certo).
Faixas da uv: flanco de fora em [0,1], flanco de dentro com u + 2, banda com v + 2.
O jogo troca a textura do flanco e o relevo da banda pelo composto escolhido, achata o pneu
embaixo com a carga e gira a textura pela rotação física da roda (tyres.ts).
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models')
TEX = os.path.join(ROOT, 'public', 'textures', 'tyres')
R = 0.36          # raio externo
R_BEAD = 0.232    # talão (encosta no aro 18")
SEG = 72          # divisões na volta

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    return m


M_TREAD = mat('tread', (0.03, 0.03, 0.032), 0.72)
M_SIDE = mat('sidewall', (0.02, 0.02, 0.022), 0.6)


def profile(width):
    """Meia seção do pneu [(raio, x, parte)] do talão de dentro ao talão de fora."""
    hw = width / 2
    sh = 0.042                       # raio do ombro
    bulge = 0.012                    # flanco abaulado (mais largo que a banda, como pneu de baixo perfil carregado)
    side = []
    # flanco: do talão até o ombro, abaulando para fora no meio
    for k in range(9):
        t = k / 8
        r = R_BEAD + (R - sh - R_BEAD) * t
        x = hw - 0.004 + bulge * math.sin(math.pi * min(1, t * 1.15))
        side.append((r, x))
    # ombro (quarto de círculo) até a banda
    shoulder = []
    for k in range(1, 9):
        a = k / 8 * math.pi / 2
        shoulder.append((R - sh + math.sin(a) * sh, hw - sh + math.cos(a) * sh + bulge * 0.15 * (1 - k / 8)))
    # banda com coroa leve (meio 1,5 mm mais alto)
    crown = []
    for k in range(1, 12):
        x = (hw - sh) * (1 - 2 * k / 12)
        crown.append((R + 0.0015 * (1 - (x / (hw - sh)) ** 2), x))
    outer_side = side                         # x > 0
    outer_sh = shoulder
    # monta de +x (talão de fora) → banda → −x (talão de dentro)
    pts = [(r, x, 'side') for r, x in outer_side]
    pts += [(r, x, 'tread') for r, x in outer_sh]
    pts += [(r, x, 'tread') for r, x in crown]
    pts += [(r, -x, 'tread') for r, x in reversed(outer_sh)]
    pts += [(r, -x, 'side') for r, x in reversed(outer_side)]
    return pts


def tyre(name, width, seg=SEG, lod=False):
    prof = profile(width)
    if lod:  # rivais longe: metade dos pontos do perfil (mantém talão, ombro e centro)
        prof = [p for j, p in enumerate(prof) if j % 2 == 0 or j == len(prof) - 1]
    hw = width / 2
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    rings = []
    for k in range(seg + 1):  # costura duplicada para a uv da banda dar a volta inteira
        a = k / seg * math.tau
        rings.append([bm.verts.new(Vector((x, math.cos(a) * r, math.sin(a) * r))) for r, x, _ in prof])
    # comprimento de arco da banda para o v
    tread_idx = [j for j, p in enumerate(prof) if p[2] == 'tread']
    j0, j1 = tread_idx[0] - 1, tread_idx[-1] + 1
    acc = [0.0]
    for j in range(j0, j1):
        (r0, x0, _), (r1, x1, _) = prof[j], prof[j + 1]
        acc.append(acc[-1] + math.hypot(r1 - r0, x1 - x0))
    total = acc[-1]
    for k in range(seg):
        A, B = rings[k], rings[k + 1]
        for j in range(len(prof) - 1):
            f = bm.faces.new((A[j], B[j], B[j + 1], A[j + 1]))
            is_tread = j0 <= j < j1 and not (prof[j][2] == 'side' and prof[j + 1][2] == 'side')
            is_tread = prof[j][2] == 'tread' or prof[j + 1][2] == 'tread'
            f.material_index = 0 if is_tread else 1
            f.smooth = True
            for loop in f.loops:
                v = loop.vert
                kk = k if v in A else k + 1
                jj = A.index(v) if v in A else B.index(v)
                if is_tread:
                    # v + 2: o jogo reconhece a banda pela faixa da uv (a textura repete)
                    loop[uv].uv = (kk / seg, 2 + ((acc[jj - j0] / total) if j0 <= jj <= j1 else (0 if jj < j0 else 1)))
                else:
                    # flanco: polar no plano y/z do Blender (= z/y do jogo); lado de dentro espelhado
                    # lado de dentro (x < 0) com u + 2: o jogo inverte o sentido do giro da textura nele
                    s = 1 if v.co.x > 0 else -1
                    loop[uv].uv = (0.5 + s * v.co.y / (2 * R) + (0 if s > 0 else 2), 0.5 + v.co.z / (2 * R))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)  # a uv é por canto: a costura continua certa
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)  # normais para fora (o jogo descarta o verso)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M_TREAD)
    me.materials.append(M_SIDE)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def export():
    tf = tyre('Tyre_F', 0.365)
    tr = tyre('Tyre_R', 0.405)
    tr.location.x = 1.0
    lf = tyre('Tyre_F_lod', 0.365, 32, True); lf.location.x = 2.0
    lr = tyre('Tyre_R_lod', 0.405, 32, True); lr.location.x = 3.0
    path = os.path.join(OUT, 'tyres.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_normals=True, export_texcoords=True)
    for o in (tr, lf, lr): o.location.x = 0
    print('ok', path, [len(o.data.polygons) * 2 for o in (tf, tr, lf, lr)], 'triângulos')
    return tf, tr


# ------------------------------------------------------------------ prancha de conferência (Cycles)
def textured(base, comp, kind):
    """Materiais com as texturas do composto, iguais às do jogo."""
    mt = base['tread'].copy(); ms = base['sidewall'].copy()
    for m, img, nor in ((ms, f'side_{comp}.webp', None), (mt, None, f'tread_{kind}_nor.png')):
        nt = m.node_tree; b = nt.nodes['Principled BSDF']
        if img:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, img))
            nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if nor:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, nor))
            t.image.colorspace_settings.name = 'Non-Color'
            mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord')
            nt.links.new(tc.outputs['UV'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
            nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.6
            nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    return mt, ms


def rim(hw):
    """Aro + tampa lisa (como no carro do jogo) para a prancha."""
    bm = bmesh.new()
    prof = [(R_BEAD, -hw + 0.01), (R_BEAD, hw - 0.01), (0.215, hw - 0.012), (0.12, hw * 0.6)]
    cover = [(0.0, hw + 0.002), (0.12, hw - 0.006), (0.215, hw - 0.002), (0.229, hw - 0.008)]
    for pr in (prof, cover):
        rings = [[bm.verts.new(Vector((x, math.cos(a) * r, math.sin(a) * r))) for r, x in pr] for a in (k / 64 * math.tau for k in range(64))]
        for k in range(64):
            A, B = rings[k], rings[(k + 1) % 64]
            for j in range(len(pr) - 1):
                f = bm.faces.new((A[j], B[j], B[j + 1], A[j + 1])); f.smooth = True
    me = bpy.data.meshes.new('rim'); bm.to_mesh(me); bm.free()
    m = bpy.data.materials.new('rim'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.05, 0.05, 0.055, 1); b.inputs['Metallic'].default_value = 0.7; b.inputs['Roughness'].default_value = 0.3
    me.materials.append(m)
    ob = bpy.data.objects.new('rim', me); bpy.context.scene.collection.objects.link(ob)
    return ob


def render(path):
    base_t, base_s = M_TREAD, M_SIDE
    comps = [('soft', 'slick'), ('mid', 'slick'), ('hard', 'slick'), ('inter', 'inter'), ('wet', 'wet')]
    for i, (c, kind) in enumerate(comps):
        t = tyre(f'T_{c}', 0.405)
        mt, ms = textured({'tread': base_t, 'sidewall': base_s}, c, kind)
        t.data = t.data.copy(); t.data.materials[0] = mt; t.data.materials[1] = ms
        r = rim(0.405 / 2)
        for o in (t, r):
            o.location = ((i - 2) * 0.86, 0, R)
            o.rotation_euler = (0, 0, math.radians(-62))  # flanco de fora virado para a câmera
    sc = bpy.context.scene
    # chão e luz de estúdio
    bpy.ops.mesh.primitive_plane_add(size=30)
    fl = bpy.context.object; fm = bpy.data.materials.new('floor'); fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.08, 0.085, 0.09, 1)
    fm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.45
    fl.data.materials.append(fm)
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.35
    sc.world = w
    for loc, e, s in (((-3, -4, 5), 900, 4), ((4, -2, 3), 450, 3), ((0, 5, 4), 500, 5)):
        bpy.ops.object.light_add(type='AREA', location=loc); L = bpy.context.object
        L.data.energy = e; L.data.size = s
        L.rotation_euler = (Vector((0, 0, 0.4)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam)
    cam.location = (0.0, -6.2, 1.5); cam.data.lens = 50
    cam.rotation_euler = (Vector((0, 0, 0.36)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 2000, 720
    sc.view_settings.view_transform = 'AgX'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('render', path)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    if '--render' in argv:
        render(argv[argv.index('--render') + 1])
    else:
        export()
