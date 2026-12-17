"""
Troféu do Prêmio Lendário v3 (17/12, referência do Victor): anel prateado aberto no topo com faixa interna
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


def engraved(name):
    """prata escovada com desenho gravado (relevo procedural, como os painéis da referência)."""
    m = mat(name, (0.8, 0.81, 0.84, 1), 1.0, 0.22)
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vor = nt.nodes.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 120
    br = nt.nodes.new('ShaderNodeTexBrick'); br.inputs['Scale'].default_value = 90
    mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MULTIPLY'
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector']); nt.links.new(tc.outputs['Object'], br.inputs['Vector'])
    nt.links.new(vor.outputs['Distance'], mx.inputs[0]); nt.links.new(br.outputs['Fac'], mx.inputs[1])
    nt.links.new(mx.outputs['Value'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def build(name, team, dedic, with_text=True):
    clear()
    silver = mat('Prata', SILVER, 1.0, 0.07)
    gold = mat('Ouro', GOLD, 1.0, 0.16)
    black = mat('PretoPiano', BLACK, 0.0, 0.1, coat=1.0)
    rubber = mat('Borracha', (0.012, 0.012, 0.014, 1), 0.0, 0.8)
    ink = mat('Gravado', (0.05, 0.05, 0.06, 1), 0.3, 0.4)
    green = mat('VerdeVidro', (0.02, 0.42, 0.26, 1), 0.1, 0.05)
    g = green.node_tree.nodes['Principled BSDF']
    if 'Transmission Weight' in g.inputs: g.inputs['Transmission Weight'].default_value = 0.5
    if 'Emission Color' in g.inputs: g.inputs['Emission Color'].default_value = (0.02, 0.45, 0.28, 1); g.inputs['Emission Strength'].default_value = 0.35
    eng = engraved('PrataGravada')
    lmat = logo_mat()

    # --- base: pedestal preto redondo, aro prata no topo, placa prata larga na frente
    cyl('Base_Corpo', 0.47, 0.43, 0.0, 0.24, black)
    cyl('Base_Aro', 0.435, 0.435, 0.24, 0.022, silver)
    cyl('Base_Topo', 0.42, 0.40, 0.262, 0.018, black)
    cyl('Base_Disco', 0.30, 0.28, 0.28, 0.014, silver)
    plate = [(-0.33, 0.035), (0.33, 0.035), (0.33, 0.205), (-0.33, 0.205)]
    prism('Placa', plate, -0.468, -0.44, silver, bevel=0.008)
    if with_text:
        text('Placa_Nome', name.upper(), 0.06, 0.15, -0.4695, ink)
        text('Placa_Equipe', f'PRÊMIO LENDÁRIO · {team.upper()}', 0.03, 0.1, -0.4695, ink)
        text('Placa_Dedic', dedic, 0.021, 0.066, -0.4695, ink)

    # --- anel: dois braços largos e polidos que nascem de uma ponta em V e se cruzam no topo
    cz, R = 0.93, 0.52
    band = [(R - 0.085, -0.05), (R - 0.03, -0.068), (R, -0.06), (R, 0.06), (R - 0.03, 0.068), (R - 0.085, 0.05)]
    sweep('Anel_Esq', band, 258, 91, cz, silver)
    behind = [(r - 0.018, y + 0.028) for r, y in band]
    sweep('Anel_Dir', band, 282, 432, cz, silver)
    sweep('Anel_Dir_Ponta', behind, 430, 455, cz, silver, seg=30)
    # faixa verde por dentro dos dois braços
    inner = [(R - 0.1, -0.032), (R - 0.083, -0.036), (R - 0.083, 0.036), (R - 0.1, 0.032)]
    sweep('Faixa_Esq', inner, 246, 128, cz, green)
    sweep('Faixa_Dir', inner, 294, 412, cz, green)
    # painéis gravados na frente da parte de baixo dos braços
    face = [(R - 0.07, -0.0705), (R - 0.012, -0.064), (R - 0.012, -0.062), (R - 0.07, -0.0685)]
    sweep('Painel_Esq', face, 250, 175, cz, eng, seg=60)
    sweep('Painel_Dir', face, 290, 365, cz, eng, seg=60)
    # ponta em V: os braços descem e se juntam num bico sobre a base
    a0, a1 = math.radians(258), math.radians(282)
    lx, lz = math.cos(a0) * (R - 0.04), cz + math.sin(a0) * (R - 0.04)
    rx, rz = math.cos(a1) * (R - 0.04), cz + math.sin(a1) * (R - 0.04)
    prism('Bico_V', [(lx - 0.06, lz + 0.02), (rx + 0.06, rz + 0.02), (0.0, 0.296)], -0.065, 0.065, silver)
    prism('Bico_Miolo', [(-0.075, lz - 0.005), (0.075, lz - 0.005), (0.0, 0.33)], -0.072, -0.065, black, bevel=0.002)
    logo_plane('Logo_Bico', -0.0735, lz - 0.045, 0.085, -1, lmat)

    # --- haste fina e o pneu no centro (no lugar da bola)
    rt, w = 0.2, 0.13
    tc = cz - 0.03
    cyl('Haste', 0.007, 0.007, lz, (tc - rt) - lz + 0.02, silver, seg=24)
    prof = [(0.1, -w / 2), (0.122, -w / 2 - 0.006), (0.152, -w / 2 - 0.005), (rt - 0.004, -w / 2 + 0.005)]
    for k, x in enumerate((-0.03, -0.01, 0.01, 0.03)):
        prof += [(rt, x - 0.008), (rt, x - 0.003), (rt - 0.005, x - 0.002), (rt - 0.005, x + 0.002), (rt, x + 0.003)] if k else [(rt, x - 0.005)]
    prof += [(rt, w / 2 - 0.008), (rt - 0.004, w / 2 - 0.005), (0.152, w / 2 + 0.005), (0.122, w / 2 + 0.006), (0.1, w / 2)]
    revolve('Pneu', prof, rubber, seg=128, loc=(0, 0, tc))
    for s in (-1, 1):
        revolve(f'Faixa_Flanco_{s}', [(0.128, s * (w / 2 + 0.0075)), (0.137, s * (w / 2 + 0.0075))], gold, seg=96, loc=(0, 0, tc))
    revolve('Roda', [(0.1, -w / 2 + 0.008), (0.093, -0.04), (0.035, -0.024), (0.022, -0.016), (0.022, 0.016), (0.035, 0.024), (0.093, 0.04), (0.1, w / 2 - 0.008)], silver, seg=96, loc=(0, 0, tc))
    for k in range(10):
        a = 2 * math.pi * k / 10
        prism(f'Raio_{k}', [(math.cos(a) * 0.025 - math.sin(a) * 0.007, tc + math.sin(a) * 0.025 + math.cos(a) * 0.007),
                            (math.cos(a) * 0.093 - math.sin(a) * 0.011, tc + math.sin(a) * 0.093 + math.cos(a) * 0.011),
                            (math.cos(a) * 0.093 + math.sin(a) * 0.011, tc + math.sin(a) * 0.093 - math.cos(a) * 0.011),
                            (math.cos(a) * 0.025 + math.sin(a) * 0.007, tc + math.sin(a) * 0.025 - math.cos(a) * 0.007)], -0.028, -0.016, gold, bevel=0.0015)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.018, depth=0.07, location=(0, 0, tc), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.name = 'Cubo'
    bpy.context.active_object.data.materials.append(gold)
    for o in bpy.context.scene.objects:
        if o.name.startswith(('Pneu', 'Faixa_Flanco', 'Roda', 'Raio', 'Cubo')):
            o.rotation_euler.z += math.radians(28)
    return cz + R + 0.04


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
    w = bpy.context.scene.world.node_tree.nodes['Background']; w.inputs['Color'].default_value = (0.35, 0.33, 0.3, 1); w.inputs['Strength'].default_value = 0.8  # reflexos claros no prata
    cam = bpy.context.scene.camera
    cam.location = Vector((0.9, -4.6, h * 0.55)); cam.rotation_euler = (Vector((0, 0, h * 0.5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.render.filepath = os.path.join(a.renders, 'lenda.png')
    bpy.ops.render.render(write_still=True)
    print('ok lenda', round(h, 3))


if __name__ == '__main__':
    main()
