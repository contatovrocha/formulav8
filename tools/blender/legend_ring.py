"""
Troféu "Lenda da Casa" v2 (17/12, referência do Victor): anel prateado aberto no topo com faixa interna
verde, que nasce de um pé em V com a marca V8 dourada; no centro, um pneu de corrida (no lugar da bola) preso
numa haste fina; base preta com aro prata e placa prateada com o nome do piloto, a equipe e a dedicatória.

Uso: python tools/blender/legend_ring.py --out DIR --renders DIR [--name "VICTOR ROCHA"] [--team BRASA] [--blend DIR]
O .glb sai sem texto na placa (o jogo escreve nome/equipe/dedicatória numa textura); o render leva o texto.
"""
import argparse
import math
import os
import sys

import bpy  # noqa: F401
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from trophies import BLACK, GOLD, ORANGE, clear, export, logo_mat, logo_plane, mat, setup_render  # noqa: E402

SILVER = (0.86, 0.87, 0.9, 1)


def link(ob, m):
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(m)
    return ob


def sweep(name, prof, a0, a1, cz, m, seg=160, taper=None):
    """perfil [(r, y)] (raio, profundidade) varrido no plano XZ de a0 a a1 (graus), centro (0, cz)."""
    bm = bmesh.new()
    rings = []
    for i in range(seg + 1):
        t = i / seg
        a = math.radians(a0 + (a1 - a0) * t)
        k = taper(t) if taper else 1.0
        rings.append([bm.verts.new((math.cos(a) * (r if r < 0.5 else 0.5 + (r - 0.5) * k), y * (0.4 + 0.6 * k) if taper else y, cz + math.sin(a) * (r if r < 0.5 else 0.5 + (r - 0.5) * k))) for r, y in prof])
    n = len(prof)
    for i in range(seg):
        for j in range(n):
            bm.faces.new((rings[i][j], rings[i][(j + 1) % n], rings[i + 1][(j + 1) % n], rings[i + 1][j]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = link(bpy.data.objects.new(name, me), m)
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.006; md.segments = 2; md.limit_method = 'ANGLE'
    return ob


def revolve(name, prof, m, seg=96, loc=(0, 0, 0), axis_y=True):
    """perfil [(r, x)] girado em volta do eixo Y (pneu de frente para a câmera)."""
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rings.append([bm.verts.new((loc[0] + math.cos(a) * r, loc[1] + x, loc[2] + math.sin(a) * r)) for r, x in prof])
    n = len(prof)
    for i in range(seg):
        for j in range(n - 1):
            bm.faces.new((rings[i][j], rings[i][j + 1], rings[(i + 1) % seg][j + 1], rings[(i + 1) % seg][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    return link(bpy.data.objects.new(name, me), m)


def prism(name, pts, y0, y1, m, bevel=0.004):
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), m)
    if bevel:
        md = ob.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = 2; md.limit_method = 'ANGLE'
    return ob


def cyl(name, r0, r1, z0, h, m, seg=96, y=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r0, radius2=r1, depth=h, location=(0, y, z0 + h / 2))
    ob = bpy.context.active_object; ob.name = name
    ob.data.materials.append(m)
    for p in ob.data.polygons: p.use_smooth = True
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.006; md.segments = 2; md.limit_method = 'ANGLE'
    return ob


def text(name, s, size, z, y, m, bold=True):
    bpy.ops.object.text_add(location=(0, y, z), rotation=(math.pi / 2, 0, 0))
    ob = bpy.context.active_object; ob.name = name
    ob.data.body = s; ob.data.size = size; ob.data.align_x = 'CENTER'; ob.data.align_y = 'CENTER'
    ob.data.extrude = 0.0012
    ob.data.materials.append(m)
    return ob


def build(name, team, dedic, with_text=True):
    clear()
    silver = mat('Prata', SILVER, 1.0, 0.12)
    brushed = mat('PrataEscovada', (0.78, 0.79, 0.82, 1), 1.0, 0.32)
    gold = mat('Ouro', GOLD, 1.0, 0.18)
    black = mat('PretoPiano', BLACK, 0.0, 0.14, coat=1.0)
    rubber = mat('Borracha', (0.012, 0.012, 0.014, 1), 0.0, 0.82)
    ink = mat('Gravado', (0.04, 0.04, 0.05, 1), 0.3, 0.4)
    green = mat('VerdeVidro', (0.02, 0.32, 0.2, 1), 0.3, 0.1)
    g = green.node_tree.nodes['Principled BSDF']
    if 'Transmission Weight' in g.inputs: g.inputs['Transmission Weight'].default_value = 0.6
    if 'Emission Color' in g.inputs: g.inputs['Emission Color'].default_value = (0.02, 0.35, 0.22, 1); g.inputs['Emission Strength'].default_value = 0.25
    lmat = logo_mat()

    # --- base: corpo preto levemente cônico, aro prata, placa prata na frente
    cyl('Base_Corpo', 0.40, 0.36, 0.0, 0.26, black)
    cyl('Base_Aro', 0.37, 0.37, 0.26, 0.022, silver)
    cyl('Base_Topo', 0.355, 0.33, 0.282, 0.025, black)
    plate = [(-0.27, 0.035), (0.27, 0.035), (0.27, 0.225), (-0.27, 0.225)]
    prism('Placa', plate, -0.405, -0.375, brushed, bevel=0.006)
    if with_text:
        text('Placa_Nome', name.upper(), 0.064, 0.168, -0.4065, ink)
        text('Placa_Equipe', f'LENDA DA CASA · {team.upper()}', 0.034, 0.112, -0.4065, ink)
        text('Placa_Dedic', dedic, 0.024, 0.074, -0.4065, ink)

    # --- anel aberto no topo (perfil retangular largo), faixa verde por dentro
    cz, R = 0.82, 0.48
    band = [(R - 0.07, -0.07), (R, -0.075), (R, 0.075), (R - 0.07, 0.07)]
    # lado esquerdo sobe até o topo e passa um pouco; lado direito para antes (abertura em degrau, como a referência)
    sweep('Anel_Esq', band, 270, 104, cz, silver, taper=lambda t: 1 - 0.55 * max(0, t - 0.7) / 0.3)
    sweep('Anel_Dir', band, 270, 452, cz, silver, taper=lambda t: 1 - 0.45 * max(0, t - 0.75) / 0.25)
    inner = [(R - 0.105, -0.035), (R - 0.07, -0.04), (R - 0.07, 0.04), (R - 0.105, 0.035)]
    sweep('Faixa_Esq', inner, 240, 130, cz, green)
    sweep('Faixa_Dir', inner, 300, 410, cz, green)
    # painéis escovados (onde a referência tem o desenho gravado)
    face = [(R - 0.065, -0.078), (R - 0.005, -0.078), (R - 0.005, -0.076), (R - 0.065, -0.076)]
    sweep('Painel_Esq', face, 205, 160, cz, brushed, seg=40)
    sweep('Painel_Dir', face, 335, 380, cz, brushed, seg=40)

    # --- pé em V que liga o anel à base, com a marca V8 dourada
    vz = cz - R
    prism('Pe_V', [(-0.26, vz + 0.09), (0.26, vz + 0.09), (0.06, 0.305), (-0.06, 0.305)], -0.08, 0.08, silver)
    prism('Pe_Miolo', [(-0.10, vz + 0.045), (0.10, vz + 0.045), (0.0, vz - 0.03)], -0.086, -0.08, black, bevel=0.002)
    lp = logo_plane('Logo_Pe', -0.0875, vz + 0.02, 0.11, -1, lmat)

    # --- haste fina e o pneu no centro
    cyl('Haste', 0.009, 0.009, vz + 0.05, (cz - 0.02 - 0.25) - (vz + 0.05) + 0.03, silver, seg=24)
    tc = cz - 0.02
    rt, w = 0.25, 0.15
    # perfil do pneu (r, x): flanco → banda com 3 sulcos → flanco
    prof = [(0.15, -w / 2), (0.18, -w / 2 - 0.008), (0.225, -w / 2 - 0.006), (rt - 0.004, -w / 2 + 0.006)]
    for k, x in enumerate((-0.038, -0.012, 0.012, 0.038)):
        prof += [(rt, x - 0.011), (rt, x - 0.004), (rt - 0.006, x - 0.003), (rt - 0.006, x + 0.003), (rt, x + 0.004)] if k else [(rt, x - 0.006)]
    prof += [(rt, w / 2 - 0.01), (rt - 0.004, w / 2 - 0.006), (0.225, w / 2 + 0.006), (0.18, w / 2 + 0.008), (0.15, w / 2)]
    tyre = revolve('Pneu', [(r, x) for r, x in prof], rubber, seg=128, loc=(0, 0, tc))
    # faixa colorida no flanco (como pneu de corrida) e roda dourada
    for s in (-1, 1):
        revolve(f'Faixa_Flanco_{s}', [(0.19, s * (w / 2 + 0.0095)), (0.202, s * (w / 2 + 0.0095))], gold, seg=96, loc=(0, 0, tc))
    revolve('Roda', [(0.15, -w / 2 + 0.01), (0.14, -0.05), (0.05, -0.03), (0.03, -0.02), (0.03, 0.02), (0.05, 0.03), (0.14, 0.05), (0.15, w / 2 - 0.01)], gold, seg=96, loc=(0, 0, tc))
    for k in range(10):
        a = 2 * math.pi * k / 10
        prism(f'Raio_{k}', [(math.cos(a) * 0.035 - math.sin(a) * 0.01, tc + math.sin(a) * 0.035 + math.cos(a) * 0.01),
                            (math.cos(a) * 0.115 - math.sin(a) * 0.016, tc + math.sin(a) * 0.115 + math.cos(a) * 0.016),
                            (math.cos(a) * 0.115 + math.sin(a) * 0.016, tc + math.sin(a) * 0.115 - math.cos(a) * 0.016),
                            (math.cos(a) * 0.035 + math.sin(a) * 0.01, tc + math.sin(a) * 0.035 - math.cos(a) * 0.01)], -0.035, -0.02, gold, bevel=0.002)
    cyl('Cubo', 0.022, 0.022, tc - 0.0, 0.0, gold, seg=32)
    bpy.data.objects.remove(bpy.data.objects['Cubo'])
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.024, depth=0.09, location=(0, 0, tc), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(silver)
    # pneu girado de leve para mostrar a banda de rodagem
    for o in bpy.context.scene.objects:
        if o.name.startswith(('Pneu', 'Faixa_Flanco', 'Roda', 'Raio', 'Cylinder')):
            o.rotation_euler.z += math.radians(32)
    return cz + R + 0.05


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--renders', required=True); ap.add_argument('--blend')
    ap.add_argument('--name', default='SEU NOME'); ap.add_argument('--team', default='EQUIPE')
    ap.add_argument('--dedic', default='Pelo ano em que levou a equipe para cima')
    ap.add_argument('--samples', type=int, default=48)
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
    os.makedirs(a.out, exist_ok=True); os.makedirs(a.renders, exist_ok=True)
    build(a.name, a.team, a.dedic, with_text=False)
    export(os.path.join(a.out, 'lenda.glb'))
    h = build(a.name, a.team, a.dedic, with_text=True)
    if a.blend:
        os.makedirs(a.blend, exist_ok=True); bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(a.blend, 'trofeu_lenda.blend'), compress=True)
    setup_render(h, samples=a.samples)
    cam = bpy.context.scene.camera
    cam.location = Vector((0.9, -4.6, h * 0.55)); cam.rotation_euler = (Vector((0, 0, h * 0.5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.render.filepath = os.path.join(a.renders, 'lenda.png')
    bpy.ops.render.render(write_still=True)
    print('ok lenda', round(h, 3))


if __name__ == '__main__':
    main()
