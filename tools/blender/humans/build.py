"""
Gera public/models/humans/: humans.glb (esqueleto, corpo com morphs, olhos, cabelos, capacete,
boné, troféu, garrafa e todas as animações) + texturas + clips.json.

  python tools/blender/humans/build.py            (módulo bpy instalado; ~5 min)
Variáveis: HUMAN_TEX=2048|1024 (resolução das texturas), CLIPS=idle,talk,... (só alguns clipes).
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector, Matrix
from PIL import Image
import human, dress, anim, clips

OUT = os.path.join(human.ROOT, 'public', 'models', 'humans')
TMP = os.environ.get('HUMAN_TMP', '/tmp/humans_build')
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
hd = human.HumanData()
body, remap, used = human.build_mesh(hd, 'Body')
rig = human.build_armature(hd, 'Rig')
human.skin(body, rig, remap)
dr = dress.Dresser(hd, body, rig)
dr.shape_clothes()
human.add_shape_keys(body, hd, used)  # depois do macacão: os morphs são diferenças sobre a forma vestida

# ---------------- texturas
if os.environ.get('SKIP_TEX') != '1':
    dress.paint_body(dr, TMP, kind='driver')
    dress.paint_body(dr, TMP, kind='mech')
    dress.iris_texture(os.path.join(TMP, 'iris.png'))
    dress.hair_texture(os.path.join(TMP, 'hair.png'))
    for src, dst, q in [('body_albedo.png', 'body_albedo.webp', 88), ('body_normal.png', 'body_normal.webp', 90),
                        ('body_albedo_mech.png', 'body_albedo_mech.webp', 88), ('iris.png', 'iris.webp', 90)]:
        Image.open(os.path.join(TMP, src)).convert('RGB').save(os.path.join(OUT, dst), quality=q, method=6)
    for src, dst in [('body_mask.png', 'body_mask.webp'), ('body_mask_mech.png', 'body_mask_mech.webp'), ('hair.png', 'hair.webp')]:
        Image.open(os.path.join(TMP, src)).save(os.path.join(OUT, dst), lossless=True, exact=True, method=6)

def mat(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    return m

body.data.materials.clear()
for n in ('body', 'teeth'):
    body.data.materials.append(mat(n))

eyes = dress.build_eyes(dr); eyes.data.materials.append(mat('eye')); dress.bind_rigid(eyes, rig)
hairs = []
for st in (0, 1):
    hcount = 1500
    h = dress.build_hair(dr, body, name=f'Hair{st}', count=hcount, style=st, seed=5 + st * 11)
    h.data.materials.append(mat('hair')); dress.bind_rigid(h, rig); hairs.append(h)

def follow_morphs(ob, names=('african', 'asian'), rigid_split=False):
    """Olhos e cabelo acompanham os morphs de origem do rosto (senão afundam no crânio)."""
    from scipy.spatial import cKDTree
    bco = np.empty(len(body.data.vertices) * 3, np.float32)
    body.data.shape_keys.key_blocks['Basis'].data.foreach_get('co', bco); bco = bco.reshape(-1, 3)
    head = dr.region == dress.SKIN
    idx = np.nonzero(head)[0]; tree = cKDTree(bco[idx])
    co = np.empty(len(ob.data.vertices) * 3, np.float32); ob.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    scalp = dr.scalp_mask(bco[idx], soft=0.003) > 0.5
    if rigid_split:  # cada olho anda inteiro, pelo centro
        side = co[:, 0] > 0
        q = np.zeros_like(co)
        for sd in (True, False):
            q[side == sd] = co[side == sd].mean(0)
    else:
        q = co
    dist, nn = tree.query(q, k=8)
    w = 1 / np.maximum(dist, 1e-4) ** 2; w /= w.sum(1, keepdims=True)
    if not ob.data.shape_keys:
        ob.shape_key_add(name='Basis', from_mix=False)
    for n in names:
        d = hd.morphs[n][used][idx]
        kb = ob.shape_key_add(name=n, from_mix=False)
        off = d[scalp].mean(0)[None] if rigid_split == 'all' else (d[nn] * w[..., None]).sum(1)  # 'all': peça inteira (boné) pelo couro cabeludo
        kb.data.foreach_set('co', (co + off).astype(np.float32).ravel())
        kb.value = 0.0

follow_morphs(eyes, rigid_split=True)
for h in hairs: follow_morphs(h)
helmet, spoiler, visor, hc = dress.build_helmet(dr)
helmet.data.materials.append(mat('helmet')); spoiler.data.materials.append(mat('carbon')); visor.data.materials.append(mat('visor'))
cap = dress.build_cap(dr); cap.data.materials.append(mat('cap'))
follow_morphs(cap, rigid_split='all')
dress.bind_rigid(cap, rig)

# troféu e garrafa do arquivo antigo (people.glb), presos aos ossos próprios
bpy.ops.import_scene.gltf(filepath=os.path.join(human.ROOT, 'public', 'models', 'people.glb'))
imported = list(bpy.context.selected_objects)
props_obj = {}
for o in imported:
    if o.name.startswith('Trophy') and o.type == 'MESH' and 'Trophy' not in props_obj:
        props_obj['Trophy'] = o
    if o.name.startswith('Bottle') and o.type == 'MESH' and 'Bottle' not in props_obj:
        props_obj['Bottle'] = o
for o in imported:
    if o not in props_obj.values():
        bpy.data.objects.remove(o, do_unlink=True)
for k, o in props_obj.items():
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
    o.name = k

rest = human.add_prop_bones(rig, {'helmet': Vector(hc), 'trophy': Vector((0, 0, 0)), 'bottle': Vector((0, 0, 0))})
for o in (helmet, spoiler, visor):
    follow_morphs(o, rigid_split='all')
    dress.bind_rigid(o, rig, 'helmet')
if 'Trophy' in props_obj: dress.bind_rigid(props_obj['Trophy'], rig, 'trophy')
if 'Bottle' in props_obj: dress.bind_rigid(props_obj['Bottle'], rig, 'bottle')

# ---------------- LOD do corpo (sem morphs)
lod = body.copy(); lod.data = body.data.copy(); lod.name = 'BodyLOD'; lod.data.name = 'BodyLOD'
bpy.context.collection.objects.link(lod)
bpy.context.view_layer.objects.active = lod
lod.shape_key_clear()
dm = lod.modifiers.new('dec', 'DECIMATE'); dm.ratio = 0.22
lod.modifiers.move(len(lod.modifiers) - 1, 0)
bpy.ops.object.select_all(action='DESELECT'); lod.select_set(True)
bpy.ops.object.modifier_apply(modifier='dec')

# ---------------- animações
props = {'helmet': {'bone': 'head', 'rest': rest['helmet']}, 'trophy': {'bone': None, 'rest': rest['trophy']},
         'bottle': {'bone': None, 'rest': rest['bottle']}}
poser = anim.Poser(rig, props)
want = os.environ.get('CLIPS')
meta = {}
for name, fn in clips.CLIPS.items():
    if want and name not in want.split(','):
        continue
    keys, dur, layers, loop = fn()
    act = anim.bake(poser, name, keys, dur, layers, loop)
    meta[name] = {'duration': dur, 'loop': loop}
    print('clip', name, dur)
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)

with open(os.path.join(OUT, 'clips.json'), 'w') as fh:
    json.dump(meta, fh, indent=1)

# ---------------- exporta
bpy.ops.object.select_all(action='DESELECT')
for o in [rig, body, lod, eyes, helmet, spoiler, visor, cap] + hairs + list(props_obj.values()):
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'humans.glb'), export_format='GLB', use_selection=True,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_optimize_animation_size=True, export_skins=True, export_morph=True, export_morph_normal=False,
    export_yup=True, export_apply=False, export_materials='EXPORT', export_image_format='NONE',
    export_vertex_color='ACTIVE', export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
    export_def_bones=False, export_leaf_bone=False)
print('ok', os.path.getsize(os.path.join(OUT, 'humans.glb')))
if os.environ.get('SAVE_BLEND'):
    bpy.ops.wm.save_as_mainfile(filepath=os.environ['SAVE_BLEND'])
