"""Prévia: dois pilotos (com e sem capacete) renderizados no Cycles.
Rodar: python tools/blender/humans/preview.py <pasta_saida>   (com o módulo bpy instalado)"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector, Matrix
import human, dress

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[-1]
os.makedirs(out, exist_ok=True)
tex_dir = os.path.join(out, 'tex')
bpy.ops.wm.read_factory_settings(use_empty=True)

hd = human.HumanData()

def make_driver(suit, accent, helmet_col, x, helmet=True, morph=None, style=0, iris=(0.28, 0.18, 0.1)):
    body, remap, used = human.build_mesh(hd, 'Body')
    rig = human.build_armature(hd, 'Rig')
    human.skin(body, rig, remap)
    dr = dress.Dresser(hd, body, rig)
    dr.shape_clothes()
    human.add_shape_keys(body, hd, used)
    if not os.path.exists(os.path.join(tex_dir, 'body_albedo.png')) or os.environ.get('REPAINT') == '1':
        os.environ['REPAINT'] = '0'
        dress.paint_body(dr, tex_dir)
        dress.iris_texture(os.path.join(tex_dir, 'iris.png'), color=iris)
        dress.hair_texture(os.path.join(tex_dir, 'hair.png'))
    body.data.materials.append(body_material(suit, accent))
    body.data.materials.append(simple('teeth', (0.85, 0.82, 0.74), 0.35))
    eyes = dress.build_eyes(dr); eyes.data.materials.append(eye_material()); dress.bind_rigid(eyes, rig)
    objs = [body, eyes]
    if helmet:
        h, sp, vo, c = dress.build_helmet(dr)
        h.data.materials.append(helmet_material(helmet_col, accent)); vo.data.materials.append(visor_material())
        sp.data.materials.append(simple('carbon', (0.02, 0.02, 0.022), 0.3))
        for x_ in (h, sp, vo): dress.bind_rigid(x_, rig)
        objs += [h, sp, vo]
    else:
        hair = dress.build_hair(dr, body, style=style); hair.data.materials.append(hair_material())
        dress.bind_rigid(hair, rig); objs.append(hair)
    if morph:
        for k, v in morph.items():
            body.data.shape_keys.key_blocks[k].value = v
    pose_relaxed(rig)
    rig.location.x = x
    return rig, objs

def simple(name, col, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    return m

def img(name, colorspace='sRGB'):
    i = bpy.data.images.load(os.path.join(tex_dir, name), check_existing=True)
    i.colorspace_settings.name = colorspace
    return i

def hex2lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

def body_material(suit, accent):
    m = bpy.data.materials.new('body'); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bsdf = N['Principled BSDF']
    ta = N.new('ShaderNodeTexImage'); ta.image = img('body_albedo.png')
    tm = N.new('ShaderNodeTexImage'); tm.image = img('body_mask.png', 'Non-Color')
    tn = N.new('ShaderNodeTexImage'); tn.image = img('body_normal.png', 'Non-Color')
    sep = N.new('ShaderNodeSeparateColor'); L.new(tm.outputs['Color'], sep.inputs['Color'])
    def rgb(c):
        n = N.new('ShaderNodeRGB'); n.outputs[0].default_value = (*c, 1); return n
    cp, ca, cd = rgb(hex2lin(suit)), rgb(hex2lin(accent)), rgb((0.012, 0.013, 0.016))
    # tecido = cor por máscara (resto branco) × detalhe
    m1 = N.new('ShaderNodeMix'); m1.data_type = 'RGBA'; m1.inputs['A'].default_value = (0.8, 0.8, 0.8, 1)
    L.new(sep.outputs['Red'], m1.inputs['Factor']); L.new(cp.outputs[0], m1.inputs['B'])
    m2 = N.new('ShaderNodeMix'); m2.data_type = 'RGBA'; L.new(m1.outputs['Result'], m2.inputs['A'])
    L.new(sep.outputs['Green'], m2.inputs['Factor']); L.new(ca.outputs[0], m2.inputs['B'])
    m3 = N.new('ShaderNodeMix'); m3.data_type = 'RGBA'; L.new(m2.outputs['Result'], m3.inputs['A'])
    L.new(sep.outputs['Blue'], m3.inputs['Factor']); L.new(cd.outputs[0], m3.inputs['B'])
    mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    L.new(m3.outputs['Result'], mul.inputs['A']); L.new(ta.outputs['Color'], mul.inputs['B'])
    fin = N.new('ShaderNodeMix'); fin.data_type = 'RGBA'
    L.new(mul.outputs['Result'], fin.inputs['A']); L.new(ta.outputs['Color'], fin.inputs['B']); inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; L.new(tm.outputs['Alpha'], inv.inputs[1]); L.new(inv.outputs[0], fin.inputs['Factor'])
    L.new(fin.outputs['Result'], bsdf.inputs['Base Color'])
    rough = N.new('ShaderNodeMapRange'); L.new(tm.outputs['Alpha'], rough.inputs['Value'])
    rough.inputs['To Min'].default_value = 0.82; rough.inputs['To Max'].default_value = 0.45
    L.new(rough.outputs['Result'], bsdf.inputs['Roughness'])
    L.new(tm.outputs['Alpha'], bsdf.inputs['Subsurface Weight'])
    bsdf.inputs['Subsurface Radius'].default_value = (1.0, 0.35, 0.2)
    bsdf.inputs['Subsurface Scale'].default_value = 0.006
    sheen = N.new('ShaderNodeMath'); sheen.operation = 'SUBTRACT'; sheen.inputs[0].default_value = 1
    L.new(tm.outputs['Alpha'], sheen.inputs[1]); L.new(sheen.outputs[0], bsdf.inputs['Sheen Weight'])
    bsdf.inputs['Sheen Roughness'].default_value = 0.4
    sh2 = N.new('ShaderNodeMath'); sh2.operation = 'MULTIPLY'; sh2.inputs[1].default_value = 0.25
    L.new(sheen.outputs[0], sh2.inputs[0]); L.new(sh2.outputs[0], bsdf.inputs['Sheen Weight'])
    nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
    L.new(tn.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m

def eye_material():
    m = bpy.data.materials.new('eye'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img('iris.png')
    m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.05; b.inputs['Coat Weight'].default_value = 1.0
    return m

def hair_material():
    m = bpy.data.materials.new('hair'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img('hair.png')
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    mul.inputs['B'].default_value = (0.045, 0.03, 0.022, 1)
    nt.links.new(t.outputs['Color'], mul.inputs['A']); nt.links.new(mul.outputs['Result'], b.inputs['Base Color'])
    nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.42
    b.inputs['Specular Tint'].default_value = (0.6, 0.45, 0.3, 1)
    m.blend_method = 'HASHED'
    return m

def helmet_material(col, accent):
    m = bpy.data.materials.new('helmet'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'mask'
    sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(at.outputs['Color'], sep.inputs['Color'])
    m1 = nt.nodes.new('ShaderNodeMix'); m1.data_type = 'RGBA'
    m1.inputs['A'].default_value = (*hex2lin(col), 1); m1.inputs['B'].default_value = (*hex2lin(accent), 1)
    nt.links.new(sep.outputs['Green'], m1.inputs['Factor'])
    m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'RGBA'; m2.inputs['B'].default_value = (0.01, 0.01, 0.012, 1)
    nt.links.new(m1.outputs['Result'], m2.inputs['A']); nt.links.new(sep.outputs['Blue'], m2.inputs['Factor'])
    nt.links.new(m2.outputs['Result'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.3; b.inputs['Coat Weight'].default_value = 1.0; b.inputs['Coat Roughness'].default_value = 0.03
    return m

def visor_material():
    m = bpy.data.materials.new('visor'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.01, 0.012, 0.016, 1); b.inputs['Metallic'].default_value = 0.6
    b.inputs['Roughness'].default_value = 0.03; b.inputs['Coat Weight'].default_value = 1
    b.inputs['Thin Film Thickness'].default_value = 420
    return m

def aim(rig, bname, direction, twist=0.0):
    """Gira o osso (no espaço do esqueleto) para apontar na direção dada."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bname]
    M = pb.matrix.copy(); t = M.translation.copy()
    cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
    R = cur.rotation_difference(Vector(direction).normalized()).to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(t) @ R @ Matrix.Translation(-t) @ M
    bpy.context.view_layer.update()

def rot(rig, bname, axis, deg):
    pb = rig.pose.bones[bname]
    bpy.context.view_layer.update()
    M = pb.matrix.copy(); t = M.translation.copy()
    R = Matrix.Rotation(math.radians(deg), 4, Vector(axis))
    pb.matrix = Matrix.Translation(t) @ R @ Matrix.Translation(-t) @ M
    bpy.context.view_layer.update()

def pose_relaxed(rig):
    for s, sg in (('l', 1), ('r', -1)):
        aim(rig, f'upperarm_{s}', (0.16 * sg, 0.04, -1))
        aim(rig, f'lowerarm_{s}', (0.10 * sg, -0.22, -1))
        aim(rig, f'hand_{s}', (0.06 * sg, -0.12, -1))
        for f in ('index', 'middle', 'ring', 'pinky'):
            for i in (1, 2, 3):
                rot(rig, f'{f}_0{i}_{s}', (sg, 0, 0), -18 if i == 1 else -24)
    rot(rig, 'head', (1, 0, 0), -3)

rigA, _ = make_driver('#2338ff', '#f2f4ff', '#ffd400', -0.55, helmet=True)
rigB, _ = make_driver('#c8102e', '#f4f4f2', '#f4f4f2', 0.55, helmet=False, morph={'smile': 0.35}, style=0)

# ------------------------------------------------------------------ cena e render
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = int(os.environ.get('SAMPLES', 96)); sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'Khronos PBR Neutral'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
env = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(os.path.join(human.ROOT, 'public/hdri/kloofendal_overcast_puresky.hdr'))
bg = world.node_tree.nodes['Background']; bg.inputs['Strength'].default_value = 0.55
world.node_tree.links.new(env.outputs['Color'], bg.inputs['Color'])
# chão de estúdio cinza escuro + luz principal suave
bpy.ops.mesh.primitive_plane_add(size=40); fl = bpy.context.object
fl.data.materials.append(simple('floor', (0.035, 0.036, 0.04), 0.6))
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 6, 0), rotation=(math.radians(90), 0, 0)); wl = bpy.context.object
wl.data.materials.append(simple('wall', (0.04, 0.042, 0.047), 0.9))
bpy.ops.object.light_add(type='AREA', location=(-2.2, -3.0, 3.2)); key = bpy.context.object
key.data.energy = 900; key.data.size = 2.5; key.rotation_euler = (math.radians(50), 0, math.radians(-35))
bpy.ops.object.light_add(type='AREA', location=(2.8, 1.5, 2.6)); rim = bpy.context.object
rim.data.energy = 500; rim.data.size = 1.5; rim.rotation_euler = (math.radians(-60), 0, math.radians(120))

def shot(name, loc, look, lens, res):
    cam_data = bpy.data.cameras.new(name); cam_data.lens = lens
    cam = bpy.data.objects.new(name, cam_data); sc.collection.objects.link(cam)
    cam.location = loc
    d = Vector(look) - Vector(loc); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam; sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)

which = os.environ.get('SHOTS', 'full,face')
if 'full' in which:
    shot('pilotos_corpo_inteiro', (0.9, -4.6, 1.25), (0.0, 0, 0.95), 50, (1400, 1200))
if 'face' in which:
    shot('piloto_rosto', (0.80, -0.85, 1.73), (0.55, -0.08, 1.66), 75, (1000, 1000))
if 'helmet' in which:
    shot('piloto_capacete', (-0.25, -1.0, 1.72), (-0.55, -0.05, 1.62), 70, (1000, 1000))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'preview.blend'))
