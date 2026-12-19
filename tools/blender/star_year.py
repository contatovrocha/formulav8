"""
Troféu Piloto Estrela do Ano (19/12, pedido do Victor: diferente da Estrela de cada corrida, que é o piloto
dourado na taça). Base octogonal preta com filete laranja e V8; coluna prateada facetada; anel dourado com
a grande estrela facetada de 5 pontas (prata polida com miolo laranja) e 5 estrelinhas douradas em volta.

Uso: python tools/blender/star_year.py --out DIR --renders DIR [--blend DIR] [--samples N]
"""
import argparse
import math
import os
import sys

import bpy  # noqa: F401
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from trophies import BLACK, GOLD, ORANGE, clear, export, logo_mat, logo_plane, mat, octa, setup_render  # noqa: E402

SILVER = (0.9, 0.91, 0.94, 1)


def star(name, cx, cz, r_out, r_in, depth, m, y=0.0, rot=0.0):
    """estrela de 5 pontas facetada (pirâmide baixa dos dois lados), no plano XZ."""
    bm = bmesh.new()
    rim = []
    for i in range(10):
        a = math.pi / 2 + rot + i * math.pi / 5
        r = r_out if i % 2 == 0 else r_in
        rim.append(bm.verts.new((cx + math.cos(a) * r, y, cz + math.sin(a) * r)))
    f = bm.verts.new((cx, y - depth, cz)); b = bm.verts.new((cx, y + depth, cz))
    for i in range(10):
        bm.faces.new((rim[i], rim[(i + 1) % 10], f))
        bm.faces.new((rim[(i + 1) % 10], rim[i], b))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(m)
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.004; md.segments = 2
    return ob


def torus(name, R, r, cz, m, rot_x=math.pi / 2):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=(0, 0, cz), rotation=(rot_x, 0, 0), major_segments=128, minor_segments=24)
    ob = bpy.context.active_object; ob.name = name; ob.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    return ob


def cyl(name, r0, r1, z0, h, m, v=48):
    bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r0, radius2=r1, depth=h, location=(0, 0, z0 + h / 2))
    ob = bpy.context.active_object; ob.name = name; ob.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.006; md.segments = 2; md.limit_method = 'ANGLE'
    return ob


def build():
    clear()
    black = mat('Preto', BLACK, 0.2, 0.25, coat=1.0)
    gold = mat('Ouro', GOLD, 1.0, 0.18)
    silver = mat('Prata', SILVER, 1.0, 0.1)
    orange = mat('Laranja', ORANGE, 0.6, 0.3)
    core = mat('Miolo', ORANGE, 0.2, 0.25)
    nb = core.node_tree.nodes['Principled BSDF']
    if 'Emission Color' in nb.inputs:
        nb.inputs['Emission Color'].default_value = ORANGE; nb.inputs['Emission Strength'].default_value = 1.5
    # base
    octa('Base', 0.46, 0.4, 0.0, 0.26, black)
    octa('Filete', 0.405, 0.405, 0.26, 0.02, orange, bevel=0.004)
    octa('Base_Topo', 0.38, 0.33, 0.28, 0.06, black)
    logo_plane('V8', -0.425, 0.13, 0.34, -1, logo_mat())
    # coluna facetada prata com anéis dourados
    cyl('Pe', 0.2, 0.14, 0.34, 0.08, gold, v=8)
    cyl('Coluna', 0.075, 0.11, 0.42, 0.62, silver, v=8)
    for z in (0.5, 0.78):
        cyl(f'Anel_{z}', 0.1, 0.1, z, 0.025, gold)
    cyl('Copa', 0.11, 0.2, 1.04, 0.1, gold, v=8)
    # anel e estrela
    cz = 1.62
    torus('Aro', 0.5, 0.035, cz, gold)
    torus('Aro_Laranja', 0.455, 0.012, cz, orange)
    star('Estrela', 0, cz, 0.46, 0.19, 0.11, silver)
    star('Estrela_Miolo', 0, cz, 0.24, 0.1, 0.14, core)
    for i in (0, 1, 3, 4):  # a de baixo ficaria escondida atrás da copa
        a = math.pi / 2 + math.pi / 5 + i * 2 * math.pi / 5
        star(f'Estrelinha_{i}', math.cos(a) * 0.6, cz + math.sin(a) * 0.6, 0.09, 0.038, 0.035, gold)
    return cz + 0.72


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--renders', required=True); ap.add_argument('--blend')
    ap.add_argument('--samples', type=int, default=48)
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
    os.makedirs(a.out, exist_ok=True); os.makedirs(a.renders, exist_ok=True)
    h = build()
    export(os.path.join(a.out, 'estrela_ano.glb'))
    if a.blend:
        os.makedirs(a.blend, exist_ok=True); bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(a.blend, 'trofeu_estrela_ano.blend'), compress=True)
    setup_render(h, size=(600, 1000), samples=a.samples)
    bpy.context.scene.camera.data.lens = 58
    w = bpy.context.scene.world.node_tree.nodes['Background']; w.inputs['Color'].default_value = (0.35, 0.33, 0.3, 1); w.inputs['Strength'].default_value = 0.8
    bpy.context.scene.render.filepath = os.path.join(a.renders, 'estrela_ano.png')
    bpy.ops.render.render(write_still=True)
    print('ok estrela_ano', round(h, 3))


if __name__ == '__main__':
    main()
