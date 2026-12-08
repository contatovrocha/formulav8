"""Render de conferência do EVO-26 (Cycles). blender -b <evo26.blend> -P render.py -- <saida.png> [vista] [preset]
Preset: day | golden_hour | night | wet (materiais e luz de realism.py)."""
import bpy, sys, math, os
sys.path.append(os.path.dirname(__file__))
import realism
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]
view = args[1] if len(args) > 1 else 'tq'
preset = args[2] if len(args) > 2 else 'golden_hour'
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = int(os.environ.get('SAMPLES', 96))
sc.cycles.use_denoising = False
sc.render.resolution_x, sc.render.resolution_y = 1280, 720
sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'

# céu físico + sol baixo
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']
sky = nt.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'; sky.sun_elevation = math.radians(28); sky.sun_rotation = math.radians(140)
nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.12

# chão de asfalto
bpy.ops.mesh.primitive_plane_add(size=60)
fl = bpy.context.active_object
m = bpy.data.materials.new('asphalt'); m.use_nodes = True
b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.025, 0.025, 0.028, 1); b.inputs['Roughness'].default_value = 0.8
fl.data.materials.append(m)

# câmera
cams = {
    'tq': ((4.6, -5.4, 1.5), (0, -0.2, 0.35)),     # 3/4 frente (frente do carro = -Y no Blender)
    'side': ((7.5, 0, 0.8), (0, 0, 0.4)),
    'rear': ((-3.2, 5.4, 1.6), (0, 0.3, 0.45)),
    'top': ((0.01, 0, 9), (0, 0, 0)),
    'tcam': ((0, 0.04, 1.08), (0, -22, -2.0)),
}
pos, look = cams[view]
bpy.ops.object.camera_add(location=pos)
cam = bpy.context.active_object
d = Vector(look) - Vector(pos)
cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 50 if view != 'tcam' else 18
sc.camera = cam
realism.apply_car()
realism.apply_world(preset, fl)
cam.data.dof.use_dof = view != 'tcam'; cam.data.dof.focus_object = None; cam.data.dof.focus_distance = d.length; cam.data.dof.aperture_fstop = 3.6
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
