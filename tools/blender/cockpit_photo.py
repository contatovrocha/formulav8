"""
Cockpit do EVO-26 reconstruído a partir da foto de referência (public/cockpit/frame.webp):
borda de carbono em volta da abertura, paredes internas, apoios de cabeça em alcantara, banco
com cinto de 6 pontos e fivela de titânio, painel de chaves com haste do extintor e as hastes
de carbono dos retrovisores. Medidas tiradas da foto pela câmera do piloto calibrada
(olho (0, 0.91, 0.08), 19° para baixo, FOV horizontal 94°).

Coordenadas do carro (three): x à esquerda do piloto, y para cima, z para a frente.
No Blender: (x, -z, y); o exportador glTF (+Y em cima) devolve ao referencial do carro.

    blender -b -P tools/blender/cockpit_photo.py -- [--render saida.png]
    (ou python com o módulo bpy)

Saída: public/models/cockpit_photo.glb
"""
import math
import os
import sys

import bpy  # noqa: I001 (bpy antes de bmesh: o módulo pip só expõe bmesh depois)
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models', 'cockpit_photo.glb')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def V(x, y, z):
    """Ponto do carro (three) para o Blender."""
    return Vector((x, -z, y))


# ---------------------------------------------------------------- materiais
def material(name, color, rough, metal=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if 'Coat Weight' in b.inputs:
        b.inputs['Coat Weight'].default_value = coat
    return m


MAT = {
    'gloss': material('Photo_Carbon_2x2_Gloss', (0.035, 0.037, 0.042), 0.3, coat=0.8),
    'matte': material('Photo_Carbon_2x2_Matte', (0.03, 0.032, 0.036), 0.6),
    'alc': material('Photo_Alcantara', (0.012, 0.013, 0.015), 1.0),
    'seat': material('Photo_SeatFabric', (0.016, 0.02, 0.032), 0.95),
    'web': material('Photo_Webbing', (0.02, 0.028, 0.05), 0.75),
    'ti': material('Photo_Titanium', (0.42, 0.42, 0.44), 0.32, metal=1.0),
    'metal': material('Photo_Metal', (0.35, 0.36, 0.38), 0.35, metal=1.0),
    'red': material('Photo_Btn_Red', (0.55, 0.02, 0.02), 0.5),
    'black': material('Photo_Btn_Black', (0.02, 0.02, 0.02), 0.55),
    'navy': material('Photo_BodyNavy', (0.012, 0.018, 0.035), 0.45, coat=0.6),
}


def obj(name, bm, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def loft(name, rings, mat, closed=False, smooth=True, cap=False, face=None):
    """Superfície por anéis de pontos (listas de Vector com o mesmo tamanho). Superfície aberta:
    face(centro) diz para onde a frente deve olhar (o recálculo do Blender é arbitrário nelas)."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for i in range(len(vs) - 1):
        for j in range(n - (0 if closed else 1)):
            k = (j + 1) % n
            bm.faces.new((vs[i][j], vs[i][k], vs[i + 1][k], vs[i + 1][j]))
    if cap:
        bm.faces.new(vs[0][::-1])
        bm.faces.new(vs[-1])
    if face is None:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        bm.normal_update()
        agree = sum(1 if f.normal.dot(face(f.calc_center_median())) > 0 else -1 for f in bm.faces)
        if agree < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return obj(name, bm, mat, smooth)


UP = lambda c: Vector((0, 0, 1))  # noqa: E731
INWARD = lambda c: Vector((-c.x, -0.4 - c.y, 0))  # noqa: E731  para o centro da abertura


# ---------------------------------------------------------- borda do cockpit
# contorno da abertura visto de cima: laterais retas em x = ±0.25 e frente em arco elíptico
# (na foto a borda sai do canto de baixo, passa ao lado do volante e fecha atrás dele)
HALF, Z_REAR, Z_ARC, Z_FRONT = 0.25, -0.12, 0.70, 0.93


def rim_path(n_side=22, n_arc=26):
    pts = []  # (x, z, nx, nz) com normal horizontal apontando para FORA da abertura
    for i in range(n_side):
        z = Z_REAR + (Z_ARC - Z_REAR) * i / n_side
        pts.append((HALF, z, 1.0, 0.0))
    for i in range(n_arc + 1):
        a = math.pi * i / n_arc  # 0: lado esquerdo (+x) → π: lado direito
        x = HALF * math.cos(a)
        z = Z_ARC + (Z_FRONT - Z_ARC) * math.sin(a)
        nx, nz = math.cos(a) / HALF, math.sin(a) / (Z_FRONT - Z_ARC)
        L = math.hypot(nx, nz)
        pts.append((x, z, nx / L, nz / L))
    for i in range(1, n_side + 1):
        z = Z_ARC - (Z_ARC - Z_REAR) * i / n_side
        pts.append((-HALF, z, -1.0, 0.0))
    return pts


def rim_height(z):
    # 0.66 nas laterais, sobe a 0.70 na frente (capô sobre as pernas)
    t = max(0.0, min(1.0, (z - 0.45) / (Z_FRONT - 0.45)))
    return 0.66 + 0.04 * t * t * (3 - 2 * t)


def wall_bottom(z):
    # parede interna desce até o assoalho atrás; na frente, até o painel atrás do volante
    return 0.24


# perfil da borda (offset para fora, altura relativa ao topo): rolo de carbono arredondado
ROLL = [(0.0, -0.012), (0.006, 0.01), (0.02, 0.024), (0.045, 0.031), (0.08, 0.027),
        (0.11, 0.013), (0.13, -0.006), (0.14, -0.018)]


def build_rim():
    path = rim_path()
    rings_roll, rings_wall, rings_flange, rings_deck = [], [], [], []
    for x, z, nx, nz in path:
        y = rim_height(z)
        p = lambda o, h: V(x + nx * o, y + h, z + nz * o)
        rings_roll.append([p(o, h) for o, h in ROLL])
        yb = wall_bottom(z)
        rings_wall.append([p(-0.002, -0.01 - (y - 0.01 - yb) * k / 6) for k in range(7)])
        rings_flange.append([p(0.14, -0.018), p(0.15, -0.024), p(0.165, -0.028)])
        # tampa da carroceria em volta (azul-marinho da pintura): nas laterais vira o topo do
        # sidepod, na frente o capô sobre as pernas, caindo um pouco para fora
        rings_deck.append([p(0.165 + 0.28 * k / 6, -0.028 - 0.035 * (k / 6) ** 1.5) for k in range(7)])
    loft('Photo_Rim', rings_roll, 'gloss', face=UP)
    loft('Photo_InnerWall', rings_wall, 'gloss', face=INWARD)
    loft('Photo_RimFlange', rings_flange, 'matte', face=UP)
    loft('Photo_Deck', rings_deck, 'navy', face=UP)


# ------------------------------------------------------- apoios de cabeça
def rounded_box(name, c, size, mat, bevel=0.035, seg=4):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    o = obj(name, bm, mat)
    o.location = c
    return o


def rrect(x0, x1, y0, y1, r, n=5):
    """Retângulo arredondado no plano x-y (sentido anti-horário)."""
    r = min(r, (x1 - x0) / 2 - 1e-4, (y1 - y0) / 2 - 1e-4)
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def build_headrests():
    # na foto os apoios abraçam o capacete: a face interna avança para dentro da abertura
    # (x ≈ 0.16 atrás, 0.27 na ponta da frente), topo em ~0.735, ponta da frente em z ≈ 0.44
    # z, x interno, x externo, topo, base, raio (a ponta da frente arredonda encolhendo)
    secs = [(-0.22, 0.16, 0.52, 0.735, 0.5, 0.05), (0.15, 0.16, 0.52, 0.735, 0.5, 0.05),
            (0.27, 0.185, 0.52, 0.733, 0.5, 0.05), (0.36, 0.23, 0.52, 0.728, 0.52, 0.05),
            (0.41, 0.258, 0.515, 0.718, 0.54, 0.045), (0.44, 0.285, 0.5, 0.7, 0.57, 0.035),
            (0.455, 0.32, 0.47, 0.675, 0.6, 0.02)]
    for s, k in ((1, 'L'), (-1, 'R')):
        rings = []
        for z, xi, xo, top, bot, r in secs:
            ring = [V(s * x, y, z) for x, y in rrect(xi, xo, bot, top, r)]
            rings.append(ring if s > 0 else ring[::-1])
        loft(f'Photo_Headrest_{k}', rings, 'alc', closed=True, cap=True)


# ------------------------------------------------------------- banco e cinto
SEAT_W = 0.19


def seat_y(x, z):
    # concha alta (a carroceria do jogo tem uma tampa em y ≈ 0.50 sobre as pernas): assento em
    # 0.525, encosto subindo atrás, frente descendo para baixo do capô; laterais da concha sobem
    base = 0.525 + 0.1 * max(0.0, 0.3 - z) / 0.4 - 0.05 * max(0.0, z - 0.7)
    return base + 0.08 * (min(abs(x), SEAT_W) / SEAT_W) ** 4


def build_seat():
    rings = []
    for i in range(25):
        z = -0.12 + 0.95 * i / 24
        rings.append([V(x, seat_y(x, z), z) for x in [-SEAT_W + 2 * SEAT_W * j / 20 for j in range(21)]])
    loft('Photo_Seat', rings, 'seat', face=UP)


def strap(name, a, b, w=0.046, lift=0.012, n=14):
    """Fita sobre o banco de a=(x,z) até b=(x,z), largura w."""
    rings = []
    ax, az = a
    bx, bz = b
    dx, dz = bx - ax, bz - az
    L = math.hypot(dx, dz)
    px, pz = -dz / L * w / 2, dx / L * w / 2
    for i in range(n + 1):
        t = i / n
        x, z = ax + dx * t, az + dz * t
        rings.append([V(x + px * s, seat_y(x + px * s, z + pz * s) + lift, z + pz * s) for s in (-1, 1)])
    return loft(name, rings, 'web', smooth=False, face=UP)


BUCKLE = (0.0, 0.47)


def build_harness():
    bx, bz = BUCKLE
    for s, k in ((1, 'L'), (-1, 'R')):
        strap(f'Photo_Strap_Shoulder_{k}', (s * 0.11, -0.12), (s * 0.03, bz - 0.03))
        strap(f'Photo_Strap_Lap_{k}', (s * 0.18, 0.4), (s * 0.035, bz + 0.005), w=0.05)
        strap(f'Photo_Strap_Crotch_{k}', (s * 0.035, 0.76), (s * 0.012, bz + 0.03), w=0.04)
    # fivela giratória de titânio: disco central + 6 garras em estrela
    y0 = seat_y(bx, bz) + 0.022
    n = Vector((0, 0, 1))
    # normal do banco no ponto da fivela (inclinação ao longo de z)
    dy = (seat_y(bx, bz + 0.01) - seat_y(bx, bz - 0.01)) / 0.02
    n = V(0, 1, -dy).normalized() - V(0, 0, 0)
    rot = n.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    at = Matrix.Translation(V(bx, y0, bz))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=0.03, radius2=0.027, depth=0.01)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.014, radius2=0.011, depth=0.008,
                          matrix=Matrix.Translation((0, 0, 0.008)))
    for i in range(6):
        a = math.pi * 2 * i / 6 + math.pi / 6
        # garra curva: trapézio com ponta virada (como as linguetas da foto)
        pts = []
        for t, wd in ((0.025, 0.009), (0.038, 0.008), (0.048, 0.006), (0.054, 0.003)):
            sweep = (t - 0.025) * 14.0  # garra em gancho, curvando no sentido do giro
            for sgn in (-1, 1):
                ang = a + sweep + sgn * wd / t
                pts.append((t * math.cos(ang), t * math.sin(ang)))
        top = [bm.verts.new((px, py, 0.003)) for px, py in pts]
        bot = [bm.verts.new((px, py, -0.003)) for px, py in pts]
        for j in range(0, len(pts) - 2, 2):
            for lay in (top, bot):
                f = (lay[j], lay[j + 1], lay[j + 3], lay[j + 2])
                bm.faces.new(f if lay is top else f[::-1])
            for a1, a2 in ((j, j + 2), (j + 1, j + 3)):
                bm.faces.new((top[a1], top[a2], bot[a2], bot[a1]))
        bm.faces.new((top[0], top[1], bot[1], bot[0]))
        bm.faces.new((top[-1], top[-2], bot[-2], bot[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.transform(bm, matrix=at @ rot, verts=bm.verts)
    obj('Photo_Buckle', bm, 'ti')


# ---------------------------------------------------------- painel de chaves
def build_switch_panel():
    # placa inclinada na parede interna esquerda, abaixo da borda (canto esquerdo da foto)
    c = V(0.225, 0.565, 0.5)
    o = rounded_box('Photo_SwitchPanel', c, (0.018, 0.2, 0.15), 'gloss', bevel=0.006, seg=2)
    o.rotation_euler = (math.radians(-12), math.radians(-28), 0)
    o.matrix_world = Matrix.Translation(c) @ Matrix.Rotation(math.radians(-28), 4, 'Y') @ Matrix.Rotation(math.radians(-12), 4, 'X')
    bpy.context.view_layer.update()
    M = o.matrix_world
    # botões (offset local: x = para dentro do cockpit, y = ao longo, z = altura)
    def knob(name, lx, ly, lz, r, h, mat):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=r, radius2=r * 0.92, depth=h,
                              matrix=Matrix.Translation((0, 0, h / 2)))
        k = obj(name, bm, mat)
        k.matrix_world = M @ Matrix.Translation((-0.009 - 0.0, ly, lz)) @ Matrix.Rotation(math.radians(-90), 4, 'Y')
    knob('Photo_Btn_Red_1', 0, 0.035, 0.04, 0.012, 0.012, 'red')
    knob('Photo_Btn_Black_1', 0, -0.03, 0.035, 0.009, 0.01, 'black')
    knob('Photo_Btn_Black_2', 0, 0.0, -0.01, 0.009, 0.01, 'black')
    knob('Photo_Btn_Black_3', 0, 0.04, -0.035, 0.011, 0.012, 'black')
    knob('Photo_Btn_Black_4', 0, -0.04, -0.045, 0.007, 0.016, 'metal')
    knob('Photo_Btn_Black_5', 0, -0.015, -0.06, 0.007, 0.016, 'metal')
    # haste do extintor: tubo fino de metal subindo pela parede, com punho em T
    a, b = V(0.238, 0.44, 0.22), V(0.212, 0.57, 0.6)
    bm = bmesh.new()
    d = b - a
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.006, radius2=0.006, depth=d.length,
                          matrix=Matrix.Translation(a + d / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.008, radius2=0.008, depth=0.05,
                          matrix=Matrix.Translation(a + d * 0.02) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    obj('Photo_ExtinguisherRod', bm, 'metal')


# ---------------------------------------------------------- hastes dos espelhos
def build_mirror_stalks():
    # tubo de carbono do retrovisor (x ≈ 0.43) até a borda: horizontal e depois desce na carroceria
    for s, k in ((1, 'L'), (-1, 'R')):
        pts = [V(s * 0.44, 0.744, 0.66), V(s * 0.36, 0.744, 0.665), V(s * 0.3, 0.738, 0.675),
               V(s * 0.272, 0.715, 0.69), V(s * 0.262, 0.68, 0.7)]
        rings = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            u = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
            a = d.cross(u).normalized()
            b = a.cross(d).normalized()
            rings.append([p + (a * math.cos(t) * 0.012 + b * math.sin(t) * 0.009)
                          for t in [2 * math.pi * j / 14 for j in range(14)]])
        loft(f'Photo_MirrorStalk_{k}', rings, 'gloss', closed=True, cap=True)


REF = os.path.join(ROOT, 'tools', 'blender', 'ref', 'cockpit_referencia.jpg')


def build(clear=True):
    """Cria as peças (raiz EVO26_PhotoCockpit). clear=False: junta à cena aberta (evo26.py usa)."""
    if clear:
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    before = set(bpy.data.objects)
    build_rim()
    build_headrests()
    build_seat()
    build_harness()
    build_switch_panel()
    build_mirror_stalks()
    root = bpy.data.objects.new('EVO26_PhotoCockpit', None)
    bpy.context.scene.collection.objects.link(root)
    for o in set(bpy.data.objects) - before:
        if o is not root and o.parent is None:
            o.parent = root
    return root


def pilot_camera(name='Camera_Piloto_Foto', with_photo=True):
    """Câmera do piloto calibrada pela foto, com a foto de referência ao fundo (vista da câmera)."""
    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new(name)
    cam = bpy.data.objects.new(name, cam_d)
    sc.collection.objects.link(cam)
    eye = V(0, 0.91, 0.08)
    p = math.radians(19)
    tgt = V(0, 0.91 - math.sin(p), 0.08 + math.cos(p))
    cam.location = eye
    cam.rotation_euler = (tgt - eye).to_track_quat('-Z', 'Y').to_euler()
    cam_d.sensor_fit = 'HORIZONTAL'
    cam_d.angle = math.radians(94)
    cam_d.clip_start = 0.02
    if with_photo and os.path.exists(REF):
        img = bpy.data.images.load(REF, check_existing=True)
        bg = cam_d.background_images.new()
        img.pack()  # a foto vai dentro do .blend
        bg.image = img
        bg.alpha = 0.5
        bg.display_depth = 'FRONT'
        cam_d.show_background_images = True
    return cam


def export():
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
                              export_texcoords=False, export_materials='EXPORT')
    print('glb:', OUT, os.path.getsize(OUT))


def render(path):
    """Prova: o carro + estas peças vistos da câmera do piloto calibrada pela foto."""
    sc = bpy.context.scene
    keep = set(bpy.data.objects)
    if os.environ.get('CAR', '1') == '1':
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'public', 'models', 'evo26.glb'))
    sc.camera = pilot_camera('cam', with_photo=False)
    sun_d = bpy.data.lights.new('sun', 'SUN')
    sun_d.energy = 4.0
    sun = bpy.data.objects.new('sun', sun_d)
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[1].default_value = float(os.environ.get('WORLD', '2.5'))
    sc.world = w
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(os.environ.get('SAMPLES', '8'))
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 2
    sc.render.resolution_x, sc.render.resolution_y = 1344, 756
    sc.render.film_transparent = True
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    build()
    export()
    if '--render' in argv:
        render(argv[argv.index('--render') + 1])
