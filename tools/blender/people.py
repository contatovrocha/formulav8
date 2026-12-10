"""
Pilotos de macacão para o pódio e a tela de piloto (Blender → public/models/people.glb).
Rodar: blender -b -P tools/blender/people.py -- <pasta_saida>

Corpo modelado com um esqueleto de vértices + modificador Skin (volume orgânico) + subdivisão:
macacão de corrida (cor da equipe por instância), faixas laterais, luvas, sapatilhas, boné,
rosto com nariz, orelhas, olhos e cabelo. Poses:
  Driver_Stand   em pé, braços relaxados (tela de piloto, mecânicos)
  Driver_Trophy  braços erguidos segurando o troféu (vencedor no pódio)
  Driver_Spray   segurando a garrafa à frente, estourando o espumante
  Driver_Wave    um braço acenando para a torcida
  Trophy, Bottle objetos soltos (o jogo posiciona nas mãos)
Origem de cada piloto no chão, entre os pés; altura ~1,76 m; frente = -Y no Blender (+Z no jogo).
"""
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, color, metal=0.0, rough=0.6):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    return m

M = {
    'suit': mat('suit', (0.07, 0.1, 0.2), 0.0, 0.55),
    'trim': mat('suit_trim', (1.0, 0.75, 0.0), 0.0, 0.5),
    'skin': mat('skin', (0.78, 0.55, 0.42), 0.0, 0.55),
    'hair': mat('hair', (0.08, 0.06, 0.05), 0.0, 0.8),
    'glove': mat('glove', (0.06, 0.06, 0.07), 0.0, 0.7),
    'boot': mat('boot', (0.05, 0.05, 0.06), 0.1, 0.45),
    'cap': mat('cap', (0.07, 0.1, 0.2), 0.0, 0.6),
    'eye': mat('eye', (0.05, 0.035, 0.025), 0.0, 0.15),
    'eyew': mat('eye_white', (0.85, 0.83, 0.8), 0.0, 0.2),
    'hans': mat('hans', (0.03, 0.03, 0.035), 0.3, 0.35),
    'visor': mat('helmet_visor', (0.02, 0.025, 0.035), 0.6, 0.08),
    'lip': mat('lip', (0.55, 0.3, 0.27), 0.0, 0.5),
    'gold': mat('trophy_gold', (1.0, 0.76, 0.3), 1.0, 0.18),
    'marble': mat('trophy_base', (0.08, 0.08, 0.09), 0.2, 0.3),
    'glass': mat('bottle_glass', (0.05, 0.22, 0.1), 0.2, 0.08),
    'foil': mat('bottle_foil', (0.95, 0.75, 0.25), 0.9, 0.3),
}

def link(name, me, material):
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.data.materials.append(material); return o

def skin_body(name, joints, edges, radii, material, subsurf=2):
    """Esqueleto de vértices → volume com Skin + subdivisão."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([Vector(j) for j in joints], edges, [])
    o = link(name, me, material)
    bpy.context.view_layer.objects.active = o
    o.modifiers.new('skin', 'SKIN')
    for v, r in zip(o.data.skin_vertices[0].data, radii):
        v.radius = r
    o.data.skin_vertices[0].data[0].use_root = True
    s = o.modifiers.new('sub', 'SUBSURF'); s.levels = subsurf; s.render_levels = subsurf
    apply(o)
    bpy.ops.object.shade_smooth()
    return o

def apply(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def sphere(name, c, r, material, scale=(1, 1, 1), seg=16):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2 + 2, radius=r)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts); bmesh.ops.translate(bm, vec=c, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(name, me, material); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.shade_smooth(); return o

def lathe(name, prof, material, seg=32, at=(0, 0, 0)):
    bm = bmesh.new(); rings = []
    for r, z in prof:
        rings.append([bm.verts.new((at[0] + r * math.cos(a), at[1] + r * math.sin(a), at[2] + z)) for a in [i / seg * math.tau for i in range(seg)]])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg): bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(name, me, material); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.shade_smooth(); return o

def join(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name; return o

# ------------------------------------------------------------------ corpo em uma pose
def driver(name, arm_l, arm_r, x_off=0.0, grip=(0.0, 0.0), bend=(0, -1, 0.35), helmet=False):
    """arm_* = (lateral, frontal, cotovelo) em graus; lateral 0 = braço caído, 180 = erguido.
    grip = fechamento dos dedos de cada mão (0 relaxado, 1 punho fechado em volta de um objeto)."""
    J = []; E = []; R = []; TAG = []
    tag = ['body']
    BULK = {'body': (1.08, 1.12), 'leg': (1.2, 1.18), 'arm': (1.16, 1.16), 'hand': (1.0, 1.0), 'foot': (1.08, 1.15)}
    def add(p, r, parent=None):
        k = BULK[tag[0]]; r = (r[0] * k[0], r[1] * k[1])  # macacão de corrida folgado (Nomex), não colado no corpo
        J.append(tuple(p)); R.append(r); TAG.append(tag[0])
        if parent is not None: E.append((parent, len(J) - 1))
        return len(J) - 1
    # tronco (raios x = largura, y = profundidade)
    pelvis = add((0, 0.005, 0.95), (0.155, 0.115))
    waist = add((0, 0.0, 1.08), (0.135, 0.1), pelvis)
    ribs = add((0, -0.005, 1.22), (0.155, 0.11), waist)
    chest = add((0, -0.01, 1.33), (0.175, 0.115), ribs)
    yoke = add((0, 0.0, 1.43), (0.15, 0.095), chest)
    neck = add((0, 0.008, 1.53), (0.058, 0.06), yoke)
    neck2 = add((0, 0.004, 1.585), (0.052, 0.055), neck)
    # pernas: quadril → coxa → joelho → panturrilha → tornozelo → calcanhar / ponta da sapatilha
    ankles = []
    for s in (1, -1):
        tag[0] = 'leg'
        hp = add((s * 0.095, 0.0, 0.88), (0.088, 0.09), pelvis)
        th = add((s * 0.1, -0.005, 0.7), (0.074, 0.078), hp)
        kn = add((s * 0.1, -0.012, 0.5), (0.052, 0.055), th)
        ca = add((s * 0.1, 0.006, 0.34), (0.054, 0.058), kn)
        an = add((s * 0.1, 0.012, 0.1), (0.036, 0.038), ca)
        tag[0] = 'foot'
        add((s * 0.1, 0.045, 0.045), (0.04, 0.036), an)          # calcanhar
        ball = add((s * 0.102, -0.09, 0.035), (0.045, 0.03), an)   # peito do pé
        add((s * 0.104, -0.15, 0.03), (0.035, 0.024), ball)        # ponta
        ankles.append(an)
    # braços com bíceps/antebraço e mão com dedos
    hands = []
    bends = bend if isinstance(bend[0], (tuple, list)) else (bend, bend)
    for s, (lat, fr, el), g, bd in ((1, arm_l, grip[0], bends[0]), (-1, arm_r, grip[1], bends[1])):
        tag[0] = 'arm'
        sh = add((s * 0.2, 0.005, 1.425), (0.066, 0.066), yoke)
        la, fa, ea = math.radians(lat), math.radians(fr), math.radians(el)
        up = Vector((s * math.sin(la) * math.cos(fa), -math.sin(fa), -math.cos(la) * math.cos(fa))).normalized()
        o = Vector(J[sh])
        bi = add(o + up * 0.14, (0.05, 0.052), sh)
        elbow = o + up * 0.29
        eb = add(elbow, (0.04, 0.04), bi)
        fore = (up * math.cos(ea) + Vector(bd).normalized() * math.sin(ea)).normalized()
        fm = add(elbow + fore * 0.1, (0.044, 0.04), eb)
        wrist = elbow + fore * 0.255
        tag[0] = 'hand'
        wr = add(wrist, (0.03, 0.024), fm)
        # referencial da mão: palma voltada para o corpo quando o braço está caído
        side = Vector((s, 0, 0)); n = (side - fore * side.dot(fore))
        if n.length < 1e-3: n = Vector((0, -1, 0))
        n = -n.normalized()                        # normal da palma (para dentro)
        across = fore.cross(n).normalized()        # largura da mão
        palm = wrist + fore * 0.055
        pm = add(palm, (0.042, 0.016), wr)
        for k, off in enumerate((-0.027, -0.009, 0.009, 0.027)):
            base = palm + fore * 0.04 + across * off
            b0 = add(base, (0.0095, 0.0095), pm)
            ln = 0.045 - abs(off) * 0.4
            d1 = (fore * math.cos(g * 1.1) + n * math.sin(g * 1.1)).normalized()
            m1 = base + d1 * ln * 0.55
            b1 = add(m1, (0.0088, 0.0088), b0)
            d2 = (fore * math.cos(g * 2.2) + n * math.sin(g * 2.2)).normalized()
            add(m1 + d2 * ln * 0.45, (0.0078, 0.0078), b1)
        tb = palm - fore * 0.012 + across * (0.03 * s if s > 0 else -0.03) + n * 0.012
        t0 = add(tb, (0.011, 0.011), pm)
        add(tb + (fore * 0.6 + n * (0.4 + g * 0.5)).normalized() * 0.04, (0.0095, 0.0095), t0)
        hands.append((wrist, fore, palm + fore * 0.03 + n * 0.035))
        tag[0] = 'body'
    body = skin_body(name, J, E, R, M['suit'], 2)
    # regiões da malha: luvas, sapatilhas, faixas laterais e gola com material próprio
    me = body.data
    mats = [M['suit'], M['glove'], M['boot'], M['trim']]
    me.materials.clear()
    for m_ in mats: me.materials.append(m_)
    from mathutils.kdtree import KDTree
    kd = KDTree(len(J))
    for i, j in enumerate(J): kd.insert(Vector(j), i)
    kd.balance()
    for f in me.polygons:
        c = f.center; nrm = f.normal; idx = 0
        best = None
        for co, i, d in kd.find_n(c, 6):
            sc = d - max(R[i])
            if best is None or sc < best[0]: best = (sc, i)
        t = TAG[best[1]]
        if t == 'hand': idx = 1
        elif t == 'foot' or (t == 'leg' and c.z < 0.12): idx = 2
        elif t in ('leg', 'body') and 0.16 < c.z < 1.4 and abs(nrm.x) > 0.85 and nrm.x * c.x > 0 and abs(c.x) > 0.07: idx = 3
        elif 1.49 < c.z < 1.56 and t == 'body': idx = 3
        elif 1.0 < c.z < 1.05 and t == 'body': idx = 3   # cinta da cintura do macacão
        f.material_index = idx
    parts = [body]
    # cabeça
    hz = 1.69
    if helmet:
        # casco de capacete fechado: perfil girado (topo arredondado, base mais estreita na nuca),
        # queixeira saliente, viseira em faixa com moldura e aerofólio traseiro
        shell = lathe('helmet', [(0.0, hz + 0.155), (0.06, hz + 0.148), (0.105, hz + 0.122), (0.135, hz + 0.075), (0.146, hz + 0.02),
                                 (0.144, hz - 0.035), (0.134, hz - 0.085), (0.118, hz - 0.12), (0.105, hz - 0.135), (0.0, hz - 0.135)], M['cap'], 40, (0, 0.012, 0))
        shell.scale = (0.9, 1.04, 1.0); parts.append(shell)
        parts.append(sphere('chinbar', (0, -0.075, hz - 0.075), 0.085, M['cap'], (1.05, 0.75, 0.62), 28))
        visor = sphere('visor', (0, -0.064, hz + 0.02), 0.124, M['visor'], (1.0, 0.82, 0.48), 36)
        parts.append(visor)
        parts.append(sphere('visor_rim', (0, -0.06, hz + 0.066), 0.12, M['hans'], (1.0, 0.8, 0.07), 32))
        parts.append(sphere('helmet_spoiler', (0, 0.115, hz + 0.105), 0.07, M['cap'], (1.1, 0.45, 0.16), 20))
        # colar HANS sobre os ombros (carbono) e cinta do pescoço
        hans = lathe('hans', [(0.08, 1.45), (0.135, 1.46), (0.142, 1.49), (0.095, 1.535), (0.07, 1.55)], M['hans'], 32)
        hans.scale = (1.0, 0.8, 1.0); parts.append(hans)
        parts.append(sphere('helmet_stripe', (0, 0.0, hz + 0.075), 0.12, M['trim'], (0.36, 1.12, 0.62), 24))
    else:
        parts.append(sphere('head', (0, 0.005, hz), 0.1, M['skin'], (0.86, 1.0, 1.12), 28))
        parts.append(sphere('jaw', (0, -0.022, hz - 0.062), 0.07, M['skin'], (0.92, 0.95, 0.72), 20))
        parts.append(sphere('chin', (0, -0.068, hz - 0.098), 0.024, M['skin'], (1.2, 0.8, 0.85)))
        parts.append(sphere('nose', (0, -0.095, hz - 0.012), 0.014, M['skin'], (0.75, 1.25, 1.6)))
        for s in (1, -1):
            parts.append(sphere('ear', (s * 0.088, 0.008, hz - 0.005), 0.024, M['skin'], (0.38, 0.75, 1.25)))
            parts.append(sphere('eyewhite', (s * 0.033, -0.08, hz + 0.018), 0.012, M['eyew']))
            parts.append(sphere('iris', (s * 0.033, -0.0915, hz + 0.018), 0.006, M['eye']))
            parts.append(sphere('brow', (s * 0.034, -0.088, hz + 0.038), 0.015, M['hair'], (1.5, 0.38, 0.3)))
        parts.append(sphere('mouth', (0, -0.083, hz - 0.055), 0.015, M['lip'], (1.4, 0.35, 0.28)))
        parts.append(sphere('hair', (0, 0.018, hz + 0.03), 0.103, M['hair'], (0.92, 1.0, 0.86), 24))
        cap = sphere('cap', (0, 0.006, hz + 0.055), 0.106, M['cap'], (0.95, 1.02, 0.6), 24)
        parts.append(cap)
        bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=20, radius=0.075)
        bmesh.ops.scale(bm, vec=(0.95, 0.85, 1), verts=bm.verts); bmesh.ops.translate(bm, vec=(0, -0.1, hz + 0.055), verts=bm.verts)
        me2 = bpy.data.meshes.new('visor'); bm.to_mesh(me2); bm.free(); visor = link('capvisor', me2, M['cap'])
        sol = visor.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.008
        visor.rotation_euler = (math.radians(-10), 0, 0); parts.append(visor)
    o = join(name, parts)
    o.location.x = x_off
    return o, hands

def trophy():
    t = lathe('Trophy', [(0.06, 0.0), (0.065, 0.06), (0.03, 0.08), (0.018, 0.12), (0.016, 0.2), (0.03, 0.23), (0.06, 0.26), (0.095, 0.33), (0.11, 0.42), (0.105, 0.46), (0.0, 0.46)], M['gold'], 36)
    base = lathe('base', [(0.0, -0.08), (0.075, -0.08), (0.075, 0.0), (0.0, 0.0)], M['marble'], 24)
    handles = []
    for s in (1, -1):
        bm = bmesh.new(); bmesh.ops.create_circle(bm, segments=20, radius=0.05)
        me = bpy.data.meshes.new('h'); bm.to_mesh(me); bm.free(); h = link('handle', me, M['gold'])
        h.rotation_euler = (math.pi / 2, 0, 0); h.location = (s * 0.11, 0, 0.36)
        bpy.context.view_layer.objects.active = h; h.modifiers.new('sk', 'SKIN')
        for v in h.data.skin_vertices[0].data: v.radius = (0.008, 0.008)
        apply(h); handles.append(h)
    return join('Trophy', [t, base] + handles)

def bottle():
    b = lathe('Bottle', [(0.0, 0.0), (0.045, 0.0), (0.047, 0.02), (0.047, 0.2), (0.04, 0.24), (0.018, 0.29), (0.016, 0.33), (0.0, 0.33)], M['glass'], 28)
    foil = lathe('foil', [(0.019, 0.27), (0.0185, 0.34), (0.0, 0.345)], M['foil'], 20)
    label = lathe('label', [(0.0475, 0.07), (0.0475, 0.15)], M['foil'], 28)
    return join('Bottle', [b, foil, label])

def podium():
    """Três degraus redondos e baixos (1º no centro, mais alto), tampo escuro com aro dourado."""
    parts = []
    for x, h in ((0.0, 0.5), (-2.3, 0.32), (2.3, 0.22)):
        parts.append(lathe('drum', [(0.0, 0.0), (0.95, 0.0), (0.95, h - 0.04), (0.93, h), (0.0, h)], M['marble'], 48, (x, 0, 0)))
        parts.append(lathe('rim', [(0.955, h - 0.09), (0.955, h - 0.05)], M['gold'], 48, (x, 0, 0)))
    parts.append(lathe('plinth', [(0.0, 0.0), (3.4, 0.0), (3.4, 0.02), (0.0, 0.02)], M['marble'], 64))
    o = join('Podium', parts); o.scale = (1, 0.62, 1); return o

objs = []
GRIPS = {}
_drv = driver
def driver(name, *a, **k):
    o, hands = _drv(name, *a, **k)
    GRIPS[name] = [h[2] + Vector((o.location.x, 0, 0)) for h in hands]
    return o, hands
objs.append(driver('Driver_Stand', (7, 3, 14), (7, 3, 14), 0.0, (0.35, 0.35))[0])
objs.append(driver('Driver_Trophy', (162, 15, 28), (162, 15, 28), 1.2, (0.9, 0.9))[0])
objs.append(driver('Driver_Spray', (30, 62, 55), (22, 48, 80), 2.4, (0.9, 0.9))[0])
objs.append(driver('Driver_Wave', (7, 3, 14), (150, 10, 50), 3.6, (0.35, 0.1))[0])
objs.append(driver('Driver_Car', (98, 8, 100), (98, 8, 100), 4.8, (1.0, 1.0), (0, -0.25, 1), True)[0])
objs.append(driver('Driver_Arms', (14, 34, 128), (16, 30, 122), 6.0, (1.0, 1.0), ((-1, -0.3, 0.12), (1, -0.45, 0.22)), True)[0])
objs.append(driver('Driver_Fist', (8, 3, 16), (12, 52, 118), 7.2, (0.4, 1.0), ((0, -1, 0.35), (0.25, -0.35, 1)), True)[0])
tr = trophy(); tr.location.x = 8.4; objs.append(tr)
bo = bottle(); bo.location.x = 8.8; objs.append(bo)
pod = podium(); pod.location.x = 12.4; objs.append(pod)
for o in objs:
    print(o.name, len(o.data.polygons), 'faces', 'altura %.2f' % (max((o.matrix_world @ v.co).z for v in o.data.vertices)))
# origem de cada objeto no próprio chão (o jogo ignora o deslocamento em x usado aqui para conferência)
for o in objs:
    bpy.context.scene.cursor.location = (o.location.x, 0, 0)
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
for name, pts in GRIPS.items():
    par = bpy.data.objects[name]
    for side, p in zip(('L', 'R'), pts):
        e = bpy.data.objects.new(f'{name}_Hand{side}', None); bpy.context.collection.objects.link(e)
        e.location = p; e.parent = par; e.matrix_parent_inverse = par.matrix_world.inverted()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=f'{out}/people.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
bpy.ops.wm.save_as_mainfile(filepath=f'{out}/people.blend')
print('PEOPLE OK')
