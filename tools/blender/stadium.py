"""
Arena de futebol da Metrópole Aurora (visível da ponte pênsil na final noturna).

Forma inspirada na foto que o Victor mandou (caixa retangular de cantos arredondados, laje de
cobertura branca levemente inclinada com o grande vão sobre o gramado, fachada escura com aletas
brancas, prédio principal de vidro num dos lados, base preta), SEM nome, logo ou marca real.

Origem = centro do gramado no chão; x = comprimento do campo, y = largura (Blender, z para cima).
Materiais com nomes fixos para o jogo trocar/acender: pitch, lines, stand, roof, facade, fin, glass,
floodlight, led, base.

Uso: /tmp/bpyenv/bin/python tools/blender/stadium.py --out public/models/estadio.glb \
        [--blend assets-src/estadio.blend] [--render /tmp/estadio.png]
"""
import argparse
import math
import os
import sys

import bpy
import bmesh


def mat(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = color
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = emit
        b.inputs['Emission Strength'].default_value = strength
    return m


def obj_from_bm(name, bm, material):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    return o


def rrect(cx, cy, w, h, r, seg=6):
    """Retângulo de cantos arredondados (lista de (x, y) no sentido anti-horário)."""
    pts = []
    for k, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        ox, oy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        a0 = k * math.pi / 2
        for i in range(seg + 1):
            a = a0 + (math.pi / 2) * i / seg
            pts.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return pts


XC = 66.0  # a ponta leste (x > XC) é aberta: sem cobertura nem anel superior, para ver o jogo da ponte


def ring(name, inner, outer, z_in, z_out, material, thick=0.0, cut=False):
    """Anel entre dois contornos com o mesmo número de pontos (arquibancada, laje). cut = sem a ponta leste."""
    bm = bmesh.new()
    n = len(inner)
    skip = lambda i, j: cut and (inner[i][0] + inner[j][0]) / 2 > XC - 22
    vi = [bm.verts.new((x, y, z_in(x, y) if callable(z_in) else z_in)) for x, y in inner]
    vo = [bm.verts.new((x, y, z_out(x, y) if callable(z_out) else z_out)) for x, y in outer]
    for i in range(n):
        j = (i + 1) % n
        if not skip(i, j): bm.faces.new((vi[i], vi[j], vo[j], vo[i]))
    if thick:
        vi2 = [bm.verts.new((v.co.x, v.co.y, v.co.z - thick)) for v in vi]
        vo2 = [bm.verts.new((v.co.x, v.co.y, v.co.z - thick)) for v in vo]
        for i in range(n):
            j = (i + 1) % n
            if skip(i, j): continue
            bm.faces.new((vi2[j], vi2[i], vo2[i], vo2[j]))
            bm.faces.new((vi[j], vi[i], vi2[i], vi2[j]))
            bm.faces.new((vo[i], vo[j], vo2[j], vo2[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material)


def box(name, cx, cy, cz, sx, sy, sz, material, rz=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz), rotation=(0, 0, rz))
    o = bpy.context.active_object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(material)
    return o


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M = {
        'pitch': mat('pitch', (0.05, 0.32, 0.08, 1), rough=0.9),
        'lines': mat('lines', (0.95, 0.95, 0.95, 1), rough=0.8, emit=(1, 1, 1, 1), strength=0.4),
        'stand': mat('stand', (0.55, 0.56, 0.6, 1), rough=0.85),
        'roof': mat('roof', (0.93, 0.93, 0.92, 1), rough=0.45),
        'facade': mat('facade', (0.05, 0.055, 0.065, 1), metal=0.6, rough=0.25),
        'fin': mat('fin', (0.9, 0.9, 0.9, 1), rough=0.4),
        'glass': mat('glass', (0.12, 0.16, 0.2, 1), metal=0.5, rough=0.1, emit=(1.0, 0.75, 0.45, 1), strength=1.5),
        'floodlight': mat('floodlight', (1, 1, 1, 1), emit=(1, 0.97, 0.9, 1), strength=12),
        'led': mat('led', (0.1, 0.1, 0.1, 1), emit=(1, 1, 1, 1), strength=4),
        'base': mat('base', (0.015, 0.015, 0.018, 1), rough=0.6),
    }
    PL, PW = 105.0, 68.0  # gramado oficial
    # gramado (com área de escape) e linhas
    box('Pitch', 0, 0, -0.15, 128, 90, 0.3, M['pitch'])
    lw, lz = 0.14, 0.03
    def line(x0, y0, x1, y1):
        L = math.hypot(x1 - x0, y1 - y0)
        box('Line', (x0 + x1) / 2, (y0 + y1) / 2, lz, L + lw, lw, 0.02, M['lines'], rz=math.atan2(y1 - y0, x1 - x0))
    hx, hy = PL / 2, PW / 2
    for a, b in [((-hx, -hy), (hx, -hy)), ((hx, -hy), (hx, hy)), ((hx, hy), (-hx, hy)), ((-hx, hy), (-hx, -hy)), ((0, -hy), (0, hy))]:
        line(*a, *b)
    for s in (-1, 1):  # grandes áreas, pequenas áreas, gols
        bx = s * hx
        for d, w in ((16.5, 40.3), (5.5, 18.3)):
            line(bx, -w / 2, bx - s * d, -w / 2); line(bx - s * d, -w / 2, bx - s * d, w / 2); line(bx - s * d, w / 2, bx, w / 2)
        for y in (-3.66, 3.66):
            box('Post', bx + s * 0.06, y, 1.22, 0.12, 0.12, 2.44, M['lines'])
        box('Bar', bx + s * 0.06, 0, 2.44, 0.12, 7.44, 0.12, M['lines'])
        box('Net', bx + s * 1.2, 0, 1.2, 0.05, 7.3, 2.4, M['fin'])
    seg = 48
    for i in range(seg):  # círculo central
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        line(9.15 * math.cos(a0), 9.15 * math.sin(a0), 9.15 * math.cos(a1), 9.15 * math.sin(a1))
    # arquibancadas: dois anéis (inferior e superior) com o mesmo número de pontos nos contornos
    r1 = rrect(0, 0, 124, 88, 10); r2 = rrect(0, 0, 168, 128, 22); r3 = rrect(0, 0, 172, 132, 24); r4 = rrect(0, 0, 214, 172, 34)
    low = lambda x, y: 17 if x < XC - 20 else 17 - min(1, (x - XC + 20) / 30) * 10.5  # ponta leste baixinha
    ring('StandLow', r1, r2, 1.2, low, M['stand'])
    ring('Balcony', r2, r3, low, lambda x, y: low(x, y) + 0.6, M['facade'])
    ring('StandHigh', r3, r4, 19, 40, M['stand'], cut=True)
    # cobertura: laje branca inclinada (mais alta do lado do prédio principal, x < 0) com o vão sobre o campo
    tilt = lambda x, y: 50 - (x + 120) * 0.035
    o_in = rrect(0, 0, 132, 96, 12); o_out = rrect(0, 0, 238, 196, 40)
    ring('Roof', o_in, o_out, tilt, tilt, M['roof'], thick=3.2, cut=True)
    # refletores: faixa contínua por baixo da borda do vão
    f_in = rrect(0, 0, 133, 97, 12); f_out = rrect(0, 0, 137, 101, 13)
    ring('Floodlights', f_in, f_out, lambda x, y: tilt(x, y) - 3.4, lambda x, y: tilt(x, y) - 3.4, M['floodlight'], cut=True)
    # torres de refletores na ponta aberta
    for y in (-70, 70):
        box('LightTower', XC + 50, y, 24, 1.6, 1.6, 48, M['fin']); box('LightHead', XC + 48, y, 48, 1.2, 14, 5, M['floodlight'])
    # fachada: parede escura em volta e aletas brancas verticais
    out = rrect(0, 0, 236, 194, 39, seg=8)
    wallh = lambda x, y: tilt(x, y) - 3.3 if x < XC else 9.0
    bm = bmesh.new(); n = len(out)
    lo = [bm.verts.new((x, y, 0)) for x, y in out]; hi = [bm.verts.new((x, y, wallh(x, y))) for x, y in out]
    for i in range(n):
        j = (i + 1) % n; bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    obj_from_bm('Facade', bm, M['facade'])
    per = sum(math.hypot(out[(i + 1) % n][0] - out[i][0], out[(i + 1) % n][1] - out[i][1]) for i in range(n))
    nf = int(per / 4.5); acc = 0.0; k = 0
    for i in range(n):
        x0, y0 = out[i]; x1, y1 = out[(i + 1) % n]; L = math.hypot(x1 - x0, y1 - y0)
        while acc < L:
            t = acc / L; x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            h = wallh(x, y)
            nx, ny = (y1 - y0) / L, -(x1 - x0) / L
            box('Fin', x + nx * 0.6, y + ny * 0.6, h / 2, 0.5, 0.5, h, M['fin'], rz=math.atan2(y1 - y0, x1 - x0))
            acc += 4.5; k += 1
        acc -= L
    # faixa de LED no topo da fachada e no rodapé
    for z0, nm in ((-3.6, 'LedTop'), (None, 'LedBase')):
        a = rrect(0, 0, 237.5, 195.5, 39.5); b = rrect(0, 0, 237.6, 195.6, 39.6)
        if z0 is None:
            ring(nm, a, b, 6.2, 6.2, M['led'], thick=0.8)
        else:
            ring(nm, a, b, lambda x, y: wallh(x, y) - 0.3, lambda x, y: wallh(x, y) - 0.3, M['led'], thick=0.9)
    # prédio principal de vidro (lado oeste) e base preta
    box('MainGlass', -124, 0, 16, 14, 120, 32, M['glass'])
    box('MainFrame', -124, 0, 32.6, 15, 122, 1.2, M['fin'])
    for y in range(-56, 60, 8):
        box('MainFin', -131.2, y, 16, 0.6, 0.6, 32, M['fin'])
    box('Base', -4, 0, -0.75, 262, 214, 1.2, M['base'])
    # junta tudo por material (menos objetos no glTF)
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = 'Estadio'
    bpy.ops.object.shade_flat()


def export(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kw = dict(filepath=path, export_format='GLB', export_apply=True, use_selection=False)
    try:
        bpy.ops.export_scene.gltf(**kw, export_draco_mesh_compression_enable=True)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


def render(path):
    sc = bpy.context.scene
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (420, -180, 60); cam.rotation_euler = (math.radians(80), 0, math.radians(68))
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); sun.data.energy = 3; sun.rotation_euler = (0.7, 0.2, 0.6); sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new('W'); sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.025, 0.04, 1)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--blend')
    ap.add_argument('--render')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
    build()
    export(a.out)
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend), compress=True)
    if a.render:
        render(a.render)
    print('ok estadio')


if __name__ == '__main__':
    main()
