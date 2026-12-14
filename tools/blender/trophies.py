"""
Troféus de circuito: um por traçado do jogo (vale, costa, serra, planicie, lago, porto).

Base preta em dois degraus octogonais com filete laranja e a marca V8 na frente e atrás; em cima,
uma haste dourada que segura o traçado do circuito em pé, esculpido como uma fita de metal
dourado com bordas laranja (largura da fita = "muro" da pista), relevo real da volta como
ondulação em profundidade e o pórtico quadriculado da largada.

Uso (sem Blender instalado: venv python3.11 com `pip install "numpy<2" bpy`):
  python tools/blender/trophies.py --layouts /tmp/layouts.json --out public/models/trofeus \
      --renders /tmp/renders --blend assets-src/trofeus [--only vale]
Depois: as prévias (PNG 600x800) viram public/media/trofeus/<id>.webp.
layouts.json = {"vale": {"pts": [[x,z],...], "y": [...]}, ...} extraído de src/game/layouts.gen.ts.
"""
import argparse
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
LOGO = os.path.join(ROOT, 'public', 'brands', 'v8.png')

GOLD = (1.0, 0.70, 0.28, 1)
ORANGE = (1.0, 0.33, 0.04, 1)
BLACK = (0.012, 0.012, 0.014, 1)


def mat(name, color, metal, rough, coat=0.0, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = color
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = coat
    return m


def carbon_mat():
    m = bpy.data.materials.new('Carbono')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    for k, inp in (('albedo', 'Base Color'), ('rough', 'Roughness')):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(ROOT, 'assets-src', 'trofeus', f'carbono_{k}.png'))
        if k == 'rough':
            t.image.colorspace_settings.name = 'Non-Color'
        if k == 'albedo':
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
            mx.inputs['Factor'].default_value = 1.0
            mx.inputs['B'].default_value = (0.35, 0.35, 0.37, 1)
            nt.links.new(t.outputs['Color'], mx.inputs['A'])
            nt.links.new(mx.outputs['Result'], b.inputs[inp])
        else:
            nt.links.new(t.outputs['Color'], b.inputs[inp])
    b.inputs['Metallic'].default_value = 0.0
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = 1.0
    return m


def inside(pt, poly):
    x, y = pt; c = False; n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def seg_dist(p, a, b):
    ax, ay = a; bx, by = b; px, py = p
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def logo_spot(poly):
    """Onde a marca cabe melhor dentro do traçado: maior retângulo 2,1:1 (busca em grade)."""
    xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
    sub = poly[::4]
    best = (0, (0, 0))
    for i in range(41):
        for j in range(31):
            pt = (min(xs) + (max(xs) - min(xs)) * i / 40, min(ys) + (max(ys) - min(ys)) * j / 30)
            if not inside(pt, poly):
                continue
            # meia-altura h tal que o retângulo (2,1h x h) cabe: testa os cantos e meios
            h = 0.0
            for k in range(1, 60):
                hh = k * 0.004; ww = hh * 2.1
                pts = [(pt[0] + sx * ww, pt[1] + sy * hh) for sx in (-1, 0, 1) for sy in (-1, 0, 1)]
                if all(inside(q, poly) for q in pts) and min(seg_dist(q, sub[m], sub[(m + 1) % len(sub)]) for q in pts for m in range(len(sub))) > 0.035:
                    h = hh
                else:
                    break
            if h > best[0]:
                best = (h, pt)
    return best


def logo_mat():
    m = bpy.data.materials.new('V8Logo')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(LOGO)
    nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Metallic'].default_value = 0.0
    b.inputs['Roughness'].default_value = 0.25
    m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
    return m


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def to_mesh(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    return bpy.context.view_layer.objects.active


def smooth_pts(pts, k=3):
    n = len(pts)
    out = []
    for i in range(n):
        sx = sy = 0.0
        for j in range(-k, k + 1):
            sx += pts[(i + j) % n][0]
            sy += pts[(i + j) % n][1]
        out.append((sx / (2 * k + 1), sy / (2 * k + 1)))
    return out


def normalize(pts):
    """Centro na origem, eixo maior na horizontal, cabe em 1,30 x 0,95 (m do troféu ~ unidades)."""
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cy = sum(p[1] for p in pts) / n
    p = [(x - cx, y - cy) for x, y in pts]
    sxx = sum(x * x for x, _ in p); syy = sum(y * y for _, y in p); sxy = sum(x * y for x, y in p)
    ang = 0.5 * math.atan2(2 * sxy, sxx - syy)
    ca, sa = math.cos(-ang), math.sin(-ang)
    p = [(x * ca - y * sa, x * sa + y * ca) for x, y in p]
    xs = [x for x, _ in p]; ys = [y for _, y in p]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    s = min(1.30 / w, 0.95 / h)
    mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    return [((x - mx) * s, (y - my) * s) for x, y in p]


def curve_from(name, pts3, bevel, extrude=0.0, res=6):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = bevel
    cu.bevel_resolution = res
    cu.extrude = extrude
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts3) - 1)
    for i, (x, y, z) in enumerate(pts3):
        sp.points[i].co = (x, y, z, 1)
    sp.use_cyclic_u = True
    ob = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(ob)
    return ob


def ribbon(name, pts2, zc, depth_wave, width, thick, material):
    """Fita fechada: seção retangular arredondada, largura na profundidade (Y), espessura no plano."""
    n = len(pts2)
    bm = bmesh.new()
    rings = []
    # perfil da seção (no plano normal x Y): retângulo com cantos chanfrados
    hw, ht, ch = width / 2, thick / 2, min(width, thick) * 0.28
    prof = [(-ht, -hw + ch), (-ht + ch, -hw), (ht - ch, -hw), (ht, -hw + ch), (ht, hw - ch), (ht - ch, hw), (-ht + ch, hw), (-ht, hw - ch)]
    for i in range(n):
        x0, y0 = pts2[i - 1]; x1, y1 = pts2[(i + 1) % n]
        tx, ty = x1 - x0, y1 - y0
        L = math.hypot(tx, ty) or 1
        nx, ny = ty / L, -tx / L
        px, py = pts2[i]
        dy = depth_wave[i]
        ring = []
        for (a, b) in prof:
            ring.append(bm.verts.new((px + nx * a, dy + b, zc + py + ny * a)))
        rings.append(ring)
    m = len(prof)
    for i in range(n):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for j in range(m):
            bm.faces.new((r0[j], r0[(j + 1) % m], r1[(j + 1) % m], r1[j]))
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    return ob


def panel(name, pts2, zc, wave, half, material, inset=0.0):
    """Miolo do traçado: placa preta com a forma da área interna, acompanhando a ondulação."""
    bm = bmesh.new()
    n = len(pts2)
    front = [bm.verts.new((x, -half, zc + y)) for i, (x, y) in enumerate(pts2)]
    back = [bm.verts.new((x, half, zc + y)) for i, (x, y) in enumerate(pts2)]
    f1 = bm.faces.new(front)
    f2 = bm.faces.new(list(reversed(back)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[j], front[i], back[i], back[j]))
    bmesh.ops.triangulate(bm, faces=[f1, f2])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x * 3.0, l.vert.co.z * 3.0)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    return ob


def octa(name, r_bot, r_top, z0, h, material, bevel=0.012):
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1, depth=h, location=(0, 0, z0 + h / 2), rotation=(0, 0, math.pi / 8))
    ob = bpy.context.active_object
    ob.name = name
    for v in ob.data.vertices:
        r = r_top if v.co.z > 0 else r_bot
        v.co.x *= r; v.co.y *= r
    ob.data.materials.append(material)
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = 3; md.limit_method = 'ANGLE'
    return ob


def logo_plane(name, y, z, w, facing, material):
    h = w * 488 / 1024
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, y, z), rotation=(math.pi / 2, 0, 0 if facing < 0 else math.pi))
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (w, h, 1)
    ob.data.materials.append(material)
    return ob


def tilt_base(ob, r_bot, r_top, h):
    """face dianteira da base inclinada como as das taças (para a logo assentar)."""
    return ob


def build(layout, data):
    clear()
    gold = mat('Ouro', GOLD, 1.0, 0.18)
    orange = mat('Laranja', ORANGE, 0.55, 0.28)
    black = mat('PretoPiano', BLACK, 0.0, 0.14, coat=1.0)
    satin = mat('PretoAcetinado', (0.03, 0.03, 0.034, 1), 0.6, 0.42)
    white = mat('Branco', (0.92, 0.92, 0.9, 1), 0.0, 0.35)
    lmat = logo_mat()

    # --- base: dois degraus octogonais + filetes laranja
    octa('Base_Pe', 0.40, 0.38, 0.0, 0.06, black)
    octa('Base_Filete', 0.385, 0.385, 0.06, 0.012, orange, bevel=0.003)
    octa('Base_Corpo', 0.34, 0.27, 0.072, 0.20, black)
    octa('Base_Filete2', 0.28, 0.275, 0.272, 0.012, orange, bevel=0.003)
    octa('Base_Topo', 0.25, 0.20, 0.284, 0.04, satin)
    # marca V8 nas faces dianteira e traseira do corpo (face inclinada: apótema médio)
    ap = math.cos(math.pi / 8) * 0.305 + 0.006
    slope = math.atan2(0.34 - 0.27, 0.20) * math.cos(math.pi / 8)
    for s, nm in ((-1, 'Logo_Frente'), (1, 'Logo_Tras')):
        lp = logo_plane(nm, s * ap, 0.172, 0.20, s, lmat)
        lp.rotation_euler.x += s * slope

    # --- traçado
    pts = smooth_pts(normalize(data['pts']), 2)
    n = len(pts)
    ys = data.get('y') or []
    if ys:
        m = len(ys)
        lo, hi = min(ys), max(ys)
        span = (hi - lo) or 1
        wave = [((ys[int(i / n * m) % m] - lo) / span - 0.5) * 0.07 for i in range(n)]
    else:
        wave = [0.03 * math.sin(i / n * 2 * math.pi * 2) for i in range(n)]
    # suaviza a onda
    for _ in range(3):
        wave = [(wave[i - 1] + 2 * wave[i] + wave[(i + 1) % n]) / 4 for i in range(n)]
    lowest = min(range(n), key=lambda i: pts[i][1])
    zc = 0.324 + 0.36 - pts[lowest][1]  # o ponto mais baixo do traçado fica 0,36 acima da base
    ribbon('Circuito', pts, zc, wave, 0.13, 0.05, gold)
    panel('Miolo', pts, zc, wave, 0.022, carbon_mat())
    h, (lx0, ly0) = logo_spot(pts)
    if h > 0.02:
        w = min(0.34, h * 2 * 2.1 * 0.92)
        for s, nm in ((-1, 'LogoMiolo_F'), (1, 'LogoMiolo_T')):
            lp = logo_plane(nm, s * 0.0235, zc + ly0, w, s, lmat)
            lp.location.x = lx0 * (1 if s < 0 else 1)
    # bordas laranja (frente e trás da fita): as "zebras"
    for side, nm in ((-1, 'Zebra_F'), (1, 'Zebra_T')):
        p3 = [(x, wave[i] + side * 0.0665, zc + y) for i, (x, y) in enumerate(pts)]
        o = curve_from(nm, p3, 0.009, res=3)
        o.data.materials.append(orange)
        to_mesh(o)

    # --- haste: do topo da base até o ponto mais baixo do traçado
    lx, ly = pts[lowest]
    top = Vector((lx, wave[lowest], zc + ly - 0.012))
    bot = Vector((0, 0, 0.324))
    # haste em S suave (curva de Bézier) com seção que afina
    cu = bpy.data.curves.new('Haste', 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(1)
    a, b = sp.bezier_points
    a.co = bot; a.handle_right = bot + Vector((0, 0, 0.16)); a.handle_left = bot - Vector((0, 0, 0.1))
    b.co = top; b.handle_left = top - Vector((0, 0, 0.16)); b.handle_right = top + Vector((0, 0, 0.1))
    a.radius, b.radius = 1.0, 0.45
    cu.bevel_depth = 0.05; cu.bevel_resolution = 6; cu.use_fill_caps = True
    hs = bpy.data.objects.new('Haste', cu); bpy.context.collection.objects.link(hs)
    hs.data.materials.append(gold)
    to_mesh(hs)
    # anéis da haste
    for t, r, mm in ((0.0, 0.07, satin), (0.035, 0.055, orange)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r, depth=0.025 if mm is satin else 0.008, location=(0, 0, 0.324 + 0.0125 + t))
        bpy.context.active_object.data.materials.append(mm)
    # encaixe da fita na haste
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.032, location=top + Vector((0, 0, 0.004)), segments=24, ring_count=12)
    bpy.context.active_object.data.materials.append(orange)

    # --- pórtico de largada quadriculado no ponto 0 do traçado
    i0 = 0
    x0, y0 = pts[i0]
    x1, y1 = pts[(i0 + 3) % n]
    ang = math.atan2(y1 - y0, x1 - x0)
    nx, ny = -math.sin(ang), math.cos(ang)
    for k in range(6):
        for j in range(2):
            bpy.ops.mesh.primitive_cube_add(size=1)
            c = bpy.context.active_object
            c.scale = (0.018, 0.0217, 0.005)
            off = (j - 0.5) * 0.018
            c.location = (x0 + math.cos(ang) * off + nx * 0.027, wave[i0] - 0.054 + (k + 0.5) * 0.018, zc + y0 + math.sin(ang) * off + ny * 0.027)
            c.rotation_euler = (0, -ang, 0)
            c.data.materials.append(white if (k + j) % 2 == 0 else black)

    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            for p in o.data.polygons:
                p.use_smooth = o.name not in ('Base_Pe', 'Base_Corpo', 'Base_Topo', 'Base_Filete', 'Base_Filete2', 'Miolo') and not o.name.startswith('Logo') and not o.name.startswith('Cube')
    return zc + max(p[1] for p in pts)


def setup_render(height, size=(600, 800), samples=48):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('W'); sc.world = world; world.use_nodes = True
    bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.05, 0.05, 0.055, 1); bg.inputs['Strength'].default_value = 1.0
    cam_d = bpy.data.cameras.new('Cam'); cam_d.lens = 70
    cam = bpy.data.objects.new('Cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
    target = Vector((0, 0, height * 0.5))
    cam.location = Vector((1.3, -4.4, height * 0.62))
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for loc, e, s in (((-2.5, -2.5, 3.0), 700, 1.2), ((3, -1.5, 1.6), 350, 0.8), ((0.5, 3, 2.5), 600, 1.0), ((0, -3, 0.3), 60, 0.6)):
        ld = bpy.data.lights.new('L', 'AREA'); ld.energy = e; ld.size = s
        lo = bpy.data.objects.new('L', ld); sc.collection.objects.link(lo); lo.location = loc
        lo.rotation_euler = (Vector((0, 0, height * 0.5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def export(path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
    try:
        bpy.ops.export_scene.gltf(**kw, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_image_format='WEBP')
    except Exception as e:  # noqa
        print('draco/webp indisponível:', e)
        bpy.ops.export_scene.gltf(**kw)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--layouts', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--renders', required=True)
    ap.add_argument('--only')
    ap.add_argument('--blend', help='pasta para salvar o .blend de cada troféu')
    ap.add_argument('--samples', type=int, default=48)
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
    data = json.load(open(a.layouts))
    os.makedirs(a.out, exist_ok=True); os.makedirs(a.renders, exist_ok=True)
    for k, d in data.items():
        if a.only and k != a.only:
            continue
        h = build(k, d)
        export(os.path.join(a.out, f'{k}.glb'))
        if a.blend:
            os.makedirs(a.blend, exist_ok=True)
            bpy.ops.file.pack_all()
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(a.blend, f'trofeu_{k}.blend'), compress=True)
        setup_render(h + 0.05, samples=a.samples)
        bpy.context.scene.render.filepath = os.path.join(a.renders, f'{k}.png')
        bpy.ops.render.render(write_still=True)
        print('ok', k, round(h, 3))


if __name__ == '__main__':
    main()
