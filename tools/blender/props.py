"""
Objetos de cenário dos circuitos (Blender → public/models/props.glb).
Rodar: blender -b -P tools/blender/props.py -- <pasta_saida>
Cada objeto raiz tem origem no chão (centro da base) e é instanciado pelo jogo (src/game/Scenery.ts).
Materiais por nome; o jogo troca pelos dele (cores por instância, janelas acesas à noite).
"""
import bpy, bmesh, sys, math, random
from mathutils import Vector, Matrix

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, color, metal=0.0, rough=0.6, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 3
    return m

M = {
    'trunk': mat('palm_trunk', (0.33, 0.25, 0.17), 0, 0.9),
    'leaf': mat('palm_leaf', (0.13, 0.32, 0.08), 0, 0.7),
    'pine': mat('pine_leaf', (0.07, 0.2, 0.08), 0, 0.85),
    'bark': mat('bark', (0.22, 0.15, 0.1), 0, 0.95),
    'wall': mat('wall', (0.86, 0.66, 0.38), 0, 0.85),
    'trim': mat('trim', (0.95, 0.92, 0.85), 0, 0.7),
    'roof': mat('roof', (0.62, 0.27, 0.15), 0, 0.8),
    'window': mat('window', (0.05, 0.07, 0.09), 0.3, 0.15),
    'shutter': mat('shutter', (0.15, 0.32, 0.25), 0, 0.6),
    'awning': mat('awning', (0.75, 0.12, 0.1), 0, 0.8),
    'rail': mat('rail', (0.12, 0.12, 0.13), 0.8, 0.4),
    'tower': mat('tower_glass', (0.12, 0.17, 0.22), 0.6, 0.12),
    'fin': mat('tower_fin', (0.55, 0.58, 0.6), 0.8, 0.35),
    'steel': mat('steel', (0.75, 0.77, 0.8), 0.9, 0.3),
    'light': mat('light', (1, 0.95, 0.8), 0, 0.3, emit=(1, 0.9, 0.7)),
    'gondola': mat('gondola', (0.85, 0.88, 0.9), 0.3, 0.3),
    'dome': mat('dome_glass', (0.25, 0.3, 0.32), 0.7, 0.2),
    'stone': mat('limestone', (0.78, 0.64, 0.42), 0, 0.95),
}

def obj_from_bm(name, bm, material):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    return o

def box(name, cx, cy, cz, sx, sy, sz, material):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(cx, cy, cz), verts=bm.verts)
    return obj_from_bm(name, bm, material)

def cyl(name, p0, p1, r0, r1, material, seg=8):
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    rot = d.normalized().to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((p0 + p1) / 2) @ rot, verts=bm.verts)
    return obj_from_bm(name, bm, material)

def join(name, objs, smooth=False):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    if smooth:
        bpy.ops.object.shade_smooth()
    return o

def place(o, x):
    o.location.x = x
    return o

roots = []

# ---------------------------------------------------------------- palmeira (~11 m)
def palm():
    parts = []
    lean = Vector((1.2, 0.3, 0))
    pts = [Vector((0, 0, 0)) + lean * (t * t) + Vector((0, 0, 10.5 * t)) for t in [i / 8 for i in range(9)]]
    for i in range(8):  # tronco em anéis (casca de palmeira)
        parts.append(cyl('trunk', pts[i], pts[i + 1], 0.24 - i * 0.012, 0.23 - i * 0.012, M['trunk'], 10))
        parts.append(cyl('ring', pts[i + 1] - Vector((0, 0, 0.12)), pts[i + 1], 0.27 - i * 0.012, 0.25 - i * 0.012, M['trunk'], 10))
    top = pts[-1]
    for k in range(12):  # folhas: faixa afinando e arqueando para baixo, com folíolos
        a = k / 12 * math.tau + random.uniform(-0.15, 0.15)
        L = random.uniform(4.2, 5.4); droop = random.uniform(0.5, 1.0)
        bm = bmesh.new(); prev = None; n = 10
        for j in range(n + 1):
            t = j / n
            r = L * t; h = 0.8 * t - droop * 3.2 * t * t
            w = 0.9 * math.sin(math.pi * min(1, t * 1.15)) + 0.05
            c = Vector((math.cos(a) * r, math.sin(a) * r, h))
            side = Vector((-math.sin(a), math.cos(a), 0)) * w
            vs = [bm.verts.new(top + c - side + Vector((0, 0, -0.25 * w))), bm.verts.new(top + c), bm.verts.new(top + c + side + Vector((0, 0, -0.25 * w)))]
            if prev:
                bm.faces.new((prev[0], vs[0], vs[1], prev[1])); bm.faces.new((prev[1], vs[1], vs[2], prev[2]))
            prev = vs
        parts.append(obj_from_bm('leaf', bm, M['leaf']))
    for k in range(6):  # cocos
        a = k / 6 * math.tau
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.16)
        bmesh.ops.translate(bm, vec=top + Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, -0.35)), verts=bm.verts)
        parts.append(obj_from_bm('coco', bm, M['bark']))
    return join('Palm', parts)

# ---------------------------------------------------------------- pinheiro (~14 m)
def pine():
    parts = [cyl('trunk', (0, 0, 0), (0, 0, 4), 0.35, 0.25, M['bark'], 8)]
    for i in range(5):
        z = 2.5 + i * 2.2; r = 3.6 - i * 0.62
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=r, radius2=0.05, depth=3.6)
        for v in bm.verts:  # galhos irregulares
            if v.co.z < 0: v.co.x *= random.uniform(0.85, 1.12); v.co.y *= random.uniform(0.85, 1.12); v.co.z += random.uniform(-0.25, 0.1)
        bmesh.ops.translate(bm, vec=(0, 0, z + 1.8), verts=bm.verts)
        parts.append(obj_from_bm('tier', bm, M['pine']))
    return join('Pine', parts)

# ---------------------------------------------------------------- prédio mediterrâneo (16 × 12 × 19 m)
def building():
    W, D, floors, fh = 16, 12, 6, 3.1
    H = floors * fh
    parts = [box('body', 0, 0, H / 2, W, D, H, M['wall'])]
    parts.append(box('cornice', 0, 0, H + 0.2, W + 0.6, D + 0.6, 0.4, M['trim']))
    parts.append(box('base', 0, 0, 0.5, W + 0.1, D + 0.1, 1.0, M['trim']))
    # telhado de quatro águas em telha
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in [(-W / 2 - 0.4, -D / 2 - 0.4, H + 0.4), (W / 2 + 0.4, -D / 2 - 0.4, H + 0.4), (W / 2 + 0.4, D / 2 + 0.4, H + 0.4), (-W / 2 - 0.4, D / 2 + 0.4, H + 0.4),
                                       (-W / 2 + D / 2, 0, H + 3.2), (W / 2 - D / 2, 0, H + 3.2)]]
    for f in [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)]: bm.faces.new([vs[i] for i in f])
    parts.append(obj_from_bm('roof', bm, M['roof']))
    for face, (ax, length, depth) in {'front': ('x', W, -D / 2), 'back': ('x', W, D / 2), 'left': ('y', D, -W / 2), 'right': ('y', D, W / 2)}.items():
        cols = int(length // 3.2)
        for f in range(floors):
            z = f * fh + 1.0 + (0.4 if f == 0 else 0)
            for c in range(cols):
                u = -length / 2 + (c + 0.5) * length / cols
                sgn = 1 if depth > 0 else -1
                if ax == 'x':
                    parts.append(box('win', u, depth + sgn * 0.03, z + 0.85, 1.1, 0.08, 1.7, M['window']))
                    parts.append(box('trimw', u, depth + sgn * 0.06, z + 1.78, 1.4, 0.12, 0.14, M['trim']))
                    if f > 0:
                        for s in (-1, 1): parts.append(box('sh', u + s * 0.82, depth + sgn * 0.07, z + 0.85, 0.5, 0.06, 1.7, M['shutter']))
                    if f > 0 and face == 'front' and c % 2 == 0:  # varandas
                        parts.append(box('balc', u, depth + sgn * 0.6, z - 0.05, 2.4, 1.2, 0.15, M['trim']))
                        parts.append(box('rail', u, depth + sgn * 1.17, z + 0.45, 2.4, 0.05, 0.9, M['rail']))
                    if f == 0 and face == 'front':
                        parts.append(box('awn', u, depth + sgn * 0.9, z + 2.1, 2.6, 1.8, 0.08, M['awning']))
                else:
                    parts.append(box('win', depth + sgn * 0.03, u, z + 0.85, 0.08, 1.1, 1.7, M['window']))
                    parts.append(box('trimw', depth + sgn * 0.06, u, z + 1.78, 0.12, 1.4, 0.14, M['trim']))
    return join('BuildingMed', parts)

# ---------------------------------------------------------------- arranha-céu de vidro (28 × 28 × 120 m)
def tower():
    S, H = 28, 120
    parts = [box('glass', 0, 0, H / 2, S, S, H, M['tower'])]
    for k in range(-6, 7):  # brises verticais
        x = k * S / 13
        for y in (-S / 2 - 0.25, S / 2 + 0.25): parts.append(box('fin', x, y, H / 2, 0.35, 0.5, H, M['fin']))
        for xx in (-S / 2 - 0.25, S / 2 + 0.25): parts.append(box('fin', xx, x, H / 2, 0.5, 0.35, H, M['fin']))
    for z in range(0, H, 12): parts.append(box('band', 0, 0, z + 0.3, S + 0.8, S + 0.8, 0.6, M['fin']))
    parts.append(box('crown', 0, 0, H + 3, S * 0.6, S * 0.6, 6, M['fin']))
    parts.append(cyl('mast', (0, 0, H + 6), (0, 0, H + 26), 0.5, 0.15, M['steel'], 8))
    parts.append(box('beacon', 0, 0, H + 26.3, 0.8, 0.8, 0.6, M['light']))
    return join('Tower', parts)

# ---------------------------------------------------------------- roda-gigante (Ø 90 m)
def ferris():
    R, hub = 45, 52
    parts = []
    for ring_y in (-3, 3):
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, segments=72, radius=R)
        ring = obj_from_bm('ring', bm, M['steel'])
        ring.rotation_euler = (math.pi / 2, 0, 0); ring.location = (0, ring_y, hub)
        bpy.context.view_layer.objects.active = ring
        mod = ring.modifiers.new('sk', 'SKIN')
        bpy.ops.object.select_all(action='DESELECT'); ring.select_set(True)
        for v in ring.data.skin_vertices[0].data: v.radius = (0.45, 0.45)
        bpy.ops.object.modifier_apply(modifier='sk')
        parts.append(ring)
    n = 32
    for k in range(n):
        a = k / n * math.tau
        p = Vector((math.cos(a) * R, 0, hub + math.sin(a) * R))
        for y in (-3, 3): parts.append(cyl('spoke', (0, y * 0.3, hub), (p.x, y, p.z), 0.12, 0.1, M['steel'], 6))
        parts.append(cyl('axle', (p.x, -3, p.z), (p.x, 3, p.z), 0.15, 0.15, M['steel'], 6))
        parts.append(box('gond', p.x, 0, p.z - 2.4, 2.6, 2.2, 2.6, M['gondola']))
        parts.append(box('lamp', p.x * 1.02, 3.4, hub + (p.z - hub) * 1.02, 0.6, 0.3, 0.6, M['light']))
    parts.append(cyl('hub', (0, -5, hub), (0, 5, hub), 2.2, 2.2, M['steel'], 16))
    for y in (-6, 6):
        for s in (-1, 1): parts.append(cyl('leg', (s * 26, y * 1.6, 0), (0, y, hub), 1.0, 0.7, M['steel'], 8))
    parts.append(box('station', 0, 0, 2, 30, 14, 4, M['trim']))
    return join('FerrisWheel', parts)

# ---------------------------------------------------------------- cúpula de vidro (Ø 80 m)
def dome():
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.01], context='VERTS')
    bmesh.ops.scale(bm, vec=(40, 34, 24), verts=bm.verts)
    shell = obj_from_bm('shell', bm, M['dome'])
    parts = [shell]
    for k in range(16):  # nervuras
        a = k / 16 * math.tau; prev = None
        for j in range(9):
            t = j / 8 * math.pi / 2
            p = Vector((math.cos(a) * math.cos(t) * 40.3, math.sin(a) * math.cos(t) * 34.3, math.sin(t) * 24.3))
            if prev: parts.append(cyl('rib', prev, p, 0.35, 0.35, M['fin'], 6))
            prev = p
    parts.append(box('base', 0, 0, 1.5, 84, 72, 3, M['trim']))
    return join('Dome', parts)

# ---------------------------------------------------------------- pirâmide de pedra (base 140 m, 88 m)
def pyramid():
    bm = bmesh.new()
    B, H, steps = 70, 88, 44
    # degraus de blocos (silhueta serrilhada vista de perto) com topo levemente erodido
    for i in range(steps):
        z0 = i * H / steps; s = B * (1 - i / steps)
        g = bmesh.ops.create_cube(bm, size=1)
        vs = g['verts']
        bmesh.ops.scale(bm, vec=(2 * s, 2 * s, H / steps), verts=vs)
        bmesh.ops.translate(bm, vec=(0, 0, z0 + H / steps / 2), verts=vs)
    for v in bm.verts:
        if v.co.z > H * 0.9: v.co.x *= 0.96; v.co.y *= 0.96; v.co.z -= random.uniform(0, 1.2)
    return obj_from_bm('Pyramid', bm, M['stone'])

for fn in (palm, pine, building, tower, ferris, dome, pyramid):
    o = fn(); roots.append(o)

# espalha para o arquivo .blend ficar legível (o jogo usa a origem de cada um)
x = 0
for o in roots:
    print(o.name, len(o.data.polygons), 'faces')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=f'{out}/props.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
bpy.ops.wm.save_as_mainfile(filepath=f'{out}/props.blend')
print('PROPS OK')
