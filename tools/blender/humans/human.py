"""
Humano base dos pilotos e mecânicos, montado a partir dos dados CC0 do MakeHuman
(assets-src/makehuman: malha base, alvos de forma, esqueleto "game_engine" e pesos).

Só lê dados (OBJ, alvos .target.gz e JSON); nenhum código do MakeHuman/MPFB roda aqui.
Coordenadas: o MakeHuman usa Y para cima em decímetros; o Blender, Z para cima em metros:
  blender = (x, -z, y) * 0.1   (frente do corpo = -Y no Blender = +Z no jogo)
"""
import bpy, bmesh, gzip, json, math, os
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MH = os.path.join(ROOT, 'assets-src', 'makehuman')


# ------------------------------------------------------------------ leitura dos dados
def load_obj():
    V, UV, F = [], [], []
    group = 'body'
    with open(os.path.join(MH, 'base.obj')) as fh:
        for line in fh:
            if line.startswith('v '):
                V.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('vt '):
                UV.append([float(x) for x in line.split()[1:3]])
            elif line.startswith('g '):
                group = line.split()[1]
            elif line.startswith('f '):
                p = [q.split('/') for q in line.split()[1:]]
                F.append(([int(a[0]) - 1 for a in p], [int(a[1]) - 1 for a in p], group))
    return np.array(V, dtype=np.float64), np.array(UV, dtype=np.float64), F


def load_target(rel):
    d = {}
    with gzip.open(os.path.join(MH, 'targets', rel), 'rt') as fh:
        for line in fh:
            s = line.split()
            if len(s) == 4 and not line.startswith('#'):
                d[int(s[0])] = (float(s[1]), float(s[2]), float(s[3]))
    idx = np.fromiter(d.keys(), dtype=np.int64)
    dv = np.array(list(d.values()), dtype=np.float64)
    return idx, dv


def target_delta(rel, n):
    idx, dv = load_target(rel)
    out = np.zeros((n, 3))
    if len(idx):
        out[idx] = dv
    return out


def mh_to_blender(a):
    """(N,3) MakeHuman → Blender."""
    return np.stack([a[:, 0], -a[:, 2], a[:, 1]], axis=1) * 0.1


def vgroups():
    g = json.load(open(os.path.join(MH, 'basemesh_vertex_groups.json')))
    out = {}
    for k, ranges in g.items():
        ids = []
        for a, b in ranges:
            ids.extend(range(a, b + 1))
        out[k] = np.array(ids, dtype=np.int64)
    return out


MACRO = 'macrodetails/'
EXPR = 'expression/units/caucasian/'

# Corpo de atleta: homem jovem, um pouco mais musculoso e magro que a média, proporções ideais.
BODY_MIX = [
    (MACRO + 'caucasian-male-young.target.gz', 1.0),
    (MACRO + 'universal-male-young-averagemuscle-averageweight.target.gz', 0.55),
    (MACRO + 'universal-male-young-maxmuscle-averageweight.target.gz', 0.20),
    (MACRO + 'universal-male-young-averagemuscle-minweight.target.gz', 0.15),
    (MACRO + 'universal-male-young-maxmuscle-minweight.target.gz', 0.10),
    (MACRO + 'proportions/male-young-averagemuscle-averageweight-idealproportions.target.gz', 0.8),
]

# Formas extras (morph targets no jogo): rostos de origens diferentes e expressões.
MORPHS = {
    'african': [(MACRO + 'african-male-young.target.gz', 1.0), (MACRO + 'caucasian-male-young.target.gz', -1.0)],
    'asian': [(MACRO + 'asian-male-young.target.gz', 1.0), (MACRO + 'caucasian-male-young.target.gz', -1.0)],
    'blink': [(EXPR + 'eye-left-closure.target.gz', 1.0), (EXPR + 'eye-right-closure.target.gz', 1.0)],
    'smile': [(EXPR + 'mouth-corner-puller.target.gz', 0.9), (EXPR + 'mouth-elevation.target.gz', 0.25)],
    'shout': [(EXPR + 'mouth-open.target.gz', 1.0), (EXPR + 'mouth-retraction.target.gz', 0.4)],
    'brows': [(EXPR + 'eyebrows-left-up.target.gz', 0.8), (EXPR + 'eyebrows-right-up.target.gz', 0.8),
              (EXPR + 'eyebrows-left-inner-up.target.gz', 0.3), (EXPR + 'eyebrows-right-inner-up.target.gz', 0.3)],
}

KEEP_GROUPS = ('body', 'helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue')


class HumanData:
    """Malha base com o corpo de atleta aplicado, em coordenadas do Blender (antes de recortar)."""

    def __init__(self):
        V, UV, F = load_obj()
        self.n = len(V)
        mix = V.copy()
        for rel, w in BODY_MIX:
            mix += target_delta(rel, self.n) * w
        self.mh = mix
        self.co = mh_to_blender(mix)
        self.uv = UV
        self.faces = F
        self.groups = vgroups()
        ground = self.co[self.groups['joint-ground']].mean(0)
        # pés no chão: o ponto mais baixo da sola em z = 0, centro no meio dos pés
        body = self.co[self.groups['body']]
        self.offset = np.array([ground[0], ground[1], body[:, 2].min()])
        self.co -= self.offset
        self.morphs = {}
        for name, parts in MORPHS.items():
            d = np.zeros((self.n, 3))
            for rel, w in parts:
                d += target_delta(rel, self.n) * w
            self.morphs[name] = mh_to_blender(d)
        # origens: só o rosto/crânio muda (o alvo inteiro mexe na altura e o esqueleto não acompanharia)
        nz = self.co[self.groups['joint-neck'], 2].mean(); hz = self.co[self.groups['joint-head'], 2].mean()
        t = np.clip((self.co[:, 2] - nz) / max(hz - nz, 1e-3), 0, 1)
        mask = (t * t * (3 - 2 * t))[:, None]
        for name in ('african', 'asian'):
            d = self.morphs[name]
            self.morphs[name] = (d - d[self.groups['joint-head']].mean(0)) * mask

    def joint(self, name):
        return Vector(self.co[self.groups[name]].mean(0))


# ------------------------------------------------------------------ pesos e regiões
def load_weights():
    w = json.load(open(os.path.join(MH, 'weights.game_engine.json')))['weights']
    return w


def build_mesh(hd, name='Human'):
    """Cria a malha recortada (corpo + dentes + cílios) com UV. Retorna (obj, old→new)."""
    keep_faces = [f for f in hd.faces if f[2] in KEEP_GROUPS]
    used = sorted({v for f in keep_faces for v in f[0]})
    remap = -np.ones(hd.n, dtype=np.int64)
    remap[used] = np.arange(len(used))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(hd.co[i]) for i in used], [], [[int(remap[v]) for v in f[0]] for f in keep_faces])
    uvl = me.uv_layers.new(name='UVMap')
    loop_uv = []
    for f in keep_faces:
        loop_uv.extend(hd.uv[t] for t in f[1])
    uvl.data.foreach_set('uv', np.array(loop_uv, dtype=np.float32).ravel())
    # material por grupo: 0 corpo, 1 dentes/língua, 2 cílios
    kind = []
    for f in keep_faces:
        g = f[2]
        kind.append(0 if g == 'body' else 1 if 'teeth' in g or 'tongue' in g else 2)
    me.polygons.foreach_set('material_index', kind)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    for p in me.polygons:
        p.use_smooth = True
    return o, remap, used


def build_armature(hd, name='Rig'):
    rig = json.load(open(os.path.join(MH, 'rig.game_engine.json')))
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')

    def pos(spec):
        if spec['strategy'] == 'CUBE':
            return hd.joint(spec['cube_name'])
        if spec['strategy'] == 'MEAN':
            return Vector(hd.co[spec['vertex_indices']].mean(0))
        return Vector(hd.co[spec['vertex_index']])

    for bname, b in rig.items():
        eb = arm.edit_bones.new(bname)
        eb.head = pos(b['head'])
        eb.tail = pos(b['tail'])
        if (eb.tail - eb.head).length < 1e-4:
            eb.tail = eb.head + Vector((0, 0, 0.05))
        eb.roll = b.get('roll', 0)
    # a raiz do MakeHuman aponta para baixo; no jogo ela fica no chão apontando para a frente
    root = arm.edit_bones['Root']
    root.head = Vector((0, 0, 0)); root.tail = Vector((0, -0.25, 0)); root.roll = 0
    for bname, b in rig.items():
        if b['parent']:
            eb = arm.edit_bones[bname]
            eb.parent = arm.edit_bones[b['parent']]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def skin(mesh_ob, rig_ob, remap):
    W = load_weights()
    for bname, pairs in W.items():
        vg = mesh_ob.vertex_groups.new(name=bname)
        by_w = {}
        for vi, w in pairs:
            ni = int(remap[vi])
            if ni >= 0:
                by_w.setdefault(round(w, 4), []).append(ni)
        for w, ids in by_w.items():
            vg.add(ids, w, 'REPLACE')
    mod = mesh_ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig_ob
    mesh_ob.parent = rig_ob


def dominant_bones(mesh_ob):
    """Para cada vértice, o osso de maior peso."""
    names = [g.name for g in mesh_ob.vertex_groups]
    out = []
    for v in mesh_ob.data.vertices:
        best, bw = None, -1
        for g in v.groups:
            if g.weight > bw:
                best, bw = names[g.group], g.weight
        out.append(best or 'Root')
    return out


def add_shape_keys(mesh_ob, hd, used, names=None):
    me = mesh_ob.data
    if not me.shape_keys:
        mesh_ob.shape_key_add(name='Basis', from_mix=False)
    base = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.shape_keys.key_blocks['Basis'].data.foreach_get('co', base)
    base = base.reshape(-1, 3)
    for name in (names or hd.morphs.keys()):
        kb = mesh_ob.shape_key_add(name=name, from_mix=False)
        d = hd.morphs[name][used]
        kb.data.foreach_set('co', (base + d).astype(np.float32).ravel())
        kb.value = 0.0


def add_prop_bones(rig_ob, props):
    """Ossos soltos (filhos da raiz) que carregam capacete, troféu e garrafa nas animações.
    props: nome → centro (Vector) em repouso. Eixos alinhados ao mundo (osso apontando +Y)."""
    bpy.context.view_layer.objects.active = rig_ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig_ob.data.edit_bones
    for name, c in props.items():
        b = eb.new(name)
        b.head = Vector(c); b.tail = Vector(c) + Vector((0, 0.1, 0)); b.roll = 0
        b.parent = eb['Root']
    bpy.ops.object.mode_set(mode='OBJECT')
    return {n: rig_ob.data.bones[n].matrix_local.copy() for n in props}
